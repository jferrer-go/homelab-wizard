// Package dnsguard watches what the household's devices depend on to look
// names up through AdGuard Home: the address they were pointed at, and
// AdGuard Home's own DNS settings.
//
// Every phone and computer at home is set (by hand, or by the router) to
// ask one address for DNS: this machine's home-network address, or its
// Tailscale address. When the router hands this machine another address,
// AdGuard Home still answers on the machine itself, so a check of
// 127.0.0.1 passes while every device in the house fails to open anything.
// The guard records the address AdGuard Home answered on, and says, in
// words, when this machine's address moved away from it.
//
// AdGuard Home keeps its settings in AdGuardHome.yaml, which an update of
// its image can migrate and anyone can change on its page. The guard keeps
// a copy of the file whenever its DNS settings (where it listens, its
// upstream servers) differ from the copy before, so a change that cut the
// house off can be read and put back.
package dnsguard

import (
	"encoding/json"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"

	"gopkg.in/yaml.v3"

	"github.com/Snooper42/homelab-wizard/internal/lockedfile"
)

// Record is where the household's devices find AdGuard Home's DNS, as the
// watchdog last saw it working, and AdGuard Home's DNS settings then.
type Record struct {
	// LAN is this machine's home-network address when AdGuard Home first
	// answered DNS there; Network is that address's network (192.168.1.0/24).
	LAN     string `json:"lan,omitempty"`
	Network string `json:"network,omitempty"`
	// Tailnet is this machine's Tailscale address (100.x.y.z), with Ad
	// blocking on the tailnet running: the nameserver in the tailnet's DNS.
	Tailnet string    `json:"tailnet,omitempty"`
	Since   time.Time `json:"since,omitzero"`
	// Settings are AdGuard Home's DNS settings as last copied, and when.
	Settings   *Settings `json:"settings,omitempty"`
	SettingsAt time.Time `json:"settingsAt,omitzero"`
}

// Path is where the record is kept in the homelab folder.
func Path(root string) string { return filepath.Join(root, "data", "adguard-dns.json") }

// Load reads the record; none yet (or one unreadable) is a zero Record.
func Load(path string) Record {
	var r Record
	if data, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(data, &r)
	}
	return r
}

// Save writes the record.
func (r Record) Save(path string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	data, _ := json.MarshalIndent(r, "", "  ")
	return lockedfile.Write(path, append(data, '\n'), 0o644)
}

// Look is what the watchdog sees now.
type Look struct {
	LAN     string // this machine's home-network address now ("" when it has none)
	Tailnet string // its Tailscale address now ("" when Tailscale is not asked)
	// TailnetAlso is its other Tailscale address that reaches AdGuard Home
	// too: the homelab's Tailscale container's, when Tailnet is this
	// machine's own (the Mac app's). Devices set up with either have DNS.
	TailnetAlso string
	// Bound is the one address AdGuard Home's DNS is published on
	// (ADGUARD_DNS_BIND_IP, else LAN_BIND_IP), "" when it is every address.
	Bound string
	// Answers: AdGuard Home answered a fresh lookup at LAN.
	Answers bool
	// Machine is what the words call this machine (host.Profile's: "this
	// Mac", "this PC"); "this machine" when empty.
	Machine string
	// Renew is where this system renews its address from the router, in
	// its own settings' words; "" says it plainly.
	Renew string
	// Here: AdGuard Home answered a fresh lookup on this machine itself
	// (where it is published for this machine: 127.0.0.1, or Bound).
	Here bool
	// Engine is the container engine's name (docker.Info.Runtime:
	// "OrbStack", "Docker Desktop"), for the words of a fix that is its
	// own; "" when not asked.
	Engine string
}

// machine is the Look's word for this machine, and the household's
// ("Your Mac's").
func (l Look) machine() (this, yours string) {
	this = l.Machine
	if this == "" {
		this = "this machine"
	}
	return this, "Your " + strings.TrimPrefix(this, "this ") + "'s"
}

