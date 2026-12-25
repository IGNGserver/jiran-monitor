'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { calculateUsageEventDeltas } = require('../../src/hub/usage-events');

function snapshot(totalTokens) {
  return {
    deviceId: 'sync-device',
    updatedAt: '2026-07-18T00:00:00.000Z',
    allTime: {
      totalTokens,
      clients: { codex: totalTokens },
      models: { 'gpt-5': totalTokens },
      clientModels: { codex: { 'gpt-5': totalTokens } }
    }
  };
}

test('sync payloads without all-time sessions use explicit snapshot aggregate ids', () => {
  const { candidates, events } = calculateUsageEventDeltas(null, snapshot(42));
  assert.equal(candidates[0].sessionId, 'snapshot:codex:gpt-5');
  assert.equal(events[0].totalTokens, 42);
});

test('client-model aggregate cost is allocated once rather than twice', () => {
  const record = {
    deviceId: 'cost-device',
    allTime: {
      totalTokens: 100,
      models: { 'gpt-5': 100 },
      modelCosts: { 'gpt-5': 10 },
      clientModels: { codex: { 'gpt-5': 40 }, claude: { 'gpt-5': 60 } },
      clientModelCosts: { codex: { 'gpt-5': 4 }, claude: { 'gpt-5': 6 } }
    }
  };
  const { candidates } = calculateUsageEventDeltas(null, record);
  assert.deepEqual(candidates.map((candidate) => candidate.payloadCostUsd).sort((a, b) => a - b), [4, 6]);
});

// Qoder bills in credits and publishes an exact per-request figure, so the ledger
// has to carry credits at the same grain it already keys rows on:
// (client, session, model). Anything coarser would have to split a client total
// across rows it cannot attribute.

test('a session candidate takes credits from its own model split, not a ratio', () => {
  const record = {
    deviceId: 'credit-device',
    updatedAt: '2026-09-01T00:00:00.000Z',
    allTime: {
      totalTokens: 300,
      clients: { qoder: 300 },
      clientCredits: { qoder: 3 },
      models: { 'Qwen3.7-Plus': 200, 'GLM-4.7-Flash': 100 },
      clientModels: { qoder: { 'Qwen3.7-Plus': 200, 'GLM-4.7-Flash': 100 } },
      clientModelCredits: { qoder: { 'Qwen3.7-Plus': 2.5, 'GLM-4.7-Flash': 0.5 } },
      sessions: {
        'qoder:s1': {
          client: 'qoder',
          sessionId: 's1',
          totalTokens: 300,
          credits: 3,
          modelCredits: { 'Qwen3.7-Plus': 2.5, 'GLM-4.7-Flash': 0.5 },
          models: { 'Qwen3.7-Plus': 200, 'GLM-4.7-Flash': 100 }
        }
      }
    }
  };

  const { candidates } = calculateUsageEventDeltas(null, record);
  const byModel = Object.fromEntries(candidates.map((candidate) => [candidate.model, candidate.credits]));

  // Model keys come back normalized (lower-cased) from the device-record pass.
  assert.deepEqual(byModel, { 'qwen3.7-plus': 2.5, 'glm-4.7-flash': 0.5 },
    'each row reports the credits the adapter attributed to that model');
  // A token-fraction split would have given 2 and 1 here, which is a guess.
  assert.notEqual(byModel['qwen3.7-plus'], 3 * (200 / 300));
});

test('a session with only a total falls back to the token fraction it already uses for cost', () => {
  const record = {
    deviceId: 'legacy-session-device',
    allTime: {
      totalTokens: 300,
      sessions: {
        'qoder:s1': {
          client: 'qoder',
          sessionId: 's1',
          totalTokens: 300,
          credits: 3,
          models: { 'Qwen3.7-Plus': 200, 'GLM-4.7-Flash': 100 }
        }
      }
    }
  };

  const { candidates } = calculateUsageEventDeltas(null, record);
  const byModel = Object.fromEntries(candidates.map((candidate) => [candidate.model, candidate.credits]));

  assert.equal(byModel['qwen3.7-plus'], 2);
  assert.equal(byModel['glm-4.7-flash'], 1);
});

test('a snapshot candidate without all-time sessions takes the client-model credit map', () => {
  const record = {
    deviceId: 'sync-credit-device',
    updatedAt: '2026-09-01T00:00:00.000Z',
    allTime: {
      totalTokens: 300,
      models: { 'Qwen3.7-Plus': 200, 'GLM-4.7-Flash': 100 },
      clientModels: { qoder: { 'Qwen3.7-Plus': 200, 'GLM-4.7-Flash': 100 } },
      clientModelCredits: { qoder: { 'Qwen3.7-Plus': 2.5, 'GLM-4.7-Flash': 0.5 } }
    }
  };

  const { candidates } = calculateUsageEventDeltas(null, record);
  assert.deepEqual(
    candidates.map((candidate) => [candidate.model, candidate.credits]).sort(),
    [['glm-4.7-flash', 0.5], ['qwen3.7-plus', 2.5]]
  );
});

test('a model shared by a credentialed and a non-credentialed client gets no invented credits', () => {
  // No clientModelCredits for claude: the model-level total must not be handed
  // out as a share, because credits are metered per provider.
  const record = {
    deviceId: 'mixed-device',
    allTime: {
      totalTokens: 100,
      models: { 'shared-model': 100 },
      modelCosts: { 'shared-model': 10 },
      clientModels: { qoder: { 'shared-model': 50 }, claude: { 'shared-model': 50 } },
      clientModelCredits: { qoder: { 'shared-model': 4 } }
    }
  };

  const { candidates } = calculateUsageEventDeltas(null, record);
  const credits = candidates.map((candidate) => candidate.credits).sort((a, b) => a - b);

  assert.deepEqual(credits, [0, 4]);
});

