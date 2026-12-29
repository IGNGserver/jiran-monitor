'use strict';

const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { compactBatch } = require('./usageRollups');
const { readJsonBody, sendJson } = require('../shared/http');

const dayMs = 86400000;
const lockName = "CONCAT('jiran_usage:', LEFT(SHA2(DATABASE(), 256), 48))";

function invalid(code, status = 400) {
  return Object.assign(new Error(code), { storageCode: code, status });
}

function parsePolicy(input) {
  const { enabled, rawDays, hourlyDays, includeDeleted } = input || {};
  if (typeof enabled !== 'boolean' || typeof includeDeleted !== 'boolean'
    || !Number.isInteger(rawDays) || rawDays < 1 || rawDays > 3650
    || !Number.isInteger(hourlyDays) || hourlyDays > 3650 || (hourlyDays !== 0 && hourlyDays < rawDays)) {
    throw invalid('invalid_storage_policy');
  }
  return { enabled, rawDays, hourlyDays, includeDeleted };
}

function cutoffs(policy, now) {
  const midnight = Math.floor(now / dayMs) * dayMs;
  return {
    hour: new Date(midnight - policy.rawDays * dayMs),
    day: policy.hourlyDays ? new Date(midnight - policy.hourlyDays * dayMs) : null
  };
}

async function readPolicy(pool, lock = false) {
  const [[row]] = await pool.query('SELECT * FROM usage_storage_policy WHERE id = 1' + (lock ? ' FOR UPDATE' : ''));
  return {
    policy: parsePolicy({
      enabled: Boolean(row.enabled), rawDays: row.raw_days, hourlyDays: row.hourly_days,
      includeDeleted: Boolean(row.include_deleted)
    }),
    job: { lastRunAt: row.last_run_at?.toISOString() || null, processed: Number(row.processed), error: row.last_error }
  };
}

async function tableStats(pool) {
  const [rows] = await pool.query(`SELECT TABLE_NAME AS name, TABLE_ROWS AS n,
    DATA_LENGTH + INDEX_LENGTH AS bytes FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`);
  const bytes = { total: 0, raw: 0, rollups: 0 };
  let rawRows = 0;
  for (const row of rows) {
    bytes.total += Number(row.bytes);
    if (row.name === 'usage_events') {
      bytes.raw = Number(row.bytes);
      rawRows = Number(row.n);
    }
    if (['usage_rollups', 'usage_dimensions'].includes(row.name)) bytes.rollups += Number(row.bytes);
  }
  return { bytes, rawRows };
}

// A bounded, stratified sample avoids an unbounded count on the live ledger.
// Rows and bytes are estimates. A run always uses the indexed timestamp predicate.
async function estimate(pool, policy, times) {
  const stats = await tableStats(pool);
  const [[bounds]] = await pool.query('SELECT MIN(id) AS lo, MAX(id) AS hi FROM usage_events');
  let rawRows = 0;
  if (bounds.lo != null) {
    const span = Number(bounds.hi) - Number(bounds.lo) + 1;
    const count = Math.min(2048, span);
    const ids = Array.from({ length: count }, (_, i) => Number(bounds.lo) + Math.floor((i + 0.5) * span / count));
    const [[sample]] = await pool.query(`SELECT COUNT(*) AS n, SUM(e.recorded_at < ?
      AND (d.deleted_at IS NULL OR ?)) AS eligible FROM usage_events e
      JOIN devices d ON d.device_id = e.device_id WHERE e.id IN (?)`, [times.hour, policy.includeDeleted, ids]);
    rawRows = count === span ? Number(sample.eligible) : Math.round(Number(sample.eligible) / Math.max(1, sample.n) * stats.rawRows);
  }
  let hourlyRows = 0;
  if (times.day) {
    const [[row]] = await pool.execute(`SELECT /*+ MAX_EXECUTION_TIME(10000) */ COUNT(*) AS n FROM usage_rollups r
      JOIN devices d ON d.device_id = r.device_id WHERE grain = 'hour' AND bucket_at < ?
      AND (d.deleted_at IS NULL OR ?)`, [times.day, policy.includeDeleted]);
    hourlyRows = Number(row.n);
  }
  return { rawRows, hourlyRows, estimatedBytes: Math.round(stats.bytes.raw * Math.min(1, rawRows / Math.max(1, stats.rawRows))) };
}

async function oneBatch(pool, policy, options) {
  const c = await pool.getConnection();
  let locked = false;
  try {
    const [[row]] = await c.query(`SELECT GET_LOCK(${lockName}, 0) AS acquired`);
    locked = row.acquired === 1;
    if (!locked) throw invalid('maintenance_busy', 409);
    await c.beginTransaction();
    const saved = await readPolicy(c, true);
    if (!saved.policy.enabled || JSON.stringify(saved.policy) !== JSON.stringify(policy)) {
      throw invalid('policy_changed', 409);
    }
    const n = await compactBatch(c, options);
    if (n) await c.execute('UPDATE usage_storage_policy SET processed = processed + ? WHERE id = 1', [n]);
    await c.commit();
    return n;
  } catch (error) {
    if (locked) await c.rollback();
    throw error;
  } finally {
    try {
      if (locked) await c.query(`SELECT RELEASE_LOCK(${lockName})`);
      c.release();
    } catch {
      c.destroy();
    }
  }
}

