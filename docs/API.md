# API

The hub exposes a JSON HTTP API and serves a same-origin web dashboard (PWA) from the hub root (`/`). Static UI assets and `/api/health` are public; private API routes require the owner key or a device session issued from it, except for the [write-only quota submission route](#external-quota-reporting). Remote connections use HTTPS by default. Docker Compose Hub/agent/desktop require `JIRAN_ALLOW_INSECURE_HTTP=1` for an intentional non-loopback HTTP deployment. The Android client supports the same intentional LAN/VPN plain-HTTP Hub behind an explicit opt-in: the platform permits cleartext (so the OS does not silently contradict the in-app switch), while `HubApiFactory` rejects a non-HTTPS URL unless that switch is on. User-installed CAs are trusted in debug builds only.

## Authentication

For the single-user deployment, configure one key:

- `JIRAN_SECRET`: the owner key. It grants read, ingest, and every administrative mutation, including manually managed Hub accounts. It is also the provisioning credential that issues per-device sessions; current desktop/Android/browser clients store the session, not this key. The headless agent continues to use the key directly.

Old split admin/viewer/device variables are not accepted as alternate users. Existing deployments must migrate to `JIRAN_SECRET`; a configured owner key administers all reporting sources.
`JIRAN_HUB_CREDENTIAL_KEY` remains an optional override for encrypting manually added Hub account credentials at rest.

An unconfigured Docker Compose Hub is restricted to loopback. A remote Hub refuses all private routes until at least one unified or split credential is configured.

### Device sessions

The owner key is no longer stored on clients by current builds. After the first sign-in, each client receives an opaque, revocable device session:

- `POST /api/auth/login` with `{ secret, mode, platform, deviceName, remember }`. `mode: "cookie"` (the browser host) sets an `HttpOnly`, `SameSite=Lax` cookie and does not return the token. `mode: "token"` (Android desktop/headless clients) returns `token` (`jrs_...`) in the response. `remember: false` makes the cookie session-only; otherwise it is persistent with a 400-day `Max-Age`.
- Session credentials are accepted from the cookie above, or as `Authorization: Bearer <token>`. The owner secret remains accepted for provisioning, agents, and older clients.
- `GET /api/auth/session` validates the current cookie/token and renews the browser cookie without exposing it to JavaScript.
- `GET /api/auth/sessions` lists this owner's signed-in devices (name, platform, created/last-used time, current marker).
- `DELETE /api/auth/session` signs out the current device; `DELETE /api/auth/sessions/:id` revokes one device; `POST /api/auth/logout-all` revokes every session, including the caller's.
- Session tokens are stored hashed in `hub_sessions`; a database dump cannot be replayed. Revoking one device does not affect the others.
- **Sessions do not expire by default.** This preserves unlimited retention for active use on every platform. The browser's persistent cookie is renewed on each visit and the browser itself caps its lifetime at 400 days. Set `JIRAN_SESSION_IDLE_DAYS` to a positive number to add a sliding idle expiry (an actively used device keeps extending it); `0` (the default) means never.
- Changing `JIRAN_SECRET` changes the session fingerprint, so every old session becomes invalid. It also changes the default account-credential encryption key. Before rotating, set `JIRAN_HUB_PREVIOUS_CREDENTIAL_KEYS` to a JSON array containing the old effective key material (the old `JIRAN_SECRET` value when it supplied the default). The Hub decrypts by the envelope's `keyVersion` and lazily re-encrypts on successful metadata reads/refreshes; remove the previous-key array only after every account is readable with the new current key.

Use either:

```http
Authorization: Bearer <owner-secret-or-session-token>
```

or:

```http
X-Jiran-Secret: <owner-secret>
```

The historical `X-Jiran-Secret` header is still accepted so devices that predate the 计然 / Jiran rename keep working against a renamed Hub.

Credentials in query strings are rejected. Secrets can appear in browser, proxy, CDN, or diagnostic logs, so clients must send the owner key or session token in a header (or the web host's HttpOnly cookie).

The Hub rate-limits repeated authentication failures per source and ingest bursts per authenticated principal. Successful administrative mutations emit structured `[hub-audit]` records containing the time, principal ID, action, and target; secret and session values are never logged.

## `GET /api/health`

Health check. Does not require authentication.

Example response:

```json
{
  "ok": true,
  "role": "hub",
  "version": 1,
  "apiVersion": 3,
  "capabilities": {
    "stats": true,
    "history": true,
    "statsStream": true,
    "usageRange": true,
    "pricing": true,
    "deviceDelete": true,
    "deviceRename": true,
    "publicStats": false,
    "hubAccounts": true,
    "centralLimits": true,
    "limitsAuthority": "hub",
    "sessionAuth": true
  },
  "deviceCount": 2,
  "storage": { "ok": true, "driver": "mysql", "latencyMs": 3 },
  "secretRequired": true,
  "sessionAuth": true,
  "sessionIdleDays": 0,
  "fleetTimeZone": "Asia/Shanghai",
  "now": "2026-05-18T00:00:00.000Z"
}
```

`version` remains `1` for compatibility. `apiVersion` versions the capability/authentication contract. The Docker Compose Hub exposes the full capability set shown above.

`storage` is the database probe the Docker healthcheck depends on: `ok` is false and the route answers **503** with `{"ok": false, "error": "hub_storage_unavailable", "storage": {...}}` when MySQL cannot be read, so a container with a dead database is reported unhealthy instead of "running". `latencyMs` is that probe's duration. The response is unauthenticated, so it deliberately carries no host, user, database name or driver error text. Older clients that only read `ok`, `deviceCount` and `capabilities` are unaffected.

`fleetTimeZone` is present only when the operator configured the Hub's fleet calendar (`TOKEN_MONITOR_FLEET_TIMEZONE` / `JIRAN_FLEET_TIMEZONE`, an IANA name). It is the one calendar every syncing device buckets its `today` / `month` windows into: the Hub advertises it here, on every ingest response, and on `/api/stats`, and a device that learns it aligns its own day boundaries (including tokscale's bucketing zone) to it. An absent field means each device keeps its own OS calendar, which is the pre-fleet behaviour.

## `GET /api/capabilities`

Requires an authenticated device session or the owner key and returns the server feature set plus `authenticated: true`. Clients use this endpoint to validate a saved token; feature availability is described by `capabilities`, not user roles.

```json
{
  "apiVersion": 3,
  "capabilities": { "stats": true, "usageRange": true, "pricing": true },
  "authenticated": true
}
```

Staged reads are advertised as `statsSummary`, `deviceDetail`, and `sessionList`
(see `GET /api/stats/summary`). They are additive: a Hub that omits them has only
`/api/stats`, so a client must treat absence as "not available" and fall back
rather than call an endpoint that may not exist. `sessionQuery`, `usageAnalytics`,
and `usageDailyFacts` similarly advertise advanced session pagination/filtering,
bounded usage analytics, and exact daily joint-grain fact persistence.

`sessionAuth` advertises the device-session endpoints below. An older Hub omits
it and only accepts the owner secret, so clients must keep that fallback.

Hub model fingerprints are advertised only in this authenticated, secure
response when the feature is enabled: `hubModelFingerprints: true` and
`modelFingerprintVersion: 1`. Public `/api/health` and `/api/stats` never carry
those flags, and an unconfigured Hub fails closed. Routes live under
`/api/model-fingerprints/*` and require owner authentication, HTTPS, JSON-only
bounded mutations and `Cache-Control: no-store`. See [Model records and model
fingerprints](MODEL_EVIDENCE.md) for the full contract, private/LAN allowlist,
crypto binding, scheduling, budget ledger, incidents and retention.

### Fingerprint list refresh

`GET /api/model-fingerprints/profiles`, `/runs` and `/alerts` can include a
top-level `revision` alongside `items`, `nextCursor` and `asOf`. For example,
an empty page can return

```json
{
  "items": [],
  "nextCursor": null,
  "asOf": "2026-12-27T00:00:00.000Z",
  "revision": "42"
}
```

The Hub reads this decimal feed revision before selecting the page. It is
a lower bound on the data observed by that read. A client can fetch lists
in parallel with `GET /api/model-fingerprints/status` and compare the first
page of each list with the next status revision. Even an `unchanged` status
can be ahead of a page that started earlier. Keep the first page's revision
when appending subsequent pages. Use each item's own revision for writes.

`unchanged` refers only to the feed revision. A worker can pause or resume
between polls. Use execution readiness from the newer of `/options` and
`/status` by comparing their `asOf` timestamps. Fall back to `/options` if
the status response lacks execution state or a valid timestamp.

Older clients can ignore the extra field. When a Hub omits it, refresh the
visible lists on a change to the status revision. Cursor format, ordering,
access checks and polling intervals are unchanged.

### Fingerprint status polling

When `GET /api/model-fingerprints/options` advertises `compactStatusVersion: 1`,
an owner with a full status snapshot can send
`GET /api/model-fingerprints/status?since=42&compact=1`. A matching feed
revision returns just the current execution state and timestamp.

```json
{
  "revision": "42",
  "unchanged": true,
  "asOf": "2026-12-27T00:00:15.000Z",
  "executionState": "paused",
  "blockedReason": "worker_unavailable",
  "ready": false,
  "workerReady": false,
  "dispatchEnabled": true,
  "keyringReady": true
}
```

Merge these fields only into a snapshot of the same revision. Retain the
alert counts, severity, recent ids, active job count and next scheduled time.
A different revision returns the full status. Omitting `compact` preserves
the full response even when `since` matches. The only accepted value for
`compact` is `1` and it requires a decimal `since`. Manual refreshes and
older Hubs use the full response.

### Fingerprint run progress

When `GET /api/model-fingerprints/options` includes `progressVersion: 1`,
an authenticated owner can poll `GET /api/model-fingerprints/progress`
over HTTPS. A request without parameters returns the complete
set of queued and running jobs. Each profile can have only one active job.

```json
{
  "revision": "42",
  "items": [
    { "id": "50fb3b44-414a-4c89-9ed4-17d6109d8b66", "state": "running", "sent": 3, "valid": 0 }
  ]
}
```

With that snapshot in memory, request `/progress?since=42`. An unchanged
feed returns `{"revision":"42","unchanged":true}`. Reuse the snapshot only
if its revision matches. A changed feed always returns the complete set,
including `items: []` if no jobs remain.

Use the counters for list rows. If a tracked job leaves the set, refresh
the lists to get its final result. A failed read gives no information about
completion. `GET /api/model-fingerprints/runs/{id}` returns the full record,
its samples and the feed revision observed before reading them. Reuse an
open detail only while the job is active and its revision and counters match
the progress response. A sample can finish without changing the counters.
Clients connected to older Hubs continue polling individual records.

When the only active job is already open, a client with `progressVersion: 1`
can poll `GET /api/model-fingerprints/runs/{id}?since=42` directly using the
revision of that detail. A matching active job returns
`{"revision":"42","unchanged":true}`. Otherwise the response contains the
full detail, including samples. Terminal records always use the full response
because sample retention can change independently of the feed. A missing job
still returns HTTP 404.

### Fingerprint channel comparison

`GET /api/model-fingerprints/options` advertises `insightsVersion: 1` when the
owner can read channel reports. Clients hide this view when the field is absent.
`GET /api/model-fingerprints/insights` returns `asOf`, `days`, a nullable
`reference` and one entry in `items` per active profile. Pass an optional
`referenceId` from the profile list to compare against that specific pin.
For example, `GET /api/model-fingerprints/insights?referenceId=50fb3b44-414a-4c89-9ed4-17d6109d8b66`
uses that reference for this read only. A malformed ID returns 400 and a
retired or unavailable pin returns 409 with `invalid_reference`. Omit the
parameter entirely for the overview. Empty values, duplicate parameters
and unknown filters return 400. The endpoint remains readable while the
worker or keyring is unavailable.

An enabled Hub without active profiles returns an empty report.

```json
{
  "asOf": "2026-12-27T00:00:00.000Z",
  "days": 14,
  "reference": null,
  "items": []
}
```

Each item includes the profile ID and name, expected model, protocol, recipe,
preset, output cap, batch counts (`successful`, `runs`), timing (`medianMs`,
`timedRequests`), label counts, `stableRuns`, nullable `alternating`, comparison
status (`none`, `compatible` or `incompatible`), answer counts (`matching`,
`comparable`), `inputMedian`, `meteredRuns`, `inputDelta` and up to twelve
`recent` run summaries ordered oldest first. A delta of 0.25 means 25% more
reported input tokens. Missing metrics are null. A zero denominator means
the rate is unknown. See [comparison rules](MODEL_EVIDENCE.md#compare-channels).

Additional fields support inspecting a comparison. Older clients can ignore
them. Older reports without these fields have no review or breakdown.

- `reference.review` is `not_checked`, `consistent`, `inconclusive`,
  `drift_candidate` or `label_mismatch`. `reviewAt` is the finish time of the
  last source batch in the window, or null when there is none.
- `taskAgreement` contains one `{ task, matching, comparable }` per stable
  reference task, or an empty array without a compatible reference. Task
  numbers start at 1. `recent[].changedTasks` lists those that differed,
  with an empty array for a full match and null for an unscored batch.
- `excluded` counts unscored comparison batches by reason. Each affected
  `recent[].exclusion` is one of `failed`, `unavailable`, `unscorable` or
  `unstable`. Identity checks have null exclusion fields.
- When `alternating` is true, `patternEvidence` gives the occurrence counts
  (`first`, `second`) and one-based `differentTasks` of a qualifying pair.
  Otherwise it is null. This comparison is independent of any selected pin.

## Device-session endpoints

`POST /api/auth/login` is public except for the owner-secret check in its body.
The response for cookie mode sets `Set-Cookie` and contains no token; token mode
returns `{ ok, token, session }`. A login from a browser uses `mode: "cookie"`;
native clients use `mode: "token"`.

`GET /api/auth/session` returns the current session and renews the browser
cookie. `GET /api/auth/sessions` returns `{ ok, sessions: [...] }`; each row has
`id`, `deviceName`, `platform`, `createdAt`, `lastSeenAt`, `expiresAt`, and
`current`. `DELETE /api/auth/session` signs out the caller,
`DELETE /api/auth/sessions/:id` revokes one device, and
`POST /api/auth/logout-all` revokes all sessions. Revoking a session also closes
its open SSE stream.

Cookie-authenticated mutating requests must be same-origin (`Origin` or
`Sec-Fetch-Site`); a bearer session token from a native client is not an ambient
credential and is not subject to that check. When TLS terminates at a reverse
proxy, enable `TOKEN_MONITOR_TRUST_PROXY` so the Hub can see
`X-Forwarded-Proto: https` and mark the cookie `Secure`.

## `POST /api/ingest`

Posts one device usage summary.

Requires the owner key. The `deviceId` identifies the data source, not a separate user. Reposting an unchanged cumulative snapshot is idempotent: the Hub derives zero ledger delta and replaces the same current record.

First-party agents send `Prefer: return=minimal` and receive only
`{"ok":true,"deviceId":"..."}`. This avoids aggregating and returning the full
multi-device snapshot when no SSE consumer needs it. For compatibility, callers
that omit the header still receive the legacy `stats` field; when SSE consumers
are connected, the Hub computes one snapshot and reuses it for the broadcast.
When a fleet calendar is configured, both response shapes carry `fleetTimeZone`
(the minimal body gains only that one field), which is how a device learns the
Hub's calendar without a second request.

Direct HTTP/1.1 connections advertise a 15-second idle lifetime so consecutive
5-second watch uploads can reuse one connection. A reverse proxy may advertise
a different lifetime. Retryable upload failures honor `Retry-After` dates and
delays for up to five minutes, including the Hub's one-minute rate window.
A new sample replaces the queued snapshot without bypassing that wait.
An explicit manual retry can still send it immediately.

Example payload:

```json
{
  "deviceId": "macbook",
  "hostname": "macbook.local",
  "platform": "darwin-arm64",
  "osName": "macOS",
  "osVersion": "26.0",
  "updatedAt": "2026-05-18T00:00:00.000Z",
  "agentVersion": "0.3.0",
  "agentRuntime": "headless-agent",
  "syncUploadIntervalMs": 1200000,
  "projectsEnabled": true,
  "trackedClients": ["codex"],
  "today": {
    "totalTokens": 1234,
    "costUsd": 0.01,
    "cacheReadTokens": 1100,
    "cacheWriteTokens": 0,
    "outputTokens": 34,
    "clients": {
      "codex": 1234
    },
    "clientCosts": {
      "codex": 0.01
    },
    "clientCredits": {},
    "clientCacheReads": {
      "codex": 1100
    },
    "clientCacheWrites": {
      "codex": 0
    },
    "clientOutputs": {
      "codex": 34
    },
    "models": {
      "gpt-5": 1234
    },
    "modelCosts": {
      "gpt-5": 0.01
    },
    "modelCacheReads": {
      "gpt-5": 1100
    },
    "modelCacheWrites": {
      "gpt-5": 0
    },
    "modelOutputs": {
      "gpt-5": 34
    },
    "clientModels": {
      "codex": {
        "gpt-5": 1234
      }
    },
    "clientModelCosts": {
      "codex": {
        "gpt-5": 0.01
      }
    },
    "sessions": {
      "codex:rollout-2026-05-30T11-44-50-abc": {
        "client": "codex",
        "sessionId": "rollout-2026-05-30T11-44-50-abc",
        "totalTokens": 1234,
        "costUsd": 0.01,
        "messageCount": 3,
        "inputTokens": 100,
        "outputTokens": 34,
        "cacheReadTokens": 1100,
        "cacheWriteTokens": 0,
        "reasoningTokens": 0,
        "startedAt": "2026-05-30T03:44:50.000Z",
        "lastUsedAt": "2026-05-30T04:07:32.679Z",
        "projectId": "sha256:opaque-project-identifier",
        "projectLabel": "token-monitor",
        "models": {
          "gpt-5": 1234
        },
        "modelCosts": {
          "gpt-5": 0.01
        },
        "providers": {
          "openai": 1234
        }
      }
    }
  },
  "month": {
    "totalTokens": 4567,
    "costUsd": 0.04,
    "clients": {},
    "clientCosts": {},
    "clientCredits": {}
  },
  "allTime": {
    "totalTokens": 8901,
    "costUsd": 0.08,
    "clients": {},
    "clientCosts": {},
    "clientCredits": {},
    "projects": {
      "token monitor": {
        "label": "Jiran",
        "tokens": 8901,
        "costUsd": 0.08,
        "clients": { "codex": 8901 }
      }
    }
  },
  "periodWindows": {
    "today": { "key": "2026-05-18", "endsAt": "2026-05-19T00:00:00.000Z" },
    "month": { "key": "2026-05", "endsAt": "2026-06-01T00:00:00.000Z" }
  }
}
```

The hub normalizes records before storing them. The Node hub accepts JSON ingest bodies up to 1 MiB; larger bodies return `413 payload_too_large`.

`archivedTokens`, `archivedCostUsd` and `archivedClients` are optional additive fields on any period. They carry the share of that period's counters that came back from the agent's session archive rather than from a live scan — sessions whose source tool has since been deleted. All-time is the only period that takes every archived session unconditionally (today and month are still matched by calendar window), so a device that deleted a tool's data directory keeps reporting that tool's historical usage instead of silently shrinking. These fields are what make the figure reconcilable against a fresh full scan: absent or `0` means every token in the period is provable from the tools still on disk. The hub sums them like any other counter and `/api/stats/summary` carries them, so first paint can report the split instead of presenting the archive share as measured usage.

Device `limits` and `limitsOnly` fields are accepted only for mixed-version
compatibility and are discarded before persistence. Devices and agents do not
probe or report local provider accounts. Quota data shown by `/api/stats` is
published by the Hub from managed accounts and optional external reports.

The MySQL Node hub stores each change between a device's cumulative all-time snapshots in an append-only `usage_events` ledger. A row records the time that the difference was recorded (`recorded_at`), not an individual provider API request time. The synchronized protocol intentionally omits unbounded `allTime.sessions`; in that case the hub uses a `snapshot:<client>:<model>` session id to preserve the client/model aggregate without implying an original conversation id. Counter resets never produce negative events: the newly reported cumulative value is recorded as the start of a new counter cycle.

`projects` is a bounded rollup keyed by a canonicalized workspace-folder label. Each entry carries the deterministic display `label`, token/cost totals, and a per-client token breakdown. Agents upload `allTime.projects` because synchronized payloads intentionally omit the unbounded `allTime.sessions`; `today.projects` and `month.projects` are normally omitted on upload and rebuilt by the hub from their synchronized sessions. If adding the all-time rollup would exceed the safe ingest budget, the agent drops only that rollup, sets `allTimeProjectsOmitted: true`, and keeps core totals and session data uploadable. If monthly or daily session detail would still exceed the budget, the agent keeps the newest rows that fit, sends the complete project rollup for that period, and sets `sessionDetailsOmitted` to the number of omitted rows per affected period. If that project rollup cannot fit even after all session rows are removed, the agent omits it too and sets `periodProjectsOmitted`; token/cost and client/model totals remain complete while the affected project breakdown is marked incomplete. A normal later upload clears these diagnostics; limits-only updates preserve them. `projectsEnabled: false` tells the hub that project metadata collection is disabled for this device; sync payloads then remove project rollups plus session `projectId` / `projectLabel` fields.

Authenticated stats expose `projectsIncomplete: true` when a device omitted its rollup, disabled project tracking while contributing usage, or could not preserve exact all-time attribution after its tracked-client list changed. Affected device entries expose `allTimeProjectsOmitted`, `allTimeProjectsIncomplete`, or `projectsEnabled: false` as the reason.

`trackedClients` is optional but recommended. The Hub preserves prior personal usage when an older or third-party producer supplies a subset of clients. Current collectors always include the full set of personal tools. Devin Cloud and Factory Cloud require a separate per-device opt-in. Omitting either from a new full upload removes that feed from current device totals. The private ingest baseline retains its counters so reporting the same cache again cannot book a second event. Existing ledger entries and usage previously transferred to another device are preserved. On older Hubs an omitted client may remain visible until the Hub is updated and receives a fresh snapshot.

Current agents and the desktop app include `osName` and, when known, `osVersion` so device details can show a user-facing operating-system release. macOS uses the product version from Electron or `sw_vers`; Windows uses the product family and display version from the registry; Linux uses the distribution name and version from `os-release`. Detection failures fall back to an explicitly labelled Windows build or Linux kernel release. The hub continues to accept older payloads without these fields.

`syncUploadIntervalMs` is optional. A remote-hub desktop app or headless agent includes `0` for live uploads or the selected fixed interval in milliseconds (`600000`, `1200000`, or `1800000`). The hub uses a positive interval to keep the device and its limits fresh for at least twice the upload interval; omitted or `0` values retain the configured `staleAfterMs` behavior. Local collection remains independent of upload cadence.

`periodWindows` is optional. Agents and the desktop app stamp each snapshot with the UTC instant its `today`/`month` windows end, computed in the device's own local time (`endsAt` = next local midnight / next local month start; `key` is the day/month for reference), plus the IANA `timeZone` that produced the keys when the host can resolve one (a payload that omits it is still accepted). When the Hub advertised a `fleetTimeZone`, the device uses that calendar instead of its own OS zone — the shape is identical, only the zone that defines `key`/`endsAt` changes — so every device's window closes at the same instant. The hub uses `endsAt` to expire a device's `today`/`month` from both the aggregate and the per-device view once `now >= endsAt`, so a device that goes offline before re-posting does not keep contributing or displaying a stale day/month snapshot (`allTime` never expires). Aligned devices therefore expire together at the fleet's midnight instead of dropping out one at a time at their own local midnights. Payloads without `periodWindows` fall back to a UTC day/month comparison against `updatedAt`.

`limits` is optional for mixed-version compatibility but is ignored by current device ingest. The Hub account service refreshes managed accounts only. External sources submit measurements separately. Current agents and the desktop app do not probe local provider accounts or upload credentials. Raw OAuth credentials, access tokens, refresh tokens, and provider response bodies must never be sent.

`limits.providers[].provider` is a canonical provider ID from [the display registry](../src/shared/limitProviders.js).
`limits.providers[].accountKey` is a stable identifier. External reports use `reported:<uuid>`. Managed rows can use a hash (`sha256:…`) used to dedupe the same account across devices. `accountEmail` is the account email when available, and `accountName` is a sanitized display/profile name. Codex may additionally send `workspaceKind: "personal"` when the workspace has no provider-supplied name, allowing account-management UI to localize the Personal label without persisting translated text. `accountLabel` is the legacy provider-defined short label retained for mixed-version compatibility: older OpenCode renderers use it as the profile name, while existing providers may use it for the plan. `planLabel` is the explicit plan label (for example `Plus`, `Go`, or `Zen`) when identity and plan must be carried separately; readers fall back to `accountLabel` for payloads produced before `planLabel` existed. These fields MAY be sent to the authenticated hub so devices can identify each account and its plan. Hub ingest requires an admin, explicitly elevated legacy, or device-bound credential; the **public** stats endpoints (`publicLimits`) strip `accountKey`, `accountEmail`, `accountName`, `accountLabel`, `planLabel`, and `workspaceKind` so neither account identity nor plan labels are exposed publicly.
`limits.providers[].source` is one of `oauth`, `cli`, `web`, `rpc`, `local`, or `api`; it describes how the Hub-side provider probe obtained the result. It does not imply that a device discovered or uploaded a local account.
`limits.providers[].credentialOrigin` is `manual` for accounts created through the Hub account API. `automatic` is retained only for mixed-version records and must not be produced by the new device path.
`limits.providers[].stale` is optional and only ever `true`: the last successful measurements have aged past the reporting threshold or a later check failed, so renderers must label the values as last known rather than as a fresh measurement. Its `updatedAt` is the time those values were observed, not the failed attempt.
`limits.providers[].errorDetail` is an optional bounded diagnostic for a failed probe: an HTTP status (`HTTP 500`) or a transport code (`ECONNRESET`, `timeout`). It never contains response bodies, URLs, or credentials, and the public stats endpoints strip it.
`limits.providers[].lastAttemptAt`, `lastSuccessAt` and `nextRefreshAt` are optional ISO timestamps emitted by the Hub account service. `lastAttemptAt` is the start of the latest probe (successful or not), `lastSuccessAt` the latest successful observation, and `nextRefreshAt` the scheduler's next due time. A client may use them to explain a stale card and show the next retry without reading the owner-only accounts API; `nextRefreshAt` is a target, not a promise, so a slow probe can move it.

Local usage adapters share one collector contract: they expose client ids, source capabilities, range/history support, optional native meters, watch roots, source fingerprints, and bounded diagnostics. Qoder keeps its three-source parser behind that contract; its Global and CN clients remain separate because their profiles are separate. Windows WSL homes use the same Qoder adapter against the Linux home rather than sending Qoder ids to tokscale. WSL session days are bucketed in the **Windows host** timezone, because the scanner (`tokscale`) runs as a Windows process; a distro whose own `TZ` differs from Windows will still report against the host's calendar, consistently with the host-native clients on the same device.
`limits.providers[].balanceUsd` is an optional prepaid credit balance in USD (OpenCode Zen); `null` when the provider has no balance concept or none could be read. A genuine `0` (no remaining credit) is distinct from `null`.
`limits.providers[].balance` is an optional native-currency prepaid balance block. DeepSeek uses `{ amount, currency, todaySpend, monthSpend, allTimeSpend, trackingSince, monthSinceTracking }`: `amount` is the spendable balance in the account's own currency (e.g. `CNY`/`USD`); the spend fields are derived from locally observed paid-balance drawdown, `allTimeSpend` keeps accumulating after old daily buckets are pruned, `trackingSince` records when that local observation began, and `monthSinceTracking` is `true` until a full month of history has accrued. OpenRouter uses USD: `/key` supplies `todaySpend`, `weekSpend`, `monthSpend`, and the provider-reported lifetime `allTimeSpend`; when OpenRouter authorizes `/credits` (officially documented for Management keys), `amount` and the corresponding real Credits meter are also included. Other API keys can still report their own spend and configured key limit without inventing an account balance. MiMo may additionally send `giftBalance`, `cashBalance`, Token Plan usage fields, and `planStatus` (`active`, `expired`, `none`, or `null`). An expired MiMo Token Plan has no quota window even when its prepaid balance remains available. `null` when not applicable. DeepSeek uses `source: "api"` with an empty `windows` array (it has no rate-limit windows). OpenRouter, GLM/Z.ai, Volcengine, Qoder, Kimi, and Ollama report quota/credit windows through the same `windows` array.
`windows[].kind` is `session`, `weekly`, `billing`, `named`, or `credits`. `named` marks an allowance that is metered separately from the plan cadence and therefore carries its own bounded `label` (Codex's Luna Reserve and Spark allowances, code review, per-account individual spend limits); `credits` is a purchased credit pool reported as an absolute `remaining` amount without a percentage, because the provider never reports its maximum. `windows[].metric` is an optional stable machine-readable role; `credits` identifies the OpenRouter account-credits meter independently of its display label. `windows[].detail` is an optional bounded display-only description for a window, such as the Kimi-vs-Code composition of the single shared monthly membership meter; it must not contain credentials or raw provider response data.

Qoder usage is always tracked as two independent clients: `qodercn` for the China site (`~/.qoder-cn`, app support `QoderCN`) and `qoder` for the international site (`~/.qoder`, app support `Qoder`). Both are read by one adapter with three sources — the legacy SQLite database, the desktop `main.sqlite` message store, and the Claude-Code-style transcript tree — and any of them may contribute to a record. Main-database and transcript-derived periods, sessions, and costs carry `estimated: true` because those sources do not expose exact provider token billing; a transcript row whose `usage` block reports a positive token count is marked exact instead. The UI no longer prefixes either value with `~`. Both sites list `com.qoder.app.stable` as a `main.sqlite` candidate, so that directory is read only when the claiming site's own footprint (app-support or profile directory) is present; one installer's messages are never billed to the other client.
The transcript tree is the exception to that blanket estimate: Qoder publishes a per-request `credits` meter there (alongside `original_credits` and a `billable` flag) while leaving `input_tokens`, `output_tokens` and both cache fields at `0`, so the credit total reported in `periods.*.clientCredits` is exact and is not covered by the `estimated` flag. Only the transcript source carries it; a device whose usage came entirely from the SQLite sources reports no entry for that client rather than a zero.

`qoderDiagnostics` is an optional, bounded, non-secret map keyed by tracked client id (`qodercn`, `qoder`). Each entry reports that site's source selection, candidate/read counts, byte/event counts, last-data time, truncation, fallback, and stable failure codes. `qoderCnDiagnostics` is retained as the `qodercn` entry of that map so existing consumers keep working, but a device running both installers must be read through `qoderDiagnostics` — one field can only describe one site. Neither field ever contains transcript paths, content, cookies, account credentials, or session identifiers.

### Optional session deltas

Long-running collectors can send `X-Jiran-Session-Delta: 1` together with
`Prefer: return=minimal` on a full `POST /api/ingest`. A successful response
may include an opaque `X-Jiran-Session-Base` UUID. Only that acknowledgement
allows the collector to use `POST /api/ingest/session-delta` for the same
device and destination. Older Hubs keep receiving ordinary snapshots.
The new route has the same authentication, rate limit and gzip support.

The envelope contains `base` (the last acknowledged UUID), `digest` (unpadded
base64url SHA-256 of the UTF-8 bytes of the complete compact JSON snapshot)
and `record` (the snapshot with each supplied `today.sessions` or
`month.sessions` map expressed as an ordered list). For example, given the
previous keys A, B and C, this list keeps A and C, removes B and appends D.

```json
[[0,1],[2,1],["codex:D",{"client":"codex","sessionId":"D","totalTokens":21}]]
```

Each `[offset, count]` copies consecutive entries from the previous map in
the same period, starting at zero. Each `[key, row]` supplies a literal entry.
Keys must be unique. An empty list clears the map. An omitted map remains
omitted. All other fields, including explicit history clears and omission
counts, retain their normal meanings. The collector applies privacy settings
and the normal payload budget before computing references.

The Hub checks the reconstructed size (1 MiB), digest and existing wire
validation before ingest. The device ledger and stored baselines are unchanged
by a rejection. A missing base returns `409 session_base_missing`. An invalid
range or digest returns 400. The collector can retry once with a complete
snapshot on an incompatible route or missing base. It observes normal backoff
on authentication, throttling, transport and server failures. A blocked route
or consecutive misses suspend delta negotiation for ten minutes.

The Hub keeps only acknowledged session maps in process memory for up to ten
minutes, one set per device, with an 8 MiB and 64-device total bound. Eviction
and restart require no database changes. The upload response body is unchanged.

## `GET /api/stats`

Returns aggregate stats for the dashboard and desktop client.

Response includes:

- `staleAfterMs`, the effective Hub threshold used to recompute device and provider freshness
- `fleetTimeZone`, the Hub's configured fleet calendar (IANA name), present only when one is configured. It tells clients which calendar the `periods` day/month windows and `historyPreview` day keys belong to; clients that compute calendar presets (昨日 / 本周 / custom labels) must use it instead of their own zone, or they ask a different question than the devices answered
- `periods.today`
- `periods.month`
- `periods.allTime`
- `periods.*.clientModels` and `periods.*.clientModelCosts` for preserving model breakdowns when a tracked tool is disabled
- `periods.*.clientEstimated` is the legacy sparse per-client provenance map that used to drive the `~` marker. The UI no longer renders a marker, but the flag remains the compatibility view of the same provenance. New producers also send `periods.*.clientMeasurements`, keyed by client, with `tokens` and `costUsd` provenance (`exact`, `estimated`, or `unknown`) and optional provider-native `meters` such as `{ credits: { value, provenance } }`. Readers should prefer `clientMeasurements` and fall back to the legacy maps; the old period-level `estimated` flag remains for compatibility.
- `periods.*.clientCredits` is the legacy optional per-client map of credits consumed in the provider's own metered unit. New readers should use `clientMeasurements.*.meters`; the legacy field remains for mixed-version devices. Qoder publishes it (`qoder` and `qodercn`), and it is deliberately not folded into `costUsd` / `clientCosts`. Range answers preserve the same measurement metadata when their source supports it; history-only answers may omit native meters because the daily history format has no meter column.
- `periods.*.clientModelCredits` is the same figure at client×model grain, and `sessions.*.credits` / `sessions.*.modelCredits` at session grain. Both are exact rollups of rows the adapter already attributes per session and model — neither splits a client total across the models it used — and they exist so the `usage_events` ledger can store a credit on the same `(client, session, model)` row it already keys on. Only the client-level map is forwarded by the range endpoints; the finer maps have no consumer in a range response yet
- `periods.*.clientMeasurements` is the unified per-client measurement contract. `tokens` and `costUsd` are provenance values (`exact`, `estimated`, or `unknown`); `meters` contains provider-native units with `{ value, provenance }`. `clientEstimated`, `clientCredits`, and `clientModelCredits` remain compatibility fields during the migration.
- `periods.*.projects` for workspace-level tokens, cost, and client attribution; the same canonical folder label aggregates across devices
- `periods.today.sessions` / `periods.month.sessions` keyed by `client:sessionId` for session-level usage when tokscale exposes session groups; clients may use `lastUsedAt` for recent-first sorting and optional `projectId` / `projectLabel` for workspace-level aggregation. Absolute workspace paths stay on the collecting device and are never part of the wire shape. Synchronized clients omit the unbounded `allTime.sessions` collection and may bound `today` / `month` detail when required by the ingest limit while preserving all aggregate totals and breakdowns.
- `sessionDetailsOmitted`, when one or more synchronized devices omitted session rows to stay within the ingest limit; the aggregate contains summed `today` / `month` counts and each affected device reports its own counts
- `periodProjectsOmitted`, when a daily or monthly project rollup was itself too large to fit; the aggregate and affected devices expose omitted project counts and the client marks that period's project breakdown incomplete
- `projectsIncomplete` plus the corresponding `devices[].allTimeProjectsOmitted`, `devices[].allTimeProjectsIncomplete`, or `devices[].projectsEnabled` diagnostic
- `historyPreview.daily[].activeTimeMs`, `historyPreview.monthly[].activeTimeMs`, and `historyPreview.summary.activeTimeMs` when tokscale graph exposes session active-time metrics
- `limits.providers` aggregated by provider account
- `devices`, including each device's normalized `periods`, `receivedAt`, `osName` / `osVersion` when reported, optional `syncUploadIntervalMs`, and optional `periodWindows`; device-level `limits` are not stored or returned
- stale status for devices that have not reported recently

The top-level `limits` object is the Hub-owned account snapshot. Public
stats omit account identifiers. The Hub does not merge device-reported quota
rows because the device protocol does not accept those as authoritative.

Every JSON response is compact (no pretty-printing) and is compressed
(`br`, else `gzip`) when the client sends a matching `Accept-Encoding`. The
response carries `Vary: accept-encoding`; a client that sends none receives the
raw body with a `Content-Length`.

## `GET /api/stats/summary`

Requires the owner key. The first-paint projection of `GET /api/stats`: the same
aggregate and device list, minus the two detail collections a dashboard does not
draw. Every headline number is a reference to the value `/api/stats` already
computed, not a second measurement.

The additive `detail: "summary"` marker identifies this projection in REST and
slim SSE responses. Clients negotiating with older staged Hubs must also accept
the same projection without the marker.

Dropped relative to `/api/stats`:

- `periods.*.sessions`, `devices[].periods.*.sessions` — the session archive
- `devices[].periods.*.projects` — the per-device project rollup
- `devices[].periods.*.clientModels` / `clientModelCosts` — the per-device client×model grain
- `devices[].periods.*.clients` / `clientCosts` / `models` — the per-device breakdown maps
- `devices[].periods.*.clientEstimated` / `clientCredits` / `clientMeasurements` — per-device provenance

Device periods reduce to `totalTokens`, `costUsd`, and an `estimated` flag: the
device list and the comparison chart render a device's totals, and every
breakdown below that is device-detail material served by `GET /api/devices/:id`.

Retained: top-level `periods.*` headline totals and the full client/model/
provenance maps (`clients`, `clientCosts`, `models`, `modelCosts`,
`clientModels`, `clientModelCosts`, `clientEstimated`, `clientCredits`,
`clientMeasurements`, `projects`), every device identity and staleness field,
`limits`, `limitsAuthority`, `historyPreview`, `fleetTimeZone` (when configured),
`deviceCount`, and the `historyRevision` / `deviceHistoryRevision` invalidation
tokens.

This is the difference between a first paint measured in tens of kilobytes and
one measured in megabytes on a fleet whose devices retain hundreds of sessions
each. Clients should prefer it when `capabilities.statsSummary` is advertised and
fall back to `/api/stats` otherwise. The dropped detail is reachable through
`GET /api/devices/:id` and `GET /api/sessions`.

## `GET /api/devices/:id`

Requires the owner key. One device's full record, including the session archive
and client×model grain `/api/stats/summary` omits, so a device detail view does
not have to download every other device to render one. Returns
`{ "device": { ... } }` with the same device shape as `stats.devices[]`; an
unknown id returns `404 {"error":"device_not_found"}`. Advertised as
`capabilities.deviceDetail`.

## `GET /api/sessions`

Stats envelopes also expose additive invalidation tokens: each device may carry
`detailRevision`, and `sessionRevision` maps `today`, `month`, and `allTime` to
opaque strings. Use these instead of the fleet timestamp when caching the
corresponding detail document. They change with relevant data or window expiry,
not unrelated account/device updates; they are not counters and must not be
compared across Hub restarts. Older Hubs omit them, so clients retain their
timestamp/history-revision fallback. Authorization still applies to every read;
these tokens are not credentials or persistent browser-cache permissions.

Requires the owner key. The aggregate session list on its own, so
`/api/stats` no longer has to carry it for a screen the user may never open.
Returns `{ total, shown, sessions }`:

- `total` is the number of positive-token session rows for the requested periods
- `shown` is the number returned after the display cap (200 rows, newest first
  by `lastUsedAt`); `total > shown` means the list is capped, not complete
- `sessions[]` is the session shape from `periods.*.sessions`, plus its original
  map `key` (for component metrics) and a `period`
  field naming where the row came from (`today` / `month` / `allTime`)

The optional `period` query parameter restricts the list to one of those three.
Advertised as `capabilities.sessionList`.

When `capabilities.sessionQuery` is true, adding any of `deviceId`, `client`,
`model`, `project`, `q`, `sort`, `order`, `limit`, or `cursor` selects the
bounded query form. A request with no parameters, or only `period`, keeps the
legacy response above byte-for-byte in shape. The advanced form returns
`{ sessions, total, limit, nextCursor, period, sort, order, filters }`:

- `period` is `today`, `month`, or `allTime` (default `allTime`). These are
  overlapping snapshots; rows from different periods must never be concatenated.
- Filters are exact except `q`, a case-insensitive search over session, device,
  client, project, and model identifiers. `project` accepts its raw id, label,
  key, or the unambiguous `deviceId:projectId` form.
- `sort` is `lastUsedAt`, `totalTokens`, `costUsd`, `client`, or `messageCount`;
  `order` is `asc` or `desc`. The row key is the deterministic tie-breaker.
- `limit` is 1–200 (default 200). Pass the returned opaque `nextCursor` unchanged
  to retrieve the next page; a cursor is valid only for the same query signature.
  `total` is the filtered row count, not the page size. Each row includes `key`,
  `deviceId`, `hostname`, and nullable token-component fields when unknown.

## `GET /api/usage/analytics`

Runs an explicit, bounded aggregate over recorded usage; it never adds work to
stats/SSE frames or the collector tick. Advertised as
`capabilities.usageAnalytics`. Soft-deleted devices do not contribute.

- `startDate` / `endDate` are inclusive `YYYY-MM-DD` days, at most 370 days
  (default: the latest 30-day window). `timeZone` (alias `timezone`) is an IANA
  zone; otherwise the configured fleet zone is used, then UTC.
- `bucket` is `day`, `hour`, or `none`. `groupBy` accepts up to five comma-separated
  or repeated dimensions from `date`, `device`, `client`, `model`, `provider`,
  `project`, and `session`. Matching filter names accept repeated or
  comma-separated values, with a bounded number of values per dimension.
- `metrics` accepts `totalTokens`, `costUsd`, `messageCount`, `outputTokens`,
  `cacheReadTokens`, `cacheWriteTokens`, `unclassifiedTokens`, and `credits`
  (short aliases such as `tokens`, `cost`, and `output` are also accepted).
  Token components and costs remain `null` when their source does not provide
  them; any unknown contribution makes the corresponding aggregate unknown too.
  `coverage.costUnavailable` and `metricSemantics.costUsd.available` expose that
  state explicitly. `input_tokens` elsewhere in the API means uncached input, not
  unclassified tokens, and messages are not API request counts.
- `sort` may be a dimension, `bucket`, or metric; `order` is `asc` or `desc`.
  `limit` is at most 5,000 and `top` at most 100. `nextCursor` is an opaque
  deterministic cursor tied to the query signature. `truncated` is explicit when
  source-row, response, series, or Top-N limits discard detail.
- `source=auto` (default) prefers exact daily graph facts and uses event-derived
  rows only for uncovered partitions. `source=history` and `source=events` force
  one source. `format=csv` downloads the same rows and metadata semantics as JSON;
  spreadsheet-formula prefixes are escaped and export remains bounded.

JSON includes `source`, `bestEffort`, `sourceSelection`, `timeBasis`, `timeZone`,
requested/actual ranges, `coverage`, `totals`, `rows`, `breakdown`, `series`, and
an opaque `revision`. `tokscaleGraph` daily facts retain producer-local calendar
attribution; `usageEventsBestEffort` uses ledger recording time. The latter is a
cumulative-snapshot delta ledger, not raw requests or exact request-time history.
Missing days and unavailable components are unknown, not zero. Exact daily facts
win over event fallback for the same device/day. One-dimensional
`history.daily.perClient` / `perModel` data cannot reconstruct client×model
history; `usageDailyFacts` advertises incremental storage of that joint grain on
subsequent ingests, with no unbounded migration backfill.

## `GET /api/stats/stream`

Requires the owner key. Server-Sent Events: the Hub pushes an aggregate after
every change, so a client never polls to stay live.

- Both projections support a continuous gzip stream when the request accepts
  gzip. The Hub flushes each event and heartbeat and sends `Vary: Accept-Encoding`.
  Clients that omit the header or request `identity` receive plain UTF-8.
  Decode the response incrementally and buffer through the blank line that
  terminates each event. Transport chunks may split an event.
- The first frame is `event: snapshot`, and later frames are `event: stats` with
  `{ type: "stats", reason, stats, at }`. `reason` is one of `ingest`,
  `account-update`, `account-fingerprint`, `account-alert-acknowledged`, `quota-update`,
  `calendar`, `delete`, `rename`, `transfer`, or the generic `update`.
- **`?detail=slim` opts into the `/api/stats/summary` projection instead of the
  full `/api/stats` payload.** A frame is re-sent on every ingest broadcast, so
  the full snapshot makes each device's tick cost every subscriber megabytes. The
  slim frame keeps the headline numbers and the `historyRevision` /
  `deviceHistoryRevision` tokens, which is how a client detects that the documents
  the frame omits have moved and re-fetches them (`GET /api/devices/:id`,
  `GET /api/sessions`, `GET /api/history`).
  Without the parameter the stream is unchanged and carries the full document,
  for legacy clients. Current web and desktop hosts negotiate the slim shape.
- A mismatch can emit `event: account-alert` with `type`, `accountId` and `alertId`.
  Treat this as a hint to re-read `GET /api/accounts/alerts?state=open`. Only
  notify after the authenticated response confirms an open mismatch.
- Add `accountEvents=1` to receive lightweight events for account probes and
  acknowledgements. A mismatch sends the alert above. Other completed or
  failed probes and acknowledgements send `event: account-change` with just
  `{"reason":"account-fingerprint"}` or `{"reason":"account-alert-acknowledged"}`.
  These events carry no stats. Quota changes still produce stats frames.
  Each slow reader retains the latest snapshot and one pending invalidation
  per kind. Re-read open alerts and visible account records after reconnect.
  Clients must also accept the stats reasons from older Hubs.
- A `: hb` comment line is written on a fixed 30-second cadence purely to keep
  the connection alive; it never queries MySQL.
- Streams are bounded. At capacity the Hub answers `503` with
  `{"error":"too_many_streams"}` and a `Retry-After: 30` header rather than
  evicting an existing viewer.

Web and desktop clients report a live connection on the first stats frame.
Short disconnects retain exponential backoff until a stream delivers data and
stays open for ten seconds. The normal delay has jitter and a 30-second cap.
A server-supplied `Retry-After` can extend that wait to five minutes.
While disconnected, one fallback read can run every minute. The first read
waits eight seconds on a visible web page and one minute on desktop. Hidden
web pages skip those reads. A new live frame retires the pending fallback.

The response sets `x-accel-buffering: no` and `no-cache, no-transform` so
proxies do not coalesce frames. Behind a reverse proxy, buffer-free delivery
also requires the proxy not to buffer responses (see `JIRAN_TRUST_PROXY`
in [hub-compose.md](hub-compose.md)).

## `GET /api/history`

Requires the owner key. Returns the cross-device history rollup used by the Trends
view: `aggregateHistory()` over every stored device record, so it is the same
shape the desktop app serves locally through its own transport. Only devices
that report the optional `history` field contribute — collection is controlled by
`historyEnabled` in `src/shared/collectorConfig.js` (always on). The optional
`deviceId` query parameter returns history for only that stored device, using
the same response shape; an unknown ID returns an empty history document. This
supports the Trends page's device scope without presenting Hub-wide history as
device-specific data.

The response carries an `ETag` derived from the document's own revision (it is
built entirely from stored records, so the token is a complete identity). A
repeat read with a matching `If-None-Match` is answered `304 Not Modified` with
no body. This is what makes "re-ask for history when the stream's
`historyRevision` moves" cheap for a client that has already fetched it: it
costs a request, not a download.

## `GET /api/rates`

No authentication. Returns the display exchange rates the UI uses to render
costs outside USD: `{ ok, rates, date, source }`. `date` is the day the block was
fetched (rates refresh daily), and `source` reports whether the numbers came from
the live provider or the built-in fallback.

## External quota reporting

Set `JIRAN_QUOTA_REPORTS_ENABLED=1` on the MySQL Hub after migration
`012_hub_quota_reports.sql`. The default is off. Configure an owner key and
HTTPS. The LAN HTTP exception does not apply. Behind a TLS proxy, enable
`JIRAN_TRUST_PROXY=1` only when clients cannot reach the upstream directly
and the proxy overwrites the forwarded protocol and client address headers.
Authenticated HTTPS `GET /api/capabilities` advertises `hubQuotaReports: true`
and `quotaReportVersion: 1`. All reporting responses use `Cache-Control: no-store`.

### Owner operations

Use the normal owner key or session over HTTPS. Cookie mutations require
same-origin requests. Send JSON for creation and changes.

| Method and path | Result |
| --- | --- |
| `POST /api/quota-sources` | Creates a source and returns `{ ok, source, key }` |
| `GET /api/quota-sources` | Returns `{ ok, sources }` with key state, revision, last receipt/change time and retained, fresh and stale counts |
| `GET /api/quota-sources/:id` | Returns `{ ok, source }` |
| `PATCH /api/quota-sources/:id` | Applies supplied settings and recalculates deadlines from the original observation |
| `POST /api/quota-sources/:id/rotate-key` | Issues a replacement, including after revocation, and immediately invalidates the old key |
| `POST /api/quota-sources/:id/revoke-key` | Clears the digest and hides the source's rows |
| `DELETE /api/quota-sources/:id` | Permanently removes the source and its reports |

Create a source with `{"sourceName":"Pool A","sourceKind":"account_pool"}`.
Only `sourceName` is required (up to 64 characters). Optional settings are
`sourceKind` (`custom` by default, `account_pool` or `quota_checker`),
`enabled` (true), `accountLimit` (64, range 1–512), `staleAfterSeconds`
(900, range 60–86400) and `expireAfterSeconds` (86400, range 900–604800,
strictly greater than the stale threshold). Disabling blocks writes and
hides existing rows. Re-enabling shows unexpired rows with a configured key.
Only create and rotate return `key`. Save it directly in the reporter's
secret store. It cannot be recovered from the Hub.

### Submit observations

Send `POST /api/quota-reports` with exactly one
`Authorization: JiranQuota <key>` header and `Content-Type: application/json`.
Omit cookies, operator/session headers, query parameters and source selectors.
The key only authorizes writes to its issuing source. Replace the illustrative
timestamps with the actual UTC observation times.

```json
{
  "schemaVersion": 1,
  "accounts": [
    {
      "externalId": "slot-001",
      "provider": "codex",
      "displayName": "Worker 01",
      "planLabel": "Plus",
      "observedAt": "2026-12-27T08:30:00.000Z",
      "windows": [{"kind":"session","usedPercent":25,"windowMinutes":300}]
    },
    {
      "externalId": "slot-002",
      "provider": "deepseek",
      "observedAt": "2026-12-27T08:30:00Z",
      "balance": {"amount":0,"currency":"CNY"}
    }
  ]
}
```

- Submit 1–100 unique accounts. Use a canonical `provider`, a case-sensitive
  opaque `externalId` matching `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` and a UTC
  `observedAt` with a Z suffix and up to three fractional digits. Observations
  may be up to one hour old or two minutes ahead and must be unexpired.
  Use UUIDs or short pool slots. The Hub rejects long opaque sequences,
  recognizable credentials, credential-like words (including `token`,
  `bearer`, `secret`, `password`, `cookie`, and `api key`), email addresses,
  URLs and control characters. Optional `displayName` and `planLabel` are
  non-personal aliases up to 64 and 32 characters. Never submit provider
  identifiers, personal data, credentials, diagnostics or raw responses.
  Unknown fields are rejected.
- `status` defaults to `ok` and requires a measurement. Use `unavailable`
  without measurements for a failed check. Failure preserves the last
  successful reading and deadlines. Without a success the first failure
  anchors visibility, and the UI shows no meter.
- Each of up to eight windows has `kind` (`session`, `weekly`, `billing`,
  `named`, `credits`) and one measurement shape. Use `usedPercent` (0–100),
  `used` and `limit`, `remaining` and `limit`, or `remaining` alone for
  absolute credits. Amounts are numbers from 0 through 10¹². Limits must
  be positive and at least the measured amount. Optional fields include
  `label` (short ASCII alias required for named windows), `resetsAt` (UTC),
  `windowMinutes` (1–525600) and `metric` (only `credits`). A `balance`
  accepts only `amount` and `currency` (`USD` or `CNY`). Do not also supply
  a credits window for that balance.
- A successful transaction returns HTTP 200 with `ok`, `schemaVersion`,
  `receivedAt`, `summary` (received, created, updated, unchanged, outdated)
  and `results` (zero-based index and outcome). Identity is source, provider
  and external ID. A newer attempt replaces the snapshot. Older attempts
  are ignored. Retry the identical batch with the original timestamps.
  Different content at the same time rejects the entire batch with 409
  `observation_conflict`. Omitted accounts remain unchanged.
- Limits are 256 KiB uncompressed JSON, ten seconds per body, one concurrent
  write and 30 requests or 1,000 observations per minute per source. The Hub
  allows eight sources, 512 retained reports and 2 MiB of projected reports.
  Expired rows count toward capacity until hourly cleanup removes them in
  batches of 100 after seven days. Capacity failures return 409
  `source_capacity_exceeded`. An invalid key returns 401. Invalid JSON or
  version returns 400, invalid fields 422 with up to 20 redacted issues,
  and oversized or compressed bodies 413 or 415. Honor `Retry-After` on 429
  and retry 408 or 503 with backoff.

### Reading reports and rollback

Full and summary stats and both SSE shapes include reported rows only in
`limits.providers`. Their `accountId` and `accountKey` use the same stable
`reported:<uuid>` identity. The external ID stays private. The acquisition
`source` is `api` and the optional `reporting` object supplies `sourceId`,
`sourceName`, `sourceKind`, `receivedAt`, `staleAt` and `expiresAt`.
`updatedAt` is the successful measurement time, nullable before first success.
Use updated clients for source grouping, filtering and offline expiry.
Older clients may display readings without attribution. Refresh actions
apply to Hub-managed accounts only. Reports never feed usage or pricing.

To stop reporting, turn off the switch and restart the Hub. Keep migration
012 unchanged in rollback builds. The migration runner rejects missing or
modified applied migrations.

## Hub account management

These routes require the owner key. `GET /api/accounts` also requires the owner key
and returns account metadata plus the current normalized quota snapshot; it
never returns the stored credential.

### `GET /api/accounts`

Returns `{ "authority": "hub", "providers": [...], "accounts": [...] }`.
Each account includes its `id`, provider, display fields, status, refresh
timestamps, identity metadata, and `limits`; credential material is omitted. A
record read by the owner also carries `credentialConfigured` (whether a usable
credential is still stored, derived without echoing a value) and, when present,
`credentialMetadata` — the non-secret subset (`accountId`, `endpoint`,
`enterpriseHost`, `site`, `region`, …) a client may display.

### `POST /api/accounts`

Adds a manually supplied account, probes it immediately, encrypts its credential
in the Hub database, and schedules refreshes. Request body:

```json
{
  "provider": "qoder",
  "name": "work",
  "label": "Work account",
  "credential": { "cookie": "<provider credential>" }
}
```

The credential shape is provider-specific and is never echoed in the response.

### `PATCH /api/accounts/:id`

Updates `name`, `label`, or `enabled`. Supplying `credential` replaces the
encrypted credential and performs an immediate probe.

### `POST /api/accounts/:id/refresh`

Performs an immediate Hub-side quota refresh and returns the sanitized account.

### `DELETE /api/accounts/:id`

Deletes the account, its encrypted credential, and its stored quota snapshot.

### `DELETE /api/accounts/:id/credential`

Requires the owner key. Clears the account's stored credential while keeping the
account, its name/label/enabled state, and its identity; the status becomes
`notConfigured` and the published snapshot is emptied. No provider probe runs —
an empty credential can only fail, and turning a deliberate clear into a 4xx
would leave the account in an undetermined state. Use this before re-authorizing
the same account.

### `POST /api/accounts/oauth/start`

Requires the owner key. Begins the Hub-side OAuth sign-in for a provider whose
flow can be completed without a device-local login (`codex`, `antigravity`).

Body: `{"provider":"codex"}`.

Returns `{"ok":true,"sessionId","authUrl","provider"}`. The caller opens
`authUrl` in a browser, completes the provider sign-in, and pastes what the
provider hands back into the exchange call below. The session carries the PKCE
verifier and `state` in memory only and expires after 10 minutes.

### `POST /api/accounts/oauth/exchange`

Requires the owner key. Exchanges the authorization result for a credential,
stores it encrypted, and adds the account in one step — or, when `accountId` is
present, replaces that existing account's credential in place and keeps the
account (`200` instead of `201`). The in-place form is what the edit surface uses,
so re-authorizing a `codex` or `antigravity` account cannot create a duplicate.

Body: `{"sessionId","redirectUrl","name"?,"label"?,"accountId"?}`.

`redirectUrl` is deliberately permissive, because providers hand the user one of
three shapes: a full callback URL, a schemeless URL or bare query string, or a
bare authorization code (Google's Antigravity page shows a code with a copy
button and never puts it in the address bar). Missing `sessionId` or
`redirectUrl` returns `400 {"error":"invalid_params"}`; an unusable paste returns
`400 {"error":"code_missing"}` with a hint naming the accepted shapes.

`name` defaults to a generated `<provider>-<stamp>`; the response is the same
redacted account record as `POST /api/accounts`. A same-identity collision with a
*different* account still returns `account_duplicate`; the edited account's own
identity never conflicts with itself.

## `GET /api/devices`

Returns normalized records for all stored devices.

## `GET /api/pricing`

Requires the owner key. Returns manual pricing rules only as `{ "pricing": [...] }`; rules are scoped by the tuple `(model, deviceId, client, provider)`. Each entry has:

- `id`
- `model`
- `deviceId`, `client`, `provider` — always present; `""` means wildcard/any
- `inputPricePerMillion`, `outputPricePerMillion`, `cacheReadPricePerMillion`, `cacheWritePricePerMillion`
- `source` — always `"manual"`
- `updatedAt`

Manual pricing is the only supported pricing source in the Hub: upstream pricing fetch has been removed (`src/hub/pricing-upstream.js`, `POST /api/pricing/:model/fetch-upstream`, `POST /api/pricing/fetch-upstream-all`, and `TOKSCALE_PRICING_CATALOG_URL` no longer exist; those POST routes return `404`). The web, Android and iOS clients no longer offer "Refresh all" or "Fetch upstream" actions.

Rows written by older versions with `source = "tokscale_upstream"` are preserved by migration `010_scoped_model_pricing.sql` but are omitted from `GET /api/pricing` and ignored by ingest lookups; no data is deleted.

## `PUT /api/pricing`

Requires the owner key. Creates or replaces a scoped manual rule. Body:

```json
{
  "model": "claude-sonnet-4-6",
  "deviceId": "macbook",
  "client": "claude",
  "provider": "anthropic",
  "inputPricePerMillion": 3,
  "outputPricePerMillion": 15,
  "cacheReadPricePerMillion": 0.3,
  "cacheWritePricePerMillion": 3.75
}
```

`model` and the four prices are required; each price must be a non-negative per-million number. `deviceId`, `client` and `provider` are optional — omitted or empty fields are stored as `""` (wildcard). Returns `{ "ok": true, "pricing": {...} }` with the stored rule.

## `PUT /api/pricing/:model`

Legacy form kept for global manual rules: creates or replaces the empty-scope rule `(model, "", "", "")` for a model. All four non-negative per-million values are required:

```json
{
  "inputPricePerMillion": 2.5,
  "outputPricePerMillion": 10,
  "cacheReadPricePerMillion": 0.25,
  "cacheWritePricePerMillion": 3.75
}
```

## `DELETE /api/pricing`

Requires the owner key. Deletes the exact manual rule named by the query string:

```http
DELETE /api/pricing?model=claude-sonnet-4-6&deviceId=macbook&client=claude&provider=anthropic
```

Omitted or empty scope parameters match the wildcard `""` at that position. Returns `{ "ok": true, "deleted": true }` when a rule was removed and `{ "ok": true, "deleted": false }` when none matched.

## `GET /api/pricing/suggestions`

Requires the owner key. Returns observed `(deviceId, client, provider, model)` tuples from `usage_events`, `usage_daily_facts`, and device snapshots:

```json
{
  "suggestions": [
    { "deviceId": "macbook", "client": "claude", "provider": "anthropic", "model": "claude-sonnet-4-6" }
  ]
}
```

## Ingest pricing precedence

For an ingested event `(deviceId, client, provider, model)`, a missing or `NULL` provider is treated as `""`. The Hub resolves the first matching manual rule in this order:

1. `(deviceId, client, provider, model)`
2. `(deviceId, client, "", model)`
3. `("", "", provider, model)`
4. `("", client, "", model)`
5. `("", "", "", model)`

When a rule matches, the Hub copies its four price values, `source`, snapshot timestamp and computed `costUsd` into the event row (a manual rule records `pricingSource: "manual"`). When no rule matches, the event keeps the collector/tokscale cost from the payload and records `pricingSource: "payload_fallback"`; the Hub never silently writes a zero cost. Later changes to `model_pricing` do not alter historical events: ingest-time snapshots stay as recorded (there is no backfill or recompute).

Migration `migrations/010_scoped_model_pricing.sql` adds `device_id`, `client` and `provider` (`VARCHAR`, `NOT NULL DEFAULT ''`) to `model_pricing` and replaces the unique key with `uq_model_pricing_scope` over `(model, device_id, client, provider)`. Because the full four-column width exceeds InnoDB's 3072-byte utf8mb4 index-key limit, the key covers a provider prefix (191 characters) while indexing the other columns in full. Existing rows keep their global meaning through the empty-string defaults; no data is rewritten or deleted.

## `DELETE /api/devices/:id`

Requires the owner key. Removes the device from visible stats. The Node/MySQL Hub keeps its ingest baseline and immutable event ledger as a tombstone, so re-ingesting the same identity does not duplicate historical usage.

## `POST /api/devices/:id/rename`

Requires the owner key. Body: `{"deviceId":"new-id"}`. Atomically moves the current record and measurement identity to the new ID; the Node/MySQL Hub also moves its baseline, ledger, and session rows. Returns `409 target_exists` rather than merging two identities.

For the Docker Compose Hub, device identity is deployment configuration rather than a user credential. Change the client's Device ID, call the rename endpoint, and verify one successful upload before resuming normal collection.

## `POST /api/devices/:id/transfer`

Requires the owner key. Body: `{"targetDeviceId":"existing-id"}`. Moves the source device's entire recorded history onto the target device, which must already exist (`404 target_not_found` otherwise). Inside one transaction the Node/MySQL Hub moves the source's `usage_events` rows wholesale, additively merges its `sessions` rows into the target's per (client, session) totals, and additively merges the target's period snapshots (today / month / allTime) and history document with the source's.

The source device keeps its identity and keeps recording normally. Its display snapshot is cleared and its ingest baseline is pinned to the pre-transfer cumulative counters with a `transferred` marker, so its next upload books only genuinely new usage — both in the event ledger and in the display aggregate. Repeated cumulative reports that contain no new usage change nothing.

Returns `400 same_device` when the source and target match. The transfer is the one operation where the ingest baseline intentionally diverges from the display snapshot; a regular ingest keeps them identical.

## `GET /api/usage/range`

Query a client/model token & cost aggregate for a custom calendar range. Desktop (hub mode) and Android both call this endpoint so custom-range totals stay aligned. This endpoint is implemented by the Docker Compose Node/MySQL Hub.

Legacy Instant bounds (still supported):

- `from` — inclusive lower bound (ISO-8601 timestamp)
- `to` — exclusive upper bound (ISO-8601 timestamp)

Preferred query parameters (local calendar days, same family as day/month tabs and tokscale `--since`/`--until`):

- `startDate` / `endDate` — inclusive `YYYY-MM-DD` bounds (aliases: `since` / `until`)
- `startHour` / `endHour` — optional `0–23` (defaults `0` / `23`). Hours are accepted for UI labels and future precision, but **totals are day-rounded**: the hub sums whole local days in `[startDate, endDate]`.

Daily responses also report `coverage.dailyFrom`, `dailyTo` and `head` (`not-needed`, `ledger` or `missing`). A missing prefix means the total may be incomplete. The ledger prefix stops before the first daily bucket in the reporting time zone.

Callers should send **both** the day keys and the instants they name. The hub aggregates `history_daily` on the caller's `startDate`/`endDate` labels — which is what makes the window correct when the browser and the hub host sit in different timezones — and filters the `usage_events` ledger / head fill on the caller's absolute `from`/`to`. When only `from`/`to` are provided (legacy callers, e.g. a cached client bundle), the hub maps them to inclusive calendar day keys in a valid IANA `tz` when one is supplied, else in the Hub's calendar (`fleetTimeZone` when configured, otherwise the hub host's zone). `to` is exclusive, so the last included day is the calendar day of `to - 1ms`. The host-clock fallback is correct for same-zone callers.

Response:

```json
{
  "from": "2026-07-20T00:00:00.000Z",
  "to": "2026-07-21T00:00:00.000Z",
  "startDate": "2026-07-20",
  "endDate": "2026-07-20",
  "startHour": 0,
  "endHour": 23,
  "source": "history_daily",
  "totalTokens": 12345,
  "costUsd": 1.23,
  "clients": { "codex": 8000 },
  "clientCosts": { "codex": 0.8 },
  "models": { "gpt-5": 12345 },
  "modelCosts": { "gpt-5": 1.23 },
  "clientModels": { "codex": { "gpt-5": 8000 } },
  "clientModelCosts": { "codex": { "gpt-5": 0.8 } }
}
```

`source` preference:

1. **`history_daily`** (primary) — sum device `history.daily` rows whose `date` keys fall in the inclusive range. History dates are local `YYYY-MM-DD` keys from the tokscale graph (same scan family as trends / day-month rollups). Do **not** attribute custom-range totals from session timestamps.
2. **`usage_events`** (fallback only) — used when no overlapping history day exists for the window. The event ledger can mis-date first-ingest / counter-reset dumps via `lastUsedAt`, so it must not win over history.

`clientModels` / `clientModelCosts` are populated for the `usage_events` path; the `history_daily` path fills per-client and per-model maps from daily rollups when present, and may leave nested client→model maps empty.

## Hub storage management

Only authenticated HTTPS owners on a MySQL Hub receive `hubStorage: true` from `GET /api/capabilities`. Session mutations require same-origin requests. The [retention guide](USAGE_STORAGE.md) describes precision, backups and recovery.

- `GET /api/storage` returns `policy`, estimated `bytes` (total, raw, rollups), `job` (running, processed, lastRunAt, error) and UTC process-day `diagnostics` (written, filteredZero, precisionNoise, costOnly, byDevice).
- `PUT /api/storage` saves a complete policy and returns the same shape. For example, `{"enabled":true,"rawDays":30,"hourlyDays":180,"includeDeleted":true}` schedules daily compaction. The initial policy has enabled set to false.
- `POST /api/storage/preview` accepts the same policy including unsaved drafts. It returns estimated `rawRows`, `hourlyRows`, `estimatedBytes` and a short-lived `token`. This does not schedule work.
- `POST /api/storage/run` accepts `{"token":"<preview token>"}` for the latest preview of the saved, enabled policy. Returns 202 and `{"ok":true}`. Poll the GET endpoint for completion. Invalid policies return 400. Stale previews, disabled retention and concurrent manual runs return 409.

Event queries that require discarded precision may return 422 with `usage_precision_unavailable`.

### Account directory

On an authenticated HTTPS connection, check `accountDirectory` in the
capabilities grant. Older Hubs still use `GET /api/accounts`. The latter
remains exclusively for accounts with Hub-managed credentials.

- `GET /api/account-directory` returns `{ok, authority, providers, accounts}`.
  Each item adds `origin` (managed or reported), `displayName`, `sourceName`,
  `preferences`, `alerts`, `modelChecks` and per-item `capabilities` (editCredential,
  modelCatalog, runFingerprint, editSchedule, manualModel). Use the same
  displayName in the quota card. Sources disabled or revoked are hidden.
  Expired accounts are archived. Use `?includeArchived=1` to include them.
- `GET /api/account-directory/:id` returns one item. The ID is opaque.
  A reported ID is stable across display name changes and snapshot cleanup
  for the same source, canonical provider and case-sensitive external ID.
  Use an opaque persistent member ID even during outages. Never match by
  name or email. Each source reserves up to 4096 identities including archives.
  Deleting the source removes its identities, preferences and observations.
- `PATCH /api/account-directory/:id/preferences` accepts a partial object.
  For example, `{"alias":"Studio","notifyStale":true}` changes two fields.
  The response includes the merged `preferences`. Alias and group default
  to empty strings (64 characters each), note to empty (256), notifyMismatch
  to true, notifyStale and notifyLowQuota to false. quotaIntervalMinutes
  defaults to 0 (Hub cadence). Only managed accounts can set 5 to 10080.
  Rate-limit backoff still applies. Alerts include low_quota (95% used),
  stale, mismatch and degraded. These settings never confer control of a
  reporter or modify a provider credential.

### Account model discovery

For a directory member advertising modelCatalog, use authenticated HTTPS
`GET /api/accounts/:id/models`. The response is
`{"ok":true,"models":["model-a","model-b"],"stale":false}`. Use
`?refresh=1` for an explicit reload. The Hub shares simultaneous reads,
limits upstream refreshes to once per 15 seconds per account revision and
caches the sanitized list for 15 minutes. A failed refresh can return a
stale list for up to 24 hours within that revision. No list request calls
a generation method. A catalog lists candidates, not a guarantee of access.
API channels with manualModel may accept a user-supplied ID.

Use protocol `codex_cli` for Codex and `antigravity` for Antigravity.
Both use fixed destinations and the existing Hub OAuth renewal path.
A confirmed run issues one generation request per selected model.
A missing response model remains unknown. Preserve custom expected models
and accepted aliases on edit. New selections default to their requested ID.
The schedule accepts an integer interval of 30 to 10080 minutes or a daily
time with an IANA time zone. Saving a configuration does not run a manual check.

### External account reports (v2)

Enable the existing external quota service. The owner grant advertises
`accountReportVersion: 2` separately from `quotaReportVersion: 1`. Submit
`POST /api/account-reports` with the same HTTPS-only, source-scoped
JiranQuota authorization, strict JSON, limits and retry semantics as v1.
Existing `POST /api/quota-reports` clients remain unchanged.

```json
{"schemaVersion":2,"accounts":[{
  "externalId":"member-003","provider":"codex","displayName":"Studio",
  "state":"active","models":["model-a"],
  "quota":{"observedAt":"2026-12-30T10:00:00Z","windows":[{"kind":"weekly","usedPercent":32}]},
  "modelChecks":[{"requestedModel":"model-a","reportedModel":"model-a","kind":"capability",
    "status":"match","confidence":0.96,"samples":3,"samplesExpected":3,
    "checkedAt":"2026-12-30T09:58:00Z","expiresAt":"2026-12-31T09:58:00Z"}]
}]}
```

Use current UTC timestamps. Supply quota (v1 measurement fields) or one
to ten model checks, one per requested ID. Optional state (active, disabled,
cooldown, exhausted or unknown) and models (up to 100 IDs) describe the
account at observedAt, defaulting to quota.observedAt. They are a separate
snapshot. Each model has its own checkedAt and expiresAt (up to 30 days).
Kind is identity by default, availability or capability. Status is match,
mismatch, degraded, unknown, unavailable or disabled. Optional confidence
is 0–1. Optional samples and samplesExpected are nonnegative integers.
nextCheckAt is UTC. Allowed reasonCode values are auth_disabled,
fingerprint_match, fingerprint_mismatch, insufficient_samples, cooldown,
quota_exhausted, upstream_error and unknown. Omit raw responses and reasons.
Disabled accounts do not raise new directory alerts. A missing check is
unknown. The Hub never charges, schedules or executes checks for reported
members. These are reporter assertions, separate from Hub-verified alerts.

Order by observation time per measurement, ignore older data, replay
identical timestamps idempotently and reject conflicting observations
atomically. A fresh quota never extends a model result. Directory reads
return up to ten current checks with expired results marked. Owner-only
`GET /api/account-directory/:id/history` returns the last 50 accepted
changes in modelChecks, with their original statuses. Source revocation
hides this history. Keep archived IDs when moving or renaming a member.

The optional Python 3 adapter `scripts/account_report.py` accepts pool
status JSON on stdin, using the accounts map, externalId and an optional
displayName per member. Assign IDs in the reporter's private persistent
inventory. Never send an email, account filename or provider identifier.
By default the adapter only prints the v2 JSON. With a private inventory,
each input key must have an explicit binding. Missing and duplicate IDs
abort the entire batch. The inventory is a JSON object like
`{"slot-a":{"externalId":"member-003","displayName":"Studio"}}`.
For existing accounts preserve the verified v1 externalId for the same
source and provider. Move the binding when renaming a slot, and allocate
a new ID when replacing its owner. Never infer continuity from labels.

```sh
python3 -B scripts/account_report.py --inventory "$INVENTORY" < "$STATUS"
```

To submit after checking the mapping and upgrading the Hub, add
`--submit-config "$CONFIG"`. The private configuration must contain the
HTTPS origin in `hubUrl` and a JiranQuota source key in `key`. Protect
both files with owner-only permissions. Submission makes a single POST,
follows no redirects and prints only the accepted count. No provider
credentials are needed. Split large inputs before submission (100 members
and 256 KiB per request). Keep the previous v1 timer stopped while testing
v2 submissions. Restore it to roll back, keeping the same IDs and source.
