package outside

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/health"
)

func write(t *testing.T, path, data string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestLoad(t *testing.T) {
	root := t.TempDir()
	if stacks, err := Load(root); err != nil || stacks != nil {
		t.Fatalf("no file: %v, %v", stacks, err)
	}
	write(t, File(root), `{"stacks": [{"name": "Rusty", "project": "rusty", "stopped": ["kometa"], "covers": ["seerr", "cloudflared"],
		"mounts": [{"name": "TorBox mount", "path": "/mnt/torbox"}],
		"jobs": [{"name": "request checker", "status": "~/s/checker.json", "max_age": "45m"},
		         {"name": "cleanup", "status": "/s/cleanup.json", "max_age": "8d"}],
		"checks": [{"name": "pitch", "url": "https://pitch.example.net/", "expect": 302}]}]}`)
	stacks, err := Load(root)
	if err != nil || len(stacks) != 1 {
		t.Fatalf("%v, %v", stacks, err)
	}
	s := stacks[0]
	if s.Name != "Rusty" || s.Project != "rusty" || time.Duration(s.Jobs[0].MaxAge) != 45*time.Minute || time.Duration(s.Jobs[1].MaxAge) != 8*24*time.Hour || s.Checks[0].Expect != 302 {
		t.Errorf("read as %+v", s)
	}
	if p := Projects(root); !p["rusty"] || len(p) != 1 {
		t.Errorf("projects: %v", p)
	}
	if c := Covered(root); len(c) != 2 || c["seerr"] != "Rusty" || c["cloudflared"] != "Rusty" {
		t.Errorf("covered: %v", c)
	}
	for _, c := range []struct{ json, want string }{
		{`{"stacks": [{"name": "R", "project": "r", "covers": [" seerr"]}]}`, "covers lists apps by ID"},
		{`{"stacks": [{"name": "R", "project": "r", "covers": [""]}]}`, "covers lists apps by ID"},
		{`{"stacks": [{"name": "Rusty", "project": "rusty", "mount": []}]}`, `unknown field "mount"`},
		{`{"stacks": [{"name": "Rusty"}]}`, "needs its Compose project"},
		{`{"stacks": [{"project": "rusty"}]}`, "needs a name"},
		{`{"stacks": [{"name": "A", "project": "p"}, {"name": "B", "project": "p"}]}`, "listed twice"},
		{`{"stacks": [{"name": "R", "project": "r", "jobs": [{"name": "j", "status": "/s"}]}]}`, "max_age"},
		{`{"stacks": [{"name": "R", "project": "r", "jobs": [{"name": "j", "status": "/s", "max_age": "soon"}]}]}`, `"soon" is not a duration`},
		{`{"stacks": [{"name": "R", "project": "r", "jobs": [{"name": "j", "status": "/s", "max_age": 45}]}]}`, "written as text"},
		{`{"stacks": [{"name": "R", "project": "r", "checks": [{"name": "c", "url": "pitch.example.net"}]}]}`, "http(s) url"},
		{`{"stacks": [{"name": "R", "project": "r", "mounts": [{"name": "m"}]}]}`, "a name and a path"},
	} {
		write(t, File(root), c.json)
		if _, err := Load(root); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: %v, want %q", c.json, err, c.want)
		}
	}
	// A file it can't read hides no app: it gives no projects.
	if p := Projects(root); len(p) != 0 {
		t.Errorf("a bad file's projects: %v", p)
	}
	if c := Covered(root); len(c) != 0 {
		t.Errorf("a bad file covers %v", c)
	}
	// Two stacks covering one app: the first listed is named.
	write(t, File(root), `{"stacks": [{"name": "A", "project": "a", "covers": ["seerr"]}, {"name": "B", "project": "b", "covers": ["seerr", "sonarr"]}]}`)
	if c := Covered(root); c["seerr"] != "A" || c["sonarr"] != "B" {
		t.Errorf("covered by two: %v", c)
	}
}

