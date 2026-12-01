package outside

import (
	"context"
	"testing"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/docker"
)

// A screen's view of a stack: every container of its project, in service
// order, each judged as the watchdog judges it; a listed service with no
// container last; other projects' containers left out; and the names of its
// other checks, as the watchdog names its results.
func TestViews(t *testing.T) {
	up := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	down := time.Date(2026, 11, 29, 2, 0, 0, 0, time.UTC)
	s := Stack{Name: "Rusty", Project: "rusty", Stopped: []string{"kometa"}, Services: []string{"plex", "sonarr"},
		Mounts: []Mount{{Name: "TorBox mount", Path: "/mnt/torbox"}},
		Jobs:   []Job{{Name: "request checker", Status: "/x.json", MaxAge: Duration(time.Hour)}},
		Checks: []Check{{Name: "Plex answers", URL: "http://127.0.0.1:32400/identity"}}}
	plex := ctr("rusty", "plex", true)
	plex.StartedAt, plex.Restarts = up, 2
	kometa := ctr("rusty", "kometa", false)
	kometa.FinishedAt = down
	sick := ctr("rusty", "radarr", true)
	sick.Health = "unhealthy"
	warming := ctr("rusty", "decypharr", true)
	warming.Health = "starting"
	loop := ctr("rusty", "prowlarr", true)
	loop.State = "restarting"
	crashed := ctr("rusty", "seerr", false)
	crashed.ExitCode, crashed.FinishedAt = 1, down
	all := []docker.Container{plex, kometa, sick, warming, loop, crashed, ctr("homelab_media", "plex", true)}

	views := Views([]Stack{s}, all)
	if len(views) != 1 || views[0].Name != "Rusty" || views[0].Project != "rusty" {
		t.Fatalf("views: %+v", views)
	}
	v := views[0]
	want := []ContainerView{
		{Service: "decypharr", Container: "rusty-decypharr", State: Starting},
		{Service: "kometa", Container: "rusty-kometa", State: KeptStopped, StoppedAt: "2026-11-29T02:00:00Z"},
		{Service: "plex", Container: "rusty-plex", State: Running, Since: "2026-12-01T08:00:00Z", Restarts: 2},
		{Service: "prowlarr", Container: "rusty-prowlarr", State: Restarting, Problem: "keeps restarting"},
		{Service: "radarr", Container: "rusty-radarr", State: Unhealthy, Problem: "running but unhealthy"},
		{Service: "seerr", Container: "rusty-seerr", State: Stopped, Problem: "stopped (exit code 1)", StoppedAt: "2026-11-29T02:00:00Z"},
		{Service: "sonarr", State: Gone, Problem: "its container is gone"},
	}
	if len(v.Containers) != len(want) {
		t.Fatalf("containers: %+v", v.Containers)
	}
	for i := range want {
		if v.Containers[i] != want[i] {
			t.Errorf("container %d: %+v, want %+v", i, v.Containers[i], want[i])
		}
	}
	checks := []string{"Rusty: TorBox mount", "Rusty: request checker", "Rusty: Plex answers"}
	if len(v.Checks) != len(checks) {
		t.Fatalf("checks: %q", v.Checks)
	}
	for i := range checks {
		if v.Checks[i] != checks[i] {
			t.Errorf("check %d: %q, want %q", i, v.Checks[i], checks[i])
		}
	}

	// The view and the watchdog agree: a container with a problem in one is
	// a failing result with the same words in the other.
	got := byName(Checks(context.Background(), []Stack{{Name: "Rusty", Project: "rusty", Stopped: s.Stopped, Services: s.Services}}, Env{Containers: all}))
	for _, c := range v.Containers {
		r, ok := got["Rusty: "+c.Service]
		switch {
		case c.State == KeptStopped:
			if ok {
				t.Errorf("%s kept stopped, but the watchdog has %+v", c.Service, r)
			}
		case !ok:
			t.Errorf("%s: no watchdog result", c.Service)
		case c.Problem == "" && !r.OK(), c.Problem != "" && r.Problem() != c.Problem:
			t.Errorf("%s: the view says %q, the watchdog %q", c.Service, c.Problem, r.Problem())
		}
	}
}

// No stacks: no views, and a stack with no containers yet has an empty
// list (not null), so a screen can tell it apart from no stack.
func TestViewsEmpty(t *testing.T) {
	if v := Views(nil, nil); len(v) != 0 {
		t.Errorf("no stacks: %+v", v)
	}
	v := Views([]Stack{{Name: "Rusty", Project: "rusty"}}, nil)
	if len(v) != 1 || v[0].Containers == nil || len(v[0].Containers) != 0 || v[0].Checks != nil {
		t.Errorf("a stack with nothing: %+v", v)
	}
}
