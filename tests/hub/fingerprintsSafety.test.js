'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const { createHarness, successResponse, newKey } = require('../helpers/fingerprintTestKit');
const { originKey, routeKey, iso } = require('../../src/hub/fingerprints/jobs');
const { transition, evaluate } = require('../../src/hub/fingerprints/evaluation');
const { createFingerprints } = require('../../src/hub/fingerprints/routes');
const { LIMITS } = require('../../src/hub/fingerprints/policy');

function protocolOf(url) {
  return url.pathname.endsWith('/responses')
    ? 'openai_responses'
    : url.pathname.endsWith('/messages') ? 'anthropic_messages' : 'openai_chat';
}

function harnessWithTransport(t, configure = () => {}) {
  let ctx;
  const transport = async (url, target, headers, body) => {
    ctx.calls.push({ url: String(url), target, headers: { ...headers }, body: JSON.parse(JSON.stringify(body)) });
    if (ctx.failNext) {
      const failure = ctx.failNext;
      ctx.failNext = null;
      throw failure;
    }
    return successResponse(protocolOf(url), body, ctx.responseOptions || {});
  };
  ctx = createHarness(t, { transport });
  configure(ctx);
  return ctx;
}

function seedReservation(ctx, { origin, route, count = 1, ceiling = 128, ago = 0, manual = false }) {
  const runId = crypto.randomUUID();
  ctx.store.state.reservations.set(runId, {
    runId,
    originKey: origin,
    routeKey: route,
    reservedAt: ctx.clock - ago,
    requestCount: count,
    outputCeiling: ceiling,
    inputBytes: 0,
    manual
  });
  return runId;
}

function profileIdentity(ctx, profile) {
  return { origin: originKey(profile), route: routeKey(profile) };
}

test('budget ledger enforces hub, origin, route and output ceilings with retry hints', async t => {
  // Route cap 32 requests per 24h.
  {
    const ctx = createHarness(t);
    const profile = await ctx.createProfile();
    const { origin, route } = profileIdentity(ctx, profile);
    seedReservation(ctx, { origin, route, count: 32, ceiling: 32 * 128, ago: 60_000 });
    await assert.rejects(() => ctx.run(profile), error => (
      error.code === 'budget_exhausted' && error.status === 429
      && error.details.retryAfterSeconds > 0
    ));
    // Advance past the rolling 24h window (and worker heartbeat).
    ctx.advance(24 * 60 * 60 * 1000);
    const run = await ctx.run(profile);
    await ctx.pump();
    assert.equal((await ctx.call('GET', `runs/${run.runId}`)).run.state, 'completed');
  }
  // Origin cap 48 requests per 24h.
  {
    const ctx = createHarness(t);
    const profile = await ctx.createProfile();
    const { origin } = profileIdentity(ctx, profile);
    seedReservation(ctx, { origin, route: 'other-route', count: 48, ceiling: 48 * 128, ago: 60_000 });
    await assert.rejects(() => ctx.run(profile), { code: 'budget_exhausted', status: 429 });
  }
  // Hub cap 96 requests per 24h.
  {
    const ctx = createHarness(t);
    const profile = await ctx.createProfile();
    seedReservation(ctx, { origin: 'origin-a', route: 'route-a', count: 48, ceiling: 48 * 128, ago: 60_000 });
    seedReservation(ctx, { origin: 'origin-b', route: 'route-b', count: 48, ceiling: 48 * 128, ago: 60_000 });
    await assert.rejects(() => ctx.run(profile), { code: 'budget_exhausted', status: 429 });
  }
  // Hub output ceiling 49,152 requested units per 24h.
  {
    const ctx = createHarness(t);
    const profile = await ctx.createProfile();
    for (let index = 0; index < 24; index += 1) {
      seedReservation(ctx, {
        origin: `origin-${index}`, route: `route-${index}`, count: 1, ceiling: 2048, ago: 60_000
      });
    }
    await assert.rejects(() => ctx.run(profile), error => (
      error.code === 'budget_exhausted' && error.details.retryAfterSeconds > 0
    ));
  }
});

