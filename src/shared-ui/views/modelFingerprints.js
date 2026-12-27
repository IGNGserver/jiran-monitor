// Model Fingerprint workspace (Web + Desktop).
//
// Pure renderer over `appState().modelFingerprints`; all mutations, polling and
// secret handling live in core/modelFingerprintActions.js. The API key is never
// part of this markup, drafts or render snapshots.

import { presentation } from '../core/presentation.js';
import {
  tr,
  escapeHtml as esc,
  appState,
  viewHelper,
  settingsOptionList
} from '../core/viewContext.js';
import {
  canUseFingerprints,
  membershipSelected,
  normalizeFingerprintOptions,
  operationPreview,
  fingerprintRunPlan,
  schedulePlanPreview,
  profileScheduleState,
  profileReportedLabels,
  profileObservedSummary,
  fingerprintErrorKey,
  validationErrorKey,
  runIsActive
} from '../core/modelFingerprintActions.js';

import {
  referenceOptions, referenceReview, insightMetrics, insightSignals, insightEvidence, insightRunStep, insightRunSummary, stepEvidence
} from '../core/fingerprintInsights.js';

const IDENTITY_KEYS = {
  expected: 'fingerprints.identity.expected',
  accepted_alias: 'fingerprints.identity.acceptedAlias',
  unexpected: 'fingerprints.identity.unexpected',
  mixed: 'fingerprints.identity.mixed',
  unknown: 'fingerprints.unknown'
};
const BEHAVIOR_KEYS = {
  not_requested: 'fingerprints.behavior.notRequested',
  no_reference: 'fingerprints.behavior.noReference',
  inconclusive: 'fingerprints.behavior.inconclusive',
  consistent: 'fingerprints.behavior.consistent',
  drift_candidate: 'fingerprints.behavior.driftCandidate'
};
const STATE_KEYS = {
  queued: 'fingerprints.state.queued',
  running: 'fingerprints.state.running',
  completed: 'fingerprints.state.completed',
  failed: 'fingerprints.state.failed',
  cancelled: 'fingerprints.state.cancelled',
  interrupted: 'fingerprints.state.interrupted'
};
const OUTCOME_KEYS = {
  ok: 'fingerprints.outcome.ok',
  partial: 'fingerprints.outcome.partial',
  provider_error: 'fingerprints.outcome.providerError',
  transport_error: 'fingerprints.outcome.transportError',
  invalid_response: 'fingerprints.outcome.invalidResponse',
  insufficient_output: 'fingerprints.outcome.insufficientOutput',
  blocked: 'fingerprints.outcome.blocked',
  cancelled: 'fingerprints.outcome.cancelled',
  unknown_dispatch: 'fingerprints.outcome.unknownDispatch'
};
const PROTOCOL_KEYS = {
  openai_chat: 'fingerprints.protocol.openaiChat',
  openai_responses: 'fingerprints.protocol.openaiResponses',
  anthropic_messages: 'fingerprints.protocol.anthropicMessages'
};
const PROTOCOL_SHORT_KEYS = {
  openai_chat: 'fingerprints.protocol.openaiChatShort',
  openai_responses: 'fingerprints.protocol.openaiResponsesShort',
  anthropic_messages: 'fingerprints.protocol.anthropicMessagesShort'
};
const RECIPE_KEYS = {
  identity_v1: 'fingerprints.recipe.identity',
  comparison_v1: 'fingerprints.recipe.comparison'
};
const PRESET_KEYS = {
  standard: 'fingerprints.preset.standard',
  reasoning: 'fingerprints.preset.reasoning',
  legacy: 'fingerprints.preset.legacy'
};
const SUGGESTED_KEYS = {
  review_alias: 'fingerprints.suggested.reviewAlias',
  replace_credential: 'fingerprints.suggested.replaceCredential',
  change_preset: 'fingerprints.suggested.changePreset',
  compare_with_reference: 'fingerprints.suggested.compareWithReference',
  check_destination: 'fingerprints.suggested.checkDestination',
  review_hold: 'fingerprints.suggested.reviewHold',
  retry_later: 'fingerprints.suggested.retryLater',
  none: 'fingerprints.suggested.none'
};
const BLOCKER_KEYS = {
  missing_credential: 'fingerprints.blocker.missingCredential',
  manual_check_required: 'fingerprints.blocker.manualCheckRequired',
  dispatch_disabled: 'fingerprints.blocker.dispatchDisabled',
  hold: 'fingerprints.blocker.hold'
};
const EXECUTION_KEYS = {
  paused: 'fingerprints.execution.paused',
  blocked: 'fingerprints.execution.blocked',
  worker_unavailable: 'fingerprints.execution.workerUnavailable',
  keyring_unavailable: 'fingerprints.execution.keyringUnavailable',
  dispatch_disabled: 'fingerprints.execution.dispatchDisabled'
};
const FAMILY_KEYS = {
  identity: 'fingerprints.family.identity',
  behavior: 'fingerprints.family.behavior',
  availability: 'fingerprints.family.availability',
  coverage: 'fingerprints.family.coverage',
  schedule: 'fingerprints.family.schedule',
  configuration: 'fingerprints.family.configuration',
  destination: 'fingerprints.family.destination',
  credential: 'fingerprints.family.credential'
};

function label(key, fallback = '') {
  const value = tr(key);
  return value === key ? (fallback || key) : value;
}

function mapped(map, value, fallbackKey = 'fingerprints.unknown') {
  const key = map[String(value || '')];
  if (key) return label(key, String(value || ''));
  return value ? String(value) : label(fallbackKey);
}

function escapeAttr(value) {
  return esc(String(value ?? ''));
}

