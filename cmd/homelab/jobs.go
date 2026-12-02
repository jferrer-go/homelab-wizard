package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"github.com/Snooper42/homelab-wizard/internal/appdata"
	"io/fs"
	"math/rand"
	"net"
	"net/http"
	"os"
	"os/user"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/api"
	"github.com/Snooper42/homelab-wizard/internal/backup"
	"github.com/Snooper42/homelab-wizard/internal/catalog"
	"github.com/Snooper42/homelab-wizard/internal/compose"
	"github.com/Snooper42/homelab-wizard/internal/core"
	"github.com/Snooper42/homelab-wizard/internal/detect"
	"github.com/Snooper42/homelab-wizard/internal/diskhealth"
	"github.com/Snooper42/homelab-wizard/internal/diskspace"
	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/domain"
	"github.com/Snooper42/homelab-wizard/internal/duplicati"
	"github.com/Snooper42/homelab-wizard/internal/envfile"
	"github.com/Snooper42/homelab-wizard/internal/health"
	"github.com/Snooper42/homelab-wizard/internal/history"
	"github.com/Snooper42/homelab-wizard/internal/kopia"
	"github.com/Snooper42/homelab-wizard/internal/notify"
	"github.com/Snooper42/homelab-wizard/internal/savings"
	"github.com/Snooper42/homelab-wizard/internal/schedule"
	"github.com/Snooper42/homelab-wizard/internal/stopped"
	"github.com/Snooper42/homelab-wizard/internal/storage"
	"github.com/Snooper42/homelab-wizard/internal/tailnet"
	"github.com/Snooper42/homelab-wizard/internal/updates"
	"github.com/Snooper42/homelab-wizard/internal/upgrade"
)

func (h *homelab) stagingDir(parts ...string) string {
	return filepath.Join(append([]string{h.root, "recovery-staging"}, parts...)...)
}

func (h *homelab) logsDir() string { return filepath.Join(h.root, "scripts", "logs") }

// makeLogsDir makes scripts/logs this account's only (0700), tightening one
// an older version made 0755: the jobs' logs and crash notes are the
// household's diagnostics, not for another account on the computer.
func (h *homelab) makeLogsDir() error {
	if err := os.MkdirAll(h.logsDir(), 0o700); err != nil {
		return err
	}
	// Best effort: a folder another account owns (made with sudo) can't be
	// changed, and the jobs still write their logs.
	_ = os.Chmod(h.logsDir(), 0o700)
	return nil
}

func (h *homelab) ntfy() *notify.Client {
	port := h.envMap()["NTFY_PORT"]
	if port == "" {
		port = "9293"
	}
	c := notify.New("http://127.0.0.1:" + port)
	c.Token = h.envMap()["NTFY_PUBLISH_TOKEN"]
	return c
}

// desktopNotify shows an alert on this machine's screen; tests replace it.
var desktopNotify = notify.Desktop

// alertNow is the time an alert is sent at, for its quiet hours; tests set it.
var alertNow = time.Now

// alert publishes best-effort; failures are reported but never fatal. It
// also shows on this machine's screen (DESKTOP_ALERTS, on by default), so
// alerts reach someone before the phone is set up, or when ntfy is down.
func (h *homelab) alert(ctx context.Context, topic string, m notify.Message) {
	// Kept in the computer's record of alerts first, whether or not the
	// phone's are set up (the app's and the phones' Every alert…).
	history.RecordAlert(h.root, alertRecord(topic, m))
	env := h.envMap()
	if !strings.EqualFold(env["DESKTOP_ALERTS"], "false") {
		_ = desktopNotify(ctx, m.Title, m.Body)
	}
	if env["NTFY_PUBLISH_TOKEN"] == "" {
		return // phone alerts are not set up yet (Set up the alert token)
	}
	// Overnight (QUIET_HOURS, 22-7 by default) it reaches the phone without
	// a sound, unless it is serious.
	m = notify.Hush(m, env[notify.QuietHoursKey], alertNow())
	if err := h.ntfy().Publish(ctx, topic, m); err != nil {
		h.ui.Warn("could not send the alert: %v", err)
	}
}

// alertRecord is m as the record of alerts keeps it: its plain line alone
// when it could carry money (Kept), never its title and body then.
func alertRecord(topic string, m notify.Message) history.Alert {
	a := history.Alert{Topic: topic, Title: m.Title, Body: m.Body, Priority: m.Priority, Checks: m.Checks}
	if m.Kept != "" {
		a.Title, a.Body = m.Kept, ""
	}
	return a
}

// clearAlerts marks cleared the kept alerts none of whose checks fails in
// this run's results (an app no longer checked fails nothing).
func (h *homelab) clearAlerts(results []health.Result, now time.Time) {
	history.ClearAlertsIn(h.root, func(name string) bool {
		return slices.ContainsFunc(results, func(r health.Result) bool { return r.Name == name && !r.OK() })
	}, now)
}

// isApp says a check's name is an app in the catalog by its own id (not a
// disk, the engine or a host), so its alert can have buttons for it.
func (h *homelab) isApp(name string) bool {
	a, ok := h.catalog.Get(name)
	return ok && a.ID == name
}

// downPriority is the down alert's priority: the vault unreachable is
// serious, so it sounds in the quiet hours too; anything else is high.
func downPriority(failed []health.Result) int {
	if slices.ContainsFunc(failed, func(r health.Result) bool { return r.Name == "vaultwarden" }) {
		return notify.Serious
	}
	return 4
}

// daysFailing says an app's newest copy is two nights old or more: the
// backup has been failing for days, not only tonight. A copy paused while
// its app waits for a drive is not failing.
func daysFailing(o backup.Overview, now time.Time) bool {
	return slices.ContainsFunc(o.Copies, func(c backup.Copy) bool {
		return c.State == "stale" && now.Sub(c.Newest) >= 48*time.Hour
	})
}

