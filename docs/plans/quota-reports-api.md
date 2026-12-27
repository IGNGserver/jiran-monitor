# 计然 Jiran Hub — External Quota Reporting API

**Approved design · v1**

| Item | Value |
|---|---|
| Repository | `IGNGserver/jiran-monitor` |
| Release baseline | `v1.18.1` · `6a96b322` |
| Additional baseline inspected | Locally available `origin/main` · `3ae4041f` |
| Feature | External submission of accounts with quota results |
| Primary surfaces | Hub API, existing Quota views, Overview and widgets |
| Status | Approved with the recommended defaults in §20 |

---

## 1. Executive summary

Introduce **external quota reporting** (外部额度上报) as a second way for an account to appear in Jiran's existing quota views.

Today, Jiran Hub manages provider accounts, stores their encrypted credentials and periodically retrieves quota information. With this feature, an external program can retrieve quota information independently and submit only the resulting measurements.

Jiran never needs access to those accounts' provider credentials.

An account pool, for example, could periodically submit the remaining session and weekly quotas of 50 accounts. They would appear alongside existing Hub-managed accounts, with their origin clearly identified.

### Recommended decisions

| Area | Recommendation |
|---|---|
| Storage | Separate source and reported-account tables |
| Integration | Combine both account types when producing the Hub's top-level `limits` summary |
| Submission | One batch endpoint supporting 1–100 accounts |
| Authentication | Dedicated, revocable, write-only keys scoped to individual sources |
| Account identity | Source + provider + external account ID |
| Updates | Idempotent snapshot replacement, ordered by observation time |
| Freshness | Stale after 15 minutes by default, hidden after 24 hours |
| Display | Existing provider sections, nested source groups, source filter and freshness indicators |
| Management | Owner-only source management API in v1, no dedicated management UI initially |
| Billing | Complete isolation from usage, pricing, cost and device ingestion |
| Compatibility | Additive API and MySQL changes, existing clients retain basic display compatibility |

The central architectural decision is to **share the quota presentation model while keeping account collection and external reporting independent**.

---

## 2. Current repository assessment

### 2.1 Existing architecture

The current repository already provides most of the required read and presentation infrastructure.

| Component | Current responsibility | Relevance |
|---|---|---|
| `migrations/004_hub_accounts.sql` | Account metadata, encrypted credentials, snapshots and audit records | Establishes the existing managed-account domain |
| `src/hub/accountService.js` | Account creation, credential validation, probing, scheduling and retries | Should remain responsible exclusively for managed accounts |
| `src/hub/repository.js` | MySQL persistence, transactions and account snapshot access | Provides existing database conventions |
| `src/hub/server.js` | Authentication, HTTP routing, stats caching, SSE and Hub lifecycle | Integration point for reporting and combined quota reads |
| `src/shared/hubAuth.js` | Single-operator authentication policy | Must remain isolated from reporting keys |
| `src/shared/hubSessions.js` | Revocable operator sessions and cookies | Reusable for owner-side source management |
| `src/shared/hubRateLimit.js` | Bounded fixed-window rate limiting | Reusable for reporting limits |
| `src/shared/limits.js` | Canonical quota normalization | Reusable after strict input validation |
| `src/shared/limitProviders.js` | Shared provider IDs and window metrics | Canonical provider allowlist |
| `src/shared-ui/core/data.js` | Converts normalized providers into quota cards | Main frontend data integration point |
| `src/shared-ui/views/limits.js` | Provider groups, quota rows, health summaries and filters | Main display surface |
| `src/shared-ui/views/accounts.js` | Credentialed account management | Preserve its existing responsibilities |

### 2.2 Existing quota flow

```mermaid
flowchart LR
    A[Managed account] --> B[Encrypted credentials]
    B --> C[Hub account service]
    C --> D[Provider probe]
    D --> E[Managed quota snapshot]
    E --> F[Hub limits summary]
    F --> G[Stats REST and SSE]
    G --> H[Web and Electron]
    G --> I[Android and iOS]
```

The Hub already owns the authoritative quota summary.

`accountService.getLimitsSummary()` reads stored account snapshots and returns a normalized structure containing `updatedAt`, `refreshMs` and `providers`.

`server.js` obtains that summary through `getLimits()` and attaches it to the stats document through `computeStatsBundle()`.

The existing read paths include:

- `GET /api/stats`
- `GET /api/stats/summary`
- `GET /api/stats/stream`
- Slim SSE streams used by staged-loading clients

All four can carry reported accounts without introducing a separate client fetch.

### 2.3 Important constraints discovered

#### Device ingestion cannot serve as the reporting API

The existing `/api/ingest` handler explicitly removes submitted `limits` before merging device records. It retains `limitsOnly` handling for mixed-version compatibility.

Device ingestion also participates in usage-event generation, pricing, device identity and historical aggregation.

Reintroducing quota writes there would undermine an established product boundary and create unnecessary coupling.

#### Existing account creation requires credential handling

`accountService.addAccount()` validates provider support and credentials and performs a provider probe. The service also schedules subsequent refreshes and handles credential renewal.

Reported accounts have no valid reason to participate in those operations.

#### The current `source` property has established semantics

`src/shared/limits.js` recognizes these provider source values:

```text
oauth
cli
web
rpc
local
api
```

They describe how a quota reading was obtained. They do not represent the identity of an external reporting system.

There is also a separate window-level `source` field with its own normalization rules.

External source identity therefore needs a dedicated field.

#### Authentication is currently single-operator

`src/shared/hubAuth.js` exposes one internal authenticated scope. Owner credentials and valid sessions represent the operator.

Historical viewer and device-ingest credential settings are retained for migration diagnostics. They do not provide independently authorized principals.

Giving an external account pool the operator credential would grant substantially more access than its reporting function requires.

#### Quota caching requires explicit expiry handling

The Hub's limits cache is generation-based. Its lifetime is independent of the short-lived stats envelope cache.

A reported account cannot become stale reliably through a timestamp check performed only when a report arrives. The system needs an explicit mechanism to update cached quota state when time passes.

---

## 3. Goals and scope

### 3.1 Goals

1. Allow an external program to create or update a quota-only account through an authenticated HTTP request.
2. Accept normalized quota measurements without provider credentials.
3. Preserve independent identities for accounts reported by different sources.
4. Display reported accounts in existing quota surfaces.
5. Clearly communicate who supplied each reading and when.
6. Make retries safe.
7. Prevent old observations from overwriting newer measurements.
8. Keep reported accounts completely outside credential management, provider probing and usage accounting.
9. Support bounded batch ingestion for account pools.
10. Preserve the existing single-operator Hub model.

### 3.2 Non-goals for v1

- Importing provider credentials, cookies or authorization state.
- Logging into external account pools.
- Allowing the Hub to refresh an externally reported account.
- Running user-provided scripts or accepting executable expressions.
- Fetching arbitrary URLs supplied by a reporter.
- Introducing additional user roles or multi-tenant Hub access.
- Recording historical quota time series.
- Calculating usage or monetary cost from changes in reported quota.
- Automatically matching reported accounts to existing managed accounts.
- Implementing arbitrary third-party provider schemas.
- Synchronizing account membership through implicit deletion.

---

## 4. Proposed architecture

### 4.1 Two independent collection paths

```mermaid
flowchart TB
    subgraph Existing["Existing Hub-managed accounts"]
        MA[Managed account]
        MC[Encrypted credential]
        MP[Provider probe and scheduler]
        MS[Managed snapshots]
        MA --> MC --> MP --> MS
    end

    subgraph External["External quota reporting"]
        EX[External account pool or checker]
        RA[Source-scoped reporting authentication]
        RV[Strict quota report validation]
        RS[Reported account snapshots]
        EX --> RA --> RV --> RS
    end

    MS --> Q[Combined Hub limits summary]
    RS --> Q

    Q --> REST[Full and summary stats]
    Q --> SSE[Full and slim SSE]

    REST --> UI[Existing quota surfaces]
    SSE --> UI
```

Only sanitized, normalized quota data meets at the combined read boundary.

### 4.2 Account categories

| Capability | Hub-managed account | Externally reported account |
|---|---|---|
| Display quota | Yes | Yes |
| Display reset windows | Yes | Yes |
| Source grouping | Hub-managed | Named external source |
| Store provider credentials | Encrypted | Never |
| Hub provider requests | Yes | Never |
| Automatic Hub refresh | Yes | Never |
| Manual provider refresh | Yes | Never |
| OAuth reauthorization | Where supported | Never |
| External snapshot updates | No | Yes |
| Staleness | Probe and retry state | Observation age |
| Included in usage accounting | No direct quota-derived usage | No |

Jiran remains the authoritative publisher of the combined quota view. The individual measurements have clearly identified origins.

---

## 5. Data model

### 5.1 Storage alternatives

| Option | Benefits | Drawbacks |
|---|---|---|
| Reuse `hub_accounts` and `hub_account_limits` unchanged | Minimal schema changes | Credential assumptions, refresh attempts, misleading management controls and fragile account identity |
| Extend `hub_accounts` with an account-type discriminator | Unified account table | Requires changes throughout credential validation, scheduling, account management and future account operations |
| Separate external sources and snapshots | Strong isolation, simple upserts, minimal changes to existing managed-account behavior | Requires a small additional repository and a combined read projection |

**Recommendation: separate external source and snapshot tables.**

Migration `004` separates credentials from snapshots physically, which makes reuse plausible. However, the account service still treats accounts as managed entities.

A separate reporting domain makes the no-credentials guarantee substantially easier to maintain and test.

### 5.2 Proposed migration

Add:

```text
migrations/012_hub_quota_reports.sql
```

The inspected baseline currently ends at `011_hub_model_fingerprints.sql`.

The implementation must recheck the remote default branch before reserving `012`, since this is a collaborative repository.

### 5.3 Table `hub_quota_sources`

One record represents one independently authorized reporting system.

