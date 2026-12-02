---
version: 0.17.0
---

# Known Issues

Open issues, risks, and items to verify on the Mac. Close an issue by moving it to Resolved with the date and what fixed it.

**How an item's status reads (the reliability reset, Nov 27, 2026):** a fix can be `MERGED` (on main, CI green against fakes: it proves the logic, not the machine), then `READY FOR MAC VERIFICATION` (the owner has the exact commands and expected output in `.claude/prompts/owner.md`), then `VERIFIED` (the owner ran it on the real machine and pasted the output back). Only the owner's pasted output makes an item `VERIFIED`; CI passing never does. "To verify" in the table below means none of these yet.

| ID | Title | Severity | Status |
|---|---|---|---|
| ISSUE-0001 | Custom proxy image not yet built on the Mac | High | Verified on Linux, to verify on the Mac |
| ISSUE-0002 | Client addresses for LAN requests through OrbStack | Low | To verify |
| ISSUE-0003 | Duplicati writing into the Proton Drive folder | High | READY FOR MAC VERIFICATION |
| ISSUE-0004 | Domain automation not yet run against the live services | Medium | Partly verified, to verify |
| ISSUE-0005 | Scheduled jobs not yet run under launchd | Medium | READY FOR MAC VERIFICATION |
| ISSUE-0006 | No alert when OrbStack itself is down | Medium | Fixed, to verify |
| ISSUE-0007 | Nothing starts after a restart until someone logs in | Medium | Accepted; doctor now says it (READY FOR MAC VERIFICATION) |
| ISSUE-0008 | With a domain, each device's DNS is set by hand | Low | Accepted |
| ISSUE-0009 | MoneyMatter runs Intel-only images under Rosetta | Low | Accepted |
| ISSUE-0010 | Immich machine learning runs on the CPU | Low | Accepted |
| ISSUE-0011 | Alerts reach the phone only on the home network | Medium | Fixed, to verify |
| ISSUE-0012 | Linux host profile not yet run on the Steam Machine | Medium | To verify |
| ISSUE-0013 | Windows host profile not yet run on the Windows PC | Medium | To verify |
| ISSUE-0014 | Release builds not yet opened on a Mac, a Windows PC, or SteamOS | Medium | Partly verified, to verify |
| ISSUE-0015 | App wiring and the menu bar item not yet run against real apps | Medium | Partly verified on Linux; READY FOR MAC VERIFICATION |
| ISSUE-0016 | Duplicati jobs, restores, and repairs through its API not yet run against the real image | High | Partly verified on Linux; READY FOR MAC VERIFICATION |
| ISSUE-0017 | Updates from the app not yet run on the Mac | Medium | READY FOR MAC VERIFICATION |
| ISSUE-0018 | Disk space readings not yet compared on the Mac | Low | To verify; runway warning added (READY FOR MAC VERIFICATION) |
| ISSUE-0019 | A cloud drive's own quota cannot be read | Low | Accepted |
| ISSUE-0020 | Vaultwarden web vault shows a black screen in LibreWolf | Low | Accepted |
| ISSUE-0021 | Installing and updating the app on Windows and Linux not yet run everywhere | Medium | To verify |
| ISSUE-0022 | A rollback brings back the image, not the data the newer version changed | Medium | Resolved |
| ISSUE-0023 | Nextcloud's default port is the phone companion's | Low | Resolved |
| ISSUE-0025 | A home-only app could stay on the internet, unnoticed | High | Fixed; READY FOR MAC VERIFICATION |
| ISSUE-0024 | The homelab's own records in `data/` were not in the off-site backup | Medium | Resolved |
| ISSUE-0026 | AdGuard Home's DNS could stop while its page answered, unnoticed | High | Fixed; READY FOR MAC VERIFICATION |
| ISSUE-0030 | Phones reached the homelab's Tailscale only through a relay, even at home | Medium | Fixed (the Mac's own Tailscale); READY FOR MAC VERIFICATION |
| ISSUE-0029 | The house couldn't reach AdGuard Home at the Mac's address, and nothing said so | High | Detection fixed, READY FOR MAC VERIFICATION; cause open, narrowed to port 53; the relay can't take port 53 on a Mac |
| ISSUE-0028 | AdGuard Home's one upstream dropped lookups (`unexpected EOF`) | Medium | Fixed; READY FOR MAC VERIFICATION |
| ISSUE-0027 | Every device lost DNS when the Mac's address moved, while every check passed | High | Fixed; READY FOR MAC VERIFICATION |

---

## ISSUE-0029: The house couldn't reach AdGuard Home at the Mac's address, and nothing said so

Found on the owner's machine (Nov 30, 2026): with the devices pointed at the Mac (`192.168.1.10`) for DNS, nothing in the house could look anything up. `homelab adguard check` showed AdGuard Home answering at `127.0.0.1` and timing out at `192.168.1.10`; Home said nothing.

**What the owner's Mac showed:** OrbStack listening on `*:53` (TCP and UDP), `docker.expose_ports_to_lan: true`, the macOS firewall off, AdGuard's access lists empty, and AdGuard's log healthy and listening. A PC on the same network pinged the Mac and reached a plain listener on it (`nc -l 8765`), but not port 53, over TCP or UDP. Turning OrbStack on under Privacy & Security › Local Network, restarting OrbStack, and AdGuard's rate limit at 0 did not change it. **The cause is not known yet**: something between the home network and OrbStack's published port drops the traffic on this Mac.

**Why nothing said so:** the watchdog compared the home address with the one recorded the first time AdGuard Home answered there. It had never answered there, so nothing was recorded and nothing was compared.

**Fixed (Nov 30, 2026; `MERGED`, not `VERIFIED`):** with nothing recorded, AdGuard Home answering on the Mac and not at its home address is a problem of its own (`internal/dnsguard` `Problem`): Home, the watchdog and `homelab adguard check` say so, say to leave the devices on Automatic, name OrbStack's Local Network switch on OrbStack, and give the way round it, ad blocking on the tailnet. With ad blocking on the tailnet running it is no alarm. AdGuard Home's page says which address to give the devices, and never one that doesn't answer.

