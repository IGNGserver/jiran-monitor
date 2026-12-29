'use strict';

const { createHash } = require('node:crypto');
const { dayBoundaryMs, dayKeyOf } = require('../shared/fleetTimeZone');

const labels = ['client', 'session_id', 'model', 'provider', 'project_id', 'project_label'];
const counters = ['event_count', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens',
  'reasoning_tokens', 'message_count_delta', 'cost_usd', 'credits'];
const fields = ['device_id', 'grain', 'bucket_at', 'dimension_id', 'first_at', 'last_at', ...counters];
const merge = [
  'first_at = LEAST(usage_rollups.first_at, VALUES(first_at))',
  'last_at = GREATEST(usage_rollups.last_at, VALUES(last_at))',
  ...counters.map(key => `${key} = usage_rollups.${key} + VALUES(${key})`)
].join(', ');
const decimal = key => key === 'cost_usd' || key === 'credits';

// mysql2 normally returns DECIMAL as Number. Keep the full precision through
// compaction, including totals above MAX_SAFE_INTEGER and fractional credits.
function measures(raw) {
  return counters.map(key => {
    if (raw && key === 'event_count') return '1 AS event_count';
    return `CAST(CAST(${key}${decimal(key) ? ' * 10000000000' : ''} AS DECIMAL(38,0)) AS CHAR) AS ${key}`;
  }).join(', ');
}

function sqlAmount(value, key) {
  if (!decimal(key)) return String(value);
  const digits = String(value < 0n ? -value : value).padStart(11, '0');
  return (value < 0n ? '-' : '') + digits.slice(0, -10) + '.' + digits.slice(-10);
}

async function internDimensions(connection, rows) {
  const unique = new Map();
  for (const row of rows) {
    const values = labels.map(key => row[key] ?? '');
    const digest = createHash('sha256').update(JSON.stringify(values)).digest('hex');
    row.digest = digest;
    unique.set(digest, [Buffer.from(digest, 'hex'), ...values]);
  }
  const args = [...unique.values()];
  const tuple = '(' + ['?', ...labels.map(() => '?')].join(',') + ')';
  await connection.execute(`INSERT INTO usage_dimensions (digest, ${labels.join(', ')})
    VALUES ${args.map(() => tuple).join(',')}
    ON DUPLICATE KEY UPDATE id = id`, args.flat());
  const [found] = await connection.query(`SELECT CAST(id AS CHAR) AS id, digest, ${labels.join(', ')}
    FROM usage_dimensions WHERE digest IN (?)`, [args.map(([digest]) => digest)]);
  const ids = new Map(found.map(item => [item.digest.toString('hex'), item]));
  for (const row of rows) {
    const match = ids.get(row.digest);
    if (!match || labels.some(key => match[key] !== (row[key] ?? ''))) throw new Error('dimension_mismatch');
    row.dimension_id = match.id;
  }
}

function groupRows(rows, grain, zone) {
  const buckets = new Map();
  const days = new Map();
  for (const row of rows) {
    const first = row.first_at;
    const day = dayKeyOf(first, zone);
    if (!days.has(day)) days.set(day, dayBoundaryMs(day, zone));
    const start = days.get(day);
    // Split a UTC hour at fleet midnight for half/quarter-hour offsets.
    const bucket = grain === 'hour' ? Math.max(start, Math.floor(+first / 3600000) * 3600000) : start;
    const key = bucket + ':' + row.dimension_id;
    if (!buckets.has(key)) buckets.set(key, {
      bucket_at: new Date(bucket), dimension_id: row.dimension_id, first_at: first, last_at: row.last_at
    });
    const target = buckets.get(key);
    if (first < target.first_at) target.first_at = first;
    if (row.last_at > target.last_at) target.last_at = row.last_at;
    for (const field of counters) target[field] = (target[field] || 0n) + BigInt(row[field]);
  }
  return buckets;
}

