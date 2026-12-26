'use strict';

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { emptyPeriod, extractUsageFromTokscale, mergePeriods } = require('./usage');
const { REASONIX_CLIENT } = require('./reasonixPaths');
const { REPORT_CACHE_CLIENTS } = require('./tokscaleReports');
const { buildPromaPeriods, collectPromaRows } = require('./promaUsage');
const {
  collectQoderCnMainRows,
  collectQoderCnRows,
  collectQoderCnTranscriptRows,
  mergeQoderCnRows,
  buildQoderCnPeriods,
  buildQoderCnRangeJson,
  resolveQoderCnPricing,
  QODER_CLIENT_IDS,
  QODER_SITE_BY_CLIENT_ID
} = require('./qoderCnUsage');

const LXSS_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss';

// Relative (Linux-style) paths under a WSL home. If any exists, a tracked client
// stores data there and the home is worth a tokscale scan. These mirror the roots
// tokscale actually reads (incl. alternate roots: Claude transcripts, Kimi
// Code, legacy OpenClaw bot dirs) so a home holding only an alternate-root client
// is still discovered. The `.vscode-server` entries cover Cline / Kilo Code
// running through the VS Code WSL remote.
// The marker table also drives attribution, so a new root cannot be discovered
// without identifying the client that owns it.
const MARKER_CLIENTS = {
  '.claude/projects': 'claude',
  '.claude/transcripts': 'claude',
  '.codex/sessions': 'codex',
  '.codex/archived_sessions': 'codex',
  '.local/share/opencode': 'opencode',
  '.openclaw/agents': 'openclaw',
  '.clawdbot/agents': 'openclaw',
  '.moltbot/agents': 'openclaw',
  '.moldbot/agents': 'openclaw',
  '.hermes': 'hermes',
  '.kimi/sessions': 'kimi',
  '.kimi-code/sessions': 'kimi',
  '.qwen/projects': 'qwen',
  '.grok/sessions': 'grok',
  '.grok/agent-host/sessions': 'grok',
  '.grok/logs/unified.jsonl': 'grok',
  '.copilot/data.db': 'copilot',
  '.copilot/session-store.db': 'copilot',
  '.copilot/session-state': 'copilot',
  '.copilot/otel': 'copilot',
  // Antigravity CLI's own parse-local root, mapped to the umbrella `antigravity`
  // id we track; tokscaleClientFilter widens the scan to the antigravity-cli id.
  '.gemini/antigravity-cli/conversations': 'antigravity',
  // The IDE's own SQLite session store (tokscale's `antigravity-extension` id,
  // folded by tokscaleClientFilter like the CLI root above). A WSL home whose
  // only Antigravity artifact is the IDE store still deserves a scan.
  '.gemini/antigravity/conversations': 'antigravity',
  '.config/Code/User/globalStorage/saoudrizwan.claude-dev/tasks': 'cline',
  '.vscode-server/data/User/globalStorage/saoudrizwan.claude-dev/tasks': 'cline',
  '.pi/agent/sessions': 'pi',
  '.omp/agent/sessions': 'pi',
  '.local/share/zed/threads/threads.db': 'zed',
  '.config/Code/User/globalStorage/kilocode.kilo-code/tasks': 'kilocode',
  '.vscode-server/data/User/globalStorage/kilocode.kilo-code/tasks': 'kilocode',
  '.commandcode/projects': 'commandcode',
  '.local/share/mimocode/mimocode.db': 'micode',
  '.zcode/projects': 'zcode',
  '.zcode/cli/db': 'zcode',
  '.kiro/sessions': 'kiro',
  '.local/share/kiro-cli/data.sqlite3': 'kiro',
  '.config/Kiro/User/globalStorage/kiro.kiroagent': 'kiro',
  '.config/kiro/User/globalStorage/kiro.kiroagent': 'kiro',
  '.codebuddy/projects': 'codebuddy',
  '.workbuddy': 'workbuddy',
  '.proma/agent-sessions': 'proma',
  '.dsh/sessions': 'deepseek-harness',
  '.gemini/tmp': 'gemini',
  '.local/share/amp/threads': 'amp',
  '.factory/sessions': 'droid',
  '.config/Code/User/globalStorage/rooveterinaryinc.roo-cline/tasks': 'roocode',
  '.vscode-server/data/User/globalStorage/rooveterinaryinc.roo-cline/tasks': 'roocode',
  '.mux/sessions': 'mux',
  '.local/share/kilo/kilo.db': 'kilo',
  '.local/share/crush/projects.json': 'crush',
  '.local/share/goose/sessions/sessions.db': 'goose',
  // One directory holds both Codebuff and Freebuff chats; tokscale tells them
  // apart by the run's root agent id, not by location. Attribute the marker to
  // codebuff (the base product) — both ids are tracked, and the marker's only job
  // is deciding whether a WSL home is worth scanning at all.
  '.config/manicode/projects': 'codebuff',
  '.config/tokscale/trae-cache': 'trae',
  '.config/tokscale/warp-cache': 'warp',
  '.config/tokscale/cursor-cache': 'cursor',
  '.config/tokscale/antigravity-cache': 'antigravity',
  '.gjc/agent/sessions': 'gjc',
  '.jcode/sessions': 'jcode',
  '.junie/sessions': 'junie',
  '.opencodereview/sessions': 'opencodereview',
  '.local/share/devin/cli/sessions.db': 'devin-cli',
  '.senpi/agent/sessions': 'senpi',
  '.augment/sessions': 'augment',
  '.config/kimchi/harness/sessions': 'kimchi',
  '.prime/agent/sessions': 'prime-agent',
  '.config/CherryStudio/.claude/projects': 'cherrystudio',
  '.config/tokscale/headless/mcode': 'mcode',
  '.fx/sessions': 'fx',
  '.lmstudio/server-logs': 'lmstudio',
  '.unsloth/studio/studio.db': 'unsloth',
  '.hindsight/usage': 'hindsight',
  '.local/share/muse/sessions': 'muse',
  '.aside/u': 'aside',
  '.vibe/logs/session': 'vibe',
  '.bb/bb.db': 'bb',
  '.bb-dev': 'bb',
  '.raven/telemetry': 'raven',
  '.qoder/projects': 'qoder',
  '.qoder-cn/projects': 'qodercn',
  '.config/Qoder/SharedClientCache/cache/db/local.db': 'qoder',
  '.config/QoderCN/SharedClientCache/cache/db/local.db': 'qodercn'
};
const WSL_DATA_MARKERS = Object.keys(MARKER_CLIENTS);

