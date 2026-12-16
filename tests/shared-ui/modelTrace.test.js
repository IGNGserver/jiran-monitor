'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTrace, filteredTraceModels } = require('../../src/shared-ui/core/modelTrace');
const { normalizeCallEvidence, fingerprintFeatures, chooseProbes, compareFingerprint } = require('../../src/shared/modelEvidence');

const now = new Date(2026, 11, 16, 16);
const day = 86400000;
function record(at, fields = {}) {
  return { client: 'codex', sessionId: 's', exchange: 8, at, ...normalizeCallEvidence({ model: 'm', ...fields }) };
}
const period = { models: { m: 99 }, sessions: { 'device:codex:s': { client: 'codex', sessionId: 's', models: { m: 99 } } } };
function state() {
  return { prefs: { period: 'today' }, desktopSettings: { hubMode: 'local' }, modelEvidenceAvailable: true,
    monitor: { enabled: true, aliases: [], days: 30, runs: [], records: [
      record(+now - 100, { responseModel: 'alias', systemFingerprint: 'fp2' }),
      record(+now - 200, { responseModel: 'alias', systemFingerprint: 'fp2' }),
      record(+now - 300, { responseModel: 'm', systemFingerprint: 'fp1' }),
      record(+now - 500), record(+now - day, { responseModel: 'm' }), record(+now - day * 3)
    ] } };
}

test('count comparable calls once, preserve unknowns, group changes and keep original question numbers', () => {
  const local = state();
  const trace = buildTrace(local, period, now);
  const model = trace.models.get('m');
  assert.equal(model.compared, 3);
  assert.equal(model.differences.length, 2);
  assert.equal(model.affected, 1);
  assert.equal(model.rows.length, 4);
  assert.equal(model.rows[0].sessionKey, 'device:codex:s');
  assert.equal(trace.events.length, 1);
  assert.equal(trace.events[0].changed, true);
  assert.equal(trace.session({ client: 'codex', sessionId: 's' })[0].exchange, 8);
  assert.equal(trace.session({ client: 'claude', sessionId: 's' }).length, 0);
  assert.equal(buildTrace(local, period, now), trace);
  local.monitor = { ...local.monitor, aliases: [model.rows[0].aliasKey] };
  const accepted = buildTrace(local, period, now).models.get('m');
  assert.equal(accepted.differences.length, 0);
  assert.equal(accepted.status, 'changed');
  assert.equal(accepted.rows[0].observedModel, 'alias');
  assert.equal(period.models.m, 99);
});

test('a response-billed model keeps its navigation target and both recorded names', () => {
  const local = state();
  local.monitor.records = [record(+now - 100, { model: 'requested', responseModel: 'm' })];
  const trace = buildTrace(local, period, now);
  const row = trace.models.get('m').rows[0];
  assert.equal(row.model, 'm');
  assert.equal(row.declaredModel, 'requested');
  assert.equal(row.observedModel, 'm');
  assert.equal(trace.events[0].model, 'm');
  const models = [{ key: 'other' }, { key: 'm' }];
  assert.deepEqual(filteredTraceModels({ trace, traceOnly: true }, models), [models[1]]);
  assert.equal(filteredTraceModels({ trace, traceOnly: false }, models), models);
});

test('scopes, charts, aliases and local mode stay independent', () => {
  const local = state();
  local.prefs.period = 'yesterday';
  assert.equal(buildTrace(local, period, now).models.get('m').rows.length, 1);
  local.prefs.period = 'week';
  assert.equal(buildTrace(local, period, now).models.get('m').rows.length, 5);
  local.customRange = { kind: 'custom', from: +now - 310, to: +now - 290 };
  assert.equal(buildTrace(local, period, now).models.get('m').status, 'same');
  const chart = buildTrace(local, period, now, [{ date: '2026-12-16' }]);
  assert.equal(chart.models.get('m').rows.length, 4);
  local.prefs.analysisClient = 'claude';
  assert.equal(buildTrace(local, period, now).models.size, 0);
  local.desktopSettings.hubMode = 'client';
  assert.equal(buildTrace(local, period, now), null);
});

test('an authorized route deviation never rewrites local calls or fabricates a session', () => {
  const local = state();
  local.monitor.runs.push({ confirmed: true, model: 'm', createdAt: now.toISOString(), route: 'r' });
  local.monitor.records = [record(+now - 300)];
  const trace = buildTrace(local, period, now);
  assert.equal(trace.models.get('m').confirmed, true);
  assert.equal(trace.models.get('m').compared, 0);
  assert.equal(trace.events[0].sessionKey, undefined);
  assert.equal(trace.models.get('m').rows[0].route, undefined);
});

test('within-run response variation makes a behavioral comparison inconclusive', () => {
  const features = hashes => fingerprintFeatures(hashes.flatMap(responseHash => chooseProbes(8)
    .map(({ id }) => ({ probeId: id, responseHash, usage: { input: 5 } }))));
  assert.equal(compareFingerprint(features(['a', 'b']), features(['c', 'c'])).verdict, 'inconclusive');
});
