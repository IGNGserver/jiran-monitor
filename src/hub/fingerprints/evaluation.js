'use strict';

const { check } = require('./policy');

const EVALUATOR_VERSION = '1';
const TASK_MANIFEST_VERSION = 'comparison_v1';
const CONFIRMATION_WINDOW_MS = 15 * 60 * 1000;
const BACKOFF_MINUTES = [5, 15, 60, 360];
const HARD_OUTCOMES = new Set([
  'provider_auth_failed', 'binding_unavailable', 'keyring_unavailable',
  'unsafe_endpoint', 'redirect_blocked', 'provider_rejected',
  'unsupported_parameter', 'invalid_model', 'unsupported_auth'
]);
const COVERAGE_OUTCOMES = new Set([
  'empty_output', 'output_limit', 'blocked', 'invalid_response', 'response_too_large'
]);
const NON_FAILURE_TERMINAL = new Set(['interrupted', 'cancelled', 'queue_expired']);
const REASON_CODES = new Set([
  'ok', 'partial', 'provider_error', 'transport_error', 'timeout', 'invalid_response',
  'response_too_large', 'output_limit', 'empty_output', 'blocked', 'cancelled',
  'interrupted', 'queue_expired', 'provider_auth_failed', 'provider_rate_limited',
  'provider_rejected', 'unsupported_parameter', 'invalid_model', 'redirect_blocked',
  'dns_failure', 'unsafe_endpoint', 'binding_unavailable', 'keyring_unavailable',
  'reported_label_outside_expected_set', 'mixed_reported_labels', 'missing_reported_model',
  'label_redacted', 'incomplete_batch', 'unstable_repeat_samples', 'unscorable_samples',
  'behavior_drift_candidate', 'behavior_inconclusive', 'coverage_warning', 'drift_candidate'
]);

function vector(samples) {
  const values = samples.map(sample => sample?.choice);
  return samples.length === 8
    && values.every(value => value === 'A' || value === 'B' || value === 'C')
    && values[0] === values[6]
    && values[1] === values[7]
    ? values.slice(0, 6) : null;
}

function reference(left, right) {
  const a = vector(left);
  const b = vector(right);
  check(Boolean(a && b), 'unstable_samples');
  const choices = a.map((value, index) => value === b[index] ? value : null);
  const comparable = choices.filter(Boolean).length;
  check(comparable >= 5, 'unstable_reference');
  return { choices, comparable };
}

function observedCounts(samples) {
  const counts = new Map();
  let redacted = 0;
  for (const sample of samples) {
    if (!sample || sample.error) continue;
    if (sample.model) counts.set(sample.model, (counts.get(sample.model) || 0) + 1);
    else if (sample.modelRedacted) redacted += 1;
  }
  return {
    observed: [...counts].map(([model, count]) => ({ model, count })),
    models: [...counts.keys()],
    redacted
  };
}

function startReasonCodes(failure, complete) {
  const codes = [];
  if (failure && REASON_CODES.has(failure)) codes.push(failure);
  else if (failure) codes.push('provider_error');
  if (!failure && !complete) codes.push('incomplete_batch');
  return codes;
}

