package core

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/verdict"
)

func state(h verdict.Health, id string) string {
	if i := slices.IndexFunc(h.Checks, func(c verdict.Check) bool { return c.ID == id }); i >= 0 {
		return h.Checks[i].State + " " + h.Checks[i].Value
	}
	return ""
}

// Health reads each source and asks Duplicati only to look; what Duplicati
// won't say is a note; a stopped runtime is the one line.
func TestVerdict(t *testing.T) {
	away(t)
	var methods []string
	dup := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		methods = append(methods, r.Method+" "+r.URL.Path)
		switch r.URL.Path {
		case "/api/v1/auth/login":
			_, _ = w.Write([]byte(`{"AccessToken": "t"}`))
		case "/api/v1/backups":
			_, _ = w.Write([]byte(`[{"Backup": {"ID": "1", "Name": "Cloud", "TargetURL": "s3://b/x?auth-password=p", "Metadata": {"LastBackupFinished": "20261201T050000Z"}}}]`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer dup.Close()
	u, _ := url.Parse(dup.URL)
	root := homelab(t, "TZ=UTC\nDUPLICATI_PASSWORD=pw\nDUPLICATI_PORT="+u.Port()+"\n")
	withDocker(t, &runner{FakeRunner: &docker.FakeRunner{Containers: []docker.FakeContainer{running("homelab_system", "duplicati")}}})
	h, err := Verdict(context.Background(), root)
	if err != nil {
		t.Fatal(err)
	}
	if h.Machine.Name == "" || h.Machine.Word == "" || state(h, "restore-tested") != "warn Never" || state(h, "time-zone") != "note UTC" || state(h, "apps") == "" {
		t.Errorf("%+v", h)
	}
	if got := state(h, "offsite"); got != "ok On" {
		t.Errorf("offsite with a cloud job: %q", got)
	}
	for _, m := range methods {
		if m != "POST /api/v1/auth/login" && m[:4] != "GET " {
			t.Errorf("Health asked Duplicati to %s", m)
		}
	}

	old := NewClient
	t.Cleanup(func() { NewClient = old })
	NewClient = func() (*docker.Client, error) { return nil, docker.ErrNoDocker }
	if h, err = Verdict(context.Background(), root); err != nil || h.Verdict != verdict.Down || h.Checks[0].ID != "runtime" {
		t.Errorf("runtime stopped: %v %+v", err, h)
	}
	if _, err := Verdict(context.Background(), t.TempDir()); err == nil {
		t.Error("health without a homelab")
	}
}

func TestPlaceAndLeaves(t *testing.T) {
	for _, c := range [][2]string{{"", ""}, {"~/b", "/home/sam/b"}, {"./b", "/lab/b"}, {"/b", "/b"}} {
		if got := place("/lab", "/home/sam", c[0]); filepath.ToSlash(got) != c[1] {
			t.Errorf("place(%q) = %q, want %q", c[0], got, c[1])
		}
	}
	for folder, want := range map[string]bool{"": false, "/home/sam/backups": false, "/Volumes/Copy/b": true,
		"/Users/sam/Library/CloudStorage/GoogleDrive/b": true, "/Users/sam/Library/Mobile Documents/b": true, "C:/Users/sam/OneDrive/b": true} {
		if got := leaves(folder); got != want {
			t.Errorf("leaves(%q) = %v, want %v", folder, got, want)
		}
	}
}

func TestEmptyFolder(t *testing.T) {
	dir := t.TempDir()
	if !emptyFolder(dir) || !emptyFolder(filepath.Join(dir, "gone")) {
		t.Error("an empty or missing folder is empty")
	}
	if err := os.WriteFile(filepath.Join(dir, "a.jpg"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if emptyFolder(dir) {
		t.Error("a folder with a photo isn't empty")
	}
}
