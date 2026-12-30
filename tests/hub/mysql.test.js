'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { createHub } = require('../../src/hub/server');
const { randomUUID } = require('node:crypto');
const { createMysqlFingerprintStore } = require('../../src/hub/fingerprints/repository');
const { handle: handleFingerprint } = require('../../src/hub/fingerprints/routes');
const { insights } = require('../../src/hub/fingerprints/insights');
const { ORDER, TASKS, TASK_MANIFEST_VERSION } = require('../../src/hub/fingerprints/providers');
const { EVALUATOR_VERSION } = require('../../src/hub/fingerprints/evaluation');
const { createMySqlPool, createRepository } = require('../../src/hub/repository');
const { runMigrations } = require('../../migrations/run');
const { createSessionUploadTracker, createSyncHistoryTracker, postSyncPayload } = require('../../src/shared/syncPayload');
const { makeFixture, nextPayload } = require('../../scripts/benchmark-hub-resources');
const { migrateQuotaFixtures, exerciseQuotaStore } = require('./quotaMysql');
const { loadDotEnv } = require('../../src/shared/config');

loadDotEnv();

const enabled = process.env.MYSQL_TEST_ENABLED === '1' && Boolean(process.env.MYSQL_TEST_PASSWORD);

function createTestPool() {
  return createMySqlPool({
    host: process.env.MYSQL_TEST_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_TEST_PORT || 17322),
    user: process.env.MYSQL_TEST_USER || 'token_monitor_test',
    password: process.env.MYSQL_TEST_PASSWORD,
    database: process.env.MYSQL_TEST_DATABASE || 'token_monitor_test'
  });
}

function payload(totalTokens, updatedAt = '2026-07-18T00:00:00.000Z') {
  return {
    deviceId: 'mysql-device', updatedAt,
    allTime: {
      totalTokens, clients: { codex: totalTokens }, models: { 'gpt-5': totalTokens },
      clientModels: { codex: { 'gpt-5': totalTokens } },
      sessions: {
        'codex:session-1': {
          client: 'codex', sessionId: 'session-1', totalTokens, inputTokens: totalTokens,
          models: { 'gpt-5': totalTokens }, lastUsedAt: updatedAt, startedAt: updatedAt
        }
      }
    },
    today: { totalTokens }, month: { totalTokens }
  };
}

