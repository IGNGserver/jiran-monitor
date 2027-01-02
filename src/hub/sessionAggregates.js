'use strict';

const { isDeepStrictEqual } = require('node:util');
const { aggregateSessionMaps } = require('../shared/usage');

// At most one immutable result per period, shared with the full read model.
// No per-query cache, second device archive or unbounded edit journal.
const MAX_CHANGED_KEYS = 512;

function createSessionAggregates(metrics) {
  const cache = new Map();

  function changed(name, before, after) {
    const entry = cache.get(name);
    if (!entry) return !isDeepStrictEqual(before, after);
    if (before === after) return false;
    const previousKeys = Object.keys(before || {});
    const nextKeys = Object.keys(after || {});
    // A structural edit can change the insertion order of equal-ranked rows.
    // The next reader will rebuild the period in original device/key order.
    if (previousKeys.length !== nextKeys.length || previousKeys.some((key, index) => key !== nextKeys[index])) {
      cache.delete(name);
      return true;
    }
    let updated = false;
    for (const key of nextKeys) {
      if (isDeepStrictEqual(before[key], after[key])) continue;
      updated = true;
      entry.dirty.add(key);
      if (entry.dirty.size > MAX_CHANGED_KEYS) {
        cache.delete(name);
        break;
      }
    }
    return updated;
  }

  function read(name, records, windows) {
    const cached = cache.get(name);
    const current = cached?.windows === windows ? cached : null;
    if (current && !current.dirty.size) {
      metrics.periodHits++;
      return current.sessions;
    }
    const maps = [];
    for (let i = 0; i < records.length; i++) {
      if (windows[i] === '1') maps.push(records[i].periods[name].sessions);
    }
    // Bound the number of hash lookups even on fleets with sparse archives.
    const keys = current && current.dirty.size * maps.length <= current.rows ? current.dirty : null;
    const result = aggregateSessionMaps(maps, keys);
    const count = Object.keys(result.sessions).length;
    metrics.periodBuilds++;
    metrics.foldedKeys += count;
    metrics.foldedRows += result.rows;
    if (keys) metrics.reusedKeys += current.count - count;
    const sessions = keys ? { ...current.sessions, ...result.sessions } : result.sessions;
    cache.set(name, {
      windows, sessions, dirty: new Set(),
      count: keys ? current.count : count,
      rows: keys ? current.rows : result.rows
    });
    return sessions;
  }

  return { changed, read, clear: () => cache.clear() };
}

module.exports = { createSessionAggregates };