test('route cooldown, manual admission throttle, queue limit and worker readiness guard admission', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile();
  await ctx.run(profile);
  await ctx.pump();
  await assert.rejects(() => ctx.run(profile), error => {
    return error.code === 'route_cooldown' && error.status === 429
      && error.details.retryAfterSeconds >= 1 && error.details.retryAfterSeconds <= 60;
  });
  ctx.advance(61_000);
  const second = await ctx.run(profile);
  await ctx.pump();
  assert.equal((await ctx.call('GET', `runs/${second.runId}`)).run.state, 'completed');

  // Four manual admissions per minute across distinct routes.
  const throttle = createHarness(t);
  for (let index = 0; index < 4; index += 1) {
    const item = await throttle.createProfile({
      name: `Route ${index}`,
      requestedModel: `model-${index}`
    });
    await throttle.run(item);
  }
  const fifth = await throttle.createProfile({
    name: 'Route 4',
    requestedModel: 'model-4'
  });
  await assert.rejects(() => throttle.run(fifth), error => (
    error.code === 'manual_limit' && error.status === 429 && error.details.retryAfterSeconds >= 1
  ));

  // Queue full (20 queued runs).
  const queued = createHarness(t, { start: false });
  const blocked = await queued.createProfile();
  for (let index = 0; index < LIMITS.maxQueuedRuns; index += 1) {
    const runId = crypto.randomUUID();
    queued.store.state.runs.set(runId, {
      id: runId,
      profileId: crypto.randomUUID(),
      activeProfileId: crypto.randomUUID(),
      configRevision: 1,
      evidenceRevision: 1,
      bindingRevision: 1,
      source: 'manual',
      operationId: crypto.randomUUID(),
      slotAt: null,
      snapshot: {},
      state: 'queued',
      planned: 1,
      sent: 0,
      valid: 0,
      outcome: null,
      identity: null,
      behavior: null,
      referenceId: null,
      reasonCodes: [],
      summary: null,
      errorCode: null,
      leaseId: null,
      leaseUntil: null,
      queuedAt: queued.clock,
      startedAt: null,
      finishedAt: null,
      retryAt: null
    });
  }
  await assert.rejects(() => queued.run(blocked), { code: 'queue_full', status: 503 });

  // Worker heartbeat and dispatch switch.
  const gated = createHarness(t);
  const item = await gated.createProfile();
  gated.store.state.control.dispatchEnabled = false;
  await assert.rejects(() => gated.run(item), error => (
    error.code === 'worker_paused' && error.status === 503 && error.details.reason === 'dispatch_disabled'
  ));
  gated.store.state.control.dispatchEnabled = true;
  gated.store.state.control.lastTickAt = gated.clock - LIMITS.workerStaleMs - 1000;
  await assert.rejects(() => gated.run(item), error => (
    error.code === 'worker_paused' && error.details.reason === 'worker_unavailable'
  ));
  const status = await gated.call('GET', 'status');
  assert.equal(status.executionState, 'paused');
  assert.equal(status.blockedReason, 'worker_unavailable');
  assert.equal(status.ready, false);
  assert.equal(status.workerReady, false);
  await gated.store.touchWorker();
  const readyStatus = await gated.call('GET', 'status', {}, { since: String(status.revision) });
  assert.equal(readyStatus.unchanged, true);
  assert.equal(readyStatus.ready, true);
  assert.equal(readyStatus.workerReady, true);
});

test('provider 429 applies shared origin holds, escalates review and can be reviewed after the deadline', async t => {
  const ctx = harnessWithTransport(t);
  const profile = await ctx.createProfile();
  ctx.failNext = Object.assign(new Error('rate limited'), {
    safe: true, code: 'provider_rate_limited', status: 429,
    details: { delay: 20 * 60 * 1000, reviewRequired: false }
  });
  const first = await ctx.run(profile);
  await ctx.pump();
  const firstDetail = await ctx.call('GET', `runs/${first.runId}`);
  assert.equal(firstDetail.run.state, 'failed');
  assert.equal(firstDetail.run.outcome, 'provider_rate_limited');
  const hold = await ctx.store.state.holds.get(originKey(profile));
  assert.ok(hold && hold.blockedUntil >= ctx.clock + 20 * 60 * 1000 - 1000);
  assert.equal(hold.reviewRequired, false);
  await assert.rejects(() => ctx.run(profile), error => (
    error.code === 'route_cooldown' && error.details.retryAfterSeconds > 0
  ));
  assert.equal((await ctx.call('GET', 'alerts')).items.length, 0);

  ctx.advance(20 * 60 * 1000 + 61_000);
  ctx.failNext = Object.assign(new Error('rate limited long'), {
    safe: true, code: 'provider_rate_limited', status: 429,
    details: { delay: 25 * 60 * 60 * 1000, reviewRequired: true }
  });
  const second = await ctx.run(profile);
  await ctx.pump();
  await assert.rejects(() => ctx.run(profile), { code: 'route_cooldown', status: 429 });
  const alerts = (await ctx.call('GET', 'alerts', {}, { family: 'availability' })).items;
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].severity, 'warning');
  assert.equal(alerts[0].cause, 'provider_rate_limited');
  assert.equal(alerts[0].suggestedAction, 'review_hold');
  assert.equal(alerts[0].summary.reviewRequired, true);
  const latest = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  await assert.rejects(() => ctx.call('POST', `profiles/${profile.id}/review-hold`, {
    baseRevision: latest.configRevision
  }), error => error.code === 'hold_active' && error.status === 409 && error.details.retryAfterSeconds > 0);
  ctx.advance(25 * 60 * 60 * 1000 + 1000);
  const peer = await ctx.createProfile({ requestedModel: 'other-route' });
  await assert.rejects(() => ctx.run(profile), { code: 'hold_active', status: 409 });
  await assert.rejects(() => ctx.run(peer), { code: 'hold_active', status: 409 });
  assert.equal(ctx.calls.length, 2);
  assert.equal((await ctx.call('GET', 'alerts', {}, { state: 'open' })).items.length, 2);
  const reviewed = await ctx.call('POST', `profiles/${profile.id}/review-hold`, {
    baseRevision: latest.configRevision
  });
  assert.equal(reviewed.hold.reviewRequired, false);
  assert.equal(reviewed.profile.credentialConfigured, true);
  assert.equal((await ctx.call('GET', 'alerts', {}, { state: 'open' })).items.length, 0);
  await ctx.run(peer);
  await ctx.pump();
  assert.equal(ctx.calls.length, 3);
  assert.ok(second.runId);
});

