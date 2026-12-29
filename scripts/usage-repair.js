#!/usr/bin/env node
'use strict';

// The only mutation is a reviewed correction of raw payload-fallback costs.
// Stream a manifest through stdout/stdin so it stays outside the Hub container.
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const { isDeepStrictEqual, parseArgs } = require('node:util');

const PAGE = 1000;
const ZERO = '0.0000000000';
const LOCK = "CONCAT('jiran_usage:', LEFT(SHA2(DATABASE(), 256), 48))";
const USAGE = 'usage-repair.js audit [--after ID] [--through ID] | apply --confirm | rollback --confirm';
// The pool enables decimalNumbers. Preserve every stored digit and all uint64 IDs.
const SELECT = `SELECT CAST(id AS CHAR) AS id, device_id AS device, client, model,
  CAST(recorded_at AS CHAR) AS recorded, CAST(created_at AS CHAR) AS created,
  CAST(cost_usd AS CHAR) AS cost,
  (device_id IS NOT NULL AND CAST(session_id AS BINARY) = CAST(CONCAT('snapshot:',client,':',model) AS BINARY)
   AND provider IS NULL AND project_id IS NULL AND project_label IS NULL
   AND pricing_source = 'payload_fallback' AND pricing_snapshot_at IS NULL
   AND price_input_per_million IS NULL AND price_output_per_million IS NULL
   AND price_cache_read_per_million IS NULL AND price_cache_write_per_million IS NULL
   AND input_tokens = 0 AND output_tokens = 0 AND cache_read_tokens = 0 AND cache_write_tokens = 0
   AND reasoning_tokens = 0 AND message_count_delta = 0 AND credits = 0) AS eligible
  FROM usage_events`;

function check(ok, reason) {
  if (!ok) throw Object.assign(new Error(reason), { repair: true });
}

function validId(id) {
  return typeof id === 'string' && /^(0|[1-9]\d{0,19})$/.test(id) && BigInt(id) <= 18446744073709551615n;
}

function options(args) {
  const [mode, ...rest] = args;
  const { values } = parseArgs({ args: rest, options: {
    after: { type: 'string' }, through: { type: 'string' }, confirm: { type: 'boolean' }
  } });
  if (mode === 'audit') {
    const { after = '0', through } = values;
    check(!values.confirm && validId(after) && (through === undefined ||
      (validId(through) && BigInt(through) > BigInt(after))), USAGE);
    return { mode, after, through };
  }
  check(['apply', 'rollback'].includes(mode) && values.confirm && Object.keys(values).length === 1, USAGE);
  return { mode };
}

function near(previous, current) {
  const gap = Date.parse(current.replace(' ', 'T') + 'Z') - Date.parse(previous.replace(' ', 'T') + 'Z');
  return gap > 0 && gap <= 600_000;
}

function report(target, anchor, rows) {
  // Include immutable timestamps in the digest, so matching IDs after a
  // restore, transfer or device rename cannot authorize a stale correction.
  const digest = createHash('sha256').update(JSON.stringify([target, anchor, rows])).digest('hex');
  return {
    approved: false, device: anchor.device, client: anchor.client, model: anchor.model,
    costUsdEach: anchor.cost, keep: anchor.id, first: anchor.recorded, last: rows.at(-1).recorded,
    ids: rows.map(row => row.id), digest
  };
}

async function audit(connection, target, { after, through }, emit) {
  const [[{ high }]] = await connection.query('SELECT CAST(COALESCE(MAX(id),0) AS CHAR) AS high FROM usage_events');
  const stop = through && BigInt(through) < BigInt(high) ? through : high;
  const recent = new Map();
  let scanned = 0;
  let candidates = 0;
  while (BigInt(after) < BigInt(stop)) {
    const [rows] = await connection.execute(SELECT +
      ' WHERE id > CAST(? AS UNSIGNED) AND id <= CAST(? AS UNSIGNED) ORDER BY usage_events.id LIMIT ' + PAGE, [after, stop]);
    if (!rows.length) break;
    const groups = new Map();
    for (const row of rows) {
      const key = JSON.stringify([row.device, row.client, row.model]);
      const prior = recent.get(key);
      recent.delete(key);
      if (!row.eligible || row.cost === ZERO || row.cost.startsWith('-')) continue;
      const anchor = prior && prior.anchor.cost === row.cost && near(prior.last, row.recorded) ? prior.anchor : row;
      if (anchor !== row) {
        if (!groups.has(anchor)) groups.set(anchor, []);
        groups.get(anchor).push(row);
        candidates++;
      }
      recent.set(key, { anchor, last: row.recorded });
      if (recent.size > 2 * PAGE) recent.delete(recent.keys().next().value);
    }
    for (const [anchor, repeats] of groups) await emit(report(target, anchor, repeats));
    scanned += rows.length;
    after = rows.at(-1).id;
  }
  return { scanned, candidates, through: stop };
}