test('MySQL fingerprint reports use ordered samples and preserve reservation and lease limits', {
  skip: !enabled && 'set MYSQL_TEST_PASSWORD and start docker-compose.test.yml'
}, async () => {
  const pool = createTestPool();
  const repository = createRepository(pool);
  try {
    await migrateQuotaFixtures(pool);
    await exerciseQuotaStore(pool, repository);
    await require('../scripts/usageRepairMysql').exerciseUsageRepair(pool);
    // Exercise both the reservation column and the lease query on real MySQL.
    // Roll the fixtures back without starting a worker or contacting a provider.
    const fingerprints = createMysqlFingerprintStore({ pool, transaction: repository.transaction });
    const originalControl = await fingerprints.readControl();
    const rollback = new Error('rollback fingerprint fixtures');
    await assert.rejects(fingerprints.write(async tx => {
      const originKey = randomUUID();
      const activeRunId = randomUUID();
      const queuedRunId = randomUUID();
      const queuedProfileId = randomUUID();
      const referenceId = randomUUID();
      const sourceId = randomUUID();
      const snapshot = {
        protocol: 'openai_chat', expectedModel: 'atlas-3', planned: ORDER.length,
        recipe: { id: 'comparison_v1', preset: 'standard', outputCap: 128 },
        taskManifestVersion: TASK_MANIFEST_VERSION, evaluatorVersion: EVALUATOR_VERSION
      };
      for (const first of [true, false]) {
        const profileId = first ? sourceId : queuedProfileId;
        const runId = first ? activeRunId : queuedRunId;
        await tx.insertProfile({
          ...snapshot, id: profileId, name: 'Test route', baseUrl: 'https://gateway.example/v1',
          configRevision: 1, bindingRev: 1, referenceId: first ? referenceId : null
        }, {}, null);
        await tx.insertRun({
          id: runId, profileId, activeProfileId: profileId, source: 'manual',
          configRevision: 1, evidenceRevision: 1, bindingRevision: 1,
          snapshot, planned: ORDER.length, queuedAt: tx.now
        });
        await tx.insertReservation({
          runId, originKey, routeKey: randomUUID(), reservedAt: tx.now,
          requestCount: ORDER.length, outputCeiling: 128 * ORDER.length, manual: true
        });
        const ledger = await tx.listReservationsSince(tx.now - 1000);
        assert.equal(ledger.find(row => row.runId === runId)?.manual, true);
        assert.equal(await tx.claimRun(runId, randomUUID(), 90_000), first);
      }
      // Read uncommitted observations through this same connection, then
      // roll them back along with the lease fixtures.
      await tx.insertReference({
        id: referenceId, profileId: sourceId, evidenceRevision: 1, sourceRunIds: [randomUUID(), randomUUID()],
        recipeVersion: snapshot.recipe.id, evaluatorVersion: EVALUATOR_VERSION,
        features: { taskManifestVersion: TASK_MANIFEST_VERSION, choices: ['A', 'B', 'A', 'B', 'A', null], inputTotal: 24 }
      });
      for (const ordinal of [...ORDER.keys()].reverse()) {
        await tx.insertDispatchMarker({ runId: activeRunId, ordinal, taskId: TASKS[ORDER[ordinal]].id });
        await tx.updateSampleObservation(activeRunId, ordinal, {
          model: 'atlas-3', choice: 'C', input: ordinal + 1, elapsedMs: 42
        }, 'completed');
        await tx.incrementSent(activeRunId);
      }
      await tx.finishRun(activeRunId, { state: 'completed', valid: ORDER.length, outcome: 'ok', identity: 'expected', behavior: 'no_reference' });
      const reads = [];
      let lastRows;
      const local = createMysqlFingerprintStore({
        pool: {
          async execute(sql, args) {
            assert.match(sql, /^SELECT /i);
            assert.doesNotMatch(sql, /hub_fp_bindings|FOR UPDATE/i);
            reads.push(sql);
            lastRows = await tx.query(sql, args);
            return [lastRows];
          }
        },
        transaction: repository.transaction
      });
      const empty = await local.readStatus();
      assert.equal(empty.openCount, 0);
      assert.equal(empty.acknowledgedCount, 0);
      assert.equal(empty.highestSeverity, null);
      assert.deepEqual(empty.recentIncidentIds, []);
      assert.equal(empty.activeRunCount, 1);
      assert.equal(reads.length, 1);
      // Give every incident the same time. A high-severity acknowledged
      // incident outside the most recent ten must still affect the totals.
      const incidentIds = Array.from({ length: 13 }, () => randomUUID()).sort();
      for (const [index, id] of incidentIds.entries()) {
        await tx.insertIncident({
          id, profileId: sourceId, evidenceRevision: 1, activeKey: id, family: 'identity',
          severity: index === 0 ? 'high' : 'warning'
        });
      }
      await tx.ackIncident(incidentIds[0]);
      await tx.resolveIncident(incidentIds.at(-1), 'reviewed');
      reads.length = 0;
      const inbox = await local.readStatus();
      assert.equal(inbox.openCount, 11);
      assert.equal(inbox.unacknowledgedCount, 11);
      assert.equal(inbox.acknowledgedCount, 1);
      assert.equal(inbox.highestSeverity, 'high');
      assert.deepEqual(inbox.recentIncidentIds, incidentIds.slice(2, 12).reverse());
      assert.equal(reads.length, 1);
      reads.length = 0;
      const since = String(inbox.feedRev);
      const live = await handleFingerprint(local, {}, 'GET', 'status', new URLSearchParams({ since, compact: 1 }));
      assert.equal(live.unchanged, true);
      assert.equal(live.revision, since);
      assert.equal(reads.length, 1);
      assert.doesNotMatch(reads[0], /hub_fp_(incidents|runs|profiles|samples)/i);
      reads.length = 0;
      const listProfiles = params => handleFingerprint(local, {}, 'GET', 'profiles', new URLSearchParams(params));
      const profiles = await listProfiles({ limit: 100 });
      assert.equal(profiles.items.find(p => p.id === sourceId).activeRunId, null);
      assert.equal(profiles.items.find(p => p.id === queuedProfileId).activeRunId, queuedRunId);
      assert.equal(reads.length, 2, 'one control read and one page read regardless of profile count');
      // The fixtures share a creation timestamp. Page boundaries must also use the profile id.
      const first = await listProfiles({ limit: 1 });
      assert.ok(first.nextCursor);
      const second = await listProfiles({ limit: 1, cursor: first.nextCursor });
      assert.deepEqual([...first.items, ...second.items], profiles.items.slice(0, 2));
      assert.equal(reads.length, 6);
      reads.length = 0;
      const progress = await handleFingerprint(local, {}, 'GET', 'progress', new URLSearchParams());
      assert.equal(progress.revision, profiles.revision);
      assert.deepEqual(progress.items.find(row => row.id === queuedRunId),
        { id: queuedRunId, state: 'queued', sent: 0, valid: 0 });
      assert.equal(progress.items.some(row => row.id === activeRunId), false);
      assert.equal(reads.length, 1, 'progress uses one query for the entire active set');
      assert.doesNotMatch(reads[0], /SELECT \*|snapshot|summary|hub_fp_samples/i);
      const same = await local.readRunProgress(progress.revision);
      assert.equal(String(same.feedRev), progress.revision);
      assert.deepEqual(same.items, [], 'unchanged progress does not transfer active rows from MySQL');
      const changed = await local.readRunProgress(String(Number(progress.revision) + 1));
      assert.ok(changed.items.some(row => row.id === queuedRunId));
      reads.length = 0;
      const detailSince = new URLSearchParams({ since: progress.revision });
      const queued = await handleFingerprint(local, {}, 'GET', 'runs/' + queuedRunId, detailSince);
      assert.deepEqual(queued, { revision: progress.revision, unchanged: true });
      assert.equal(reads.length, 1);
      assert.doesNotMatch(reads[0], /SELECT \*|snapshot|summary|hub_fp_samples/i);
      const completed = await handleFingerprint(local, {}, 'GET', 'runs/' + activeRunId, detailSince);
      assert.equal(completed.samples.length, ORDER.length);
      async function readObservedRun() {
        const before = reads.length;
        const batch = await local.listInsightRuns(tx.now - 1000, tx.now);
        assert.equal(reads.length - before, 1);
        assert.equal(lastRows.filter(row => row.run_id === activeRunId && row.snapshot != null).length, 1,
          'only one copy of the run snapshot crosses the database connection');
        const run = batch.find(row => row.id === activeRunId);
        assert.deepEqual(run.snapshot, snapshot);
        return run;
      }
      const observed = await readObservedRun();
      assert.equal(observed.state, 'completed');
      assert.ok(observed.samples.every(sample => sample.runId === activeRunId));
      assert.deepEqual(observed.samples.map(item => item.observation.input), [1, 2, 3, 4, 5, 6, 7, 8]);
      reads.length = 0;
      const overview = await insights(local);
      assert.equal(overview.reference, null);
      assert.equal(overview.items.find(row => row.profileId === sourceId).runs, 1);
      assert.equal(reads.length, 3, 'clock, active profiles and one ordered batch read');
      reads.length = 0;
      const report = await insights(local, referenceId);
      assert.equal(reads.length, 4, 'choosing a reference adds only its lookup');
      const source = report.items.find(row => row.profileId === sourceId);
      assert.equal(report.reference.review, 'drift_candidate');
      assert.equal(source.inputDelta, 0.5);
      assert.equal(source.comparable, 5);
      assert.deepEqual(source.recent[0].changedTasks, [1, 2, 3, 4, 5]);
      assert.equal(source.medianMs, 42);
      assert.equal(source.timedRequests, 8);
      assert.equal(source.inputMedian, 36);
      assert.deepEqual(await local.listInsightRuns(tx.now + 1, tx.now + 2), []);
      // Retention may have removed ordinal zero or the entire batch. Neither
      // case should lose the run or turn partial evidence into a comparison.
      for (const cutoff of [2, ORDER.length]) {
        await tx.query('DELETE FROM hub_fp_samples WHERE run_id=? AND ordinal<?', [activeRunId, cutoff]);
        const retained = await readObservedRun();
        assert.deepEqual(retained.samples, observed.samples.slice(cutoff));
        const partial = (await insights(local, referenceId)).items.find(item => item.profileId === sourceId);
        assert.equal(partial.runs, 1);
        assert.equal(partial.recent[0].exclusion, 'unavailable');
        assert.equal(partial.recent[0].changed, null);
      }
      // Observe the same uncommitted fixtures without letting the worker
      // dispatch them. Both the heartbeat and schedule changes roll back.
      const heartbeat = createMysqlFingerprintStore({
        pool: { execute: async (sql, args) => [await tx.query(sql, args)] },
        transaction: repository.transaction
      });
      assert.equal((await heartbeat.touchWorker()).idle, false, 'queued job');
      await tx.cancelRun(queuedRunId);
      assert.equal((await heartbeat.touchWorker()).idle, true, 'terminal jobs only');
      await tx.query('UPDATE hub_fp_profiles SET due_at=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 HOUR) WHERE id=?', [sourceId]);
      assert.equal((await heartbeat.touchWorker()).idle, true, 'future schedule');
      await tx.query('UPDATE hub_fp_profiles SET due_at=UTC_TIMESTAMP(3) WHERE id=?', [sourceId]);
      const due = await heartbeat.touchWorker();
      assert.equal(due.idle, false, 'a due schedule wakes an empty queue');
      assert.ok((await heartbeat.listDueProfileIds(due.now)).includes(sourceId));
      const control = await heartbeat.readControl();
      assert.ok(Number.isFinite(control.lastTickAt) && control.lastTickAt <= due.now);
      assert.equal(String(control.feedRev), profiles.revision);
      throw rollback;
    }), error => error === rollback);
    const restored = await fingerprints.readControl();
    assert.equal(restored.feedRev, originalControl.feedRev);
    assert.equal(restored.lastTickAt, originalControl.lastTickAt);
  } finally {
    await pool.end();
  }
});