func ctr(project, service string, running bool) docker.Container {
	c := docker.Container{Name: project + "-" + service, Running: running, State: "running",
		Labels: map[string]string{"com.docker.compose.project": project, "com.docker.compose.service": service}}
	if !running {
		c.State = "exited"
	}
	return c
}

func byName(rs []health.Result) map[string]health.Result {
	m := map[string]health.Result{}
	for _, r := range rs {
		m[r.Name] = r
	}
	return m
}

func TestContainers(t *testing.T) {
	s := Stack{Name: "Rusty", Project: "rusty", Stopped: []string{"kometa"}, Services: []string{"plex", "seerr", "sonarr"}}
	sick := ctr("rusty", "radarr", true)
	sick.Health = "unhealthy"
	loop := ctr("rusty", "prowlarr", true)
	loop.State = "restarting"
	crashed := ctr("rusty", "decypharr", false)
	crashed.ExitCode = 137
	oom := ctr("rusty", "radarr4k", false)
	oom.OOMKilled = true
	all := []docker.Container{ctr("rusty", "plex", true), ctr("rusty", "kometa", false), ctr("rusty", "seerr", false), sick, loop, crashed, oom,
		ctr("homelab_media", "plex", false), ctr("", "loose", false)}
	got := byName(Checks(context.Background(), []Stack{s}, Env{Containers: all}))
	for name, want := range map[string]string{
		"Rusty: plex":      "",
		"Rusty: seerr":     "stopped",
		"Rusty: radarr":    "running but unhealthy",
		"Rusty: prowlarr":  "keeps restarting",
		"Rusty: decypharr": "stopped (exit code 137)",
		"Rusty: radarr4k":  "stopped: it ran out of memory",
		"Rusty: sonarr":    "its container is gone",
	} {
		r, ok := got[name]
		switch {
		case !ok:
			t.Errorf("%s: no result", name)
		case want == "" && !r.OK():
			t.Errorf("%s: %s", name, r.Problem())
		case want != "" && (r.OK() || r.Problem() != want):
			t.Errorf("%s: %q, want %q", name, r.Problem(), want)
		}
	}
	// Kept stopped on purpose, and other projects' containers: nothing.
	if _, ok := got["Rusty: kometa"]; ok || len(got) != 7 {
		t.Errorf("results: %v", got)
	}
	// A stack whose containers are all gone, without services listed.
	got = byName(Checks(context.Background(), []Stack{{Name: "Rusty", Project: "rusty"}}, Env{}))
	if r := got["Rusty"]; r.OK() || !strings.Contains(r.Problem(), "no containers in its Compose project (rusty)") {
		t.Errorf("no containers: %+v", got)
	}
	// Kometa started by hand is checked like the rest.
	got = byName(Checks(context.Background(), []Stack{s}, Env{Containers: []docker.Container{ctr("rusty", "kometa", true)}}))
	if r, ok := got["Rusty: kometa"]; !ok || !r.OK() {
		t.Errorf("a running kometa: %+v", got)
	}
}

func TestMounts(t *testing.T) {
	old := mountWait
	mountWait = 50 * time.Millisecond
	defer func() { mountWait = old }()
	s := Stack{Name: "Rusty", Project: "rusty", Services: []string{}, Mounts: []Mount{{Name: "TorBox mount", Path: "/mnt/torbox"}}}
	check := func(mounted func(string) bool) health.Result {
		return byName(Checks(context.Background(), []Stack{s}, Env{Mounted: mounted}))["Rusty: TorBox mount"]
	}
	if r := check(func(p string) bool { return p == "/mnt/torbox" }); !r.OK() {
		t.Errorf("mounted: %s", r.Problem())
	}
	if r := check(func(string) bool { return false }); r.OK() || r.Problem() != "/mnt/torbox is not mounted" {
		t.Errorf("not mounted: %q", r.Problem())
	}
	hang := make(chan struct{})
	defer close(hang)
	if r := check(func(string) bool { <-hang; return true }); r.OK() || !strings.Contains(r.Problem(), "doesn't answer") {
		t.Errorf("a hung mount: %q", r.Problem())
	}
	// ~ is the home folder.
	home, _ := os.UserHomeDir()
	s.Mounts[0].Path = "~/torbox"
	if r := check(func(p string) bool { return p == filepath.Join(home, "torbox") }); !r.OK() {
		t.Errorf("~: %s", r.Problem())
	}
}

