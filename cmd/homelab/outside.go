package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/diskspace"
	"github.com/Snooper42/homelab-wizard/internal/docker"
	"github.com/Snooper42/homelab-wizard/internal/health"
	"github.com/Snooper42/homelab-wizard/internal/outside"
)

// outsideChecks are the checks of the stacks run outside the homelab
// (data/outside.json, internal/outside): their containers, mounts, jobs
// and addresses, alerted about as the homelab's own are. They are never
// restarted: only appChecks' apps are healed. A job's own words and an
// address are someone else's text, bound for an alert: .env's secrets and
// anything shaped like a password or token are hidden first, as in a log a
// phone reads (phoneLog).
func (h *homelab) outsideChecks(ctx context.Context, containers []docker.Container, now time.Time) []health.Result {
	stacks, _, err := outside.Watched(h.root)
	if err != nil {
		return []health.Result{{Name: "outside stacks", Err: errors.New(h.phoneLog(err.Error()))}}
	}
	if len(stacks) == 0 {
		return nil
	}
	results := outside.Checks(ctx, stacks, outside.Env{Containers: containers, Now: now,
		HTTP: &http.Client{Timeout: 10 * time.Second}, Mounted: diskspace.Mounted})
	for i, r := range results {
		if r.Err != nil {
			results[i].Err = errors.New(h.phoneLog(r.Err.Error()))
		}
	}
	return results
}

// outsideCmd is homelab outside: the outside stacks' checks, now.
func (h *homelab) outsideCmd(ctx context.Context, args []string) error {
	fs := newFlags("outside")
	if _, err := parseFlags(fs, args); err != nil {
		return err
	}
	stacks, off, err := outside.Watched(h.root)
	if err != nil {
		return err
	}
	for _, s := range off {
		h.ui.Info("%s isn't watched since %s: Settings on the web page turns it on again", s.Name, s.Since.Local().Format("Jan 2, 15:04"))
	}
	if len(stacks) == 0 && len(off) > 0 {
		return nil
	}
	if len(stacks) == 0 {
		h.ui.Info("no outside stacks: list one in %s to have the watchdog check it (docs/Monitoring.md, Stacks run outside the homelab)", outside.File(h.root))
		return nil
	}
	client, err := h.docker(ctx)
	if err != nil {
		return err
	}
	containers, err := client.Containers(ctx)
	if err != nil {
		return err
	}
	for _, s := range stacks {
		for _, id := range s.Covers {
			if a, ok := h.catalog.Get(id); !ok || a.ID != id {
				h.ui.Warn("%s covers %q, which isn't one of the homelab's apps (homelab list names them)", s.Name, id)
			}
		}
	}
	failing := 0
	for _, r := range h.outsideChecks(ctx, containers, time.Now()) {
		if r.OK() {
			h.ui.OK("%s", r.Name)
			continue
		}
		failing++
		h.ui.Fail("%s: %s", r.Name, r.Problem())
	}
	if failing > 0 {
		return fmt.Errorf("%d check(s) failing", failing)
	}
	var names []string
	for _, s := range stacks {
		names = append(names, s.Name)
	}
	h.ui.Printf("\n  %s\n", h.ui.Green("All of "+strings.Join(names, ", ")+" checks passed."))
	return nil
}
