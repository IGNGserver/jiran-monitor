'use strict';

// Never infer a client/model pair from the two independent rankings. Historical
// graph facts carry both keys, including when two tools use the same model.
const reserved = new Set(['__proto__', 'constructor', 'prototype']);
const fields = [
  ['outputTokens', 'Outputs'],
  ['cacheReadTokens', 'CacheReads'],
  ['cacheWriteTokens', 'CacheWrites']
];

function validKey(key) {
  return typeof key === 'string' && key.trim() && !reserved.has(key.toLowerCase());
}

function add(map, key, amount) {
  map[key] = (Object.hasOwn(map, key) ? map[key] : 0) + amount;
}

function complete(value, tokens) {
  if (value.tokenComponentsAvailable === false || Number(value.unclassifiedTokens || 0) !== 0) return false;
  const parts = fields.map(([name]) => Number(value[name] ?? 0));
  return parts.every(n => Number.isSafeInteger(n) && n >= 0) && parts.reduce((a, b) => a + b, 0) <= tokens;
}

function sameTotals(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key =>
    Number(Object.hasOwn(a, key) ? a[key] : 0) === Number(Object.hasOwn(b, key) ? b[key] : 0));
}

// Accumulate only within the requested calendar window. The same validation
// runs on the desktop when an older Hub supplies totals and history separately.
function historyRangeDetails(days, period) {
  const clientModels = {};
  const clientModelCosts = {};
  const modelSums = {};
  const totals = { clients: {}, models: {} };
  const components = { outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const availability = { components: true, clientComponents: true, modelComponents: true };
  for (const prefix of ['client', 'model']) {
    for (const [, suffix] of fields) components[prefix + suffix] = {};
  }
  let total = 0;
  for (const day of days) {
    const tokens = Number(day.tokens);
    if (!tokens) continue;
    total += tokens;
    if (day.tokenComponentsAvailable !== true || !complete(day, tokens)) availability.components = false;
    for (const [name] of fields) components[name] += Number(day[name] ?? 0);
    for (const [prefix, axis] of [['client', day.perClient], ['model', day.perModel]]) {
      let sum = 0;
      for (const [key, value] of Object.entries(axis || {})) {
        if (!validKey(key)) return null;
        const count = Number(value?.tokens ?? value);
        if (!count) continue;
        add(totals[prefix + 's'], key, count);
        sum += count;
        if (typeof value !== 'object' || !complete(value, count)) availability[prefix + 'Components'] = false;
        for (const [name, suffix] of fields) add(components[prefix + suffix], key, Number(value?.[name] ?? 0));
      }
      if (sum !== tokens) availability[prefix + 'Components'] = false;
    }
    for (const fact of Array.isArray(day.facts) ? day.facts : []) {
      if (!fact || (fact.date && fact.date !== day.date)) continue;
      const { client, model, cost } = fact;
      const count = Number(fact.tokens);
      if (!validKey(client) || !validKey(model) || !Number.isSafeInteger(count) || count <= 0) continue;
      if (!Object.hasOwn(clientModels, client)) {
        clientModels[client] = {};
        clientModelCosts[client] = {};
      }
      add(clientModels[client], model, count);
      add(modelSums, model, count);
      const prices = clientModelCosts[client];
      if (cost == null || !Number.isFinite(Number(cost)) || Number(cost) < 0) prices[model] = null;
      else if (prices[model] !== null) add(prices, model, Number(cost));
    }
  }
  if (!total || total !== period.totalTokens || !sameTotals(totals.clients, period.clients)
      || !sameTotals(totals.models, period.models)) return null;

  // A legacy device can contribute totals but no facts. Don't report the
  // other devices' partial model list as a complete breakdown for that tool.
  for (const [client, models] of Object.entries(clientModels)) {
    if (Object.values(models).reduce((a, b) => a + b, 0) !== totals.clients[client]
        || Object.keys(models).some(key => !(modelSums[key] <= totals.models[key]))) {
      delete clientModels[client];
      delete clientModelCosts[client];
    }
  }
  for (const prefix of ['client', 'model']) {
    const available = availability.components && availability[prefix + 'Components'] && fields.every(([name, suffix]) =>
      Object.values(components[prefix + suffix]).reduce((a, b) => a + b, 0) === components[name]);
    availability[prefix + 'Components'] = available;
    if (!available) for (const [, suffix] of fields) delete components[prefix + suffix];
  }
  return { clientModels, clientModelCosts, metricAvailability: availability,
    ...(availability.components ? components : {}) };
}

// Live periods already have typed maps. Only publish exact, reconciled splits.
function liveRangeComponents(period) {
  const components = period.capabilities?.tokenComponents === true && complete(period, period.totalTokens)
    && fields.every(([name]) => Number.isSafeInteger(period[name]));
  const result = { metricAvailability: { components } };
  if (components) for (const [name] of fields) result[name] = period[name];
  for (const prefix of ['client', 'model']) {
    const available = components && fields.every(([name, suffix]) =>
      Object.values(period[prefix + suffix] || {}).reduce((a, b) => a + b, 0) === period[name]);
    result.metricAvailability[prefix + 'Components'] = available;
    if (available) for (const [, suffix] of fields) result[prefix + suffix] = period[prefix + suffix] || {};
  }
  return result;
}

// The event ledger covers only dates before the graph window. Add the joint
// rows once, but never present the graph's component counts as the whole range.
function mergeRangeHead(period, head) {
  if (!(head.totalTokens > 0)) return;
  for (const [name, suffix] of fields) {
    delete period[name];
    delete period['client' + suffix];
    delete period['model' + suffix];
  }
  period.metricAvailability = { components: false, clientComponents: false, modelComponents: false };
  for (const [client, count] of Object.entries(period.clients)) {
    if (!validKey(client) || !count) continue;
    const models = Object.hasOwn(period.clientModels, client) ? period.clientModels[client] : {};
    const costs = Object.hasOwn(period.clientModelCosts, client) ? period.clientModelCosts[client] : {};
    for (const [model, tokens] of Object.entries(head.clientModels?.[client] || {})) {
      if (!validKey(model) || !(tokens > 0)) continue;
      add(models, model, Number(tokens));
      const cost = head.clientModelCosts?.[client]?.[model];
      if (cost == null) costs[model] = null;
      else if (costs[model] !== null) add(costs, model, Number(cost));
    }
    if (Object.values(models).reduce((a, b) => a + b, 0) === count) {
      period.clientModels[client] = models;
      period.clientModelCosts[client] = costs;
    } else {
      delete period.clientModels[client];
      delete period.clientModelCosts[client];
    }
  }
}

module.exports = { historyRangeDetails, liveRangeComponents, mergeRangeHead };
