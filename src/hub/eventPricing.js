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
  let pricingCache = new Map();

  function clearPricingCache() {
    // Readers already in flight may finish against their original snapshot.
    pricingCache = new Map();
  }

  async function readPrices(wanted, executor) {
    const cache = pricingCache;
    const now = Date.now();
    // Keep this batch independent of eviction, including hits that may be
    // evicted while we wait for the missing scopes.
    const result = new Map();
    const missing = [];
    for (const [key, scope] of wanted) {
      const entry = cache.get(key);
      if (!entry || now - entry.at > PRICING_CACHE_TTL_MS) missing.push({ key, scope });
      else if (entry.value) result.set(key, entry.value);
    }
    if (missing.length > 0) {
      const rows = await store.getPricing(missing.map((entry) => entry.scope), executor);
      for (const { key } of missing) {
        const value = rows.get(key) || null;
        if (value) result.set(key, value);
        cache.delete(key);
        cache.set(key, { value, at: now });
        if (cache.size > PRICING_CACHE_LIMIT) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
      }
    }
    return result;
  }

  async function priceEvents(deviceId, events, executor, diagnostics) {
    if (!events.length) return [];
    // Many sessions share the same rule. Expand its precedence chain once per
    // distinct tuple and preserve the original order of events and their costs.
    const chains = new Map();
    const wanted = new Map();
    const eventChains = events.map((event) => {
      const tuple = pricingScopeKey({ deviceId, model: event.model, client: event.client, provider: event.provider });
      if (!chains.has(tuple)) {
        const keys = pricingCandidateScopes(deviceId, event).map((scope) => {
          const key = pricingScopeKey(scope);
          if (!wanted.has(key)) wanted.set(key, scope);
          return key;
        });
        chains.set(tuple, keys);
      }
      return chains.get(tuple);
    });
    const prices = await readPrices(wanted, executor);
    const priced = [];
    for (const [index, event] of events.entries()) {
      const match = eventChains[index].find((key) => prices.has(key));
      const row = priceSnapshot(event, prices.get(match));
      // Check exactly the columns the ledger persists, after any catalog
      // override. A nonzero payload cost can be priced to zero, and totalTokens
      // itself is never stored. Independent credits/messages are preserved.
      row.costUsd = Number(number(row.costUsd).toFixed(10));
      row.credits = Number(number(row.credits).toFixed(10));
      const hasTokens = row.inputTokens || row.outputTokens || row.cacheReadTokens
        || row.cacheWriteTokens || row.reasoningTokens;
      if (!(hasTokens || row.messageCount || row.costUsd || row.credits)) {
        if (diagnostics) diagnostics.filteredZero++;
        continue;
      }
      if (diagnostics && !hasTokens && row.costUsd) diagnostics.costOnly++;
      priced.push(row);
    }
    if (diagnostics) diagnostics.written = priced.length;
    return priced;
  }

  return { priceEvents, clearPricingCache };
}

module.exports = { createEventPricing, priceSnapshot };