// backup dumps every running database marked `dump: postgres`, archives the
// named volumes listed under `archive`, and copies .env into
// recovery-staging, where Duplicati picks them up.
func (h *homelab) backup(ctx context.Context, args []string) error {
	fs := newFlags("backup")
	apply := applyFlag(fs)
	keep := fs.Int("keep", 7, "")
	// --apps: only these apps' dumps and archives (before an update).
	only := fs.String("apps", "", "")
	if _, err := parseFlags(fs, args); err != nil {
		return err
	}
	selected := map[string]bool{}
	for _, id := range splitList(*only) {
		selected[id] = true
	}
	client, err := h.docker(ctx)
	if err != nil {
		return err
	}
	containers, err := client.Containers(ctx)
	if err != nil {
		return err
	}
	if *keep < 1 {
		return fmt.Errorf("--keep must be at least 1")
	}
	report := detect.Analyze(h.catalog, containers)
	u := h.ui
	u.Title("Backup")
	type job struct {
		app       *catalog.App
		container string
	}
	var jobs []job
	type volume struct{ name, full, app string } // compose name, Docker name (<project>_<name>), its app
	var volumes []volume
	var failures []string
	// Each app's result tonight, for Backups' fourteen nights (a whole run only).
	night := backup.NightResults{}
	for _, a := range h.catalog.Apps {
		if a.Meta.Dump == "" && len(a.Meta.Archive) == 0 || len(selected) > 0 && !selected[a.ID] {
			continue
		}
		ctr, ok := runningContainer(report, a.ID)
		if !ok {
			// Not installed is a choice; installed but not running means
			// last night's dump silently stays the newest.
			switch st, _ := report.State(a.ID); st {
			case detect.NotInstalled:
				u.Info("%s %s", a.ID, u.Dim("(not installed, skipped)"))
			case detect.External:
				failures = append(failures, core.OutsideLine(a.ID))
				night.Set(a.ID, backup.NightOutside)
				u.Warn("%s runs outside the homelab: not backed up (homelab adopt %s)", a.ID, a.ID)
			default:
				failures = append(failures, core.NotRunningLine(a.ID))
				night.Set(a.ID, backup.NightStopped)
				u.Warn("%s is not running: not backed up", a.ID)
			}
			continue
		}
		if a.Meta.Dump != "" {
			jobs = append(jobs, job{a, ctr.Name})
			u.Info("dump %s → %s", a.ID, h.rel(h.stagingDir("databases", a.ID)))
		}
		for _, v := range a.Meta.Archive {
			volumes = append(volumes, volume{v, a.Project() + "_" + v, a.ID})
			u.Info("archive volume %s → %s", v, h.rel(h.stagingDir("volumes", v)))
		}
	}
	if len(selected) == 0 {
		u.Info("note each app's image → %s", h.rel(h.stagingDir("databases", backup.ImagesFolder)))
	}
	u.Info("copy .env → %s", h.rel(h.stagingDir("secrets", "homelab.env")))
	if len(selected) == 0 {
		u.Info("copy the homelab's own records (data/*.json, people, sso, finance receipts and card pictures, members' Finances) → %s", h.rel(h.stagingDir("secrets", backup.RecordsFolder)))
	}
	u.Info("keep the newest %d dumps of each database", *keep)
	if err := h.goAhead(*apply, "\nBack up now?"); err != nil {
		return err
	}
	now := time.Now()
	if len(selected) == 0 {
		// What would make tonight's off-site backups wrong without Duplicati
		// failing: its folder gone, or a drive's folder empty in place of
		// the photos it backed up before (duplicati.Preflight).
		if st, _ := report.State("duplicati"); st != detect.NotInstalled {
			env := h.envMap()
			env["SYNC_ROOT"] = h.hostPath(cmp.Or(env["SYNC_ROOT"], "./data/sync"))
			home, _ := os.UserHomeDir()
			for _, line := range duplicati.Preflight(env, home, h.hostPath(cmp.Or(env["BACKUP_DESTINATION"], "./backups"))) {
				failures = append(failures, line)
				u.Fail("%s", line)
			}
		}
	}
	// The steps of a whole backup; the dump before an update (--apps)
	// is a part of that update's step, so it reports none.
	steps, n := len(jobs)+len(volumes)+3, 0
	step := func(format string, args ...any) {
		if n++; len(selected) == 0 {
			u.Step(n, steps, format, args...)
		}
	}
	for i, j := range jobs {
		step("Copying %s's database", j.app.Name())
		if strings.HasPrefix(j.app.Meta.Dump, "sqlite:") && !slices.ContainsFunc(jobs[:i], func(p job) bool { return strings.HasPrefix(p.app.Meta.Dump, "sqlite:") }) {
			if err := h.ensureSQLiteImage(ctx, client); err != nil {
				failures = append(failures, err.Error())
				u.Fail("%v", err)
			}
		}
		dir := h.stagingDir("databases", j.app.ID)
		// A dump that hangs (a lock it waits on forever) must not hold up
		// every later night.
		dctx, cancel := context.WithTimeout(ctx, 2*time.Hour)
		var path string
		var err error
		if db, ok := strings.CutPrefix(j.app.Meta.Dump, "sqlite:"); ok {
			path, err = backup.SQLiteDump(dctx, client, j.container, db, dir, j.app.ID, now)
		} else {
			path, err = backup.PostgresDump(dctx, client, j.container, dir, j.app.ID, now)
		}
		cancel()
		if errors.Is(err, backup.ErrNoDatabase) {
			night.Set(j.app.ID, backup.NightNone)
			u.Info("%s %s", j.app.ID, u.Dim("(no SQLite database yet, skipped)"))
			continue
		}
		if err != nil {
			night.Set(j.app.ID, backup.NightFailed)
			failures = append(failures, err.Error())
			u.Fail("%v", err)
			continue
		}
		night.Set(j.app.ID, backup.NightCopied)
		info, _ := os.Stat(path)
		removed, _ := backup.Rotate(dir, j.app.ID, *keep)
		u.OK("%s: %s (%s)%s", j.app.ID, filepath.Base(path), size(info.Size()), map[bool]string{true: fmt.Sprintf(", removed %d old", len(removed)), false: ""}[len(removed) > 0])
	}
	for _, vol := range volumes {
		name := vol.name
		step("Copying the %s volume", name)
		dir := h.stagingDir("volumes", name)
		vctx, cancel := context.WithTimeout(ctx, 2*time.Hour)
		path, entries, err := backup.VolumeArchive(vctx, client, vol.full, dir, name, now)
		cancel()
		if err != nil {
			night.Set(vol.app, backup.NightFailed)
			failures = append(failures, err.Error())
			u.Fail("%v", err)
			continue
		}
		night.Set(vol.app, backup.NightCopied)
		info, _ := os.Stat(path)
		_, _ = backup.Rotate(dir, name, *keep)
		u.OK("%s: %s (%d files, %s)", name, filepath.Base(path), entries, size(info.Size()))
	}
	if len(selected) == 0 {
		// The versions that wrote these dumps, for a restore to start first.
		step("Noting each app's image")
		if path, count, err := h.recordImages(ctx, client, report, now, *keep); err != nil {
			failures = append(failures, err.Error())
			u.Fail("%v", err)
		} else {
			u.OK("%d apps' images: %s", count, filepath.Base(path))
		}
	}
	step("Copying the settings (.env)")
	if _, err := os.Stat(h.envFile); err == nil {
		if _, err := backup.CopyVerified(h.envFile, h.stagingDir("secrets", "homelab.env")); err != nil {
			failures = append(failures, err.Error())
			u.Fail("%v", err)
		} else {
			u.OK(".env copied and verified")
		}
	}
	if len(selected) == 0 {
		// The household, the paired phones, and the apps' sign-in settings
		// live beside data/appdata, outside every Duplicati source; the
		// Secrets job takes this copy off-site with .env.
		step("Copying the homelab's own records")
		if count, err := backup.CopyRecords(filepath.Join(h.root, "data"), h.stagingDir("secrets", backup.RecordsFolder)); err != nil {
			failures = append(failures, err.Error())
			u.Fail("copying the homelab's records: %v", err)
		} else {
			u.OK("%d of the homelab's own records copied", count)
		}
	}
	if len(selected) == 0 {
		// The copies made before updates, once their rollback window closed.
		if gone := backup.ExpireCopies(h.stagingDir(), now, updates.Keep); len(gone) > 0 {
			u.Info("removed %d copies made before updates, past the week a rollback can use them", len(gone))
		}
	}
	if len(selected) > 0 {
		if len(failures) > 0 {
			return fmt.Errorf("%s", strings.Join(failures, "; "))
		}
		return nil // the nightly extras below are for the nightly run
	}
	if err := backup.RecordNight(backup.NightsPath(h.root), now, night); err != nil {
		u.Warn("recording tonight's results: %v", err)
	}
	// The day's yearly saving, as Status shows it, for the app's trend.
	if err := savings.Record(savings.HistoryPath(h.root), time.Now(), api.StatusOf(ctx, h.catalog, containers, h.envMap(), false).Savings); err != nil {
		u.Warn("recording the savings: %v", err)
	}
	// What each person's photos and each app's folder take, for Status.
	rec := storage.Record{When: time.Now(), Photos: []storage.Person{}, Apps: storage.AppFolders(appdata.Dir(h.root), filepath.Join(h.root, "appdata"))}
	if ctr, ok := runningContainer(report, "immich-database"); ok {
		if photos, err := storage.ImmichPhotos(ctx, client, ctr.Name); err != nil {
			u.Warn("%v", err)
		} else {
			rec.Photos = photos
		}
	}
	// Where the disk's room goes, and what each part grew.
	core.RecordSpaces(h.root, &rec, core.Spaces(ctx, h.root, client, containers))
	if err := rec.Save(storage.Path(h.root)); err != nil {
		u.Warn("recording the storage: %v", err)
	}
	// Ask GitHub once a day, so the app and the menu bar know of updates.
	if c, err := upgrade.Inspect(ctx, h.root, true); err == nil && c.Behind > 0 {
		u.Info("%d change(s) waiting on GitHub: homelab upgrade (or Setup › Update) gets them", c.Behind)
	}
	// Finances' reminders go whatever became of the backup.
	h.sendFinanceReminders(ctx, time.Now())
	// A backup job added since Setup made the others (the synced Files).
	h.addMissingBackupJobs(ctx)
	if len(failures) > 0 {
		// Failing for days (a copy two nights old) is serious: it sounds
		// in the quiet hours too.
		priority := 4
		installed := func(a *catalog.App) bool {
			st, _ := report.State(a.ID)
			return st == detect.Running || st == detect.Stopped
		}
		waiting := func(a *catalog.App) string { return core.WaitingFor(report, a) }
		if daysFailing(backup.Read(h.root, backup.SourcesFor(h.catalog, installed, waiting), h.envMap(), time.Now()), time.Now()) {
			priority = notify.Serious
		}
		h.alert(ctx, "duplicati-alerts", notify.Message{Title: core.BackupFailedTitle, Body: strings.Join(failures, "\n"), Priority: priority, Tags: []string{"warning"}})
		return fmt.Errorf("%d backup step(s) failed", len(failures))
	}
	h.remindRestoreTest(ctx)
	h.remindKopiaRestoreTest(ctx)
	h.remindVaultExport(ctx)
	h.sendWeekly(ctx)
	return nil
}

// ensureSQLiteImage builds the helper image for SQLite dumps once.
func (h *homelab) ensureSQLiteImage(ctx context.Context, client *docker.Client) error {
	if _, err := client.Runner.Output(ctx, client.Bin, "image", "inspect", backup.SQLiteImage); err == nil {
		return nil
	}
	h.ui.Info("building %s for SQLite dumps (once)", backup.SQLiteImage)
	if _, err := client.Runner.Output(ctx, client.Bin, "build", "-t", backup.SQLiteImage, filepath.Join(h.root, "dockerfiles", "sqlite")); err != nil {
		return fmt.Errorf("building the SQLite helper image: %w", err)
	}
	return nil
}

func size(n int64) string {
	switch {
	case n >= 1<<30:
		return fmt.Sprintf("%.1f GB", float64(n)/(1<<30))
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	}
	return fmt.Sprintf("%d KB", n/1024)
}

// rel names a path for people: inside the homelab, as a repository path
// (forward slashes on every system); outside it, as the system writes it.
func (h *homelab) rel(p string) string {
	if r, err := filepath.Rel(h.root, p); err == nil && r != ".." && !strings.HasPrefix(r, ".."+string(filepath.Separator)) {
		return filepath.ToSlash(r)
	}
	return p
}

