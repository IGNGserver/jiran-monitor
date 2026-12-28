import {
  insightMetrics, insightSignals, insightEvidence, referenceOptions, referenceReview, insightRunSummary, stepEvidence
} from '../../../../shared-ui/core/fingerprintInsights.js';
import { traceTools } from './trace.js';
import { memberCards } from '../../../../shared-ui/core/memberChecks.js';
import { CURRENCY_OPTIONS, LANGUAGE_OPTIONS, THEME_OPTIONS } from '../../../../shared-ui/core/data.js';
import { tr } from '../../../../shared-ui/core/viewContext.js';
import { primarySyncHealthFailure } from '../../../../shared-ui/core/syncHealth.js';
import { desktopUpdateModel, REDUCE_MOTION, UPDATE_CHANNEL_OPTIONS } from '../../../../shared-ui/views/settingsDesktop.js';
import {
  fingerprintErrorKey,
  fingerprintRunPlan,
  fingerprintExecutionIssue,
  canConfirmFingerprintRun,
  canUseFingerprints,
  membershipSelected,
  normalizeFingerprintOptions,
  operationPreview,
  profileReportedLabels,
  schedulePlanPreview,
  supportsFingerprints,
  validationErrorKey
} from '../../../../shared-ui/core/modelFingerprintActions.js';

const FP_PROTOCOL_KEYS = {
  openai_chat: 'fingerprints.protocol.openaiChat',
  openai_responses: 'fingerprints.protocol.openaiResponses',
  anthropic_messages: 'fingerprints.protocol.anthropicMessages'
};
const FP_RECIPE_KEYS = { identity_v1: 'fingerprints.recipe.identity', comparison_v1: 'fingerprints.recipe.comparison' };
const FP_PRESET_KEYS = { standard: 'fingerprints.preset.standard', reasoning: 'fingerprints.preset.reasoning', legacy: 'fingerprints.preset.legacy' };
const FP_IDENTITY_KEYS = {
  expected: 'fingerprints.identity.expected', accepted_alias: 'fingerprints.identity.acceptedAlias',
  unexpected: 'fingerprints.identity.unexpected', mixed: 'fingerprints.identity.mixed'
};
const FP_BEHAVIOR_KEYS = {
  not_requested: 'fingerprints.behavior.notRequested', no_reference: 'fingerprints.behavior.noReference',
  inconclusive: 'fingerprints.behavior.inconclusive', consistent: 'fingerprints.behavior.consistent',
  drift_candidate: 'fingerprints.behavior.driftCandidate'
};
const FP_STATE_KEYS = {
  queued: 'fingerprints.state.queued', running: 'fingerprints.state.running',
  completed: 'fingerprints.state.completed', failed: 'fingerprints.state.failed',
  cancelled: 'fingerprints.state.cancelled', interrupted: 'fingerprints.state.interrupted'
};
const FP_SCHEDULE_KEYS = {
  off: 'fingerprints.schedule.state.off', enabled: 'fingerprints.schedule.state.enabled',
  paused: 'fingerprints.schedule.state.paused', blocked: 'fingerprints.schedule.state.blocked'
};

function fpLabel(map, value, fallbackKey = 'fingerprints.unknown') {
  const key = map[String(value || '')];
  return tr(key || fallbackKey);
}

function fpInterval(minutes) {
  const value = Number(minutes);
  if (value === 10080) return tr('fingerprints.schedule.week');
  if (value % 1440 === 0) return tr('fingerprints.schedule.days', { count: value / 1440 });
  return tr('fingerprints.schedule.hours', { count: Math.max(1, Math.round(value / 60)) });
}

function fpErrorText(code) {
  if (!code) return '';
  const key = fingerprintErrorKey(code);
  const text = tr(key);
  return text === key ? tr('fingerprints.error.generic') : text;
}