function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(appState().locale || undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function formatUtc(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat(appState().locale || undefined, {
      timeZone: 'UTC',
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(date) + ' UTC';
  } catch {
    return date.toISOString();
  }
}

function formatDateTimeLocalUtc(value) {
  return `<span class="fp-time">${esc(formatTime(value))}</span> · <span class="fp-time-utc">${esc(formatUtc(value))}</span>`;
}

function errorText(code, retryAfterSeconds = 0) {
  if (!code) return '';
  const key = fingerprintErrorKey(code);
  let text = label(key, label('fingerprints.error.generic'));
  if (retryAfterSeconds > 0) text += ' ' + tr('fingerprints.retryAfter', { seconds: retryAfterSeconds });
  return text;
}

function validationText(code) {
  return label(validationErrorKey(code), label('fingerprints.validation.generic'));
}

function hostOf(baseUrl) {
  try { return new URL(String(baseUrl || '')).host; } catch { return String(baseUrl || ''); }
}

function errorBanner(info, retryAction) {
  if (!info) return '';
  return `<p class="form-error fp-error" role="alert">${esc(errorText(info.code, info.retryAfterSeconds))}${retryAction ? ` <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="${escapeAttr(retryAction)}">${esc(tr('actions.retry'))}</fluent-button>` : ''}</p>`;
}

function fieldError(form, field) {
  const code = form?.errors?.[field];
  return code ? `<span class="fp-field-error" role="alert">${esc(validationText(code))}</span>` : '';
}

function scheduleStateLabel(profile) {
  const state = profileScheduleState(profile);
  if (state.key === 'blocked') return { key: 'blocked', text: label('fingerprints.schedule.state.blocked') };
  if (state.key === 'paused') return { key: 'paused', text: label('fingerprints.schedule.state.paused') };
  if (state.key === 'enabled') return { key: 'enabled', text: label('fingerprints.schedule.state.enabled') };
  return { key: 'off', text: label('fingerprints.schedule.state.off') };
}

function blockerRepairText(reason) {
  if (!reason) return '';
  const key = BLOCKER_KEYS[reason] || 'fingerprints.blocker.generic';
  return label(key, String(reason));
}

function executionBlockedText(options) {
  const execution = options?.execution || {};
  if (execution.dispatchEnabled === false) return label(EXECUTION_KEYS.dispatch_disabled);
  if (execution.state && execution.state !== 'ready') {
    const key = EXECUTION_KEYS[execution.state] || 'fingerprints.execution.blocked';
    return label(key, execution.blockedReason || execution.state);
  }
  if (execution.workerReady === false) return label(EXECUTION_KEYS.worker_unavailable);
  if (execution.keyringReady === false) return label(EXECUTION_KEYS.keyring_unavailable);
  return '';
}

function statusChip(kind, text) {
  const cls = kind === 'high' || kind === 'unexpected' || kind === 'drift_candidate'
    ? 'fp-chip fp-chip-bad'
    : kind === 'warning' || kind === 'mixed' || kind === 'partial' || kind === 'blocked'
      ? 'fp-chip fp-chip-warn'
      : kind === 'expected' || kind === 'consistent' || kind === 'ok' || kind === 'completed'
        ? 'fp-chip fp-chip-good'
        : 'fp-chip';
  return `<span class="${cls}">${esc(text)}</span>`;
}

function identityChip(identity) {
  if (!identity) return statusChip('unknown', label('fingerprints.unknown'));
  return statusChip(identity, mapped(IDENTITY_KEYS, identity));
}

function behaviorChip(behavior) {
  if (!behavior) return statusChip('unknown', label('fingerprints.unknown'));
  return statusChip(behavior, mapped(BEHAVIOR_KEYS, behavior));
}

function outcomeText(outcome) {
  if (!outcome) return label('fingerprints.unknown');
  return mapped(OUTCOME_KEYS, outcome);
}

function stateText(state) {
  return mapped(STATE_KEYS, state);
}

function protocolLabel(protocol) {
  return mapped(PROTOCOL_KEYS, protocol, protocol || 'fingerprints.unknown');
}

function protocolShortLabel(protocol) {
  return mapped(PROTOCOL_SHORT_KEYS, protocol, protocolLabel(protocol));
}

function recipeText(recipe) {
  const id = recipe?.id || 'identity_v1';
  const preset = recipe?.preset || 'standard';
  return `${mapped(RECIPE_KEYS, id)} · ${mapped(PRESET_KEYS, preset) } · ${Number(recipe?.outputCap) || 128}`;
}

function intervalLabel(minutes) {
  const value = Number(minutes);
  if (value === 10080) return tr('fingerprints.schedule.week');
  if (value % 1440 === 0) return tr('fingerprints.schedule.days', { count: value / 1440 });
  return tr('fingerprints.schedule.hours', { count: value / 60 });
}

function renderHeader(mf) {
  const status = mf.status || {};
  const open = Number(status.unacknowledgedCount || 0);
  const options = normalizeFingerprintOptions(mf.options);
  const blocked = executionBlockedText(options);
  const updated = mf.lastUpdatedAt ? formatTime(new Date(mf.lastUpdatedAt).toISOString()) : '';
  const stale = Object.values(mf.errors || {}).some(Boolean);
  const alertBadge = open > 0
    ? statusChip(status.highestSeverity === 'high' ? 'high' : 'warning', tr('fingerprints.needsAttentionCount', { count: open }))
    : '';
  return `<div class="fp-header">
    <div class="fp-header-main">
      <div class="fp-tabs" role="tablist" aria-label="${escapeAttr(tr('management.section.modelFingerprints'))}">
        ${['profiles', ...(options.insightsVersion ? ['insights'] : []), 'history', 'alerts'].map(tab => {
    const key = 'fingerprints.tab.' + tab;
    const active = mf.tab === tab;
    const suffix = tab === 'alerts' && open > 0 ? ` (${open})` : '';
    return `<button type="button" role="tab" class="fp-tab${active ? ' active' : ''}" aria-selected="${active ? 'true' : 'false'}" data-fp-tab="${tab}" data-fp-action="tab">${esc(tr(key))}${esc(suffix)}</button>`;
  }).join('')}
      </div>
      <div class="fp-header-meta">
        ${alertBadge}
        ${blocked ? statusChip('blocked', blocked) : ''}
        ${stale ? `<span class="fp-stale" role="status">${esc(tr('fingerprints.stale'))}</span>` : ''}
        ${updated ? `<span class="row-sub">${esc(tr('fingerprints.updatedAt', { time: updated }))}</span>` : ''}
      </div>
    </div>
    <div class="fp-header-actions">
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="refresh-fingerprints">${esc(tr('fingerprints.refresh'))}</fluent-button>
      ${mf.tab === 'profiles' ? `<fluent-button appearance="primary" type="button" class="primary-btn" data-fp-action="new-profile">${esc(tr('fingerprints.newProfile'))}</fluent-button>` : ''}
    </div>
  </div>`;
}

function renderAmbiguousNotice(mf) {
  if (!mf.ambiguousRun) return '';
  return `<div class="notice fp-ambiguous" role="status">
    <span>${esc(tr('fingerprints.run.ambiguous'))}</span>
    <fluent-button appearance="secondary" type="button" data-fp-action="reconcile-run">${esc(tr('fingerprints.run.reconcile'))}</fluent-button>
  </div>`;
}

function renderProfilesPanel(mf, options) {
  const profiles = Array.isArray(mf.profiles) ? mf.profiles : [];
  const loading = mf.loading.profiles;
  const error = mf.errors.profiles;
  const blockedReason = executionBlockedText(options);
  let body;
  if (loading && !profiles.length) {
    body = `<p class="muted">${esc(tr('loading'))}</p>`;
  } else if (error && !profiles.length) {
    body = errorBanner(error, 'retry-profiles');
  } else if (!profiles.length) {
    const protocols = options.protocols.map((protocol) => protocolLabel(protocol)).join(' · ');
    body = `<div class="fp-empty panel">
      <p>${esc(tr('fingerprints.empty.title'))}</p>
      <p class="row-sub">${esc(tr('fingerprints.empty.protocols', { protocols }))}</p>
      <p class="row-sub">${esc(tr('fingerprints.empty.keyHint'))}</p>
      <p class="row-sub">${esc(tr('fingerprints.form.noRequestsOnSave'))}</p>
      ${blockedReason ? `<p class="form-error" role="status">${esc(tr('fingerprints.empty.gate', { reason: blockedReason }))}</p>` : ''}
      <fluent-button appearance="primary" type="button" class="primary-btn" data-fp-action="new-profile">${esc(tr('fingerprints.newProfile'))}</fluent-button>
    </div>`;
  } else {
    body = `<div class="fp-profile-list">${profiles.map((profile) => renderProfileCard(profile, mf, options)).join('')}</div>`;
  }
  const banner = error && profiles.length ? errorBanner(error, 'retry-profiles') : '';
  return `${banner}${body}`;
}

function renderProfileCard(profile, mf, options) {
  const schedule = profileScheduleState(profile);
  const scheduleLabel = scheduleStateLabel(profile);
  const reported = profileReportedLabels(profile);
  const last = profile.last || null;
  const activeRunId = profile.activeRunId || '';
  const blockedReason = executionBlockedText(options);
  const plan = fingerprintRunPlan(profile, options);
  const canRun = !activeRunId && !blockedReason && profile.credentialConfigured !== false;
  const recipeId = profile.recipe?.id || 'identity_v1';
  const referenceId = profile.referenceId || '';
  const openIncidents = (mf.alerts || []).filter((alert) => alert.profileId === profile.id && alert.state !== 'resolved').length;
  const lastRunText = last
    ? `${formatTime(last.at)} · ${outcomeText(last.outcome)}`
    : label('fingerprints.neverChecked');
  const reportedText = reported.length ? reported.join(', ') : label('fingerprints.unknown');
  const nextDue = schedule.key === 'enabled' && schedule.nextAt
    ? `${label('fingerprints.schedule.nextDue')} ${formatTime(schedule.nextAt)}`
    : '';
  const scheduleDetail = schedule.key === 'enabled'
    ? [intervalLabel(profile.schedule?.intervalMinutes || 1440), nextDue].filter(Boolean).join(' · ')
    : schedule.key === 'off'
      ? label('fingerprints.schedule.offHint')
      : schedule.key === 'paused'
        ? label('fingerprints.schedule.pausedHint')
        : blockerRepairText(profile.scheduleBlockedReason);
  const runLabel = activeRunId ? label('fingerprints.joinActiveRun') : label('fingerprints.runNow');
  const scheduleAction = profile.schedule?.enabled
    ? `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="pause-schedule" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.pauseSchedule'))}</fluent-button>`
    : '';
  const referenceLine = recipeId === 'comparison_v1'
    ? `<div class="fp-reference-line">
        <span class="row-sub">${esc(referenceId ? tr('fingerprints.reference.pinned') : tr('fingerprints.reference.none'))}</span>
        ${referenceId
    ? `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="retire-reference" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.reference.retire'))}</fluent-button>`
    : `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="open-reference" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.reference.pin'))}</fluent-button>`}
      </div>`
    : '';
  const blockedBanner = profile.scheduleBlockedReason
    ? `<p class="fp-blocked">${esc(tr('fingerprints.schedule.blocked', { reason: blockerRepairText(profile.scheduleBlockedReason) }))}</p>`
    : '';
  return `<article class="panel fp-profile" data-fp-profile="${escapeAttr(profile.id)}">
    <div class="fp-profile-head">
      <div class="fp-profile-title">
        <h3>${esc(profile.name || '')}</h3>
        <span class="row-sub">${esc(hostOf(profile.baseUrl))} · ${esc(protocolShortLabel(profile.protocol))} · ${esc(recipeText(profile.recipe))}</span>
      </div>
      <div class="fp-profile-actions">
        ${activeRunId
    ? `<fluent-button appearance="secondary" type="button" data-fp-action="open-run" data-run-id="${escapeAttr(activeRunId)}">${esc(tr('fingerprints.joinActiveRun'))}</fluent-button>`
    : `<fluent-button appearance="primary" type="button" class="primary-btn" data-fp-action="run-now" data-profile-id="${escapeAttr(profile.id)}"${canRun ? '' : ' disabled'}>${esc(runLabel)}</fluent-button>`}
        <fluent-button appearance="secondary" type="button" data-fp-action="edit-profile" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.edit'))}</fluent-button>
        ${scheduleAction}
      </div>
    </div>
    <dl class="fp-facts">
      <div><dt>${esc(tr('fingerprints.requested'))}</dt><dd>${esc(profile.requestedModel || '—')}</dd></div>
      <div><dt>${esc(tr('fingerprints.expected'))}</dt><dd>${esc(profile.expectedModel || '—')}</dd></div>
      <div><dt>${esc(tr('fingerprints.reported'))}</dt><dd>${esc(reportedText)}</dd></div>
      <div><dt>${esc(tr('fingerprints.nameAxis'))}</dt><dd>${identityChip(last?.identity || null)}</dd></div>
      <div><dt>${esc(tr('fingerprints.behaviorAxis'))}</dt><dd>${behaviorChip(last?.behavior || null)}</dd></div>
      <div><dt>${esc(tr('fingerprints.lastCheck'))}</dt><dd>${esc(lastRunText)}</dd></div>
      <div><dt>${esc(tr('fingerprints.schedule'))}</dt><dd>${statusChip(schedule.key === 'blocked' ? 'blocked' : schedule.key === 'paused' ? 'paused' : schedule.key, scheduleLabel.text)} ${esc(scheduleDetail)}</dd></div>
      <div><dt>${esc(tr('fingerprints.credential'))}</dt><dd>${esc(profile.credentialConfigured ? tr('fingerprints.credential.configured') : tr('fingerprints.credential.notConfigured'))}</dd></div>
    </dl>
    ${blockedBanner}
    <div class="fp-profile-foot">
      ${openIncidents > 0 ? statusChip('warning', tr('fingerprints.openIncidents', { count: openIncidents })) : ''}
      ${activeRunId ? statusChip('running', tr('fingerprints.run.active')) : ''}
      ${referenceLine}
      <span class="fp-plan-hint row-sub">${esc(tr('fingerprints.plan.short', { requests: plan.requests, units: plan.outputUnits }))}</span>
      <div class="fp-profile-links">
        <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="view-history" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.viewHistory'))}</fluent-button>
        <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="open-schedule" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.schedule.review'))}</fluent-button>
        ${profile.credentialConfigured ? `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="clear-credential" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.clearCredential'))}</fluent-button>` : ''}
        <fluent-button appearance="transparent" type="button" class="ghost-btn fp-danger" data-fp-action="delete-profile" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.delete'))}</fluent-button>
      </div>
    </div>
  </article>`;
}

function renderComparisonEvidence(item) {
  const { notes, tasks } = insightEvidence(item);
  if (!notes.length && !tasks.length) return '';
  return `<details class="fp-comparison-evidence" data-row-key="fp-evidence-${escapeAttr(item.profileId)}">
    <summary>${esc(tr('fingerprints.insights.evidence'))}</summary>
    ${notes.map(note => `<p>${esc(note)}</p>`).join('')}
    ${tasks.length ? `<p class="fp-sub">${esc(tr('fingerprints.insights.byTask'))}</p>
      <dl class="fp-task-list">${tasks.map(task => `<div>
        <dt>${esc(task.title)}</dt>
        <dd>${esc(task.value)}<meter aria-hidden="true" min="0" max="${escapeAttr(task.total)}" value="${escapeAttr(task.matching)}"></meter></dd>
      </div>`).join('')}</dl>` : ''}
  </details>`;
}

function renderComparisonCard(item, reference) {
  const signals = insightSignals(item);
  const metrics = insightMetrics(item).map(([title, value, detail]) =>
    `<div><dt>${esc(title)}</dt><dd>${esc(value)}</dd><dd class="fp-sub">${esc(detail)}</dd></div>`).join('');
  const steps = item.recent.map(step => {
    const state = !step.ok ? 'failed' : step.behavior || 'completed';
    const message = !step.ok || !step.behavior ? stateText(state) : mapped(BEHAVIOR_KEYS, state);
    const score = Number.isInteger(step.changed) && reference
      ? ' · ' + tr('fingerprints.run.changedTasks', { changed: step.changed, comparable: reference.comparable }) : '';
    const evidence = stepEvidence(step);
    const info = [formatTime(step.at), message + score, evidence !== message ? evidence : ''].filter(Boolean).join(' · ');
    const symbol = ({ failed: '×', drift_candidate: '!', consistent: '✓', inconclusive: '?' })[state] || '·';
    return `<button type="button" class="fp-step" data-result="${escapeAttr(state)}" data-fp-action="open-run"
      data-run-id="${escapeAttr(step.id)}" title="${escapeAttr(info)}" aria-label="${escapeAttr(info)}">${symbol}</button>`;
  }).join('');
  const flags = signals.map(signal => statusChip('warning', signal));
  if (item.profileId === reference?.profileId) flags.unshift(statusChip('', tr('fingerprints.insights.reference')));
  if (item.comparison === 'incompatible') flags.push(statusChip('', tr('fingerprints.insights.incompatible')));
  const last = item.recent.at(-1);
  const stable = item.recipe !== 'identity_v1' && item.runs
    ? tr('fingerprints.insights.stable', { count: item.stableRuns }) : '';
  return `<article class="fp-channel">
    <header class="fp-profile-head">
      <div class="fp-profile-title">
        <div class="fp-channel-title"><h3>${esc(item.name)}</h3>${flags.join('')}</div>
        <span class="fp-sub">${esc([item.expectedModel, protocolShortLabel(item.protocol), recipeText({ id: item.recipe, preset: item.preset, outputCap: item.outputCap })].join(' · '))}</span>
      </div>
      <fluent-button appearance="transparent" type="button" data-fp-action="view-history" data-profile-id="${escapeAttr(item.profileId)}">${esc(tr('fingerprints.viewHistory'))}</fluent-button>
    </header>
    ${last ? `<dl class="fp-channel-metrics">${metrics}</dl>
    <div class="fp-channel-trend">
      <span class="fp-sub">${esc(tr('fingerprints.insights.recent'))}</span>
      <div class="fp-steps" role="group" aria-label="${escapeAttr(item.name)}">${steps}</div>
      <span class="fp-sub">${esc([stable, formatTime(last.at)].filter(Boolean).join(' · '))}</span>
    </div>
    ${renderComparisonEvidence(item)}` : `<span class="fp-sub">${esc(tr('fingerprints.insights.noRuns'))}</span>`}
  </article>`;
}

function renderInsightsPanel(mf) {
  if (mf.runDetailId) return renderRunDetail(mf);
  const report = mf.insights;
  const ref = report?.reference;
  const choices = referenceOptions(mf.profiles);
  const value = mf.insightReferenceId || '__all__';
  const selected = choices.length > 1 ? `<label class="field fp-reference-select">
    <span>${esc(tr('fingerprints.insights.reference'))}</span>
    <fluent-dropdown data-fp-insight-reference value="${escapeAttr(value)}">${settingsOptionList(choices, value)}</fluent-dropdown>
  </label>` : '';
  const description = ref ? [ref.host, ref.expectedModel, formatTime(ref.createdAt), tr('fingerprints.insights.baseline', {
    count: ref.comparable, input: ref.inputTotal ?? '—'
  })].join(' · ') : tr(choices.length > 1 ? 'fingerprints.insights.choose' : 'fingerprints.insights.setup');
  const review = referenceReview(ref);
  const reviewText = [ref?.reviewAt ? formatTime(ref.reviewAt) : '', review].filter(Boolean).join(' · ');
  const rows = report?.items || [];
  const order = item => item.profileId === ref?.profileId ? 0 : item.comparison === 'incompatible' ? 2 : 1;
  return `<section class="fp-insights" aria-busy="${Boolean(mf.loading.insights)}">
    <div class="fp-insights-heading">
      <div><h3>${esc(tr('fingerprints.insights.title', { days: report?.days || 14 }))}</h3>
        <p class="fp-sub">${esc(tr('fingerprints.insights.readOnly'))}</p></div>
      ${selected}
    </div>
    <div class="fp-baseline">${esc(description)}
      ${review ? `<div class="fp-review" data-review="${escapeAttr(ref.review)}">${esc(reviewText)}</div>` : ''}
    </div>
    ${errorBanner(mf.errors.insights, 'refresh-fingerprints')}
    ${mf.loading.insights && !report ? `<p class="fp-sub" role="status">${esc(tr('loading'))}</p>` : ''}
    ${report && !rows.length ? `<p class="fp-sub">${esc(tr('fingerprints.empty.title'))}</p>` : ''}
    ${rows.slice().sort((a, b) => order(a) - order(b)).map(item => renderComparisonCard(item, ref)).join('')}
    <div class="fp-insights-footer">
      <p class="fp-sub">${esc(tr('fingerprints.insights.caution'))}</p>
      <details data-fp-method data-row-key="fp-method"><summary>${esc(tr('fingerprints.insights.method'))}</summary>
        <p>${esc(tr('fingerprints.insights.criteria'))}</p>
        <p>${esc(tr('fingerprints.insights.pattern'))}</p>
        <p>${esc(tr('fingerprints.insights.tokens'))}</p>
      </details>
    </div>
  </section>`;
}

function filterOptions(allLabelKey, entries, selected) {
  const options = [[`__all__`, label(allLabelKey)]].concat(entries);
  return settingsOptionList(options, selected === '' ? '__all__' : selected);
}

function renderRunFilters(mf) {
  const filters = mf.runFilters;
  const profiles = mf.profiles || [];
  const profileEntries = profiles.map((profile) => [String(profile.id), String(profile.name || profile.id)]);
  const sourceEntries = [['manual', label('fingerprints.source.manual')], ['scheduled', label('fingerprints.source.scheduled')]];
  const stateEntries = Object.keys(STATE_KEYS).map((value) => [value, stateText(value)]);
  const identityEntries = Object.keys(IDENTITY_KEYS).filter((key) => key !== 'unknown').map((value) => [value, mapped(IDENTITY_KEYS, value)]);
  const behaviorEntries = Object.keys(BEHAVIOR_KEYS).map((value) => [value, mapped(BEHAVIOR_KEYS, value)]);
  const dropdown = (key, labelKey, entries) => `<label class="field fp-filter">
    <span>${esc(tr(labelKey))}</span>
    <fluent-dropdown data-fp-run-filter="${key}" value="${escapeAttr(filters[key] || '__all__')}">
      ${filterOptions('filters.all', entries, filters[key] || '')}
    </fluent-dropdown>
  </label>`;
  return `<div class="fp-filters">
    ${dropdown('profileId', 'fingerprints.filter.profile', profileEntries)}
    ${dropdown('source', 'fingerprints.filter.source', sourceEntries)}
    ${dropdown('state', 'fingerprints.filter.state', stateEntries)}
    ${dropdown('identity', 'fingerprints.filter.identity', identityEntries)}
    ${dropdown('behavior', 'fingerprints.filter.behavior', behaviorEntries)}
  </div>`;
}

function runReportedText(run) {
  const observed = profileObservedSummary(run?.observed);
  if (observed) return observed;
  return label('fingerprints.unknown');
}

function renderHistoryPanel(mf) {
  if (mf.runDetailId) return renderRunDetail(mf);
  const runs = Array.isArray(mf.runs) ? mf.runs : [];
  const error = mf.errors.runs;
  let list;
  if (mf.loading.runs && !runs.length) {
    list = `<p class="muted">${esc(tr('loading'))}</p>`;
  } else if (error && !runs.length) {
    list = errorBanner(error, 'retry-runs');
  } else if (!runs.length) {
    list = `<p class="muted fp-empty-row">${esc(tr('fingerprints.history.empty'))}</p>`;
  } else {
    list = `<div class="fp-table-wrap"><table class="fp-table">
      <thead><tr>
        <th>${esc(tr('fingerprints.history.time'))}</th>
        <th>${esc(tr('fingerprints.history.profile'))}</th>
        <th>${esc(tr('fingerprints.history.source'))}</th>
        <th>${esc(tr('fingerprints.history.calls'))}</th>
        <th>${esc(tr('fingerprints.history.invocation'))}</th>
        <th>${esc(tr('fingerprints.reported'))}</th>
        <th>${esc(tr('fingerprints.history.name'))}</th>
        <th>${esc(tr('fingerprints.history.behavior'))}</th>
        <th>${esc(tr('fingerprints.history.detail'))}</th>
      </tr></thead>
      <tbody>${runs.map((run) => {
    const profile = (mf.profiles || []).find((entry) => entry.id === run.profileId);
    return `<tr data-fp-run-row="${escapeAttr(run.id)}">
          <td>${esc(formatTime(run.queuedAt || run.startedAt || run.finishedAt))}</td>
          <td>${esc(profile?.name || run.profileId || '—')}</td>
          <td>${esc(run.source === 'scheduled' ? label('fingerprints.source.scheduled') : label('fingerprints.source.manual'))}</td>
          <td>${esc(`${Number(run.valid) || 0}/${Number(run.planned) || 0}`)}</td>
          <td>${esc(stateText(run.state))} · ${esc(outcomeText(run.outcome))}</td>
          <td>${esc(runReportedText(run))}</td>
          <td>${identityChip(run.identity || null)}</td>
          <td>${behaviorChip(run.behavior || null)}</td>
          <td><fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="open-run" data-run-id="${escapeAttr(run.id)}">${esc(tr('fingerprints.history.open'))}</fluent-button></td>
        </tr>`;
  }).join('')}</tbody>
    </table></div>
    ${error ? errorBanner(error, 'retry-runs') : ''}
    ${mf.runsNextCursor ? `<div class="fp-load-more"><fluent-button appearance="secondary" type="button" data-fp-action="load-more-runs"${mf.loading.runs ? ' disabled' : ''}>${esc(mf.loading.runs ? tr('loading') : tr('fingerprints.loadMore'))}</fluent-button></div>` : ''}`;
  }
  return `${renderRunFilters(mf)}${list}`;
}

function renderRunDetail(mf) {
  const detail = mf.runDetail;
  const run = detail?.run || null;
  const error = mf.errors.runDetail;
  const back = `<div class="fp-detail-head">
    <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-run">${esc(tr(mf.tab === 'insights' ? 'fingerprints.insights.back' : 'fingerprints.run.back'))}</fluent-button>
  </div>`;
  if (!run) {
    if (error) return `${back}${errorBanner(error, 'retry-detail')}`;
    return `${back}<p class="muted">${esc(tr('loading'))}</p>`;
  }
  const profile = (mf.profiles || []).find((entry) => entry.id === run.profileId);
  const active = runIsActive(run.state);
  const summary = insightRunSummary(mf, behavior => mapped(BEHAVIOR_KEYS, behavior));
  const routeUrl = viewHelper('routeUrl');
  const permalink = appState().presentation?.fingerprintsInUsage
    ? routeUrl('usage', { tab: 'fingerprints', run: run.id })
    : routeUrl('settings', { section: 'model-fingerprints', run: run.id });
  const duration = (() => {
    if (!run.startedAt) return '—';
    const start = Date.parse(run.startedAt);
    const end = run.finishedAt ? Date.parse(run.finishedAt) : Date.parse(detail.asOf || new Date().toISOString());
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '—';
    const ms = end - start;
    return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
  })();
  const usage = run.usage || {};
  const cost = run.costBounds || {};
  const observed = profileObservedSummary(run.observed);
  const referenceId = run.referenceId || null;
  const samples = Array.isArray(detail.samples) ? detail.samples : [];
  const reasonCodes = Array.isArray(run.reasonCodes) ? run.reasonCodes : [];
  const snapshot = {
    protocol: run.protocol || profile?.protocol || '',
    requestedModel: run.requestedModel || '',
    expectedModel: run.expectedModel || '',
    acceptedAliases: Array.isArray(run.acceptedAliases) ? run.acceptedAliases : [],
    recipe: run.recipe || null,
    configRevision: run.configRevision,
    evidenceRevision: run.evidenceRevision,
    bindingRevision: run.bindingRevision,
    planVersion: run.planVersion,
    host: run.host || ''
  };
  const progress = active
    ? `<div class="fp-run-progress" role="status">
        <span>${esc(tr('fingerprints.run.progress', { sent: Number(run.sent) || 0, planned: Number(run.planned) || 0, valid: Number(run.valid) || 0 }))}</span>
        <fluent-button appearance="secondary" type="button" data-fp-action="cancel-run" data-run-id="${escapeAttr(run.id)}">${esc(tr('fingerprints.run.cancel'))}</fluent-button>
      </div>`
    : '';
  const changedTasks = new Set(insightRunStep(mf)?.changedTasks || []);
  const sampleRows = samples.map(sample => {
    const ordinal = Number.isInteger(sample.ordinal) ? sample.ordinal + 1 : null;
    const task = /^task_[0-5]$/.test(sample.taskId) ? Number(sample.taskId.slice(5)) + 1 : null;
    const taskLabel = task
      ? tr(ordinal > 6 ? 'fingerprints.insights.repeat' : 'fingerprints.insights.task', { task })
      : sample.taskId || '—';
    const changed = changedTasks.has(ordinal);
    return `<tr${changed ? ' class="fp-sample-changed"' : ''}>
    <td>${esc(String(ordinal ?? '—'))}</td>
    <td title="${escapeAttr(sample.taskId || '')}">${esc(taskLabel)}${changed ? ' · ' + esc(tr('fingerprints.insights.different')) : ''}</td>
    <td>${esc(stateText(sample.state))}</td>
    <td>${esc(String(sample.model ?? '—'))}</td>
    <td>${esc(String(sample.choice ?? '—'))}</td>
    <td>${esc(String(sample.finishReason ?? '—'))}</td>
    <td>${esc(outcomeText(sample.outcome))}</td>
    <td>${esc(String(sample.errorCode ?? '—'))}</td>
    <td>${esc(`${sample.inputUnits ?? '—'} / ${sample.outputUnits ?? '—'} / ${sample.reasoningUnits ?? '—'}`)}</td>
    <td>${esc(`${sample.elapsedMs ?? '—'} ms`)}</td>
    <td>${esc(formatTime(sample.sentAt))}</td>
  </tr>`;
  }).join('');
  return `<div class="fp-run-detail" data-fp-run-detail="${escapeAttr(run.id)}">
    ${back}
    <div class="fp-detail-title">
      <h3>${esc(tr('fingerprints.run.detailTitle'))}</h3>
      ${statusChip(run.state, stateText(run.state))}
      <a class="fp-permalink" data-fp-permalink href="${escapeAttr(permalink)}">${esc(tr('fingerprints.run.permalink'))}</a>
    </div>
    <p class="row-sub">${esc(profile?.name || run.profileId || '')} · ${esc(tr('fingerprints.source.' + (run.source === 'scheduled' ? 'scheduled' : 'manual')))} · ${esc(formatTime(run.queuedAt))}${run.finishedAt ? ' → ' + esc(formatTime(run.finishedAt)) : ''}</p>
    ${summary ? `<p class="fp-baseline">${esc(summary)}</p>` : ''}
    ${progress}
    ${detail.samplesExpired ? `<p class="fp-warning" role="status">${esc(tr('fingerprints.run.samplesExpired'))}</p>` : ''}
    <div class="fp-detail-grid">
      <section class="fp-detail-block">
        <h4>${esc(tr(summary ? 'fingerprints.insights.original' : 'fingerprints.run.evidence'))}</h4>
        <dl class="fp-facts">
          <div><dt>${esc(tr('fingerprints.run.invocation'))}</dt><dd>${esc(outcomeText(run.outcome))} · ${esc(tr('fingerprints.run.coverage', { sent: Number(run.sent) || 0, planned: Number(run.planned) || 0, valid: Number(run.valid) || 0 }))}</dd></div>
          <div><dt>${esc(tr('fingerprints.expected'))}</dt><dd>${esc(snapshot.expectedModel || '—')}</dd></div>
          <div><dt>${esc(tr('fingerprints.requested'))}</dt><dd>${esc(snapshot.requestedModel || '—')}</dd></div>
          <div><dt>${esc(tr('fingerprints.reported'))}</dt><dd>${esc(observed || label('fingerprints.unknown'))}</dd></div>
          <div><dt>${esc(tr('fingerprints.nameAxis'))}</dt><dd>${identityChip(run.identity || null)}</dd></div>
          <div><dt>${esc(tr('fingerprints.behaviorAxis'))}</dt><dd>${behaviorChip(run.behavior || null)}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.aliases'))}</dt><dd>${esc(snapshot.acceptedAliases.length ? snapshot.acceptedAliases.join(', ') : '—')}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.reasonCodes'))}</dt><dd>${esc(reasonCodes.length ? reasonCodes.join(', ') : '—')}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.reference'))}</dt><dd>${esc(referenceId || label('fingerprints.reference.none'))}${Number.isInteger(run.changed) && run.comparable > 0 ? ' · ' + esc(tr('fingerprints.run.changedTasks', { changed: Number(run.changed), comparable: Number(run.comparable) || 0 })) : ''}</dd></div>
        </dl>
      </section>
      <section class="fp-detail-block">
        <h4>${esc(tr('fingerprints.run.metrics'))}</h4>
        <dl class="fp-facts">
          <div><dt>${esc(tr('fingerprints.run.duration'))}</dt><dd>${esc(duration)}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.usage'))}</dt><dd>${esc(tr('fingerprints.run.usageValues', { input: usage.input ?? '—', output: usage.output ?? '—', reasoning: usage.reasoning ?? '—' }))}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.costBounds'))}</dt><dd>${esc(tr('fingerprints.plan.line', { requests: Number(cost.requests) || Number(run.planned) || 0, units: Number(cost.maxOutputUnits) || 0 }))}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.source'))}</dt><dd>${esc(run.source === 'scheduled' ? label('fingerprints.source.scheduled') : label('fingerprints.source.manual'))}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.host'))}</dt><dd>${esc(snapshot.host || '—')}</dd></div>
        </dl>
      </section>
      <section class="fp-detail-block fp-detail-wide">
        <h4>${esc(tr('fingerprints.run.snapshot'))}</h4>
        <dl class="fp-facts">
          <div><dt>${esc(tr('fingerprints.protocol'))}</dt><dd>${esc(protocolLabel(snapshot.protocol))}</dd></div>
          <div><dt>${esc(tr('fingerprints.recipe'))}</dt><dd>${esc(recipeText(snapshot.recipe))}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.revisions'))}</dt><dd>${esc(tr('fingerprints.run.revisionValues', { config: snapshot.configRevision ?? '—', evidence: snapshot.evidenceRevision ?? '—', binding: snapshot.bindingRevision ?? '—' }))}</dd></div>
          <div><dt>${esc(tr('fingerprints.run.planVersion'))}</dt><dd><code>${esc(String(snapshot.planVersion || '—'))}</code></dd></div>
        </dl>
      </section>
    </div>
    <section class="fp-detail-block">
      <h4>${esc(tr('fingerprints.run.samples'))}</h4>
      ${samples.length
    ? `<div class="fp-table-wrap"><table class="fp-table fp-samples">
          <thead><tr>
            <th>#</th><th>${esc(tr('fingerprints.run.task'))}</th><th>${esc(tr('fingerprints.run.sampleState'))}</th>
            <th>${esc(tr('fingerprints.reported'))}</th><th>${esc(tr('fingerprints.run.choice'))}</th>
            <th>${esc(tr('fingerprints.run.finish'))}</th><th>${esc(tr('fingerprints.run.outcome'))}</th>
            <th>${esc(tr('fingerprints.run.error'))}</th><th>${esc(tr('fingerprints.run.units'))}</th>
            <th>${esc(tr('fingerprints.run.elapsed'))}</th><th>${esc(tr('fingerprints.run.sentAt'))}</th>
          </tr></thead>
          <tbody>${sampleRows}</tbody>
        </table></div>`
    : `<p class="muted">${esc(tr('fingerprints.run.noSamples'))}</p>`}
    </section>
  </div>`;
}

function alertStateLabel(state) {
  if (state === 'open') return label('fingerprints.state.needsAttention');
  if (state === 'acknowledged') return label('fingerprints.state.acknowledged');
  if (state === 'resolved') return label('fingerprints.state.resolved');
  return String(state || '');
}

function renderAlertItem(alert, mf) {
  const profile = (mf.profiles || []).find((entry) => entry.id === alert.profileId);
  const runId = alert.lastRunId || alert.firstRunId || (Array.isArray(alert.runIds) ? alert.runIds[0] : '') || '';
  const severityKind = alert.severity === 'high' ? 'high' : 'warning';
  const summary = alert.summary || {};
  const reasons = Array.isArray(summary.reasonCodes) && summary.reasonCodes.length ? summary.reasonCodes.join(', ') : '';
  return `<article class="panel fp-alert" data-fp-alert="${escapeAttr(alert.id)}">
    <div class="fp-alert-head">
      ${statusChip(severityKind, label(alert.severity === 'high' ? 'fingerprints.severity.high' : 'fingerprints.severity.warning'))}
      <strong>${esc(alert.cause || '')}</strong>
      <span class="row-sub">${esc(profile?.name || alert.profileName || '')}</span>
      ${statusChip(alert.state === 'open' ? 'warning' : 'completed', alertStateLabel(alert.state))}
    </div>
    <div class="fp-alert-meta row-sub">
      <span>${esc(label(FAMILY_KEYS[alert.family] || 'fingerprints.family.other'))}</span>
      <span>${esc(tr('fingerprints.alert.firstSeen', { time: formatTime(alert.firstSeen) }))}</span>
      <span>${esc(tr('fingerprints.alert.lastSeen', { time: formatTime(alert.lastSeen) }))}</span>
      <span>${esc(tr('fingerprints.alert.occurrences', { count: Number(alert.occurrences) || 1 }))}</span>
      ${reasons ? `<span>${esc(reasons)}</span>` : ''}
    </div>
    <p class="fp-alert-action">${esc(tr('fingerprints.alert.suggested'))}: ${esc(label(SUGGESTED_KEYS[alert.suggestedAction] || 'fingerprints.suggested.none', alert.suggestedAction || ''))}</p>
    <div class="fp-alert-actions">
      ${runId ? `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="open-run" data-run-id="${escapeAttr(runId)}">${esc(tr('fingerprints.alert.viewRun'))}</fluent-button>` : ''}
      ${alert.state === 'open' ? `<fluent-button appearance="secondary" type="button" data-fp-action="ack-alert" data-alert-id="${escapeAttr(alert.id)}">${esc(tr('fingerprints.alert.acknowledge'))}</fluent-button>` : ''}
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="open-alert" data-alert-id="${escapeAttr(alert.id)}">${esc(tr('fingerprints.alert.details'))}</fluent-button>
    </div>
  </article>`;
}

function renderAlertDetail(mf) {
  const alert = mf.alertDetail;
  const error = mf.errors.alertDetail;
  const back = `<div class="fp-detail-head"><fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-alert">${esc(tr('fingerprints.alert.back'))}</fluent-button></div>`;
  if (!alert) return `${back}${error ? errorBanner(error) : `<p class="muted">${esc(tr('loading'))}</p>`}`;
  const runIds = Array.isArray(alert.runIds) ? alert.runIds : [];
  const summary = alert.summary || {};
  return `${back}
    <article class="panel fp-alert fp-alert-detail">
      <div class="fp-alert-head">
        ${statusChip(alert.severity === 'high' ? 'high' : 'warning', label(alert.severity === 'high' ? 'fingerprints.severity.high' : 'fingerprints.severity.warning'))}
        <strong>${esc(alert.cause || '')}</strong>
        <span class="row-sub">${esc(alert.profileName || '')}</span>
        ${statusChip(alert.state === 'open' ? 'warning' : 'completed', alertStateLabel(alert.state))}
      </div>
      <dl class="fp-facts">
        <div><dt>${esc(tr('fingerprints.alert.family'))}</dt><dd>${esc(label(FAMILY_KEYS[alert.family] || 'fingerprints.family.other'))}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.revision'))}</dt><dd>${esc(String(alert.revision ?? '—'))}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.firstSeenLabel'))}</dt><dd>${esc(formatTime(alert.firstSeen))}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.lastSeenLabel'))}</dt><dd>${esc(formatTime(alert.lastSeen))}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.occurrencesLabel'))}</dt><dd>${esc(String(alert.occurrences ?? 1))}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.acknowledgedAt'))}</dt><dd>${esc(formatTime(alert.acknowledgedAt))}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.resolvedAt'))}</dt><dd>${esc(formatTime(alert.resolvedAt))}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.resolution'))}</dt><dd>${esc(alert.resolution || '—')}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.summary'))}</dt><dd>${esc(tr('fingerprints.alert.summaryValues', { planned: summary.planned ?? '—', valid: summary.valid ?? '—' }))}${summary.reasonCodes?.length ? ' · ' + esc(summary.reasonCodes.join(', ')) : ''}</dd></div>
        <div><dt>${esc(tr('fingerprints.alert.suggested'))}</dt><dd>${esc(label(SUGGESTED_KEYS[alert.suggestedAction] || 'fingerprints.suggested.none', alert.suggestedAction || ''))}</dd></div>
      </dl>
      ${runIds.length ? `<div class="fp-alert-runs"><span class="row-sub">${esc(tr('fingerprints.alert.supportingRuns'))}</span>${runIds.map((runId) => `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="open-run" data-run-id="${escapeAttr(runId)}"><code>${esc(runId)}</code></fluent-button>`).join('')}</div>` : ''}
      ${alert.suggestedAction === 'review_hold' && alert.state !== 'resolved' && mf.profiles.some(profile => profile.id === alert.profileId)
        ? `<fluent-button appearance="secondary" type="button" data-fp-action="review-hold" data-alert-id="${escapeAttr(alert.id)}">${esc(tr('fingerprints.suggested.reviewHold'))}</fluent-button>` : ''}
      ${alert.state === 'open' ? `<div class="fp-alert-actions"><fluent-button appearance="primary" type="button" class="primary-btn" data-fp-action="ack-alert" data-alert-id="${escapeAttr(alert.id)}">${esc(tr('fingerprints.alert.acknowledge'))}</fluent-button></div>` : ''}
    </article>`;
}

