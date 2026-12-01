# For the owner

The one file you need. The loops read it at the start of every session.

## Where You Are (Dec 1)

**Working now, set up by hand on Dec 1:** your phone blocks ads through your own AdGuard, and your pretty addresses (`passwords.snooper42.com` and the rest) open at home and on mobile data, through the Mac's own Tailscale app (`100.125.16.53`). The undo is one switch: Tailscale admin console › DNS › **Override DNS servers** off.

- The Mac's own DNS stays off Tailscale (`set --accept-dns=false`, done).
- The relay is off (`homelab adguard relay off`, done). It can't work on a Mac yet: macOS refused it port 53.
- AdGuard's `*.snooper42.com` rewrite leads to `100.125.16.53` (done by hand). Until the update below, the watchdog would put it back to `10.0.0.16` if the router gives the Mac a new address: **reserve `10.0.0.16` for the Mac in the Xfinity router.**
- Away from home, phones reach the Mac through Tailscale's relay (your carrier, and no UPnP on the router). Fine for DNS and browsing, weak for video.

## Check Tailscale On Your Mac (2 Minutes, after the update with *Your apps' names over Tailscale*)

In the homelab folder:

```bash
./homelab adguard names tailnet
./homelab adguard check | tail -6
./homelab doctor | grep -i -E 'tailscale|home dns'
```

1. The first says `AdGuard Home: *.snooper42.com → 100.125.16.53 (unchanged)` and no warning about this machine's own DNS.
2. `adguard check` gives `100.125.16.53` under *Devices with Tailscale on*.
3. `doctor` has no *uses Tailscale's DNS for itself* warning.
4. On the phone, on mobile data: `https://passwords.snooper42.com` opens, and a news site has no ads.

Paste the output under **Doesn't work or bugs me**. (`READY FOR MAC VERIFICATION`, ISSUE-0030.)

## Check The Fewer Words On Your Mac (2 Minutes, same update)

1. **Home:** each category row is its name and a green count. A yellow pill says what it does (**Apply (3)**): click it and those apps restart with their new settings, one at a time, and the yellow goes. Its **×** hides it instead, until something new goes wrong.
2. **AdGuard Home's page:** the yellow pill is **Apply new settings**; click it (or **Restart**) and it goes for good. No subtitle under the name; *Memory* is one number; This week's error shows on hover.

## Parked (one at a time, after the check above)

