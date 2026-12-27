'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { canonicalWatchFilePath, canonicalWatchPath } = require('./collectorWatch');
const { readJson } = require('./config');
const { tokscaleClientCacheDir } = require('./tokscaleConfig');
const { REPORT_CACHE_CLIENTS, hasUsageCache } = require('./tokscaleReports');
const { hermesProfileWatchDirs, resolveHermesHome } = require('./hermesProfiles');
const { QODER_SITE_BY_CLIENT_ID, qoderDataPaths } = require('./qoderCnUsage');
const { REASONIX_SOURCE_CHECK_ID, resolveReasonixStatsDir } = require('./reasonixPaths');
const { desktopSessionWatchDirs } = require('./claudeDesktopUsage');
const { resolveDeepSeekHarnessSessionsDir } = require('./deepseekHarnessPaths');

function nonEmptyEnvPath(env, name, fallback) {
  const value = String(env?.[name] || '').trim();
  return value || fallback;
}

function homeRelativePath(homeDir, relative, platform = process.platform) {
  const join = platform === 'linux' || platform === 'darwin' ? path.posix.join : path.join;
  return join(homeDir, relative);
}

function codexDataHome(homeDir = os.homedir(), env = process.env, platform = process.platform) {
  return nonEmptyEnvPath(env, 'CODEX_HOME', homeRelativePath(homeDir, '.codex', platform));
}

function geminiDataHome(homeDir = os.homedir(), env = process.env, platform = process.platform) {
  return nonEmptyEnvPath(env, 'GEMINI_CLI_HOME', homeRelativePath(homeDir, '.gemini', platform));
}

function dirExists(dir) {
  try { return fs.statSync(dir).isDirectory(); } catch (_) { return false; }
}

// A negative result is as useful as a positive one, but only within this
// synchronous discovery pass. A later scan must see newly created directories.
function createDirectoryProbe() {
  const seen = new Map();
  return (dir) => {
    if (!seen.has(dir)) seen.set(dir, dirExists(dir));
    return seen.get(dir);
  };
}

function fileExists(file) {
  try { return fs.statSync(file).isFile(); } catch (_) { return false; }
}

// tokscale's antigravity sync reads the IDE's native session roots under
// ~/.gemini/; when none exist there is nothing to sync, so don't spawn at all.
const ANTIGRAVITY_DATA_ROOTS = ['antigravity', 'antigravity-ide', 'antigravity-backup'];

function antigravityDataRoots(home = os.homedir()) {
  return ANTIGRAVITY_DATA_ROOTS.map((name) => path.join(home, '.gemini', name));
}

function antigravityDataPresent(home) {
  const geminiHome = geminiDataHome(home);
  return ANTIGRAVITY_DATA_ROOTS.some((name) => dirExists(path.join(geminiHome, name)));
}

// The Antigravity CLI's parse-local data dir (honors GEMINI_CLI_HOME like tokscale).
// It belongs to the umbrella `antigravity` client but, unlike that client's IDE
// sync cache, is written by `agy` and never by us — so it is both watchable and a
// real presence signal, sharing this single source of truth.
function antigravityCliDataDir() {
  const geminiHome = process.env.GEMINI_CLI_HOME || path.join(os.homedir(), '.gemini');
  return path.join(geminiHome, 'antigravity-cli', 'conversations');
}

