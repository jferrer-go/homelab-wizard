package verdict

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/api"
	"github.com/Snooper42/homelab-wizard/internal/backup"
	"github.com/Snooper42/homelab-wizard/internal/diskspace"
	"github.com/Snooper42/homelab-wizard/internal/duplicati"
	"github.com/Snooper42/homelab-wizard/internal/health"
	"github.com/Snooper42/homelab-wizard/internal/outside"
	"github.com/Snooper42/homelab-wizard/internal/stopped"
)

var now = time.Date(2026, 12, 2, 12, 0, 0, 0, time.UTC)

// server is a rented Linux server: no battery, its clock on UTC, a media
// stack of its own beside the homelab, and three backup risks.
func server() In {
	return In{Now: now, Machine: Machine{"attic", "this machine"}, Runtime: "Docker Engine", StartRuntime: "sudo systemctl enable --now docker", RuntimeUp: true,
		Names:   map[string]string{"immich-server": "Immich", "adguard-home": "AdGuard Home", "seerr": "Seerr", "radarr": "Radarr", "wallos": "Wallos"},
		Covered: map[string]string{"seerr": "Films", "radarr": "Films", "cloudflared": "Films"},
		Status: api.Status{
			Apps: []api.AppStatus{
				{ID: "immich-server", Name: "Immich", State: "running", Health: "healthy"},
				{ID: "duplicati", Name: "Duplicati", State: "running"},
				{ID: "adguard-home", Name: "AdGuard Home", State: "stopped"},
				{ID: "seerr", Name: "Seerr", State: "stopped", StoppedWhy: "it quit with an error", CoveredBy: "Films"},
				{ID: "cloudflared", Name: "Cloudflare Tunnel", State: "missing", CoveredBy: "Films"},
			},
			Stopped: stopped.Record{"adguard-home": {Since: now}, "seerr": {Since: now, Why: stopped.KeptRestarting}},
			Outside: []outside.View{{Name: "Films", Project: "films", Checks: []string{"Films: mount"},
				Containers: []outside.ContainerView{{Service: "plex", State: outside.Running}, {Service: "kometa", State: outside.KeptStopped}}}},
		},
		Watchdog: health.State{Failing: map[string]time.Time{"radarr": now}, Problems: map[string]string{"radarr": "not running"}},
		Backups: backup.Overview{LastRun: now.Add(-8 * time.Hour), Copies: []backup.Copy{
			{Name: "Immich", App: "immich-server", State: "fresh", Count: 3}, {Name: "Seerr", App: "seerr", State: "stale", Count: 2}}},
		DuplicatiUp: true, Gaps: []duplicati.Gap{{Name: "Photos (Immich)", Job: "Homelab Photos"}},
		Disks:    []diskspace.Volume{{Names: []string{"homelab folder"}, Free: 3 << 40, Total: 4 << 40}},
		TimeZone: "UTC"}
}

// laptop is a Mac laptop at home with everything in order.
func laptop() In {
	return In{Now: now, Machine: Machine{"Sam's MacBook", "this Mac"}, Runtime: "OrbStack", StartRuntime: "open OrbStack", RuntimeUp: true, CanStart: true,
		Names:  map[string]string{"immich-server": "Immich"},
		Status: api.Status{Apps: []api.AppStatus{{ID: "immich-server", Name: "Immich", State: "running"}, {ID: "duplicati", Name: "Duplicati", State: "running"}}},
		Backups: backup.Overview{LastRun: now.Add(-8 * time.Hour), Copies: []backup.Copy{{Name: "Immich", App: "immich-server", State: "fresh", Count: 1}},
			RestoreTest: backup.RestoreLog{LastTest: now.AddDate(0, 0, -3)}},
		DuplicatiUp: true, Jobs: []duplicati.Job{{Name: "Homelab Photos", Target: "file", LastFinished: now.Add(-9 * time.Hour)}}, BackupsLeave: true,
		Disks:    []diskspace.Volume{{Names: []string{"homelab folder"}, Free: 300 << 30, Total: 1 << 40}},
		TimeZone: "America/New_York", HasBattery: true}
}

