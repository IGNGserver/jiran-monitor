'use strict';

const { check, LIMITS } = require('./policy');

const date = ms => (ms === null || ms === undefined ? null : new Date(Number(ms)));
const ms = value => {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const parseJson = (value, fallback = null) => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
};
const jsonText = value => JSON.stringify(value);
const int = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};
const bool = value => Boolean(value);

function mapProfile(row) {
  if (!row) return null;
  return {
    id: row.id,
    configRevision: Number(row.config_rev),
    config: parseJson(row.config_json, {}),
    runtime: parseJson(row.runtime_json, {}),
    dueAt: ms(row.due_at),
    createdAt: ms(row.created_at),
    updatedAt: ms(row.updated_at),
    deletedAt: ms(row.deleted_at)
  };
}

function hydrateProfile(row) {
  if (!row) return null;
  const config = (row.config && typeof row.config === 'object') ? row.config : {};
  const p = {
    id: row.id,
    name: config.name,
    baseUrl: config.baseUrl,
    protocol: config.protocol,
    requestedModel: config.requestedModel,
    expectedModel: config.expectedModel,
    acceptedAliases: Array.isArray(config.acceptedAliases) ? config.acceptedAliases : [],
    recipe: config.recipe,
    allowPrivateNetwork: config.allowPrivateNetwork === true,
    authKind: config.authKind || 'api_key',
    credentialConfigured: config.credentialConfigured === true,
    bindingRev: Number(config.bindingRev ?? config.bindingRevision ?? 0),
    evidenceRev: Number(config.evidenceRev ?? config.evidenceRevision ?? 1),
    configRevision: Number(row.configRevision ?? config.configRevision ?? 1),
    referenceId: config.referenceId || null
  };
  return { p, runtime: (row.runtime && typeof row.runtime === 'object') ? row.runtime : {} };
}

function mapBinding(row) {
  if (!row) return null;
  return {
    profileId: row.profile_id,
    kind: row.kind,
    bindingRevision: Number(row.binding_rev),
    keyVersion: row.key_version,
    envelope: parseJson(row.envelope, null),
    updatedAt: ms(row.updated_at)
  };
}

function mapRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    profileId: row.profile_id,
    activeProfileId: row.active_profile_id || null,
    configRevision: Number(row.config_rev),
    evidenceRevision: Number(row.evidence_rev),
    bindingRevision: Number(row.binding_rev),
    source: row.source,
    operationId: row.operation_id || null,
    slotAt: ms(row.slot_at),
    snapshot: parseJson(row.snapshot, {}),
    state: row.state,
    planned: Number(row.planned),
    sent: Number(row.sent),
    valid: Number(row.valid),
    outcome: row.outcome || null,
    identity: row.identity || null,
    behavior: row.behavior || null,
    referenceId: row.reference_id || null,
    reasonCodes: parseJson(row.reason_codes, []),
    summary: parseJson(row.summary, null),
    errorCode: row.error_code || null,
    leaseId: row.lease_id || null,
    leaseUntil: ms(row.lease_until),
    queuedAt: ms(row.queued_at),
    startedAt: ms(row.started_at),
    finishedAt: ms(row.finished_at),
    retryAt: ms(row.retry_at)
  };
}

function mapSample(row) {
  return {
    runId: row.run_id,
    ordinal: Number(row.ordinal),
    taskId: row.task_id || null,
    repeatOf: row.repeat_of === null || row.repeat_of === undefined ? null : Number(row.repeat_of),
    state: row.state,
    observation: parseJson(row.observation, null),
    sentAt: ms(row.sent_at),
    completedAt: ms(row.completed_at)
  };
}

function mapReference(row) {
  if (!row) return null;
  return {
    id: row.id,
    profileId: row.profile_id,
    evidenceRevision: Number(row.evidence_rev),
    sourceRunIds: parseJson(row.source_run_ids, []),
    recipeVersion: row.recipe_version,
    evaluatorVersion: row.evaluator_version,
    features: parseJson(row.features, {}),
    createdAt: ms(row.created_at),
    retiredAt: ms(row.retired_at)
  };
}

function mapIncident(row) {
  if (!row) return null;
  return {
    id: row.id,
    profileId: row.profile_id,
    profileName: row.profile_name || null,
    evidenceRevision: Number(row.evidence_rev),
    family: row.family,
    cause: row.cause || null,
    activeKey: row.active_key || null,
    severity: row.severity,
    state: row.state,
    revision: Number(row.rev),
    firstRunId: row.first_run_id || null,
    lastRunId: row.last_run_id || null,
    firstSeen: ms(row.first_seen),
    lastSeen: ms(row.last_seen),
    occurrences: Number(row.occurrences),
    acknowledgedAt: ms(row.acknowledged_at),
    resolvedAt: ms(row.resolved_at),
    resolution: row.resolution || null,
    summary: parseJson(row.summary, {})
  };
}

function mapReservation(row) {
  return {
    runId: row.run_id,
    originKey: row.origin_key,
    routeKey: row.route_key,
    reservedAt: ms(row.reserved_at),
    requestCount: Number(row.request_count),
    outputCeiling: Number(row.output_ceiling),
    inputBytes: Number(row.input_bytes || 0),
    manual: bool(row.manual)
  };
}