// restoreTest checks a Duplicati restore against the live files. With
// --auto it first asks Duplicati to restore a sample of settled files from
// the newest version of a job: --job, else the one tested longest ago
// (pickRestoreJob), so each job's backup takes its turn.
func (h *homelab) restoreTest(ctx context.Context, args []string) error {
	fs := newFlags("restore-test")
	sample := fs.Int("sample", 25, "")
	auto := fs.Bool("auto", false, "")
	job := fs.String("job", "", "")
	engine := fs.String("engine", "duplicati", "")
	pos, err := parseFlags(fs, args)
	if err != nil {
		return err
	}
	if *auto && len(pos) == 0 {
		switch *engine {
		case "duplicati":
			return h.autoRestoreTest(ctx, *job)
		case "kopia":
			return h.kopiaRestoreTest(ctx)
		}
		return fmt.Errorf("--engine is duplicati or kopia, not %q", *engine)
	}
	if len(pos) != 2 {
		return fmt.Errorf("usage: homelab restore-test <restored-folder> <original-folder> [--sample 25]\n  e.g. homelab restore-test recovery-staging/restore-test data/appdata\n  or:  homelab restore-test --auto   (Duplicati restores a sample itself)")
	}
	for i, p := range pos {
		if !filepath.IsAbs(p) {
			pos[i] = filepath.Join(h.root, p)
		}
	}
	return h.checkRestore(pos[0], pos[1], *sample, time.Time{}, backup.RestoreRun{})
}

// restoreSource is where job j's files are on this machine, for a restore
// test to compare its restore with: the folder, the path Duplicati reads it
// at (/source/appdata/), and the top-level folders the job leaves out. ok is
// false for a job whose files can't be compared: Homelab Databases' dumps
// are made again every night, and Homelab Secrets is not restored into a
// folder to be read (its own test is a rebuild).
func (h *homelab) restoreSource(j duplicati.HomelabJob, env map[string]string) (dir, prefix string, skip []string, ok bool) {
	if j.Secrets || j.Folder == "databases" || len(j.Sources) != 1 {
		return "", "", nil, false
	}
	prefix = j.Sources[0]
	switch {
	case prefix == "/source/appdata/":
		dir = appdata.Dir(h.root)
	case prefix == "/source/homelab-appdata/":
		dir = filepath.Join(h.root, "appdata")
	case prefix == "/source/stacks/":
		dir = filepath.Join(h.root, "stacks")
	case j.Host != nil:
		home, _ := os.UserHomeDir()
		dir = h.hostPath(j.Host(env, home))
	default:
		return "", "", nil, false
	}
	for _, e := range j.Exclude {
		if rest, found := strings.CutPrefix(e, prefix); found && rest != "" {
			skip = append(skip, strings.SplitN(rest, "/", 2)[0])
		}
	}
	return dir, prefix, skip, true
}

// pickRestoreJob is the job a restore test without --job restores from:
// of the jobs Duplicati has run whose files can be compared, the one whose
// last restore test is the oldest (never first, then in the night's
// order), so Photos, Files and the rest are each tested in turn, not only
// Homelab AppData (SRE audit M4).
func (h *homelab) pickRestoreJob(jobs []duplicati.Job, env map[string]string) (duplicati.HomelabJob, error) {
	ran := map[string]bool{}
	for _, j := range jobs {
		if !j.LastFinished.IsZero() {
			ran[strings.ToLower(j.Name)] = true
		}
	}
	last := map[string]time.Time{}
	for _, r := range backup.LoadRestoreLog(h.restoreLogPath()).History {
		if r.Engine == "" && r.When.After(last[strings.ToLower(r.Job)]) {
			last[strings.ToLower(r.Job)] = r.When
		}
	}
	var best *duplicati.HomelabJob
	for i, j := range duplicati.HomelabJobs {
		if _, _, _, ok := h.restoreSource(j, env); !ok || !ran[strings.ToLower(j.Name)] {
			continue
		}
		if best == nil || last[strings.ToLower(j.Name)].Before(last[strings.ToLower(best.Name)]) {
			best = &duplicati.HomelabJobs[i]
		}
	}
	if best == nil {
		return duplicati.HomelabJob{}, errors.New("no backup job has finished a run yet to test a restore from (Backups › Off-site jobs)")
	}
	return *best, nil
}

// restoreDownloadLimit is how much of a job's backup a restore test
// downloads from the cloud drive first. A larger one (a photo library kept
// online only) is tested through a rebuild instead, or once it is kept on
// this Mac: a monthly test must not pull down the whole library.
const restoreDownloadLimit = 2 << 30

// onlineOnly is how many bytes under dir the cloud drive keeps online only
// (datalessFile), what hydrateBackup would download.
func onlineOnly(dir string) int64 {
	var n int64
	_ = filepath.WalkDir(dir, func(_ string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if fi, err := d.Info(); err == nil && datalessFile(fi) {
			n += fi.Size()
		}
		return nil
	})
	return n
}

// autoRestoreTest has Duplicati restore a dozen settled files from a job
// (spread across its folders) into recovery-staging/restore-test, checks
// them against the live files, and removes the restore when it passes.
// job "" is pickRestoreJob's.
func (h *homelab) autoRestoreTest(ctx context.Context, job string) error {
	env := h.envMap()
	port := env["DUPLICATI_PORT"]
	if port == "" {
		port = "8200"
	}
	c, err := duplicati.Login(ctx, "http://127.0.0.1:"+port, env["DUPLICATI_PASSWORD"])
	if err != nil {
		return err
	}
	var j duplicati.HomelabJob
	if job == "" {
		jobs, err := c.Jobs(ctx, time.Now())
		if err != nil {
			return err
		}
		if j, err = h.pickRestoreJob(jobs, env); err != nil {
			return err
		}
		h.ui.Info("testing %s: its restore was tested longest ago (--job picks another)", j.Name)
	} else {
		var names []string
		for _, hj := range duplicati.HomelabJobs {
			if strings.EqualFold(hj.Name, job) {
				j = hj
			}
			if _, _, _, ok := h.restoreSource(hj, env); ok {
				names = append(names, hj.Name)
			}
		}
		if _, _, _, ok := h.restoreSource(j, env); !ok {
			return fmt.Errorf("--job is one of: %s", strings.Join(names, ", "))
		}
	}
	job = j.Name
	original, prefix, skip, _ := h.restoreSource(j, env)
	started := time.Now()
	// The job's backup whole on this machine first, as a rebuild has it
	// (hydrateBackup): a cloud drive's placeholders are not a restore test
	// of the backup, only of the drive's sync.
	folder := filepath.Join(h.hostPath(cmp.Or(env["BACKUP_DESTINATION"], "./backups")), j.Folder)
	if online := onlineOnly(folder); online > restoreDownloadLimit {
		return fmt.Errorf("%s: %s of its backup is kept online only, more than a restore test downloads; set the cloud drive to keep %s on this computer, or test another job (--job)", job, diskspace.Size(uint64(online)), folder)
	}
	if err := h.hydrateBackup(ctx, folder); err != nil {
		return fmt.Errorf("%s: %w", job, err)
	}
	h.ui.Step(1, 3, "Picking files to test")
	files, err := backup.SampleFiles(original, 12, time.Now(), rand.New(rand.NewSource(time.Now().UnixNano())), skip...) // #nosec G404 -- picks which backed-up files to test, nothing secret
	if err != nil {
		return err
	}
	if len(files) < 2 {
		return fmt.Errorf("%s has too few settled files to test a restore with yet", h.rel(original))
	}
	paths := make([]string, len(files))
	for i, f := range files {
		paths[i] = prefix + f // the folder as Duplicati sees it
	}
	staging := h.stagingDir("restore-test")
	if err := clearRestore(staging); err != nil {
		return err
	}
	if err := os.MkdirAll(staging, 0o755); err != nil {
		return err
	}
	h.giveToPUID(staging)
	h.ui.Step(2, 3, "Duplicati restores %d files", len(files))
	h.ui.Info("asking Duplicati to restore %d file(s) from %q into %s", len(files), job, h.rel(staging))
	if err := c.Restore(ctx, job, paths, "/staging/restore-test", 15*time.Minute); err != nil {
		h.recordRestore(backup.RestoreRun{When: started, Seconds: secondsSince(started), Summary: "Duplicati's restore failed: " + err.Error(), Job: job})
		return err
	}
	h.ui.Step(3, 3, "Comparing them with the originals")
	if err := h.checkRestore(staging, original, 0, started, backup.RestoreRun{Job: job}); err != nil {
		h.ui.Info("the restored files stay in %s for a look", h.rel(staging))
		return err
	}
	return clearRestore(staging)
}

// clearRestore removes an earlier restore. A folder Kopia restored by
// itself (from its page, or the run's folder restore) comes back
// read-only, which its owner cannot empty until it is writable again.
func clearRestore(dir string) error {
	// Inside the folder only, so a link in it cannot point the chmod
	// elsewhere.
	if root, err := os.OpenRoot(dir); err == nil {
		_ = fs.WalkDir(root.FS(), ".", func(p string, d fs.DirEntry, err error) error {
			if err == nil && d.IsDir() {
				_ = root.Chmod(p, 0o755)
			}
			return nil
		})
		_ = root.Close()
	}
	return os.RemoveAll(dir)
}

// checkRestore compares a restored folder with the original, reports, and
// records the test, timed from started when the engine's restore was part
// of it (zero for a restore made by hand); run names the job and engine.
func (h *homelab) checkRestore(restored, original string, sample int, started time.Time, run backup.RestoreRun) error {
	run.When = started
	if started.IsZero() {
		run.When = time.Now()
	}
	r, err := backup.VerifyRestore(restored, original, sample)
	if err != nil {
		run.Summary = err.Error()
		h.recordRestore(run)
		return err
	}
	u := h.ui
	u.Title("Restore test")
	u.Info("%d file(s) restored; checked %d", r.Restored, r.Checked)
	for _, f := range r.Different {
		u.Fail("different: %s", f)
	}
	if r.Prefix != "" {
		u.Info("the restore lines up with %s", filepath.Join(original, r.Prefix))
	}
	for _, f := range r.Changed {
		u.Info("changed since the backup (expected for live files): %s", f)
	}
	for _, f := range r.Missing {
		u.Warn("not at the original path: %s", f)
	}
	run.Summary = r.Summary()
	if !started.IsZero() {
		run.Seconds = secondsSince(started)
	}
	if len(r.Different) > 0 || r.Matched == 0 {
		h.recordRestore(run)
		return fmt.Errorf("%s", r.Summary())
	}
	run.Passed = true
	if run.Seconds > 0 {
		u.OK("%s, in %s", r.Summary(), took(time.Duration(run.Seconds)*time.Second))
	} else {
		u.OK("%s", r.Summary())
	}
	h.recordRestore(run)
	return nil
}