func get(t *testing.T, h Health, id string) Check {
	t.Helper()
	i := slices.IndexFunc(h.Checks, func(c Check) bool { return c.ID == id })
	if i < 0 {
		t.Fatalf("no %s check in %+v", id, h.Checks)
	}
	return h.Checks[i]
}

func ids(h Health) (out []string) {
	for _, c := range h.Checks {
		out = append(out, c.ID)
	}
	return out
}

func TestServer(t *testing.T) {
	h := Judge(server())
	if h.Verdict != Look || h.Headline != "Needs a look" || h.Counts != (Counts{3, 7}) {
		t.Errorf("verdict %s %q %+v, want look, 3 of 7: %+v", h.Verdict, h.Headline, h.Counts, h.Checks)
	}
	want := []string{"restore-tested", "offsite", "photos", "time-zone", "apps", "backups", "duplicates", "storage"}
	if got := ids(h); !slices.Equal(got, want) {
		t.Errorf("checks %v, want %v", got, want)
	}
	if c := get(t, h, "apps"); c.State != OK || c.Value != "2 of 3" {
		t.Errorf("apps %+v: stopped on purpose and covered aren't down", c)
	}
	if c := get(t, h, "time-zone"); c.Counts || c.State != Note {
		t.Errorf("the time zone is a note, not counted: %+v", c)
	}
	if c := get(t, h, "backups"); c.Value != "Last ran 4:00 AM" {
		t.Errorf("backups %+v", c)
	}
}

func TestLaptop(t *testing.T) {
	h := Judge(laptop())
	if h.Verdict != Good || h.Headline != "All good" || h.Counts.Failing != 0 || h.Machine.Name != "Sam's MacBook" {
		t.Errorf("%+v", h)
	}
	want := []string{"apps", "backups", "restore-tested", "offsite", "photos", "power", "awake", "storage"}
	if got := ids(h); !slices.Equal(got, want) {
		t.Errorf("checks %v, want %v (no duplicates, drive or time zone here)", got, want)
	}

	in := laptop()
	in.OnBattery, in.Backups.LastRun = true, now.Add(-60*time.Hour)
	h = Judge(in)
	if h.Verdict != Look || get(t, h, "power").State != Warn || get(t, h, "awake").State != Warn || get(t, h, "backups").State != Warn {
		t.Errorf("asleep and on battery: %+v", h.Checks)
	}

	in = laptop()
	in.Drive = "/Volumes/Films"
	if c := get(t, Judge(in), "drive"); c.State != Warn || c.Value != "Not connected" {
		t.Errorf("drive out: %+v", c)
	}
	in.DriveMounted = true
	if c := get(t, Judge(in), "drive"); c.State != OK {
		t.Errorf("drive in: %+v", c)
	}
}

// With the runtime stopped, one line says so, not a list of apps.
func TestRuntimeStopped(t *testing.T) {
	in := laptop()
	in.RuntimeUp, in.Status, in.DuplicatiUp, in.JobsErr = false, api.Status{}, false, errors.New("stopped")
	h := Judge(in)
	if h.Verdict != Down || h.Headline != "OrbStack is not running" || h.Checks[0].ID != "runtime" || slices.Contains(ids(h), "apps") {
		t.Errorf("%s %q %v", h.Verdict, h.Headline, ids(h))
	}
	if f := h.Checks[0].Fix; f == nil || f.Label != "Start" {
		t.Errorf("a Mac can start it: %+v", f)
	}
	in = server()
	in.RuntimeUp, in.Status = false, api.Status{}
	if c := Judge(in).Checks[0]; c.Fix != nil || !strings.Contains(strings.Join(c.Why, " "), "systemctl") {
		t.Errorf("a system service is started by hand: %+v", c)
	}
}

