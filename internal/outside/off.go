package outside

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/lockedfile"
)

// OffFile is where the stacks nobody watches for now are kept, apart from
// data/outside.json, which is written by hand and never by the homelab.
func OffFile(root string) string { return filepath.Join(root, "data", "outside-off.json") }

// Unwatched is a listed stack whose watching is turned off.
type Unwatched struct {
	Name    string    `json:"name"`
	Project string    `json:"project"`
	Since   time.Time `json:"since"`
}

type offRecord struct {
	Off map[string]time.Time `json:"off"` // by Compose project: since when
}

func parseOff(data []byte) map[string]time.Time {
	var r offRecord
	if json.Unmarshal(data, &r) != nil || r.Off == nil {
		return map[string]time.Time{}
	}
	return r.Off
}

// Watched splits the listed stacks into those watched and those turned off.
// A record of the second that can't be read turns none off: a stack is
// watched unless somebody said otherwise. What a stack covers and its
// project (Covered, Projects) hold either way: the homelab doesn't start its
// own copy of an app because nobody looks at the other one.
func Watched(root string) (on []Stack, off []Unwatched, err error) {
	stacks, err := Load(root)
	if err != nil || len(stacks) == 0 {
		return nil, nil, err
	}
	data, _ := os.ReadFile(OffFile(root))
	since := parseOff(data)
	for _, s := range stacks {
		if t, is := since[s.Project]; is {
			off = append(off, Unwatched{Name: s.Name, Project: s.Project, Since: t})
		} else {
			on = append(on, s)
		}
	}
	return on, off, nil
}

// SetWatched turns the watching of a listed stack on or off, and gives its
// name. Its containers are never touched. A project no longer listed is
// dropped from the record as it is saved.
func SetWatched(root, project string, on bool, now time.Time) (string, error) {
	stacks, err := Load(root)
	if err != nil {
		return "", err
	}
	name, listed := "", map[string]bool{}
	for _, s := range stacks {
		listed[s.Project] = true
		if s.Project == project {
			name = s.Name
		}
	}
	if name == "" {
		return "", fmt.Errorf("no stack with that project in data/outside.json")
	}
	return name, lockedfile.Update(OffFile(root), 0o600, func(old []byte) ([]byte, bool) {
		off := parseOff(old)
		for p := range off {
			if !listed[p] {
				delete(off, p)
			}
		}
		if on {
			delete(off, project)
		} else if _, already := off[project]; !already {
			off[project] = now.UTC().Truncate(time.Second)
		}
		data, err := json.MarshalIndent(offRecord{Off: off}, "", "  ")
		return data, err == nil
	})
}
