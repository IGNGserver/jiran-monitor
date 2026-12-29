'use strict';

const { createHash } = require('node:crypto');
const { historyScopeKey } = require('./syncHistory');

const MIN_SNAPSHOT_BYTES = 8192;
const MIN_SAVINGS_BYTES = 1024;
const BASE_LIFETIME_MS = 10 * 60 * 1000;

// Index the exact wire rows, including their keys. A range refers only to
// consecutive unchanged rows in the last acknowledged map. The new list is
// complete and ordered, so removals, reordering and an explicit clear need
// no merge rules and cannot leave a deleted session behind.
function indexSessions(sessions, previous) {
  const index = new Map();
  const entries = Object.entries(sessions);
  const rows = previous ? [] : entries;
  for (const entry of entries) {
    const key = JSON.stringify(entry);
    const offset = previous?.get(key);
    index.set(key, index.size);
    if (!previous) continue;
    if (offset === undefined) {
      rows.push(entry);
    } else {
      const last = rows.at(-1);
      if (typeof last?.[0] === 'number' && last[0] + last[1] === offset) last[1]++;
      else rows.push([offset, 1]);
    }
  }
  return { index, rows };
}

// Each uploader owns at most one acknowledged snapshot. Retain strings from
// the budgeted, privacy-filtered payload, never mutable collector objects.
function createSessionUploadTracker({ now = Date.now } = {}) {
  let base;
  let current;
  let cooldown;

  function reset() {
    base = undefined;
    current = undefined;
    cooldown = undefined;
  }

  function prepare({ payload, body, bytes }, target) {
    const prior = base;
    base = undefined;
    current = undefined;
    const at = now();
    if (cooldown?.target === target && at >= cooldown.at && at - cooldown.at < BASE_LIFETIME_MS) return null;
    cooldown = undefined;
    if (bytes < MIN_SNAPSHOT_BYTES || !payload?.deviceId || payload.limitsOnly || payload.periods) return null;
    const periods = ['today', 'month'].filter((name) => payload[name]?.sessions !== undefined);
    if (!periods.length || periods.some((name) => {
      const sessions = payload[name].sessions;
      return !sessions || typeof sessions !== 'object' || Array.isArray(sessions);
    })) return null;

    const scope = JSON.stringify([target, historyScopeKey(payload), payload.projectsEnabled !== false,
      payload.periodWindows?.today?.key, payload.periodWindows?.month?.key]);
    const age = prior ? at - prior.at : -1;
    const previous = prior?.scope === scope && age >= 0 && age < BASE_LIFETIME_MS ? prior : null;
    const indexes = {};
    let delta = null;
    if (previous) {
      const record = { ...payload };
      for (const name of periods) {
        const sessions = payload[name].sessions;
        const { index, rows } = indexSessions(sessions, previous.indexes[name]);
        indexes[name] = index;
        record[name] = { ...payload[name], sessions: rows };
      }
      const digest = createHash('sha256').update(body).digest('base64url');
      const compact = JSON.stringify({ base: previous.id, digest, record });
      const size = Buffer.byteLength(compact);
      if (size + Math.max(MIN_SAVINGS_BYTES, bytes / 10) <= bytes) delta = { body: compact, bytes: size };
    }
    const attempt = Symbol();
    current = attempt;
    let missed = false;
    return {
      delta,
      // Allow one restart to re-establish a base. A proxy blocking the route
      // or replicas losing consecutive bases must not double every upload.
      rebase(status) {
        if (current !== attempt) return false;
        if (status === 409 && !previous?.missed) {
          missed = true;
          return true;
        }
        cooldown = { target, at: now() };
        current = undefined;
        return false;
      },
      commitAck(response) {
        if (current !== attempt) return;
        current = undefined;
        const id = response.headers?.get?.('x-jiran-session-base');
        if (!id || !/^[0-9a-f-]{36}$/.test(id)) return;
        if (!previous) {
          // Older Hubs never request a dictionary. Only index a full body
          // after its ACK, using the immutable bytes that actually went out.
          const sent = JSON.parse(body);
          for (const name of periods) indexes[name] = indexSessions(sent[name].sessions).index;
        }
        base = { id, scope, indexes, missed, at: now() };
      }
    };
  }

  return { prepare, reset };
}

module.exports = { createSessionUploadTracker };
