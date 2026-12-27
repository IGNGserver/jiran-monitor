'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const { createHarness } = require('../helpers/fingerprintTestKit');
const { alternatingEvidence, referenceInput } = require('../../src/hub/fingerprints/insights');

const recipe = { id: 'comparison_v1', preset: 'standard', outputCap: 128 };
const day = 86400000;

async function batch(ctx, profile, response = {}) {
  ctx.responseOptions = response;
  const { runId } = await ctx.run(profile);
  await ctx.pump();
  ctx.advance(day + 61000);
  return runId;
}

async function pin(ctx, overrides = {}) {
  const profile = await ctx.createProfile({ recipe, ...overrides });
  const ids = [await batch(ctx, profile), await batch(ctx, profile)];
  return ctx.call('PUT', `profiles/${profile.id}/reference`, {
    baseRevision: profile.configRevision, runIds: ids
  });
}

function read(ctx, referenceId) {
  return ctx.call('GET', 'insights', {}, referenceId ? { referenceId } : {});
}

test('insights compare compatible channels to the selected pin without spending or modifying evidence', async t => {
  const ctx = createHarness(t);
  const { reference, profile: source } = await pin(ctx);
  const channel = await ctx.createProfile({ name: 'Channel', recipe, requestedModel: 'different-alias' });
  const incompatible = await ctx.createProfile({ recipe: { ...recipe, outputCap: 512 } });
  const mismatch = await ctx.createProfile({ recipe, expectedModel: 'different' });
  await batch(ctx, incompatible);
  await batch(ctx, mismatch);
  const ids = [];
  for (const text of [undefined, 'C', undefined, 'C']) {
    const id = await batch(ctx, channel, { text, usage: { input: 14, output: 1 } });
    ids.push(id);
    for (let i = 0; i < 8; i++) ctx.store.state.samples.get(`${id}:${i}`).observation.elapsedMs = 10 * i;
  }
  const before = structuredClone(ctx.store.state);
  const sent = ctx.calls.length;
  assert.equal((await ctx.call('GET', 'options')).insightsVersion, 1);
  const report = await read(ctx, reference.id);
  assert.equal(report.days, 14);
  assert.equal(report.reference.profileId, source.id);
  assert.equal(report.reference.inputTotal, 56);
  assert.equal(report.reference.comparable, 6);
  assert.equal(report.reference.host, 'gateway.example');
  assert.equal(report.items.find(row => row.profileId === source.id).runs, 0, 'training batches stay out');
  for (const id of [incompatible.id, mismatch.id]) {
    const item = report.items.find(row => row.profileId === id);
    assert.equal(item.comparison, 'incompatible');
    assert.equal(item.inputDelta, null);
    assert.equal(item.comparable, 0);
    assert.equal(item.successful, 1);
  }
  const row = report.items.find(row => row.profileId === channel.id);
  assert.equal(row.comparison, 'compatible');
  assert.equal(row.matching, 12);
  assert.equal(row.comparable, 24);
  assert.equal(row.stableRuns, 4);
  assert.equal(row.alternating, true);
  assert.deepEqual(row.patternEvidence, { first: 2, second: 2, differentTasks: [1, 2, 3, 4, 5, 6] });
  assert.equal(row.inputMedian, 112);
  assert.equal(row.inputDelta, 1);
  assert.equal(row.medianMs, 35);
  assert.equal(row.timedRequests, 32);
  assert.equal(row.successful, 4);
  assert.deepEqual(row.recent.map(r => r.id), ids);
  assert.deepEqual(row.recent.map(r => r.changed), [0, 6, 0, 6]);
  assert.doesNotMatch(JSON.stringify(report), /apiKey|credential|binding|choices|envelope|test-secret|baseUrl|prompt|\/v1/);
  const noPin = (await read(ctx)).items.find(item => item.profileId === channel.id);
  assert.equal(noPin.comparable, 0);
  assert.equal(noPin.inputDelta, null);
  assert.equal(noPin.alternating, true);
  assert.equal(ctx.calls.length, sent);
  assert.deepEqual(ctx.store.state, before);
});