func TestDown(t *testing.T) {
	old := now.Add(-time.Hour).Format(time.RFC3339)
	app := func(a api.AppStatus) api.AppStatus { a.ID, a.Name = "wallos", "Wallos"; return a }
	for name, c := range map[string]struct {
		app    api.AppStatus
		change func(*In)
		down   bool
	}{
		"unhealthy":               {app: api.AppStatus{State: "running", Health: "unhealthy"}, down: true},
		"keeps restarting":        {app: api.AppStatus{State: "running", Health: "restarting"}, down: true},
		"not answering":           {app: api.AppStatus{State: "running", NotAnswering: "HTTP 502", Since: old}, down: true},
		"just started":            {app: api.AppStatus{State: "running", NotAnswering: "HTTP 502", Since: now.Format(time.RFC3339)}},
		"starting":                {app: api.AppStatus{State: "running", Health: "starting", NotAnswering: "HTTP 502", Since: old}},
		"stopped by itself":       {app: api.AppStatus{State: "stopped", StoppedWhy: "it ran out of memory"}, down: true},
		"stopped by you":          {app: api.AppStatus{State: "stopped"}, change: func(in *In) { in.Status.Stopped["wallos"] = stopped.Stop{Since: now} }},
		"stopped by you, unclean": {app: api.AppStatus{State: "stopped", StoppedWhy: "it quit with an error"}, change: func(in *In) { in.Status.Stopped["wallos"] = stopped.Stop{Since: now} }},
		"stopped by docker":       {app: api.AppStatus{State: "stopped"}},
		"given up on": {app: api.AppStatus{State: "stopped"}, down: true,
			change: func(in *In) { in.Status.Stopped["wallos"] = stopped.Stop{Since: now, Why: stopped.KeptRestarting} }},
		"its drive is out":       {app: api.AppStatus{State: "stopped", StoppedWhy: "it quit with an error", WaitingFor: "/Volumes/Films"}},
		"paused on battery":      {app: api.AppStatus{State: "stopped", StoppedWhy: "it quit with an error"}, change: func(in *In) { in.Status.BatteryPaused = []string{"wallos"} }},
		"no container":           {app: api.AppStatus{State: "missing"}, down: true},
		"covered, gone":          {app: api.AppStatus{State: "missing", CoveredBy: "Films"}},
		"covered, running badly": {app: api.AppStatus{State: "running", Health: "unhealthy", CoveredBy: "Films"}, down: true},
	} {
		in := server()
		in.Status.Apps = append(in.Status.Apps, app(c.app))
		if c.change != nil {
			c.change(&in)
		}
		h := Judge(in)
		if got := h.Verdict == Down; got != c.down {
			t.Errorf("%s: verdict %s, want down %v: %+v", name, h.Verdict, c.down, h.Checks[0])
		}
		if c.down && (h.Headline != "Wallos is down" || !slices.Contains(get(t, h, "apps").Apps, "wallos")) {
			t.Errorf("%s: headline %q, %+v", name, h.Headline, get(t, h, "apps"))
		}
	}
}

// An optional app whose container is gone isn't in Status; a watched stack's
// container has no restart; and its failing mount is a look, not down.
func TestGoneAndOutside(t *testing.T) {
	in := server()
	in.Watchdog.Failing["wallos"] = now
	if h := Judge(in); h.Headline != "Wallos is down" {
		t.Errorf("gone: %q", h.Headline)
	}
	in = server()
	in.Status.Outside[0].Containers[0] = outside.ContainerView{Service: "plex", State: outside.Stopped, Problem: "stopped (exit code 1)"}
	h := Judge(in)
	if c := get(t, h, "apps"); h.Headline != "Plex is down" || c.Fix.Target != "recheck" || !slices.Equal(c.Outside, []string{"films/plex"}) {
		t.Errorf("outside: %q %+v", h.Headline, c)
	}
	in = server()
	in.Watchdog.Failing["Films: mount"], in.Watchdog.Problems["Films: mount"] = now, "not mounted"
	if h := Judge(in); h.Verdict != Look || get(t, h, "apps").State != Warn {
		t.Errorf("mount: %s %+v", h.Verdict, get(t, h, "apps"))
	}
}

