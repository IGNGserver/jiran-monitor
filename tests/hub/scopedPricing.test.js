'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { createHub } = require('../../src/hub/server');
const { createRepository } = require('../../src/hub/repository');
const { pricingScopeKey } = require('../../src/shared/pricingScope');
const { MemoryRepository } = require('./memory-repository');

function createMemoryHub(options = {}) {
  const repository = options.repository || new MemoryRepository();
  return {
    repository,
    hub: createHub({
      port: 0, host: '127.0.0.1', secret: '', repository,
      logger: { error() {}, warn() {} }, ...options
    })
  };
}

function priceSet(inputPricePerMillion) {
  return {
    inputPricePerMillion,
    outputPricePerMillion: 0,
    cacheReadPricePerMillion: 0,
    cacheWritePricePerMillion: 0
  };
}

function scopedPayload({
  deviceId = 'dev-a',
  client = 'codex',
  provider = 'openai',
  model = 'gpt-5',
  tokens = 1_000_000,
  costUsd = 0.75,
  updatedAt = '2026-12-22T00:00:00.000Z',
  history = null
} = {}) {
  const allTime = {
    totalTokens: tokens,
    costUsd,
    clients: { [client]: tokens },
    clientCosts: { [client]: costUsd },
    models: { [model]: tokens },
    modelCosts: { [model]: costUsd },
    clientModels: { [client]: { [model]: tokens } },
    clientModelCosts: { [client]: { [model]: costUsd } }
  };
  if (provider !== null) {
    allTime.sessions = {
      [`${client}:s1`]: {
        client,
        sessionId: 's1',
        totalTokens: tokens,
        inputTokens: tokens,
        models: { [model]: tokens },
        modelCosts: { [model]: costUsd },
        ...(provider ? { providers: { [provider]: tokens } } : {}),
        lastUsedAt: updatedAt,
        startedAt: updatedAt
      }
    };
  }
  return {
    deviceId,
    hostname: 'host',
    platform: 'linux',
    updatedAt,
    allTime,
    today: { totalTokens: tokens },
    month: { totalTokens: tokens },
    ...(history ? { history } : {})
  };
}