**Open:** the cause on the owner's Mac. **The way round it (the owner's yes, Nov 30; `lanes.md` rule 6):** `homelab adguard relay on` has the homelab answer DNS on the Mac's own address, as a plain program on the Mac, which the house already reaches, and pass each lookup to AdGuard Home on `127.0.0.1` (`internal/dnsrelay`, [AdGuard Home](<../services/network/AdGuard Home.md#the-dns-relay>)). `READY FOR MAC VERIFICATION` once merged: whether macOS lets the homelab take port 53 without an administrator, and asks *Allow it to find devices on your local network?* for it, is for the Mac to show.

**Verify:** `./homelab adguard check` ends with *What to give the phones and computers*; AdGuard Home's page in the app shows *Your devices' DNS*.

**Narrowed (Dec 1, 2026, the owner's iPhone on home Wi-Fi, Tailscale off):** the home network does reach OrbStack's published web port: `https://passwords.example.com`, which leads to `192.168.1.10:443`, opened, as did Jellyfin at `192.168.1.10:8096` (a program on the Mac itself). Only port 53 is blocked from the house. **The relay can't help on a Mac yet:** macOS refused it port 53 at `192.168.1.10` (`listen udp 192.168.1.10:53: bind: permission denied`); a program that isn't an administrator may take a port below 1024 only on every address at once. The way round it now is Tailscale (ISSUE-0030).

## ISSUE-0030: Phones reached the homelab's Tailscale only through a relay, even at home

Found on the owner's machine (Dec 1, 2026): with the tailnet's DNS on the homelab's Tailscale container (`100.64.0.7`), `tailscale ping` from the container reached the iPhone only `via DERP(mia)`, a relay in Miami, at home on the same Wi-Fi and on mobile data, 90 to 340 ms a ping. The Tailscale app installed on the Mac itself reached the same iPhone on the same Wi-Fi directly (`via 192.168.1.23:41641`). `tailscale netcheck` on the Mac: UDP yes, `MappingVariesByDestIP: false`, no port mapping on the router. On mobile data both still go through the relay (the carrier's network, and nothing on the router opens a path).

**What the code allowed:** the tailnet's DNS, and with a domain AdGuard Home's `*.domain` rewrite, could only lead to the container's address or the home one. With the rewrite on `192.168.1.10`, the apps' names didn't open on mobile data at all once the phone's DNS was AdGuard Home's.

**Fixed (Dec 1, 2026; `MERGED` once merged, not `VERIFIED`):** the homelab reads the Mac's own Tailscale (`internal/tailnet` `HostCLI`, `cmd/homelab/hosttailnet.go`). AdGuard Home's page and `homelab adguard check` give its address for the tailnet's DNS when AdGuard Home listens on every address. `homelab adguard names tailnet` points the rewrite at it (`NAMES_ON_TAILNET`), domain setup and the watchdog keep it there, and `homelab doctor` warns when the Mac itself uses Tailscale's DNS. Set by hand on the owner's Mac the same evening, it worked at home and on mobile data.

**Verify:** `.claude/prompts/owner.md`, *Check Tailscale On Your Mac*.

## ISSUE-0028: AdGuard Home's one upstream dropped lookups (`unexpected EOF`)

Found on the owner's machine (Nov 29, 2026): AdGuard Home's log repeated `unexpected EOF` from `dns10.quad9.net`, and each one was a failed lookup somewhere in the house.

**What the code allowed:** a fresh AdGuard Home asks a single upstream (Quad9, its first-run default), one at a time. When that one connection drops, nothing else answers, and no check looked at AdGuard's own upstreams.

**Fixed (Nov 30, 2026; `MERGED`, not `VERIFIED`):**
- `homelab adguard setup` replaces AdGuard's first-run default with two providers over TLS (`tls://1dot1dot1dot1.cloudflare-dns.com`, `tls://dns.quad9.net`), asked in parallel, with bootstrap `1.1.1.1` and `9.9.9.9`; it keeps a copy of the settings first and never touches upstreams the household chose (`cmd/homelab/adguard.go`, `internal/domain/dns.go`).
- `homelab doctor` warns when AdGuard Home has one upstream, or logged five or more upstream failures (`unexpected EOF`, 502) in the last hour (`internal/dnsguard`, `cmd/homelab/dnsguard.go`).

**Verify:** `.claude/prompts/owner.md`, *Check The Look Pass On Your Mac*, item 7.

## ISSUE-0027: Every device lost DNS when the Mac's address moved, while every check passed

Found on the owner's machine (Nov 29, 2026): every device in the house was pointed at the Mac's address for DNS (AdGuard Home), and working; then every device's DNS stopped at once.

