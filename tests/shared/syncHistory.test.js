'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createSyncHistoryTracker, postSyncPayload } = require('../../src/shared/syncPayload');

const frame = {
  deviceId: 'one', periodWindows: { timeZone: 'UTC' },
  trackedClients: ['raven', 'devin-cloud'], today: { totalTokens: 16 }
};
const original = { daily: [{ date: '2026-12-21', tokens: 16 }] };
const changed = { daily: [{ date: '2026-12-21', tokens: 25 }] };
const firstHub = { targetKey: 'https://first.example/api/ingest' };

for (const [field, patch, target] of [
  ['device', { deviceId: 'two' }, firstHub],
  ['Hub', {}, { targetKey: 'https://second.example/api/ingest' }],
  ['calendar', { periodWindows: { timeZone: 'Asia/Shanghai' } }, firstHub],
  ['team opt-out', { trackedClients: ['raven'] }, firstHub],
  ['history opt-out', { historyAvailable: false }, firstHub]
]) {
  test('a failed first upload cannot attach its history after a change of ' + field, () => {
    const tracker = createSyncHistoryTracker();
    tracker.prepare({ ...frame, history: original }, firstHub).handleFailure({ status: 503 });
    const next = tracker.prepare({ ...frame, ...patch }, target);
    assert.equal(Object.hasOwn(next.summary, 'history'), false);
    assert.equal(next.historyOmitted, true);
    next.commitAck();
    assert.equal(tracker.prepare({ ...frame, history: original }, firstHub).historyOmitted, false);
  });
}

test('a failed revision followed by a revert restores the latest explicit document', () => {
  const tracker = createSyncHistoryTracker();
  tracker.prepare({ ...frame, history: original }).commitAck();
  tracker.prepare({ ...frame, history: changed }).handleFailure(new Error('response lost'));
  // The server may have stored the edit before the connection failed.
  const revert = tracker.prepare({ ...frame, history: structuredClone(original) });
  assert.deepEqual(revert.summary.history, original);
  revert.commitAck();
  assert.equal(Object.hasOwn(tracker.prepare(frame).summary, 'history'), false);
});

test('completion from a reset or superseded upload cannot acknowledge another attempt', () => {
  const tracker = createSyncHistoryTracker();
  const first = tracker.prepare({ ...frame, history: original });
  tracker.reset();
  first.commitAck();
  const retry = tracker.prepare({ ...frame, history: original });
  assert.equal(retry.historyOmitted, false);
  const newer = tracker.prepare({ ...frame, history: changed });
  newer.commitAck();
  retry.commitAck();
  const carried = tracker.prepare({ ...frame, history: changed });
  assert.equal(carried.historyOmitted, true);
  tracker.prepare({ ...frame, history: original }).commitAck();
  carried.handleFailure({ status: 401 });
  assert.equal(Object.hasOwn(tracker.prepare(frame).summary, 'history'), false);
});

test('an explicit clear survives a failed request and omissions never extend ACK freshness', () => {
  let now = 25;
  const tracker = createSyncHistoryTracker({ now: () => now, maxAckAgeMs: 50 });
  tracker.prepare({ ...frame, history: original }).commitAck();
  tracker.prepare({ ...frame, history: null }).handleFailure({ statusCode: 500 });
  const retry = tracker.prepare(frame);
  assert.equal(retry.summary.history, null);
  retry.commitAck();
  now += 49;
  const same = tracker.prepare({ ...frame, history: null });
  assert.equal(same.historyOmitted, true);
  same.commitAck();
  now++;
  assert.equal(tracker.prepare({ ...frame, history: null }).summary.history, null);
  assert.equal(Object.hasOwn(frame, 'history'), false);
});

test('an ambiguous delivery followed by a corrected history never replays stale data on the wire', async () => {
  const historyTracker = createSyncHistoryTracker();
  const bodies = [];
  const send = (fields) => postSyncPayload(async (_url, request) => {
    bodies.push(JSON.parse(request.body));
    if (bodies.length === 2) throw new Error('response lost');
    return new Response(null, { status: 204 });
  }, firstHub.targetKey, { summary: { ...frame, ...fields }, historyTracker, gzip: false });
  await send({ history: original });
  await assert.rejects(send({ history: changed }), /response lost/);
  await send({ history: original });
  await send({ today: { totalTokens: 17 } });
  assert.deepEqual(bodies.map((body) => body.history), [original, changed, original, undefined]);
});
