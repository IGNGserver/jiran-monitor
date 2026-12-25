'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { tokscaleConfigDir } = require('./tokscaleConfig');
const { TEAM_USAGE_CLIENTS } = require('./clientTracking');

const REPORT_CACHE_CLIENTS = ['capy', ...TEAM_USAGE_CLIENTS];

function isUsageCacheName(name) {
  return name.startsWith('usage.') && name.endsWith('.json') && !name.startsWith('usage.backup');
}

function hasUsageCache(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).some((entry) => entry.isFile() && isUsageCacheName(entry.name));
  } catch (error) {
    // An optional cache may be unavailable to the desktop service account.
    // Do not take the other local readers down with it.
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) return false;
    throw error;
  }
}

// Tokscale 4.27's Factory Cloud preflight resolves the active Droid account
// and rewrites active-identity even in offline mode. Explicit --home skips
// that preflight. Keep the upstream parser and its analytics scope checks,
// without involving a signed-in subscription or reading other home roots.
async function withFactoryHome(config, run) {
  const suffix = process.platform === 'win32' ? 'AppData/Roaming/tokscale' : '.config/tokscale';
  const home = os.homedir();
  if (path.resolve(config) === path.join(home, suffix)) return run(home);

  // --home ignores TOKSCALE_CONFIG_DIR, XDG_CONFIG_HOME and redirected APPDATA.
  // Point only the expected cache path at the existing directory. No copy of
  // usage data or credentials goes to scratch, even on errors or cancellation.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'jiran-report-'));
  try {
    const parent = path.join(scratch, suffix);
    fs.mkdirSync(parent, { recursive: true });
    fs.symlinkSync(path.resolve(config, 'factory-cloud-cache'), path.join(parent, 'factory-cloud-cache'), 'junction');
    return await run(scratch);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

// Local reports must never start account sync or a pricing download. Use the
// same boundary for all periods, custom ranges, WSL and history. A blank
// --client means "scan everything" upstream, so omit empty invocations.
async function readLocalReports({ clients, flags = [], graph = false, signal, commandTimeoutMs }, spawnJson) {
  const reports = [];
  const scan = async (ids, extra = []) => {
    if (!ids.length) return;
    if (signal?.aborted) throw signal.reason;
    const args = graph ? ['graph', '--no-spinner'] : ['--json', '--group-by', 'client,session,model'];
    reports.push(await spawnJson(['--offline', ...args, '--client', ids.join(','), ...flags, ...extra],
      commandTimeoutMs, { signal }));
  };
  const ids = clients.split(',').filter(Boolean);
  if (flags.includes('--home')) {
    await scan(ids);
  } else {
    const config = tokscaleConfigDir();
    const available = ids.filter((id) => !REPORT_CACHE_CLIENTS.includes(id)
      || hasUsageCache(path.join(config, id + '-cache')));
    await scan(available.filter((id) => id !== 'factory-cloud'));
    if (available.includes('factory-cloud')) {
      await withFactoryHome(config, (home) => scan(['factory-cloud'], ['--home', home]));
    }
  }
  return reports.length === 1 ? reports[0] : reports;
}

module.exports = { REPORT_CACHE_CLIENTS, isUsageCacheName, hasUsageCache, readLocalReports };
