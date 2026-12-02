// Package verdict says in one answer whether the homelab is all right: the
// worst thing that is true, and the checks behind it. It reads nothing
// itself. Judge turns what the caller read (Status, the watchdog's last run,
// the backups, the disks, the machine) into the list of checks that apply to
// this machine, so every screen says the same and none works out the rules
// again.
package verdict

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/api"
	"github.com/Snooper42/homelab-wizard/internal/backup"
	"github.com/Snooper42/homelab-wizard/internal/diskspace"
	"github.com/Snooper42/homelab-wizard/internal/duplicati"
	"github.com/Snooper42/homelab-wizard/internal/health"
	"github.com/Snooper42/homelab-wizard/internal/outside"
	"github.com/Snooper42/homelab-wizard/internal/stopped"
)

// The verdicts, worst first.
const (
	Down = "down" // an app you want running is not, or the container runtime is stopped
	Look = "look" // everything runs, but a check needs a look
	Good = "good"
)

// A check's state.
const (
	OK   = "ok"
	Warn = "warn"
	Bad  = "bad"
	Note = "note" // only said, or could not be read: never counted as passing
)

// What a check's button does.
const (
	Flow     = "flow"     // an action, with its preview and its own check after
	Settings = "settings" // opens Settings at Target
	Drawer   = "drawer"   // opens another drawer
)

// Health is the answer.
type Health struct {
	Machine  Machine `json:"machine"`
	Verdict  string  `json:"verdict"`
	Headline string  `json:"headline"`
	Counts   Counts  `json:"counts"`
	// Checks are those that apply to this machine: failing first, then
	// notes, then passing.
	Checks []Check `json:"checks"`
}

// Machine is the machine the homelab runs on.
type Machine struct {
	Name string `json:"name"` // its own name
	Word string `json:"word"` // how sentences refer to it: "this Mac"
}

// Counts are the checks that count: "3 of 7 need a look".
type Counts struct {
	Failing int `json:"failing"`
	Total   int `json:"total"`
}

// Check is one line of the Status drawer.
type Check struct {
	ID    string   `json:"id"`
	Label string   `json:"label"`
	State string   `json:"state"`
	Value string   `json:"value"`
	Why   []string `json:"why"`
	Fix   *Fix     `json:"fix"`
	// Counts: one of the checks the verdict counts (a note never is).
	Counts bool `json:"counts"`
	// Apps are the apps it is about, by ID, for their tiles; Outside names
	// a watched stack's services as "project/service".
	Apps    []string `json:"apps,omitempty"`
	Outside []string `json:"outside,omitempty"`
}

// Fix is a check's one button.
type Fix struct {
	Label  string `json:"label"`
	Kind   string `json:"kind"`
	Target string `json:"target"`
}

// In is what the caller read.
type In struct {
	Now     time.Time
	Machine Machine
	// Runtime is the container runtime's name, RuntimeUp whether it
	// answers, StartRuntime how to start it, and CanStart whether the
	// homelab can start it (an app of this machine, not a system service).
	Runtime, StartRuntime string
	RuntimeUp, CanStart   bool
	// Status is read only while the runtime is up.
	Status   api.Status
	Names    map[string]string // the catalog's apps by ID
	Covered  map[string]string // the apps an outside stack covers, with its name
	Watchdog health.State
	Backups  backup.Overview
	// Jobs are Duplicati's, read when Duplicati runs; JobsErr says why they
	// could not be. Gaps are what no job copies.
	DuplicatiUp bool
	Jobs        []duplicati.Job
	JobsErr     error
	Gaps        []duplicati.Gap
	// BackupsLeave: the folder Duplicati's "file" jobs write to is on
	// another drive, or one that syncs to a cloud.
	BackupsLeave bool
	PhotosEmpty  bool // Immich's folder holds nothing to copy yet
	Disks        []diskspace.Volume
	TimeZone     string
	// HasBattery is a machine that can run on battery, OnBattery that it
	// does now.
	HasBattery, OnBattery bool
	// Drive is the external drive the media library is on ("" for none).
	Drive        string
	DriveMounted bool
}

