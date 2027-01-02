# Session aggregation and collector replay

## Decision for [#231](https://github.com/IGNGserver/jiran-monitor/issues/231)

Keep the production read model in JavaScript. Reuse canonical session rows,
fold only the requested period, and recompute edited keys in original device
order. A structural edit, expiry change, removal or large dirty set triggers
a rebuild. A full stream can reuse the same immutable period results. Advanced
queries retain one row per device. The device list needs no fleet session fold.

The Rust experiment lives outside Electron, the headless runtime and Docker.
There is no production native dependency, data migration, extra service or
second upload. Cargo pins the comparison toolchain dependencies. IndexMap
preserves input order, serde provides typed batches and napi supplies the
Node-API boundary. A JS-only release remains the rollback path. Stop the
active owner before downgrading on a machine that also runs an agent.

## HTTP and SSE

Paired snapshots of ac0ffe61 and this branch on macOS x64, 12 logical CPUs,
Node 22.23.4. The same driver runs both trees. One isolated Hub process per
scenario, memory repository, no provider calls, MySQL, TLS or authentication.
The client rotates devices, sends a minimal ingest and runs the selected GETs.
Each device has 40 sessions per period. The setup request and first SSE
snapshot are excluded. CPU is Hub process time divided by completed rounds.
RSS is the sampled Hub peak in MiB. SSE is measured compressed body KiB over
the run, excluding headers. REST is uncompressed. Left values are baseline.

### Issue fixture

One 12-second pair per row with no overlap, 100 ms closed-loop spacing, legacy
synthetic uploads, gzip SSE. Slim only warms and reads summary. Mixed also
opens the full stream and fetches full stats. P95 covers the summary GET in
slim and full GET in mixed. These short tails are descriptive.

| Load | Devices | Rounds | CPU ms | Peak RSS | GET P95 ms | Slim KiB | Full KiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Slim | 2 | 120/120 | 12.17/12.26 | 116/117 | 2.60/2.34 | 21.27/21.39 | — |
| Slim | 10 | 121/121 | 13.92/13.62 | 149/162 | 3.37/3.15 | 29.08/28.73 | — |
| Slim | 50 | 121/120 | 15.91/14.96 | 188/180 | 4.62/4.32 | 72.42/72.29 | — |
| Mixed | 2 | 121/121 | 17.98/16.23 | 141/143 | 4.51/4.09 | 21.59/21.59 | 1833/1833 |
| Mixed | 10 | 121/121 | 32.51/26.79 | 165/155 | 14.40/9.76 | 29.05/29.13 | 8062/8064 |
| Mixed | 50 | 106/111 | 95.78/79.94 | 277/240 | 67.95/44.07 | 68.75/72.47 | 34364/35977 |

Both slim trees had zero full builds. At 50 devices the mixed GET improved
by 35% and CPU per round by 17%. Every measured upload appeared in a frame.
Compressed bytes rose with completed work. At 10 devices, slim RSS increased
in this short sample. Repeat on the deployment hardware before sizing memory.

The driver uses the desktop's linear frame splitter. The previous benchmark
client re-scanned the entire pending string after each gunzip chunk. This
caused seconds of artificial backlog on multi-MiB frames. Discard those
full-stream measurements.

### Current client protocol

At 50 devices with eight shared keys and one scheduled mixed request every
100 ms for 12 seconds, both trees finished 120/120 rounds. Both observed
every timestamp. CPU per round was 64.09/59.67 ms, full GET P95 54.50/25.45 ms,
full stream commit-to-decoded-frame P95 143.16/76.66 ms and peak RSS 281/221 MiB.
This workload negotiates gzip and deltas after initial full uploads.

The following separate slim-stream stress runs have no delay, three
alternating pairs and the same overlap and protocol. Each triple lists
runs in order. The stress run predates an extra defensive row check for
incomplete normalized input and the client framing fix. It only uses small
summary frames. The issue fixture and fixed-rate samples include both changes.

| Load | Seconds | Samples | CPU ms per round, baseline → branch | GET P95 ms, baseline → branch |
| --- | ---: | ---: | --- | --- |
| Sessions | 14 | 1207/4318 | 37.51,37.81,41.62 → 9.04,9.01,9.61 | 27.58,28.61,36.47 → 5.22,5.23,5.52 |
| Advanced | 16 | 1339/3287 | 40.81,38.86,41.99 → 14.61,13.38,14.18 | 31.24,28.72,35.05 → 10.39,9.87,9.38 |
| Slim | 5 | 1501/1534 | 10.06,9.75,10.33 → 9.70,9.76,9.54 | 4.56,4.03,4.84 → 4.29,4.42,4.35 |

Some runs shared CPU with local validation. Treat the absolute values as
exploratory. The summary-only negative control shows little change.

## Differential replay

Rust 1.100.1 release, same host, Node 22.23.4. Times below are medians in
milliseconds over 21 measured calls after four warm-ups, reversing call
order each iteration. Comparison runs assert equality before timing.
Full JS includes non-session counters. The merge columns isolate the three
session folds. Rust includes JS input serialization, a single batch through
Node-API, output parsing and the same final JS rounding as production.

