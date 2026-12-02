package storage

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/diskspace"
)

// Space is one thing that takes room on the disk, and what it grew since the
// night before and since a week before; nil until there is one to compare.
type Space struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Bytes int64  `json:"bytes"`
	Day   *int64 `json:"day,omitempty"`
	Week  *int64 `json:"week,omitempty"`
	// Partial: some of it couldn't be read, so it takes at least this.
	Partial bool `json:"partial,omitempty"`
	// cut: the time ran out, so there is nothing to compare it with.
	cut bool
}

// Night is what each space took one night, by its ID.
type Night struct {
	Day   string           `json:"day"` // 2006-01-02, local
	Sizes map[string]int64 `json:"sizes"`
}

// Place is a folder to measure as one space. Folders sharing an ID are added.
type Place struct{ ID, Name, Path string }

// Measure is what the places take, largest first; empty ones are left out. A
// place inside another counts once, as itself. It never follows a link, never
// goes onto another disk, and never so much as looks at a path in skip: a
// cloud drive's mount, which would count files that aren't here, or hang.
func Measure(ctx context.Context, places []Place, skip []string) []Space {
	never := map[string]bool{}
	for _, p := range skip {
		never[filepath.Clean(p)] = true
	}
	own := map[string]bool{}
	for _, p := range places {
		own[filepath.Clean(p.Path)] = true
	}
	// A file with two names (a download and its place in the library) is one.
	by, seen, links := map[string]*Space{}, map[string]bool{}, map[string]bool{}
	var out []*Space
	for _, p := range places {
		top := filepath.Clean(p.Path)
		if p.Path == "" || seen[top] || never[top] {
			continue
		}
		seen[top] = true
		disk := diskspace.ID(top)
		s := by[p.ID]
		if s == nil {
			s = &Space{ID: p.ID, Name: p.Name}
			by[p.ID] = s
			out = append(out, s)
		}
		_ = filepath.WalkDir(top, func(path string, d fs.DirEntry, err error) error {
			if ctx.Err() != nil {
				s.Partial, s.cut = true, true
				return ctx.Err()
			}
			if err != nil {
				if !os.IsNotExist(err) {
					s.Partial = true
				}
				return nil
			}
			if d.IsDir() {
				if path != top && (own[path] || never[path] || diskspace.ID(path) != disk) {
					return fs.SkipDir
				}
				return nil
			}
			if d.Type().IsRegular() {
				if info, err := d.Info(); err == nil {
					n, link := diskspace.OnDisk(info)
					if link == "" || !links[link] {
						s.Bytes += n
					}
					if link != "" {
						links[link] = true
					}
				}
			}
			return nil
		})
	}
	list := []Space{}
	for _, s := range out {
		if s.Bytes > 0 {
			list = append(list, *s)
		}
	}
	SortSpaces(list)
	return list
}

// SortSpaces puts the largest first.
func SortSpaces(list []Space) {
	sort.SliceStable(list, func(i, j int) bool { return list[i].Bytes > list[j].Bytes })
}

// Grown keeps tonight's sizes with the nights before (diskspace.KeepDays of
// them) and gives each space what it grew since the last night before, and
// since the night nearest a week ago (6 to 8 days).
func Grown(spaces []Space, before []Night, now time.Time) ([]Space, []Night) {
	today := now.Format(time.DateOnly)
	oldest := now.AddDate(0, 0, -diskspace.KeepDays).Format(time.DateOnly)
	nights := []Night{}
	for _, n := range before {
		if n.Day < today && n.Day >= oldest {
			nights = append(nights, n)
		}
	}
	sort.Slice(nights, func(i, j int) bool { return nights[i].Day < nights[j].Day })
	find := func(days ...int) map[string]int64 {
		for _, d := range days {
			want := now.AddDate(0, 0, -d).Format(time.DateOnly)
			for _, n := range nights {
				if n.Day == want {
					return n.Sizes
				}
			}
		}
		return nil
	}
	day, week := find(1), find(7, 8, 6)
	since := func(was map[string]int64, s Space) *int64 {
		n, ok := was[s.ID]
		if !ok || s.cut {
			return nil
		}
		n = s.Bytes - n
		return &n
	}
	tonight := Night{Day: today, Sizes: map[string]int64{}}
	out := append([]Space{}, spaces...)
	for i, s := range out {
		out[i].Day, out[i].Week = since(day, s), since(week, s)
		// One cut short would look like a drop, and a jump the night after. What
		// can't be read is the same every night, so it compares.
		if !s.cut {
			tonight.Sizes[s.ID] = s.Bytes
		}
	}
	return out, append(nights, tonight)
}

// DockerSize reads a size as docker writes it: "37.01GB", "493MB", "0B".
func DockerSize(s string) int64 {
	s = strings.TrimSpace(s)
	for _, u := range []struct {
		unit string
		by   float64
	}{{"TB", 1e12}, {"GB", 1e9}, {"MB", 1e6}, {"kB", 1e3}, {"KB", 1e3}, {"B", 1}} {
		if n, ok := strings.CutSuffix(s, u.unit); ok {
			v, err := strconv.ParseFloat(strings.TrimSpace(n), 64)
			if err != nil || v < 0 {
				return 0
			}
			return int64(v * u.by)
		}
	}
	return 0
}
