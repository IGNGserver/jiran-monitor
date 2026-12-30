'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  createMysqlFingerprintStore,
  hydrateProfile,
  mapProfile,
  mapIncident,
  mapRun
} = require('../../src/hub/fingerprints/repository');

function fakeMysql() {
  const calls = [];
  const clock = new Date('2026-12-22T00:00:00.000Z');
  const execute = async (sql, args = []) => {
    calls.push({ sql, args });
    const placeholders = (sql.match(/\?/g) || []).length;
    assert.equal(args.length, placeholders, `placeholder mismatch: ${sql.slice(0, 120)}`);
    if (/FROM hub_fp_control WHERE id=1 FOR UPDATE/.test(sql)) {
      return [[{ feed_rev: 7, dispatch_enabled: 1, last_tick_at: clock, clock }], []];
    }
    if (/SELECT feed_rev, dispatch_enabled, last_tick_at, UTC_TIMESTAMP\(3\) AS clock/.test(sql)) {
      return [[{ feed_rev: 7, dispatch_enabled: 1, last_tick_at: clock, clock }], []];
    }
    if (/open_count/.test(sql)) {
      return [[{
        feed_rev: 7, dispatch_enabled: 1, last_tick_at: clock, clock,
        open_count: 1, acknowledged_count: 2, severity_rank: 2,
        active_run_count: 1, next_due_at: clock, recent_id: 'incident-1'
      }], []];
    }
    if (/SELECT UTC_TIMESTAMP\(3\) AS clock/.test(sql)) return [[{ clock }], []];
    if (/SELECT \* FROM hub_fp_bindings WHERE profile_id=\?/.test(sql)) {
      return [[{
        profile_id: 'profile-1', kind: 'api_key', binding_rev: 2, key_version: 'v2',
        envelope: JSON.stringify({ version: 1, keyVersion: 'v2' }), updated_at: clock
      }], []];
    }
    if (/SELECT \* FROM hub_fp_profiles WHERE id=\?/.test(sql)) {
      return [[{
        id: 'profile-1', config_rev: 3,
        config_json: JSON.stringify({
          id: 'profile-1', name: 'Route', baseUrl: 'https://gateway.example/v1',
          protocol: 'openai_chat', requestedModel: 'chat', expectedModel: 'atlas-3',
          acceptedAliases: [], recipe: { id: 'identity_v1', preset: 'standard', outputCap: 128 },
          authKind: 'api_key', credentialConfigured: true, bindingRev: 2,
          evidenceRev: 4, configRevision: 3, referenceId: null
        }),
        runtime_json: JSON.stringify({ failures: 0 }),
        due_at: null, created_at: clock, updated_at: clock, deleted_at: null
      }], []];
    }
    if (/SELECT \* FROM hub_fp_runs WHERE operation_id=\?/.test(sql)) {
      return [[{
        id: 'run-1', profile_id: 'profile-1', active_profile_id: null, config_rev: 3,
        evidence_rev: 4, binding_rev: 2, source: 'manual', operation_id: 'op-1',
        slot_at: null, snapshot: '{}', state: 'completed', planned: 1, sent: 1, valid: 1,
        outcome: 'ok', identity: 'expected', behavior: 'not_requested', reference_id: null,
        reason_codes: '[]', summary: '{}', error_code: null, lease_id: null, lease_until: null,
        queued_at: clock, started_at: clock, finished_at: clock, retry_at: null
      }], []];
    }
    if (/SELECT i\.\*, p\.config_json AS profile_name_source/.test(sql)) {
      return [[{
        id: 'incident-1', profile_id: 'profile-1', evidence_rev: 4, family: 'identity',
        cause: 'unexpected_identity', active_key: 'key', severity: 'warning', state: 'open',
        rev: 2, first_run_id: 'run-1', last_run_id: 'run-1', first_seen: clock, last_seen: clock,
        occurrences: 1, acknowledged_at: null, resolved_at: null, resolution: null,
        summary: '{"runIds":["run-1"]}',
        profile_name_source: JSON.stringify({ name: 'Route' })
      }], []];
    }
    if (/SELECT COUNT\(\*\) AS n/.test(sql)) return [[{ n: 1 }], []];
    if (/SELECT \* FROM hub_fp_reservations/.test(sql)) {
      return [[{
        run_id: 'run-1', origin_key: 'origin', route_key: 'route', reserved_at: clock,
        request_count: 1, output_ceiling: 128, input_bytes: 10, manual: 1
      }], []];
    }
    if (/SELECT \* FROM hub_fp_origin_holds/.test(sql)) {
      return [[{
        origin_key: 'origin', blocked_until: clock, reason: 'provider_rate_limited',
        review_required: 1, updated_at: clock
      }], []];
    }
    if (/SELECT \* FROM hub_fp_samples/.test(sql)) {
      return [[{
        run_id: 'run-1', ordinal: 0, task_id: 'identity', repeat_of: null, state: 'completed',
        observation: '{"model":"atlas-3","choice":null,"outcome":"ok"}', sent_at: clock, completed_at: clock
      }], []];
    }
    if (/SELECT \* FROM hub_fp_references/.test(sql)) {
      return [[{
        id: 'reference-1', profile_id: 'profile-1', evidence_rev: 4,
        source_run_ids: '[]', recipe_version: 'comparison_v1', evaluator_version: '1',
        features: '{}', created_at: clock, retired_at: null
      }], []];
    }
    if (/SELECT profile_id FROM hub_fp_bindings/.test(sql)) return [[{ profile_id: 'profile-1' }], []];
    if (/SELECT id FROM hub_fp_profiles/.test(sql)) return [[{ id: 'profile-1' }], []];
    if (/SELECT id FROM hub_fp_runs/.test(sql)) return [[{ id: 'run-1' }], []];
    if (/SELECT r\.\*, b\.origin_key/.test(sql)) {
      return [[{
        id: 'run-1', profile_id: 'profile-1', active_profile_id: 'profile-1', config_rev: 3,
        evidence_rev: 4, binding_rev: 2, source: 'manual', operation_id: 'op-1', slot_at: null,
        snapshot: '{}', state: 'queued', planned: 1, sent: 0, valid: 0, outcome: null,
        identity: null, behavior: null, reference_id: null, reason_codes: '[]', summary: null,
        error_code: null, lease_id: null, lease_until: null, queued_at: clock,
        started_at: null, finished_at: null, retry_at: null, origin_key: 'origin'
      }], []];
    }
    if (/^SELECT/i.test(sql)) return [[], []];
    return [{ affectedRows: 1 }, []];
  };
  return {
    calls,
    pool: { execute },
    transaction: work => work({ execute })
  };
}

