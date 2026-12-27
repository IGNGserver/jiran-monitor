'use strict';

const { randomUUID } = require('node:crypto');
const {
  PROTOCOLS, RECIPES, PRESETS, OUTPUT_CAPS, INTERVALS, TASK_MANIFEST_VERSION
} = require('./providers');
const {
  canonical, destination, check, identifier, isId, seal, resolveAuthorizer,
  plan, schedulePlan, schedulePlans, LIMITS
} = require('./policy');
const { hydrateProfile } = require('./repository');
const { referenceInput, currentBatch } = require('./insights');
const { reference, EVALUATOR_VERSION } = require('./evaluation');
const { cancel, nextSlot, originKey, iso } = require('./jobs');
const { activeKey, resolveProfileIncidents } = require('./incidents');

const intervals = INTERVALS;
const fields = ['name', 'baseUrl', 'protocol', 'requestedModel', 'expectedModel', 'acceptedAliases', 'recipe', 'allowPrivateNetwork'];
const recipeFields = ['id', 'preset', 'outputCap'];

function only(body, names) {
  check(body && typeof body === 'object' && !Array.isArray(body)
    && Object.keys(body).every(key => names.includes(key)), 'invalid_fields');
}

function normalizeRevision(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function config(body, existing = {}) {
  const values = {
    acceptedAliases: [],
    recipe: { id: 'identity_v1', preset: 'standard', outputCap: 128 },
    allowPrivateNetwork: false
  };
  for (const key of fields) {
    if (existing && Object.hasOwn(existing, key) && existing[key] !== undefined) values[key] = existing[key];
    if (body && Object.hasOwn(body, key) && body[key] !== undefined) values[key] = body[key];
  }
  if (body && Object.hasOwn(body, 'recipe') && body.recipe !== undefined) {
    check(body.recipe && typeof body.recipe === 'object' && !Array.isArray(body.recipe), 'invalid_recipe');
    only(body.recipe, recipeFields);
    values.recipe = { ...(existing.recipe || {}), ...body.recipe };
  }
  const { name, protocol, requestedModel, expectedModel, acceptedAliases, recipe } = values;
  check(typeof name === 'string' && name.trim().length >= 1 && name.trim().length <= 80
    && !/[\u0000-\u001f\u007f<>@]/.test(name), 'invalid_name');
  check(typeof protocol === 'string' && Object.hasOwn(PROTOCOLS, protocol), 'invalid_protocol');
  check(identifier(requestedModel), 'invalid_model');
  check(identifier(expectedModel), 'invalid_model');
  check(Array.isArray(acceptedAliases) && acceptedAliases.length <= 10
    && acceptedAliases.every(identifier), 'invalid_aliases');
  check(recipe && typeof recipe === 'object' && !Array.isArray(recipe)
    && Object.keys(recipe).every(key => recipeFields.includes(key)), 'invalid_recipe');
  check(Object.hasOwn(RECIPES, recipe.id)
    && Object.hasOwn(PRESETS, recipe.preset)
    && Number.isInteger(recipe.outputCap) && OUTPUT_CAPS.includes(recipe.outputCap), 'invalid_recipe');
  check(recipe.preset !== 'legacy' || protocol === 'openai_chat', 'invalid_recipe');
  check(typeof values.allowPrivateNetwork === 'boolean', 'invalid_profile');
  const baseUrl = canonical(values.baseUrl);
  return {
    name: name.trim(),
    baseUrl,
    protocol,
    requestedModel,
    expectedModel,
    acceptedAliases: [...new Set(acceptedAliases)],
    recipe: { id: recipe.id, preset: recipe.preset, outputCap: recipe.outputCap },
    allowPrivateNetwork: values.allowPrivateNetwork
  };
}

function timeIso(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return new Date(value).toISOString();
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' ? value : null;
}

function briefRun(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    runId: value.runId || value.id || null,
    at: timeIso(value.at),
    outcome: value.outcome || null,
    identity: value.identity || null,
    behavior: value.behavior || null,
    observed: Array.isArray(value.observed)
      ? value.observed.filter(item => item && typeof item.model === 'string' && Number.isInteger(item.count))
        .slice(0, 10) : [],
    valid: Number.isInteger(value.valid) ? value.valid : 0,
    planned: Number.isInteger(value.planned) ? value.planned : 0,
    reasonCodes: Array.isArray(value.reasonCodes)
      ? value.reasonCodes.filter(code => typeof code === 'string' && code.length <= 48).slice(0, 16) : [],
    changed: Number.isInteger(value.changed) ? value.changed : null,
    comparable: Number.isInteger(value.comparable) ? value.comparable : null,
    errorCode: value.errorCode || null
  };
}

