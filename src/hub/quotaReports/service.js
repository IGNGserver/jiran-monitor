'use strict';

const crypto = require('node:crypto');
const { normalizeReportedProvider } = require('../../shared/limits');
const { issueKey, active, invalidKey } = require('./auth');
const { mergeObservations } = require('./observations');
const { QuotaError, sourceSettings } = require('./validation');

function project(row, source, now, fallback = false) {
  const id = 'reported:' + row.report_id;
  const name = row.preferences?.alias || row.display_name || row.report_id.slice(0, 8);
  const provider = normalizeReportedProvider({
    provider: row.provider, accountId: id, accountKey: id, accountName: name,
    accountLabel: name, planLabel: row.plan_label, authority: 'hub', source: 'api',
    status: row.status, stale: fallback || (row.status !== 'ok' && row.observed_at != null) || row.stale_at <= now,
    updatedAt: row.observed_at, lastSuccessAt: row.observed_at, lastAttemptAt: row.last_attempt_at,
    windows: row.windows_json, balance: row.balance_json
  }, {
    sourceId: row.source_id, sourceName: source.source_name, sourceKind: source.source_kind,
    receivedAt: row.received_at, staleAt: row.stale_at, expiresAt: row.expires_at
  });
  provider.displayName = name;
  return provider;
}

function sourceInfo(row) {
  return {
    sourceId: row.source_id, sourceName: row.source_name, sourceKind: row.source_kind,
    enabled: Boolean(row.enabled), keyConfigured: Boolean(row.key_configured ?? row.key_digest),
    keyVersion: row.key_version, staleAfterSeconds: row.stale_after_seconds,
    expireAfterSeconds: row.expire_after_seconds, accountLimit: row.account_limit,
    createdAt: row.created_at, updatedAt: row.updated_at, revokedAt: row.revoked_at,
    lastReportAt: row.last_report_at, lastUpdatedAt: row.last_updated_at,
    ...(row.account_count !== undefined ? {
      accountCount: Number(row.account_count), freshCount: Number(row.fresh_count), staleCount: Number(row.stale_count)
    } : {})
  };
}

function capacityError() {
  return new QuotaError(409, 'source_capacity_exceeded');
}

// Include disabled/expired rows so re-enabling a source cannot exceed the
// budget. Reserve the stale flag for every row before its boundary arrives.
function checkCapacity(sources, reports, source) {
  const byId = new Map(sources.map(s => [s.source_id, s]));
  byId.set(source.source_id, source);
  if (reports.length > 512 || reports.filter(r => r.source_id === source.source_id).length > source.account_limit) {
    throw capacityError();
  }
  let bytes = 2;
  for (const row of reports) {
    bytes += 1 + Buffer.byteLength(JSON.stringify(project(row, byId.get(row.source_id), Infinity)));
    if (bytes > 2 * 1024 * 1024) throw capacityError();
  }
}

function deadlines(anchor, source) {
  return {
    stale_at: new Date(+anchor + source.stale_after_seconds * 1000),
    expires_at: new Date(+anchor + source.expire_after_seconds * 1000)
  };
}

async function manage(store, action, id, input, now) {
  const create = action === 'create';
  const issued = create || action === 'rotate-key' ? issueKey() : null;
  return store.write(async tx => {
    const previous = tx.sources.find(s => s.source_id === id);
    if (!create && !previous) throw new QuotaError(404, 'not_found');
    if (create && tx.sources.length >= 8) throw capacityError();
    if (action === 'delete') {
      await tx.remove(id);
      return { sourceId: id, changed: active(previous) };
    }
    const source = {
      ...(previous || { source_id: crypto.randomUUID(), created_at: now, key_version: 0,
        last_report_at: null, last_updated_at: null, revoked_at: null }),
      updated_at: now
    };
    if (issued) {
      source.key_digest = issued.keyDigest;
      source.key_id = issued.keyId;
      source.key_version++;
      source.revoked_at = null;
    } else if (action === 'revoke-key') {
      source.key_digest = null;
      source.key_version++;
      source.revoked_at = now;
    }
    let changed = false;
    if (create || action === 'patch') {
      const settings = sourceSettings(input, previous);
      Object.assign(source, settings);
      if (!create) {
        const reports = await tx.reports();
        const own = reports.filter(row => row.source_id === id);
        const reschedule = source.stale_after_seconds !== previous.stale_after_seconds
          || source.expire_after_seconds !== previous.expire_after_seconds;
        if (reschedule) {
          for (const row of own) {
            const anchor = row.observed_at ?? (+row.stale_at - previous.stale_after_seconds * 1000);
            Object.assign(row, deadlines(anchor, source));
          }
          await tx.saveReports(own);
        }
        checkCapacity(tx.sources, reports, source);
        changed = own.length > 0 && (reschedule || previous.source_name !== source.source_name
          || previous.source_kind !== source.source_kind);
      }
    }
    // Also invalidate pending authorizations across disable/re-enable.
    if (previous && Boolean(previous.enabled) !== Boolean(source.enabled)) source.key_version++;
    await tx.saveSource(source, create);
    return { source: sourceInfo(source), ...(issued ? { key: issued.key } : {}),
      changed: !create && (changed || active(previous) !== active(source)) };
  });
}