// justStarted is how long an app's page may take to answer after a start.
const justStarted = 2 * time.Minute

// Judge is the answer for what was read.
func Judge(in In) Health {
	var checks []Check
	add := func(c Check, applies bool) {
		if !applies {
			return
		}
		if c.State == Note {
			c.Counts = false
		}
		if c.Why == nil {
			c.Why = []string{}
		}
		checks = append(checks, c)
	}
	if in.RuntimeUp {
		add(apps(in), true)
	} else {
		add(runtimeDown(in), true)
	}
	add(backupsRunning(in))
	add(restoreTested(in))
	add(offsite(in))
	add(photos(in))
	add(duplicates(in))
	add(drive(in))
	add(power(in))
	add(awake(in))
	add(storage(in))
	add(timeZone(in))

	h := Health{Machine: in.Machine, Verdict: Good, Headline: "All good"}
	rank := map[string]int{Bad: 0, Warn: 1, Note: 2, OK: 3}
	slices.SortStableFunc(checks, func(a, b Check) int { return rank[a.State] - rank[b.State] })
	h.Checks = checks
	for _, c := range checks {
		if !c.Counts {
			continue
		}
		h.Counts.Total++
		if c.State == OK {
			continue
		}
		h.Counts.Failing++
		if c.State == Bad {
			h.Verdict = Down
		} else if h.Verdict == Good {
			h.Verdict = Look
		}
	}
	switch h.Verdict {
	case Down:
		h.Headline = checks[0].Value // Bad sorts first
	case Look:
		h.Headline = "Needs a look"
	}
	return h
}

func runtimeDown(in In) Check {
	c := Check{ID: "runtime", Label: in.Runtime, State: Bad, Value: in.Runtime + " is not running", Counts: true,
		Why: []string{"Every app runs in it, so none can start until it does."}}
	if in.CanStart {
		c.Fix = &Fix{"Start", Flow, "start-runtime"}
	} else if in.StartRuntime != "" {
		c.Why = append(c.Why, "To start it: "+in.StartRuntime+".")
	}
	return c
}

// trouble is why an app counts as down; "" when it doesn't. It follows the
// watchdog's rules (cmd/homelab's appChecks): what a person stopped, or what
// is paused, starting or covered by an outside stack, isn't down.
func trouble(a api.AppStatus, in In) string {
	if a.CoveredBy != "" && a.State != "running" {
		return ""
	}
	if a.Health == "native" || slices.Contains(in.Status.BatteryPaused, a.ID) {
		return ""
	}
	switch a.State {
	case "running":
		switch {
		case a.Health == "unhealthy":
			return "running, but not well"
		case a.Health == "restarting":
			return "keeps restarting"
		case a.Health == "starting" || a.NotAnswering == "":
			return ""
		}
		if since, err := time.Parse(time.RFC3339, a.Since); err == nil && in.Now.Sub(since) < justStarted {
			return ""
		}
		return "not answering: " + a.NotAnswering
	case "stopped":
		if a.WaitingFor != "" {
			return ""
		}
		s, held := in.Status.Stopped[a.ID]
		if held && s.Why == stopped.KeptRestarting {
			return "stopped, because it kept restarting"
		}
		if held || a.StoppedWhy == "" {
			return ""
		}
		return "stopped: " + a.StoppedWhy
	case "missing":
		// The tunnel is the domain's: without its token there is none to run.
		if a.ID == "cloudflared" {
			return ""
		}
		return "has no container"
	}
	return ""
}