// Keep the Windows CLI's --home isolation. Its Config, EmpryoConfig and
// ReasonixHome roots point into AppData even for a Linux home. In particular,
// a device opt-in applies to its own team caches, never other WSL users.
// Proma has a local adapter below. DeepSeek Harness still goes through dsh.
const WSL_EXCLUDED = new Set([REASONIX_CLIENT, 'proma', 'empryo', ...REPORT_CACHE_CLIENTS]);
function wslTokscaleClients(clients) {
  return String(clients || '').split(',').map((id) => id.trim())
    .filter((id) => id && !WSL_EXCLUDED.has(id)).join(',');
}

// Default command runner. reg output is ANSI/utf8; wsl.exe output is UTF-16LE.
// stdin is NUL ('ignore') so a non-WSL wsl.exe stub cannot block on "press any
// key to install"; a timeout backstops any hang.
function defaultExec(cmd, args) {
  const isWsl = /wsl(\.exe)?$/i.test(cmd);
  const out = execFileSync(cmd, args, {
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 5000,
    windowsHide: true,
    encoding: 'buffer'
  });
  return Buffer.from(out).toString(isWsl ? 'utf16le' : 'utf8');
}

function emptyWslBundle() {
  return { today: emptyPeriod(), month: emptyPeriod(), allTime: emptyPeriod() };
}

// Install-proof gate: reg.exe is read-only and cannot trigger a WSL install. If
// the Lxss key is absent, reg exits non-zero and execFileSync throws -> false.
function isWslInstalled(deps = {}) {
  const platform = deps.platform || process.platform;
  if (platform !== 'win32') return false;
  const exec = deps.exec || defaultExec;
  try {
    exec('reg', ['query', LXSS_KEY]);
    return true;
  } catch (_) {
    return false;
  }
}

function listRunningWslDistros(deps = {}) {
  if (!isWslInstalled(deps)) return [];
  const exec = deps.exec || defaultExec;
  let out;
  try {
    out = exec('wsl.exe', ['--list', '--quiet', '--running']);
  } catch (_) {
    return [];
  }
  return String(out)
    .split(/\r?\n/)
    .map((line) => line.replace(/\u0000/g, '').trim())
    .filter(Boolean);
}