test('unknown, incomplete, failed, mismatched and unstable evidence is kept distinct from zero', async t => {
  const ctx = createHarness(t);
  const { reference } = await pin(ctx);
  const profile = await ctx.createProfile({ recipe });
  const first = await batch(ctx, profile);
  ctx.store.state.samples.get(`${first}:6`).observation.choice = 'C';
  ctx.store.state.samples.get(`${first}:3`).observation.input = null;
  const second = await batch(ctx, profile);
  ctx.store.state.runs.get(second).snapshot.taskManifestVersion = 'older';
  const third = await batch(ctx, profile);
  ctx.store.state.samples.delete(`${third}:3`);
  await batch(ctx, profile, { text: ' ' });
  const row = (await read(ctx, reference.id)).items.find(r => r.profileId === profile.id);
  assert.equal(row.runs, 4);
  assert.equal(row.successful, 3);
  assert.equal(row.recent[0].behavior, 'inconclusive');
  assert.equal(row.recent[3].ok, false);
  assert.equal(row.comparable, 0);
  assert.equal(row.stableRuns, 0);
  assert.equal(row.inputMedian, null);
  assert.equal(row.inputDelta, null);
  assert.equal(row.alternating, null);
  const current = await ctx.call('PATCH', `profiles/${profile.id}`, {
    baseRevision: profile.configRevision, requestedModel: 'updated'
  });
  assert.ok(current.invalidated.evidence);
  assert.equal((await read(ctx)).items.find(r => r.profileId === profile.id).runs, 0);
});

test('a pinned summary survives sample expiry, legacy pins degrade to behavior only, retired ones fail closed', async t => {
  const ctx = createHarness(t);
  const { profile, reference } = await pin(ctx);
  const id = reference.id;
  const stored = ctx.store.state.references.get(id);
  delete stored.features.inputTotal;
  assert.equal((await read(ctx, id)).reference.inputTotal, 56);
  await batch(ctx, profile);
  ctx.advance(15 * day);
  const expired = await read(ctx, id);
  assert.equal(expired.reference.inputTotal, null);
  assert.equal(expired.items[0].runs, 0);
  ctx.store.state.references.get(id).features.inputTotal = 56;
  assert.equal((await read(ctx, id)).reference.inputTotal, 56);
  await ctx.call('PUT', `profiles/${profile.id}/reference`, { baseRevision: profile.configRevision, runIds: [] });
  await assert.rejects(read(ctx, id), { code: 'invalid_reference' });
  await assert.rejects(read(ctx, randomUUID()), { code: 'invalid_reference' });
  await assert.rejects(read(ctx, 'invalid'), { code: 'invalid_reference' });
  await assert.rejects(ctx.call('GET', 'insights', {}, { key: 'x' }), { code: 'invalid_query' });
});

test('one-way changes, near misses, single outliers and incomplete input do not become signals', () => {
  const alternates = patterns => Boolean(alternatingEvidence(patterns));
  const a = 'AAAAAA';
  const b = 'BBBBBB';
  assert.equal(alternates([a, a, b, b]), false);
  assert.equal(alternates([b, a, a, b]), true);
  assert.equal(alternates([a, a, b, a]), false);
  assert.equal(alternates([a, 'AAABBB', a, 'AAABBB']), false);
  const counts = Array.from({ length: 8 }, () => ({ input: 12 }));
  assert.equal(referenceInput(counts, counts.slice(0, 7)), null);
  for (const input of [0, null, -1, 3, 1.5, Number.MAX_SAFE_INTEGER]) {
    assert.equal(referenceInput(counts, [{ input }, ...counts.slice(1)]), null);
  }
});

