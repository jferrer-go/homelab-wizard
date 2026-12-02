// Package dnsrelay answers DNS on this machine's home-network address and
// passes each lookup to AdGuard Home where this machine itself reaches it
// (127.0.0.1:53). It is for a machine whose container engine doesn't let
// the home network reach AdGuard Home's own port: on the owner's Mac (Nov
// 30, 2026; ISSUE-0029) AdGuard Home answered at 127.0.0.1 while nothing in
// the house reached its port at the Mac's address, though a plain program
// on the Mac was reachable from the house.
//
// It passes the bytes of each lookup and answer as they are: it reads no
// names, and keeps only the last device it answered (Seen). It answers only addresses a home network, the
// tailnet or this machine itself can have, a bounded number at a time,
// each within a few seconds.
package dnsrelay

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"
)

// Relay is one relay: where it listens, and where it passes lookups to.
type Relay struct {
	// Upstream is where AdGuard Home answers this machine: "127.0.0.1:53".
	Upstream string
	// Address is this machine's home-network address now (domain.LANAddress).
	Address func() (string, error)
	// Port is the port it listens on: 53.
	Port int
	// Follow is how often the address is looked at again, so a new one
	// from the router is followed: 30 seconds when zero.
	Follow time.Duration
	// Say is told when it starts and stops listening, and why; nil says
	// nothing.
	Say func(format string, args ...any)
	// Listening, when set, is told the addresses it listens on (the tests
	// ask for port 0 and read the ports here).
	Listening func(udp, tcp net.Addr)
	// On, when set, is asked every Tick: false stops the relay, so switched
	// off (homelab adguard relay off) it lets the port go within seconds.
	On func() bool
	// Now, when set, is told where it answers each time that changes: the
	// address and port, or "" when it stops (for its Status file).
	Now func(at string)
	// Tick is how often On is asked: 2 seconds when zero.
	Tick time.Duration
	// Seen, when set, is told the address of each caller it answers (never
	// what was asked), for the setup's "check a device" step.
	Seen func(from netip.Addr)
}

const (
	// maxAtOnce is how many lookups it passes on at once; more wait their
	// turn (TCP) or are dropped (UDP), as a busy DNS server drops them.
	maxAtOnce = 256
	// answerWithin is how long a lookup may wait for AdGuard Home's answer.
	answerWithin = 5 * time.Second
	// idleTCP is how long a TCP connection may sit with nothing passed.
	idleTCP = 30 * time.Second
)

// Allowed says whether a caller may be answered: an address a home
// network, the tailnet (100.64.0.0/10) or this machine itself can have.
// Anyone else (a public address that found the port) gets nothing.
func Allowed(addr netip.Addr) bool {
	addr = addr.Unmap()
	return addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() || tailnet.Contains(addr)
}

var tailnet = netip.MustParsePrefix("100.64.0.0/10")

func (r Relay) now(at string) {
	if r.Now != nil {
		r.Now(at)
	}
}

// Key switches the relay on in .env: ADGUARD_DNS_RELAY=true.
const Key = "ADGUARD_DNS_RELAY"

// Status is what the relay last said of itself, for AdGuard Home's page
// (data/dns-relay.json): where it answers, or why it doesn't.
type Status struct {
	// Listening is where it answers ("192.168.1.10:53"), "" when it doesn't.
	Listening string `json:"listening,omitempty"`
	// Problem is why it doesn't, in words, while it is switched on.
	Problem string `json:"problem,omitempty"`
	// LastFrom is the last device other than this machine it answered (its
	// address only, never what it asked), and LastAt when: the setup's
	// "check a device" step.
	LastFrom string    `json:"lastFrom,omitempty"`
	LastAt   time.Time `json:"lastAt,omitzero"`
	// At is when it said so.
	At time.Time `json:"at"`
}

// StatusPath is where the relay keeps its Status.
func StatusPath(root string) string { return filepath.Join(root, "data", "dns-relay.json") }

// LoadStatus reads the Status; none (or unreadable) is the zero Status.
func LoadStatus(path string) Status {
	var s Status
	if data, err := os.ReadFile(path); err == nil { // #nosec G304 -- the homelab's own data folder
		_ = json.Unmarshal(data, &s)
	}
	return s
}

// Save writes the Status.
func (s Status) Save(path string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	data, _ := json.MarshalIndent(s, "", "  ")
	return os.WriteFile(path, append(data, '\n'), 0o644) // #nosec G306 -- an address and a sentence, no secret
}

func (r Relay) say(format string, args ...any) {
	if r.Say != nil {
		r.Say(format, args...)
	}
}

// Run relays until ctx ends: it listens on the home-network address,
// moves when the address changes, and stops listening while there is none.
// It fails when the port can't be taken there.
func (r Relay) Run(ctx context.Context) error {
	follow, tick := r.Follow, r.Tick
	if follow <= 0 {
		follow = 30 * time.Second
	}
	if tick <= 0 {
		tick = 2 * time.Second
	}
	var (
		at     string
		stop   func()
		looked time.Time
	)
	defer func() {
		if stop != nil {
			stop()
		}
	}()
	for {
		if r.On != nil && !r.On() {
			r.say("switched off: not relaying")
			return nil
		}
		if time.Since(looked) < follow {
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(min(tick, follow)):
			}
			continue
		}
		looked = time.Now()
		now, err := r.Address()
		if err != nil {
			now = ""
		}
		if now != at {
			if stop != nil {
				stop()
				stop = nil
				r.say("stopped relaying at %s", at)
				r.now("")
			}
			at = now
			if at != "" {
				if stop, err = r.listen(ctx, at); err != nil {
					return fmt.Errorf("the relay couldn't take port %d at %s: %w", r.Port, at, err)
				}
				r.say("relaying DNS at %s to AdGuard Home at %s", net.JoinHostPort(at, strconv.Itoa(r.Port)), r.Upstream)
				r.now(net.JoinHostPort(at, strconv.Itoa(r.Port)))
			} else {
				r.say("no home-network address: not relaying until there is one")
			}
		}
	}
}

