# Model fingerprint checks

In the shared desktop interface, choose local mode and open **Usage → Models** or **Usage → Sessions**. Open a record and choose **Check endpoint**. The desktop client can also inspect local session calls for Claude Code, Codex and OpenCode. Hub, agent, Android and the native Windows Mica presentation do not expose this tool.

![Local fingerprint check against a simulated service](design/model-evidence.png)

## Inspect a session

**Inspect local session calls** reads the entire session on demand, even if a shorter usage period is selected. Claude Code assistant records can include the response model and a request ID. Codex turn context can supply a requested model and effort. OpenCode messages can include a client model and provider. Missing data stays unknown. The reader groups calls under their original question numbers and sends only the projected metadata to the interface. A transcript can omit or misreport the upstream model.

## Compare two endpoints

1. Use a trusted OpenAI-compatible Chat Completions base URL including its API prefix, such as `https://api.example.com/v1`. Enter a model name and a key for that service. Check the destination before submitting.
2. Run without a reference. Use at least eight requests. Only complete runs with eight distinct prompts and no conflicting model names can be selected as references.
3. Enter the endpoint under test and its own key. Select the same requested model and the earlier run by host and time. Repeat with the same number of probes. Endpoints with the same host and different paths share a display label. Check the timestamp carefully.
4. Inspect the returned names, request IDs, backend fingerprints, usage and differences. Follow up with the provider using request IDs when available. Model aliases and wrapper changes can explain a mismatch. A matching name alone gives no assurance of identity.

The explicit action sends 1–40 requests, default 12, and may incur charges. It uses 12 fixed English and Chinese prompts in a reproducible order, repeating them for larger runs. The client requests temperature zero and at most two completion tokens. Some reasoning models and gateways reject these options or return no visible content. Each request has a 15-second deadline and a 256 KiB response limit. The run stops on the first failure. Cancellation stops further requests. A provider can still charge for a request it already received.

## Interpreting the result

For each common prompt the engine compares normalized response hash distributions by total variation distance. It averages the per-prompt distances, giving each prompt the same weight. It also averages the absolute difference in reported prompt token counts divided by the larger count. Token distance requires eight shared prompts with positive input counts.

- `metadata_match` means all replies reported the requested name and no reference was selected.
- `metadata_mismatch` marks a different returned name, including a possible alias.
- `match` requires a response distance at most 25% and a token distance at most 10%.
- `anomaly` flags a response distance of at least 75% or a token distance of at least 30%.
- `inconclusive` covers intermediate results, incomplete runs and too few comparable prompts. `failed` means no usable answer was obtained.

The thresholds are experimental heuristics. Scores describe differences from a user-selected baseline. They are uncalibrated for model identification. Sampling variance, templates, tokenizer revisions and deployments can change scores. A gateway can route probes differently. This check cannot prove the identity, reasoning budget or quality of an earlier request.

## Storage and transport

The desktop IPC routes are `/api/model-evidence/calls`, `/api/model-evidence/history` and `POST /api/model-evidence`. The main process enforces local mode. The normal collector never starts a probe. No new Hub API or sync fields are required.

The endpoint receives the built-in prompts, model, parameters and optional bearer key. HTTPS is required except for loopback HTTP. Redirects and URLs with credentials, queries or fragments are rejected. The last 20 runs with successful samples are stored in `model-evidence-runs.json` in the desktop user data directory. Each summary contains the host, time, requested and returned model labels, comparison results, reference ID if selected, token statistics and per-prompt response hashes. These short-answer hashes allow grouping and are easy to guess. API keys, raw responses, session text and per-request IDs are excluded. Close the app and remove the file to clear this history.