function renderAlertsPanel(mf) {
  if (mf.alertDetailId) return renderAlertDetail(mf);
  const filters = mf.alertFilters;
  const alerts = Array.isArray(mf.alerts) ? mf.alerts : [];
  const error = mf.errors.alerts;
  const states = [['open', 'fingerprints.state.needsAttention'], ['acknowledged', 'fingerprints.state.acknowledged'], ['resolved', 'fingerprints.state.resolved']];
  const profiles = mf.profiles || [];
  const profileEntries = profiles.map((profile) => [String(profile.id), String(profile.name || profile.id)]);
  const severityEntries = [['warning', label('fingerprints.severity.warning')], ['high', label('fingerprints.severity.high')]];
  let list;
  if (mf.loading.alerts && !alerts.length) {
    list = `<p class="muted">${esc(tr('loading'))}</p>`;
  } else if (error && !alerts.length) {
    list = errorBanner(error, 'retry-alerts');
  } else if (!alerts.length) {
    list = `<p class="muted fp-empty-row">${esc(tr('fingerprints.alerts.empty'))}</p>`;
  } else {
    list = `<div class="fp-alert-list">${alerts.map((alert) => renderAlertItem(alert, mf)).join('')}</div>
      ${error ? errorBanner(error, 'retry-alerts') : ''}
      ${mf.alertsNextCursor ? `<div class="fp-load-more"><fluent-button appearance="secondary" type="button" data-fp-action="load-more-alerts"${mf.loading.alerts ? ' disabled' : ''}>${esc(mf.loading.alerts ? tr('loading') : tr('fingerprints.loadMore'))}</fluent-button></div>` : ''}`;
  }
  return `<div class="fp-alert-filters">
      <div class="fp-segmented" role="group" aria-label="${escapeAttr(tr('fingerprints.filter.state'))}">
        ${states.map(([value, key]) => `<fluent-button appearance="${filters.state === value ? 'primary' : 'transparent'}" type="button" class="${filters.state === value ? 'primary-btn' : 'ghost-btn'}" data-fp-action="set-alert-state" data-state="${value}" aria-pressed="${filters.state === value ? 'true' : 'false'}">${esc(tr(key))}</fluent-button>`).join('')}
      </div>
      <label class="field fp-filter"><span>${esc(tr('fingerprints.filter.severity'))}</span>
        <fluent-dropdown data-fp-alert-filter="severity" value="${escapeAttr(filters.severity || '__all__')}">${filterOptions('filters.all', severityEntries, filters.severity || '')}</fluent-dropdown>
      </label>
      <label class="field fp-filter"><span>${esc(tr('fingerprints.filter.profile'))}</span>
        <fluent-dropdown data-fp-alert-filter="profileId" value="${escapeAttr(filters.profileId || '__all__')}">${filterOptions('filters.all', profileEntries, filters.profileId || '')}</fluent-dropdown>
      </label>
    </div>
    <p class="row-sub fp-alert-policy">${esc(tr('fingerprints.alerts.inAppOnly'))}</p>
    ${list}`;
}

