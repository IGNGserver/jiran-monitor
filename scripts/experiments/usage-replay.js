#!/usr/bin/env node
'use strict';

// Offline only. Explicit path to a locally built addon, synthetic fixtures,
// no fallback to installed modules, user directories or live collectors.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { applySyncSummaryTransform } = require('../../src/shared/syncSummary');
const { performance } = require('node:perf_hooks');
const { serialize } = require('node:v8');
const { distribution, makeFixture } = require('../benchmark-hub-resources');
const usage = require('../../src/shared/usage');
const { createLocalProjection, shareSessionRows } = require('../../src/electron/collectorProjection');

const check = process.argv.includes('--check');
const addon = require(path.resolve(process.argv[2]));
const results = [];
const baseline = process.argv.indexOf('--baseline');
const previous = baseline > 0 ? require(path.resolve(process.argv[baseline + 1], 'src/shared/usage.js')) : null;
const { createSessionAggregates } = require('../../src/hub/sessionAggregates');

function compare(name, left, right, validate = assert.deepStrictEqual) {
  validate(right(), left());
  if (check) return;
  const samples = [[], []];
  for (let i = 0; i < 25; i++) {
    for (const index of i % 2 ? [1, 0] : [0, 1]) {
      const start = performance.now();
      [left, right][index]();
      if (i >= 4) samples[index].push(performance.now() - start);
    }
  }
  results.push({ name, medianMs: samples.map(times => distribution(times).p50) });
}

function merged(batch) {
  const output = JSON.parse(addon.mergeBatch(JSON.stringify(batch)));
  for (const map of output) for (const row of Object.values(map)) usage.roundSession(row);
  return output;
}

for (const devices of [2, 10, 50]) {
  for (const shared of [0, 8]) {
    const input = makeFixture({ devices, shared });
    if (shared) {
      for (const [i, device] of input.entries()) {
        const session = device.today.sessions['codex:shared-0'];
        if (i === 0) session.archived = true;
        if (i === 1) session.estimated = true;
        session.projectId = '项目-' + i;
        session.credits = 0.0000015;
        session.modelCredits = { 'bench-model': session.credits };
      }
    }
    const records = input.map(row => usage.normalizeDeviceRecord(row));
    const batch = usage.PERIODS.map(name => records.map(record => record.periods[name].sessions));
    const before = JSON.stringify(batch);
    if (previous) {
      // Hold normalization, non-session counters and presence constant.
      const aggregate = api => {
        const result = api.aggregateDevices(records, 60000, Date.parse(input[0].updatedAt), { normalized: true });
        delete result.updatedAt;
        return result;
      };
      compare('full-js-' + devices + '-' + shared, () => aggregate(previous), () => aggregate(usage));
    }
    compare('merge-' + devices + '-' + shared,
      () => batch.map(maps => usage.aggregateSessionMaps(maps).sessions),
      () => merged(batch));
    const key = Object.keys(batch[0][0])[0];
    compare('one-key-' + devices + '-' + shared,
      () => batch.map(maps => usage.aggregateSessionMaps(maps, [key]).sessions),
      () => merged(batch.map(maps => maps.map(map => Object.hasOwn(map, key) ? { [key]: map[key] } : {}))));
    const index = createSessionAggregates({ periodHits: 0, periodBuilds: 0, foldedKeys: 0, foldedRows: 0, reusedKeys: 0 });
    const windows = '1'.repeat(devices);
    index.read('today', records, windows);
    const old = batch[0][0];
    const changed = { ...old, [key]: { ...old[key], messageCount: old[key].messageCount + 1 } };
    let last = old;
    const update = () => {
      const current = last === old ? changed : old;
      index.changed('today', last, current);
      last = current;
      records[0].periods.today.sessions = current;
      return index.read('today', records, windows);
    };
    compare('period-vs-incremental-' + devices + '-' + shared,
      () => usage.aggregateSessionMaps([changed, ...batch[0].slice(1)]).sessions, update);
    records[0].periods.today.sessions = old;
    assert.equal(JSON.stringify(batch), before);
  }
}

// Use identical bytes for both readers. Compare all fields the prototype
// implements, including all public period counters, sparse meters and sessions.
const batch = {
  monthStart: '2027-01-01T00:00:00.000Z',
  todayStart: '2027-01-02T00:00:00.000Z',
  until: '2027-01-03T00:00:00.000Z',
  messages: Array.from({ length: check ? 64 : 6000 }, (_, i) => ({
    client: i % 2 ? 'codex' : 'claude', sessionId: 's-' + i % 206,
    model: 'bench-model', provider: 'offline', projectId: 'repo', projectLabel: '项目',
    timestamp: new Date(Date.parse('2026-12-31T00:00:00Z') + i % 3 * 86400000 + i % 7 * 1000).toISOString(),
    input: 20, output: 4, reasoning: 1, cacheRead: 2, cacheWrite: 3,
    costUsd: i % 2 ? 0.000123 : 0, credits: i % 2 ? 0 : 0.25, messageCount: 1
  }))
};
const bytes = JSON.stringify(batch);
function collectJS(value) {
  const input = JSON.parse(value);
  return [input.todayStart, input.monthStart, ''].map(start =>
    usage.extractUsageFromTokscale(input.messages.filter(m => m.timestamp >= start && m.timestamp < input.until)));
}

