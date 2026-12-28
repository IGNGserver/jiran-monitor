# Model records and model fingerprints

Jiran separates two things that are easy to confuse:

1. **Local model records** — what Claude Code, Codex, OpenCode and the other supported tools
   recorded on this device. Desktop local mode indexes session metadata off the collector path and
   shows differences in the local trace. It makes no network requests.
2. **API channel fingerprints** — owner-configured Hub profiles that ask a service for its reported
   model identifier and, optionally, compare forced-choice answers over time. The Hub runs them
   manually or on an explicitly authorized schedule while all clients are closed.

A reported name or a consistent answer pattern is evidence from the provider; it cannot
authenticate the underlying weights, prove substitution or explain a past local call. Billing,
usage attribution, quota accounts, session transcripts and local alias rules stay independent.

## Local model records (desktop local mode)

Open **Overview → Top models**, **Usage → Models** or **Usage → Sessions**. A diamond draws
attention to differences. Use **Differences only** to narrow the model list. Open a model to see
the first difference in scope, coverage, affected sessions and recorded calls. Open a call to
inspect available identifiers and navigate to its original question. History charts mark days
with changes. The accompanying event list also works with a keyboard.

The desktop reads changed local sessions in a worker. Claude Code can record response names and
request IDs. Codex may record a requested model, effort and response metadata. OpenCode can
provide a client model and provider. A missing field stays unknown. Only calls with two names
count as comparable. A tool can record several calls for a single question. Dates apply to the
call time, preserving the original question number across midnight. Records with no usable time
cannot be assigned to a range.

Names and backend identifiers are observations. Neither proves which model served a request. A
gateway can use aliases or change its deployment. Mark a known alias to acknowledge that exact
pair for the recorded tool and provider. If no provider is recorded, the rule covers that tool's
unknown-provider group. Undo from the record or Settings. The original names remain visible.
Distinct connections can share a provider or have no identifying information.

**Settings → Behaviour → Model fingerprint** controls local analysis and retention in the shared
interface. Mica places these controls directly in Settings. Indexing defaults to 30 days, with 7
and 90 day options. The in-memory index covers up to 500 recent supported sessions, 2,000 calls
per session and 10,000 calls overall. A partial indicator covers pending, unavailable or limited
data. Clear removes aliases, membership settings, saved checks and legacy summaries. It sets a cutoff so old calls do not
immediately reappear. Original transcripts remain untouched.

### Membership checks

On macOS, **Usage → Model Fingerprints** opens **Local membership** in Classic and Liquid Glass,
even while connected to the Hub. If you select **API channels**, it stays selected during refreshes.
Leaving the tab and returning opens **Local membership** again. Links to API runs and alerts
open the corresponding API detail directly.
On Windows and Linux, use **Settings → Model Fingerprint → Local membership**.
Resume collection and enable local model records if prompted.

**Local membership** reads this computer's records even if the Hub lacks fingerprint support.
Switching panes keeps a pending exercise and stops the other pane's polling. Hub schedules
continue independently. The device and date filters do not affect either pane.

1. Select Antigravity, Codex or Claude Code. In the client, check the signed-in account, quota,
   payment source and selected model. Choose the corresponding billing source in Jiran. Leave it
   unverified when unsure. A client record cannot verify an active subscription or the invoice.
2. Optionally choose the expected model ID and effort. For Antigravity, select the base label
   separately from a recognized effort suffix. Refresh after receiving a reply. The records
   distinguish client labels, request names and response metadata. Missing fields stay unknown.
   Use the filters to inspect differences, a breakdown by model and effort, or multiple labels
   within one question. Aliases, automatic routing and background agents can explain changes.
3. Select **Copy test** for a fixed six-question exercise covering programming, logic and math.
   Send the copied text yourself in a new chat with one model selected. Sending can consume quota
   or cost money. Jiran never sends the exercise. Refresh and review the matched result, then
   save it. If no answer was recorded, paste just the numbered line and six answer letters.
   A matched score is marked as unsaved until you save it. Saving or grading a pasted answer
   brings the latest result for that client into view, with the total, subject scores and missed
   question numbers. Refreshing records keeps your reading position.
   A code lasts one hour. Discard and restart when a code matches multiple questions.
