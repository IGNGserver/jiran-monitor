'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { audit, options, repair } = require('../../scripts/usage-repair');

const target = { serverId: 'server', db: 'schema' };
const zero = '0.0000000000';
const cost = '90071992547409.9876543210';

function event(id, fields = {}) {
  const timestamp = '2026-01-01 00:00:' + String(id).padStart(2, '0') + '.000';
  return {
    id: String(id), device: 'dev', client: 'client', model: 'model',
    recorded: timestamp, created: timestamp, cost, eligible: 1, ...fields
  };
}

function fixture(events, { locked = false, enabled = 0 } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql) {
      calls.push(sql);
      if (sql.includes('MAX(id)')) return [[{ high: events.at(-1)?.id || '0' }]];
      if (sql.includes('GET_LOCK')) return [[{ acquired: locked ? 0 : 1 }]];
      if (sql.includes('RELEASE_LOCK')) return [[{}]];
      if (sql.includes('usage_storage_policy')) return [[{ enabled }]];
      assert.fail(sql);
    },
    async execute(sql, params) {
      calls.push(sql);
      if (sql.startsWith('UPDATE')) {
        const [next, ...ids] = params;
        const previous = ids.pop();
        const rows = events.filter(row => ids.includes(row.id) && row.cost === previous);
        for (const row of rows) row.cost = next;
        return [{ affectedRows: rows.length }];
      }
      if (sql.endsWith('FOR UPDATE')) return [events.filter(row => params.includes(row.id))];
      assert.match(sql, /ORDER BY usage_events.id LIMIT 1000/);
      return [events.filter(row => BigInt(row.id) > BigInt(params[0]) &&
        BigInt(row.id) <= BigInt(params[1])).slice(0, 3)];
    },
    async beginTransaction() { calls.push('begin'); },
    async rollback() { calls.push('rollback'); },
    async commit() { calls.push('commit'); }
  };
}

async function review(connection, args = ['audit']) {
  const groups = [];
  const summary = await audit(connection, target, options(args), group => groups.push(group));
  assert.ok(connection.calls.every(s => s.startsWith('SELECT') && !s.includes('FOR UPDATE')));
  return { groups, summary };
}

test('usage repair requires deliberate write mode and accepts uint64 scan bounds only', () => {
  for (const args of [[], ['apply'], ['rollback'], ['apply', '--confirm', '--after', '1'],
    ['audit', '--after', '2', '--through', '1'], ['audit', '--after', '18446744073709551616'],
    ['audit', '--after', '0 or 1'], ['audit', '--confirm']]) assert.throws(() => options(args));
  assert.equal(options(['rollback', '--confirm']).mode, 'rollback');
  assert.equal(options(['audit', '--after', '18446744073709551614']).after, '18446744073709551614');
});

test('audit groups close equal repetitions across pages without approving the first occurrence', async () => {
  const events = [
    event(1), event(2, { device: 'other' }), event(3), event(4), event(5, { eligible: 0 }),
    event(6), event(7, { cost: '1.0000000000' }), event(8), event(9, { cost: zero }),
    event(10), event(11, { recorded: '2026-01-01 00:20:00.000' }), event(12), event(13)
  ];
  const { groups, summary } = await review(fixture(events), ['audit', '--through', '12']);
  assert.deepEqual(summary, { scanned: 12, candidates: 2, through: '12' });
  assert.deepEqual(groups.map(g => [g.keep, g.ids, g.approved]), [['1', ['3'], false], ['1', ['4'], false]]);
  assert.equal((await review(fixture(events), ['audit', '--after', '12'])).groups.length, 0);
});

test('correction and rollback preserve exact amounts and keep the first event untouched', async () => {
  const events = [event(1), event(2), event(3)];
  const db = fixture(events);
  const { groups } = await review(db);
  await assert.rejects(repair(db, target, 'apply', groups.map(JSON.stringify)), /No approved/);
  const lines = [JSON.stringify({ ...groups[0], approved: true })];
  assert.equal((await repair(db, target, 'apply', lines)).changed, 2);
  assert.deepEqual(events.map(e => e.cost), [cost, zero, zero]);
  assert.equal((await repair(db, target, 'apply', lines)).changed, 0);
  assert.equal((await repair(db, target, 'rollback', lines)).changed, 2);
  assert.deepEqual(events.map(e => e.cost), [cost, cost, cost]);
  assert.equal((await repair(db, target, 'rollback', lines)).changed, 0);
  assert.equal(db.calls.filter(s => s === 'commit').length, 2);
});

test('edited, stale, busy, auto-retained and already compacted plans fail closed', async () => {
  const { groups } = await review(fixture([event(1), event(2)]));
  const approved = { ...groups[0], approved: true };
  for (const [db, scope, group, mode] of [
    [fixture([event(1), event(2)], { locked: true })],
    [fixture([event(1), event(2)], { enabled: 1 })],
    [fixture([event(1), event(2)]), { ...target, db: 'other' }],
    [fixture([event(1), event(2)]), target, { ...approved, costUsdEach: '3.0000000000' }],
    [fixture([event(1), event(2, { cost: '1.0000000000' })])],
    [fixture([event(1), event(2, { eligible: 0 })])],
    [fixture([event(1), event(2, { created: '2026-01-01 00:00:00.001' })])],
    [fixture([event(1)]), target, approved, 'rollback']
  ]) {
    await assert.rejects(repair(db, scope || target, mode || 'apply', [JSON.stringify(group || approved)]));
    assert.ok(!db.calls.some(s => s.startsWith('UPDATE') || s === 'commit'));
    if (db.calls.length > 1) {
      assert.ok(db.calls.includes('rollback'));
      assert.match(db.calls.at(-1), /RELEASE_LOCK/);
    }
  }
});
