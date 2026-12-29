# Reviewing historical Hub event costs

Use this optional operator tool before compacting raw events. Retention preserves recorded costs, including past errors. Repair changes the costs used by event-based reports. It leaves device snapshots, ingest baselines, daily graph facts, token counts, credits and already compacted data untouched. It has no effect on provider invoices.

An older Hub could record a cumulative cost again after a tiny change in floating-point precision. Legitimate cost-only adjustments also exist. Check the original provider or device records before approving any change. Leave uncertain entries alone.

## Audit

Run from the Compose project with the updated Hub image. Use the same Compose file and project selection as your deployment. The tool uses the running Hub's database configuration. Keep the report private because it includes device IDs, tool and model names, timestamps and amounts.

```sh
umask 077
docker compose exec -T hub node scripts/usage-repair.js audit > candidates.jsonl
```

The audit only reads the database. It records a high-water ID and walks the primary key in pages of 1,000 rows. Schedule a large scan off peak. To limit work, add `--after 100000 --through 200000` to scan IDs greater than 100000 up to and including 200000. Each invocation treats the first matching event for each stream as a new reference. Only use the output after a successful exit. The summary on standard error gives the number scanned, the candidate count and the upper ID.

Each JSON line covers repeats observed in one page. Candidates must be consecutive observations for one device, client and model, be at most ten minutes apart, and have the same positive fallback cost with no tokens, messages or credits. Only aggregate snapshot events without project, provider or price details qualify. The tool retains the first observed amount in each run. This conservative scan can miss errors across separate scans, gaps or very busy pages.

## Review and correct

1. Disable automatic retention, let any active compaction finish and take a database backup. Keep raw events available until the corrections are verified.
2. Copy selected lines to `reviewed.jsonl`. Change only `"approved":false` to `"approved":true` on each verified line. The `keep` event stays unchanged. Every event in `ids` will have its cost set to zero. The total adjustment equals the number of IDs times `costUsdEach`. Amounts and IDs are strings to preserve precision.
3. For a partially valid group, leave the group unapproved. Audit a narrower ID range that includes a known reference followed by the confirmed repeats.
4. Save a protected copy of the reviewed file with your backup. The same file serves as the rollback plan.

```sh
docker compose exec -T hub node scripts/usage-repair.js apply --confirm < reviewed.jsonl
```

Each approved line runs in its own transaction. The tool acquires the schema's maintenance lock, verifies retention is disabled, locks the original rows and checks the reviewed details against the same MySQL server and database. Other device activity may continue. A changed identity, missing event, or inconsistent amount aborts the current group. Earlier groups remain committed. The digest detects stale data and accidental edits. Only accept manifests from trusted administrators.

Verify the event-based reports for the affected period and compare the changed count with the approved IDs. After an interruption, applying the same file again skips groups already at zero. Avoid overlapping plans and keep automatic retention disabled until finished.

## Roll back

```sh
docker compose exec -T hub node scripts/usage-repair.js rollback --confirm < reviewed.jsonl
```

Rollback restores the original exact cost for each approved group. Groups already at the original amount are skipped. If a row has since been compacted or moved, the tool refuses the group. Recover from a verified backup in that case. Enable your chosen retention policy only once you accept the results.