function fingerprintSettings(state, page, bind) {
  if (!supportsFingerprints(state.authorization?.capabilities)) return;
  const mf = state.modelFingerprints;
  if (!mf) return;
  const options = normalizeFingerprintOptions(mf.options);
  const profiles = Array.isArray(mf.profiles) ? mf.profiles : [];
  const issue = fingerprintExecutionIssue(mf);
  const open = Number(mf.status?.unacknowledgedCount || 0);
  const alertState = mf.alertFilters?.state || 'open';
  const alertLabel = value => value === 'acknowledged'
    ? tr('fingerprints.state.acknowledged')
    : value === 'resolved' ? tr('fingerprints.state.resolved') : tr('fingerprints.state.needsAttention');
  const headerNote = [
    issue ? tr(issue) : '',
    open > 0 ? tr('fingerprints.needsAttentionCount', { count: open }) : '',
    mf.errors?.profiles ? tr('fingerprints.stale') : ''
  ].filter(Boolean).join(' · ');
  const profileRows = profiles.map(profile => {
    const reported = profileReportedLabels(profile).join(', ') || tr('fingerprints.unknown');
    const schedule = profile.scheduleBlockedReason
      ? 'blocked'
      : profile.schedule?.enabled ? 'enabled' : profile.schedule?.pauseReason ? 'paused' : 'off';
    const plan = fingerprintRunPlan(profile, options);
    const runActions = [];
    if (profile.activeRunId) {
      runActions.push({ title: tr('fingerprints.joinActiveRun'),
        key: bind('fingerprints', ['open-run', { runId: profile.activeRunId }]) });
    } else if (!issue) {
      runActions.push({ title: tr('fingerprints.runNow'),
        key: bind('fingerprints', ['run-now', { profileId: profile.id }], () => !fingerprintExecutionIssue(mf)) });
    }
    return {
      title: String(profile.name || ''),
      note: [
        `${tr('fingerprints.requested')} ${profile.requestedModel || '—'}`,
        `${tr('fingerprints.reported')} ${reported}`,
        `${tr('fingerprints.schedule')} ${tr(FP_SCHEDULE_KEYS[schedule])}`
      ].join(' · '),
      value: `${plan.requests} · ${plan.outputUnits}`,
      menu: [
        ...runActions,
        { title: tr('fingerprints.edit'), key: bind('fingerprints', ['edit-profile', { profileId: profile.id }], () => true) },
        { title: tr('fingerprints.schedule.review'), key: bind('fingerprints', ['open-schedule', { profileId: profile.id }], () => true) },
        ...(profile.schedule?.enabled ? [{ title: tr('fingerprints.pauseSchedule'), key: bind('fingerprints', ['pause-schedule', { profileId: profile.id }], () => true) }] : []),
        { title: tr('fingerprints.viewHistory'), key: bind('fingerprints', ['view-history', { profileId: profile.id }], () => true) }
      ]
    };
  });
  page.cards.push({
    title: tr('management.section.modelFingerprints'),
    note: headerNote,
    buttons: [
      ...(options.insightsVersion ? [{
        title: tr('fingerprints.tab.insights'),
        key: bind('fingerprints', ['tab', { tab: 'insights' }], () => true)
      }] : []),
      { title: tr('fingerprints.newProfile'), primary: true, key: bind('fingerprints', ['new-profile'], () => true) },
      { title: tr('fingerprints.refresh'), key: bind('fingerprints', ['refresh-fingerprints'], () => true) }
    ],
    ...(profileRows.length ? { rows: profileRows } : {})
  });

  if (options.insightsVersion && mf.tab === 'insights') {
    const choices = referenceOptions(profiles);
    const report = mf.insights;
    const ref = report?.reference;
    const formatter = new Intl.DateTimeFormat(state.locale || undefined, { dateStyle: 'short', timeStyle: 'short' });
    const time = value => Number.isFinite(Date.parse(value)) ? formatter.format(new Date(value)) : '';
    page.cards.push({
      title: tr('fingerprints.insights.title', { days: report?.days || 14 }),
      note: [
        tr('fingerprints.insights.readOnly'),
        ref ? [ref.host, ref.expectedModel, tr('fingerprints.insights.baseline', {
          count: ref.comparable, input: ref.inputTotal ?? '—'
        })].join(' · ') : tr(choices.length > 1 ? 'fingerprints.insights.choose' : 'fingerprints.insights.setup'),
        time(ref?.reviewAt), referenceReview(ref),
        tr('fingerprints.insights.caution'),
        mf.loading.insights ? tr('loading') : fpErrorText(mf.errors?.insights?.code)
      ].filter(Boolean).join(' · '),
      settings: choices.length <= 1 ? [] : [{
        id: 'fp-insight-reference', kind: 'choice', title: tr('fingerprints.insights.reference'),
        selected: mf.insightReferenceId || '__all__',
        items: choices.map(([value, title]) => ({ value, title })),
        key: bind('fingerprints', ['set-insight-reference'], value => choices.some(([id]) => id === value))
      }],
      rows: (report?.items || []).map(item => {
        const { notes, tasks } = insightEvidence(item);
        const taskText = tasks.map(task => task.title + ' ' + task.value).join(', ');
        return {
          title: item.name,
          note: [item.expectedModel, ...insightSignals(item),
            item.comparison === 'incompatible' ? tr('fingerprints.insights.incompatible') : '',
            ...(item.runs ? insightMetrics(item).map(([label, value]) => label + ' ' + value) : [tr('fingerprints.insights.noRuns')]),
            ...notes, taskText ? tr('fingerprints.insights.byTask') + ' · ' + taskText : ''
          ].filter(Boolean).join(' · '),
          ...(item.recent.length ? {
            more: item.name + ' · ' + tr('fingerprints.insights.recent'),
            menu: item.recent.slice().reverse().map(step => {
              const result = step.behavior ? fpLabel(FP_BEHAVIOR_KEYS, step.behavior)
                : fpLabel(FP_STATE_KEYS, step.ok ? 'completed' : 'failed');
              return {
                title: [time(step.at), result, step.ok ? stepEvidence(step) : ''].filter(Boolean).join(' · '),
                key: bind('fingerprints', ['open-run', { runId: step.id }], () => true)
              };
            })
          } : {})
        };
      }),
      buttons: [{ title: tr('fingerprints.tab.profiles'), key: bind('fingerprints', ['tab', { tab: 'profiles' }], () => true) }]
    });
  }

  if (mf.runConfirm) {
    const confirm = mf.runConfirm;
    page.cards.push({
      title: tr('fingerprints.run.confirmTitle', { name: confirm.profileName || '' }),
      note: [
        tr('fingerprints.plan.line', { requests: confirm.plan.requests, units: confirm.plan.outputUnits }),
        confirm.extraReview ? tr('fingerprints.run.extraReview') : '',
        fpErrorText(confirm.errorCode)
      ].filter(Boolean).join(' · '),
      settings: [
        { id: 'fp-confirm-charge', kind: 'switch', checked: confirm.chargeChecked, title: tr('fingerprints.run.chargeConfirm'),
          key: bind('fingerprints', ['set-run-confirm', 'charge'], value => typeof value === 'boolean') },
        ...(confirm.extraReview ? [{ id: 'fp-confirm-extra', kind: 'switch', checked: confirm.extraChecked, title: tr('fingerprints.run.extraConfirm'),
          key: bind('fingerprints', ['set-run-confirm', 'extra'], value => typeof value === 'boolean') }] : [])
      ],
      buttons: [
        { title: tr('fingerprints.run.confirm'), primary: true,
          disabled: !canConfirmFingerprintRun(mf),
          key: bind('fingerprints', ['confirm-run'], () => canConfirmFingerprintRun(mf)) },
        { title: tr('actions.cancel'), key: bind('fingerprints', ['close-sheet'], () => true) }
      ]
    });
  }

  if (mf.scheduleSheet) {
    const sheet = mf.scheduleSheet;
    const profile = sheet.profile || profiles.find(entry => entry.id === sheet.profileId);
    if (profile) {
      const preview = schedulePlanPreview(profile, sheet.intervalMinutes, options);
      const planVersion = preview.planVersion;
      const canSave = !sheet.saving && (sheet.enabling ? Boolean(planVersion) : Boolean(profile.schedule?.enabled));
      page.cards.push({
        title: tr('fingerprints.schedule.title', { name: profile.name || '' }),
        note: [
          tr('fingerprints.schedule.separateConsent'),
          tr('fingerprints.schedule.hubKeepsRunning'),
          tr('fingerprints.schedule.inAppOnly'),
          tr('fingerprints.plan.preview', { requests: preview.perRun.requests, units: preview.perRun.outputUnits, cap: preview.perRun.outputCap }),
          sheet.enabling && !planVersion ? tr('fingerprints.schedule.planUnavailable') : '',
          fpErrorText(sheet.errorCode)
        ].filter(Boolean).join(' · '),
        settings: [
          { id: 'fp-schedule-enable', kind: 'switch', checked: sheet.enabling, title: tr('fingerprints.schedule.enableLabel'),
            key: bind('fingerprints', ['set-schedule-enable'], value => typeof value === 'boolean') },
          ...(sheet.enabling ? [{
            id: 'fp-schedule-interval', kind: 'choice', title: tr('fingerprints.schedule.interval'),
            selected: String(sheet.intervalMinutes),
            items: options.intervalsMinutes.map(value => ({ value: String(value), title: fpInterval(value) })),
            key: bind('fingerprints', ['set-schedule-interval'], value => options.intervalsMinutes.map(String).includes(value))
          }] : [])
        ],
        buttons: [
          {
            title: sheet.enabling
              ? (profile.schedule?.enabled ? tr('fingerprints.schedule.apply') : tr('fingerprints.schedule.enable'))
              : tr('fingerprints.pauseSchedule'),
            primary: true, disabled: !canSave,
            key: bind('fingerprints', ['save-schedule'], () => !sheet.saving)
          },
          ...(profile.schedule?.enabled && sheet.enabling ? [{ title: tr('fingerprints.pauseSchedule'),
            key: bind('fingerprints', ['pause-schedule', { profileId: profile.id }], () => true) }] : []),
          { title: tr('actions.cancel'), key: bind('fingerprints', ['close-sheet'], () => true) }
        ]
      });
    }
  }

  if (mf.form) {
    const form = mf.form;
    const fields = form.fields || {};
    const editing = form.mode === 'edit';
    const credentialMode = editing ? (form.credentialMode || 'keep') : 'replace';
    const showSecret = !editing || credentialMode === 'replace';
    const text = (id, labelKey, field, value) => ({
      id, kind: 'text', title: tr(labelKey), selected: String(value ?? ''), placeholder: '',
      key: bind('fingerprints', ['set-form-field', field], input => typeof input === 'string')
    });
    const choice = (id, labelKey, field, selected, items) => ({
      id, kind: 'choice', title: tr(labelKey), selected: String(selected ?? ''),
      items: items.map(([value, title]) => ({ value: String(value), title })),
      key: bind('fingerprints', ['set-form-field', field], input => items.some(([value]) => String(value) === input))
    });
    const settings = [
      text('fp-name', 'fingerprints.form.name', 'name', fields.name),
      choice('fp-protocol', 'fingerprints.protocol', 'protocol', fields.protocol,
        options.protocols.map(value => [value, fpLabel(FP_PROTOCOL_KEYS, value)])),
      text('fp-base-url', 'fingerprints.form.baseUrl', 'baseUrl', fields.baseUrl),
      text('fp-requested', 'fingerprints.requested', 'requestedModel', fields.requestedModel),
      text('fp-expected', 'fingerprints.expected', 'expectedModel', fields.expectedModel),
      text('fp-aliases', 'fingerprints.form.aliases', 'acceptedAliases', fields.acceptedAliases),
      { id: 'fp-private-network', kind: 'switch', checked: fields.allowPrivateNetwork === true,
        title: tr('fingerprints.form.allowPrivateNetwork'), note: tr('fingerprints.form.privateNetworkWarning'),
        key: bind('fingerprints', ['set-form-field', 'allowPrivateNetwork'], value => typeof value === 'boolean') },
      choice('fp-recipe', 'fingerprints.recipe', 'recipeId', fields.recipeId,
        options.recipes.map(value => [value, fpLabel(FP_RECIPE_KEYS, value)])),
      choice('fp-preset', 'fingerprints.preset', 'preset', fields.preset,
        options.presets.filter(value => value !== 'legacy' || fields.protocol === 'openai_chat')
          .map(value => [value, fpLabel(FP_PRESET_KEYS, value)])),
      choice('fp-cap', 'fingerprints.form.outputCap', 'outputCap', String(fields.outputCap),
        options.outputCaps.map(value => [String(value), String(value)]))
    ];
    if (editing) {
      settings.push(choice('fp-credential-mode', 'fingerprints.form.credentialAction', 'credentialMode', credentialMode, [
        ['keep', tr('fingerprints.form.credentialKeep')],
        ['replace', tr('fingerprints.form.credentialReplace')],
        ['remove', tr('fingerprints.form.credentialRemove')]
      ]));
    }
    if (showSecret) {
      // Write-only secure input: the native presenter keeps the password out of
      // frames and state, sends it once on Save and clears the box immediately.
      settings.push({
        id: 'fp-form-secret', kind: 'password', title: tr('fingerprints.form.apiKey'),
        note: tr('fingerprints.form.keyWriteOnly'), placeholder: '',
        key: bind('fingerprints', ['submit-form-with-secret'], value => typeof value === 'string' && value.length > 0)
      });
    }
    const validation = Object.values(form.errors || {});
    const description = [
      tr('fingerprints.form.noRequestsOnSave'),
      `${tr('fingerprints.form.resolvedPath')}: ${operationPreview(fields.baseUrl, fields.protocol, options.protocolPaths) || '—'}`,
      tr('fingerprints.form.sendExpect', { requested: fields.requestedModel || '—', expected: fields.expectedModel || '—' }),
      form.errorCode ? fpErrorText(form.errorCode) : '',
      validation.length ? tr(validationErrorKey(validation[0])) : '',
      showSecret ? tr('fingerprints.form.keyWriteOnly') : ''
    ].filter(Boolean).join(' · ');
    page.cards.push({
      title: editing ? tr('fingerprints.form.editTitle') : tr('fingerprints.form.createTitle'),
      note: description,
      settings,
      buttons: [
        ...(!showSecret ? [{ title: tr('fingerprints.form.save'), primary: true, disabled: Boolean(form.saving),
          key: bind('fingerprints', ['submit-form'], () => !form.saving) }] : []),
        { title: tr('actions.cancel'), key: bind('fingerprints', ['close-sheet'], () => true) }
      ]
    });
  }

  if (mf.runDetailId) {
    const run = mf.runDetail?.run;
    if (run) {
      const profile = profiles.find(entry => entry.id === run.profileId);
      const active = run.state === 'queued' || run.state === 'running';
      page.cards.push({
        title: tr('fingerprints.run.detailTitle'),
        note: [
          profile?.name || run.profileId || '',
          fpLabel(FP_STATE_KEYS, run.state),
          tr('fingerprints.expected') + ' ' + (run.expectedModel || '—'),
          tr('fingerprints.reported') + ' ' + ((run.observed || []).map(entry => entry.model).filter(Boolean).join(', ') || tr('fingerprints.unknown')),
          fpLabel(FP_IDENTITY_KEYS, run.identity),
          fpLabel(FP_BEHAVIOR_KEYS, run.behavior),
          insightRunSummary(mf, behavior => fpLabel(FP_BEHAVIOR_KEYS, behavior)),
          mf.runDetail?.samplesExpired ? tr('fingerprints.run.samplesExpired') : '',
          fpErrorText(mf.errors?.runDetail)
        ].filter(Boolean).join(' · '),
        buttons: [
          { title: tr(mf.tab === 'insights' ? 'fingerprints.insights.back' : 'fingerprints.run.back'), key: bind('fingerprints', ['close-run'], () => true) },
          ...(active ? [{ title: tr('fingerprints.run.cancel'), key: bind('fingerprints', ['cancel-run', { runId: run.id }], () => true) }] : [])
        ]
      });
    }
  }

  const alertRows = (Array.isArray(mf.alerts) ? mf.alerts : []).map(alert => {
    const runId = alert.lastRunId || alert.firstRunId || (Array.isArray(alert.runIds) ? alert.runIds[0] : '');
    const review = alert.suggestedAction === 'review_hold' && alert.state !== 'resolved'
      && profiles.some(profile => profile.id === alert.profileId);
    return {
      title: `${alert.severity || 'warning'} · ${alert.cause || ''}`,
      note: [
        alert.profileName || '',
        alertLabel(alert.state),
        tr('fingerprints.alert.occurrences', { count: Number(alert.occurrences) || 1 })
      ].filter(Boolean).join(' · '),
      ...(alert.state === 'open' || runId || review ? {
        menu: [
          ...(review ? [{ title: tr('fingerprints.suggested.reviewHold'),
            key: bind('fingerprints', ['review-hold', { alertId: alert.id }], () => true) }] : []),
          ...(alert.state === 'open' ? [{ title: tr('fingerprints.alert.acknowledge'),
            key: bind('fingerprints', ['ack-alert', { alertId: alert.id }], () => true) }] : []),
          ...(runId ? [{ title: tr('fingerprints.alert.viewRun'),
            key: bind('fingerprints', ['open-run', { runId }], () => true) }] : [])
        ]
      } : {})
    };
  });
  page.cards.push({
    title: tr('fingerprints.tab.alerts') + (open > 0 ? ` (${open})` : ''),
    note: tr('fingerprints.alerts.inAppOnly'),
    buttons: ['open', 'acknowledged', 'resolved'].map(value => ({
      title: alertLabel(value),
      primary: alertState === value,
      key: bind('fingerprints', ['set-alert-state', { state: value }], () => true)
    })),
    ...(alertRows.length ? { rows: alertRows } : {})
  });

  const runRows = (Array.isArray(mf.runs) ? mf.runs : []).map(run => {
    const profile = profiles.find(entry => entry.id === run.profileId);
    return {
      title: run.queuedAt || run.id,
      note: [
        profile?.name || run.profileId || '',
        fpLabel(FP_STATE_KEYS, run.state),
        fpLabel(FP_IDENTITY_KEYS, run.identity),
        run.observed?.map(entry => entry.model).filter(Boolean).join(', ') || tr('fingerprints.unknown')
      ].filter(Boolean).join(' · '),
      menu: [{ title: tr('fingerprints.history.open'), key: bind('fingerprints', ['open-run', { runId: run.id }], () => true) }]
    };
  });
  page.cards.push({
    title: tr('fingerprints.tab.history'),
    buttons: [
      { title: tr('fingerprints.tab.history'), key: bind('fingerprints', ['tab', { tab: 'history' }], () => true) }
    ],
    ...(runRows.length ? { rows: runRows } : {})
  });
}