test('a first long 429 requires review even after a later scheduled slot falls due', async t => {
  const ctx = harnessWithTransport(t);
  const profile = await ctx.createProfile();
  await ctx.run(profile);
  await ctx.pump();
  const { profile: enabled } = await ctx.call('PUT', `profiles/${profile.id}/schedule`, {
    baseRevision: profile.configRevision, enabled: true, intervalMinutes: 360,
    acceptedPlanVersion: profile.schedulePlans[360]
  });
  ctx.advance(61000);
  ctx.failNext = Object.assign(new Error('long hold'), {
    safe: true, code: 'provider_rate_limited', status: 429,
    details: { delay: 25 * 3600000, reviewRequired: true }
  });
  await ctx.run(enabled);
  await ctx.pump();
  assert.equal((await ctx.call('GET', 'alerts')).items[0].suggestedAction, 'review_hold');
  const { schedule } = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  ctx.advance(Date.parse(schedule.dueAt) - ctx.clock);
  await ctx.pump();
  assert.equal(ctx.calls.length, 2);
  assert.equal((await ctx.call('GET', `profiles/${profile.id}`)).profile.schedule.lastSkip, 'hold_active');
});

test('intermediate readings preserve confirmation windows and successful calls retire hard errors', () => {
  const runtime = {};
  const anomaly = { outcome: 'ok', identity: 'unexpected', behavior: 'drift_candidate', reasonCodes: [] };
  for (const minute of [0, 10]) {
    const result = transition(runtime, anomaly, minute * 60000);
    assert.equal(result.identity.level, 'warning');
    assert.equal(result.behavior, undefined);
  }
  const confirmed = transition(runtime, anomaly, 20 * 60000);
  assert.equal(confirmed.identity.level, 'high');
  assert.equal(confirmed.behavior.level, 'warning');
  for (const family of ['credential', 'configuration', 'destination']) {
    assert.equal(confirmed[family].level, 'resolve');
  }
});