func apps(in In) Check {
	c := Check{ID: "apps", Label: "Apps running", State: OK, Counts: true}
	running, total := 0, 0
	listed := map[string]bool{}
	var down []string
	for _, a := range in.Status.Apps {
		listed[a.ID] = true
		if a.CoveredBy != "" && a.State != "running" {
			continue
		}
		total++
		if a.State == "running" || a.State == "elsewhere" {
			running++
		}
		if why := trouble(a, in); why != "" {
			down, c.Apps = append(down, a.Name), append(c.Apps, a.ID)
			c.Why = append(c.Why, a.Name+": "+why+".")
		}
	}
	// An optional app whose container went away isn't in Status: the
	// watchdog saw it running this week, and misses it.
	var gone []string
	for id := range in.Watchdog.Failing {
		if name := in.Names[id]; name != "" && !listed[id] && in.Covered[id] == "" {
			gone = append(gone, id)
		}
	}
	slices.Sort(gone)
	for _, id := range gone {
		total++
		down, c.Apps = append(down, in.Names[id]), append(c.Apps, id)
		c.Why = append(c.Why, in.Names[id]+": its container is gone.")
	}
	var stackLines []string
	for _, v := range in.Status.Outside {
		for _, s := range v.Containers {
			switch s.State {
			case outside.Running, outside.Starting, outside.KeptStopped:
				continue
			}
			down, c.Outside = append(down, title(s.Service)), append(c.Outside, v.Project+"/"+s.Service)
			c.Why = append(c.Why, v.Name+"'s "+s.Service+": "+s.Problem+".")
		}
		// Its mounts, jobs and addresses, as the watchdog last found them.
		for _, name := range v.Checks {
			if _, failing := in.Watchdog.Failing[name]; failing {
				line := name
				if p := in.Watchdog.Problems[name]; p != "" {
					line += ": " + p
				}
				stackLines = append(stackLines, line+".")
			}
		}
	}
	c.Why = append(c.Why, stackLines...)
	switch {
	case len(down) == 1:
		c.State, c.Value = Bad, down[0]+" is down"
	case len(down) > 1:
		c.State, c.Value = Bad, fmt.Sprintf("%d apps are down", len(down))
	case len(stackLines) > 0:
		c.State, c.Value = Warn, plural(len(stackLines), "watched check", "watched checks")+" failing"
	default:
		c.Value = fmt.Sprintf("%d of %d", running, total)
	}
	switch {
	case len(c.Apps) > 0:
		c.Fix = &Fix{"Restart", Flow, "restart-apps"}
	case c.State != OK:
		c.Fix = &Fix{"Check again", Flow, "recheck"} // a watched stack is never restarted
	}
	return c
}

// backedUp are the copies that should be there: not one of an app that is
// stopped or covered (nothing new to copy), nor one waiting for its drive.
func backedUp(in In) (late []string, some bool) {
	state := map[string]api.AppStatus{}
	for _, a := range in.Status.Apps {
		state[a.ID] = a
	}
	for _, k := range in.Backups.Copies {
		if k.Count > 0 {
			some = true
		}
		if k.State != "stale" && k.State != "none" {
			continue
		}
		if a, ok := state[k.App]; ok && a.State != "running" {
			continue
		}
		late = append(late, k.Name)
	}
	return late, some
}

// lastBackup is when the newest app's copy was made. The overview's own last
// run also counts the copy of .env, which changes at other times.
func lastBackup(in In) time.Time {
	var newest time.Time
	for _, k := range in.Backups.Copies {
		if k.Newest.After(newest) {
			newest = k.Newest
		}
	}
	if newest.IsZero() {
		return in.Backups.LastRun
	}
	return newest
}

func backupsRunning(in In) (Check, bool) {
	c := Check{ID: "backups", Label: "Backups running", State: OK, Counts: true, Fix: &Fix{"Check again", Flow, "recheck"}}
	late, some := backedUp(in)
	switch {
	case !some:
		c.State, c.Value = Warn, "Never"
		c.Why = []string{"The nightly backup hasn't copied anything yet."}
	case in.Now.Sub(lastBackup(in)) > backup.StaleAfter:
		c.State, c.Value = Warn, "Last ran "+when(lastBackup(in), in.Now)
		c.Why = []string{"The nightly backup didn't run last night."}
	case in.RuntimeUp && len(late) > 0:
		c.State, c.Value = Warn, plural(len(late), "app", "apps")+" not copied"
		c.Why = []string{"Last night's copy is missing for " + strings.Join(late, ", ") + "."}
	default:
		c.Value = "Last ran " + when(lastBackup(in), in.Now)
	}
	return c, true
}

