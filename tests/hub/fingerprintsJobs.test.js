'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const { createHarness, successResponse } = require('../helpers/fingerprintTestKit');
const { TASKS } = require('../../src/hub/fingerprints/providers');
const { LIMITS } = require('../../src/hub/fingerprints/policy');

const PROFILE = '11111111-1111-4111-8111-111111111111';

test('an idle worker keeps heartbeats and maintenance without loading three empty queues', async t => {
  const ctx = createHarness(t, { start: false });
  await ctx.createProfile({ profileId: PROFILE });
  const calls = [];
  for (const key of ['touchWorker', 'prune', 'listExpiredRuns', 'listDueProfileIds', 'listQueuedRuns']) {
    const run = ctx.store[key];
    ctx.store[key] = (...args) => {
      calls.push(key);
      return run(...args);
    };
  }
  const revision = ctx.store.state.control.feedRev;
  ctx.service.start();
  await ctx.service.worker.drain();
  ctx.advance(5000, { heartbeat: false });
  await ctx.pump();
  assert.deepEqual(calls, ['touchWorker', 'prune', 'touchWorker']);
  assert.equal(ctx.store.state.control.lastTickAt, ctx.clock);
  assert.equal(ctx.store.state.control.feedRev, revision);
  assert.equal(ctx.calls.length, 0);
});

test('manual admission during an idle check wakes the worker once without waiting for the next interval', async t => {
  const ctx = createHarness(t, { start: false });
  const profile = await ctx.createProfile();
  const checking = Promise.withResolvers();
  const release = Promise.withResolvers();
  let checks = 0;
  const touch = ctx.store.touchWorker;
  ctx.store.touchWorker = async () => {
    const result = await touch();
    if (++checks === 1) {
      checking.resolve();
      await release.promise;
    }
    return result;
  };
  ctx.service.start();
  await checking.promise;
  let admitted;
  try {
    admitted = await ctx.run(profile);
    ctx.service.worker.wake();
    ctx.service.worker.wake();
  } finally {
    release.resolve();
  }
  await ctx.service.worker.drain();
  assert.equal(checks, 2);
  assert.equal(ctx.calls.length, 1);
  assert.equal((await ctx.store.getRun(admitted.runId)).state, 'completed');
});

