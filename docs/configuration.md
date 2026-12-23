# Configuration

Jiran has two configuration surfaces:

- **Desktop app (GUI)** — display, behaviour, and Hub connection, configured from Settings.
- **`.env` / `settings.json`** — the device identity, the Hub connection, currency
  overrides, and the desktop window/tray defaults; also the only surface for the
  headless agent and the Docker Compose Hub, which have no UI.

What the app *collects* is not configuration: every supported tool is tracked and
the watchers, usage history, deleted-session archive, Projects and the WSL scan
always run. They are fixed in `src/shared/collectorConfig.js`, and a stale
`settings.json` value for a retired key is dropped on read rather than honoured.

The desktop app reads `.env` values as *first-run defaults*; once a value is in
`settings.json` it takes over. The agent and Docker Compose Hub follow the
precedence **CLI flag → env var (real or `.env`) → built-in default**.

**Every supported tool is always tracked.** There is no client-selection setting
on any surface: the desktop app and the agent both collect the full wired list,
so a persisted or `JIRAN_CLIENTS`-style subset is ignored and removed.

---

## Desktop app (GUI)

Open **Settings** from the sidebar or the app menu. The desktop app and the Hub
web dashboard share one interface, but the Management page is not the same page
on both: the Hub holds the credential, quota accounts and shared pricing, so 账号 / 消费 / 偏好
(and 高级 for the owner) are Hub-web sections, and the desktop page carries only
the three device groups.

Device groups (desktop app):

| Group | What it controls |
|---|---|
| Display | Interface language, theme, display currency (USD, TWD, HKD, or CNY; daily auto rate or a manual override), interface style (Classic, Windows 11 Mica, or macOS Liquid Glass where supported), and motion. |
| Behaviour | Start at login (with the Linux AppImage caveat), start hidden when launched at sign-in, keep running in the tray when the window is closed, automatic update downloads, and check-for-updates / install-now actions. |
| Connection | **Local only** (no Hub) or **Connect to a hub** (Docker Compose Hub URL, the single Hub key, the trusted-LAN HTTP opt-in, and the device ID). |

Hub web dashboard only:

| Section | What it controls |
|---|---|
| Preferences | Interface language, theme, and display currency for that browser and Hub connection, the home-screen limit-account count, and the Hub key. |
| Accounts / Consumption | Hub-owned quota accounts (including OAuth sign-in) and scoped manual model pricing. |
| Advanced | Device data transfer: move one device's ledger, sessions, periods, and history onto another device on the same Hub. Owner-only. |

The settings document carries only keys something can still change: the form
controls above, the browser preferences the shared UI persists, the tray's
collection pause, the in-app zoom, and the operator-edited currency-rate map.
Keys whose surface has gone are stripped on both read and write (one
`RETIRED_SETTING_KEYS` list in `main.js` governs both directions), so an old
`settings.json` or an old renderer cannot revive a retired behaviour.

### Central Hub accounts and quotas

Quota accounts are a Hub-owned resource. Add an account from the Hub dashboard's
**Accounts** section while connected to the Docker Compose
Hub, or call the Hub's `/api/accounts` admin API. The request contains a provider, display name, and
the credential supplied by the user. The Hub encrypts the credential at rest,
refreshes the provider on its own schedule, and publishes only normalized quota
snapshots to connected devices. Account listing and quota responses never
return the stored credential.

The Hub refreshes accounts on its own schedule (`JIRAN_HUB_REFRESH_MS`, default
`300000`; `JIRAN_HUB_ACCOUNT_CONCURRENCY`, default `4`;
`JIRAN_HUB_PROBE_DEADLINE_MS`, default `60000`). A failed transport probe retries
within minutes and is published as `unavailable`; only a rejected OAuth refresh
becomes `unauthorized`. A Hub restart re-probes accounts whose last success is
older than the interval, and the owner can trigger an immediate sweep with the
**Refresh all** action on the Limits page.

