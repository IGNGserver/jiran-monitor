# Jiran Headless Agent

The headless agent collects the same local usage snapshot as the Electron
desktop app's **Connect to a hub** mode and sends the same normalized payload to the
same Docker Compose Hub. It has no window, tray, renderer, or local quota
account probing.

## Sharing a machine with the desktop

Use the same device ID, Hub destination and shared directory for a connected
desktop and agent. The agent announces its PID, then waits up to 15 seconds for
the desktop to drain its pending upload and stop writing archives. This applies
to a single run too. A mismatch or timeout prevents takeover. Check both
configurations and let any in-flight scan finish before retrying. Older numeric
PID files still suppress uploads but cannot identify a destination.

The connected desktop follows the Hub while the agent runs. Closing the panel
leaves the agent running. When the agent exits the desktop resumes automatically.
In local mode the panel retains the last cached snapshot and permits explicit
read-only refreshes and range queries. Without a cached snapshot use Refresh to
read local tools. Automatic watches and archive writes stay with the agent.
Dry runs skip the handoff and never claim the archive.

## Install

Use Node.js 22.13.0 or newer on the machine that owns the tool data. Download
the source archive for the desired tag from [GitHub Releases](https://github.com/IGNGserver/jiran-monitor/releases).
Extract it and run these commands from the repository root.

```bash
npm ci --omit=dev
cp .env.example .env
```

`npm ci --omit=dev` is intentional: Electron is a development dependency and
is not installed for the headless runtime. The target platform's tokscale
package is installed by npm on that machine.

The bundle exposes the agent as the `jiran-agent` bin (formerly
`token-monitor-agent`); cron/systemd entries referencing the old name must be
updated once, on the user's schedule — the collector itself behaves identically.

Set at least these values in `.env`:

```env
JIRAN_HUB_URL=https://hub.example.com
JIRAN_SECRET=YOUR_HUB_SECRET
JIRAN_DEVICE_ID=server-agent
```

For a trusted LAN/VPN without HTTPS, also set
`JIRAN_ALLOW_INSECURE_HTTP=1`. The device ID should be unique per
installation. If it changes later, the agent attempts the same Hub-side
baseline migration as the desktop app before posting the next snapshot.

## Run and verify

Run one collection and upload first:

```bash
npm run agent:once
```

Then keep the collector running:

```bash
npm run agent
```

The agent and the desktop app share the collector, summary transformation, payload
serialization, upload queue, retry/backoff, request timeout, device identity,
and history/archive rules. The only intentional difference is presentation:
the desktop app may display local status and Hub updates; the agent logs status and
posts snapshots without a GUI.

## Upload compression

The agent learns gzip support from a successful upload. The next start,
including a scheduled `--once` run, can compress its first large snapshot
without another network request. The optional `agent-compression.json` file
in the shared data directory holds one Hub URL digest, a boolean and a
timestamp. The hint expires after 24 hours. Changing the Hub or losing the file triggers
normal negotiation. If a proxy rejects gzip with HTTP 400 or 415, the agent
retries the full payload uncompressed and remembers that fallback.

## Collection is fixed

There is no collection surface to configure. Every supported tool is tracked, and
the file watchers, usage history, deleted-session archive, Projects and the WSL
scan always run — the same behaviour the desktop app has. The agent takes only
its connection inputs (`--hub`, `--secret`, `--device`), `--timeoutMs` for the
tokscale budget, and `--once` / `--dry-run`.

`--clients`, `--collectionMode`, `--interval`, `--watch`, `--watchDebounceMs`,
`--history`, `--projects`, `--sessionArchive`, `--wslScan`, `--since`,
`--syncUploadInterval` and their `JIRAN_*` environment equivalents are
gone: the agent warns and ignores them so an existing systemd/launchd/cron unit
keeps running through the upgrade instead of failing on an unknown flag.

The Hub owns AI Tool Limits accounts. Do not put provider quota credentials in
the headless environment; add those accounts to the Hub instead.