| Column | Proposed type | Purpose |
|---|---|---|
| `source_id` | `CHAR(36)` ASCII binary | Server-generated UUID, primary key |
| `source_name` | `VARCHAR(64)` | Operator-controlled display name |
| `source_kind` | `VARCHAR(32)` ASCII | Reporting system category |
| `enabled` | `BOOLEAN` | Administrative enablement |
| `key_id` | `CHAR(36)` ASCII binary | Public lookup identifier for the current reporting key |
| `key_digest` | `BINARY(32)` nullable | Digest of the randomly generated reporting secret |
| `key_version` | `INT UNSIGNED` | Rotation and authorization revision |
| `stale_after_seconds` | `INT UNSIGNED` | Source-specific freshness threshold |
| `expire_after_seconds` | `INT UNSIGNED` | Source-specific visibility lifetime |
| `account_limit` | `INT UNSIGNED` | Maximum retained account count for the source |
| `last_report_at` | `DATETIME(3)` nullable | Latest accepted report receipt |
| `last_updated_at` | `DATETIME(3)` nullable | Latest effective snapshot change |
| `created_at` | `DATETIME(3)` | Creation time |
| `updated_at` | `DATETIME(3)` | Administrative modification time |
| `revoked_at` | `DATETIME(3)` nullable | Key revocation time |

Indexes:

- Primary key on `source_id`.
- Unique index on `key_id`.
- Index on `enabled, source_id`.

Recommended source kinds:

```text
account_pool
quota_checker
custom
```

Source kind affects labeling and operational diagnostics only.

The operator controls source metadata. A reporting program cannot rename itself, modify its category or claim another source's identity.

#### Source grouping

Use `sourceId` as the stable grouping key and `sourceName` as the display label.

For v1, a source is also its own display group. A separate `groupLabel`, group hierarchy or arbitrary tags would add configuration without improving the primary account-pool workflow.

A future release could introduce an optional owner-controlled group above multiple sources.

### 5.4 Table `hub_quota_reports`

One record represents the latest accepted observation of one external account.

| Column | Proposed type | Purpose |
|---|---|---|
| `report_id` | `CHAR(36)` ASCII binary | Stable server-generated row identity |
| `source_id` | `CHAR(36)` ASCII binary | Foreign key to `hub_quota_sources` |
| `provider` | `VARCHAR(64)` ASCII binary | Canonical quota provider ID |
| `external_id` | `VARCHAR(64)` ASCII binary | Stable opaque identifier assigned by the reporter |
| `display_name` | `VARCHAR(64)` | Optional sanitized account alias |
| `plan_label` | `VARCHAR(32)` | Optional sanitized plan name |
| `status` | `VARCHAR(32)` ASCII | Last accepted reported status |
| `windows_json` | `JSON` | Server-constructed normalized quota windows |
| `balance_json` | `JSON` nullable | Server-constructed restricted balance object |
| `observed_at` | `DATETIME(3)` | Time the external system measured the quota |
| `received_at` | `DATETIME(3)` | Hub acceptance time |
| `stale_at` | `DATETIME(3)` | Calculated stale boundary |
| `expires_at` | `DATETIME(3)` | Calculated visibility expiry |
| `payload_digest` | `BINARY(32)` | Digest of canonical accepted measurement data |
| `created_at` | `DATETIME(3)` | First accepted observation |
| `updated_at` | `DATETIME(3)` | Latest effective update |

Required constraints and indexes:

```sql
PRIMARY KEY (report_id),

UNIQUE KEY uq_quota_report_identity
    (source_id, provider, external_id),

KEY idx_quota_reports_expiry
    (expires_at, report_id),

KEY idx_quota_reports_source_expiry
    (source_id, expires_at),

KEY idx_quota_reports_stale
    (stale_at, report_id),

FOREIGN KEY (source_id)
    REFERENCES hub_quota_sources(source_id)
    ON DELETE CASCADE
```

Use matching character sets and binary collations on both sides of the foreign key.

Use `InnoDB`, UTC timestamps with millisecond precision and the existing MySQL connection conventions.

The reporting table deliberately contains no credential envelope, provider endpoint, arbitrary configuration document, raw provider response or free-form diagnostic column.

#### Why store normalized windows in JSON?

Jiran already operates on normalized window arrays whose shape differs by provider. A relational row per window would add unnecessary joins and schema maintenance.

The reporting service constructs the JSON from an explicit allowlist. It must never persist the incoming request object directly.

### 5.5 Operational audit

Use structured, redacted Hub audit events for v1.

Record the following events:

- Source created.
- Source renamed or reconfigured.
- Key rotated.
- Source disabled or enabled.
- Key revoked.
- Source deleted.
- Reporting batch accepted or rejected.

Suggested fields include action, source ID, request ID, result code, aggregate account counts and timestamp.

Do not reuse `hub_account_audit` for external account rows. Its foreign key points to managed accounts.

Do not log submitted aliases, external identifiers, full payloads or authentication material. Aggregate successful ingestion telemetry to avoid creating an unbounded audit stream.

A dedicated persistent audit table can be introduced later if operators need searchable reporting history.

---

## 6. Identity, synchronization and conflict handling

### 6.1 Account identity

The unique external account identity is:

```text
(sourceId, provider, externalId)
```

Example:

| Source | Provider | External ID | Result |
|---|---|---|---|
| Pool A | Codex | `slot-001` | Account A |
| Pool A | Codex | `slot-002` | Account B |
| Pool B | Codex | `slot-001` | Account C |
| Pool A | Claude | `slot-001` | Account D |

These four records remain independent.

An existing managed Codex account with a similar display name also remains independent.

### 6.2 External ID requirements

`externalId` should be an opaque, stable alias assigned by the external application.

Recommended accepted forms:

- UUID.
- Pool-local short identifiers such as `slot-001`.
- Stable non-personal aliases using a restricted character set.

Recommended syntax:

```regex
^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$
```

Additional validation should reject recognizable credential formats and excessive opaque high-entropy strings outside supported UUID forms.

Reporters must never use email addresses, provider credentials, authentication tokens or raw provider account identifiers as the external ID.

The external ID is retained for upserts and excluded from normal stats responses.

### 6.3 Stable frontend identity

Generate a UUID when a reported account is first inserted.

Project it as a namespaced account identity:

```text
accountId  = reported:<reportId>
accountKey = reported:<reportId>
```

The implementation should verify compatibility with any existing account-key format guards. If necessary, use a namespaced digest for `accountKey` while retaining the same stable `reportId`.

Existing clients already use `accountKey` to identify quota rows. This prevents accidental merging or unstable list selection across refreshes.

Source renames and key rotations preserve account identity.

### 6.4 Upsert rules

| Incoming observation | Stored observation | Result |
|---|---|---|
| No existing account | — | Insert |
| Newer `observedAt` | Older | Replace snapshot |
| Same time and same canonical content | Identical | Unchanged |
| Same time and different content | Conflicting | Reject with `409` |
| Older `observedAt` | Newer | Ignore as outdated |

Canonical content includes the accepted provider, external identity, sanitized aliases, status and normalized measurements.

Equivalent representations should produce the same digest after normalization.

Receipt time, request ID and authentication metadata must never influence the measurement digest.

### 6.5 Batch transaction semantics

A batch is one atomic database transaction.

1. Authenticate the reporting key.
2. Parse and validate the entire payload.
3. Reject duplicate identity tuples within the batch.
4. Lock the source row with `SELECT ... FOR UPDATE`.
5. Recheck source enablement, key identity and key revision.
6. Read existing affected snapshots in deterministic order.
7. Apply observation ordering and account-limit checks.
8. Insert or update accepted rows.
9. Update the source's aggregate reporting metadata.
10. Commit.
11. Invalidate quota caches and request a stats broadcast when visible data changed.

If any account has an invalid payload or conflicting same-time observation, reject the complete batch.

Outdated observations are valid no-ops and appear in the response counts.

Use the existing repository transaction infrastructure. It already distinguishes retryable transaction work from uncertain commit outcomes.

A caller can safely retry an identical report after a timeout.

### 6.6 Missing accounts

Omission has no deletion semantics.

A reporter sending only five of its fifty accounts updates those five accounts. The remaining records retain their original freshness and expiry deadlines.

This supports pagination, partial polling, transient provider failures and concurrent external workers.

Explicit full-snapshot replacement semantics can be evaluated later.

---

## 7. Freshness, expiration and retention

### 7.1 Recommended defaults

Assume a typical external quota checker submits observations every five minutes.

| Setting | Default | Proposed configurable range |
|---|---:|---:|
| Reporting interval | Controlled by reporter | — |
| Stale threshold | 15 minutes | 1 minute–24 hours |
| Visibility expiry | 24 hours | 15 minutes–7 days |
| Maximum future clock skew | 2 minutes | Fixed |
| Maximum observation age at submission | 1 hour | Fixed in v1 |
| Expired-record retention | 7 days after expiry | Fixed in v1 |
| Cleanup interval | 1 hour | Internal |

Require:

```text
expireAfterSeconds > staleAfterSeconds
```

Also reject observations already beyond the source's configured visibility expiry.

All freshness calculations use `observedAt`.

`receivedAt` is operational metadata only. Replaying a report must never extend its visible lifetime.

### 7.2 Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Fresh: Accepted observation
    Fresh --> Fresh: Newer observation
    Fresh --> Stale: Freshness deadline
    Stale --> Fresh: Newer valid observation
    Stale --> Expired: Visibility deadline
    Expired --> Fresh: Newer valid observation
    Expired --> Removed: Retention cleanup
    Fresh --> Hidden: Source disabled or revoked
    Stale --> Hidden: Source disabled or revoked
    Hidden --> Fresh: Re-enabled and still fresh
    Hidden --> Stale: Re-enabled and still visible