// Returns the tracked-client ids whose marker is present in this home (deduped).
// Empty array = no tracked client stores data here.
function wslHomePath(home, relativePath) {
  return `${home}\\${relativePath.replace(/\//g, '\\')}`;
}

function homeHasData(home, existsSync, readdirSync = fs.readdirSync) {
  const ids = new Set();
  for (const rel of WSL_DATA_MARKERS) {
    const client = MARKER_CLIENTS[rel];
    if (!ids.has(client) && existsSync(wslHomePath(home, rel))) ids.add(client);
  }
  // workspaceStorage is not Copilot-specific, so require the nested source
  // Tokscale 4.5.2 actually parses instead of marking every VS Code WSL home.
  if (ids.has('copilot')) return [...ids];
  const workspaceRoot = wslHomePath(home, '.config/Code/User/workspaceStorage');
  try {
    for (const workspace of readdirSync(workspaceRoot)) {
      if (existsSync(`${workspaceRoot}\\${workspace}\\chatSessions`)) {
        ids.add('copilot');
        break;
      }
    }
  } catch (_) { /* workspaceStorage missing or unreadable */ }
  return [...ids];
}

async function collectWslQoderUsage(home, options, bundle) {
  const tracked = new Set(String(options.trackedClients || '').split(',').filter(Boolean));
  for (const clientId of QODER_CLIENT_IDS) {
    if (!tracked.has(clientId)) continue;
    const site = QODER_SITE_BY_CLIENT_ID[clientId];
    const sourceOptions = {
      clientId, site, homeDir: home, platform: 'linux',
      env: options.env || {}, logger: options.logger
    };
    try {
      const [legacy, main, transcript] = await Promise.all([
        collectQoderCnRows(sourceOptions),
        collectQoderCnMainRows(sourceOptions),
        Promise.resolve(collectQoderCnTranscriptRows(sourceOptions))
      ]);
      const rows = mergeQoderCnRows([...legacy, ...main], transcript, null, {
        databaseSources: { legacy: legacy.length > 0, main: main.length > 0 }
      });
      if (!rows.length) continue;
      const pricing = await resolveQoderCnPricing(rows, {
        lookupModelPricing: options.lookupModelPricing || (() => Promise.resolve(null)),
        commandTimeoutMs: options.pricingTimeoutMs
      });
      const periods = buildQoderCnPeriods({
        now: options.now,
        allTimeSince: options.allTimeSince,
        ...(options.timeZone ? { timeZone: options.timeZone } : {}),
        rows,
        pricingByModel: pricing,
        clientId
      });
      bundle.today = mergePeriods(bundle.today, extractUsageFromTokscale(periods.today));
      bundle.month = mergePeriods(bundle.month, extractUsageFromTokscale(periods.month));
      bundle.allTime = mergePeriods(bundle.allTime, extractUsageFromTokscale(periods.allTime));
    } catch (error) {
      options.logger?.(`wsl ${clientId} usage parse failed: ${error.message}`);
    }
  }
}

async function collectWslQoderRangeUsage(home, options, period) {
  const tracked = new Set(String(options.trackedClients || '').split(',').filter(Boolean));
  for (const clientId of QODER_CLIENT_IDS) {
    if (!tracked.has(clientId)) continue;
    const site = QODER_SITE_BY_CLIENT_ID[clientId];
    const sourceOptions = {
      clientId, site, homeDir: home, platform: 'linux',
      env: options.env || {}, logger: options.logger
    };
    try {
      const legacy = await collectQoderCnRows({ ...sourceOptions, sinceMs: options.range.startMs });
      const main = await collectQoderCnMainRows({ ...sourceOptions, sinceMs: options.range.startMs });
      const transcript = collectQoderCnTranscriptRows({ ...sourceOptions, sinceMs: options.range.startMs });
      const rows = mergeQoderCnRows([...legacy, ...main], transcript, null, {
        databaseSources: { legacy: legacy.length > 0, main: main.length > 0 }
      });
      if (!rows.length) continue;
      const pricing = await resolveQoderCnPricing(rows, {
        lookupModelPricing: options.lookupModelPricing || (() => Promise.resolve(null)),
        commandTimeoutMs: options.pricingTimeoutMs
      });
      period = mergePeriods(period, extractUsageFromTokscale(buildQoderCnRangeJson(options.range, {
        rows, pricingByModel: pricing, clientId
      })));
    } catch (error) {
      options.logger?.(`wsl ${clientId} range parse failed: ${error.message}`);
    }
  }
  return period;
}