test('MySQL account batches preserve credential scope, scheduled starts and case-sensitive model summaries', {
  skip: !enabled && 'set MYSQL_TEST_PASSWORD and start docker-compose.test.yml'
}, async () => {
  const pool = createTestPool();
  const repository = createRepository(pool);
  try {
    await runMigrations(pool);
    const rollback = new Error('rollback account schedules');
    await assert.rejects(repository.transaction(async tx => {
      const schedule = { enabled: true, mode: 'interval', intervalMinutes: 30, timeZone: 'UTC' };
      const config = { schedule, models: [{ requestedModel: 'atlas' }], protocol: 'openai_chat' };
      const ids = new Set();
      async function add(name, overrides = {}) {
        const id = randomUUID();
        ids.add(id);
        await repository.createHubAccount({
          id, name, provider: 'thirdparty', enabled: true, fingerprintProbeEnabled: true,
          fingerprintConfig: config, ...overrides
        }, { fixture: id }, null, tx);
        return id;
      }
      const id = await add('active');
      const first = await add('first');
      const batch = await repository.listHubAccountCredentials([first, id], tx);
      assert.deepEqual(batch, new Map([[id, { fixture: id }], [first, { fixture: first }]]));
      assert.deepEqual(await repository.listHubAccountCredentials([], tx), new Map());
      await add('disabled', { enabled: false });
      await add('no probes', { fingerprintProbeEnabled: false });
      await add('no models', { fingerprintConfig: { ...config, models: [] } });
      await add('no schedule', { fingerprintConfig: { ...config, schedule: { enabled: false } } });
      const createdAt = '2026-12-29T01:00:10.123Z';
      for (const [suffix, triggerSource, startedAt] of [
        ['a', 'scheduled', createdAt], ['b', 'scheduled', '2026-12-29T01:00:09.123Z'], ['c', 'manual', createdAt]
      ]) {
        await repository.createAccountFingerprintRun({
          accountId: id, runId: id + suffix, state: 'running', requestedModel: 'atlas', expectedModel: 'atlas',
          triggerSource, startedAt, createdAt
        }, tx);
      }
      const rows = await repository.listAccountFingerprintSchedules(tx);
      assert.deepEqual(rows.filter(row => ids.has(row.id)), [
        { id, schedule, lastScheduledAt: '2026-12-29T01:00:09.123Z' },
        { id: first, schedule, lastScheduledAt: null }
      ]);
      await repository.createAccountFingerprintRun({
        accountId: id, runId: id + 'd', state: 'running', requestedModel: 'Atlas', expectedModel: 'Atlas',
        triggerSource: 'manual', startedAt: createdAt, createdAt
      }, tx);
      const summaries = await repository.accountFingerprintSummaries([id, first], tx);
      assert.deepEqual(summaries.get(id).models.map(run => run.runId), [id + 'd', id + 'c']);
      assert.deepEqual(summaries.get(first), { models: [], openAlertsCount: 0 });
      throw rollback;
    }), error => error === rollback);
  } finally {
    await pool.end();
  }
});