**What the code allowed:** AdGuard Home's DNS is published on every address by default (`LAN_BIND_IP=0.0.0.0`), and the watchdog asked it at `127.0.0.1`. When the router hands the Mac another address (a DHCP lease that changed), AdGuard Home still answers on the Mac itself, so its check passed while every device asked an address that was no longer the Mac's. The watchdog then moved the `*.domain` rewrite to the new address (`followHome`) and said *the apps' names moved with this machine*, which read as all well. With `ADGUARD_DNS_BIND_IP` set, AdGuard Home couldn't publish at all after a restart, and only `homelab doctor` said so. The homelab never rewrites `AdGuardHome.yaml` itself (the first-run wizard, and the `*.domain` rewrite through AdGuard Home's own API, are all it does), but an update of its image can migrate the file and nothing kept a copy.

**Fixed (Nov 29, 2026; `MERGED`, not `VERIFIED`):**
- The watchdog asks AdGuard Home at the Mac's home-network address too, and records that address (and the Tailscale one) in `data/adguard-dns.json` the first time it answers there. A move is said, on Home across the top and in an alert: *Your Mac's network address changed from X to Y, so devices using AdGuard (X) lost DNS*, with the fix for good (a DHCP reservation for X). The record keeps X until `homelab adguard accept`. It also says so when AdGuard Home answers on the Mac but not at its address, and when it is published only on an address that left.
- A copy of `AdGuardHome.yaml` is kept (`conf/homelab-copies`, the last 10, 0600) whenever its DNS settings change, and before the homelab changes the rewrite; the change alerts with what changed. `homelab adguard restore --apply` puts the copy from before back.
- `homelab adguard check` prints it all, changing nothing.

**Verify:** `.claude/prompts/owner.md`, *Check AdGuard DNS On Your Mac*. After the update, `./homelab watchdog | grep 'home dns'` prints `✓ home dns`, and `cat data/adguard-dns.json` names the address your devices use.

## ISSUE-0025: A home-only app could stay on the internet, unnoticed

Found on the owner's machine (Nov 28, 2026; `.claude/prompts/hygiene-progress.md`): Vaultwarden and Paperless-ngx were reachable from the internet, though `domain status` listed them *home only*. Cloudflare's tunnel still had their public hostnames (`passwords`, `docs`) from before they were kept home only, and Set up the domain hadn't run since. The owner's `domain setup --apply` took them off; `dig @1.1.1.1` then gave the home record's private address for both.

**Why nothing noticed:** every screen said *home only* from the household's list, never from what the internet sees. And `homelab away off <app>` without `CLOUDFLARE_API_TOKEN` said *it isn't on the internet now* without being able to change, or read, the tunnel.

**Fixed (Nov 28, 2026; `MERGED`, not `VERIFIED`):** each home-only app's name is now checked as the internet sees it, through Cloudflare's public resolver (1.1.1.1), so no Cloudflare token is needed. A public address means it is reachable from outside.
- **The watchdog:** a failing check, *home only (Vaultwarden)*, alerts every run it stays so.
- **`homelab doctor`:** a problem, with what to do.
- **`homelab domain status`:** warns beside its *home only* line.
- **`homelab away off` without the token:** says the name still answers from the internet, instead of the claim.

A name that can't be looked up (no network) gives no verdict, rather than a pass (`internal/domain/exposed.go`, `cmd/homelab/away.go`).

**Verify on the Mac (READY FOR MAC VERIFICATION):** `./homelab doctor` shows no *answers from the internet* line, and `./homelab domain status` shows *home only: Vaultwarden, Paperless-ngx* with no warning under it. Paste both back.

## ISSUE-0001: Custom proxy image not yet built on the Mac

The image in `dockerfiles/npm-crowdsec` follows CrowdSec's OpenResty reference build, but has not been built and run on Apple Silicon yet.

**Verify:**

1. `./homelab up` builds it; `./homelab logs nginx-proxy-manager` shows no Lua errors.
2. `./homelab compose crowdsec exec crowdsec cscli bouncers list` shows `nginx_proxy_manager` with a recent last pull.
3. Status › Protection says bans are enforced, and the ban test in [Runbooks](<Runbooks.md>) returns 403.

**Progress (October 2026):** on Linux, the nightly workflow's `proxy` job builds this image and runs it with CrowdSec: the bouncer is registered and pulling (`cscli bouncers list`, and the watchdog's check), and a banned address gets 403 through the proxy until the ban is lifted. Still to verify: the build and run on Apple Silicon.

**If it fails:** the proxy still serves traffic with the bouncer off (empty `CROWDSEC_BOUNCER_KEY`). Detection keeps working; only enforcement is missing. A bouncer that worked and then stopped (stale or revoked, often after CrowdSec restarted) is a different case: Protection's **Fix** (`./homelab fix`) reconnects it.

## ISSUE-0002: Client addresses for LAN requests through OrbStack

Requests from other LAN devices reach the proxy through OrbStack's port forwarding. Whether the proxy logs the device's real address or OrbStack's gateway address is to be confirmed.

**Impact:** low. CrowdSec never bans private addresses (its default whitelist), so LAN devices cannot be locked out either way. Tunnel traffic carries the visitor's address in `CF-Connecting-IP`, which the proxy uses.

**Verify:** open any app from a phone on Wi-Fi, then look at the address in the newest access log line:

```bash
./homelab compose nginx-proxy-manager exec nginx-proxy-manager sh -c 'tail -n 1 /data/logs/proxy-host-*_access.log'
```

## ISSUE-0003: Duplicati writing into the Proton Drive folder

Proton Drive on macOS stores its folder under `~/Library/CloudStorage` (a File Provider folder). Duplicati writes there through OrbStack's file sharing. This combination is to be verified.

**Verify:** run the Homelab Secrets job, confirm the files appear in the Proton Drive web app, then restore one file to `/staging/restore`.

**If it fails:** point `BACKUP_DESTINATION` at a plain local folder and use the Proton Drive app's folder sync, or use Duplicati's own remote destination.

**Progress (Nov 27, 2026, the reliability reset; `MERGED`, not `VERIFIED`):** three failure modes found by reading the code are now handled.
- **Placeholders:** Proton Drive keeps synced files online only until a Mac program reads them, and Duplicati reads the backup from inside Docker's Linux machine. `homelab rebuild` and `homelab restore-test --auto` now read every placeholder (macOS's `SF_DATALESS`) through the Mac first, a file at a time, each within 5 minutes. They say how many they fetched, and stop with *open its app, let it finish syncing* if the drive doesn't hand one over (`internal/backup/hydrate.go`).
- **The folder gone:** if `BACKUP_DESTINATION` isn't there (Proton Drive not running, a drive unplugged), the nightly backup now fails and alerts (`duplicati.Preflight`; SRE audit H6).
- **A drive's empty folder:** if the photos' folder is empty while its backup holds files, the nightly backup fails and alerts rather than letting Duplicati record every photo deleted (H5).