// Problem is what is wrong with how the devices reach AdGuard Home's DNS,
// in words, and what fixes it for good; "" when nothing is.
func Problem(r Record, now Look) string {
	this, yours := now.machine()
	if now.Bound != "" && now.LAN != "" && now.Bound != now.LAN && isPrivate(now.Bound) {
		return fmt.Sprintf("AdGuard Home's DNS listens only on %s, but %s network address is now %s, so the phones and computers that use it can't look anything up. "+
			"Fix it for good: in your router, reserve %s for %s (a DHCP reservation), then renew its address%s; or set AdGuard Home's DNS address to %s in Settings and run homelab install adguard-home.",
			now.Bound, strings.ToLower(yours[:1])+yours[1:], now.LAN, now.Bound, this, renewWhere(now.Renew), now.LAN)
	}
	if r.LAN != "" && now.LAN != "" && now.LAN != r.LAN && SameNetwork(r.Network, now.LAN) {
		return fmt.Sprintf("%s network address changed from %s to %s, so devices using AdGuard (%s) lost DNS. "+
			"Fix it for good: in your router, reserve %s for %s (a DHCP reservation, sometimes called a static lease), then renew its address%s. Every device works again without being touched. "+
			"Or point the devices (or the router's DNS setting) at %s%s, then run homelab adguard accept.",
			yours, r.LAN, now.LAN, r.LAN, r.LAN, this, renewWhere(now.Renew), now.LAN, tailnetHint(r.Tailnet))
	}
	if r.Tailnet != "" && now.Tailnet != "" && now.Tailnet != r.Tailnet && now.TailnetAlso != r.Tailnet {
		return fmt.Sprintf("Tailscale gave %s a new address, %s in place of %s, so Tailscale devices (Override DNS servers on) lost DNS. "+
			"Fix it: in the Tailscale admin console's DNS page, change the nameserver %s to %s, then run homelab adguard accept.",
			this, now.Tailnet, r.Tailnet, r.Tailnet, now.Tailnet)
	}
	if now.LAN != "" && now.LAN == r.LAN && !now.Answers {
		return fmt.Sprintf("AdGuard Home answers on %s itself, but not at %s, the address the phones and computers ask, so they can't look anything up. "+
			"Restart AdGuard Home (homelab restart adguard-home); if it stays so, homelab adguard check shows where it listens.", this, now.LAN)
	}
	// Never reached from the house (the owner's, Nov 30): with no address
	// recorded yet, the case above can't say so, and a device pointed at
	// this machine got no answer while every check passed. Tailscale
	// devices with ad blocking on the tailnet have their own way in, so
	// then it is no problem of the household's.
	if r.LAN == "" && now.LAN != "" && now.Here && !now.Answers && now.Tailnet == "" {
		return fmt.Sprintf("AdGuard Home answers on %s itself, but nothing on your home network reaches it at %s. "+
			"Keep your devices' DNS on Automatic for now.%s Or have %s answer the house itself: homelab adguard relay on. Or reach it through Tailscale: homelab install tailnet-dns.",
			this, now.LAN, engineFix(now.Engine), this)
	}
	return ""
}

// engineFix is a container engine's own reason a port can't be reached
// from the home network, in brackets after the problem; "" for the rest.
func engineFix(engine string) string {
	if engine != "OrbStack" {
		return ""
	}
	return " With OrbStack, also try System Settings › Privacy & Security › Local Network › OrbStack, then orb stop."
}

// Bound is the one address AdGuard Home's DNS is published on
// (compose/network.yaml's port 53: ADGUARD_DNS_BIND_IP, else LAN_BIND_IP),
// "" when it is every address.
func Bound(env map[string]string) string {
	ip := env["ADGUARD_DNS_BIND_IP"]
	if ip == "" {
		ip = env["LAN_BIND_IP"]
	}
	if ip == "0.0.0.0" {
		return ""
	}
	return ip
}

// HereAddr is where this machine itself reaches AdGuard Home's DNS: the
// address it is published on, or 127.0.0.1 when that is every address.
func HereAddr(env map[string]string) string {
	ip := Bound(env)
	if ip == "" {
		ip = "127.0.0.1"
	}
	return net.JoinHostPort(ip, "53")
}