function renderSelectOptions(entries, selected) {
  return entries.map(([value, text]) => `<fluent-option value="${escapeAttr(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(text)}</fluent-option>`).join('');
}

function renderFormSheet(mf) {
  const form = mf.form;
  if (!form) return '';
  const options = normalizeFingerprintOptions(mf.options);
  const fields = form.fields;
  const editing = form.mode === 'edit';
  const protocols = options.protocols.map((value) => [value, protocolLabel(value)]);
  const recipes = options.recipes.map((value) => [value, mapped(RECIPE_KEYS, value)]);
  const presets = options.presets.filter((value) => value !== 'legacy' || fields.protocol === 'openai_chat')
    .map((value) => [value, mapped(PRESET_KEYS, value)]);
  const caps = options.outputCaps.map((value) => [String(value), String(value)]);
  const credentialMode = editing ? (form.credentialMode || 'keep') : 'replace';
  const credentialEntries = [
    ['keep', label('fingerprints.form.credentialKeep')],
    ['replace', label('fingerprints.form.credentialReplace')],
    ['remove', label('fingerprints.form.credentialRemove')]
  ];
  const showSecret = !editing || credentialMode === 'replace';
  const destination = operationPreview(fields.baseUrl, fields.protocol, options.protocolPaths);
  const plan = fingerprintRunPlan({
    recipe: {
      id: fields.recipeId,
      preset: fields.preset,
      outputCap: Number(fields.outputCap)
    }
  }, options);
  const originalProfile = editing ? (mf.profiles || []).find((entry) => entry.id === form.profileId) : null;
  const credentialConfigured = Boolean(originalProfile?.credentialConfigured);
  return `<section class="panel fp-sheet" data-model-fingerprint-sheet data-model-fingerprint-form-wrap>
    <div class="fp-sheet-head">
      <h3>${esc(editing ? tr('fingerprints.form.editTitle') : tr('fingerprints.form.createTitle'))}</h3>
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-sheet">${esc(tr('actions.cancel'))}</fluent-button>
    </div>
    <form data-model-fingerprint-form data-fp-form-mode="${editing ? 'edit' : 'create'}" autocomplete="off" novalidate>
      <p class="row-sub">${esc(tr('fingerprints.form.noRequestsOnSave'))}</p>
      ${form.errorCode ? `<p class="form-error fp-error" role="alert">${esc(errorText(form.errorCode, form.retryAfterSeconds))}</p>` : ''}
      <fieldset class="fp-fieldset">
        <legend>${esc(tr('fingerprints.form.groupConnection'))}</legend>
        <div class="fp-form-grid">
          <label class="field"><span>${esc(tr('fingerprints.form.name'))}</span>
            <input name="name" type="text" maxlength="80" value="${escapeAttr(fields.name)}" required />
            ${fieldError(form, 'name')}
          </label>
          <label class="field"><span>${esc(tr('fingerprints.protocol'))}</span>
            <fluent-dropdown name="protocol" value="${escapeAttr(fields.protocol)}">${renderSelectOptions(protocols, fields.protocol)}</fluent-dropdown>
            ${fieldError(form, 'protocol')}
          </label>
          <label class="field field-wide"><span>${esc(tr('fingerprints.form.baseUrl'))}</span>
            <input name="baseUrl" type="url" maxlength="512" placeholder="https://gateway.example/v1" value="${escapeAttr(fields.baseUrl)}" required />
            ${fieldError(form, 'baseUrl')}
          </label>
          <div class="field field-wide fp-preview" data-fp-preview>
            <span>${esc(tr('fingerprints.form.resolvedPath'))}</span>
            <code>${esc(destination || '—')}</code>
          </div>
          <label class="field fp-check field-wide">
            <input name="allowPrivateNetwork" type="checkbox"${fields.allowPrivateNetwork ? ' checked' : ''} />
            <span>${esc(tr('fingerprints.form.allowPrivateNetwork'))}</span>
          </label>
          <p class="row-sub field-wide fp-warning-text">${esc(tr('fingerprints.form.privateNetworkWarning'))}</p>
        </div>
      </fieldset>
      <fieldset class="fp-fieldset">
        <legend>${esc(tr('fingerprints.form.groupIdentity'))}</legend>
        <div class="fp-form-grid">
          <label class="field"><span>${esc(tr('fingerprints.requested'))}</span>
            <input name="requestedModel" type="text" maxlength="160" value="${escapeAttr(fields.requestedModel)}" required />
            ${fieldError(form, 'requestedModel')}
          </label>
          <label class="field"><span>${esc(tr('fingerprints.expected'))}</span>
            <input name="expectedModel" type="text" maxlength="160" value="${escapeAttr(fields.expectedModel)}" required />
            ${fieldError(form, 'expectedModel')}
          </label>
          <label class="field field-wide"><span>${esc(tr('fingerprints.form.aliases'))}</span>
            <input name="acceptedAliases" type="text" maxlength="1024" value="${escapeAttr(fields.acceptedAliases)}" />
            <span class="row-sub">${esc(tr('fingerprints.form.aliasesHint'))}</span>
            ${fieldError(form, 'acceptedAliases')}
          </label>
        </div>
      </fieldset>
      <fieldset class="fp-fieldset">
        <legend>${esc(tr('fingerprints.form.groupTest'))}</legend>
        <div class="fp-form-grid">
          <label class="field"><span>${esc(tr('fingerprints.recipe'))}</span>
            <fluent-dropdown name="recipeId" value="${escapeAttr(fields.recipeId)}">${renderSelectOptions(recipes, fields.recipeId)}</fluent-dropdown>
            ${fieldError(form, 'recipeId')}
          </label>
          <label class="field"><span>${esc(tr('fingerprints.preset'))}</span>
            <fluent-dropdown name="preset" value="${escapeAttr(fields.preset)}">${renderSelectOptions(presets, fields.preset)}</fluent-dropdown>
            ${fieldError(form, 'preset')}
          </label>
          <label class="field"><span>${esc(tr('fingerprints.form.outputCap'))}</span>
            <fluent-dropdown name="outputCap" value="${escapeAttr(String(fields.outputCap))}">${renderSelectOptions(caps, String(fields.outputCap))}</fluent-dropdown>
            ${fieldError(form, 'outputCap')}
          </label>
        </div>
        <p class="row-sub">${esc(tr('fingerprints.form.sendExpect', { requested: fields.requestedModel || '—', expected: fields.expectedModel || '—' }))}</p>
        <p class="row-sub fp-ceiling-preview" data-fp-ceiling>${esc(tr('fingerprints.plan.preview', { requests: plan.requests, units: plan.outputUnits, cap: plan.outputCap }))}</p>
      </fieldset>
      <fieldset class="fp-fieldset">
        <legend>${esc(tr('fingerprints.credential'))}</legend>
        ${editing
    ? `<p class="row-sub">${esc(credentialConfigured ? tr('fingerprints.credential.configured') : tr('fingerprints.credential.notConfigured'))}</p>
             <label class="field"><span>${esc(tr('fingerprints.form.credentialAction'))}</span>
               <fluent-dropdown name="credentialMode" value="${escapeAttr(credentialMode)}">${renderSelectOptions(credentialEntries, credentialMode)}</fluent-dropdown>
               ${fieldError(form, 'credentialMode')}
             </label>`
    : ''}
        ${showSecret ? `<label class="field"><span>${esc(tr('fingerprints.form.apiKey'))}</span>
          <input name="apiKey" type="password" autocomplete="new-password" spellcheck="false" data-fingerprint-secret maxlength="4096" required />
          <span class="row-sub">${esc(tr('fingerprints.form.keyWriteOnly'))}</span>
          ${fieldError(form, 'apiKey')}
        </label>` : ''}
        ${editing && credentialMode === 'remove' ? `<p class="row-sub fp-warning-text">${esc(tr('fingerprints.form.keyRemoveHint'))}</p>` : ''}
      </fieldset>
      <div class="drawer-actions fp-sheet-actions">
        <fluent-button appearance="primary" type="submit" class="primary-btn" data-fp-form-submit${form.saving ? ' disabled' : ''}>${esc(form.saving ? tr('loading') : tr('fingerprints.form.save'))}</fluent-button>
        <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-sheet">${esc(tr('actions.cancel'))}</fluent-button>
      </div>
    </form>
  </section>`;
}

