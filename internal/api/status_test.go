package api

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/Snooper42/homelab-wizard/internal/applist"
	"github.com/Snooper42/homelab-wizard/internal/catalog"
	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/outside"
)

func TestStatusLeavesOutTheCompanionWhenOff(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	c, err := catalog.Load(filepath.Join(filepath.Dir(file), "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	listed := func(env map[string]string) bool {
		for _, a := range StatusOf(context.Background(), c, nil, env, false).Apps {
			if a.ID == "homelab-companion" {
				return true
			}
		}
		return false
	}
	if !listed(map[string]string{"PHONE_COMPANION": "true"}) {
		t.Error("the companion is missing while on")
	}
	if listed(map[string]string{"PHONE_COMPANION": "false"}) {
		t.Error("the companion is listed while off")
	}
}

// Pinned apps are marked, and listed in the order they were pinned; one
// not in the catalog (gone since) is left out.
func TestStatusPinned(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	c, err := catalog.Load(filepath.Join(filepath.Dir(file), "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	st := StatusOf(context.Background(), c, nil, map[string]string{PinnedKey: "vikunja,gone,vaultwarden"}, false)
	if got := strings.Join(st.Pinned, ","); got != "vikunja,vaultwarden" {
		t.Fatalf("pinned %q", got)
	}
	for _, a := range st.Apps {
		if a.Pinned != (a.ID == "vikunja" || a.ID == "vaultwarden") {
			t.Errorf("%s pinned %v", a.ID, a.Pinned)
		}
	}
}

// A public app says how it may be reached once the domain has the tunnel:
// away from home, or home only when the household keeps it so; ntfy only
// once its publishers use a token, and no other app at all.
func TestStatusReach(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	c, err := catalog.Load(filepath.Join(filepath.Dir(file), "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	c.Root = t.TempDir()
	if err := applist.HomeOnly.Set(c.Root, "paperless", true); err != nil {
		t.Fatal(err)
	}
	reach := func(env map[string]string) map[string]string {
		out := map[string]string{}
		for _, a := range StatusOf(context.Background(), c, nil, env, false).Apps {
			out[a.ID] = a.Reach
		}
		return out
	}
	tunnel := map[string]string{"HOMELAB_DOMAIN": "example.com", "TUNNEL_TOKEN": "t"}
	got := reach(tunnel)
	for id, want := range map[string]string{"immich-server": "away", "paperless": "home", "vaultwarden": "away", "ntfy": "", "sonarr": "", "uptime-kuma": ""} {
		if got[id] != want {
			t.Errorf("%s: %q, want %q", id, got[id], want)
		}
	}
	tunnel["NTFY_PUBLISH_TOKEN"] = "p"
	if r := reach(tunnel)["ntfy"]; r != "away" {
		t.Errorf("ntfy with its token: %q", r)
	}
	if r := reach(map[string]string{"HOMELAB_DOMAIN": "example.com"})["immich-server"]; r != "" {
		t.Errorf("without the tunnel, no switch: %q", r)
	}
}

// The stacks run outside the homelab (data/outside.json) come with Status,
// read only: each container's state, and the names of their other checks.
// Their containers aren't taken for the homelab's own apps running
// elsewhere (no "Move in"). No file, no stacks; a file that can't be read
// gives none either (the watchdog says what is wrong with it).
func TestStatusOutside(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	c, err := catalog.Load(filepath.Join(filepath.Dir(file), "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	c.Root = t.TempDir()
	sonarr := docker.Container{Name: "rusty-sonarr", Image: "lscr.io/linuxserver/sonarr:latest", Running: true, State: "running",
		Labels: map[string]string{"com.docker.compose.project": "rusty", "com.docker.compose.service": "sonarr"}}
	containers := []docker.Container{sonarr}
	if st := StatusOf(context.Background(), c, containers, nil, false); st.Outside != nil {
		t.Fatalf("no file: %+v", st.Outside)
	}

	outsideFile := filepath.Join(c.Root, "data", "outside.json")
	if err := os.MkdirAll(filepath.Dir(outsideFile), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(outsideFile, []byte(`{"stacks": [{"name": "Rusty", "project": "rusty", "services": ["plex"],
		"checks": [{"name": "Plex answers", "url": "http://127.0.0.1:32400/identity"}]}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	c.Outside = map[string]bool{"rusty": true} // as catalog.Load reads it from the file
	st := StatusOf(context.Background(), c, containers, nil, false)
	if len(st.Outside) != 1 {
		t.Fatalf("outside: %+v", st.Outside)
	}
	v := st.Outside[0]
	if v.Name != "Rusty" || len(v.Containers) != 2 || v.Containers[0].Service != "sonarr" || v.Containers[0].State != outside.Running ||
		v.Containers[1].Service != "plex" || v.Containers[1].State != outside.Gone || len(v.Checks) != 1 || v.Checks[0] != "Rusty: Plex answers" {
		t.Errorf("Rusty: %+v", v)
	}
	for _, a := range st.Apps {
		if a.ID == "sonarr" {
			t.Errorf("Rusty's sonarr taken for the homelab's own: %+v", a)
		}
	}
	if st.Unmatched != 0 {
		t.Errorf("Rusty's containers counted among the other containers: %d", st.Unmatched)
	}
	loose := docker.Container{Name: "loose", Image: "example/loose", Running: true, State: "running"}
	if st := StatusOf(context.Background(), c, append(containers, loose), nil, false); st.Unmatched != 1 {
		t.Errorf("another container: unmatched %d, want 1", st.Unmatched)
	}

	if err := os.WriteFile(outsideFile, []byte(`{"stacks": [{"name": "Rusty", "projekt": "rusty"}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if st := StatusOf(context.Background(), c, containers, nil, false); st.Outside != nil {
		t.Errorf("a misspelt file: %+v", st.Outside)
	}
}

// An app an outside stack covers isn't counted as missing, and says who
// does its job; the rest are as before.
func TestStatusCovered(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	c, err := catalog.Load(filepath.Join(filepath.Dir(file), "..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	c.Root, c.Covered = t.TempDir(), nil
	before := StatusOf(context.Background(), c, nil, nil, false)
	c.Covered = map[string]string{"cloudflared": "Rusty"}
	after := StatusOf(context.Background(), c, nil, nil, false)
	if after.Missing != before.Missing-1 || len(after.Apps) != len(before.Apps) {
		t.Errorf("missing %d then %d, apps %d then %d: want one fewer missing, the same apps", before.Missing, after.Missing, len(before.Apps), len(after.Apps))
	}
	for _, a := range after.Apps {
		if want := c.Covered[a.ID]; a.CoveredBy != want {
			t.Errorf("%s covered by %q, want %q", a.ID, a.CoveredBy, want)
		}
	}
	for _, a := range CatalogOf(c).Apps {
		if want := c.Covered[a.ID]; a.CoveredBy != want {
			t.Errorf("catalog: %s covered by %q, want %q", a.ID, a.CoveredBy, want)
		}
	}
}
