<p align="right">
   <strong>EN</strong> | <a href="./README.zh-CN.md">简体中文</a>
</p>
<div align="center">
    <img src="assets/icon.png" alt="计然 / Jiran" width="120">
    <h1>计然 · Jiran</h1>
</div>

<p align="center">
    <em>Local-first token, cost and quota monitoring for the AI coding tools you already run.</em>
</p>

<p align="center">
    <a href="https://jiran.igng.net/">Website</a> ·
    <a href="https://jiran.igng.net/en/">English</a>
</p>

<p align="center">
    <a href="https://github.com/IGNGserver/jiran-monitor/releases"><img src="https://img.shields.io/github/v/release/IGNGserver/jiran-monitor?include_prereleases&style=flat-square&label=release&color=22c55e" alt="Latest release" /></a>
    <a href="https://github.com/IGNGserver/jiran-monitor/releases"><img src="https://img.shields.io/github/downloads/IGNGserver/jiran-monitor/total?style=flat-square&color=22c55e" alt="Total downloads" /></a>
    <img src="https://img.shields.io/badge/Windows-10%2B-0078D4?style=flat-square" alt="Windows 10 or later" />
    <img src="https://img.shields.io/badge/macOS-12%2B-0A84FF?style=flat-square&logo=apple&logoColor=white" alt="macOS 12 or later" />
    <img src="https://img.shields.io/badge/Linux-x64-64748b?style=flat-square&logo=linux&logoColor=white" alt="Linux x64" />
    <img src="https://img.shields.io/badge/Android-Compose%20read%20client-3DDC84?style=flat-square&logo=android&logoColor=white" alt="Android client" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-A855F7?style=flat-square" alt="License: MIT" /></a>
</p>

## Why this name

