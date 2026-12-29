'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { MAX_JSON_BODY_BYTES, MAX_MAP_ENTRIES } = require('../shared/wireValidation');

const BASE_LIFETIME_MS = 10 * 60 * 1000;
const SESSION_PERIODS = ['today', 'month'];

function invalidDelta() {
  throw Object.assign(new Error('Invalid session delta'), { code: 'invalid_payload' });
}

function restoreRows(previous, rows) {
  if (!Array.isArray(rows) || rows.length > MAX_MAP_ENTRIES) invalidDelta();
  const entries = Object.entries(previous || {});
  const sessions = Object.create(null);
  let count = 0;
  function add([key, row]) {
    if (Object.hasOwn(sessions, key) || ++count > MAX_MAP_ENTRIES) invalidDelta();
    sessions[key] = row;
  }
  for (const pair of rows) {
    if (!Array.isArray(pair) || pair.length !== 2) invalidDelta();
    if (typeof pair[0] === 'string') {
      const row = pair[1];
      if (!row || typeof row !== 'object' || Array.isArray(row)) invalidDelta();
      add(pair);
      continue;
    }
    const [start, length] = pair;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length)
      || start < 0 || length <= 0 || start + length > entries.length) invalidDelta();
    for (let i = start; i < start + length; i++) add(entries[i]);
  }
  return sessions;
}

// Transport dictionary only. Never infer missing data from the display or
// ledger baseline: transfers, opt-outs and project filtering can change them.
// Hold only the last confirmed session maps per device, with hard byte, count
// and lifetime limits. A restart or eviction simply requires a full upload.
function createIngestSessionCache({ maxBytes = 8 * MAX_JSON_BODY_BYTES, maxDevices = 64 } = {}) {
  const bases = new Map();
  let bytes = 0;

  function drop(deviceId) {
    const entry = bases.get(deviceId);
    if (!entry) return;
    clearTimeout(entry.timer);
    bytes -= entry.data.length;
    bases.delete(deviceId);
  }

  function remember(record) {
    const { deviceId } = record;
    drop(deviceId);
    if (typeof deviceId !== 'string' || !deviceId || record.limitsOnly || record.periods) return null;
    const maps = {};
    for (const name of SESSION_PERIODS) {
      const sessions = record[name]?.sessions;
      if (sessions === undefined) continue;
      if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) return null;
      maps[name] = sessions;
    }
    // A deeply nested optional field can exceed JSON.stringify's recursion
    // limit. The write has committed, so just omit the optional cache hint.
    let data;
    try { data = Buffer.from(JSON.stringify(maps)); } catch (_) { return null; }
    if (data.length < 1024 || data.length > maxBytes || maxDevices < 1) return null;
    while (bases.size >= maxDevices || bytes + data.length > maxBytes) drop(bases.keys().next().value);
    const id = randomUUID();
    const timer = setTimeout(() => drop(deviceId), BASE_LIFETIME_MS);
    timer.unref?.();
    bases.set(deviceId, { id, data, timer });
    bytes += data.length;
    return id;
  }

  function restore({ base, digest, record }) {
    if (!record || typeof record.deviceId !== 'string' || record.limitsOnly || record.periods) invalidDelta();
    const entry = bases.get(record.deviceId);
    if (!entry || entry.id !== base) return null;
    const maps = JSON.parse(entry.data);
    const payload = { ...record };
    for (const name of SESSION_PERIODS) {
      const period = record[name];
      if (period?.sessions === undefined) continue;
      payload[name] = { ...period, sessions: restoreRows(maps[name], period.sessions) };
    }
    const body = JSON.stringify(payload);
    if (Buffer.byteLength(body) > MAX_JSON_BODY_BYTES) {
      throw Object.assign(new Error('Expanded ingest exceeds the body limit'), { code: 'payload_too_large' });
    }
    // Reject a valid-looking range that happened to select the wrong rows.
    if (createHash('sha256').update(body).digest('base64url') !== digest) invalidDelta();
    return payload;
  }

  return { drop, remember, restore, clear() { for (const id of bases.keys()) drop(id); } };
}

module.exports = { createIngestSessionCache };