func restoreTested(in In) (Check, bool) {
	last := in.Backups.RestoreTest.LastTest
	c := Check{ID: "restore-tested", Label: "Backups tested", State: OK, Counts: true, Fix: &Fix{"Test again", Flow, "restore-test"}}
	if l := in.Backups.RestoreTest.LastKopiaTest; l.After(last) {
		last = l
	}
	newest := in.Backups.RestoreTest.History
	switch {
	case len(newest) > 0 && !newest[len(newest)-1].Passed:
		c.State, c.Value = Warn, "Failed"
		c.Why = []string{"The last restore test didn't pass."}
	case last.IsZero():
		c.State, c.Value, c.Fix.Label = Warn, "Never", "Test a restore"
		c.Why = []string{"No backup has been opened to prove it works."}
	case in.Now.Sub(last) > 30*24*time.Hour:
		c.State, c.Value = Warn, when(last, in.Now)
		c.Why = []string{"The last test is more than 30 days old."}
	default:
		c.Value = when(last, in.Now)
	}
	return c, true
}

// offsite is whether a copy leaves this machine: Duplicati's finished jobs to
// a cloud or a server, or to a folder on another drive.
func offsite(in In) (Check, bool) {
	c := Check{ID: "offsite", Label: "Offsite copy", State: OK, Value: "On", Counts: true, Fix: &Fix{"Check again", Flow, "recheck"}}
	left := func(j duplicati.Job) bool {
		return !j.LastFinished.IsZero() && (j.Target != "" && j.Target != "file" || j.Target == "file" && in.BackupsLeave)
	}
	switch {
	case in.DuplicatiUp && in.JobsErr == nil && slices.ContainsFunc(in.Jobs, left):
	case in.JobsErr != nil || in.Backups.Kopia != nil:
		c.State, c.Value = Note, "Can't tell"
		c.Why = []string{"The backup program couldn't be asked where its copies go."}
	default:
		c.State, c.Value, c.Fix = Warn, "None", &Fix{"Set up", Settings, "backups"}
		c.Why = []string{"Every copy is on " + in.Machine.Word + ". If its disk fails, the backups go with it."}
	}
	return c, true
}

func photos(in In) (Check, bool) {
	i := slices.IndexFunc(in.Status.Apps, func(a api.AppStatus) bool { return a.ID == "immich-server" })
	if i < 0 || in.Status.Apps[i].CoveredBy != "" {
		return Check{}, false
	}
	c := Check{ID: "photos", Label: "Photos protected", State: OK, Value: "In the backup", Counts: true, Apps: []string{"immich-server"}, Fix: &Fix{"Check again", Flow, "recheck"}}
	copied := slices.ContainsFunc(in.Jobs, func(j duplicati.Job) bool {
		return strings.EqualFold(j.Name, "Homelab Photos") || slices.ContainsFunc(j.Sources, func(s string) bool { return strings.HasPrefix(s, "/source/immich") })
	})
	gap := slices.ContainsFunc(in.Gaps, func(g duplicati.Gap) bool { return g.Job == "Homelab Photos" })
	switch {
	case in.JobsErr != nil:
		c.State, c.Value = Note, "Can't tell"
		c.Why = []string{"Duplicati couldn't be asked which folders it copies."}
	case copied:
	case gap || !in.DuplicatiUp && !in.PhotosEmpty:
		c.State, c.Value, c.Fix = Warn, "Not backed up", &Fix{"Add photos", Flow, "backup-photos"}
		c.Why = []string{"Immich's photos are in no backup job."}
	default:
		c.State, c.Value = Note, "No photos yet"
	}
	return c, true
}