The device and headless agent collect local usage only. They do not inspect
developer-tool login files, browser profiles, environment credentials, or local
CLI accounts, and they do not upload account credentials. In other words, the
desktop app does not discover local developer-tool accounts; quota accounts are
added to the Hub by the operator. Incoming device
`limits` fields are ignored by the Hub; the `limits` object in `/api/stats` is
the Hub's central result.

The first version using this model intentionally invalidates old device-local
provider credentials and removes the legacy local credential files/settings.
There is no automatic secret migration: every account must be logged in again
manually in the Hub after upgrading. In the single-key deployment, configure
only `JIRAN_SECRET`; the Hub uses it for authentication and derives the
account-encryption key from it. `JIRAN_HUB_CREDENTIAL_KEY` remains an
optional override. To rotate the effective key without re-adding accounts, set
`JIRAN_HUB_PREVIOUS_CREDENTIAL_KEYS` to a JSON array containing the old key
material (the old `JIRAN_SECRET` value when it supplied the default), then change
the current secret/override and restart. Envelopes select their recorded key
version; successful metadata reads and refreshes lazily re-encrypt with the
current key. Verify every account before removing the previous-key array.

Authentication uses revocable per-device sessions. The browser dashboard keeps
an `HttpOnly` cookie; the desktop and Android clients store a `jrs_` token in
their existing credential stores. The owner secret is only used to provision a
session (and by the headless agent). Sessions have no fixed expiry by default;
set `JIRAN_SESSION_IDLE_DAYS` to add a sliding idle limit. The Hub's Management
page lists signed-in devices and can revoke one or all of them. Changing
`JIRAN_SECRET` invalidates every session and, unless
`JIRAN_HUB_CREDENTIAL_KEY` is set, the account-encryption key.

Hub model fingerprint profiles are off by default. Set `JIRAN_FP_ENABLED=1`
and a dedicated `JIRAN_FP_KEY` (32 bytes as 64 hex characters or canonical
base64) to enable them. The fingerprint keyring is separate from the owner
secret and the account-credential keyring; rotating it keeps older key material
in `JIRAN_FP_PREVIOUS_KEYS` (JSON array) until bindings have been rewrapped.
Private/LAN HTTP or custom-port gateways require either
`JIRAN_FP_LAN_BASES` (comma-separated canonical base URLs or origins) or the
explicit per-profile private-network opt-in. See
[Model records and model fingerprints](MODEL_EVIDENCE.md) for the full contract,
retention windows and alert behavior.

Antigravity (`agy`) accounts can be added with the OAuth wizard instead of pasting
an endpoint and CSRF token: the Hub generates a Google consent link and the user
pastes back the authorization code Google displays on its page. That code — not
the page URL, which does not carry it — is what the Hub exchanges. The Hub pins
the public installed-app client secret that Google requires for this client;
`AGY_OAUTH_CLIENT_SECRET` overrides it if Google ever rotates that value.

---

## Headless agent & Docker Compose Hub (`.env`)

The agent and Docker Compose Hub have no UI. Configure them with a `.env` file in the project root (copy it from `.env.example`):

```env
JIRAN_HUB_URL=               # required in sync mode — HTTPS Docker Compose Hub URL
JIRAN_SECRET=                # the single Hub key; use the same value on every device
JIRAN_DEVICE_ID=             # optional — defaults to the hostname
JIRAN_LIMITS_ENABLED=        # legacy compatibility; device quota probing is removed
JIRAN_LIMIT_PROVIDERS=       # legacy compatibility; Hub accounts select providers
JIRAN_HUB_CREDENTIAL_KEY=    # optional current account-encryption override; normally leave empty
JIRAN_HUB_PREVIOUS_CREDENTIAL_KEYS=[] # JSON array retained temporarily during key rotation
JIRAN_FP_ENABLED=0           # enable Hub model fingerprint profiles (off by default)
JIRAN_FP_KEY=                # dedicated 32-byte fingerprint keyring material
JIRAN_FP_PREVIOUS_KEYS=[]    # JSON array retained temporarily during fingerprint key rotation
JIRAN_FP_LAN_BASES=          # comma-separated private/LAN base URLs or origins allowlist
JIRAN_SESSION_IDLE_DAYS=0    # 0 = never expire; >0 = sliding idle expiry in days
JIRAN_QODER_TRANSCRIPTS_DIR=    # optional direct override for the international Qoder JSONL transcripts
JIRAN_QODER_MAIN_DB_PATH=       # optional direct override for the international Qoder main.sqlite store
QODERCN_CONFIG_DIR=                   # Qoder CN's optional config root; transcript default is $QODERCN_CONFIG_DIR/projects
JIRAN_QODER_CN_TRANSCRIPTS_DIR= # optional direct override for Qoder CN JSONL transcripts
JIRAN_QODER_CN_MAIN_DB_PATH=    # optional direct override for the Qoder CN main.sqlite store
```

