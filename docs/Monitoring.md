---
version: 0.17.0
---

# Monitoring

Three layers: the watchdog checks every app every 15 minutes (and an outside heartbeat notices if the watchdog itself stops), Uptime Kuma adds history and a dashboard, and CrowdSec watches who is knocking. All alerts arrive through ntfy, and on this machine's screen.

## In the app

The **Status** screen is the everyday view; nothing below needs Terminal.

| Where | What it tells you |
|---|---|
| The app list | Each app's state, as it changes. A running app whose page on this machine does not answer shows *Not answering* with why (*HTTP 502*, *nothing answers on its port*, *no answer in time*): Status asks each running app's address whenever it loads, as the watchdog does every 15 minutes, past an app's first 90 seconds. An app whose settings (`.env`, or its compose file after an upgrade) changed since its container was made shows *settings changed*: it still runs the old ones until **Fix it** (or `up`) recreates it; Compose's own configuration hash says so. An app that passed fewer than 99% of the watchdog's checks in the last 7 days gets a badge such as *96.2% up this week* |
| **Watchdog** | The last run: all checks passed, or each failing check with what it said and since when. **Fix it** appears when a check fails |
| **This week** | The Sunday summary at any time: apps, backups, restore test, attacks caught, disk space, with what needs a look marked (`./homelab digest`) |
| **What’s using power** | While apps work hard: each busy app's share of a processor core now, with a line of the last five minutes (sampled every 10 seconds while Status is open) |
| **What the apps keep** | The six largest app folders, and **Photos per person**, as last night's backup measured them |
| **Storage** (the web page's Home, with `HOME_VERDICT` on) | Its drawer: the free space by day, when the disk would be full at that rate (once there are 4 days over at least 6), and where the space goes, largest first: photos, what Immich makes of them, the folders in `.env`, the apps' data, Docker's own, and the folder of each stack in `data/outside.json`. Each says what it grew since the night before and in a week, from 100 MB. Sizes are what files take on the disk. Another disk and the mounts in `data/outside.json` are never entered. *over 9 GB*: some of it can't be read |
| **Protection** | While CrowdSec and the proxy run: bans enforced or not, attacks caught this week, addresses banned now. When bans are not enforced, **Fix** reconnects the proxy to CrowdSec |
| **Recent alerts** | The last 12 hours of alerts from ntfy, each line of an alert on its own, less those whose problem has cleared: a watchdog alert once a later run passed every check it named, a backup's once each app it skipped runs again. **Check again** reads them now |

The cards come in the same answer as Status, each drawn the moment it is read, so a slow one (the week asks several apps) holds up none of the rest. While the background agent runs, it reads them once for the window and the phone companion together.

**Fix it** (`./homelab fix`) shows its plan first, then starts the runtime if it is stopped, starts or restarts apps that are down or unwell, recreates apps whose settings changed since they started, frees disk space when a disk is low, installs missing scheduled jobs, and reconnects the proxy to CrowdSec when bans are not enforced.

## Uptime Kuma

Uptime Kuma runs with the baseline, but setting up its monitors is optional: the watchdog already alerts on every app, so Uptime Kuma is for history graphs and a status page. Its monitors are set up by hand (it has no API for creating them).

Add monitors only for the apps you have installed. Uptime Kuma is on the `homelab` network, so monitors use service names and container ports, not localhost addresses.

| Monitor | Type | Target |
|---|---|---|
| Nginx Proxy Manager | HTTP | `http://nginx-proxy-manager:81` |
| AdGuard Home | HTTP | `http://adguard-home:80` |
| AdGuard DNS | DNS | `npm.example.com`, resolver `192.168.1.10`, port 53 |
| CrowdSec | TCP port | `crowdsec`, port 8080 |
| Duplicati | HTTP | `http://duplicati:8200` |
| Vaultwarden | HTTP | `http://vaultwarden:80/alive` |
| ntfy | HTTP | `http://ntfy:80/v1/health` |
| Navidrome | HTTP | `http://navidrome:4533/ping` |
| Feishin | HTTP | `http://feishin:9180` |
| Audiobookshelf | HTTP | `http://audiobookshelf:80/healthcheck` |
| Calibre-Web | HTTP | `http://calibre-web:8083` |
| Komga | HTTP | `http://komga:25600` |
| Immich | HTTP | `http://immich-server:2283/api/server/ping` |
| Paperless-ngx | HTTP | `http://paperless:8000` |
| MoneyMatter | HTTP | `http://moneymatter-frontend:80` |
| Jellyfin | HTTP | `http://host.docker.internal:8096/health` |

Add one for each optional app you install (`http://<service>:<container port>`; the port is the `web` value in its note's table).

**Notifications:** Settings › Notifications › Setup Notification › ntfy. Server URL `http://ntfy:80`, topic `uptime-kuma`, priority 4, authentication method *Access token* with `NTFY_PUBLISH_TOKEN` from `.env` (after `./homelab notify setup`). Apply it to every monitor.

These monitors check that each app answers on the Docker network. They do not prove the public path works; that is the watchdog's job.

## Watchdog

`./homelab watchdog` runs every 15 minutes (a part of the background agent; [Automation](<Automation.md#scheduled-jobs>)) and checks:

- that the container runtime (OrbStack on a Mac) is running;
- every app the homelab runs: a container that is unhealthy or keeps restarting (Docker counts one waiting to be restarted as running, so this is checked apart), a baseline app that is not running, and, for apps without a health check, whether the web page answers on this Mac. Optional apps that are stopped and the tunnel before it has a token are left alone;
- *with a domain*, every public hostname, resolved through public DNS (Cloudflare 1.1.1.1), so the request takes the same path as a visitor's;
- each running app's newest database dump, which fails when it is over 26 hours old (backups that quietly stopped);
- each Duplicati job, with `DUPLICATI_PASSWORD` set: one whose last run failed, or with no successful run for over a week (jobs never run yet are left alone), and one whose last weekly check (`homelab backup-check`) found a damaged file, until a check passes again;
- the proxy's CrowdSec bouncer, while CrowdSec and the proxy run: missing, revoked, or without a pull for over 5 minutes means bans are not enforced (it pulls every 10 seconds). It reads every entry CrowdSec keeps for the proxy, `nginx_proxy_manager` and the `nginx_proxy_manager@<address>` it adds when the proxy comes back with a new address;
- free space on each disk the homelab writes to: the homelab folder's, and those under `IMMICH_UPLOAD_LOCATION`, `MEDIA_ROOT`, `DOWNLOADS_ROOT`, `BACKUP_DESTINATION`, `JELLYFIN_DATA_DIR`, and `SYNC_ROOT` that are connected. A disk fails under 5% free, at least 10 GB and at most 50 GB (a full disk stops databases, downloads, and the container runtime, whose disk image lives on the Mac's own disk). This check runs even while the runtime is down. `homelab doctor` and Settings › This Mac › Storage show the same;
- each drive's own health report (SMART), when `smartctl` is installed (`brew install smartmontools`): a drive that says it is failing fails the check. Containers cannot read a Mac's disks, which is why this runs on the host rather than as an app like Scrutiny. Many USB enclosures do not pass the report through; those drives are listed by `homelab doctor` as having no report and are left alone. `doctor` also warns about early signs on a passing drive: reallocated or pending sectors, media errors, or an SSD past 90% of its rated wear.
- the apps' memory, against what Docker has (the whole machine on Linux; Docker Desktop's or OrbStack's share on a Mac or Windows): above 90% on two runs in a row at least 10 minutes apart, it alerts once, *Homelab: memory nearly full*, with the three biggest apps and how much each uses, and Status's Watchdog card lists them, each with **Stop**, until it comes down (then *memory is back to normal*, once). A moment's peak, such as an import, says nothing.

A failing check you already know of can be snoozed: Status › Watchdog › **Snooze…** beside it (for an hour or a day), or `./homelab notify snooze <check> 1h|1d`. The watchdog still checks it and shows it, but sends no alert about it until the snooze ends; if it still fails then, it alerts once. **Alert again now** in the same menu, or `off`, ends it early.

At night (`QUIET_HOURS`, 22:00 to 07:00 by default) every alert still reaches the phone, but at ntfy's low priority, without a sound or a vibration, except the serious ones: the vault (Vaultwarden) not answering, and a backup that has failed two nights running. Those sound at any hour. `QUIET_HOURS=off` sounds every alert; `13-15` picks other hours.

An app whose container runs but is unhealthy, or whose page does not answer, on two runs in a row (15 to 30 minutes) is restarted: Docker restarts a container that stops, but not one that hangs. Each app is restarted once in 6 hours at most, so one a restart does not help is left for a person, and an app updated in the last 6 hours is left to the rollback. An alert on `tunnel-watchdog` says which app was restarted and why; `AUTO_HEAL=false` in Settings makes the watchdog only alert. An app whose container is gone (removed outside the homelab, or by a prune) is made again on the same terms, if the watchdog saw it running in the last week. When it last restarted each app is kept in `data/healed.json`.

An app that stopped by itself and stays stopped (one whose restart policy is off, or that Docker couldn't start) is not stopped on purpose: Status's row and its page say when it stopped and, when Docker knows, why: *Stopped at 3:12 AM: it ran out of memory*, *it quit with an error*, *another program is using its port 9925*, or *Docker couldn't start it*, with a red dot, and *Needs a look* and the menu bar count it. One stopped cleanly (by `docker stop`, or a shutdown) says only when, with a yellow dot. `homelab status` puts the why in its HEALTH column. The watchdog counts one that stopped by itself as a failing check (*mealie: stopped: it ran out of memory*), so the phone hears of it; it alerts, and doesn't restart it. Any other stopped app it doesn't check, and Status's Watchdog line names it (*Not checked while stopped: Mealie*). Its page says under its name what to do: Start, or what to put right first; on a phone that can only look, to start it from the computer.

An app that keeps stopping on its own is restarted by Docker, forever. When Docker restarted one 3 times within an hour and it is still not settled (between restarts, unhealthy, or up less than a minute), the watchdog stops it instead and alerts `tunnel-watchdog` with its last 10 log lines, secrets taken out. It is kept as stopped by the watchdog in `data/stopped.json`, so nothing starts it by itself: Status's row says *Stopped: it restarted 5 times in an hour* with a red dot, *Needs a look* counts it, and the menu bar lists it. Starting it again (its row's **Start**, or `homelab start`) forgets that. One that restarted a few times while its database started and has run since is left, and so is one updated in the last 6 hours (the rollback decides). The counts it compares are kept in `data/restarts.json`; `AUTO_HEAL=false` leaves it to Docker.

It alerts the `tunnel-watchdog` topic when a check starts failing and again when it recovers, not on every run. State is kept in `scripts/logs/watchdog-state.json`, with the last run's time, how many checks ran, what each failing check said, and a count of passed and failed runs per check for each of the last 14 days (`days`; the *% up this week* badges count the last 7 of them) and each check's outages over the same 14 days: the app's Status screen shows it under **Watchdog**, and `homelab report` includes it. An app's page says its week under **This week**: the share of checks passed and, from the outages kept beside it, the last time it was down, for how long, and why (*Last down Tue at 3:10 AM for 45 minutes: HTTP 502 · 2 outages*), or *Down since …* while it is. Checks it missed that passed the next time say so; an older agent with no outages says how many checks it didn't answer, and on which days.

### Weekly summary

On Sundays the nightly backup also sends *Homelab this week* to the `tunnel-watchdog` topic: the apps (all healthy, or which need a look), the watchdog (still running every 15 minutes, and any other check it alerted about, such as a public address or the CrowdSec bouncer), the database copies, the off-site jobs, the last restore test, a due or readable vault export, the free space on each disk (or which is low), each drive's health (passing, wearing, or failing), homelab updates waiting on GitHub, how many attacks CrowdSec caught, the yearly savings, and, once Finances has a plan, what the next paycheck leaves, the biggest bills before it, net worth with its change since last week, and, from the transactions, what went out in the last seven days and where most of it went. A good week arrives quietly (low priority) as *all well*; otherwise the title counts the things that need a look. Status › **This week** shows the same summary at any time; `./homelab digest` prints it, and `--send` sends it now. Sending waits until **Set up the alert token** has run.

The nightly backup also sends Finances' reminders to the same topic, each on its one day: a bill or card due tomorrow, three days before a paycheck that will leave checking under the cushion, a week before a yearly payment renews, and each week the balances go without an update. Finances › Pay › Paydays and money turns each off.

### External heartbeat

When OrbStack (or the whole Mac) is down, ntfy is down too, so it cannot say so. With `HEARTBEAT_URL` set, every watchdog run also pings an outside monitor: the URL when all checks pass, `<URL>/fail` with the failures otherwise. Create a free check at healthchecks.io with a 15-minute period and a 15-minute grace, give it your phone's or email alerts, and put its ping URL in `HEARTBEAT_URL` (the app's Settings screen, or `.env`). If the pings stop, because the Mac is off, asleep, or offline, or launchd stopped running the watchdog, healthchecks.io alerts you.

### Stacks run outside the homelab

A Compose stack started from its own folder on the same machine (a media stack, say) can be watched too, without the homelab running it. List it in `data/outside.json`, and every watchdog run checks it and alerts as for the homelab's own apps, naming it (*Rusty: radarr: running but unhealthy*). The homelab never starts, stops, restarts or updates any of its containers, and never takes them for its own apps.

```json
{"stacks": [{
  "name": "Rusty",
  "project": "rusty",
  "services": ["plex", "radarr"],
  "stopped": ["kometa"],
  "covers": ["radarr"],
  "mounts": [{"name": "media drive", "path": "~/media"}],
  "jobs": [{"name": "request checker", "status": "~/rusty/status/checker.json", "max_age": "45m"}],
  "checks": [{"name": "Plex answers", "url": "http://127.0.0.1:32400/identity"}]
}]}
```

- `project` is its Compose project (`com.docker.compose.project`). Each of its containers must run and not be unhealthy, except the `stopped` ones; each of `services` must have a container (optional, so one removed altogether is said).
- `covers`: the homelab's own apps, by ID, whose job this stack does (optional). The homelab's copy isn't counted among its own apps not running, and can still be started and stopped. While it isn't running, the watchdog neither alerts about it nor starts it, also when you had started it on purpose (to revisit); while it runs, it is checked like any other. `./homelab outside` says an ID that is no app.
- `mounts`: each path must be a mounted file system, and answer within 5 seconds.
- `jobs`: a task the stack runs by itself writes `{"finished": "<RFC 3339 time>", "ok": true, "detail": "…"}` when it finishes. It fails when the file is missing, says `ok: false` (with its `detail`), or is older than `max_age` (`45m`, `26h`, `8d`).
- `checks`: an address must answer below 500, or with `expect` exactly (`302` for a page behind a sign-in), without following redirects.

Home's Overview shows each listed stack below your apps, on the computer and on the companion's web page: every container of its project with its state (running and for how long, starting, unhealthy, keeps restarting, stopped and why, stopped on purpose, or its container gone), judged as the watchdog judges it, then its mounts, jobs and addresses as the watchdog's last run found them. It is read only: no buttons, and no row opens a page. A household member's phone doesn't get it. Its containers aren't counted among *other containers on this machine* there; `./homelab detect` still lists them.

Settings on the web page (with `HOME_VERDICT=yes`) has a switch for each listed stack, for a device allowed to make changes. Off, it has no checks and no alerts and isn't on Home; its containers aren't touched, and the apps it `covers` stay covered. It is kept in `data/outside-off.json`: `data/outside.json` is only ever written by you.

A misspelt field is an error, said by `./homelab outside` (the same checks, now) and as a failing watchdog check. A job's own words and an address go into alerts with `.env`'s secrets and anything shaped like a password or token hidden; keep passwords out of the file's addresses all the same.

## On this machine's screen

Every alert the homelab's own jobs send (the watchdog, backups, the weekly summary) also shows as a notification on the machine running the homelab: Notification Center on a Mac, the desktop's notifications on Linux, a toast on Windows. So alerts reach someone before the phone is set up, and while ntfy itself is down. `DESKTOP_ALERTS=false` in Settings sends them to the phone only. Until **Set up the alert token** has run, the screen is the only place they go.

## ntfy

ntfy denies everything by default. `./homelab notify setup` creates the `homelab` user that every alert source publishes as, gives it write-only access to the topics below, saves its access token in `.env` (`NTFY_PUBLISH_TOKEN`, and the same as an `?auth=` parameter in `NTFY_PUBLISH_AUTH`), and removes anonymous write access. The watchdog uses it automatically; Duplicati gets it as a default option for every job (by `notify setup` itself, and by `duplicati setup`), and Uptime Kuma as described above. In Home mode the phone reaches ntfy over Tailscale, at home and away. *With a domain*, once the token exists, `./homelab domain setup` publishes ntfy through the tunnel, so the phone gets alerts away from home too.

It also creates `homelab-reader`, with read-only access to the same topics, and keeps its token in `NTFY_READ_TOKEN`. The desktop app uses it to show the last 12 hours of alerts on Status (ntfy keeps 12 hours), and the menu bar shows the newest one. Re-running `notify setup` on an existing homelab adds the reader and keeps the publisher's token.

And it creates `phone`, the account the phone subscribes with: read-only on the same topics, with a generated password kept in `.env` as `NTFY_PHONE_PASSWORD`. The password reaches ntfy through docker's environment, never a command line; an account named `phone` made by hand before gets the generated password. In the ntfy app on the phone: Settings › Users › add ntfy's address as the server (its tailnet address from Status in Home mode; *with a domain*, `https://ntfy.example.com`), user `phone`, and the password from the desktop app's Settings › `NTFY_PHONE_PASSWORD` › **Copy** (Universal Clipboard pastes it on an iPhone signed in to the same Apple ID). Then subscribe to the topics below on that server.

| Topic | Expect |
|---|---|
| `watchtower` | A summary after each night's updates, and each rollback (the agent sends it; the name is from Watchtower) |
| `duplicati-alerts` | Only failures |
| `uptime-kuma` | Down and up messages |
| `tunnel-watchdog` | Down and recovered messages |
| `reminders` | From the apps you set up for it: Wallos renewals, Changedetection.io changes |

`./homelab notify test <topic>` sends a test message.

## CrowdSec

```bash
./homelab compose crowdsec exec crowdsec cscli metrics            # what is parsed, per source
./homelab compose crowdsec exec crowdsec cscli alerts list        # recent detections
./homelab compose crowdsec exec crowdsec cscli decisions list     # active bans
./homelab compose crowdsec exec crowdsec cscli bouncers list      # the proxy's bouncer and its last pull
```

`./homelab doctor` and the watchdog read the bouncer list themselves: doctor says how long ago the proxy pulled decisions, and the watchdog alerts when it stops. The app's Status screen shows **Protection**: bans enforced or not, the attacks caught this week (`cscli alerts list --since 168h`, the community blocklist left out), how many addresses are banned now, and the latest three. The weekly summary counts the week's attacks too.

When bans are not enforced (the bouncer is missing, revoked, or stale, often after CrowdSec restarted), Protection's **Fix** button, **Fix it**, or `./homelab fix` removes the proxy's old bouncer entries (the `@<address>` ones too), restarts CrowdSec (which registers it again), and restarts the proxy.

The proxy's bouncer also asks CrowdSec's AppSec component about each request. It loads only the virtual-patching rules (exploits of known vulnerabilities in common apps; `config/crowdsec/appsec.yaml`), and lets requests through when AppSec is down.

`cscli metrics` should show lines read from `/var/log/npm/*.log` and parsed by the nginx-proxy-manager parser. If it reads nothing, check the `npm-logs` volume and `config/crowdsec/acquis.yaml`.

Optionally enroll the engine in the CrowdSec console (`CROWDSEC_ENROLL_KEY`) for a web view of alerts.

## Daily and weekly checks

| When | Check |
|---|---|
| Daily, glance | No unread alerts in ntfy |
| Weekly | Status › **This week** (or the Sunday alert); Backups › Off-site jobs |
| Monthly | Backups › **Test a restore** ([Backups](<Backups.md>)); `./homelab doctor`; disk space on the media drive and in the cloud drive's own app |