// Devices is what AdGuard Home's page shows the household: the address to
// give the phones and computers (or the router), whether AdGuard Home
// answers there now, the Tailscale one, and what is wrong, in words.
type Devices struct {
	// LAN is this machine's home-network address, "" when it has none.
	LAN string `json:"lan"`
	// LANAnswers: AdGuard Home answered a fresh lookup at LAN.
	LANAnswers bool `json:"lanAnswers"`
	// Here: it answered on this machine itself.
	Here bool `json:"here"`
	// Tailnet is this machine's Tailscale address, when ad blocking on the
	// tailnet passes lookups sent there to AdGuard Home.
	Tailnet string `json:"tailnet,omitempty"`
	// Recorded is the address the devices were set up with, when it isn't
	// LAN any more.
	Recorded string `json:"recorded,omitempty"`
	// Engine is the container engine's name when the house can't reach
	// AdGuard Home and this machine can, for the engine's own fix.
	Engine string `json:"engine,omitempty"`
	// Problem is Problem's words, "" when all is well.
	Problem string `json:"problem,omitempty"`
	// RelayOn: the relay is switched on (ADGUARD_DNS_RELAY), so this
	// machine answers the house itself (internal/dnsrelay).
	RelayOn bool `json:"relayOn"`
	// RelayProblem is why the relay, switched on, isn't answering, in
	// words ("couldn't take port 53 at 192.168.1.10: ..."); "" otherwise.
	RelayProblem string `json:"relayProblem,omitempty"`
	// LastDevice is the last device other than this machine the relay
	// answered (its address), and LastDeviceAt when (RFC 3339): the
	// setup's "check a device" step.
	LastDevice   string `json:"lastDevice,omitempty"`
	LastDeviceAt string `json:"lastDeviceAt,omitempty"`
}

// Devices is the page's view of a look.
func (r Record) Devices(now Look) Devices {
	d := Devices{LAN: now.LAN, LANAnswers: now.Answers, Here: now.Here, Tailnet: now.Tailnet, Problem: Problem(r, now)}
	if now.Here && !now.Answers {
		d.Engine = now.Engine
	}
	if r.LAN != "" && r.LAN != now.LAN {
		d.Recorded = r.LAN
	}
	return d
}

// renewWhere is where to renew the address, in brackets, or how.
func renewWhere(where string) string {
	if where == "" {
		return " (or restart it)"
	}
	return " (" + where + ")"
}

func tailnetHint(ts string) string {
	if ts == "" {
		return ""
	}
	return " (or, for Tailscale devices, at " + ts + ", which doesn't change)"
}

// Remember is the record after a look with no problem: the first address
// AdGuard Home answered at is kept, and so is the first Tailscale address.
// A later address is only kept by Accept, so a move is said until someone
// fixes it.
func (r Record) Remember(now Look, at time.Time) (Record, bool) {
	changed := false
	if r.LAN == "" && now.LAN != "" && now.Answers {
		r.LAN, r.Network, changed = now.LAN, networkOf(now.LAN), true
	}
	if r.Tailnet == "" && now.Tailnet != "" {
		r.Tailnet, changed = now.Tailnet, true
	}
	if changed && r.Since.IsZero() {
		r.Since = at
	}
	return r, changed
}

// Accept records the addresses now as the ones the devices use: after the
// devices (or the router) were pointed at the new one.
func (r Record) Accept(now Look, at time.Time) Record {
	if now.LAN != "" {
		r.LAN, r.Network = now.LAN, networkOf(now.LAN)
	}
	if now.Tailnet != "" {
		r.Tailnet = now.Tailnet
	}
	r.Since = at
	return r
}

// SameNetwork reports whether ip is on network (a CIDR). A move to another
// network is this machine away from home, or a new router whose devices
// were set up again with it: neither is drift.
func SameNetwork(network, ip string) bool {
	_, n, err := net.ParseCIDR(network)
	return err == nil && n.Contains(net.ParseIP(ip))
}

