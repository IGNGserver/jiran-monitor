'use strict';

const { pricingCandidateScopes, pricingScopeKey } = require('../shared/pricingScope');
const { number } = require('./usageValues');

function priceSnapshot(event, pricing) {
  if (!pricing) {
    // A missing catalog entry must not turn a known tokscale cost into a false
    // zero. No price exists to snapshot, so the event carries its payload cost
    // and marks the provenance explicitly.
    return {
      ...event,
      priceInputPerMillion: null,
      priceOutputPerMillion: null,
      priceCacheReadPerMillion: null,
      priceCacheWritePerMillion: null,
      pricingSource: 'payload_fallback',
      pricingSnapshotAt: null,
      costUsd: number(event.payloadCostUsd)
    };
  }
  const input = number(pricing.inputPricePerMillion);
  const output = number(pricing.outputPricePerMillion);
  const cacheRead = number(pricing.cacheReadPricePerMillion);
  const cacheWrite = number(pricing.cacheWritePricePerMillion);
  return {
    ...event,
    priceInputPerMillion: input,
    priceOutputPerMillion: output,
    priceCacheReadPerMillion: cacheRead,
    priceCacheWritePerMillion: cacheWrite,
    pricingSource: pricing.source,
    pricingSnapshotAt: pricing.updatedAt,
    costUsd: ((number(event.inputTokens) * input)
      + (number(event.outputTokens) * output)
      + (number(event.cacheReadTokens) * cacheRead)
      + (number(event.cacheWriteTokens) * cacheWrite)) / 1_000_000
  };
}

function createEventPricing(store) {
  // Pricing is read on every ingest but changes only through this process (or an
  // operator at a SQL prompt). A bounded short-lived map removes one remote
  // round trip per tick; writes clear it, and the TTL covers out-of-band edits.
  const PRICING_CACHE_LIMIT = 2000;
  const PRICING_CACHE_TTL_MS = 10 * 60 * 1000;
  const pricingCache = new Map();
  function clearPricingCache() { pricingCache.clear(); }
  async function pricingForEvents(deviceId, events, executor) {
    const wanted = new Map();
    for (const event of events) {
      for (const scope of pricingCandidateScopes(deviceId, event)) {
        const key = pricingScopeKey(scope);
        if (!wanted.has(key)) wanted.set(key, scope);
      }
    }
    if (wanted.size === 0) return new Map();
    const now = Date.now();
    // Keep this batch independent of eviction, including hits that may be
    // evicted while we wait for the missing scopes.
    const result = new Map();
    const missing = [];
    for (const [key, scope] of wanted) {
      const entry = pricingCache.get(key);
      if (!entry || now - entry.at > PRICING_CACHE_TTL_MS) missing.push({ key, scope });
      else if (entry.value) result.set(key, entry.value);
    }
    if (missing.length > 0) {
      const rows = await store.getPricing(missing.map((entry) => entry.scope), executor);
      for (const { key } of missing) {
        const value = rows.get(key) || null;
        if (value) result.set(key, value);
        pricingCache.delete(key);
        pricingCache.set(key, { value, at: now });
        if (pricingCache.size > PRICING_CACHE_LIMIT) {
          const oldest = pricingCache.keys().next().value;
          if (oldest !== undefined) pricingCache.delete(oldest);
        }
      }
    }
    return result;
  }

  function resolveEventPricing(deviceId, event, pricingByScope) {
    for (const scope of pricingCandidateScopes(deviceId, event)) {
      const found = pricingByScope.get(pricingScopeKey(scope));
      if (found) return found;
    }
    return null;
  }

  async function priceEvents(deviceId, events, executor) {
    if (!events.length) return [];
    const prices = await pricingForEvents(deviceId, events, executor);
    return events.map((event) => priceSnapshot(event, resolveEventPricing(deviceId, event, prices)));
  }

  return { priceEvents, clearPricingCache };
}

module.exports = { createEventPricing, priceSnapshot };