```

| State | Display behavior |
|---|---|
| Fresh | Normal quota readings and source badge |
| Stale | Last known quota with an explicit stale indication |
| Expired | Excluded from all active quota surfaces |
| Disabled source | Immediately hidden |
| Revoked source | Immediately hidden and unable to submit |
| Removed | Deleted through bounded retention cleanup |

A newly submitted observation may already be stale if it was measured sufficiently long ago. Preserve its true observation age.

### 7.3 Failed checks

For v1, accept successful measurements and an optional bounded unavailable state.

A failed external check must never replace a previously successful quota measurement with fabricated zero values.

Recommended behavior:

- `status: "ok"` requires at least one valid measurement.
- `status: "unavailable"` requires no measurements.
- An unavailable report updates the latest-attempt state while retaining the last successful measurement and its original observation timestamp.
- An unavailable account with no successful measurement can display an unavailable state without meters.

Supporting this requires two additional reporting columns alongside the successful measurement fields:

| Column | Purpose |
|---|---|
| `last_attempt_at` | Latest accepted attempt, including failures |
| `last_attempt_digest` | Idempotency for the latest attempt |

`observed_at` and the successful measurement fields become nullable for an account that has never succeeded.

Apply ordering against `last_attempt_at`. Calculate freshness and expiry from the last successful observation when available. A failure-only row uses its first unsuccessful observation as its visibility anchor.

Repeated failures cannot keep an old successful measurement visible indefinitely.

Avoid free-form error messages in v1.

### 7.4 Cache and SSE expiration

The existing `limitsCache` is invalidated on account changes. External reporting adds time-based transitions that require additional handling.

Introduce a quota-boundary scheduler in the reporting service.

- Calculate the next relevant `staleAt` or `expiresAt`.
- Arm one bounded timer for the earliest boundary.
- On a boundary, invalidate the combined quota summary.
- Request a stats broadcast through the existing latest-value publisher.
- Recalculate the next boundary.
- Re-arm after accepted reports, administrative changes and service startup.
- Cancel timers during Hub shutdown.

Add a read-time deadline guard to `getStatsBundle()` and `getLimits()` before returning a cached document. This covers delayed timers, process suspension and periods with no connected SSE clients.

Keep quota boundaries independent of the existing fleet calendar timer.

A quota-only update should use the existing invalidation pattern:

```js
invalidateStatsCache({ fleet: false, limits: true });
```

The reporting service must never reset the fleet read model simply because a quota measurement changed.

---

## 8. API contract

### 8.1 Endpoint overview

| Method | Path | Authorization | Purpose |
|---|---|---|---|
| `POST` | `/api/quota-reports` | Source reporting key | Submit one or more accounts |
| `GET` | `/api/quota-sources` | Hub operator | List sources and operational metadata |
| `POST` | `/api/quota-sources` | Hub operator | Create source and issue initial key |
| `PATCH` | `/api/quota-sources/:id` | Hub operator | Rename, configure or disable source |
| `POST` | `/api/quota-sources/:id/rotate-key` | Hub operator | Replace reporting key |
| `POST` | `/api/quota-sources/:id/revoke-key` | Hub operator | Revoke reporting access |
| `DELETE` | `/api/quota-sources/:id` | Hub operator | Explicitly remove source and its snapshots |

The existing `/api/accounts*` and `/api/ingest` contracts remain unchanged.

A single submission uses a batch containing one account.

This keeps validation, retry behavior, response semantics and SDK integrations consistent.

### 8.2 Submission request

```http
POST /api/quota-reports
Content-Type: application/json
Authorization: JiranQuota <source-reporting-key>
```

The authorization line above describes the scheme using a placeholder. No provider credential belongs in this request.

Require HTTPS, including deployments behind correctly configured TLS-terminating reverse proxies.

#### Example request

The following example uses synthetic account aliases and illustrative timestamps.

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
      "status": "ok",
      "windows": [
        {
          "kind": "session",
          "usedPercent": 24.5,
          "windowMinutes": 300,
          "resetsAt": "2026-12-27T11:00:00.000Z"
        },
        {
          "kind": "weekly",
          "usedPercent": 63,
          "resetsAt": "2026-12-30T00:00:00.000Z"
        }
      ]
    },
    {
      "externalId": "slot-002",
      "provider": "claude",
      "displayName": "Worker 02",
      "observedAt": "2026-12-27T08:30:00.000Z",
      "status": "ok",
      "windows": [
        {
          "kind": "session",
          "used": 35,
          "limit": 100
        }
      ]
    }
  ]
}
```

The reporting key establishes the source. There is no client-supplied source selector.

### 8.3 Request envelope

| Field | Type | Required | Rules |
|---|---|---|---|
| `schemaVersion` | Integer | Yes | Exactly `1` |
| `accounts` | Array | Yes | 1–100 account objects |

Unknown envelope properties are rejected.

### 8.4 Account schema

| Field | Type | Required | Rules |
|---|---|---|---|
| `externalId` | String | Yes | Stable opaque identifier, maximum 64 characters |
| `provider` | String | Yes | Canonical ID in `LIMIT_PROVIDER_IDS` |
| `displayName` | String | No | Sanitized non-personal alias, maximum 64 characters |
| `planLabel` | String | No | Sanitized plan label, maximum 32 characters |
| `observedAt` | String | Yes | Valid UTC ISO 8601 timestamp |
| `status` | String | No | `ok` or `unavailable`, default `ok` |
| `windows` | Array | Conditional | Maximum eight windows |
| `balance` | Object | Conditional | Restricted amount and currency |

For an `ok` observation, require at least one valid window or a valid balance.

Use the full canonical provider registry in `src/shared/limitProviders.js`. The Hub's manual-login adapter allowlist is irrelevant to externally measured results.

A provider supported for display can receive reports even when Jiran has no corresponding manual login adapter.

### 8.5 Quota window schema

Use a strict subset of the existing `normalizeLimitWindow()` contract.

| Field | Type | Rules |
|---|---|---|
| `kind` | String | `session`, `weekly`, `billing`, `named`, `credits` |
| `label` | String | Required for `named`, bounded to 32 characters |
| `usedPercent` | Number | Finite, 0–100 |
| `used` | Number | Finite and nonnegative |
| `limit` | Number | Finite and positive |
| `remaining` | Number | Finite and nonnegative |
| `windowMinutes` | Integer | 1–525600 |
| `resetsAt` | String | Optional valid UTC timestamp |
| `metric` | String | Optional `credits` in v1 |

Supported measurement shapes:

**Percentage**

```json
{
  "kind": "weekly",
  "usedPercent": 72
}
```

**Used amount and limit**

```json
{
  "kind": "session",
  "used": 45,
  "limit": 100
}
```

**Remaining amount and limit**

```json
{
  "kind": "billing",
  "remaining": 300,
  "limit": 1000
}
```

**Absolute credit balance**

```json
{
  "kind": "credits",
  "metric": "credits",
  "remaining": 250
}
```

**Named allowance**

```json
{
  "kind": "named",
  "label": "Code Review",
  "usedPercent": 40
}
```

Validation rules:

1. Require one unambiguous supported measurement shape.
2. Reject negative, nonfinite and out-of-range values.
3. Reject numeric strings and implicit coercion.
4. Reject conflicting measurement representations.
5. Bound absolute numeric values to a documented maximum such as `10^12`.
6. Require `used <= limit` and `remaining <= limit` in v1.
7. Reject duplicate canonical window identities.
8. Require meaningful, sanitized labels for named windows.
9. Derive percentage values server-side where possible.
10. Preserve genuine zero readings.

For `remaining + limit`, calculate `used = limit - remaining` before invoking the existing normalizer. The current normalizer derives percentages from `used + limit`.

Absolute credit amounts must not be interpreted as percentage measurements.

The existing shared schema also recognizes a `spend` metric. Exclude it from external submissions in v1 to keep the reporting contract focused on available quota.

### 8.6 Balance schema

Allow prepaid balances without expanding into external financial reporting.

```json
{
  "externalId": "balance-01",
  "provider": "deepseek",
  "displayName": "Shared balance",
  "observedAt": "2026-12-27T08:30:00.000Z",
  "balance": {
    "amount": 125.5,
    "currency": "CNY"
  }
}
```

Only two balance fields are accepted:

| Field | Rules |
|---|---|
| `amount` | Finite, nonnegative, bounded numeric value |
| `currency` | Explicit allowlist of supported currency codes, initially `USD` and `CNY` |

Do not accept historical spending, transaction records, billing estimates, quota-group metadata or arbitrary provider-specific balance fields.

Use the existing balance normalization and credit-window compatibility behavior, with tests ensuring a balance appears only once.

### 8.7 Successful response

```json
{
  "ok": true,
  "schemaVersion": 1,
  "receivedAt": "2026-12-27T08:30:02.000Z",
  "summary": {
    "received": 2,
    "created": 1,
    "updated": 1,
    "unchanged": 0,
    "outdated": 0
  },
  "results": [
    {
      "index": 0,
      "outcome": "created"
    },
    {
      "index": 1,
      "outcome": "updated"
    }
  ]
}
```

Return HTTP `200` after the transaction commits.

Return only information about the submitted operation.

The reporting key cannot retrieve fleet stats, other source metadata, managed accounts or previously submitted observations.

### 8.8 Validation failure

```json
{
  "ok": false,
  "error": "invalid_quota_report",
  "issues": [
    {
      "index": 1,
      "field": "windows[0].usedPercent",
      "code": "out_of_range"
    }
  ]
}
```

Errors contain bounded, server-defined field paths and machine-readable codes.

Never echo invalid values, unknown property names, JSON parser excerpts or request content. Cap returned issues at 20.

### 8.9 HTTP semantics

| Status | Error code | Caller behavior |
|---:|---|---|
| `200` | — | Report committed, including unchanged or outdated observations |
| `400` | `invalid_json` | Correct request serialization |
| `400` | `unsupported_schema_version` | Use a supported schema version |
| `401` | `invalid_reporting_key` | Check reporting authorization |
| `403` | `secure_hub_required` | Use a secure connection |
| `403` | `owner_auth_required` | Configure Hub owner authentication |
| `404` | `not_found` | Feature unavailable or unknown route |
| `408` | `body_timeout` | Retry with bounded backoff |
| `409` | `observation_conflict` | Submit a genuinely newer observation |
| `409` | `source_capacity_exceeded` | Reduce account count or change source capacity |
| `413` | `payload_too_large` | Split the batch |
| `415` | `unsupported_media_type` | Use uncompressed JSON |
| `422` | `invalid_quota_report` | Fix invalid measurements |
| `429` | `rate_limited` | Honor `Retry-After` |
| `503` | `hub_busy` | Retry the same observation with backoff |
| `500` | `internal_error` | Retry safely and inspect Hub diagnostics |

Disabled, revoked, unknown and incorrect reporting keys should produce the same externally visible authentication failure.

Use `Cache-Control: no-store` for reporting and source-management responses.

---

## 9. Authentication and security boundaries

### 9.1 Dedicated per-source reporting keys

**Recommendation: require independently revocable reporting keys from the first release.**

The current Hub operator credential can authorize access to sensitive management operations. External reporting programs should never need it.

