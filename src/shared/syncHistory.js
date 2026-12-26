'use strict';

const crypto = require('node:crypto');
const { TEAM_USAGE_CLIENTS } = require('./clientTracking');

const DEFAULT_HISTORY_ACK_MAX_AGE_MS = 30 * 60 * 1000;

const historyDigestMemo = new WeakMap();

function computeHistoryDigest(history, timeZone = '') {
  if (history === null) return 'null';
  if (!history || typeof history !== 'object') return '';
  const tz = String(timeZone || '');
  const cached = historyDigestMemo.get(history);
  if (cached && cached.timeZone === tz) return cached.digest;
  const hash = crypto.createHash('sha1');
  hash.update(tz);
  hash.update('\0');
  hash.update(JSON.stringify(history));
  const digest = hash.digest('hex');
  historyDigestMemo.set(history, { timeZone: tz, digest });
  return digest;
}

// A history document is optional on most watch ticks. Its owner must be
// known even before the first successful upload. A team opt-out or a new
// fleet calendar also invalidates a queued document from the old scope.
function historyScopeKey(summary) {
  const clients = Array.isArray(summary.trackedClients) ? summary.trackedClients : [];
  return JSON.stringify([
    String(summary.deviceId || summary.id || ''),
    String(summary.periodWindows?.timeZone || ''),
    summary.historyAvailable !== false,
    ...TEAM_USAGE_CLIENTS.map((id) => clients.includes(id))
  ]);
}

// Partial desktop previews and coalesced agent ticks can omit history.
// Preserve the newest explicit document, including a deliberate null.
function carryUsageHistory(previous, next) {
  if (previous?.history === undefined || next.history !== undefined
    || historyScopeKey(previous) !== historyScopeKey(next)) return next;
  return { ...next, history: previous.history };
}

function createSyncHistoryTracker(options = {}) {
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const maxAckAgeMs = Number.isFinite(Number(options.maxAckAgeMs)) && Number(options.maxAckAgeMs) >= 0
    ? Number(options.maxAckAgeMs)
    : DEFAULT_HISTORY_ACK_MAX_AGE_MS;
  let scope;
  let target;
  let acknowledged;
  let pending;
  let currentAttempt;

  function reset() {
    scope = undefined;
    target = undefined;
    acknowledged = undefined;
    pending = undefined;
    currentAttempt = undefined;
  }

  function prepare(summary, { targetKey = '' } = {}) {
    if (!summary || typeof summary !== 'object') {
      return { summary, commitAck() {}, handleFailure() {} };
    }
    const key = historyScopeKey(summary);
    if (target !== targetKey || scope !== key) {
      reset();
      target = targetKey;
      scope = key;
    }
    const attempt = Symbol();
    currentAttempt = attempt;
    if (acknowledged) {
      const age = Number(now()) - acknowledged.at;
      if (age < 0 || (maxAckAgeMs > 0 && age >= maxAckAgeMs)) acknowledged = undefined;
    }

    const supplied = Object.hasOwn(summary, 'history') && summary.history !== undefined;
    const document = supplied ? {
      history: summary.history,
      digest: computeHistoryDigest(summary.history, summary.periodWindows?.timeZone)
    } : pending;
    const send = document && document.digest !== acknowledged?.digest;
    let outgoing = summary;
    if (send) {
      // A lost response may mean the server already stored the replacement.
      // Explicitly send a later revert even if it matches an older ACK.
      acknowledged = undefined;
      pending = document;
      if (!supplied) outgoing = { ...summary, history: document.history };
    } else if (supplied) {
      outgoing = { ...summary };
      delete outgoing.history;
    }

    return {
      summary: outgoing,
      historyOmitted: !send,
      commitAck() {
        if (currentAttempt !== attempt) return;
        currentAttempt = undefined;
        if (!send) return;
        acknowledged = { digest: document.digest, at: Number(now()) };
        pending = undefined;
      },
      handleFailure(error) {
        if (currentAttempt !== attempt) return;
        currentAttempt = undefined;
        const status = Number(error?.status ?? error?.statusCode ?? 0);
        if (status === 401 || status === 404) {
          acknowledged = undefined;
          pending = document;
        }
      }
    };
  }

  return { prepare, reset };
}

module.exports = { carryUsageHistory, computeHistoryDigest, createSyncHistoryTracker, historyScopeKey };