// Keep the ids from discovery for this scan. Each redundant existsSync on a
// WSL UNC path is another round trip to the guest. Never cache across ticks.
function discoverWslSources(deps = {}) {
  const readdirSync = deps.readdirSync || fs.readdirSync;
  const existsSync = deps.existsSync || fs.existsSync;
  const homes = [];
  for (const distro of listRunningWslDistros(deps)) {
    const candidates = [];
    const homeRoot = `\\\\wsl$\\${distro}\\home`;
    try {
      for (const user of readdirSync(homeRoot)) {
        candidates.push(`${homeRoot}\\${user}`);
      }
    } catch (_) { /* distro has no /home or it is unreadable */ }
    candidates.push(`\\\\wsl$\\${distro}\\root`);
    for (const home of candidates) {
      const homeDataClients = homeHasData(home, existsSync, readdirSync);
      if (homeDataClients.length) homes.push({ home, homeDataClients });
    }
  }
  return homes;
}

function wslUsageHomes(deps = {}) {
  return discoverWslSources(deps).map(({ home }) => home);
}

// Cheap WSL readiness probe (no tokscale). Returns 'not-installed' (no Lxss),
// 'not-running' (installed but no running distro), or 'ok'.
function probeWslState(deps = {}) {
  if (!isWslInstalled(deps)) return 'not-installed';
  if (listRunningWslDistros(deps).length === 0) return 'not-running';
  return 'ok';
}

async function collectWslUsage(options = {}, deps = {}) {
  const { clients, trackedClients = clients, allTimeSince, commandTimeoutMs, now, runTokscale, logger, decoratePeriods } = options;
  const buildProma = options.buildPromaPeriods || buildPromaPeriods;
  const collectProma = options.collectPromaRows || collectPromaRows;
  const bundle = emptyWslBundle();
  const detected = new Set();
  if (!trackedClients) return { bundle, detected: [] };
  // Marker-based attribution is checked against the tracked set: a marker for a
  // client outside it must not surface in the panel.
  const tracked = new Set(String(trackedClients).split(',').map((c) => c.trim()).filter(Boolean));
  const clientsCsv = wslTokscaleClients(clients);
  const sources = discoverWslSources(deps);
  for (const { home, homeDataClients } of sources) {
    // Attribution is marker-based, independent of whether a parser returns data.
    for (const id of homeDataClients) {
      if (tracked.has(id)) detected.add(id);
    }
    await collectWslQoderUsage(home, options, bundle);
    // Proma is locally parsed rather than tokscale-backed. Scan its WSL JSONL
    // root directly so a Proma-only home contributes actual usage, not merely
    // marker detection. The root is isolated per home to avoid double-counting
    // another distro or the host's local Proma sessions.
    if (tracked.has('proma') && homeDataClients.includes('proma')) {
      try {
        const promaOptions = {
          now,
          allTimeSince,
          ...(options.timeZone ? { timeZone: options.timeZone } : {}),
          roots: [wslHomePath(home, '.proma/agent-sessions')]
        };
        if (typeof options.resolvePromaPricing === 'function') {
          const rows = collectProma(promaOptions);
          promaOptions.rows = rows;
          promaOptions.pricingByModel = await options.resolvePromaPricing(rows);
        } else if (options.promaPricingByModel) {
          promaOptions.pricingByModel = options.promaPricingByModel;
        }
        const proma = buildProma(promaOptions);
        bundle.today = mergePeriods(bundle.today, extractUsageFromTokscale(proma.today));
        bundle.month = mergePeriods(bundle.month, extractUsageFromTokscale(proma.month));
        bundle.allTime = mergePeriods(bundle.allTime, extractUsageFromTokscale(proma.allTime));
      } catch (error) {
        if (typeof logger === 'function') logger(`wsl Proma usage parse failed for ${home}: ${error.message}`);
      }
    }
    // DeepSeek Harness is no longer locally parsed: tokscale reads its WSL
    // session store through the ordinary `--home` scan below (upstream id `dsh`,
    // which the collector's TOKSCALE_CLIENT_RENAMES maps from `deepseek-harness`).
    // Tokscale resolves DSH_HOME relative to the scanned home, so a distro's
    // ~/.dsh is read without the host's DSH_HOME leaking in. The marker above is
    // kept so a dsh-only home is still discovered.
    // Tokscale 4.6+ keeps explicit --home scans isolated from host-native roots,
    // so every requested client can be passed through for each discovered home.
    // Keep the empty guard because an empty --client expands to all clients.
    if (clientsCsv.length === 0 || typeof runTokscale !== 'function') continue;
    try {
      // Serial on purpose (issue #15): never run these concurrently.
      const todayJson = await runTokscale({ clients: clientsCsv, flags: ['--today', '--home', home], commandTimeoutMs });
      const monthJson = await runTokscale({ clients: clientsCsv, flags: ['--month', '--home', home], commandTimeoutMs });
      const allTimeJson = await runTokscale({ clients: clientsCsv, flags: ['--since', allTimeSince, '--home', home], commandTimeoutMs });
      const periods = {
        today: extractUsageFromTokscale(todayJson),
        month: extractUsageFromTokscale(monthJson),
        allTime: extractUsageFromTokscale(allTimeJson)
      };
      if (typeof decoratePeriods === 'function') decoratePeriods(periods, home);
      bundle.today = mergePeriods(bundle.today, periods.today);
      bundle.month = mergePeriods(bundle.month, periods.month);
      bundle.allTime = mergePeriods(bundle.allTime, periods.allTime);
    } catch (error) {
      if (typeof logger === 'function') logger(`wsl usage scan failed for ${home}: ${error.message}`);
    }
  }
  return { bundle, detected: [...detected], homes: sources.map(({ home }) => home) };
}