| Operation | Operator credential/session | Reporting key |
|---|---:|---:|
| Read stats | Yes | No |
| Read managed accounts | Yes | No |
| Manage provider credentials | Yes | No |
| Manage reporting sources | Yes | No |
| Submit device usage | Existing authorization | No |
| Submit quota observations | No direct submission | Own source only |
| Submit for another source | No | No |
| Read historical usage | Yes | No |
| Run provider probes | Existing management operations | No |

An operator can create a reporting key for its own program. The reporting endpoint accepts only the dedicated reporting authorization scheme.

This avoids extending every existing Hub route with another principal type.

### 9.2 Authentication implementation

Introduce an isolated reporting authenticator.

```text
src/hub/quotaReports/auth.js
```

Responsibilities:

1. Parse only the dedicated `JiranQuota` authorization scheme.
2. Extract a bounded public key identifier.
3. Look up the corresponding source.
4. Verify the reporting secret using established Node cryptographic primitives.
5. Check source enablement and revocation.
6. Return only the authenticated source identity and revision to the reporting service.

Generate each reporting secret using a cryptographically secure random generator with at least 256 bits of random material.

Store the public lookup ID and a fixed-length digest. Compare fixed-length digests with `crypto.timingSafeEqual()`.

Return newly generated key material only once, through the authenticated source-creation or rotation response.

Do not store plaintext reporting keys.

### 9.3 Keep the existing authentication policy intact

`src/shared/hubAuth.js` should continue to represent operator access.

The reporting route should be dispatched explicitly within `src/hub/server.js`, separately from the existing `authorize(AUTHENTICATED_SCOPE)` path.

This route must reject:

- Operator bearer credentials.
- Operator secret headers.
- Hub session headers.
- Session-cookie authentication.
- Query-string authentication.
- Multiple or conflicting authentication mechanisms.
- Requests attempting to select a source through the body or URL.

A reporting key must never be treated as an operator credential by another route.

### 9.4 Secure transport

Require:

- A configured Hub owner credential.
- HTTPS as determined by the existing `requestIsSecure()` policy.
- Correct trusted-proxy configuration when TLS terminates upstream.
- No reporting support through the unconfigured local-owner fallback.

The existing general-purpose insecure HTTP exception should not automatically enable reporting-key issuance or submission.

For reverse-proxy deployments, document that the proxy must overwrite forwarded protocol and client-address headers.

These controls align with the [OWASP REST Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).

### 9.5 Key lifecycle

| Action | Behavior |
|---|---|
| Create | Issue a new key and display it once |
| Rotate | Replace the previous key atomically and increment the key revision |
| Disable | Reject submissions and hide accounts while preserving stored data |
| Enable | Restore a disabled source if it still has a valid key |
| Revoke | Clear the digest, reject submissions and hide accounts |
| Reissue | Generate a new key through explicit operator action |
| Delete | Remove the source and all associated reports after explicit operator confirmation |

Immediate rotation is sufficient for v1. Supporting multiple overlapping keys can be added later if uninterrupted rotation becomes important.

The database transaction must revalidate the key revision under the source-row lock so that an already-authenticated request cannot commit after a completed revocation.

### 9.6 No provider credentials invariant

This is a core feature requirement.

Enforce it at four independent boundaries.

#### Boundary A — Strict request schema

Every object uses an explicit property allowlist.

Reject unknown properties recursively, including keys corresponding to credentials, raw provider responses, headers, URLs, request configuration or arbitrary metadata.

No arbitrary `metadata`, `extra`, `raw`, `details` or `config` object is accepted.

Reject duplicate JSON object keys as well. The existing generic `readJsonBody()` uses `JSON.parse()`, which does not preserve duplicate-member information. The reporting route therefore needs a bounded strict parsing path if duplicate detection is part of the accepted contract.

#### Boundary B — Restricted text fields

Limit incoming text to the narrowest necessary set.

- Stable account aliases.
- Short display names.
- Short plan labels.
- Named window labels.
- Enumerated provider IDs and statuses.

Reject URLs, email addresses, control characters, multiline text, recognizable credential formats and sensitive authorization patterns.

Prefer rejection over silently transforming suspicious values.

For installations requiring the strictest assurance, support a mode that accepts only structured slot identifiers and enumerated measurements, with all account names generated locally.

**Important limitation:** no API accepting arbitrary human-readable identifiers can prove that a sender has never embedded a secret in an otherwise valid string. Restrictive fields and schema enforcement prevent credential-bearing structures and common accidental leakage. A numeric-slot-only mode provides a stronger boundary.

#### Boundary C — Explicit persistence projection

Construct fresh server-owned objects from validated properties.

Never persist a spread of the caller's account object.

```text
Untrusted JSON
    → strict schema enforcement
    → bounded semantic validation
    → explicit measurement projection
    → shared quota normalization
    → restricted database columns
```

The normalized JSON contains only the allowed quota measurement fields.

The reporting repository has no calls to:

- `saveHubAccountCredential()`
- Account credential encryption or decryption
- OAuth session creation
- Provider probing
- Fingerprint authorization or scheduling

#### Boundary D — Redacted diagnostics

- Do not log request bodies.
- Do not log authorization values.
- Do not log raw validation or parser exceptions.
- Do not expose underlying SQL exceptions in reporting responses.
- Keep auditing limited to identifiers and aggregate counts.
- Ensure reverse-proxy access logs exclude authorization material.

The generic Hub request listener can log uncaught errors. Reporting routes should translate errors into sanitized internal categories before they reach that fallback.

See the [OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) for the corresponding logging guidance.

### 9.7 Rate and resource limits

Recommended starting values:

| Resource | Default |
|---|---:|
| Request body | 256 KiB |
| Accounts per request | 100 |
| Windows per account | 8 |
| Requests per source | 30/minute |
| Submitted accounts per source | 1,000/minute |
| Failed authentication attempts per peer | 30/minute |
| Concurrent writes per source | 1 |
| Active sources per Hub | 8 |
| Retained accounts per source | 64 |
| Total externally reported accounts | 512 |
| Request body timeout | 10 seconds |
| Maximum returned validation issues | 20 |

The batch limit is a protocol ceiling. The lower default source capacity can be raised by an operator within the global capacity budget.

Reuse `createFixedWindowRateLimiter()` where appropriate. Add weighted account-count limiting separately, since the current limiter counts requests.

Apply a bounded peer-level admission limit before database-backed key verification, followed by source-specific limits after successful authentication.

Keep reporting rate limits independent of device-ingestion limits.

A `429` response includes `Retry-After`. Reporters should apply jittered exponential backoff and preserve the original observation timestamp on retry.

### 9.8 Stats payload budget

Every reported account increases the size of full stats, summary stats and SSE frames.

This matters even when an account pool is unrelated to the currently selected device.

The shared SSE frame splitter already has a finite frame-size limit. The current `limitCards()` implementation also scans provider peers for every card, giving quadratic behavior as account counts grow.

Before raising the default account budget:

1. Measure normalized report sizes.
2. Measure full and slim stats documents with representative existing fleet data.
3. Measure render time and memory at the global capacity limit.
4. Pre-index provider peers once in `limitCards()`.
5. Set a separate maximum serialized reporting contribution, initially 2 MiB.
6. Reject over-budget writes atomically with a capacity error.

The reporting contribution budget must preserve headroom for the rest of the stats document.

---

## 10. Combined quota read model

### 10.1 Integration location

Create an isolated reporting service that can provide a normalized summary of its externally reported accounts.

Conceptually:

```js
async function readCombinedLimits() {
  const [managed, reported] = await Promise.all([
    accountService?.getLimitsSummary(),
    quotaReportService?.getLimitsSummary()
  ]);

  return combineLimitsSummaries(managed, reported);
}
```

Integrate this behind the existing `getLimits()` cache.

Preserve the following properties:

- The existing generation and single-flight behavior.
- Managed-account refresh intervals.
- The existing relative ordering of managed accounts.
- Top-level `limitsAuthority: "hub"` whenever a supported quota service is active.
- No `limits` added to device records.
- No change to usage aggregation or history revisions.

If external reporting is disabled or unsupported, return the existing managed summary unchanged. This also preserves current identity-sensitive tests in `tests/hub/limitsGeneration.test.js`.

If the Hub intentionally has no account capability or operator authentication, do not expose stored external reports through a local unauthenticated fallback.

### 10.2 Avoid device-level quota deduplication

Do not pass the combined rows through `aggregateLimits()`.

That utility includes account deduplication and provider-specific merge logic intended for quota observations across devices.

Externally reported rows are intentionally independent, including when they share provider names or account aliases with existing managed accounts.

Combine the already normalized provider rows directly.

### 10.3 Additive provider metadata

Introduce optional metadata for reported rows.

```json
{
  "provider": "codex",
  "accountId": "reported:example-row",
  "accountKey": "reported:example-row",
  "accountName": "Worker 01",
  "accountLabel": "Worker 01",
  "planLabel": "Plus",
  "authority": "hub",
  "source": "api",
  "status": "ok",
  "updatedAt": "2026-12-27T08:30:00.000Z",
  "reporting": {
    "sourceId": "example-source",
    "sourceName": "Pool A",
    "sourceKind": "account_pool",
    "receivedAt": "2026-12-27T08:30:02.000Z",
    "staleAt": "2026-12-27T08:45:00.000Z",
    "expiresAt": "2026-12-28T08:30:00.000Z"
  },
  "windows": [
    {
      "kind": "session",
      "usedPercent": 24.5,
      "remainingPercent": 75.5,
      "windowMinutes": 300,
      "resetsAt": "2026-12-27T11:00:00.000Z",
      "showMeter": true
    }
  ]
}
```

The IDs above are illustrative placeholders.

Presence of `reporting` identifies a reported account.

For existing managed accounts, omit `reporting` entirely.

| Field | Meaning |
|---|---|
| `authority` | The Hub publishes this quota row |
| `source` | Existing acquisition-method field, represented as `api` for reports |
| `reporting.sourceId` | Stable external source identity |
| `reporting.sourceName` | Operator-controlled group label |
| `reporting.sourceKind` | External integration category |
| `updatedAt` | Successful observation time |
| `reporting.receivedAt` | Hub receipt time |
| `reporting.staleAt` | Freshness deadline |
| `reporting.expiresAt` | Visibility deadline |
| `stale` | Existing last-known-measurement indicator |

