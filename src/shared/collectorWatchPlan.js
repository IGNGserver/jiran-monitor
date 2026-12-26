'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { canonicalWatchFilePath, canonicalWatchPath } = require('./collectorWatch');
const { REPORT_CACHE_CLIENTS, isUsageCacheName } = require('./tokscaleReports');
const { QODER_SITE_BY_CLIENT_ID } = require('./qoderCnUsage');
const { isReasonixNativeSessionSidecar, reasonixNativeSessionWatchRoots } = require('./reasonixSessions');
const {
  antigravityCliDataDir,
  antigravityDataRoots,
  clientSourceRoots,
  copilotExporterWatch,
  dirExists,
  nonBlankEnvPath
} = require('./collectorSources');

// A source can be created after Jiran starts (Qoder CN creates its
// transcript tree on the first session). Watch the nearest existing ancestor
// in that case so the creation event can open the path below it; returning the
// filesystem root would turn a missing, malformed configuration into a broad
// recursive watch, so the root itself is never used as a fallback.
function nearestExistingDirectory(dir) {
  const raw = String(dir || '').trim();
  if (!raw) return null;
  let candidate = path.resolve(raw);
  for (;;) {
    if (dirExists(candidate)) return candidate;
    const parent = path.dirname(candidate);
    if (parent === candidate || parent === path.parse(candidate).root) return null;
    candidate = parent;
  }
}