**Verify on the Mac (READY FOR MAC VERIFICATION):**
1. `./homelab backup --apply`: it ends with no *is not there* or *is empty or missing* line.
2. Duplicati's UI › Homelab Secrets › **Run now**. Then confirm the newest `duplicati-*.dlist.zip.aes` in the Proton Drive web app.
3. In Finder, right-click the backup folder › **Remove Download**, then `./homelab restore-test --auto`. It should say *downloaded N file(s) of …* and then pass.
4. Paste both outputs back.

Phase 4's live runner (`scripts/verify-mac-live.sh`) does steps 1 and 3 in a temporary folder. With `--cloud` (`homelab doctor --live --cloud`) it also writes a small Duplicati backup into the Proton Drive folder itself, in a `homelab-verify-…` folder of its own, fetches its placeholders back, restores it from its files alone, and removes that folder (READY FOR MAC VERIFICATION).

## ISSUE-0004: Domain automation not yet run against the live services

Only with a domain; Home mode does not use it. `./homelab domain setup` is tested against fakes of the Nginx Proxy Manager, AdGuard Home, and Cloudflare APIs.

**Verify:** run `./homelab domain setup --dry-run`, then for real, and check each proxy host, the AdGuard rewrite, the tunnel's public hostnames, and the CNAME records in Cloudflare.

**Progress (October 2026):** the nightly workflow's `domain` job runs `domain setup example.test --dns adguard --ip 127.0.0.1 --no-tunnel` against the real Nginx Proxy Manager (the homelab's own image) and AdGuard Home. It reads each proxy host and the `*.example.test` rewrite back through their APIs, asks AdGuard's DNS for ntfy's name, and gets ntfy's health through the proxy by that name. Still to verify: everything through Cloudflare (the certificate, the tunnel's public hostnames, the CNAME records), which needs a real account.

## ISSUE-0005: Scheduled jobs not yet run under launchd

**Verify:** after `./homelab schedule install`, log out and back in, then check `./homelab schedule status` and the logs in `scripts/logs`. The next morning, confirm a new dump in `recovery-staging/databases`.

**Progress (Nov 27, 2026, the reliability reset; `MERGED`, not `VERIFIED`):** the job's environment under launchd was traced. launchd gives a job only the `PATH` its plist names. That `PATH` had OrbStack's and Homebrew's folders but not Docker Desktop's: its per-user install keeps `docker` and the credential helper every pull asks (`docker-credential-desktop`) in `~/.docker/bin`. So under Docker Desktop, the nightly update's pulls would fail with *executable file not found*. `JobPath` and the docker lookup now include `~/.docker/bin` and the app's own `Contents/Resources/bin`. An agent started from an older plist adds them itself, so no reinstall is needed (`cmd/homelab/agent.go`, `mergePath`).

**Verify on the Mac (READY FOR MAC VERIFICATION):**
1. `./homelab schedule install --apply`, then `plutil -lint ~/Library/LaunchAgents/com.homelab.agent.plist`: it should print *OK*.
2. Log out and back in, then `./homelab schedule status`: `com.homelab.agent` should read *installed*, and `tail -n 20 scripts/logs/agent.log` should show no *not found*.
3. The next morning, `ls -t recovery-staging/databases/*/ | head`: today's dumps should be there.

Phase 4's live runner checks steps 1 and 2 and the job's `PATH`.

## ISSUE-0006: No alert when OrbStack itself is down

The watchdog notices that OrbStack is down, but ntfy runs inside OrbStack, so the alert cannot be delivered. The failure is written to `scripts/logs/watchdog.log`.

**Fix (0.3.0):** the watchdog pings `HEARTBEAT_URL` (healthchecks.io) every run, and `/fail` when something is down; the outside monitor alerts when the pings stop ([Monitoring](<Monitoring.md>)). **Verify:** set it up, then quit OrbStack and wait for the alert.

## ISSUE-0007: Nothing starts after a restart until someone logs in

FileVault prevents automatic login. OrbStack and the jobs run in the login session.

**Mitigation:** install macOS updates by hand, then log in straight away. The startup job brings the baseline back.

**Feasibility of starting without a login (Nov 27, 2026, the reliability reset):** not safely possible with today's runtime. OrbStack and Docker Desktop are the logged-in person's apps: macOS starts them only in a login session. A LaunchDaemon, which runs at boot before anyone logs in, cannot start them, and with FileVault on the disk is not even unlocked until someone types the password. The routes, safest first:
1. **Planned restarts (macOS updates):** `sudo fdesetup authrestart` unlocks FileVault once, and the Mac logs in by itself. The owner's own step, nothing to install.
2. **Power cuts:** *Start up automatically after a power failure* (`sudo pmset autorestart 1`) turns the Mac on again. It then waits at FileVault's screen, and the heartbeat (ISSUE-0006) is what tells the owner.
3. **Fully unattended:** FileVault off plus automatic login. That trades disk encryption for uptime: the owner's security choice, never made by the homelab.
4. **Not built:** a root runtime (Colima or Lima as a LaunchDaemon). It changes the runtime and the file permissions under every app, a project of its own, not a reliability fix.

**What changed:** `homelab doctor` on a Mac now has *After a restart*, in plain English: whether FileVault stops a restart, whether it logs in by itself, whether it turns on again after a power cut, and how the owner hears it is waiting (`internal/bootcheck`).

**Verify on the Mac (READY FOR MAC VERIFICATION):** run `./homelab doctor` and paste its *After a restart* section. Its lines should match System Settings › Privacy & Security › FileVault, Users & Groups › Automatically log in, and Energy › Start up automatically after a power failure.

## ISSUE-0008: With a domain, each device's DNS is set by hand

Home mode (the default) is not affected: devices find the apps through Tailscale. With a domain, many ISP gateways cannot hand out a custom DNS server, so devices that do not use 192.168.1.10 cannot resolve `*.example.com` on the LAN; public apps still work through Cloudflare. On the Mac itself, Setup › **This Mac finds its apps by name** (`./homelab domain resolver --apply`) covers it, also with a VPN on.

## ISSUE-0009: MoneyMatter runs Intel-only images under Rosetta