test('MySQL ingest snapshots prices and preserves baseline identity across delete and re-ingest', { skip: !enabled && 'set MYSQL_TEST_PASSWORD and start docker-compose.test.yml' }, async () => {
  const pool = createTestPool();
  const repository = createRepository(pool);
  const hub = createHub({ repository, logger: { error() {} } });
  try {
    await runMigrations(pool);
    await pool.query('DELETE FROM usage_events');
    await pool.query('DELETE FROM sessions');
    await pool.query('DELETE FROM device_ingest_state');
    await pool.query('DELETE FROM device_ingest_baseline');
    await pool.query('DELETE FROM devices');
    await pool.query('DELETE FROM model_pricing');

    await hub.setPricing('gpt-5', {
      inputPricePerMillion: 1,
      outputPricePerMillion: 0,
      cacheReadPricePerMillion: 0,
      cacheWritePricePerMillion: 0
    });
    await hub.ingest(payload(1_000_000));
    await hub.setPricing('gpt-5', {
      inputPricePerMillion: 2,
      outputPricePerMillion: 0,
      cacheReadPricePerMillion: 0,
      cacheWritePricePerMillion: 0
    });
    await hub.ingest(payload(2_000_000, '2026-07-18T00:01:00.000Z'));

    const [events] = await pool.query('SELECT price_input_per_million, cost_usd FROM usage_events ORDER BY id');
    assert.deepEqual(events.map((row) => Number(row.price_input_per_million)), [1, 2]);
    assert.deepEqual(events.map((row) => Number(row.cost_usd)), [1, 2]);
    await hub.deleteDevice('mysql-device');
    assert.equal(await repository.getActiveDeviceRecord('mysql-device'), null);
    assert.ok(await repository.getDeviceRecord('mysql-device'), 'hidden snapshots remain ingest baselines');
    const [remaining] = await pool.query('SELECT device_id FROM usage_events ORDER BY id');
    assert.equal(remaining.length, 2);
    assert.ok(remaining.every((row) => row.device_id === 'mysql-device'));
    assert.equal((await hub.getStats()).devices.length, 0);

    await hub.ingest(payload(2_000_000, '2026-07-18T00:02:00.000Z'));
    const [afterReingest] = await pool.query('SELECT device_id FROM usage_events ORDER BY id');
    assert.equal(afterReingest.length, 2, 're-ingesting the same cumulative snapshot must not duplicate the ledger');
    assert.equal((await hub.getStats()).devices.length, 1);
    assert.equal((await repository.getActiveDeviceRecord('mysql-device')).deviceId, 'mysql-device');

    const previous = await repository.getDeviceRecord('mysql-device');
    const history = { version: 1, days: { '2026-07-18': { totalTokens: 2_000_000 } } };
    const withHistory = { ...previous, history };
    await repository.transaction((connection) => repository.saveDevice(withHistory, connection, { previousRecord: previous }));
    const timestampOnly = { ...withHistory, receivedAt: '2026-07-18T00:03:00.000Z', updatedAt: '2026-07-18T00:03:00.000Z' };
    const timestampWrites = [];
    await repository.transaction((connection) => repository.saveDevice(timestampOnly, {
      async execute(sql, values) {
        timestampWrites.push({ sql, values });
        return connection.execute(sql, values);
      }
    }, { previousRecord: withHistory, previousBaseline: withHistory }));
    assert.doesNotMatch(timestampWrites[0].sql, /\bhistory\b/);
    assert.match(timestampWrites[1].sql, /JSON_SET/);
    assert.match(timestampWrites[2].sql, /^UPDATE device_ingest_baseline SET snapshot_json = JSON_SET/);
    const storedTimestampOnly = await repository.getDeviceRecord('mysql-device');
    assert.equal(storedTimestampOnly.updatedAt, timestampOnly.updatedAt);
    assert.equal(storedTimestampOnly.receivedAt, timestampOnly.receivedAt);
    assert.deepEqual(storedTimestampOnly.history, history);
    assert.deepEqual((await repository.getIngestBaseline('mysql-device')).snapshot.history, history);
    const [deviceHistory] = await pool.query('SELECT history FROM devices WHERE device_id = ?', ['mysql-device']);
    const metadataHistory = typeof deviceHistory[0].history === 'string'
      ? JSON.parse(deviceHistory[0].history) : deviceHistory[0].history;
    assert.deepEqual(metadataHistory, history);
    const unchangedWrites = [];
    await repository.transaction(async (connection) => {
      const previousBaseline = (await repository.getIngestBaseline('mysql-device', connection)).snapshot;
      await repository.saveDevice(timestampOnly, {
        async execute(sql, values) {
          unchangedWrites.push(sql);
          return connection.execute(sql, values);
        }
      }, { previousRecord: storedTimestampOnly, previousBaseline });
    });
    assert.equal(unchangedWrites.length, 1, 'exactly unchanged persisted display/raw snapshots only update device metadata');

    // Exercise the real MySQL multi-row bindings, JSON comparison and tuple
    // removal path as well as the deterministic executor tests.
    const summaries = Array.from({ length: 501 }, (_, index) => ({
      client: 'codex', sessionId: `batch-${index}`, totalTokens: index + 1,
      inputTokens: index + 1, outputTokens: 0, cacheReadTokens: 0,
      cacheWriteTokens: 0, reasoningTokens: 0, messageCount: 1, costUsd: 0.1234567890123,
      startedAt: '2026-07-18T00:00:00.000Z', lastUsedAt: '2026-07-18T00:00:00.000Z',
      models: { 'gpt-5': index + 1 }
    }));
    await repository.transaction((connection) => repository.replaceSessions('mysql-device', summaries, connection));
    const repeatedWrites = [];
    await repository.transaction((connection) => repository.replaceSessions('mysql-device', summaries, {
      async execute(sql, values) {
        repeatedWrites.push(sql);
        return connection.execute(sql, values);
      }
    }));
    assert.equal(repeatedWrites.length, 1, 'unchanged SQL-normalized rows must not be rewritten');
    await repository.transaction((connection) => repository.replaceSessions('mysql-device', summaries.slice(0, 1), connection));
    const [sessionRows] = await pool.query('SELECT session_id, total_tokens, cost_usd FROM sessions WHERE device_id = ?', ['mysql-device']);
    assert.equal(sessionRows.length, 1);
    assert.equal(sessionRows[0].session_id, 'batch-0');
    assert.equal(Number(sessionRows[0].total_tokens), 1);
    assert.equal(Number(sessionRows[0].cost_usd), 0.123456789);

    const batchEvents = Array.from({ length: 501 }, (_, index) => ({
      client: 'codex', sessionId: `batch-${index}`, model: 'gpt-5', provider: null,
      projectId: null, projectLabel: null, recordedAt: '2040-01-01T00:00:00.000Z',
      inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4,
      reasoningTokens: 5, messageCount: 1, priceInputPerMillion: 0.12345678,
      priceOutputPerMillion: 0.23456789, priceCacheReadPerMillion: 0.34567891,
      priceCacheWritePerMillion: 0.45678912, pricingSource: 'manual',
      pricingSnapshotAt: '2040-01-01T00:00:00.000Z', costUsd: 0.0123456789, credits: 0.25
    }));
    await repository.transaction((connection) => repository.insertUsageEvents('mysql-device', batchEvents, connection));
    const range = await repository.aggregateUsageRange({ from: '2040-01-01T00:00:00.000Z', to: '2040-01-02T00:00:00.000Z' });
    assert.equal(range.eventCount, 501);
    assert.equal(range.totalTokens, 5010, 'reasoning tokens are not an extra token component');
    assert.equal(range.clientCredits.codex, 125.25);
    assert.equal(range.costUsd, Number((501 * 0.0123456789).toFixed(10)));
  } finally {
    await pool.end();
  }
});