test('save makes no requests, credential is encrypted, manual run is idempotent and durable', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile({ profileId: PROFILE });
  assert.equal(ctx.calls.length, 0);
  assert.equal(profile.credentialConfigured, true);
  assert.equal(profile.credential, undefined);
  assert.equal(profile.schedule.enabled, false);
  assert.equal(profile.scheduleBlockedReason, 'manual_check_required');
  assert.equal(profile.configRevision, 1);
  assert.equal(profile.bindingRevision, 1);
  assert.equal(JSON.stringify(profile).includes('test-secret-api-key'), false);
  const binding = await ctx.store.getBinding(PROFILE);
  assert.ok(binding);
  assert.equal(binding.kind, 'api_key');
  assert.equal(binding.bindingRevision, 1);
  assert.equal(JSON.stringify(binding.envelope).includes('test-secret-api-key'), false);

  const operationId = crypto.randomUUID();
  const admitted = await ctx.call('POST', `profiles/${PROFILE}/runs`, {
    operationId,
    baseRevision: profile.configRevision,
    acceptedPlanVersion: profile.planVersion
  });
  assert.equal(admitted.state, 'queued');
  assert.equal(admitted.planned, 1);
  assert.equal(admitted.statusPath, `/api/model-fingerprints/runs/${admitted.runId}`);
  const duplicate = await ctx.call('POST', `profiles/${PROFILE}/runs`, {
    operationId,
    baseRevision: profile.configRevision,
    acceptedPlanVersion: profile.planVersion
  });
  assert.equal(duplicate.runId, admitted.runId);
  assert.equal(duplicate.duplicate, true);
  await assert.rejects(() => ctx.call('POST', `profiles/${PROFILE}/runs`, {
    operationId, baseRevision: profile.configRevision, acceptedPlanVersion: 'wrong-plan'
  }), { code: 'operation_conflict', status: 409 });
  await assert.rejects(() => ctx.call('POST', `profiles/${PROFILE}/runs`, {
    operationId: crypto.randomUUID(), baseRevision: 99, acceptedPlanVersion: profile.planVersion
  }), { code: 'stale_revision', status: 409 });
  await assert.rejects(() => ctx.call('POST', `profiles/${PROFILE}/runs`, {
    operationId: 'not-a-uuid', baseRevision: profile.configRevision, acceptedPlanVersion: profile.planVersion
  }), { code: 'invalid_operation', status: 422 });

  await ctx.pump();
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0].headers.authorization, 'Bearer test-secret-api-key');
  assert.equal(JSON.stringify(ctx.calls[0].body).includes('test-secret-api-key'), false);
  assert.equal(ctx.calls[0].body.max_completion_tokens, 128);
  const detail = await ctx.call('GET', `runs/${admitted.runId}`);
  assert.equal(detail.run.state, 'completed');
  assert.equal(detail.run.outcome, 'ok');
  assert.equal(detail.run.identity, 'expected');
  assert.equal(detail.run.behavior, 'not_requested');
  assert.deepEqual(detail.run.observed, [{ model: 'atlas-3', count: 1 }]);
  assert.equal(detail.run.sent, 1);
  assert.equal(detail.run.valid, 1);
  assert.equal(detail.samples.length, 1);
  assert.equal(detail.samples[0].choice, null);
  assert.equal(detail.samplesExpired, false);
  assert.equal(JSON.stringify(detail).includes('test-secret-api-key'), false);

  const after = await ctx.call('GET', `profiles/${PROFILE}`);
  assert.equal(after.profile.manualCheckReady, true);
  assert.equal(after.profile.scheduleBlockedReason, null);
  assert.equal(after.profile.last.runId, admitted.runId);
  assert.equal(after.profile.last.identity, 'expected');
  assert.equal(after.profile.lastGood.runId, admitted.runId);
  assert.equal(after.profile.activeRunId, null);
  const finished = await ctx.call('GET', 'runs', {}, { operationId });
  assert.equal(finished.items.length, 1);
  assert.equal(finished.items[0].id, admitted.runId);

  const repeated = await ctx.call('POST', `profiles/${PROFILE}/runs`, {
    operationId, baseRevision: profile.configRevision, acceptedPlanVersion: profile.planVersion
  });
  assert.equal(repeated.runId, admitted.runId);
  assert.equal(repeated.state, 'completed');
  assert.equal(repeated.duplicate, true);
});

