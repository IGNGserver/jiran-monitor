'use strict';

const { check } = require('./fingerprints/policy');
const { onlyFields } = require('./accountProbeConfig');
const { project } = require('./quotaReports/service');

const defaults = Object.freeze({
  alias: '', group: '', note: '', notifyMismatch: true, notifyStale: false, notifyLowQuota: false,
  quotaIntervalMinutes: 0
});

function preferences(previous, input, reported = false) {
  onlyFields(input, Object.keys(defaults));
  for (const [key, value] of Object.entries(input)) {
    if (key === 'quotaIntervalMinutes') {
      check(value === 0 || (!reported && Number.isInteger(value) && value >= 5 && value <= 10080), 'invalid_interval');
    } else if (typeof defaults[key] === 'boolean') {
      check(typeof value === 'boolean', 'invalid_preference');
    } else {
      check(typeof value === 'string' && value.length <= (key === 'note' ? 256 : 64)
        && !/[\p{Cc}\p{Cf}]/u.test(value), 'invalid_preference');
      check(!/(?:^|\s)(?:sk[-_]|ghp_|github_pat_|bearer\s|eyJ[a-zA-Z0-9_-]{6,})/i.test(value), 'invalid_preference');
    }
  }
  const next = { ...defaults, ...previous, ...input };
  for (const key of ['alias', 'note', 'group']) next[key] = next[key].trim();
  return next;
}

function managedName(account) {
  return account.preferences?.alias || account.label || account.name || account.accountEmail || account.provider;
}

function alerts(prefs, limits, checks, mismatch = false) {
  const result = [];
  if (prefs.notifyMismatch) {
    if (mismatch || checks.some(c => c.status === 'mismatch')) result.push('mismatch');
    if (checks.some(c => c.status === 'degraded')) result.push('degraded');
  }
  if (prefs.notifyStale && (limits?.stale || checks.some(c => c.status === 'expired'))) result.push('stale');
  if (prefs.notifyLowQuota && !limits?.stale && limits?.status === 'ok'
    && limits.windows?.some(w => w.usedPercent >= 95)) result.push('low_quota');
  return result;
}

function managedEntry(account, probes) {
  const prefs = preferences(account.preferences, {});
  const oauth = ['codex', 'antigravity'].includes(account.provider);
  const supported = oauth || ['thirdparty', 'deepseek', 'openrouter', 'minimax', 'zai'].includes(account.provider)
    || Boolean(account.fingerprintConfig?.baseUrl);
  const run = Boolean(probes && supported);
  const displayName = managedName(account);
  return {
    ...account, displayName, origin: 'managed', sourceName: '', preferences: prefs,
    limits: account.limits && { ...account.limits, displayName },
    capabilities: { editCredential: true, modelCatalog: run, runFingerprint: run, manualModel: run && !oauth, editSchedule: run },
    alerts: alerts(prefs, account.quotaProbeEnabled ? account.limits : null, [], account.fingerprint?.openAlertsCount > 0),
    modelChecks: []
  };
}

function reportedEntry(row, now) {
  const prefs = preferences(row.preferences, {});
  const info = row.observations || {};
  const modelChecks = (info.latest || []).map(c => Date.parse(c.expiresAt) <= now ? { ...c, status: 'expired' } : c);
  const hasQuota = +row.expires_at > now;
  const limits = hasQuota ? project(row, row, now) : null;
  const archived = !hasQuota && !modelChecks.some(c => c.status !== 'expired');
  const displayName = prefs.alias || row.display_name || row.report_id.slice(0, 8);
  const enabled = info.metadata?.state !== 'disabled';
  return {
    id: 'reported_' + row.report_id, origin: 'reported', provider: row.provider, sourceName: row.source_name,
    sourceId: row.source_id, name: displayName, displayName, label: '', accountEmail: '', preferences: prefs,
    enabled, status: enabled ? limits?.status || 'unavailable' : 'disabled', archived,
    accountState: info.metadata?.state || 'unknown', quotaProbeEnabled: hasQuota, fingerprintProbeEnabled: false,
    limits, lastAttemptAt: limits?.lastAttemptAt || null, lastSuccessAt: limits?.lastSuccessAt || null,
    modelChecks, models: info.metadata?.models || modelChecks.map(c => c.requestedModel),
    alerts: enabled ? alerts(prefs, limits || { stale: archived }, modelChecks) : [],
    capabilities: { editCredential: false, modelCatalog: false, runFingerprint: false, manualModel: false, editSchedule: false }
  };
}

function createAccountDirectory({ accounts, reports, probes, clock = Date.now, changed }) {
  async function external(id, archived = false) {
    if (!reports) return [];
    const rows = reports.directory ? await reports.directory(id, archived ? null : new Date(clock())) : await reports.visible(new Date(clock()));
    return rows.filter(r => !id || r.report_id === id);
  }

  async function list(id, archived) {
    const [managed, rows] = await Promise.all([
      accounts && !id?.startsWith('reported_') ? accounts.listAccounts({ includeCredentialMetadata: true, directory: true }) : [],
      !id || id.startsWith('reported_') ? external(id?.slice(9), archived || Boolean(id)) : []
    ]);
    const now = clock();
    return [
      ...managed.filter(a => !id || id === a.id).map(a => managedEntry(a, probes)),
      ...rows.map(row => reportedEntry(row, now)).filter(a => id || archived || !a.archived)
    ];
  }

  async function handle(method, url, read) {
    const match = /^\/api\/account-directory(?:\/([A-Za-z0-9_-]{1,128})(?:\/(preferences|history))?)?$/.exec(url.pathname);
    check(match, 'not_found', 404);
    const [, id, op] = match;
    if (op === 'preferences') {
      check(method === 'PATCH', 'method_not_allowed', 405);
      const input = await read();
      let saved;
      if (id.startsWith('reported_')) {
        saved = await reports?.updatePreferences?.(id.slice(9), old => preferences(old, input, true));
        if (saved) changed();
      } else {
        saved = await accounts?.updatePreferences(id, old => preferences(old, input));
      }
      check(saved, 'account_not_found', 404);
      return { preferences: saved };
    }
    check(method === 'GET', 'method_not_allowed', 405);
    if (op === 'history') {
      check(id.startsWith('reported_'), 'account_not_found', 404);
      const [row] = await external(id.slice(9), true);
      check(row, 'account_not_found', 404);
      return { modelChecks: row.observations?.history || [] };
    }
    const items = await list(id, url.searchParams.get('includeArchived') === '1');
    if (!id) return { accounts: items, providers: accounts?.supportedProviders() || [], authority: 'hub' };
    check(items.length, 'account_not_found', 404);
    return { account: items[0] };
  }
  return { handle };
}

module.exports = { createAccountDirectory, managedName, managedEntry, reportedEntry, preferences };
