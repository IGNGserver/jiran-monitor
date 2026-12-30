# Hub storage and retention

Open Management → Data management on an authenticated HTTPS Hub. The default keeps all raw events on both new installations and upgrades. A policy belongs to this Hub database. No desktop or agent changes are required.

| Policy | Raw events | Hourly totals | Daily totals |
| --- | --- | --- | --- |
| Keep all details | Indefinite | Existing summaries stay | Indefinite |
| Balanced | 30 days | Through day 180 | Indefinite |
| Save space | 7 days | Through day 30 | Indefinite |
| Custom | 1–3650 days | At least the raw window, or 0 for indefinite | Indefinite |

The two thresholds measure age from the same UTC midnight. Include deleted devices controls compaction for soft-deleted devices. Their data stays hidden in both analytics and range totals until reactivation. The Hub retains device identities, display snapshots and sync baselines. Transfers move compacted usage along with raw usage.

![Balanced policy and preview with example data in the Chinese Web interface](design/hub-storage.png)

## Before enabling

1. Verify a restorable database backup. If older versions recorded repeated charges, [review historical costs](USAGE_REPAIR.md) first. Compaction sums recorded amounts including errors.
2. Preview a policy. The Hub samples up to 2,048 raw IDs and uses MySQL table statistics. Gaps, stale statistics, sparsity and new writes can change the estimate. Hourly counts include existing eligible buckets. During execution newly created hourly rows can also age directly into daily storage. The byte estimate covers eligible raw rows and indexes before accounting for new summaries.
3. Save and confirm to schedule daily maintenance at 03:00 UTC. To run now, preview the saved policy and confirm within ten minutes. One job runs at a time. A changed policy invalidates the preview. The scheduler runs only while the Hub is online.
4. Check progress and write diagnostics. The job count includes raw and hourly source rows. Write counters reset on restart or at UTC midnight. After an interruption, run again or wait for the next schedule. Committed batches have already removed their sources.

Switching back to full retention stops future compaction. Increasing the window cannot reconstruct event times or individual historical prices. Restoring those requires the backup and reconciliation of subsequent writes. Do not start an older Hub against a schema with newer migration records.

## Query behavior

Each batch locks one device and up to 1,000 source rows. It combines integer token components, reasoning, messages, scaled ten-decimal costs and credits, and original event counts. It verifies every target increment before deleting the locked IDs in the same transaction. New events for an old bucket remain readable immediately and fold into it on the next pass. Repeated tool, model, session, provider and project labels use a shared numeric dimension ID. A database-specific advisory lock coordinates compaction and manual corrections.

Daily buckets use the fleet calendar at compaction time, defaulting to UTC. Keep the fleet zone stable. The Hub reads raw and compacted events together in a single SQL statement. Producer calendar facts still take precedence over the event fallback on covered device days. Producer graph history can roll out of its original window. Ledger totals preserve the recorded deltas and retain their best-effort timing. Event-based intervals that split the observed extent of a retained bucket and hourly analytics over daily summaries return HTTP 422 (`usage_precision_unavailable`). Request whole days in the original calendar instead.

## Disk allocation and indexes

InnoDB can reuse freed pages. The operating system may see little immediate change. The Hub never automatically rebuilds tables or drops indexes. If physical shrinkage matters, plan a separate maintenance window with backup, write coordination and sufficient temporary disk for a table rebuild. Measure actual tablespace allocation after maintenance.

Run `docker compose exec -T hub node scripts/usage-index-review.js` to compare read-only execution plans for the existing raw time, session and model queries. The report includes optional trial and restore statements. On a representative copy, make one candidate invisible, compare latency and rows examined, and restore visibility on regression. Invisible indexes still consume space and write effort. Keep existing indexes until the workload supports a separate migration.