test('unexpected labels open, acknowledge, escalate and resolve identity incidents', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile();
  assert.equal(await ctx.call('GET', 'alerts').then(r => r.items.length), 0);

  const runUnexpected = async () => {
    ctx.responseOptions = { model: 'atlas-2' };
    const run = await ctx.run(profile);
    await ctx.pump();
    ctx.advance(60_000 + 1);
    return run;
  };
  const first = await runUnexpected();
  let alerts = (await ctx.call('GET', 'alerts')).items;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].family, 'identity');
  assert.equal(alerts[0].cause, 'unexpected_identity');
  assert.equal(alerts[0].severity, 'warning');
  assert.equal(alerts[0].state, 'open');
  assert.equal(alerts[0].revision, 1);
  assert.equal(alerts[0].occurrences, 1);
  assert.equal(alerts[0].profileName, 'Primary route');
  assert.deepEqual(alerts[0].runIds, [first.runId]);
  assert.equal(alerts[0].suggestedAction, 'review_alias');
  const detail = await ctx.call('GET', `runs/${first.runId}`);
  assert.equal(detail.run.identity, 'unexpected');
  assert.deepEqual(detail.run.observed, [{ model: 'atlas-2', count: 1 }]);
  assert.ok(detail.run.reasonCodes.includes('reported_label_outside_expected_set'));
  assert.equal((await ctx.call('GET', `profiles/${profile.id}`)).profile.lastGood.identity, 'unexpected');
  assert.equal((await ctx.call('GET', `profiles/${profile.id}`)).profile.lastAccepted, null);

  const ack = await ctx.call('POST', `alerts/${alerts[0].id}/ack`, { baseRevision: alerts[0].revision });
  assert.equal(ack.alert.state, 'acknowledged');
  assert.equal(ack.alert.revision, 2);
  const ackAgain = await ctx.call('POST', `alerts/${alerts[0].id}/ack`, { baseRevision: 1 });
  assert.equal(ackAgain.alert.state, 'acknowledged');
  assert.equal(ackAgain.alert.revision, 2);
  await assert.rejects(() => ctx.call('GET', 'alerts', {}, 'duplicate=1&duplicate=2'), { code: 'duplicate_query' });

  const second = await runUnexpected();
  alerts = (await ctx.call('GET', 'alerts')).items;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].state, 'acknowledged');
  assert.equal(alerts[0].occurrences, 2);
  assert.equal(alerts[0].severity, 'warning');
  assert.equal(alerts[0].revision, 3);
  assert.equal(alerts[0].runIds.at(-1), second.runId);

  ctx.advance(15 * 60 * 1000);
  const third = await runUnexpected();
  alerts = (await ctx.call('GET', 'alerts', {}, { state: 'open' })).items;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].severity, 'high');
  assert.equal(alerts[0].state, 'open');
  assert.equal(alerts[0].acknowledgedAt, null);
  assert.equal(alerts[0].revision, 4);
  assert.equal(alerts[0].occurrences, 3);
  assert.ok(alerts[0].runIds.includes(third.runId));
  await assert.rejects(() => ctx.call('POST', `alerts/${alerts[0].id}/ack`, { baseRevision: 1 }),
    { code: 'stale_revision', status: 409 });

  // Two consecutive complete accepted results resolve the incident.
  ctx.responseOptions = { model: 'atlas-3' };
  await ctx.run(profile);
  await ctx.pump();
  ctx.advance(61_000);
  assert.equal((await ctx.call('GET', 'alerts', {}, { state: 'open' })).items.length, 1);
  await ctx.run(profile);
  await ctx.pump();
  ctx.advance(61_000);
  const resolved = (await ctx.call('GET', 'alerts', {}, { state: 'resolved' })).items;
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0].resolution, 'recovered');
  assert.equal(resolved[0].suggestedAction, 'none');
  const acknowledged = await ctx.call('GET', 'alerts', {}, { state: 'acknowledged' });
  assert.equal(acknowledged.items.length, 0);

  // A later unexpected result opens a new incident ID.
  const fourth = await runUnexpected();
  const reopened = (await ctx.call('GET', 'alerts', {}, { state: 'open' })).items;
  assert.equal(reopened.length, 1);
  assert.notEqual(reopened[0].id, resolved[0].id);
  assert.equal(reopened[0].state, 'open');
  assert.ok(reopened[0].runIds.includes(fourth.runId));
});