async function submit(store, auth, accounts, now, schemaVersion = 1) {
  return store.write(async tx => {
    const source = tx.sources.find(s => s.source_id === auth.sourceId);
    if (!active(source) || source.key_id !== auth.keyId || source.key_version !== auth.version) throw invalidKey();
    const reports = await tx.reports();
    const own = new Map(reports.filter(r => r.source_id === auth.sourceId).map(r => [r.provider + ':' + r.external_id, r]));
    const identities = new Map((await tx.identities?.(source.source_id) || []).map(r => [r.provider + ':' + r.external_id, r]));
    const observations = new Map();
    if (schemaVersion === 2) {
      const ids = accounts.map(a => identities.get(a.provider + ':' + a.externalId)?.report_id).filter(Boolean);
      for (const row of await tx.observations(ids)) observations.set(row.report_id, row.observations);
    }
    const evidenceWrites = [];
    let allocated = identities.size;
    const summary = { received: accounts.length, created: 0, updated: 0, unchanged: 0, outdated: 0 };
    const writes = [];
    function applyQuota(account, index, identity) {
      const { provider, externalId, observedAt, status, windows, balance, displayName, planLabel } = account;
      if (+observedAt + source.expire_after_seconds * 1000 <= +now) {
        throw new QuotaError(422, 'invalid_quota_report', { index, field: 'observedAt', code: 'expired' });
      }
      const previous = own.get(provider + ':' + externalId);
      const digest = crypto.createHash('sha256').update(JSON.stringify(account)).digest();
      if (previous && +previous.last_attempt_at > +observedAt) return 'outdated';
      if (previous && +previous.last_attempt_at === +observedAt) {
        if (!digest.equals(previous.last_attempt_digest)) throw new QuotaError(409, 'observation_conflict');
        return 'unchanged';
      }
      const row = previous || {
        report_id: identity?.report_id || crypto.randomUUID(), source_id: auth.sourceId, external_id: externalId,
        provider, created_at: now, observed_at: null, payload_digest: null,
        windows_json: [], balance_json: null, ...deadlines(observedAt, source)
      };
      if (!previous) reports.push(row);
      if (status === 'ok') {
        Object.assign(row, { windows_json: windows, balance_json: balance, observed_at: observedAt,
          payload_digest: digest, ...deadlines(observedAt, source) });
      }
      Object.assign(row, {
        display_name: displayName || (status === 'unavailable' && row.display_name) || '',
        plan_label: planLabel || (status === 'unavailable' && row.plan_label) || '',
        status, last_attempt_at: observedAt, last_attempt_digest: digest, received_at: now, updated_at: now
      });
      writes.push(row);
      return previous ? 'updated' : 'created';
    }
    const results = accounts.map((account, index) => {
      const { evidence, hasQuota, ...quota } = account;
      const key = account.provider + ':' + account.externalId;
      const known = identities.get(key) || own.get(key);
      if (!known && ++allocated > 4096) throw capacityError();
      const identity = known || { report_id: crypto.randomUUID(), source_id: source.source_id,
        external_id: account.externalId, provider: account.provider, display_name: account.displayName };
      let outcome = hasQuota === false ? 'outdated' : applyQuota(quota, index, identity);
      if (evidence) {
        const merged = mergeObservations(observations.get(identity.report_id), evidence);
        if (merged.outcome === 'updated') {
          evidenceWrites.push({ ...identity, observations: merged.next });
          if (outcome !== 'created') outcome = known ? 'updated' : 'created';
        } else if (outcome === 'outdated') outcome = merged.outcome;
      }
      summary[outcome]++;
      return { index, outcome };
    });
    if (writes.length) {
      checkCapacity(tx.sources, reports, source);
      await tx.saveReports(writes);
    }
    if (evidenceWrites.length) {
      await tx.saveObservations(evidenceWrites);
    }
    if ((writes.length || evidenceWrites.length) && tx.activeCounts) {
      const counts = await tx.activeCounts(source.source_id, now);
      if (counts.own > source.account_limit || counts.total > 512) throw capacityError();
    }
    await tx.saveSource({ ...source, last_report_at: now, ...(writes.length || evidenceWrites.length ? { last_updated_at: now } : {}) });
    return { schemaVersion, receivedAt: now, summary, results };
  });
}

module.exports = { manage, submit, sourceInfo, project };
