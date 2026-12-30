'use strict';

const { randomUUID } = require('node:crypto');
const {
  LIMITS, check, hash, isId, plan, schedulePlan, jsonWithinLimit, resolveAuthorizer
} = require('./policy');
const { hydrateProfile } = require('./repository');
const { invoke, build, RECIPES, TASK_MANIFEST_VERSION } = require('./providers');
const {
  evaluate, transition, EVALUATOR_VERSION
} = require('./evaluation');
const { activeKey, applyIncident } = require('./incidents');

const minute = 60000;
const iso = value => (value === null || value === undefined ? null : new Date(Number(value)).toISOString());

function originKey(p) {
  return hash(new URL(p.baseUrl).origin);
}

function routeKey(p) {
  return hash(JSON.stringify([p.baseUrl, p.protocol, p.requestedModel]));
}

function jitterMs(p, slot, period) {
  const ceiling = Math.max(1, Math.min(Math.floor(period / 20), 10 * minute));
  return 1 + (Number.parseInt(hash(`${p.id}:${slot}`).slice(0, 8), 16) % ceiling);
}

function computeSlot(p, runtime, anchor, floor) {
  const period = Math.max(1, Number(runtime.intervalMinutes) || 1440) * minute;
  const k = Math.max(1, Math.ceil((floor - anchor + 1) / period));
  const slot = anchor + k * period;
  const due = Math.max(slot + jitterMs(p, slot, period), Number(runtime.blockedUntil) || 0);
  return { slot, due };
}

function nextSlot(p, runtime, now) {
  const floor = Math.max(now, Number(runtime.blockedUntil) || 0);
  const anchor = Number(runtime.slot) || now;
  return computeSlot(p, runtime, anchor, floor);
}

function rescheduleForHold(p, runtime, now) {
  if (!runtime.intervalMinutes || !runtime.slot) return;
  const blocked = Number(runtime.blockedUntil) || 0;
  if (blocked > runtime.slot) {
    const next = computeSlot(p, runtime, runtime.slot, Math.max(now, blocked));
    runtime.slot = next.slot;
    runtime.due = next.due;
  } else if (blocked > (runtime.due || 0)) {
    runtime.due = blocked;
  }
}