test('MySQL scoped manual pricing follows scope precedence, suggestions and delete', { skip: !enabled && 'set MYSQL_TEST_PASSWORD and start docker-compose.test.yml' }, async () => {
  const pool = createTestPool();
  const repository = createRepository(pool);
  const hub = createHub({ repository, logger: { error() {} } });
  const deviceId = 'mysql-scoped-device';
  const prices = (input) => ({
    inputPricePerMillion: input,
    outputPricePerMillion: 0,
    cacheReadPricePerMillion: 0,
    cacheWritePricePerMillion: 0
  });
  try {
    await runMigrations(pool);
    await pool.query('DELETE FROM usage_events');
    await pool.query('DELETE FROM sessions');
    await pool.query('DELETE FROM device_ingest_state');
    await pool.query('DELETE FROM device_ingest_baseline');
    await pool.query('DELETE FROM devices');
    await pool.query('DELETE FROM model_pricing');

    await repository.upsertPricing(
      { model: 'gpt-5', deviceId, client: 'codex', provider: 'openai' },
      prices(4),
      'manual'
    );
    await repository.upsertPricing(
      { model: 'gpt-5', deviceId, client: 'codex', provider: '' },
      prices(2),
      'manual'
    );
    await repository.upsertPricing({ model: 'gpt-5' }, prices(9), 'tokscale_upstream');

    const updatedAt = '2026-07-19T00:00:00.000Z';
    await hub.ingest({
      deviceId,
      hostname: 'mysql-scoped',
      platform: 'linux',
      updatedAt,
      allTime: {
        totalTokens: 1_000_000,
        costUsd: 0.75,
        clients: { codex: 1_000_000 },
        models: { 'gpt-5': 1_000_000 },
        clientModels: { codex: { 'gpt-5': 1_000_000 } },
        sessions: {
          'codex:s1': {
            client: 'codex',
            sessionId: 's1',
            totalTokens: 1_000_000,
            inputTokens: 1_000_000,
            models: { 'gpt-5': 1_000_000 },
            providers: { openai: 1_000_000 },
            lastUsedAt: updatedAt,
            startedAt: updatedAt
          }
        }
      },
      today: { totalTokens: 1_000_000 },
      month: { totalTokens: 1_000_000 },
      history: {
        daily: [{
          date: '2026-07-19',
          facts: [{
            client: 'claude', model: 'claude-x', provider: 'anthropic',
            tokens: 1000, cost: 0.01, messages: 1, provenance: 'exact'
          }]
        }]
      }
    });

    const [events] = await pool.query(
      'SELECT price_input_per_million, pricing_source, cost_usd FROM usage_events WHERE device_id = ? ORDER BY id DESC LIMIT 1',
      [deviceId]
    );
    assert.equal(Number(events[0].price_input_per_million), 4, 'tier 1 device/client/provider rule wins');
    assert.equal(events[0].pricing_source, 'manual');
    assert.equal(Number(events[0].cost_usd), 4);

    const listed = await repository.listPricing();
    assert.equal(listed.length, 2, 'GET feedback lists manual rules only');
    assert.ok(listed.every((row) => row.source === 'manual'));
    assert.ok(listed.some((row) => row.deviceId === deviceId && row.client === 'codex' && row.provider === 'openai'));
    assert.ok(listed.some((row) => row.deviceId === deviceId && row.client === 'codex' && row.provider === ''));
    const [upstream] = await pool.query(
      "SELECT source FROM model_pricing WHERE model = 'gpt-5' AND device_id = '' AND client = '' AND provider = ''"
    );
    assert.equal(upstream.length, 1, 'the legacy upstream row is preserved but hidden');
    assert.equal(upstream[0].source, 'tokscale_upstream');

    const suggestions = await repository.listPricingSuggestions();
    assert.ok(suggestions.some((row) => row.deviceId === deviceId && row.client === 'codex'
      && row.provider === 'openai' && row.model === 'gpt-5'));
    assert.ok(suggestions.some((row) => row.deviceId === deviceId && row.client === 'claude'
      && row.provider === 'anthropic' && row.model === 'claude-x'), 'usage_daily_facts tuples are suggested');

    assert.equal(await repository.deletePricing({
      model: 'gpt-5', deviceId, client: 'codex', provider: 'openai'
    }), true);
    assert.equal(await repository.deletePricing({
      model: 'gpt-5', deviceId, client: 'codex', provider: 'openai'
    }), false);
    const afterDelete = await repository.listPricing();
    assert.equal(afterDelete.length, 1);
    assert.equal(afterDelete[0].provider, '');
  } finally {
    await pool.end();
  }
});

