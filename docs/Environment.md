---
version: 0.17.0
---

# Environment

Every setting lives in `~/Homelab/.env`, read by every Compose project. `.env.example` in the repository is the template.

## How .env is managed

- `./homelab up` (or `install`) creates `.env` from `.env.example` with mode 0600. It sets `PUID`, `PGID`, and `TZ` from this machine, and replaces every `__REPLACE_ME__` with a generated secret.
- Later runs add keys that are new in `.env.example` and never change values you already have.
- Copy each generated secret into Vaultwarden as `homelab - <service> <credential>`.
- `.env` is never committed (`.gitignore`), never printed by the CLI, and never pasted into notes or chats. `./homelab backup` copies it into `recovery-staging/secrets` for the encrypted Homelab Secrets job.
- Never add `COMPOSE_PROJECT_NAME` or `COMPOSE_PROFILES`: they would override each stack's own project name and the optional profile.

## This machine

| Variable | Default | Purpose |
|---|---|---|
| `TZ` | this machine's timezone | Timezone for every container |
| `PUID`, `PGID` | your user and group (501, 20 on a Mac) | File ownership for linuxserver.io images and Paperless |
| `BIND_IP` | `127.0.0.1` | Where app ports listen. Keep it: other devices go through the proxy |
| `LAN_BIND_IP` | `0.0.0.0` | Where the proxy (80/443) and DNS (53) listen; follows the machine's address |
| `ADGUARD_DNS_BIND_IP` | empty | Where AdGuard Home's DNS (53) listens when not `LAN_BIND_IP`. On Linux, where systemd-resolved holds `127.0.0.53:53` (Ubuntu, Fedora), a new `.env` sets it to this machine's address, since a `0.0.0.0` bind would collide; `homelab doctor` warns when the address has changed |
| `ADGUARD_DNS_RELAY` | `false` | `true`: the homelab answers DNS on this machine's home-network address itself (UDP and TCP, port 53) and passes each lookup to AdGuard Home on `127.0.0.1`, for a container engine that doesn't let the house reach AdGuard Home's own port (ISSUE-0029). It answers only home-network, tailnet and local addresses, reads no names, keeps only the last device's address and time (for the setup's **Check a device**), and follows a new address from the router within 30 seconds. Switch it with `homelab adguard relay on` or `off`, which also moves `ADGUARD_DNS_BIND_IP` to `127.0.0.1` and back; the agent runs it. A paired phone can't change it |
| `NAMES_ON_TAILNET` | `false` | With a domain, `true` points AdGuard Home's `*.domain` rewrite at this machine's own Tailscale address (the Tailscale app on the Mac, not the homelab's Tailscale container), so the apps' names open the same at home and away on devices with Tailscale whose DNS is AdGuard Home's; the Cloudflare home record stays on the home-network address, for devices without Tailscale. The watchdog then moves the rewrite when the Tailscale address changes, not the home one, and leaves it as it is while Tailscale is off. Switch it with `homelab adguard names tailnet` or `home`. A paired phone can't change it |
| `DOCKER_SOCKET` | empty | Docker's socket for the apps that talk to Docker (the socket proxy, Beszel's agent); empty is `/var/run/docker.sock`. With Docker run as you (SteamOS, `homelab runtime install`), a new `.env` sets your own, `/run/user/<id>/docker.sock`, and `PUID`/`PGID` to 0: a container's root is your account then, so what the apps write is yours |
| `DOCKER_API` | `auto` | How the homelab reads the containers, their events, what they use, and the engine's info, and runs commands in them (the database copies, CrowdSec's): `auto` talks to the engine's API over its socket, or Docker Desktop's named pipe on Windows (found as the docker CLI finds it: `DOCKER_HOST`, the current context, OrbStack, Docker Desktop, a rootless engine, `/var/run/docker.sock`, `\\.\pipe\docker_engine`), and uses the docker command whenever that fails, resting the API 10 minutes; `off` uses the docker command only. Starting, stopping, and updating apps is `docker compose` either way. `homelab doctor` says which is in use, and the last fallback |
| `HOST_GATEWAY` | empty | How containers reach this machine's own apps (Jellyfin, the phone companion, Ollama) as `host.docker.internal`; empty is Docker's `host-gateway`. With Docker run as you, a new `.env` sets this machine's address, since `host-gateway` is then Docker's own namespace, not this machine; `homelab doctor` warns when the address has changed |
| `KEEP_AWAKE` | `true` | The awake job keeps this machine from sleeping while plugged in (the screen still sleeps). `false`: it sleeps as set. The menu bar item's (tray icon's) **Keep this Mac/PC/computer awake while plugged in** sets it, ticked while it is on; the awake job follows a change within a minute, and Setup says which it is |
| `BATTERY_SAVER` | `true` | On a laptop running on battery, the watchdog pauses the heavy background apps (`internal/battery` lists them), and the awake job starts them again within a minute of being plugged in (the watchdog too, every 15 minutes). One that will not start stays paused for the next try without holding back the rest. Tdarr in the middle of a video finishes it first, taking no new one, and pauses within a minute of being done; its workers come back on power. `false` keeps them running |
| `PHONE_COMPANION` | `true` | The serve job runs the phone companion on port 8099 (home network and tailnet only; phones pair with `homelab phone pair`). `false`: off |
| `COMPANION_BIND_IP` | empty | Where the phone companion listens, comma separated, when not `LAN_BIND_IP`. A server that keeps `LAN_BIND_IP=127.0.0.1` (a machine on the internet, not at home) lists Docker's address for it beside it, `127.0.0.1,172.17.0.1`, so the tailnet's proxy, a container, reaches the companion through `host.docker.internal` while the internet still can't. Keep `127.0.0.1` in the list: Home looks for the companion there. A paired phone can't change it |
| `COMPANION_TAILNET_AWAY` | empty | The companion's web page and the iPhone app answer a tailnet device only while Tailscale says it's on the home network (connected straight from a home address), so a stolen phone away from home gets nothing. `yes` (or `true`): tailnet devices get in at home or away, for a server that isn't in a home: a machine in a datacenter has no home network, so without it every device is away and nothing answers. Each device still needs its pairing, and `homelab phone remove` still cuts one off. Read on each request, no restart. A paired phone can't change it |
| `HOME_VERDICT` | empty | `yes`: the companion's web page opens Home with one headline (what is down, what needs a look, or *All good*) and a Status list of the checks behind it. Empty: on in this fork; `no`: off |
| `HOMELAB_BASELINE` | empty | `small`: `up` starts only updates, backups, and alerts, and you pick the rest (folders the desktop app makes). Empty or `full`: every app without a profile |