| What | Waits on |
|---|---|
| Turn the Cloudflare tunnel off | Every device on Tailscale first |
| UPnP on the Xfinity router, for direct connections on mobile data | Your call: it lets any device at home open ports |
| Why the house can't reach AdGuard's port 53 at `10.0.0.16` (ISSUE-0029) | Not needed while Tailscale carries DNS |
| TorBox streaming (Javi's handoff) | After Tailscale is settled |
| Clean up the PC's Proton VPN and firewall settings | After the PC is on Tailscale |

## What's Ready To See On Your Mac

*The beautify handoff is done (Nov 30): five pull requests, each merged on green CI. Everything below is `READY FOR MAC VERIFICATION`, none `VERIFIED`: that needs your eyes on the real Mac. First, Settings › This Mac › Version should be the newest release; if not, click **Update** there.*

1. **AdGuard DNS (#1000):** `./homelab adguard check` says where your devices ask and whether the Mac's address moved; Home says it across the top if it does. *Check AdGuard DNS On Your Mac* below.
2. **Finances (#1002):** long account names whole in the sidebar, Transactions' filters in two even rows. *Check Finances On Your Mac*.
3. **Subscriptions (#1003):** the year saved leads, its month a twelfth of it, your own media *Not in total*. *Check Subscriptions On Your Mac*.
4. **Logos (#1004):** every app's logo sharp, logos in ⌘K. *Check Logos On Your Mac*.
5. **The look pass (PR 5):** the `< >` bar, Library's job card, drop to organize, AdGuard's two upstreams, and Logo.dev. *Check The Look Pass On Your Mac*, just below.

## Check The Look Pass On Your Mac (5 Minutes, Nov 30)

1. **The `< >` bar:** Home › Security › Vaultwarden, then `<`, `<`, `>` (or ⌘[ and ⌘]). The two round buttons and *Home › Security* sit at the very same place on every screen, Home's and Library's included, and stay put as a page scrolls. Settings' Save bar slides under it, whole.
2. **Vaultwarden's page:** with *Reach it away from home* off, *Address* says it isn't on the internet; on, it names the Cloudflare Tunnel. They always agree now.
3. **This Mac's card on Home:** no **Pause updates** in it (it is under **More…**); the card holds the free space and the bars only.
4. **Analytics, dark mode:** *The last minute*'s charts stay inside their cards, with no sideways scrollbar (your screenshot; it only happened in Safari's engine, so only the Mac can show it's gone).
5. **Library, a job:** start *Adding lyrics* on Music. One compact card: how far, **Pause**, **Stop**, the file in hand. Switch to Movies: a slim bar at the bottom with Pause and Stop, not the card. **Pause** it: grey, never red, with **Resume**. When it ends: one line of what changed and figure chips, `×` to close.
6. **Drop to organize:** drag a few songs or a film from Finder onto Library. A card lists each with its size and the library it goes to, `×` on each, and one blue **Organize N files**; **Tidy up now** turns grey beside it. **Choose files…** does the same through the picker. *Organize* moves files, so try it with copies.
7. **AdGuard's upstreams:** `./homelab doctor` says nothing about AdGuard's upstream. If it warns *asks one upstream DNS server*, and you never chose your own in AdGuard, `./homelab adguard setup` gives it Cloudflare and Quad9 over TLS, asked in parallel (it keeps a copy of the settings first).
8. **Logo.dev (opt-in):** get a free publishable key (`pk_…`) at logo.dev, paste it in Settings › `LOGO_DEV_TOKEN`, then Finances › a payee › **Get the real logo**: the logo comes from Logo.dev and is kept on this Mac. Clear the key and nothing is asked of Logo.dev again.
9. **An alert** (for example **Update all apps now**, then **Back up now** while it runs): the message sits in the top-right corner beside the `< >` bar, not over a screen's buttons.

## Check AdGuard DNS On Your Mac (1 Minute, Nov 29)

*You said every device's DNS stopped after AdGuard's settings changed.* This only reads: it changes nothing. Paste the whole output back under **Doesn't work or bugs me**. It names what moved: the Mac's address, AdGuard's port 53, or its own settings.

In Terminal, in the homelab folder (Settings › This Mac › Homelab folder shows it):

```bash
cd "<your homelab folder>"
```

```bash
echo "== This Mac's addresses (Wi-Fi, Ethernet; one may be empty)"; ipconfig getifaddr en0; ipconfig getifaddr en1; route -n get default | grep -E 'gateway|interface'
echo "== Tailscale's address"; docker exec "$(docker ps -qf name=tailscale | head -1)" tailscale ip -4 2>/dev/null || echo "Tailscale isn't running"
echo "== AdGuard's container and its port 53"; docker ps -a --filter name=adguard --format '{{.Names}}  {{.Status}}  {{.Ports}}'
echo "== Where .env publishes it"; grep -E '^(LAN_BIND_IP|ADGUARD_DNS_BIND_IP|APPDATA_ROOT)=' .env
echo "== AdGuard's own DNS settings (the dns part only: no passwords)"; sed -n '/^dns:/,/^[a-z]/p' data/appdata/adguard-home/conf/AdGuardHome.yaml | grep -E -A4 'bind_host|^  port:|upstream_dns:|bootstrap_dns:'
echo "== A live lookup at the Mac itself, then at its address"; dig +short +time=2 +tries=1 example.com @127.0.0.1; dig +short +time=2 +tries=1 example.com @"$(ipconfig getifaddr en0 || ipconfig getifaddr en1)"
echo "== What this Mac itself asks"; scutil --dns | grep nameserver | sort -u
```

(If `APPDATA_ROOT` printed a folder, use it in place of `data/appdata` in the settings line.) **Also look on one phone:** Settings › Wi-Fi › (i) › Configure DNS, or the router's DNS setting: which address do the devices ask? If it isn't one of the Mac's addresses above, the Mac's address moved; reserving the old one for the Mac in the router (a DHCP reservation) brings every device back at once.

**After the update** (the pull request with *AdGuard DNS* in its name), one command does all of this and says what moved: `./homelab adguard check`. Home then says across its top when the Mac's address moves away from the one the devices ask (`READY FOR MAC VERIFICATION`, ISSUE-0027).

## Check Finances On Your Mac (2 Minutes, Nov 29)

*Owed, not blocking, as Home's and Library's below.* After the Finances audit pull request:

1. **The sidebar's accounts:** long names (*Chase Checking*, *BofA Savings*, *Chase Freedom*) and groups (*Credit cards*) show whole, on two lines when they need them; no *Chase …*.
2. **Transactions:** the search across the top; the pickers (account, category, tag, month, in or out) side by side in one even row under it, at a narrow window as at a wide one.
3. **Net worth:** *Track from then* and *Count everything*, in sentence case.

## Check Logos On Your Mac (1 Minute, Nov 29)

Each app's logo sharp on Home's rows and an app's page (they were 64 px copies, soft on a Retina screen); ⌘K, type an app's name: its logo beside each of its commands; on a dark card, a white or black brand tile keeps its edge.

## Check Subscriptions On Your Mac (1 Minute, Nov 29)

Home › Subscriptions: the year saved in large green type, its month under it (the year ÷ 12); *Not in total* on Spotify, Netflix and the rest of your own media, and **Count your own media** putting them in; a click on a colour in *Where it comes from* shows just those apps below; *Could save* ends with **See all N apps →**.

## Check Home On Your Mac (5 Minutes, Nov 29)

*Owed, not blocking (the owner, Nov 29: "continue onward. i can't hardware test rn"): Library has started; do this whenever you're at the Mac.*

The Home section is done (`.claude/prompts/sections/home.md`): #990, #991 and #992. Write what you saw under each (a screenshot is best). Nothing here changes the household's data.

**First:** the app updates itself to the newest release. Settings › This Mac › Version should be the newest on GitHub (Releases), dated Nov 29 or later; if it isn't, click **Update** there or quit and reopen the app.

1. **The sidebar:** one box of Home, Library and Finances at the top, no badges, Setup the first page in Settings.
2. **Home on a good day:** the Apps and Backups cards' squares are one size, with *N days ago … Today* and *N nights ago … Last night* under them (7 or 14, by how much history there is); *Your apps* heads the list, with *Show every app* at its right.
3. **Jellyfin:** Media › Jellyfin's tile says *Up N days* (or hours), not *Running*. (`READY FOR MAC VERIFICATION`: it reads Jellyfin's start from the Mac itself.)
4. **Backups and checks stopped:** don't cause it on purpose (stopping them stops the apps' looking-after too). When it next happens, Home says *Backups and checks are stopped* across its top with **Start them**, not in small words in This Mac's card; clicking it should clear the banner. A screenshot then is enough.
5. **OrbStack not running** (only at a quiet moment: every app is down until OrbStack is back): quit OrbStack. Home should say *OrbStack isn't running* with **Start OrbStack**; click it, and within a minute and a half the apps come back. (`READY FOR MAC VERIFICATION`.)
6. **An app's page** (any app): its header reads *Restart | Stop*, a clock ▾, a phone, *Open*, ⚙; hover the clock and the phone for their names.
7. **Backups:** every app's row in *Each app* shows its dots whole, and under *N of M copied* a line names any app waiting for a drive.

Anything that looks off: write it under **Doesn't work or bugs me** below, with a screenshot.

## Check Library On Your Mac (5 Minutes, Nov 29)

*Owed, not blocking, as Home's above.* After #995, #996 and the Library PR after them:

1. **No red line across Library** for a stopped app (Home still has it, amber when the trouble is only stopped apps).
2. **A library that's away** says whether its drive is unplugged or its folder is gone from a drive that's there, with **Choose another…** for the folder; its tab is just that notice.
3. **Overview on a quiet day:** *Needs your OK* first; *What I did today* below it when nothing was filed; *Needs a look* across the top when something waits there.
4. **No *Tidy Up*** in Library's screens, in *Settings › Library*'s hints, or in `./homelab media`'s output.
5. **Books with the review open:** one purple button, *Apply to N books…*.

## Run This On Your Mac Tonight (10 Minutes)

The reliability reset (Nov 27, 2026) fixed what's below against fakes. Nothing is `VERIFIED` until you run this on the real Mac and paste the output back. **It changes nothing of the household's:** the live check makes its own throwaway containers, volumes and folder (`homelab-verify-…`, `recovery-staging/verify-live-…`), removes them, and only reads your apps.

**Before you start:** the reset's pull requests must be merged. The newest release on GitHub (Releases) should be dated after them.

### 1. Get the new build (2 minutes)

- **The app:** open Homelab Wizard. Click **Update now** on the line at the top (or quit it and open it again). Settings › This Mac should show the newest version.
- **The homelab folder, in Terminal:**

      cd "<your homelab folder>"        # Settings › This Mac › Homelab folder shows it
      ./homelab upgrade --apply          # a git checkout: the newest files, then up
      ./homelab schedule install --apply # the agent's plist again, with the new PATH

### 2. The live check (5 to 8 minutes; the first run downloads PostgreSQL 18, about 100 MB)

    ./homelab doctor --live --cloud     # or: scripts/verify-mac-live.sh --cloud (a git checkout)

`--cloud` adds one row: a small Duplicati backup written into your Proton Drive folder (`BACKUP_DESTINATION`), in a folder of its own named `homelab-verify-…`, restored from its files alone, then removed. Your own backups beside it are not read or changed. Leave `--cloud` off to keep everything in the throwaway workspace.

**What a working Mac prints** (your sizes, versions and paths will differ):

    Live check of this machine (nothing of the household's is changed)

      Result  Check                              What it found
      PASS    Docker engine                      answers: orbstack 28.x OrbStack (/Users/you/.orbstack/bin/docker)
      PASS    Container start, stop, remove      a throwaway container ran, stopped, and was removed
      PASS    A folder shared with a container   a container wrote into the homelab folder as this account
      PASS    A volume backed up and restored    every file came back the same
      PASS    A database dumped and restored     PostgreSQL 18's dump loaded cleanly into a new database: every row, its index, …
      PASS    A database put back after a schema change   the dump from before an update's migration put back over it, …
      PASS    Immich's database dumped and restored       Immich's own database image: its dump loaded cleanly, vectors included
      PASS    Duplicati: a blind restore         a backup made with Duplicati came back from its files alone, every file the same
      PASS    Duplicati: a blind restore from the backup folder   a backup written into BACKUP_DESTINATION (Proton Drive) came back …
      PASS    The scheduled agent (launchd)      the plist parses, only you can change it, it runs, and its PATH finds /Users/you/.orbstack/bin/docker
      PASS    Connected app: Sonarr              its key is readable and it answers at http://localhost:8989
      PASS    Disk space: homelab folder, …      412 GB free of 994 GB (41%); not filling (or too few days kept yet to tell)

      12 passed, 0 failed, 0 skipped. …

A `SKIP` is fine when it says why (no Duplicati installed, no connected apps running, Immich not installed). **Paste the whole table back**, FAILs included: each FAIL says what it found and what to do.

### 3. Three more readings (2 minutes)

    ./homelab doctor | sed -n '/After a restart/,/^$/p'   # matches System Settings: FileVault, automatic login, start after a power failure
    ./homelab backup --apply 2>&1 | tail -n 5              # no "is not there" or "is empty or missing" line
    ./homelab restore-test --auto 2>&1 | tail -n 5         # ends with a pass; "downloaded N file(s)" first if Proton Drive kept files online only

Paste all three back. Each promotes an item in `docs/Known Issues.md` from `READY FOR MAC VERIFICATION` to `VERIFIED`:

| Your output | Promotes |
|---|---|
| Step 2: the backup, database and Duplicati rows PASS, *from the backup folder* included; step 3: backup and restore test | ISSUE-0003, ISSUE-0016 (backups and blind restore, through Proton Drive) |
| Step 2: the launchd row PASS; step 3: *After a restart* | ISSUE-0005, ISSUE-0007 (scheduled jobs, start after a restart) |
| Step 1 (the app updated and reopened); `./homelab update ntfy` then `./homelab rollback ntfy --apply` | ISSUE-0017 (updates and rollback) |
| Step 2: every *Connected app* row PASS | ISSUE-0015 (app wiring) |
| Step 2: the *Disk space* rows match `df -h ~ /Volumes/Media` | ISSUE-0018 (disk readings and runway) |
| `./homelab watchdog \| grep adguard-home` prints `✓ adguard-home`; the quiet-time test in ISSUE-0026 restarts it within about 5 minutes | ISSUE-0026 (AdGuard Home's DNS watched) |

### What the reset fixed (Critical and High)

- **Critical, a phone could wipe everything:** the phone's web page offered *Take the homelab off this machine*, with the apps' data and the backups. It's gone, and nothing a phone can call deletes data or backups (C1).
- **A rollback said "your data is back" over a half-restored database:** psql's errors were ignored. Now a dump that doesn't load cleanly stops the rollback (H1).
- **A half-done rollback started the app on a mix of two days' data:** now the app is left stopped, with today's data set aside (H2).
- **A rollback could load last week's database over today's:** now only the dump made for that update is used (H3).
- **`homelab logs --explain` could send a password to the model:** `.env`'s values are now hidden, as elsewhere (H4).
- **An unplugged photos drive was backed up as "every photo deleted," silently,** and a missing backup folder went unnoticed. The nightly backup now fails and alerts on both (H5, H6).
- **A restore from Proton Drive on a new Mac could read placeholders instead of files:** they are downloaded first (ISSUE-0003).
- **Under Docker Desktop, the nightly agent couldn't find its credential helper,** so its pulls failed (ISSUE-0005).
- **An app update whose new version couldn't start left the app stopped:** it now goes straight back to the version it ran (ISSUE-0017).

The whole audit, Medium items included: `docs/SRE-Audit-2026-11.md`.

### Only you can do these

- **Apple Developer ID signing and notarization:** the Mac build is signed ad hoc today, so Gatekeeper and Login Items treat it as unknown. `docs/Releasing.md` lists the secrets to add to the repository (a Developer ID certificate and an app-specific password, from a $99/year Apple Developer account).
- **Backup engine go/no-go:** the audit's assessment (`docs/SRE-Audit-2026-11.md`, *Duplicati or Restic?*) recommends making Kopia, which the homelab already ships, the main engine, rather than adding Restic, over about 4 to 6 pull requests, with Duplicati kept read-only for its year. Write **go**, **not now**, or **Restic instead** under *Waiting on you*.
- **After a power cut:** decide whether this Mac should come back by itself. Turn on *Start up automatically after a power failure* (System Settings › Energy) and use `sudo fdesetup authrestart` for macOS updates. Turning FileVault off for automatic login is a security trade only you can make. Doctor's *After a restart* says where you stand.

**To tell them something:** add a line under **Doesn't work or bugs me** and commit it. On GitHub from your phone: `github.com/Snooper42/homelab-wizard`, this file, the pencil, then *Commit changes* to main.

**To answer a question:** write your answer under it and commit. A loop that asks you also sends a push notification, and carries on with other work while it waits.

## Stop-the-line reliability reset (Nov 27, 2026)

All feature work, redesigns and polish are paused. Every account runs one lane, **Core Reliability** (`lanes.md`), through the phases in `.claude/prompts/reset-progress.md`. The rules are in `CLAUDE.md` at the repository's root.

**What "done" means now:** `MERGED` is CI green against fakes. `VERIFIED` is only ever set from output you ran on your Mac and pasted back. Until then a real-hardware item says `READY FOR MAC VERIFICATION`.

**Your decisions, locked in (Nov 27):**
- **Wiping from the phone's web page:** hard no. A phone or web page can never wipe the homelab, the apps' data, or the backups; that needs someone at the computer and an explicit CLI confirmation.
- **30-day CPU and memory samples for Analytics:** skipped. Health focuses on "is something broken?" and plain-English disk-full runway warnings.
- **"Move the apps' data…" button:** deferred.
- **Frozen:** new features in the iPhone and iPad app, Finances, Ollama log explanations, and new catalog apps (critical security or data-loss fixes only).
- **Paused lanes:** R (Redesign), M (Money), W (Phone Web).

## Starting the loops

**During the reset every account runs Core Reliability** (`lanes.md`); the per-account lanes in the list below are history. The start line is unchanged.

Once per account: open Claude Code on the web, start a session on this repository, and paste this line, with the account's letter at the end. Each account's first session sets up a scheduled task that keeps it going; `.claude/prompts/lanes.md`, *Which account runs what*, says what each one does and when.

    Run: git fetch origin main && git fetch origin claude/vibrant-mayer-jiim8w:refs/remotes/origin/plan. Read .claude/prompts/lanes.md from origin/main if it has the section "Which account runs what", else from origin/plan (git show origin/plan:.claude/prompts/lanes.md), and follow it as account C.

- **Account C (the fresh one, ends after a week): now.** It sets things up until Tue 9 PM, then runs Quality, then takes over the redesign from Thursday afternoon until it ends (assumed Mon Nov 30, noon: correct that in `lanes.md` if it's different).
- **Account A (the trial, ends Thursday): Tue Nov 24, 9 PM ET,** with `A` at the end. Redesign, flat out, until Thursday noon.
- **Account B (yours, the one that lasts): Wed Nov 25, 9 PM ET,** with `B` at the end. Money until Monday; then everything, alone: anything broken, then Money and Redesign by turns.

**To pause a lane:** change **Paused: no** to **Paused: yes** at the top of its loop file and commit.

## Try it on your machine (Nov 24)

What changed on the night of Nov 23, to try on the real thing. Write what's wrong under **Doesn't work or bugs me** below, one line each; the loops read it first.

**The computer** (it updates itself: let it look, then **Update now**, or quit and open it; Settings › This Mac should say the newest version):
1. **Finances' sidebar:** five small icons at the top, then Dashboard, Transactions, Bills & paychecks (Recurring and Paychecks under it), Calendar, Net worth, Collection, Reports, then your accounts. On Status or Backups, no bank balances in the sidebar.
2. **The top bar:** **Add a transaction ▾** (the ▾ has the other adds, Update balances, Export), your paycheck's name over its days with ‹ ›, Paycheck or Month, the eye, and the customise button.
3. **The Dashboard:** *Left after this paycheck's bills* first, with its chart and the three figures under it; Latest transactions beside it; Net worth, Cash flow, Where the money went, Coming up, Budgets to watch, Investments with this month's change.
4. **Where the other cards went:** This paycheck on Paychecks; Renewing soon and Where it goes on Recurring; Checking ahead on Calendar; Looking back and Money flow on Reports.
5. **Back buttons:** an app's page from Status (*‹ Status › its name*), an account's page from Net worth, Transactions opened from a Dashboard card.
6. **Your real numbers:** does *Left after this paycheck's bills* match your own sums? Does *+x% this month* on Investments look right?

**Added Nov 24** (merged through the day; each arrives as a new version, as above):
7. **Transactions:** a table: date, payee with its logo, the category as a coloured tag, the account, *Linked to*, the amount; each day's total in its band. Are the names level with their logos now?
8. **Budgets:** its own page in Finances' menu, with This month at the top (*vs last month* as a chip beside Money out).
9. **Status:** (its sidebar changed since: see 15) one headline, *All good* or *1 app needs you* with Start, Logs and Its page; Backups and This Mac beside it; each category one row with its apps' icons and a green *✓ 4 running* pill; Instead of subscriptions below the apps. A stopped app badges Status only, not Backups as well.
10. **Backups:** *Last night* (how many copied, what was skipped) with *Needs you* beside it; the restore test and off-site as cards; each app's copy one line, two to a line.
11. **Settings:** (its list is in the sidebar now: see 15) opens on *General*: People, Phones, Automatic care's three switches (they save at once), Alerts, Reaching the apps, This Mac. The list on the left in the same order, each app's own settings under *Advanced*.
12. **Tidy Up:** *What I did today* first with *Needs a look* beside it; the folders and when to tidy behind **Folders and when…**, **Tidy up now** beside it; its own menu in the sidebar (Overview, each library, the drive).
13. **The rest of Finances:** Net worth's three figures in one row; ↗ in place of *See all*; Paychecks' tiles level; *Income* without a gap before it.
14. **On your phone in the browser** (the companion): Backups' night in one line, the restore test and off-site side by side.

**Added later on Nov 24:**
15. **One sidebar everywhere:** on every screen, the homelab's screens are a row of icons at the top, then that screen's own pages (Status: Overview and each category; Backups: Last night, Needs you, Restore test, Off-site, Each app; Settings: its pages with their icons; Choose apps, Setup, Finances and Tidy Up their own), then Settings and *412 GB free · plugged in* at the foot. Nothing in it moves or animates as you switch screens. Is it the same on every screen?
16. **Transactions:** a line over the table with how many, what came in and what went out; **This paycheck** and **Last paycheck** in the date picker.
17. **Backups and Setup** have no line under their title any more, as Status.
18. **On your phone in the browser:** Status shows **This machine** (free space, plugged in, the nightly updates) beside Backups.

**The iPhone:** build it in Xcode as usual; Settings › About should show the same version as the computer's Settings › This Mac. Redesigned on Nov 24:
- **Status:** *1 app needs you* (or how many) with the app and Start, Logs, Its Page; **Backups** and **This Machine** side by side under it (its free space should match the computer's); the categories as one **Apps** card, a row each with logos and *✓ 4 running*, a tap opening it, a long press for Start, Restart, Stop.
- **Backups:** **Last night** (11 of 12 copied, when, where to, a chip for what was skipped) with Back Up Now and Test a Restore; **Needs You** in one list with Start beside a stopped app's copy; **Restore test** and **Off-site** as two cards.
- **Settings:** **Household** (phones), then **Automatic Care** (nightly updates, restart, undo, quiet hours, alerts).
- **Finances:** opens on **Left after this paycheck's bills**, the figure the computer's Dashboard shows, with checking day by day as a chart (a dot at each bill), and **Now**, **Payday** and **Bills** under it. Does the figure match the computer's?

## Doesn't work or bugs me

Rough is fine: one line each, worst first, naming the screen.

-

## Waiting on you

The loops add questions here: the question, the options, the one they recommend, and what they're doing meanwhile. Write your answer under it.

- **Home's Vision (Nov 28):** the paragraph at the top of `.claude/prompts/sections/home.md` steers every Home change. Correct it there if it's off. Meanwhile the audit goes on.
- **Settings on a first run (Nov 28):** the last session saw *AdGuard Home* and *Nginx Proxy Manager and CrowdSec* listed under *This Mac*. I couldn't make the preview do it. If you see it again, a screenshot of Settings' list, and whether it was right after installing.
- **Two old branches to delete by hand (Nov 29):** `claude/master-handoff-hygiene-7on3sb-home-strip` (closed #989) and `claude/master-handoff-hygiene-7on3sb-home-words` (no pull request). Main has newer versions of all their changes (folded into #990 and later). A session can push only to its own branch, so delete them on GitHub › Branches. Keep `gh-pages` (the docs site), `iphone-screenshots` (CI writes it) and any branch with an open pull request.
- **The repository's GitHub description says 50+ apps (Nov 29):** the catalog has 73 (`./homelab apps`) and the README says 70+. Edit it on the repository's main page, the gear beside *About*.

- **Why you see nothing change (account C, Nov 23):** what I found, and two questions only you can answer.
  - **The computer's app:** every change to main that touches it is published as a numbered release, with the Mac, Windows and Linux files: the newest is **0.40.3, Sat Nov 21, 1:52 PM ET**. The two changes merged after it were the iPhone app's only, so the computer's app hasn't changed since Saturday afternoon. Your Mac looks for a new build every 15 minutes and downloads it, but puts it in place only when you click **Update** or quit the app (with *install when the app quits* on): an app left open all the time keeps the old one. Its update tests pass, and each build's Mac download count suggests your Mac fetches them.
  - **The iPhone app:** most of the last days' work (Bills, Edit payment, Budgets, Sort, This month) was the iPhone app's, and it reaches you only when you build it in Xcode; a build lasts 7 days with a free Apple ID. From this change on, the phone shows the computer's version number (Settings › About), so the two can be compared at a glance.
  - **Question 1:** what version does Settings › This Mac show on the computer? (0.40.3 is the newest.)
  - **Question 2:** when did you last build the iPhone app in Xcode?

  Meanwhile the loops carry on with the redesign's card (S3).
## Assumptions the agents made

Small engineering choices made without asking (`CLAUDE.md`, rule 8): the safest option, written here so you can overrule it.

- **Javi's outside stacks, carried (Nov 30):** you asked to push #1010 through "as long as it's safe", though Finances is the current section. Read for safety: it only reads (containers, mounts, status files, addresses), and the watchdog heals or stops only containers matched to the homelab's own apps by its own Compose projects, so an outside stack is never touched (Javi's test runs the watchdog three times against an unhealthy one). Added: a job's own words and an address are scrubbed of `.env`'s secrets and anything shaped like a password or token before an alert (the same as a log a phone reads), with a test that failed without it; the docs (`docs/Monitoring.md`), and a coverage floor.
- **The docs' pictures and the old screen names wait for the beautify handoff (Nov 29):** the README's tour and `docs/` still show and say *Status* and *Tidy Up* in places, where the app now says Home and Library. The handoff's PR 3 (Subscriptions and Home) and PR 5 (the look pass across every screen) change those screens, so pictures taken now would be stale within days. After PR 5 merges, one pull request retakes the desktop pictures (`make screenshots`) and brings the words in line. The iPhone pictures stay as they are while that app is on hold.
- **AdGuard Home's rate limit stays as AdGuard sets it (Nov 30):** on the night of the DNS trouble I told you to keep it at 0 and called the shared limit a bug. That overstated it: AdGuard's default (20 a second, shared by each /24) is the same in ordinary home setups, and turning it to 0 didn't change your problem. Yours is at 0 now; that's fine to keep, or put back to 20. The app changes nothing about it.
- **An address that doesn't answer is never offered (Nov 30):** AdGuard Home's page shows `10.0.0.16` to copy only while AdGuard Home answers there; otherwise it says to leave the devices on Automatic, so no one copies an address that takes the house offline.

- **Tidy up now is a secondary button (Nov 30):** your one-main-button rule makes **Organize N files** (or the tab's next step) the blue one; Tidy up now stays beside **Folders and when…**, grey, and works as before.
- **Alerts sit in the right of the `< >` bar (Nov 30):** they were 44 px down, over a screen's own buttons (**Back up now** couldn't be clicked for 7 seconds after a *wait for…* alert). The bar's right side is empty, so they go there.
- **Figures line up in columns app-wide (Nov 30), except headline figures:** a big standalone number (*21 of 22 running*) keeps its proportional digits, which also keep it whole on a 213 px phone.
- **AdGuard's upstreams change only from AdGuard's first-run default (Nov 30):** `homelab adguard setup` replaces a lone Quad9 (AdGuard's own default) with Cloudflare and Quad9 over TLS, in parallel, and leaves any upstream you chose alone; doctor only warns.
- **Logo.dev is asked by a company's website name only (Nov 30):** never an amount, an account or a note. Each logo it gives is kept on this computer like any other. Its key is a `TOKEN`, so Settings hides it and `homelab report` scrubs it.
- **A server away from any home opts in, never guessed (Dec 1):** `COMPANION_TAILNET_AWAY` is empty by default and the companion never decides on its own that a machine isn't in a home, so your Nov 26 rule (the web page answers only at home) holds everywhere it isn't set. Only `yes` or `true` turn it on; a paired phone can't. No Settings label yet: the key shows as itself.
- **The phone companion's addresses are listed by hand, never guessed (Nov 30):** `COMPANION_BIND_IP` takes the addresses written in it; the companion doesn't add Docker's address on its own when `LAN_BIND_IP` is 127.0.0.1, so no machine starts listening somewhere new after an update. On blooch it is `127.0.0.1,172.17.0.1`. Its Settings label is the key's own for now: the label needs `web/dist` rebuilt, which this server can't (no Node).

- **The app logos' export script is under `apple-client/` (Nov 29):** `apple-client/scripts/web-app-logos.py` makes the computer's 128 px copies from the iPhone app's own 180 px logos. Its one size changed (64 to 128); the iPhone app itself is untouched (frozen).

- **The notification button says *Open Home*, its link stays `homelab://status` (Nov 28):** the link is what the app and phones already open; only its words follow the rename.
- **TypeScript stays at 5.9.3 (Nov 28):** Dependabot's #981 also asked for TypeScript 7, the native compiler, which has no JavaScript API yet; the words check (`app/preview/words.mjs`) needs it. Preact 11 came in; TypeScript 7 waits. Nov 30: Dependabot asked again (#1007, which fails the words check); it is closed, and `.github/dependabot.yml` now skips TypeScript 7 until it has a JavaScript API.
- **A native app's uptime comes from the program on its port (Nov 28):** `lsof` finds it and `ps` says when it started. Where either can't say (Windows), the tile still says *Running*.

- **Immich's restore fix applied to every PostgreSQL dump load (Phase 2, H1):** the dump's `set_config('search_path', '', false)` line is rewritten as Immich's own restore instructions do. pg_dump names every object with its schema, so the other apps' loads are unchanged; without it, an Immich rollback would now fail loudly on its indexes.
- **A dump load fails on any psql error but two (Phase 2, H1):** "current user cannot be dropped" and "role … already exists", which every `pg_dumpall --clean` load prints. If a real load on the Mac prints another harmless one, the rollback stops with the app left stopped and today's data kept. Paste its output and it is added to the list.
- **A rollback that only partly put the data back leaves the app stopped (Phase 2, H2),** rather than starting it on a mix of both days. Starting it again is a click once someone has looked.
- **The nightly backup fails when the photos' drive is unplugged (Phase 2, H5),** but only for a job that has backed up before, so a homelab without photos is never flagged.
- **Duplicati is pinned to the version `:latest` was on Nov 28 (SRE audit M7):** `v2.4.1.1_stable_2026-11-25-ls320`, the same digest, so no Mac moves back a version. From now on a newer Duplicati is yours to choose (`DUPLICATI_VERSION` in `.env`, then `./homelab update duplicati` and Backups › Test a restore); the nightly update leaves it be.
- **An Ollama on another computer is refused by default (SRE audit M5):** a household that runs Ollama on a second computer at home sets `HOMELAB_OLLAMA_ELSEWHERE=yes` beside `OLLAMA_HOST`. Refusing was safer than warning: the log has household names and paths in it even with the passwords hidden.
- **The restore test's turn (SRE audit M4):** it skips a job when over 2 GB of that job's backup is kept online only in Proton Drive, and says to keep it on this computer, rather than pull down the photo library for a monthly test. Homelab Databases and Homelab Secrets are not in the rotation: tonight's dumps have nothing settled to compare, and the secrets are not restored into a folder for a test. Both are restored whole by the live check and the nightly CI rebuild.
- **The computer's own Settings keeps *Take the homelab off this machine*** behind its typed confirmation: "local host access and explicit confirmation". Only the phone's web page lost it.

## Parked with lane R (paused)

Not asked again until the redesign lane is unpaused.

- **From the redesign (Nov 23):** show your wife the *Finances on a partner's phone* picture (`docs/Redesign.md`, *On the iPhone*). Is that what she'd want?
- **From the redesign (Nov 23):** Setup off the phone's tab bar, with its unfinished steps shown on Status: OK?
- **From the redesign (Nov 23):** the phone's accounts as small cards to swipe, or as a list?

## Answered

- **The footer on every pull request (Nov 30):** "I don't want to have to edit every pull request." This session's GitHub access adds `_Generated by [Claude Code](https://claude.ai/code)_` to every description it writes, and *Repo hygiene* (report-only, `continue-on-error: true`) fails on it. **Your call: a pull request may merge when that is the only thing *Repo hygiene* found.** Before merging, the session reads the check's log and merges only if the one line it names is that exact footer in the description; any other attribution line (a co-author, a session link, *🤖 Generated with Claude Code*, or one in a title or commit) still stops the merge. **Later the same day, your call: "remove the hygiene check to reduce friction."** The step that read each pull request's title, description and commits is gone from `.github/workflows/repo-hygiene.yml`; the repository's own check (links, the docs' versions, no attribution line in the files) and the weekly tidy stay. Commits stay clean through `.githooks/commit-msg`.

- **The DNS relay on the Mac (asked Nov 30; answered Nov 30):** yes ("Yes, merge it"). It merges as #1009 once CI is green. It stays off until you run `./homelab adguard relay on`; `./homelab adguard relay off` undoes it. To try it: in the homelab folder, `./homelab adguard relay on`, then `./homelab adguard relay` (Ctrl-C stops it; the agent runs it by itself within 15 minutes). `./homelab adguard check` should end with *Their DNS, or your router's DNS setting: 10.0.0.16*, and on the PC `nslookup example.com 10.0.0.16` should answer. If macOS asks to let `homelab` find devices on your local network, click **Allow**; if the relay says it *couldn't take port 53*, paste that line back here.

- **Logos from the internet (asked Nov 29; answered Nov 29):** "I want everything in the app to be logo rich", as MoneyMatter does with its opt-in Logo.dev plug-in. Get the real logo stays, and an opt-in Logo.dev source joins it in the beautify handoff's PR 5 (off until you add a Logo.dev publishable key in Settings).

- **Library's icon (Nov 29):** the open book ("i like the open book"). Done.

The loops move a question here once they've read your answer.

- **Account C's scheduled task (Nov 23):** a session isn't allowed to make one, so you made *Homelab loop, account C* by hand (every 5 hours at 4 past, a custom cron). **Do the same for A and B** when they start, named exactly *Homelab loop, account A* (every 3 hours: `4 */3 * * *`) and *Homelab loop, account B* (every 5 hours: `4 */5 * * *`), each with its start line as the instructions: a session looks for that exact name.

- **Wiping the homelab from the web page (asked Nov 26; answered Nov 27):** hard no, stricter than option (c): the web page cannot take the homelab off the machine at all, and nothing reachable from a phone deletes data or backups. Removed in the reset's Phase 2 pull request.
- **Analytics' week (asked Nov 25; answered Nov 27):** (c) skip: no 30-day CPU and memory samples.
- **Moving the apps' data (asked Nov 25; answered Nov 27):** deferred: no move button for now.
