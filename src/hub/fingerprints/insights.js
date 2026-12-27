'use strict';

// Read-only analysis of existing checks. In particular this module does not
// resolve credentials, invoke a provider, change a pin or raise an incident.
const { LIMITS, check } = require('./policy');
const { hydrateProfile } = require('./repository');
const { vector, evaluate, EVALUATOR_VERSION } = require('./evaluation');
const { ORDER, TASKS, TASK_MANIFEST_VERSION } = require('./providers');

const WINDOW_MS = LIMITS.samplesRetentionDays * 86400000;

function median(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Require the *entire* ordered set, including both repeats. Partial token
// reports and differently metered prompts must never look like a discount.
function inputs(samples) {
  if (samples.length !== ORDER.length || samples.some(item => !item || item.error
    || !Number.isSafeInteger(item.input) || item.input <= 0)) return null;
  return samples.map(item => item.input);
}

function referenceInput(left, right) {
  const a = inputs(left);
  const b = inputs(right);
  if (!a || !b || a.some((value, index) => value !== b[index])) return null;
  const total = a.reduce((sum, value) => sum + value, 0);
  return Number.isSafeInteger(total) ? total : null;
}

// A one-way deployment change (A A B B) is not alternation. Require two
// distinct, recurring stable vectors, separated on at least four tasks.
function alternatingEvidence(patterns) {
  const positions = new Map();
  for (const [index, pattern] of patterns.entries()) {
    if (!positions.has(pattern)) positions.set(pattern, []);
    positions.get(pattern).push(index);
  }
  const recurring = [...positions].filter(([, indices]) => indices.length >= 2);
  for (let i = 0; i < recurring.length; i++) {
    const [a, left] = recurring[i];
    for (const [b, right] of recurring.slice(i + 1)) {
      if (left.at(-1) < right[0] || right.at(-1) < left[0]) continue;
      const differentTasks = TASKS.flatMap((_, index) => a[index] !== b[index] ? [index + 1] : []);
      if (differentTasks.length >= 4) return { first: left.length, second: right.length, differentTasks };
    }
  }
  return null;
}

function compatible(p, ref) {
  return p?.recipe?.id === ref.recipe.id && p.protocol === ref.protocol
    && p.expectedModel === ref.expectedModel && p.recipe.preset === ref.recipe.preset
    && p.recipe.outputCap === ref.recipe.outputCap;
}

function validSample(sample) {
  return sample.state === 'completed' && sample.observation
    && !sample.observation.error && sample.observation.outcome !== 'error';
}

function orderedSamples(rows, now) {
  return rows.length === ORDER.length && rows.every((sample, index) =>
    sample.ordinal === index && sample.taskId === TASKS[ORDER[index]].id
    && validSample(sample) && Number.isFinite(sample.sentAt)
    && sample.sentAt >= now - WINDOW_MS && sample.sentAt <= now);
}

// Use the same eligibility checks when pinning and scoring. A saved summary
// alone cannot establish that the retained answers still match these tasks.
function currentBatch(run, rows, now) {
  return run.snapshot?.taskManifestVersion === TASK_MANIFEST_VERSION
    && run.snapshot.evaluatorVersion === EVALUATOR_VERSION
    && run.snapshot.planned === ORDER.length && run.planned === ORDER.length
    && run.sent === run.planned && run.valid === run.planned && orderedSamples(rows, now);
}

// Only the latest source check can describe the reference today. A failure
// or an ambiguous result must not inherit an earlier reassuring verdict.
function reviewReference(run, step) {
  if (!run) return 'not_checked';
  if (!step?.ok) return 'inconclusive';
  if (['unexpected', 'mixed'].includes(run.identity)) return 'label_mismatch';
  if (!['expected', 'accepted_alias'].includes(run.identity)) return 'inconclusive';
  return step.behavior || 'inconclusive';
}

function quality(p, runs, baseline, now) {
  const latencies = [];
  const patterns = [];
  const inputTotals = [];
  const recent = [];
  let successful = 0;
  let mixedLabels = 0;
  let unexpectedLabels = 0;
  let matching = 0;
  let comparable = 0;
  const comparison = p.recipe.id === 'comparison_v1';
  const compare = Boolean(baseline && comparison && compatible(p, baseline.profile));
  const taskAgreement = compare ? baseline.features.choices.flatMap((answer, i) =>
    answer ? [{ task: i + 1, matching: 0, comparable: 0 }] : []) : [];
  const excluded = { failed: 0, unavailable: 0, unscorable: 0, unstable: 0 };
  for (const run of runs) {
    const ok = run.state === 'completed' && run.outcome === 'ok';
    if (ok) successful++;
    if (ok && run.identity === 'mixed') mixedLabels++;
    if (ok && run.identity === 'unexpected') unexpectedLabels++;
    const samples = run.samples.map(sample => sample.observation);
    for (const sample of run.samples) {
      const elapsed = sample.observation?.elapsedMs;
      if (validSample(sample) && Number.isFinite(elapsed) && elapsed >= 0) latencies.push(elapsed);
    }
    let behavior = null;
    let changed = null;
    let changedTasks = null;
    let exclusion = null;
    if (comparison && !ok) exclusion = 'failed';
    else if (comparison && !currentBatch(run, run.samples, now)) exclusion = 'unavailable';
    else if (comparison) {
      const choices = vector(samples);
      if (choices) patterns.push(choices.join(''));
      else exclusion = samples.every(sample => ['A', 'B', 'C'].includes(sample.choice))
        ? 'unstable' : 'unscorable';
      const counts = inputs(samples);
      const total = counts?.reduce((sum, value) => sum + value, 0);
      if (Number.isSafeInteger(total)) inputTotals.push(total);
      if (compare) {
        const result = evaluate(run.snapshot, samples, null, baseline.features);
        behavior = result.behavior;
        changed = result.changed;
        if (choices && Number.isInteger(changed)) {
          changedTasks = [];
          for (const task of taskAgreement) {
            task.comparable++;
            const index = task.task - 1;
            if (choices[index] === baseline.features.choices[index]) task.matching++;
            else changedTasks.push(task.task);
          }
        }
      }
    }
    if (exclusion) excluded[exclusion]++;
    recent.push({ id: run.id, at: new Date(run.finishedAt).toISOString(), ok, behavior, changed, changedTasks, exclusion });
  }
  for (const task of taskAgreement) {
    matching += task.matching;
    comparable += task.comparable;
  }
  const patternEvidence = alternatingEvidence(patterns);
  const inputMedian = median(inputTotals);
  const inputDelta = compare && baseline.input !== null && inputMedian !== null
    ? (inputMedian - baseline.input) / baseline.input : null;
  return {
    profileId: p.id, name: p.name, expectedModel: p.expectedModel, protocol: p.protocol,
    recipe: p.recipe.id, preset: p.recipe.preset, outputCap: p.recipe.outputCap,
    runs: runs.length, successful, medianMs: median(latencies), timedRequests: latencies.length,
    mixedLabels, unexpectedLabels, stableRuns: patterns.length,
    alternating: patterns.length < 4 ? null : Boolean(patternEvidence), patternEvidence,
    taskAgreement, excluded: comparison ? excluded : null,
    comparison: !baseline ? 'none' : compare ? 'compatible' : 'incompatible',
    matching, comparable, inputMedian, meteredRuns: inputTotals.length, inputDelta,
    recent: recent.slice(-12)
  };
}

// Older pins did not store input counts. Reuse the same window of run data
// as the report. Only the two selected manual batches from the prior revision
// can supply a count, and an invalid source must not erase the frozen choices.
function legacyInput(pin, profile, runs, now) {
  const ids = pin.sourceRunIds;
  if (!Array.isArray(ids) || ids.length !== 2 || ids[0] === ids[1]) return null;
  const sources = runs.filter(run => ids.includes(run.id));
  if (sources.length !== 2 || !sources.every(run =>
    run.profileId === profile.id && run.bindingRevision === profile.bindingRev
    && run.evidenceRevision === profile.evidenceRev - 1 && run.source === 'manual'
    && run.state === 'completed' && run.outcome === 'ok'
    && ['expected', 'accepted_alias'].includes(run.identity)
    && compatible(run.snapshot, profile) && currentBatch(run, run.samples, now))) return null;
  return referenceInput(...sources.map(run => run.samples.map(sample => sample.observation)));
}

async function readBaseline(store, profiles, id) {
  const profile = profiles.find(p => p.referenceId === id);
  const pin = profile && await store.getReference(id);
  const features = pin?.features;
  check(pin && !pin.retiredAt && pin.profileId === profile.id
    && pin.evidenceRevision === profile.evidenceRev && pin.recipeVersion === 'comparison_v1'
    && pin.recipeVersion === profile.recipe.id
    && pin.evaluatorVersion === EVALUATOR_VERSION
    && features?.taskManifestVersion === TASK_MANIFEST_VERSION
    && Array.isArray(features.choices) && features.choices.length === TASKS.length
    && features.choices.every(value => [null, 'A', 'B', 'C'].includes(value))
    && features.choices.filter(Boolean).length >= 5, 'invalid_reference', 409);
  return { id, profile, features, pin, createdAt: new Date(pin.createdAt).toISOString() };
}

async function insights(store, referenceId) {
  const { now } = await store.readControl();
  const profiles = (await store.listProfiles()).map(row => hydrateProfile(row).p);
  const baseline = referenceId ? await readBaseline(store, profiles, referenceId) : null;
  const windowRuns = profiles.length ? await store.listInsightRuns(now - WINDOW_MS, now) : [];
  if (baseline) {
    const amount = baseline.features.inputTotal;
    baseline.input = amount === undefined
      ? legacyInput(baseline.pin, baseline.profile, windowRuns, now)
      : Number.isSafeInteger(amount) && amount > 0 ? amount : null;
  }
  const byProfile = new Map(profiles.map(p => [p.id, { p, runs: [] }]));
  for (const run of windowRuns) {
    const group = byProfile.get(run.profileId);
    if (!group || run.evidenceRevision !== group.p.evidenceRev || run.bindingRevision !== group.p.bindingRev
        || !compatible(run.snapshot, group.p)) continue;
    group.runs.push(run);
  }
  const items = [...byProfile.values()].map(({ p, runs }) => quality(p, runs, baseline, now));
  const source = baseline && byProfile.get(baseline.profile.id).runs.at(-1);
  const latest = baseline && items.find(item => item.profileId === baseline.profile.id).recent.at(-1);
  return {
    asOf: new Date(now).toISOString(), days: LIMITS.samplesRetentionDays,
    reference: baseline ? {
      id: baseline.id, profileId: baseline.profile.id, name: baseline.profile.name,
      host: new URL(baseline.profile.baseUrl).host, expectedModel: baseline.profile.expectedModel,
      createdAt: baseline.createdAt, comparable: baseline.features.choices.filter(Boolean).length,
      inputTotal: baseline.input, review: reviewReference(source, latest), reviewAt: latest?.at || null
    } : null,
    items
  };
}

module.exports = { insights, referenceInput, currentBatch, alternatingEvidence };
