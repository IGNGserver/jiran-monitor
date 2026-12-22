'use strict';

const { normalizeLimitProvider } = require('./limits');

function valueFromAliases(object, aliases) {
  if (!object || typeof object !== 'object') return undefined;
  for (const alias of aliases) {
    if (object[alias] !== undefined && object[alias] !== null) return object[alias];
  }
  return undefined;
}

function claudeUsageWindowUsedPercent(window) {
  const explicit = valueFromAliases(window, ['usedPercent', 'used_percent']);
  if (explicit !== undefined) return explicit;
  const utilization = valueFromAliases(window, ['utilization', 'percent']);
  return utilization;
}

// Temporary: the "Fable only" weekly cap is a limited-time promo (through ~2026-07-07)
// that only appears in the structured `limits[]` array as a `weekly_scoped` entry —
// never as a named top-level field like `seven_day`. Surface just that one scoped
// window; once the promo ends it drops out of `limits[]` and this returns null, so
// the bar self-removes. Safe to delete this helper (and its call site) afterwards.
function claudeFableWeeklyWindow(usage) {
  const limits = Array.isArray(usage?.limits) ? usage.limits : [];
  for (const entry of limits) {
    if (!entry || entry.kind !== 'weekly_scoped') continue;
    const displayName = String(entry.scope?.model?.display_name || '').trim();
    if (!/^fable$/i.test(displayName)) continue;
    return {
      kind: 'weekly',
      label: displayName,
      usedPercent: claudeUsageWindowUsedPercent(entry),
      resetsAt: valueFromAliases(entry, ['resets_at', 'resetsAt'])
    };
  }
  return null;
}

// `spend` amounts are self-describing: `{amount_minor, currency, exponent}`.
function claudeSpendMoney(value) {
  if (!value || typeof value !== 'object') return null;
  const minor = Number(valueFromAliases(value, ['amount_minor', 'amountMinor']));
  if (!Number.isFinite(minor)) return null;
  const exponent = Number(valueFromAliases(value, ['exponent']));
  const scale = Number.isFinite(exponent) ? 10 ** exponent : 100;
  return {
    amount: minor / scale,
    currency: String(valueFromAliases(value, ['currency']) || '').trim().toUpperCase() || null
  };
}

// `extra_usage` carries bare minor-unit numbers plus one shared `decimal_places`.
function claudeExtraUsageMoney(extra, key) {
  const raw = Number(valueFromAliases(extra || {}, [key]));
  if (!Number.isFinite(raw)) return null;
  const places = Number(valueFromAliases(extra || {}, ['decimal_places', 'decimalPlaces']));
  return raw / 10 ** (Number.isFinite(places) && places >= 0 ? places : 2);
}

// Gate on the enable flags, never on "is there a value": a credits-off account
// reports used 0, and so does one enabled a minute ago. Also gates the prepaid
// balance request, which is why it is a named helper.
function claudeUsageCreditsEnabled(usage) {
  const spend = valueFromAliases(usage, ['spend']) || null;
  const extra = valueFromAliases(usage, ['extra_usage', 'extraUsage']) || null;
  return spend?.enabled === true
    || valueFromAliases(extra || {}, ['is_enabled', 'isEnabled']) === true;
}

// Usage credits: `spend` and `extra_usage` are the same money in two spellings
// (both report 235/2000 on a live account), so this yields one window. `spend`
// wins because its units are self-describing.
function claudeUsageCreditsWindow(usage) {
  if (!claudeUsageCreditsEnabled(usage)) return null;
  const spend = valueFromAliases(usage, ['spend']) || null;
  const extra = valueFromAliases(usage, ['extra_usage', 'extraUsage']) || null;

  const spendUsed = claudeSpendMoney(spend?.used);
  const spendLimit = claudeSpendMoney(spend?.limit);
  const used = spendUsed ? spendUsed.amount : claudeExtraUsageMoney(extra, 'used_credits');
  if (used === null) return null;
  const limit = spendLimit ? spendLimit.amount : claudeExtraUsageMoney(extra, 'monthly_limit');
  const currency = (spendUsed && spendUsed.currency)
    || String(valueFromAliases(extra || {}, ['currency']) || 'USD').trim().toUpperCase();

  return {
    kind: 'billing',
    // `spend` is the machine-readable role: a `billing` window alone cannot be
    // told apart from the Balance window, and renderers must not key off a
    // display label. Headline is money already consumed, not money remaining.
    metric: 'spend',
    label: 'Usage credits',
    used,
    // A null limit means "no monthly cap". No percentage is passed in either
    // case: `percentFromWindow` derives it from used/limit when a limit exists,
    // and `spend.percent` must never be forwarded — it reports 0, not null,
    // when unlimited, which would paint a 0% meter over real spending.
    limit,
    currency,
    showMeter: limit !== null
  };
}

function mapClaudeUsageToProvider(usage, meta = {}) {
  const windows = [];
  const session = valueFromAliases(usage, ['five_hour', 'fiveHour']);
  const weekly = valueFromAliases(usage, ['seven_day', 'sevenDay']);
  if (session) {
    windows.push({
      kind: 'session',
      usedPercent: claudeUsageWindowUsedPercent(session),
      resetsAt: valueFromAliases(session, ['resets_at', 'resetsAt'])
    });
  }
  if (weekly) {
    windows.push({
      kind: 'weekly',
      usedPercent: claudeUsageWindowUsedPercent(weekly),
      resetsAt: valueFromAliases(weekly, ['resets_at', 'resetsAt'])
    });
  }
  const fableWeekly = claudeFableWeeklyWindow(usage);
  if (fableWeekly) windows.push(fableWeekly);
  const usageCredits = claudeUsageCreditsWindow(usage);
  if (usageCredits) windows.push(usageCredits);
  return normalizeLimitProvider({
    provider: 'claude',
    accountKey: meta.accountKey || '',
    accountLabel: meta.accountLabel || '',
    accountName: meta.accountName || '',
    accountEmail: meta.accountEmail || '',
    source: meta.source || 'oauth',
    status: 'ok',
    updatedAt: meta.updatedAt,
    windows
  });
}

module.exports = { claudeUsageCreditsEnabled, mapClaudeUsageToProvider };
