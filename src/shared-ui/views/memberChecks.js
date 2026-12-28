import { appState, escapeHtml as esc, settingsOptionList } from '../core/viewContext.js';
import { memberCards } from '../core/memberChecks.js';

function renderResult(result) {
  if (!result) return '';
  return `<div class="member-result" data-tone="${esc(result.tone)}" role="status" aria-atomic="true">
    <strong class="member-score">${esc(result.score)}</strong>
    <div class="member-conclusion">
      <p>${esc(result.context)}</p>
      <strong>${esc(result.title)}</strong>
      <p>${esc(result.detail)}</p>
    </div>
    <dl>${result.subjects.map(({ title, value }) =>
      `<div><dt>${esc(title)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>
  </div>`;
}

export function renderMemberChecks() {
  const cards = memberCards(appState());
  return '<div class="member-checks">' + cards.map((card, index) => {
    const fields = (card.settings || []).map(field => `<label class="field"><span>${esc(field.title)}</span>
      <fluent-dropdown id="member-${field.id}" data-member-choice="${field.id}">${settingsOptionList(
        field.items.map(item => [item.value, item.title]), field.selected)}</fluent-dropdown></label>`).join('');
    const metrics = (card.metrics || []).map(([key, value]) =>
      `<div><dt>${esc(key)}</dt><dd>${esc(value)}</dd></div>`).join('');
    const rows = (card.rows || []).map(row => `<li${row.warn ? ' class="member-attention"' : ''}>
      <div${row.verdict ? ' class="member-grade"' : ''}><span>${esc(row.verdict || row.title)}</span><strong>${esc(row.value)}</strong></div>
      ${row.verdict ? `<small>${esc(row.title)}</small>` : ''}
      ${row.sub ? `<small>${esc(row.sub)}</small>` : ''}</li>`).join('');
    const buttons = (card.buttons || []).map(item =>
      `<fluent-button type="button" appearance="${item.primary ? 'primary' : 'outline'}" data-member-action="${item.action}">${esc(item.title)}</fluent-button>`).join('');
    return `<div class="member-section" data-member-section="${index}">
      ${renderResult(card.result)}
      ${index ? `<h3>${esc(card.title)}</h3>` : ''}<p>${esc(card.note)}</p>
      ${fields ? `<div class="member-fields">${fields}</div>` : ''}
      ${metrics ? `<dl class="member-metrics">${metrics}</dl>` : ''}
      ${rows ? `<ul class="member-list">${rows}</ul>` : ''}
      ${card.hint ? `<p>${esc(card.hint)}</p>` : ''}
      ${buttons ? `<div class="member-actions">${buttons}</div>` : ''}
    </div>`;
  }).join('') + '</div>';
}
