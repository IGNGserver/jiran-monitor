# Model records and fingerprint checks

Classic, Liquid Glass and Mica support this feature in desktop local mode. It is independent of the usage collector, Hub, agent and mobile clients. Usage totals, prices and billed model labels do not change.

## Inspect local records

Open **Overview → Top models**, **Usage → Models** or **Usage → Sessions**. A diamond draws attention to differences. Use **Differences only** to narrow the model list. Open a model to see the first difference in scope, coverage, affected sessions and recorded calls. Open a call to inspect available identifiers and navigate to its original question. History charts mark days with changes. The accompanying event list also works with a keyboard.

The desktop reads changed local sessions in a worker. Claude Code can record response names and request IDs. Codex may record a requested model, effort and response metadata. OpenCode can provide a client model and provider. A missing field stays unknown. Only calls with two names count as comparable. A tool can record several calls for a single question. Dates apply to the call time, preserving the original question number across midnight. Records with no usable time cannot be assigned to a range.

Names and backend identifiers are observations. Neither proves which model served a request. A gateway can use aliases or change its deployment. Mark a known alias to acknowledge that exact pair for the recorded tool and provider. If no provider is recorded, the rule covers that tool's unknown-provider group. Undo from the record or Settings. The original names remain visible. Distinct connections can share a provider or have no identifying information.

**Settings → Behaviour → Model fingerprint** controls local analysis and retention in the shared interface. Mica places these controls directly in Settings. Indexing defaults to 30 days, with 7 and 90 day options. The in-memory index covers up to 500 recent supported sessions, 2,000 calls per session and 10,000 calls overall. A partial indicator covers pending, unavailable or limited data. Shorter retention also removes older endpoint summaries. Clear stops automatic checks, removes aliases and summaries and sets a cutoff so old calls do not immediately reappear. Original transcripts remain untouched.

## Optional paid requests

Use the model detail or Settings to test an OpenAI-compatible Chat Completions endpoint. Enter the complete base URL, including its API prefix, the requested name and an optional key for that service. Check the destination. Only HTTPS and local loopback HTTP are accepted. Redirects, embedded credentials, queries and fragments are rejected. Only the built-in tasks, chosen model, generation parameters and optional bearer key go to that service. No conversation or local account credential is sent.

- **Check endpoint** runs once. A completed compatible run with at least eight distinct prompts, no conflicting returned names and low repeat variation can serve as a manual reference. Select a reference with the same requested name. Compare matching request counts for best results.
- **Set up automatic checks** asks for explicit authorization per endpoint and model. Choose 8, 12 (default) or 24 requests per batch. Existing indexed activity can trigger the first batch immediately. Later batches need fresh local activity for that name and a 24-hour cooldown. A model name triggers scheduling only. The original connection of a historical call may be unknown.
- The limit is per endpoint and model, including its API path. Up to ten authorizations can coexist. Each batch reserves its full allowance before sending. Stopping cannot cancel charges for accepted requests. A failure pauses the job. Stop and authorize again after correcting the problem. Stopping, clearing, disabling analysis, pausing collection, entering client mode or quitting drops automatic authorization. Closing to the tray leaves the app running.
- The key stays in memory for the authorized operation. Restarting requires fresh authorization. Short route codes distinguish endpoints on the same host without storing their full paths.

Each request asks for temperature zero and at most two completion tokens. Some reasoning models and gateways reject these options or return no visible content. Each request has a 15-second deadline and a 256 KiB response limit. The batch stops at the first failure.

## Understanding comparisons

Version 2 uses short bilingual tasks with constrained answers. The default batch uses eight distinct tasks and four repeats. The 24-request batch repeats all twelve tasks. Repeat variation is the mean fraction of answers outside the most frequent response on each repeated task. Eight requests provide no within-batch repeat estimate. An automatic baseline uses the first eligible retained run of the same version, route, model and batch size. Older versions can be viewed but cannot be used as references.

The engine averages total variation distance across common response hash distributions and the absolute difference in reported prompt token counts divided by the larger count. At least eight common tasks are required. The token comparison also needs eight positive paired input counts. More than 10% repeat variation makes response comparisons inconclusive. A token distance of at least 30% independently flags a deviation. Otherwise a response distance of at least 75% flags a deviation. At most 25% response distance and 10% token distance indicates closeness. Two successive completed deviations against the same automatic baseline produce a sustained change event.

The thresholds are experimental. A close match cannot establish identity or quality. Different tokenizers, templates, sampling or deployment changes can shift these scores. An endpoint can route tests differently from earlier traffic.

## Local storage

Desktop-only IPC uses `/api/model-evidence/monitor`, `/api/model-evidence/calls`, `/api/model-evidence/history` and `POST /api/model-evidence`. Under desktop user data, `model-monitor.json` holds preferences, aliases, the clear cutoff and hashed route scheduling watermarks. Watermarks survive clearing to avoid repeated charges. `model-evidence-runs.json` holds up to 200 retained summaries with time, host, route hash, requested and returned labels, token statistics, response hashes, comparisons and reference IDs. Short-answer hashes can be guessed. Neither file contains raw replies, keys, transcript text or per-request IDs.