test('reference review uses the latest post-pin source batch and never inherits a past success', async t => {
  const ctx = createHarness(t);
  const { profile, reference } = await pin(ctx);
  const first = (await read(ctx, reference.id)).reference;
  assert.equal(first.review, 'not_checked');
  assert.equal(first.reviewAt, null);
  const checkSource = async (response, expected) => {
    const id = await batch(ctx, profile, response);
    const sent = ctx.calls.length;
    const result = await read(ctx, reference.id);
    assert.equal(result.reference.review, expected);
    assert.equal(result.reference.reviewAt, new Date(ctx.store.state.runs.get(id).finishedAt).toISOString());
    assert.equal(result.reference.id, first.id);
    assert.equal(ctx.calls.length, sent);
  };
  await checkSource({}, 'consistent');
  await checkSource({ text: 'C' }, 'drift_candidate');
  await checkSource({ model: 'other' }, 'label_mismatch');
  await checkSource({ model: null }, 'inconclusive');
  await checkSource({ text: 'A' }, 'inconclusive');
  await checkSource({}, 'consistent');
  await checkSource({ text: ' ' }, 'inconclusive');
  ctx.advance(15 * day);
  assert.equal((await read(ctx, reference.id)).reference.review, 'not_checked');
});

test('the breakdown uses the pin’s stable tasks and counts each excluded batch once', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile({ recipe });
  const left = await batch(ctx, profile);
  const right = await batch(ctx, profile);
  ctx.store.state.samples.get(right + ':2').observation.choice = 'C';
  const { reference } = await ctx.call('PUT', `profiles/${profile.id}/reference`, {
    baseRevision: profile.configRevision, runIds: [left, right]
  });
  const channel = await ctx.createProfile({ recipe, name: 'Testing' });
  await batch(ctx, channel);
  await batch(ctx, channel, { text: 'C' });
  const unstable = await batch(ctx, channel);
  ctx.store.state.samples.get(unstable + ':6').observation.choice = 'B';
  await batch(ctx, channel, { text: 'unscorable choice' });
  const outdated = await batch(ctx, channel);
  ctx.store.state.runs.get(outdated).snapshot.evaluatorVersion = 'old';
  await batch(ctx, channel, { text: ' ' });
  const { items } = await read(ctx, reference.id);
  const row = items.find(item => item.profileId === channel.id);
  assert.equal(row.matching, 5);
  assert.equal(row.comparable, 10);
  assert.deepEqual(row.taskAgreement, [1, 2, 4, 5, 6].map(task => ({ task, matching: 1, comparable: 2 })));
  assert.deepEqual(row.excluded, { unavailable: 1, failed: 1, unstable: 1, unscorable: 1 });
  assert.equal(row.stableRuns + Object.values(row.excluded).reduce((sum, count) => sum + count, 0), row.runs);
  assert.deepEqual(row.recent.map(step => step.changedTasks), [[], [1, 2, 4, 5, 6], null, null, null, null]);
  assert.deepEqual(row.recent.map(step => step.exclusion), [null, null, 'unstable', 'unscorable', 'unavailable', 'failed']);
  const noRef = (await read(ctx)).items.find(item => item.profileId === channel.id);
  assert.deepEqual(noRef.taskAgreement, []);
  assert(noRef.recent.every(step => step.changedTasks === null));
});

test('a new pin cannot accept stale versions or reordered tasks and a legacy pin never guesses their token total', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile({ recipe });
  const left = await batch(ctx, profile);
  const right = await batch(ctx, profile);
  const requestPin = () => ctx.call('PUT', `profiles/${profile.id}/reference`, {
    baseRevision: profile.configRevision, runIds: [left, right]
  });
  const oldVersion = ctx.store.state.runs.get(left).snapshot.taskManifestVersion;
  ctx.store.state.runs.get(left).snapshot.taskManifestVersion = 'old';
  await assert.rejects(requestPin(), { code: 'invalid_reference' });
  ctx.store.state.runs.get(left).snapshot.taskManifestVersion = oldVersion;
  ctx.store.state.samples.get(right + ':1').taskId = 'task_2';
  await assert.rejects(requestPin(), { code: 'invalid_reference' });
  ctx.store.state.samples.get(right + ':1').taskId = 'task_1';
  const { reference } = await requestPin();
  delete ctx.store.state.references.get(reference.id).features.inputTotal;
  ctx.store.state.samples.get(right + ':0').taskId = 'task_4';
  assert.equal((await read(ctx, reference.id)).reference.inputTotal, null);
});

