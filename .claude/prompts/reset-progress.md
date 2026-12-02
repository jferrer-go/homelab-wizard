# Reliability reset: progress

The one backlog during the stop-the-line reliability reset (`CLAUDE.md`, `lanes.md`). Updated after every phase and every pull request: what's done, what's risky, the exact files touched, and the next concrete step. Status words are `CLAUDE.md`'s: `MERGED`, `READY FOR MAC VERIFICATION`, `VERIFIED` (the owner's pasted output only).

## Phases

| Phase | What | State |
|---|---|---|
| 1 | Governance: `CLAUDE.md`, one Core Reliability lane, Owner Notice Test, two-stage Done, anti-shortcut rules, scope freeze | `MERGED` (#961, Nov 27) |
| 2 | SRE audit (`docs/SRE-Audit-2026-11.md`) and fixes for every Critical and High finding | `MERGED` (#963) |
| 3 | Known Issues' real-hardware gaps, one PR per flow: backups and blind restore; `launchd` jobs and start at boot; updates and rollback; app wiring against live Docker | `MERGED` (#965, #966, #968, #969); each `READY FOR MAC VERIFICATION` |
| 4 | Live Mac verification runner; Gold Tier catalog; disk-full runway warning | `MERGED` (#971) |
| 5 | The owner's handoff: *Run This On Your Mac Tonight* at the top of `owner.md` | This pull request |

## Pull requests

### PR 1: governance (Phase 1), #961, merged

- **Owner notice:** none on the Mac: this pull request changes only how the agents work. It is the one governance exception the reset asks for.
- **Files:** `CLAUDE.md` (new), `.claude/prompts/lanes.md`, `.claude/prompts/owner.md`, `.claude/prompts/reset-progress.md` (new), `.claude/prompts/{redesign,money,web,setup,quality}-loop.md` (**Paused: yes**), `docs/Known Issues.md` (status vocabulary), `.github/pull_request_template.md` (an **Owner notice** line).

### PR 2: SRE audit and its Critical and High fixes (Phase 2), #963, merged

- **Owner notice:** a phone's web page no longer offers *Take the homelab off this machine*. `homelab rollback` now stops, with the app left stopped, instead of reporting a half-restored database as fine. The nightly backup alerts when the backup drive or the photos' drive is unplugged.
- **Fixed:** C1 (the phone's web page wipe), H1 (dump loads checked), H2 (a partial put-back leaves the app stopped), H3 (only this update's dump is kept), H4 (`logs --explain` hides `.env` values), H5 and H6 (the nightly preflight).
- **Files:** `docs/SRE-Audit-2026-11.md` (new), `docs/Security.md`, `CHANGELOG.md`, `cmd/homelab/{serve_web_settings,serve_web,db,keep,rollback,main,jobs,notes}.go`, `internal/duplicati/homelab.go`; tests `cmd/homelab/{nowipe,rollback_safety}_test.go` (new), `cmd/homelab/{fakebin,explainlogs,serve_web}_test.go`, `internal/duplicati/preflight_test.go` (new); `web/src/screens/settings.ts`, `web/dist/app.js`, `app/preview/shoot.mjs` (one phone case added); `internal/media/media_test.go` (a data race in the test itself, `TestExecuteStopsOnBattery`, which `go test -race ./...` found).

### PR 3: backups and blind restore on the Mac (Phase 3, flow 1), #965, merged

- **Owner notice:** on a Mac whose Proton Drive keeps the backup online only, `homelab rebuild` and `homelab restore-test --auto` now download those files first and say *downloaded N file(s)*, instead of Duplicati failing or stalling on placeholders.
- **Fixed in CI:** the rebuild test expected `/` where Windows prints `\`.
- **Files:** `internal/backup/{hydrate,dataless_darwin,dataless_other}.go` (new) and their tests `internal/backup/{hydrate,hydrate_unix}_test.go`; `cmd/homelab/{rebuild,jobs}.go`, `cmd/homelab/hydrate_test.go` (new); `docs/Known Issues.md` (ISSUE-0003 and ISSUE-0016: READY FOR MAC VERIFICATION); `CHANGELOG.md`.

### PR 4: `launchd` jobs and start at boot (Phase 3, flow 2), #966, merged

- **Owner notice:** `homelab doctor` on the Mac now has *After a restart*, saying whether the homelab comes back by itself after a restart or a power cut. Under Docker Desktop the nightly agent finds its credential helper, so its pulls stop failing with *not found*.
- **Files:** `internal/bootcheck/` (new, with tests), `cmd/homelab/{bootcheck,bootcheck_test}.go` (new), `cmd/homelab/{doctor,agent,agent_test}.go`, `internal/host/{host.go,start_test.go,words_test.go}`, `internal/docker/{docker.go,client_test.go}`, `internal/core/core.go`, `coverage-floors.txt` (`internal/bootcheck 95`, added), `docs/Known Issues.md` (ISSUE-0005 and ISSUE-0007), `CHANGELOG.md`.

### PR 5: updates and rollback (Phase 3, flow 3), #968, merged

- **Owner notice:** when a nightly app update's new version can't start (a port taken, say), the app no longer sits stopped until you notice. It is back on the version it ran, with its data, and its updates are held. The app's update line was traced: it already lists what changed in plain sentences.
- **Files:** `cmd/homelab/{keep,apps}.go` (`backAfterFailedUp`), `cmd/homelab/{fakebin,rollback_safety}_test.go` (`FAKE_UP_FAILS`, `TestAnUpdateWhoseNewImageCannotStartGoesBack`), `docs/Known Issues.md` (ISSUE-0017), `CHANGELOG.md`.

### PR 6: app wiring against live Docker (Phase 3, flow 4), #969, merged

- **Owner notice:** when *Connect the apps* can't read an app's API key because the container saved it as another account, it now says so and gives the one `chown` that fixes it, instead of *open it once, then try again* forever.
- **Files:** `internal/wiring/{keptkey.go,keptkey_test.go}`, `docs/Known Issues.md` (ISSUE-0015), `CHANGELOG.md`.

### PR 7: the live check, Gold Tier, and the disk runway (Phase 4), #971, merged

- **Owner notice:** `./scripts/verify-mac-live.sh` (`homelab doctor --live`) prints a PASS/FAIL table of the real engine, backups and blind restores, the agent and the apps, in a throwaway workspace. `homelab apps --gold` lists the household's core apps. An alert comes two weeks before a disk fills.
- **Fixed in CI:** the live check's tests read the macOS runner's own LaunchAgents (now `liveOS`, with a test of the Mac's *not installed* row), and `TestRecord` checked 0600 on Windows, which has no permission bits.
- **Files:** `cmd/homelab/verifylive.go` (new) and `verifylive_test.go` (new); `cmd/homelab/{doctor,main,apps,jobs}.go`; `cmd/homelab/{fakebin,rollback_safety}_test.go`; `scripts/verify-mac-live.sh` (new); `Makefile` (bash -n on it); `internal/diskspace/{runway,runway_test}.go` (new); `internal/catalog/{tier,tier_test}.go` (new); `internal/api/api.go` (`tier`, added); `web/types/backend.d.ts` (regenerated); `docs/{Commands,Known Issues}.md`; `CHANGELOG.md`.

### PR 8: the owner's handoff (Phase 5), this pull request

- **Owner notice:** the top of `owner.md` says exactly what to run on the Mac tonight, what a working Mac prints, and which Known Issues each pasted output promotes to `VERIFIED`.
- **Files:** `.claude/prompts/owner.md`, `.claude/prompts/reset-progress.md`.

### PR 9: a home-only app is checked to be off the internet (from #975's findings), #977, merged

- **Owner notice:** if Vaultwarden, Paperless-ngx or any app you keep home only answers from the internet again (a tunnel hostname left in Cloudflare), the watchdog alerts, `homelab doctor` fails it, and `homelab domain status` warns, all without a Cloudflare token.
- **Files:** `internal/domain/{exposed,exposed_test}.go` (new), `cmd/homelab/{away,away_test,jobs,doctor,domain,main_test}.go`, `docs/{Known Issues,Security}.md` (ISSUE-0025), `CHANGELOG.md`.
- **Changed expectation:** `TestAwayWithoutTheTunnelIsKept` asserted the old claim *it isn't on the internet now*, which was the unverified line behind #975. The new wording is proven by `TestAwayOffWithoutTheTokenAsksTheInternet` against both answers.

### PR 10: Calibre-Web's false alarm, the tray test's race, rule 9's timeout (from #975), #979, merged

- **Owner notice:** `homelab doctor` no longer says Calibre-Web's default login still works when its library isn't set yet; it says to set *Location of Calibre database* instead.
- **Files:** `internal/claim/{claim,claim_test}.go`, `app/tray/menu_linux_test.go`, `CLAUDE.md` (rule 9: `-timeout 30m`), `CHANGELOG.md`.

### PR 11: the live check every night against real Docker, PostgreSQL 18 and Immich's image, #980, merged

- **Owner notice:** `./homelab doctor --live` now also puts a PostgreSQL 18 database back across an update's schema change with an app's session still open, and dumps and restores Immich's own database image, and the nightly CI runs the whole live check against real Docker, so a break shows up the next morning, not on the Mac.
- **Files:** `test/realdocker/live_test.go` (new), `.github/workflows/nightly.yml` (the `live` job), `cmd/homelab/{verifylive,verifylive_test,fakebin_test}.go`, `docs/{Known Issues,SRE-Audit-2026-11}.md`, `.claude/prompts/owner.md` (the expected rows).
- **Proven against real Docker 29.9.3 (Linux):** 8 passed, 0 failed; Immich's round needs `ghcr.io`, which CI reaches and this container does not.
- **Also fixed here:** the nightly `real-docker` job was red on main since Nov 27: Paperless-AI's newest image asks for a setup code when it already holds Paperless's token. The run now reads the code from its log and sends it (`x-setup-code`), and the app's note tells the household where it is.
- **And behind it:** the nightly's phone page script (`app/preview/real.mjs`) still waited for Status' rows right after pairing and for a Backups button in the strip, both gone since #914 and #921 (Status opens on its Overview; Backups is one of Status' pages, in its dropdown on a phone). It now goes as `app/preview/shoot.mjs`'s `toBackups` does; tried against a real companion here.

### PR 12: Duplicati refuses to back up an unplugged drive's empty folder (SRE audit H5, the rest of it), #985, merged

- **Owner notice:** if the photos' drive (or Jellyfin's, Calibre's, the synced Files') is unplugged when Duplicati's own 1 AM schedule runs, that job now stops with an error and an alert instead of recording every photo as deleted; with the drive back, the next run backs up as before.
- **Files:** `internal/duplicati/{guard,guard_test,guard_unix_test}.go` (new), `internal/duplicati/create.go` (`NewJob.Guard`), `cmd/homelab/duplicati.go` (`ensureGuards`, on setup and on the nightly's missing-jobs pass), `docs/SRE-Audit-2026-11.md` (H5), `CHANGELOG.md`.
- **Proven against the real `linuxserver/duplicati` server (Linux):** an empty source made no new version and left the guard's error as the job's last; with a photo, the next run made one. A job written back through the API keeps its real passphrase (the API returns it masked): its next backup opened with the real one and refused the mask.

### PR 13: putting data back reads the whole copy first; dumps reach the disk; a leftover /Volumes folder (SRE audit M1, M2, M8), #986, merged

- **Owner notice:** a rollback or a database upgrade's way back no longer empties an app's volume before its copy has read whole, so a copy cut short leaves the data as it was; a dump or archive the nightly backup made survives a power cut right after; and on the Mac an empty `/Volumes/<drive>` folder left behind no longer passes for the plugged-in drive.
- **Files:** `cmd/homelab/{move,db}.go` (`loadScript`, `loadVolume` for both), `cmd/homelab/{loadvolume_unix,db,verifylive}_test.go`, `internal/backup/{backup,backup_test}.go` (`syncClose`, `keep`), `internal/diskspace/{diskspace,diskspace_test}.go`, `docs/SRE-Audit-2026-11.md`, `CHANGELOG.md`.
- **Proven:** `loadScript` in BusyBox (`alpine:3`) against real Docker: an archive cut short left the volume as it was. M8's device check runs on the macOS CI job's real disk image (`TestExternalDriveForReal`).
### PR 14 (one pull request with 15 to 17): Duplicati pinned (SRE audit M7)

- **Owner notice:** `./homelab apps` and Automation list Duplicati under *By hand*: the nightly update no longer moves it to a new release whose API the backups haven't been proven with. `.env` gains `DUPLICATI_VERSION`.
- **Files:** `compose/system.yaml`, `.env.example`, `cmd/homelab/rebuild.go` (`duplicatiPinned`), `cmd/homelab/duplicatipin_test.go` (new), `test/realdocker/live_test.go` (pulls the catalog's image), `docs/Automation.md` and `services/system/Duplicati.md` (regenerated), `docs/{Known Issues,SRE-Audit-2026-11}.md`, `.claude/prompts/owner.md` (an assumption), `CHANGELOG.md`.
- **Proven:** the pinned tag is the digest `:latest` had on Nov 28 (`sha256:d22ddc91…`), so no install moves back. The live check passes on it against real Docker.

### PR 15 (with 14): Explain sends no log off the machine by surprise (SRE audit M5)

- **Owner notice:** with `OLLAMA_HOST` naming another computer, `homelab logs <app> --explain` and **Explain this** say so and send nothing, instead of *it stays here*; `HOMELAB_OLLAMA_ELSEWHERE=yes` allows it, and the CLI then names where the log goes.
- **Scope freeze:** `internal/explain` is frozen; the owner approved this one fix on Nov 28 (*Yes to everything*, M5).
- **Files:** `internal/explain/{here,here_test}.go` (new), `internal/explain/explain.go`, `cmd/homelab/notes.go`, `docs/{Environment,Security,SRE-Audit-2026-11}.md`, `.claude/prompts/owner.md` (an assumption), `CHANGELOG.md`.

### PR 16 (with 14): the live check's `--cloud` round

- **Owner notice:** `./homelab doctor --live --cloud` adds *Duplicati: a blind restore from the backup folder*: a backup written into the real Proton Drive folder, restored from its files alone, and its folder removed, so ISSUE-0003 is checked through the cloud drive itself.
- **Files:** `cmd/homelab/{verifylive,verifylive_test}.go` (`duplicatiRound`, `duplicatiCloudRoundTrip`, `removeCloud`; `TestVerifyLiveCloud`), `scripts/verify-mac-live.sh`, `docs/{Commands,Known Issues}.md`, `.claude/prompts/owner.md`, `CHANGELOG.md`.
- **Proven against real Docker (Linux):** 9 passed, 0 failed, with a stand-in cloud folder left holding only the household's own file.

### PR 17 (with 14): the restore test takes each backup job in turn (SRE audit M4)

- **Owner notice:** Backups › **Test a restore** (and `./homelab restore-test --auto`) now says *testing Homelab Photos: its restore was tested longest ago*, and the next test takes another job, instead of always Homelab AppData.
- **Files:** `cmd/homelab/jobs.go` (`restoreSource`, `pickRestoreJob`, `onlineOnly`, `restoreDownloadLimit`), `cmd/homelab/restorerotate_test.go` (new), `docs/{Commands,SRE-Audit-2026-11}.md`, `.claude/prompts/owner.md` (an assumption), `CHANGELOG.md`.
- **Open:** the nightly real-Docker run still restores Homelab AppData only, the one job its setup runs at once; another job's restore through the real server is for the Mac (`READY FOR MAC VERIFICATION` under ISSUE-0016).

### PR 18: AdGuard Home's DNS is watched, not only its page (the owner's outage, Nov 28)

- **Owner notice:** when AdGuard Home stops answering DNS while the internet works, the watchdog restarts it within about 4 minutes and alerts *restarted AdGuard Home (not answering DNS …)*; `./homelab watchdog` shows `adguard-home: not answering DNS` instead of a pass.
- **Files:** `internal/dnsprobe/{dnsprobe,dnsprobe_test}.go` (new), `cmd/homelab/{dnscheck,dnscheck_test}.go` (new), `cmd/homelab/jobs.go` (`appChecks`), `cmd/homelab/agent.go` (the minute's probe), `docs/Known Issues.md` (ISSUE-0026), `.claude/prompts/owner.md`, `CHANGELOG.md`.
- **Open:** `READY FOR MAC VERIFICATION` (ISSUE-0026). A restart helps a stuck AdGuard Home, not Docker's network itself broken; then the down alert stays until it answers, and the next restart waits 6 hours (`healEvery`). The probe adds about 1,500 lookups a day of `homelab-dns-check-….example.com` to AdGuard Home's query log.

### PR 19: Home, Library and Finances in one box; Setup a page of Settings; Home's breadcrumbs (the owner, Nov 28)

- **Owner notice:** the sidebar's strip is one box of three, Home, Library and Finances, each its icon with its name under it and the one you're on raised; Setup is the first page in Settings; the sidebar has no badges; every page of Home (Analytics, Subscriptions, Backups, each category, an app's page) opens with *Home › the page*; a day's square in the Apps and Backups cards says its words in a card under it.
- **The owner's decision (Nov 28):** after the reliability work, the Home section first, screen by screen, then Library, then Finances, each with its audit and a Mac test. This is Home's first pull request; the copy that still says *Status* elsewhere is next, in that pass.
- **Files:** `web/dist/{index.html,style.css,app.js}`, `web/src/{app.ts,screens/{status,settings,setup,backups}.ts,settings/Nav.tsx,status/{Analytics,Subscriptions,Tiles,CategoryPage}.tsx,page/AppPage.tsx,tidy/Tidy.tsx,palette/{Shortcuts.tsx,commands.ts}}`, `app/preview/shoot.mjs`, `docs/images/app-*.png`, `CHANGELOG.md`.

### PR 20: Home's first pass, finished, #990, merged (#989 and its follow-up folded in)

- **Owner notice:** the sidebar is one box of Home, Library and Finances; every screen, alert, notification button (*Open Home*) and command-line message says Home and Library where it said Status and Tidy Up; Jellyfin's tile says how long it's been up, as every other app's does.
- **Governance:** `CLAUDE.md` and `lanes.md` now run one session on one section at a time (Home first), and no session schedules others. Log: `.claude/prompts/sections/home.md`.
- **Files:** #989's and `claude/master-handoff-hygiene-7on3sb-home-words`' (above), plus `CLAUDE.md`, `.claude/prompts/{lanes,owner,reset-progress}.md`, `.claude/prompts/sections/home.md` (new), `internal/api/{native,status}.go`, `internal/api/nativesince_test.go` (new), `web/src/status/CategoryPage.tsx`, `app/preview/shoot.mjs`, the Status-to-Home words in `cmd/homelab/{apps,jobs,memory,pin}.go`, `internal/{notify/actions,wiring/{wiring,qbit,private},statusfolds/statusfolds,setup/setup}.go`, `tools/media/{media_common,tdarr_setup,video_engine}.py` and their tests.
- **Open:** a native app's start comes from `lsof` and `ps` on the Mac: `READY FOR MAC VERIFICATION` (Jellyfin's tile after a restart says *Up a minute*).

### PR 21: Preact 11 (Dependabot's #981, finished; TypeScript stays at 5.9), merged with PR 22 as #991

- **Owner notice:** nothing should look different. The app's screens run on Preact 11, the version Dependabot's #981 asked for, with every smoke case passing on it.
- **Fixed:** the three places Preact 11's stricter types refused. A text field that is a password when it's a secret is now two fields (`web/src/choose/Choose.tsx`, `web/src/settings/Form.tsx`), and a mouse event's type is `preact`'s own (`web/src/status/AppList.tsx`).
- **TypeScript stays at 5.9.3:** TypeScript 7 is the native compiler, and has no JavaScript API yet; `app/preview/words.mjs` reads the source with `ts.createSourceFile`, which it lacks (CI: *Cannot read properties of undefined (reading 'Latest')*). Dependabot will offer 7 again; it waits for that API or a rewrite of the words check.
- **Files:** `package.json`, `package-lock.json`, the three above, `web/dist/app.js`.
- **Open:** Preact 11 is a major version: the full light smoke suite passed on it here, and CI runs both themes.

### PR 22: Home's Overview on a bad day, and Analytics' Recent (Home audit F2 to F5, A1, A3), #991, merged

- **Owner notice:** with backups and checks stopped, Home says so across its top with *Start them* (not small words in This Mac's card), and the Backups card says none runs tonight; with OrbStack or Docker Desktop not running, Home names it and *Start* opens it; the squares in the Apps and Backups cards are one size, with what they span under them; *Fix it* says *Fix 2 apps* and names them on hover; This Mac's button says *Pause updates*.
- **From:** the owner's picture of Home (Nov 28), and the audit's Overview screen (`.claude/prompts/sections/home.md`, F2 to F5).
- **Analytics:** *Recent* shows once an app has a line to draw, not a column of nothing before; an app using no memory has no sliver of a bar.
- **Files:** `web/src/status/{Tiles,Analytics}.tsx`, `web/src/parts/Notes.tsx`, `web/src/screens/status.ts`, `web/src/setup/Health.tsx` (StartAgent's label), `web/dist/{app.js,style.css}`, `app/preview/shoot.mjs` (six cases added, one changed for the runtime's name), `CHANGELOG.md`, `.claude/prompts/sections/home.md`.

### PR 23: Backups adds up, and Home's look pass (Home audit B1, B2, F6, F7, P1, S1), #992, merged

- **Owner notice:** on Backups, every app's last week of dots shows whole (two were cut off at the card's edge), and under *11 of 12 copied* it says *2 wait for the Hobbies drive*, so it and *Skipped 3* add up.
- **The look pass (the owner, Nov 28: "yeah just do them. make the call"):** *Reading the apps…* before a first reading; *Your apps* heads the list with *Show every app*; an app's page's *Stop for a while* and *Open on a phone* as icons; Subscriptions' pills explained on hover. A2 (Analytics' cards before three readings) not done: they fill within half a minute.
- **Files:** `web/dist/{style.css,index.html,app.js}`, `web/src/backups/Backups.tsx`, `web/src/screens/status.ts`, `web/src/page/AppPage.tsx`, `web/src/status/Subscriptions.tsx`, `app/preview/shoot.mjs` (five cases added), `CHANGELOG.md`, `.claude/prompts/sections/home.md`.

### PR 24: Library's icon is an open book (the owner, Nov 29), #994, merged

- **Owner notice:** the sidebar's Library, and Library's page in Settings, show an open book where they had Tidy Up's three lines.
- **Files:** `web/dist/index.html`, `web/src/settings/Nav.tsx`, `web/dist/app.js`, `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`, `.claude/prompts/sections/home.md`. The iPhone app (frozen) keeps its own icon.

### PR 25: Library's first pass (Library audit L1 to L5), #995, merged

- **Owner notice:** Library has no red *Mealie: Stopped* line across its top; a library whose folder is gone from a plugged-in drive says *its folder isn't there* with **Choose another…** (not *its drive isn't plugged in*); a quiet day's *Nothing yet today* sits below *Needs your OK*; a missing library's tab is its notice, without empty cards under it; the screens no longer say *Tidy Up*.
- **Governance:** Library is the current section (`lanes.md`); its log, with its Vision, is `.claude/prompts/sections/library.md`. Home's Mac check stays owed (the owner can't test on hardware now).
- **Files:** `web/src/tidy/Tidy.tsx`, `web/src/status/healthLine.ts`, `web/src/choose/Started.tsx`, `web/dist/{style.css,app.js}`, `app/preview/shoot.mjs` (four cases added, three changed with the evidence), `CHANGELOG.md`, `.claude/prompts/{lanes,owner,reset-progress}.md`, `.claude/prompts/sections/library.md` (new).

### PR 26: Library says Library everywhere, and Needs a look has the top (Library audit L4, L7, L8), #996, merged

- **Owner notice:** messages that sent you to *Settings › Tidy Up* (a page called Library since #990) say *Settings › Library*; `homelab media`, Connect apps, the update guard and Library's own errors say Library where they said Tidy Up.
- **Kept:** Tdarr's libraries are still named *Tidy Up · Movies* and *Tidy Up · TV* (they exist on the owner's Tdarr; a new name would make new ones), with the messages that name them; the MusicBrainz user agent; the `.env` section header.
- **Files:** `cmd/homelab/{wire,apps,media,media_install,media_arr_rest,media_tdarr}.go`, `internal/{wiring/owner,media/lock,media/run,media/media,duplicati/gaps}.go`, `app/tidy.go`, `tools/media/{inbox,media_common,scrubber,trash_restore}.py`, and the tests that quote them.

### PR 27: Books has one main button with its review open (Library audit L10); Library audited

- **Owner notice:** on Library's Books tab with the review open, *Apply to N books…* is the one purple button (*Look…*, which opened that review, is quiet); `owner.md` gains *Check Library On Your Mac*.
- **Files:** `web/src/tidy/Tidy.tsx`, `web/dist/app.js`, `app/preview/shoot.mjs` (one case), `.claude/prompts/{owner,reset-progress}.md`, `.claude/prompts/sections/library.md`.

### PR 28: AdGuard DNS: the address the devices use is watched (beautify handoff, PR 1), #1000, merged

- **Owner notice:** when the Mac's home-network address moves away from the one the household's devices ask for DNS, Home says *Your Mac's network address changed from X to Y, so devices using AdGuard lost DNS* across its top, with the fix for good, and so does an alert; `./homelab adguard check` prints the Mac's addresses, AdGuard Home's port 53 and DNS settings, and a live lookup at each address.
- **Found:** the watchdog asked AdGuard Home at 127.0.0.1 when it is published on every address (the default), so the check passed however the router renumbered the Mac; `followHome` then moved the `*.domain` rewrite and alerted *the apps' names moved*, which read as all well. The homelab never writes `AdGuardHome.yaml` itself beyond the first-run wizard and the rewrite (through AdGuard Home's API); nothing kept a copy for when an image update migrates it.
- **Files:** `internal/dnsguard/{dnsguard,dnsguard_test}.go` (new), `cmd/homelab/{dnsguard,dnsguard_test}.go` (new), `cmd/homelab/{adguard,jobs,home,domain,main}.go`, `cmd/homelab/{dnscheck_test,home_test}.go` (this machine's address is a fake in the tests; the watchdog's AdGuard test now expects the home address asked too), `web/src/status/Tiles.tsx`, `web/src/screens/status.ts`, `web/dist/app.js`, `app/preview/shoot.mjs` (one case), `coverage-floors.txt` (`internal/dnsguard 90`, added), `docs/{Commands,Known Issues}.md` (ISSUE-0027), `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress,beautify-progress}.md`.

### Docs: what is proven, and the iPhone app on hold (the owner, Nov 29; alongside the beautify handoff)

- **Owner notice:** the README now says macOS is supported and Windows, Linux and SteamOS are experimental, and the iPhone and iPad app is marked on hold there, in its own README, and in `CLAUDE.md`'s scope freeze.
- **Files:** `CLAUDE.md`, `README.md`, `apple-client/README.md`, `docs/{Getting Started,Maintainer Guide,Parity,Roadmap}.md`, `CHANGELOG.md`, `.claude/prompts/owner.md`, this file. No code, and none of the beautify handoff's files.
- **Carried:** in its own pull request with main merged in (Nov 30), as #1001's branch was behind.
- **Next:** the desktop pictures and the words *Status* and *Tidy Up* in the docs, now that the handoff's PR 5 is merged (`owner.md`, *Assumptions*). Two superseded branches to delete by hand (`owner.md`, *Waiting on you*).

### PR 29: Finances' audit (beautify handoff, PR 2), #1002, merged

- **Owner notice:** Finances' sidebar shows *Everyday Checking*, *High-Yield Savings* and *Credit cards* whole (on two lines) where it cut them to *Chase …* and *Credit ca…*; Transactions' filters sit in two even rows at every window width.
- **Governance:** Finances is the current section (`lanes.md`), its scope freeze lifted; its log, with its Vision and findings F1 to F8, is `.claude/prompts/sections/finances.md`.
- **Files:** `web/dist/style.css`, `web/src/finances/{Transactions,Worth,Account,Collection}.tsx`, `web/src/finances/widgets/{Trend,Flow,Investments}.tsx`, `web/dist/app.js`, `app/preview/shoot.mjs` (five cases added), `CHANGELOG.md`, `.claude/prompts/{lanes,owner,reset-progress,beautify-progress}.md`, `.claude/prompts/sections/finances.md` (new).


### PR 30: Subscriptions adds up (beautify handoff, PR 3), #1003, merged

- **Owner notice:** Home › Subscriptions leads with the year saved and its month (a twelfth of it, where it said *$1,544 a year · $163 a month*); your own media's cards say *Not in total*, with **Count your own media** to put them in; *Where it comes from* adds up to the headline and a click on a share shows those apps; *Replaced now* has kind filters; *Could save* has **See all N apps →**.
- **Checked on main, already done by #998:** Home's Fix N apps pills, This Mac's labelled bars, the category lines, the nights before backups were set up, and the Add your own app freeze (each has its preview check). Pause updates still in the card on 0.49.2 (the owner): PR 5.
- **Files:** `web/src/status/{Subscriptions.tsx,subsMath.ts}` (new module), `app/preview/subs.mjs` (new, in `make frontend-check`), `Makefile`, `web/dist/{style.css,app.js}`, `app/preview/shoot.mjs` (three cases added, one widened), `CHANGELOG.md`, `.claude/prompts/{owner,beautify-progress}.md`.

### PR 31: Every logo sharp and local (beautify handoff, PR 4), #1004, merged

- **Owner notice:** the apps' logos are twice as sharp (128 px, from the iPhone app's 180 px originals, where 64 px copies blurred on a Retina screen); ⌘K shows each app's logo beside its commands; brand tiles share one finish with an edge that holds on a dark card; Citibank, Schwab, Marcus by Goldman Sachs, Apple Wallet and Apple Cash find their logos.
- **Found:** all 337 brands and all 71 shown apps already had a local mark (157 brands as letters in their colours; simple-icons, CC0; dashboard-icons, Apache 2.0); nothing draws a logo from the network by itself. Finances' Get the real logo, a click that asks the company's own site, is asked about in `owner.md`.
- **Also:** *Open risks*' heading, which PR 29's entry replaced by mistake, is back, and PR 30's entry, which missed it for that reason, is here.
- **Files:** `web/dist/applogos/*.png` (73, regenerated), `apple-client/scripts/web-app-logos.py` (128 px), `apple-client/README.md`, `web/src/parts/BrandIcon.tsx` (new), `web/src/palette/{Palette.tsx,commands.ts}`, `web/src/finances/Mark.tsx`, `web/dist/{style.css,app.js}`, `app/preview/logos.mjs` (new, in `make frontend-check`), `app/preview/shoot.mjs` (one case), `Makefile`, `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress,beautify-progress}.md`.

### PR 32: The look pass (beautify handoff, PR 5)

- **Owner notice:** one `< >` bar at the same place on every screen with full Back and Forward; Library's job card in four calm states, scoped to its library's tab; drag files onto Library and **Organize N files**; AdGuard Home gets two upstreams in parallel, and doctor warns on one; Logo.dev, opt-in, for Finances' logos; Pause updates out of This machine's card; an app's Address agrees with Reach it away from home; Analytics' charts stay in their cards.
- **Guardrails:** `CLAUDE.md`'s *UI Definition of Done*; `assertCleanLayout` on Home, Subscriptions, Library (Overview, five tabs, four job states, staging), Finances and Settings, light and dark, 1280×800 and 1024×720.
- **Found on the way:** an alert covered a screen's own buttons (it now sits in the bar's empty right); tabular digits pushed a headline figure off a 213 px phone (headlines keep their own).
- **Files:** `app/{tidydrop.go,tidydrop_test.go}` (new), `app/{app.go,main.go,tidy.go,financelogo.go,bindings_test.go}`, `tools/media/{inbox.py,tests/test_media.py}`, `cmd/homelab/{media.go,adguard.go,dnsguard.go,dnsguard_test.go,doctor.go,serve_web_finances.go}`, `internal/{dnsguard,domain/dns.go,sitelogo}`, `internal/settings/settings_test.go`, `web/src/{tidy/Tidy.tsx,tidy/jobWords.ts,screens/tidy.ts,parts/Crumbs.tsx,app.ts,status/Tiles.tsx,page/AppPage.tsx}`, `web/dist/{index.html,style.css,app.js}`, `web/types/backend.d.ts`, `app/preview/{shoot.mjs,mock.js,jobwords.mjs}`, `Makefile`, `.env.example`, `CLAUDE.md`, `CHANGELOG.md`, `docs/{Tidy Up.md,Known Issues.md}`, `.claude/prompts/{owner,reset-progress,beautify-progress}.md`.

### PR 33: the phone companion listens where `COMPANION_BIND_IP` says (the owner, Nov 30, setting up blooch)

- **Owner notice:** on a server that keeps `LAN_BIND_IP=127.0.0.1` (blooch, a machine on the internet), `COMPANION_BIND_IP=127.0.0.1,172.17.0.1` makes `https://homelab.<tailnet>.ts.net:8099` open the companion, where it timed out (before the ufw rule) and then said 502.
- **Found:** Tailscale Serve, in a container, proxies to `host.docker.internal:8099` (Docker's `172.17.0.1`), but `homelab serve` listened on `LAN_BIND_IP` alone. The companion trusts callers by their source address (`companion.Local`), not by where it listens, so a second address trusts no one new; ufw lets only `172.16.0.0/12` reach 8099.
- **Files:** `cmd/homelab/serve.go` (`companionBinds`, a listener per address, `phoneConnects`), `cmd/homelab/companionbind_test.go` (new), `.env.example`, `docs/Environment.md`, `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`.
- **Open:** run here on Linux only (no `make`, `node`, gosec or govulncheck on blooch): `make coverage`, `make security` and the front end are CI's. Locally `TestEachReleasesFolderUpgrades` and `validate` fail on clean main too, from blooch's own `stacks/custom` apps; CI's checkout has none.
### PR 34: Your devices' DNS, and Home speaks up when the house can't reach AdGuard (the owner, Nov 30)

- **Owner notice:** AdGuard Home's page shows the address to give the phones and computers, large with Copy, whether it answers right now, and how to set it on each device; Home says when nothing on the home network reaches AdGuard Home, where it said nothing on Nov 30.
- **Found:** with no address recorded (AdGuard never answered at the Mac's home address), `dnsguard.Problem` compared nothing, so the house's outage was silent (ISSUE-0029). The cause on the owner's Mac (OrbStack's published port unreachable from the network, while a plain listener is reachable) is open.
- **Files:** `internal/dnsguard/{dnsguard.go,dnsguard_test.go}`, `internal/core/{core.go,core_test.go}`, `cmd/homelab/{dnsguard.go,dnscheck.go,dnsguard_test.go}`, `internal/host/words_test.go`, `app/app.go`, `web/types/backend.d.ts`, `web/src/{page/AppPage.tsx,screens/apppage.ts}`, `web/dist/{style.css,app.js}`, `app/preview/{shoot.mjs,mock.js,words.mjs}`, `services/network/AdGuard Home.md`, `docs/Known Issues.md`, `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`.
- **Next:** the DNS relay on the Mac (waits for the owner's yes, `lanes.md` rule 6).

### PR 35: The DNS relay on the Mac (ISSUE-0029; the owner's yes, Nov 30, `lanes.md` rule 6), #1009

- **Owner notice:** `./homelab adguard relay on` has the homelab answer DNS on the Mac's own address and pass each lookup to AdGuard Home on `127.0.0.1`, so a device pointed at `192.168.1.10` gets answers again where OrbStack's port can't be reached from the house.
- **Built:** `internal/dnsrelay` (UDP and TCP, bytes passed as they are, only private, tailnet and local callers, 256 at once, 5 s per answer, 30 s idle TCP, follows the address every 30 s), `homelab adguard relay [on | off]`, the agent's `dnsrelay` part, `ADGUARD_DNS_RELAY` (default `false`), Home's words naming it, `adguard check`'s line.
- **Files:** `internal/dnsrelay/{dnsrelay.go,dnsrelay_test.go}` (new), `cmd/homelab/{dnsrelay.go,dnsrelay_test.go}` (new), `cmd/homelab/{adguard.go,agent.go,dnsguard.go}`, `internal/dnsguard/{dnsguard.go,dnsguard_test.go}`, `.env.example`, `web/src/screens/settings.ts` (its name in Settings), `web/dist/app.js`, `app/preview/shoot.mjs` (Settings' save case clicks the first switch on the page shown, not one on a hidden page), `coverage-floors.txt` (`internal/dnsrelay 88`, added), `docs/{Commands,Environment,Known Issues}.md`, `services/network/AdGuard Home.md`, `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`.
- **Open:** on macOS, taking port 53 without an administrator and the Local Network prompt for the homelab binary are for the Mac to show.

### PR 36: The DNS relay is a switch (the owner, Dec 1, from the mockups)

- **Owner notice:** AdGuard Home's page › *Your devices' DNS* › **Answer the house from this Mac** turns the relay on or off without Terminal, with *Turning on…*, the address once the house reaches it, or why port 53 was refused with **Try again**; Home's DNS warning has the same button.
- **Changed:** the relay process waits while switched off and reads its switch every 2 s (it ended, and the agent looked again in 15 min); it keeps its state in `data/dns-relay.json` (`dnsrelay.Status`); `dnsguard.Devices` gains `relayOn`, `relayProblem`; the app's `Homelab` binding gains `dns-relay-on|off` (computer only, the install lock).
- **Files:** `internal/dnsrelay/{dnsrelay.go,dnsrelay_test.go}`, `cmd/homelab/{dnsrelay.go,dnsrelay_test.go}`, `internal/dnsguard/dnsguard.go`, `internal/core/{core.go,core_test.go}`, `app/{app.go,app_test.go}`, `web/types/backend.d.ts`, `web/src/{page/AppPage.tsx,screens/apppage.ts,screens/status.ts,status/Tiles.tsx}`, `web/dist/{style.css,app.js}`, `app/preview/{shoot.mjs,mock.js}`, `services/network/AdGuard Home.md`, `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`.
- **Next:** the setup walkthrough from the mockups (PR 37).

### PR 37: Set up your devices, step by step (the owner's mockup, Dec 1), #1014

- **Owner notice:** once the house reaches AdGuard Home, *Your devices' DNS* › **Set up your devices…** walks four steps in the card, and **Check a device** shows a phone's address when its first lookup reaches the relay.
- **Changed:** the relay notes the last device it answered (not loopback, not the machine itself) in `data/dns-relay.json` (`lastFrom`, `lastAt`), on a new device or every 3 s at most; `dnsguard.Devices` gains `lastDevice`, `lastDeviceAt`; the page reads it again every 3 s on step 4 only, and passes a lookup from the last 2 minutes before the step opened.
- **Files:** `internal/dnsrelay/{dnsrelay.go,dnsrelay_test.go}`, `cmd/homelab/{dnsrelay.go,dnsrelay_test.go}`, `internal/dnsguard/dnsguard.go`, `internal/core/{core.go,core_test.go}`, `web/types/backend.d.ts`, `web/src/{page/AppPage.tsx,screens/apppage.ts}`, `web/dist/{style.css,app.js}`, `app/preview/shoot.mjs`, `services/network/AdGuard Home.md`, `docs/Environment.md`, `.github/dependabot.yml` (TypeScript 7 skipped; #1007 closed), `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`.
- **Next:** the owner's Mac run of the DNS card (`owner.md`, *Your House's DNS*).


### PR 38: Outside stacks (Javi's #1010, carried; the owner's yes, Nov 30)

- **Owner notice:** a Compose stack run beside the homelab and listed in `data/outside.json` is checked by every watchdog run (its containers, mounts, self-run jobs and addresses) and alerted about by name, never restarted; `./homelab outside` runs the same checks now.
- **Javi's:** `internal/outside` (new), `cmd/homelab/outside.go` (new), the watchdog's call, `homelab outside`, `catalog.Outside` and `detect.Analyze` leaving those projects' containers alone, with tests.
- **Added in the carry:** results scrubbed with `phoneLog` (`.env`'s secrets and password or token shapes) before an alert, `TestOutsideChecksHideSecrets` (failed on Javi's version: three secrets in the output); `docs/Monitoring.md` (*Stacks run outside the homelab*, which the command now points at in place of a missing `docs/Outside stacks.md`), `docs/Commands.md`, `coverage-floors.txt` (`internal/outside 94`; measured 96.6%), `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`.
- **Also (the owner, Nov 30: "remove the hygiene check to reduce friction"):** `.github/workflows/repo-hygiene.yml` no longer reads a pull request's title, description or commits (the session's footer failed every one), and no longer runs on an edited description; its repository check and weekly tidy stay. `CONTRIBUTING.md`, `owner.md` (*Answered*) say so.
- **Next:** back to the section's log (Finances), or the docs' pictures (`owner.md`, *Assumptions*).

### PR 39: your apps' names over Tailscale, at home and away (the owner, Dec 1: "Build out everything")

- **Owner notice:** with a domain, `homelab adguard names tailnet` points the apps' names at the Mac's own Tailscale address, so `https://passwords.example.com` opens on mobile data, and the watchdog no longer moves the names back to the home address when the router renumbers the Mac.
- **Found on the Mac first (Dec 1, the owner's output):** the homelab's Tailscale container reached the iPhone only through the Miami relay, at home too; the Mac's own Tailscale app reached it directly. The home network reaches OrbStack's port 443 (only 53 is blocked, ISSUE-0029); the relay can't take port 53 on macOS. Set up by hand that evening, it worked at home and on mobile data (ISSUE-0030).
- **Changed:** `internal/tailnet/host.go` (the machine's own Tailscale: `HostCLI`, `ParsePrefs`, `NamesKey`), `cmd/homelab/hosttailnet.go` (`hostTailnet`, `homelab adguard names`, `warnHostDNS`), `cmd/homelab/home.go` (followHome: AdGuard follows the Tailscale address when the names are there, Cloudflare the home one), `cmd/homelab/domain.go` (domain setup and its plan), `cmd/homelab/dnsguard.go` (`tailnetDNS`: the Mac's own address first when AdGuard listens on every address), `internal/dnsguard/dnsguard.go` (`Look.TailnetAlso`: devices on either address have DNS), `internal/domain/home.go` (`Home.Tailnet`), `cmd/homelab/doctor.go`, `cmd/homelab/adguard.go`.
- **Tests:** `internal/tailnet/host_test.go`, `cmd/homelab/hosttailnet_test.go` (followHome on the tailnet, `adguard names` both ways and its refusals, the address preferred, domain setup's plan), `internal/dnsguard/dnsguard_test.go` (three cases); every command test answers *no Tailscale on this machine* unless it says otherwise (`dnscheck_test.go`).
- **Docs:** `.env.example` and `docs/Environment.md` (`NAMES_ON_TAILNET`, which a phone can't change), `services/network/{Tailscale,AdGuard Home}.md`, `docs/Commands.md`, `docs/Known Issues.md` (ISSUE-0029 narrowed; ISSUE-0030), `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`.
- **Next:** the owner's Mac check (`owner.md`, *Check Tailscale On Your Mac*); then fewer words and **×** on yellow warnings (the owner, Dec 1).

### PR 39, second part: fewer words, and × on yellow warnings (the owner, Dec 1: "Apple-esque. Way less words"; "a small x next to the yellow indicators")

- **Owner notice:** each yellow pill on Home has an **×** that hides it until something new goes wrong; an app's page says **New settings** with **Apply**, and **Restart** applies them too, so the warning no longer survives a restart (the owner's AdGuard Home screenshot).
- **Then (the owner, Dec 1: "the yellow should be interactable and then serve as a call to action"):** the yellow is the button. **Apply (3)** on a row and the Apps card's **Apply new settings · 3 apps** restart exactly the apps they name (`fixGroup` in `web/src/screens/status.ts`, through `groupAct`); an app's page's yellow pill is **Apply new settings**. The blue **Fix N apps** stays: it also mends what never shows yellow (a missing homelab app, CrowdSec, a full disk). Restart compares only its own project's settings (`changedIn`). The × spacing evened out (the owner: "a bit off").
- **Changed:** `web/src/status/dismissed.ts` (new: closed warnings kept by app and reason, in this window's storage), `web/src/status/{Tiles,CategoryPanel}.tsx`, `web/src/screens/status.ts`, `web/src/page/AppPage.tsx`, `web/src/icons.ts` (Feather's x), `web/dist/{app.js,style.css}`, `cmd/homelab/apps.go` (`startApps`: restart makes again an app whose settings changed).
- **Tests:** `cmd/homelab/heal_test.go` (`TestRestartAppliesChangedSettings`); `app/preview/shoot.mjs`: the × test and the Apply test (new), two layout cases (new), and the checks that expected the removed words now say the new ones and that the old ones are gone.
- **Next:** Part 3: the tunnel off, UPnP, the relay's future (`owner.md`, *Parked*).

### PR 40: the owner's details out of the public repository (the owner, Dec 1: "remove the secrets from the repo … fine to have the code be public")

- **Owner notice:** the repository on GitHub no longer shows your domain, your Mac's home and Tailscale addresses, your internet provider or your first name in its current files.
- **Found:** no secret in any of the 1,013 commits (a scan for GitHub, Tailscale, AWS, Slack and API tokens, private keys and tunnel tokens matched only the tests' made-up values). Personal details were in the notes and docs: the domain, `10.0.0.x` home addresses and `100.x` Tailscale ones, the provider, the owner's first name, a car and two subscriptions; and a contributor's full name.
- **Changed:** the domain becomes `example.com` (`example.org` and `our-family-homelab.com` where a preview check types one); home and Tailscale addresses in prose and code comments become `192.168.1.x` and `100.64.0.x`; the provider becomes "the router"; the first name, car and subscriptions become generic; Javi is Javi. Test data keeps its generic private addresses; the demo's bank and brand names stay (they are the demo's, throughout its data and tests).
- **Not changed:** git history keeps older versions; the owner chose a public repository knowing it (Dec 1).



### The web page on a server that isn't in a home, `COMPANION_TAILNET_AWAY` (Javi, Dec 1)

- **Owner notice:** on a server in a datacenter, `COMPANION_TAILNET_AWAY=yes` makes the companion's web page open on a phone or computer on the tailnet, where every device got *this device is away from the home network*.
- **Found:** `tailnet.AtHome` calls a device at home when Tailscale reaches it straight at a private address. A datacenter machine reaches every device over the internet or a relay, so none is ever at home and the web page answers nobody over the tailnet.
- **Changed:** `cmd/homelab/serve_home.go` (`tailnetAway`, read from `.env` on each request, before Tailscale is asked), `cmd/homelab/serve.go` (`phoneConnects`), `.env.example`, `docs/Environment.md`, `services/system/Phone companion.md` (*Troubleshooting*), `CHANGELOG.md`, `.claude/prompts/{owner,reset-progress}.md`. Empty by default: no machine changes until someone sets it.
- **Tests:** `cmd/homelab/tailnetaway_test.go` (new: the values taken; the companion as `homelab serve` builds it, empty, yes, no, without a restart; a public address still refused; a call still needs a pairing), `cmd/homelab/serve_test.go` (a phone's SaveSettings refuses it).
- **Next:** a Settings label for the key (needs `web/dist` rebuilt).
### Outside stacks on Home, read only (Javi, Dec 1)

- **Owner notice:** with a stack in `data/outside.json`, Home's Overview shows it below the apps, on the computer and the companion's web page: each container's state and uptime, and its mounts, jobs and addresses as the watchdog last found them. Before, only an alert said anything, and only when something failed.
- **Found:** the watchdog checked outside stacks (`internal/outside`), but no screen showed them; their containers were counted as *other containers on this machine*.
- **Changed:** `internal/outside/view.go` (new: `Views`, and `judge`, now shared with the watchdog's container check in `check.go`), `internal/api/{api,status}.go` (`Status.Outside`, add-only; outside containers left out of `Unmatched`), `web/src/status/Outside.tsx` (new), `web/src/screens/status.ts`, `web/dist/{index.html,style.css,app.js}`, `web/types/backend.d.ts` (regenerated), `docs/Monitoring.md`, `CHANGELOG.md`. A member's phone doesn't get it (`onlyTheirs` keeps only the fields it lists).
- **Tests:** `internal/outside/view_test.go` (new: every state, order, a gone service, other projects left out, and the view and the watchdog agreeing on each container), `internal/api/status_test.go` (`TestStatusOutside`), `cmd/homelab/member_test.go` (a member's phone gets none); `app/preview/shoot.mjs`: four checks (all well, trouble, no stacks, stays on Overview) and a layout case at 1280×800 and 1024×720, light and dark.
- **Next:** nothing planned.

## Open risks

- **Two timing tests fail under `-race` in the agent's cloud container, on `main` too (Dec 1, PR 39):** `TestAChangeWaitsForAnotherProcesssTurn` (a preview within 5 s: 7.3 s) and `TestUpWaitsForTheDriveBeforeItsTurn` (up within 20 s of the drive: 21.5 s). Without `-race` both pass. Their limits are not loosened (rule 1). `cmd/homelab` under `-race` also takes over 30 minutes here as one run; it passed split by test name into parts of under 30 minutes each.

- **Each Phase 2 fix is `MERGED` at most:** it is proven against a fake `docker` and fake `psql`. A real Immich or Paperless rollback across a schema change (H1) and a real unplugged drive (H5) are for the Mac run in Phase 4.
- **Duplicati's own schedule:** a large job's `run-script-before-required` guard (PR 12) stops a run on an empty folder; it is proven against the real server on Linux, `READY FOR MAC VERIFICATION` with a real unplugged drive.
- **M1 to M8** in the audit are recorded, not fixed.
- **Duplicati still runs its own schedule:** the preflight alerts, but cannot stop the 1 AM Photos job from backing up an empty folder. The follow-up is a `run-script-before-required` guard on large jobs, which needs the real image (Phase 3, backups).
- **M1 to M8:** M1, M2, M4 (the file jobs), M5, M7 and M8 are fixed after the audit (Nov 28); M3 and M6 stay as the audit records them (by design, and documented as N18).
- **`make coverage` here** reads `internal/ports` at 82.7% (floor 83%). That package is unchanged, and this container runs as root, so its not-root branch goes unrun here. CI, which is not root, measures it. The floor is not lowered.
- **PR 32 on real hardware:** Analytics' overflow showed only in Safari's engine, and Wails' file drop needs Finder; both are `READY FOR MAC VERIFICATION` (`owner.md`, *Check The Look Pass On Your Mac*).
- `lanes.md` rule 6 still applies to phone-facing changes. PR 2 only removes powers, as the owner decided on Nov 27.

## Next concrete step

The owner's beautify handoff (`.claude/prompts/beautify-progress.md`) is complete: five pull requests, #1000, #1002, #1003, #1004 and PR 5. Work stops until the owner has run *What's Ready To See On Your Mac* (`owner.md`) or names the next thing.

Nov 30: the owner's house lost DNS (ISSUE-0029). PR 34 makes it said and the address easy to find; the DNS relay on the Mac waits for the owner's yes.

Earlier: Library is audited. Next section, by `CLAUDE.md`'s order: **Finances** (its scope freeze lifts as it becomes current). The owner's Mac checks for Home and Library are owed in `owner.md`, not blocking (Nov 29).