4. **Test with quota readings** adds manual remaining percentages before and after the exercise.
   **Quota only** can also record ordinary use. Use the same account, model group and reset
   window both times. Discard the check if any changed. Where local readings already exist,
   a standard exercise can compare two fresh samples for one account in the same window.
   When no device reading is available, enter the percentages yourself. The desktop never
   probes accounts or fills a missing reading with a Hub quota.
   Shared quota changes in percentage points cannot be attributed to an individual request.
5. Repeat with the same model, effort and billing choice. Jiran compares the earliest retained
   compatible score and shows changed question numbers. Pasted and matched answers stay
   separate. Mixed labels and missing model or effort exclude a score from comparison.
   Six fixed questions have a low ceiling and can be memorized. Keep results as repeatable
   observations. They cannot identify the backend model or prove a downgrade.

![Membership checks on macOS with sample data](design/desktop-membership-checks.png)

Antigravity coverage is separate from the three background session readers. The worker checks
`~/.gemini/{antigravity,antigravity-ide,antigravity-cli}/brain/<uuid>/.system_generated/logs/transcript.jsonl`
when viewing the local checks or refreshing. It uses completed planner responses and explicit
user input boundaries. The scan covers up to 500 recent transcripts, the last 4 MiB and 2,000
responses per file, and 10,000 responses overall. Logs can be missing, incomplete or rotated.
The monitor keeps a pending exercise in memory. Changing retention, pausing, disabling analysis,
switching between local and connected modes or quitting drops pending checks. Saved results are limited to 60 per app
within the selected 7, 30 or 90 days. Clear one app's checks to remove its preferences, pending
test and saved results. Original conversations remain in the client.

### Legacy desktop-local active probes are retired

Earlier desktop versions could send paid endpoint tests and automatic local probe batches from
local mode. Those entry points are retired: local mode reads records, scores user-run exercises and displays legacy
history. It makes zero provider requests, keeps keys out of storage, and never uploads local
evidence to the Hub. Use a Hub Model Fingerprint profile for active checks. Connected desktop
clients proxy that Hub page; no provider traffic originates from the connected desktop itself.

Under desktop user data, `model-monitor.json` holds local analysis preferences, aliases, membership
expectations, saved result summaries and the clear cutoff; legacy watermarks, if present, are kept only to avoid re-reading old records.
`model-evidence-runs.json` is retained read-only as legacy history where present. Neither file
contains raw replies or keys. Full trace IPC stays restricted to local mode
(`/api/model-evidence/monitor`, `/api/model-evidence/calls`, `/api/model-evidence/history`).

Connected membership uses `/api/model-evidence/membership` over desktop IPC only. The main
process reads local collector sessions for Codex and Claude Code and independently checks
Antigravity transcripts on demand. It omits session IDs, account keys, alias rules, legacy runs
and raw responses from the membership result. This route has no Hub HTTP counterpart.

## Hub model fingerprints

### Where it lives

An authenticated secure Hub advertises `capabilities.hubModelFingerprints: true` and
`capabilities.modelFingerprintVersion: 1` in `GET /api/capabilities` only when the feature is
enabled, the Hub has a configured owner, and the request uses HTTPS (or a trusted TLS-terminating
proxy). Public health/stats never carry that flag. The feature fails closed for an unconfigured
anonymous local-owner Hub and does not accept query credentials.

On macOS, open **Usage → Model Fingerprints** (`#/usage?tab=fingerprints`) after Sessions.
The tab stays visible in Classic and Liquid Glass. Choose **API channels** for Hub profiles,
comparisons, run history and alerts. This pane shows connection guidance when the Hub is
unavailable or lacks support. Earlier links to the Management section still open this tab.
Web/PWA and other connected desktops use **Settings → Model fingerprints**
(`/settings?section=model-fingerprints`). Android and iOS/iPadOS use **More → Model fingerprints**.
All clients read and mutate the same Hub resources under `/api/model-fingerprints/*`.
Every valid owner session can manage profiles, spend and acknowledgement. There is no
read-only role in this release.

