'use strict';

const assert = require('node:assert/strict');
const { audit, repair } = require('../../scripts/usage-repair');

// The CLI owns its transactions, so isolate its tables on this one connection.
async function exerciseUsageRepair(pool) {
  const db = await pool.getConnection();
  const temporary = sql => sql.replaceAll('usage_events', 'fixture_events')
    .replaceAll('usage_storage_policy', 'fixture_policy');
  const connection = {
    query: sql => db.query(temporary(sql)),
    execute: (sql, args) => db.execute(temporary(sql), args),
    beginTransaction: () => db.beginTransaction(),
    commit: () => db.commit(),
    rollback: () => db.rollback()
  };
  try {
    await db.query('CREATE TEMPORARY TABLE fixture_events LIKE usage_events');
    await db.query('CREATE TEMPORARY TABLE fixture_policy LIKE usage_storage_policy');
    await db.query('INSERT INTO fixture_policy (id) VALUES (1)');
    const [[target]] = await db.query('SELECT @@server_uuid AS serverId, DATABASE() AS db');
    const amount = '91112223334445.1234567890';
    const firstId = 9007199254740993n;
    for (let i = 0; i < 6; i++) {
      await db.execute(`INSERT INTO fixture_events
        (id, device_id, client, session_id, model, pricing_source, recorded_at, cost_usd, credits, input_tokens)
        VALUES (CAST(? AS UNSIGNED), 'dev', 'tool', 'snapshot:tool:m', 'm', 'payload_fallback',
          ?, CAST(? AS DECIMAL(24,10)), ?, ?)`,
      [String(firstId + BigInt(i)), '2026-01-01 12:34:0' + i, amount, i === 3 ? 1 : 0, i === 4 ? 1 : 0]);
    }
    const groups = [];
    const result = await audit(connection, target, { after: '0' }, group => groups.push(group));
    assert.equal(result.scanned, 6);
    assert.equal(result.candidates, 2);
    assert.equal(groups[0].costUsdEach, amount);
    assert.equal(groups[0].keep, String(firstId));
    const approved = [JSON.stringify({ ...groups[0], approved: true })];
    const costs = async () => (await db.query('SELECT CAST(cost_usd AS CHAR) AS cost FROM fixture_events ORDER BY id'))[0]
      .map(row => row.cost);
    assert.equal((await repair(connection, target, 'apply', approved)).changed, 2);
    assert.deepEqual(await costs(), [amount, '0.0000000000', '0.0000000000', amount, amount, amount]);
    assert.equal((await repair(connection, target, 'rollback', approved)).changed, 2);
    assert.deepEqual(await costs(), Array(6).fill(amount));
    await db.query('DELETE FROM fixture_events ORDER BY id LIMIT 1');
    await assert.rejects(repair(connection, target, 'apply', approved), /missing/);
  } finally {
    try {
      await db.query('DROP TEMPORARY TABLE IF EXISTS fixture_events, fixture_policy');
    } finally {
      db.release();
    }
  }
}

module.exports = { exerciseUsageRepair };