Do not fabricate `nextRefreshAt`, provider credential origin or OAuth state for a reported account.

### 10.4 Normalization and privacy

`normalizeLimitProvider()` currently reconstructs its output from explicitly recognized properties. New metadata would otherwise disappear during normalization.

Introduce a narrowly scoped `normalizeReportingMetadata()` helper in `src/shared/limits.js`.

Accept metadata only when constructing trusted Hub reporting projections. Device ingestion must remain incapable of supplying it.

Review both:

- `publicLimits()`
- `syncLimits()`

Defensively remove external reporting metadata and account identities from any public projection. Ensure the reporting feature cannot accidentally become part of the device upload contract.

The existing authenticated Hub stats routes remain the primary access boundary.

### 10.5 Broadcast behavior

Trigger quota invalidation for:

- Created or updated reports.
- Meaningful unavailable-state changes.
- Source rename or configuration changes.
- Source disablement, revocation or deletion.
- Freshness transitions.
- Visibility expiry.

Do not broadcast for:

- Identical retries.
- Outdated reports.
- Rejected batches.
- Authentication failures.
- Administrative changes that have no visible effect, such as a successful key rotation.

Use the existing latest-value publisher to coalesce bursts. Add a short bounded reporting broadcast debounce if performance testing demonstrates that frequent completed writes create excessive frames.

---

## 11. Frontend design

### 11.1 Primary recommendation

Keep the existing **Quota / 额度** destination.

A user looking for available quota should find all quota-bearing accounts in one place.

Preserve the repository's existing provider-first section structure and introduce source grouping within each provider.

### 11.2 Proposed layout

Illustrative Chinese interface:

```text
额度

  正常  5             需关注  1             已过期  1

  服务商 [全部服务商 ▾]    来源 [全部来源 ▾]    刷新 Hub 账号
  ──────────────────────────────────────────────────────

  Codex                                      4 个账号

    Hub 管理                                  1 个账号

    Personal                          正常       OAuth
    会话额度   ████████████░░░░   剩余 75%
    每周额度   ████████░░░░░░░░   剩余 50%
    2 分钟前更新


    Pool A · 外部上报                          2 个账号

    Worker 01                       正常       Plus
    会话额度   ████████████░░░░   剩余 75%
    每周额度   ██████░░░░░░░░░░   剩余 37%
    3 分钟前上报

    Worker 02                       数据陈旧
    会话额度   █████░░░░░░░░░░░   剩余 31%
    27 分钟前上报 · 显示最后一次已知额度


    Pool B · 外部上报                          1 个账号

    Worker 01                       需关注
    会话额度   ██░░░░░░░░░░░░░░   剩余 12%
    1 分钟前上报

  ──────────────────────────────────────────────────────

  Claude                                     3 个账号
    ...
```

Use the existing localized stale wording consistently. An expired account disappears from the active view, so the stale summary should be labeled `数据陈旧` or the established equivalent, rather than implying that hidden expired rows are included.

### 11.3 Source filter

Add a second filter alongside the existing provider filter.

```text
全部来源
Hub 管理
────────────────
Pool A
Pool B
External checker
```

Behavior:

- Default to all sources.
- Combine provider and source filters using intersection.
- Use the stable source ID as the filter value.
- Use a reserved internal value for managed accounts.
- Keep health counts and account counts consistent with the active filters.
- Preserve the selected source through quiet stats updates.
- Reset an unavailable source selection gracefully.
- Avoid storing reporter credentials or source management details in frontend state.

The source filter can be hidden when no reported account is present.

### 11.4 Grouping and sorting

The existing `groupLimitCards()` groups accounts by provider and calculates healthy, attention and stale counts.

Extend its presentation model with nested source grouping.

```text
Provider
    ├── Hub-managed accounts
    ├── Source A
    └── Source B
```

Recommended ordering:

1. Preserve existing provider ordering.
2. Show managed accounts first inside each provider.
3. Sort external source groups by display name with source ID as a deterministic tie-breaker.
4. Preserve urgency ordering within each source group.
5. Use stable account identity as the final row tie-breaker.

A provider with only managed accounts should retain its existing visual appearance.

A provider containing only one external source should still show the source label, without unnecessary duplicate headings.

Avoid creating a separate top-level provider section for every source.

### 11.5 Quota card fields

Extend the output of `limitCards()` in `src/shared-ui/core/data.js`.

Suggested additions:

```js
{
  isReported,
  reportingSourceId,
  reportingSourceName,
  reportingSourceKind,
  reportedAt,
  receivedAt,
  staleAt,
  expiresAt
}
```

Keep existing fields such as `provider`, `accountKey`, `windows`, `plan`, `status`, `updatedAt` and `lowestRemaining`.

Pre-index provider peers once, rather than repeatedly filtering the full provider array for every card.

### 11.6 Badges and row behavior

| State | Badge | Secondary information |
|---|---|---|
| Fresh managed account | Existing status | Existing probe source and update time |
| Fresh reported account | External source label | Observation time |
| Low reported quota | Existing attention badge | Source and quota reset |
| Stale reported account | Stale | Last successful observation |
| Failed external check | Unavailable | Last known data when available |
| Expired report | Hidden | — |

Suggested wording:

| English | Simplified Chinese |
|---|---|
| Source | 来源 |
| All sources | 全部来源 |
| Hub-managed | Hub 管理 |
| External report | 外部上报 |
| Reported by {source} | 由 {source} 上报 |
| Reported {time} | {time}上报 |
| Waiting for a new report | 等待来源重新上报 |
| Refresh Hub accounts | 刷新 Hub 账号 |
| Last known quota | 最后一次已知额度 |

Add translations to the existing shared i18n catalog for `en`, `zh-CN`, `zh-TW`, `ja` and `ko`.

### 11.7 Refresh and management controls

Reported rows must never offer:

- Refresh provider.
- Reauthorize.
- Edit credentials.
- Replace credentials.
- Open a credential-management recovery action.

The existing `renderLimitRow()` can show an account-management action when a card has an unhealthy status. Add an explicit reported-account exclusion.

When external accounts exist, change the quota page's current **Refresh all** wording to **Refresh Hub accounts**.

Disable or hide that action when no managed account is visible.

An optional tooltip can explain:

> Externally reported accounts update when their source submits a new reading.

Leave `/api/accounts/refresh` and the management account list scoped to existing managed accounts.

### 11.8 Overview

The Overview already consumes the shared quota-card projection.

Reported accounts should participate in:

- Overview quota cards.
- Low-quota attention indicators.
- Existing display-count preferences.
- Quota-window reset information.

Compact cards should include the source name where needed to disambiguate accounts.

Example:

```text
Worker 01
Codex · Pool A
75% remaining
```

Preserve existing account-count preferences.

Stale externally reported values should not create fresh critical exhaustion alerts. The existing `quotaAttentionLevel()` checks the lowest remaining percentage before some status handling, so this needs an explicit stale-first regression test.

### 11.9 Large account pools

Do not introduce a separate virtualized quota application in v1.

Start with:

- Source filtering.
- Stable source headings.
- Compact account rows.
- Optional collapsible source groups.
- Preserved expansion state during quiet updates.

Measure the actual interface at 50, 100 and 512 reported accounts.

If the largest supported configuration exceeds the rendering budget, add progressive section mounting or pagination before increasing capacity.

---

## 12. Cross-platform integration

### 12.1 Compatibility matrix

| Surface | Basic display from existing contract | Required v1 enhancements |
|---|---|---|
| Hub Web | Yes | Source grouping, filter, freshness and actions |
| Electron Classic | Yes | Shared UI changes |
| Electron macOS Liquid Glass | Yes | Native source filter and compact presentation |
| Electron Windows Mica | Yes | WinUI presentation fields and grouping |
| Android | Basic measurements | DTO metadata, freshness, source identity and filtering |
| iOS | Basic measurements | Source groups, stale handling and stable row identity |
| Android widgets | Partial | Snapshot metadata, source disambiguation and expiry |
| iOS widgets | Partial | Snapshot metadata and freshness-aware presentation |
| Electron local mode | No Hub quota by design | Preserve existing behavior |

### 12.2 Electron

`src/electron/syncDisplayStats.js` already preserves the Hub's top-level `limits` through `composeLocalSyncStats()`.

Retain that behavior. Do not reconstruct external quotas from device records.

#### Classic

Shared Web UI changes should flow through automatically.

#### macOS Liquid Glass

Relevant files:

```text
src/electron/renderer/themes/macos-liquid-glass/toolbar.js
src/electron/renderer/themes/macos-liquid-glass/theme.css
src/electron/renderer/themes/macos-liquid-glass/overview.js
src/electron/macosGlassNative.js
```

The existing native toolbar has a registered provider dropdown slot. Add an equivalent source slot using AppKit's existing dropdown machinery and shared semantic actions.

Ensure the new filter:

- Uses system controls where native attachment is supported.
- Remains accessible in the shared fallback UI.
- Preserves keyboard focus.
- Handles narrow windows.
- Respects accessibility and reduced-motion settings.

Compact Overview content must retain source labels when projected into native reading cards.

#### Windows Mica

`src/electron/renderer/platform/winui/pages.js` independently builds the quota page, currently projecting provider filtering and provider groups.

Add a second selector and source-aware group presentation through the existing page projection.

Use the native WinUI selector and card infrastructure. Extend the native helper only if the existing declarative fields cannot represent the nested groups.

Do not proxy reporting-key management or reporting submission through `desktopRequestRouter.js` in v1.

### 12.3 Android

The existing `LimitProviderDto` contains account identity, status, source, balance and windows. It currently lacks the proposed reporting metadata and a dedicated stale field.

Update:

```text
android/app/src/main/java/com/igng/tokenmonitor/android/
  data/model/HubDtos.kt
  ui/components/LimitsUi.kt
  ui/components/Formatters.kt
  ui/AdaptiveWorkspace.kt
```

Add optional fields with backwards-compatible defaults.

Recommended behavior:

- Group or label accounts by source within provider presentation.
- Add a source selector using Material 3 Expressive components.
- Keep reported accounts out of managed-account editing.
- Preserve `accountKey` as the stable row identity.
- Retain source identity in adaptive master-detail selection.
- Distinguish stale values from currently exhausted quota.
- Display absolute credit balances correctly.

