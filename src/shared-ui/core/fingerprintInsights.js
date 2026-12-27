// Presentation only. The Hub decides sample eligibility and all comparisons.
import { tr } from './viewContext.js';

export function referenceOptions(profiles) {
  return [['__all__', tr('fingerprints.insights.overview')], ...profiles
    .filter(profile => profile.referenceId)
    .map(profile => [profile.referenceId, profile.name + ' · ' + profile.expectedModel])];
}

function percent(value, signed = false) {
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 1000) / 10;
  return (signed && rounded > 0 ? '+' : '') + rounded + '%';
}

export function insightMetrics(item) {
  const paired = item.comparison === 'compatible';
  const input = Number.isFinite(item.inputMedian) ? String(item.inputMedian) : '—';
  const metrics = [
    [tr('fingerprints.insights.success'), item.runs ? percent(item.successful / item.runs) : '—',
      tr('fingerprints.insights.batches', { ok: item.successful, total: item.runs })],
    [tr('fingerprints.insights.latency'), Number.isFinite(item.medianMs) ? Math.round(item.medianMs) + ' ms' : '—',
      tr('fingerprints.insights.timed', { count: item.timedRequests })]
  ];
  if (paired) {
    metrics.push([tr('fingerprints.insights.agreement'), item.comparable ? percent(item.matching / item.comparable) : '—',
      item.comparable ? tr('fingerprints.insights.matches', { same: item.matching, total: item.comparable }) : tr('fingerprints.insights.insufficient')]);
  }
  if (item.recipe !== 'identity_v1') {
    metrics.push([tr(paired ? 'fingerprints.insights.delta' : 'fingerprints.insights.input'),
      paired ? percent(item.inputDelta, true) : input,
      tr('fingerprints.insights.metered', { count: item.meteredRuns, input })]);
  }
  return metrics;
}

// The stored verdict used the pin at execution time. Keep the on-screen
// comparison to the selected reference separate from that historical record.
export function insightRunStep(mf) {
  const run = mf.runDetail?.run;
  if (mf.tab !== 'insights' || !mf.insights || !run) return null;
  const item = mf.insights.items.find(item => item.profileId === run.profileId);
  return item?.recent.find(step => step.id === run.id) || null;
}

export function insightRunSummary(mf, behaviorLabel) {
  const ref = mf.insights?.reference;
  const step = insightRunStep(mf);
  if (!step) return '';
  if (!step.behavior || !ref) return stepEvidence(step);
  return [
    tr('fingerprints.insights.reference'), ref.name, behaviorLabel(step.behavior),
    Number.isInteger(step.changed) ? tr('fingerprints.run.changedTasks', { changed: step.changed, comparable: ref.comparable }) : '',
    stepEvidence(step)
  ].filter(Boolean).join(' · ');
}

export function insightSignals(item) {
  const labels = [];
  if (item.alternating) labels.push(tr('fingerprints.insights.alternating'));
  if (item.mixedLabels) labels.push(tr('fingerprints.insights.mixed', { count: item.mixedLabels }));
  if (item.unexpectedLabels) labels.push(tr('fingerprints.insights.unexpected', { count: item.unexpectedLabels }));
  return labels;
}

export function referenceReview(reference) {
  const key = {
    consistent: 'reviewMatch', not_checked: 'reviewNone', inconclusive: 'reviewUnknown',
    drift_candidate: 'reviewDrift', label_mismatch: 'reviewLabel'
  }[reference?.review];
  return key ? tr('fingerprints.insights.' + key) : '';
}

const EXCLUSIONS = ['failed', 'unavailable', 'unscorable', 'unstable'];

function differences(tasks) {
  return tasks?.length ? tr('fingerprints.insights.differences', { tasks: tasks.join(', ') }) : '';
}

export function stepEvidence(step) {
  if (EXCLUSIONS.includes(step.exclusion)) return tr('fingerprints.insights.' + step.exclusion);
  return differences(step.changedTasks);
}

export function insightEvidence(item) {
  const notes = [];
  const pair = item.patternEvidence;
  if (pair) {
    notes.push([tr('fingerprints.insights.pair', { first: pair.first, second: pair.second }),
      differences(pair.differentTasks)].join(' '));
  } else if (item.recipe === 'comparison_v1' && item.alternating === null && item.runs) {
    notes.push(tr('fingerprints.insights.tooFew'));
  }
  const excluded = EXCLUSIONS.filter(key => item.excluded?.[key] > 0)
    .map(key => tr('fingerprints.insights.' + key) + ' × ' + item.excluded[key]);
  if (excluded.length) notes.push([tr('fingerprints.insights.excluded'), ...excluded].join(' · '));
  const tasks = (item.taskAgreement || []).filter(task => task.comparable > 0).map(row => ({
    title: tr('fingerprints.insights.task', { task: row.task }),
    value: row.matching + '/' + row.comparable,
    matching: row.matching, total: row.comparable
  }));
  return { notes, tasks };
}