### Profiles and credentials

Create a profile with a name, canonical API base URL, protocol, requested model identifier,
expected model identifier, optional exact accepted aliases, recipe/preset/output cap, optional
private-network opt-in, and a write-only API key. **Save makes zero generation requests.** The
expected identifier starts mirroring the requested one until edited. Aliases are exact,
case-sensitive identifiers; changing them affects future runs only.

- Protocols: `openai_chat` (standard or legacy preset), `openai_responses`, `anthropic_messages`.
- Recipes: `identity_v1` (one request, visible output establishes invocation success; content is
  not used for identity) and `comparison_v1` (six fixed multilingual forced-choice tasks plus two
  repeats; eight requests total).
- Output caps: 128, 512 or 2,048 requested output units per request; no temperature, seed, top-p
  or effort parameters are forced.
- Auth phase 1 is `api_key` only. The resolver seam (`resolve → ephemeral authorizer`) is ready
  for future OAuth/subscription grants, with no OAuth flow in this release.
- Credentials are encrypted on the Hub with a dedicated fingerprint keyring
  (`JIRAN_FP_KEY`, optional `JIRAN_FP_PREVIOUS_KEYS` JSON array) using an AES-256-GCM envelope
  bound to purpose, profile ID, auth kind, binding revision, protocol and canonical base URL via
  authenticated additional data and plaintext context. The key material is independent from the
  owner login, quota account keyring and backup. Envelopes are never returned by reads, exports or
  logs; key input is cleared from client memory after submit/navigation/background/error. Changing
  the destination or protocol requires entering a fresh credential. Key replacement increments the
  binding revision and invalidates evidence/consent. Rotation rewraps dormant bindings in small
  batches and keeps previous versions available for the operator's backup window.
- A destination or credential edit invalidates the profile's comparison evidence, retires its
  reference and pauses automation until a fresh manual check and schedule consent. Cosmetic name
  changes preserve evidence and consent. Credential removal disables the profile and cancels
  remaining work.

### Destination safety and private/LAN gateways

By default only public DNS names over HTTPS on port 443 are allowed. Validation happens before
saving and again at every connection; the connection is pinned to the vetted address, keeps the
original TLS hostname/certificate verification, blocks redirects, does not use an unvalidated
proxy and caps responses at 256 KiB. Userinfo, queries, fragments, encoded separators, dot
segments, ambiguous host syntax and full operation paths are rejected. Public destinations must
resolve exclusively to public unicast addresses.

Private/LAN/homelab endpoints are supported through either:

- `JIRAN_FP_LAN_BASES` — a comma-separated operator allowlist of canonical base URLs (or origins)
  for HTTP/custom-port/private destinations; or
- the explicit per-profile `allowPrivateNetwork` opt-in, which accepts HTTP, custom ports and
  private/LAN/loopback resolutions (RFC1918, loopback, CGNAT and IPv6 ULA; mixed public/private
  answers are refused).

Cloud metadata addresses (`169.254.169.254`, `fd00:ec2::254`, `100.100.100.200`, mapped forms)
and link-local destinations are always blocked, including under opt-in.

### Running and scheduling

**Run now** creates a durable Hub job and opens its progress view. A client-generated operation ID
makes retries idempotent: a duplicate returns the original job, even if finished, and a conflicting
payload returns 409. The plan shown before running includes the request count, maximum output units
and a charge warning; comparison or changed plans require explicit review. Closing the client
does not cancel the job.

**Schedule** is a separate, revocable authorization for paid calls. Choose 6, 12, 24 or 168 hours
(default 24); the first slot is one interval after enablement. The Hub uses a UTC interval grid
with stable positive jitter (up to 5% of the interval or 10 minutes, whichever is smaller). The
schedule review shows next local/UTC times, worst-case calls and output units, shared budget
contention, “The Hub keeps running when this app is closed” and that alerts are in-app only.
Enabling requires a complete manual check on the current invocation settings and a server-issued
plan version (`schedulePlans[intervalMinutes]`). Disabling needs only the revision and false and
cancels scheduled work only; manual work keeps running. Pausing a schedule never clears unrelated
evidence. After downtime the newest missed slot is either run or skipped (skips over one hour late
are recorded); the Hub does not catch up on every missed interval. A manual run close to a slot
can consume that slot, and automatic runs wait at least 15 minutes after a manual run on the same
route.