Keep JVM-testable transforms free of Compose runtime dependencies.

#### Android widgets

Relevant files:

```text
widget/WidgetSnapshot.kt
widget/WidgetSnapshotMapper.kt
widget/WidgetRenderer.kt
```

Include source display name and freshness deadlines in the private widget snapshot.

Widget rendering must suppress expired readings even when the most recent refresh is old.

Do not store reporting keys or introduce a reporter API call into the widget worker.

### 12.4 iOS

The existing quota screen is implemented in `ios/Jiran/Devices.swift` using `Limits` and `QuotaRow`.

`ios/JiranShared/Usage.swift` currently exposes `quotas` through severity ordering. `Overview.swift` and the widget snapshot reuse these readings.

Update:

```text
ios/Jiran/Devices.swift
ios/Jiran/Overview.swift
ios/JiranShared/Usage.swift
ios/JiranShared/Snapshot.swift
ios/JiranWidgets/Widget.swift
```

Recommended behavior:

- Keep provider sections.
- Add source subgroups and an optional SwiftUI source picker.
- Use stable account identity instead of relying exclusively on enumerated offsets for reported rows.
- Display freshness and source labels.
- Exclude expired reports from active quota and widget projections.
- Prevent stale readings from becoming current exhaustion alerts.
- Preserve the existing account-management navigation as a separate destination.

The existing iOS quota row primarily renders percentage windows and balance objects. Add explicit handling for absolute credit windows without a known maximum.

Update the existing localized strings resources.

### 12.5 Mixed-version behavior

Older clients will ignore the additional reporting metadata and continue rendering supported normalized quota rows.

To make this useful:

- Populate existing `accountName` and compatibility `accountLabel` fields.
- Supply a stable `accountKey`.
- Use established provider and status values.
- Keep `updatedAt` meaningful.
- Preserve the existing `stale` flag.

Older clients may lack source grouping or provide misleading management hints for unavailable accounts.

Document that full source attribution and freshness-aware presentation require an updated client.

---

## 13. Source and ingest-key management

### 13.1 Options evaluated

| Approach | Advantages | Disadvantages |
|---|---|---|
| Environment-only source definitions | Small initial implementation | Restart-dependent rotation, awkward multiple-source configuration, secrets in deployment configuration |
| Dedicated CLI with direct database access | Easy scripting | Couples operators to MySQL and container internals, complicates live cache invalidation |
| Owner-only management API | Supports automation, immediate rotation, suitable for integrations | Requires documentation and an initial API call |
| Minimal Web management UI | Convenient discovery and key lifecycle management | Additional secret-display handling, localization, dialogs, state and testing |
| Full platform management UI | Consistent management everywhere | Disproportionate cost for a feature primarily used by external programs |

### 13.2 Recommendation for v1

**Implement the owner-only management API. Defer the graphical management interface.**

The feature's initial users are already integrating external software. A documented source-management API is a reasonable setup workflow for that audience.

The most important user-facing investment is seamless quota display.

A source-management API also makes a later Web interface straightforward without requiring changes to storage or authentication semantics.

Provide an operator guide containing:

- Source creation.
- Secure key delivery to the reporting program.
- First successful submission.
- Source verification.
- Rotation.
- Disablement and revocation.
- Troubleshooting.

An optional small CLI can consume the same owner API if repeated command-line setup proves inconvenient. It should not access the database directly.

### 13.3 Source creation contract

```http
POST /api/quota-sources
Content-Type: application/json
```

Authenticated through the existing operator policy over HTTPS.

```json
{
  "sourceName": "Pool A",
  "sourceKind": "account_pool",
  "staleAfterSeconds": 900,
  "expireAfterSeconds": 86400,
  "accountLimit": 64
}
```

The successful response contains source metadata and one-time reporting key material.

Subsequent source reads return only metadata, key revision and lifecycle status.

Example list response:

```json
{
  "ok": true,
  "sources": [
    {
      "sourceId": "example-source",
      "sourceName": "Pool A",
      "sourceKind": "account_pool",
      "enabled": true,
      "keyConfigured": true,
      "keyVersion": 1,
      "lastReportAt": "2026-12-27T08:30:02.000Z",
      "accountCount": 24,
      "freshCount": 22,
      "staleCount": 2
    }
  ]
}
```

The reporting key digest is never returned.

### 13.4 Possible Web UI in v1.1

If operators frequently manage multiple sources, add a small subsection under the existing Web management page.

```text
管理
  ├─ 账号
  │    ├─ Hub 管理账号
  │    └─ 外部上报来源
  ├─ 消费
  └─ 偏好设置
```

Illustrative source list:

```text
外部上报来源                              添加来源

Pool A
账号池 · 24 个账号 · 2 分钟前上报
                              编辑  轮换密钥  停用

External checker
额度检查器 · 6 个账号 · 18 分钟前上报
                              编辑  轮换密钥  停用
```

Reuse the existing Web-only operator-management pattern.

Any future key creation dialog should display the generated key once, avoid browser-side persistence and discard it immediately when dismissed.

No new top-level navigation destination is needed.

---

## 14. Operational and product boundaries

### 14.1 Usage and billing isolation

The reporting endpoint must not participate in:

- Device creation or heartbeat updates.
- `usage_events`.
- Daily usage facts.
- Session archives.
- Ingest baselines.
- Model-price matching.
- Pricing suggestions.
- Token totals.
- Monetary cost aggregation.
- Device transfers.
- Analytics exports.
- Project or model usage rollups.

A quota change from 80% remaining to 20% remaining is only a change in reported availability.

It provides no reliable evidence of usage consumption or cost.

The following existing modules should require no behavioral changes:

```text
src/hub/usage-events.js
src/hub/usage-facts.js
src/hub/usage-analytics.js
src/hub/eventPricing.js
src/hub/pricingRepository.js
src/hub/fleetReadModel.js
src/shared/deviceRuntime.js
```

The integration tests should verify that those domains remain unchanged after reporting.

### 14.2 Provider probe isolation

Reporting operations must never enter:

- `accountService.addAccount()`
- `refreshAccount()`
- `refreshAll()`
- Credential refresh queues.
- OAuth renewal.
- Provider adapters.
- Manual account probes.
- Existing probe concurrency limits.

Source-count increases must not consume provider-probe permits or delay credentialed account refresh.

### 14.3 Availability and failure handling

Use separate reporting-service persistence and read boundaries.

When reporting storage temporarily fails:

- Reject writes with a sanitized retryable error.
- Keep managed-account and usage functionality available where possible.
- Retain the last successfully read external snapshot in memory for bounded fallback.
- Recalculate its stale and expiry state against current time.
- Never extend the observation lifetime during fallback.
- Mark fallback readings as stale when their current validity cannot be established.
- Surface a bounded operational diagnostic to the operator.

Avoid silently presenting a storage outage as a completely healthy and empty reporting source.

### 14.4 Feature configuration

Recommended feature switch:

```text
JIRAN_QUOTA_REPORTS_ENABLED
```

Follow the existing environment compatibility convention if a legacy-prefixed alias is introduced.

Recommended default:

- Disabled until explicitly enabled by an operator.
- Requires configured Hub authentication.
- Requires reporting repository support.
- Management and submission operations require a secure request.

A deployment that never enables the feature retains existing behavior.

Source definitions and key digests live in MySQL. They do not need to be duplicated in Compose environment variables.

### 14.5 Capability negotiation

Expose optional authenticated capabilities through `GET /api/capabilities`.

```json
{
  "hubQuotaReports": true,
  "quotaReportVersion": 1
}
```

Do not expose source names, source counts or reporting authorization state through unauthenticated health responses.

Readers should primarily detect `reporting` metadata in quota rows, so a client does not need another round trip to render a report.

---

## 15. MySQL migration and rollout

### 15.1 Migration strategy

Follow the repository's existing MySQL 8 migration conventions.

1. Allocate the next available migration number.
2. Create `hub_quota_sources`.
3. Create `hub_quota_reports`.
4. Establish foreign keys and bounded-read indexes.
5. Leave every existing account and usage table unchanged.
6. Require no backfill.
7. Keep reporting disabled until explicitly enabled.

Use additive `CREATE TABLE IF NOT EXISTS` statements consistent with the existing migration runner.

The migration must tolerate interruption between table creation statements. Validate the resulting column and index definitions in integration tests.

Do not edit applied migration files.

### 15.2 Compatibility with migration checksums

`migrations/run.js`:

- Requires unique numeric migration ordering.
- Records migration checksums.
- Rejects changes to applied migration files.
- Rejects applied migrations missing from the running release.

The last behavior has a direct rollback consequence.

After applying migration `012`, deploying an unmodified `v1.18.1` image can fail its migration startup check because that image does not contain the new migration.

### 15.3 Rollback plan

Preferred operational rollback:

1. Disable external quota reporting through configuration.
2. Restart the Hub using the supported Compose deployment workflow.
3. Verify that managed quotas, account management and usage statistics remain operational.
4. Retain the new tables and migration record.

If an application-code rollback is required, use a rollback-compatible build containing the original new migration and the previous application behavior.

Do not automatically remove migration history, drop reporting tables or modify the checksums of applied migrations.

A database restore is a separate operator-controlled recovery procedure.

### 15.4 Deployment sequence

| Stage | Change | Exit condition |
|---|---|---|
| A | Additive migration and disabled feature | Existing installations upgrade successfully |
| B | Enable source management on a test Hub | Source creation, rotation and revocation verified |
| C | Submit synthetic reported accounts | Correct isolated quota storage and display |
| D | Run a representative external integration | Stable observation ordering and expiry |
| E | Enable broader use | Cross-platform display and resource budgets verified |

No production deployment is part of this design task.

---

## 16. Implementation plan

### Milestone 1 — Contract, identity and persistence

**Objective:** establish the external reporting domain and its storage boundaries.

Add:

```text
migrations/012_hub_quota_reports.sql
src/hub/quotaReports/repository.js
src/hub/quotaReports/schema.js
tests/hub/quotaReportSchema.test.js
tests/hub/quotaReportRepository.test.js
```

Modify:

```text
tests/hub/migrations.test.js
tests/hub/mysql.test.js
tests/hub/memory-repository.js
docs/API.md
AGENTS.md
```

