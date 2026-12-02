---
version: 0.17.0
---

# Storage

## Repository layout

```text
~/Homelab/
├── compose.yaml                 the catalog: categories, presets, native apps
├── compose/<category>.yaml      homelab_<category>: the single-container apps, one project each
├── stacks/
│   ├── cloudflare/compose.yaml  homelab_cloudflare
│   ├── immich/compose.yaml      homelab_immich
│   ├── paperless/compose.yaml   homelab_paperless
│   ├── budget-tracker/compose.yaml  homelab_budget_tracker (MoneyMatter)
│   ├── karakeep/, romm/, ghostfolio/, docmost/, dawarich/, beszel/,
│   │   firefly-iii/, frigate/, linkwarden/, nextcloud/, tandoor/   one project each
│   └── custom/compose.yaml      your own apps (homelab custom add; not in git)
├── dockerfiles/npm-crowdsec/    the custom proxy image
├── config/crowdsec/             CrowdSec log acquisition
├── cmd/, internal/              the CLI's Go source
├── homelab                      runs the CLI, building it when the source changed
├── docs/, services/             this knowledge base
│
├── .env                         settings and secrets (not in git)
├── bin/                         the built CLI (not in git)
├── data/appdata/<service>/      core service data (not in git; APPDATA_ROOT can put it elsewhere)
├── data/                        the homelab's own records (below; not in git)
├── appdata/<stack>/             stack data, e.g. Paperless documents (not in git)
├── recovery-staging/            dumps, archives, .env copy, restores (not in git)
├── backups/                     default Duplicati destination until set to Proton Drive (not in git)
├── recovery-kit.html            homelab recovery-kit: the printable page (no secrets)
├── export-<date>/               homelab export: the data in open formats
└── scripts/logs/                the jobs' logs and state files (not in git)
```

## The homelab's own records