test('transport backoff, pause after five failures and repeated insufficient output stay typed', () => {
  const initial = { failures: 0, intervalMinutes: 1440, slot: 1_700_000_000_000, due: 1_700_000_000_000, consent: 'plan', manualOk: true };
  const runtime = structuredClone(initial);
  const now = 1_700_000_000_000;
  const expectedMinutes = [5, 15, 60, 360, 360];
  for (let index = 1; index <= 5; index += 1) {
    const levels = transition(runtime, { outcome: 'transport_error', identity: 'unknown', behavior: 'not_requested', reasonCodes: ['transport_error'] }, now);
    assert.equal(runtime.failures, index);
    assert.equal(runtime.blockedUntil, now + expectedMinutes[index - 1] * 60000);
    if (index >= 2) {
      assert.equal(levels.availability.level, index === 5 ? 'high' : 'warning');
    }
  }
  assert.equal(runtime.pauseReason, 'transport_error');
  assert.equal(runtime.intervalMinutes, null);
  assert.equal(runtime.manualOk, false);
  const recovered = transition(runtime, { outcome: 'ok', identity: 'expected', behavior: 'not_requested', reasonCodes: [] }, now);
  assert.equal(runtime.failures, 0);
  assert.equal(runtime.pauseReason, null);
  assert.equal(recovered.availability.level, 'resolve');

  const insufficient = { failures: 0, intervalMinutes: 1440, slot: 1, due: 1, consent: 'plan', manualOk: true };
  const first = transition(insufficient, { outcome: 'empty_output', identity: 'unknown', behavior: 'not_requested', reasonCodes: ['empty_output'] }, now);
  assert.equal(first.coverage, undefined);
  assert.equal(insufficient.pauseReason, undefined);
  const second = transition(insufficient, { outcome: 'empty_output', identity: 'unknown', behavior: 'not_requested', reasonCodes: ['empty_output'] }, now);
  assert.equal(second.coverage.level, 'warning');
  assert.equal(second.coverage.cause, 'output_budget');
  assert.equal(insufficient.pauseReason, 'empty_output');
  assert.equal(insufficient.intervalMinutes, null);
  assert.equal(insufficient.manualOk, false);
  const recoveredCoverage = transition(insufficient, { outcome: 'ok', identity: 'expected', behavior: 'not_requested', reasonCodes: [] }, now);
  assert.equal(recoveredCoverage.coverage.level, 'resolve');

  // Hard failures pause immediately and create a typed configuration incident.
  const hard = { failures: 0, intervalMinutes: 1440, slot: 1, due: 1, consent: 'plan', manualOk: true };
  const authFailure = transition(hard, { outcome: 'provider_auth_failed', identity: 'unknown', behavior: 'not_requested', reasonCodes: ['provider_auth_failed'] }, now);
  assert.equal(authFailure.credential.level, 'high');
  assert.equal(hard.pauseReason, 'provider_auth_failed');
  assert.equal(hard.manualOk, false);
  assert.equal(hard.intervalMinutes, null);
  const destination = { failures: 0, intervalMinutes: 1440, slot: 1, due: 1, consent: 'plan', manualOk: true };
  assert.equal(transition(destination, { outcome: 'unsafe_endpoint', identity: 'unknown', behavior: 'not_requested', reasonCodes: ['unsafe_endpoint'] }, now).destination.level, 'high');
  const interrupted = structuredClone(initial);
  assert.deepEqual(transition(interrupted, { outcome: 'interrupted', identity: 'unknown', behavior: 'not_requested', reasonCodes: ['interrupted'] }, now), {});
  assert.equal(interrupted.failures, 0);
  const mismatch = { failures: 0, intervalMinutes: 1440, slot: 1, due: 1, consent: 'plan', manualOk: true, streak: {} };
  const one = transition(mismatch, { outcome: 'ok', identity: 'unexpected', behavior: 'not_requested', reasonCodes: ['reported_label_outside_expected_set'] }, now);
  assert.equal(one.identity.level, 'warning');
  const two = transition(mismatch, { outcome: 'ok', identity: 'unexpected', behavior: 'not_requested', reasonCodes: ['reported_label_outside_expected_set'] }, now + 15 * 60 * 1000);
  assert.equal(two.identity.level, 'high');
  const mixed = evaluate({
    planned: 2, expectedModel: 'atlas-3', acceptedAliases: [], recipe: { id: 'comparison_v1' }
  }, [{ model: 'atlas-2', choice: 'A', outcome: 'ok' }, { model: 'atlas-4', choice: 'B', outcome: 'ok' }], null, null);
  assert.equal(mixed.identity, 'mixed');
  assert.ok(mixed.reasonCodes.includes('mixed_reported_labels'));
});