function profileView(p, runtime, options = {}) {
  const r = runtime || {};
  const control = options.control || null;
  const dispatchEnabled = !control || control.dispatchEnabled !== false;
  const workerReady = dispatchEnabled && (!control
    || control.lastTickAt === null || control.lastTickAt === undefined
    || (Number(control.now || Date.now()) - Number(control.lastTickAt)) <= LIMITS.workerStaleMs);
  const credentialConfigured = p.credentialConfigured === true;
  const manualCheckReady = Boolean(credentialConfigured && r.manualOk && !r.pauseReason);
  let scheduleBlockedReason = null;
  if (!credentialConfigured) scheduleBlockedReason = 'missing_credential';
  else if (r.pauseReason) scheduleBlockedReason = r.pauseReason;
  else if (!r.manualOk) scheduleBlockedReason = 'manual_check_required';
  else if (!dispatchEnabled) scheduleBlockedReason = 'dispatch_disabled';
  else if (!workerReady) scheduleBlockedReason = 'worker_unavailable';
  const schedule = {
    enabled: Boolean(r.intervalMinutes && r.consent && r.due),
    intervalMinutes: r.intervalMinutes || null,
    nextSlotAt: iso(r.slot),
    dueAt: iso(r.due),
    consentAt: iso(r.consentAt),
    blockedUntil: iso(r.blockedUntil),
    pauseReason: r.pauseReason || null,
    lastSkip: r.lastSkip || null
  };
  return {
    id: p.id,
    name: p.name,
    baseUrl: p.baseUrl,
    protocol: p.protocol,
    requestedModel: p.requestedModel,
    expectedModel: p.expectedModel,
    acceptedAliases: Array.isArray(p.acceptedAliases) ? p.acceptedAliases : [],
    recipe: p.recipe,
    authKind: p.authKind || 'api_key',
    credentialConfigured,
    allowPrivateNetwork: p.allowPrivateNetwork === true,
    configRevision: Number(p.configRevision),
    evidenceRevision: Number(p.evidenceRev),
    bindingRevision: Number(p.bindingRev),
    planVersion: plan(p),
    schedulePlans: schedulePlans(p, intervals),
    referenceId: p.referenceId || null,
    schedule,
    manualCheckReady,
    scheduleBlockedReason,
    failureStreak: Number(r.failures) || 0,
    lastRunId: r.last?.runId || r.last?.id || null,
    lastGoodAt: timeIso(r.lastGood?.at),
    last: briefRun(r.last),
    lastGood: briefRun(r.lastGood),
    lastAccepted: briefRun(r.lastAccepted),
    activeRunId: options.activeRunId || null,
    createdAt: timeIso(options.createdAt),
    updatedAt: timeIso(options.updatedAt)
  };
}

function validateCredentialInput(input) {
  only(input, ['kind', 'apiKey']);
  check(input.kind === 'api_key', 'unsupported_auth');
  check(typeof input.apiKey === 'string' && input.apiKey.length >= 1 && input.apiKey.length <= 4096
    && /^[\x21-\x7e]+$/.test(input.apiKey), 'invalid_credential');
}