async function writeVerified(connection, deviceId, grain, groups) {
  const rows = [...groups.values()];
  const keys = rows.map(row => [row.bucket_at, row.dimension_id]);
  async function read() {
    const [existing] = await connection.execute(`SELECT bucket_at, CAST(dimension_id AS CHAR) AS dimension_id,
      first_at, last_at, ${measures(false)} FROM usage_rollups
      WHERE device_id = ? AND grain = ? AND (bucket_at, dimension_id) IN (${keys.map(() => '(?,?)').join(',')}) FOR UPDATE`, [deviceId, grain, ...keys.flat()]);
    return new Map(existing.map(row => [+row.bucket_at + ':' + row.dimension_id, row]));
  }
  const before = await read();
  const args = rows.map(row => [deviceId, grain, row.bucket_at, row.dimension_id, row.first_at, row.last_at,
    ...counters.map(key => sqlAmount(row[key], key))]);
  const tuple = '(' + fields.map(() => '?').join(',') + ')';
  await connection.execute(`INSERT INTO usage_rollups (${fields.join(', ')}) VALUES ${args.map(() => tuple).join(',')}
    ON DUPLICATE KEY UPDATE ${merge}`, args.flat());
  const after = await read();
  for (const [key, delta] of groups) {
    const old = before.get(key);
    const actual = after.get(key);
    if (!actual || counters.some(field => BigInt(actual[field]) !== BigInt(old?.[field] ?? 0) + delta[field])
      || +actual.first_at !== Math.min(+(old?.first_at ?? delta.first_at), +delta.first_at)
      || +actual.last_at !== Math.max(+(old?.last_at ?? delta.last_at), +delta.last_at)) {
      throw new Error('rollup_verification_failed');
    }
  }
}

// Caller owns one transaction. Lock the device before its rows just like
// ingest, transfer and rename. Only delete the exact verified source IDs.
async function compactBatch(connection, { deviceId, grain, cutoff, includeDeleted, zone, limit = 1000 }) {
  const [devices] = await connection.execute('SELECT deleted_at FROM devices WHERE device_id = ? FOR SHARE', [deviceId]);
  if (!devices.length || (!includeDeleted && devices[0].deleted_at)) return 0;
  const raw = grain === 'hour';
  const table = raw ? 'usage_events' : 'usage_rollups';
  const time = raw ? 'recorded_at' : 'bucket_at';
  const select = raw ? labels.join(', ') + ', recorded_at AS first_at, recorded_at AS last_at'
    : 'CAST(dimension_id AS CHAR) AS dimension_id, first_at, last_at';
  const [rows] = await connection.execute(`SELECT CAST(id AS CHAR) AS source_id, ${select}, ${measures(raw)}
    FROM ${table} WHERE device_id = ? AND ${time} < ? ${raw ? '' : "AND grain = 'hour'"}
    ORDER BY ${time}, ${raw ? 'id' : 'dimension_id'} LIMIT ${Math.min(1000, Math.max(1, Math.trunc(limit)))} FOR UPDATE`, [deviceId, cutoff]);
  if (!rows.length) return 0;
  if (raw) await internDimensions(connection, rows);
  await writeVerified(connection, deviceId, grain, groupRows(rows, grain, zone));
  const ids = rows.map(row => BigInt(row.source_id).toString());
  const [result] = await connection.query(`DELETE FROM ${table} WHERE id IN (${ids.join(',')})`);
  if (result.affectedRows !== rows.length) throw new Error('rollup_delete_mismatch');
  return rows.length;
}

async function moveRollups(executor, from, to) {
  // A target can already own this exact hour and dimension.
  await executor.execute(`INSERT INTO usage_rollups (${fields.join(', ')})
    SELECT ?, ${fields.slice(1).map(field => 'src.' + field).join(', ')}
    FROM usage_rollups src WHERE src.device_id = ?
    ON DUPLICATE KEY UPDATE ${merge}`, [to, from]);
  await executor.execute('DELETE FROM usage_rollups WHERE device_id = ?', [from]);
}

module.exports = { compactBatch, moveRollups, groupRows, sqlAmount };
