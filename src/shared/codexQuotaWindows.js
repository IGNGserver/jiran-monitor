'use strict';

const { normalizeLimitProvider } = require('./limits');

function codexUsageWindow(window) {
  if (!window || typeof window !== 'object') return null;
  const usedPercent = window.usedPercent ?? window.used_percent;
  const windowMinutes = window.windowDurationMins
    ?? window.window_duration_mins
    ?? (Number.isFinite(Number(window.limit_window_seconds)) ? Number(window.limit_window_seconds) / 60 : null);
  const resetsAt = window.resetsAt ?? window.resets_at ?? window.resetAt ?? window.reset_at;
  if (usedPercent === undefined && windowMinutes === null && resetsAt === undefined) return null;
  return {
    ...(usedPercent !== undefined ? { usedPercent } : {}),
    ...(windowMinutes !== null && windowMinutes !== undefined ? { windowDurationMins: windowMinutes } : {}),
    ...(resetsAt !== undefined ? { resetsAt } : {})
  };
}

function codexWindowKind(name, window) {
  const mins = Number(window?.windowDurationMins || window?.window_duration_mins || 0);
  // Monthly quotas use the shared wire contract's billing lane. The display
  // label below keeps the cadence explicit instead of presenting it as money.
  if (mins === 30 * 24 * 60) return 'billing';
  if (mins >= 7 * 24 * 60) return 'weekly';
  if (mins === 5 * 60) return 'session';
  if (String(name).toLowerCase() === 'secondary') return 'weekly';
  return 'session';
}

function hasCodexRateLimitWindows(snapshot) {
  return Boolean(snapshot && typeof snapshot === 'object' && (snapshot.primary || snapshot.secondary));
}

function codexRateLimitsById(payload = {}) {
  return payload.rateLimitsByLimitId || payload.rate_limits_by_limit_id || {};
}

function codexDirectRateLimits(payload = {}) {
  return payload.rateLimits || payload.rate_limits || {};
}

function codexRateLimitWindowSignature(snapshot) {
  return JSON.stringify(['primary', 'secondary'].map((key) => {
    const window = snapshot?.[key];
    if (!window) return null;
    return [
      key,
      window.usedPercent ?? window.used_percent ?? null,
      window.resetsAt ?? window.resets_at ?? null,
      window.windowDurationMins ?? window.window_duration_mins ?? null
    ];
  }));
}

function codexAlternatePlanType(snapshot) {
  const value = snapshot?.planType ?? snapshot?.plan_type;
  const normalized = String(value ?? '').trim();
  return normalized || null;
}

function codexAlternateResetCredits(snapshot) {
  const resetCredits = snapshot?.rateLimitResetCredits ?? snapshot?.rate_limit_reset_credits;
  return normalizeLimitProvider({ provider: 'codex', resetCredits }).resetCredits;
}

// Named allowances that sit beside the plan windows and are metered separately.
// The usage endpoint reports them as `additional_rate_limits` entries (Luna
// Reserve's `gpt-reserve`, model-specific Spark tiers, ...) and the CLI RPC
// reports them as extra `rateLimitsByLimitId` keys. Treating them as plan
// aliases — which is what the old "unambiguous alternate" guard did once a
// reserve entry disagreed with the plan — hid the whole allowance from the UI.
const CODEX_EXTRA_QUOTA_HINT = /(reserve|luna|spark|bengalfox|review)/i;

// Codex sends credit balances as strings ("0", "820.6969075") and spend-control
// numbers as numbers, so accept both spellings before display math.
function codexNumericValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.replace(/[%,\s$]/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function codexAdditionalRateLimits(payload = {}) {
  const raw = payload.additional_rate_limits ?? payload.additionalRateLimits;
  return Array.isArray(raw) ? raw.filter((entry) => entry && typeof entry === 'object') : [];
}

function codexQuotaDisplayName(name, meteredFeature = '') {
  const probe = `${name || ''} ${meteredFeature || ''}`.toLowerCase();
  if (probe.includes('reserve') || probe.includes('luna')) return 'Luna Reserve';
  if (probe.includes('spark') || probe.includes('bengalfox')) return 'Spark';
  if (probe.includes('review')) return 'Code review';
  const source = String(name || meteredFeature || '').trim().replace(/^codex[-_]/i, '');
  const words = source.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!words) return 'Quota';
  return words.replace(/\b[a-z]/g, (ch) => ch.toUpperCase()).slice(0, 24);
}

function codexQuotaPeriodSuffix(window, key) {
  const minutes = Number(window?.windowDurationMins ?? window?.window_duration_mins);
  if (Number.isFinite(minutes) && minutes > 0) {
    if (minutes >= 30 * 24 * 60) return 'Monthly';
    if (minutes >= 7 * 24 * 60) return 'Weekly';
    if (minutes % 1440 === 0) return `${minutes / 1440}d`;
    if (minutes % 60 === 0) return `${minutes / 60}h`;
    return `${Math.round(minutes)}m`;
  }
  return key === 'secondary' ? 'Weekly' : '';
}