test('comparison runs, reference pin/retire, drift confirmation and recovery', async t => {
  const ctx = createHarness(t);
  const identity = await ctx.createProfile();
  await ctx.run(identity);
  await ctx.pump();
  ctx.advance(61_000);

  const profile = await ctx.createProfile({
    name: 'Comparison route',
    recipe: { id: 'comparison_v1', preset: 'standard', outputCap: 512 }
  });
  assert.equal((await ctx.call('GET', `profiles/${profile.id}`)).profile.scheduleBlockedReason, 'manual_check_required');
  const stable = ['A', 'B', 'A', 'B', 'A', 'B'];
  await ctx.service.stop();
  let currentAnswers = stable;
  const mutableTransport = async (url, target, headers, body) => {
    ctx.calls.push({ url: String(url), target, headers: { ...headers }, body: JSON.parse(JSON.stringify(body)) });
    const protocol = url.pathname.endsWith('/responses')
      ? 'openai_responses'
      : url.pathname.endsWith('/messages') ? 'anthropic_messages' : 'openai_chat';
    const prompt = Array.isArray(body.messages) ? body.messages[0].content : body.input;
    if (prompt === 'Reply with OK.') return successResponse(protocol, body, { text: 'OK.' });
    const index = TASKS.findIndex(task => task.prompt === prompt);
    return successResponse(protocol, body, { text: currentAnswers[index % currentAnswers.length] });
  };
  const service3 = require('../../src/hub/fingerprints/routes').createFingerprints({
    store: ctx.store,
    env: ctx.env,
    resolve: ctx.resolve,
    transport: mutableTransport,
    scanIntervalMs: 3_600_000,
    maintenanceIntervalMs: 3_600_000,
    logger: { warn() {} }
  });
  service3.start();
  t.after(async () => { await service3.stop(); });
  ctx.service = service3;
  ctx.options = { ring: service3.ring, allowlist: service3.allowlist, worker: service3.worker, resolve: ctx.resolve };

  const runCmp = async answers => {
    currentAnswers = answers;
    const fresh = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
    const run = await ctx.run(fresh);
    await ctx.pump();
    ctx.advance(24 * 60 * 60 * 1000 + 61_000);
    return run;
  };

  const first = await runCmp(stable);
  const firstDetail = await ctx.call('GET', `runs/${first.runId}`);
  assert.equal(firstDetail.run.outcome, 'ok');
  assert.equal(firstDetail.run.identity, 'expected');
  assert.equal(firstDetail.run.behavior, 'no_reference');
  assert.equal(firstDetail.run.valid, 8);
  assert.equal(firstDetail.samples.length, 8);
  assert.ok(firstDetail.samples.every(sample => sample.choice === 'A' || sample.choice === 'B'));
  const second = await runCmp(stable);

  // Invalid reference selections are rejected.
  await assert.rejects(() => ctx.call('PUT', `profiles/${profile.id}/reference`, {
    baseRevision: profile.configRevision, runIds: [first.runId]
  }), { code: 'invalid_reference' });
  await assert.rejects(() => ctx.call('PUT', `profiles/${profile.id}/reference`, {
    baseRevision: profile.configRevision, runIds: [first.runId, identity.lastRunId || crypto.randomUUID()]
  }), { code: 'invalid_reference' });

  const current = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  const pinned = await ctx.call('PUT', `profiles/${profile.id}/reference`, {
    baseRevision: current.configRevision,
    runIds: [first.runId, second.runId]
  });
  assert.equal(pinned.profile.evidenceRevision, current.evidenceRevision + 1);
  assert.ok(pinned.reference.id);
  assert.deepEqual(pinned.reference.sourceRunIds, [first.runId, second.runId]);
  assert.deepEqual(pinned.reference.choices, stable);
  assert.equal(pinned.profile.referenceId, pinned.reference.id);

  const third = await runCmp(stable);
  const thirdDetail = await ctx.call('GET', `runs/${third.runId}`);
  assert.equal(thirdDetail.run.behavior, 'consistent');
  assert.equal(thirdDetail.run.changed, 0);
  assert.equal(thirdDetail.run.comparable, 6);
  assert.ok(thirdDetail.run.referenceId);

  // Drift candidate: one candidate is visible in detail only; two 15m apart warn.
  const flipped = ['B', 'A', 'B', 'A', 'B', 'A'];
  const driftOne = await runCmp(flipped);
  let driftDetail = await ctx.call('GET', `runs/${driftOne.runId}`);
  assert.equal(driftDetail.run.behavior, 'drift_candidate');
  assert.equal(driftDetail.run.changed, 6);
  assert.equal((await ctx.call('GET', 'alerts')).items.filter(alert => alert.family === 'behavior').length, 0);
  ctx.advance(15 * 60 * 1000);
  const driftTwo = await runCmp(flipped);
  driftDetail = await ctx.call('GET', `runs/${driftTwo.runId}`);
  assert.equal(driftDetail.run.behavior, 'drift_candidate');
  const behaviorAlerts = (await ctx.call('GET', 'alerts', {}, { family: 'behavior' })).items;
  assert.equal(behaviorAlerts.length, 1);
  assert.equal(behaviorAlerts[0].severity, 'warning');
  assert.equal(behaviorAlerts[0].cause, 'behavior_drift');
  assert.equal(behaviorAlerts[0].suggestedAction, 'compare_with_reference');
  await ctx.call('POST', `alerts/${behaviorAlerts[0].id}/ack`, { baseRevision: behaviorAlerts[0].revision });

  // Incomplete/failed batch cannot resolve behavior.
  await runCmp(stable);
  assert.equal((await ctx.call('GET', 'alerts', {}, { family: 'behavior', state: 'acknowledged' })).items.length, 1);
  const fourth = await runCmp(stable);
  const resolvedBehavior = (await ctx.call('GET', 'alerts', {}, { family: 'behavior', state: 'resolved' })).items;
  assert.equal(resolvedBehavior.length, 1);
  assert.equal(resolvedBehavior[0].resolution, 'recovered');
  assert.equal((await ctx.call('GET', `runs/${fourth.runId}`)).run.behavior, 'consistent');

  const latest = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  const retired = await ctx.call('PUT', `profiles/${profile.id}/reference`, {
    baseRevision: latest.configRevision,
    runIds: []
  });
  assert.equal(retired.reference, null);
  assert.equal(retired.profile.referenceId, null);
  assert.equal(retired.profile.evidenceRevision, latest.evidenceRevision + 1);
});