All triggers share the same rolling 24-hour ledger and concurrency limits: 96 requests and 49,152
requested output units per Hub, 48 requests per origin, 32 per route, at most 8 requests and 16,384
output units per batch, at most 50 profiles, 20 enabled schedules, 20 queued runs, 2 physically
active requests per Hub, 1 per origin and 1 active run per profile, 4 manual admissions per minute
and a 60-second route cooldown. Reservations are never reset by edits, deletion, restart or
clearing history; accepted requests may still bill. Provider 429s create a shared origin hold of
at least 15 minutes (honoring a longer Retry-After); holds beyond 24 hours require an audited
owner `review-hold` action after the provider deadline. DNS/transport/timeout/5xx failures back
off 5, 15, 60 and 360 minutes and pause automation after five consecutive failures. Repeated empty
or exhausted output pauses automation after two and suggests a preset change. Run cancellation is
best-effort; an already accepted provider request can still bill. The Hub never retries a paid
POST automatically and never follows redirects.

### Evidence and incidents

The evaluator is a pure versioned server function; clients render its decision.

- **Invocation outcome:** `ok`, `partial`, `provider_error`, `transport_error`,
  `invalid_response`, `insufficient_output`, `blocked`, `cancelled`, `unknown_dispatch` and typed
  reason codes such as `output_limit`, `unsupported_parameter`, `provider_auth_failed` or `timeout`.
- **Identity:** trim outer whitespace and compare case-sensitively with the expected ID plus
  explicit aliases. `expected`, `accepted_alias`, `unexpected`, `mixed` or `unknown`. Missing,
  redacted or failed evidence is `unknown`; labels that look like credentials or personal data are
  never rendered (`label_redacted`).
- **Behavior:** `not_requested` for identity runs; `no_reference`, `inconclusive`, `consistent` or
  `drift_candidate` for comparable complete comparison runs. A pinned reference is built from two
  distinct eligible completed manual comparison runs with stable repeats and at least five of six
  matching choices. At most one changed stable task is `consistent`; four or more is
  `drift_candidate`; the middle is `inconclusive`. Two qualifying drift candidates or unexpected
  labels at least 15 minutes apart are required to raise severity. A contradictory, failed or
  incomplete run cannot resolve an incident, and no extra paid request is issued to confirm.

`hub_fp_incidents` is the in-app alert inbox with **Needs attention**, **Acknowledged** and
**Resolved** filters. Incidents are upserted by profile, evidence revision and family (separate
coverage causes where remedies differ). Acknowledgement is Hub-wide, persists through identical
repeats, and does not disable monitoring or reset streaks; escalation or a materially different
cause reopens the same incident. Profile deletion resolves active incidents as `profile_deleted`;
configuration changes resolve them as `configuration_changed`; recovery requires decisive
evidence. Navigating away never acknowledges. There is **no** Webhook, Bark, Telegram, email, push
service, browser notification permission, native system notification, widget payload or automatic
popup. Clients poll foreground status and active-run progress; there is no background client
worker and no client-side scheduler.

### Compare channels

On clients with **Model fingerprints → Compare channels**, the report uses
existing Hub checks and makes no paid requests. The read-only endpoint is
`GET /api/model-fingerprints/insights`. Clients can check for `insightsVersion: 1`
in fingerprint options before showing the report.
With no reference selected, review batch success, median time for individual
successful requests, reported input counts and unusual model labels.

To compare a gateway with a direct provider, configure each as a separate profile.
Choose **Behavior comparison** for both. Use the same expected model, protocol,
preset and output cap. The requested alias may differ. Run two qualifying manual
batches on the trusted route and pin the reference there. These initial checks
can incur charges. Choose that reference in the comparison view. The Hub displays
its source host and uses the frozen answers without replacing any other pin.
The operator chooses which service to trust. A matching response does not
authenticate a model, an endpoint or a historical request.