// duplicates applies where an outside stack covers an app: none of the
// homelab's copies should run beside it.
func duplicates(in In) (Check, bool) {
	c := Check{ID: "duplicates", Label: "No duplicates", State: OK, Value: "None", Counts: true, Fix: &Fix{"Check again", Flow, "recheck"}}
	covers := false
	for _, a := range in.Status.Apps {
		if a.CoveredBy == "" {
			continue
		}
		covers = true
		if a.State == "running" {
			c.Apps = append(c.Apps, a.ID)
			c.Why = append(c.Why, a.Name+" runs here and in "+a.CoveredBy+".")
		}
	}
	if len(c.Apps) > 0 {
		c.State, c.Value, c.Fix = Warn, "Installed twice", &Fix{"Hide copies", Flow, "stop-duplicates"}
	}
	return c, covers
}

func drive(in In) (Check, bool) {
	c := Check{ID: "drive", Label: "External drive", State: OK, Value: "Connected", Counts: true}
	if !in.DriveMounted {
		c.State, c.Value = Warn, "Not connected"
		c.Why = []string{in.Drive + " isn't plugged in. Apps that use it wait for it."}
	}
	return c, in.Drive != ""
}

func power(in In) (Check, bool) {
	c := Check{ID: "power", Label: "On power", State: OK, Value: "Plugged in", Counts: true}
	if in.OnBattery {
		c.State, c.Value = Warn, "On battery"
		c.Why = []string{"The apps stop when the battery runs out."}
	}
	return c, in.HasBattery
}

// awake applies to a machine with a battery, which may sleep: it looks at
// whether the last nightly backup was missed. A sleep that missed nothing
// leaves no trace to read.
func awake(in In) (Check, bool) {
	c := Check{ID: "awake", Label: "Awake at night", State: OK, Value: "Yes", Counts: true}
	if !lastBackup(in).IsZero() && in.Now.Sub(lastBackup(in)) > backup.StaleAfter {
		c.State, c.Value = Warn, "Missed a backup"
		c.Why = []string{"The last backup was " + when(lastBackup(in), in.Now) + ". It may have been asleep: apps and backups stop while it sleeps."}
	}
	return c, in.HasBattery && !lastBackup(in).IsZero()
}

func storage(in In) (Check, bool) {
	c := Check{ID: "storage", Label: "Storage", State: OK, Counts: true, Fix: &Fix{"See details", Drawer, "storage"}}
	if len(in.Disks) == 0 {
		c.State, c.Value = Note, "Can't tell"
		return c, true
	}
	c.Value = diskspace.Size(in.Disks[0].Free) + " free" // the homelab folder's disk
	for _, v := range in.Disks {
		if v.Low() {
			c.State, c.Value = Warn, "Nearly full"
			c.Why = append(c.Why, v.Label()+": "+diskspace.Size(v.Free)+" free.")
		}
	}
	return c, true
}

// timeZone is a note, only where the clock is on UTC: apps and the nightly
// jobs go by it.
func timeZone(in In) (Check, bool) {
	utc := in.TimeZone == "" || slices.Contains([]string{"UTC", "Etc/UTC", "Etc/UCT"}, in.TimeZone)
	return Check{ID: "time-zone", Label: "Time zone", State: Note, Value: "UTC", Fix: &Fix{"Open settings", Settings, "TZ"},
		Why: []string{"The nightly jobs and the apps' clocks go by UTC, not your time."}}, utc
}

// title is a service's name as a headline says it: "plex" is Plex.
func title(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

func plural(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}

// when says a time plainly: "3:30 AM" today, "yesterday, 3:30 AM", "Nov 26".
func when(t, now time.Time) string {
	t = t.In(now.Location())
	day := func(x time.Time) string { return x.Format("2006-01-02") }
	switch day(t) {
	case day(now):
		return t.Format("3:04 PM")
	case day(now.AddDate(0, 0, -1)):
		return "yesterday, " + t.Format("3:04 PM")
	}
	return t.Format("Jan 2")
}
