'use strict';

const cursorAuth = require('./cursorAuth');
const cursorProbe = require('./cursorProbe');
const { hashKey } = require('./hashKey');
const { cleanPlanText, displayPlanText } = require('./limitPlanLabels');

function hashCursorAccountKey(account) {
  const seed = account.userId || account.id || 'cursor';
  return hashKey('cursor', seed);
}

function formatCursorMembership(type) {
  if (!type || typeof type !== 'string') return '';
  const raw = type.trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'pro+' || raw === 'pro_plus') return 'Pro+';
  return displayPlanText(cleanPlanText(raw, []), Infinity);
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function percentFromUsedLimit(used, limit) {
  const safeUsed = finiteNumber(used);
  const safeLimit = finiteNumber(limit);
  if (safeUsed === null || safeLimit === null || safeLimit <= 0) return null;
  return Math.max(0, Math.min(100, (safeUsed / safeLimit) * 100));
}

function cursorResetIso(usage) {
  if (!usage.billingCycleEnd) return null;
  const date = new Date(usage.billingCycleEnd);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function cursorBillingWindow(label, fields = {}) {
  return {
    kind: 'billing',
    label,
    ...fields
  };
}

async function fetchCursorLimits(options = {}, deps = {}) {
  const nowMs = (deps.now || Date.now)();
  const updatedAt = new Date(nowMs).toISOString();
  const credentialOrigin = options.cursorManualAccountConfigured === true
    || options.suppressAutoDetectedAccounts === true
    ? 'manual'
    : 'automatic';
  const readActiveAccount = deps.readActiveAccount || cursorAuth.readActiveAccount;
  const probe = deps.probe || cursorProbe.probe;

  // Cursor's usage endpoints are plain HTTP (`cursor.com/api/usage-summary` with a
  // `WorkosCursorSessionToken` cookie), so a Hub account only needs that token —
  // there is no local dependency in the probe itself. Prefer an explicitly
  // supplied token so the Hub never falls back to a dev machine's local cursor.
  const account = options.cursorSessionToken
    ? {
      id: 'hub',
      sessionToken: String(options.cursorSessionToken),
      label: String(options.cursorAccountLabel || '').trim().slice(0, 128) || null
    }
    : readActiveAccount();
  if (!account) {
    return {
      provider: 'cursor',
      accountKey: '',
      accountLabel: '',
      status: 'notConfigured',
      source: 'web',
      credentialOrigin,
      updatedAt,
      windows: []
    };
  }

  const result = await probe(account.sessionToken, deps);
  if (!result.ok) {
    const kind = result.error?.kind === 'unauthorized' ? 'unauthorized' : 'unavailable';
    return {
      provider: 'cursor',
      accountKey: hashCursorAccountKey(account),
      accountLabel: account.label || '',
      status: kind,
      source: 'web',
      credentialOrigin,
      updatedAt,
      windows: []
    };
  }

  const { usage } = result;
  const resetsAt = cursorResetIso(usage);
  const hasRequestUsage = finiteNumber(usage.requestsUsed) !== null
    && finiteNumber(usage.requestsLimit) !== null
    && usage.requestsLimit > 0;
  const totalPercent = hasRequestUsage
    ? percentFromUsedLimit(usage.requestsUsed, usage.requestsLimit)
    : usage.planPercent;
  const windows = [
    cursorBillingWindow('Total', {
      usedPercent: totalPercent,
      used: hasRequestUsage ? usage.requestsUsed : usage.planUsedUsd,
      limit: hasRequestUsage ? usage.requestsLimit : usage.planLimitUsd,
      remaining: hasRequestUsage
        ? Math.max(0, usage.requestsLimit - usage.requestsUsed)
        : usage.planRemainingUsd,
      resetsAt,
      windowMinutes: null,
      resetDescription: usage.membershipType ? `Cursor ${usage.membershipType}` : ''
    })
  ];

  if (finiteNumber(usage.autoPercent) !== null) {
    windows.push(cursorBillingWindow('Auto', {
      usedPercent: usage.autoPercent,
      resetsAt,
      windowMinutes: null
    }));
  }

  if (finiteNumber(usage.apiPercent) !== null) {
    windows.push(cursorBillingWindow('API', {
      usedPercent: usage.apiPercent,
      resetsAt,
      windowMinutes: null
    }));
  }

  if (usage.hasOnDemandUsage || finiteNumber(usage.onDemandLimitUsd) !== null || (finiteNumber(usage.onDemandUsedUsd) !== null && usage.onDemandUsedUsd > 0)) {
    const remaining = finiteNumber(usage.onDemandRemainingUsd)
      ?? (finiteNumber(usage.onDemandLimitUsd) !== null
        ? Math.max(0, usage.onDemandLimitUsd - (finiteNumber(usage.onDemandUsedUsd) || 0))
        : null);
    windows.push(cursorBillingWindow('Credits', {
      usedPercent: finiteNumber(usage.onDemandPercent) ?? percentFromUsedLimit(usage.onDemandUsedUsd, usage.onDemandLimitUsd),
      used: usage.onDemandUsedUsd,
      limit: usage.onDemandLimitUsd,
      remaining,
      resetsAt: null,
      windowMinutes: null,
      resetDescription: '',
      showMeter: false
    }));
  }

  if (usage.hasTeamOnDemandUsage || finiteNumber(usage.teamOnDemandLimitUsd) !== null || (finiteNumber(usage.teamOnDemandUsedUsd) !== null && usage.teamOnDemandUsedUsd > 0)) {
    const remaining = finiteNumber(usage.teamOnDemandRemainingUsd)
      ?? (finiteNumber(usage.teamOnDemandLimitUsd) !== null
        ? Math.max(0, usage.teamOnDemandLimitUsd - (finiteNumber(usage.teamOnDemandUsedUsd) || 0))
        : null);
    windows.push(cursorBillingWindow('Team credits', {
      usedPercent: finiteNumber(usage.teamOnDemandPercent) ?? percentFromUsedLimit(usage.teamOnDemandUsedUsd, usage.teamOnDemandLimitUsd),
      used: usage.teamOnDemandUsedUsd,
      limit: usage.teamOnDemandLimitUsd,
      remaining,
      resetsAt: null,
      windowMinutes: null,
      resetDescription: '',
      showMeter: false
    }));
  }

  if (usage.hasTeamPooledUsage || finiteNumber(usage.teamPooledLimitUsd) !== null || (finiteNumber(usage.teamPooledUsedUsd) !== null && usage.teamPooledUsedUsd > 0)) {
    const remaining = finiteNumber(usage.teamPooledRemainingUsd)
      ?? (finiteNumber(usage.teamPooledLimitUsd) !== null
        ? Math.max(0, usage.teamPooledLimitUsd - (finiteNumber(usage.teamPooledUsedUsd) || 0))
        : null);
    windows.push(cursorBillingWindow('Team pool', {
      usedPercent: finiteNumber(usage.teamPooledPercent) ?? percentFromUsedLimit(usage.teamPooledUsedUsd, usage.teamPooledLimitUsd),
      used: usage.teamPooledUsedUsd,
      limit: usage.teamPooledLimitUsd,
      remaining,
      resetsAt,
      windowMinutes: null,
      resetDescription: 'Shared team usage pool.'
    }));
  }

  return {
    provider: 'cursor',
    accountKey: hashCursorAccountKey(account),
    accountLabel: formatCursorMembership(usage.membershipType) || account.label || '',
    status: 'ok',
    source: 'web',
    credentialOrigin,
    updatedAt,
    windows
  };
}

module.exports = { fetchCursorLimits };