The reference banner reports the most recent finished source check against
the frozen pin. No follow-up appears as unchecked. A failed, unscorable or
ambiguous check, or one with a missing model name, leaves the review
inconclusive. A reported name outside the accepted set takes precedence over
an answer match. Review a divergent source before interpreting other routes.
The comparison still uses the pin until the owner changes it. Creating a new
pin requires two batches from the current credential revision and current
task and evaluator versions. Each must retain all eight observations in the
expected order within the 14-day retention period.

- The window covers the last 14 days by queue time. It counts finished, dispatched
  batches of the current evidence and credential revisions. Cancelled, interrupted
  and unsent runs are excluded. The two batches used to create a new pin belong
  to the prior revision. A channel can therefore show no runs immediately after
  pinning. Median request time includes the full response, including successful
  calls in a batch that later failed.
- Answer agreement divides matching answers by comparable answers across complete
  stable batches. Repeats check consistency and never add points. Only matching
  task and evaluator versions participate. Recent checks link to original runs,
  whose stored behavior verdict always uses the reference active at run time.
  Expand **Comparison details** to see each stable task's match count and the
  batches left out of answer scoring. Each excluded batch has one reason,
  in priority order of failed invocation, unavailable or incompatible samples,
  invalid answer format, then inconsistent repeats. A complete set of input
  token readings can still be useful when the answers do not score.
- A routing review hint requires two stable answer patterns that differ on at
  least four of six tasks. Each must recur at least twice with a switch back.
  A single deployment change does not trigger the hint. Fewer than four stable
  batches leave alternation unknown. Sampling or configuration differences can
  also explain changes. The report shows how often the first qualifying pair
  occurred and which tasks differed, even with no reference selected. This
  hint does not open an incident.
- Input differences compare the median of complete eight-request input totals
  with the pinned input total. Both source batches must have identical positive
  counts at every position. New pins store the resulting total with the existing
  reference features. For older pins the Hub can derive it while both original
  manual batches remain in the window and match the source profile, credential
  revision and task versions. Unknown counts stay blank. Tokenizers, prompt
  templates and reporting conventions may differ. This comparison has no
  effect on usage totals, pricing or quota records.

### API summary and operator settings

All routes are relative to `/api/model-fingerprints` and require owner authentication, HTTPS and
JSON-only mutations bounded to 16 KiB. Responses are `Cache-Control: no-store`. Lists use bounded
cursor pagination. Key endpoints: `GET /options`, `GET /status?since=`, profiles CRUD,
`GET /insights` (optional `referenceId`), `DELETE /profiles/{id}/credential?baseRevision=`,
`PUT /profiles/{id}/schedule`,
`PUT /profiles/{id}/reference`, `POST /profiles/{id}/review-hold`, `POST /profiles/{id}/runs`,
`GET /runs`, `GET /runs/{id}`, `POST /runs/{id}/cancel`, `GET /alerts`, `GET /alerts/{id}` and
`POST /alerts/{id}/ack`. Errors use a stable `code` (mirrored in `error`); provider failures are
run outcomes, never Hub login errors.

Operator environment variables (Compose defaults feature-off):

- `JIRAN_FP_ENABLED=1` — mount the service and start the worker when the keyring is usable.
- `JIRAN_FP_KEY` — 32-byte fingerprint keyring material (64 hex characters or canonical base64).
- `JIRAN_FP_PREVIOUS_KEYS` — JSON array of previous key material for decryption/rotation.
- `JIRAN_FP_LAN_BASES` — optional comma-separated private/LAN base URL or origin allowlist.

The database switch `hub_fp_control.dispatch_enabled` is an operator kill switch (not a public
route; set it off for maintenance or restore drills). The schema is additive in
`migrations/011_hub_model_fingerprints.sql`; it is numbered `011` to avoid colliding with
`010_scoped_model_pricing.sql`. Retention: active-run samples 14 days, terminal runs 90 days,
resolved incidents 90 days, audit 180 days, reservations 48 hours, released holds 48 hours,
retired references 90 days and tombstones after dependents expire (~91 days). Tombstones scrub
editable fields immediately while history ages out; accepted requests may still bill.

See also [Privacy Policy](privacy.md).