async function correct(connection, target, group, mode) {
  check(group.approved === true && Array.isArray(group.ids) && group.ids.length > 0 &&
    group.ids.length <= PAGE && [group.keep, ...group.ids].every(validId), 'Invalid approval');
  const marks = group.ids.map(() => 'CAST(? AS UNSIGNED)').join(',');
  const restoring = mode === 'rollback';
  await connection.beginTransaction();
  try {
    const [policy] = await connection.query('SELECT enabled FROM usage_storage_policy WHERE id = 1 FOR UPDATE');
    check(policy.length === 1 && policy[0].enabled === 0, 'Disable automatic retention before correcting costs');
    const [events] = await connection.execute(SELECT +
      ' WHERE id IN (CAST(? AS UNSIGNED),' + marks + ') ORDER BY usage_events.id FOR UPDATE', [group.keep, ...group.ids]);
    const [anchor, ...rows] = events;
    check(events.length === group.ids.length + 1 && events.every(e => e.eligible) &&
      anchor.cost !== ZERO && !anchor.cost.startsWith('-') &&
      rows.every(e => e.device === anchor.device && e.client === anchor.client && e.model === anchor.model),
      'Raw events missing or no longer eligible');
    const original = rows.map(row => ({ ...row, cost: anchor.cost }));
    check(isDeepStrictEqual(report(target, anchor, original), { ...group, approved: false }),
      'Stale or edited report, or wrong database');
    const next = restoring ? anchor.cost : ZERO;
    const previous = restoring ? ZERO : anchor.cost;
    if (rows.every(row => row.cost === next)) {
      await connection.rollback();
      return 0; // Already in this state, including after an interrupted CLI run.
    }
    check(rows.every(row => row.cost === previous), 'Costs changed since audit');
    const [result] = await connection.execute(
      'UPDATE usage_events SET cost_usd = CAST(? AS DECIMAL(24,10)) WHERE id IN (' + marks +
      ') AND cost_usd = CAST(? AS DECIMAL(24,10))', [next, ...group.ids, previous]);
    check(result.affectedRows === rows.length, 'Unexpected correction count');
  } catch (error) {
    await connection.rollback();
    throw error;
  }
  await connection.commit();
  return group.ids.length;
}

async function repair(connection, target, mode, lines) {
  check(mode === 'apply' || mode === 'rollback', USAGE);
  const [[{ acquired }]] = await connection.query('SELECT GET_LOCK(' + LOCK + ', 0) AS acquired');
  check(acquired === 1, 'Usage maintenance is busy');
  let reviewed = 0;
  let changed = 0;
  try {
    for await (const line of lines) {
      const group = JSON.parse(line);
      if (group.approved === false) continue;
      changed += await correct(connection, target, group, mode);
      reviewed += group.ids.length;
    }
    check(reviewed > 0, 'No approved entries');
    return { mode, reviewed, changed };
  } finally {
    await connection.query('SELECT RELEASE_LOCK(' + LOCK + ')');
  }
}

async function main() {
  const opts = options(process.argv.slice(2));
  require('../src/shared/config').loadDotEnv();
  const pool = require('../src/hub/repository').createMySqlPool({ log: false });
  try {
    const connection = await pool.getConnection();
    try {
      const [[target]] = await connection.query('SELECT @@server_uuid AS serverId, DATABASE() AS db');
      if (opts.mode === 'audit') {
        const summary = await audit(connection, target, opts, async group => {
          if (!process.stdout.write(JSON.stringify(group) + '\n')) await once(process.stdout, 'drain');
        });
        console.error(JSON.stringify(summary));
      } else {
        check(!process.stdin.isTTY, USAGE);
        const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
        console.error(JSON.stringify(await repair(connection, target, opts.mode, lines)));
      }
    } finally {
      connection.release();
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.repair ? error.message : 'Usage maintenance failed. Check the command, manifest and database.');
    process.exitCode = 1;
  });
}

module.exports = { audit, options, repair };
