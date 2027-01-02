'use strict';

const { isDeepStrictEqual } = require('node:util');

const periods = ['today', 'month', 'allTime'];

// A structured-clone message transfers an object once even when several paths
// point to it. Recent sessions commonly appear unchanged in all three windows.
// Only intern equal records within this frame. No cross-tick dictionary or ACK
// dependency, even for partial previews or after a collector restart.
function shareSessionRows(summary) {
  const sources = [];
  let result = summary;
  for (const name of periods) {
    const rows = summary?.[name]?.sessions;
    if (!rows) continue;
    let shared = rows;
    if (sources.length) {
      let checked = 0;
      let hits = 0;
      for (const key of Object.keys(rows)) {
        // Stop probing periods with little overlap. Dissimilar rows otherwise
        // pay for a deep comparison and then a full clone as well.
        if (checked >= 16 && hits * 2 < checked) break;
        checked++;
        const row = rows[key];
        for (const source of sources) {
          if (!Object.hasOwn(source, key)) continue;
          const prior = source[key];
          if (prior === row) break;
          if (!isDeepStrictEqual(row, prior)) continue;
          if (shared === rows) shared = { ...rows };
          shared[key] = prior;
          hits++;
          break;
        }
      }
    }
    sources.push(shared);
    if (shared !== rows) {
      if (result === summary) result = { ...summary };
      result[name] = { ...summary[name], sessions: shared };
    }
  }
  return result;
}

// Keep the full local snapshot in main for exports and detail requests. Leave
// project rollups, native-only evidence and per-client grain intact. Local
// snapshots can share an updatedAt across progressive previews.
function createLocalProjection() {
  let revision = 0;
  let latest;
  function compact(source) {
    return Object.fromEntries(Object.entries(source || {}).map(([name, period]) => {
      const { sessions: _rows, ...rest } = period;
      return [name, rest];
    }));
  }
  function project(stats) {
    if (!stats?.periods || stats.detail === 'summary') return stats;
    if (latest?.stats === stats) return latest.summary;
    const id = 'local-' + ++revision;
    const summary = {
      ...stats, detail: 'summary', localSessionRevision: id, sessionRevision: id,
      periods: compact(stats.periods),
      devices: (stats.devices || []).map(device => ({
        ...device, detailRevision: id, periods: compact(device.periods)
      }))
    };
    latest = { stats, summary };
    return summary;
  }
  function detail(id) {
    if (!latest || latest.summary.localSessionRevision !== id) {
      throw Object.assign(new Error('Local snapshot changed'), { code: 'stale_local_snapshot' });
    }
    return latest.stats;
  }
  return { project, detail, clear() { latest = null; } };
}

module.exports = { createLocalProjection, shareSessionRows };