Implementation tasks:

- Define the versioned payload schema.
- Implement canonical measurement normalization.
- Define source and account identities.
- Implement upserts with source locking and observation ordering.
- Implement retention and capacity queries.
- Establish real MySQL integration coverage.

Exit criteria:

- An external report can be stored without creating any managed-account record.
- Repeated reports are idempotent.
- Invalid payloads cannot reach persistence.

### Milestone 2 — Source authorization and reporting API

**Objective:** expose secure source management and reporting operations.

Add:

```text
src/hub/quotaReports/auth.js
src/hub/quotaReports/service.js
src/hub/quotaReports/routes.js
tests/hub/quotaReportAuth.test.js
tests/hub/quotaReportsServer.test.js
tests/hub/quotaSourcesServer.test.js
```

Modify:

```text
src/hub/server.js
src/shared/http.js
.env.example
docker-compose.yml
```

Changes to `src/shared/http.js` should be limited to a reusable bounded strict-body parsing option if required by the accepted validation contract.

Keep `src/shared/hubAuth.js` unchanged unless a narrowly scoped helper is necessary. Extend its regression tests to prove reporting-key isolation.

Implementation tasks:

- Implement key issuance and digest verification.
- Register reporting and management routes.
- Enforce HTTPS and owner configuration.
- Implement source lifecycle operations.
- Add ingress and source rate limiting.
- Implement sanitized error translation.
- Add the disabled-by-default configuration switch.

Exit criteria:

- A valid reporting key can submit only to its own source.
- Reporting keys cannot authorize other Hub routes.
- Concurrent rotation or revocation cannot be bypassed by an in-flight write.

### Milestone 3 — Combined read model and time-based transitions

**Objective:** make reported accounts visible through existing Hub stats.

Add:

```text
src/hub/quotaReports/projection.js
src/hub/quotaReports/expiry.js
tests/hub/quotaReportProjection.test.js
tests/hub/quotaReportExpiry.test.js
```

Modify:

```text
src/hub/server.js
src/shared/limits.js
tests/shared/limits.test.js
tests/hub/limitsGeneration.test.js
tests/hub/server.test.js
```

Implementation tasks:

- Combine normalized managed and reported providers.
- Preserve reporting metadata.
- Extend privacy projections.
- Integrate generation-based cache invalidation.
- Implement freshness and retention scheduling.
- Connect effective changes to REST and SSE.
- Verify managed quota behavior when reporting is disabled.

Exit criteria:

- Full stats, summary stats and SSE carry consistent reported rows.
- Staleness and expiry work without incoming device reports.
- No reporting event changes usage totals or fleet revisions.

### Milestone 4 — Shared Web and Electron presentation

**Objective:** integrate grouped external accounts into existing quota surfaces.

Modify:

```text
src/shared-ui/core/data.js
src/shared-ui/core/i18n.js
src/shared-ui/core/overviewModel.js
src/shared-ui/app.js
src/shared-ui/views/limits.js
src/shared-ui/views/home.js
src/shared-ui/styles/app.css
src/electron/renderer/platform/winui/pages.js
src/electron/renderer/themes/macos-liquid-glass/toolbar.js
src/electron/renderer/themes/macos-liquid-glass/theme.css
src/electron/renderer/themes/macos-liquid-glass/overview.js
src/electron/macosGlassNative.js
```

Add or extend:

```text
tests/shared-ui/quotaSourceGroups.test.js
tests/shared-ui/quotaReportCards.test.js
tests/shared-ui/limitStatusHints.test.js
tests/shared-ui/refreshInterruption.test.js
tests/electron/syncDisplayStats.test.js
tests/electron/winuiWorkspace.test.js
tests/electron/macosGlassNative.test.js
tests/electron/macosOverview.test.js
tests/electron/desktopRequestRouter.test.js
```

Implementation tasks:

- Add source-name projection.
- Add source filtering and nested groups.
- Preserve existing managed-only layout.
- Add freshness-specific text.
- Remove credentialed recovery actions from external rows.
- Update Overview and native renderer projections.
- Preserve quiet-refresh interaction behavior.

Expected unchanged files:

```text
src/shared-ui/views/accounts.js
src/electron/syncDisplayStats.js
```

Their existing responsibilities should remain sufficient. Change them only if integration tests reveal an actual dependency.

### Milestone 5 — Android and iOS parity

**Objective:** ensure native clients understand the new metadata and display stale information safely.

Android source paths relative to:

```text
android/app/src/main/java/com/igng/tokenmonitor/android/
```

Modify:

```text
data/model/HubDtos.kt
ui/components/LimitsUi.kt
ui/components/Formatters.kt
ui/AdaptiveWorkspace.kt
widget/WidgetSnapshot.kt
widget/WidgetSnapshotMapper.kt
widget/WidgetRenderer.kt
```

Extend Android tests:

```text
android/app/src/test/java/com/igng/tokenmonitor/android/
  data/model/HubDtosHistoryLimitsTest.kt
  ui/components/LimitRowIdentityTest.kt
  ui/components/LimitWindowsTest.kt
  widget/WidgetSnapshotMapperTest.kt
```

iOS:

```text
ios/Jiran/Devices.swift
ios/Jiran/Overview.swift
ios/JiranShared/Usage.swift
ios/JiranShared/Snapshot.swift
ios/JiranShared/en.lproj/Localizable.strings
ios/JiranShared/zh-Hans.lproj/Localizable.strings
ios/JiranWidgets/Widget.swift
ios/JiranTests/UsageTests.swift
ios/JiranTests/PresentationTests.swift
ios/JiranUITests/ConnectedTests.swift
```

Exit criteria:

- Native clients display reported accounts without separate network requests.
- Source identity remains stable during updates.
- Expired snapshots do not persist indefinitely in widgets.
- Managed-account controls remain isolated.

### Milestone 6 — Documentation, resource budgets and release readiness

Add:

```text
docs/QUOTA_REPORTING.md
```

Modify:

```text
docs/API.md
docs/hub-compose.md
docs/privacy.md
README.md
README.zh-CN.md
AGENTS.md
```

Review the product-fact surface:

```text
website/src/data/product.ts
```

Update it only where the new capability is represented in the official site.

External reporting does not add a new provider integration to the existing supported-tools matrix. Its provider count should remain unchanged.

Deliver:

- Versioned API examples using synthetic data.
- Integration and key-rotation guide.
- Freshness and failure behavior.
- Privacy guarantees and limitations.
- Capacity guidance.
- Operational rollback procedure.
- Cross-platform compatibility notes.

### Suggested delivery structure

Because the repository is collaborative, split implementation into reviewable PRs:

| PR | Scope |
|---|---|
| 1 | Schema, persistence, versioned contract and security tests |
| 2 | Source management, reporting endpoint and combined Hub stats |
| 3 | Web and Electron quota presentation |
| 4 | Android and iOS presentation and widget parity |
| 5 | Final operator documentation, performance evidence and rollout readiness |

Keep the feature switch disabled until the necessary read and display behavior is ready.

Each PR should independently preserve existing application functionality.

---

## 17. Verification strategy

### 17.1 Schema and normalization tests

| Test | Expected result |
|---|---|
| Single account | Accepted |
| Multiple accounts | Accepted atomically |
| Empty accounts array | Rejected |
| More than 100 accounts | Rejected |
| Unknown provider | Rejected |
| Supported provider without manual login adapter | Accepted |
| Unknown nested property | Rejected |
| Duplicate JSON member | Rejected |
| Credential-bearing property | Rejected |
| URL or email in alias | Rejected |
| Invalid timestamp | Rejected |
| Excessive future timestamp | Rejected |
| Negative amount | Rejected |
| Percentage above 100 | Rejected |
| Numeric string | Rejected |
| Zero remaining quota | Preserved as zero |
| Balance without percentage | Displayable as an absolute value |
| Conflicting window values | Rejected |
| Duplicate window identity | Rejected |
| Duplicate account identity in batch | Rejected |

Verify invalid content is absent from both database records and captured diagnostics.

### 17.2 Authorization tests

| Scenario | Expected result |
|---|---|
| No reporting key | `401` |
| Invalid reporting key | `401` |
| Revoked reporting key | `401` |
| Disabled source | `401` |
| Operator session used for reporting | Rejected |
| Reporting key used for stats | Rejected |
| Reporting key used for `/api/accounts` | Rejected |
| Reporting key used for `/api/ingest` | Rejected |
| Source identity supplied in request body | Rejected |
| Source A attempts to overwrite Source B | Impossible through the scoped repository |
| Reporting over insecure HTTP | Rejected |
| Spoofed forwarded headers without proxy trust | Rejected |
| Reporting on an unconfigured Hub | Rejected |
| Key rotation during pending submission | Old authorization cannot commit after rotation |
| Repeated failure attempts | Rate-limited |

Include tests proving key digests and raw key material never appear in source-list, stats, SSE or audit outputs.

### 17.3 Database integration tests

Run against disposable MySQL instances through the repository's existing test infrastructure.

Cover:

- Fresh migrations.
- Upgrade from an existing schema through migration `011`.
- Migration reruns.
- Partial migration recovery.
- Migration checksum protection.
- Binary-collation identity behavior.
- Concurrent creation of the same account.
- Concurrent reports in opposite timestamp order.
- Concurrent source capacity enforcement.
- Transaction rollback on mixed valid and invalid accounts.
- Retention cleanup in bounded batches.
- Revocation while a request is executing.
- Account persistence across Hub restart.
- Migration-compatible rollback startup.

Specifically prove that new report submissions leave these tables unchanged:

```text
hub_accounts
hub_account_credentials
hub_account_limits
hub_account_audit
usage_events
```

Also verify unchanged device counts, usage summaries, account scheduler state and historical aggregates.

### 17.4 Cache, SSE and freshness tests

Use injected clocks and controlled timers.

Required cases:

1. Fresh report appears in both stats variants.
2. The same row appears in full and slim SSE.
3. An accepted write during an in-flight limits read cannot cause a newer reader to receive the older generation.
4. Immediate identical retry produces no additional visible update.
5. Staleness changes automatically without another ingestion event.
6. Expiry removes the row without another ingestion event.
7. An outdated observation cannot revive expired data.
8. A later successful observation restores the account.
9. Source rename updates all visible group labels.
10. Source revocation removes all associated visible accounts.
11. Timer shutdown leaves no delayed callbacks.
12. An unavailable observation retains the last successful measurement.
13. Repeated failures do not extend successful-data expiry.