test('schedule requires manual check, persists cadence, skips missed slots and respects manual suppression', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile();
  const schedulePlan = profile.schedulePlans['1440'];
  await assert.rejects(() => ctx.call('PUT', `profiles/${profile.id}/schedule`, {
    baseRevision: profile.configRevision, enabled: true, intervalMinutes: 1440, acceptedPlanVersion: schedulePlan
  }), { code: 'manual_check_required', status: 422 });
  await assert.rejects(() => ctx.call('PUT', `profiles/${profile.id}/schedule`, {
    baseRevision: profile.configRevision, enabled: true, intervalMinutes: 1440, acceptedPlanVersion: 'bad'
  }), { code: 'invalid_plan', status: 409 });

  await ctx.run(profile);
  await ctx.pump();
  ctx.advance(61_000);
  const checked = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  assert.equal(checked.manualCheckReady, true);
  const enabled = await ctx.call('PUT', `profiles/${profile.id}/schedule`, {
    baseRevision: checked.configRevision,
    enabled: true,
    intervalMinutes: 1440,
    acceptedPlanVersion: checked.schedulePlans['1440']
  });
  assert.equal(enabled.profile.schedule.enabled, true);
  assert.equal(enabled.profile.schedule.intervalMinutes, 1440);
  assert.ok(enabled.profile.schedule.nextSlotAt);
  assert.ok(enabled.profile.schedule.dueAt);
  assert.ok(Date.parse(enabled.profile.schedule.dueAt) > ctx.clock);
  assert.equal(enabled.profile.configRevision, checked.configRevision + 1);

  // Not due yet -> the worker does not dispatch.
  const beforeDueCalls = ctx.calls.length;
  await ctx.pump();
  assert.equal(ctx.calls.length, beforeDueCalls);
  const dueAt = Date.parse(enabled.profile.schedule.dueAt);
  ctx.advance(dueAt - ctx.clock + 1000);
  await ctx.pump();
  assert.equal(ctx.calls.length, beforeDueCalls + 1);
  const runs = await ctx.call('GET', 'runs', {}, { source: 'scheduled' });
  assert.equal(runs.items.length, 1);
  assert.equal(runs.items[0].state, 'completed');
  const afterScheduled = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  assert.equal(afterScheduled.schedule.enabled, true);
  assert.ok(Date.parse(afterScheduled.schedule.dueAt) > dueAt);
  assert.equal(afterScheduled.schedule.lastSkip, null);

  // Missed slot (>1h late) advances cadence and records a schedule incident.
  const nextDue = Date.parse(afterScheduled.schedule.dueAt);
  ctx.advance(nextDue - ctx.clock + 2 * 60 * 60 * 1000);
  await ctx.pump();
  assert.equal(ctx.calls.length, beforeDueCalls + 1);
  const skipped = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  assert.equal(skipped.schedule.lastSkip, 'missed_slot');
  assert.ok(Date.parse(skipped.schedule.dueAt) > nextDue);
  const scheduleAlerts = (await ctx.call('GET', 'alerts', {}, { family: 'schedule' })).items;
  assert.equal(scheduleAlerts.length, 1);
  assert.equal(scheduleAlerts[0].cause, 'missed_slot');

  // A manual run within 15 minutes of a scheduled slot suppresses that slot.
  const due3 = Date.parse(skipped.schedule.dueAt);
  ctx.advance(due3 - ctx.clock - 5 * 60 * 1000);
  const manual = await ctx.run(skipped);
  await ctx.pump();
  assert.equal(ctx.calls.length, beforeDueCalls + 2);
  ctx.advance(5 * 60 * 1000 + 1000);
  await ctx.pump();
  assert.equal(ctx.calls.length, beforeDueCalls + 2);
  const afterManual = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  assert.equal(afterManual.schedule.enabled, true);
  assert.ok(Date.parse(afterManual.schedule.dueAt) > due3);
  const suppressed = await ctx.call('GET', 'runs', {}, { source: 'scheduled' });
  assert.equal(suppressed.items.length, 1);
  assert.ok(manual.runId);
  const afterSuppress = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  assert.equal(afterSuppress.schedule.lastSkip, 'route_cooldown');

  // Disable keeps history and clears the schedule.
  const disabled = await ctx.call('PUT', `profiles/${profile.id}/schedule`, {
    baseRevision: afterSuppress.configRevision, enabled: false
  });
  assert.equal(disabled.profile.schedule.enabled, false);
  assert.equal(disabled.profile.schedule.dueAt, null);
  assert.equal(disabled.profile.schedule.intervalMinutes, null);
  assert.equal((await ctx.call('GET', 'runs', {}, { source: 'scheduled' })).items.length, 1);
});