func TestJobs(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)
	job := func(status string) health.Result {
		path := filepath.Join(dir, "job.json")
		os.Remove(path)
		if status != "" {
			write(t, path, status)
		}
		s := Stack{Name: "Rusty", Project: "rusty", Services: []string{}, Jobs: []Job{{Name: "backup", Status: path, MaxAge: Duration(26 * time.Hour)}}}
		return byName(Checks(context.Background(), []Stack{s}, Env{Now: now}))["Rusty: backup"]
	}
	if r := job(`{"job": "backup", "finished": "2026-11-30T08:31:00Z", "ok": true, "detail": "offsite: ok"}`); !r.OK() {
		t.Errorf("a fresh good run: %s", r.Problem())
	}
	for status, want := range map[string]string{
		"": "it hasn't finished yet: no " + filepath.Join(dir, "job.json"),
		`{"finished": "2026-11-28T08:31:00Z", "ok": true}`:                                       "it last finished 51 hours ago; it should run at least every 26 hours",
		`{"finished": "2026-11-30T11:58:00Z", "ok": false, "detail": "failed: HTTPError\nmore"}`: "its last run failed: failed: HTTPError, 2 minutes ago",
		`{"finished": "2026-11-30T11:59:40Z", "ok": false}`:                                      "its last run failed, just now",
		`{"finished": "2026-11-30T11:00:00Z"}`:                                                   "doesn't say when it finished and how",
		`not json`:                                                                               "doesn't say when it finished and how",
	} {
		if r := job(status); r.OK() || !strings.Contains(r.Problem(), want) {
			t.Errorf("%s: %q, want %q", status, r.Problem(), want)
		}
	}
}

func TestChecks(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/login":
			http.Redirect(w, r, "https://sign-in.example/", http.StatusFound)
		case "/broken":
			w.WriteHeader(http.StatusBadGateway)
		}
	}))
	defer srv.Close()
	s := Stack{Name: "Rusty", Project: "rusty", Services: []string{}, Checks: []Check{
		{Name: "pitch", URL: srv.URL + "/login", Expect: 302},
		{Name: "pitch open", URL: srv.URL + "/", Expect: 302},
		{Name: "plex", URL: srv.URL + "/"},
		{Name: "broken", URL: srv.URL + "/broken"},
	}}
	got := byName(Checks(context.Background(), []Stack{s}, Env{HTTP: srv.Client()}))
	if r := got["Rusty: pitch"]; !r.OK() {
		t.Errorf("behind its sign-in: %s", r.Problem())
	}
	if r := got["Rusty: pitch open"]; r.OK() || r.Problem() != "answered HTTP 200, not 302" {
		t.Errorf("open without its sign-in: %q", r.Problem())
	}
	if r := got["Rusty: plex"]; !r.OK() {
		t.Errorf("plex: %s", r.Problem())
	}
	if r := got["Rusty: broken"]; r.OK() {
		t.Error("a 502 passed")
	}
}

func TestEvery(t *testing.T) {
	for d, want := range map[time.Duration]string{
		30 * time.Second: "1 minute", 45 * time.Minute: "45 minutes", 26 * time.Hour: "26 hours", 8 * 24 * time.Hour: "8 days", time.Hour: "60 minutes",
	} {
		if got := every(d); got != want {
			t.Errorf("every(%v) = %q, want %q", d, got, want)
		}
	}
}
