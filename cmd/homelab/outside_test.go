package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/companion"
	"github.com/Snooper42/homelab-wizard/internal/core"
	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/health"
	"github.com/Snooper42/homelab-wizard/internal/outside"
	"github.com/Snooper42/homelab-wizard/internal/ui"
)

// A stack run outside the homelab (data/outside.json) is checked and
// alerted about by the watchdog, never restarted, and its Radarr isn't
// taken for the homelab's.
func TestWatchdogChecksAnOutsideStack(t *testing.T) {
	var mu sync.Mutex
	var downs []string
	ntfy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		body, _ := io.ReadAll(r.Body)
		if r.Header.Get("Title") == core.DownTitle {
			downs = append(downs, string(body))
		}
	}))
	defer ntfy.Close()
	plex := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer plex.Close()
	u, _ := url.Parse(ntfy.URL)
	calls := fakeDocker(t, []docker.FakeContainer{
		{Name: "rusty-plex", Image: "plexinc/pms-docker", Running: true, Health: "healthy", Project: "rusty", Service: "plex"},
		{Name: "rusty-radarr", Image: "lscr.io/linuxserver/radarr", Running: true, Health: "unhealthy", Project: "rusty", Service: "radarr"},
		{Name: "rusty-kometa", Image: "kometateam/kometa", Running: false, Project: "rusty", Service: "kometa"},
	})
	root, _ := repoCopy(t, "UPDATES_PAUSED=true", "TUNNEL_TOKEN=", "DESKTOP_ALERTS=false", "NTFY_PORT="+u.Port(), "NTFY_PUBLISH_TOKEN=tk_pub")
	status := filepath.Join(t.TempDir(), "checker.json")
	if err := os.WriteFile(status, []byte(`{"finished": "`+time.Now().UTC().Format(time.RFC3339)+`", "ok": true}`), 0o600); err != nil {
		t.Fatal(err)
	}
	config := `{"stacks": [{"name": "Rusty", "project": "rusty", "stopped": ["kometa"],
		"jobs": [{"name": "request checker", "status": ` + quote(status) + `, "max_age": "45m"}],
		"checks": [{"name": "Plex answers", "url": "` + plex.URL + `/identity"}]}]}`
	if err := os.MkdirAll(filepath.Dir(outside.File(root)), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(outside.File(root), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}

	out, code := homelabCmd(t, root, "", "outside")
	for _, want := range []string{"Rusty: plex", "Rusty: radarr: running but unhealthy", "Rusty: request checker", "Rusty: Plex answers", "1 check(s) failing"} {
		if !strings.Contains(out, want) {
			t.Errorf("homelab outside (exit %d) is missing %q:\n%s", code, want, out)
		}
	}
	if code == 0 || strings.Contains(out, "kometa") {
		t.Errorf("homelab outside (exit %d), with kometa stopped on purpose:\n%s", code, out)
	}

	for range 3 {
		homelabCmd(t, root, "", "watchdog")
	}
	mu.Lock()
	alerted := strings.Join(downs, "\n")
	mu.Unlock()
	if !strings.Contains(alerted, "Rusty: radarr") {
		t.Errorf("no down alert names Rusty's Radarr: %q", alerted)
	}
	if log := readCalls(t, calls); strings.Contains(log, "restart") || strings.Contains(log, "rusty-radarr up") {
		t.Errorf("the watchdog touched an outside stack:\n%s", log)
	}
	if out, _ := homelabCmd(t, root, "", "status"); strings.Contains(out, "rusty-radarr") {
		t.Errorf("Status takes Rusty's Radarr for the homelab's:\n%s", out)
	}
}

