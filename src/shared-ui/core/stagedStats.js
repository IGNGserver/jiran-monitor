// A small, memory-only detail cache. A response belongs to the snapshot revision
// that requested it, never to a later device/period selection or another login.
export function detailRequest(stats, prefs, needsEvidence = false) {
  if (stats?.detail !== 'summary') return null;
  if (prefs.view === 'accounts') return null;
  if (prefs.view === 'usage' && prefs.usageTab === 'fingerprints') return null;
  const selected = stats.devices?.find((device) => device.deviceId === prefs.selectedDeviceId);
  const first = [...(stats.devices || [])].sort((a, b) =>
    Number(b.periods?.[prefs.period || 'today']?.totalTokens || 0) - Number(a.periods?.[prefs.period || 'today']?.totalTokens || 0)
    || String(a.hostname || a.deviceId).localeCompare(String(b.hostname || b.deviceId)))[0];
  const filter = stats.devices?.find((device) => device.deviceId === prefs.deviceFilter);
  const deviceId = filter?.deviceId || (prefs.view === 'devices' ? selected?.deviceId || first?.deviceId : '');
  const period = prefs.period || 'today';
  // Older Hubs have only a fleet revision. Prefer scoped additive revisions so
  // an account refresh or another device cannot invalidate an unchanged document.
  const legacyRevision = () => JSON.stringify([stats.updatedAt, stats.historyRevision, stats.deviceHistoryRevision,
    stats.devices?.map((device) => [device.deviceId, device.updatedAt, device.stale])]);
  const local = stats.localSessionRevision;
  if (deviceId) {
    const device = stats.devices.find((entry) => entry.deviceId === deviceId);
    const revision = device.detailRevision != null
      ? JSON.stringify([device.detailRevision, device.stale]) : legacyRevision();
    return { key: `${revision}:device:${deviceId}`, deviceId, path: `/api/devices/${encodeURIComponent(deviceId)}` + (local ? '?localRevision=' + encodeURIComponent(local) : '') };
  }
  const localAnalysis = local && (needsEvidence || prefs.analysisProject || prefs.analysisClient || prefs.analysisModel
    || (prefs.view === 'usage' && prefs.usageTab === 'models'));
  if ((localAnalysis || (prefs.view === 'usage' && prefs.usageTab === 'sessions'))
    && ['today', 'month', 'allTime'].includes(period)) {
    const sessionRevision = typeof stats.sessionRevision === 'object' && stats.sessionRevision !== null
      ? stats.sessionRevision[period] : stats.sessionRevision;
    const revision = sessionRevision != null ? JSON.stringify(sessionRevision) : legacyRevision();
    return { key: `${revision}:sessions:${period}`, period, path: `/api/sessions?period=${period}` + (local ? '&localRevision=' + encodeURIComponent(local) : '') };
  }
  return null;
}

// A detail document is scoped by what it describes, not by the revision that
// requested it: a device id or one session period. The last successful document
// of a scope is what a revision bump keeps painting until its replacement lands.
function detailScope(spec) {
  if (!spec) return '';
  const source = spec.path?.includes('localRevision=') ? 'local' : 'hub';
  if (spec.deviceId) return `${source}:device:${spec.deviceId}`;
  if (spec.period) return `${source}:sessions:${spec.period}`;
  return '';
}

export function createDetailCache(request) {
  const entries = new Map();
  const lastDocuments = new Map();
  let generation = 0;
  let sequence = 0;
  function remember(spec, data, order) {
    const scope = detailScope(spec);
    if (!scope || !data || lastDocuments.get(scope)?.order > order) return;
    // A viewer renders one scope at a time; four covers a selection change and
    // its previous scope without retaining a per-device document for the fleet.
    lastDocuments.delete(scope);
    lastDocuments.set(scope, { data, order });
    while (lastDocuments.size > 4) lastDocuments.delete(lastDocuments.keys().next().value);
  }
  return {
    get(spec) { return spec ? entries.get(spec.key) : null; },
    /**
     * The last document successfully loaded for this spec's scope, regardless of
     * its revision. A refresh renders this until the new revision arrives.
     */
    last(spec) { return spec ? lastDocuments.get(detailScope(spec))?.data || null : null; },
    clear() {
      generation++;
      for (const entry of entries.values()) entry.controller?.abort();
      entries.clear();
      lastDocuments.clear();
    },
    load(spec) {
      if (!spec) return Promise.resolve();
      if (entries.has(spec.key)) return entries.get(spec.key).promise;
      // Evict oldest documents, never retain an unbounded session/device history.
      while (entries.size >= 8) {
        const key = entries.keys().next().value;
        entries.get(key).controller?.abort();
        entries.delete(key);
      }
      const current = generation;
      const order = ++sequence;
      const entry = { controller: new AbortController(), data: null, error: null };
      entries.set(spec.key, entry);
      entry.promise = Promise.resolve().then(() => request(spec.path, { signal: entry.controller.signal })).then((data) => {
        if (spec.deviceId && (data?.device?.deviceId !== spec.deviceId || !data.device.periods)) throw new Error('bad_device_detail');
        if (spec.period && !Array.isArray(data?.sessions)) throw new Error('bad_session_list');
        if (generation === current && entries.get(spec.key) === entry) {
          entry.data = data;
          remember(spec, data, order);
        }
      }).catch((error) => {
        if (generation === current) entry.error = error;
      });
      return entry.promise;
    }
  };
}

export function withStatsDetail(stats, spec, data) {
  if (!data || !spec) return stats;
  if (spec.deviceId && data.device) {
    return { ...stats, devices: stats.devices.map((device) => {
      if (device.deviceId !== spec.deviceId) return device;
      const hydrated = { ...data.device };
      // Scoped detail deliberately survives heartbeats. The current summary,
      // not that cached document, owns presence and envelope timestamps.
      for (const key of ['updatedAt', 'receivedAt', 'ageMs', 'stale', 'detailRevision']) {
        if (Object.prototype.hasOwnProperty.call(device, key)) hydrated[key] = device[key];
      }
      return hydrated;
    }) };
  }
  if (spec.period && Array.isArray(data.sessions)) {
    const sessions = Object.fromEntries(data.sessions.map((session, index) => [session.key || session.id || String(index), session]));
    return { ...stats, periods: { ...stats.periods, [spec.period]: { ...stats.periods[spec.period], sessions, sessionsTotal: data.total } } };
  }
  return stats;
}