test('MySQL transfer preserves independent raw baselines, display sessions and ledger across both devices resuming', { skip: !enabled && 'set MYSQL_TEST_PASSWORD and start docker-compose.test.yml' }, async () => {
  const pool = createTestPool();
  const repository = createRepository(pool);
  const hub = createHub({ port: 0, host: '127.0.0.1', secret: '', repository, logger: { error() {}, warn() {} } });
  const a = 'mysql-transfer-a';
  const b = 'mysql-transfer-b';
  const upload = (deviceId, tokens, minute) => hub.ingest({
    ...payload(tokens, new Date(Date.UTC(2026, 6, 18, 0, minute)).toISOString()), deviceId
  });
  const assertState = async (total, devices) => {
    const stats = await hub.getStats();
    assert.equal(stats.periods.allTime.totalTokens, total);
    assert.deepEqual(Object.fromEntries(stats.devices.map((device) => [device.deviceId, device.periods.allTime.totalTokens])), devices);
    const [ledger] = await pool.query(`SELECT SUM(input_tokens + output_tokens + cache_read_tokens + cache_write_tokens) AS tokens
      FROM usage_events`);
    assert.equal(Number(ledger[0].tokens), total, 'display total and immutable ledger must conserve the same usage');
    const [sessions] = await pool.query('SELECT device_id, session_id, total_tokens FROM sessions ORDER BY device_id');
    assert.equal(sessions.length, Object.keys(devices).length, 'one shared session row per visible device');
    assert.deepEqual(Object.fromEntries(sessions.map((row) => [row.device_id, Number(row.total_tokens)])), devices,
      'the shared client/session identity follows display ownership, never raw cumulative totals');
    assert.ok(sessions.every((row) => row.session_id === 'session-1'));
  };
  try {
    await runMigrations(pool);
    await pool.query('DELETE FROM usage_events');
    await pool.query('DELETE FROM sessions');
    await pool.query('DELETE FROM device_ingest_state');
    await pool.query('DELETE FROM device_ingest_baseline');
    await pool.query('DELETE FROM devices');
    await hub.start();
    await upload(a, 100, 0);
    await upload(b, 40, 1);
    await assertState(140, { [a]: 100, [b]: 40 });
    const { port } = hub.server.address();
    const transfer = await fetch(`http://127.0.0.1:${port}/api/devices/${encodeURIComponent(a)}/transfer`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetDeviceId: b }), signal: AbortSignal.timeout(5000)
    });
    assert.equal(transfer.status, 200, await transfer.text());
    assert.equal(await repository.getActiveDeviceRecord(a), null);
    await assertState(140, { [b]: 140 });

    await upload(b, 50, 2);
    await assertState(150, { [b]: 150 });
    await upload(b, 60, 3);
    await assertState(160, { [b]: 160 });
    await upload(a, 120, 4);
    await assertState(180, { [a]: 20, [b]: 160 });
    await upload(a, 130, 5);
    await assertState(190, { [a]: 30, [b]: 160 });
    for (const [deviceId, rawTokens] of [[a, 130], [b, 60]]) {
      const baseline = await repository.getIngestBaseline(deviceId);
      assert.equal(baseline.snapshot.periods.allTime.totalTokens, rawTokens);
      assert.equal(baseline.transferred, true);
    }
    const [sessions] = await pool.query('SELECT device_id, input_tokens, models FROM sessions ORDER BY device_id');
    for (const row of sessions) {
      const expected = row.device_id === a ? 30 : 160;
      assert.equal(Number(row.input_tokens), expected);
      assert.deepEqual(typeof row.models === 'string' ? JSON.parse(row.models) : row.models, { 'gpt-5': expected });
    }
    const [beforeReplay] = await pool.query('SELECT COUNT(*) AS count FROM usage_events');
    await upload(b, 60, 3);
    await upload(a, 130, 5);
    await assertState(190, { [a]: 30, [b]: 160 });
    const [afterReplay] = await pool.query('SELECT COUNT(*) AS count FROM usage_events');
    assert.equal(Number(afterReplay[0].count), Number(beforeReplay[0].count), 'replaying either raw cumulative report must not double-book transferred history');
    assert.equal((await repository.getIngestBaseline(a)).transferred, true, 'timestamp-only baseline refresh retains the transfer flag');
    assert.equal((await repository.getIngestBaseline(b)).transferred, true);
  } finally {
    await hub.stop();
    await pool.end();
  }
});