function renderRunConfirmSheet(mf) {
  const confirmState = mf.runConfirm;
  if (!confirmState) return '';
  const plan = confirmState.plan;
  const canRun = confirmState.chargeChecked && (!confirmState.extraReview || confirmState.extraChecked) && !confirmState.submitting;
  return `<section class="panel fp-sheet" data-model-fingerprint-sheet data-fp-run-confirm data-profile-id="${escapeAttr(confirmState.profileId)}">
    <div class="fp-sheet-head">
      <h3>${esc(tr('fingerprints.run.confirmTitle', { name: confirmState.profileName || '' }))}</h3>
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-sheet">${esc(tr('actions.cancel'))}</fluent-button>
    </div>
    <p class="fp-plan-line">${esc(tr('fingerprints.plan.line', { requests: plan.requests, units: plan.outputUnits }))}</p>
    <p class="row-sub">${esc(tr('fingerprints.run.confirmTarget', { host: confirmState.host || '—', expected: confirmState.expectedModel || '—', recipe: mapped(RECIPE_KEYS, plan.recipeId), cap: plan.outputCap }))}</p>
    ${confirmState.extraReview ? `<div class="notice fp-extra-review" role="note">
      <p>${esc(tr('fingerprints.run.extraReview'))}</p>
      ${confirmState.changed ? `<p class="row-sub">${esc(tr('fingerprints.run.planChanged'))}</p>` : ''}
      <label class="fp-check"><input type="checkbox" data-fp-confirm-extra${confirmState.extraChecked ? ' checked' : ''} /><span>${esc(tr('fingerprints.run.extraConfirm'))}</span></label>
    </div>` : ''}
    <label class="fp-check"><input type="checkbox" data-fp-confirm-charge${confirmState.chargeChecked ? ' checked' : ''} /><span>${esc(tr('fingerprints.run.chargeConfirm'))}</span></label>
    ${confirmState.errorCode ? `<p class="form-error fp-error" role="alert">${esc(errorText(confirmState.errorCode, confirmState.retryAfterSeconds))}</p>` : ''}
    ${mf.ambiguousRun && mf.ambiguousRun.profileId === confirmState.profileId
    ? `<p class="form-error fp-error" role="alert">${esc(tr('fingerprints.run.ambiguous'))}</p>
       <fluent-button appearance="secondary" type="button" data-fp-action="reconcile-run">${esc(tr('fingerprints.run.reconcile'))}</fluent-button>`
    : ''}
    <div class="drawer-actions fp-sheet-actions">
      <fluent-button appearance="primary" type="button" class="primary-btn" data-fp-action="confirm-run" data-fp-run-submit${canRun ? '' : ' disabled'}>${esc(confirmState.submitting ? tr('loading') : tr('fingerprints.run.confirm'))}</fluent-button>
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-sheet">${esc(tr('actions.cancel'))}</fluent-button>
    </div>
  </section>`;
}

