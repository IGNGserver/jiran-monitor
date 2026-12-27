// The reset instant belongs to the window which supplied the visible meter.
// Expose it to every host even when the compact card omits the secondary line.
export function quotaSummary(card, provider, hint) {
  const remaining = card.lowestRemaining;
  const reset = !hint && !card.stale && remaining != null
    ? card.windows?.find(w => w.showMeter !== false && w.remaining === remaining)?.resetsAt
    : null;
  const label = card.isReported ? `${provider} · ${card.reportingSourceName}` : provider;
  return { provider: label, duplicate: label === card.name, reset, detail: hint || card.plan || '' };
}

export function reportedAmount(card) {
  if (!card.isReported || card.lowestRemaining != null) return '';
  return card.windows.find(window => window.kind === 'balance')?.value
    || card.windows.find(window => window.kind === 'credits')?.value || '';
}
