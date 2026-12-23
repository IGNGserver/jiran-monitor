'use strict';

// Classify why the sync stream is offline into a stable machine code. The main
// process knows the raw HTTP status / network errno; the renderer maps the code
// to a localized string. Pure and dependency-free so it is trivially testable.
const ERRNO_REASONS = {
  ECONNREFUSED: 'refused',
  ETIMEDOUT: 'timeout',
  request_timeout: 'timeout',
  ENOTFOUND: 'dns',
  EAI_AGAIN: 'dns',
  EHOSTUNREACH: 'unreachable',
  ENETUNREACH: 'unreachable'
};

function classifyStreamFailure({ status = null, errorCode = null, message = null, eof = false } = {}) {
  if (eof) return { reason: 'disconnected', detail: null };
  if (errorCode) {
    if (ERRNO_REASONS[errorCode]) return { reason: ERRNO_REASONS[errorCode], detail: null };
    return { reason: 'network', detail: errorCode };
  }
  if (status != null) {
    if (status === 401 || status === 403) return { reason: 'unauthorized', detail: null };
    return { reason: 'server_error', detail: String(status) };
  }
  return { reason: 'network', detail: message || null };
}

function stableSyncFailureCode(error, fallback = 'sync_failed') {
  const status = Number(error?.status ?? error?.statusCode ?? error?.response?.status);
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 408) return 'request_timeout';
  if (status === 429) return 'rate_limited';
  if (Number.isInteger(status) && status >= 500) return 'hub_server_error';
  const code = String(error?.code || error?.cause?.code || '').trim().toLowerCase();
  if (code === 'request_timeout' || code === 'etimedout' || code === 'timeout') return 'request_timeout';
  if (code === 'econnrefused') return 'refused';
  if (code === 'enotfound' || code === 'eai_again') return 'dns';
  if (code === 'enetunreach' || code === 'ehostunreach') return 'unreachable';
  if (code === 'abort_err' || code === 'aborted' || code === 'aborterror') return 'aborted';
  return code.replace(/[^a-z0-9_-]/g, '_').slice(0, 64) || fallback;
}

module.exports = { classifyStreamFailure, stableSyncFailureCode };
