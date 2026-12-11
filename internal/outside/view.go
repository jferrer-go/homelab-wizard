package outside

import (
	"fmt"
	"slices"
	"sort"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/docker"
)

// A container's state, as a screen shows it.
const (
	Running     = "running"
	Starting    = "starting"     // running, its healthcheck not passed yet
	Unhealthy   = "unhealthy"    // running but unhealthy
	Restarting  = "restarting"   // keeps restarting
	Stopped     = "stopped"      // stopped by itself
	KeptStopped = "kept stopped" // stopped, and listed in stopped: on purpose
	Gone        = "gone"         // a listed service with no container
)

// View is an outside stack as a screen shows it, read only: the homelab
// never starts, stops, restarts or updates any of it. Each container's
// state, judged as the watchdog judges it, and the names of the stack's
// other checks (its mounts, jobs and addresses, "<stack>: <what>" as the
// watchdog names them), whose results are the watchdog's last run.
type View struct {
	Name       string          `json:"name"`
	Project    string          `json:"project"`
	Containers []ContainerView `json:"containers"`
	Checks     []string        `json:"checks,omitempty"`
}

// ContainerView is one of an outside stack's containers.
type ContainerView struct {
	Service   string `json:"service"`
	Container string `json:"container,omitempty"`
	// State is one of Running, Starting, Unhealthy, Restarting, Stopped,
	// KeptStopped or Gone.
	State string `json:"state"`
	// Problem is what the watchdog says of it ("stopped (exit code 1)");
	// "" while it is fine or kept stopped.
	Problem   string `json:"problem,omitempty"`
	Since     string `json:"since,omitempty"`     // when it last started (RFC 3339), while running
	StoppedAt string `json:"stoppedAt,omitempty"` // when it stopped (RFC 3339), while stopped
	Restarts  int    `json:"restarts,omitempty"`  // restarts by its restart policy since it was created
	// About is what it does, from the stack's about (outside.json); "" when not said.
	About string `json:"about,omitempty"`
}

// Views are the stacks as a screen shows them, from the containers on the
// machine. Each stack's containers are in service order, a listed service
// with none last.
func Views(stacks []Stack, all []docker.Container) []View {
	out := make([]View, 0, len(stacks))
	for _, s := range stacks {
		v := View{Name: s.Name, Project: s.Project, Containers: []ContainerView{}}
		have := map[string]bool{}
		for _, c := range all {
			if c.Project() != s.Project {
				continue
			}
			have[c.Service()] = true
			state, problem := s.judge(c)
			cv := ContainerView{Service: c.Service(), Container: c.Name, State: state, Problem: problem, Restarts: c.Restarts, About: s.About[c.Service()]}
			if c.Running && !c.StartedAt.IsZero() {
				cv.Since = c.StartedAt.UTC().Format(time.RFC3339)
			}
			if !c.Running && !c.FinishedAt.IsZero() {
				cv.StoppedAt = c.FinishedAt.UTC().Format(time.RFC3339)
			}
			v.Containers = append(v.Containers, cv)
		}
		sort.SliceStable(v.Containers, func(i, j int) bool { return v.Containers[i].Service < v.Containers[j].Service })
		for _, svc := range s.Services {
			if !have[svc] {
				v.Containers = append(v.Containers, ContainerView{Service: svc, State: Gone, Problem: "its container is gone", About: s.About[svc]})
			}
		}
		for _, m := range s.Mounts {
			v.Checks = append(v.Checks, s.name(m.Name))
		}
		for _, j := range s.Jobs {
			v.Checks = append(v.Checks, s.name(j.Name))
		}
		for _, c := range s.Checks {
			v.Checks = append(v.Checks, s.name(c.Name))
		}
		out = append(out, v)
	}
	return out
}

// judge is a container's state, and what the watchdog says of it when it
// isn't fine: the one judgement both the watchdog's checks and the screens
// use.
func (s Stack) judge(c docker.Container) (state, problem string) {
	switch {
	case slices.Contains(s.Stopped, c.Service()) && !c.Running:
		return KeptStopped, ""
	case !c.Running:
		why := "stopped"
		if c.ExitCode != 0 {
			why = fmt.Sprintf("stopped (exit code %d)", c.ExitCode)
		}
		if c.OOMKilled {
			why = "stopped: it ran out of memory"
		}
		return Stopped, why
	case c.State == "restarting":
		return Restarting, "keeps restarting"
	case c.Health == "unhealthy":
		return Unhealthy, "running but unhealthy"
	case c.Health == "starting":
		return Starting, ""
	}
	return Running, ""
}
