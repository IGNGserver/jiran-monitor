'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  chooseProbes,
  compareFingerprint,
  fingerprintFeatures,
  runModelFingerprintAudit,
  normalizeBaseUrl,
  normalizeCallEvidence,
  stableResponseHash,
  summarizeAudit
} = require('../../src/shared/modelEvidence');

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
});

test('summary reports metadata match without claiming a fingerprint match', () => {
  const result = summarizeAudit([
    { model: 'm', responseHash: 'a', locale: 'en', usage: { input: 10, output: 2 }, error: '' },
    { model: 'm', responseHash: 'b', locale: 'zh-CN', usage: { input: 10, output: 2 }, error: '' }
  ], { claimedModel: 'm' });
  assert.equal(result.verdict, 'metadata_match');
  assert.equal(result.metadataMatch, true);
  assert.equal(result.referenceUsed, false);
});

test('audit uses an OpenAI-compatible endpoint and redacts response text', async () => {
  const calls = [];
  const result = await runModelFingerprintAudit({
    baseUrl: 'https://example.test/v1/', apiKey: 'secret', model: 'm', probeCount: 2, seed: 1,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 200, headers: new Map([['request-id', 'req-1']]), json: async () => ({ model: 'm', choices: [{ message: { content: '1' } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }) };
    }
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://example.test/v1/chat/completions');
  assert.match(calls[0].options.headers.authorization, /Bearer secret/);
  assert.equal(result.audit.verdict, 'metadata_match');
  assert.equal(result.samples[0].response, undefined);
  assert.equal(result.samples[0].requestId, 'req-1');
});

test('client metadata alone cannot verify a response model', () => {
  const call = normalizeCallEvidence({ model: 'x', provider: 'p', requestId: 'id' });
  assert.equal(call.metadataMatch, null);
  assert.equal(call.observedModel, '');
  assert.equal(call.evidence, 'client-record');
  assert.equal(summarizeAudit([{ model: 'alias', responseHash: 'a' }], { claimedModel: 'x' }).verdict, 'metadata_mismatch');
  assert.equal(summarizeAudit([{ error: 'failed' }], { reference: {} }).verdict, 'failed');
});

test('rejects credentials and remote HTTP, stops on HTTP errors and never copies error bodies', async () => {
  for (const url of ['http://example.test', 'https://x:y@example.test', 'https://example.test/?key=x', 'https://example.test/#x']) {
    assert.equal(normalizeBaseUrl(url), '');
  }
  assert.equal(normalizeBaseUrl('http://[::1]:8090/v1'), 'http://[::1]:8090/v1');
  const result = await runModelFingerprintAudit({
    model: 'm', baseUrl: 'https://example.test/path', apiKey: 'secret',
    fetchImpl: async (url, options) => {
      assert.equal(options.redirect, 'error');
      return { status: 401, ok: false, json: async () => ({ error: { message: 'secret' } }) };
    }
  });
  assert.equal(result.samples.length, 1);
  assert.equal(result.samples[0].error, 'HTTP 401');
  assert.doesNotMatch(JSON.stringify(result), /secret|path/);
});

test('empty replies, missing meters and cancellation do not create false positives', async () => {
  const options = { baseUrl: 'https://example.test', model: 'm' };
  const failed = await runModelFingerprintAudit({
    ...options, fetchImpl: async () => ({ ok: true, json: async () => ({ model: 'm', choices: [] }) })
  });
  assert.equal(failed.audit.verdict, 'failed');
  const features = fingerprintFeatures(chooseProbes(8).map(p => ({ probeId: p.id, responseHash: 'x' })));
  assert.equal(compareFingerprint(features, features).verdict, 'inconclusive');
  const controller = new AbortController();
  let requests = 0;
  await assert.rejects(runModelFingerprintAudit({
    ...options, signal: controller.signal, fetchImpl: async () => {
      requests++;
      controller.abort();
      throw new Error('aborted');
    }
  }), { name: 'AbortError' });
  assert.equal(requests, 1);
});