function finishPeriod(data) {
  const period = Object.assign(usage.emptyPeriod(), data);
  for (const client of Object.keys(period.clients)) {
    const credits = period.clientCredits[client];
    period.clientMeasurements[client] = {
      tokens: 'exact', costUsd: 'exact',
      ...(credits ? { meters: { credits: { value: credits, provenance: 'exact' } } } : {})
    };
  }
  return period;
}
function collectRust(value) {
  return JSON.parse(addon.collectBatch(value)).map(finishPeriod);
}
const jsReport = data => usage.extractUsageFromTokscale(JSON.parse(data));
const nativeReport = data => finishPeriod(JSON.parse(addon.collectReport(data)));
const grouped = { groupBy: 'client,session,model', entries: [
  { client: 'claude', mergedClients: null, sessionId: 'offline', model: 'claude-sonnet-4-5', provider: 'anthropic',
    input: 60, output: 15, cacheRead: 6, cacheWrite: 9, reasoning: 0, messageCount: 3, cost: 0.00044055,
    performance: { totalDurationMs: 0 } }
] };
assert.deepStrictEqual(nativeReport(JSON.stringify(grouped)), jsReport(JSON.stringify(grouped)));
grouped.entries[0].performance.totalDurationMs = 100;
assert.throws(() => nativeReport(JSON.stringify(grouped)));
compare('collect', () => collectJS(bytes), () => collectRust(bytes));

// If scratch is provided, include a real file read on each pass. The measured
// path ends at a structured-cloned renderer frame plus a session detail page.
if (!check) {
  const scratch = process.env.BUILD_SCRATCH_ROOT;
  if (!scratch) throw new Error('Set BUILD_SCRATCH_ROOT to local scratch storage');
  const folder = fs.mkdtempSync(path.join(scratch, 'jiran-offline-'));
  const report = path.join(folder, 'messages.json');
  try {
    fs.writeFileSync(report, bytes, { flag: 'wx', mode: 0o600 });
    const read = () => fs.readFileSync(report, 'utf8');
    const parse = () => JSON.parse(read());
    const complete = ([today, month, allTime]) => {
      const updatedAt = '2027-01-02T12:00:00.000Z';
      const frame = applySyncSummaryTransform({ deviceId: 'offline', updatedAt, receivedAt: updatedAt, today, month, allTime },
        { timeZone: 'UTC', now: new Date(updatedAt), sessionUsageArchive: {} });
      const device = structuredClone(shareSessionRows(frame));
      const stats = usage.aggregateDevices([device], Infinity, Date.parse(updatedAt));
      stats.updatedAt = updatedAt;
      return structuredClone([createLocalProjection().project(stats), stats.periods.today.sessions]);
    };
    compare('read-vs-read-and-parse', read, parse, (parsed, source) => assert.deepStrictEqual(parsed, JSON.parse(source)));
    compare('file-to-snapshot', () => complete(collectJS(read())), () => complete(collectRust(read())));
    const cli = process.argv.indexOf('--tokscale');
    if (cli > 0) {
      const { scanReports } = require('./tokscale-replay');
      const { reports, timings } = scanReports(path.resolve(process.argv[cli + 1]), folder);
      results.push({ name: 'tokscale', timings, reportBytes: reports.map(value => Buffer.byteLength(value)) });
      compare('grouped-reports', () => reports.map(jsReport), () => reports.map(nativeReport));
      compare('grouped-to-snapshot', () => complete(reports.map(jsReport)), () => complete(reports.map(nativeReport)));
    }
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
assert.throws(() => addon.collectBatch(JSON.stringify({ ...batch, todayStart: batch.until })));
assert.throws(() => addon.mergeBatch('[[{"bad":{}}]]'));

for (const same of [true, false]) {
  const [frame] = makeFixture({ sessions: 1000 });
  if (!same) {
    for (const [i, name] of usage.PERIODS.entries()) {
      for (const row of Object.values(frame[name].sessions)) row.messageCount += i;
    }
  }
  compare('host-' + same, () => structuredClone(frame), () => structuredClone(shareSessionRows(frame)));
  const stats = usage.aggregateDevices([frame], Infinity, Date.parse(frame.updatedAt));
  const projection = createLocalProjection();
  const compact = () => projection.project({ ...stats });
  compare('renderer-' + same, () => structuredClone(stats), () => structuredClone(compact()),
    (summary, full) => assert.deepStrictEqual(structuredClone(projection.detail(summary.localSessionRevision)), full));
  results.push({ same, hostBytes: [frame, shareSessionRows(frame)].map(x => serialize(x).length),
    rendererBytes: [stats, compact()].map(x => serialize(x).length) });
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, check, results }, null, 2));