async function bind(tx, p, input, ring) {
  validateCredentialInput(input);
  check(ring, 'keyring_unavailable', 503);
  p.bindingRev = Number(p.bindingRev || 0) + 1;
  p.authKind = 'api_key';
  p.credentialConfigured = true;
  const envelope = seal(p, input.apiKey, ring);
  await tx.putBinding({
    profileId: p.id,
    kind: 'api_key',
    bindingRevision: p.bindingRev,
    keyVersion: envelope.keyVersion,
    envelope
  });
}

async function validateDestination(candidate, options) {
  await destination(candidate.baseUrl, options.allowlist, {
    resolve: options.resolve,
    allowPrivate: candidate.allowPrivateNetwork === true
  });
}

function clearRuntime(runtime) {
  for (const key of Object.keys(runtime)) delete runtime[key];
}

async function invalidateAll(tx, p, runtime, resolution) {
  p.evidenceRev = Number(p.evidenceRev) + 1;
  if (p.referenceId) {
    await tx.retireReference(p.referenceId);
    p.referenceId = null;
  }
  clearRuntime(runtime);
  await resolveProfileIncidents(tx, p.id, resolution);
}

async function advanceEvidenceKeepSchedule(tx, p, runtime, nextEvidence, resolution) {
  p.evidenceRev = nextEvidence;
  runtime.streak = {};
  runtime.last = null;
  runtime.lastGood = null;
  runtime.lastAccepted = null;
  await resolveProfileIncidents(tx, p.id, resolution);
}