const TIERS = [
  { price: 1, scope: { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' } },
  { price: 2, scope: { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: '' } },
  { price: 3, scope: { model: 'gpt-5', deviceId: '', client: '', provider: 'openai' } },
  { price: 4, scope: { model: 'gpt-5', deviceId: '', client: 'codex', provider: '' } },
  { price: 5, scope: { model: 'gpt-5', deviceId: '', client: '', provider: '' } }
];

test('ingest resolves manual pricing with the five-tier scope precedence', async () => {
  for (let start = 0; start < TIERS.length; start += 1) {
    const { hub, repository } = createMemoryHub();
    for (const tier of TIERS.slice(start)) {
      await hub.setScopedPricing(tier.scope, priceSet(tier.price));
    }
    await hub.ingest(scopedPayload());
    const event = repository.events.at(-1);
    assert.equal(event.pricingSource, 'manual', `tier ${start + 1} source`);
    assert.equal(event.priceInputPerMillion, TIERS[start].price, `tier ${start + 1} rule wins`);
    assert.equal(event.costUsd, TIERS[start].price, `tier ${start + 1} cost`);
  }
});

test('unmatched pricing falls back to the payload cost instead of zeroing', async () => {
  const { hub, repository } = createMemoryHub();
  await hub.setScopedPricing({ model: 'other-model' }, priceSet(9));
  await hub.ingest(scopedPayload({ costUsd: 0.75 }));
  const event = repository.events.at(-1);
  assert.equal(event.pricingSource, 'payload_fallback');
  assert.equal(event.priceInputPerMillion, null);
  assert.equal(event.priceOutputPerMillion, null);
  assert.equal(event.priceCacheReadPerMillion, null);
  assert.equal(event.priceCacheWritePerMillion, null);
  assert.equal(event.costUsd, 0.75);
});

test('empty scope fields are wildcards and a NULL provider skips provider-specific rules', async () => {
  // Provider-specific rules cannot match an event whose provider is NULL.
  let context = createMemoryHub();
  await context.hub.setScopedPricing(
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' },
    priceSet(1)
  );
  await context.hub.setScopedPricing(
    { model: 'gpt-5', deviceId: '', client: '', provider: 'openai' },
    priceSet(3)
  );
  await context.hub.ingest(scopedPayload({ provider: null, costUsd: 0.6 }));
  let event = context.repository.events.at(-1);
  assert.equal(event.pricingSource, 'payload_fallback');
  assert.equal(event.costUsd, 0.6);

  // A provider-wildcard rule at tier 2 still matches the NULL-provider event.
  context = createMemoryHub();
  await context.hub.setScopedPricing(
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: '' },
    priceSet(2)
  );
  await context.hub.setScopedPricing(
    { model: 'gpt-5', deviceId: '', client: 'codex', provider: '' },
    priceSet(4)
  );
  await context.hub.ingest(scopedPayload({ provider: null }));
  event = context.repository.events.at(-1);
  assert.equal(event.priceInputPerMillion, 2);

  // A provider-specific rule for another provider falls through to the global rule.
  context = createMemoryHub();
  await context.hub.setScopedPricing(
    { model: 'gpt-5', deviceId: '', client: '', provider: 'anthropic' },
    priceSet(3)
  );
  await context.hub.setScopedPricing(
    { model: 'gpt-5', deviceId: '', client: '', provider: '' },
    priceSet(5)
  );
  await context.hub.ingest(scopedPayload({ provider: 'openai' }));
  event = context.repository.events.at(-1);
  assert.equal(event.priceInputPerMillion, 5);
});

test('pricing cache keys on the composite scope and price writes clear it', async () => {
  const repository = new MemoryRepository();
  const calls = [];
  const original = repository.getPricing.bind(repository);
  repository.getPricing = async (scopes) => {
    calls.push(scopes);
    return original(scopes);
  };
  const { hub } = createMemoryHub({ repository });
  await hub.setScopedPricing(
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' },
    priceSet(1)
  );
  await hub.setScopedPricing(
    { model: 'gpt-5', deviceId: 'dev-b', client: 'codex', provider: 'openai' },
    priceSet(2)
  );
  await hub.setScopedPricing({ model: 'gpt-5' }, priceSet(9));
  await hub.ingest(scopedPayload({ deviceId: 'dev-a' }));
  await hub.ingest(scopedPayload({ deviceId: 'dev-b', updatedAt: '2026-12-22T00:00:01.000Z' }));
  assert.equal(repository.events[0].costUsd, 1);
  assert.equal(repository.events[1].costUsd, 2, 'two devices sharing a model must not share a cached rule');
  assert.equal(calls.length, 2);
  assert.ok(calls[0].some((scope) => scope.deviceId === 'dev-a'));
  assert.ok(calls[1].every((scope) => scope.model === 'gpt-5'));
  assert.deepEqual(calls[1].map(pricingScopeKey).sort(), [
    pricingScopeKey({ model: 'gpt-5', deviceId: 'dev-b', client: 'codex', provider: 'openai' }),
    pricingScopeKey({ model: 'gpt-5', deviceId: 'dev-b', client: 'codex', provider: '' })
  ].sort());

  await hub.setScopedPricing(
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' },
    priceSet(3)
  );
  const before = calls.length;
  await hub.ingest(scopedPayload({ deviceId: 'dev-a', tokens: 2_000_000, updatedAt: '2026-12-22T00:00:02.000Z' }));
  assert.equal(calls.length, before + 1);
  assert.equal(repository.events.at(-1).priceInputPerMillion, 3);
  assert.equal(repository.events.at(-1).costUsd, 3);
});

test('GET /api/pricing lists manual rules only and legacy upstream rows stay inert', async () => {
  const repository = new MemoryRepository();
  const { hub } = createMemoryHub({ repository });
  await repository.upsertPricing({ model: 'gpt-5' }, priceSet(7), 'tokscale_upstream');
  await repository.upsertPricing(
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' },
    priceSet(8),
    'tokscale_upstream'
  );
  await repository.upsertPricing({ model: 'legacy-model' }, priceSet(7), 'tokscale_upstream');
  await hub.setScopedPricing({ model: 'gpt-5', deviceId: '', client: 'codex', provider: '' }, priceSet(2));
  await hub.start();
  try {
    const { port } = hub.server.address();
    const listed = await (await fetch(`http://127.0.0.1:${port}/api/pricing`)).json();
    assert.equal(listed.pricing.length, 1);
    assert.equal(listed.pricing[0].model, 'gpt-5');
    assert.equal(listed.pricing[0].deviceId, '');
    assert.equal(listed.pricing[0].client, 'codex');
    assert.equal(listed.pricing[0].provider, '');
    assert.equal(listed.pricing[0].source, 'manual');

    await hub.ingest(scopedPayload({ deviceId: 'dev-a' }));
    assert.equal(repository.events.at(-1).priceInputPerMillion, 2, 'legacy upstream rows never win over manual rules');

    await hub.ingest(scopedPayload({
      deviceId: 'dev-x', model: 'legacy-model', tokens: 1_000_000, costUsd: 0.42
    }));
    const event = repository.events.at(-1);
    assert.equal(event.pricingSource, 'payload_fallback');
    assert.equal(event.costUsd, 0.42);
  } finally {
    await hub.stop();
  }
});

test('scoped pricing API supports suggestions, upsert, delete and removed upstream routes return 404', async () => {
  const repository = new MemoryRepository();
  const { hub } = createMemoryHub({ repository, adminSecret: 'pricing-secret' });
  await hub.start();
  try {
    const { port } = hub.server.address();
    const base = `http://127.0.0.1:${port}`;
    const headers = {
      authorization: 'Bearer pricing-secret',
      'content-type': 'application/json'
    };
    const readHeaders = { authorization: headers.authorization };
    await hub.ingest(scopedPayload({
      deviceId: 'dev-a',
      updatedAt: '2026-12-22T00:00:00.000Z',
      history: {
        daily: [{
          date: '2026-12-22',
          facts: [{
            client: 'claude', model: 'claude-x', provider: 'anthropic',
            tokens: 1000, cost: 0.01, messages: 1, provenance: 'exact'
          }]
        }]
      }
    }));

    const suggestionsResponse = await fetch(`${base}/api/pricing/suggestions`, { headers: readHeaders });
    assert.equal(suggestionsResponse.status, 200);
    const { suggestions } = await suggestionsResponse.json();
    const suggestionKeys = suggestions.map(pricingScopeKey);
    assert.ok(suggestionKeys.includes(pricingScopeKey({
      deviceId: 'dev-a', client: 'codex', provider: 'openai', model: 'gpt-5'
    })), 'usage event tuple is suggested');
    assert.ok(suggestionKeys.includes(pricingScopeKey({
      deviceId: 'dev-a', client: 'codex', provider: '', model: 'gpt-5'
    })), 'device snapshot client/models tuple is suggested');
    assert.ok(suggestionKeys.includes(pricingScopeKey({
      deviceId: 'dev-a', client: 'claude', provider: 'anthropic', model: 'claude-x'
    })), 'usage_daily_facts tuple is suggested');

    const putResponse = await fetch(`${base}/api/pricing`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        model: 'gpt-5',
        deviceId: 'dev-a',
        client: 'codex',
        provider: 'openai',
        inputPricePerMillion: 4,
        outputPricePerMillion: 8,
        cacheReadPricePerMillion: 1,
        cacheWritePricePerMillion: 2
      })
    });
    assert.equal(putResponse.status, 200);
    const created = await putResponse.json();
    assert.equal(created.ok, true);
    assert.equal(created.pricing.model, 'gpt-5');
    assert.equal(created.pricing.deviceId, 'dev-a');
    assert.equal(created.pricing.client, 'codex');
    assert.equal(created.pricing.provider, 'openai');
    assert.equal(created.pricing.source, 'manual');
    assert.equal(created.pricing.inputPricePerMillion, 4);

    const listed = await (await fetch(`${base}/api/pricing`, { headers: readHeaders })).json();
    assert.equal(listed.pricing.length, 1);
    assert.equal(listed.pricing[0].deviceId, 'dev-a');

    const missingModel = await fetch(`${base}/api/pricing`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        model: '', inputPricePerMillion: 1, outputPricePerMillion: 0,
        cacheReadPricePerMillion: 0, cacheWritePricePerMillion: 0
      })
    });
    assert.equal(missingModel.status, 400);
    assert.equal((await missingModel.json()).error, 'model_required');

    const tooLong = await fetch(`${base}/api/pricing`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        model: 'gpt-5', deviceId: 'd'.repeat(192), inputPricePerMillion: 1,
        outputPricePerMillion: 0, cacheReadPricePerMillion: 0, cacheWritePricePerMillion: 0
      })
    });
    assert.equal(tooLong.status, 400);
    const tooLongBody = await tooLong.json();
    assert.equal(tooLongBody.error, 'field_too_long');
    assert.equal(tooLongBody.field, 'deviceId');

    const query = new URLSearchParams({
      model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai'
    }).toString();
    const deleted = await fetch(`${base}/api/pricing?${query}`, { method: 'DELETE', headers });
    assert.equal(deleted.status, 200);
    assert.deepEqual(await deleted.json(), { ok: true, deleted: true });
    const deletedAgain = await fetch(`${base}/api/pricing?${query}`, { method: 'DELETE', headers });
    assert.equal(deletedAgain.status, 200);
    assert.deepEqual(await deletedAgain.json(), { ok: true, deleted: false });

    const empty = await (await fetch(`${base}/api/pricing`, { headers: readHeaders })).json();
    assert.deepEqual(empty.pricing, []);

    for (const pathName of ['/api/pricing/fetch-upstream-all', '/api/pricing/gpt-5/fetch-upstream']) {
      const removed = await fetch(`${base}${pathName}`, { method: 'POST', headers });
      assert.equal(removed.status, 404, `POST ${pathName} must be gone`);
      await removed.text();
    }
  } finally {
    await hub.stop();
  }
});

