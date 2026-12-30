'use strict';

const { randomUUID } = require('node:crypto');
const { runWithProbeDeadline } = require('../shared/probeDeadline');
const { check, createAllowlist, LIMITS } = require('./fingerprints/policy');
const { normalizeFingerprintConfig, requireDisclaimer, onlyFields } = require('./accountProbeConfig');
const { createModelCatalog } = require('./accountModels');
const { probeIdentity } = require('./accountFingerprintProbe');

function configuredAllowlist() {
  try { return createAllowlist(process.env.JIRAN_FP_LAN_BASES); }
  catch { return createAllowlist(''); }
}

function scheduleDue(schedule, lastScheduledAt, now) {
  if (!schedule.enabled) return false;
  const last = Date.parse(lastScheduledAt);
  if (schedule.mode === 'interval') {
    return !Number.isFinite(last) || now - last >= schedule.intervalMinutes * 60_000;
  }
  const clock = new Intl.DateTimeFormat('en-CA', {
    timeZone: schedule.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const local = ms => Object.fromEntries(clock.formatToParts(ms).map(part => [part.type, part.value]));
  const today = local(now);
  if (today.hour + ':' + today.minute < schedule.timeOfDay) return false;
  if (!Number.isFinite(last)) return true;
  const previous = local(last);
  return ['year', 'month', 'day'].some(field => today[field] !== previous[field]);
}

function eligibleConfig(account) {
  check(account, 'account_not_found', 404);
  check(account.enabled !== false && account.fingerprintProbeEnabled === true, 'fingerprint_disabled', 409);
  requireDisclaimer(account.provider, account.disclaimerAcceptedVersion);
  const config = normalizeFingerprintConfig(account.fingerprintConfig ?? null, account.provider);
  check(config?.models.length, 'models_required');
  return config;
}

function mismatchAlert(run) {
  return {
    alertId: randomUUID(), accountId: run.accountId, runId: run.runId,
    kind: 'fingerprint_mismatch', severity: 'high', state: 'open',
    model: run.requestedModel, expectedModel: run.expectedModel, reportedModel: run.reportedModel,
    message: 'The provider reported an unexpected model.', createdAt: run.finishedAt
  };
}

function createAccountFingerprintService({
  store, accountService, fetchImpl, transport, resolve, now = Date.now, onAlert, onUpdate,
  allowlist = configuredAllowlist(), logger = console,
  timeoutMs = LIMITS.callTimeoutStandardMs
}) {
  const flights = new Map();
  const shutdown = new AbortController();
  const options = { fetchImpl, transport, resolve, allowlist };
  const models = createModelCatalog({ accounts: accountService, store, clock: now, options, signal: shutdown.signal });
  let timer;
  let ticking;

  async function runModel(account, config, model, triggerSource) {
    const start = now();
    const startedAt = new Date(start).toISOString();
    const run = {
      runId: randomUUID(), accountId: account.id, requestedModel: model.requestedModel,
      expectedModel: model.expectedModel, triggerSource, state: 'running', startedAt, createdAt: startedAt,
      reportedModel: '', identityStatus: 'unknown', inputTokens: null, outputTokens: null,
      errorCode: '', errorMessage: ''
    };
    await store.createAccountFingerprintRun(run);
    try {
      const result = await runWithProbeDeadline(async ({ signal }) => {
        const resolved = await accountService.resolveAccountCredential(account.id, { signal });
        // A scheduled batch can span several minutes. Recheck consent and the
        // credential revision before each dispatch, including after OAuth I/O.
        const current = await store.getHubAccount(account.id);
        check(current && current.updatedAt === account.updatedAt && resolved.account.updatedAt === account.updatedAt,
          'stale_write', 409);
        eligibleConfig(current);
        return probeIdentity(resolved, config, model, options, signal);
      }, { deadlineMs: timeoutMs, signal: shutdown.signal });
      Object.assign(run, result, { state: 'completed', outcome: 'ok' });
    } catch (error) {
      // Only policy codes cross this boundary. Provider bodies and exception
      // messages may contain credentials, including in a failed OAuth exchange.
      const cancelled = shutdown.signal.aborted || error?.code === 'stale_write';
      const code = cancelled ? 'cancelled' : error?.code === 'PROBE_TIMEOUT' ? 'timeout'
        : error?.safe === true ? error.code : 'probe_failed';
      Object.assign(run, {
        state: 'failed', outcome: cancelled ? 'cancelled' : 'error', errorCode: code,
        errorMessage: cancelled ? 'Probe cancelled.' : 'Fingerprint probe failed.'
      });
    }
    const finish = now();
    run.latencyMs = Math.max(0, finish - start);
    run.finishedAt = new Date(finish).toISOString();
    const alert = run.identityStatus === 'unexpected' && account.preferences?.notifyMismatch !== false
      ? mismatchAlert(run) : null;
    const persist = async executor => {
      const saved = await store.finishAccountFingerprintRun(run, executor);
      if (saved === false) return false;
      if (alert) await store.createAccountAlert(alert, executor);
      return true;
    };
    const saved = store.transaction ? await store.transaction(persist) : await persist();
    if (saved && alert) await onAlert?.(alert);
    if (saved) await onUpdate?.({ type: 'account-fingerprint', accountId: account.id }, alert?.alertId);
    return run;
  }

  async function execute(id, { triggerSource = 'manual', confirmed, models }) {
    check(['manual', 'scheduled'].includes(triggerSource), 'invalid_trigger');
    if (triggerSource === 'manual') check(confirmed === true, 'confirmation_required');
    const account = await store.getHubAccount(id);
    const config = eligibleConfig(account);
    if (models !== undefined) {
      check(Array.isArray(models) && models.length > 0 && models.length <= 10
        && models.every(name => config.models.some(model => model.requestedModel === name)), 'invalid_models');
    }
    const [last] = await store.listAccountFingerprintRuns(id, { triggerSource, limit: 1 });
    if (triggerSource === 'manual') {
      check(!last || now() - Date.parse(last.startedAt) >= 60_000, 'cooldown_active', 429);
    } else if (!scheduleDue(config.schedule, last?.startedAt, now())) return [];
    const runs = [];
    for (const model of config.models) {
      if (models && !models.includes(model.requestedModel)) continue;
      if (shutdown.signal.aborted) break;
      if (runs.length && (await store.getHubAccount(id))?.updatedAt !== account.updatedAt) break;
      const run = await runModel(account, config, model, triggerSource);
      runs.push(run);
      if (run.outcome === 'cancelled') break;
    }
    return runs;
  }

  async function runForAccount(id, input = {}) {
    onlyFields(input, ['triggerSource', 'confirmed', 'models']);
    check(!shutdown.signal.aborted, 'service_stopped', 503);
    // MySQL account ids are case insensitive. Lock before the first DB await.
    check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id), 'account_not_found', 404);
    const key = id.toLowerCase();
    check(!flights.has(key), 'run_in_progress', 409);
    const pending = execute(id, input);
    flights.set(key, pending);
    try { return await pending; } finally { flights.delete(key); }
  }

  async function scheduledAccounts() {
    if (store.listAccountFingerprintSchedules) return store.listAccountFingerprintSchedules();
    return (await store.listHubAccounts())
      .filter(account => account.enabled !== false && account.fingerprintProbeEnabled
        && account.fingerprintConfig?.schedule?.enabled && account.fingerprintConfig.models?.length)
      .map(account => ({ id: account.id, schedule: account.fingerprintConfig.schedule }));
  }

  async function scan() {
    for (const { id, schedule, lastScheduledAt } of await scheduledAccounts()) {
      if (shutdown.signal.aborted) return;
      try {
        // The scan only skips idle accounts. Recheck consent, settings and the
        // most recent run under the account lock before spending any quota.
        if (scheduleDue(schedule, lastScheduledAt, now())) {
          await runForAccount(id, { triggerSource: 'scheduled' });
        }
      } catch (error) {
        if (!['run_in_progress', 'disclaimer_required'].includes(error.code)) {
          logger.warn?.('[account-fingerprint] scheduled probe unavailable');
        }
      }
    }
  }

  function tick() {
    if (shutdown.signal.aborted) return Promise.resolve();
    if (!ticking) ticking = scan().finally(() => { ticking = null; });
    return ticking;
  }

  function start() {
    if (timer || shutdown.signal.aborted) return;
    const poll = () => tick().catch(() => logger.warn?.('[account-fingerprint] schedule scan failed'));
    timer = setInterval(poll, 60_000);
    timer.unref?.();
    void poll();
  }

  async function stop() {
    clearInterval(timer);
    shutdown.abort();
    await Promise.allSettled([ticking, ...flights.values()]);
  }

  return { runForAccount, models, tick, start, stop };
}

module.exports = { createAccountFingerprintService, normalizeFingerprintConfig, scheduleDue };