test('MySQL applies a history correction after a lost ingest response without double counting', {
  skip: !enabled && 'set MYSQL_TEST_PASSWORD and start docker-compose.test.yml'
}, async () => {
  const pool = createTestPool();
  const repository = createRepository(pool);
  const hub = createHub({ port: 0, host: '127.0.0.1', secret: '', repository, logger: { error() {}, warn() {} } });
  const deviceId = 'history-' + randomUUID();
  const historyTracker = createSyncHistoryTracker();
  const day = '2026-07-17';
  try {
    await runMigrations(pool);
    await hub.start();
    const url = 'http://127.0.0.1:' + hub.server.address().port + '/api/ingest';
    let minute = 0;
    async function send(total, tokens, transport = fetch) {
      const updatedAt = new Date(Date.UTC(2026, 6, 18, 0, minute++)).toISOString();
      const summary = { ...payload(total, updatedAt), deviceId };
      if (tokens !== undefined) {
        const facts = [{ client: 'codex', model: 'gpt-5', tokens }];
        summary.history = { daily: [{ date: day, tokens, facts }], monthly: [], summary: {} };
      }
      const { response } = await postSyncPayload(transport, url, {
        headers: { 'content-type': 'application/json' }, summary, historyTracker
      });
      assert.ok(response.ok);
    }
    async function checkDay(tokens) {
      const record = await repository.getDeviceRecord(deviceId);
      const baseline = await repository.getIngestBaseline(deviceId);
      assert.equal(record.history.daily[0].tokens, tokens);
      assert.deepEqual(baseline.snapshot.history, record.history);
      const [facts] = await pool.query(
        'SELECT total_tokens FROM usage_daily_facts WHERE device_id = ? AND day_key = ?', [deviceId, day]
      );
      assert.deepEqual(facts.map((fact) => Number(fact.total_tokens)), [tokens]);
    }
    await send(100, 40);
    await checkDay(40);
    await assert.rejects(send(110, 50, async (...args) => {
      const response = await fetch(...args);
      assert.ok(response.ok);
      await response.arrayBuffer();
      throw new Error('lost response after commit');
    }), /lost response after commit/);
    await checkDay(50);
    await send(120, 40);
    await checkDay(40);
    await send(130);
    await checkDay(40);
    const [ledger] = await pool.query(
      'SELECT SUM(input_tokens + output_tokens + cache_read_tokens + cache_write_tokens) AS tokens FROM usage_events WHERE device_id = ?',
      [deviceId]
    );
    assert.equal(Number(ledger[0].tokens), 130);
  } finally {
    await hub.stop();
    await pool.end();
  }
});

test('MySQL session deltas and a lost acknowledgement preserve the cumulative ledger', {
  skip: !enabled && 'set MYSQL_TEST_PASSWORD and start docker-compose.test.yml'
}, async () => {
  const pool = createTestPool();
  const repository = createRepository(pool);
  const hub = createHub({ port: 0, host: '127.0.0.1', secret: '', repository, accountsEnabled: false });
  const [fixture] = makeFixture({ sessions: 40 });
  const deviceId = fixture.deviceId = 'delta-' + randomUUID();
  const sessionTracker = createSessionUploadTracker();
  const historyTracker = createSyncHistoryTracker();
  const paths = [];
  try {
    await runMigrations(pool);
    await hub.start();
    const url = 'http://127.0.0.1:' + hub.server.address().port + '/api/ingest';
    async function send(increment, loseResponse = false) {
      const summary = nextPayload(fixture, increment, new Date(Date.parse(fixture.updatedAt) + increment * 1000).toISOString());
      const { response } = await postSyncPayload(async (path, options) => {
        paths.push(path);
        const result = await fetch(path, options);
        assert.equal(result.status, 200);
        if (!loseResponse) return result;
        await result.arrayBuffer();
        throw new Error('lost after commit');
      }, url, { headers: { 'content-type': 'application/json' }, summary, sessionTracker, historyTracker });
      assert.equal((await response.json()).deviceId, deviceId);
    }
    await send(0);
    await assert.rejects(send(7, true), /lost after commit/);
    await send(7);
    await send(12);
    assert.deepEqual(paths, [url, url + '/session-delta', url, url + '/session-delta']);
    const record = await repository.getDeviceRecord(deviceId);
    const { snapshot } = await repository.getIngestBaseline(deviceId);
    assert.deepEqual(snapshot.periods, record.periods);
    const expected = nextPayload(fixture, 12, fixture.updatedAt);
    for (const name of ['today', 'month']) {
      assert.equal(record.periods[name].totalTokens, expected[name].totalTokens);
      assert.equal(record.periods[name].costUsd, expected[name].costUsd);
      assert.equal(Object.keys(record.periods[name].sessions).length, 40);
      for (const [id, row] of Object.entries(expected[name].sessions)) {
        assert.equal(record.periods[name].sessions[id].totalTokens, row.totalTokens);
      }
    }
    const [events] = await pool.query(
      'SELECT input_tokens + output_tokens + cache_read_tokens + cache_write_tokens AS tokens FROM usage_events WHERE device_id = ? ORDER BY id',
      [deviceId]
    );
    assert.deepEqual(events.map((entry) => Number(entry.tokens)), [fixture.allTime.totalTokens, 7, 5]);
  } finally {
    await hub.stop();
    await pool.end();
  }
});