test('a legacy pin cannot recover metering from unrelated or incompatible batches', async t => {
  const ctx = createHarness(t);
  const { reference } = await pin(ctx);
  const other = await ctx.createProfile({ recipe });
  const unrelated = await batch(ctx, other);
  const stored = ctx.store.state.references.get(reference.id);
  delete stored.features.inputTotal;
  const [id] = stored.sourceRunIds;
  const original = ctx.store.state.runs.get(id);
  const total = async () => (await read(ctx, reference.id)).reference.inputTotal;
  assert.equal(await total(), 56);
  for (const edit of [
    { bindingRevision: original.bindingRevision + 1 },
    { snapshot: { ...original.snapshot, taskManifestVersion: 'old' } },
    { snapshot: { ...original.snapshot, evaluatorVersion: 'old' } },
    { source: 'scheduled' }, { state: 'failed' }, { sent: 7 }
  ]) {
    ctx.store.state.runs.set(id, { ...original, ...edit });
    assert.equal(await total(), null);
  }
  ctx.store.state.runs.set(id, original);
  stored.sourceRunIds[0] = unrelated;
  assert.equal(await total(), null);
  stored.sourceRunIds[0] = stored.sourceRunIds[1];
  assert.equal(await total(), null);
});

test('a comparison cannot be pinned with expired samples awaiting maintenance or a stale binding', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile({ recipe });
  const ids = [await batch(ctx, profile), await batch(ctx, profile)];
  const request = () => ctx.call('PUT', 'profiles/' + profile.id + '/reference', {
    baseRevision: profile.configRevision, runIds: ids
  });
  const first = ctx.store.state.runs.get(ids[0]);
  first.bindingRevision++;
  await assert.rejects(request(), { code: 'invalid_reference' });
  ctx.store.state.runs.get(ids[0]).bindingRevision--;
  ctx.advance(13 * day);
  await assert.rejects(request(), { code: 'invalid_reference' });
  assert.equal(ctx.store.state.references.size, 0);
});

test('identity channels count only dispatched terminal runs in the window and bound recent details', async t => {
  const ctx = createHarness(t);
  const profile = await ctx.createProfile();
  const id = await batch(ctx, profile);
  const first = ctx.store.state.runs.get(id);
  const eligible = [id];
  for (let i = 1; i <= 13; i++) {
    const next = randomUUID();
    ctx.store.state.runs.set(next, { ...first, id: next, finishedAt: first.finishedAt + i });
    eligible.push(next);
  }
  for (const edit of [
    { state: 'cancelled' }, { state: 'interrupted' }, { state: 'running' },
    { sent: 0 }, { bindingRevision: first.bindingRevision + 1 },
    { queuedAt: ctx.clock - 14 * day - 1 }, { finishedAt: ctx.clock + 1 }
  ]) {
    const next = randomUUID();
    ctx.store.state.runs.set(next, { ...first, id: next, ...edit });
  }
  const item = (await read(ctx)).items[0];
  assert.equal(item.runs, 14);
  assert.equal(item.successful, 14);
  assert.deepEqual(item.recent.map(row => row.id), eligible.slice(-12));
  assert.equal(item.timedRequests, 1);
  assert.equal(item.inputMedian, null);
  assert.equal(item.excluded, null);
  assert.equal(item.patternEvidence, null);
  assert.ok(item.recent.every(row => row.exclusion === null && row.changedTasks === null));
});
