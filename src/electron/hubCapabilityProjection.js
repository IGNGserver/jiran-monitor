'use strict';

// Fresh authorized capability projection for the desktop Hub client.
//
// The desktop router serves `/api/capabilities` locally, so the Model
// Fingerprint feature gate cannot rely on cached stats or a public health
// snapshot. This helper fetches the authenticated upstream projection once per
// connection generation, shares one in-flight request, invalidates on Hub
// changes and fails closed. Only the feature flag and version are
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
  let projection = { key: '', status: 'loading' };
  let inflight = null;
  let generation = 0;

  function connectionKey() {
    const connection = typeof getConnection === 'function' ? getConnection() : null;
    if (!connection?.secret || !/^https:\/\//i.test(connection.url)) return '';
    return `${connection.url}|${connection.secret}`;
  }

  function invalidate() {
    generation += 1;
    inflight = null;
    projection = { key: '', status: 'loading' };
  }

  async function refresh() {
    const key = connectionKey();
    if (!key) {
      invalidate();
      return { supported: false };
    }
    if (inflight?.key === key) return inflight.promise;
    if (inflight) invalidate();
    const connection = getConnection();
    const currentGeneration = generation;
    const promise = (async () => {
      let status = 'failed';
      let disclaimerVersion = '';
      let accountDirectory = false;
      let hubQuotaReports = false;
      try {
        const response = await doFetch(fetchFn, `${String(connection.url).replace(/\/$/, '')}/api/capabilities`, {
          headers: { authorization: `Bearer ${connection.secret}` },
          redirect: 'error',
          cache: 'no-store'
        }, timeoutMs);
        if (response && response.ok) {
          const body = await response.json();
          const caps = body && body.capabilities && typeof body.capabilities === 'object' ? body.capabilities : {};
          accountDirectory = body?.authenticated === true && caps.accountDirectory === true;
          hubQuotaReports = body?.authenticated === true && caps.hubQuotaReports === true;
          if (body?.authenticated === true && caps.accountProbes === true && caps.accountProbesVersion === 1
            && typeof caps.disclaimerVersion === 'string' && /^[a-zA-Z0-9._-]{1,32}$/.test(caps.disclaimerVersion)) {
            disclaimerVersion = caps.disclaimerVersion;
          }
          status = body?.authenticated === true && caps.hubModelFingerprints === true && caps.modelFingerprintVersion === 1
            ? 'supported' : 'unsupported';
        } else if ([401, 403, 404].includes(response?.status)) {
          status = 'unsupported';
        }
      } catch {
        status = 'failed';
      }
      if (currentGeneration === generation && connectionKey() === key) {
        projection = { key, status, disclaimerVersion, accountDirectory, hubQuotaReports };
      }
      return { supported: currentGeneration === generation && advertised() };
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
      invalidate();
      return { supported: false };
    }
    if (inflight?.key === key) return inflight.promise;
    if (projection.key === key && projection.status === 'supported') return { supported: true };
    return refresh();
  }

  function status() {
    const key = connectionKey();
    if (!key) return 'unsupported';
    return projection.key === key ? projection.status : 'loading';
  }

  function advertised() {
    return status() === 'supported';
  }

  return {
    invalidate,
    refresh,
    ensureFresh,
    status,
    accountFeatures: () => ({
      accountDirectory: projection.key === connectionKey() && Boolean(projection.accountDirectory),
      hubQuotaReports: projection.key === connectionKey() && Boolean(projection.hubQuotaReports)
    }),
    disclaimerVersion: () => projection.key === connectionKey() ? projection.disclaimerVersion || '' : '',
    advertised
  };
}

/** Merge the authorized fingerprint gate for client mode only; never leak extras. */
function mergeAuthorizedCapabilities(baseCapabilities, { clientMode = false, advertised = false, disclaimerVersion = '', accountDirectory = false, hubQuotaReports = false } = {}) {
  const merged = { ...(baseCapabilities && typeof baseCapabilities === 'object' ? baseCapabilities : {}) };
  delete merged.hubModelFingerprints;
  delete merged.modelFingerprintVersion;
  delete merged.accountDirectory;
  delete merged.hubQuotaReports;
  if (clientMode && accountDirectory) merged.accountDirectory = true;
  if (clientMode && hubQuotaReports) merged.hubQuotaReports = true;
  delete merged.accountProbes;
  delete merged.accountProbesVersion;
  delete merged.disclaimerVersion;
  if (clientMode && disclaimerVersion) {
    merged.accountProbes = true;
    merged.accountProbesVersion = 1;
    merged.disclaimerVersion = disclaimerVersion;
  }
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