// Additional metered allowances become their own labelled windows so a reserve
// week never reads as the plan's weekly window. Window labels share the plan's
// period vocabulary because both are rolling caps.
function codexNamedQuotaWindows(planSnapshot, payload = {}) {
  const planSignature = planSnapshot ? codexRateLimitWindowSignature(planSnapshot) : '';
  const windows = [];
  const seen = new Set();
  const push = (name, meteredFeature, primary, secondary) => {
    const first = codexUsageWindow(primary);
    const second = codexUsageWindow(secondary);
    if (!first && !second) return;
    const snapshot = { ...(first ? { primary: first } : {}), ...(second ? { secondary: second } : {}) };
    // An alias of the plan meter is not a separate allowance.
    if (planSignature && codexRateLimitWindowSignature(snapshot) === planSignature) return;
    const displayName = codexQuotaDisplayName(name, meteredFeature);
    const detailName = String(name || meteredFeature || '').trim();
    const nameDiffers = detailName
      && detailName.replace(/[-_\s]+/g, '').toLowerCase() !== displayName.replace(/\s+/g, '').toLowerCase();
    for (const [key, window] of [['primary', first], ['secondary', second]]) {
      if (!window) continue;
      const period = codexQuotaPeriodSuffix(window, key);
      const label = period ? `${displayName} ${period}` : displayName;
      const signature = `${label}|${window.usedPercent}|${window.resetsAt}`;
      if (seen.has(signature)) continue;
      seen.add(signature);
      windows.push({
        kind: 'named',
        label,
        usedPercent: window.usedPercent,
        resetsAt: window.resetsAt,
        windowMinutes: window.windowDurationMins,
        ...(nameDiffers ? { detail: detailName } : {})
      });
    }
  };

  const byId = codexRateLimitsById(payload);
  for (const [id, snapshot] of Object.entries(byId)) {
    if (String(id).trim().toLowerCase() === 'codex') continue;
    if (!snapshot || typeof snapshot !== 'object' || !hasCodexRateLimitWindows(snapshot)) continue;
    const name = snapshot.limitName || snapshot.limit_name || id;
    const feature = snapshot.meteredFeature || snapshot.metered_feature || '';
    // `rateLimitsByLimitId` also carries per-model views of the plan meter
    // (gpt-5.4, gpt-5.4-mini, ...). Only ids that name a separate allowance are
    // their own window, so a model alias never shows up as a phantom quota.
    if (!CODEX_EXTRA_QUOTA_HINT.test(`${id} ${name} ${feature}`)) continue;
    push(name, feature, snapshot.primary, snapshot.secondary);
  }
  for (const entry of codexAdditionalRateLimits(payload)) {
    const rate = entry.rate_limit || entry.rateLimit || {};
    push(
      entry.limit_name || entry.limitName || '',
      entry.metered_feature || entry.meteredFeature || '',
      rate.primary_window || rate.primary,
      rate.secondary_window || rate.secondary
    );
  }
  const review = payload.code_review_rate_limit || payload.codeReviewRateLimit || null;
  if (review && typeof review === 'object') {
    push('Code review', '', review.primary_window || review.primary, review.secondary_window || review.secondary);
  }
  const individualLimit = payload.individual_limit || payload.individualLimit || null;
  // `spend_control.reached` is a separate signal from the limit's own remaining
  // percentage: it is the hard stop the plan enforces once the month's spend cap
  // is hit, so it is carried onto the window as an explicit exhausted marker
  // rather than being inferred from a rounded percentage.
  const spendControl = payload.spend_control || payload.spendControl || null;
  const spendReached = spendControl && typeof spendControl === 'object'
    && (spendControl.reached === true || spendControl.reached === 'true');
  if (individualLimit && typeof individualLimit === 'object') {
    const remainingPercent = codexNumericValue(individualLimit.remaining_percent ?? individualLimit.remainingPercent);
    const resetsAt = individualLimit.resets_at ?? individualLimit.resetsAt;
    if (remainingPercent !== null || resetsAt !== undefined || spendReached) {
      windows.push({
        kind: 'named',
        label: 'Spend limit Monthly',
        ...(remainingPercent !== null ? { usedPercent: Math.max(0, Math.min(100, 100 - remainingPercent)) } : {}),
        ...(resetsAt !== undefined ? { resetsAt } : {}),
        windowMinutes: 30 * 24 * 60,
        detail: spendReached ? 'individual limit · spend limit reached' : 'individual limit'
      });
    }
  } else if (spendReached) {
    // The cap can be reported without the limit object; still surface the stop so
    // a reached spend control is never silently invisible.
    windows.push({
      kind: 'named',
      label: 'Spend limit Monthly',
      windowMinutes: 30 * 24 * 60,
      detail: 'spend limit reached'
    });
  }
  return windows;
}

