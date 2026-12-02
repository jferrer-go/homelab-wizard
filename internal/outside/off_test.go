package outside

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestWatched(t *testing.T) {
	root := t.TempDir()
	if on, off, err := Watched(root); on != nil || off != nil || err != nil {
		t.Fatalf("no file: %v, %v, %v", on, off, err)
	}
	if err := os.MkdirAll(filepath.Join(root, "data"), 0o755); err != nil {
		t.Fatal(err)
	}
	listed := []byte(`{"stacks":[{"name":"Rusty","project":"rusty","covers":["radarr"]},{"name":"Other","project":"other"}]}`)
	if err := os.WriteFile(File(root), listed, 0o600); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 2, 10, 0, 0, 0, time.UTC)
	if name, err := SetWatched(root, "rusty", false, now); name != "Rusty" || err != nil {
		t.Fatalf("off: %q, %v", name, err)
	}
	// Off twice keeps since when.
	if _, err := SetWatched(root, "rusty", false, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	on, off, err := Watched(root)
	if err != nil || len(on) != 1 || on[0].Project != "other" || len(off) != 1 || off[0].Name != "Rusty" || !off[0].Since.Equal(now) {
		t.Fatalf("one off: %v, %v, %v", on, off, err)
	}
	// The homelab's own copy stays covered, and the project stays someone else's.
	if Covered(root)["radarr"] != "Rusty" || !Projects(root)["rusty"] {
		t.Error("turning the watching off uncovered its apps")
	}
	if got, _ := os.ReadFile(File(root)); string(got) != string(listed) {
		t.Error("data/outside.json was written to")
	}
	if fi, err := os.Stat(OffFile(root)); err != nil || fi.Mode().Perm() != 0o600 {
		t.Errorf("the record's mode: %v, %v", fi, err)
	}
	if _, err := SetWatched(root, "nobody", false, now); err == nil {
		t.Error("turned off a stack that isn't listed")
	}
	if _, err := SetWatched(root, "rusty", true, now); err != nil {
		t.Fatal(err)
	}
	if on, off, _ := Watched(root); len(on) != 2 || len(off) != 0 {
		t.Errorf("on again: %v, %v", on, off)
	}
	// A record that can't be read turns nothing off.
	if err := os.WriteFile(OffFile(root), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if on, _, _ := Watched(root); len(on) != 2 {
		t.Errorf("a broken record turned a stack off: %v", on)
	}
}
