// Package outside watches Compose stacks the homelab doesn't run: a media
// stack started from its own folder, say, beside the homelab on the same
// machine. data/outside.json names each one; the watchdog checks its
// containers, the mounts it needs, the jobs it runs by itself (each leaves a
// small status file when it finishes), and its addresses, and alerts as for
// the homelab's own apps. It never starts, stops, restarts or updates any of
// them: they are someone else's to run.
package outside

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// File is where the outside stacks are listed, in the homelab's data folder.
func File(root string) string { return filepath.Join(root, "data", "outside.json") }

// Config is data/outside.json.
type Config struct {
	Stacks []Stack `json:"stacks"`
}

// Stack is one Compose project run outside the homelab.
type Stack struct {
	// Name is what alerts and Status call it ("Rusty").
	Name string `json:"name"`
	// Project is its Compose project (com.docker.compose.project).
	Project string `json:"project"`
	// Services must each have a container; without them, a container
	// removed altogether would go unnoticed. Optional.
	Services []string `json:"services,omitempty"`
	// Stopped are services kept stopped on purpose: not a failure.
	Stopped []string `json:"stopped,omitempty"`
	Mounts  []Mount  `json:"mounts,omitempty"`
	Jobs    []Job    `json:"jobs,omitempty"`
	Checks  []Check  `json:"checks,omitempty"`
	// Covers are the homelab's own apps (by ID, "seerr") whose job this
	// stack does: the homelab's copy isn't counted as missing. Optional.
	Covers []string `json:"covers,omitempty"`
	// About says in a few words what each service does ("plex": "Plays the
	// movies and shows"), under its name on Home's tiles. Optional.
	About map[string]string `json:"about,omitempty"`
}

// Mount is a folder that must be a mounted file system (not the empty
// folder left when it isn't), and answer.
type Mount struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

// Job is a task the stack runs by itself (cron, say), which writes Status
// as JSON when it finishes: {"finished": RFC 3339 time, "ok": bool,
// "detail": "…"}. It fails when the file is missing, says ok false, or is
// older than MaxAge.
type Job struct {
	Name   string   `json:"name"`
	Status string   `json:"status"`
	MaxAge Duration `json:"max_age"`
}

// Check is an address to ask, without following redirects. With Expect,
// only that status passes (302 for a page behind a sign-in, say); without,
// any answer below 500 does.
type Check struct {
	Name   string `json:"name"`
	URL    string `json:"url"`
	Expect int    `json:"expect,omitempty"`
}

// Duration is a time.Duration written as "45m", "26h", or in days, "8d".
type Duration time.Duration

func (d *Duration) UnmarshalJSON(b []byte) error {
	var s string
	if err := json.Unmarshal(b, &s); err != nil {
		return fmt.Errorf("a duration is written as text, such as \"45m\", \"26h\" or \"8d\"")
	}
	v, err := parseDuration(s)
	if err != nil {
		return err
	}
	*d = Duration(v)
	return nil
}

func (d Duration) MarshalJSON() ([]byte, error) { return json.Marshal(time.Duration(d).String()) }

func parseDuration(s string) (time.Duration, error) {
	s = strings.TrimSpace(s)
	if days, ok := strings.CutSuffix(s, "d"); ok {
		n, err := strconv.ParseFloat(days, 64)
		if err != nil || n <= 0 {
			return 0, fmt.Errorf("%q is not a duration (\"8d\")", s)
		}
		return time.Duration(n * float64(24*time.Hour)), nil
	}
	v, err := time.ParseDuration(s)
	if err != nil || v <= 0 {
		return 0, fmt.Errorf("%q is not a duration (\"45m\", \"26h\", \"8d\")", s)
	}
	return v, nil
}

// Load reads data/outside.json: no file is no outside stacks. A field it
// doesn't know is an error, so a misspelt one is said rather than ignored.
func Load(root string) ([]Stack, error) {
	data, err := os.ReadFile(File(root))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	var c Config
	if err := dec.Decode(&c); err != nil {
		return nil, fmt.Errorf("data/outside.json: %w", err)
	}
	seen := map[string]bool{}
	for i, s := range c.Stacks {
		if err := s.valid(); err != nil {
			return nil, fmt.Errorf("data/outside.json: stack %d: %w", i+1, err)
		}
		if seen[s.Project] {
			return nil, fmt.Errorf("data/outside.json: the Compose project %q is listed twice", s.Project)
		}
		seen[s.Project] = true
	}
	return c.Stacks, nil
}

func (s Stack) valid() error {
	switch {
	case strings.TrimSpace(s.Name) == "":
		return errors.New("it needs a name")
	case strings.TrimSpace(s.Project) == "":
		return fmt.Errorf("%s needs its Compose project", s.Name)
	}
	for _, id := range s.Covers {
		if strings.TrimSpace(id) == "" || strings.TrimSpace(id) != id {
			return fmt.Errorf("%s: covers lists apps by ID (\"seerr\"), not %q", s.Name, id)
		}
	}
	for _, m := range s.Mounts {
		if m.Name == "" || m.Path == "" {
			return fmt.Errorf("%s: each mount needs a name and a path", s.Name)
		}
	}
	for _, j := range s.Jobs {
		if j.Name == "" || j.Status == "" || j.MaxAge <= 0 {
			return fmt.Errorf("%s: each job needs a name, its status file and a max_age", s.Name)
		}
	}
	for _, c := range s.Checks {
		if c.Name == "" || !(strings.HasPrefix(c.URL, "http://") || strings.HasPrefix(c.URL, "https://")) {
			return fmt.Errorf("%s: each check needs a name and an http(s) url", s.Name)
		}
	}
	return nil
}

// Projects are the outside stacks' Compose projects, which are never taken
// for the homelab's own apps running elsewhere. A file that can't be read
// gives none: the watchdog says what is wrong with it.
func Projects(root string) map[string]bool {
	stacks, _ := Load(root)
	out := map[string]bool{}
	for _, s := range stacks {
		out[s.Project] = true
	}
	return out
}

// Covered are the homelab's own apps an outside stack stands in for, by ID,
// each with the stack's name (the first listed, when two cover it). A file
// that can't be read gives none.
func Covered(root string) map[string]string {
	stacks, _ := Load(root)
	out := map[string]string{}
	for _, s := range stacks {
		for _, id := range s.Covers {
			if out[id] == "" {
				out[id] = s.Name
			}
		}
	}
	return out
}

// expand turns a leading ~ into the home folder.
func expand(p string) string {
	if p == "~" || strings.HasPrefix(p, "~/") {
		if home, err := os.UserHomeDir(); err == nil {
			return filepath.Join(home, strings.TrimPrefix(p, "~"))
		}
	}
	return p
}