// checkDisks reads the disks; tests replace it.
var checkDisks = diskspace.Check

// checkDrives reads each drive's health report through smartctl (nil when
// it is not installed); tests replace it.
var checkDrives = func(ctx context.Context) ([]diskhealth.Disk, error) {
	run, err := diskhealth.Exec()
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return diskhealth.Check(ctx, run)
}

// driveChecks is one watchdog check per drive that reports its health,
// failing while the drive says it is failing.
func driveChecks(disks []diskhealth.Disk) []health.Result {
	var results []health.Result
	for _, d := range disks {
		if !d.Readable {
			continue
		}
		r := health.Result{Name: "drive health (" + d.Label() + ")", Status: 200}
		if d.Failing() {
			r.Err = fmt.Errorf("%s (%s) %s", d.Label(), d.Device, d.Describe())
		}
		results = append(results, r)
	}
	return results
}

// diskChecks is one watchdog check per disk the homelab writes to, failing
// while its free space is under the threshold.
func diskChecks(vols []diskspace.Volume, advice string) []health.Result {
	var results []health.Result
	for _, v := range vols {
		r := health.Result{Name: "disk space (" + v.Names[0] + ")", Status: 200}
		if v.Low() {
			r.Err = fmt.Errorf("%s holds %s, %s: %s", v.Path, v.Label(), v.Describe(), advice)
		}
		results = append(results, r)
	}
	return results
}

// runwayChecks is one watchdog check per disk, failing while it is filling
// fast enough to be full within diskspace.RunwayWarnDays. A disk already Low
// has its own failing check, so it is not alerted twice.
func runwayChecks(hist diskspace.History, vols []diskspace.Volume, now time.Time) []health.Result {
	var results []health.Result
	for _, v := range vols {
		r := health.Result{Name: "disk runway (" + v.Names[0] + ")", Status: 200}
		if days, per, ok := diskspace.Runway(hist[v.Names[0]], now); ok && days <= diskspace.RunwayWarnDays && !v.Low() {
			r.Err = errors.New(diskspace.RunwayWords(v.Label(), days, per, now))
		}
		results = append(results, r)
	}
	return results
}

func anyLow(vols []diskspace.Volume) bool {
	for _, v := range vols {
		if v.Low() {
			return true
		}
	}
	return false
}

// unusedImages is how much the engine's unused images hold ("12.3GB"), or
// "" when nothing is to be gained.
func unusedImages(us []docker.Usage) string {
	for _, u := range us {
		if u.Type == "Images" && u.Unused() != "" && !strings.HasPrefix(u.Unused(), "0B") {
			return u.Unused()
		}
	}
	return ""
}

// dockerUsage is what the engine keeps on disk, for people: "images 24.1GB
// (12.3GB unused), build cache 1.1GB (1.1GB unused)".
func dockerUsage(us []docker.Usage) string {
	var parts []string
	for _, u := range us {
		if u.Size == "" || u.Size == "0B" {
			continue
		}
		part := strings.ToLower(u.Type) + " " + u.Size
		if unused := u.Unused(); unused != "" && unused != "0B" {
			part += " (" + unused + " unused)"
		}
		parts = append(parts, part)
	}
	if len(parts) == 0 {
		return "nothing yet"
	}
	return strings.Join(parts, ", ")
}

// recordRestore adds a restore test to the log the Backups screen, the
// reminder, and the weekly summary read.
func (h *homelab) recordRestore(run backup.RestoreRun) {
	l := backup.LoadRestoreLog(h.restoreLogPath())
	l.Record(run)
	if err := l.Save(h.restoreLogPath()); err != nil {
		h.ui.Warn("could not record the test: %v", err)
	}
}

func secondsSince(t time.Time) int { return max(1, int(time.Since(t).Seconds())) }

// took is a duration for people: "45 seconds", "3 minutes".
func took(d time.Duration) string {
	if d < 2*time.Minute {
		return fmt.Sprintf("%d seconds", int(d.Seconds()))
	}
	return fmt.Sprintf("%d minutes", int(d.Round(time.Minute).Minutes()))
}

func (h *homelab) restoreLogPath() string { return filepath.Join(h.logsDir(), "restore-test.json") }

// remindRestoreTest sends the monthly restore-test reminder when one is due.
func (h *homelab) remindRestoreTest(ctx context.Context) {
	l := backup.LoadRestoreLog(h.restoreLogPath())
	if !l.ReminderDue(time.Now()) {
		return
	}
	last := "never"
	if !l.LastTest.IsZero() {
		last = l.LastTest.Format("2 January")
	}
	h.ui.Info("the monthly restore test is due (last: %s); sending a reminder", last)
	h.alert(ctx, "duplicati-alerts", notify.Message{
		Title: "Homelab: time for the monthly restore test",
		Body:  "Last test: " + last + ". In the app: Backups › Test a restore. Or run: homelab restore-test --auto",
		Tags:  []string{"floppy_disk"},
	})
	l.LastReminder = time.Now()
	_ = l.Save(h.restoreLogPath())
}

// remindKopiaRestoreTest is the same for Kopia, once it is set up (its
// settings hold the repository it connected to).
func (h *homelab) remindKopiaRestoreTest(ctx context.Context) {
	if _, err := os.Stat(appdata.Path(h.root, "kopia", "config", "repository.config")); err != nil {
		return
	}
	l := backup.LoadRestoreLog(h.restoreLogPath())
	if !l.KopiaReminderDue(time.Now()) {
		return
	}
	last := "never"
	if !l.LastKopiaTest.IsZero() {
		last = l.LastKopiaTest.Format("2 January")
	}
	h.ui.Info("Kopia's monthly restore test is due (last: %s); sending a reminder", last)
	h.alert(ctx, "duplicati-alerts", notify.Message{
		Title: "Homelab: time for Kopia's monthly restore test",
		Body:  "Last test: " + last + ". Run: homelab restore-test --auto --engine kopia",
		Tags:  []string{"floppy_disk"},
	})
	l.LastKopiaReminder = time.Now()
	_ = l.Save(h.restoreLogPath())
}

// remindVaultExport keeps an encrypted Bitwarden export next to the other
// secrets: a monthly reminder to make one, and an alert every night while a
// plain (readable) export sits in the backup. Only when Vaultwarden is set up.
func (h *homelab) remindVaultExport(ctx context.Context) {
	if _, err := os.Stat(appdata.Path(h.root, "vaultwarden")); err != nil {
		return
	}
	newest, plain := backup.VaultExports(h.stagingDir("secrets"))
	if len(plain) > 0 {
		h.ui.Warn("a plain vault export is in recovery-staging/secrets: %s", strings.Join(plain, ", "))
		h.alert(ctx, "duplicati-alerts", notify.Message{
			Title:    "Homelab: delete the plain vault export",
			Body:     strings.Join(plain, ", ") + " in recovery-staging/secrets holds every password readable. Delete it and export again as an encrypted .json.",
			Priority: 4,
			Tags:     []string{"warning"},
		})
	}
	l := backup.LoadRestoreLog(h.restoreLogPath())
	if !l.VaultReminderDue(newest, time.Now()) {
		return
	}
	last := "never"
	if !newest.IsZero() {
		last = newest.Format("2 January")
	}
	h.ui.Info("the monthly vault export is due (last: %s); sending a reminder", last)
	h.alert(ctx, "duplicati-alerts", notify.Message{
		Title: "Homelab: time to export the password vault",
		Body: "Last export: " + last + ". In the Bitwarden web vault: Tools > Export vault > .json (Encrypted) > Password protected " +
			"(keep that password outside the vault), then save it in recovery-staging/secrets in the homelab folder; the nightly Secrets job takes it off-site.",
		Tags: []string{"key"},
	})
	l.LastVaultReminder = time.Now()
	_ = l.Save(h.restoreLogPath())
}