// networkOf is ip's /24, the home network as most routers make it.
func networkOf(ip string) string {
	p := net.ParseIP(ip).To4()
	if p == nil {
		return ""
	}
	return (&net.IPNet{IP: p.Mask(net.CIDRMask(24, 32)), Mask: net.CIDRMask(24, 32)}).String()
}

func isPrivate(ip string) bool {
	p := net.ParseIP(ip)
	return p != nil && !p.IsLoopback() && !p.IsUnspecified()
}

// Settings are the parts of AdGuardHome.yaml the devices depend on.
type Settings struct {
	BindHosts []string `json:"bindHosts,omitempty" yaml:"bind_hosts"`
	Port      int      `json:"port,omitempty" yaml:"port"`
	Upstream  []string `json:"upstream,omitempty" yaml:"upstream_dns"`
	Bootstrap []string `json:"bootstrap,omitempty" yaml:"bootstrap_dns"`
	Fallback  []string `json:"fallback,omitempty" yaml:"fallback_dns"`
	// BindHost is the one address older AdGuard Homes (before v0.107) kept.
	BindHost string `json:"-" yaml:"bind_host"`
}

// ConfigFile is AdGuardHome.yaml in AdGuard Home's conf folder.
func ConfigFile(confDir string) string { return filepath.Join(confDir, "AdGuardHome.yaml") }

// ReadSettings reads the DNS settings from AdGuardHome.yaml.
func ReadSettings(path string) (Settings, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return Settings{}, err
	}
	return ParseSettings(data)
}

// ParseSettings reads the dns section of AdGuardHome.yaml's content. Only
// that section is read: the file's users and their password hashes are not.
func ParseSettings(data []byte) (Settings, error) {
	var doc struct {
		DNS Settings `yaml:"dns"`
	}
	if err := yaml.Unmarshal(data, &doc); err != nil {
		return Settings{}, fmt.Errorf("AdGuardHome.yaml does not read as YAML: %w", err)
	}
	s := doc.DNS
	if len(s.BindHosts) == 0 && s.BindHost != "" {
		s.BindHosts = []string{s.BindHost}
	}
	s.BindHost = ""
	if s.Port == 0 && len(s.BindHosts) == 0 && len(s.Upstream) == 0 {
		return Settings{}, fmt.Errorf("AdGuardHome.yaml has no dns settings yet (its first-run wizard is waiting)")
	}
	return s, nil
}

// Changes lists, in words, how after differs from before; none when the
// devices would see no difference.
func Changes(before, after Settings) []string {
	var out []string
	list := func(what string, a, b []string) {
		if !sameSet(a, b) {
			out = append(out, fmt.Sprintf("%s: %s → %s", what, words(a), words(b)))
		}
	}
	list("Listens on", before.BindHosts, after.BindHosts)
	if before.Port != after.Port {
		out = append(out, fmt.Sprintf("DNS port: %d → %d", before.Port, after.Port))
	}
	list("Upstream DNS servers", before.Upstream, after.Upstream)
	list("Bootstrap DNS servers", before.Bootstrap, after.Bootstrap)
	list("Fallback DNS servers", before.Fallback, after.Fallback)
	return out
}

func words(l []string) string {
	if len(l) == 0 {
		return "none"
	}
	return strings.Join(l, ", ")
}

func sameSet(a, b []string) bool {
	x, y := slices.Clone(a), slices.Clone(b)
	sort.Strings(x)
	sort.Strings(y)
	return slices.Equal(x, y)
}

// CopiesDir is where the guard keeps its copies of AdGuardHome.yaml: in
// AdGuard Home's own conf folder, so they are backed up with it.
func CopiesDir(confDir string) string { return filepath.Join(confDir, "homelab-copies") }

// KeepCopies is how many copies are kept, newest first.
const KeepCopies = 10

// copyStamp names a copy by when it was made (sorts oldest first).
const copyStamp = "2006-01-02T15-04-05"