// The Qoder clients are the only local sources whose transcript root may not
// exist yet but must still become live without waiting for the periodic full
// scan. Keep the real source root for attribution and pair it with the nearest
// existing watch ancestor. The ignore policy below allows only the path toward
// that source, so watching a home-level ancestor does not turn into a broad
// recursive scan. Keyed by client id because each site owns its own roots and
// must not trigger the other's refresh lane.
function qoderWatchPairsByClient(clientsCsv, options = {}) {
  const sourceRoots = clientSourceRoots(clientsCsv, options);
  const pairsByClient = {};
  for (const clientId of Object.keys(QODER_SITE_BY_CLIENT_ID)) {
    const roots = sourceRoots[clientId] || [];
    const pairs = [];
    for (const root of roots) {
      // The DB descriptor watches its parent directory but identifies the exact
      // file as `sourcePath`. Treating `dir` as the source makes every unrelated
      // file in that client's cache directory one of its events, while using only
      // the file path would lose the ability to notice a DB created after
      // startup.
      const sourcePath = root.sourcePath ? path.resolve(root.sourcePath) : null;
      const source = sourcePath || path.resolve(root.dir);
      const watchCandidate = path.resolve(root.dir);
      const watch = dirExists(watchCandidate)
        ? watchCandidate
        : nearestExistingDirectory(path.dirname(source));
      if (!watch) continue;
      pairs.push({ source, sourcePath, watch });
    }
    const seen = new Set();
    const unique = pairs.filter((pair) => {
      const key = `${pair.source}\0${pair.watch}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (unique.length > 0) pairsByClient[clientId] = unique;
  }
  return pairsByClient;
}

// Sources that remain part of collection, health, and diagnostics but are too
// broad — or too redundant — for a persistent recursive watcher. Kiro
// globalStorage accepts every `.chat`, `.json`, and extensionless file at any
// depth in tokscale, so a real tree can require thousands of native directory
// watches; after descriptor exhaustion the same tree becomes an even more
// expensive 2-second polling watch. Freebuff's root id names the SAME directory
// codebuff already watches, and one tree must not get two chokidar watches (the
// failure the nested copilot-otel child is filtered for). Regular interval ticks
// (five minutes by default), manual refreshes, and hourly full reconciliation
// still scan both through their unchanged clients.
const INTERVAL_ONLY_SOURCE_CHECK_IDS = new Set(['kiro-ide-globalstorage', 'freebuff-projects']);

// The watcher only ever wants paths, so it keeps its original shape rather than
// learning about check ids it would immediately discard.
function clientWatchCandidates(clientsCsv, options = {}) {
  const byClient = {};
  for (const [client, roots] of Object.entries(clientSourceRoots(clientsCsv, options))) {
    // The Copilot data root already keeps its `otel/` child through the
    // matcher below. Keep that child as a diagnostic/source check, but do not
    // hand both nested paths to chokidar or it may install two native watches
    // over the same tree.
    byClient[client] = roots
      .filter((root) => (
        !(client === 'copilot' && ['copilot-otel', 'copilot-state', 'copilot-store'].includes(root.id))
        && !INTERVAL_ONLY_SOURCE_CHECK_IDS.has(root.id)
      ))
      .map((root) => root.dir);
  }
  return byClient;
}

// Clients whose dirs are tokscale caches written only by our own maybeSync* calls.
// Trae and Warp are the same shape as Cursor and Antigravity — `tokscale trae
// sync` / `tokscale warp sync` fill a cache under the tokscale config dir, and
// nothing else writes it. Watching them turns every tick into the trigger for
// the next one (issue #15), so they keep presence-check-only roots here rather
// than in the watch list.
const SELF_SYNCED_CLIENTS = new Set(['cursor', 'antigravity', 'trae', 'warp']);

// When `agy` has initialized ~/.gemini or ~/.gemini/antigravity-cli before its
// first conversation SQLite file creates `conversations/`, watch the nearest
// existing Antigravity/Gemini parent so the first session still triggers live.
function antigravityCliWatchPair() {
  const source = path.resolve(antigravityCliDataDir());
  if (dirExists(source)) return { source, watch: source };
  const cliRoot = path.dirname(source);
  if (dirExists(cliRoot)) return { source, watch: cliRoot };
  const geminiHome = path.dirname(cliRoot);
  if (dirExists(geminiHome)) return { source, watch: geminiHome };
  return null;
}

// Watch roots that feed a self-sync, keyed by client. Antigravity's IDE cache is
// written by our sync and must stay watch-excluded, but the native session roots
// are read-only inputs to that sync (tokscale only ever readdir/stats them —
// every write it makes lands in its own cache dir). Watching those gives the
// collector an event to target without recreating the issue #15
// cache-write -> watcher -> sync loop, and an event here is what earns the sync
// its short source-event floor.
//
// The parse-local antigravity-cli dir is deliberately not in here even though it
// shares the umbrella client id: tokscale reads it directly, so a CLI write has
// nothing to re-sync and must not pay for the subprocess.
function selfSyncSourceRootsForClients(clientsCsv) {
  const enabled = new Set(String(clientsCsv || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean));
  const rootsByClient = {};
  if (enabled.has('antigravity')) {
    const sourceRoots = [...new Set(antigravityDataRoots().filter(dirExists))];
    if (sourceRoots.length > 0) rootsByClient.antigravity = sourceRoots;
  }
  return rootsByClient;
}

function watchClientRootsForClients(clientsCsv, options = {}) {
  const rootsByClient = {};
  const qoderPairsByClient = qoderWatchPairsByClient(clientsCsv, options);
  for (const [client, dirs] of Object.entries(clientWatchCandidates(clientsCsv, options))) {
    if (QODER_SITE_BY_CLIENT_ID[client]) continue;
    if (SELF_SYNCED_CLIENTS.has(client)) continue;
    const existing = [...new Set(dirs.filter(dirExists))];
    if (existing.length > 0) rootsByClient[client] = existing;
  }
  for (const [client, pairs] of Object.entries(qoderPairsByClient)) {
    rootsByClient[client] = [...new Set(pairs.map((pair) => pair.watch))];
  }
  for (const [client, dirs] of Object.entries(selfSyncSourceRootsForClients(clientsCsv, options))) {
    rootsByClient[client] = [...new Set([...(rootsByClient[client] || []), ...dirs])];
  }
  // The Antigravity CLI writes parse-local SQLite that tokscale reads directly,
  // so it is also safe to watch and shares the umbrella client id. The filter
  // expands that id to antigravity-cli when the targeted scan runs.
  const enabled = new Set(String(clientsCsv || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean));
  const antigravityCliPair = enabled.has('antigravity') ? antigravityCliWatchPair() : null;
  if (antigravityCliPair) {
    rootsByClient.antigravity = [...new Set([...(rootsByClient.antigravity || []), antigravityCliPair.watch])];
  }
  if (enabled.has('reasonix')) {
    const nativeRoots = reasonixNativeSessionWatchRoots();
    const existingNativeRoots = nativeRoots.filter(dirExists);
    if (existingNativeRoots.length > 0) {
      rootsByClient.reasonix = [...new Set([...(rootsByClient.reasonix || []), ...existingNativeRoots])];
    }
  }
  return rootsByClient;
}

function watchPathsForClients(clientsCsv, options = {}) {
  return [...new Set(Object.values(watchClientRootsForClients(clientsCsv, options)).flat())];
}

// The same roots, but as attribution prefixes rather than watch targets. The two
// differ in exactly one place: a custom Copilot exporter has to be *watched* by
// its parent directory (the file can appear later), while attributing by that
// parent would be wrong — it is an arbitrary user-chosen path, and one pointing
// at a file in $HOME would make every other client's event also target copilot,
// turning each targeted scan into a two-client scan. The exact file attributes
// instead. The parent survives only when another copilot source already owns it
// (an exporter written straight into ~/.copilot), so `otel/` keeps its prefix.
// Takes the watch roots when the caller already has them: setupWatchers() needs
// both maps from one probe, and deriving them from two separate dirExists sweeps
// would let a directory created between the two land in one map and not the
// other — the same "two derivations of one thing" trap the exporter had.
function watchAttributionRootsForClients(clientsCsv, watchRoots = null, options = {}) {
  const rootsByClient = watchRoots || watchClientRootsForClients(clientsCsv, options);
  const qoderPairsByClient = qoderWatchPairsByClient(clientsCsv, options);
  let attributionRoots = rootsByClient;
  for (const [client, pairs] of Object.entries(qoderPairsByClient)) {
    const sources = [...new Set(pairs.flatMap((pair) => {
      if (!pair.sourcePath) return [pair.source];
      // The DB parent is intentionally not an attribution prefix: the watcher
      // keeps only the exact DB and its SQLite sidecars, so unrelated cache
      // files must not target this Qoder client.
      const source = canonicalWatchFilePath(pair.sourcePath);
      return [source, `${source}-wal`, `${source}-shm`];
    }))];
    if (sources.length > 0) attributionRoots = { ...attributionRoots, [client]: sources };
  }
  const antigravityPair = attributionRoots.antigravity ? antigravityCliWatchPair() : null;
  if (antigravityPair && antigravityPair.watch !== antigravityPair.source) {
    const ownedByAntigravity = new Set(
      (clientWatchCandidates(clientsCsv, options).antigravity || []).map((dir) => path.resolve(dir))
    );
    const filtered = attributionRoots.antigravity
      .filter((dir) => path.resolve(dir) !== antigravityPair.watch || ownedByAntigravity.has(antigravityPair.watch));
    filtered.push(antigravityPair.source);
    attributionRoots = { ...attributionRoots, antigravity: [...new Set(filtered)] };
  }
  const exporter = copilotExporterWatch(options.homeDir || os.homedir(), options.env);
  if (!exporter || !attributionRoots.copilot) return attributionRoots;
  const exporterDir = path.resolve(exporter.dir);
  const ownedByOtherSource = new Set(
    (clientSourceRoots(clientsCsv, options).copilot || [])
      .filter((root) => root.id !== 'copilot-otel-exporter')
      .map((root) => path.resolve(root.dir))
  );
  const copilot = rootsByClient.copilot
    .filter((root) => path.resolve(root) !== exporterDir || ownedByOtherSource.has(exporterDir));
  copilot.push(exporter.canonicalFile);
  return { ...attributionRoots, copilot: [...new Set(copilot)] };
}

// Inside a Hermes home dir tokscale only reads the SQLite db; the rest is the
// Desktop App runtime (hermes-agent/node_modules/venv, logs, cache — 150k+ files
// for some users). A plain recursive watch of ~/.hermes pegged CPU at 100%+
// (issue #38). Watching the db files directly instead would miss the WAL/SHM
// sidecars Hermes creates after startup (no seconds-level refresh on a cold
// start), so we keep watching the dir but hand chokidar an `ignored` matcher
// that prunes everything under a Hermes home except the db family. chokidar
// never recurses into an ignored dir (so the runaway poll is gone), yet a
// newly created state.db-wal is still seen on the next top-level readdir.
const HERMES_DB_FILES = new Set(['state.db', 'state.db-wal', 'state.db-shm']);
// OpenCode discovers only direct opencode.db / opencode-<channel>.db files.
// WAL/SHM are not database inputs to tokscale, but they are the live-write
// signals that must remain watched so a transaction committed before a
// checkpoint refreshes the usage view.
const OPENCODE_DB_WATCH_PATTERN = /^opencode(?:-[A-Za-z0-9._-]+)?\.db(?:-(?:wal|shm))?$/;
// MiMo Code keeps a multi-gigabyte log/ tree alongside its SQLite state files.
// A plain recursive watch of ~/.local/share/mimocode storms the watcher (every
// SQLite WAL/SHM transaction is a chokidar event, the log dir holds thousands
// of rotated files). Tokscale discovers mimocode.db and
// mimocode-<channel>.db directly under each data root; the sidecars are not
// parsed but must stay watched so a write through WAL/SHM triggers a refresh.
// Keep the home dir watched but ignore everything except that direct db family.
// The home root itself stays watched so a freshly created database or sidecar
// still surfaces on the next top-level readdir.
const MICODE_DB_WATCH_PATTERN = /^mimocode(?:-[A-Za-z0-9._-]+)?\.db(?:-(?:wal|shm))?$/;
// Kiro CLI and Zed expose one SQLite database at a known path. Keep their
// parent dirs watched so the database can appear after startup, but do not
// recurse through the application data trees around them.
const KIRO_DB_WATCH_PATTERN = /^data\.sqlite3(?:-(?:wal|shm))?$/;
const ZED_DB_WATCH_PATTERN = /^threads\.db(?:-(?:wal|shm))?$/;
const COPILOT_DB_WATCH_PATTERN = /^(?:data|session-store)\.db(?:-(?:wal|shm))?$/;
const ZCODE_DB_WATCH_PATTERN = /^db\.sqlite(?:-(?:wal|shm))?$/;
// The same shape for the tokscale 4.17 tail. Goose and UnsLoth each open one
// database in a dir that also holds logs/state (Goose's sessions/ dir, UnsLoth's
// studio/ dir), so only the database family may survive the bound. Kilo CLI's
// dir is narrower but shares the same treatment.
const KILO_DB_WATCH_PATTERN = /^kilo\.db(?:-(?:wal|shm))?$/;
const GOOSE_DB_WATCH_PATTERN = /^sessions\.db(?:-(?:wal|shm))?$/;
const UNSLOTH_DB_WATCH_PATTERN = /^studio\.db(?:-(?:wal|shm))?$/;
const DEVIN_CLI_DB_WATCH_PATTERN = /^sessions\.db(?:-(?:wal|shm))?$/;
// Crush keeps its whole session index in one JSON document next to its other
// state files. The WAL/SHM names cannot occur for a JSON file, but the shared
// pattern shape keeps the intent legible.
const CRUSH_PROJECTS_WATCH_PATTERN = /^projects\.json$/;
const GROK_UNIFIED_LOG_FILE = 'unified.jsonl';
// Tokscale scans only these two CodeBuddy extension log subtrees. Keep their
// recursive layout intact, but prune unrelated siblings under Logs before
// chokidar allocates watches for them.
const CODEBUDDY_EXTENSION_SOURCE_DIRS = new Set(['CodeBuddyIDE', 'VSCode']);
// Which parts of an Antigravity IDE home are worth an event. Not only "what
// tokscale parses" — the token data for the RPC-backed `antigravity` source
// arrives over the running language server, while the same `conversations/`
// SQLite store is parsed from disk since tokscale 4.18 (`antigravity-extension`).
// Either way these are the paths the IDE touches while a turn is in progress, so
// they are what tells us the synced cache went stale. The rest of the home is
// runtime and cache material (bin/, builtin/, crashes/, antigravity_state.pbtxt …)
// that would make every background write a scan trigger.
const ANTIGRAVITY_SOURCE_DIRS = new Set(['annotations', 'brain', 'conversations']);
const ANTIGRAVITY_SOURCE_FILES = new Set(['agyhub_summaries_proto.pb']);
// `brain/` is watched one level deep only. Its children are per-session working
// dirs holding plans, uploads and screenshots — on a 26-session home that is
// ~508 directories and ~780 files for ~4 changes a week, while the actual
// per-turn signal is `conversations/<id>.db-wal`. Recursing costs an inotify
// descriptor per directory on Linux, which is what makes the ENOSPC fallback to
// polling (sticky for the process) more likely, and once polling that whole tree
// gets stat'd every interval — the Hermes runaway of issue #38 in miniature.
// Watching `brain/` itself still catches a new session directory appearing.
const ANTIGRAVITY_SHALLOW_SOURCE_DIRS = new Set(['brain']);

// A watch policy answers one question about one source root: given a path
// inside it, does this source want the event? It never sees the root itself,
// which is always kept, so `parts` is a non-empty relative path already split.
//
// Roots overlap. An explicit CODEX_HOME can sit inside another client's data
// root, a custom Copilot exporter can name a file inside OpenCode's, and two
// clients can resolve to the same directory outright. chokidar's `ignored` is
// global to the instance, so every root containing a path shares one answer for
// it, and the only safe one is the union of what they read: prune when EVERY
// containing root declines the path, keep it as soon as one wants it.
//
// This replaced an ordered chain of per-client branches in which the first
// matching root answered for all of them, so overlap resolved by declaration
// order rather than by what tokscale reads. A bounded root pruned an
// equally-rooted recursive source out of existence, two bounded roots resolved
// by whichever branch was written first, and the exporter needed its own checks
// hoisted above the chain to survive a broader root declared over it.
const KEEP_EVERYTHING = () => false;
const EMPTY_SET = new Set();

// Tokscale opens one exact database directly under this root instead of walking
// it. Keep the direct children it names — including the WAL/SHM sidecars, which
// are the live-write signal even though tokscale never parses them as databases
// — so a database created later is still discovered, and never recurse into the
// runtime files beside it.
function directChildOnly(isSource) {
  return (parts) => parts.length > 1 || !isSource(parts[0]);
}

// Every source root of every tracked client, paired with its policy. Bounded
// roots are counted so a client set with nothing to prune can skip the matcher
// entirely rather than hand chokidar a predicate that always answers false.
function watchPolicyEntries(clientsCsv, options = {}) {
  const candidates = clientWatchCandidates(clientsCsv, options);
  const qoderPairsByClient = qoderWatchPairsByClient(clientsCsv, options);
  // canonicalWatchPath must be applied here too: chokidar reports events under
  // whatever root it was handed, so a matcher built on the uncanonicalised path
  // would stop matching on Windows and silently un-prune the Hermes runtime
  // (issue #38) while the watch itself still worked.
  const canonicalRoot = (dir) => path.resolve(canonicalWatchPath(dir));
  const entries = [];
  const claimed = new Map();
  let boundedCount = 0;
  // Same-root duplicates within one client (Kiro's cased globalStorage spellings,
  // Zed's per-platform roots) collapse here. Duplicates ACROSS clients must not:
  // two policies on one directory is precisely the overlap the union resolves,
  // which is why `claimed` is keyed per client — an identical path under two
  // clients would otherwise let the bounded one swallow the recursive one, the
  // very failure this table replaced.
  const bound = (client, dirs, policy) => {
    if (!claimed.has(client)) claimed.set(client, new Set());
    const seen = claimed.get(client);
    for (const dir of dirs) seen.add(dir);
    for (const root of new Set(dirs.map(canonicalRoot))) {
      entries.push({ root, prefix: root + path.sep, policy });
      boundedCount += 1;
    }
  };
  const withBasename = (client, basename) =>
    (candidates[client] || []).filter((dir) => path.basename(dir) === basename);

  // Hermes: the SQLite trio is the only source, at any depth. Each explicit
  // watch root — the home AND every profile dir under it — is kept by the
  // matcher itself, so a profile's own database still reports.
  bound('hermes', candidates.hermes || [], (parts) => !HERMES_DB_FILES.has(parts[parts.length - 1]));

  const copilotHome = nonBlankEnvPath('COPILOT_HOME', path.join(options.homeDir || os.homedir(), '.copilot'), options.env);
  bound('copilot', (candidates.copilot || []).filter((dir) => dir === copilotHome), (parts) => {
    if (parts[0] === 'otel') return false;
    if (parts[0] === 'session-state') return parts.length > 2 && !(parts.length === 3 && parts[2] === 'events.jsonl');
    if (parts.length === 1) return !COPILOT_DB_WATCH_PATTERN.test(parts[0]);
    return true;
  });
  bound('copilot', withBasename('copilot', 'workspaceStorage'), (parts) => {
    if (parts.length === 1) return false; // workspace hash dir
    if (parts[1] === 'chatSessions') return false;
    if (parts.length === 2 && parts[1] === 'workspace.json') return false;
    return true;
  });
  // Tokscale ingests exactly the file COPILOT_OTEL_FILE_EXPORTER_PATH names
  // (`path.is_file()`, no glob), but that file need not exist yet, so its parent
  // is what gets watched. The parent is an arbitrary user-chosen directory and
  // can be $HOME — everything in it except that one file is pruned, and
  // watchAttributionRootsForClients keeps it from becoming a copilot prefix.
  const exporter = copilotExporterWatch(options.homeDir || os.homedir(), options.env);
  if (exporter) bound('copilot', [exporter.dir], (_parts, resolved) => resolved !== exporter.canonicalFile);

  const antigravityEnabled = String(clientsCsv || '').split(',').map((value) => value.trim().toLowerCase()).includes('antigravity');
  bound('antigravity', antigravityEnabled ? antigravityDataRoots() : [], (parts) => {
    if (parts.length === 1) {
      return !ANTIGRAVITY_SOURCE_DIRS.has(parts[0]) && !ANTIGRAVITY_SOURCE_FILES.has(parts[0]);
    }
    const firstChild = parts[0];
    if (!ANTIGRAVITY_SOURCE_DIRS.has(firstChild)) return true;
    // brain/<session> is kept (a new session shows up there); brain/<session>/**
    // is not — see ANTIGRAVITY_SHALLOW_SOURCE_DIRS.
    if (ANTIGRAVITY_SHALLOW_SOURCE_DIRS.has(firstChild)) return parts.length > 2;
    return false;
  });

  const reasonixEnabled = String(clientsCsv || '').split(',').map((value) => value.trim().toLowerCase()).includes('reasonix');
  bound(
    'reasonix',
    reasonixEnabled ? reasonixNativeSessionWatchRoots().filter(dirExists) : [],
    (_parts, resolved) => {
      if (isReasonixNativeSessionSidecar(resolved)) return false;
      try {
        if (fs.statSync(resolved).isDirectory()) return false;
      } catch (_) {
        // A removed sidecar is still delivered by chokidar; other removed
        // files do not need to invalidate the native-session cache.
      }
      return true;
    }
  );

  // Command Code recursively stores session transcripts below projects/, but
  // checkpoint streams use the same JSONL suffix and are explicitly skipped by
  // Tokscale. Keep directories for traversal and ordinary JSONL files (including
  // removed paths), while pruning checkpoints and unrelated project metadata.
  bound('commandcode', candidates.commandcode || [], (_parts, resolved) => {
    const name = path.basename(resolved);
    if (name.endsWith('.jsonl') && !name.endsWith('.checkpoints.jsonl')) return false;
    try {
      if (fs.statSync(resolved).isDirectory()) return false;
    } catch (_) {
      // Removed transcript paths are handled by the suffix check above.
    }
    return true;
  });

  bound('opencode', candidates.opencode || [], (parts) => {
    if (parts.length === 1) {
      // Keep the root's readdir visible for newly created channel DBs, but
      // do not descend into unrelated app files or directories.
      return parts[0] !== 'storage' && !OPENCODE_DB_WATCH_PATTERN.test(parts[0]);
    }
    if (parts[0] !== 'storage') return true;
    if (parts.length === 2) return parts[1] !== 'message';
    if (parts[1] !== 'message') return true;
    // Tokscale's legacy OpenCode source is storage/message/*/*.json. Keep
    // the message root, one session directory, and its direct JSON files;
    // prune deeper runtime trees before chokidar allocates more watches.
    if (parts.length === 3) return false;
    if (parts.length === 4) return !parts[3].endsWith('.json');
    return true;
  });

  // Tokscale reads only direct children of each MiMo root, so log/* and every
  // other recursive subtree is pruned before chokidar descends into it.
  for (const id of ['micode', 'micode-desktop']) {
    bound(id, candidates[id] || [], directChildOnly((name) => MICODE_DB_WATCH_PATTERN.test(name)));
  }
  // Watch the records Tokscale consumes. Logs, credentials, cache sidecars,
  // attachments and session indexes must not schedule another collection.
  for (const id of REPORT_CACHE_CLIENTS) {
    bound(id, candidates[id] || [], directChildOnly(isUsageCacheName));
  }
  bound('raven', candidates.raven || [], directChildOnly((name) => /^usage-\d{4}-\d\d-\d\d\.jsonl$/.test(name)));
  bound('empryo', candidates.empryo || [], directChildOnly((name) => /^usage-.*\.jsonl$/.test(name)));
  bound('aside', candidates.aside || [], (parts) => {
    if (parts.length === 1) return false; // account
    if (parts.length === 2 && /^bayside\.sqlite(?:-wal|-shm)?$/.test(parts[1])) return false;
    return parts[1] !== 'sessions' || parts.length > 4 || (parts.length === 4 && parts[3] !== 'messages.jsonl');
  });
  bound('muse', candidates.muse || [], (parts, _resolved, stat) =>
    stat?.isFile() && parts.at(-1) !== 'session.jsonl');
  bound('vibe', candidates.vibe || [], (parts, _resolved, stat) => {
    const file = parts.at(-1);
    if (file.startsWith('.') || file.endsWith('.tmp') || file === 'attachments') return true;
    if (!stat?.isFile()) return false;
    return file !== 'meta.json' && !(parts.length === 1 && file.endsWith('.json'))
      && !(parts.at(-2) === 'journal' && file.endsWith('.jsonl'));
  });
  if (candidates.bb) {
    const [primary, dev] = candidates.bb;
    const isDb = (name) => /^bb\.db(?:-wal|-shm)?$/.test(name);
    bound('bb', [primary], directChildOnly(isDb));
    bound('bb', [dev], (parts) => parts.length > 1 && !(parts.length === 2 && isDb(parts[1])));
  }
  bound('grok', (candidates.grok || []).filter((dir) => path.basename(path.dirname(dir)) === 'agent-host'),
    (parts) => parts.length > 1 && !(parts.length === 2 && parts[1] === 'usage.json'));
  // The dual-source Grok scanner derives exactly logs/unified.jsonl from each
  // Grok home.
  bound('grok', withBasename('grok', 'logs'), directChildOnly((name) => name === GROK_UNIFIED_LOG_FILE));
  // ZCode v2 is a direct SQLite path, not a recursive project source.
  bound('zcode', withBasename('zcode', 'db'), directChildOnly((name) => ZCODE_DB_WATCH_PATTERN.test(name)));
  bound('kiro', withBasename('kiro', 'kiro-cli'), directChildOnly((name) => KIRO_DB_WATCH_PATTERN.test(name)));
  bound('zed', withBasename('zed', 'threads'), directChildOnly((name) => ZED_DB_WATCH_PATTERN.test(name)));
  // The single-database roots from the tokscale 4.17 tail. Each watches its own
  // data dir so the database can appear after startup, but only the database
  // family (plus Goose/Devin's SQLite WAL/SHM sidecars) is a source — the logs,
  // caches and state files beside it must not each become a scan trigger.
  bound('kilo', withBasename('kilo', 'kilo'), directChildOnly((name) => KILO_DB_WATCH_PATTERN.test(name)));
  bound('crush', withBasename('crush', 'crush'), directChildOnly((name) => CRUSH_PROJECTS_WATCH_PATTERN.test(name)));
  bound('goose', withBasename('goose', 'sessions'), directChildOnly((name) => GOOSE_DB_WATCH_PATTERN.test(name)));
  bound('devin-cli', withBasename('devin-cli', 'cli'), directChildOnly((name) => DEVIN_CLI_DB_WATCH_PATTERN.test(name)));
  bound('unsloth', candidates.unsloth || [], directChildOnly((name) => UNSLOTH_DB_WATCH_PATTERN.test(name)));
  bound('codebuddy', withBasename('codebuddy', 'Logs'), (parts) => !CODEBUDDY_EXTENSION_SOURCE_DIRS.has(parts[0]));

  // If a Qoder source was absent at startup, its watch root is an ancestor
  // rather than the source itself. Keep only the ancestor chain and the source
  // subtree; every sibling remains ignored. When the source already exists the
  // same policy reduces to KEEP_EVERYTHING for that source root. An exact DB
  // source also keeps SQLite's WAL/SHM sidecars; the event handler drops SHM
  // writes caused by our own read-only opens, while WAL writes remain a live
  // data signal.
  for (const pairs of Object.values(qoderPairsByClient)) {
    for (const pair of pairs) {
      const root = canonicalRoot(pair.watch);
      const source = pair.sourcePath
        ? canonicalWatchFilePath(pair.sourcePath)
        : canonicalRoot(pair.source);
      const sourceSidecars = pair.sourcePath
        ? new Set([
          source,
          `${source}-wal`,
          `${source}-shm`
        ])
        : null;
      entries.push({
        root,
        prefix: root + path.sep,
        policy: (_parts, resolved) => {
          const current = path.resolve(canonicalWatchPath(resolved));
          return !(
            sourceSidecars?.has(current)
            || current === source
            || current.startsWith(source + path.sep)
            || source.startsWith(current + path.sep)
          );
        }
      });
      boundedCount += 1;
    }
  }

  const antigravityCliPair = antigravityEnabled ? antigravityCliWatchPair() : null;
  if (antigravityCliPair && antigravityCliPair.watch !== antigravityCliPair.source) {
    const cliSource = canonicalRoot(antigravityCliPair.source);
    bound('antigravity', [antigravityCliPair.watch], (_parts, resolved) => {
      const current = path.resolve(canonicalWatchPath(resolved));
      return !(
        current === cliSource
        || current.startsWith(cliSource + path.sep)
        || cliSource.startsWith(current + path.sep)
      );
    });
  }

  // Everything left is a recursive transcript tree: tokscale walks it, so every
  // path inside it is a potential source. Copilot is excluded wholesale because
  // each of its roots is bounded above, the Qoder clients because every one of
  // their roots just got its own bounded policy, and the self-synced cache roots
  // are never handed to chokidar in the first place. The parse-local Antigravity
  // CLI dir is added back explicitly — it shares the umbrella client id but is
  // written by `agy`, not by our sync.
  const recursive = [
    ...Object.entries(candidates)
      .filter(([client]) => client !== 'copilot'
        && !QODER_SITE_BY_CLIENT_ID[client]
        && !SELF_SYNCED_CLIENTS.has(client))
      .flatMap(([client, dirs]) => dirs.filter((dir) => !(claimed.get(client) || EMPTY_SET).has(dir))),
    ...(antigravityCliPair && antigravityCliPair.watch === antigravityCliPair.source ? [antigravityCliPair.source] : [])
  ];
  for (const root of new Set(recursive.map(canonicalRoot))) {
    entries.push({ root, prefix: root + path.sep, policy: KEEP_EVERYTHING });
  }
  return { entries, boundedCount };
}

function watchIgnoreMatcher(clientsCsv, options = {}) {
  const { entries, boundedCount } = watchPolicyEntries(clientsCsv, options);
  if (boundedCount === 0) return undefined;
  return (target, stat) => {
    const resolved = path.resolve(target);
    let contained = false;
    for (const { root, prefix, policy } of entries) {
      // A watch root is a source in its own right — a Hermes profile dir inside
      // the Hermes home, the parent of a database created later — so it survives
      // whatever the roots around it would say about a path at that depth.
      if (resolved === root) return false;
      if (!resolved.startsWith(prefix)) continue;
      contained = true;
      if (!policy(path.relative(root, resolved).split(path.sep), resolved, stat)) return false;
    }
    return contained; // a path under no source root at all is never ignored
  };
}

module.exports = {
  SELF_SYNCED_CLIENTS,
  clientWatchCandidates,
  selfSyncSourceRootsForClients,
  watchAttributionRootsForClients,
  watchClientRootsForClients,
  watchIgnoreMatcher,
  watchPathsForClients
};