For a trusted LAN/VPN Hub that still uses `http://<lan-ip>:17321`, also set
`JIRAN_ALLOW_INSECURE_HTTP=1` on the connecting agent. Remote HTTP is
rejected by default; prefer HTTPS whenever possible. In the single-user mode,
all devices intentionally use the same Hub owner key. Separate legacy
credentials are not part of the supported configuration.

### Hub database

The Docker Compose Hub is the only component that talks to MySQL; the desktop
app and the headless agent never open a database connection. Two equivalent
configuration forms exist, and `JIRAN_DATABASE_URL` wins when both are set:

```env
# single URL (recommended for a shared or remote server)
JIRAN_DATABASE_URL=mysql://user:password@db.example.lan:3306/jiran?ssl=required

# historical discrete form (unchanged, still supported)
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_DATABASE=token_monitor
MYSQL_USER=token_monitor
MYSQL_PASSWORD=...
```

Pool sizing (`MYSQL_CONNECTION_LIMIT`, `MYSQL_QUEUE_LIMIT`,
`MYSQL_CONNECT_TIMEOUT_MS`) and the idle controls (`MYSQL_MAX_IDLE`,
`MYSQL_IDLE_TIMEOUT_MS`) apply to both forms. `JIRAN_DATABASE_SSL`,
`JIRAN_DATABASE_SSL_CA`, `JIRAN_DATABASE_SSL_REJECT_UNAUTHORIZED` and
`JIRAN_DATABASE_SOCKET` cover TLS and a local socket. Supported servers are
**MySQL 8.0+**; a preflight check rejects MariaDB and older versions before any
DDL runs. Only one Hub process may use a schema — see
[hub-compose.md](hub-compose.md#external-mysql-shared-or-remote-server) for the
shared-server deployment, grant and connection-budget details.

The Hub never logs the URL (it contains the password); it logs the redacted
target at startup, reports `storage.latencyMs` on `/api/health`, and prints SQL
slower than `MYSQL_SLOW_QUERY_MS` (default 1000 ms, `0` disables the log) without
bound values.

The collection and upload controls above are shared by the desktop app's Hub
client mode and the headless agent. The desktop app reads them from
`settings.json` (seeded from `.env` on first run); the headless agent uses CLI
flags first, then environment, then the shared built-in default. `smart` is
useful on machines where a periodic, activity-aware scan is preferable to
continuous file watching. The tracked-tool list is not configurable on either
side: every supported tool is always collected.

Provider credentials for quota accounts are entered manually in the Hub and
are not read from a device's local developer-tool installation. Proxy settings
used by a Hub-side provider probe remain environment configuration. **`.env.example`
is the authoritative operator-facing list** — start from it rather than copying keys
by hand, since it stays in sync with the code. It deliberately does not carry the
lower-level Hub runtime knobs (bind host and port, TLS paths, staleness window,
fleet timezone, stats TTL, account concurrency, probe deadline, trusted-proxy) that
the supported deployment passes in `docker-compose.yml`, nor per-provider
CLI/timeout overrides; those are read from the environment but are not meant to be
configured by hand.

`qoder` quota accounts are manual Hub accounts. The `qoder` and `qodercn` local
usage integrations are separate from them, and separate from each other: the
international and China editions keep distinct profiles, so each is tracked as
its own client. Each site probes three sources and uses whichever exist:
the transcript tree under its profile (`~/.qoder/projects`, or
`QODERCN_CONFIG_DIR/projects` defaulting to `~/.qoder-cn/projects`), which is the
primary source in current builds; the desktop `com.qoder.app.stable/main.sqlite`
(or `com.qodercn.app.stable/main.sqlite`) conversation store, auto-detected under
the platform application-support directory and overridable with
`JIRAN_QODER_MAIN_DB_PATH` / `JIRAN_QODER_CN_MAIN_DB_PATH`; and
the legacy `Qoder/SharedClientCache/cache/db/local.db` (or the same path under
`QoderCN/`) cache database, overridable with `JIRAN_QODER_DB_PATH` /
`JIRAN_QODER_CN_DB_PATH`. `JIRAN_QODER_TRANSCRIPTS_DIR` and
`JIRAN_QODER_CN_TRANSCRIPTS_DIR` override each transcript tree directly.
`com.qoder.app.stable` is claimed by both sites, so one reads it only when that
site's own footprint is also present — an international-only machine is never
billed to `qodercn`, and a Qoder CN 0.1.x-only machine is never billed to
`qoder`. Rows from every present source are merged additively and de-duplicated
by request identity; where a transcript row cannot be proven distinct from a
database row, the database row wins. The two SQLite sources need a `sqlite3` CLI
on PATH or a Node runtime with unflagged `node:sqlite`; the transcript tree needs
neither. Main-database and transcript token counts and costs are content
estimates and are marked `estimated` in the record; they do not include provider
billing fields, system-prompt, or tool-schema overhead.

For a target-machine Qoder CN check, run `npm run evidence:qodercn -- --version-file ~/.qoder-cn/.qoder-app-status.json --require-version --require-data`, or pass `QODERCN_VERSION=<installed version>` instead of `--version-file`. The command prints only platform/version, source presence, bounded read diagnostics, row counts, model names, and period totals; it never prints source paths, transcript content, cookies, account IDs, or session IDs. A result of `NOT RUN` means the machine has no readable source or no non-zero usage yet; a result of `FAIL` requires investigation before claiming the real-environment acceptance as complete.

For a trusted LAN/VPN Hub that still uses non-loopback HTTP, keep the default blocked state until the user explicitly enables the trusted-LAN option in the app (or sets `JIRAN_ALLOW_INSECURE_HTTP=1` for the agent). Upgrading an old HTTP profile does not silently enable cleartext transport; the app continues local collection while Hub read/write/stream status reports the blocked transport.

The desktop app reads these as first-run defaults; the agent and Docker Compose Hub take a CLI flag over an env var over the built-in default.

One-shot run (collect once and exit — useful for cron / launchd):

```bash
npm run agent -- --once
```

Every supported tool is collected; `--clients` and `JIRAN_CLIENTS` were
removed and are ignored with a warning.

---

## Further reading

- [Hub deployment with Docker Compose](hub-compose.md) — the only supported Hub deployment.
- [Headless agent](headless-agent.md) — running the collector without the desktop app.
- [Hub HTTP API](API.md) — the device ↔ Hub wire contract and every endpoint.
- [GitHub Copilot OTel](github-copilot-otel.md) — what the Copilot integration reads from the editor's OTel output.
- [Upstream tokscale usage providers](upstream-tokscale-usage-providers.md) — what the bundled tokscale actually scans, verified against its source.
- [Tokscale alignment plan](TOKSCALE_ALIGNMENT_PLAN.md) — why this project's client coverage matches tokscale's, and where it still differs.
- [Limits provider expansion research](LIMITS_PROVIDER_EXPANSION_RESEARCH.md) — per-provider quota endpoints and how each account-limit surface was chosen.
- [Provider accounts and limits analysis](PROVIDER_ACCOUNTS_AND_LIMITS_ANALYSIS.md) — the Hub-owned account model and the current quota surfaces.