function renderScheduleSheet(mf) {
  const sheet = mf.scheduleSheet;
  if (!sheet) return '';
  const profile = sheet.profile || (mf.profiles || []).find((entry) => entry.id === sheet.profileId);
  if (!profile) return '';
  const options = normalizeFingerprintOptions(mf.options);
  const interval = Number(sheet.intervalMinutes) || 1440;
  const preview = schedulePlanPreview(profile, interval, options);
  const planVersion = preview.planVersion;
  const nextAt = profile.schedule?.enabled && Number(profile.schedule?.intervalMinutes) === interval
    ? (profile.schedule?.nextSlotAt || profile.schedule?.dueAt || null)
    : new Date(Date.now() + interval * 60000).toISOString();
  const intervals = options.intervalsMinutes.map((value) => [String(value), intervalLabel(value)]);
  const limits = options.limits || {};
  const budgetNote = limits.requestsPerHub || limits.outputUnitsPerHub
    ? tr('fingerprints.schedule.sharedBudget', {
      requests: limits.requestsPerHub ?? '—',
      units: limits.outputUnitsPerHub ?? '—'
    })
    : tr('fingerprints.schedule.sharedBudgetGeneric');
  const blocker = profile.scheduleBlockedReason ? blockerRepairText(profile.scheduleBlockedReason) : '';
  const canSave = !sheet.saving && (sheet.enabling ? Boolean(planVersion) : Boolean(profile.schedule?.enabled));
  const saveLabel = sheet.enabling
    ? (profile.schedule?.enabled ? tr('fingerprints.schedule.apply') : tr('fingerprints.schedule.enable'))
    : tr('fingerprints.pauseSchedule');
  return `<section class="panel fp-sheet" data-model-fingerprint-sheet data-fp-schedule-sheet data-profile-id="${escapeAttr(profile.id)}">
    <div class="fp-sheet-head">
      <h3>${esc(tr('fingerprints.schedule.title', { name: profile.name || '' }))}</h3>
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-sheet">${esc(tr('actions.cancel'))}</fluent-button>
    </div>
    <p class="row-sub">${esc(tr('fingerprints.schedule.separateConsent'))}</p>
    <label class="fp-check"><input type="checkbox" data-fp-schedule-enable${sheet.enabling ? ' checked' : ''} /><span>${esc(tr('fingerprints.schedule.enableLabel'))}</span></label>
    ${sheet.enabling ? `<div class="fp-form-grid">
      <label class="field"><span>${esc(tr('fingerprints.schedule.interval'))}</span>
        <fluent-dropdown data-fp-schedule-interval value="${escapeAttr(String(interval))}">${renderSelectOptions(intervals, String(interval))}</fluent-dropdown>
      </label>
      <div class="field"><span>${esc(tr('fingerprints.schedule.nextTimes'))}</span><span class="fp-next-times">${formatDateTimeLocalUtc(nextAt)}</span><span class="row-sub">${esc(tr('fingerprints.schedule.nextTimesHint'))}</span></div>
    </div>
    <p class="row-sub">${esc(tr('fingerprints.plan.preview', { requests: preview.perRun.requests, units: preview.perRun.outputUnits, cap: preview.perRun.outputCap }))}</p>
    <p class="row-sub">${esc(tr('fingerprints.schedule.worstCase', {
    calls: Math.round(preview.requestsPerDay * 100) / 100,
    units: Math.round(preview.outputUnitsPerDay * 100) / 100,
    interval: intervalLabel(interval)
  }))}</p>
    <p class="row-sub fp-plan-version">${esc(tr('fingerprints.schedule.planVersion'))}: <code>${esc(planVersion ? String(planVersion).slice(0, 16) : label('fingerprints.schedule.planUnavailable'))}</code></p>
    ${!planVersion ? `<p class="form-error" role="alert">${esc(tr('fingerprints.schedule.planUnavailable'))}</p>` : ''}` : ''}
    <ul class="fp-schedule-notes">
      <li>${esc(tr('fingerprints.schedule.hubKeepsRunning'))}</li>
      <li>${esc(tr('fingerprints.schedule.inAppOnly'))}</li>
      <li>${esc(budgetNote)}</li>
    </ul>
    ${blocker ? `<p class="fp-blocked" role="status">${esc(tr('fingerprints.schedule.blocked', { reason: blocker }))}</p>` : ''}
    ${profile.schedule?.pausedAt || profile.schedule?.pauseReason ? `<p class="row-sub">${esc(tr('fingerprints.schedule.pauseReason', { reason: profile.schedule?.pauseReason || '—' }))}</p>` : ''}
    ${sheet.errorCode ? `<p class="form-error fp-error" role="alert">${esc(errorText(sheet.errorCode, sheet.retryAfterSeconds))}</p>` : ''}
    <div class="drawer-actions fp-sheet-actions">
      <fluent-button appearance="primary" type="button" class="primary-btn" data-fp-action="save-schedule"${canSave ? '' : ' disabled'}>${esc(sheet.saving ? tr('loading') : saveLabel)}</fluent-button>
      ${profile.schedule?.enabled && sheet.enabling ? `<fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="pause-schedule" data-profile-id="${escapeAttr(profile.id)}">${esc(tr('fingerprints.pauseSchedule'))}</fluent-button>` : ''}
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-sheet">${esc(tr('actions.cancel'))}</fluent-button>
    </div>
  </section>`;
}