function evaluate(snapshot, samples, failure, referenceFeatures) {
  const planned = Number(snapshot?.planned) || 0;
  const list = Array.isArray(samples) ? samples : [];
  const validSamples = list.filter(sample => sample && !sample.error && sample.outcome !== 'error');
  const valid = validSamples.length;
  const complete = !failure && planned > 0 && valid === planned && list.length === planned;
  const outcome = failure || (complete ? 'ok' : 'partial');
  const counts = observedCounts(list);
  const reasonCodes = startReasonCodes(failure, complete);
  const accepted = [snapshot.expectedModel, ...(snapshot.acceptedAliases || [])];
  let identity = 'unknown';
  if (complete) {
    const hasAllModels = validSamples.every(sample => Boolean(sample.model));
    const distinct = counts.models;
    if (!hasAllModels) {
      if (counts.redacted > 0) reasonCodes.push('label_redacted');
      if (validSamples.some(sample => !sample.model && !sample.modelRedacted)) reasonCodes.push('missing_reported_model');
    } else if (distinct.length > 0) {
      if (distinct.every(model => accepted.includes(model))) {
        identity = distinct.every(model => model === snapshot.expectedModel) ? 'expected' : 'accepted_alias';
      } else if (distinct.length === 1) {
        identity = 'unexpected';
        reasonCodes.push('reported_label_outside_expected_set');
      } else {
        identity = 'mixed';
        reasonCodes.push('mixed_reported_labels');
      }
    }
  }
  const choices = vector(list);
  let behavior = 'not_requested';
  let changed = null;
  let comparable = null;
  if (planned > 1) {
    if (!complete) {
      behavior = 'inconclusive';
      reasonCodes.push('incomplete_batch');
    } else if (!choices) {
      behavior = 'inconclusive';
      const repeatsValid = list.length === 8 && list[0]?.choice && list[1]?.choice
        && list[0]?.choice === list[6]?.choice && list[1]?.choice === list[7]?.choice;
      reasonCodes.push(repeatsValid ? 'unscorable_samples' : 'unstable_repeat_samples');
    } else if (!referenceFeatures || !Array.isArray(referenceFeatures.choices)) {
      behavior = 'no_reference';
    } else {
      const baseline = referenceFeatures.choices;
      comparable = baseline.filter(Boolean).length;
      if (comparable < 5) {
        behavior = 'inconclusive';
        reasonCodes.push('unstable_reference');
      } else {
        changed = baseline.filter((value, index) => value && choices[index] !== value).length;
        if (changed >= 4) {
          behavior = 'drift_candidate';
          reasonCodes.push('behavior_drift_candidate');
        } else if (changed <= 1) {
          behavior = 'consistent';
        } else {
          behavior = 'inconclusive';
          reasonCodes.push('behavior_inconclusive');
        }
      }
    }
  }
  const uniqueReasons = [...new Set(reasonCodes.filter(code => REASON_CODES.has(code)))];
  return {
    outcome,
    valid,
    planned,
    identity,
    behavior,
    changed,
    comparable,
    observed: counts.observed,
    models: counts.models,
    reasonCodes: uniqueReasons,
    eligible: Boolean(choices && ['expected', 'accepted_alias'].includes(identity) && outcome === 'ok'),
    evaluatorVersion: EVALUATOR_VERSION,
    taskManifestVersion: TASK_MANIFEST_VERSION
  };
}

function advanceStreak(streak, key, active, now, windowMs = 0) {
  if (!active) {
    delete streak[key];
    return { count: 0, confirmed: false };
  }
  const previous = streak[key];
  if (!previous) {
    streak[key] = { count: 1, first: now, last: now };
    return { count: 1, confirmed: false };
  }
  const confirmed = windowMs > 0 && now - previous.first >= windowMs;
  previous.count += 1;
  previous.last = now;
  return { count: previous.count, confirmed };
}

function coverageKind(result) {
  if (result.outcome === 'empty_output' || result.outcome === 'output_limit') return 'output_budget';
  if (result.outcome === 'blocked') return 'blocked';
  if (result.outcome === 'invalid_response' || result.outcome === 'response_too_large') return 'invalid_response';
  if (result.outcome === 'ok') {
    if (result.identity === 'unknown' && result.reasonCodes.includes('label_redacted')) return 'label_redacted';
    if (result.identity === 'unknown' && result.reasonCodes.includes('missing_reported_model')) return 'missing_model';
    if (result.behavior === 'inconclusive'
      && (result.reasonCodes.includes('unscorable_samples') || result.reasonCodes.includes('unstable_repeat_samples'))) {
      return 'unscorable_comparison';
    }
  }
  return null;
}

