# Privacy Policy

Jiran is local-first. It processes AI-tool usage logs on the device and does not send analytics or telemetry to the project maintainer. The project does not operate a hosted data-collection service.

## Network features

Jiran makes network requests only for documented or user-enabled features:

- Packaged builds check GitHub Releases for updates.
- The exchange-rate lookup fetches its public data source.
- Quota accounts you add to the Hub contact their provider when the Hub refreshes them. A credential you pasted or an OAuth sign-in you completed is sent only to that provider; the desktop app itself does not probe provider accounts or upload local credentials.
- [Hub model fingerprints](#optional-model-fingerprint-checks) let your Hub contact the endpoint you configure.
- Multi-device sync sends data to the hub URL configured by the operator.

These requests are processed under the privacy policy of the service receiving them, including the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) for update checks. Review the applicable provider's privacy policy before enabling a provider-backed integration.

## Optional model fingerprint checks

Channel comparisons use existing Hub observations. Pinning a reference keeps the
stable aggregate input token count with the frozen choices when both source runs
agree. The report shows task numbers, counts and reasons for exclusions.
It omits the prompts, answers and credentials. Viewing the report sends no
extra requests to providers and uploads no local session data.

In desktop local mode, a background worker reads changed Claude Code, Codex and OpenCode sessions to index model metadata locally. This defaults on and can be disabled. The in-memory index excludes conversation text and makes no network requests; legacy desktop-local active probes are retired. Active checks are Hub Model Fingerprint profiles: the Hub stores the encrypted API key (dedicated fingerprint keyring), sends only built-in tasks, the selected model and bounded parameters to the endpoint you configure, and runs manually or on an explicitly authorized schedule while clients are closed. They may incur charges. The key is never returned to clients or written to logs; client input is cleared after submit/navigation/background/error. The Hub stores bounded run/incident/audit projections and encrypted bindings, not raw prompts, replies or provider error bodies; retention is described with the profile and inbox. Local desktop files hold preferences, aliases, a clear cutoff and legacy history summaries (no raw replies or keys). Original transcripts remain. See [model records and model fingerprints](MODEL_EVIDENCE.md).

[Membership checks](MODEL_EVIDENCE.md#membership-checks) run locally on desktop. Even when connected to a Hub, selecting **Local membership** reads available Antigravity, Codex and Claude Code records on this computer in a worker. The membership view uses only device readings or the percentages you enter. It never substitutes a Hub account or a different device’s quota. It recognizes the fixed exercise and answer in the selected client’s local records. Only you can send the copied exercise in that client, which may use quota. The membership feature never reads account credentials, contacts providers or syncs results to the Hub. Pending codes stay in memory. Desktop `model-monitor.json` can retain the expected and recorded model and effort, billing choice, time, evidence source, six correctness flags and paired quota percentages. It excludes account identifiers, test codes, conversation text and raw answers. Clear individual app results or all local analysis at any time.

## Multi-device sync

Multi-device sync is optional and has no Jiran-operated default server. The operator chooses and controls a Docker Compose Hub deployment and its infrastructure.

When enabled, sync can send device identifiers and metadata; aggregate token and cost totals; client, model, session, and project attribution; and retained usage history. Project attribution can include an opaque project identifier and workspace-folder label, but never an absolute workspace path. Devices do not upload provider quota: the Hub refreshes the accounts you added there — keeping a hashed account identifier, account email, and plan label so it can distinguish accounts — and pushes the normalized limit status back down to connected clients.

Sync does not send raw AI logs, prompts, source code, conversation content, OAuth credentials, access or refresh tokens, provider cookies, API keys, or raw provider responses. The revocable device-session token is sent only to the configured Hub as an authentication header (or the browser host's HttpOnly cookie); it is not sent to the project maintainer or any third party. See the [API documentation](API.md) for the current wire format and public-endpoint redactions.

Data retention and access on a synchronized deployment are controlled by the operator of that hub and its infrastructure provider.