| File | Written by | Holds |
|---|---|---|
| `data/backup-nights.json` | the nightly backup | Each of the last fourteen nights, each app's result: copied, failed, stopped, outside the homelab, or no database yet; Backups shows them |
| `data/storage.json` | the nightly backup | Photos per person (Immich, read from its database) and the size of each app folder in `data/appdata` and `appdata`, largest first; where the disk's room goes (photos, what Immich makes of them, the folders in `.env`, the stacks in `data/outside.json` but never their mounts, Docker's own) and 60 nights of those sizes; Status shows them |
| `data/updates.json` | the watchdog, `homelab rollback` | The image each app ran before its update, kept a week (`homelab-rollback/<app>:previous`); its data from just before is in `recovery-staging/before-update` |
| `data/people.json`, `data/people/<name>.html` | `homelab person` | The household, and each person's welcome page |
| `data/sso/<app>.env` | `homelab sso setup` | An app's Pocket ID sign-in settings |
| `data/phones.json` | `homelab phone` | Paired phones, with what each may do (make changes, see or change Finances) |
| `data/members/<username>/data/` | a household member's phone | Her own Finances, apart from the household's: `finance.json`, `finance-ledger.json` and `finance-receipts/` while plain; once she keeps them private ([Private Finances](<Private Finances.md>)), only `finance.sealed` (one locked file the computer can't open, 0600) and her receipts locked as `finance-receipts/<hash>.sealed`. In the nightly backup of the homelab's records |
| `data/finance-card-prices.json` | Finances › Collection's **Update prices** | Each card's price on each day it was read (TCGplayer's, from TCGdex), a year and a month at most, by the card's id: its page's chart. A card removed takes its prices with it |
| `data/finance-cards/` | Finances › Collection (a card's form, on the computer or a phone allowed to change Finances) | Each card's picture, by its content's name: a photo of your own made small on the device it was picked on. One no card uses goes a day after the plan is next saved |
| `data/phone-sent/` | Send to my phone (an app's row menu, ⌘K) | A page sent to one paired phone, a small file each, until the phone companion passes it on (within a second) and removes it; one left over two minutes is dropped. Safe to delete |
| `data/finance.json` | Finances (the app, and phones allowed to change them) | The household's money plan: who gets paid, the accounts with each balance typed in kept by its day (for net worth over time), the payments that repeat, the currency and bank holidays |
| `data/homelab-rebuild.json` | `homelab rebuild` | Which backup folder a rebuild restored from, while it runs, so running it again carries on; `homelab-rebuild-done.json` once it is done |
| `data/icons/<app>` | the app's page | The app's own icon (its home screen icon or favicon, asked of the app on this machine once a week; empty when it has none) |
| `data/setup.json` | Setup | Steps marked done by hand |
| `data/alerts-off.json` | `homelab notify off\|on <app>` (an app's page › **Tell me if it stops**, or a phone) | The apps the watchdog still checks and shows on Status but does not alert about. It used to be `ALERTS_OFF` in `.env`: the first install or `homelab notify` after an upgrade moves it here and takes the key out |
| `data/home-only.json` | `homelab away off\|on <app>` (an app's page › **Reach it away from home**, or a phone); a new install of a public app adds it | The public apps kept off the internet: Set up the domain leaves them out of the tunnel and Cloudflare's DNS, and `homelab away off` removes the tunnel rule and DNS record the homelab made for one. Never a `.env` key |
| `data/alerts-snoozed.json` | `homelab notify snooze <check> 1h\|1d\|off`, or Status › Watchdog › **Snooze…** beside a failing check | Each snoozed check and when it wakes: the watchdog still checks it but does not alert about it until then, and alerts then if it still fails. Safe to delete (every check alerts again) |
| `data/media-health.json` | Tidy Up's pass | Which of the media apps' health problems were seen, since when, and which were said (arr item 4). Safe to delete: each problem still there is said once more |
| `data/pinned.json` | `homelab pin\|unpin <app>` (a row's right-click › **Pin to the top**, or a phone) | The apps at the top of Status and of the menu bar's Open an app, in the order pinned. It used to be `APPS_PINNED` in `.env`: the first install or `homelab pin` after an upgrade moves it here and takes the key out |
| `data/savings-history.json` | the nightly backup | The yearly savings over time |
| `data/usage-history.json` | the agent, every 5 minutes | What the apps took from the processor and memory, in all and each app's own, and when the nightly jobs started, for the last 31 days (1 to 2 MB); Analytics draws its Day, Week and Month from it |
| `data/upgrade/` | `homelab upgrade` | Where the folder was before the last upgrade (`previous.json`; for a folder the app made, a copy of its files), for `upgrade --back` |
| `data/homelab-move.json` | `homelab move in` | Where the bundle came from and what ran there, until the move is done |
| `data/appdata/tailscale/serve.json` | `homelab tailnet setup` | Home mode: the app addresses Tailscale Serve answers |
| `scripts/logs/watchdog-state.json` | the watchdog | Its last run, failing checks, and per-check pass and run counts and outages for each of the last 14 days (`days`, `outages`) |
| `scripts/logs/restore-test.json` | `homelab restore-test` | The last 24 restore tests |
| `scripts/logs/digest.json` | the nightly backup | When the weekly summary was last sent |
| `scripts/logs/<part>.log`, `<part>.1.log` | the background agent | Each part's output (the watchdog, the backup, startup, …); at 5 MB the older half moves to `<part>.1.log`, replacing the one before |
| `scripts/logs/crash-<date>.log` | the app, the menu bar item, the background agent | What a part was doing when it stopped unexpectedly, a file a day; kept 90 days |
| `scripts/logs/media/<kind>-<action>-<time>.jsonl`, `background.log` | Tidy Up | Each job's events, a file a job (kept 30 days); the jobs run in the background write `background.log`, which at 5 MB moves its older half to `background.1.log` |
| `data/media-trash.jsonl` | Tidy Up's jobs | What each run put in the Trash, for **Undo**. A line stays while Tidy Up still offers Undo for its run (Recent activity, or an action's last run), and at least 30 days |

The nightly backup copies the `.json` files here, `data/people`, and `data/sso` into `recovery-staging/secrets/data`, which the Homelab Secrets job takes off-site with `.env`; the rest of `data/` is in `data/appdata` (the AppData job) or rebuilt by itself.

Keep the repository at `~/Homelab`. Inside `~/Desktop`, `~/Documents`, `~/Downloads`, or a cloud-synced folder, macOS privacy controls and file syncing interfere with containers (`./homelab doctor` warns).

## recovery-staging

| Folder | Written by | Read by |
|---|---|---|
| `databases/<service>/` | `homelab backup` (gzipped `pg_dumpall`, newest 7) | Homelab Databases job (`/staging/databases`) |
| `volumes/<volume>/` | `homelab backup` (tar.gz, newest 7) | Homelab Databases job (`/staging/volumes`) |
| `secrets/homelab.env` | `homelab backup` (copy of `.env`, mode 0600) | Homelab Secrets job (`/staging/secrets`) |
| `secrets/data/` | `homelab backup` (the homelab's own records from `data/`, mode 0600) | Homelab Secrets job (`/staging/secrets`) |
| `restore/`, `restore-test/` | Duplicati restores | You, and `homelab restore-test` |
| `before-update/<app>/<time>/` | `homelab update`, just before an app moves to a newer image: a tar.gz of each folder in the homelab folder and named volume it writes to (up to `UPDATE_COPY_LIMIT` each), its databases' dumps, and `copy.json` saying what is in it. The newest per app, for a week | `homelab rollback` |
| `rolled-back/<app>/<time>/` | `homelab rollback`: the app's data as it was when its copy was put back, and its databases' dumps. Never deleted by the homelab | You |

## Named volumes

Databases and caches use named volumes inside the container runtime (OrbStack's VM on a Mac): faster than bind mounts on macOS, and safe from Finder and Spotlight. Their contents reach backups only through `homelab backup`.

`homelab validate` checks that every named volume is a database's (its service marked `dump`), listed under `archive`, or listed under `rebuilds` (the app makes it again by itself), so none is left out of the backup without anyone saying so.

| Volume | Holds | Backed up |
|---|---|---|
| `homelab_immich_immich-pgdata` | Immich database | Daily dump |
| `homelab_immich_immich-model-cache` | Machine-learning models | No (downloaded again) |
| `homelab_paperless_paperless-pgdata` | Paperless database | Daily dump |
| `homelab_paperless_paperless-redisdata` | Paperless task queue | No |
| `homelab_budget_tracker_moneymatter-db` | MoneyMatter database | Daily dump |
| `homelab_budget_tracker_moneymatter-attachments` | MoneyMatter attachments | Daily archive |
| `homelab_budget_tracker_moneymatter-redis`, `-rates` | Cache, exchange rates | No (rebuilt) |
| `homelab_karakeep_karakeep-meilisearch` | Karakeep's search index | No (rebuilds itself) |
| `homelab_linkwarden_linkwarden-meilisearch` | Linkwarden's search index | No (rebuilds itself) |
| `homelab_firefly_iii_firefly-iii-upload` | Firefly III's uploaded attachments | Daily archive |
| `homelab_tandoor_tandoor-static` | Tandoor's built static files | No (rebuilt at start) |
| `homelab_<stack>_<app>-pgdata` (RomM, Ghostfolio, Docmost, Dawarich, Firefly III, Linkwarden, Nextcloud, Tandoor) | Each optional stack's database | Daily dump |
| `homelab_romm_romm-redis`, `homelab_dawarich_dawarich-public` | Cache, generated files | No |
| `homelab_core_npm-logs` | Proxy logs, shared with CrowdSec (kept its `homelab_core` name after the category split) | No |
| `homelab_core_adguard-work` | AdGuard query log and statistics | No |

Never run `docker volume prune` or `docker system prune --volumes`.

## Media drive

`/Volumes/Media`, an external drive.

| Folder | Used by |
|---|---|
| `music` | Navidrome (read-only, same path inside the container), Lidarr, beets |
| `audiobooks`, `podcasts` | Audiobookshelf |
| `Books` | Calibre-Web (the Calibre library), Kavita, LazyLibrarian |
| `comics` | Komga, Kavita (read-only) |
| `movies`, `tv` | Jellyfin, Radarr, Sonarr, Bazarr |
| `photos` | Immich (`IMMICH_UPLOAD_LOCATION`) |
| `downloads` | qBittorrent and the *arr apps; beets imports music from it |

The startup job waits up to 15 minutes for the drive. Photos and the Calibre library are backed up by their own Duplicati jobs; other media is not (see [Backups](<Backups.md>)).

## Duplicati paths

Jobs always use container paths. The full mapping is in [Backups](<Backups.md>).

## Native app data

| App | Folder | Backed up |
|---|---|---|
| Jellyfin | `JELLYFIN_DATA_DIR` (default `~/.local/share/jellyfin`) | Homelab Jellyfin job |