计然 (Jīrán) is the strategist in《史记·货殖列传》credited with counting both what a state
burned and what it earned. That is the whole product in two words: the tokens your AI tools
spent, and what those plans actually cost you. The project shipped as **Token Monitor** up to
v0.47.0-rev.36; [the rename section](#renamed-from-token-monitor) covers what moved and what
deliberately did not.

## What it answers

Two questions cover most of an AI coding setup, and Jiran reads both from where the data
already lives — your own disk:

- **How much have I used?** Every tracked tool keeps transcripts, session databases or caches
  locally. Jiran turns those into tokens and cost, broken down by tool, model, device, project
  and individual session, and keeps a durable daily history of it. The model workspace adds
  unified device/tool/project filters, side-by-side comparison, drill-down, saved views, and
  bounded CSV export; Android includes the same model drill-down and a snapshot-only Top Models widget.
- **How much of my plan is left?** Per-provider quota windows — session, weekly, billing,
  credits. Quota probing belongs to the Hub: it refreshes the accounts configured there and
  publishes one sanitized snapshot to every connected device. A device running in local-only
  mode therefore has no quota source, and its Limits page is empty by design.
- **What am I paying for it?** A model price list turns tokens into cost across tools,
  models and sessions; `models.dev` prices cover common models, and manual rules on the
  Hub — scoped by device, client, provider and model — keep new usage at your real API
  prices.

## Four surfaces, one product

| Surface | Role | Needs a Hub |
|---|---|:---:|
| **Desktop app** — Electron on Windows, macOS and Linux | collects this machine and shows the full UI | no |
| **Hub** — Docker Compose + MySQL | ingest, aggregation, SSE, and the same dashboard as a web app / installable PWA | — |
| **Headless agent** — `src/agent` | the collector with no GUI, for servers and WSL distros | yes |
| **Android client** — Kotlin / Compose | reads the fleet and the quotas on a phone; it collects nothing and posts nothing | yes |
| **iOS and iPadOS client** — SwiftUI | shows usage, quotas and trends, manages Hub accounts and pricing, and includes five widgets | yes |

The desktop app and the Hub dashboard render the *same* interface from `src/shared-ui/`, so a
screen you arranged once behaves the same in both. The only call each host makes differently —
how data reaches the view — sits behind one transport module (`httpTransport` for the Hub,
`ipcTransport` for Electron), and a guard test keeps every other host-specific call out of the
shared views.

Inside the app there are six destinations: **Overview** (today at a glance), **Usage** (the
period tabs and every breakdown), **Devices**, **Limits**, **Trends** (heatmap, streaks,
stacked per-tool / per-model history), and **Management**, the configuration page: this device's
groups on the desktop, and on the Hub's web dashboard also the quota accounts, the model
pricing list, and the browser preferences.

## Honest about what is measured

A usage dashboard that quietly mixes measurements with guesses is worse than no dashboard.
These rules are what the product commits to, and they hold on every surface:

- **Reconstructed values carry provenance, not a glyph.** Where a tool never stored real token
  counts, the total is reconstructed from the text it did store and the wire record marks it
  `estimated`; the tool's detail panel explains the source, and the basis is documented in the
  matrix notes.
- **Credits are their own unit.** A provider that bills in credits (Qoder is the case in point)
  reports exact credits beside its reconstructed token total; credits are never folded into a
  token total.
- **A refresh never interrupts you.** Frames arrive every few seconds; the renderer defers a
  rebuild while a dropdown or a half-typed value is open, keeps expanded rows and scroll
  positions, and skips the DOM write entirely when nothing changed.
- **A number belongs to the tab that measured it.** Day / Month / Total come from the
  collector's fixed windows; Yesterday and Week are calendar ranges resolved on request, and
  each of them is only ever rendered by the tab that asked for it. The week starts on ISO
  Monday everywhere a total is reported.
- **A greyed device is a silent device.** A device whose last report is older than 10 minutes
  is marked stale on purpose rather than being shown as if it were live.

## Supported tools

| Capability | Coverage |
|---|---:|
| Rows in the matrix (tools + providers) | 69 |
| Tools reporting token usage | 62 |
| Providers with quota windows | 26 |
| Tools with per-session detail | 5 |

The full matrix — every tool, the exact path it is read from, and which of the three
capabilities it supports — lives in **[docs/supported-tools.md](docs/supported-tools.md)**.
Personal tools are detected automatically. **Devin Cloud and Factory Cloud are off by default**
because their caches may contain team totals. To read existing caches on one device, set
`JIRAN_TEAM_USAGE_CLIENTS` to `devin-cloud`, `factory-cloud` or both separated by a comma
in the desktop or agent launch environment, then restart it.

## Install

Grab the current build from [GitHub Releases](https://github.com/IGNGserver/jiran-monitor/releases):

| Platform | Artifact |
|---|---|
| macOS (Apple Silicon / Intel) | `Jiran-<version>-arm64.dmg`, `Jiran-<version>-x64.dmg` — signed and notarized |
| Windows 10/11 | `Jiran-Setup-<version>-x64.exe` or `Jiran-Setup-<version>-arm64.exe` · [Code signing](docs/code-signing.md) |
| Linux x64 | `Jiran-<version>.AppImage` or `Jiran-<version>.deb` |
| Android | `jiran-android-v<version>.apk` — a Hub read client |
| iOS and iPadOS 17+ | [Installation guide](docs/ios-client.md) · `jiran-ios-v<version>.ipa` requires re-signing |
| Headless / server | [Run the agent from the release source](docs/headless-agent.md) with Node.js 22.13+ |

On Windows, pick the build matching your PC's architecture (`x64` or `arm64`). x64 clients from 1.5.1
through 1.13.0 read the repository update feed and only recognize the legacy bare installer name
(`Jiran-Setup-<version>.exe`), so they do not offer arch-suffixed builds through in-app updates:
install `Jiran-Setup-<version>-x64.exe` manually once (over the existing app; the user-data directory
is unchanged), and in-app updates resume from the new version.

On Linux, download the `.deb` from the release assets and install it directly:

```bash
sudo apt install ./Jiran-<version>.deb
```

The AppImage is a single-file alternative. There is no APT repository: GitHub Releases is the
download and upgrade source, so an upgrade is a new `.deb` install rather than an `apt upgrade`.

Desktop, Android and iOS devices check a repository-owned static update index directly, without a Hub or GitHub REST release enumeration. Where the platform supports self-install, Management's
**Behaviour** group offers **Check for updates**, **Download and install**, and an update channel.
The channel is an explicit user choice: **Stable** receives formal releases only; **Prerelease**
receives prerelease builds earlier and also accepts newer formal releases. Switching back to stable
never downgrades; the app moves over when a strictly newer formal release ships. Request caching, server cooldowns and installer verification are described in [Device updates](docs/DEVICE_UPDATES.md).

**First run needs no setup.** Local mode is the default: launch the app and it starts tracking
this device — no Hub, no agent, no `.env`.

## Run a Hub for several machines

The Hub is a single-user component: you run it on a machine you control, and every device that
should share its usage points at it. The root `docker-compose.yml` is the **only** supported
deployment — there is no embedded Hub, no standalone Hub command and no secondary edge
deployment.

```bash
cp .env.example .env
# set JIRAN_SECRET plus the MySQL passwords, then:
docker compose up -d
curl http://127.0.0.1:17321/api/health
```

The dashboard is served by the Hub itself on the same port and can be installed as a PWA. The
default is loopback-only (`http://127.0.0.1:17321`); use the full guide's reverse-proxy/TLS or
explicit trusted-LAN profile before connecting from another machine. The image is
`ghcr.io/igngserver/jiran-hub`; pin a version with `JIRAN_VERSION` for anything you care about.
Full guide: [docs/hub-compose.md](docs/hub-compose.md).

Then, on each machine:

- **Desktop app** → Management → Hub connection → **Connect to a hub**, paste the URL and the
  same Hub key. The app keeps collecting locally and uploads its own summary.
- **Headless agent** → configure the same URL and key and run `npm run agent` (or
  `npm run agent:once` from cron / launchd); see the [headless agent guide](docs/headless-agent.md).
  Use it on machines with no GUI, and inside a WSL distro when the tool there keeps its usage in
  SQLite, which the Windows-side scan cannot read
  ([docs/wsl-sqlite-setup.md](docs/wsl-sqlite-setup.md)).
- **Android** → point the app at the Hub URL and the same key. Release builds require HTTPS.
- **iOS and iPadOS** → enter the HTTPS Hub URL and owner key. Only enable HTTP on a trusted local network.

`JIRAN_SECRET` is the one owner key: it covers reads, ingest and administration, including the
quota accounts. Devices identify *data sources*, not users. Browsers and native clients exchange
that key for a revocable per-device session; the browser keeps it in an HttpOnly cookie and the
desktop/Android clients keep only the session token. Sessions do not expire by default, so active
use keeps the previous unlimited sign-in; the browser renews its persistent cookie on every visit
(the browser itself caps it at 400 days). Management lists the sessions and can revoke one or all
devices, and `JIRAN_SESSION_IDLE_DAYS` optionally adds a sliding idle limit. Remote connections
require HTTPS; plain HTTP to a Hub on your LAN is possible only after you opt in explicitly, and an
older profile pointing at a non-loopback `http://` Hub keeps its local collection while its Hub
channels stay blocked until you choose.

## How the data moves

```text
one device                                   the Hub
──────────                                   ───────
AI tools write local        tokscale         POST /api/ingest      MySQL
transcripts / session  ──▶  collector  ──────────────────────▶  normalize + aggregate
databases / caches          (src/shared)                              │
      ▲   watch for changes                                           │ SSE /api/stats/stream
      └── every few seconds ──────────────────────────────────────────┴▶ desktop · browser · Android · iOS
```

- `src/shared/collector.js` is the only place that invokes `tokscale`; it funnels the output
  through one defensive parser, so an upstream format change degrades loudly instead of
  silently reporting zero.
- Local collection is watch-driven (a 1.5 s debounce after a file changes) with a full period
  scan every 5 minutes. Period scans run serially on purpose: they are CPU- and IO-bound, and
  running three at once only slows the machine you are coding on.
- On Windows, file-based usage from **running** WSL distros is scanned and merged into that
  machine's totals on full ticks. A distro is never started to satisfy a scan, and the scan is
  gated on the registry, so a machine without WSL never spawns `wsl.exe`.
- Usage and quotas are separate pipelines with different owners. Collection runs on the device;
  quota probing runs on the Hub, which keeps each account's last good result, retries with
  backoff, and pushes one normalized snapshot to every client. Configuring an account on the Hub
  never touches collection on any device, and no device uploads provider credentials.
- Reads are staged and compressed because one client is a phone on a mobile network:
  `/api/stats/summary` is the first-paint projection of the same aggregate, and the SSE stream
  can start `detail=slim`. A projection is never a second measurement — the headline numbers
  stay identical to `/api/stats`.
- What a synchronized device contributes per session is a usage row — tokens, cost, models, an
  optional workspace label; absolute workspace paths stay on the collecting device. The
  per-prompt breakdown is read live from that tool's own files on the machine that has them, and
  prompt text, replies and source code never leave it.

## Privacy

Local-first is the actual architecture, not a slogan: prompts, responses, source code and file
contents stay on your machine, and nothing is sent to the project maintainer — there is no
telemetry, no analytics and no hosted backend. Network access happens only for documented or
user-enabled features: the update check, the exchange-rate lookup, the Hub you deploy, the
provider endpoints for quotas you configured, and optional [model fingerprint checks](docs/MODEL_EVIDENCE.md). Quota accounts are configured on the Hub and probed
there — the only raw credential the desktop app stores is the Hub key. Desktop local mode automatically analyzes supported model records on this device without contacting endpoints. Hub Model Fingerprint profiles send built-in prompts and a Hub-encrypted API key to the endpoint you configure, manually or on an explicitly authorized schedule, and may incur charges.

Desktop [membership checks](docs/MODEL_EVIDENCE.md#membership-checks) work for Antigravity, Codex and Claude Code even while connected to a Hub. Choose **Local membership** in **Usage → Model Fingerprints** on Mac or **Settings → Model Fingerprint** on Windows and Linux. Compare model labels, effort and remaining quota, then optionally send six fixed questions yourself to track scores. Sending through your client may use quota or incur charges. Results stay on this device.
[Compare channels](docs/MODEL_EVIDENCE.md#compare-channels) uses the last 14 days of existing checks to show success rates, request times, answer agreement and reported input token differences. Viewing the report makes no additional provider calls. See [privacy details](docs/privacy.md).

## Configuration

- **Desktop app** — preferences live in the OS user-data directory (`settings.json`, plus a
  permission-restricted `credentials.json` that holds the one raw credential the GUI manages:
  the Hub key). Management's **Display** group covers language, theme, currency, window surface
  and motion; **Behaviour** covers launch at login, start hidden, closing to the tray and
  updates; **Hub connection** switches the device between local-only and a Hub. The Hub
  dashboard's Management page adds the **Accounts**, **Consumption** and **Preferences** sections
  on top: quota accounts and model pricing are Hub surfaces, so the desktop app has no
  section for them. What gets *collected* is not configurable: the tracked set, cadence, history
  and session archive are fixed by `src/shared/collectorConfig.js`.
- **Agent and Hub** — a `.env` file at the project root (copy `.env.example`), with precedence
  CLI flag → environment variable → built-in default. `JIRAN_*` is the documented prefix; the
  historical `TOKEN_MONITOR_*` names keep working, and one of those still wins when both are set.

Every setting and environment variable: [docs/configuration.md](docs/configuration.md). The HTTP
contract between devices and the Hub: [docs/API.md](docs/API.md). The interface itself is localized
into English, Simplified and Traditional Chinese, Japanese and Korean; these two READMEs are the
documentation surface, and the tool matrix is English-only.

## Tested platforms

Development and verification concentrate on Windows 11 (primary), a Docker Compose Hub, and
Ubuntu running the headless agent's ingest path. **Anything outside that has not been fully
verified and may misbehave** — macOS packaging in particular requires a real Developer ID
signing identity to build.

## Development

```bash
npm install
npm start                  # the desktop app
npm run agent:once         # one collect + post cycle, no GUI
npm run verify             # guards + lint + tests — this is what CI runs
npm test                   # node:test suite
npm run test:mysql         # Hub tests against MySQL
npm run verify:deb         # Debian package check
```

Needs Node.js 22.13+. The Android client is a separate Gradle project:
`cd android && ./gradlew :app:testDebugUnitTest` / `:app:assembleDebug`.

[AGENTS.md](AGENTS.md) is the authoritative architecture and conventions document — it is
written for coding agents and doubles as the contributor guide. [docs/design/](docs/design/)
holds the UI contracts.

## Renamed from Token Monitor

v0.47.0-rev.37 renamed the product to 计然 / Jiran. It is a rename, not a reset:

- The desktop app copies the legacy `Token Monitor` user-data folder into `Jiran` on first launch,
  and the shared runtime state (device identity, `agent.pid`, the daily and session archives, the
  tokscale cache) merges forward too. A target file is never overwritten and the legacy directory
  is never deleted: a still-running pre-rename desktop or agent keeps writing there, and the PID
  check reads both locations.
- `TOKEN_MONITOR_*` environment variables and the `X-Token-Monitor-Secret` header keep working
  beside the new `JIRAN_*` / `X-Jiran-Secret` spellings.
- Releases push identical tags to both `ghcr.io/igngserver/jiran-hub` and
  `ghcr.io/igngserver/token-monitor-hub` during the transition.
- Linux packages are downloaded directly from GitHub Releases; the APT repository (and its
  `token-monitor` transitional package) was retired in 2026-10. Existing APT users should remove
  the old source file and install the `.deb` from Releases.
- Deliberately unchanged, because they are identity surfaces: the Electron `appId`
  (`com.igng.tokenmonitor`), the Android `applicationId`, the MySQL default database and user,
  and the code-signing project slug.

## Acknowledgments

- [tokscale](https://github.com/junhoyeo/tokscale) — the log parser and token accounting this
  project runs on.
- [CodexBar](https://github.com/steipete/CodexBar) — early research on reading AI plan quotas.
- [token-monitor](https://github.com/Javis603/token-monitor) by [@Javis](https://github.com/Javis603)
  — the upstream project this one started from, for its desktop architecture.
- Free code signing via [SignPath.io](https://signpath.io/), certificate by
  [SignPath Foundation](https://signpath.org/) — see [docs/code-signing.md](docs/code-signing.md).

## License

[MIT](LICENSE) © [IGNGserver](https://github.com/IGNGserver) & [@Javis](https://github.com/Javis603)