## Storage

| Variable | Default | Purpose |
|---|---|---|
| `MEDIA_ROOT` | `/Volumes/Media` | The media drive: music, tv, movies, Books, comics, audiobooks, podcasts |
| `DOWNLOADS_ROOT` | `/Volumes/Media/downloads` | Download folder shared by qBittorrent and the *arr apps |
| `IMMICH_UPLOAD_LOCATION` | `/Volumes/Media/photos` | Immich's photo library |
| `BACKUP_DESTINATION` | `./backups` | Duplicati's destination: a *Homelab Backups* folder in a cloud drive's synced folder or on an external drive, which Setup › **Backups leave this machine** offers ([Backups](<Backups.md>)) |
| `JELLYFIN_DATA_DIR` | `~/.local/share/jellyfin` | Native Jellyfin's data folder, backed up by Duplicati |
| `SYNC_ROOT` | `./data/sync` | Syncthing's shared folders (the Homelab Files job backs them up) |
| `APPDATA_ROOT` | unset (`./data/appdata`) | Where the apps' data lives (their settings and files), e.g. on a bigger or faster drive. Every compose file mounts it. Set it before installing, or move the folder there first: changing it doesn't move anything, and the apps start on what they find. Move out refuses while it's outside the homelab folder. Not in Settings yet: written in `.env` by hand |
| `KOPIA_REPOSITORY` | `./backups-kopia` | Where Kopia (optional, the second backup beside Duplicati) keeps its repository: best another drive, never Duplicati's folder. Setup's *A second copy with Kopia* step, or `homelab kopia repository <folder>`, sets it ([Kopia](<../services/system/Kopia.md>)) |
| `NAVIDROME_MUSIC_PATH` | empty | Where Navidrome sees the music folder in its container. Empty: the same path as on this machine, so playlists with full paths keep working; Windows sets `/music` |
| `KIWIX_ZIM_ROOT`, `NEXTCLOUD_DATA`, `FRIGATE_RECORDINGS` | not in the template | Optional folders for Kiwix's libraries, Nextcloud's files, and Frigate's recordings, when they should not be in their default places (`MEDIA_ROOT/kiwix`, `appdata/nextcloud/data`, `MEDIA_ROOT/frigate`). Add the line to `.env` yourself |