// One calendar window over every running distro.
//
// The period scan answers today / month / allTime only, so a hand-picked or
// preset range (昨日 / 本周 / any custom window, resolved through
// /api/usage/range) had no WSL part at all: on a Windows host those tabs read
// lower than 今日 / 本月 / 全部 for anyone who works inside a distro, which is
// two measurements of the same day presented as one product. This is the same
// per-home loop with the range's own `--since / --until`, sharing marker
// discovery, the Reasonix / Proma exclusions and the failure behaviour of the
// period scan, and it returns one period rather than a three-window bundle.
async function collectWslRangeUsage(options = {}, deps = {}) {
  const { clients, range, commandTimeoutMs, now, runTokscale, logger } = options;
  const collectProma = options.collectPromaRows || collectPromaRows;
  let period = emptyPeriod();
  if (!clients || !range?.since || !range?.until) return period;
  const tracked = new Set(String(options.trackedClients || clients).split(',').map((c) => c.trim()).filter(Boolean));
  const clientsCsv = wslTokscaleClients(clients);
  for (const { home, homeDataClients } of discoverWslSources(deps)) {
    if (clientsCsv) {
      try {
        const json = await runTokscale({
          clients: clientsCsv,
          flags: ['--since', range.since, '--until', range.until, '--home', home],
          commandTimeoutMs
        });
        let scanned = extractUsageFromTokscale(json);
        // Session timestamps and project identity resolve against the scanned
        // home, exactly as the period scan does, so a range can break a WSL-only
        // client down by project instead of dropping it into one lump.
        if (typeof options.decoratePeriods === 'function') {
          const decorated = options.decoratePeriods(
            { today: scanned, month: emptyPeriod(), allTime: emptyPeriod() },
            home
          );
          if (decorated?.today) scanned = decorated.today;
        }
        period = mergePeriods(period, scanned);
      } catch (error) {
        if (typeof logger === 'function') logger(`wsl range scan failed for ${home}: ${error.message}`);
      }
    }
    if (tracked.has('proma') && homeDataClients.includes('proma')
      && typeof options.promaRangePeriod === 'function') {
      try {
        const rows = collectProma({
          now,
          allTimeSince: range.since,
          roots: [wslHomePath(home, '.proma/agent-sessions')]
        });
        const rangedRows = rows.filter((row) => row.createdAt >= range.startMs && row.createdAt <= range.endMs);
        if (rangedRows.length) period = mergePeriods(period, await options.promaRangePeriod(rangedRows));
      } catch (error) {
        if (typeof logger === 'function') logger(`wsl Proma range parse failed for ${home}: ${error.message}`);
      }
    }
    period = await collectWslQoderRangeUsage(home, options, period);
  }
  return period;
}


module.exports = {
  WSL_DATA_MARKERS,
  collectWslRangeUsage,
  MARKER_CLIENTS,
  collectWslUsage,
  emptyWslBundle,
  homeHasData,
  isWslInstalled,
  listRunningWslDistros,
  probeWslState,
  wslUsageHomes,
  wslTokscaleClients
};