function renderReferenceSheet(mf) {
  const sheet = mf.referenceSheet;
  if (!sheet) return '';
  const selected = Array.isArray(sheet.selected) ? sheet.selected : [];
  const canSave = selected.length === 2 && !sheet.saving;
  const candidates = (sheet.runs || []).map((run) => {
    const checked = selected.includes(run.id);
    return `<label class="fp-reference-candidate">
      <input type="checkbox" data-fp-action="toggle-reference-run" data-run-id="${escapeAttr(run.id)}"${checked ? ' checked' : ''}${run.__disabled ? ' disabled' : ''} />
      <span><strong>${esc(formatTime(run.queuedAt || run.finishedAt))}</strong> · <code>${esc(String(run.id).slice(0, 8))}</code> · ${esc(profileObservedSummary(run.observed) || label('fingerprints.unknown'))} · ${esc(tr('fingerprints.reference.calls', { valid: Number(run.valid) || 0, planned: Number(run.planned) || 0 }))}</span>
    </label>`;
  }).join('');
  return `<section class="panel fp-sheet" data-model-fingerprint-sheet data-fp-reference-sheet data-profile-id="${escapeAttr(sheet.profileId)}">
    <div class="fp-sheet-head">
      <h3>${esc(tr('fingerprints.reference.title', { name: sheet.profileName || '' }))}</h3>
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-sheet">${esc(tr('actions.cancel'))}</fluent-button>
    </div>
    <p class="row-sub">${esc(tr('fingerprints.reference.explanation'))}</p>
    <p class="row-sub">${esc(tr('fingerprints.reference.selectHint'))}</p>
    ${sheet.loading ? `<p class="muted">${esc(tr('loading'))}</p>` : (candidates
    ? `<div class="fp-reference-list">${candidates}</div>`
    : `<p class="muted">${esc(tr('fingerprints.reference.noneEligible'))}</p>`)}
    ${sheet.errorCode ? `<p class="form-error fp-error" role="alert">${esc(errorText(sheet.errorCode, sheet.retryAfterSeconds))}</p>` : ''}
    <div class="drawer-actions fp-sheet-actions">
      <fluent-button appearance="primary" type="button" class="primary-btn" data-fp-action="save-reference"${canSave ? '' : ' disabled'}>${esc(sheet.saving ? tr('loading') : tr('fingerprints.reference.pin'))}</fluent-button>
      <fluent-button appearance="transparent" type="button" class="ghost-btn" data-fp-action="close-sheet">${esc(tr('actions.cancel'))}</fluent-button>
    </div>
  </section>`;
}