func TestBackupChecks(t *testing.T) {
	in := server()
	in.JobsErr = errors.New("refused")
	h := Judge(in)
	for _, id := range []string{"offsite", "photos"} {
		if c := get(t, h, id); c.State != Note || c.Counts || c.Value != "Can't tell" {
			t.Errorf("%s unread must be a note, never a pass: %+v", id, c)
		}
	}
	if h.Counts != (Counts{1, 5}) {
		t.Errorf("unread checks aren't counted: %+v", h.Counts)
	}

	// The newest app's copy is the last run, not a later copy of .env.
	in = server()
	in.Backups.Copies[0].Newest = now.Add(-510 * time.Minute)
	if c := get(t, Judge(in), "backups"); c.Value != "Last ran 3:30 AM" {
		t.Errorf("last run: %+v", c)
	}

	// Duplicati's copy on this same disk is no offsite copy; one to a cloud is.
	in = server()
	in.Jobs = []duplicati.Job{{Name: "x", Target: "file", LastFinished: now}}
	if c := get(t, Judge(in), "offsite"); c.State != Warn {
		t.Errorf("same disk: %+v", c)
	}
	in.Jobs[0].Target = "s3"
	if c := get(t, Judge(in), "offsite"); c.State != OK {
		t.Errorf("cloud: %+v", c)
	}
	in.Jobs[0].LastFinished = time.Time{}
	if c := get(t, Judge(in), "offsite"); c.State != Warn {
		t.Errorf("never finished: %+v", c)
	}

	in = server()
	in.Status.Apps[3].State = "running" // Seerr, which Films covers
	if c := get(t, Judge(in), "duplicates"); c.State != Warn || !slices.Equal(c.Apps, []string{"seerr"}) || c.Fix.Target != "stop-duplicates" {
		t.Errorf("duplicates: %+v", c)
	}
	in.Backups.Copies[0].State = "stale"
	if c := get(t, Judge(in), "backups"); c.State != Warn || c.Value != "2 apps not copied" {
		t.Errorf("stale: %+v", c)
	}
	in.Backups.RestoreTest = backup.RestoreLog{LastTest: now, History: []backup.RestoreRun{{When: now}}}
	if c := get(t, Judge(in), "restore-tested"); c.Value != "Failed" {
		t.Errorf("failed test: %+v", c)
	}
	in.Backups = backup.Overview{RestoreTest: backup.RestoreLog{LastTest: now.AddDate(0, -2, 0)}}
	h = Judge(in)
	if get(t, h, "backups").Value != "Never" || get(t, h, "restore-tested").State != Warn {
		t.Errorf("none, and an old test: %+v", h.Checks)
	}
	in.Disks[0].Free = 1 << 20
	if c := get(t, Judge(in), "storage"); c.State != Warn {
		t.Errorf("full: %+v", c)
	}
	in.Disks = nil
	if c := get(t, Judge(in), "storage"); c.State != Note {
		t.Errorf("unread disk: %+v", c)
	}
}

// The field names every screen reads, and lists that are never null.
func TestShape(t *testing.T) {
	b, err := json.Marshal(Judge(server()))
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"machine":{"name":"attic","word":"this machine"}`, `"verdict":"look"`, `"headline":"Needs a look"`, `"counts":{"failing":3,"total":7}`,
		`"fix":{"label":"Test a restore","kind":"flow","target":"restore-test"}`, `"why":[]`} {
		if !strings.Contains(string(b), want) {
			t.Errorf("missing %s in %s", want, b)
		}
	}
}
