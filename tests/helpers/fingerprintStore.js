'use strict';

const { LIMITS, check } = require('../../src/hub/fingerprints/policy');

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function createMemoryFingerprintStore(options = {}) {
  let clock = typeof options.now === 'number' ? options.now : (typeof options.now === 'function' ? options.now() : Date.now());
  const nowFn = typeof options.now === 'function' ? options.now : () => clock;
  let state = {
    control: { feedRev: 1, dispatchEnabled: true, lastTickAt: null },
    profiles: new Map(),
    bindings: new Map(),
    runs: new Map(),
    samples: new Map(),
    references: new Map(),
    incidents: new Map(),
    reservations: new Map(),
    holds: new Map(),
    audit: []
  };
  let queue = Promise.resolve();

  const now = () => Number(nowFn());
  const activeProfile = (id) => {
    for (const run of state.runs.values()) if (run.activeProfileId === id) return run;
    return null;
  };
  const profileNameIn = (target, profileId) => {
    const profile = target.profiles.get(profileId);
    return profile && !profile.deletedAt && typeof profile.config?.name === 'string'
      ? profile.config.name : null;
  };
  const incidentWithName = (row, target = state) => row
    ? { ...clone(row), profileName: profileNameIn(target, row.profileId) } : null;

  function listRunsIn(target, filters = {}) {
    let rows = [...target.runs.values()];
    for (const key of ['profileId', 'source', 'state', 'identity', 'behavior', 'operationId']) {
      if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') {
        rows = rows.filter(row => row[key] === filters[key]);
      }
    }
    if (filters.fromMs !== undefined && filters.fromMs !== null) {
      rows = rows.filter(row => row.queuedAt >= filters.fromMs);
    }
    if (filters.toMs !== undefined && filters.toMs !== null) {
      rows = rows.filter(row => row.queuedAt < filters.toMs);
    }
    rows.sort((a, b) => b.queuedAt - a.queuedAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    if (filters.cursor) {
      rows = rows.filter(row => row.queuedAt < filters.cursor.at
        || (row.queuedAt === filters.cursor.at && row.id < filters.cursor.id));
    }
    const limit = Math.max(1, Math.min(100, Number(filters.limit) || 25));
    return rows.slice(0, limit + 1).map(clone);
  }

  function listIncidentsIn(target, filters = {}) {
    let rows = [...target.incidents.values()];
    for (const key of ['profileId', 'state', 'severity', 'family']) {
      if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') {
        rows = rows.filter(row => row[key] === filters[key]);
      }
    }
    if (filters.fromMs !== undefined && filters.fromMs !== null) {
      rows = rows.filter(row => row.lastSeen >= filters.fromMs);
    }
    if (filters.toMs !== undefined && filters.toMs !== null) {
      rows = rows.filter(row => row.lastSeen < filters.toMs);
    }
    rows.sort((a, b) => b.lastSeen - a.lastSeen || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    if (filters.cursor) {
      rows = rows.filter(row => row.lastSeen < filters.cursor.at
        || (row.lastSeen === filters.cursor.at && row.id < filters.cursor.id));
    }
    const limit = Math.max(1, Math.min(100, Number(filters.limit) || 25));
    return rows.slice(0, limit + 1).map(row => ({
      ...clone(row),
      profileName: profileNameIn(target, row.profileId)
    }));
  }

  function makeTx(draft) {
    const at = now();
    const tx = {
      now: at,
      control: {
        feedRev: draft.control.feedRev,
        dispatchEnabled: draft.control.dispatchEnabled,
        lastTickAt: draft.control.lastTickAt,
        now: at
      },
      async getProfile(id, { includeDeleted = false } = {}) {
        const row = draft.profiles.get(id);
        if (!row) return null;
        if (!includeDeleted && row.deletedAt) return null;
        return clone(row);
      },
      async listProfiles() {
        return [...draft.profiles.values()].filter(row => !row.deletedAt)
          .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1)).map(clone);
      },
      async insertProfile(p, runtime, dueAt) {
        if (draft.profiles.has(p.id)) throw Object.assign(new Error('profile exists'), { code: 'ER_DUP_ENTRY' });
        draft.profiles.set(p.id, {
          id: p.id,
          configRevision: Number(p.configRevision),
          config: clone(p),
          runtime: clone(runtime || {}),
          dueAt: dueAt ?? null,
          createdAt: at,
          updatedAt: at,
          deletedAt: null
        });
      },
      async saveProfile(p, runtime, dueAt) {
        const row = draft.profiles.get(p.id);
        check(row && !row.deletedAt, 'profile_missing', 404);
        row.configRevision = Number(p.configRevision);
        row.config = clone(p);
        row.runtime = clone(runtime || {});
        row.dueAt = dueAt ?? null;
        row.updatedAt = at;
      },
      async deleteProfileTombstone(id) {
        const row = draft.profiles.get(id);
        if (!row || row.deletedAt) return;
        row.deletedAt = at;
        row.config = {};
        row.runtime = {};
        row.dueAt = null;
        row.updatedAt = at;
      },
      async countProfiles() {
        return [...draft.profiles.values()].filter(row => !row.deletedAt).length;
      },
      async countEnabledSchedules() {
        return [...draft.profiles.values()].filter(row => !row.deletedAt && row.dueAt !== null).length;
      },
      async countQueuedRuns() {
        return [...draft.runs.values()].filter(row => row.state === 'queued').length;
      },
      async getBinding(profileId) {
        const row = draft.bindings.get(profileId);
        return row ? clone(row) : null;
      },
      async putBinding(binding) {
        draft.bindings.set(binding.profileId, {
          profileId: binding.profileId,
          kind: binding.kind || 'api_key',
          bindingRevision: binding.bindingRevision,
          keyVersion: binding.keyVersion,
          envelope: clone(binding.envelope),
          updatedAt: at
        });
      },
      async deleteBinding(profileId) {
        draft.bindings.delete(profileId);
      },
      async listBindingsForKeyVersion(keyVersion, limit = 50) {
        return [...draft.bindings.values()].filter(row => row.keyVersion !== keyVersion)
          .sort((a, b) => a.profileId.localeCompare(b.profileId)).slice(0, limit)
          .map(row => row.profileId);
      },
      async updateBindingEnvelope(profileId, bindingRevision, oldKeyVersion, envelope, newKeyVersion) {
        const row = draft.bindings.get(profileId);
        if (!row || row.bindingRevision !== bindingRevision || row.keyVersion !== oldKeyVersion) return false;
        row.envelope = clone(envelope);
        row.keyVersion = newKeyVersion;
        row.updatedAt = at;
        return true;
      },
      async getRun(id) {
        const row = draft.runs.get(id);
        return row ? clone(row) : null;
      },
      async getRunByOperation(operationId) {
        const row = [...draft.runs.values()].find(item => item.operationId === operationId);
        return row ? clone(row) : null;
      },
      async getActiveRun(profileId) {
        const row = [...draft.runs.values()].find(item => item.activeProfileId === profileId);
        return row ? clone(row) : null;
      },
      async insertRun(run) {
        if (draft.runs.has(run.id)) throw Object.assign(new Error('duplicate run'), { code: 'ER_DUP_ENTRY' });
        if (run.activeProfileId && [...draft.runs.values()].some(row => row.activeProfileId === run.activeProfileId)) {
          throw Object.assign(new Error('duplicate active'), { code: 'ER_DUP_ENTRY' });
        }
        if (run.operationId && [...draft.runs.values()].some(row => row.operationId === run.operationId)) {
          throw Object.assign(new Error('duplicate operation'), { code: 'ER_DUP_ENTRY' });
        }
        if (run.slotAt !== null && run.slotAt !== undefined
          && [...draft.runs.values()].some(row => row.profileId === run.profileId && row.slotAt === run.slotAt)) {
          throw Object.assign(new Error('duplicate slot'), { code: 'ER_DUP_ENTRY' });
        }
        draft.runs.set(run.id, {
          id: run.id,
          profileId: run.profileId,
          activeProfileId: run.activeProfileId || null,
          configRevision: run.configRevision,
          evidenceRevision: run.evidenceRevision,
          bindingRevision: run.bindingRevision,
          source: run.source,
          operationId: run.operationId || null,
          slotAt: run.slotAt ?? null,
          snapshot: clone(run.snapshot),
          state: run.state || 'queued',
          planned: run.planned,
          sent: 0,
          valid: 0,
          outcome: null,
          identity: null,
          behavior: null,
          referenceId: null,
          reasonCodes: [],
          summary: null,
          errorCode: null,
          leaseId: null,
          leaseUntil: null,
          queuedAt: run.queuedAt,
          startedAt: null,
          finishedAt: null,
          retryAt: null
        });
      },
      async claimRun(id, leaseId, leaseMs) {
        const row = draft.runs.get(id);
        const origin = draft.reservations.get(id)?.originKey;
        if (!row || row.state !== 'queued' || !row.activeProfileId || !origin
          || row.queuedAt < at - LIMITS.queueTtlMs) return false;
        const running = [...draft.runs.values()].filter(run => run.state === 'running' && run.activeProfileId);
        if (running.length >= LIMITS.maxActiveRuns
          || running.filter(run => draft.reservations.get(run.id)?.originKey === origin).length >= LIMITS.maxActivePerOrigin) return false;
        row.state = 'running';
        row.leaseId = leaseId;
        row.leaseUntil = at + leaseMs;
        if (row.startedAt === null) row.startedAt = at;
        return true;
      },
      async getLiveRun(id, leaseId) {
        const row = draft.runs.get(id);
        if (!row || row.state !== 'running' || row.leaseId !== leaseId
          || !row.activeProfileId || row.leaseUntil === null || row.leaseUntil <= at) return null;
        return clone(row);
      },
      async insertDispatchMarker(marker) {
        const key = `${marker.runId}:${marker.ordinal}`;
        if (draft.samples.has(key)) throw Object.assign(new Error('duplicate sample'), { code: 'ER_DUP_ENTRY' });
        draft.samples.set(key, {
          runId: marker.runId,
          ordinal: marker.ordinal,
          taskId: marker.taskId || null,
          repeatOf: marker.repeatOf ?? null,
          state: 'dispatched',
          observation: null,
          sentAt: at,
          completedAt: null
        });
      },
      async updateSampleObservation(runId, ordinal, observation, sampleState) {
        const row = draft.samples.get(`${runId}:${ordinal}`);
        if (!row) return;
        row.observation = clone(observation);
        row.state = sampleState;
        row.completedAt = at;
      },
      async incrementSent(runId) {
        const row = draft.runs.get(runId);
        if (row) row.sent += 1;
      },
      async finishRun(id, data) {
        const row = draft.runs.get(id);
        if (!row) return;
        row.state = data.state;
        row.valid = data.valid;
        row.outcome = data.outcome;
        row.identity = data.identity;
        row.behavior = data.behavior;
        row.referenceId = data.referenceId || null;
        row.reasonCodes = clone(data.reasonCodes || []);
        row.summary = clone(data.summary || {});
        row.errorCode = data.errorCode || null;
        row.finishedAt = data.finishedAt || at;
        row.retryAt = data.retryAt ?? null;
        row.activeProfileId = null;
        row.leaseId = null;
        row.leaseUntil = null;
      },
      async cancelRun(id) {
        const row = draft.runs.get(id);
        if (!row || !row.activeProfileId) return false;
        row.state = 'cancelled';
        row.outcome = 'cancelled';
        row.errorCode = 'cancelled';
        row.reasonCodes = ['cancelled'];
        row.finishedAt = at;
        row.activeProfileId = null;
        row.leaseId = null;
        row.leaseUntil = null;
        return true;
      },
      async listExpiredRuns(limit = 20) {
        return [...draft.runs.values()]
          .filter(row => row.activeProfileId && (
            (row.state === 'running' && (row.leaseUntil === null || row.leaseUntil < at))
            || (row.state === 'queued' && row.queuedAt < at - LIMITS.queueTtlMs)))
          .sort((a, b) => a.queuedAt - b.queuedAt || a.id.localeCompare(b.id))
          .slice(0, limit).map(row => row.id);
      },
      async listQueuedRuns(limit = 20) {
        return [...draft.runs.values()].filter(row => row.state === 'queued')
          .sort((a, b) => a.queuedAt - b.queuedAt || a.id.localeCompare(b.id))
          .slice(0, limit).map(row => ({
            ...clone(row),
            originKey: draft.reservations.get(row.id)?.originKey || null
          }));
      },
      async listDueProfileIds(limit = 20) {
        return [...draft.profiles.values()]
          .filter(row => !row.deletedAt && row.dueAt !== null && row.dueAt <= at)
          .sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id))
          .slice(0, limit).map(row => row.id);
      },
      async listSamples(runId) {
        return [...draft.samples.values()].filter(row => row.runId === runId)
          .sort((a, b) => a.ordinal - b.ordinal).map(clone);
      },
      async getReference(id) {
        const row = draft.references.get(id);
        return row ? clone(row) : null;
      },
      async insertReference(reference) {
        draft.references.set(reference.id, {
          id: reference.id,
          profileId: reference.profileId,
          evidenceRevision: reference.evidenceRevision,
          sourceRunIds: clone(reference.sourceRunIds),
          recipeVersion: reference.recipeVersion,
          evaluatorVersion: reference.evaluatorVersion,
          features: clone(reference.features),
          createdAt: at,
          retiredAt: null
        });
      },
      async retireReference(id) {
        const row = draft.references.get(id);
        if (row && row.retiredAt === null) row.retiredAt = at;
      },
      async getActiveIncident(activeKey) {
        const row = [...draft.incidents.values()].find(item => item.activeKey === activeKey);
        return row ? incidentWithName(row, draft) : null;
      },
      async getIncident(id) {
        const row = draft.incidents.get(id);
        return row ? { ...clone(row), profileName: profileNameIn(draft, row.profileId) } : null;
      },
      async listIncidents(filters = {}) {
        return listIncidentsIn(draft, filters);
      },
      async insertIncident(row) {
        if (row.activeKey && [...draft.incidents.values()].some(item => item.activeKey === row.activeKey)) {
          throw Object.assign(new Error('duplicate incident'), { code: 'ER_DUP_ENTRY' });
        }
        draft.incidents.set(row.id, {
          id: row.id,
          profileId: row.profileId,
          evidenceRevision: row.evidenceRevision,
          family: row.family,
          cause: row.cause || null,
          activeKey: row.activeKey || null,
          severity: row.severity,
          state: row.state || 'open',
          revision: row.revision || 1,
          firstRunId: row.firstRunId || null,
          lastRunId: row.lastRunId || null,
          firstSeen: at,
          lastSeen: at,
          occurrences: row.occurrences || 1,
          acknowledgedAt: null,
          resolvedAt: null,
          resolution: null,
          summary: clone(row.summary || {})
        });
      },
      async updateIncident(id, row) {
        const existing = draft.incidents.get(id);
        if (!existing) return;
        existing.severity = row.severity;
        existing.cause = row.cause || null;
        existing.state = row.state;
        existing.revision = row.revision;
        existing.acknowledgedAt = row.acknowledgedAt ?? null;
        existing.lastSeen = at;
        existing.lastRunId = row.lastRunId || existing.lastRunId;
        existing.occurrences = row.occurrences;
        existing.summary = clone(row.summary || {});
      },
      async resolveIncident(id, resolution) {
        const row = draft.incidents.get(id);
        if (!row || row.activeKey === null) return;
        row.activeKey = null;
        row.state = 'resolved';
        row.resolvedAt = at;
        row.resolution = resolution;
        row.revision += 1;
      },
      async resolveFamilyIncidents(profileId, family, resolution) {
        for (const row of draft.incidents.values()) {
          if (row.profileId === profileId && row.family === family && row.activeKey !== null) {
            row.activeKey = null;
            row.state = 'resolved';
            row.resolvedAt = at;
            row.resolution = resolution;
            row.revision += 1;
          }
        }
      },
      async resolveProfileIncidents(profileId, resolution) {
        for (const row of draft.incidents.values()) {
          if (row.profileId === profileId && row.activeKey !== null) {
            row.activeKey = null;
            row.state = 'resolved';
            row.resolvedAt = at;
            row.resolution = resolution;
            row.revision += 1;
          }
        }
      },
      async ackIncident(id) {
        const row = draft.incidents.get(id);
        if (!row || row.state !== 'open') return false;
        row.state = 'acknowledged';
        row.acknowledgedAt = at;
        row.revision += 1;
        return true;
      },
      async listReservationsSince(since) {
        return [...draft.reservations.values()].filter(row => row.reservedAt > since)
          .sort((a, b) => a.reservedAt - b.reservedAt || a.runId.localeCompare(b.runId)).map(clone);
      },
      async insertReservation(reservation) {
        draft.reservations.set(reservation.runId, clone(reservation));
      },
      async getHold(originKey) {
        const row = draft.holds.get(originKey);
        return row ? clone(row) : null;
      },
      async upsertHold(hold) {
        const existing = draft.holds.get(hold.originKey);
        if (!existing) {
          draft.holds.set(hold.originKey, {
            originKey: hold.originKey,
            blockedUntil: hold.blockedUntil,
            reason: hold.reason || null,
            reviewRequired: hold.reviewRequired === true,
            updatedAt: at
          });
          return;
        }
        const useNewReason = hold.blockedUntil >= existing.blockedUntil;
        existing.blockedUntil = Math.max(existing.blockedUntil, hold.blockedUntil);
        if (useNewReason) existing.reason = hold.reason || existing.reason;
        existing.reviewRequired = existing.reviewRequired || hold.reviewRequired === true;
        existing.updatedAt = at;
      },
      async clearHoldReview(originKey) {
        const row = draft.holds.get(originKey);
        if (!row || row.blockedUntil > at) return false;
        row.reviewRequired = false;
        row.updatedAt = at;
        return true;
      },
      async audit(entry) {
        draft.audit.push({
          at: at,
          action: entry.action,
          actorKind: entry.actorKind || 'owner',
          profileId: entry.profileId,
          runId: entry.runId || null,
          incidentId: entry.incidentId || null,
          configRevision: entry.configRevision ?? null,
          reason: entry.reason || null
        });
      }
    };
    return tx;
  }

  const store = {
    get state() { return state; },
    now,
    setNow(value) { clock = value; },
    advance(ms) { clock += ms; },
    setDispatchEnabled(value) { state.control.dispatchEnabled = Boolean(value); },
    async readControl() {
      return {
        feedRev: state.control.feedRev,
        dispatchEnabled: state.control.dispatchEnabled,
        lastTickAt: state.control.lastTickAt,
        now: now()
      };
    },
    async touchWorker() {
      const at = now();
      state.control.lastTickAt = at;
      const active = [...state.runs.values()].some(row => row.activeProfileId);
      const due = [...state.profiles.values()].some(row => !row.deletedAt && row.dueAt !== null && row.dueAt <= at);
      return { now: at, idle: !active && !due };
    },
    async renewLease(id, leaseId, leaseMs) {
      const at = now();
      const row = state.runs.get(id);
      if (!row || row.state !== 'running' || row.leaseId !== leaseId
        || !row.activeProfileId || row.leaseUntil === null || row.leaseUntil <= at) return false;
      row.leaseUntil = at + leaseMs;
      return true;
    },
    async readStatus() {
      const incidents = [...state.incidents.values()];
      const activeIncidents = incidents.filter(row => row.state === 'open' || row.state === 'acknowledged');
      const open = incidents.filter(row => row.state === 'open');
      const acknowledged = incidents.filter(row => row.state === 'acknowledged');
      const high = activeIncidents.some(row => row.severity === 'high');
      const warning = activeIncidents.some(row => row.severity === 'warning');
      const due = [...state.profiles.values()].filter(row => !row.deletedAt && row.dueAt !== null)
        .map(row => row.dueAt).sort((a, b) => a - b);
      return {
        feedRev: state.control.feedRev,
        dispatchEnabled: state.control.dispatchEnabled,
        lastTickAt: state.control.lastTickAt,
        now: now(),
        openCount: open.length,
        unacknowledgedCount: open.length,
        acknowledgedCount: acknowledged.length,
        highestSeverity: high ? 'high' : warning ? 'warning' : null,
        activeRunCount: [...state.runs.values()].filter(row => row.activeProfileId).length,
        nextDueAt: due.length ? due[0] : null,
        recentIncidentIds: activeIncidents
          .sort((a, b) => b.lastSeen - a.lastSeen || b.id.localeCompare(a.id)).slice(0, 10).map(row => row.id)
      };
    },
    async getProfile(id, opts = {}) {
      const row = state.profiles.get(id);
      if (!row || (!opts.includeDeleted && row.deletedAt)) return null;
      return clone(row);
    },
    async listProfiles() {
      return [...state.profiles.values()].filter(row => !row.deletedAt)
        .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)).map(clone);
    },
    async listProfilePage({ cursor, limit }) {
      const rows = await this.listProfiles();
      return rows.filter(row => !cursor || row.createdAt < cursor.at
        || (row.createdAt === cursor.at && row.id < cursor.id))
        .slice(0, limit + 1)
        .map(row => ({ ...row, activeRunId: activeProfile(row.id)?.id || null }));
    },
    async getBinding(profileId) {
      const row = state.bindings.get(profileId);
      return row ? clone(row) : null;
    },
    async getRun(id) {
      const row = state.runs.get(id);
      return row ? clone(row) : null;
    },
    async getRunByOperation(operationId) {
      const row = [...state.runs.values()].find(item => item.operationId === operationId);
      return row ? clone(row) : null;
    },
    async getActiveRun(profileId) {
      const row = activeProfile(profileId);
      return row ? clone(row) : null;
    },
    async getReference(id) {
      const row = state.references.get(id);
      return row ? clone(row) : null;
    },
    async listSamples(runId) {
      return [...state.samples.values()].filter(row => row.runId === runId)
        .sort((a, b) => a.ordinal - b.ordinal).map(clone);
    },
    async getIncident(id) {
      return incidentWithName(state.incidents.get(id));
    },
    async listInsightRuns(from, to) {
      const runs = [...state.runs.values()].filter(row => row.queuedAt >= from
        && row.finishedAt <= to && row.sent > 0 && ['completed', 'failed'].includes(row.state))
        .sort((a, b) => a.finishedAt - b.finishedAt || a.id.localeCompare(b.id));
      return Promise.all(runs.map(async row => ({ ...clone(row), samples: await this.listSamples(row.id) })));
    },
    async readRunStatus(id) {
      const run = state.runs.get(id);
      return run ? { feedRev: state.control.feedRev, now: now(), active: Boolean(run.activeProfileId) } : null;
    },
    async readRunProgress(since = null) {
      const { feedRev } = state.control;
      const items = since === String(feedRev) ? [] : [...state.runs.values()].filter(row => row.activeProfileId).map(clone);
      return { feedRev, items };
    },
    async listRuns(filters = {}) {
      return listRunsIn(state, filters);
    },
    async listIncidents(filters = {}) {
      return listIncidentsIn(state, filters);
    },
    async listQueuedRuns(limit = 20) {
      return [...state.runs.values()].filter(row => row.state === 'queued')
        .sort((a, b) => a.queuedAt - b.queuedAt || a.id.localeCompare(b.id))
        .slice(0, limit).map(row => ({
          ...clone(row),
          originKey: state.reservations.get(row.id)?.originKey || null
        }));
    },
    async listDueProfileIds(nowMs, limit = 20) {
      return [...state.profiles.values()]
        .filter(row => !row.deletedAt && row.dueAt !== null && row.dueAt <= nowMs)
        .sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id))
        .slice(0, limit).map(row => row.id);
    },
    async listExpiredRuns(nowMs, limit = 20) {
      return [...state.runs.values()]
        .filter(row => row.activeProfileId && (
          (row.state === 'running' && (row.leaseUntil === null || row.leaseUntil < nowMs))
          || (row.state === 'queued' && row.queuedAt < nowMs - LIMITS.queueTtlMs)))
        .sort((a, b) => a.queuedAt - b.queuedAt || a.id.localeCompare(b.id))
        .slice(0, limit).map(row => row.id);
    },
    async listBindingsForKeyVersion(keyVersion, limit = 50) {
      return [...state.bindings.values()].filter(row => row.keyVersion !== keyVersion)
        .sort((a, b) => a.profileId.localeCompare(b.profileId)).slice(0, limit)
        .map(row => row.profileId);
    },
    async prune(nowMs = now()) {
      const day = 86400000;
      const hour = 3600000;
      const counts = {};
      const finishedIds = new Set([...state.runs.values()]
        .filter(row => row.finishedAt !== null).map(row => row.id));
      let deleted = 0;
      for (const [key, row] of state.samples) {
        if (deleted >= 200) break;
        if (row.sentAt < nowMs - LIMITS.samplesRetentionDays * day && finishedIds.has(row.runId)) {
          state.samples.delete(key);
          deleted += 1;
        }
      }
      counts.samples = deleted;
      deleted = 0;
      for (const [id, row] of [...state.runs]) {
        if (deleted >= 200) break;
        if (row.finishedAt !== null && row.finishedAt < nowMs - LIMITS.runsRetentionDays * day) {
          state.runs.delete(id);
          for (const [key, sample] of [...state.samples]) if (sample.runId === id) state.samples.delete(key);
          deleted += 1;
        }
      }
      counts.runs = deleted;
      deleted = 0;
      for (const [id, row] of [...state.incidents]) {
        if (deleted >= 200) break;
        if (row.resolvedAt !== null && row.resolvedAt < nowMs - LIMITS.incidentsRetentionDays * day) {
          state.incidents.delete(id);
          deleted += 1;
        }
      }
      counts.incidents = deleted;
      deleted = 0;
      for (const [key, row] of [...state.references]) {
        if (deleted >= 200) break;
        if (row.retiredAt !== null && row.retiredAt < nowMs - LIMITS.referencesRetentionDays * day) {
          state.references.delete(key);
          deleted += 1;
        }
      }
      counts.references = deleted;
      state.audit = state.audit.filter(row => !(row.at < nowMs - LIMITS.auditRetentionDays * day));
      for (const [key, row] of [...state.reservations]) {
        if (row.reservedAt < nowMs - LIMITS.reservationsRetentionHours * hour) state.reservations.delete(key);
      }
      for (const [key, row] of [...state.holds]) {
        if (row.blockedUntil < nowMs - 48 * hour && !row.reviewRequired) state.holds.delete(key);
      }
      for (const [id, row] of [...state.profiles]) {
        if (row.deletedAt === null || row.deletedAt >= nowMs - LIMITS.tombstonesRetentionDays * day) continue;
        const hasRuns = [...state.runs.values()].some(item => item.profileId === id);
        const hasReferences = [...state.references.values()].some(item => item.profileId === id);
        const hasIncidents = [...state.incidents.values()].some(item => item.profileId === id);
        const hasBinding = state.bindings.has(id);
        if (!hasRuns && !hasReferences && !hasIncidents && !hasBinding) state.profiles.delete(id);
      }
      return counts;
    },
    write(work) {
      const run = async () => {
        const draft = clone(state);
        const tx = makeTx(draft);
        const result = await work(tx);
        draft.control.feedRev += 1;
        state = draft;
        return result;
      };
      const next = queue.then(run, run);
      queue = next.catch(() => {});
      return next;
    }
  };
  return store;
}

module.exports = { createMemoryFingerprintStore };