test('credential replace, clear and profile delete invalidate evidence, references and custom secrets', async t => {
  const ctx = createHarness(t);
  ctx.responseOptions = { model: 'atlas-2' };
  const profile = await ctx.createProfile();
  await ctx.run(profile);
  await ctx.pump();
  ctx.advance(61_000);
  const alert = (await ctx.call('GET', 'alerts')).items[0];
  assert.ok(alert);

  // Changing destination or protocol without a new credential is rejected.
  const current = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  await assert.rejects(() => ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: current.configRevision, baseUrl: 'https://other.example/v1'
  }), { code: 'replacement_required' });
  await assert.rejects(() => ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: current.configRevision, protocol: 'openai_responses'
  }), { code: 'replacement_required' });
  await assert.rejects(() => ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: current.configRevision, baseUrl: 'http://127.0.0.1:11434/v1'
  }), { code: 'replacement_required' });

  // Opt-in to private/LAN with replacement credential; changes evidence and keeps binding bound.
  const moved = await ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: current.configRevision,
    baseUrl: 'http://127.0.0.1:11434/v1',
    allowPrivateNetwork: true,
    replaceCredential: { kind: 'api_key', apiKey: 'second-secret-key' },
    name: 'Renamed route'
  });
  assert.equal(moved.profile.baseUrl, 'http://127.0.0.1:11434/v1');
  assert.equal(moved.profile.allowPrivateNetwork, true);
  assert.equal(moved.profile.bindingRevision, current.bindingRevision + 1);
  assert.equal(moved.profile.evidenceRevision, current.evidenceRevision + 1);
  assert.equal(moved.invalidated.evidence, true);
  assert.equal(moved.invalidated.schedule, true);
  assert.equal(moved.profile.planVersion === current.planVersion, false);
  const resolvedAlert = (await ctx.call('GET', 'alerts', {}, { state: 'resolved' })).items;
  assert.equal(resolvedAlert.length, 1);
  assert.equal(resolvedAlert[0].resolution, 'configuration_changed');
  assert.equal(JSON.stringify(moved.profile).includes('second-secret-key'), false);
  const binding = await ctx.store.getBinding(profile.id);
  assert.equal(binding.bindingRevision, moved.profile.bindingRevision);
  assert.equal(JSON.stringify(binding.envelope).includes('second-secret-key'), false);
  const second = await ctx.run(moved.profile);
  await ctx.pump();
  assert.equal(ctx.calls.at(-1).headers.authorization, 'Bearer second-secret-key');
  assert.equal((await ctx.call('GET', `runs/${second.runId}`)).run.state, 'completed');

  // Cosmetic name edit preserves evidence, reference and runtime.
  const afterSecond = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  const renamed = await ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: afterSecond.configRevision, name: 'Cosmetic rename'
  });
  assert.equal(renamed.profile.evidenceRevision, afterSecond.evidenceRevision);
  assert.equal(renamed.invalidated.evidence, false);
  assert.equal(renamed.profile.manualCheckReady, true);

  // Protocol change with a new credential is accepted and re-binds the key.
  const protocolChanged = await ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: renamed.profile.configRevision,
    protocol: 'anthropic_messages',
    replaceCredential: { kind: 'api_key', apiKey: 'third-secret-key' }
  });
  assert.equal(protocolChanged.profile.protocol, 'anthropic_messages');
  assert.equal(protocolChanged.profile.bindingRevision, afterSecond.bindingRevision + 1);
  await ctx.run(protocolChanged.profile);
  await ctx.pump();
  assert.equal(ctx.calls.at(-1).headers['x-api-key'], 'third-secret-key');
  assert.equal(ctx.calls.at(-1).headers.authorization, undefined);

  // Clear credential: binding removed, schedule disabled, active cancelled if any.
  ctx.responseOptions = { model: 'atlas-2' };
  ctx.advance(61_000);
  await ctx.run(protocolChanged.profile);
  await ctx.pump();
  ctx.advance(61_000);
  const beforeClear = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  const cleared = await ctx.call('DELETE', `profiles/${profile.id}/credential`, {}, { baseRevision: String(beforeClear.configRevision) });
  assert.equal(cleared.profile.credentialConfigured, false);
  assert.equal(cleared.profile.schedule.enabled, false);
  assert.equal(await ctx.store.getBinding(profile.id), null);
  await assert.rejects(() => ctx.run(cleared.profile), { code: 'missing_credential', status: 422 });
  const repaired = await ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: cleared.profile.configRevision,
    replaceCredential: { kind: 'api_key', apiKey: 'fourth-secret-key' }
  });
  assert.equal(repaired.profile.credentialConfigured, true);
  assert.equal(repaired.profile.bindingRevision, cleared.profile.bindingRevision + 1);
  ctx.responseOptions = { model: 'atlas-5' };
  ctx.advance(61_000);
  await ctx.run(repaired.profile);
  await ctx.pump();
  assert.equal((await ctx.call('GET', 'alerts', {}, { state: 'open' })).items.length, 1);

  // Delete archive: active work cancelled, incidents resolved, tombstone is idempotent.
  const latest = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  const deleted = await ctx.call('DELETE', `profiles/${profile.id}`, {}, { baseRevision: String(latest.configRevision) });
  assert.ok(deleted.deletedAt);
  assert.equal(deleted.id, profile.id);
  assert.equal(await ctx.store.getBinding(profile.id), null);
  const row = await ctx.store.getProfile(profile.id, { includeDeleted: true });
  assert.deepEqual(row.config, {});
  assert.deepEqual(row.runtime, {});
  assert.ok(row.deletedAt);
  const resolved = (await ctx.call('GET', 'alerts', {}, { state: 'resolved' })).items;
  assert.ok(resolved.some(alert => alert.resolution === 'profile_deleted'));
  const repeat = await ctx.call('DELETE', `profiles/${profile.id}`, {}, { baseRevision: String(latest.configRevision) });
  assert.equal(repeat.deletedAt, deleted.deletedAt);
  await assert.rejects(() => ctx.call('GET', `profiles/${profile.id}`), { code: 'profile_missing', status: 404 });
  assert.ok((await ctx.call('GET', 'runs', {}, { profileId: profile.id })).items.length > 0);
});