The first start takes several minutes (the health checks allow 300 seconds). The images are pinned and left out of the nightly updates.

**Native option:** the frontend and backend build for arm64 from MoneyMatter's own Dockerfiles at the pinned commit; [its note](<../services/finance/MoneyMatter.md>) has the two build commands and the three settings that switch to them (and back). The exchange-rate service stays on Intel because its source is not public. Not yet tried on the Mac. The lasting fix is upstream publishing multi-arch images, which its release workflow already anticipates.

## ISSUE-0010: Immich machine learning runs on the CPU

Containers on macOS have no GPU. The first face and smart-search indexing of a large library takes hours; afterwards new photos are processed quickly.

## ISSUE-0011: Alerts reach the phone only on the home network

Applies with a domain; in Home mode the phone reaches ntfy over Tailscale. ntfy was LAN-only: its publishers (Duplicati, Uptime Kuma, the watchdog) use anonymous write grants, which must not be reachable from the internet. Away from home the phone cannot fetch messages.

**Fix (0.3.0):** `./homelab notify setup` gives the publishers an access token and removes the anonymous grants; ntfy is marked public, and `domain setup` publishes it only once the token exists. **Verify:** after `notify setup`, the token in Uptime Kuma and Duplicati, and `domain setup`, send `./homelab notify test` with the phone on mobile data.

---

## ISSUE-0012: Linux host profile not yet run on the Steam Machine