function nonBlankEnvPath(name, fallback, env = process.env) {
  const value = env[name];
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function xdgDataHome(home, env = process.env) {
  return nonBlankEnvPath('XDG_DATA_HOME', path.join(home, '.local', 'share'), env);
}

function kimiWorkRoots(home, platform, env) {
  const suffix = 'daimon/runtime/kimi-code/home/sessions';
  if (platform === 'darwin') return [path.join(home, 'Library/Application Support/kimi-desktop/daimon-share', suffix)];
  if (platform !== 'win32') return [];
  const roots = new Set([path.join(home, 'AppData/Roaming/kimi-desktop/daimon-share', suffix)]);
  if (env.APPDATA) {
    const desktop = path.join(env.APPDATA, 'kimi-desktop');
    const share = readJson(path.join(desktop, 'daimon-storage.json'))?.shareDir;
    const root = typeof share === 'string' && share.trim() ? share : path.join(desktop, 'daimon-share');
    roots.add(path.join(root, suffix));
  }
  return [...roots];
}

function empryoUsageRoot(home, platform, env) {
  // EMPRYO_HOME replaces the user's home, not the .empryo directory.
  if (platform === 'win32') {
    const local = path.isAbsolute(env.LOCALAPPDATA || '') ? env.LOCALAPPDATA : path.join(home, 'AppData/Local');
    return path.join(local, 'Empryo/usage');
  }
  return path.join(path.isAbsolute(env.EMPRYO_HOME || '') ? env.EMPRYO_HOME : home, '.empryo/usage');
}

// Where tokscale looks for captured `codex exec --json` output. Both defaults
// are scanned on every platform — upstream pushes them with no cfg gate, so the
// Application Support one is not a macOS variant of the .config one — and
// TOKSCALE_HEADLESS_DIR replaces the pair rather than adding to it
// (scanner.rs `headless_roots_with_env_strategy`). Neither default follows
// XDG_CONFIG_HOME: upstream spells the .config path as a literal.
//
// `optional` marks a root whose absence carries no information. Nobody has
// these unless they opted into a capture workflow, so the diagnostics panel
// hides them when they are missing rather than showing them struck through
// beside a real "Codex wrote nothing here". A configured root is the opposite:
// the user named that path, so its absence is exactly what they want to see.
function tokscaleHeadlessRoots(home) {
  const configured = nonBlankEnvPath('TOKSCALE_HEADLESS_DIR', null);
  if (configured) return [{ dir: configured, optional: false }];
  return [
    { dir: path.join(home, '.config', 'tokscale', 'headless'), optional: true },
    { dir: path.join(home, 'Library', 'Application Support', 'tokscale', 'headless'), optional: true }
  ];
}

function copilotExporterPath(env) {
  const configured = env.COPILOT_OTEL_FILE_EXPORTER_PATH;
  if (typeof configured !== 'string') return null;
  const trimmed = configured.trim();
  return trimmed ? path.resolve(trimmed) : null;
}

function hasWatchableParent(file) {
  return path.dirname(file) !== path.parse(file).root;
}

// The one derivation of the custom Copilot OTel exporter, shared by the source
// table, the watcher's ignore matcher and the attribution map. It used to exist
// in two places that canonicalised differently before comparing against
// ~/.copilot/otel, and the two answers diverge as soon as any part of that path
// is a symlink — which either leaves the exporter's parent watched with no
// pruning at all, or silently drops the exporter's own events.
//
// tokscale reads exactly the file this env var names (`path.is_file()`, no glob,
// no directory walk), so the watch is pinned to that one file. Anything under
// ~/.copilot/otel is already covered recursively and returns null here.
function copilotExporterWatch(home, env = process.env) {
  const file = copilotExporterPath(env);
  if (!file || !hasWatchableParent(file)) return null;
  const otelRoot = path.resolve(canonicalWatchPath(path.join(nonBlankEnvPath('COPILOT_HOME', path.join(home, '.copilot'), env), 'otel')));
  const canonicalFile = canonicalWatchFilePath(file);
  if (canonicalFile.startsWith(otelRoot + path.sep)) return null;
  return { file, canonicalFile, dir: path.dirname(file) };
}

function clineCliSessionRoot(home) {
  const sessionDataDir = nonBlankEnvPath('CLINE_SESSION_DATA_DIR', null);
  if (sessionDataDir) return sessionDataDir;
  const dataDir = nonBlankEnvPath('CLINE_DATA_DIR', null);
  if (dataDir) return path.join(dataDir, 'sessions');
  const clineDir = nonBlankEnvPath('CLINE_DIR', null);
  if (clineDir) return path.join(clineDir, 'data', 'sessions');
  return path.join(home, '.cline', 'data', 'sessions');
}

function hasCopilotChatSessions(workspaceRoot) {
  try {
    return fs.readdirSync(workspaceRoot, { withFileTypes: true })
      .some((entry) => entry.isDirectory() && dirExists(path.join(workspaceRoot, entry.name, 'chatSessions')));
  } catch (_) {
    return false;
  }
}

// Per-client data-dir candidates, keyed by client. Drives the detection-status
// derivation and, after the interval-only/self-synced projections below, the
// chokidar watch list; Antigravity's read-only source roots are added back
// explicitly below.
// The watched roots are tagged with a stable id for local detection and tests.
// One id may cover several equivalent paths: Copilot's workspaceStorage has a
// variant per platform and Kiro's IDE globalStorage has four.
function discoverClientSources(clientsCsv, options = {}) {
  const home = options.homeDir || os.homedir();
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const enabled = new Set(String(clientsCsv || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean));
  const byClient = {};
  const add = (client, ...roots) => {
    if (enabled.has(client)) {
      byClient[client] = roots.map(([id, dir, sourcePath, optional]) => ({
        id,
        dir,
        ...(sourcePath ? { sourcePath } : {}),
        ...(optional ? { optional: true } : {})
      }));
    }
  };
  add('claude', ['claude-projects', path.join(home, '.claude', 'projects')], ['claude-transcripts', path.join(home, '.claude', 'transcripts')]);
  const codexHome = nonBlankEnvPath('CODEX_HOME', path.join(home, '.codex'));
  add(
    'codex',
    ['codex-sessions', path.join(codexHome, 'sessions')],
    ['codex-sessions', path.join(codexHome, 'archived_sessions')],
    ...tokscaleHeadlessRoots(home).map(({ dir, optional }) => ['codex-sessions', path.join(dir, 'codex'), null, optional])
  );
  if (enabled.has('hermes')) {
    const hermesHome = resolveHermesHome({ env, homeDir: home, platform });
    add('hermes', ['hermes-home', hermesHome], ...hermesProfileWatchDirs(hermesHome).map((dir) => ['hermes-profile', dir]));
  }
  // Within the default OpenCode data root, Tokscale reads the direct
  // opencode*.db family and the legacy storage/message/*/*.json source. The
  // watcher prunes the rest of this broad app data root below.
  //
  // Only the roots tokscale declares as `PathRoot::XdgData` go through this —
  // opencode, zed, micode and muse (clients.rs), plus the CodeBuddy extension logs it
  // resolves via `dirs::data_local_dir()`. Kiro's CLI database is deliberately
  // NOT one of them: tokscale spells it as a home-relative literal
  // (`{home}/.local/share/kiro-cli/data.sqlite3`, scanner.rs), so following XDG
  // there would watch a directory it never reads. The split is upstream's, not
  // an oversight — check clients.rs before adding or removing a root here.
  const xdgHome = xdgDataHome(home, env);
  add('opencode', ['opencode-data', path.join(xdgHome, 'opencode')]);
  add('openclaw', ['openclaw-agents', path.join(home, '.openclaw', 'agents')]);
  add('cursor', ['tokscale-cursor-cache', tokscaleClientCacheDir('cursor', {
    homeDir: home,
    env: process.env,
    platform: process.platform
  })]);
  add('antigravity', ['tokscale-antigravity-cache', tokscaleClientCacheDir('antigravity', {
    homeDir: home,
    env: process.env,
    platform: process.platform
  })]);
  // A whitespace-only KIMI_CODE_HOME counts as unset, matching tokscale: it
  // joins `sessions` onto the raw value, so a blank export would resolve to the
  // root-level /sessions and hide the real one.
  if (enabled.has('kimi')) {
    const kimiCodeHome = nonBlankEnvPath('KIMI_CODE_HOME', path.join(home, '.kimi-code'), env);
    add('kimi', ['kimi-sessions', path.join(home, '.kimi', 'sessions')],
      ['kimi-code-sessions', path.join(kimiCodeHome, 'sessions')],
      ...kimiWorkRoots(home, platform, env).map((dir) => ['kimi-work-sessions', dir, null, true]));
  }
  add('qwen', ['qwen-projects', path.join(home, '.qwen', 'projects')]);
  const grokHome = nonBlankEnvPath('GROK_HOME', path.join(home, '.grok'), env);
  add(
    'grok',
    ['grok-sessions', path.join(grokHome, 'sessions')],
    ['grok-agent-host', path.join(grokHome, 'agent-host', 'sessions'), null, true],
    ['grok-unified-log', path.join(grokHome, 'logs'), path.join(grokHome, 'logs', 'unified.jsonl')]
  );
  // Tokscale 4.5.2 also parses VS Code Copilot Chat JSONL under each
  // workspaceStorage/*/chatSessions directory. Watch the workspaceStorage roots
  // so newly created workspaces are picked up; watchIgnoreMatcher prunes every
  // sibling except chatSessions + workspace.json to keep polling bounded.
  const copilotWorkspaceRoots = [
    path.join(home, 'Library', 'Application Support', 'Code', 'User', 'workspaceStorage'),
    path.join(home, '.config', 'Code', 'User', 'workspaceStorage'),
    ...(process.platform === 'win32'
      ? [path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Code', 'User', 'workspaceStorage')]
      : []),
    path.join(home, 'AppData', 'Roaming', 'Code', 'User', 'workspaceStorage')
  ];
  const copilotHome = nonBlankEnvPath('COPILOT_HOME', path.join(home, '.copilot'), env);
  const copilotOtelRoot = path.join(copilotHome, 'otel');
  const copilotRoots = [
    ['copilot-otel', copilotOtelRoot],
    ['copilot-data', copilotHome, path.join(copilotHome, 'data.db')],
    ['copilot-store', copilotHome, path.join(copilotHome, 'session-store.db'), true],
    ['copilot-state', path.join(copilotHome, 'session-state'), null, true],
    ...[...new Set(copilotWorkspaceRoots)].map((dir) => ['vscode-workspace-storage', dir])
  ];
  // The parent is the watch root because the exporter file may not exist yet;
  // the exact file is the source. watchAttributionRootsForClients() keeps that
  // parent from becoming a copilot attribution prefix — it is an arbitrary
  // user-chosen directory and can be $HOME.
  const exporter = enabled.has('copilot') ? copilotExporterWatch(home, env) : null;
  if (exporter) copilotRoots.push(['copilot-otel-exporter', exporter.dir, exporter.file]);
  add('copilot', ...copilotRoots);
  add('pi', ['pi-sessions', path.join(home, '.pi', 'agent', 'sessions')], ['omp-sessions', path.join(home, '.omp', 'agent', 'sessions')]);
  // Zed: tokscale reads the XdgData root on every platform AND the native macOS
  // (Application Support) / Windows (LOCALAPPDATA) roots (see tokscale scanner.rs
  // cfg(macos)/cfg(windows) blocks) — watch all three so native mac/win users get
  // seconds-level refresh and a correct waiting/missing status.
  add(
    'zed',
    ['zed-threads', path.join(xdgHome, 'zed', 'threads')],
    ['zed-threads', path.join(home, 'Library', 'Application Support', 'Zed', 'threads')],
    ['zed-threads', path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Zed', 'threads')]
  );
  // Kilo Code (VS Code ext): tokscale 3.1.3 only scans the Linux .config root and
  // the .vscode-server (remote) root for KiloCode — unlike Cline, it does NOT scan
  // the native macOS Application Support / Windows %APPDATA% roots. Watching those
  // would be dead watches + a false "waiting" status, so we mirror exactly what
  // tokscale reads. (Native mac/win support pending upstream tokscale.)
  add(
    'kilocode',
    ['kilocode-tasks', path.join(home, '.config', 'Code', 'User', 'globalStorage', 'kilocode.kilo-code', 'tasks')],
    ['kilocode-tasks', path.join(home, '.vscode-server', 'data', 'User', 'globalStorage', 'kilocode.kilo-code', 'tasks')]
  );
  add('commandcode', ['commandcode-projects', path.join(home, '.commandcode', 'projects')]);
  // MiMo Code: tokscale 4.8.0 unions the XDG data dir with orca's hook-sandbox
  // copy (scanner.rs `discover_micode_dbs_in_dirs`), and that copy can hold
  // sessions the XDG one is missing. Watch both so an orca-driven install still
  // refreshes in seconds; the orca root only exists on macOS in practice and a
  // missing dir is dropped by watchClientRootsForClients.
  // The desktop uses the same databases. Tokscale partitions by session.version.
  for (const client of ['micode', 'micode-desktop']) {
    add(client,
      ['mimocode-data', path.join(xdgHome, 'mimocode')],
      ['mimocode-orca-data', path.join(home, 'Library', 'Application Support', 'orca', 'mimocode-hooks', 'shared', 'data')]);
  }
  const zcodeDbDir = path.join(home, '.zcode', 'cli', 'db');
  add(
    'zcode',
    ['zcode-projects', path.join(home, '.zcode', 'projects')],
    ['zcode-cli-db', zcodeDbDir, path.join(zcodeDbDir, 'db.sqlite')]
  );
  // CodeBuddy (Tencent): tokscale reads the home-relative CLI/WebUI JSONL dir on
  // every platform, plus the IDE / VS Code extension logs under a platform-
  // specific CodeBuddyExtension/Logs root (scanner.rs). Watch both so CLI and
  // IDE usage each refresh in seconds; the shared Code/logs tree is deliberately
  // not watched (too broad for polling — full ticks still scan it). No --home
  // host-DB fallback, so every root is safe to watch cross-platform.
  // Two extension-log roots, because tokscale scans two (scanner.rs). It seeds
  // the list with the home-relative Windows-shaped path on EVERY platform, and
  // only then adds the native `dirs::data_local_dir()` root — so a home carried
  // over from Windows is scanned on macOS/Linux too, and watching only the
  // native one would let the periodic scan see usage the watcher never does.
  //
  // `dirs::data_local_dir()` is %LOCALAPPDATA% on Windows, Application Support
  // on macOS, and the XDG data home on Linux, so the Linux arm follows
  // XDG_DATA_HOME rather than a hardcoded .local/share. Being a `dirs` lookup
  // rather than a path literal is why it does not appear in tokscale's strings.
  //
  // On Windows the two normally resolve to the same directory and the Set
  // collapses them; elsewhere watchClientRootsForClients drops whichever is
  // absent, which is the usual case for the Windows-shaped one.
  const codebuddyExtLogRoots = [
    path.join(home, 'AppData', 'Local', 'CodeBuddyExtension', 'Logs'),
    process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'CodeBuddyExtension', 'Logs')
      : process.platform === 'darwin'
        ? path.join(home, 'Library', 'Application Support', 'CodeBuddyExtension', 'Logs')
        : path.join(xdgHome, 'CodeBuddyExtension', 'Logs')
  ];
  add(
    'codebuddy',
    ['codebuddy-projects', path.join(home, '.codebuddy', 'projects')],
    ...[...new Set(codebuddyExtLogRoots)].map((dir) => ['codebuddy-extension-logs', dir])
  );
  // WorkBuddy (Tencent): watch only the detailed session dir (projects/*.jsonl,
  // the preferred source) — not the whole ~/.workbuddy app home, whose config /
  // auth churn would add polling load and spurious ticks with no usage change.
  // A legacy install with only ~/.workbuddy/workbuddy.db (no projects/) still
  // refreshes via the periodic full tick; the WSL marker stays the broader
  // `.workbuddy` so a db-only WSL home is still scanned.
  add('workbuddy', ['workbuddy-projects', path.join(home, '.workbuddy', 'projects')]);
  // Proma — session transcripts at ~/.proma/agent-sessions/*.jsonl
  add('proma', ['proma-sessions', path.join(home, '.proma', 'agent-sessions')]);
  // tokscale 4.17's longer client tail. Each of these reads one home-relative
  // store, so a single `add()` wires the watcher, the presence check and the
  // attributed refresh lane to the same path. Only the shared, sync-only,
  // exact-file and platform-specific roots carry a comment of their own.
  add('gemini', ['gemini-tmp', path.join(home, '.gemini', 'tmp')]);
  add('roocode', ['roocode-tasks', path.join(home, '.config', 'Code', 'User', 'globalStorage', 'rooveterinaryinc.roo-cline', 'tasks')]);
  add('amp', ['amp-threads', path.join(home, '.local', 'share', 'amp', 'threads')]);
  add('droid', ['droid-sessions', path.join(home, '.factory', 'sessions')]);
  add('mux', ['mux-sessions', path.join(home, '.mux', 'sessions')]);
  // Kilo CLI, Crush, Goose, Devin CLI and Unsloth Studio each expose one
  // database (or JSON index) directly inside their own data root. Following the
  // Zed `threads/` and Kiro `kiro-cli/` precedent, the watch root is the
  // containing directory — so the database can appear after startup — while the
  // directChildOnly() bounds further down keep the database family and prune the
  // runtime files beside it.
  add('kilo', ['kilo-db', path.join(home, '.local', 'share', 'kilo')]);
  add('crush', ['crush-projects', path.join(home, '.local', 'share', 'crush')]);
  add('goose', ['goose-sessions', path.join(home, '.local', 'share', 'goose', 'sessions')]);
  // Codebuff and Freebuff share one store: both write their chats under
  // ~/.config/manicode/projects, and tokscale separates them by the run's root
  // agent id rather than by location. Only codebuff owns the watch root;
  // freebuff's root is a presence check filtered out of the watch list (see
  // INTERVAL_ONLY_SOURCE_CHECK_IDS), so chokidar is never handed one tree twice.
  add('codebuff', ['codebuff-projects', path.join(home, '.config', 'manicode', 'projects')]);
  add('freebuff', ['freebuff-projects', path.join(home, '.config', 'manicode', 'projects')]);
  // Trae and Warp are API-backed: tokscale materializes their usage into its own
  // config dir with `tokscale trae|warp sync`, exactly like the cursor and
  // antigravity caches. Their roots are therefore presence checks rather than
  // watch targets (SELF_SYNCED_CLIENTS) — the sync is what changes the numbers,
  // and watching the file it just wrote would re-trigger forever (issue #15).
  add('trae', ['trae-cache', tokscaleClientCacheDir('trae', { homeDir: home, env: process.env, platform: process.platform })]);
  add('warp', ['warp-cache', tokscaleClientCacheDir('warp', { homeDir: home, env: process.env, platform: process.platform })]);
  add('gjc', ['gjc-sessions', path.join(home, '.gjc', 'agent', 'sessions')]);
  add('jcode', ['jcode-sessions', path.join(home, '.jcode', 'sessions')]);
  add('junie', ['junie-sessions', path.join(home, '.junie', 'sessions')]);
  add('opencodereview', ['opencodereview-sessions', path.join(home, '.opencodereview', 'sessions')]);
  add('devin-cli', ['devin-cli-db', path.join(home, '.local', 'share', 'devin', 'cli')]);
  // Devin Desktop journals ACP events into a per-platform app dir. macOS
  // (Application Support) is the canonical root; tokscale also seeds the two
  // home-relative `.config` spellings on every platform (the Zed/CodeBuddy
  // pattern), so list all three — watchClientRootsForClients drops whichever is
  // absent, which off macOS is everything but these.
  add(
    'devin-desktop',
    ['devin-desktop-events', path.join(home, 'Library', 'Application Support', 'Devin', 'User', 'acp-events')],
    ['devin-desktop-events', path.join(home, '.config', 'Devin', 'User', 'acp-events')],
    ['devin-desktop-events', path.join(home, '.config', 'devin', 'User', 'acp-events')]
  );
  add('senpi', ['senpi-sessions', path.join(home, '.senpi', 'agent', 'sessions')]);
  add('augment', ['augment-sessions', path.join(home, '.augment', 'sessions')]);
  add('kimchi', ['kimchi-sessions', path.join(home, '.config', 'kimchi', 'harness', 'sessions')]);
  add('prime-agent', ['prime-agent-sessions', path.join(home, '.prime', 'agent', 'sessions')]);
  add('cherrystudio', ['cherrystudio-projects', path.join(home, '.config', 'CherryStudio', '.claude', 'projects')]);
  // MiniMax Code is captured by tokscale's own `headless` workflow, and this is
  // the directory that capture writes — a real data input, not one of the
  // sync-only mirrors above, so it is safe to watch.
  add('mcode', ['mcode-headless', path.join(home, '.config', 'tokscale', 'headless', 'mcode')]);
  add('fx', ['fx-sessions', path.join(home, '.fx', 'sessions')]);
  add('lmstudio', ['lmstudio-logs', path.join(home, '.lmstudio', 'server-logs')]);
  const envRoot = (name, relative) => nonBlankEnvPath(name, path.join(home, relative), env);
  add('unsloth', ['unsloth-db', envRoot('UNSLOTH_STUDIO_HOME', '.unsloth/studio')]);
  add('hindsight', ['hindsight-usage', path.join(envRoot('HINDSIGHT_HOME', '.hindsight'), 'usage')]);
  add('muse', ['muse-sessions', path.join(xdgHome, 'muse', 'sessions')]);
  add('aside', ['aside-accounts', path.join(home, '.aside', 'u')]);
  add('vibe', ['vibe-sessions', path.join(envRoot('VIBE_HOME', '.vibe'), 'logs', 'session')]);
  const bbHome = envRoot('BB_DATA_DIR', '.bb');
  add('bb', ['bb-db', bbHome, path.join(bbHome, 'bb.db')], ['bb-dev', path.join(home, '.bb-dev'), null, true]);
  add('raven', ['raven-telemetry', path.join(envRoot('RAVEN_HOME', '.raven'), 'telemetry')]);
  add('empryo', ['empryo-usage', empryoUsageRoot(home, platform, env)]);
  for (const client of REPORT_CACHE_CLIENTS) {
    if (!enabled.has(client)) continue;
    const dir = tokscaleClientCacheDir(client, { homeDir: home, platform, env });
    add(client, [client + '-cache', dir]);
  }
  // DeepSeek Harness — default JSONL session store at ~/.dsh/sessions, or the
  // sessions directory under DSH_HOME when the upstream override is set. Usage
  // itself is read by tokscale (`--client dsh`); this watch root only mirrors
  // the directory tokscale reads so an append still refreshes in seconds.
  add('deepseek-harness', ['deepseek-harness-sessions', resolveDeepSeekHarnessSessionsDir({ homeDir: home, env: process.env })]);
  if (enabled.has('claude-desktop')) {
    add('claude-desktop', ...desktopSessionWatchDirs({ homeDir: home, includeMissing: true }).map((dir) => ['claude-desktop-sessions', dir]));
  }
  // Qoder / Qoder CN — legacy SQLite, the desktop main.sqlite conversation
  // store, and the transcript tree. Both installers share one on-disk schema but
  // not a profile root, app-support directory or bundle id, so the
  // site-parameterized descriptor supplies each tracked client its own roots.
  // Each exact-file source carries its own sourcePath so an unrelated cache file
  // cannot target that client's refresh lane.
  for (const [qoderClientId, qoderSite] of Object.entries(QODER_SITE_BY_CLIENT_ID)) {
    if (!enabled.has(qoderClientId)) continue;
    const qoderPaths = qoderDataPaths({ site: qoderSite, homeDir: home, platform, env });
    add(
      qoderClientId,
      ...qoderPaths.dbPaths.map((dbPath) => [`${qoderClientId}-db`, path.dirname(dbPath), dbPath]),
      ...(qoderPaths.mainDbPaths || []).map((dbPath) => [`${qoderClientId}-main-db`, path.dirname(dbPath), dbPath]),
      ...(qoderPaths.transcriptRoots || []).map((root) => [`${qoderClientId}-transcripts`, root])
    );
  }
  add('reasonix', [
    REASONIX_SOURCE_CHECK_ID,
    resolveReasonixStatsDir({ env: process.env, homeDir: home, platform: process.platform, cwdDir: process.cwd() })
  ]);
  // Kiro (AWS): tokscale reads home-relative roots — the sessions tree used by
  // both CLI and IDE, the Kiro IDE globalStorage root (native macOS / Linux /
  // Windows), and the kiro-cli sqlite dir. None falls back to a host-absolute
  // path under --home (unlike Zed), so every root remains a valid source and
  // presence signal. The globalStorage kind is deliberately interval-only in
  // clientWatchCandidates() because real trees can contain tens of thousands of
  // files; the sessions and sqlite roots retain seconds-level refresh.
  //
  // Note the deliberate Kiro-vs-kiro casing asymmetry below (do not "fix" it to
  // list both cases everywhere): tokscale scans both `Kiro` and `kiro` cased
  // globalStorage roots, but watchPathsForClients filters by dirExists, so the
  // COST of listing both differs by filesystem:
  //   - Linux/WSL (case-sensitive): a missing variant is filtered out at zero
  //     cost, and a real lowercase build is genuinely distinct — so list BOTH
  //     `.config/Kiro` and `.config/kiro` (free insurance for the case ambiguity
  //     that tokscale scanning both already signals exists in the wild).
  //   - macOS/Windows (case-insensitive): `Kiro` and `kiro` resolve to the SAME
  //     dir, so both would pass dirExists and double-watch one directory with no
  //     functional gain — so list only the canonical `Kiro` (it already resolves
  //     a lowercase install on these filesystems). Same reason zed lists one case.
  // Usage counting is unaffected either way: full scans run tokscale, which reads
  // every root; the watch list only governs refresh latency + the presence dot.
  // (APPDATA || home AppData\Roaming mirrors how cline resolves the Windows root.)
  add(
    'kiro',
    ['kiro-sessions', path.join(home, '.kiro', 'sessions')],
    ['kiro-ide-globalstorage', path.join(home, 'Library', 'Application Support', 'Kiro', 'User', 'globalStorage', 'kiro.kiroagent')],
    ['kiro-ide-globalstorage', path.join(home, '.config', 'Kiro', 'User', 'globalStorage', 'kiro.kiroagent')],
    ['kiro-ide-globalstorage', path.join(home, '.config', 'kiro', 'User', 'globalStorage', 'kiro.kiroagent')],
    ['kiro-ide-globalstorage', path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Kiro', 'User', 'globalStorage', 'kiro.kiroagent')],
    ['kiro-cli-data', path.join(home, '.local', 'share', 'kiro-cli')],
    ['kiro-cli-data', path.join(home, 'Library', 'Application Support', 'kiro-cli')]
  );
  add(
    'cline',
    ['cline-tasks', path.join(home, '.config', 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'tasks')],
    ['cline-tasks', path.join(home, 'Library', 'Application Support', 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'tasks')],
    ['cline-tasks', path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Code', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'tasks')],
    ['cline-tasks', path.join(home, '.vscode-server', 'data', 'User', 'globalStorage', 'saoudrizwan.claude-dev', 'tasks')],
    ['cline-cli-sessions', clineCliSessionRoot(home)]
  );
  return { roots: byClient, exporter, copilotHome };
}

function clientSourceRoots(clientsCsv, options = {}) {
  return discoverClientSources(clientsCsv, options).roots;
}

// Which source roots each tracked client actually has on disk, one entry per
// check id with same-kind paths collapsed by OR. clientDataDirPresence() is
// derived from this rather than computed beside it, so the presence dot in the
// UI and the health record can never disagree about what was found.
function sourceRootExists(root, exists) {
  if (REPORT_CACHE_CLIENTS.some((id) => root.id === id + '-cache')) return hasUsageCache(root.dir);
  if (root.sourcePath) return fileExists(root.sourcePath);
  return root.id === 'vscode-workspace-storage'
    ? hasCopilotChatSessions(root.dir)
    : exists(root.dir);
}

// `dir` is what the diagnostics panel prints, so for an exact-file source it has
// to be the file `exists` actually answered for. Printing the watch parent while
// `exists` probed a file inside it makes the panel report a directory that is
// plainly there as missing — the one question the panel exists to answer. The
// watch root stays available to the watcher through clientWatchCandidates(),
// which reads clientSourceRoots() directly; `sourcePath` rides along so a reveal
// can tell a file from a directory without stat-ing it again.
function evaluatedClientSourceRoots(clientsCsv, options = {}) {
  const exists = createDirectoryProbe();
  return Object.fromEntries(Object.entries(clientSourceRoots(clientsCsv, options)).map(([client, roots]) => [
    client,
    roots.map((root) => ({
      id: root.id,
      dir: root.sourcePath || root.dir,
      ...(root.sourcePath ? { sourcePath: root.sourcePath } : {}),
      ...(root.optional ? { optional: true } : {}),
      exists: sourceRootExists(root, exists)
    }))
  ]));
}

function clientSourceChecks(clientsCsv, options = {}) {
  const checks = {};
  const push = (client, id, exists) => {
    const list = checks[client] || (checks[client] = []);
    const found = list.find((entry) => entry.id === id);
    if (found) found.exists = found.exists || exists;
    else list.push({ id, exists });
  };
  for (const [client, roots] of Object.entries(evaluatedClientSourceRoots(clientsCsv, options))) {
    checks[client] = checks[client] || [];
    for (const { id, exists } of roots) push(client, id, exists);
  }
  // antigravity's watch candidate is only the IDE sync cache, which our own sync
  // writes. Its two real sources are separate checks so a health record can say
  // "the IDE is installed but the cache was never written" rather than collapse
  // all three into one boolean. A source-only or CLI-only install with no
  // countable usage yet must read `waiting`, not `missing`; the sync cache stays
  // a valid presence signal for snapshots taken before either of the others
  // existed.
  if (Object.prototype.hasOwnProperty.call(checks, 'antigravity')) {
    push('antigravity', 'antigravity-ide-source', antigravityDataPresent(os.homedir()));
    push('antigravity', 'antigravity-cli-data', dirExists(antigravityCliDataDir()));
  }
  // A client installed only inside WSL has no host directory, but its usage is
  // merged into the same periods — so without this its source reads `missing`
  // while the very same snapshot counts its tokens. The WSL marker is a source
  // that exists; it just lives in a filesystem this process reaches through
  // `wsl.exe` rather than through `fs`.
  for (const client of options.wslDetected || []) {
    if (Object.prototype.hasOwnProperty.call(checks, client)) push(client, 'wsl-home', true);
  }
  return checks;
}

// Every directory a tracked client's usage can come from on this machine, keyed
// by client as {id, dir, exists} — the path-level table behind
// clientSourceChecks(), before same-id roots are collapsed into one boolean.
//
// Only the diagnostics panel wants this shape: a user asking "is it looking
// where I installed it" needs the paths, and a check id cannot answer that. The
// self-synced clients are why it is not simply clientSourceRoots(): that table
// holds antigravity's *sync cache*, which is ours and says nothing about which
// Antigravity is installed — the IDE session roots and the CLI's own data dir
// are the ones that answer it, and they are checks without being watch roots.
// What the diagnostics panel should list, which is not everything probed. An
// optional root that is absent is dropped here, in the main process, so the
// flag never crosses IPC: the renderer flattens cached sources to
// `exists: false, pending: true` while a re-probe is in flight, and any
// visibility rule that reads `exists` downstream of that would blink an
// existing capture directory out of the panel and back on every snapshot.
// Deciding it where `exists` is still the answer to a real stat() is the only
// place the question can be asked once.
//
// clientDiagnosticRoots() stays faithful for callers that want every probed
// root — the reveal handler picks from it and selects on `exists` itself.
function visibleDiagnosticRoots(clientsCsv, options = {}) {
  return Object.fromEntries(Object.entries(clientDiagnosticRoots(clientsCsv, options)).map(([client, roots]) => [
    client,
    roots.filter((root) => !(root.optional === true && root.exists !== true))
  ]));
}

function clientDiagnosticRoots(clientsCsv, options = {}) {
  const byClient = evaluatedClientSourceRoots(clientsCsv, options);
  if (byClient.antigravity) {
    byClient.antigravity.unshift(
      ...antigravityDataRoots().map((dir) => ({ id: 'antigravity-ide-source', dir, exists: dirExists(dir) })),
      { id: 'antigravity-cli-data', dir: antigravityCliDataDir(), exists: dirExists(antigravityCliDataDir()) }
    );
  }
  return byClient;
}

// Whether each tracked client has at least one data directory on disk. Takes
// pre-computed checks when the caller already has them: a tick derives the
// legacy status and the health record from one probe, so the two cannot
// disagree about a directory created between two scans of the same snapshot.
function clientDataDirPresence(clientsCsv, options = {}) {
  const presence = {};
  for (const [client, checks] of Object.entries(options.sourceChecks || clientSourceChecks(clientsCsv, options))) {
    presence[client] = checks.some((check) => check.exists);
  }
  return presence;
}

// Pure detection-status derivation, given the two existing signals per client:
// `active`  — tokscale read all-time usage for it,
// `waiting` — its data directory exists but no usage was found,
// `missing` — no data directory on disk.
function statusFromSignals(clients, presence, usageClients) {
  const status = {};
  for (const client of clients) {
    if (Number(usageClients?.[client] || 0) > 0) status[client] = 'active';
    else if (presence?.[client]) status[client] = 'waiting';
    else status[client] = 'missing';
  }
  return status;
}

function deriveClientStatus(clientsCsv, allTimePeriod, options = {}) {
  const clients = String(clientsCsv || '').split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
  return statusFromSignals(clients, clientDataDirPresence(clientsCsv, options), allTimePeriod?.clients || {});
}

module.exports = {
  antigravityCliDataDir,
  antigravityDataPresent,
  antigravityDataRoots,
  clientDataDirPresence,
  clientDiagnosticRoots,
  clientSourceChecks,
  clientSourceRoots,
  codexDataHome,
  createDirectoryProbe,
  deriveClientStatus,
  discoverClientSources,
  geminiDataHome,
  statusFromSignals,
  visibleDiagnosticRoots
};