function mapHold(row) {
  if (!row) return null;
  return {
    originKey: row.origin_key,
    blockedUntil: ms(row.blocked_until),
    reason: row.reason || null,
    reviewRequired: bool(row.review_required),
    updatedAt: ms(row.updated_at)
  };
}

function createMysqlFingerprintStore({ pool, transaction }) {
  check(pool && typeof pool.execute === 'function' && typeof transaction === 'function',
    'storage_unavailable', 503);

  async function query(sql, args = []) {
    const [rows] = await pool.execute(sql, args);
    return rows;
  }
  async function one(sql, args = []) {
    const rows = await query(sql, args);
    return rows[0] || null;
  }

  async function readControl() {
    const row = await one(`SELECT feed_rev, dispatch_enabled, last_tick_at, UTC_TIMESTAMP(3) AS clock
      FROM hub_fp_control WHERE id=1`);
    check(row, 'storage_unavailable', 503);
    return {
      feedRev: Number(row.feed_rev),
      dispatchEnabled: bool(row.dispatch_enabled),
      lastTickAt: ms(row.last_tick_at),
      now: ms(row.clock)
    };
  }

  async function touchWorker() {
    await query('UPDATE hub_fp_control SET last_tick_at=UTC_TIMESTAMP(3) WHERE id=1');
    // Both existence checks use indexed columns. Keep the time and due
    // boundary on the same MySQL clock, including the exact scheduled tick.
    const row = await one(`SELECT UTC_TIMESTAMP(3) AS clock,
      EXISTS(SELECT 1 FROM hub_fp_runs WHERE active_profile_id IS NOT NULL) AS has_active,
      EXISTS(SELECT 1 FROM hub_fp_profiles WHERE deleted_at IS NULL AND due_at<=UTC_TIMESTAMP(3)) AS has_due`);
    return {
      now: ms(row?.clock) || Date.now(),
      idle: Number(row?.has_active) === 0 && Number(row?.has_due) === 0
    };
  }
  async function renewLease(id, leaseId, leaseMs) {
    const [result] = await pool.execute(`UPDATE hub_fp_runs
      SET lease_until=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND)
      WHERE id=? AND lease_id=? AND state='running' AND active_profile_id IS NOT NULL
        AND lease_until>UTC_TIMESTAMP(3)`, [Math.max(1, Math.ceil(leaseMs / 1000)), id, leaseId]);
    return Number(result?.affectedRows || 0) === 1;
  }

  async function readStatus() {
    // Read counts and recent ids from one snapshot. Keep the aggregate
    // independent of the ten-row limit and retain the empty inbox.
    const rows = await query(`SELECT c.feed_rev, c.dispatch_enabled, c.last_tick_at, UTC_TIMESTAMP(3) AS clock,
      i.id AS recent_id, counts.open_count, counts.acknowledged_count, counts.severity_rank,
      (SELECT COUNT(*) FROM hub_fp_runs WHERE active_profile_id IS NOT NULL) AS active_run_count,
      (SELECT MIN(due_at) FROM hub_fp_profiles WHERE deleted_at IS NULL AND due_at IS NOT NULL) AS next_due_at
      FROM hub_fp_control c CROSS JOIN (
        SELECT COUNT(CASE WHEN state='open' THEN 1 END) AS open_count,
          COUNT(CASE WHEN state='acknowledged' THEN 1 END) AS acknowledged_count,
          MAX(CASE severity WHEN 'high' THEN 2 WHEN 'warning' THEN 1 ELSE 0 END) AS severity_rank
        FROM hub_fp_incidents WHERE state IN ('open','acknowledged')
      ) counts LEFT JOIN (
        SELECT id, last_seen FROM hub_fp_incidents WHERE state IN ('open','acknowledged')
        ORDER BY last_seen DESC, id DESC LIMIT 10
      ) i ON TRUE WHERE c.id=1 ORDER BY i.last_seen DESC, i.id DESC`);
    const row = rows[0];
    check(row, 'storage_unavailable', 503);
    return {
      feedRev: Number(row.feed_rev),
      dispatchEnabled: bool(row.dispatch_enabled),
      lastTickAt: ms(row.last_tick_at),
      now: ms(row.clock),
      openCount: Number(row.open_count),
      unacknowledgedCount: Number(row.open_count),
      acknowledgedCount: Number(row.acknowledged_count),
      highestSeverity: Number(row.severity_rank) === 2 ? 'high' : Number(row.severity_rank) === 1 ? 'warning' : null,
      activeRunCount: Number(row.active_run_count),
      nextDueAt: ms(row.next_due_at),
      recentIncidentIds: row.recent_id ? rows.map(item => item.recent_id) : []
    };
  }

  async function getProfile(id, { includeDeleted = false } = {}) {
    const row = await one(`SELECT * FROM hub_fp_profiles WHERE id=?${includeDeleted ? '' : ' AND deleted_at IS NULL'}`, [id]);
    return mapProfile(row);
  }
  async function listProfiles() {
    const rows = await query('SELECT * FROM hub_fp_profiles WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC');
    return rows.map(mapProfile);
  }
  async function listProfilePage({ cursor, limit }) {
    // fp_active_profile is unique, so a queued/running job cannot multiply a
    // profile across pages. Only the job id is needed, never its snapshot.
    const size = Math.max(1, Math.min(100, int(limit, 25)));
    const args = cursor ? [date(cursor.at), cursor.id] : [];
    const rows = await query(`SELECT p.*, r.id AS active_run_id
      FROM hub_fp_profiles p LEFT JOIN hub_fp_runs r ON r.active_profile_id=p.id
      WHERE p.deleted_at IS NULL${cursor ? ' AND (p.created_at, p.id)<(?, ?)' : ''}
      ORDER BY p.created_at DESC, p.id DESC LIMIT ${size + 1}`, args);
    return rows.map(row => ({ ...mapProfile(row), activeRunId: row.active_run_id || null }));
  }
  async function getBinding(profileId) {
    return mapBinding(await one('SELECT * FROM hub_fp_bindings WHERE profile_id=?', [profileId]));
  }
  async function getRun(id) {
    return mapRun(await one('SELECT * FROM hub_fp_runs WHERE id=?', [id]));
  }
  async function readRunStatus(id) {
    const row = await one(`SELECT CAST(c.feed_rev AS CHAR) AS feed_rev, UTC_TIMESTAMP(3) AS clock,
      r.id, r.active_profile_id FROM hub_fp_control c LEFT JOIN hub_fp_runs r ON r.id=? WHERE c.id=1`, [id]);
    check(row, 'storage_unavailable', 503);
    if (!row.id) return null;
    return { feedRev: row.feed_rev, now: ms(row.clock), active: row.active_profile_id != null };
  }
  async function getRunByOperation(operationId) {
    return mapRun(await one('SELECT * FROM hub_fp_runs WHERE operation_id=?', [operationId]));
  }
  async function getActiveRun(profileId) {
    return mapRun(await one('SELECT * FROM hub_fp_runs WHERE active_profile_id=?', [profileId]));
  }
  async function readRunProgress(since = null) {
    // fp_active_profile bounds this set to one job per profile. A missing
    // id signals completion to the client, so never paginate this snapshot.
    // Keep the control row even if the queue is empty or unchanged.
    const rows = await query(`SELECT CAST(c.feed_rev AS CHAR) AS feed_rev, r.id, r.state, r.sent, r.valid
      FROM hub_fp_control c LEFT JOIN hub_fp_runs r
      ON r.active_profile_id IS NOT NULL AND CAST(c.feed_rev AS CHAR) <> ?
      WHERE c.id=1`, [since ?? '']);
    check(rows.length, 'storage_unavailable', 503);
    return { feedRev: rows[0].feed_rev, items: rows[0].id ? rows : [] };
  }
  async function getReference(id) {
    return mapReference(await one('SELECT * FROM hub_fp_references WHERE id=?', [id]));
  }
  async function listSamples(runId) {
    const rows = await query('SELECT * FROM hub_fp_samples WHERE run_id=? ORDER BY ordinal', [runId]);
    return rows.map(mapSample);
  }
  async function getIncident(id) {
    const row = await one(`SELECT i.*, p.config_json AS profile_name_source
      FROM hub_fp_incidents i LEFT JOIN hub_fp_profiles p ON p.id=i.profile_id WHERE i.id=?`, [id]);
    if (!row) return null;
    const config = parseJson(row.profile_name_source, {});
    return mapIncident({ ...row, profile_name: typeof config?.name === 'string' ? config.name : null });
  }
  // Keep the run snapshot on the first retained sample only. Ordinal zero
  // is the common case. The (run_id, ordinal) key covers gaps left by
  // retention, and the left join preserves runs with no samples at all.
  async function listInsightRuns(from, to) {
    const rows = await query(`SELECT r.id AS run_id, r.profile_id, r.evidence_rev, r.binding_rev,
      CASE WHEN s.ordinal IS NULL OR s.ordinal=0 OR NOT EXISTS (
        SELECT 1 FROM hub_fp_samples earlier
        WHERE earlier.run_id=r.id AND earlier.ordinal<s.ordinal
      ) THEN r.snapshot END AS snapshot,
      r.source, r.state AS run_state, r.planned, r.sent, r.valid, r.identity, r.outcome, r.finished_at,
      s.ordinal, s.task_id, s.state, s.observation, s.sent_at
      FROM hub_fp_runs r
      JOIN hub_fp_profiles p ON p.id=r.profile_id AND p.deleted_at IS NULL
      LEFT JOIN hub_fp_samples s ON s.run_id=r.id
      WHERE r.queued_at>=? AND r.finished_at<=? AND r.sent>0 AND r.state IN ('completed','failed')
      ORDER BY r.finished_at, r.id, s.ordinal`, [date(from), date(to)]);
    const runs = [];
    for (const row of rows) {
      if (runs.at(-1)?.id !== row.run_id) {
        runs.push({
          id: row.run_id, profileId: row.profile_id, source: row.source, state: row.run_state,
          evidenceRevision: Number(row.evidence_rev), bindingRevision: Number(row.binding_rev),
          planned: Number(row.planned), sent: Number(row.sent), valid: Number(row.valid),
          identity: row.identity, outcome: row.outcome, finishedAt: ms(row.finished_at),
          snapshot: parseJson(row.snapshot, {}), samples: []
        });
      }
      if (row.ordinal !== null) runs.at(-1).samples.push(mapSample(row));
    }
    return runs;
  }

  async function listRuns(filters = {}) {
    const clauses = [];
    const args = [];
    for (const [key, column] of [['profileId', 'profile_id'], ['source', 'source'], ['state', 'state'],
      ['identity', 'identity'], ['behavior', 'behavior'], ['operationId', 'operation_id']]) {
      if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') {
        clauses.push(`${column}=?`);
        args.push(filters[key]);
      }
    }
    if (filters.fromMs !== undefined && filters.fromMs !== null) {
      clauses.push('queued_at>=?');
      args.push(date(filters.fromMs));
    }
    if (filters.toMs !== undefined && filters.toMs !== null) {
      clauses.push('queued_at<?');
      args.push(date(filters.toMs));
    }
    if (filters.cursor) {
      clauses.push('(queued_at, id)<(?, ?)');
      args.push(date(filters.cursor.at), filters.cursor.id);
    }
    const limit = Math.max(1, Math.min(100, int(filters.limit, 25)));
    const rows = await query(`SELECT * FROM hub_fp_runs${clauses.length ? ' WHERE ' + clauses.join(' AND ') : ''}
      ORDER BY queued_at DESC, id DESC LIMIT ${limit + 1}`, args);
    return rows.map(mapRun);
  }
  async function listIncidents(filters = {}) {
    const clauses = [];
    const args = [];
    for (const [key, column] of [['profileId', 'i.profile_id'], ['state', 'i.state'],
      ['severity', 'i.severity'], ['family', 'i.family']]) {
      if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') {
        clauses.push(`${column}=?`);
        args.push(filters[key]);
      }
    }
    if (filters.fromMs !== undefined && filters.fromMs !== null) {
      clauses.push('i.last_seen>=?');
      args.push(date(filters.fromMs));
    }
    if (filters.toMs !== undefined && filters.toMs !== null) {
      clauses.push('i.last_seen<?');
      args.push(date(filters.toMs));
    }
    if (filters.cursor) {
      clauses.push('(i.last_seen, i.id)<(?, ?)');
      args.push(date(filters.cursor.at), filters.cursor.id);
    }
    const limit = Math.max(1, Math.min(100, int(filters.limit, 25)));
    const rows = await query(`SELECT i.*, p.config_json AS profile_name_source
      FROM hub_fp_incidents i LEFT JOIN hub_fp_profiles p ON p.id=i.profile_id
      ${clauses.length ? 'WHERE ' + clauses.join(' AND ') : ''}
      ORDER BY i.last_seen DESC, i.id DESC LIMIT ${limit + 1}`, args);
    return rows.map(row => {
      const config = parseJson(row.profile_name_source, {});
      return mapIncident({ ...row, profile_name: typeof config?.name === 'string' ? config.name : null });
    });
  }
  async function listQueuedRuns(limit = 20) {
    const rows = await query(`SELECT r.*, b.origin_key FROM hub_fp_runs r
      JOIN hub_fp_reservations b ON b.run_id=r.id
      WHERE r.state='queued' ORDER BY r.queued_at, r.id LIMIT ${Math.max(1, Math.min(100, int(limit, 20)))}`);
    return rows.map(row => ({ ...mapRun(row), originKey: row.origin_key }));
  }
  async function listDueProfileIds(nowMs, limit = 20) {
    const rows = await query(`SELECT id FROM hub_fp_profiles
      WHERE deleted_at IS NULL AND due_at IS NOT NULL AND due_at<=?
      ORDER BY due_at, id LIMIT ${Math.max(1, Math.min(100, int(limit, 20)))}`, [date(nowMs)]);
    return rows.map(row => row.id);
  }
  async function listExpiredRuns(nowMs, limit = 20) {
    const rows = await query(`SELECT id FROM hub_fp_runs
      WHERE active_profile_id IS NOT NULL AND (
        (state='running' AND (lease_until IS NULL OR lease_until<?))
        OR (state='queued' AND queued_at<?))
      ORDER BY queued_at, id LIMIT ${Math.max(1, Math.min(100, int(limit, 20)))}`,
    [date(nowMs), date(nowMs - LIMITS.queueTtlMs)]);
    return rows.map(row => row.id);
  }
  async function listBindingsForKeyVersion(keyVersion, limit = 50) {
    const rows = await query(`SELECT profile_id FROM hub_fp_bindings
      WHERE key_version<>? ORDER BY profile_id LIMIT ${Math.max(1, Math.min(500, int(limit, 50)))}`, [keyVersion]);
    return rows.map(row => row.profile_id);
  }

  async function prune(nowMs) {
    const day = 86400000;
    const hour = 3600000;
    const deletes = [
      [`DELETE FROM hub_fp_samples WHERE sent_at<? AND run_id IN
        (SELECT id FROM (SELECT id FROM hub_fp_runs WHERE finished_at IS NOT NULL) finished_runs)
        ORDER BY sent_at LIMIT 200`, [date(nowMs - LIMITS.samplesRetentionDays * day)]],
      [`DELETE FROM hub_fp_runs WHERE finished_at IS NOT NULL AND finished_at<?
        ORDER BY finished_at LIMIT 200`, [date(nowMs - LIMITS.runsRetentionDays * day)]],
      [`DELETE FROM hub_fp_incidents WHERE resolved_at IS NOT NULL AND resolved_at<?
        ORDER BY resolved_at LIMIT 200`, [date(nowMs - LIMITS.incidentsRetentionDays * day)]],
      [`DELETE FROM hub_fp_audit WHERE at_time<?
        ORDER BY at_time LIMIT 200`, [date(nowMs - LIMITS.auditRetentionDays * day)]],
      [`DELETE FROM hub_fp_reservations WHERE reserved_at<?
        ORDER BY reserved_at LIMIT 200`, [date(nowMs - LIMITS.reservationsRetentionHours * hour)]],
      [`DELETE FROM hub_fp_origin_holds WHERE blocked_until<? AND review_required=FALSE
        ORDER BY blocked_until LIMIT 200`, [date(nowMs - 48 * hour)]],
      [`DELETE FROM hub_fp_references WHERE retired_at IS NOT NULL AND retired_at<?
        ORDER BY retired_at LIMIT 200`, [date(nowMs - LIMITS.referencesRetentionDays * day)]],
      [`DELETE FROM hub_fp_profiles WHERE deleted_at IS NOT NULL AND deleted_at<?
        AND NOT EXISTS (SELECT 1 FROM hub_fp_runs r WHERE r.profile_id=hub_fp_profiles.id)
        AND NOT EXISTS (SELECT 1 FROM hub_fp_references f WHERE f.profile_id=hub_fp_profiles.id)
        AND NOT EXISTS (SELECT 1 FROM hub_fp_incidents i WHERE i.profile_id=hub_fp_profiles.id)
        AND NOT EXISTS (SELECT 1 FROM hub_fp_bindings b WHERE b.profile_id=hub_fp_profiles.id)
        ORDER BY deleted_at LIMIT 200`, [date(nowMs - LIMITS.tombstonesRetentionDays * day)]]
    ];
    for (const [sql, args] of deletes) {
      await pool.execute(sql, args);
    }
  }

  async function write(work) {
    return transaction(async connection => {
      const execute = async (sql, args = []) => (await connection.execute(sql, args))[0];
      const txOne = async (sql, args = []) => (await execute(sql, args))[0] || null;
      const controlRow = await txOne(`SELECT feed_rev, dispatch_enabled, last_tick_at, UTC_TIMESTAMP(3) AS clock
        FROM hub_fp_control WHERE id=1 FOR UPDATE`);
      check(controlRow, 'storage_unavailable', 503);
      const nowMs = ms(controlRow.clock);
      const tx = {
        now: nowMs,
        control: {
          feedRev: Number(controlRow.feed_rev),
          dispatchEnabled: bool(controlRow.dispatch_enabled),
          lastTickAt: ms(controlRow.last_tick_at),
          now: nowMs
        },
        async query(sql, args = []) { return execute(sql, args); },
        async one(sql, args = []) { return txOne(sql, args); },

        async getProfile(id, { includeDeleted = false } = {}) {
          return mapProfile(await txOne(`SELECT * FROM hub_fp_profiles WHERE id=?${includeDeleted ? '' : ' AND deleted_at IS NULL'}`, [id]));
        },
        async listProfiles() {
          return (await execute('SELECT * FROM hub_fp_profiles WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC')).map(mapProfile);
        },
        async insertProfile(p, runtime, dueAtMs) {
          await execute(`INSERT INTO hub_fp_profiles(id, config_rev, config_json, runtime_json, due_at, created_at, updated_at)
            VALUES(?,?,?,?,?,?,?)`, [p.id, p.configRevision, jsonText(p), jsonText(runtime), date(dueAtMs),
            date(nowMs), date(nowMs)]);
        },
        async saveProfile(p, runtime, dueAtMs) {
          await execute(`UPDATE hub_fp_profiles
            SET config_rev=?, config_json=?, runtime_json=?, due_at=?, updated_at=?
            WHERE id=? AND deleted_at IS NULL`, [p.configRevision, jsonText(p), jsonText(runtime),
            date(dueAtMs), date(nowMs), p.id]);
        },
        async deleteProfileTombstone(id) {
          await execute(`UPDATE hub_fp_profiles SET deleted_at=?, config_json='{}', runtime_json='{}',
            due_at=NULL, updated_at=? WHERE id=? AND deleted_at IS NULL`, [date(nowMs), date(nowMs), id]);
        },
        async countProfiles() {
          return Number((await txOne('SELECT COUNT(*) AS n FROM hub_fp_profiles WHERE deleted_at IS NULL'))?.n || 0);
        },
        async countEnabledSchedules() {
          return Number((await txOne(`SELECT COUNT(*) AS n FROM hub_fp_profiles
            WHERE deleted_at IS NULL AND due_at IS NOT NULL`))?.n || 0);
        },
        async countQueuedRuns() {
          return Number((await txOne("SELECT COUNT(*) AS n FROM hub_fp_runs WHERE state='queued'"))?.n || 0);
        },
        async getBinding(profileId) {
          return mapBinding(await txOne('SELECT * FROM hub_fp_bindings WHERE profile_id=?', [profileId]));
        },
        async putBinding(binding) {
          await execute(`INSERT INTO hub_fp_bindings(profile_id, kind, binding_rev, key_version, envelope, updated_at)
            VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE kind=VALUES(kind), binding_rev=VALUES(binding_rev),
            key_version=VALUES(key_version), envelope=VALUES(envelope), updated_at=VALUES(updated_at)`,
          [binding.profileId, binding.kind || 'api_key', binding.bindingRevision, binding.keyVersion,
            jsonText(binding.envelope), date(nowMs)]);
        },
        async deleteBinding(profileId) {
          await execute('DELETE FROM hub_fp_bindings WHERE profile_id=?', [profileId]);
        },
        async listBindingsForKeyVersion(keyVersion, limit = 50) {
          const rows = await execute(`SELECT profile_id FROM hub_fp_bindings WHERE key_version<>?
            ORDER BY profile_id LIMIT ${Math.max(1, Math.min(500, int(limit, 50)))}`, [keyVersion]);
          return rows.map(row => row.profile_id);
        },
        async updateBindingEnvelope(profileId, bindingRevision, oldKeyVersion, envelope, newKeyVersion) {
          const result = await execute(`UPDATE hub_fp_bindings SET envelope=?, key_version=?, updated_at=?
            WHERE profile_id=? AND binding_rev=? AND key_version=?`,
          [jsonText(envelope), newKeyVersion, date(nowMs), profileId, bindingRevision, oldKeyVersion]);
          return Number(result?.affectedRows || 0) === 1;
        },
        async getRun(id) {
          return mapRun(await txOne('SELECT * FROM hub_fp_runs WHERE id=?', [id]));
        },
        async getRunByOperation(operationId) {
          return mapRun(await txOne('SELECT * FROM hub_fp_runs WHERE operation_id=?', [operationId]));
        },
        async getActiveRun(profileId) {
          return mapRun(await txOne('SELECT * FROM hub_fp_runs WHERE active_profile_id=?', [profileId]));
        },
        async insertRun(run) {
          await execute(`INSERT INTO hub_fp_runs(id, profile_id, active_profile_id, config_rev,
            evidence_rev, binding_rev, source, operation_id, slot_at, snapshot, state, planned, queued_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
            run.id, run.profileId, run.activeProfileId || null, run.configRevision, run.evidenceRevision,
            run.bindingRevision, run.source, run.operationId || null, date(run.slotAt),
            jsonText(run.snapshot), run.state || 'queued', run.planned, date(run.queuedAt)
          ]);
        },
        async claimRun(id, leaseId, leaseMs) {
          // The control row serializes this check and the claim across workers.
          // Count leases until the expiry sweep finalizes their runs.
          const running = await execute(`SELECT b.origin_key=c.origin_key AS same_origin
            FROM hub_fp_runs r JOIN hub_fp_reservations b ON b.run_id=r.id
            JOIN hub_fp_reservations c ON c.run_id=?
            WHERE r.state='running' AND r.active_profile_id IS NOT NULL`, [id]);
          if (running.length >= LIMITS.maxActiveRuns
            || running.filter(row => row.same_origin).length >= LIMITS.maxActivePerOrigin) return false;
          // The expiry sweep is bounded and may have run before a lock wait.
          const result = await execute(`UPDATE hub_fp_runs r JOIN hub_fp_reservations b ON b.run_id=r.id
            SET r.state='running', r.lease_id=?, r.lease_until=DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MICROSECOND),
              r.started_at=COALESCE(r.started_at, UTC_TIMESTAMP(3))
            WHERE r.id=? AND r.state='queued' AND r.active_profile_id IS NOT NULL
              AND r.queued_at>=DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? MICROSECOND)`,
          [leaseId, leaseMs * 1000, id, LIMITS.queueTtlMs * 1000]);
          return Number(result?.affectedRows || 0) === 1;
        },
        async getLiveRun(id, leaseId) {
          return mapRun(await txOne(`SELECT * FROM hub_fp_runs
            WHERE id=? AND lease_id=? AND state='running' AND active_profile_id IS NOT NULL AND lease_until>?`,
          [id, leaseId, date(nowMs)]));
        },
        async insertDispatchMarker(marker) {
          await execute(`INSERT INTO hub_fp_samples(run_id, ordinal, task_id, repeat_of, state, sent_at)
            VALUES(?,?,?,?,?,?)`, [marker.runId, marker.ordinal, marker.taskId || null,
            marker.repeatOf === null || marker.repeatOf === undefined ? null : marker.repeatOf,
            'dispatched', date(nowMs)]);
        },
        async updateSampleObservation(runId, ordinal, observation, state) {
          await execute(`UPDATE hub_fp_samples SET observation=?, state=?, completed_at=? WHERE run_id=? AND ordinal=?`,
            [jsonText(observation), state, date(nowMs), runId, ordinal]);
        },
        async incrementSent(runId) {
          await execute('UPDATE hub_fp_runs SET sent=sent+1 WHERE id=?', [runId]);
        },
        async finishRun(id, data) {
          await execute(`UPDATE hub_fp_runs SET state=?, valid=?, outcome=?, identity=?, behavior=?,
            reference_id=?, reason_codes=?, summary=?, error_code=?, finished_at=?, retry_at=?,
            active_profile_id=NULL, lease_id=NULL, lease_until=NULL WHERE id=?`, [
            data.state, data.valid, data.outcome, data.identity, data.behavior,
            data.referenceId || null, jsonText(data.reasonCodes || []), jsonText(data.summary || {}),
            data.errorCode || null, date(data.finishedAt || nowMs), date(data.retryAt),
            id
          ]);
        },
        async cancelRun(id) {
          const result = await execute(`UPDATE hub_fp_runs SET state='cancelled', outcome='cancelled',
            error_code='cancelled', reason_codes='["cancelled"]', finished_at=?,
            active_profile_id=NULL, lease_id=NULL, lease_until=NULL
            WHERE id=? AND active_profile_id IS NOT NULL`, [date(nowMs), id]);
          return Number(result?.affectedRows || 0) === 1;
        },
        async listExpiredRuns(limit = 20) {
          const rows = await execute(`SELECT id FROM hub_fp_runs
            WHERE active_profile_id IS NOT NULL AND (
              (state='running' AND (lease_until IS NULL OR lease_until<?))
              OR (state='queued' AND queued_at<?))
            ORDER BY queued_at, id LIMIT ${Math.max(1, Math.min(100, int(limit, 20)))}`,
          [date(nowMs), date(nowMs - LIMITS.queueTtlMs)]);
          return rows.map(row => row.id);
        },
        async listQueuedRuns(limit = 20) {
          const rows = await execute(`SELECT r.*, b.origin_key FROM hub_fp_runs r
            JOIN hub_fp_reservations b ON b.run_id=r.id
            WHERE r.state='queued' ORDER BY r.queued_at, r.id LIMIT ${Math.max(1, Math.min(100, int(limit, 20)))}`);
          return rows.map(row => ({ ...mapRun(row), originKey: row.origin_key }));
        },
        async listDueProfileIds(limit = 20) {
          const rows = await execute(`SELECT id FROM hub_fp_profiles
            WHERE deleted_at IS NULL AND due_at IS NOT NULL AND due_at<=?
            ORDER BY due_at, id LIMIT ${Math.max(1, Math.min(100, int(limit, 20)))}`, [date(nowMs)]);
          return rows.map(row => row.id);
        },
        async listSamples(runId) {
          const rows = await execute('SELECT * FROM hub_fp_samples WHERE run_id=? ORDER BY ordinal', [runId]);
          return rows.map(mapSample);
        },
        async getReference(id) {
          return mapReference(await txOne('SELECT * FROM hub_fp_references WHERE id=?', [id]));
        },
        async insertReference(reference) {
          await execute(`INSERT INTO hub_fp_references(id, profile_id, evidence_rev, source_run_ids,
            recipe_version, evaluator_version, features, created_at) VALUES(?,?,?,?,?,?,?,?)`, [
            reference.id, reference.profileId, reference.evidenceRevision, jsonText(reference.sourceRunIds),
            reference.recipeVersion, reference.evaluatorVersion, jsonText(reference.features), date(nowMs)
          ]);
        },
        async retireReference(id) {
          await execute('UPDATE hub_fp_references SET retired_at=? WHERE id=? AND retired_at IS NULL', [date(nowMs), id]);
        },
        async getActiveIncident(activeKey) {
          return mapIncident(await txOne('SELECT * FROM hub_fp_incidents WHERE active_key=?', [activeKey]));
        },
        async getIncident(id) {
          const row = await txOne(`SELECT i.*, p.config_json AS profile_name_source
            FROM hub_fp_incidents i LEFT JOIN hub_fp_profiles p ON p.id=i.profile_id WHERE i.id=?`, [id]);
          if (!row) return null;
          const config = parseJson(row.profile_name_source, {});
          return mapIncident({ ...row, profile_name: typeof config?.name === 'string' ? config.name : null });
        },
        async insertIncident(row) {
          await execute(`INSERT INTO hub_fp_incidents(id, profile_id, evidence_rev, family, cause,
            active_key, severity, state, rev, first_run_id, last_run_id, first_seen, last_seen,
            occurrences, summary) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
            row.id, row.profileId, row.evidenceRevision, row.family, row.cause || null,
            row.activeKey, row.severity, row.state || 'open', row.revision || 1,
            row.firstRunId || null, row.lastRunId || null, date(nowMs), date(nowMs),
            row.occurrences || 1, jsonText(row.summary || {})
          ]);
        },
        async updateIncident(id, row) {
          await execute(`UPDATE hub_fp_incidents SET severity=?, cause=?, state=?, rev=?, acknowledged_at=?,
            last_seen=?, last_run_id=?, occurrences=?, summary=? WHERE id=?`, [
            row.severity, row.cause || null, row.state, row.revision, date(row.acknowledgedAt),
            date(nowMs), row.lastRunId || null, row.occurrences, jsonText(row.summary || {}), id
          ]);
        },
        async resolveIncident(id, resolution) {
          await execute(`UPDATE hub_fp_incidents SET active_key=NULL, state='resolved', resolved_at=?,
            resolution=?, rev=rev+1 WHERE id=? AND active_key IS NOT NULL`, [date(nowMs), resolution, id]);
        },
        async resolveFamilyIncidents(profileId, family, resolution) {
          await execute(`UPDATE hub_fp_incidents SET active_key=NULL, state='resolved', resolved_at=?,
            resolution=?, rev=rev+1 WHERE profile_id=? AND family=? AND active_key IS NOT NULL`,
          [date(nowMs), resolution, profileId, family]);
        },
        async resolveProfileIncidents(profileId, resolution) {
          await execute(`UPDATE hub_fp_incidents SET active_key=NULL, state='resolved', resolved_at=?,
            resolution=?, rev=rev+1 WHERE profile_id=? AND active_key IS NOT NULL`,
          [date(nowMs), resolution, profileId]);
        },
        async ackIncident(id) {
          const result = await execute(`UPDATE hub_fp_incidents SET state='acknowledged', acknowledged_at=?,
            rev=rev+1 WHERE id=? AND state='open'`, [date(nowMs), id]);
          return Number(result?.affectedRows || 0) === 1;
        },
        async listReservationsSince(sinceMs) {
          const rows = await execute('SELECT * FROM hub_fp_reservations WHERE reserved_at>? ORDER BY reserved_at, run_id', [date(sinceMs)]);
          return rows.map(mapReservation);
        },
        async insertReservation(reservation) {
          await execute(`INSERT INTO hub_fp_reservations(run_id, origin_key, route_key, reserved_at,
            request_count, output_ceiling, input_bytes, \`manual\`) VALUES(?,?,?,?,?,?,?,?)`, [
            reservation.runId, reservation.originKey, reservation.routeKey, date(reservation.reservedAt),
            reservation.requestCount, reservation.outputCeiling, reservation.inputBytes || 0,
            reservation.manual ? 1 : 0
          ]);
        },
        async getHold(originKey) {
          return mapHold(await txOne('SELECT * FROM hub_fp_origin_holds WHERE origin_key=?', [originKey]));
        },
        async upsertHold(hold) {
          await execute(`INSERT INTO hub_fp_origin_holds(origin_key, blocked_until, reason,
            review_required, updated_at) VALUES(?,?,?,?,?)
            ON DUPLICATE KEY UPDATE
              reason=IF(VALUES(blocked_until)>=blocked_until, VALUES(reason), reason),
              review_required=review_required OR VALUES(review_required),
              blocked_until=GREATEST(blocked_until, VALUES(blocked_until)),
              updated_at=VALUES(updated_at)`, [
            hold.originKey, date(hold.blockedUntil), hold.reason || null,
            hold.reviewRequired ? 1 : 0, date(nowMs)
          ]);
        },
        async clearHoldReview(originKey) {
          const result = await execute(`UPDATE hub_fp_origin_holds SET review_required=FALSE, updated_at=?
            WHERE origin_key=? AND blocked_until<=?`, [date(nowMs), originKey, date(nowMs)]);
          return Number(result?.affectedRows || 0) === 1;
        },
        async audit(entry) {
          await execute(`INSERT INTO hub_fp_audit(at_time, action, actor_kind, profile_id, run_id,
            incident_id, config_rev, reason) VALUES(?,?,?,?,?,?,?,?)`, [
            date(nowMs), entry.action, entry.actorKind || 'owner', entry.profileId,
            entry.runId || null, entry.incidentId || null, entry.configRevision ?? null,
            entry.reason || null
          ]);
        }
      };
      const result = await work(tx);
      await execute('UPDATE hub_fp_control SET feed_rev=feed_rev+1 WHERE id=1');
      return result;
    });
  }

  return {
    now: () => Date.now(),
    readControl,
    touchWorker,
    renewLease,
    readStatus,
    getProfile,
    listProfiles,
    listProfilePage,
    getBinding,
    getRun,
    getRunByOperation,
    getActiveRun,
    readRunStatus,
    readRunProgress,
    getReference,
    listSamples,
    getIncident,
    listRuns,
    listInsightRuns,
    listIncidents,
    listQueuedRuns,
    listDueProfileIds,
    listExpiredRuns,
    listBindingsForKeyVersion,
    prune,
    write
  };
}

module.exports = {
  createMysqlFingerprintStore,
  mapProfile,
  hydrateProfile,
  mapBinding,
  mapRun,
  mapSample,
  mapReference,
  mapIncident,
  mapReservation,
  mapHold,
  date,
  ms,
  parseJson,
  jsonText
};