The Linux profile (Docker Engine, systemd user units) is tested only with fakes in CI. On SteamOS, whose root filesystem is read-only, Docker runs in the home folder as the user (`homelab runtime install`, [Host](<Host.md#steamos>)). That route was run on a Linux machine in October 2026: the downloads and their checksums, the administrator's script, Docker 29.9.2 started as an ordinary user, and Compose publishing port 80 without root; Docker's setup tool making the user service was not (no systemd for the user there).

**Verify:** on the Steam Machine, Setup › **Set up Docker for me** (or `homelab runtime install --apply`), a reboot, and `docker info` shows *rootless*; then `./homelab doctor`, `./homelab up`, then `./homelab schedule install`, `loginctl enable-linger $USER`, a reboot, and `./homelab schedule status`. MoneyMatter's Intel-only images run natively on x86, so ISSUE-0009 does not apply there.

**Also check, from the October 2026 changes that could not be run here:** as a normal user (not root), `./homelab plan adguard-home nginx-proxy-manager` keeps ports 53, 80, and 443 (only a real holder moves them); on a desktop with systemd-resolved, a new `.env` sets `ADGUARD_DNS_BIND_IP` to the machine's address and AdGuard Home starts; `doctor` reads GNOME's *Automatic suspend*; Setup's backup step offers an external drive mounted in `/media/<you>`; and Status's **Start** for a stopped Jellyfin asks for the password and starts `jellyfin.service`.

**Also check, the native feel:** in KDE's System Settings › Colors & Themes, an accent other than the default blue: the app's links, buttons, and selected sidebar item take it (after Setup › **Check again**, or reopening the app). On GNOME 47 or later, the same with Settings › Appearance › Style › Accent colour.

**Also check, KDE's look:** in desktop mode on the Steam Machine, the app looks like Plasma's own apps (System Settings, Dolphin): Noto Sans, bordered buttons, and the selected sidebar item tinted blue with a blue edge, on Breeze and Breeze Dark.

---

## ISSUE-0013: Windows host profile not yet run on the Windows PC

The Windows profile (Docker Desktop, Task Scheduler, `homelab.cmd`) is tested only with fakes and a cross-compile in CI. Expected rough edge: bind mounts from Windows folders into containers are slower than from WSL 2.

The app is a GUI program, so each command it starts (docker for Status every few seconds, git, the CLI) would get a console window of its own; they start hidden instead. The one background job, the agent (it starts the apps, keeps the PC awake on power, runs the watchdog every 15 minutes and the nightly backup), starts at sign-in from the user's Run key (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, value `homelab-agent`) through `homelab-run.exe` (installed beside the CLI, and built by `homelab.cmd`), a windowless program, so signing in shows no window; without `homelab-run.exe` it is a script in the Startup folder. Installing it removes the separate Task Scheduler jobs older versions made.

**Verify:** on the Windows PC, `homelab.cmd doctor`, `homelab.cmd up`, `homelab.cmd schedule install`, sign out and back in, then `homelab.cmd schedule status` (the agent *runs at sign-in*) and the logs. Task Manager › Startup apps lists `homelab-agent`, signing in opens no window, and Task Scheduler has no Homelab folder left from an older version.

**Also check, from the October 2026 changes:** `doctor` reads the power plan's *Sleep after* (with no console window flashing from the app); Setup's backup step offers OneDrive and the other drive letters, and leaves out Google Drive's own drive; with a domain, **This PC finds its apps by name** shows in the app and its button asks for approval once; Status's **Start** for a stopped Jellyfin starts the `JellyfinServer` service or its tray app; and an account outside `docker-users` gets the group hint, not "Docker Desktop is not running".

**Also check, the native feel:** with an accent other than blue in Settings › Personalization › Colors, the app's links, buttons, and the selected sidebar item take it on light and on dark (after **Check again** on Setup, or reopening the app).

**Also check, high contrast:** Settings › Accessibility › Contrast themes › *Night sky*, Apply: the selected screen is outlined, buttons have borders, links are the theme's link colour, and Status's dots and Setup's bars still show.

---

## ISSUE-0014: Release builds not yet opened on a Mac, a Windows PC, or SteamOS

`release.yml` runs green without secrets and builds, for each platform, the app with its tray and the `homelab` CLI: the macOS universal DMG (signed ad hoc), the Windows installer (x64 and ARM64) and portable zips, the Linux .deb, .rpm, Arch package, and tarball, and an AppImage for SteamOS. The AppImage carries WebKitGTK; each run starts it with the system's copy moved away and checks the window comes up on its own (a screenshot is kept with the run).

Still unproven: opening each on its real machine (step 2 of [Testing](<Testing.md>) for the Mac), and signing, notarization, and the signed installer rebuild, which run once the secrets are added (docs/Releasing.md). The AppImage is built on Ubuntu 22.04, so it needs that release's glibc (2.35) or newer: `ldd --version` on the Steam Machine shows its own.

**Verify:** on the Mac, the DMG as in Testing step 2. On the Steam Machine (desktop mode), download the AppImage, `chmod +x Homelab-Wizard-x86_64.AppImage`, open it, check Settings › This machine shows the machine and the tray icon appears; with the homelab folder chosen, **Install the jobs** and confirm `systemctl --user list-timers` points at `bin/homelab` in the folder. On a Windows PC, run the installer and check `homelab.exe` sits beside the app in its folder.

**Progress (October 2026):** every run of `release.yml` now opens what it built on that system's runner, and keeps a screenshot: the DMG mounted, the app dragged to Applications and started (macOS 15); the installer run silently and the app started with its window, the CLI beside it (Windows Server 2022); the AppImage started without the system's WebKitGTK (Ubuntu 22.04). Still to verify: each on a real machine, with a person's account and screen, and the signed builds.

---

## ISSUE-0015: App wiring and the menu bar item not yet run against real apps

`homelab wire` is tested against fake Prowlarr and Sonarr APIs only; the field names it fills come from each app's own templates, but a version that renames one fails that link with a clear message. The macOS menu bar helper (Objective-C for hiding its Dock icon) has not been compiled yet; the release workflow is the first place it builds.

**Verify:** install `@arr` and qBittorrent with "Connect the apps for me", set `QBITTORRENT_PASSWORD`, run `homelab wire --apply` again, and check Prowlarr › Settings › Apps and Sonarr › Settings › Download Clients. On each machine, check the menu bar or tray item appears once, its links open, and Back up now writes a new dump.

**Progress (October 2026):** the nightly workflow's `wire` job runs `homelab wire --apply` against the real Prowlarr, Sonarr, Radarr, Lidarr, and FlareSolverr: Prowlarr's own API then lists Sonarr, Radarr, and Lidarr as applications at their container addresses and FlareSolverr as its indexer proxy, and a second run finds each link already made. Still to verify: qBittorrent as each app's download client (it waits for Gluetun's VPN key, which needs an account), the menu bar or tray item on each machine.

**Progress (Nov 27, 2026, the reliability reset; `MERGED`, not `VERIFIED`):** the live path was traced. `wire` reaches each app at the address its port is published on: `localhost`, or `BIND_IP` when that names one address. It reads each app's own API key from its settings folder. A key file the app's container wrote as another account (root, mode 0600, as under Docker Engine) used to say *open it once, then try again*, which never helps. It now says the file belongs to another account and gives the `chown` that fixes it (`internal/wiring/keptkey.go`).

**Verify on the Mac (READY FOR MAC VERIFICATION):** with Prowlarr and Sonarr running, `./homelab wire` shows the plan and `./homelab wire --apply` makes the links. Prowlarr › Settings › Apps should list Sonarr, and a second `./homelab wire --apply` should say each link is already made. Phase 4's live runner does the read-only half: each app's key is readable, and its API answers at its address. Paste its output back.


## ISSUE-0016: Duplicati jobs, restores, and repairs through its API not yet run against the real image

`homelab duplicati setup` creates jobs (`POST /api/v1/backups`), runs and repairs them, and sets the alert URL as a default option (`PATCH /api/v1/serversettings`). `restore-test --auto` restores a sample, and Backups reads each job's next run from the proposed schedule in `/api/v1/serverstate`. All of this was written against Duplicati's current source and tested against fakes. The image is pinned (`DUPLICATI_VERSION`, `v2.4.1.1_stable_2026-11-25-ls320` since Nov 28, SRE audit M7), so the nightly update can't change Duplicati's API under the jobs; a newer one is chosen by hand. A refused request fails with Duplicati's own message. Each job is created whole or not at all, and running the step again creates only the jobs still missing.

**Verify:** Setup › **Create the backup jobs**: Duplicati's UI lists the jobs with the right sources, the `/destination/<folder>` targets, AES, and smart retention; Settings › Default options shows `send-http-url`; the first runs finish (Backups › Off-site jobs), and each job shows "next in N hours" matching Duplicati's own *Next scheduled task*. Then Backups › **Test a restore** passes and its tile says how long it took.

**Progress (October 2026):** the nightly run against real Docker (`lscr.io/linuxserver/duplicati:latest`) now does most of this. It gives Duplicati a backup folder and runs `duplicati setup --apply`, then reads each job back through Duplicati's own API: its sources, its `/destination/<folder>` target, AES, smart retention, and its schedule. It checks that `send-http-url` is a default option once the alert token exists, and that Backups (`homelab duplicati jobs`) knows each job's next run. Once Homelab AppData's first run finishes, `restore-test --auto` restores a sample and passes. After the move, the run plays a new machine: the jobs are taken out of Duplicati (their backups stay), `duplicati setup --apply` makes them again and rebuilds each one's database from its backup, and Homelab AppData then backs up into its old folder without an error. Beside it, the nightly `rebuild` job runs every job into a folder, wipes the homelab, and restores each one from its backup files alone with Duplicati's own command line (`homelab rebuild`), then makes the jobs again from their backups. Still to verify: the same on the Mac with Proton Drive (ISSUE-0003).

**Progress (Nov 27, 2026, the reliability reset; `MERGED`, not `VERIFIED`):** a blind restore is checked further. Each PostgreSQL dump `rebuild` loads must load cleanly: psql's output is read, since it exits 0 after errors (SRE audit H1). A cloud drive's placeholders are fetched before Duplicati reads the folder (ISSUE-0003).

**Verify on the Mac (READY FOR MAC VERIFICATION):** Phase 4's live runner rebuilds into a temporary folder from a fresh backup, with nothing of the household's touched. Paste its output back. **Proven against real Docker (Nov 28, Linux):** the live check's database and Duplicati rows pass against real PostgreSQL 17 and the real `linuxserver/duplicati` image, a dump loaded through the checked loader and a backup restored from its files alone. The nightly workflow's `live` job runs them every night; the Mac run confirms the same with OrbStack.


## ISSUE-0017: Updates from the app not yet run on the Mac

**Update now** (the line at the top of the window) moves the homelab files forward, then on a Mac downloads the newest Homelab Wizard (the latest build, or the newest `v*` release with `UPDATE_CHANNEL=stable`), checks it against GitHub's SHA-256 checksum, replaces the running app, and opens it again. For a git checkout, the update check runs `git fetch` as the user, with prompts turned off (`GIT_TERMINAL_PROMPT=0`, `ssh -o BatchMode=yes`), and moving forward is a fast-forward to the newest release tag whose build provenance names the commit it points at, followed by `up`. An app opened from Finder relies on the macOS SSH agent (or the keychain) for the GitHub key; without it the check says GitHub could not be reached and uses the last fetch. A folder the app made (**Set it up for me**) moves forward from the files inside the newer app instead.

**Verify:** within 15 minutes of a build of a merged change (or on bringing the window forward), the line at the top says the update is ready, with no **Check again**; **Update now** brings the files in and runs `up`, then replaces the app and opens the new one, which says *Updated to …*; the menu bar's *Update to …* goes away. When only the app is behind, **Update now** does the app alone. With a build from the release workflow, the version row shows `build <commit>`.

**Progress (Nov 27, 2026, the reliability reset; `MERGED`, not `VERIFIED`):** the swap was traced end to end. It keeps the old app until the new one is in place, holds the new build to the installed one's signer, takes the quarantine off, and restarts the agent; no change was needed there. What a waiting update brings is shown on the line: each change merged since the build you run, one plain sentence each, from `selfupdate.Notes`, with *What's new* listing them all. The apps' own updates gained one fix (SRE audit follow-up): an update stops an app to copy its data, and when the new image then could not start (a port taken, a dependency unwell), the app stayed stopped, with no earlier image any rollback knew of. It now goes straight back on the image it ran, with its data from just before, and its updates are held (`backAfterFailedUp`). Rollbacks also now check what they put back (H1 to H3 in `docs/SRE-Audit-2026-11.md`).

**Verify on the Mac (READY FOR MAC VERIFICATION):**
1. After the next merge to main, wait up to 15 minutes, or bring the window forward. The line at the top should say an update is ready, with one plain sentence per change under *What's new*.
2. Click **Update now**. The app should reopen and say *Updated to …*, and Settings › This Mac should show the new version.
3. Run `./homelab update ntfy`, then `./homelab rollback ntfy --apply`. It should end with *runs the image from before*, and `./homelab status` should show ntfy running.

Paste the outputs of steps 2 and 3 back.

## ISSUE-0018: Disk space readings not yet compared on the Mac

Settings › This Mac › Storage, `homelab doctor`, and the watchdog read free space with `statfs`, as `df` does: the space free right now. Finder's *Available* also counts purgeable space (caches and iCloud copies macOS deletes when room is needed), so on the Mac the homelab's number can be lower than Finder's, and a disk could read low while Finder still shows room. That errs on the side of warning early. On Windows the reading comes from `GetDiskFreeSpaceEx`. Disks are grouped by device, so folders on the Mac's disk (the homelab folder, the Proton Drive folder) share one line, and the media drive gets its own.

**Verify:** Settings › This Mac › Storage shows two lines, the Mac's disk and the media drive, with free space matching `df -h ~ /Volumes/Media`. With the drive unplugged, its line goes away instead of showing the Mac's disk under its name.

**Progress (Nov 27, 2026, the reliability reset; `MERGED`, not `VERIFIED`):** a disk-full runway. The watchdog keeps each disk's free space once a day (`data/disk-history.json`, 60 days) and fits a line through the last three weeks. If that line reaches full within 14 days, an alert says it in words: which disk, how fast it fills, and roughly when it is full. `homelab doctor` and the live check say so from 30 days. A disk already under its threshold keeps its own alert, so it is not warned twice.

**Verify on the Mac (READY FOR MAC VERIFICATION):** after a week of the watchdog running, `./homelab doctor --live` lists each disk under *Disk space* with its free space (compare `df -h ~ /Volumes/Media`) and, once it has enough days, how many days it has at the rate it fills.

## ISSUE-0019: A cloud drive's own quota cannot be read

The watchdog, `doctor`, and Settings › This Mac › Storage read the free space on the disk that holds `BACKUP_DESTINATION`. A cloud drive's folder (Proton Drive, iCloud Drive, and the like) sits on the Mac's own disk, and the account's storage limit is not visible from the Mac, so a full cloud account is not warned about ahead of time. The off-site jobs then fail, and the watchdog alerts once a job fails or has not succeeded for a week.

**Mitigation:** check the space left in the cloud drive's own app or website now and then (the monthly checks in [Monitoring](<Monitoring.md#daily-and-weekly-checks>)).

## ISSUE-0020: Vaultwarden web vault shows a black screen in LibreWolf

In LibreWolf, Vaultwarden's web vault can load as a black screen. The server and the Bitwarden apps are not affected.

**Workaround:** open the web vault in Safari or another browser.

---

## ISSUE-0021: Installing and updating the app on Windows and Linux not yet run everywhere

`install.sh` was run on Ubuntu 24.04: it installed the .deb with apt, and with `HOMELAB_APPIMAGE=1` put the AppImage in `~/Applications`. The self-update code (`Stage` and `Swap`, run from a test harness) replaced an AppImage with the live release's. The silent installer runs on the Windows runner in every `release.yml` run (ISSUE-0014's progress). Still unproven: `install.ps1` on Windows (the agent and tray stopped and started again around the installer), the portable zip's update, a package update through pkexec, and the .rpm and Arch package paths.