// Purchased credits fund usage past the plan windows, so they belong on the card
// as an absolute amount rather than a percentage: the API never reports a
// maximum for the pool. The dedicated `credits` window kind is what both
// renderers already label and format without a meter.
function codexCreditsWindow(payload = {}) {
  const credits = payload.credits ?? payload.creditSnapshot ?? null;
  if (!credits || typeof credits !== 'object') return null;
  const unlimited = credits.unlimited === true;
  const hasCredits = credits.has_credits === true || credits.hasCredits === true;
  const rawBalance = codexNumericValue(credits.balance ?? credits.remaining);
  const amount = rawBalance === null ? null : Math.max(0, Math.floor(rawBalance));
  if (!unlimited && !hasCredits && !(amount > 0)) return null;

  const detail = [];
  if (credits.overage_limit_reached === true || credits.overageLimitReached === true) detail.push('overage limit reached');
  const approx = codexApproxMessages(credits);
  if (approx) detail.push(approx);
  return {
    kind: 'credits',
    metric: 'credits',
    label: 'Credits',
    ...(unlimited ? {} : { remaining: amount }),
    showMeter: false,
    ...(detail.length > 0 ? { detail: detail.join(' · ') } : {})
  };
}

// Codex reports "approximately how many messages fit in the remaining balance"
// as a [min, max] pair. Keep it bounded and only when it says something.
function codexApproxMessages(credits) {
  const local = credits.approx_local_messages ?? credits.approxLocalMessages;
  const cloud = credits.approx_cloud_messages ?? credits.approxCloudMessages;
  const span = (value) => {
    if (!Array.isArray(value) || value.length === 0) return null;
    const numbers = value.map((entry) => codexNumericValue(entry)).filter((entry) => entry !== null && entry > 0);
    if (numbers.length === 0) return null;
    const min = Math.floor(Math.min(...numbers));
    const max = Math.floor(Math.max(...numbers));
    return min === max ? `~${min}` : `~${min}-${max}`;
  };
  const localSpan = span(local);
  const cloudSpan = span(cloud);
  const parts = [];
  if (localSpan) parts.push(`${localSpan} local messages`);
  if (cloudSpan) parts.push(`${cloudSpan} cloud messages`);
  return parts.join(' · ');
}

function unambiguousAlternateCodexRateLimits(rateLimitsById) {
  // Object key order is not a quota-selection contract. Keep agreed window
  // data, but only carry optional metadata when every alternate agrees too.
  // Named allowances (Reserve, Spark, code review) are not plan aliases.
  const candidates = Object.entries(rateLimitsById)
    .filter(([id, snapshot]) => id !== 'codex' && !CODEX_EXTRA_QUOTA_HINT.test(id) && hasCodexRateLimitWindows(snapshot))
    .sort(([left], [right]) => left.localeCompare(right));
  if (candidates.length === 0) return null;
  const signatures = new Set(candidates.map(([, snapshot]) => codexRateLimitWindowSignature(snapshot)));
  if (signatures.size !== 1) return null;

  const snapshots = candidates.map(([, snapshot]) => snapshot);
  const first = snapshots[0];
  const consensus = {
    ...(first.primary ? { primary: first.primary } : {}),
    ...(first.secondary ? { secondary: first.secondary } : {})
  };
  const planTypes = snapshots.map(codexAlternatePlanType);
  const normalizedPlanTypes = new Set(planTypes.map((value) => value?.toLowerCase() || null));
  if (normalizedPlanTypes.size === 1 && planTypes[0]) consensus.planType = planTypes[0];

  const resetCredits = snapshots.map(codexAlternateResetCredits);
  const resetCreditSignatures = new Set(resetCredits.map((value) => JSON.stringify(value)));
  if (resetCreditSignatures.size === 1 && resetCredits[0]) {
    consensus.rateLimitResetCredits = resetCredits[0];
  }
  return consensus;
}

function codexRateLimitSnapshot(payload = {}) {
  const rateLimitsById = codexRateLimitsById(payload);
  const direct = codexDirectRateLimits(payload);
  if (hasCodexRateLimitWindows(rateLimitsById.codex)) return rateLimitsById.codex;
  if (hasCodexRateLimitWindows(direct)) return direct;
  const alternate = unambiguousAlternateCodexRateLimits(rateLimitsById);
  if (alternate) return alternate;
  return rateLimitsById.codex || direct || {};
}

function codexResetCreditsSnapshot(payload = {}) {
  const rateLimits = codexRateLimitSnapshot(payload);
  return payload.rateLimitResetCredits
    || payload.rate_limit_reset_credits
    || rateLimits.rateLimitResetCredits
    || rateLimits.rate_limit_reset_credits
    || null;
}

module.exports = {
  codexUsageWindow,
  codexWindowKind,
  hasCodexRateLimitWindows,
  codexRateLimitsById,
  codexDirectRateLimits,
  codexAdditionalRateLimits,
  codexNamedQuotaWindows,
  codexCreditsWindow,
  codexRateLimitSnapshot,
  codexResetCreditsSnapshot
};
