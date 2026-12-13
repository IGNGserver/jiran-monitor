export function modelControls({ disabled, title, compareMode, expanded, rowCount, escapeHtml, tr }) {
  const choices = [['compact', 'analysis.compactColumns'], ['full', 'analysis.fullColumns']];
  const value = expanded ? 'full' : 'compact';
  return `<label class="model-compare-toggle" for="modelCompare">
    <span id="modelCompareLabel">${title}</span>
    <fluent-switch id="modelCompare" name="modelCompare" role="switch" aria-labelledby="modelCompareLabel"${compareMode ? ' checked' : ''}${disabled ? ' disabled' : ''}></fluent-switch>
  </label>
  <fluent-radio-group class="mode-toggle-group" name="modelColumns" value="${value}" orientation="horizontal" aria-label="${escapeHtml(tr('analysis.modelColumns'))}"${rowCount ? '' : ' disabled'}>
    ${choices.map(([id, key]) => `<label class="mode-toggle${value === id ? ' selected' : ''}" for="model-${id}">
      <fluent-radio id="model-${id}" value="${id}" aria-labelledby="model-${id}-label"${value === id ? ' checked' : ''}></fluent-radio>
      <span id="model-${id}-label">${escapeHtml(tr(key))}</span>
    </label>`).join('')}
  </fluent-radio-group>`;
}