test('active runs reject edits, cancel durably and credential revocation fences dispatch', async t => {
  let ctx;
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const transport = async (url, target, headers, body) => {
    ctx.calls.push({ url: String(url), target, headers: { ...headers }, body: JSON.parse(JSON.stringify(body)) });
    started();
    await gate;
    return successResponse(protocolOf(url), body, {});
  };
  ctx = createHarness(t, { transport });
  const profile = await ctx.createProfile();
  const run = await ctx.run(profile);
  await startedPromise;
  const active = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  assert.equal(active.activeRunId, run.runId);
  await assert.rejects(() => ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: active.configRevision, name: 'Too late'
  }), error => error.code === 'already_active' && error.status === 409 && error.details.runId === run.runId);
  await assert.rejects(() => ctx.run(active), error => error.code === 'already_active' && error.details.runId === run.runId);

  const cancel = await ctx.call('POST', `runs/${run.runId}/cancel`, {});
  assert.equal(cancel.cancelRequested, true);
  assert.equal(cancel.state, 'cancelled');
  const repeat = await ctx.call('POST', `runs/${run.runId}/cancel`, {});
  assert.equal(repeat.cancelRequested, false);
  assert.equal(repeat.state, 'cancelled');
  release();
  await ctx.service.worker.drain();
  const detail = await ctx.call('GET', `runs/${run.runId}`);
  assert.equal(detail.run.state, 'cancelled');
  assert.equal(detail.run.outcome, 'cancelled');
  assert.ok(detail.run.reasonCodes.includes('cancelled'));

  // While another run is active, credential clear cancels it immediately.
  ctx.calls.length = 0;
  ctx.responseOptions = {};
  ctx.advance(61_000);
  const activeProfile = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  // Reset the gate for the next dispatch.
  let started2;
  const started2Promise = new Promise(resolve => { started2 = resolve; });
  let release2;
  const gate2 = new Promise(resolve => { release2 = resolve; });
  // Replace transport by constructing a second service sharing the store.
  await ctx.service.stop();
  const service2 = createFingerprints({
    store: ctx.store,
    env: ctx.env,
    resolve: ctx.resolve,
    transport: async (url, target, headers, body) => {
      ctx.calls.push({ url: String(url), target, headers: { ...headers }, body: JSON.parse(JSON.stringify(body)) });
      started2();
      await gate2;
      return successResponse(protocolOf(url), body, {});
    },
    scanIntervalMs: 3_600_000,
    maintenanceIntervalMs: 3_600_000,
    logger: { warn() {} }
  });
  service2.start();
  t.after(async () => { await service2.stop(); });
  ctx.service = service2;
  ctx.options = { ring: service2.ring, allowlist: service2.allowlist, worker: service2.worker, resolve: ctx.resolve };
  const run2 = await ctx.run(activeProfile);
  await started2Promise;
  const current = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  const cleared = await ctx.call('DELETE', `profiles/${profile.id}/credential`, {}, { baseRevision: String(current.configRevision) });
  assert.equal(cleared.profile.activeRunId, null);
  assert.equal(cleared.profile.credentialConfigured, false);
  release2();
  await ctx.service.worker.drain();
  assert.equal((await ctx.call('GET', `runs/${run2.runId}`)).run.state, 'cancelled');
});

test('key rotation rewraps dormant bindings and missing key versions block execution safely', async t => {
  const store = require('../helpers/fingerprintStore').createMemoryFingerprintStore({ now: () => 1_700_000_000_000 });
  const key1 = newKey();
  const key2 = newKey();
  const env1 = { JIRAN_FP_ENABLED: '1', JIRAN_FP_KEY: key1 };
  const resolve = async () => [{ address: '93.184.216.34', family: 4 }];
  const transport = async (url, target, headers, body) => successResponse(protocolOf(url), body, {});
  const service1 = createFingerprints({ store, env: env1, resolve, transport, scanIntervalMs: 3_600_000, maintenanceIntervalMs: 3_600_000 });
  const ctx = { store, service: service1, options: { ring: service1.ring, allowlist: service1.allowlist, worker: service1.worker, resolve }, clock: 1_700_000_000_000 };
  const { handle } = require('../../src/hub/fingerprints/routes');
  ctx.call = (method, path, body = {}, query = {}) => handle(store, ctx.options, method, path, new URLSearchParams(query), body);
  ctx.createProfile = async () => (await ctx.call('POST', 'profiles', {
    profileId: crypto.randomUUID(), name: 'Rotate route', baseUrl: 'https://gateway.example/v1',
    protocol: 'openai_chat', requestedModel: 'chat-default', expectedModel: 'atlas-3',
    credential: { kind: 'api_key', apiKey: 'rotating-secret-key' }
  })).profile;
  const profile = await ctx.createProfile();
  const before = await store.getBinding(profile.id);
  service1.start();
  await service1.stop();
  const service2 = createFingerprints({
    store, env: { JIRAN_FP_ENABLED: '1', JIRAN_FP_KEY: key2, JIRAN_FP_PREVIOUS_KEYS: JSON.stringify([key1]) },
    resolve, transport, scanIntervalMs: 3_600_000, maintenanceIntervalMs: 0
  });
  service2.start();
  service2.worker.wake();
  await service2.worker.drain();
  const after = await store.getBinding(profile.id);
  assert.equal(after.keyVersion, service2.ring.current.version);
  assert.notEqual(after.keyVersion, before.keyVersion);
  assert.equal(after.bindingRevision, profile.bindingRevision);
  assert.equal(store.state.audit.some(entry => entry.action === 'rewrap' && entry.profileId === profile.id), true);
  // Reads and credential repair stay available while the new key version exists.
  ctx.options = { ring: service2.ring, allowlist: service2.allowlist, worker: service2.worker, resolve };
  ctx.service = service2;
  ctx.call('GET', `profiles/${profile.id}`);
  await assert.rejects(() => ctx.call('GET', 'runs', {}, { profileId: 'bad' }), { code: 'invalid_query', status: 400 });
  await service2.stop();

  // A service without the previous version can still read/repair but blocks execution.
  const service3 = createFingerprints({
    store, env: { JIRAN_FP_ENABLED: '1', JIRAN_FP_KEY: newKey() },
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    transport, scanIntervalMs: 3_600_000, maintenanceIntervalMs: 3_600_000
  });
  service3.start();
  t.after(async () => { await service3.stop(); });
  ctx.options = { ring: service3.ring, allowlist: service3.allowlist, worker: service3.worker, resolve };
  const current = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  const run = await ctx.call('POST', `profiles/${profile.id}/runs`, {
    operationId: crypto.randomUUID(), baseRevision: current.configRevision, acceptedPlanVersion: current.planVersion
  });
  service3.worker.wake();
  await service3.worker.drain();
  const detail = await ctx.call('GET', `runs/${run.runId}`);
  assert.equal(detail.run.state, 'failed');
  assert.equal(detail.run.outcome, 'binding_unavailable');
  const paused = (await ctx.call('GET', `profiles/${profile.id}`)).profile;
  assert.equal(paused.scheduleBlockedReason, 'binding_unavailable');
  const repaired = await ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: paused.configRevision,
    replaceCredential: { kind: 'api_key', apiKey: 'fresh-secret-key' }
  });
  assert.equal(repaired.profile.credentialConfigured, true);
  assert.equal(repaired.profile.scheduleBlockedReason, 'manual_check_required');
});