// watchdog checks the engine, the tunnel, and every public app through
// Cloudflare (resolved with public DNS so the check takes the same path as
// someone outside), and alerts through ntfy when something breaks or recovers.
func (h *homelab) watchdog(ctx context.Context, args []string) error {
	fs := newFlags("watchdog")
	quiet := fs.Bool("quiet", false, "")
	if _, err := parseFlags(fs, args); err != nil {
		return err
	}
	env := h.envMap()
	var results []health.Result
	var unwell []string  // running apps a restart may help
	var missing []string // apps whose container is gone
	engineUp := true
	var mem health.Memory // the apps' memory, when memOK
	memOK := false
	client, err := h.docker(ctx)
	if err != nil {
		engineUp = false
		results = append(results, health.Result{Name: "docker engine", Err: fmt.Errorf("%s is not running", h.host.Runtime)})
	}
	if engineUp {
		// Apps Docker could not start because their drive was not mounted
		// yet start once it is.
		if started := h.startFailed(ctx, true); len(started) > 0 {
			h.ui.Info("started once their drive was there: %s", strings.Join(started, ", "))
		}
		containers, err := client.Containers(ctx)
		if err != nil {
			return err
		}
		// On battery, pause the heavy apps; on power, start them again.
		h.batterySaver(ctx, client, containers)
		if containers, err = client.Containers(ctx); err != nil {
			return err
		}
		// Updates: keep what each app ran before, and roll back one that
		// stays unwell after its update.
		if notes := h.trackUpdates(ctx, client, containers, true); len(notes) > 0 {
			for _, n := range notes {
				h.ui.Warn("%s", n)
			}
			h.alert(ctx, "watchtower", notify.Message{Title: "Homelab: an update was rolled back", Body: strings.Join(notes, "\n"), Priority: 4, Tags: []string{"rewind"}})
			if containers, err = client.Containers(ctx); err != nil {
				return err
			}
		}
		apps, sick, gone := h.appChecks(ctx, containers, env, health.LoadState(health.StatePath(h.root)))
		// An app Docker keeps restarting is stopped instead, and said once,
		// with why: no longer a failing check, as one stopped by hand.
		if loops, lines := h.stopRestartLoops(ctx, client, containers, env, time.Now()); len(loops) > 0 {
			apps = slices.DeleteFunc(apps, func(r health.Result) bool { return slices.Contains(loops, r.Name) })
			h.alert(ctx, "tunnel-watchdog", notify.Message{
				Title:    "Homelab: stopped an app that kept restarting",
				Body:     strings.Join(lines, "\n\n") + "\n\nIt stays stopped until you start it again, from Home or homelab start, once its log says what to fix (with Settings › Notifications › Restart an app that stops answering off, Docker keeps restarting it instead).",
				Priority: 4,
				Tags:     []string{"octagonal_sign"},
				Actions:  notify.StoppedButtons(loops, h.isApp),
			})
		}
		results, unwell, missing = append(results, apps...), sick, gone
		report := detect.Analyze(h.catalog, containers)
		mem, memOK = memoryNow(ctx, client, report)
		results = append(results, h.dumpAgeChecks(report, time.Now())...)
		results = append(results, h.duplicatiChecks(ctx, report, env, time.Now())...)
		if checked, ok, msg := crowdsecBouncer(ctx, client, report, time.Now()); checked {
			r := health.Result{Name: "crowdsec bouncer", Status: 200}
			if !ok {
				r.Err = errors.New(msg)
			}
			results = append(results, r)
		}
		// Stacks run outside the homelab (data/outside.json): checked and
		// alerted about, never restarted.
		results = append(results, h.outsideChecks(ctx, containers, time.Now())...)
		// The router gave this machine a new address: the apps' names
		// follow it, before the checks below look them up.
		if moved := h.followHome(ctx, env); len(moved) > 0 {
			for _, m := range moved {
				h.ui.Info("%s", m)
			}
			body := strings.Join(moved, "\n") + "\nThis machine has a new address at home, so the apps' names now lead to it."
			if domain.ResolverPresent(env["HOMELAB_DOMAIN"]) {
				m := h.host.Machine
				body += " Setup › " + strings.ToUpper(m[:1]) + m[1:] + " finds its apps by name needs doing again (it asks for the password)."
			}
			// The names moved, but the devices still ask the old address
			// for DNS: the guard's check below says so, and how to fix it.
			if _, ok := runningContainer(report, adguardID); ok {
				body += " Phones and computers set to ask the old address for DNS (AdGuard Home) can't look anything up until it is this machine's again: Home says how to fix that."
			}
			h.alert(ctx, "tunnel-watchdog", notify.Message{Title: "Homelab: the apps' names moved with this machine", Body: body, Tags: []string{"house"}})
		}
		// Where the devices find AdGuard Home's DNS, and its settings.
		results = append(results, h.dnsGuard(ctx, client, report, env, time.Now())...)
		// Public names: only those domain setup published, for apps that
		// run. With the engine down the tunnel is down too, and that one
		// failure says enough.
		if dom := env["HOMELAB_DOMAIN"]; dom != "" && env["TUNNEL_TOKEN"] != "" {
			report := detect.Analyze(h.catalog, containers)
			hc := publicDNSClient()
			for _, a := range h.catalog.Apps {
				if st, _ := report.State(a.ID); st != detect.Running || !publishable(a.ID, a.Public(), env) {
					continue
				}
				host := a.Subdomain() + "." + dom
				results = append(results, health.Check(ctx, hc, host, "https://"+host+a.WebPath()))
			}
		}
	}
	// Disks fill whether or not the engine runs, and a full one stops it.
	home, _ := os.UserHomeDir()
	vols := checkDisks(diskspace.Locations(h.root, home, env))
	advice := diskspace.Advice
	if engineUp && anyLow(vols) {
		// Only then: sizing every image and volume takes a moment.
		dctx, cancel := context.WithTimeout(ctx, 30*time.Second)
		if us, err := client.DiskUsage(dctx); err == nil {
			if unused := unusedImages(us); unused != "" {
				advice = diskspace.AdviceWithImages(unused)
			}
		}
		cancel()
	}
	results = append(results, diskChecks(vols, advice)...)
	// Today's free space, kept a day at a time, and how soon each disk is
	// full at the rate it has been filling (diskspace.Runway).
	diskHist := diskspace.HistoryPath(h.root)
	if err := diskspace.Record(diskHist, vols, time.Now()); err != nil {
		h.ui.Warn("could not keep today's free space: %v", err)
	}
	results = append(results, runwayChecks(diskspace.LoadHistory(diskHist), vols, time.Now())...)
	// Home-only apps checked to be home only, as the internet sees their
	// names (homeOnlyChecks): whether or not the engine runs.
	if dom := env["HOMELAB_DOMAIN"]; dom != "" {
		results = append(results, h.homeOnlyChecks(ctx, dom)...)
	}
	if drives, err := checkDrives(ctx); err == nil {
		results = append(results, driveChecks(drives)...)
	}
	// Under the state's lock: another watchdog run, or homelab remove
	// forgetting an app, is never saved over.
	var state health.State
	var failed []health.Result
	var recovered []string
	var memHigh, memBack bool
	now := time.Now()
	if err := health.UpdateState(health.StatePath(h.root), func(s *health.State) {
		failed, recovered = s.Update(results, now)
		if memOK {
			memHigh, memBack = s.StepMemory(mem, now)
		}
		state = *s
	}); err != nil {
		h.ui.Warn("could not save watchdog state: %v", err)
	}
	// Memory pressure: once, when it has stayed high; once, when it is down.
	switch {
	case memHigh && state.Memory != nil:
		h.ui.Warn("memory: the apps use %d%% of what Docker has", percent(*state.Memory))
		h.alert(ctx, "tunnel-watchdog", memoryAlert(*state.Memory, now))
	case memBack:
		h.alert(ctx, "tunnel-watchdog", memoryBack(mem))
	}
	if engineUp {
		if healed := h.heal(ctx, client, unwell, missing, state, env, time.Now()); len(healed) > 0 {
			h.alert(ctx, "tunnel-watchdog", notify.Message{Title: "Homelab: restarted an app that hung", Body: strings.Join(healed, "\n") + "\nUnwell on two checks in a row, so the watchdog restarted it (once in 6 hours at most; Settings › Notifications › Restart an app that stops answering turns this off).", Tags: []string{"arrows_counterclockwise"}})
		}
	}
	if url := env["HEARTBEAT_URL"]; url != "" {
		var failures []string
		for _, r := range results {
			if !r.OK() && state.Confirmed(r.Name) {
				failures = append(failures, r.Name+": "+r.Problem())
			}
		}
		hctx, cancel := context.WithTimeout(ctx, 15*time.Second)
		if err := health.Heartbeat(hctx, http.DefaultClient, url, failures); err != nil {
			h.ui.Warn("could not reach the external heartbeat: %v", err)
		}
		cancel()
	}
	failing := 0
	for _, r := range results {
		if !r.OK() {
			failing++
		}
		if !*quiet || !r.OK() {
			if r.OK() {
				h.ui.OK("%s", r.Name)
			} else {
				h.ui.Fail("%s: %s", r.Name, r.Problem())
			}
		}
	}
	// Apps whose alerts are off (homelab notify off) are still checked,
	// and shown, but not alerted about.
	off := map[string]bool{}
	for _, id := range notify.LoadQuiet(h.root, env) {
		off[id] = true
	}
	failed = slices.DeleteFunc(failed, func(r health.Result) bool { return off[r.Name] })
	recovered = slices.DeleteFunc(recovered, func(name string) bool { return off[name] })
	// A snoozed check (homelab notify snooze, or Snooze on Status) is not
	// alerted about until it wakes; one still failing then is, since it
	// would otherwise never be (it alerted only when it began to fail).
	snoozed := notify.LoadSnoozes(h.root)
	failed = slices.DeleteFunc(failed, func(r health.Result) bool { return snoozed.Active(r.Name, now) })
	recovered = slices.DeleteFunc(recovered, func(name string) bool { return snoozed.Active(name, now) })
	if woken, err := notify.Woken(h.root, now); err == nil {
		for _, name := range woken {
			if off[name] || slices.ContainsFunc(failed, func(r health.Result) bool { return r.Name == name }) {
				continue
			}
			for _, r := range results {
				if r.Name == name && !r.OK() && state.Confirmed(name) {
					failed = append(failed, r)
				}
			}
		}
	}
	if len(failed) > 0 && engineUp {
		var lines []string
		for _, r := range failed {
			lines = append(lines, core.DownLine(r))
		}
		var names []string
		for _, r := range failed {
			names = append(names, r.Name)
		}
		// Buttons into the iPhone app (homelab://): Restart and Show Logs
		// for one app, Open Status for more; they change nothing by themselves.
		h.alert(ctx, "tunnel-watchdog", notify.Message{Title: core.DownTitle, Body: strings.Join(lines, "\n"), Priority: downPriority(failed), Tags: []string{"warning"},
			Actions: notify.DownButtons(names, h.isApp), Checks: names})
	}
	if engineUp {
		h.clearAlerts(results, now)
	}
	if len(recovered) > 0 && engineUp {
		h.alert(ctx, "tunnel-watchdog", notify.Message{Title: "Homelab: recovered", Body: strings.Join(recovered, ", ") + " answering again", Tags: []string{"white_check_mark"}})
	}
	if failing > 0 {
		return fmt.Errorf("%d check(s) failing", failing)
	}
	if !*quiet {
		h.ui.Printf("\n  %s\n", h.ui.Green(fmt.Sprintf("All %d checks passed.", len(results))))
	}
	return nil
}

