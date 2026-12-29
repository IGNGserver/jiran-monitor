'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');
const { createSseRecovery } = require('../../src/shared-ui/core/sseRecovery.js');

test('short connections back off even after a snapshot and sustained live data resets the delay', () => {
  let at = 0;
  const retry = createSseRecovery({ now: () => at, random: () => 0.5 });
  assert.equal(retry.disconnected(), 1000);
  assert.equal(retry.disconnected(), 2000);
  retry.received();
  assert.equal(retry.attempt, 0, 'the first useful snapshot is live');
  at += 500;
  assert.equal(retry.disconnected(), 4000);
  assert.equal(retry.attempt, 3);
  for (let i = 0; i < 20; i++) {
    const wait = retry.disconnected();
    assert.ok(wait >= 8000 && wait <= 30_000);
  }
  retry.received();
  at += 10_001;
  assert.equal(retry.disconnected(), 1000);
  retry.reset();
  assert.equal(retry.attempt, 0);
});

test('SSE respects seconds and dates, bounds a bad retry hint and slows denied credentials', () => {
  const at = Date.UTC(2026, 6, 1);
  const retry = createSseRecovery({ now: () => at, random: () => 0 });
  assert.equal(retry.disconnected({ retryAfter: 'invalid' }), 800);
  assert.equal(retry.disconnected({ status: 503, retryAfter: '30' }), 30_000);
  assert.equal(retry.disconnected({ status: 429, retryAfter: new Date(at + 80_000).toUTCString() }), 80_000);
  assert.equal(retry.disconnected({ retryAfter: '86400' }), 300_000);
  assert.equal(retry.disconnected({ status: 401 }), 30_000);
});

test('one fallback survives socket retries, never overlaps and retires on a live frame', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const jobs = [];
  const recovery = createSseRecovery({
    poll: async (options) => new Promise((resolve) => jobs.push({ ...options, resolve }))
  });
  t.after(() => recovery.reset());
  for (let i = 0; i < 6; i++) {
    recovery.disconnected();
    t.mock.timers.tick(10_000);
  }
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].isCurrent(), true);
  recovery.disconnected();
  t.mock.timers.tick(120_000);
  assert.equal(jobs.length, 1);
  recovery.received();
  assert.equal(jobs[0].signal.aborted, true);
  assert.equal(jobs[0].isCurrent(), false);
  recovery.disconnected();
  jobs[0].resolve();
  await tick();
  t.mock.timers.tick(60_000);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[1].isCurrent(), true);
  recovery.reset();
  jobs[1].resolve();
  await tick();
  t.mock.timers.tick(180_000);
  assert.equal(jobs.length, 2);
});

test('a poll timer honors a later Retry-After and stops when access is denied', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const calls = [];
  const recovery = createSseRecovery({
    firstPollMs: 8_000,
    poll: () => { calls.push(Date.now()); throw new Error('offline'); }
  });
  t.after(() => recovery.reset());
  recovery.disconnected();
  t.mock.timers.tick(5000);
  recovery.disconnected({ status: 503, retryAfter: '45' });
  t.mock.timers.tick(3000);
  t.mock.timers.tick(41_999);
  assert.deepEqual(calls, []);
  t.mock.timers.tick(1);
  assert.deepEqual(calls, [50_000]);
  await tick();
  t.mock.timers.tick(60_000);
  assert.deepEqual(calls, [50_000, 110_000]);
  recovery.disconnected({ status: 403 });
  t.mock.timers.tick(180_000);
  assert.equal(calls.length, 2);
});