test('retention pruning respects history windows, active work and independent reservations', async () => {
  const store = require('../helpers/fingerprintStore').createMemoryFingerprintStore({ now: () => 1_700_000_000_000 });
  const now = 1_700_000_000_000;
  const old = ms => now - ms;
  store.state.profiles.set('old-profile', {
    id: 'old-profile', configRevision: 1, config: { id: 'old-profile', name: 'Old' }, runtime: {},
    dueAt: null, createdAt: old(200 * 86400000), updatedAt: old(200 * 86400000), deletedAt: old(100 * 86400000)
  });
  store.state.profiles.set('recent-profile', {
    id: 'recent-profile', configRevision: 1, config: { id: 'recent-profile', name: 'Recent' }, runtime: {},
    dueAt: null, createdAt: old(100 * 86400000), updatedAt: old(100 * 86400000), deletedAt: old(90 * 86400000)
  });
  store.state.profiles.set('dependent-profile', {
    id: 'dependent-profile', configRevision: 1, config: { id: 'dependent-profile', name: 'Dependent' }, runtime: {},
    dueAt: null, createdAt: old(200 * 86400000), updatedAt: old(200 * 86400000), deletedAt: old(100 * 86400000)
  });
  const runOld = '00000000-0000-4000-8000-000000000001';
  const runKept = '00000000-0000-4000-8000-000000000002';
  const runActive = '00000000-0000-4000-8000-000000000003';
  const runBase = id => ({
    id, profileId: 'recent-profile', activeProfileId: null, configRevision: 1, evidenceRevision: 1, bindingRevision: 1,
    source: 'manual', operationId: crypto.randomUUID(), slotAt: null, snapshot: {}, state: 'completed', planned: 1,
    sent: 1, valid: 1, outcome: 'ok', identity: 'expected', behavior: 'not_requested', referenceId: null,
    reasonCodes: [], summary: {}, errorCode: null, leaseId: null, leaseUntil: null,
    queuedAt: old(100 * 86400000), startedAt: old(100 * 86400000), finishedAt: old(95 * 86400000), retryAt: null
  });
  store.state.runs.set(runOld, runBase(runOld));
  store.state.runs.set(runKept, { ...runBase(runKept), finishedAt: old(89 * 86400000) });
  store.state.runs.set(runActive, { ...runBase(runActive), profileId: 'dependent-profile', activeProfileId: 'dependent-profile', state: 'running', finishedAt: null });
  store.state.samples.set(`${runOld}:0`, { runId: runOld, ordinal: 0, taskId: null, repeatOf: null, state: 'completed', observation: {}, sentAt: old(20 * 86400000), completedAt: old(20 * 86400000) });
  store.state.samples.set(`${runKept}:0`, { runId: runKept, ordinal: 0, taskId: null, repeatOf: null, state: 'completed', observation: {}, sentAt: old(10 * 86400000), completedAt: old(10 * 86400000) });
  const incidentOld = '00000000-0000-4000-8000-000000000010';
  store.state.incidents.set(incidentOld, {
    id: incidentOld, profileId: 'recent-profile', evidenceRevision: 1, family: 'identity', cause: 'unexpected_identity',
    activeKey: null, severity: 'warning', state: 'resolved', revision: 2, firstRunId: runOld, lastRunId: runOld,
    firstSeen: old(200 * 86400000), lastSeen: old(200 * 86400000), occurrences: 1,
    acknowledgedAt: null, resolvedAt: old(91 * 86400000), resolution: 'recovered', summary: {}
  });
  store.state.audit.push({ at: old(181 * 86400000), action: 'create', profileId: 'recent-profile' });
  store.state.audit.push({ at: old(179 * 86400000), action: 'create', profileId: 'recent-profile' });
  store.state.reservations.set('res-old', { runId: 'res-old', originKey: 'o', routeKey: 'r', reservedAt: old(49 * 3600000), requestCount: 1, outputCeiling: 1, inputBytes: 0, manual: false });
  store.state.reservations.set('res-new', { runId: 'res-new', originKey: 'o', routeKey: 'r', reservedAt: old(47 * 3600000), requestCount: 1, outputCeiling: 1, inputBytes: 0, manual: false });
  store.state.holds.set('hold-old', { originKey: 'hold-old', blockedUntil: old(49 * 3600000), reason: null, reviewRequired: false, updatedAt: old(50 * 3600000) });
  store.state.holds.set('hold-review', { originKey: 'hold-review', blockedUntil: old(49 * 3600000), reason: null, reviewRequired: true, updatedAt: old(50 * 3600000) });
  store.state.references.set('ref-old', { id: 'ref-old', profileId: 'recent-profile', evidenceRevision: 1, sourceRunIds: [], recipeVersion: 'v1', evaluatorVersion: '1', features: {}, createdAt: old(200 * 86400000), retiredAt: old(91 * 86400000) });
  await store.prune(now);
  assert.equal(store.state.runs.has(runOld), false);
  assert.equal(store.state.samples.has(`${runOld}:0`), false);
  assert.equal(store.state.runs.has(runKept), true);
  assert.equal(store.state.samples.has(`${runKept}:0`), true);
  assert.equal(store.state.runs.has(runActive), true);
  assert.equal(store.state.incidents.has(incidentOld), false);
  assert.equal(store.state.audit.length, 1);
  assert.equal(store.state.reservations.has('res-old'), false);
  assert.equal(store.state.reservations.has('res-new'), true);
  assert.equal(store.state.holds.has('hold-old'), false);
  assert.equal(store.state.holds.has('hold-review'), true);
  assert.equal(store.state.references.has('ref-old'), false);
  // A tombstone with no dependents is removed; one with active work is kept; a
  // recent tombstone (under 91 days) is kept.
  assert.equal(store.state.profiles.has('old-profile'), false);
  assert.equal(store.state.profiles.has('dependent-profile'), true);
  assert.equal(store.state.profiles.has('recent-profile'), true);
  store.state.incidents.clear();
  store.state.runs.clear();
  store.state.references.clear();
  await store.prune(now);
  assert.equal(store.state.profiles.has('dependent-profile'), false);
  assert.equal(store.state.profiles.has('recent-profile'), true);
  assert.ok(iso(now));
});