test('MySQL fingerprint store validates dependencies and exposes mapping helpers', () => {
  assert.throws(() => createMysqlFingerprintStore({}), error => error.code === 'storage_unavailable' && error.status === 503);
  const row = mapProfile({
    id: 'p', config_rev: '2', config_json: '{"name":"Route"}', runtime_json: '{}',
    due_at: new Date(1000), created_at: new Date(2000), updated_at: new Date(3000), deleted_at: null
  });
  assert.equal(row.configRevision, 2);
  assert.equal(row.config.name, 'Route');
  const hydrated = hydrateProfile(row);
  assert.equal(hydrated.p.id, 'p');
  assert.equal(hydrated.p.configRevision, 2);
  const incident = mapIncident({
    id: 'i', profile_id: 'p', profile_name: 'Route', evidence_rev: '4', family: 'identity',
    severity: 'warning', state: 'open', rev: '2', occurrences: '1', first_seen: new Date(1),
    last_seen: new Date(2), summary: '{"runIds":[]}'
  });
  assert.equal(incident.profileName, 'Route');
  assert.equal(incident.revision, 2);
  const run = mapRun({ id: 'r', profile_id: 'p', config_rev: 1, evidence_rev: 1, binding_rev: 1, planned: 1, sent: 0, valid: 0, queued_at: new Date(1) });
  assert.equal(run.profileId, 'p');
});

