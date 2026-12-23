'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  chooseProbes,
  compareFingerprint,
  fingerprintFeatures,
  normalizeBaseUrl,
  normalizeCallEvidence,
  stableResponseHash
} = require('../../src/shared/modelEvidence');
const shared = require('../../src/shared/modelEvidence');

test('legacy active audit entry points are retired from shared model evidence', () => {
  for (const name of ['runModelFingerprintAudit', 'summarizeAudit', 'normalizeSample']) {
    assert.equal(Object.hasOwn(shared, name), false, `${name} must be removed`);
  }
  const source = require('node:fs').readFileSync(require.resolve('../../src/shared/modelEvidence'), 'utf8');
  assert.doesNotMatch(source, /\bfetch\s*\(|AbortSignal\.timeout|headers\.authorization|\/chat\/completions/);
});

test('probe selection is bounded and deterministic for a seed', () => {
  assert.equal(chooseProbes(0, 7).length, 1);
  assert.equal(chooseProbes(100, 7).length, 40);
  assert.deepEqual(chooseProbes(8, 7), chooseProbes(8, 7));
  assert.notDeepEqual(chooseProbes(8, 7), chooseProbes(8, 8));
});

test('response hashes are stable and raw text is not required for features', () => {
  assert.equal(stableResponseHash(' Blue '), stableResponseHash('blue'));
  const features = fingerprintFeatures([
    { responseHash: 'a', model: 'm', locale: 'en', usage: { input: 10, output: 2 } },
    { responseHash: 'a', model: 'm', locale: 'zh-CN', usage: { input: 20, output: 4 } }
  ]);
  assert.equal(features.sampleCount, 2);
  assert.equal(features.inputMean, 15);
  assert.equal(features.outputMean, 3);
});

test('reference comparison separates match and anomaly', () => {
  const features = (hash, count = 8, input = 10) => fingerprintFeatures(chooseProbes(count).map(probe => ({
    probeId: probe.id, responseHash: hash, usage: { input }
  })));
  const same = features('a');
  assert.equal(compareFingerprint(features('a', 7), same).verdict, 'inconclusive');
  assert.equal(compareFingerprint(features('a', 8, 30), same).verdict, 'anomaly');
  assert.equal(compareFingerprint(same, same).verdict, 'match');
  const far = features('z');
  assert.equal(compareFingerprint(far, same).verdict, 'anomaly');
});

test('call evidence normalizes provider metadata without inventing a model', () => {
  assert.deepEqual(normalizeCallEvidence({ source: 'claude-code', model: 'm', responseModel: 'm', request_id: 'req-1' }), {
    source: 'claude-code', declaredModel: 'm', observedModel: 'm', provider: '', requestId: 'req-1',
    clientRequestId: '', systemFingerprint: '', effort: '', evidence: 'provider-metadata', metadataMatch: true
  });
  assert.equal(normalizeCallEvidence({ source: 'codex' }).evidence, 'client-record');
  assert.equal(normalizeBaseUrl('https://gateway.example/v1/'), 'https://gateway.example/v1');
  assert.equal(normalizeBaseUrl('http://example.com/v1'), '');
});