// appChecks covers every app the homelab runs, so alerts do not depend on
// Uptime Kuma: an unhealthy container, a baseline app that is not running,
// and, for apps without a health check, whether the web page answers on
// this machine. Apps stopped by hand, optional apps not installed,
// and the tunnel without a token are
// left alone. unwell are the running apps failing whose restart may help:
// unhealthy, or their page not answering; missing are those whose container
// is gone (removed outside the homelab, or by a prune). An optional app
// (every app a new household installs) is one of them when the watchdog saw
// it running this week (seen); one never installed is left alone.
func (h *homelab) appChecks(ctx context.Context, containers []docker.Container, env map[string]string, seen health.State) (out []health.Result, unwell, missing []string) {
	st := api.StatusOf(ctx, h.catalog, containers, env, true)
	held := stopped.Load(stopped.Path(h.root))
	local := &http.Client{Timeout: 10 * time.Second}
	for _, s := range st.Apps {
		a, ok := h.catalog.Get(s.ID)
		if !ok || a.Native() != nil {
			continue
		}
		r := health.Result{Name: s.ID, Status: 200}
		switch {
		case s.State == "running" && s.Health == "unhealthy":
			r.Err = fmt.Errorf("container unhealthy")
			unwell = append(unwell, s.ID)
		case s.State == "running" && s.Health == "restarting":
			r.Err = fmt.Errorf("keeps restarting (homelab logs %s says why)", s.ID)
		case s.State == "running" && s.Health == "" && s.URL != "" && !a.Internal():
			if r = health.Check(ctx, local, s.ID, s.URL); !r.OK() {
				unwell = append(unwell, s.ID)
			}
		case s.State == "running" || s.State == "elsewhere":
		case h.catalog.Covered[s.ID] != "":
			// An outside stack does its job: not missed, not restarted.
			// To revisit (Javi, Dec 2): this skips every covered app that
			// isn't running, also one the household started again on
			// purpose beside the stack's own and that then failed.
			continue
		case s.State == "stopped" && s.StoppedWhy != "" && !held.Has(s.ID):
			// It stopped by itself (out of memory, an error, its port
			// taken): an alert, not a restart, which may not help.
			r.Err = fmt.Errorf("stopped: %s", s.StoppedWhy)
		case s.State == "stopped":
			continue // stopped by hand, or on purpose: every service restarts unless stopped
		case a.Optional() || a.Internal():
			continue // stopped or not installed: the user's choice
		case a.ID == tunnelID && env["TUNNEL_TOKEN"] == "":
			continue
		default:
			r.Err = fmt.Errorf("not running")
			if s.State == "missing" {
				missing = append(missing, s.ID)
			}
		}
		// AdGuard Home's page can answer while its DNS does not
		// (dnscheck.go): the DNS is what the house needs.
		if s.ID == adguardID && s.State == "running" && r.OK() {
			var restart bool
			if r, restart = adguardDNSResult(ctx, env, r); restart {
				unwell = append(unwell, s.ID)
			}
		}
		out = append(out, r)
	}
	// Status leaves out an optional app without a container (not
	// installed); one the watchdog saw running this week lost it.
	listed := map[string]bool{}
	for _, s := range st.Apps {
		listed[s.ID] = true
	}
	for _, a := range h.catalog.Apps {
		if a.Optional() && !a.Internal() && a.Native() == nil && !listed[a.ID] && h.catalog.Covered[a.ID] == "" && ranThisWeek(seen, a.ID) {
			out = append(out, health.Result{Name: a.ID, Status: 200, Err: fmt.Errorf("not running")})
			missing = append(missing, a.ID)
		}
	}
	return out, unwell, missing
}

// dumpAgeChecks notices backups that quietly stopped: a running app whose
// newest database dump is over 26 hours old. Apps never dumped yet (backups
// not set up) are left alone.
func (h *homelab) dumpAgeChecks(report *detect.Report, now time.Time) []health.Result {
	var out []health.Result
	for _, a := range h.catalog.Apps {
		if a.Meta.Dump == "" {
			continue
		}
		if st, _ := report.State(a.ID); st != detect.Running {
			continue
		}
		files, _ := filepath.Glob(filepath.Join(h.stagingDir("databases", a.ID), a.ID+"-*.gz"))
		var newest time.Time
		for _, f := range files {
			if fi, err := os.Stat(f); err == nil && fi.ModTime().After(newest) {
				newest = fi.ModTime()
			}
		}
		if newest.IsZero() {
			continue
		}
		r := health.Result{Name: a.ID + " backup", Status: 200}
		if age := now.Sub(newest); age > backup.StaleAfter {
			r.Err = fmt.Errorf("the newest database dump is %.0f hours old; is the backup job running? (homelab schedule status)", age.Hours())
		}
		out = append(out, r)
	}
	return out
}

// duplicatiChecks notices off-site backups that failed or quietly stopped:
// each Duplicati job whose last run failed, or that has not run for over
// a week. Only with Duplicati running and DUPLICATI_PASSWORD set; a job
// never run yet (being set up) is left alone.
func (h *homelab) duplicatiChecks(ctx context.Context, report *detect.Report, env map[string]string, now time.Time) []health.Result {
	if st, _ := report.State("duplicati"); st != detect.Running || env["DUPLICATI_PASSWORD"] == "" {
		return nil
	}
	port := env["DUPLICATI_PORT"]
	if port == "" {
		port = "8200"
	}
	jobs, err := duplicati.Jobs(ctx, "http://127.0.0.1:"+port, env["DUPLICATI_PASSWORD"], now)
	if err != nil {
		return []health.Result{{Name: "duplicati jobs", Err: err}}
	}
	// With Sunday's checks (WithChecks sorts out which failure is a check's).
	jobs = duplicati.WithChecks(jobs, duplicati.LoadChecks(duplicati.CheckPath(h.root)))
	var out []health.Result
	for _, j := range jobs {
		r := health.Result{Name: "duplicati " + j.Name, Status: 200}
		switch j.State {
		case "failed":
			r.Err = fmt.Errorf("the last run failed: %s", duplicati.ShortProblem(j.ErrorMessage))
		case "stale":
			r.Err = fmt.Errorf("no successful run since %s", j.LastFinished.Local().Format("2 January"))
		case "never":
			continue
		}
		// A damaged file: a version may not restore, until a check passes
		// again (later runs leave old files as they are).
		if r.Err == nil && j.CheckProblem != "" {
			r.Err = fmt.Errorf("the check of its backup on %s failed: %s (a version may not restore: open the job in Duplicati, or homelab report for help)", j.Checked.Local().Format("Monday 2 January"), j.CheckProblem)
		}
		out = append(out, r)
	}
	return out
}

// lastingBinary is a path to this CLI that the scheduled jobs can still run
// later. A CLI inside an AppImage (its folder is mounted only while the app
// runs) or a macOS app started from the download folder (moved to a random
// read-only path) is copied to bin/ in the homelab folder first.
func (h *homelab) lastingBinary(bin string) (string, error) {
	if !transientPath(bin, os.Getenv("APPDIR")) {
		return bin, nil
	}
	dst := filepath.Join(h.root, "bin", filepath.Base(bin))
	data, err := os.ReadFile(bin)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return "", err
	}
	tmp := dst + ".new"
	if err := os.WriteFile(tmp, data, 0o755); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, dst); err != nil {
		return "", err
	}
	h.ui.Info("copied the CLI to %s, so the jobs do not depend on the app being open", h.rel(dst))
	return dst, nil
}

// transientPath reports a path that goes away: inside the running
// AppImage (appDir, or its usual mount and extraction folders) or a
// translocated macOS app.
func transientPath(p, appDir string) bool {
	if appDir != "" && strings.HasPrefix(p, strings.TrimSuffix(appDir, "/")+"/") {
		return true
	}
	for _, s := range []string{"/.mount_", "/appimage_extracted_", "/AppTranslocation/"} {
		if strings.Contains(p, s) {
			return true
		}
	}
	return false
}

// publicDNSClient resolves names through Cloudflare's public resolver, so
// checks of public hostnames bypass AdGuard's LAN rewrite.
func publicDNSClient() *http.Client {
	resolver := &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, network, "1.1.1.1:53")
	}}
	dialer := &net.Dialer{Timeout: 10 * time.Second, Resolver: resolver}
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.DialContext = dialer.DialContext
	return &http.Client{Timeout: 20 * time.Second, Transport: tr}
}

// publisherUser is the ntfy account every alert source publishes as.
const publisherUser = "homelab"

// readerUser reads the alert topics for the desktop app's alert list.
const readerUser = "homelab-reader"