test('transaction retries on transient connection lost errors', async () => {
  let attempts = 0;
  const fakePool = {
    async getConnection() {
      attempts++;
      if (attempts === 1) {
        const err = new Error('Connection lost');
        err.code = 'PROTOCOL_CONNECTION_LOST';
        throw err;
      }
      return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {}
      };
    }
  };
  const repo = createRepository(fakePool);
  const result = await repo.transaction(async (conn) => {
    assert.ok(conn);
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.equal(attempts, 2);
});

test('device snapshot listing does not sort JSON payloads in MySQL', async () => {
  let query = '';
  const fakePool = {
    async query(sql) {
      query = sql;
      return [[{ snapshot_json: '{"deviceId":"device-1"}' }], []];
    }
  };
  const repository = createRepository(fakePool);
  assert.deepEqual(await repository.listDeviceRecords(), [{ deviceId: 'device-1' }]);
  assert.doesNotMatch(query, /ORDER BY/i);
});

test('batched session replacement binds every session counter column', async () => {
  const calls = [];
  const fakePool = {
    async execute(sql, values) {
      calls.push({ sql, values });
      return [[], {}];
    }
  };
  const repository = createRepository(fakePool);
  await repository.replaceSessions('device-1', [{
    client: 'codex',
    sessionId: 'session-1',
    totalTokens: 21,
    inputTokens: 5,
    outputTokens: 6,
    cacheReadTokens: 7,
    cacheWriteTokens: 2,
    reasoningTokens: 1,
    messageCount: 3,
    costUsd: 0.5,
    startedAt: '2026-09-20T00:00:00.000Z',
    lastUsedAt: '2026-09-20T00:01:00.000Z',
    models: { 'gpt-5': 21 }
  }]);
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /^SELECT \* FROM sessions/);
  assert.doesNotMatch(calls[1].sql, /DELETE FROM sessions/);
  assert.equal(calls[1].values.length, 14);
  assert.equal(calls[1].values[7], 2);
  assert.equal(calls[1].values[8], 1);
});

test('MySQL retention conserves counters across batches, late arrivals, daily folds and transfers', {
  skip: !enabled && 'requires the disposable Hub MySQL database'
}, async () => {
  const { oneBatch } = require('../../src/hub/usageStorage');
  const { reviewIndexes } = require('../../scripts/usage-index-review');
  const pool = createTestPool();
  const repo = createRepository(pool);
  const hub = createHub({ repository: repo });
  const deviceId = 'storage-' + randomUUID();
  const target = 'storage-' + randomUUID();
  const from = new Date('2045-02-03T00:00Z');
  const to = new Date('2045-02-04T00:00Z');
  const policy = { enabled: true, rawDays: 30, hourlyDays: 180, includeDeleted: true };
  const batch = (grain, id = deviceId) => oneBatch(pool, policy, {
    deviceId: id, grain, cutoff: to, includeDeleted: true, limit: 1, zone: 'UTC'
  });
  const insert = (id, minute) => pool.execute(`INSERT INTO usage_events
    (device_id, client, session_id, model, pricing_source, recorded_at, input_tokens, reasoning_tokens, cost_usd, credits)
    VALUES (?, 'codex', 's', 'model', 'payload_fallback', ?, 12, 5, 0.0000000001, 1.1234567890)`,
  [id, new Date(+from + minute * 60000)]);
  try {
    await runMigrations(pool);
    const [[initial]] = await pool.query('SELECT enabled FROM usage_storage_policy WHERE id = 1');
    assert.equal(initial.enabled, 0);
    for (const id of [deviceId, target]) await hub.ingest({ ...payload(0, from.toISOString()), deviceId: id });
    await insert(deviceId, 10);
    await insert(deviceId, 20);
    const db = await pool.getConnection();
    try {
      const review = await reviewIndexes(db);
      assert.equal(review.comparisons.length, 5);
    } finally { db.release(); }
    await assert.rejects(batch('hour'), /policy_changed/);
    await pool.query('UPDATE usage_storage_policy SET enabled = 1 WHERE id = 1');
    const before = await repo.aggregateUsageRange({ from, to });
    assert.equal(before.totalTokens, 24);
    assert.equal(await batch('hour'), 1);
    assert.equal((await repo.aggregateUsageRange({ from, to })).eventCount, 2);
    assert.equal(await batch('hour'), 1);
    assert.equal(await batch('hour'), 0);
    assert.deepEqual(await repo.aggregateUsageRange({ from, to }), before);
    await assert.rejects(repo.aggregateUsageRange({ from, to: new Date(+from + 15 * 60000) }),
      { code: 'usage_precision_unavailable' });
    const filters = { device: [deviceId], session: ['s'], model: ['model'] };
    const result = await repo.queryUsageEventAnalytics({ from, to, filters });
    assert.equal(result.rows.length, 1);
    assert.equal(Number(result.rows[0].total_tokens), 24);
    assert.equal(await batch('day'), 1);
    await insert(deviceId, 30);
    await batch('hour');
    await batch('day');
    await insert(target, 45);
    await batch('hour', target);
    await batch('day', target);
    await repo.transaction(c => repo.moveDeviceUsageEvents(deviceId, target, c));
    const [[row]] = await pool.execute(`SELECT event_count, reasoning_tokens, CAST(cost_usd AS CHAR) AS cost,
      CAST(credits AS CHAR) AS balance FROM usage_rollups WHERE device_id = ? AND grain = 'day'`, [target]);
    assert.equal(Number(row.event_count), 4);
    assert.equal(Number(row.reasoning_tokens), 20);
    assert.equal(row.cost, '0.0000000004');
    assert.equal(row.balance, '4.4938271560');
    await hub.deleteDevice(target);
    assert.equal((await repo.aggregateUsageRange({ from, to })).eventCount, 0);
    await hub.ingest({ ...payload(0, from.toISOString()), deviceId: target });
    assert.equal((await repo.aggregateUsageRange({ from, to })).eventCount, 4);
  } finally {
    await pool.query('UPDATE usage_storage_policy SET enabled = 0, processed = 0 WHERE id = 1');
    for (const table of ['usage_rollups', 'usage_events', 'devices']) {
      await pool.execute('DELETE FROM ' + table + ' WHERE device_id IN (?, ?)', [deviceId, target]);
    }
    await pool.end();
  }
});
