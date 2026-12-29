#!/usr/bin/env node
'use strict';

// Only EXPLAIN the raw ledger reads. Summaries have their own indexes. Never
// change index visibility or run EXPLAIN ANALYZE against the live archive.
const CANDIDATES = ['idx_usage_events_device_session', 'idx_usage_events_recorded_client_model'];
const USAGE = 'node scripts/usage-index-review.js';

function probes(to, sample) {
  const since = days => new Date(to.getTime() - days * 86_400_000);
  const queries = [1, 30, 90].map(days => ({
    name: `range${days}d`,
    sql: `SELECT e.client, e.model, COUNT(*),
      SUM(e.input_tokens + e.output_tokens + e.cache_read_tokens + e.cache_write_tokens),
      SUM(e.cost_usd), SUM(e.credits)
      FROM usage_events e
      JOIN devices d ON d.device_id = e.device_id AND d.deleted_at IS NULL
      WHERE e.recorded_at >= ? AND e.recorded_at < ? GROUP BY e.client, e.model`,
    params: [since(days), to]
  }));
  if (sample) queries.push({
    name: 'session30d',
    sql: `SELECT DATE_FORMAT(e.recorded_at, '%Y-%m-%d %H:00:00') AS hour_bucket,
      e.device_id, e.client, e.session_id, e.model, e.provider, e.project_id, e.project_label,
      SUM(e.input_tokens), SUM(e.output_tokens), SUM(e.cache_read_tokens),
      SUM(e.cache_write_tokens), SUM(e.cost_usd), SUM(e.credits), SUM(e.message_count_delta)
      FROM usage_events e
      JOIN devices d ON d.device_id = e.device_id AND d.deleted_at IS NULL
      WHERE e.device_id = ? AND e.session_id = ? AND e.recorded_at >= ? AND e.recorded_at < ?
      GROUP BY hour_bucket, e.device_id, e.client, e.session_id, e.model, e.provider, e.project_id, e.project_label
      ORDER BY hour_bucket, e.device_id, e.client, e.session_id, e.model, e.provider, e.project_id LIMIT 50001`,
    params: [sample.device_id, sample.session_id, since(30), to]
  });
  queries.push({
    name: 'knownModels',
    sql: "SELECT DISTINCT e.model FROM usage_events e WHERE e.model <> 'unknown' ORDER BY e.model",
    params: []
  });
  return queries;
}

async function explain(connection, probe, ignored) {
  const table = 'FROM usage_events e';
  const sql = ignored.length ? probe.sql.replace(table, table + ' IGNORE INDEX (' + ignored.join(', ') + ')') : probe.sql;
  const [plan] = await connection.execute('EXPLAIN FORMAT=TRADITIONAL ' + sql, probe.params);
  // Only expose access paths and estimates. Bound values and MySQL diagnostic
  // text can contain device/session identifiers.
  return plan.map(row => ({
    table: row.table, index: row.key, access: row.type, estimatedRows: row.rows, filteredPercent: row.filtered
  }));
}

async function reviewIndexes(connection, now = new Date()) {
  await connection.query('START TRANSACTION READ ONLY');
  try {
    const [indexes] = await connection.query(`SELECT INDEX_NAME AS idx, IS_VISIBLE AS visibility
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usage_events' AND SEQ_IN_INDEX = 1`);
    const visibility = new Map(indexes.map(row => [row.idx, row.visibility]));
    const visible = CANDIDATES.filter(name => visibility.get(name) === 'YES');
    const [[sample]] = await connection.query(`SELECT recent.device_id, recent.session_id
      FROM (SELECT device_id, session_id FROM usage_events ORDER BY id DESC LIMIT 128) recent
      JOIN devices d ON d.device_id = recent.device_id AND d.deleted_at IS NULL LIMIT 1`);
    const variants = [[], ...visible.map(name => [name])];
    if (visible.length > 1) variants.push(visible);
    const comparisons = [];
    for (const probe of probes(now, sample)) {
      const plans = [];
      for (const ignored of variants) {
        plans.push({ ignored, steps: await explain(connection, probe, ignored) });
      }
      comparisons.push({ query: probe.name, plans });
    }
    const candidates = CANDIDATES.map(name => {
      const selectedBy = comparisons.filter(item => item.plans[0].steps.some(step => step.index === name))
        .map(item => item.query);
      const alter = 'ALTER TABLE usage_events ALTER INDEX ' + name;
      return {
        name, visibility: visibility.get(name) || 'missing', selectedBy,
        trialSql: visible.includes(name) ? alter + ' INVISIBLE;' : null,
        restoreSql: visibility.has(name) ? alter + ' VISIBLE;' : null
      };
    });
    return {
      asOf: now.toISOString(), readOnly: true, sessionSampleAvailable: Boolean(sample),
      guidance: 'Estimates only. Keep indexes selected by active queries until measured. Test one invisible index at a time and restore it if latency or rows examined increase.',
      candidates, comparisons
    };
  } finally {
    await connection.rollback();
  }
}

async function main(args) {
  if (args.length) {
    console.error(USAGE);
    if (args.length !== 1 || args[0] !== '--help') process.exitCode = 1;
    return;
  }
  require('../src/shared/config').loadDotEnv();
  const pool = require('../src/hub/repository').createMySqlPool({ log: false });
  try {
    const connection = await pool.getConnection();
    try {
      console.log(JSON.stringify(await reviewIndexes(connection), null, 2));
    } finally {
      connection.release();
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(() => {
    console.error('Index review failed. Check the Hub database settings and read permissions.');
    process.exitCode = 1;
  });
}

module.exports = { reviewIndexes };