function createUsageStorage(pool, zone = 'UTC', logger = console) {
  let pending;
  let timer;
  let closing = false;
  let preview;
  let diagnostics;
  const perDevice = new Map();
  function today() {
    const day = new Date().toISOString().slice(0, 10);
    if (diagnostics?.day !== day) {
      diagnostics = { day, written: 0, filteredZero: 0, precisionNoise: 0, costOnly: 0 };
      perDevice.clear();
    }
    return diagnostics;
  }

  function record(deviceId, readings) {
    if (!readings) return;
    const values = today();
    for (const key of ['written', 'filteredZero', 'precisionNoise', 'costOnly']) values[key] += readings[key];
    if (perDevice.size < 10000 || perDevice.has(deviceId)) {
      perDevice.set(deviceId, (perDevice.get(deviceId) || 0) + readings.written);
    }
  }

  async function status() {
    const { policy, job } = await readPolicy(pool);
    const { bytes } = await tableStats(pool);
    return { policy, bytes, job: { ...job, running: Boolean(pending) },
      diagnostics: { ...today(), byDevice: Object.fromEntries(perDevice) } };
  }

  async function run(policy, times) {
    await pool.query('UPDATE usage_storage_policy SET processed = 0, last_error = NULL WHERE id = 1');
    const [devices] = await pool.query('SELECT device_id FROM devices ORDER BY device_id');
    for (const grain of ['hour', 'day']) {
      if (!times[grain]) continue;
      for (const { device_id: deviceId } of devices) {
        while (!closing) {
          const started = Date.now();
          const n = await oneBatch(pool, policy, {
            deviceId, grain, cutoff: times[grain], includeDeleted: policy.includeDeleted, zone
          });
          if (!n) break;
          await delay(Math.min(1000, Math.max(50, Date.now() - started)));
        }
        if (closing) throw invalid('maintenance_interrupted');
      }
    }
    await pool.query('UPDATE usage_storage_policy SET last_run_at = UTC_TIMESTAMP(3) WHERE id = 1');
  }

  function launch(policy, times) {
    if (closing || pending) throw invalid('maintenance_busy', 409);
    if (!policy.enabled) throw invalid('retention_disabled', 409);
    pending = run(policy, times).catch(async error => {
      const code = error.storageCode || 'maintenance_failed';
      logger.warn?.('[storage] ' + code);
      await pool.execute('UPDATE usage_storage_policy SET last_error = ? WHERE id = 1', [code]);
    }).catch(() => logger.warn?.('[storage] cannot persist job status')).finally(() => { pending = null; });
    return pending;
  }

  function schedule() {
    if (closing) return;
    const now = Date.now();
    const next = (Math.floor((now - 10800000) / dayMs) + 1) * dayMs + 10800000;
    timer = setTimeout(async () => {
      try {
        const { policy } = await readPolicy(pool);
        if (policy.enabled && !pending && !closing) await launch(policy, cutoffs(policy, Date.now()));
      } catch {
        logger.warn?.('[storage] scheduled maintenance unavailable');
      } finally { schedule(); }
    }, next - now);
    timer.unref();
  }

  async function route(req, res, path, audit) {
    try {
      if (req.method === 'GET' && path === '/api/storage') return sendJson(res, 200, await status());
      const body = await readJsonBody(req).catch(() => { throw invalid('invalid_storage_request'); });
      if (req.method === 'PUT' && path === '/api/storage') {
        const policy = parsePolicy(body);
        await pool.execute(`UPDATE usage_storage_policy SET enabled = ?, raw_days = ?, hourly_days = ?,
          include_deleted = ? WHERE id = 1`, [policy.enabled, policy.rawDays, policy.hourlyDays, policy.includeDeleted]);
        preview = null;
        audit('storage.policy');
        return sendJson(res, 200, await status());
      }
      if (req.method === 'POST' && path === '/api/storage/preview') {
        const policy = parsePolicy(body);
        const times = cutoffs(policy, Date.now());
        const estimates = await estimate(pool, policy, times);
        preview = { policy, times, expires: Date.now() + 600000, token: randomUUID() };
        return sendJson(res, 200, { ...estimates, token: preview.token });
      }
      if (req.method === 'POST' && path === '/api/storage/run') {
        const { policy } = await readPolicy(pool);
        if (!preview || preview.token !== body?.token || preview.expires < Date.now()
          || JSON.stringify(policy) !== JSON.stringify(preview.policy)) throw invalid('preview_required', 409);
        launch(policy, preview.times);
        preview = null;
        audit('storage.run');
        return sendJson(res, 202, { ok: true });
      }
      return sendJson(res, 404, { error: 'not_found' });
    } catch (error) {
      return sendJson(res, error.storageCode ? error.status : 500, { error: error.storageCode || 'storage_unavailable' });
    }
  }

  return {
    start: schedule, route, record,
    async stop() { closing = true; clearTimeout(timer); await pending; }
  };
}

module.exports = { createUsageStorage, parsePolicy, cutoffs, oneBatch };
