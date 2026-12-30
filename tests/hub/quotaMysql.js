'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { migrationFiles, runMigrations, statements } = require('../../migrations/run');
const { createQuotaStore } = require('../../src/hub/quotaReports/repository');
const { manage, submit } = require('../../src/hub/quotaReports/service');
const { parseBatch } = require('../../src/hub/quotaReports/validation');

// On a fresh CI database simulate an interrupted upgrade after the first DDL.
// Reuse the existing disposable MySQL suite's pool and migration lock protocol.
async function migrateQuotaFixtures(pool) {
  const [tables] = await pool.query("SHOW TABLES LIKE 'schema_migrations'");
  if (!tables.length) {
    const scratch = process.env.RUNNER_TEMP || process.env.BUILD_SCRATCH_ROOT || path.join(require('node:os').homedir(), '.build');
    fs.mkdirSync(scratch, { recursive: true });
    const dir = fs.mkdtempSync(path.join(scratch, 'quota-migrations-'));
    try {
      const root = path.resolve(__dirname, '../../migrations');
      const file = '012_hub_quota_reports.sql';
      for (const name of migrationFiles(root).filter(name => name < file)) {
        fs.copyFileSync(path.join(root, name), path.join(dir, name));
      }
      await runMigrations(pool, dir);
      const sql = fs.readFileSync(path.join(root, file), 'utf8');
      await pool.query(statements(sql)[0]);
      await runMigrations(pool);
      await assert.rejects(runMigrations(pool, dir), /Applied migration is missing/);
      fs.writeFileSync(path.join(dir, file), sql + '\n');
      await assert.rejects(runMigrations(pool, dir), /checksum does not match/);
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  }
  await runMigrations(pool);
}

async function exerciseQuotaStore(pool, repository) {
  const store = createQuotaStore(pool, repository.transaction);
  const now = new Date();
  const { source, key } = await manage(store, 'create', null, { sourceName: 'Pool', accountLimit: 3 }, now);
  const id = source.sourceId;
  const keyId = key.split('.')[0];
  const auth = { sourceId: id, keyId, version: 1 };
  const counts = async () => {
    const tables = ['hub_accounts', 'hub_account_credentials', 'hub_account_limits', 'hub_account_audit', 'usage_events', 'devices'];
    return Promise.all(tables.map(async table => (await pool.query('SELECT COUNT(*) AS n FROM ' + table))[0][0].n));
  };
  const before = await counts();
  const sample = (externalId, ms, usedPercent = 42) => ({
    externalId, provider: 'codex', displayName: 'Worker', observedAt: new Date(+now + ms).toISOString(),
    windows: [{ kind: 'session', usedPercent }]
  });
  const send = (...accounts) => submit(store, auth, parseBatch({ schemaVersion: 1, accounts }, +now), now);
  const read = async () => (await store.visible(now)).filter(row => row.source_id === id);
  try {
    assert.equal((await store.lookup(keyId)).key_digest.length, 32);
    const results = await Promise.all([send(sample('Slot', 0)), send(sample('Slot', 0))]);
    assert.deepEqual(results.map(r => r.results[0].outcome).sort(), ['created', 'unchanged']);
    await Promise.all([send(sample('Slot', 2, 0)), send(sample('Slot', 1))]);
    assert.equal((await read())[0].windows_json[0].usedPercent, 0);
    await assert.rejects(send(sample('slot', 0), sample('Slot', 2)), { code: 'observation_conflict' });
    assert.equal((await read()).length, 1);
    await send(sample('slot', 0), { ...sample('Slot', 3), status: 'unavailable', windows: [] });
    const retained = (await read()).find(r => r.status === 'unavailable');
    assert.equal(+retained.observed_at, +now + 2);
    assert.equal(+retained.expires_at, +now + 2 + 86400000);
    assert.equal(retained.windows_json[0].usedPercent, 0);
    const member = (await read()).find(r => r.status === 'ok');
    await store.updatePreferences(member.report_id, () => ({ alias: 'Local label' }));
    assert.equal((await store.directory(member.report_id))[0].preferences.alias, 'Local label');
    await pool.execute('DELETE FROM hub_quota_reports WHERE report_id = ?', [member.report_id]);
    await send(sample('slot', 4));
    assert.equal((await read()).find(r => r.report_id === member.report_id).preferences.alias, 'Local label');
    const external = {
      externalId: 'slot', provider: 'codex', modelChecks: [{ requestedModel: 'sample',
        status: 'match', checkedAt: now.toISOString(), expiresAt: new Date(+now + 60000).toISOString() }]
    };
    const sendEvidence = item => submit(store, auth, parseBatch({ schemaVersion: 2, accounts: [item] }, +now, 2), now, 2);
    assert.equal((await sendEvidence(external)).summary.updated, 1);
    assert.equal((await sendEvidence(external)).summary.unchanged, 1);
    assert.equal((await store.directory(member.report_id))[0].observations.history.length, 1);
    const listing = (await store.directory()).find(r => r.report_id === member.report_id);
    assert.equal(listing.observations.latest[0].status, 'match');
    assert.equal(listing.observations.history, undefined);
    await pool.execute('DELETE FROM hub_quota_reports WHERE report_id = ?', [member.report_id]);
    assert.equal((await store.directory(null, now)).find(r => r.report_id === member.report_id).observations.latest.length, 1);
    assert.equal(Number((await store.list(now)).find(s => s.source_id === id).account_count), 2);
    await send(sample('slot', 5));
    const race = await Promise.allSettled([send(sample('next', 1)), send(sample('last', 2))]);
    assert.equal(race.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(race.find(r => r.status === 'rejected').reason.code, 'source_capacity_exceeded');
    assert.equal(Number((await store.list(now)).find(s => s.source_id === id).account_count), 3);
    await assert.rejects(sendEvidence({ ...external, externalId: 'fourth' }), { code: 'source_capacity_exceeded' });
    await manage(store, 'patch', id, { expireAfterSeconds: 3600 }, now);
    assert.equal((await createQuotaStore(pool, repository.transaction).visible(now)).filter(r => r.source_id === id).length, 3);
    await manage(store, 'revoke-key', id, null, now);
    await assert.rejects(send(sample('Slot', 4)), { code: 'invalid_reporting_key' });
    assert.equal((await read()).length, 0);
    assert.deepEqual(await counts(), before);
  } finally {
    await manage(store, 'delete', id, null, now);
  }
  const [rows] = await pool.execute('SELECT report_id FROM hub_quota_reports WHERE source_id = ?', [id]);
  assert.equal(rows.length, 0);
}

module.exports = { migrateQuotaFixtures, exerciseQuotaStore };