function normalizeRevision(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function releaseRequests(rows, planned, cap) {
  let total = rows.reduce((sum, row) => sum + row.requestCount, 0);
  if (total + planned <= cap) return 0;
  const sorted = [...rows].sort((a, b) => a.reservedAt - b.reservedAt);
  for (const row of sorted) {
    total -= row.requestCount;
    if (total + planned <= cap) return row.reservedAt + LIMITS.windowHours * 3600000;
  }
  return (sorted.at(-1)?.reservedAt || 0) + LIMITS.windowHours * 3600000;
}

function releaseHub(rows, planned, ceiling) {
  let requests = rows.reduce((sum, row) => sum + row.requestCount, 0);
  let output = rows.reduce((sum, row) => sum + row.outputCeiling, 0);
  if (requests + planned <= LIMITS.requestsPerHub && output + ceiling <= LIMITS.outputUnitsPerHub) return 0;
  const sorted = [...rows].sort((a, b) => a.reservedAt - b.reservedAt);
  for (const row of sorted) {
    requests -= row.requestCount;
    output -= row.outputCeiling;
    if (requests + planned <= LIMITS.requestsPerHub && output + ceiling <= LIMITS.outputUnitsPerHub) {
      return row.reservedAt + LIMITS.windowHours * 3600000;
    }
  }
  return (sorted.at(-1)?.reservedAt || 0) + LIMITS.windowHours * 3600000;
}

function usageFromSamples(observations) {
  const totals = { input: null, output: null, reasoning: null };
  for (const sample of observations) {
    if (!sample || sample.error) continue;
    for (const key of ['input', 'output', 'reasoning']) {
      if (Number.isSafeInteger(sample[key]) && sample[key] >= 0) {
        totals[key] = (totals[key] || 0) + sample[key];
      }
    }
  }
  return totals;
}

function statusForAdmission(reason) {
  if (['worker_paused', 'worker_unavailable', 'queue_full'].includes(reason)) return 503;
  if (reason === 'already_active') return 409;
  if (['route_cooldown', 'budget_exhausted', 'manual_limit'].includes(reason)) return 429;
  if (['missing_credential', 'binding_unavailable', 'manual_check_required', 'invalid_plan'].includes(reason)) return 422;
  return 422;
}

async function admit(db, id, manual = null) {
  const creatingManual = Boolean(manual);
  if (creatingManual) {
    check(isId(manual.operationId), 'invalid_operation');
    const baseRevision = normalizeRevision(manual.baseRevision);
    check(baseRevision !== null, 'stale_revision', 409);
    const prior = await db.getRunByOperation(manual.operationId);
    if (prior) {
      check(prior.profileId === id
        && Number(prior.configRevision) === baseRevision
        && prior.snapshot?.planVersion === manual.acceptedPlanVersion,
      'operation_conflict', 409);
      return {
        runId: prior.id,
        state: prior.state,
        planned: prior.planned,
        queuedAt: iso(prior.queuedAt),
        statusPath: `/api/model-fingerprints/runs/${prior.id}`,
        duplicate: true,
        asOf: iso(db.now)
      };
    }
  }
  const profileRow = await db.getProfile(id);
  check(profileRow, 'profile_missing', 404);
  const { p, runtime } = hydrateProfile(profileRow);
  const now = db.now;
  const control = db.control;
  let slotAt = runtime.slot || null;
  let scheduleAdvanced = false;
  if (creatingManual) {
    check(normalizeRevision(manual.baseRevision) === p.configRevision, 'stale_revision', 409);
    check(typeof manual.acceptedPlanVersion === 'string' && manual.acceptedPlanVersion === plan(p), 'invalid_plan', 409);
  } else {
    if (!runtime.due || runtime.due > now || !runtime.intervalMinutes) return undefined;
    if (runtime.consent !== schedulePlan(p, runtime.intervalMinutes)) {
      runtime.intervalMinutes = null;
      runtime.slot = null;
      runtime.due = null;
      runtime.consent = null;
      runtime.consentAt = null;
      await db.saveProfile(p, runtime, null);
      return undefined;
    }
    // After downtime, consume only the latest slot whose jitter has elapsed.
    // A grid boundary can already be past while its dispatch is still ahead.
    const anchor = runtime.slot || runtime.due;
    const period = runtime.intervalMinutes * minute;
    slotAt = anchor + Math.floor((now - anchor) / period) * period;
    if (slotAt > anchor && slotAt + jitterMs(p, slotAt, period) > now) slotAt -= period;
    const next = nextSlot(p, runtime, slotAt);
    runtime.slot = next.slot;
    runtime.due = next.due;
    scheduleAdvanced = true;
  }
  const origin = originKey(p);
  const route = routeKey(p);
  const rows = await db.listReservationsSince(now - LIMITS.windowHours * 3600000);
  const routeRows = rows.filter(row => row.routeKey === route);
  const originRows = rows.filter(row => row.originKey === origin);
  const sum = (list, key) => list.reduce((total, row) => total + row[key], 0);
  const planned = RECIPES[p.recipe.id].requests;
  const ceiling = planned * p.recipe.outputCap;
  let inputBytes = 0;
  for (let ordinal = 0; ordinal < planned; ordinal += 1) {
    inputBytes += build(p, ordinal).promptBytes;
  }
  const holdRow = await db.getHold(origin);
  let hold = holdRow && holdRow.blockedUntil > now ? holdRow.blockedUntil : 0;
  hold = Math.max(hold, Number(runtime.blockedUntil) || 0);
  for (const row of routeRows) {
    const cooldown = (!creatingManual && row.manual)
      ? LIMITS.manualSuppressionSeconds * 1000
      : LIMITS.routeCooldownSeconds * 1000;
    hold = Math.max(hold, row.reservedAt + cooldown);
  }
  const active = await db.getActiveRun(id);
  const queue = await db.countQueuedRuns();
  const binding = await db.getBinding(id);
  const workerReady = control.dispatchEnabled
    && (control.lastTickAt === null || now - control.lastTickAt <= LIMITS.workerStaleMs);
  let reason = null;
  let details = {};
  if (!control.dispatchEnabled) {
    reason = 'worker_paused';
    details = { reason: 'dispatch_disabled' };
  } else if (!workerReady) {
    reason = 'worker_paused';
    details = { reason: 'worker_unavailable' };
  } else if (!p.credentialConfigured) {
    reason = 'missing_credential';
  } else if (!binding || binding.bindingRevision !== p.bindingRev) {
    reason = 'binding_unavailable';
  } else if (active) {
    reason = 'already_active';
    details = { runId: active.id, state: active.state };
  } else if (!creatingManual && slotAt && now - slotAt > 60 * minute) {
    reason = 'missed_slot';
  } else if (queue >= LIMITS.maxQueuedRuns) {
    reason = 'queue_full';
  } else if (hold > now) {
    reason = 'route_cooldown';
    details = { retryAfterSeconds: Math.max(1, Math.ceil((hold - now) / 1000)) };
  } else if (holdRow?.reviewRequired) {
    // The original profile may be gone. Keep review reachable without billing a run.
    const alert = await db.getActiveIncident(activeKey(p, 'availability'));
    if (!alert?.summary?.reviewRequired) {
      await applyIncident(db, p, 'availability', {
        level: 'warning', cause: 'provider_rate_limited', summary: { reviewRequired: true }
      });
    }
    if (creatingManual) return { reviewRequired: true };
    runtime.lastSkip = 'hold_active';
    await db.saveProfile(p, runtime, runtime.due ?? null);
    return undefined;
  } else if (creatingManual && rows.filter(row => row.manual && now - row.reservedAt < minute).length >= LIMITS.manualAdmissionsPerMinute) {
    reason = 'manual_limit';
    const recent = rows.filter(row => row.manual && now - row.reservedAt < minute)
      .sort((a, b) => a.reservedAt - b.reservedAt);
    const release = (recent[0]?.reservedAt || now) + minute;
    details = { retryAfterSeconds: Math.max(1, Math.ceil((release - now) / 1000)) };
  } else {
    const hubRequests = sum(rows, 'requestCount') + planned > LIMITS.requestsPerHub;
    const hubOutput = sum(rows, 'outputCeiling') + ceiling > LIMITS.outputUnitsPerHub;
    const originOver = sum(originRows, 'requestCount') + planned > LIMITS.requestsPerOrigin;
    const routeOver = sum(routeRows, 'requestCount') + planned > LIMITS.requestsPerRoute;
    if (hubRequests || hubOutput || originOver || routeOver) {
      reason = 'budget_exhausted';
      let release = 0;
      if (hubRequests || hubOutput) release = Math.max(release, releaseHub(rows, planned, ceiling));
      if (originOver) release = Math.max(release, releaseRequests(originRows, planned, LIMITS.requestsPerOrigin));
      if (routeOver) release = Math.max(release, releaseRequests(routeRows, planned, LIMITS.requestsPerRoute));
      details = { retryAfterSeconds: Math.max(1, Math.ceil((Math.max(release, now + 1000) - now) / 1000)) };
    }
  }
  if (reason) {
    if (!creatingManual) {
      runtime.lastSkip = reason;
      if (!['already_active', 'route_cooldown'].includes(reason)) {
        await applyIncident(db, p, 'schedule', {
          level: 'warning',
          cause: reason,
          summary: { source: 'scheduled', outcome: reason, planned }
        }, null);
      }
      await db.saveProfile(p, runtime, runtime.due ?? null);
      return undefined;
    }
    check(false, reason, statusForAdmission(reason), details);
  }
  const runId = randomUUID();
  const snapshot = {
    requestedModel: p.requestedModel,
    expectedModel: p.expectedModel,
    acceptedAliases: p.acceptedAliases,
    protocol: p.protocol,
    recipe: p.recipe,
    authKind: p.authKind || 'api_key',
    source: creatingManual ? 'manual' : 'scheduled',
    host: new URL(p.baseUrl).host,
    planned,
    ceiling,
    inputBytes,
    configRevision: p.configRevision,
    revision: p.configRevision,
    evidenceRevision: p.evidenceRev,
    bindingRevision: p.bindingRev,
    planVersion: plan(p),
    schedulePlanVersion: creatingManual ? null : schedulePlan(p, runtime.intervalMinutes),
    referenceId: p.referenceId || null,
    recipeVersion: p.recipe.id,
    evaluatorVersion: EVALUATOR_VERSION,
    taskManifestVersion: TASK_MANIFEST_VERSION,
    allowPrivateNetwork: p.allowPrivateNetwork === true,
    limits: { maxOutputUnitsPerCall: p.recipe.outputCap, maxRequestsPerRun: RECIPES[p.recipe.id].requests }
  };
  check(jsonWithinLimit(snapshot, LIMITS.maxSummaryBytes), 'snapshot_too_large', 500);
  await db.insertRun({
    id: runId,
    profileId: id,
    activeProfileId: id,
    configRevision: p.configRevision,
    evidenceRevision: p.evidenceRev,
    bindingRevision: p.bindingRev,
    source: snapshot.source,
    operationId: creatingManual ? manual.operationId : null,
    slotAt: creatingManual ? null : slotAt,
    snapshot,
    state: 'queued',
    planned,
    queuedAt: now
  });
  await db.insertReservation({
    runId,
    originKey: origin,
    routeKey: route,
    reservedAt: now,
    requestCount: planned,
    outputCeiling: ceiling,
    inputBytes,
    manual: creatingManual
  });
  runtime.lastSkip = null;
  if (scheduleAdvanced) await db.saveProfile(p, runtime, runtime.due ?? null);
  await db.audit({
    action: creatingManual ? 'run_manual' : 'run_scheduled',
    profileId: id,
    runId,
    configRevision: p.configRevision
  });
  return {
    runId,
    state: 'queued',
    planned,
    queuedAt: iso(now),
    statusPath: `/api/model-fingerprints/runs/${runId}`,
    asOf: iso(now)
  };
}

async function cancel(db, row) {
  if (!row || !row.activeProfileId) return false;
  const changed = await db.cancelRun(row.id);
  if (changed) {
    await db.audit({ action: 'cancel', profileId: row.profileId, runId: row.id });
  }
  return changed;
}

function terminalState(error, outcome) {
  if (error === 'interrupted' || outcome === 'interrupted') return 'interrupted';
  if (outcome === 'ok') return 'completed';
  return 'failed';
}

async function finish(db, row, error = null, delay = 0, options = {}) {
  const now = db.now;
  const profileRow = await db.getProfile(row.profileId, { includeDeleted: true });
  const samples = (await db.listSamples(row.id)).map(sample => sample.observation);
  if (!profileRow || profileRow.deletedAt) {
    const result = evaluate(row.snapshot || {}, samples, error, null);
    const outcome = result.outcome;
    await db.finishRun(row.id, {
      state: terminalState(error, outcome),
      valid: result.valid,
      outcome,
      identity: result.identity,
      behavior: result.behavior,
      referenceId: row.snapshot?.referenceId || null,
      reasonCodes: result.reasonCodes,
      summary: { ...result, usage: usageFromSamples(samples) },
      errorCode: outcome === 'ok' ? null : outcome,
      finishedAt: now
    });
    return;
  }
  const { p, runtime } = hydrateProfile(profileRow);
  let baseline = null;
  if (p.referenceId) {
    const reference = await db.getReference(p.referenceId);
    if (reference && reference.profileId === p.id && !reference.retiredAt) baseline = reference;
  }
  const result = evaluate(row.snapshot || {}, samples, error, baseline?.features);
  const usage = usageFromSamples(samples);
  let holdUntil = 0;
  let reviewRequired = Boolean(options.reviewRequired);
  if (delay > 0) {
    const existing = await db.getHold(originKey(p));
    holdUntil = Math.max(now + Math.min(delay, 365 * 86400000), existing?.blockedUntil || 0);
    reviewRequired = reviewRequired || Boolean(existing?.reviewRequired)
      || holdUntil - now > LIMITS.reviewHoldMs;
    await db.upsertHold({
      originKey: originKey(p),
      blockedUntil: holdUntil,
      reason: result.outcome,
      reviewRequired,
      now
    });
  }
  const summary = {
    ...result,
    usage,
    ...(delay > 0 ? { retryDelayMs: delay, reviewRequired } : {})
  };
  const levels = transition(runtime, result, now, { holdUntil, reviewRequired });
  for (const [family, update] of Object.entries(levels)) {
    await applyIncident(db, p, family, {
      ...update,
      summary: {
        reasonCodes: result.reasonCodes,
        planned: row.snapshot?.planned,
        valid: result.valid,
        identity: result.identity,
        behavior: result.behavior,
        outcome: result.outcome,
        source: row.source,
        ...(reviewRequired ? { reviewRequired: true } : {})
      }
    }, row.id);
  }
  const last = {
    runId: row.id,
    at: iso(now),
    outcome: result.outcome,
    identity: result.identity,
    behavior: result.behavior,
    observed: result.observed,
    valid: result.valid,
    planned: row.snapshot?.planned || 0,
    reasonCodes: result.reasonCodes,
    changed: result.changed,
    comparable: result.comparable,
    errorCode: result.outcome === 'ok' ? null : result.outcome
  };
  runtime.last = last;
  if (result.outcome === 'ok') {
    runtime.lastGood = last;
    if (result.identity === 'expected' || result.identity === 'accepted_alias') runtime.lastAccepted = last;
    runtime.lastSkip = null;
    if (row.source === 'manual') runtime.manualOk = true;
  }
  rescheduleForHold(p, runtime, now);
  await db.finishRun(row.id, {
    state: terminalState(error, result.outcome),
    valid: result.valid,
    outcome: result.outcome,
    identity: result.identity,
    behavior: result.behavior,
    referenceId: row.snapshot?.referenceId || null,
    reasonCodes: result.reasonCodes,
    summary,
    errorCode: result.outcome === 'ok' ? null : result.outcome,
    finishedAt: now
  });
  await db.saveProfile(p, runtime, runtime.due ?? null);
}

function worker(store, options = {}) {
  const {
    ring = null,
    allowlist = null,
    resolve,
    transport,
    logger,
    scanIntervalMs = 5000,
    maintenanceIntervalMs = 3600000
  } = options;
  const active = new Map();
  let stopped = true;
  let timer = null;
  let tick = null;
  let wakePending = false;
  let maintenance = 0;

  async function run(row, controller) {
    const leaseId = randomUUID();
    let claimed;
    try {
      claimed = await store.write(async tx => {
        if (!tx.control.dispatchEnabled) return false;
        return tx.claimRun(row.id, leaseId, LIMITS.leaseMs);
      });
    } catch {
      claimed = false;
    }
    if (!claimed) return;
    const heartbeat = setInterval(async () => {
      try {
        const renewed = await store.renewLease(row.id, leaseId, LIMITS.leaseMs);
        if (!renewed) controller.abort();
      } catch {
        controller.abort();
      }
    }, LIMITS.heartbeatMs);
    const preset = row.snapshot?.recipe?.preset === 'reasoning' ? 'reasoning' : 'standard';
    const deadlineMs = preset === 'reasoning' ? LIMITS.runTimeoutReasoningMs : LIMITS.runTimeoutStandardMs;
    let deadlineHit = false;
    const deadline = setTimeout(() => {
      deadlineHit = true;
      controller.abort();
    }, deadlineMs);
    try {
      for (let ordinal = 0; ordinal < (row.snapshot?.planned || 0); ordinal += 1) {
        if (controller.signal.aborted) break;
        let entry;
        try {
          entry = await store.write(async tx => {
            const live = await tx.getLiveRun(row.id, leaseId);
            if (!live || controller.signal.aborted) return null;
            const profileRow = await tx.getProfile(row.profileId, { includeDeleted: true });
            if (!profileRow || profileRow.deletedAt) {
              await cancel(tx, live);
              return null;
            }
            const { p, runtime } = hydrateProfile(profileRow);
            const currentPlan = plan(p);
            const consentOk = live.operationId
              ? true
              : Boolean(runtime.intervalMinutes
                && runtime.consent
                && runtime.consent === schedulePlan(p, runtime.intervalMinutes)
                && live.snapshot?.schedulePlanVersion === runtime.consent);
            if (!tx.control.dispatchEnabled
              || currentPlan !== live.snapshot?.planVersion
              || p.bindingRev !== live.snapshot?.bindingRevision
              || !consentOk) {
              await cancel(tx, live);
              return null;
            }
            const hold = await tx.getHold(originKey(p));
            if (hold && (hold.blockedUntil > tx.now || hold.reviewRequired)) {
              await finish(tx, live, 'provider_rate_limited', Math.max(0, hold.blockedUntil - tx.now),
                { reviewRequired: hold.reviewRequired });
              return null;
            }
            const binding = await tx.getBinding(p.id);
            if (!binding || binding.bindingRevision !== p.bindingRev) {
              await finish(tx, live, 'binding_unavailable');
              return null;
            }
            let auth;
            try {
              auth = resolveAuthorizer(p, binding.envelope, ring);
            } catch (error) {
              await finish(tx, live, error?.safe ? error.code : 'binding_unavailable');
              return null;
            }
            const built = build(p, ordinal);
            await tx.insertDispatchMarker({
              runId: row.id,
              ordinal,
              taskId: built.taskId,
              repeatOf: built.repeatOf,
              sentAt: tx.now
            });
            await tx.incrementSent(row.id);
            return { p, auth };
          });
        } catch {
          entry = null;
        }
        if (!entry || controller.signal.aborted) break;
        const callTimeout = entry.p.recipe.preset === 'reasoning'
          ? LIMITS.callTimeoutReasoningMs
          : LIMITS.callTimeoutStandardMs;
        const timeout = AbortSignal.timeout(callTimeout);
        const signal = AbortSignal.any([controller.signal, timeout]);
        const start = Date.now();
        let observation;
        let delay = 0;
        let reviewRequired = false;
        try {
          observation = await invoke(entry.p, ordinal, entry.auth, {
            allowlist,
            resolve
          }, signal, transport);
        } catch (error) {
          if (deadlineHit) observation = { error: 'timeout' };
          else if (controller.signal.aborted) observation = { error: 'interrupted' };
          else if (timeout.aborted) observation = { error: 'timeout' };
          else observation = { error: error?.safe ? error.code : 'transport_error' };
          if (error?.safe && error.details?.delay) {
            delay = error.details.delay;
            reviewRequired = Boolean(error.details.reviewRequired);
          }
        }
        observation = { ...observation, elapsedMs: Math.max(0, Date.now() - start) };
        let more = false;
        try {
          more = await store.write(async tx => {
            const live = await tx.getLiveRun(row.id, leaseId);
            if (!live) return false;
            await tx.updateSampleObservation(row.id, ordinal, observation, observation.error ? 'failed' : 'completed');
            if (observation.error || ordinal + 1 >= live.planned) {
              await finish(tx, live, observation.error || null, delay, { reviewRequired });
              return false;
            }
            return true;
          });
        } catch {
          break;
        }
        if (!more) break;
      }
    } finally {
      clearInterval(heartbeat);
      clearTimeout(deadline);
    }
  }
  function fairQueue(queued) {
    const manual = queued.filter(row => row.source === 'manual');
    const scheduled = queued.filter(row => row.source !== 'manual');
    const ordered = [];
    let mi = 0;
    let si = 0;
    let turn = 0;
    while (mi < manual.length || si < scheduled.length) {
      if (turn % 2 === 0 && mi < manual.length) ordered.push(manual[mi++]);
      else if (si < scheduled.length) ordered.push(scheduled[si++]);
      else if (mi < manual.length) ordered.push(manual[mi++]);
      turn += 1;
    }
    return ordered;
  }

  async function pump() {
    if (stopped) return;
    const { now, idle } = await store.touchWorker();
    const expired = idle ? [] : await store.listExpiredRuns(now, 20);
    for (const id of expired) {
      try {
        await store.write(async tx => {
          const row = await tx.getRun(id);
          if (!row || !row.activeProfileId) return;
          if (row.state === 'queued') {
            await finish(tx, row, 'queue_expired');
          } else if (row.state === 'running' && (row.leaseUntil === null || row.leaseUntil < tx.now)) {
            await finish(tx, row, 'interrupted');
          }
        });
      } catch (error) {
        logger?.warn?.(`[hub-fingerprint] expired sweep failed: ${error?.code || 'storage_error'}`);
      }
    }
    if (Date.now() >= maintenance) {
      maintenance = Date.now() + maintenanceIntervalMs;
      try {
        await store.prune(now);
      } catch (error) {
        logger?.warn?.(`[hub-fingerprint] prune failed: ${error?.code || 'storage_error'}`);
      }
      if (ring) {
        let profileIds;
        try {
          profileIds = await store.listBindingsForKeyVersion(ring.current.version, 50);
        } catch { profileIds = []; }
        for (const profileId of profileIds) {
          try {
            await store.write(async tx => {
              const profileRow = await tx.getProfile(profileId, { includeDeleted: true });
              if (!profileRow || profileRow.deletedAt) return;
              const { p } = hydrateProfile(profileRow);
              const binding = await tx.getBinding(profileId);
              if (!binding || binding.keyVersion === ring.current.version) return;
              if (binding.bindingRevision !== p.bindingRev) return;
              let next;
              try {
                next = resolveAuthorizer(p, binding.envelope, ring).rewrap();
              } catch {
                return;
              }
              const updated = await tx.updateBindingEnvelope(
                profileId, p.bindingRev, binding.keyVersion, next, next.keyVersion
              );
              if (updated) {
                await tx.audit({ action: 'rewrap', profileId, configRevision: p.configRevision });
              }
            });
          } catch (error) {
            logger?.warn?.(`[hub-fingerprint] rewrap failed: ${error?.code || 'storage_error'}`);
          }
        }
      }
    }
    if (idle || stopped) return;
    let dueIds;
    try { dueIds = await store.listDueProfileIds(now, 20); } catch { dueIds = []; }
    for (const id of dueIds) {
      try {
        await store.write(tx => admit(tx, id, null));
      } catch (error) {
        logger?.warn?.(`[hub-fingerprint] schedule admission failed: ${error?.code || 'storage_error'}`);
      }
    }
    let queued;
    try { queued = await store.listQueuedRuns(20); } catch { queued = []; }
    for (const row of fairQueue(queued)) {
      if (stopped || active.size >= LIMITS.maxActiveRuns) break;
      if (active.has(row.originKey)) continue;
      const controller = new AbortController();
      const item = { id: row.id, controller, task: null };
      active.set(row.originKey, item);
      item.task = run(row, controller)
        .catch(() => {})
        .finally(() => {
          if (active.get(row.originKey) === item) active.delete(row.originKey);
        });
    }
  }

  function wake() {
    if (stopped) return;
    // An admission can commit after the idle snapshot. Coalesce explicit
    // wakes during a pass so the newly queued run gets a fresh check.
    if (tick) {
      wakePending = true;
      return;
    }
    tick = pump().catch(() => {}).finally(() => {
      tick = null;
      if (wakePending) {
        wakePending = false;
        wake();
      }
    });
  }

  return {
    wake,
    pump,
    start() {
      if (!stopped) return;
      stopped = false;
      wake();
      timer = setInterval(() => { if (!tick) wake(); }, scanIntervalMs);
    },
    abort(id) {
      for (const item of active.values()) {
        if (item.id === id) item.controller.abort();
      }
    },
    async drain() {
      while (tick) await tick;
      while (active.size > 0) {
        await Promise.all([...active.values()].map(item => item.task));
      }
    },
    async stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      timer = null;
      if (tick) await tick;
      for (const item of active.values()) item.controller.abort();
      await Promise.all([...active.values()].map(item => item.task));
    }
  };
}

module.exports = {
  worker,
  admit,
  nextSlot,
  computeSlot,
  rescheduleForHold,
  originKey,
  routeKey,
  cancel,
  finish,
  iso
};