test('after downtime the latest jittered slot runs at most once without skipping a pending slot', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile();
  await ctx.run(profile);
  await ctx.pump();
  const intervalMinutes = 360;
  const period = intervalMinutes * 60_000;
  const enabled = await ctx.call('PUT', `profiles/${profile.id}/schedule`, {
    baseRevision: profile.configRevision, enabled: true, intervalMinutes,
    acceptedPlanVersion: profile.schedulePlans[intervalMinutes]
  });
  const firstSlot = Date.parse(enabled.profile.schedule.nextSlotAt);
  const restartSlot = firstSlot + 3 * period;
  ctx.advance(restartSlot - ctx.clock + 11 * 60_000);
  await ctx.pump();
  await ctx.pump();
  const scheduledSlots = () => [...ctx.store.state.runs.values()]
    .filter(run => run.source === 'scheduled').map(run => run.slotAt);
  assert.deepEqual(scheduledSlots(), [restartSlot]);

  // Restart exactly at a later grid boundary, before its positive jitter.
  const pendingSlot = restartSlot + 2 * period;
  ctx.advance(pendingSlot - ctx.clock);
  await ctx.pump();
  assert.deepEqual(scheduledSlots(), [restartSlot]);
  const { schedule } = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  assert.equal(schedule.lastSkip, 'missed_slot');
  assert.equal(Date.parse(schedule.nextSlotAt), pendingSlot);
  assert.ok(Date.parse(schedule.dueAt) > ctx.clock);
  ctx.advance(Date.parse(schedule.dueAt) - ctx.clock);
  await ctx.pump();
  assert.deepEqual(scheduledSlots(), [restartSlot, pendingSlot]);
});

test('workers sharing storage enforce both origin and Hub limits when claiming queued runs', async t => {
  const ctx = createHarness(t, {
    start: false, resolve: async () => [{ address: '93.184.216.34', family: 4 }]
  });
  const enqueue = async (host, requestedModel) => {
    const profile = await ctx.createProfile({ baseUrl: `https://${host}.example/v1`, requestedModel });
    return (await ctx.run(profile)).runId;
  };
  const first = await enqueue('one', 'first');
  const same = await enqueue('one', 'second');
  const other = await enqueue('two', 'third');
  const excess = await enqueue('three', 'fourth');
  const claim = id => ctx.store.write(tx => tx.claimRun(id, crypto.randomUUID(), LIMITS.leaseMs));
  assert.deepEqual(await Promise.all([claim(first), claim(same), claim(other), claim(excess)]),
    [true, false, true, false]);
  assert.equal((await ctx.store.getRun(same)).state, 'queued');
  assert.equal((await ctx.store.getRun(excess)).state, 'queued');
  await ctx.call('POST', `runs/${first}/cancel`);
  assert.equal(await claim(same), true);
});

test('a queued run expiring between the sweep and claim never dispatches', async t => {
  const ctx = createHarness(t, { start: false });
  const run = await ctx.run(await ctx.createProfile());
  const listExpired = ctx.store.listExpiredRuns;
  ctx.store.listExpiredRuns = async (...args) => {
    const ids = await listExpired(...args);
    ctx.advance(LIMITS.queueTtlMs + 1);
    ctx.store.listExpiredRuns = listExpired;
    return ids;
  };
  ctx.service.start();
  await ctx.service.worker.drain();
  assert.equal(ctx.calls.length, 0);
  assert.equal((await ctx.store.getRun(run.runId)).state, 'queued');
  await ctx.pump();
  assert.equal((await ctx.store.getRun(run.runId)).outcome, 'queue_expired');
  assert.equal(ctx.calls.length, 0);
});
