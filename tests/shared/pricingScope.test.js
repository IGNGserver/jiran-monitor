'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  normalizePricingScope,
  pricingCandidateScopes,
  pricingScopeKey,
  pricingScopeValidationError,
  pricingScopesFromDeviceSnapshot
} = require('../../src/shared/pricingScope');

test('normalizePricingScope trims scope fields, accepts snake_case and null values', () => {
  assert.deepEqual(normalizePricingScope({
    model: ' gpt-5 ',
    device_id: ' dev-a ',
    client: null,
    provider: undefined
  }), { model: 'gpt-5', deviceId: 'dev-a', client: '', provider: '' });
  assert.deepEqual(normalizePricingScope(' gpt-5 '), {
    model: 'gpt-5', deviceId: '', client: '', provider: ''
  });
  assert.deepEqual(normalizePricingScope({ model: 'constructor', deviceId: '__proto__' }), {
    model: '', deviceId: '', client: '', provider: ''
  });
  assert.equal(pricingScopeKey({ model: 'gpt-5', provider: null }), JSON.stringify(['gpt-5', '', '', '']));
});

test('pricingScopeValidationError enforces required model and column lengths', () => {
  assert.equal(pricingScopeValidationError({ model: '   ' })?.error, 'model_required');
  assert.equal(pricingScopeValidationError({ model: 'm'.repeat(256) })?.field, 'model');
  assert.equal(pricingScopeValidationError({ model: 'm', deviceId: 'd'.repeat(192) })?.field, 'deviceId');
  assert.equal(pricingScopeValidationError({ model: 'm', client: 'c'.repeat(101) })?.field, 'client');
  assert.equal(pricingScopeValidationError({ model: 'm', provider: 'p'.repeat(256) })?.field, 'provider');
  assert.equal(pricingScopeValidationError({ model: 'm', deviceId: 'd'.repeat(191), client: 'c'.repeat(100), provider: 'p'.repeat(255) }), null);
});

test('pricingCandidateScopes orders the five precedence tiers and dedupes wildcards', () => {
  const scopes = pricingCandidateScopes('dev-a', {
    model: 'gpt-5', client: 'codex', provider: 'openai'
  });
  assert.deepEqual(scopes, [
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' },
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: '' },
    { model: 'gpt-5', deviceId: '', client: '', provider: 'openai' },
    { model: 'gpt-5', deviceId: '', client: 'codex', provider: '' },
    { model: 'gpt-5', deviceId: '', client: '', provider: '' }
  ]);

  // A NULL/missing event provider is the empty wildcard: provider-specific
  // rules are skipped rather than matched, and duplicate tiers collapse.
  assert.deepEqual(
    pricingCandidateScopes('dev-a', { model: 'gpt-5', client: 'codex', provider: null }),
    [
      { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: '' },
      { model: 'gpt-5', deviceId: '', client: '', provider: '' },
      { model: 'gpt-5', deviceId: '', client: 'codex', provider: '' }
    ]
  );
  assert.deepEqual(pricingCandidateScopes('dev-a', { model: '' }), []);
});

test('pricingScopesFromDeviceSnapshot observes clientModels and single-provider sessions', () => {
  const scopes = pricingScopesFromDeviceSnapshot({
    deviceId: 'dev-a',
    periods: {
      allTime: {
        clientModels: { codex: { 'gpt-5': 10, '': 5 } },
        sessions: {
          one: { client: 'claude', providers: { anthropic: 10 }, models: { 'claude-x': 10 } },
          mixed: { client: 'codex', providers: { openai: 4, azure: 6 }, models: { 'gpt-4o': 10 } },
          none: { client: 'kimi', models: { 'k2': 10 } }
        }
      },
      today: {
        clientModels: { gemini: { 'gemini-pro': 3 } }
      }
    }
  });
  const keys = scopes.map(pricingScopeKey).sort();
  assert.deepEqual(keys, [
    pricingScopeKey({ deviceId: 'dev-a', client: 'claude', provider: 'anthropic', model: 'claude-x' }),
    pricingScopeKey({ deviceId: 'dev-a', client: 'codex', provider: '', model: 'gpt-4o' }),
    pricingScopeKey({ deviceId: 'dev-a', client: 'codex', provider: '', model: 'gpt-5' }),
    pricingScopeKey({ deviceId: 'dev-a', client: 'gemini', provider: '', model: 'gemini-pro' }),
    pricingScopeKey({ deviceId: 'dev-a', client: 'kimi', provider: '', model: 'k2' })
  ].sort());
  assert.deepEqual(pricingScopesFromDeviceSnapshot({ periods: {} }), []);
});