Found on a Windows PC (October 2026): updating went round in a loop (the app closed, opened again, still the old version), because SmartScreen or Smart App Control blocked the unsigned installer the update ran as an administrator. Since then the update unpacks the new files with Windows' own PowerShell, as an administrator only when the app is in Program Files, and a build that does not go in place says why when the app opens again instead of offering the same update. Each attempt's steps are in `%LOCALAPPDATA%\Homelab Wizard\update.log`. A PC already in the loop needs this build installed by hand once ([Upgrading](<Upgrading.md>)).

**Verify:** on Windows, run `irm https://raw.githubusercontent.com/Snooper42/homelab-wizard/main/install.ps1 | iex`; the app opens, and after the next change to main the line's **Update now** brings the new build (one approval prompt for Program Files, and no SmartScreen), with the tray item and `homelab-agent` running again after, and `update.log` ending with `done` (Testing W21, W22). On Fedora or Arch, `install.sh`, then the same update from the line (pkexec asks for the password).

---

## Resolved

### ISSUE-0022: A rollback brings back the image, not the data the newer version changed

Found by the nightly run against real Docker (October 2026). `homelab rollback` (and the watchdog's automatic rollback of an update that leaves an app unwell) starts the image the app ran before its update, on the data as it is now. An app that changes its own data when a newer version starts (a database schema moved on) can then refuse it: ntfy 2.11 rolled back from 2.34 stopped with "unexpected schema version: version 17 is higher than current version 13" and restarted in a loop. The update dumps the app's databases first, but the rollback does not put them back, and not every file an app migrates is dumped (ntfy's message cache is not).

**Workaround:** restore the dump the update took (`recovery-staging/databases/<app>`, the newest before the update's time) as [Disaster Recovery](<Disaster Recovery.md>) describes for that app, or update again (`homelab updates release <app>`, then `homelab update <app>`).

**Progress (October 2026):** `homelab update` now stops each app whose image changed, copies its folders and named volumes and keeps its dumps (`recovery-staging/before-update`), then starts the new image; `homelab rollback` sets today's data aside and puts that copy back with the earlier image. The watchdog's rollback puts the copy back by itself only when the app was never well after the update; otherwise it keeps today's data and its alert names `homelab rollback <app> --data`. Resolved: the nightly updates are run by the agent (`homelab update --all --nightly`), so they are copied too, and Watchtower is gone. The nightly run now proves it across a schema change: it starts on ntfy v2.25.0 (its cache database at schema 15, its users at 8), which refuses the newer ntfy's migrated databases; after the update to the newest (17 and 9), both `homelab rollback` and the watchdog put it back on v2.25.0 with its data from before, and its tokens from then still publish and read.

**Fix (decided in [ADR-0020](<Decisions.md#adr-0020-a-rollback-puts-back-the-apps-data-with-its-image>), October 2026; [Roadmap](<Roadmap.md#10-stable>)):** before an update, keep a copy of the app's data folders and named volumes as well as its dumps, and have the rollback put that copy back with the older image. Large data (photo libraries, media) stays where it is; the apps that keep those (Immich) keep their schema in the database, which the dump covers. `homelab update` and `homelab rollback` do this since 0.13.0 (Progress, above), and since Watchtower went the nightly updates are `homelab update --all --nightly`, so they do it too.

**Resolved (after 0.14.0):** every update, the nightly ones included, copies the app's data first, and a rollback puts it back.

### ISSUE-0023: Nextcloud's default port is the phone companion's

`NEXTCLOUD_PORT` defaulted to 8099, the port the phone companion (`homelab serve`) always listens on, so Nextcloud could take it while the companion was not running.

**Fixed (October 2026):** the install plan never hands a container the fixed port of an app that runs on the machine itself (the phone companion's 8099, Jellyfin's 8096), whether or not that app runs now; a `.env` that still says 8099 gets Nextcloud moved to a free port, and says why. A new `.env` starts Nextcloud on 8089. Jellyfin in a container still takes 8096, the port it stands in for.

### ISSUE-0026: AdGuard Home's DNS could stop while its page answered, unnoticed

On Nov 28, 2026, AdGuard Home on the Mac stopped reaching its upstream (Quad9) for about 35 minutes. Its web page kept answering, which is all the watchdog checked, so nothing alerted or restarted it, and every device that used it lost the internet.

**Fixed (`MERGED`, not `VERIFIED`):** AdGuard Home's watchdog check is now its DNS: a fresh name under `example.com` that no cache holds (`internal/dnsprobe`). When AdGuard Home doesn't answer and public DNS (1.1.1.1, 9.9.9.9) does, the check fails and the watchdog restarts it on its second failing run; the agent asks every minute and runs the watchdog early, so the restart comes about 4 minutes in. With public DNS down too, it says *this machine's internet looks down* and doesn't restart. `AUTO_HEAL=false` turns the restart off.

**Verify:** `./homelab watchdog | grep adguard-home` prints `✓ adguard-home`. Then, at a quiet time (the house's DNS is down for about 5 minutes): in AdGuard Home, Settings › DNS settings, set the only upstream to `https://192.0.2.1/dns-query` (an address that never answers), Apply, and wait. Within about 5 minutes `./homelab history` (or the alert) says AdGuard Home was restarted for *not answering DNS*. Put your upstreams back and Apply.

## ISSUE-0024: The homelab's own records in `data/` were not in the off-site backup

Duplicati's jobs read `data/appdata`, not the files beside it in `data/`: the household (`people.json` and the welcome pages), the paired phones (`phones.json`), the apps' single sign-on settings (`data/sso`), the update history, Setup's ticked steps, and the savings history. A rebuild from the backups lost them.

**Fixed (October 2026):** the nightly backup copies `data/*.json`, `data/people`, and `data/sso` into `recovery-staging/secrets/data`, which the encrypted Homelab Secrets job takes off-site with `.env`. A restore puts them back with `.env` ([Disaster Recovery](<Disaster Recovery.md#scenario-full-mac-rebuild>), step 3).
