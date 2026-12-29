'use strict';

const {
  normalizePricingScope,
  pricingScopeKey,
  pricingScopesFromDeviceSnapshot
} = require('../shared/pricingScope');

function pricingRow(row, iso) {
  const scope = normalizePricingScope({
    model: row.model,
    deviceId: row.device_id,
    client: row.client,
    provider: row.provider
  });
  return {
    id: Number(row.id),
    ...scope,
    inputPricePerMillion: Number(row.input_price_per_million),
    outputPricePerMillion: Number(row.output_price_per_million),
    cacheReadPricePerMillion: Number(row.cache_read_price_per_million),
    cacheWritePricePerMillion: Number(row.cache_write_price_per_million),
    source: row.source,
    updatedAt: iso(row.updated_at)
  };
}

function createPricingRepository({ pool, listDeviceRecords, iso }) {
  function addPricingSuggestion(observed, input) {
    const scope = normalizePricingScope(input);
    if (!scope.deviceId || !scope.model) return;
    const key = pricingScopeKey(scope);
    if (!observed.has(key)) observed.set(key, scope);
  }

  async function getPricing(scopes, executor = pool) {
    const wanted = new Map();
    for (const candidate of Array.isArray(scopes) ? scopes : [scopes]) {
      const scope = normalizePricingScope(candidate);
      if (!scope.model) continue;
      wanted.set(pricingScopeKey(scope), scope);
    }
    if (wanted.size === 0) return new Map();
    const models = [...new Set([...wanted.values()].map((scope) => scope.model))];
    const placeholders = models.map(() => '?').join(', ');
    const [rows] = await executor.execute(`SELECT * FROM model_pricing WHERE model IN (${placeholders}) AND source = 'manual'`, models);
    const result = new Map();
    for (const row of rows) {
      const item = pricingRow(row, iso);
      const key = pricingScopeKey(item);
      if (wanted.has(key)) result.set(key, item);
    }
    return result;
  }

  async function listPricing(executor = pool) {
    const [rows] = await executor.query(
      "SELECT * FROM model_pricing WHERE source = 'manual' ORDER BY model, device_id, client, provider"
    );
    return rows.map((row) => pricingRow(row, iso));
  }

  async function listPricingSuggestions(executor = pool) {
    const [rows] = await executor.query(`SELECT device_id, client, COALESCE(provider, '') AS provider, model
      FROM usage_events
      WHERE device_id IS NOT NULL AND device_id <> ''
      UNION
      SELECT device_id, client, provider, model
      FROM usage_daily_facts
      WHERE device_id <> ''
      UNION
      SELECT r.device_id, d.client, d.provider, d.model
      FROM usage_rollups r JOIN usage_dimensions d ON d.id = r.dimension_id`);
    const observed = new Map();
    for (const row of rows) {
      addPricingSuggestion(observed, {
        deviceId: row.device_id,
        client: row.client,
        provider: row.provider,
        model: row.model
      });
    }
    for (const record of await listDeviceRecords(executor)) {
      for (const scope of pricingScopesFromDeviceSnapshot(record)) {
        addPricingSuggestion(observed, scope);
      }
    }
    return [...observed.values()].sort((left, right) => (
      left.deviceId.localeCompare(right.deviceId)
      || left.client.localeCompare(right.client)
      || left.provider.localeCompare(right.provider)
      || left.model.localeCompare(right.model)
    ));
  }

  async function upsertPricing(scopeInput, prices, source = 'manual', executor = pool) {
    const scope = normalizePricingScope(scopeInput);
    if (!scope.model) {
      const error = new Error('model is required');
      error.code = 'model_required';
      throw error;
    }
    await executor.execute(`INSERT INTO model_pricing (
      model, device_id, client, provider,
      input_price_per_million, output_price_per_million,
      cache_read_price_per_million, cache_write_price_per_million, source
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      input_price_per_million = VALUES(input_price_per_million),
      output_price_per_million = VALUES(output_price_per_million),
      cache_read_price_per_million = VALUES(cache_read_price_per_million),
      cache_write_price_per_million = VALUES(cache_write_price_per_million), source = VALUES(source),
      updated_at = CURRENT_TIMESTAMP(3)`, [
      scope.model,
      scope.deviceId,
      scope.client,
      scope.provider,
      prices.inputPricePerMillion,
      prices.outputPricePerMillion,
      prices.cacheReadPricePerMillion,
      prices.cacheWritePricePerMillion,
      source
    ]);
    const [rows] = await executor.execute(
      'SELECT * FROM model_pricing WHERE model = ? AND device_id = ? AND client = ? AND provider = ?',
      [scope.model, scope.deviceId, scope.client, scope.provider]
    );
    return rows.length ? pricingRow(rows[0], iso) : null;
  }

  async function deletePricing(scopeInput, executor = pool) {
    const scope = normalizePricingScope(scopeInput);
    if (!scope.model) return false;
    const [result] = await executor.execute(
      "DELETE FROM model_pricing WHERE model = ? AND device_id = ? AND client = ? AND provider = ? AND source = 'manual'",
      [scope.model, scope.deviceId, scope.client, scope.provider]
    );
    return Number(result?.affectedRows || 0) > 0;
  }

  return { deletePricing, getPricing, listPricing, listPricingSuggestions, upsertPricing };
}

module.exports = { createPricingRepository };
