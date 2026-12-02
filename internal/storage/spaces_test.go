package storage

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestMeasure(t *testing.T) {
	root := t.TempDir()
	put := func(n int, parts ...string) {
		p := filepath.Join(append([]string{root}, parts...)...)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, make([]byte, n*4096), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	put(10, "media", "photos", "library", "a.jpg")
	put(5, "media", "photos", "upload", "b.jpg")
	put(3, "media", "photos", "thumbs", "a.webp")
	put(2, "media", "films", "x.mkv")
	put(90, "media", "cloud", "not-here.mkv")
	put(50, "elsewhere", "big")
	// A second name for a file counts once, and a sparse file only what it holds.
	if runtime.GOOS != "windows" {
		if err := os.Link(filepath.Join(root, "media", "films", "x.mkv"), filepath.Join(root, "media", "films", "again.mkv")); err != nil {
			t.Fatal(err)
		}
		f, err := os.Create(filepath.Join(root, "media", "films", "cache"))
		if err != nil {
			t.Fatal(err)
		}
		_ = f.Truncate(1 << 30)
		_ = f.Close()
	}
	_ = os.Symlink(filepath.Join(root, "elsewhere"), filepath.Join(root, "media", "link"))
	in := func(p ...string) string { return filepath.Join(append([]string{root, "media"}, p...)...) }
	got := Measure(context.Background(), []Place{
		{"photos", "Photos", in("photos", "library")}, {"photos", "Photos", in("photos", "upload")},
		{"thumbs", "Thumbnails", in("photos", "thumbs")}, {"media", "Other media", in()}, {"media2", "Again", in()},
		{"gone", "Gone", filepath.Join(root, "missing")}, {"unset", "Unset", ""},
	}, []string{in("cloud")})
	want := []Space{{ID: "photos", Name: "Photos", Bytes: 15 * 4096}, {ID: "thumbs", Name: "Thumbnails", Bytes: 3 * 4096}, {ID: "media", Name: "Other media", Bytes: 2 * 4096}}
	if len(got) != len(want) {
		t.Fatalf("%+v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("%+v, want %+v", got[i], want[i])
		}
	}
	stopped, cancel := context.WithCancel(context.Background())
	cancel()
	if got := Measure(stopped, []Place{{"media", "Media", in()}}, nil); len(got) != 0 {
		t.Errorf("stopped before it began: %+v", got)
	}
}

func TestGrown(t *testing.T) {
	now := time.Date(2026, 12, 9, 3, 30, 0, 0, time.Local)
	before := []Night{
		{"2026-12-09", map[string]int64{"photos": 1}}, // an earlier run today gives way
		{"2026-12-08", map[string]int64{"photos": 900, "docker": 50}},
		{"2026-12-01", map[string]int64{"photos": 400}},
		{"2026-01-01", map[string]int64{"photos": 5}},
	}
	got, nights := Grown([]Space{{ID: "photos", Bytes: 1000}, {ID: "docker", Bytes: 40}, {ID: "new", Bytes: 7}, {ID: "half", Bytes: 3, Partial: true, cut: true}}, before, now)
	if *got[0].Day != 100 || *got[0].Week != 600 || *got[1].Day != -10 || got[1].Week != nil || got[2].Day != nil {
		t.Errorf("%+v", got)
	}
	if len(nights) != 3 || nights[0].Day != "2026-12-01" || nights[2].Sizes["photos"] != 1000 {
		t.Errorf("%+v", nights)
	}
	if _, ok := nights[2].Sizes["half"]; ok {
		t.Error("a size read in part is kept to compare with")
	}
}

func TestDockerSize(t *testing.T) {
	for s, want := range map[string]int64{"37.01GB": 37010000000, "493MB": 493000000, "0B": 0, "1.5kB": 1500, "2TB": 2e12, "": 0, "many": 0} {
		if got := DockerSize(s); got != want {
			t.Errorf("%q: %d, want %d", s, got, want)
		}
	}
}