// phoneUser is the account the phone's ntfy app subscribes with.
const phoneUser = "phone"

var ntfyTokenRe = regexp.MustCompile(`tk_[A-Za-z0-9]+`)

// ntfyTokenAdd makes an access token for user: ntfy says the new token on
// stderr, which Exec does not keep, so the shell moves it to stdout. The
// label and user are this file's constants.
func ntfyTokenAdd(label, user string) string {
	return "exec ntfy token add --label=" + label + " " + user + " 2>&1"
}

// notify manages ntfy: write grants for the alert topics, and a test message.
func (h *homelab) notify(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return fmt.Errorf("usage: homelab notify setup | homelab notify test [topic] | homelab notify on|off <app> | homelab notify snooze <check> 1h|1d|off")
	}
	switch args[0] {
	case "snooze":
		// One check (as homelab watchdog names it) not alerted about for a
		// while: a failure you already know of.
		if len(args) != 3 {
			return fmt.Errorf("usage: homelab notify snooze <check> 1h|1d|off (the check as homelab watchdog names it)")
		}
		var until time.Time
		if args[2] != "off" {
			d, err := parseFor(args[2])
			if err != nil {
				return err
			}
			until = time.Now().Add(d)
		}
		if err := notify.Snooze(h.root, args[1], until); err != nil {
			return err
		}
		history.SnoozeAlertIn(h.root, args[1], until, h.who())
		if until.IsZero() {
			h.ui.OK("the watchdog alerts about %s again (on its next run, if it still fails)", args[1])
		} else {
			h.ui.OK("no alerts about %s until %s; the watchdog still checks it, and alerts then if it still fails", args[1], until.Local().Format("Mon 2 Jan 15:04"))
		}
		return nil
	case "on", "off":
		if len(args) != 2 {
			return fmt.Errorf("usage: homelab notify %s <app>", args[0])
		}
		a, ok := h.catalog.Get(args[1])
		if !ok {
			return fmt.Errorf("unknown app %q", args[1])
		}
		// Kept in data/alerts-off.json; a list still in .env from before
		// goes there first.
		f, err := envfile.Load(h.envFile)
		if err != nil {
			return err
		}
		if moved, err := notify.CarryQuiet(h.root, f); err != nil {
			return err
		} else if moved {
			if err := f.Save(); err != nil {
				return err
			}
		}
		if err := notify.SetQuiet(h.root, a.ID, args[0] == "off"); err != nil {
			return err
		}
		if args[0] == "off" {
			h.ui.OK("the watchdog no longer alerts about %s (homelab notify on %s)", a.Name(), a.ID)
		} else {
			h.ui.OK("the watchdog alerts about %s again", a.Name())
		}
		return nil
	case "setup":
		fs := newFlags("notify setup")
		apply := applyFlag(fs)
		if _, err := parseFlags(fs, args[1:]); err != nil {
			return err
		}
		client, err := h.docker(ctx)
		if err != nil {
			return err
		}
		containers, err := client.Containers(ctx)
		if err != nil {
			return err
		}
		ctr, ok := runningContainer(detect.Analyze(h.catalog, containers), "ntfy")
		if !ok {
			return fmt.Errorf("ntfy is not running (homelab up starts it)")
		}
		env := h.envMap()
		u := h.ui
		u.Title("ntfy publishers")
		u.Info("user %s may publish to these topics, and nobody else (anonymous write access is removed):", publisherUser)
		for _, t := range notify.Topics {
			u.Info("%s", t)
		}
		if env["NTFY_PUBLISH_TOKEN"] == "" {
			u.Info("create its access token and keep it in .env (NTFY_PUBLISH_TOKEN, NTFY_PUBLISH_AUTH)")
		} else {
			u.Info("keep the access token already in .env")
		}
		u.Info("user %s may read them, for the app's list of recent alerts (NTFY_READ_TOKEN)", readerUser)
		u.Info("user %s may read them, for the phone's ntfy app; its password goes in .env (NTFY_PHONE_PASSWORD)", phoneUser)
		if err := h.goAhead(*apply, "\nSet up the publishers?"); err != nil {
			return err
		}
		// The password is never used (the token is), so it is made inside
		// the container and never seen; an existing user is fine.
		addUser := `NTFY_PASSWORD="$(head -c 24 /dev/urandom | base64)" exec ntfy user add ` + publisherUser
		if _, err := client.Exec(ctx, ctr.Name, "sh", "-c", addUser); err != nil && !strings.Contains(err.Error(), "exists") {
			return fmt.Errorf("adding the %s user: %w", publisherUser, err)
		}
		for _, t := range notify.Topics {
			if _, err := client.Exec(ctx, ctr.Name, "ntfy", "access", publisherUser, t, "write-only"); err != nil {
				return fmt.Errorf("granting %s: %w", t, err)
			}
			_, _ = client.Exec(ctx, ctr.Name, "ntfy", "access", "--reset", "*", t)
		}
		u.OK("%s may publish to %d topic(s); anonymous write access removed", publisherUser, len(notify.Topics))
		addReader := `NTFY_PASSWORD="$(head -c 24 /dev/urandom | base64)" exec ntfy user add ` + readerUser
		if _, err := client.Exec(ctx, ctr.Name, "sh", "-c", addReader); err != nil && !strings.Contains(err.Error(), "exists") {
			return fmt.Errorf("adding the %s user: %w", readerUser, err)
		}
		for _, t := range notify.Topics {
			if _, err := client.Exec(ctx, ctr.Name, "ntfy", "access", readerUser, t, "read-only"); err != nil {
				return fmt.Errorf("granting %s read access to %s: %w", readerUser, t, err)
			}
		}
		if env["NTFY_READ_TOKEN"] == "" {
			out, err := client.Exec(ctx, ctr.Name, "sh", "-c", ntfyTokenAdd("homelab-app", readerUser))
			readToken := ntfyTokenRe.FindString(string(out))
			if err != nil || readToken == "" {
				return fmt.Errorf("creating the reader's access token: %v", err)
			}
			f, err := envfile.Load(h.envFile)
			if err != nil {
				return err
			}
			f.Set("NTFY_READ_TOKEN", readToken)
			if err := f.Save(); err != nil {
				return err
			}
		}
		u.OK("%s may read the alert topics (NTFY_READ_TOKEN)", readerUser)
		if err := h.ntfyPhoneUser(ctx, client, ctr.Name, env["NTFY_PHONE_PASSWORD"]); err != nil {
			return err
		}
		token := env["NTFY_PUBLISH_TOKEN"]
		if token == "" {
			out, err := client.Exec(ctx, ctr.Name, "sh", "-c", ntfyTokenAdd("homelab", publisherUser))
			if token = ntfyTokenRe.FindString(string(out)); err != nil || token == "" {
				return fmt.Errorf("creating the access token: %v", err)
			}
			f, err := envfile.Load(h.envFile)
			if err != nil {
				return err
			}
			f.Set("NTFY_PUBLISH_TOKEN", token)
			f.Set("NTFY_PUBLISH_AUTH", notify.AuthParam(token))
			if err := f.Save(); err != nil {
				return err
			}
			u.OK("access token saved in .env (NTFY_PUBLISH_TOKEN, NTFY_PUBLISH_AUTH)")
		}
		if c, err := h.duplicatiLogin(ctx); err == nil {
			if err := h.duplicatiAlerts(ctx, c, h.envMap(), true); err != nil {
				u.Warn("Duplicati alerts: %v", err)
			}
		} else {
			u.Info("Duplicati alerts: not now (%v); homelab duplicati setup adds them", err)
		}
		kuma := "Give Uptime Kuma the token too (docs/Monitoring.md)."
		if env["HOMELAB_DOMAIN"] != "" {
			kuma = "Give Uptime Kuma the token too (docs/Monitoring.md); then homelab domain setup publishes ntfy."
		}
		u.Printf("\n  %s\n  %s\n", u.Dim("On the phone: the ntfy app › Settings › Users › add "+h.ntfyPhoneAddress(env)+", user "+phoneUser+", and the password from the app's Settings › ntfy phone password › Copy; then subscribe to the topics."),
			u.Dim(kuma))
		return nil
	case "test":
		topic := "tunnel-watchdog"
		if len(args) > 1 {
			topic = args[1]
		}
		if err := h.ntfy().Publish(ctx, topic, notify.Message{Title: "Homelab test", Body: "If you can read this, alerts on " + topic + " work."}); err != nil {
			return err
		}
		h.ui.OK("sent a test message to %s", topic)
		return nil
	}
	return fmt.Errorf("unknown notify command %q (setup, test)", args[0])
}

func jobs() []schedule.Job { return schedule.Jobs() }

func (h *homelab) scheduler() (schedule.Scheduler, error) { return schedule.For(h.host) }

func lingering() bool { return schedule.Lingering() }

// ntfyPhoneAddress is where a phone's ntfy app finds the homelab's ntfy: its
// name on the domain, else its address on the tailnet (Home mode), else
// where to find that once the tailnet addresses are set up.
func (h *homelab) ntfyPhoneAddress(env map[string]string) string {
	if addr := h.householdAddress("ntfy", env); addr != "" {
		return addr
	}
	return "ntfy's address on your tailnet (Status shows it once Setup › Addresses on your tailnet is done)"
}