// Keep copies AdGuardHome.yaml into CopiesDir (0600: it holds AdGuard
// Home's login hash) and removes all but the newest KeepCopies.
func Keep(confDir string, at time.Time) (string, error) {
	data, err := os.ReadFile(ConfigFile(confDir))
	if err != nil {
		return "", err
	}
	dir := CopiesDir(confDir)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	// Two copies in one second (a restore right after a look) each keep
	// their own name: the later is named a second on.
	path := filepath.Join(dir, "AdGuardHome-"+at.UTC().Format(copyStamp)+".yaml")
	for _, err := os.Stat(path); err == nil; _, err = os.Stat(path) {
		at = at.Add(time.Second)
		path = filepath.Join(dir, "AdGuardHome-"+at.UTC().Format(copyStamp)+".yaml")
	}
	if err := lockedfile.Write(path, data, 0o600); err != nil {
		return "", err
	}
	copies := Copies(confDir)
	for _, old := range copies[min(len(copies), KeepCopies):] {
		_ = os.Remove(old)
	}
	return path, nil
}

// BeforeHomelab is the one copy made just before the homelab itself last
// changed AdGuard Home's settings (the *.domain rewrite). It is apart from
// the copies Keep rotates, so the homelab's own changes never push out the
// copy from before a change to the DNS settings.
func BeforeHomelab(confDir string) string {
	return filepath.Join(CopiesDir(confDir), "before-homelab.yaml")
}

// KeepBefore writes BeforeHomelab from AdGuardHome.yaml now.
func KeepBefore(confDir string) error {
	data, err := os.ReadFile(ConfigFile(confDir))
	if err != nil {
		return err
	}
	if err := os.MkdirAll(CopiesDir(confDir), 0o700); err != nil {
		return err
	}
	return lockedfile.Write(BeforeHomelab(confDir), data, 0o600)
}

// Copies are the kept copies, newest first.
func Copies(confDir string) []string {
	files, _ := filepath.Glob(filepath.Join(CopiesDir(confDir), "AdGuardHome-*.yaml"))
	sort.Sort(sort.Reverse(sort.StringSlice(files)))
	return files
}

// CopyTime is when a copy was made, from its name.
func CopyTime(path string) time.Time {
	name := strings.TrimSuffix(strings.TrimPrefix(filepath.Base(path), "AdGuardHome-"), ".yaml")
	t, _ := time.ParseInLocation(copyStamp, name, time.UTC)
	return t
}

// Before is the newest copy whose DNS settings differ from now's: what a
// restore puts back. "" when every copy has the same settings.
func Before(confDir string, now Settings) (string, Settings) {
	for _, c := range Copies(confDir) {
		s, err := ReadSettings(c)
		if err == nil && len(Changes(s, now)) > 0 {
			return c, s
		}
	}
	return "", Settings{}
}

// Servers are the upstream lines that name a server: not blank, not a
// comment ("#"), not a per-domain rule's header alone.
func Servers(list []string) []string {
	var out []string
	for _, u := range list {
		if u = strings.TrimSpace(u); u != "" && !strings.HasPrefix(u, "#") {
			out = append(out, u)
		}
	}
	return out
}

// SingleUpstream reports whether AdGuard Home has one upstream server (or
// none): when that one drops a connection, every lookup fails.
func SingleUpstream(s Settings) bool { return len(Servers(s.Upstream)) <= 1 }

// UpstreamFailures counts AdGuard Home's log lines where asking an upstream
// failed outright (dnsproxy's "exchange failed" with an unexpected EOF or a
// 502), and the server the last one named.
func UpstreamFailures(log string) (n int, server string) {
	for _, line := range strings.Split(log, "\n") {
		if !strings.Contains(line, "exchange failed") || !(strings.Contains(line, "unexpected EOF") || strings.Contains(line, "502")) {
			continue
		}
		n++
		if i := strings.Index(line, "upstream="); i >= 0 {
			server = strings.Fields(line[i+len("upstream="):] + " ")[0]
		}
	}
	return n, server
}

// FailuresToSay is how many failed exchanges in an hour doctor warns at: a
// few are the internet's; this many are a server that keeps dropping.
const FailuresToSay = 5
