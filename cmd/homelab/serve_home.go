package main

import (
	"context"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/Snooper42/homelab-wizard/internal/core"
	"github.com/Snooper42/homelab-wizard/internal/tailnet"
)

// homeStatusFor is how long Tailscale's status is kept before it's read
// again for the next device.
const homeStatusFor = 15 * time.Second

// atHome is the web page's AtHome (the owner, Nov 26: it answers only at
// home, so a stolen device away from home gets nothing): whether a tailnet
// device is on the home network now, by Tailscale's status, read at most
// every homeStatusFor. A status that can't be read says no.
//
// A server that isn't in a home (a machine in a datacenter, reached only
// over the tailnet) has no home network, so every device is away and the
// web page answers none. COMPANION_TAILNET_AWAY=yes lets tailnet devices in
// there without asking Tailscale; every call still needs a paired phone's
// token. It's read from .env on each request, so it takes effect, and goes,
// without a restart.
func (h *homelab) atHome(ctx context.Context) func(netip.Addr) bool {
	var mu sync.Mutex
	var status []byte
	var read time.Time
	return func(ip netip.Addr) bool {
		if tailnetAway(h.envMap()) {
			return true
		}
		mu.Lock()
		defer mu.Unlock()
		if time.Since(read) > homeStatusFor {
			c, cancel := context.WithTimeout(ctx, 10*time.Second)
			out, err := core.TailnetStatus(c, h.root)
			cancel()
			status, read = out, time.Now()
			if err != nil {
				status = nil
			}
		}
		return tailnet.AtHome(status, ip.String())
	}
}

// tailnetAway is whether COMPANION_TAILNET_AWAY lets tailnet devices in
// away from home: yes or true, in any case. Anything else, empty included,
// keeps the web page at home.
func tailnetAway(env map[string]string) bool {
	switch strings.ToLower(strings.TrimSpace(env["COMPANION_TAILNET_AWAY"])) {
	case "yes", "true":
		return true
	}
	return false
}