test('the per-client snapshot fallback credits the whole bucket once', () => {
  const record = {
    deviceId: 'client-only-device',
    allTime: {
      totalTokens: 500,
      clients: { qoder: 500 },
      clientCredits: { qoder: 12.5 }
    }
  };

  const { candidates } = calculateUsageEventDeltas(null, record);

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].sessionId, 'snapshot:qoder:unknown');
  assert.equal(candidates[0].credits, 12.5);
});

test('a credit-only increase still produces an event, and a reset never goes negative', () => {
  const base = {
    deviceId: 'reset-device',
    allTime: {
      totalTokens: 100,
      clients: { qoder: 100 },
      clientCredits: { qoder: 5 }
    }
  };
  // Same token count, more credits: an earlier build would have dropped the row.
  const { events } = calculateUsageEventDeltas(base, {
    ...base,
    allTime: { totalTokens: 100, clients: { qoder: 100 }, clientCredits: { qoder: 7.5 } }
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].credits, 2.5);
  assert.equal(events[0].totalTokens, 0);

  const reset = calculateUsageEventDeltas(base, {
    ...base,
    allTime: { totalTokens: 10, clients: { qoder: 10 }, clientCredits: { qoder: 1 } }
  });
  assert.ok(reset.events.every((event) => event.credits >= 0), 'a counter reset restarts the baseline');
  assert.equal(reset.events[0].credits, 1);
});

test('a changing shared-model mix cannot manufacture token events or inflate a real increment', () => {
  const make = (n, other, output, cost) => ({
    deviceId: 'estimates',
    allTime: {
      totalTokens: n + 10 + other, clients: { muse: n + 10, 'devin-cloud': other },
      models: { shared: n + other, another: 10 }, modelOutputs: { shared: output },
      clientModels: { muse: { shared: n, another: 10 }, 'devin-cloud': { shared: other } },
      clientModelCosts: { muse: { shared: cost } }
    }
  });
  const base = make(30, 0, 4, 0.01);
  const cloud = make(30, 90, 80, 0.01);
  assert.deepEqual(calculateUsageEventDeltas(base, cloud).events.map((e) => e.client), ['devin-cloud']);
  assert.equal(calculateUsageEventDeltas(cloud, base).events.length, 0);
  const { events } = calculateUsageEventDeltas(cloud, make(34, 0, 4, 0.01));
  assert.equal(events.length, 1);
  assert.equal(events[0].totalTokens, 4);
  assert.equal(events[0].inputTokens + events[0].outputTokens, 4);
  const [costOnly] = calculateUsageEventDeltas(cloud, make(30, 0, 4, 0.02)).events;
  assert.equal(costOnly.payloadCostUsd, 0.01);
  assert.equal(costOnly.inputTokens + costOnly.outputTokens, 0);
});

test('a token-only team feed cannot inherit exact costs or outputs from another client', () => {
  const snapshot = (team) => ({
    deviceId: 'sparse',
    allTime: {
      totalTokens: 100 + team, clients: { raven: 100, 'devin-cloud': team },
      models: { shared: 100 + team }, clientModels: { raven: { shared: 100 }, 'devin-cloud': { shared: team } },
      costUsd: 1, modelCosts: { shared: 1 }, clientModelCosts: { raven: { shared: 1 } },
      clientCosts: { raven: 1 }, modelOutputs: { shared: 30 }, clientOutputs: { raven: 30 },
      modelCacheReads: { shared: 40 }, clientCacheReads: { raven: 40 }
    }
  });
  const { events } = calculateUsageEventDeltas(snapshot(0), snapshot(100));
  assert.deepEqual(events.map((e) => [e.client, e.payloadCostUsd, e.inputTokens, e.outputTokens, e.cacheReadTokens]),
    [['devin-cloud', 0, 100, 0, 0]]);
});

test('a partially attributed model distributes only its unassigned counters, even when known rows come last', () => {
  const { candidates } = calculateUsageEventDeltas(null, {
    deviceId: 'partial',
    allTime: {
      totalTokens: 100, clients: { muse: 30, raven: 20, 'factory-cloud': 50 },
      models: { shared: 100 }, modelCosts: { shared: 10 }, modelOutputs: { shared: 30 },
      clientModels: { muse: { shared: 30 }, raven: { shared: 20 }, 'factory-cloud': { shared: 50 } },
      clientCosts: { 'factory-cloud': 5 }, clientOutputs: { 'factory-cloud': 10 },
      clientModelCosts: { 'factory-cloud': { shared: 8 } }
    }
  });
  assert.deepEqual(candidates.map((e) => [e.client, e.payloadCostUsd, e.outputTokens]),
    [['muse', 1.2, 12], ['raven', 0.8, 8], ['factory-cloud', 8, 10]]);
});

test('a single unassigned output token is counted once across two equal shares', () => {
  const { events } = calculateUsageEventDeltas(null, {
    deviceId: 'odd',
    allTime: {
      totalTokens: 20, models: { shared: 20 }, modelOutputs: { shared: 1 },
      clientModels: { muse: { shared: 10 }, 'devin-cloud': { shared: 10 } }
    }
  });
  assert.equal(events.reduce((sum, row) => sum + row.outputTokens, 0), 1);
  assert.equal(events.reduce((sum, row) => sum + row.inputTokens, 0), 19);
});
