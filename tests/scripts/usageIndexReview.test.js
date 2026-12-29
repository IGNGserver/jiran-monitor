'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { reviewIndexes } = require('../../scripts/usage-index-review');

const SESSION = 'idx_usage_events_device_session';
const RANGE = 'idx_usage_events_recorded_client_model';
const sample = { device_id: 'private-device', session_id: 'private-session' };

function fixture({ indexes = [[SESSION, 'YES'], [RANGE, 'YES']], recent = [sample] } = {}) {
  const statements = [];
  return {
    statements,
    async query(sql) {
      statements.push(sql);
      if (sql === 'START TRANSACTION READ ONLY') return;
      if (sql.includes('information_schema.STATISTICS')) {
        return [indexes.map(([idx, visibility]) => ({ idx, visibility }))];
      }
      assert.match(sql, /FROM usage_events ORDER BY id DESC LIMIT 128/);
      assert.match(sql, /deleted_at IS NULL/);
      return [recent];
    },
    async execute(sql, params) {
      statements.push(sql);
      assert.match(sql, /^EXPLAIN FORMAT=TRADITIONAL SELECT /);
      assert.doesNotMatch(sql, /ANALYZE|ALTER|UPDATE|DELETE\s+FROM|private-/i);
      const session = sql.includes('e.session_id = ?');
      if (session) assert.deepEqual(params.slice(0, 2), [sample.device_id, sample.session_id]);
      const key = session ? SESSION : RANGE;
      return [[{
        table: 'e', key: sql.includes(key) ? null : key,
        type: 'range', rows: 20, filtered: 75, Extra: sample.device_id, ref: sample.session_id
      }]];
    },
    async rollback() { statements.push('ROLLBACK'); }
  };
}

test('read-only review compares production-sized windows and each index separately and together', async () => {
  const db = fixture();
  const report = await reviewIndexes(db);
  assert.equal(db.statements[0], 'START TRANSACTION READ ONLY');
  assert.equal(db.statements.at(-1), 'ROLLBACK');
  assert.equal(report.readOnly, true);
  assert.deepEqual(report.comparisons.map(row => row.query),
    ['range1d', 'range30d', 'range90d', 'session30d', 'knownModels']);
  for (const { plans } of report.comparisons) {
    assert.deepEqual(plans.map(plan => plan.ignored), [[], [SESSION], [RANGE], [SESSION, RANGE]]);
  }
  assert.equal(db.statements.filter(sql => sql.includes('IGNORE INDEX')).length, 15);
  assert.ok(db.statements.some(sql => sql.includes(`FROM usage_events e IGNORE INDEX (${SESSION}, ${RANGE})`)));
  assert.deepEqual(report.candidates[0].selectedBy, ['session30d']);
  for (const { name, trialSql, restoreSql } of report.candidates) {
    assert.equal(trialSql, `ALTER TABLE usage_events ALTER INDEX ${name} INVISIBLE;`);
    assert.equal(restoreSql, `ALTER TABLE usage_events ALTER INDEX ${name} VISIBLE;`);
  }
  assert.doesNotMatch(JSON.stringify(report), /private-/);
});

test('review skips unavailable indexes and missing session samples without inventing an index trial', async () => {
  const db = fixture({ indexes: [[SESSION, 'NO']], recent: [] });
  const report = await reviewIndexes(db);
  assert.equal(report.sessionSampleAvailable, false);
  assert.ok(report.comparisons.every(item => item.query !== 'session30d' && item.plans.length === 1));
  assert.ok(!db.statements.some(sql => sql.includes('IGNORE INDEX')));
  assert.equal(report.candidates[0].trialSql, null);
  assert.match(report.candidates[0].restoreSql, / VISIBLE;$/);
  assert.equal(report.candidates[1].visibility, 'missing');
  assert.equal(report.candidates[1].restoreSql, null);
});

test('failed review closes the read-only transaction and the CLI has no mutation mode', async () => {
  const db = fixture();
  db.execute = async () => { throw new Error('unavailable'); };
  await assert.rejects(reviewIndexes(db), /unavailable/);
  assert.equal(db.statements.at(-1), 'ROLLBACK');
  const probe = spawnSync(process.execPath, [require.resolve('../../scripts/usage-index-review'), '--apply'],
    { encoding: 'utf8' });
  assert.equal(probe.status, 1);
  assert.match(probe.stderr, /node scripts\/usage-index-review\.js/);
});