### 17.5 Frontend tests

Use shared fixtures containing:

- One managed Codex account.
- Two reported Codex accounts from Pool A.
- One reported Codex account from Pool B using an identical external alias.
- One reported Claude account.
- One stale account.
- One unavailable account.
- One absolute balance.

Verify:

- All accounts appear once.
- Managed-only grouping remains unchanged.
- Identically named accounts remain distinct.
- Source labels and provider labels render correctly.
- Source selection combines correctly with provider selection.
- Health summaries match the filtered account set.
- A quiet SSE refresh does not close an open source dropdown.
- Expansion, scroll and selection state survive refresh.
- Credential-management actions are absent on external rows.
- Refresh-all labeling accurately describes its scope.
- Stale low-quota values do not produce fresh exhaustion alerts.
- Equivalent source information appears in compact Overview cards.
- Existing mixed-version fixtures continue to work.

### 17.6 Visual and accessibility verification

Test the following display configurations:

| Surface | Checks |
|---|---|
| Shared Web | Narrow mobile viewport, desktop viewport, light and dark themes |
| macOS | Classic and Liquid Glass, native dropdown attachment, narrow windows |
| Windows | Classic and Mica, selector behavior, native keyboard navigation |
| Android | Compact and expanded layouts, adaptive selection, Material controls |
| iOS | Compact and regular widths, Dynamic Type and VoiceOver |
| Widgets | Stale snapshot, expired snapshot and long source names |

Across all supported surfaces, ensure:

- Source identity is conveyed through text.
- Status does not depend exclusively on color.
- Long source names truncate without obscuring account identity.
- Reduced motion and increased contrast remain supported.
- Filters remain keyboard accessible.
- Existing platform-native control rules are preserved.

### 17.7 Performance tests

Use synthetic datasets at multiple account counts.

| Dataset | Purpose |
|---|---|
| 0 external accounts | Baseline regression |
| 10 accounts | Typical personal deployment |
| 50 accounts | Small account pool |
| 100 accounts | Batch and UI scaling |
| 512 accounts | Proposed default global capacity |

Measure:

- Request validation time.
- Database transaction latency.
- Query count per batch.
- Combined stats serialization time.
- Full and slim stats sizes.
- SSE frame sizes.
- Cached and uncached limits read latency.
- Web quota render time.
- Native quota projection time.
- Memory growth during repeated submissions.
- Effect on provider probes and device-ingestion latency.

Proposed acceptance targets for a representative test Hub:

- No per-account database query loop on the combined read path.
- No additional fleet reload on report-only changes.
- At most one effective stats invalidation for a committed batch.
- No broadcast for idempotent retries.
- Reporting contribution stays within the assigned serialized budget.
- No sustained memory growth across repeated updates of a fixed account set.
- No measurable provider-probe permit consumption by reporting.

Establish concrete latency thresholds from measured baseline hardware before declaring a performance regression.

### 17.8 Repository verification commands

The following commands exist in the inspected repository and should be used during implementation.

**Focused Node tests**

```bash
node --test tests/hub/quota*.test.js
node --test tests/hub/limitsGeneration.test.js
node --test tests/shared/limits.test.js
node --test tests/shared/hubAuth.test.js
node --test tests/shared-ui/quota*.test.js
node --test tests/electron/syncDisplayStats.test.js
```

The `quota*.test.js` files are proposed additions.

**Repository-wide checks**

```bash
npm run verify
npm run verify:ios
```

**MySQL integration**

```bash
npm run test:mysql
```

The current MySQL test launcher explicitly runs `tests/hub/mysql.test.js`. Ensure the new real-database cases are reachable from that entry point.

**Web bundle verification**

```bash
npm run build:web
node --test tests/web-build/*.test.js
```

**Android**

```bash
./android/gradlew --no-daemon -p android \
  :app:testDebugUnitTest \
  :app:assembleDebug
```

**iOS**

Use the existing simulator `xcodebuild` test configuration from `.github/workflows/ci.yml`.

**Native desktop verification**

```bash
node scripts/browser/native-theme-smoke.js
node scripts/browser/winui-smoke.js
```

Run the interactive native smoke tests on their supported operating systems.

Use the existing CI jobs for full builds, MySQL integration, Compose smoke verification and platform builds. Fast local checks and any necessary local build copies must follow the repository's scratch-directory rules.

No production database is required for verification.

---

## 18. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| External program receives operator credentials | Excessive Hub access | Dedicated reporting authorization |
| Reporter submits credentials accidentally | Sensitive data exposure | Strict recursive allowlists, restricted text and sanitized errors |
| Malicious source submits fabricated quota | Misleading display | Explicit external attribution and revocable source access |
| Identical aliases across sources | Incorrect account merging | Source-scoped identity and server-generated row IDs |
| Old batch overwrites fresh quota | Incorrect availability information | Observation-time ordering |
| Replayed observation stays fresh | Persistent misleading readings | Freshness based on successful observation time |
| Expired data remains in cached stats | Stale display | Quota-boundary scheduler and read-time guards |
| External quota enters usage accounting | Incorrect billing data | Independent tables, services and regression tests |
| Account pool overloads stats and SSE | Client instability | Account limits, serialized budgets and coalescing |
| Managed refresh attempts external accounts | Failed probes and confusing errors | Separate persistence domain |
| Older clients obscure source attribution | Ambiguous account identification | Compatibility aliases and documented client requirements |
| Rollback image fails migration validation | Hub startup failure | Feature switch and migration-compatible rollback build |
| Source database outage | Missing or misleading quota | Bounded stale fallback and operational diagnostics |
| Arbitrary aliases conceal secrets | Privacy risk | Restricted aliases and optional numeric-only reporting mode |

---

## 19. Acceptance criteria

The feature is ready for release when all of the following hold.

### Functional

- [ ] An external program can create an account by submitting its first quota observation.
- [ ] A later observation updates the same account.
- [ ] A batch can contain multiple providers.
- [ ] Identical reports are idempotent.
- [ ] Outdated observations cannot overwrite newer results.
- [ ] Independent sources can use identical external IDs.
- [ ] Managed and reported accounts appear together in existing quota views.
- [ ] Users can identify and filter the reporting source.
- [ ] Stale values are visibly identified.
- [ ] Expired values disappear automatically.

### Security

- [ ] Provider credentials are absent from the reporting schema and storage model.
- [ ] Reporting keys cannot authorize any operator operation.
- [ ] Reporting programs cannot select or modify another source.
- [ ] Reporting keys are independently revocable and rotatable.
- [ ] Raw reporting keys are absent from persistent Hub storage and logs.
- [ ] Invalid request contents are never echoed through diagnostics.
- [ ] Reporting requires configured authentication and secure transport.

### Isolation

- [ ] No device records are created.
- [ ] No usage events or billing estimates are generated.
- [ ] Existing consumption totals and history revisions remain unchanged.
- [ ] No provider probes, OAuth requests or credential refreshes are triggered.
- [ ] Existing managed-account behavior remains intact.

### Compatibility

- [ ] Existing Hub installations upgrade without a data backfill.
- [ ] Reporting-disabled installations retain existing behavior.
- [ ] Full stats, summary stats and SSE contain equivalent external quota data.
- [ ] Web and connected Electron render source-aware cards.
- [ ] Android and iOS handle the additive schema.
- [ ] Widgets respect expiry.
- [ ] Migration-compatible rollback is verified.

---

## 20. Decisions requested before implementation

The following choices materially affect implementation scope.

| Decision | Recommended default | Alternative |
|---|---|---|
| **Storage boundary** | Dedicated source and report tables | Extend existing managed-account tables |
| **Reporting authentication** | Mandatory per-source write-only keys | Reuse the operator credential, strongly discouraged |
| **Account aliases** | Restricted opaque external IDs and sanitized display aliases | Numeric slots only for stronger privacy enforcement |
| **Management interface** | Owner-only API in v1 | Include a minimal Web source-management subsection |
| **Source grouping** | Provider first, source second, plus source filter | Source-first layout |
| **Freshness** | Stale after 15 minutes, hidden after 24 hours | Different source-configurable defaults |
| **Failed observations** | Support `unavailable` with last-good retention | Accept successful observations only in the initial release |
| **Balance support** | Restricted amount and currency | Percentage and allowance windows only |
| **Platform delivery** | Web, Electron and native-client parity before broad enablement | Release the compatible Hub API and Web display first |

My recommended implementation adopts all defaults in the middle column.

The simplest scope reduction, if needed, is to postpone explicit failed-observation reporting and rely on time-based staleness. The dedicated authentication boundary, isolated storage and integrated quota display should remain part of the initial release.

---

## 21. Final recommendation

Build external quota reporting as a small, isolated Hub subsystem with a shared presentation layer.

The feature should feel straightforward to an operator:

1. Create a reporting source.
2. Supply its dedicated reporting key to an external program.
3. Submit normalized quota observations.
4. View the reported accounts alongside existing Hub-managed accounts.
5. Filter by source and inspect freshness when needed.

This design preserves Jiran's existing provider-account model, keeps provider credentials outside the reporting workflow, and makes externally collected quota information available across the product without creating a second quota application.

---

## Appendix — Read-only assessment record

- **Repository inspected:** `IGNGserver/jiran-monitor`
- **Release baseline:** `v1.18.1` at `6a96b322`
- **Additional locally available baseline:** `origin/main` at `3ae4041f`, also declaring version `1.18.1`
- **Inspection method:** Read-only Git object inspection, source tracing, migration review, API review, client presentation review and test/CI configuration review.
- **Repository state:** The existing main working directory was on `main`, one commit behind the locally recorded remote-tracking branch. No modification was made to that state.
- **Branch or worktree created:** None.
- **Repository changes:** None.
- **PRs created or modified:** None.
- **Database access:** None.
- **Builds, test execution and CI runs:** None. Verification commands above are planned implementation checks.
- **Cleanup:** No task artifacts or worktrees were created.
- **Remote freshness:** No fetch was performed, preserving the requested read-only Git state.

This appendix describes the original assessment. The approved v1 contract is documented in [External quota reporting](../API.md#external-quota-reporting).