// listen takes the port at ip over UDP and TCP and serves both until the
// returned stop is called (or ctx ends).
func (r Relay) listen(ctx context.Context, ip string) (func(), error) {
	addr := net.JoinHostPort(ip, strconv.Itoa(r.Port))
	var lc net.ListenConfig
	pc, err := lc.ListenPacket(ctx, "udp", addr)
	if err != nil {
		return nil, err
	}
	tcpAddr := addr
	if r.Port == 0 {
		// Port 0 (the tests): TCP takes its own free port.
		tcpAddr = net.JoinHostPort(ip, "0")
	}
	ln, err := lc.Listen(ctx, "tcp", tcpAddr)
	if err != nil {
		pc.Close()
		return nil, err
	}
	if r.Listening != nil {
		r.Listening(pc.LocalAddr(), ln.Addr())
	}
	ctx, cancel := context.WithCancel(ctx)
	var wg sync.WaitGroup
	wg.Add(2)
	go func() { defer wg.Done(); r.serveUDP(ctx, pc) }()
	go func() { defer wg.Done(); r.serveTCP(ctx, ln) }()
	go func() { <-ctx.Done(); pc.Close(); ln.Close() }()
	return func() { cancel(); wg.Wait() }, nil
}

func callerOf(a net.Addr) netip.Addr {
	if ap, err := netip.ParseAddrPort(a.String()); err == nil {
		return ap.Addr()
	}
	return netip.Addr{}
}

// serveUDP passes each lookup on and its answer back, a bounded number at
// once; one beyond them is dropped, and its caller asks again.
func (r Relay) serveUDP(ctx context.Context, pc net.PacketConn) {
	slots := make(chan struct{}, maxAtOnce)
	buf := make([]byte, 65535)
	for {
		n, from, err := pc.ReadFrom(buf)
		if err != nil {
			return
		}
		who := callerOf(from)
		if !Allowed(who) {
			continue
		}
		if r.Seen != nil {
			r.Seen(who)
		}
		select {
		case slots <- struct{}{}:
		default:
			continue
		}
		ask := append([]byte(nil), buf[:n]...)
		go func() {
			defer func() { <-slots }()
			if answer, err := r.exchange(ctx, ask); err == nil {
				_, _ = pc.WriteTo(answer, from)
			}
		}()
	}
}

// exchange asks AdGuard Home one lookup over UDP and returns its answer.
func (r Relay) exchange(ctx context.Context, ask []byte) ([]byte, error) {
	var d net.Dialer
	ctx, cancel := context.WithTimeout(ctx, answerWithin)
	defer cancel()
	c, err := d.DialContext(ctx, "udp", r.Upstream)
	if err != nil {
		return nil, err
	}
	defer c.Close()
	deadline, _ := ctx.Deadline()
	_ = c.SetDeadline(deadline)
	if _, err := c.Write(ask); err != nil {
		return nil, err
	}
	answer := make([]byte, 65535)
	n, err := c.Read(answer)
	if err != nil {
		return nil, err
	}
	return answer[:n], nil
}

// serveTCP passes each connection through to AdGuard Home, a bounded
// number at once, each closed after idleTCP with nothing passed.
func (r Relay) serveTCP(ctx context.Context, ln net.Listener) {
	slots := make(chan struct{}, maxAtOnce)
	for {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		who := callerOf(c.RemoteAddr())
		if !Allowed(who) {
			c.Close()
			continue
		}
		if r.Seen != nil {
			r.Seen(who)
		}
		select {
		case slots <- struct{}{}:
		case <-ctx.Done():
			c.Close()
			return
		}
		go func() {
			defer func() { <-slots }()
			r.pass(ctx, c)
		}()
	}
}

// pass joins a caller's TCP connection to one to AdGuard Home until either
// ends, ctx ends, or nothing passes for idleTCP.
func (r Relay) pass(ctx context.Context, c net.Conn) {
	defer c.Close()
	var d net.Dialer
	dctx, cancel := context.WithTimeout(ctx, answerWithin)
	up, err := d.DialContext(dctx, "tcp", r.Upstream)
	cancel()
	if err != nil {
		return
	}
	defer up.Close()
	done := make(chan struct{}, 2)
	copyIdle := func(dst, src net.Conn) {
		buf := make([]byte, 16*1024)
		for {
			_ = src.SetReadDeadline(time.Now().Add(idleTCP))
			n, err := src.Read(buf)
			if n > 0 {
				_ = dst.SetWriteDeadline(time.Now().Add(answerWithin))
				if _, werr := dst.Write(buf[:n]); werr != nil {
					break
				}
			}
			if err != nil { // the far side closed (io.EOF), or idleTCP passed
				break
			}
		}
		done <- struct{}{}
	}
	go copyIdle(up, c)
	go copyIdle(c, up)
	select {
	case <-done:
	case <-ctx.Done():
	}
}