func TestOutsideCommand(t *testing.T) {
	fakeDocker(t, nil)
	root, _ := repoCopy(t)
	if out, code := homelabCmd(t, root, "", "outside"); code != 0 || !strings.Contains(out, "no outside stacks") {
		t.Errorf("without data/outside.json (exit %d):\n%s", code, out)
	}
	if err := os.MkdirAll(filepath.Dir(outside.File(root)), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(outside.File(root), []byte(`{"stacks": [{"name": "Rusty"}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if out, code := homelabCmd(t, root, "", "outside"); code == 0 || !strings.Contains(out, "needs its Compose project") {
		t.Errorf("a stack without its project (exit %d):\n%s", code, out)
	}
	// The watchdog says so too, as a failing check.
	if out, _ := homelabCmd(t, root, "", "watchdog"); !strings.Contains(out, "outside stacks: data/outside.json") {
		t.Errorf("the watchdog with a bad data/outside.json:\n%s", out)
	}
}

// An outside job's own words go to an alert: a password or token in them,
// or one of .env's secrets, is hidden first.
func TestOutsideChecksHideSecrets(t *testing.T) {
	fakeDocker(t, nil)
	root, _ := repoCopy(t, "NTFY_PUBLISH_TOKEN=tk_outside_secret_value")
	status := filepath.Join(t.TempDir(), "sync.json")
	detail := `upload refused: token=abcd1234efgh5678 for https://me:hunter2pass@example.com (tk_outside_secret_value)`
	if err := os.WriteFile(status, []byte(`{"finished": "`+time.Now().UTC().Format(time.RFC3339)+`", "ok": false, "detail": `+quote(detail)+`}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(outside.File(root)), 0o755); err != nil {
		t.Fatal(err)
	}
	config := `{"stacks": [{"name": "Rusty", "project": "rusty", "jobs": [{"name": "sync", "status": ` + quote(status) + `, "max_age": "1h"}]}]}`
	if err := os.WriteFile(outside.File(root), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	out, code := homelabCmd(t, root, "", "outside")
	if code == 0 || !strings.Contains(out, "Rusty: sync: its last run failed: upload refused") {
		t.Fatalf("homelab outside (exit %d):\n%s", code, out)
	}
	for _, secret := range []string{"abcd1234efgh5678", "hunter2pass", "tk_outside_secret_value"} {
		if strings.Contains(out, secret) {
			t.Errorf("a secret in an outside job's words reached the output (%s):\n%s", secret, out)
		}
	}
}

// quote is s as a JSON string (a Windows path's backslashes).
func quote(s string) string { return `"` + strings.ReplaceAll(s, `\`, `\\`) + `"` }

// An app an outside stack covers is neither missed nor started again while
// it isn't running: not a baseline one without a container, not an optional
// one the watchdog saw running this week, not one that quit. Running, it is
// checked as before.
func TestWatchdogSkipsCoveredApps(t *testing.T) {
	root, _ := repoCopy(t, "TUNNEL_TOKEN=")
	h, err := newHomelab(&ui.UI{Out: &strings.Builder{}}, root)
	if err != nil {
		t.Fatal(err)
	}
	seen := health.State{Days: map[string]map[string][2]int{"radarr": {"2026-12-01": {4, 4}}}}
	containers := []docker.Container{
		{Name: "seerr", State: "exited", ExitCode: 1, Labels: map[string]string{"com.docker.compose.project": "homelab_media_automation", "com.docker.compose.service": "seerr"}},
		{Name: "sonarr", Running: true, State: "running", Health: "unhealthy", Labels: map[string]string{"com.docker.compose.project": "homelab_media_automation", "com.docker.compose.service": "sonarr"}},
	}
	check := func() (failing map[string]bool, unwell, missing []string) {
		results, unwell, missing := h.appChecks(t.Context(), containers, h.envMap(), seen)
		failing = map[string]bool{}
		for _, r := range results {
			if !r.OK() {
				failing[r.Name] = true
			}
		}
		return failing, unwell, missing
	}
	failing, _, missing := check()
	for _, id := range []string{"seerr", "radarr", "sonarr", "ntfy"} {
		if !failing[id] {
			t.Errorf("nothing covered: %s isn't failing (%v)", id, failing)
		}
	}
	if !slices.Contains(missing, "radarr") || !slices.Contains(missing, "ntfy") {
		t.Errorf("nothing covered: missing %v, want radarr and ntfy", missing)
	}
	h.catalog.Covered = map[string]string{"seerr": "Rusty", "radarr": "Rusty", "sonarr": "Rusty", "ntfy": "Rusty"}
	failing, unwell, missing := check()
	if failing["seerr"] || failing["radarr"] || failing["ntfy"] || slices.Contains(missing, "radarr") || slices.Contains(missing, "ntfy") {
		t.Errorf("covered and not running: failing %v, missing %v", failing, missing)
	}
	if !failing["sonarr"] || !slices.Contains(unwell, "sonarr") {
		t.Errorf("covered but running and unhealthy: failing %v, unwell %v, want sonarr in both", failing, unwell)
	}
}

// A phone allowed changes turns a stack's watching off and on: its checks and
// alerts go, with no word that it recovered, and nothing touches its containers.
func TestSetOutsideWatchedFromAPhone(t *testing.T) {
	calls := fakeDocker(t, []docker.FakeContainer{
		{Name: "rusty-radarr", Image: "lscr.io/linuxserver/radarr", Running: true, Health: "unhealthy", Project: "rusty", Service: "radarr"},
	})
	t.Setenv(asCLI, "1")
	root, _ := repoCopy(t, "UPDATES_PAUSED=true", "TUNNEL_TOKEN=", "DESKTOP_ALERTS=false")
	if err := os.MkdirAll(filepath.Dir(outside.File(root)), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(outside.File(root), []byte(`{"stacks": [{"name": "Rusty", "project": "rusty", "covers": ["radarr"]}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	h, err := newHomelab(&ui.UI{Out: &strings.Builder{}}, root)
	if err != nil {
		t.Fatal(err)
	}
	m := h.phoneMethods()["SetOutsideWatched"]
	if m.Call == nil || !m.Change || m.Member {
		t.Fatalf("SetOutsideWatched is a change, the owner's phones' only: %+v", m)
	}
	ctx := companion.WithCaller(context.Background(), companion.Device{ID: "a1", Name: "Sam's iPhone", CanChange: true})
	set := func(raw ...string) error {
		var args []json.RawMessage
		for _, r := range raw {
			args = append(args, json.RawMessage(r))
		}
		_, _, err := m.Call(ctx, args)
		return err
	}
	for _, bad := range [][]string{{}, {`"rusty"`}, {`"rusty"`, `null`}, {`"rusty"`, `"no"`}, {`"homelab"`, `false`}, {`"../x"`, `false`}} {
		if err := set(bad...); err == nil {
			t.Errorf("took %v", bad)
		}
	}
	if out, _ := homelabCmd(t, root, "", "outside"); !strings.Contains(out, "Rusty: radarr: running but unhealthy") {
		t.Errorf("watched:\n%s", out)
	}
	if err := set(`"rusty"`, `false`); err != nil {
		t.Fatal(err)
	}
	if out, code := homelabCmd(t, root, "", "outside"); code != 0 || !strings.Contains(out, "Rusty isn't watched") || strings.Contains(out, "unhealthy") {
		t.Errorf("turned off (exit %d):\n%s", code, out)
	}
	if out, _ := homelabCmd(t, root, "", "watchdog"); strings.Contains(out, "Rusty") {
		t.Errorf("the watchdog still says it:\n%s", out)
	}
	if err := set(`"rusty"`, `true`); err != nil {
		t.Fatal(err)
	}
	if out, _ := homelabCmd(t, root, "", "outside"); !strings.Contains(out, "Rusty: radarr: running but unhealthy") {
		t.Errorf("on again:\n%s", out)
	}
	if log := readCalls(t, calls); strings.Contains(log, "restart") || strings.Contains(log, "stop") {
		t.Errorf("the switch touched a container:\n%s", log)
	}
}