async function mutate(store, options, method, id, action, body) {
  const creating = !id;
  let aborted = null;
  let prevalidated = null;
  let targetConfig;
  if (creating) {
    only(body, [...fields, 'profileId', 'credential']);
    check(isId(body.profileId), 'invalid_id');
    check(options.ring, 'keyring_unavailable', 503);
    validateCredentialInput(body.credential);
    targetConfig = config(body, {});
    await validateDestination(targetConfig, options);
    prevalidated = targetConfig;
  } else if (method === 'PATCH') {
    only(body, [...fields, 'baseRevision', 'replaceCredential']);
    const baseRevision = normalizeRevision(body.baseRevision);
    check(baseRevision !== null, 'invalid_revision', 422);
    const beforeRow = await store.getProfile(id);
    check(beforeRow, 'profile_missing', 404);
    const { p: before } = hydrateProfile(beforeRow);
    targetConfig = config(body, before);
    const destinationChanged = targetConfig.baseUrl !== before.baseUrl
      || targetConfig.protocol !== before.protocol;
    if (destinationChanged && !body.replaceCredential) check(false, 'replacement_required');
    if (body.replaceCredential !== undefined) {
      check(options.ring, 'keyring_unavailable', 503);
      validateCredentialInput(body.replaceCredential);
    }
    if (creating || targetConfig.baseUrl !== before.baseUrl
      || targetConfig.allowPrivateNetwork !== before.allowPrivateNetwork) {
      await validateDestination(targetConfig, options);
    }
    prevalidated = targetConfig;
  } else if (method === 'DELETE') {
    only(body, ['baseRevision']);
    check(normalizeRevision(body.baseRevision) !== null, 'invalid_revision', 422);
  } else if (action === 'schedule') {
    only(body, ['enabled', 'baseRevision', 'intervalMinutes', 'acceptedPlanVersion']);
    check(normalizeRevision(body.baseRevision) !== null, 'invalid_revision', 422);
    check(typeof body.enabled === 'boolean', 'invalid_fields');
    if (body.enabled) {
      check(intervals.includes(body.intervalMinutes), 'invalid_plan', 409);
      check(typeof body.acceptedPlanVersion === 'string' && body.acceptedPlanVersion.length > 0, 'invalid_plan', 409);
    }
  } else if (action === 'reference') {
    only(body, ['baseRevision', 'runIds']);
    check(normalizeRevision(body.baseRevision) !== null, 'invalid_revision', 422);
    check(Array.isArray(body.runIds) && [0, 2].includes(body.runIds.length)
      && new Set(body.runIds).size === body.runIds.length
      && body.runIds.every(isId), 'invalid_reference');
  } else if (action === 'review-hold') {
    only(body, ['baseRevision']);
    check(normalizeRevision(body.baseRevision) !== null, 'invalid_revision', 422);
  } else {
    check(false, 'not_found', 404);
  }

  const result = await store.write(async tx => {
    const now = tx.now;
    if (creating) {
      const existing = await tx.getProfile(body.profileId, { includeDeleted: true });
      check(!existing, 'profile_exists', 409);
      check((await tx.countProfiles()) < LIMITS.maxProfiles, 'profile_limit');
      const p = {
        id: body.profileId,
        ...prevalidated,
        authKind: 'api_key',
        credentialConfigured: false,
        bindingRev: 0,
        evidenceRev: 1,
        configRevision: 1,
        referenceId: null
      };
      await tx.insertProfile(p, {}, null);
      await bind(tx, p, body.credential, options.ring);
      await tx.audit({ action: 'create', profileId: p.id, configRevision: p.configRevision });
      await tx.saveProfile(p, {}, null);
      return {
        profile: profileView(p, {}, { control: tx.control, createdAt: now, updatedAt: now }),
        invalidated: { evidence: false, reference: false, schedule: false },
        asOf: iso(now)
      };
    }
    const row = await tx.getProfile(id, { includeDeleted: true });
    check(row, 'profile_missing', 404);
    if (row.deletedAt) {
      if (method === 'DELETE' && !action) {
        return { id, deletedAt: iso(row.deletedAt), asOf: iso(now) };
      }
      check(false, 'profile_missing', 404);
    }
    const { p, runtime } = hydrateProfile(row);
    check(normalizeRevision(body.baseRevision) === p.configRevision, 'stale_revision', 409);
    const active = await tx.getActiveRun(id);

    if (method === 'DELETE' && !action) {
      if (active) {
        if (await cancel(tx, active)) aborted = active.id;
      }
      await tx.deleteBinding(id);
      if (p.referenceId) {
        await tx.retireReference(p.referenceId);
        p.referenceId = null;
      }
      await resolveProfileIncidents(tx, id, 'profile_deleted');
      await tx.audit({ action: 'delete', profileId: id, configRevision: p.configRevision, reason: 'profile_deleted' });
      await tx.deleteProfileTombstone(id);
      return { id, deletedAt: iso(now), asOf: iso(now) };
    }

    if (method === 'DELETE' && action === 'credential') {
      if (active) {
        if (await cancel(tx, active)) aborted = active.id;
      }
      await tx.deleteBinding(id);
      p.credentialConfigured = false;
      p.authKind = 'api_key';
      p.bindingRev = Number(p.bindingRev) + 1;
      await tx.audit({ action: 'credential_clear', profileId: id, configRevision: p.configRevision });
      await invalidateAll(tx, p, runtime, 'configuration_changed');
      p.configRevision = Number(p.configRevision) + 1;
      await tx.saveProfile(p, runtime, null);
      return {
        profile: profileView(p, runtime, { control: tx.control, createdAt: row.createdAt, updatedAt: now }),
        invalidated: { evidence: true, reference: true, schedule: true },
        asOf: iso(now)
      };
    }

    if (method === 'PATCH') {
      check(!active, 'already_active', 409, active ? { runId: active.id } : {});
      const beforePlan = plan(p);
      const replace = body.replaceCredential;
      const candidate = config(body, p);
      const destinationChanged = candidate.baseUrl !== p.baseUrl || candidate.protocol !== p.protocol;
      check(Boolean(replace) || !destinationChanged, 'replacement_required');
      if (replace) {
        check(options.ring, 'keyring_unavailable', 503);
        Object.assign(p, candidate);
        await bind(tx, p, replace, options.ring);
      } else {
        Object.assign(p, candidate);
        if (p.credentialConfigured) {
          const binding = await tx.getBinding(id);
          check(binding, 'binding_unavailable', 409);
          if (options.ring) {
            const auth = resolveAuthorizer(p, binding.envelope, options.ring);
            check(!auth.contains(JSON.stringify(p)), 'credential_in_profile');
          }
        }
      }
      const invalidate = plan(p) !== beforePlan;
      await tx.audit({
        action: replace ? 'replace' : 'edit',
        profileId: id,
        configRevision: p.configRevision
      });
      if (invalidate) await invalidateAll(tx, p, runtime, 'configuration_changed');
      p.configRevision = Number(p.configRevision) + 1;
      await tx.saveProfile(p, runtime, runtime.due ?? null);
      return {
        profile: profileView(p, runtime, { control: tx.control, createdAt: row.createdAt, updatedAt: now }),
        invalidated: { evidence: invalidate, reference: invalidate, schedule: invalidate },
        asOf: iso(now)
      };
    }

    if (action === 'schedule') {
      let activeRunId = active ? active.id : null;
      if (body.enabled) {
        check(!active, 'already_active', 409, active ? { runId: active.id } : {});
        check(body.acceptedPlanVersion === schedulePlan(p, body.intervalMinutes), 'invalid_plan', 409);
        check(p.credentialConfigured, 'missing_credential', 422);
        check(Boolean(runtime.manualOk) && !runtime.pauseReason, 'manual_check_required', 422,
          runtime.pauseReason ? { reason: runtime.pauseReason } : {});
        if (!runtime.due) {
          check((await tx.countEnabledSchedules()) < LIMITS.maxEnabledSchedules, 'schedule_limit', 422);
        }
        runtime.intervalMinutes = body.intervalMinutes;
        runtime.slot = null;
        runtime.consent = schedulePlan(p, body.intervalMinutes);
        runtime.consentAt = now;
        const next = nextSlot(p, runtime, now);
        runtime.slot = next.slot;
        runtime.due = next.due;
        runtime.lastSkip = null;
      } else {
        if (active && !active.operationId) {
          if (await cancel(tx, active)) aborted = active.id;
          activeRunId = null;
        }
        runtime.intervalMinutes = null;
        runtime.slot = null;
        runtime.due = null;
        runtime.consent = null;
        runtime.consentAt = null;
      }
      await tx.audit({
        action: body.enabled ? 'schedule_enable' : 'schedule_disable',
        profileId: id,
        configRevision: p.configRevision
      });
      p.configRevision = Number(p.configRevision) + 1;
      await tx.saveProfile(p, runtime, runtime.due ?? null);
      return {
        profile: profileView(p, runtime, {
          control: tx.control, createdAt: row.createdAt, updatedAt: now, activeRunId
        }),
        serverTime: iso(now),
        asOf: iso(now)
      };
    }

    if (action === 'reference') {
      check(!active, 'already_active', 409, active ? { runId: active.id } : {});
      const ids = body.runIds;
      if (!ids.length) {
        if (!p.referenceId) {
          return {
            profile: profileView(p, runtime, { control: tx.control, createdAt: row.createdAt, updatedAt: now }),
            reference: null,
            invalidated: { evidence: false, reference: false, schedule: false },
            asOf: iso(now)
          };
        }
        if (p.referenceId) await tx.retireReference(p.referenceId);
        p.referenceId = null;
        await tx.audit({ action: 'reference_retire', profileId: id, configRevision: p.configRevision });
        await advanceEvidenceKeepSchedule(tx, p, runtime, Number(p.evidenceRev) + 1, 'configuration_changed');
        p.configRevision = Number(p.configRevision) + 1;
        await tx.saveProfile(p, runtime, runtime.due ?? null);
        return {
          profile: profileView(p, runtime, { control: tx.control, createdAt: row.createdAt, updatedAt: now }),
          reference: null,
          invalidated: { evidence: true, reference: true, schedule: false },
          asOf: iso(now)
        };
      }
      const runs = [];
      for (const runId of ids) {
        const run = await tx.getRun(runId);
        check(run && run.profileId === id, 'invalid_reference');
        check(Boolean(run.operationId)
          && run.state === 'completed'
          && run.outcome === 'ok'
          && run.snapshot?.recipe?.id === 'comparison_v1'
          && ['expected', 'accepted_alias'].includes(run.identity)
          && run.summary?.eligible === true, 'invalid_reference');
        check(run.snapshot?.planVersion === plan(p)
          && Number(run.evidenceRevision) === Number(p.evidenceRev)
          && (run.snapshot?.referenceId || null) === (p.referenceId || null), 'invalid_reference');
        const rows = await tx.listSamples(run.id);
        check(run.bindingRevision === p.bindingRev && currentBatch(run, rows, now), 'invalid_reference');
        runs.push({ ...run, samples: rows.map(row => row.observation) });
      }
      const [left, right] = runs.map(run => run.samples);
      const computed = reference(left, right);
      const nextEvidence = Number(p.evidenceRev) + 1;
      if (p.referenceId) await tx.retireReference(p.referenceId);
      const referenceId = randomUUID();
      const recipeVersion = runs[0].snapshot?.recipeVersion || runs[0].snapshot?.recipe?.id || 'comparison_v1';
      const features = {
        choices: computed.choices,
        inputTotal: referenceInput(left, right),
        comparable: computed.comparable,
        recipeVersion,
        evaluatorVersion: EVALUATOR_VERSION,
        taskManifestVersion: TASK_MANIFEST_VERSION
      };
      await tx.insertReference({
        id: referenceId,
        profileId: id,
        evidenceRevision: nextEvidence,
        sourceRunIds: [runs[0].id, runs[1].id],
        recipeVersion,
        evaluatorVersion: EVALUATOR_VERSION,
        features
      });
      p.referenceId = referenceId;
      await tx.audit({ action: 'reference_pin', profileId: id, configRevision: p.configRevision });
      await advanceEvidenceKeepSchedule(tx, p, runtime, nextEvidence, 'configuration_changed');
      p.configRevision = Number(p.configRevision) + 1;
      await tx.saveProfile(p, runtime, runtime.due ?? null);
      return {
        profile: profileView(p, runtime, { control: tx.control, createdAt: row.createdAt, updatedAt: now }),
        reference: {
          id: referenceId,
          createdAt: iso(now),
          sourceRunIds: [runs[0].id, runs[1].id],
          recipeVersion,
          evaluatorVersion: EVALUATOR_VERSION,
          taskManifestVersion: TASK_MANIFEST_VERSION,
          choices: computed.choices
        },
        invalidated: { evidence: true, reference: true, schedule: false },
        asOf: iso(now)
      };
    }

    if (action === 'review-hold') {
      const origin = originKey(p);
      const hold = await tx.getHold(origin);
      check(hold, 'hold_missing', 404);
      if (hold.blockedUntil > now) {
        check(false, 'hold_active', 409, {
          retryAfterSeconds: Math.max(1, Math.ceil((hold.blockedUntil - now) / 1000))
        });
      }
      await tx.clearHoldReview(origin);
      // Resolve review actions on all routes sharing this origin.
      for (const profile of await tx.listProfiles()) {
        const { p: peer } = hydrateProfile(profile);
        if (originKey(peer) !== origin) continue;
        const alert = await tx.getActiveIncident(activeKey(peer, 'availability'));
        if (alert?.summary?.reviewRequired) await tx.resolveIncident(alert.id, 'review_cleared');
      }
      await tx.audit({ action: 'review_hold', profileId: id, configRevision: p.configRevision, reason: 'review_cleared' });
      p.configRevision = Number(p.configRevision) + 1;
      await tx.saveProfile(p, runtime, runtime.due ?? null);
      return {
        profile: profileView(p, runtime, {
          control: tx.control, createdAt: row.createdAt, updatedAt: now,
          activeRunId: active ? active.id : null
        }),
        hold: { blockedUntil: iso(hold.blockedUntil), reviewRequired: false },
        asOf: iso(now)
      };
    }
    check(false, 'not_found', 404);
  });
  if (aborted) options.worker?.abort(aborted);
  return result;
}

module.exports = {
  mutate,
  config,
  profileView,
  intervals,
  only,
  plan,
  schedulePlan,
  schedulePlans
};