// The page is intentionally built from allowlisted fields. No settings
// document, stored credential, update URL or account record crosses the pipe.
export function settings(state, page, bind) {
  const values = state.desktopSettings || {};
  const info = state.desktopInfo || {};
  const model = desktopUpdateModel(values, info);
  const localize = pairs => pairs.map(([value, key]) => [value, tr(key)]);
  const choice = (id, label, pairs, selected, kind = 'choice') => ({
    id, kind, title: tr(label), selected,
    key: bind('changeSetting', [id], input => pairs.some(([value]) => input === value)),
    items: pairs.map(([value, title]) => ({ value, title }))
  });
  const toggle = (id, checked, note = '') => ({
    id, kind: 'switch', checked, note, title: tr('desktop.settings.' + id),
    key: bind('changeSetting', [id], value => typeof value === 'boolean')
  });
  const action = (name, label, disabled = false, primary = false) => ({
    title: tr('desktop.settings.' + label), disabled, primary, key: bind('desktopAction', [name], () => !disabled)
  });
  const display = [
    choice('language', 'settings.language', LANGUAGE_OPTIONS, values.language || 'auto'),
    choice('theme', 'settings.theme', THEME_OPTIONS.map(([key]) => [key, tr('settings.theme.' + key)]), values.theme || 'system'),
    choice('currency', 'settings.currency', CURRENCY_OPTIONS, values.currency || 'USD')
  ];
  const surfaces = (info.windowSurfaces || []).map(key => [key, tr(info.windowSurfaceLabels?.[key] || 'settings.surface.' + key)]);
  if (surfaces.length > 1) display.push(choice('windowSurface', 'desktop.settings.windowSurface', surfaces, values.windowSurface || 'regular'));
  display.push(choice('reduceMotion', 'desktop.settings.reduceMotion', localize(REDUCE_MOTION), values.reduceMotion || 'system'));
  const behaviour = [];
  if (info.loginItemSupported) {
    behaviour.push(toggle('startAtLogin', values.startAtLogin === true), toggle('startHidden', values.startHidden !== false));
  }
  behaviour.push(toggle('closeToTray', values.closeToTray !== false));
  const { update, updateChannel, currentVersionText, statusText, latestText, checkedAt } = model;
  const notices = [statusText, latestText, checkedAt && tr('desktop.settings.lastChecked', { time: checkedAt })];
  const buttons = [action('check-updates', 'checkUpdates', Boolean(update?.checking))];
  if (model.installVisible && model.installSupported) buttons.push(action('download-install-update',
    update.downloaded ? 'installUpdate' : 'downloadInstallUpdate', Boolean(update.installBusy || update.installRetryBlocked), true));
  if (model.installVisible && !model.installSupported) {
    notices.push(tr(model.installBlockedKey));
    buttons.push(action('open-release-page', 'openReleasePage'));
  }
  if (update?.installedChannel === 'preview' && updateChannel === 'stable') {
    notices.push(tr('desktop.settings.prereleaseNotice', { version: model.currentVersion }));
    buttons.push(action('switch-to-prerelease-channel', 'switchToPrerelease'));
  }
  page.cards.push(
    { title: tr('desktop.settings.groupDisplay'), settings: display },
    { title: tr('desktop.settings.groupBehaviour'), settings: behaviour },
    { title: currentVersionText, note: notices.filter(Boolean).join(' · '), buttons, settings: [
      choice('updateChannel', 'desktop.settings.updateChannel', localize(UPDATE_CHANNEL_OPTIONS), updateChannel)
    ] }
  );
  const mode = values.hubMode === 'client' ? 'client' : 'local';
  const sync = { title: tr('desktop.settings.groupSync'), settings: [
    choice('hubMode', 'desktop.settings.groupSync', localize([
      ['local', 'desktop.settings.hubLocal'], ['client', 'desktop.settings.hubClient']
    ]), mode, 'radio')
  ], buttons: [] };
  if (mode === 'client') {
    const input = id => ({ id, kind: 'text', selected: values[id] || '', title: tr('desktop.settings.' + id),
      key: bind('changeSetting', [id], value => typeof value === 'string') });
    sync.settings.push(input('hubUrl'), {
      id: 'secret', kind: 'password', title: tr('settings.secret'), note: tr('desktop.settings.hubSecretHint'),
      placeholder: tr(values.hubSecretConfigured ? 'desktop.settings.hubSecretConfigured' : 'desktop.settings.hubSecretMissing'),
      key: bind('desktopAction', ['save-hub-secret'], value => typeof value === 'string' && Boolean(value.trim()))
    }, { ...toggle('allowInsecureHubHttp', values.allowInsecureHubHttp === true, tr('desktop.settings.allowInsecureHttpDesc')),
      title: tr('desktop.settings.allowInsecureHttp') }, input('deviceId'));
    if (values.hubSecretConfigured) sync.buttons.push(action('clear-hub-secret', 'clearHubSecret'));
    if (state.desktopConnectionError || primarySyncHealthFailure(state.desktopSyncHealth)) {
      page.notice = tr('desktop.sync.connectionFailure');
      sync.buttons.push({ title: tr('desktop.sync.retryConnection'), key: bind('desktopAction', ['recover-sync']) });
    }
  }
  page.cards.push(sync);
  traceTools(state, page, bind);
  if (state.modelEvidenceAvailable) {
    const items = [{ value: 'membership', title: tr('member.device') }, { value: 'api', title: tr('member.channels') }];
    page.cards.push({ title: tr('management.section.modelFingerprints'), settings: [{
      id: 'fp-source', kind: 'radio', title: tr('management.section.modelFingerprints'),
      selected: membershipSelected(state) ? 'membership' : 'api', items,
      key: bind('selectFingerprintSource', [], value => items.some(item => item.value === value))
    }] });
  }
  if (membershipSelected(state)) {
    for (const card of memberCards(state)) {
      if (card.result) {
        const { score, title, context, detail, subjects } = card.result;
        page.cards.push({ title: score + ' · ' + title, note: context + ' · ' + detail, rows: subjects });
      }
      page.cards.push({
        title: card.title, note: [card.note, card.hint].filter(Boolean).join(' · '),
        rows: [...(card.metrics || []).map(([title, value]) => ({ title, value })),
          ...(card.rows || []).map(({ title, value, sub, verdict }) => ({
            title: verdict || title, value, sub: verdict ? [title, sub].filter(Boolean).join(' · ') : sub
          }))],
        settings: (card.settings || []).map(field => ({ ...field, kind: 'choice', id: 'member-' + field.id,
          key: bind('member', [field.id], v => field.items.some(item => item.value === v)) })),
        buttons: (card.buttons || []).map(item => ({ title: item.title, primary: item.primary,
          key: bind('member', [item.action], v => v == null) }))
      });
    }
    return;
  }
  if (mode === 'local' && state.modelEvidenceAvailable) {
    page.cards.push({ title: tr('fingerprints.connectHub') });
  } else if (mode === 'client' && ['loading', 'failed'].includes(state.managementStatus)) {
    const failed = state.managementStatus === 'failed';
    page.cards.push({
      title: tr(failed ? 'management.failed' : 'management.loading'),
      buttons: failed ? [{ title: tr('actions.retry'), key: bind('desktopAction', ['retry-management']) }] : []
    });
  } else if (mode === 'client' && state.modelEvidenceAvailable && !canUseFingerprints(state)) {
    page.cards.push({ title: tr('fingerprints.unavailable'),
      buttons: [{ title: tr('actions.retry'), key: bind('desktopAction', ['retry-management']) }] });
  } else fingerprintSettings(state, page, bind);
}