## Domain, Tailscale, and Cloudflare

Every new homelab starts in Home mode: `HOMELAB_DOMAIN` is empty, and a domain is optional.

| Variable | Default | Purpose |
|---|---|---|
| `HOMELAB_DOMAIN` | empty | Empty: Home mode, every app at `https://<TAILSCALE_HOST>:<port>` ([Tailscale](<../services/network/Tailscale.md#home-mode-no-domain>)). A domain such as `example.com` gives every app `https://<subdomain>.<domain>` through the proxy instead. An existing `.env` keeps its domain |
| `AUTO_DOMAIN` | `true` | With a domain, each new app gets its proxy host (and tunnel hostname, if public) as soon as it is installed, once Set up the domain has run. `false`: only when you run Set up the domain |
| `TAILSCALE_AUTHKEY` | empty | Optional secret. A reusable auth key signs Tailscale in without the browser; without one, `homelab tailnet login` opens Tailscale's sign-in page |
| `TAILSCALE_ROUTES` | this machine's network (`192.168.1.0/24` in the template) | The home network Tailscale makes reachable (approve the route in Tailscale's admin) |
| `TAILSCALE_EXTRA_ARGS` | empty | Extra flags for `tailscale up`: `--login-server=https://headscale.example.com` signs in to a tailnet on your own [Headscale](https://headscale.net) server instead of Tailscale's. The nightly test uses it for a fake tailnet |
| `TAILSCALE_HOST` | empty | Home mode only: this machine's tailnet name, written by `homelab tailnet setup` |
| `TAILNET_ADMIN_APPS` | `true` | Home mode: `false` keeps the admin apps (the proxy, AdGuard Home, Duplicati, Dozzle) off the tailnet, so only this machine opens them; the household's apps stay on it |
| `POCKET_ID_API_KEY` | generated | Pocket ID's static API key (`STATIC_API_KEY`), which `homelab sso setup` uses to make the apps' sign-in clients. A secret |
| `JELLYFIN_API_KEY` | empty | A Jellyfin API key (Dashboard › API Keys). With it, `homelab person` makes each person's Jellyfin account, gives them a new password, and turns the account off when they are removed. A secret; Settings › **Test** checks it |
| `NAVIDROME_ADMIN_USER`, `NAVIDROME_ADMIN_PASSWORD` | empty | A Navidrome administrator's login, best one of its own (*homelab*), for the same in Navidrome. Navidrome has no API keys. The homelab never changes this login's own password |
| `SSO_HOST` | empty | Pocket ID's name (`id.<domain>`), written by `homelab sso setup`; the apps that sign in with it map it to this machine, so they reach it through the proxy |
| `VAULTWARDEN_URL`, `PAPERLESS_URL`, `KARAKEEP_URL`, `MONEYMATTER_URL`, `POCKET_ID_URL`, `NTFY_URL`, `NAVIDROME_URL`, and the other `*_URL` settings | empty | The address an app is opened at, for the apps that need to know it (sign-in, links). Empty: `https://<subdomain>.<domain>`. Home mode writes the tailnet address, and Set up the domain clears it again (x-homelab `url`) |
| `CLOUDFLARE_API_TOKEN` | empty | Secret. For the wildcard certificate and the tunnel's public hostnames. Permissions: Zone:Read, DNS:Edit, Cloudflare Tunnel:Edit |
| `TUNNEL_TOKEN` | empty | Secret. The tunnel's token; cloudflared stays off until it is set |
| `COMPANION_PROXY_KEY` | empty | Made by Set up the domain: the phone companion's proxy host sends it, so the companion knows a phone reached it over https and not over the Wi-Fi ([Security](<Security.md>), N25). A secret |
| `COMPANION_ACCESS_TEAM`, `COMPANION_ACCESS_AUD`, `COMPANION_ACCESS_CLIENT_ID`, `COMPANION_ACCESS_CLIENT_SECRET`, `COMPANION_AWAY_HOST` | empty | The iPhone app away from home through the tunnel ([ADR-0023](<Decisions.md#adr-0023-the-iphone-app-away-from-home-the-companion-through-the-tunnel-behind-access-and-sealed-end-to-end>)), made by Setup's **Reach Finances away from home** (`homelab phone away`): the Cloudflare Access team and application, the household's service token (its secret given to a phone only when it pairs at home), and the companion's name through the tunnel. Empty: the companion answers only at home and on the tailnet |

## Nginx Proxy Manager and CrowdSec

| Variable | Default | Purpose |
|---|---|---|
| `NPM_VERSION` | `2.16.0` | Upstream version the custom image is built from |
| `NPM_HTTP_PORT`, `NPM_HTTPS_PORT` | 80, 443 | Proxy ports on the LAN |
| `NPM_ADMIN_PORT` | 8181 | Proxy admin UI on this machine |
| `NPM_API_EMAIL` | `homelab@<domain>` | The automation account, created on first start; also the Let's Encrypt account email |
| `NPM_API_PASSWORD` | generated | Secret. Keep 2FA off for this account; use a separate personal admin with 2FA |
| `CROWDSEC_BOUNCER_KEY` | generated | Secret. Shared by CrowdSec (registers the bouncer) and the proxy (uses it) |
| `CROWDSEC_ENROLL_KEY` | empty | Optional. Enrolls the engine in the CrowdSec console |

## AdGuard Home

| Variable | Default | Purpose |
|---|---|---|
| `ADGUARD_PORT` | 3003 | Admin UI after setup |
| `ADGUARD_SETUP_PORT` | 3002 | First-run wizard |
| `ADGUARD_USER`, `ADGUARD_PASSWORD` | `admin`, empty | AdGuard's login: `homelab adguard setup` makes it in the first-run wizard, or put in the one you made there. The CLI uses it to add the `*.domain` rewrite. The password is a secret |

## Notifications and updates

| Variable | Default | Purpose |
|---|---|---|
| `NTFY_PORT` | 9293 | ntfy on this machine |
| `NTFY_PUBLISH_TOKEN`, `NTFY_PUBLISH_AUTH` | empty | Secrets, filled in by `homelab notify setup`: the publishers' access token, and the same as an `?auth=` parameter for publishers that only take a URL |
| `NTFY_READ_TOKEN` | empty | Secret, made by `notify setup`: read-only access for the app's list of recent alerts |
| `DESKTOP_ALERTS` | `true` | Alerts also show on this machine's screen (Notification Center on a Mac). `false`: the phone only |
| `QUIET_HOURS` | `22-7` | The night: alerts between these hours (22:00 to 07:00) reach the phone at ntfy's low priority, without a sound, unless serious (the vault unreachable, backups failing for two days). `13-15` for other hours; `off` sounds every alert |
| `HELPER_EMAIL` | empty | Who helps you with the homelab: **Email it to my helper** writes to them with the diagnostics report |
| `HEARTBEAT_URL` | empty | An external heartbeat (such as a healthchecks.io ping URL, period and grace 15 minutes). The watchdog pings it every run and pings `/fail` when something is down |
| `WATCHTOWER_SCHEDULE` | `0 0 4 * * *` | When the background agent runs the nightly updates (a cron with seconds): 4:00 AM daily, after the 03:30 backup. Named for Watchtower, which ran them before |
| `SOCKET_PROXY_VERSION` | `v0.5.0` | `docker-socket-proxy`'s version, chosen by hand: it controls Docker for Homarr and Dozzle, so it never updates itself nightly ([Security](<Security.md>), M6) |
| `BESZEL_AGENT_VERSION` | `0.21.1` | The Beszel agent's version, chosen by hand: it holds Docker's socket, so it never updates itself nightly ([Security](<Security.md>), N18) |
| `FRIGATE_VERSION`, `KOPIA_VERSION`, `NEXTCLOUD_VERSION` | `0.18.2`, `0.23.1`, `35` | Kept until you choose a newer one: read the release notes, change the setting, then `./homelab update <app>`. For Nextcloud this is the major version (the nightly updates bring its fixes); move it one major at a time |
| `UPDATE_CHANNEL` | `testing` | What `homelab upgrade` and the app's update get: `testing` (every build of `main`, numbered `v0.9.4-beta` and on) or `stable` (only a new minor or major version, `vX.Y.0`). Before the first such version, stable has nothing to move to. Either way a git checkout moves only to a release whose build provenance checks out |
| `UPDATES_PAUSED` | not in the template | Written by `homelab updates pause` (removed by `resume`): the agent runs no nightly update until it is resumed |
| `UPDATE_COPY_LIMIT` | `2GB` | The largest folder or volume `homelab update` copies before an app's update, for its rollback (`500MB`, `10GB`; `0` copies any size). A larger one is left out and named in the update's output; databases are dumped whatever their size |
| `AUTO_ROLLBACK` | `true` | The watchdog rolls back an app that stays unhealthy, keeps restarting, or does not answer 20 minutes to 6 hours after its update, and holds its updates; with its data from before the update only if it was never well after it. `false`: it only alerts |
| `AUTO_HEAL` | `true` | The watchdog restarts an app that is unhealthy or not answering on two checks in a row, and makes one whose container is gone again (once in 6 hours at most); it stops an app Docker restarted 3 times in an hour, with its last log lines in the alert. `false`: it only alerts |
| `OLLAMA_MODEL` | empty | The Ollama model that explains logs (**Explain this** under an app's log, `homelab logs <app> --explain`), such as `llama3.2`. Empty: the first of Llama, Qwen, Gemma, Mistral, or Phi that Ollama has. Ollama's own `OLLAMA_HOST` says where it runs (this machine by default). A log goes to an Ollama on another machine only with `HOMELAB_OLLAMA_ELSEWHERE=yes` set beside it, in the same shell; otherwise Explain says so and sends nothing |
| `<APP>_DIGEST` (`PAPERLESS_DIGEST`, `VAULTWARDEN_DIGEST`, …) | not in the template | The version each app the nightly update moves forward runs: its image and that image's digest (`ghcr.io/paperless-ngx/paperless-ngx:latest@sha256:…`). Written by `homelab update`, a rollback, and the watchdog when what runs changes; `homelab up`, `install`, a move, and a rebuild start that version again, so a restore or a new machine opens the data with the version that wrote it. A version you choose by hand (`IMMICH_VERSION`) wins: a kept line for another image is left alone until the app runs the new one. Delete a line to let that app start on its newest version |
| `UPDATES_HELD` | empty | Apps left out of nightly updates (after a rollback, or `homelab updates hold`). Written by the CLI; `homelab updates release <app>` takes one off |

## Tidy Up

[Tidy Up](<Tidy Up.md>) sorts, tags, and shrinks the libraries on the media drive (`MEDIA_ROOT`). Settings (its **Tidy Up** section) changes them.

| Variable | Default | Purpose |
|---|---|---|
| `TIDY_UP` | `true` | `false` turns its background work off (the inbox, Tdarr's finished work, and the nightly sweep); the screen still works |
| `TIDY_INBOX`, `TIDY_INBOX_FOLDERS` | `true`, empty | File what finishes downloading in Downloads and `DOWNLOADS_ROOT` into the libraries; other folders to watch instead, separated by `;` |
| `TIDY_INBOX_WHEN` | `arrive` | When the inbox files: `arrive` (checked every minute), `daily` (once a day, after 03:00), or `manual` (only on **Tidy up now**) |
| `TIDY_SCRUB` | `true` | Every night at 03:00, leftovers whose film, song, or book is gone (posters, `.nfo` and subtitle files, empty folders) go to the Trash |
| `TIDY_TDARR_REST`, `TIDY_ARR_REST` | `true` | Tdarr, and the download apps (Sonarr, Radarr, Lidarr, Prowlarr, Bazarr, FlareSolverr, qBittorrent, Gluetun), rest stopped while they have nothing to do, freeing their memory; `false` keeps them running |
| `TIDY_KEEP_LANGUAGES` | `eng` | The audio and subtitle languages films and episodes keep (ISO 639-2: `eng`, `jpn`); Tdarr removes the rest when it shrinks them |
| `TIDY_VIDEO_CODEC` | `hevc` | What Tdarr shrinks video to: `hevc` (plays everywhere) or `av1` (smaller, newer players) |
| `TIDY_SHRINK_LOSSLESS` | `true` | New lossless music (FLAC, WAV) is stored as 256k AAC, about a fifth of the size; `false` keeps it lossless |
| `TIDY_LYRICS` | `embed` | Lyrics inside each song file (`embed`) or in a `.lrc` file beside it (`lrc`) |
| `TIDY_MUSIC_ENGINE` | empty | Where beets runs: `local` (this computer, fastest) or `container`; empty picks `local` when Python can make its own environment here |
| `PLEX_URL`, `PLEX_TOKEN`, `PLEX_PATH_MAP` | empty | A Plex server to tell about each new or changed file, its token, and how its folders map to this computer's (`/Volumes/Media=/data`) |
| `AUDIOBOOKSHELF_API_KEY` | empty | Audiobookshelf's API token (Settings › Users › your user), so Tidy Up tells it about new files |
| `TDARR_API_KEY` | generated | Tidy Up's key to Tdarr, which Tdarr takes as its own when it starts. A secret |
| `TDARR_USER`, `TDARR_PASSWORD` | empty | An older Tdarr's sign-in: made by Tidy Up (user `homelab`) when Tdarr had none; one you made first goes here |

## App ports

Each app's port on this machine is a variable named `<APP>_PORT` (for example `VAULTWARDEN_PORT=8087`). The installer moves a port if something else already holds it and writes the new value back. [Inventory](<Inventory.md>) shows the current addresses.

## App settings and secrets

| Variable | Purpose |
|---|---|
| `VAULTWARDEN_SIGNUPS_ALLOWED` | `false`. Turn on only while creating accounts; `./homelab doctor` warns while it is on |
| `DUPLICATI_SETTINGS_KEY`, `DUPLICATI_PASSWORD` | Secrets. Encrypts Duplicati's settings database; the web UI password |
| `NTFY_PHONE_PASSWORD` | Secret, made by `notify setup`. The phone's ntfy login (user `phone`, read-only on the alert topics) |
| `DUPLICATI_SECRETS_PASSPHRASE`, `DUPLICATI_PASSPHRASE` | Secrets. The backup jobs' encryption: the first for Homelab Secrets (keep it outside this machine too, in Vaultwarden and on the recovery kit), the second for the rest |
| `IMMICH_VERSION` | `v3`. Immich image tag; a major upgrade means reading Immich's release notes first |
| `IMMICH_DB_PASSWORD` | Secret |
| `PAPERLESS_DB_PASSWORD`, `PAPERLESS_SECRET_KEY` | Secrets |
| `PAPERLESS_OCR_LANGUAGE` | `eng` |
| `PAPERLESS_DB_VERSION`, `ROMM_DB_VERSION`, `GHOSTFOLIO_DB_VERSION`, `DOCMOST_DB_VERSION`, `MONEYMATTER_DB_VERSION`, `FIREFLY_DB_VERSION`, `LINKWARDEN_DB_VERSION`, `NEXTCLOUD_DB_VERSION`, `TANDOOR_DB_VERSION` | Each database's PostgreSQL major version (18, 17, 17, 17, 16, 18, 18, 18, 18). Change them only with `homelab db upgrade` |
| `VIKUNJA_SECRET` | Secret |
| `POCKET_ID_ENCRYPTION_KEY` | Secret. Pocket ID encrypts its keys with it; losing it means registering the passkeys again |
| `PSITRANSFER_ADMIN_PASSWORD`, `PSITRANSFER_UPLOAD_PASSWORD` | Secrets. The admin page's password, and the one needed to upload (keep it set so only the household can send files) |
| `HOMEBOX_ALLOW_REGISTRATION` | `true`. Turn it off once everyone has an account |
| `HOMEBOX_API_KEY_PEPPER` | Secret. Homebox signs the API keys it gives out with it; changing it ends every one of them |
| `ROMM_DB_PASSWORD`, `ROMM_AUTH_SECRET_KEY` | Secrets |
| `ROMM_IGDB_CLIENT_ID`, `ROMM_IGDB_CLIENT_SECRET`, `ROMM_SCREENSCRAPER_USER`, `ROMM_SCREENSCRAPER_PASSWORD` | Optional: artwork and game details for RomM |
| `GHOSTFOLIO_DB_PASSWORD`, `GHOSTFOLIO_ACCESS_TOKEN_SALT`, `GHOSTFOLIO_JWT_SECRET_KEY` | Secrets. Changing the last two later signs everyone out of Ghostfolio for good |
| `GHOSTFOLIO_SECURITY_TOKEN` | Optional: your Ghostfolio security token (the one you sign in with), for Finances › Update balances to read what each account is worth, and Net worth › Investments to read what each holds, on a click (and once a day after the first) |
| `DOCMOST_DB_PASSWORD`, `DOCMOST_APP_SECRET` | Secrets. Changing the app secret later signs everyone out of Docmost |
| `DAWARICH_DB_PASSWORD` | Secret |
| `KOPIA_PASSWORD`, `KOPIA_SERVER_PASSWORD` | Secrets. The first opens every Kopia backup: keep it outside this machine too, with `DUPLICATI_SECRETS_PASSPHRASE`. The second is its web page's |
| `PAPERLESS_AI_PAPERLESS_TOKEN` | A Paperless-ngx API token (your account › My Profile › API Auth Token); Paperless-AI installs once it is set |
| `PAPERLESS_AI_API_KEY`, `PAPERLESS_AI_JWT_SECRET` | Secrets: Paperless-AI's API key and the key that signs its sign-in |
| `FRIGATE_MQTT_PASSWORD` | Secret. The password Frigate and Home Assistant use on Frigate's event broker |
| `NEXTCLOUD_ADMIN_USER`, `NEXTCLOUD_ADMIN_PASSWORD`, `NEXTCLOUD_DB_PASSWORD` | `admin`, then secrets. Nextcloud's administrator (made on its first start) and its database |
| `TANDOOR_DB_PASSWORD`, `TANDOOR_SECRET_KEY` | Secrets. Changing the secret key later signs everyone out of Tandoor |
| `FIREFLY_APP_KEY`, `FIREFLY_DB_PASSWORD`, `FIREFLY_CRON_TOKEN` | Secrets. Firefly III encrypts its data with the app key (32 characters): it must come back with the backup |
| `FIREFLY_IMPORTER_TOKEN` | A personal access token from Firefly III (Profile › OAuth), for its data importer |
| `WALLOS_API_KEY` | Optional: Wallos's API key (Profile › API Key), for Finances › Recurring to read its subscriptions, on a click |
| `BESZEL_EMAIL`, `BESZEL_PASSWORD` | Beszel's first account, made on its first start (the password is generated) |
| `BESZEL_AGENT_KEY` | The hub's public key, from Beszel's Add System; the agent starts once it is set |
| `LINKWARDEN_DB_PASSWORD`, `LINKWARDEN_NEXTAUTH_SECRET`, `LINKWARDEN_MEILI_MASTER_KEY` | Secrets |
| `LINKWARDEN_DISABLE_REGISTRATION` | `false`. Turn it on once the household has its accounts (the first one is the administrator) |
| `MONEYMATTER_URL` | Empty: `https://money.<domain>`. MoneyMatter only signs in at exactly this address |
| `MONEYMATTER_DB_PASSWORD`, `MONEYMATTER_JWT_SECRET`, `MONEYMATTER_SESSION_SECRET`, `MONEYMATTER_AUTH_SECRET` | Secrets |
| `MONEYMATTER_FRONTEND_IMAGE`, `MONEYMATTER_BACKEND_IMAGE`, `MONEYMATTER_PLATFORM` | Empty: MoneyMatter's Intel images under Rosetta. Set them to images built from source to run natively ([MoneyMatter](<../services/finance/MoneyMatter.md>)) |
| `HOMARR_SECRET_ENCRYPTION_KEY` | Secret (only used if Homarr is installed) |
| `SPEEDTEST_APP_KEY` | Secret |
| `SPEEDTEST_SCHEDULE` | `0 */6 * * *`: how often the speed test runs |
| `OPEN_WEBUI_SECRET_KEY` | Secret |
| `KARAKEEP_NEXTAUTH_SECRET`, `KARAKEEP_MEILI_MASTER_KEY` | Secrets |
| `PROTONVPN_WIREGUARD_PRIVATE_KEY` | Secret. Gluetun and qBittorrent stay off until it is set |
| `PROTONVPN_SERVER_COUNTRIES` | Optional, for example `Netherlands` |

## Adding a variable

1. Add it to `.env.example` (secrets as `__REPLACE_ME__`, with a comment saying what it is for).
2. Add it to this page.
3. `./homelab up` adds it to `.env`. `./homelab validate` fails if a `requires` entry, or a port variable without a default, is missing from `.env.example`.
