package outside

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/health"
)

// Env is what the checks need from the machine, so tests can stand in.
type Env struct {
	Containers []docker.Container
	Now        time.Time
	HTTP       *http.Client
	// Mounted reports whether path is a mounted file system
	// (diskspace.Mounted). It is given a few seconds: a mount that hangs
	// (a FUSE file system whose program died) counts as not mounted.
	Mounted func(path string) bool
}

// mountWait is how long a mount has to answer.
var mountWait = 5 * time.Second

// Checks are every outside stack's results, named "<stack>: <what>" so an
// alert says whose they are.
func Checks(ctx context.Context, stacks []Stack, env Env) []health.Result {
	var out []health.Result
	for _, s := range stacks {
		out = append(out, s.containers(env.Containers)...)
		for _, m := range s.Mounts {
			out = append(out, s.mount(m, env.Mounted))
		}
		for _, j := range s.Jobs {
			out = append(out, s.job(j, env.Now))
		}
		for _, c := range s.Checks {
			out = append(out, s.check(ctx, c, env.HTTP))
		}
	}
	return out
}

func (s Stack) name(what string) string { return s.Name + ": " + what }

func passed(name string) health.Result { return health.Result{Name: name, Status: http.StatusOK} }

func failed(name, why string) health.Result {
	return health.Result{Name: name, Err: errors.New(why)}
}

// containers: each of the project's containers runs and isn't unhealthy,
// except those kept stopped on purpose; each listed service has one.
func (s Stack) containers(all []docker.Container) []health.Result {
	var out []health.Result
	have := map[string]bool{}
	for _, c := range all {
		if c.Project() != s.Project {
			continue
		}
		svc := c.Service()
		have[svc] = true
		n := s.name(svc)
		switch state, problem := s.judge(c); {
		case state == KeptStopped:
			// Stopped on purpose: nothing to say.
		case problem != "":
			out = append(out, failed(n, problem))
		default:
			out = append(out, passed(n))
		}
	}
	for _, svc := range s.Services {
		if !have[svc] {
			out = append(out, failed(s.name(svc), "its container is gone"))
		}
	}
	if len(have) == 0 && len(s.Services) == 0 {
		out = append(out, failed(s.Name, fmt.Sprintf("no containers in its Compose project (%s)", s.Project)))
	}
	return out
}

func (s Stack) mount(m Mount, mounted func(string) bool) health.Result {
	n := s.name(m.Name)
	path := expand(m.Path)
	answer := make(chan bool, 1)
	go func() { answer <- mounted(path) }()
	select {
	case ok := <-answer:
		if !ok {
			return failed(n, path+" is not mounted")
		}
		return passed(n)
	case <-time.After(mountWait):
		return failed(n, path+" doesn't answer (the program behind the mount may have stopped)")
	}
}

// status is what a job leaves when it finishes.
type status struct {
	Finished time.Time `json:"finished"`
	OK       *bool     `json:"ok"`
	Detail   string    `json:"detail"`
}

func (s Stack) job(j Job, now time.Time) health.Result {
	n := s.name(j.Name)
	path := expand(j.Status)
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return failed(n, "it hasn't finished yet: no "+path)
	}
	if err != nil {
		return failed(n, err.Error())
	}
	var st status
	if err := json.Unmarshal(data, &st); err != nil || st.Finished.IsZero() || st.OK == nil {
		return failed(n, path+" doesn't say when it finished and how (finished, ok)")
	}
	if !*st.OK {
		why := "its last run failed"
		if d := short(st.Detail); d != "" {
			why += ": " + d
		}
		return failed(n, why+", "+ago(now.Sub(st.Finished)))
	}
	if age := now.Sub(st.Finished); age > time.Duration(j.MaxAge) {
		return failed(n, fmt.Sprintf("it last finished %s; it should run at least every %s", ago(age), every(time.Duration(j.MaxAge))))
	}
	return passed(n)
}

func (s Stack) check(ctx context.Context, c Check, hc *http.Client) health.Result {
	n := s.name(c.Name)
	r := health.Check(ctx, hc, n, c.URL)
	if r.Err == nil && c.Expect != 0 && r.Status != c.Expect {
		r.Err = fmt.Errorf("answered HTTP %d, not %d", r.Status, c.Expect)
	}
	return r
}

// short keeps a job's own words to one line.
func short(s string) string {
	s = strings.TrimSpace(strings.SplitN(s, "\n", 2)[0])
	if r := []rune(s); len(r) > 120 {
		s = string(r[:119]) + "…"
	}
	return s
}

// ago says how long ago, roughly: "5 minutes ago", "3 hours ago", "2 days ago".
func ago(d time.Duration) string {
	if d < time.Minute {
		return "just now"
	}
	return every(d) + " ago"
}

// every says a duration roughly: "45 minutes", "26 hours", "8 days".
func every(d time.Duration) string {
	unit := func(n int, one string) string {
		if n == 1 {
			return "1 " + one
		}
		return fmt.Sprintf("%d %ss", n, one)
	}
	switch {
	case d < 2*time.Hour:
		return unit(max(1, int(d.Round(time.Minute)/time.Minute)), "minute")
	case d < 72*time.Hour:
		return unit(int(d.Round(time.Hour)/time.Hour), "hour")
	default:
		return unit(int(d.Round(24*time.Hour)/(24*time.Hour)), "day")
	}
}