export function renderFingerprintSources() {
  const state = appState();
  if (!state.modelEvidenceAvailable || !presentation().renderMemberChecks) return '';
  const selected = membershipSelected(state) ? 'membership' : 'api';
  return `<div class="fp-sources" role="group" aria-label="${escapeAttr(tr('management.section.modelFingerprints'))}">
    ${[['membership', 'member.device'], ['api', 'member.channels']].map(([source, title]) =>
    `<button type="button" id="fp-source-${source}" class="fp-tab" aria-pressed="${source === selected}" data-fp-source="${source}">${esc(tr(title))}</button>`).join('')}
  </div>`;
}

// A failed or missing Hub grant only affects the API pane.
export function renderFingerprintWorkspace() {
  const state = appState();
  const local = state.desktopSettings?.hubMode === 'local';
  const pending = state.managementStatus === 'loading';
  if (membershipSelected(state) && presentation().renderMemberChecks) {
    return `<div class="member-workspace"><h3>${esc(tr('member.title'))}</h3>
      ${presentation().renderMemberChecks()}</div>`;
  }
  if (!local && canUseFingerprints(state)) return renderModelFingerprintSection();
  const message = local ? 'fingerprints.connectHub' : pending ? 'management.loading'
    : state.managementStatus === 'failed' ? 'management.failed' : 'fingerprints.unavailable';
  return `<div class="fp-root" data-fp-unavailable>
    <p class="muted" role="status">${esc(tr(message))}</p>
    ${local || pending ? '' : `<div><fluent-button appearance="outline" type="button" data-retry-management>${esc(tr('actions.retry'))}</fluent-button></div>`}
  </div>`;
}

export function renderModelFingerprintSection() {
  const mf = appState().modelFingerprints;
  if (!mf) return `<p class="muted">${esc(tr('loading'))}</p>`;
  const options = normalizeFingerprintOptions(mf.options);
  const capabilitiesError = mf.errors.capabilities
    ? errorBanner(mf.errors.capabilities, 'refresh-fingerprints')
    : '';
  let panel;
  if (mf.tab === 'history') panel = renderHistoryPanel(mf);
  else if (mf.tab === 'insights' && options.insightsVersion) panel = renderInsightsPanel(mf);
  else if (mf.tab === 'alerts') panel = renderAlertsPanel(mf);
  else panel = renderProfilesPanel(mf, options);
  const sheets = [
    renderFormSheet(mf),
    renderRunConfirmSheet(mf),
    renderScheduleSheet(mf),
    renderReferenceSheet(mf)
  ].filter(Boolean).join('');
  const optionsError = mf.errors.options && !mf.options ? errorBanner(mf.errors.options, 'retry-options') : '';
  return `<div class="fp-root" data-model-fingerprints data-fp-tab-active="${escapeAttr(mf.tab)}">
    ${renderHeader(mf)}
    ${capabilitiesError}
    ${renderAmbiguousNotice(mf)}
    ${optionsError}
    ${panel}
    ${sheets ? `<div class="fp-sheets" data-model-fingerprint-sheet-host>${sheets}</div>` : ''}
  </div>`;
}
