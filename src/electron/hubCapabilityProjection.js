'use strict';

// Fresh authorized capability projection for the desktop Hub client.
//
// The desktop router serves `/api/capabilities` locally, so the Model
// Fingerprint feature gate cannot rely on cached stats or a public health
// snapshot. This helper fetches the authenticated upstream projection once per
// connection generation, shares one in-flight request, invalidates on Hub
// changes and fails closed. Only the two public capability booleans are
// projected; provider choices, keyring/spend and incident data never cross.

function createHubCapabilityProjection({ getConnection, fetchImpl, timeoutMs = 15000, fetchBuffered }) {
  const doFetch = fetchBuffered || ((fn, url, options, timeout) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let promise;
    try {
      promise = Promise.resolve(fn(url, { ...options, signal: controller.signal }));
    } catch (error) {
      promise = Promise.reject(error);
    }
    return promise.finally(() => clearTimeout(timer));
  });
  const fetchFn = fetchImpl || fetch;
  let projection = { key: '', supported: false };
  let inflight = null;
  let generation = 0;

  function connectionKey() {
    const connection = typeof getConnection === 'function' ? getConnection() : null;
    if (!connection || !connection.url || !connection.secret) return '';
    return `${connection.url}|${connection.secret}`;
  }

  function invalidate() {
    generation += 1;
    inflight = null;
    projection = { key: '', supported: false };
  }

  async function refresh() {
    const key = connectionKey();
    if (!key) {
      projection = { key: '', supported: false };
      return { supported: false };
    }
    if (inflight) return inflight.promise;
    const connection = getConnection();
    const currentGeneration = generation;
    const promise = (async () => {
      let supported = false;
      try {
        const response = await doFetch(fetchFn, `${String(connection.url).replace(/\/$/, '')}/api/capabilities`, {
          headers: { authorization: `Bearer ${connection.secret}` },
          redirect: 'error',
          cache: 'no-store'
        }, timeoutMs);
        if (response && response.ok) {
          const body = await response.json().catch(() => ({}));
          const caps = body && body.capabilities && typeof body.capabilities === 'object' ? body.capabilities : {};
          supported = caps.hubModelFingerprints === true && caps.modelFingerprintVersion === 1;
        }
      } catch {
        supported = false;
      }
      if (currentGeneration === generation && connectionKey() === key) {
        projection = { key, supported };
      }
      return currentGeneration === generation ? projection : { key: '', supported: false };
    })();
    inflight = { key, promise };
    try {
      return await promise;
    } finally {
      if (inflight && inflight.promise === promise) inflight = null;
    }
  }

  async function ensureFresh() {
    const key = connectionKey();
    if (!key) {
      projection = { key: '', supported: false };
      return projection;
    }
    if (inflight) return inflight.promise;
    if (projection.key === key && projection.supported) return projection;
    return refresh();
  }

  function advertised() {
    const key = connectionKey();
    return Boolean(key && projection.key === key && projection.supported);
  }

  return {
    key: connectionKey,
    invalidate,
    refresh,
    ensureFresh,
    advertised,
    get projection() { return projection; }
  };
}

/** Merge the authorized fingerprint gate for client mode only; never leak extras. */
function mergeAuthorizedCapabilities(baseCapabilities, { clientMode = false, advertised = false } = {}) {
  const merged = { ...(baseCapabilities && typeof baseCapabilities === 'object' ? baseCapabilities : {}) };
  delete merged.hubModelFingerprints;
  delete merged.modelFingerprintVersion;
  // Never let private operational data ride along in the public capability
  // surface even if a caller passes an enriched base object.
  delete merged.providers;
  delete merged.providerChoices;
  delete merged.keyring;
  delete merged.keyringReady;
  delete merged.spend;
  delete merged.incidents;
  if (clientMode && advertised) {
    merged.hubModelFingerprints = true;
    merged.modelFingerprintVersion = 1;
  }
  return merged;
}

module.exports = { createHubCapabilityProjection, mergeAuthorizedCapabilities };