function transition(runtime, result, now, options = {}) {
  const outcome = String(result.outcome || 'ok');
  if (NON_FAILURE_TERMINAL.has(outcome)) return {};
  const ok = outcome === 'ok';
  const hard = HARD_OUTCOMES.has(outcome);
  const rateLimited = outcome === 'provider_rate_limited';
  const coverageOutcome = COVERAGE_OUTCOMES.has(outcome);
  const streak = runtime.streak || (runtime.streak = {});
  const levels = {};
  runtime.failures = ok ? 0 : (Number(runtime.failures) || 0) + 1;
  const coverage = coverageKind(result);
  const insufficient = outcome === 'empty_output' || outcome === 'output_limit';
  const pause = hard
    || runtime.failures >= 5
    || (insufficient && coverage === 'output_budget'
      && streak.coverage?.kind === 'output_budget'
      && (streak.coverage.count || 0) >= 1);
  if (hard || pause) {
    runtime.pauseReason = outcome;
    runtime.intervalMinutes = null;
    runtime.slot = null;
    runtime.due = null;
    runtime.consent = null;
    runtime.consentAt = null;
    runtime.manualOk = false;
  }
  if (ok) runtime.pauseReason = null;
  if (ok || hard) runtime.blockedUntil = null;
  else if (rateLimited) {
    if (options.holdUntil) runtime.blockedUntil = options.holdUntil;
  } else {
    const minutes = BACKOFF_MINUTES[Math.min(BACKOFF_MINUTES.length - 1, Math.max(0, runtime.failures - 1))];
    runtime.blockedUntil = now + minutes * 60000;
  }

  // Credential / destination / configuration hard failures.
  if (ok) {
    for (const family of ['credential', 'destination', 'configuration']) {
      levels[family] = { level: 'resolve' };
    }
  } else if (hard) {
    if (['provider_auth_failed', 'binding_unavailable', 'keyring_unavailable'].includes(outcome)) {
      levels.credential = { level: 'high', cause: outcome };
    } else if (['unsafe_endpoint', 'redirect_blocked'].includes(outcome)) {
      levels.destination = { level: 'high', cause: outcome };
    } else {
      levels.configuration = { level: 'high', cause: outcome };
    }
  }

  // Reported identity confirmation and recovery.
  const mismatch = result.identity === 'unexpected' || result.identity === 'mixed';
  const identityStreak = advanceStreak(streak, 'identity', mismatch, now, CONFIRMATION_WINDOW_MS);
  const identityAccepted = ok && ['expected', 'accepted_alias'].includes(result.identity);
  const acceptedStreak = advanceStreak(streak, 'accepted_identity', identityAccepted, now);
  if (mismatch) {
    levels.identity = {
      level: identityStreak.confirmed ? 'high' : 'warning',
      cause: result.identity === 'mixed' ? 'mixed_identity' : 'unexpected_identity'
    };
  } else if (identityAccepted && acceptedStreak.count >= 2) {
    levels.identity = { level: 'resolve' };
  }

  // Behavioral drift confirmation and recovery.
  const drift = result.behavior === 'drift_candidate';
  const driftStreak = advanceStreak(streak, 'behavior', drift, now, CONFIRMATION_WINDOW_MS);
  const stableStreak = advanceStreak(streak, 'consistent_behavior',
    ok && result.behavior === 'consistent', now);
  if (drift && driftStreak.confirmed) {
    levels.behavior = { level: 'warning', cause: 'behavior_drift' };
  } else if (ok && result.behavior === 'consistent' && stableStreak.count >= 2) {
    levels.behavior = { level: 'resolve' };
  }

  // Availability (transport, timeout, 5xx, rate limit, DNS).
  const availabilityFailure = !ok && !hard && !coverageOutcome;
  const availabilityStreak = advanceStreak(streak, 'availability', availabilityFailure, now);
  if (ok) {
    if (runtime.failures === 0) levels.availability = { level: 'resolve' };
  } else if (availabilityFailure) {
    const paused = Boolean(runtime.pauseReason);
    if (paused) levels.availability = { level: 'high', cause: outcome };
    else if (availabilityStreak.count >= 2 || options.reviewRequired) {
      levels.availability = { level: 'warning', cause: outcome };
    }
  }

  // Evidence coverage causes.
  if (coverage) {
    const previous = streak.coverage;
    if (previous && previous.kind === coverage) previous.count += 1;
    else streak.coverage = { kind: coverage, count: 1, last: now };
    streak.coverage.last = now;
    if (streak.coverage.count >= 2) {
      levels.coverage = { level: 'warning', cause: coverage };
    }
  } else if (ok) {
    delete streak.coverage;
    levels.coverage = { level: 'resolve' };
  } else if (!coverageOutcome) {
    delete streak.coverage;
  }

  if (ok) levels.schedule = { level: 'resolve' };
  return levels;
}

function priority(severity) {
  return severity === 'high' ? 2 : severity === 'warning' ? 1 : 0;
}

module.exports = {
  EVALUATOR_VERSION,
  TASK_MANIFEST_VERSION,
  CONFIRMATION_WINDOW_MS,
  vector,
  reference,
  evaluate,
  transition,
  coverageKind,
  priority,
  REASON_CODES
};