test('queue expiry and expired running leases finalize without sending or refunding reservations', async t => {
  const queued = createHarness(t, { start: false });
  const profile = await queued.createProfile();
  const run = await queued.run(profile);
  assert.equal(queued.calls.length, 0);
  assert.equal(queued.store.state.reservations.has(run.runId), true);
  queued.advance(LIMITS.queueTtlMs + 1000);
  queued.service.start();
  await queued.service.worker.drain();
  const expired = await queued.call('GET', `runs/${run.runId}`);
  assert.equal(expired.run.state, 'failed');
  assert.equal(expired.run.outcome, 'queue_expired');
  assert.equal(expired.run.errorCode, 'queue_expired');
  assert.equal(queued.calls.length, 0);
  assert.equal(queued.store.state.reservations.has(run.runId), true);
  assert.equal((await queued.call('GET', 'alerts')).items.length, 0);

  const leased = createHarness(t, { start: false });
  const item = await leased.createProfile();
  const second = await leased.run(item);
  await leased.store.write(tx => tx.claimRun(second.runId, 'lease-1', LIMITS.leaseMs));
  leased.advance(LIMITS.leaseMs + 1000);
  leased.service.start();
  await leased.service.worker.drain();
  const interrupted = await leased.call('GET', `runs/${second.runId}`);
  assert.equal(interrupted.run.state, 'interrupted');
  assert.equal(interrupted.run.outcome, 'interrupted');
  assert.equal(interrupted.run.sent, 0);
  assert.equal(leased.calls.length, 0);
  assert.equal(leased.store.state.reservations.has(second.runId), true);
  assert.equal((await leased.call('GET', 'alerts')).items.length, 0);
  assert.equal((await leased.call('GET', `profiles/${item.id}`)).profile.failureStreak, 0);
});