// householdAddress is where the household's phones and computers open an
// app: its name on the domain, else its address on the tailnet (Home
// mode); "" before either is set up.
func (h *homelab) householdAddress(id string, env map[string]string) string {
	a, ok := h.catalog.Get(id)
	if !ok {
		return ""
	}
	if dom := env["HOMELAB_DOMAIN"]; dom != "" {
		return "https://" + a.Subdomain() + "." + dom
	}
	if host := env["TAILSCALE_HOST"]; host != "" {
		for _, r := range tailnet.Routes([]*catalog.App{a}, compose.MapLookup(env)) {
			return "https://" + tailnet.Address(host, r.Port)
		}
	}
	return ""
}

// loginName is the account loginctl enable-linger needs: $USER, else the
// account the homelab runs as (USER is unset under sudo -i and some shells).
func loginName() string {
	if name := os.Getenv("USER"); name != "" {
		return name
	}
	if me, err := user.Current(); err == nil {
		return me.Username
	}
	return "$USER"
}

// schedule installs, shows, or removes the scheduled jobs.
func (h *homelab) schedule(_ context.Context, args []string) error {
	if len(args) == 0 {
		args = []string{"status"}
	}
	fs := newFlags("schedule")
	apply := applyFlag(fs)
	if _, err := parseFlags(fs, args[1:]); err != nil {
		return err
	}
	l, err := h.scheduler()
	if err != nil {
		return err
	}
	u := h.ui
	switch args[0] {
	case "status":
		u.Title("Scheduled jobs")
		var rows [][]string
		for _, j := range jobs() {
			s := l.Status(j.Label)
			state := u.Yellow("not installed")
			switch {
			case s.Installed && h.quitted():
				state = u.Yellow("stopped by homelab quit until the next login (homelab resume)")
			case s.Loaded:
				state = u.Green("installed")
				if s.LastExit != "" && s.LastExit != "0" && !strings.Contains(s.LastExit, "never") {
					state = u.Red("last run failed (" + s.LastExit + ")")
				}
			case s.Installed:
				state = u.Yellow("present, not loaded")
			}
			rows = append(rows, []string{j.Label, j.When(), state, u.Dim(j.Description)})
		}
		u.Table(nil, rows)
		u.Printf("\n  %s\n", u.Dim("Logs: "+h.rel(h.logsDir())+"/<job>.log"))
		if h.host.Scheduler == "systemd" && !lingering() {
			u.Printf("  %s\n", u.Yellow("Jobs run only while you are logged in: loginctl enable-linger "+loginName()))
		}
		return nil
	case "install":
		bin, err := os.Executable()
		if err != nil {
			return err
		}
		bin, _ = filepath.EvalSymlinks(bin)
		if bin, err = h.lastingBinary(bin); err != nil {
			return err
		}
		// On a Mac with Homelab Wizard installed, the agent runs from the
		// app's own agent bundle, whichever homelab ran this (a git
		// checkout's ./homelab too), so Login Items shows it as Homelab
		// Wizard with the app's icon.
		if agent := schedule.AgentBinary(); agent != "" {
			bin = agent
		}
		home, _ := os.UserHomeDir()
		path := h.host.JobPath(home)
		u.Title("Install scheduled jobs")
		for _, j := range jobs() {
			u.Info("%s: %s, %s", j.Label, j.When(), j.Description)
		}
		u.Info("runs %s from %s", h.rel(bin), h.root)
		if err := h.goAhead(*apply, "\nInstall?"); err != nil {
			return err
		}
		if err := h.makeLogsDir(); err != nil {
			return err
		}
		for _, j := range jobs() {
			if err := l.InstallJob(j, bin, h.root, h.logsDir(), path); err != nil {
				return err
			}
			u.OK("%s", j.Label)
		}
		// The separate jobs older versions installed, now the agent's work.
		for _, label := range schedule.Legacy {
			if l.Status(label).Installed {
				if err := l.Remove(label); err == nil {
					u.OK("removed %s (the agent does its work now)", label)
				}
			}
		}
		// Jobs an older version installed under names no longer used.
		if ld, ok := l.(schedule.Launchd); ok {
			for _, label := range ld.Stale(jobs()) {
				if err := ld.Remove(label); err == nil {
					u.OK("removed the old job %s", label)
				}
			}
		}
		if h.host.Scheduler == "systemd" && !lingering() {
			u.Warn("to run the jobs at boot and after you log out: loginctl enable-linger %s", loginName())
		}
		return nil
	case "remove":
		u.Title("Remove scheduled jobs")
		for _, j := range jobs() {
			u.Info("%s: %s", j.Label, j.Description)
		}
		u.Info("the apps keep running; they just won't start after a restart, be backed up nightly, or be watched (homelab schedule install puts the jobs back)")
		if err := h.goAhead(*apply, "\nRemove?"); err != nil {
			return err
		}
		for _, j := range jobs() {
			if err := l.Remove(j.Label); err != nil {
				return err
			}
			u.OK("removed %s", j.Label)
		}
		for _, label := range schedule.Legacy {
			if l.Status(label).Installed {
				_ = l.Remove(label)
			}
		}
		return nil
	}
	return fmt.Errorf("unknown schedule command %q (install, status, remove)", args[0])
}

// ntfyPhoneUser makes the phone's ntfy account, read-only on the alert
// topics. A new password is generated and kept in .env; it reaches ntfy
// through docker's environment, never a command line. An account made by
// hand before gets the generated password.
func (h *homelab) ntfyPhoneUser(ctx context.Context, client *docker.Client, ctr, password string) error {
	isNew := password == ""
	if isNew {
		var err error
		if password, err = envfile.NewSecret("NTFY_PHONE_PASSWORD"); err != nil {
			return err
		}
	}
	os.Setenv("NTFY_PASSWORD", password)
	defer os.Unsetenv("NTFY_PASSWORD")
	if _, err := client.ExecEnv(ctx, ctr, []string{"NTFY_PASSWORD"}, "ntfy", "user", "add", phoneUser); err != nil {
		if !strings.Contains(err.Error(), "exists") {
			return fmt.Errorf("adding the %s user: %w", phoneUser, err)
		}
		if isNew {
			if _, err := client.ExecEnv(ctx, ctr, []string{"NTFY_PASSWORD"}, "ntfy", "user", "change-pass", phoneUser); err != nil {
				return fmt.Errorf("setting the %s user's password: %w", phoneUser, err)
			}
		}
	}
	for _, t := range notify.Topics {
		if _, err := client.Exec(ctx, ctr, "ntfy", "access", phoneUser, t, "read-only"); err != nil {
			return fmt.Errorf("granting %s read access to %s: %w", phoneUser, t, err)
		}
	}
	if isNew {
		f, err := envfile.Load(h.envFile)
		if err != nil {
			return err
		}
		f.Set("NTFY_PHONE_PASSWORD", password)
		if err := f.Save(); err != nil {
			return err
		}
	}
	h.ui.OK("%s may read the alert topics; its password is in .env (NTFY_PHONE_PASSWORD)", phoneUser)
	return nil
}

// kopiaRestoreTest is autoRestoreTest for Kopia, the second engine: the
// same kind of sample from data/appdata, each file found in Kopia's newest
// snapshot of it and restored into recovery-staging/restore-test, then
// checked against the live files and recorded as Kopia's.
func (h *homelab) kopiaRestoreTest(ctx context.Context) error {
	env := h.envMap()
	port := env["KOPIA_PORT"]
	if port == "" {
		port = "51515"
	}
	c := kopia.New("http://127.0.0.1:"+port, env["KOPIA_SERVER_PASSWORD"])
	started := time.Now()
	run := backup.RestoreRun{When: started, Engine: "kopia", Job: "Kopia"}
	failed := func(err error) error {
		run.Seconds, run.Summary = secondsSince(started), "Kopia's restore failed: "+err.Error()
		h.recordRestore(run)
		return err
	}
	h.ui.Step(1, 3, "Picking files to test")
	original := appdata.Dir(h.root)
	files, err := backup.SampleFiles(original, 12, time.Now(), rand.New(rand.NewSource(time.Now().UnixNano())), "duplicati", "kopia") // #nosec G404 -- picks which backed-up files to test, nothing secret
	if err != nil {
		return err
	}
	if len(files) < 2 {
		return fmt.Errorf("data/appdata has too few settled files to test a restore with yet")
	}
	snap, err := c.Latest(ctx, "/source/appdata")
	if err != nil {
		return failed(err)
	}
	staging := h.stagingDir("restore-test")
	if err := clearRestore(staging); err != nil {
		return err
	}
	h.ui.Step(2, 3, "Kopia restores %d files", len(files))
	h.ui.Info("restoring %d file(s) from Kopia's snapshot of %s into %s", len(files), snap.StartTime.Local().Format("2 January 15:04"), h.rel(staging))
	for _, f := range files {
		obj, err := c.Find(ctx, snap.RootID, f)
		if err != nil {
			return failed(err)
		}
		// Kopia writes the file; the folders it goes in are made here, and
		// are Kopia's account's when this runs as root.
		dir := filepath.Dir(filepath.Join(staging, filepath.FromSlash(f)))
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
		if os.Geteuid() == 0 {
			uid, _ := strconv.Atoi(env["PUID"])
			gid, _ := strconv.Atoi(env["PGID"])
			for d := dir; strings.HasPrefix(d, staging); d = filepath.Dir(d) {
				_ = os.Lchown(d, uid, gid)
			}
		}
		if err := c.Restore(ctx, obj, "/staging/restore-test/"+f, 5*time.Minute); err != nil {
			return failed(err)
		}
	}
	h.ui.Step(3, 3, "Comparing them with the originals")
	if err := h.checkRestore(staging, original, 0, started, run); err != nil {
		h.ui.Info("the restored files stay in %s for a look", h.rel(staging))
		return err
	}
	return clearRestore(staging)
}