| Input rows | Output rows | Full JS baseline / fast copy | Merge JS / Rust |
| ---: | ---: | ---: | ---: |
| 240 | 240 | 1.346 / 0.526 | 0.238 / 1.093 |
| 1,200 | 1,200 | 5.319 / 2.054 | 1.819 / 6.951 |
| 6,000 | 6,000 | 29.093 / 14.669 | 10.728 / 39.898 |
| 6,000 | 4,824 | 25.205 / 13.119 | 11.663 / 47.961 |

At 50 devices with overlap, rebuilding one period took 2.545 ms. Detecting
one changed key and publishing an immutable replacement took 0.498 ms.
For a shared key across all three periods, JS took 0.249 ms and a Rust batch
took 0.558 ms. This result rules out this particular bridge for the Hub.
A future stateful native index would have to include scheduling, memory,
recovery and maintenance costs in a new comparison.

### Desktop

The synthetic UTC message fixture contains 6,000 events in two client
formats over a month boundary. It assumes canonical timestamps, exact
measurements and individual messages. A single Rust pass over these bytes
took 25.74 ms against 92.47 ms for JS parsing, filtering and aggregation.
Reading the warm fixture took 3.96 ms, reading plus JSON parsing 8.37 ms.
From file read through in-memory archive and project transforms, structured
cloning, local aggregation and a summary plus detail snapshot, the pair took
109.13 / 41.91 ms. This synthetic input is different from what ships.

The installed Tokscale 4.27.2 CLI scanned 200 synthetic Claude sessions containing
6,000 messages in a fresh home with offline pricing. The first three sequential
scans took 1149, 93 and 92 ms. Three warm passes took 275–293 ms total per
pass, with 90–109 ms for today alone. A separate version invocation took
about 62 ms warm. The actual three grouped reports totalled 304,436 bytes.
Processing these same bytes took 3.83 / 3.06 ms and reaching the cloned
snapshot took 11.92 / 11.36 ms, excluding the common scan time. The measured
saving after the real scanner is about half a millisecond. Retain the current
CLI and its independent updater. A grouped report cannot reconstruct other
periods from its last timestamp. One-pass collection would require access to
the underlying per-event timestamps with equivalent pricing and coverage.

For three windows of 1,000 identical session rows, host serialization shrank
from 947,255 to 368,565 bytes and clone time including comparisons fell from
5.06 to 4.34 ms. With different rows the early exit took 5.40 vs 5.27 ms
and the byte count was unchanged. For the local overview, V8 serialization
of the full frame and the projected summary used 2,582,427 and about 6,150
bytes respectively. This excludes separately requested details and native
evidence. These are isolated clone costs, not renderer frame times.

### Rollout criteria

Keep all native code outside shipped builds. Reconsider after full fidelity
across supported adapters and platforms and a repeatable 20% process-tree
CPU reduction or 15% end-to-end P95 reduction without recurring regressions
above 5%. Interactive tray, restart, WSL, signing, upgrade and overnight
measurements need real Windows x64/arm64, macOS x64/arm64 and Linux x64
hosts before any native rollout. No native production module passed that gate.

## Reproduction

Run in a disposable local scratch copy with Node dependencies present and a
separate baseline tree. Use a fresh output name per run. Swap the source tree
to compare. Select one of slim, mixed, full, sessions, advanced, devices or
write. Use current payloads and shared keys to measure negotiated deltas,
or fixed arrival to count missed slots under pressure.

```sh
node scripts/benchmark-hub-resources.js --source "$BASELINE" --duration 12 \
  --mode mixed --payload legacy --devices 2,10,50 --sessions 40 --shared 0 \
  --sse-encoding gzip --seed 613 --interval 100 --epoch 2027-01-02T09:00:00.000Z
node scripts/benchmark-hub-resources.js --duration 12 --mode mixed --payload current \
  --devices 50 --shared 8 --arrival fixed --interval 100 --sse-encoding gzip \
  --epoch 2027-01-02T09:00:00.000Z
export CARGO_TARGET_DIR="$BUILD_SCRATCH_ROOT/jiran-replay"
cargo test --locked --manifest-path rust/Cargo.toml -p jiran-usage-core
cargo build --locked --manifest-path rust/Cargo.toml -p jiran-replay --release
cp "$CARGO_TARGET_DIR/release/libjiran_replay.so" "$CARGO_TARGET_DIR/jiran.node"
node scripts/experiments/usage-replay.js "$CARGO_TARGET_DIR/jiran.node" --check
node scripts/experiments/usage-replay.js "$CARGO_TARGET_DIR/jiran.node" \
  --baseline "$BASELINE" --tokscale "$TOKSCALE_BIN"
```

The example uses Linux library naming. On macOS use libjiran_replay.dylib
and on Windows use jiran_replay.dll. Supply the actual platform CLI binary
for TOKSCALE_BIN. Omit that option to skip the offline scan. The addon accepts
only trusted benchmark fixtures. Unknown fields, timed reports and unsupported
formats require the normal JS collector. The comparison never runs in an
upload or database transaction.