test('MySQL fingerprint store reads and writes use bound parameters and map projections', async () => {
  const mysql = fakeMysql();
  const store = createMysqlFingerprintStore(mysql);
  const control = await store.readControl();
  assert.equal(control.feedRev, 7);
  assert.equal(control.now, Date.parse('2026-12-22T00:00:00.000Z'));
  await store.touchWorker();
  await store.renewLease('run-1', 'lease-1', 90_000);
  const before = mysql.calls.length;
  const status = await store.readStatus();
  assert.equal(mysql.calls.length - before, 1, 'counts and recent ids share one snapshot');
  assert.equal(status.openCount, 1);
  assert.equal(status.highestSeverity, 'high');
  assert.deepEqual(status.recentIncidentIds, ['incident-1']);
  const profile = await store.getProfile('profile-1');
  assert.equal(profile.configRevision, 3);
  assert.equal((await store.listProfiles()).length, 0);
  const binding = await store.getBinding('profile-1');
  assert.equal(binding.bindingRevision, 2);
  assert.equal((await store.getRun('run-1'))?.id, undefined);
  assert.equal((await store.getRunByOperation('op-1')).outcome, 'ok');
  assert.equal((await store.getIncident('incident-1')).profileName, 'Route');
  assert.equal((await store.listSamples('run-1'))[0].observation.model, 'atlas-3');
  assert.equal((await store.listRuns({ profileId: 'profile-1', source: 'manual', limit: 25 })).length, 0);
  assert.equal((await store.listIncidents({ state: 'open', limit: 25 }))[0].profileName, 'Route');
  assert.equal((await store.listQueuedRuns())[0].originKey, 'origin');
  assert.deepEqual(await store.listDueProfileIds(1000), ['profile-1']);
  assert.deepEqual(await store.listExpiredRuns(1000), ['run-1']);
  assert.deepEqual(await store.listBindingsForKeyVersion('v2'), ['profile-1']);
  await store.prune(1000);

  const result = await store.write(async tx => {
    assert.equal(tx.now, Date.parse('2026-12-22T00:00:00.000Z'));
    assert.equal(tx.control.feedRev, 7);
    assert.equal((await tx.getProfile('profile-1')).configRevision, 3);
    await tx.insertProfile({
      id: 'profile-2', name: 'P', baseUrl: 'https://gateway.example/v1',
      protocol: 'openai_chat', requestedModel: 'm', expectedModel: 'm', acceptedAliases: [],
      recipe: { id: 'identity_v1', preset: 'standard', outputCap: 128 },
      authKind: 'api_key', credentialConfigured: true, bindingRev: 1, evidenceRev: 1, configRevision: 1
    }, {}, null);
    await tx.saveProfile({ id: 'profile-1', configRevision: 4 }, {}, 1234);
    await tx.deleteProfileTombstone('profile-1');
    await tx.putBinding({
      profileId: 'profile-1', kind: 'api_key', bindingRevision: 2, keyVersion: 'v2',
      envelope: { version: 1, keyVersion: 'v2' }
    });
    await tx.deleteBinding('profile-1');
    assert.deepEqual(await tx.listBindingsForKeyVersion('v1'), ['profile-1']);
    assert.equal(await tx.updateBindingEnvelope('profile-1', 2, 'v2', { version: 1 }, 'v3'), true);
    await tx.insertRun({
      id: 'run-2', profileId: 'profile-1', activeProfileId: 'profile-1', configRevision: 4,
      evidenceRevision: 4, bindingRevision: 2, source: 'manual', operationId: 'op-2',
      slotAt: null, snapshot: {}, state: 'queued', planned: 1, queuedAt: 1000
    });
    assert.equal(await tx.claimRun('run-2', 'lease-2', 90_000), true);
    assert.equal(await tx.getActiveRun('profile-1'), null);
    assert.equal(await tx.getLiveRun('run-2', 'lease-2'), null);
    await tx.insertDispatchMarker({ runId: 'run-2', ordinal: 0, taskId: 'identity', repeatAt: null, sentAt: 1 });
    await tx.updateSampleObservation('run-2', 0, { model: 'm' }, 'completed');
    await tx.incrementSent('run-2');
    await tx.finishRun('run-2', {
      state: 'completed', valid: 1, outcome: 'ok', identity: 'expected',
      behavior: 'not_requested', reasonCodes: [], summary: {}, finishedAt: 2000
    });
    assert.equal(await tx.cancelRun('run-2'), true);
    await tx.insertReference({
      id: 'ref-2', profileId: 'profile-1', evidenceRevision: 4, sourceRunIds: ['a', 'b'],
      recipeVersion: 'comparison_v1', evaluatorVersion: '1', features: { choices: [] }
    });
    await tx.retireReference('ref-2');
    assert.equal(await tx.getActiveIncident('key'), null);
    await tx.insertIncident({
      id: 'inc-2', profileId: 'profile-1', evidenceRevision: 4, family: 'identity',
      cause: 'unexpected_identity', activeKey: 'key', severity: 'warning', state: 'open',
      revision: 1, occurrences: 1, summary: {}
    });
    await tx.updateIncident('inc-2', {
      severity: 'high', cause: 'unexpected_identity', state: 'open', revision: 2,
      occurrences: 2, lastRunId: 'run-2', summary: {}
    });
    await tx.resolveIncident('inc-2', 'recovered');
    await tx.resolveFamilyIncidents('profile-1', 'coverage', 'recovered');
    await tx.resolveProfileIncidents('profile-1', 'configuration_changed');
    assert.equal(await tx.ackIncident('inc-2'), true);
    await tx.insertReservation({
      runId: 'run-2', originKey: 'o', routeKey: 'r', reservedAt: 1000,
      requestCount: 1, outputCeiling: 128, inputBytes: 10, manual: true
    });
    const [reservation] = await tx.listReservationsSince(1);
    assert.equal(reservation.originKey, 'origin');
    assert.equal(reservation.manual, true);
    assert.match(mysql.calls.find(call => call.sql.includes('INSERT INTO hub_fp_reservations')).sql,
      /input_bytes,\s*`manual`\)/);
    assert.equal((await tx.getHold('origin')).originKey, 'origin');
    await tx.upsertHold({ originKey: 'origin', blockedUntil: 3000, reason: 'provider_rate_limited', reviewRequired: true });
    assert.equal(await tx.clearHoldReview('origin'), true);
    await tx.audit({ action: 'create', profileId: 'profile-1', configRevision: 4 });
    assert.equal((await tx.listSamples('run-2')).length, 1);
    assert.equal((await tx.listQueuedRuns())[0].originKey, 'origin');
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.ok(mysql.calls.some(call => call.sql.includes('UPDATE hub_fp_control SET feed_rev=feed_rev+1')));
  assert.equal(mysql.calls.some(call => /\?/.test(call.sql) && call.args.length === 0), false);
});
