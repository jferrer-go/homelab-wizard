package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/Snooper42/homelab-wizard/internal/companion"
)

// COMPANION_TAILNET_AWAY: yes or true, in any case and with spaces around it, lets tailnet devices in away from
// home; anything else, empty or unset included, keeps the web page at home.
func TestTailnetAway(t *testing.T) {
	for v, want := range map[string]bool{
		"yes": true, "true": true, " YES ": true, "True": true,
		"": false, "no": false, "false": false, "1": false, "on": false, "y": false, "yes please": false,
	} {
		if got := tailnetAway(map[string]string{"COMPANION_TAILNET_AWAY": v}); got != want {
			t.Errorf("COMPANION_TAILNET_AWAY=%q: %v, want %v", v, got, want)
		}
	}
	if tailnetAway(map[string]string{}) {
		t.Error("unset: lets tailnet devices in away from home")
	}
}

// The companion as homelab serve builds it (AtHome from h.atHome), asked by a tailnet device Tailscale can't
// vouch for (no Tailscale runs here): turned away while COMPANION_TAILNET_AWAY is empty, let in with yes, turned
// away again with no, each without a restart. A public address is refused whatever it says, and with yes a call
// still needs a paired phone's token.
func TestTailnetAwayThroughTheCompanion(t *testing.T) {
	fakeDocker(t, nil)
	root := t.TempDir()
	env := filepath.Join(root, ".env")
	write := func(s string) {
		t.Helper()
		if err := os.WriteFile(env, []byte(s), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	h := &homelab{root: root, envFile: env}
	s := &companion.Server{
		Store: companion.NewStore(filepath.Join(root, "phones.json")), Methods: map[string]companion.Method{}, AtHome: h.atHome(context.Background()),
		Files: fstest.MapFS{"index.html": {Data: []byte(`<html lang="en"><head></head><body></body></html>`)}},
	}
	handler := s.Handler()
	get := func(method, path, from string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, path, nil)
		r.RemoteAddr = from
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	const away, away6, public = "100.64.0.8:51000", "[fd7a:115c:a1e0::8]:51000", "203.0.113.9:51000"
	const awayMsg = "this device is away from the home network"

	write("COMPANION_TAILNET_AWAY=\n")
	if w := get("GET", "/", away); w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), awayMsg) {
		t.Fatalf("empty: a tailnet device away from home got %d %q, want it turned away", w.Code, w.Body.String())
	}

	write("COMPANION_TAILNET_AWAY=yes\n")
	for _, from := range []string{away, away6} {
		if w := get("GET", "/", from); w.Code != http.StatusOK {
			t.Errorf("yes: the web page from %s: %d %q", from, w.Code, w.Body.String())
		}
	}
	if w := get("POST", "/api/call/Status", away); w.Code != http.StatusUnauthorized {
		t.Errorf("yes: a call without a pairing: %d, want %d", w.Code, http.StatusUnauthorized)
	}
	if w := get("GET", "/", public); w.Code != http.StatusForbidden || strings.Contains(w.Body.String(), awayMsg) {
		t.Errorf("yes: a public address got %d %q, want the companion's refusal", w.Code, w.Body.String())
	}

	write("COMPANION_TAILNET_AWAY=no\n")
	if w := get("GET", "/", away); w.Code != http.StatusForbidden {
		t.Errorf("no: still let in after it was turned off: %d", w.Code)
	}
}