test('repository pricing SQL scopes reads, writes and suggestions to manual rules', async () => {
  const calls = [];
  const executor = {
    async execute(sql, values) {
      calls.push({ kind: 'execute', sql, values });
      if (sql.startsWith('DELETE FROM model_pricing')) return [{ affectedRows: 1 }, []];
      return [[], []];
    },
    async query(sql, values) {
      calls.push({ kind: 'query', sql, values });
      return [[], []];
    }
  };
  const repository = createRepository(executor);
  await repository.getPricing([
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' },
    { model: 'gpt-5' }
  ]);
  assert.match(calls.at(-1).sql, /WHERE model IN \(\?\) AND source = 'manual'/);
  assert.deepEqual(calls.at(-1).values, ['gpt-5']);

  await repository.listPricing();
  assert.match(calls.at(-1).sql, /WHERE source = 'manual' ORDER BY model, device_id, client, provider/);

  await repository.getPricing([{ model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' }]);
  await repository.upsertPricing(
    { model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai' },
    priceSet(2),
    'manual'
  );
  const insert = calls.find((call) => call.sql.includes('INSERT INTO model_pricing'));
  assert.ok(insert);
  assert.match(insert.sql, /model, device_id, client, provider/);
  assert.deepEqual(insert.values.slice(0, 9), [
    'gpt-5', 'dev-a', 'codex', 'openai', 2, 0, 0, 0, 'manual'
  ]);
  const readBack = calls.filter((call) => call.kind === 'execute' && call.sql.startsWith('SELECT * FROM model_pricing'))
    .at(-1);
  assert.match(readBack.sql, /WHERE model = \? AND device_id = \? AND client = \? AND provider = \?/);
  assert.deepEqual(readBack.values, ['gpt-5', 'dev-a', 'codex', 'openai']);

  const deleted = await repository.deletePricing({
    model: 'gpt-5', deviceId: 'dev-a', client: 'codex', provider: 'openai'
  });
  assert.equal(deleted, true);
  const remove = calls.at(-1);
  assert.match(remove.sql, /DELETE FROM model_pricing WHERE model = \? AND device_id = \? AND client = \? AND provider = \? AND source = 'manual'/);
  assert.deepEqual(remove.values, ['gpt-5', 'dev-a', 'codex', 'openai']);

  await repository.listPricingSuggestions();
  const unionQuery = calls.find((call) => call.sql.includes('FROM usage_events') && call.sql.includes('usage_daily_facts'));
  assert.ok(unionQuery, 'suggestions query unions usage_events and usage_daily_facts');
  assert.match(unionQuery.sql, /COALESCE\(provider, ''\)/);
  assert.match(unionQuery.sql, /device_id IS NOT NULL AND device_id <> ''/);
});

test('migration 010 scopes model_pricing restart-safely without rewriting or dropping existing rows', () => {
  const sql = fs.readFileSync(path.join(__dirname, '../../migrations/010_scoped_model_pricing.sql'), 'utf8');
  assert.doesNotMatch(sql, /ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS/i);
  assert.doesNotMatch(sql, /ADD\s+(?:UNIQUE\s+)?(?:INDEX|KEY)\s+IF\s+NOT\s+EXISTS/i);
  assert.match(sql, /information_schema\.COLUMNS/i);
  assert.match(sql, /TABLE_NAME = 'model_pricing'/);
  assert.match(sql, /COLUMN_NAME = 'device_id'/);
  assert.match(sql, /COLUMN_NAME = 'client'/);
  assert.match(sql, /COLUMN_NAME = 'provider'/);
  assert.match(sql, /ADD COLUMN `device_id` VARCHAR\(191\) NOT NULL DEFAULT ''/);
  assert.match(sql, /ADD COLUMN `client` VARCHAR\(100\) NOT NULL DEFAULT ''/);
  assert.match(sql, /ADD COLUMN `provider` VARCHAR\(255\) NOT NULL DEFAULT ''/);
  assert.match(sql, /information_schema\.STATISTICS/i);
  assert.match(sql, /INDEX_NAME = 'uq_model_pricing_model'/);
  assert.match(sql, /DROP INDEX `uq_model_pricing_model`/);
  assert.match(sql, /INDEX_NAME = 'uq_model_pricing_scope'/);
  assert.match(sql, /ADD UNIQUE KEY `uq_model_pricing_scope` \(`model`, `device_id`, `client`, `provider`\(191\)\)/);
  assert.match(sql, /PREPARE token_monitor_model_pricing_device_id/);
  assert.match(sql, /PREPARE token_monitor_model_pricing_scope_index/);
  assert.match(sql, /DEALLOCATE PREPARE token_monitor_model_pricing_scope_index/);
  assert.doesNotMatch(sql, /\b(?:DELETE|DROP TABLE|TRUNCATE|UPDATE)\b/i);
});

test('ingest keeps every manual price when one batch exceeds the shared cache', async () => {
  const { hub, repository } = createMemoryHub();
  // Five distinct scopes per model. The first batch also warms the oldest key.
  const count = 401;
  const payload = scopedPayload({ tokens: count * 1_000_000, costUsd: count * 0.75 });
  const period = payload.allTime;
  period.models = period.clientModels.codex = {};
  period.modelCosts = period.clientModelCosts.codex = {};
  period.sessions = {};
  for (let index = 0; index < count; index++) {
    const model = 'model-' + index;
    await hub.setScopedPricing({ model }, priceSet(index + 1));
    period.models[model] = 1_000_000;
    period.modelCosts[model] = 0.75;
    const sessionId = 'session-' + index;
    period.sessions['codex:' + sessionId] = {
      ...scopedPayload({ model }).allTime.sessions['codex:s1'], sessionId
    };
  }
  await hub.ingest(scopedPayload({ deviceId: 'warmup', model: 'model-0' }));
  await hub.ingest(payload);
  const events = repository.events.filter((event) => event.deviceId === payload.deviceId);
  assert.equal(events.length, count);
  for (const event of events) {
    assert.equal(event.pricingSource, 'manual', event.model);
    assert.equal(event.costUsd, Number(event.model.slice('model-'.length)) + 1);
  }
});

test('an in-flight read cannot refill the pricing cache after a price change', async () => {
  const { createEventPricing } = require('../../src/hub/eventPricing');
  let reads = 0;
  const pricing = createEventPricing({
    async getPricing(scopes) {
      const price = ++reads;
      await Promise.resolve();
      return new Map(scopes.map((scope) => [pricingScopeKey(scope), priceSet(price)]));
    }
  });
  const events = [{ model: 'model', inputTokens: 1_000_000 }];
  const initial = pricing.priceEvents('dev', events);
  pricing.clearPricingCache();
  assert.equal((await initial)[0].costUsd, 1);
  assert.equal((await pricing.priceEvents('dev', events))[0].costUsd, 2);
  assert.equal((await pricing.priceEvents('dev', events))[0].costUsd, 2);
  assert.equal(reads, 2);
});
