'use strict';

const antigravityProbe = require('./antigravityProbe');

function displayPlanWord(word) {
  const raw = String(word || '');
  const lower = raw.toLowerCase();
  if (['ai', 'api', 'cbp', 'gpt', 'k12'].includes(lower)) return lower.toUpperCase();
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function cleanPlanText(text, prefixes = ['claude', 'chatgpt', 'openai']) {
  const raw = String(text || '').trim();
  if (!raw || raw.includes('@')) return '';
  const prefixPattern = prefixes.length > 0 ? new RegExp(`^(?:${prefixes.join('|')})[\\s_-]+`, 'i') : null;
  let clean = raw;
  while (prefixPattern && prefixPattern.test(clean)) clean = clean.replace(prefixPattern, '');
  return clean
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function displayPlanText(raw, maxWords = 3) {
  const words = String(raw || '').split(/\s+/).filter(Boolean);
  const visible = Number.isFinite(maxWords) ? words.slice(0, maxWords) : words;
  return visible.map(displayPlanWord).join(' ');
}

const PLAN_LABEL_ALIASES = {
  free: 'Free',
  plus: 'Plus',
  pro: 'Pro',
  max: 'Max',
  team: 'Team',
  teams: 'Team',
  enterprise: 'Enterprise',
  ultra: 'Ultra'
};

function planLabelFromParts(...parts) {
  const text = parts.map((part) => String(part || '')).find(Boolean) || '';
  const raw = cleanPlanText(text);
  if (!raw || raw.includes('@')) return '';
  if (PLAN_LABEL_ALIASES[raw]) return PLAN_LABEL_ALIASES[raw];
  return displayPlanText(raw);
}

function claudeRateLimitTierLabel(rateLimitTier) {
  const raw = cleanPlanText(rateLimitTier, []);
  if (!raw) return '';
  // `raven` is the internal codename an enterprise tier carries (`default_raven`),
  // not something to render: without it that tier would read as a plan called Raven.
  const words = raw.split(/\s+/).filter((word) => !['default', 'claude', 'ai', 'raven'].includes(word));
  if (words.length === 0) return '';
  return planLabelFromParts(words.join(' '));
}

function claudePlanLabelFromParts(subscriptionType, rateLimitTier) {
  const subscriptionLabel = planLabelFromParts(subscriptionType);
  const tierLabel = claudeRateLimitTierLabel(rateLimitTier);
  if (subscriptionLabel === 'Max' && /^Max\s+(?:5x|20x)$/i.test(tierLabel)) return tierLabel;
  return subscriptionLabel || tierLabel;
}

function codexPlanLabelFromParts(...parts) {
  const text = parts.map((part) => String(part || '').trim()).find(Boolean) || '';
  if (!text || text.includes('@')) return '';
  const exact = {
    pro: 'Pro 20x',
    prolite: 'Pro 5x',
    pro_lite: 'Pro 5x',
    'pro-lite': 'Pro 5x',
    'pro lite': 'Pro 5x'
  };
  const raw = text.toLowerCase();
  if (exact[raw]) return exact[raw];
  const cleaned = cleanPlanText(text, ['codex', 'chatgpt', 'openai']);
  if (!cleaned) return '';
  if (exact[cleaned]) return exact[cleaned];
  const aliases = {
    free: 'Free',
    plus: 'Plus',
    max: 'Max',
    team: 'Team',
    teams: 'Team',
    enterprise: 'Enterprise',
    'enterprise cbp usage based': 'Enterprise',
    'self serve business usage based': 'Business'
  };
  if (aliases[cleaned]) return aliases[cleaned];
  return displayPlanText(cleaned, Infinity);
}

// The quota summary carries no plan metadata; `loadCodeAssist` does. Prefer
// `paidTier.name` (Google AI Pro/Ultra): `currentTier.id` alone reports
// free-tier for paid Google AI accounts, so trusting it would mislabel them.
//
// The paid tier id is finer than its name: both Ultra plans are named "Google
// AI Ultra", and only the id tells the lower `g1-ultra-lite-tier` apart, so a
// known id wins over the name. Unknown ids keep the name.
const ANTIGRAVITY_PAID_TIER_PLANS = Object.freeze({
  'g1-ultra-lite-tier': 'Ultra Lite'
});

function antigravityPlanFromCodeAssist(payload, { hostedDomain = '' } = {}) {
  const paidTier = payload?.paidTier || {};
  const paidTierPlan = ANTIGRAVITY_PAID_TIER_PLANS[String(paidTier.id || '').trim().toLowerCase()];
  if (paidTierPlan) return paidTierPlan;
  const paidName = String(paidTier.name || '').trim();
  if (paidName) return paidName;
  if (String(paidTier.id || '').trim()) return 'Paid';
  const planType = String(payload?.planInfo?.planType || '').trim();
  if (planType) return planType;
  const tierId = String(payload?.currentTier?.id || '').trim();
  if (tierId === 'free-tier') return hostedDomain ? 'Workspace' : 'Free';
  return antigravityProbe.antigravityTierIdLabel(tierId)
    || String(payload?.currentTier?.name || '').trim();
}

function antigravityPlanLabelFromParts(...parts) {
  const text = parts.map((part) => String(part || '').trim()).find(Boolean) || '';
  const raw = cleanPlanText(text, ['google', 'ai']);
  // "Antigravity" is the product name, not a plan level; showing it would make
  // every account's badge read the same.
  if (!raw || raw === 'antigravity' || raw === 'antigravity remote') return '';
  return planLabelFromParts(raw);
}

module.exports = {
  cleanPlanText,
  displayPlanText,
  PLAN_LABEL_ALIASES,
  planLabelFromParts,
  claudePlanLabelFromParts,
  codexPlanLabelFromParts,
  antigravityPlanFromCodeAssist,
  antigravityPlanLabelFromParts
};
