// The calendar edits the date portion of the focused local date-time field.
// The shared range form remains responsible for validation and submission.
import { t } from '../../shared-ui/core/i18n.js';

function dayKey(date) {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-');
}

export function installRangeCalendar(range, { revealDay } = {}) {
  const from = range.querySelector('#rangeFrom');
  const to = range.querySelector('#rangeTo');
  const calendar = document.createElement('div');
  calendar.className = 'range-calendar';
  calendar.innerHTML = `<div class="calendar-head">
    <strong aria-live="polite"></strong>
    <button type="button" data-month="-1">‹</button><button type="button" data-month="1">›</button>
    </div><div class="calendar-days" role="group"></div>`;
  to.closest('label').after(calendar);
  const grid = calendar.querySelector('.calendar-days');
  const title = calendar.querySelector('strong');
  let field = from;
  let cursor = new Date();

  function draw() {
    const locale = document.documentElement.lang || navigator.language;
    const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
    const full = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
    const language = new Intl.Locale(locale);
    const weekStart = (language.getWeekInfo?.() || language.weekInfo)?.firstDay % 7 || 0;
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1, 12);
    const firstColumn = (first.getDay() - weekStart + 7) % 7;
    const lastDay = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
    const today = dayKey(new Date());
    const start = new Date(from.value);
    const end = new Date(to.value);
    const firstKey = start < end ? dayKey(start) : '';
    const lastKey = start < end ? dayKey(new Date(end.getTime() - 1)) : '';
    const caption = month.format(cursor);
    title.textContent = caption;
    grid.setAttribute('aria-label', field.closest('label').querySelector('span').textContent + ' · ' + caption);
    calendar.querySelector('[data-month="-1"]').ariaLabel = t(locale, 'range.previousMonth');
    calendar.querySelector('[data-month="1"]').ariaLabel = t(locale, 'range.nextMonth');
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 7; i++) {
      const label = document.createElement('span');
      label.textContent = weekday.format(new Date(2023, 0, 1 + weekStart + i));
      label.setAttribute('aria-hidden', 'true');
      fragment.append(label);
    }
    for (let day = 1; day <= lastDay; day++) {
      const date = new Date(cursor.getFullYear(), cursor.getMonth(), day, 12);
      const key = dayKey(date);
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.day = key;
      const number = document.createElement('span');
      number.textContent = String(day);
      button.append(number);
      if (key >= firstKey && key <= lastKey) {
        button.dataset.inRange = '';
        const column = (firstColumn + day - 1) % 7;
        if (key === firstKey || day === 1 || column === 0) button.dataset.start = '';
        if (key === lastKey || day === lastDay || column === 6) button.dataset.end = '';
      }
      button.ariaLabel = full.format(date);
      button.setAttribute('aria-pressed', String(key === field.value.slice(0, 10)));
      if (key === today) button.setAttribute('aria-current', 'date');
      button.tabIndex = day === cursor.getDate() ? 0 : -1;
      if (day === 1) button.style.gridColumnStart = String(firstColumn + 1);
      fragment.append(button);
    }
    grid.replaceChildren(fragment);
  }

  function focusDay() {
    const button = grid.querySelector('[tabindex="0"]');
    button.focus({ preventScroll: true });
    revealDay?.(button);
  }

  function edit(input) {
    field = input;
    const date = new Date(field.value);
    cursor = Number.isNaN(date.getTime()) ? new Date() : date;
    range.dataset.calendarField = input.id;
    draw();
  }
  for (const input of [from, to]) {
    input.addEventListener('focus', () => edit(input));
    input.addEventListener('input', () => {
      range.querySelector('#rangeError').classList.add('hidden');
      edit(input);
    });
    input.addEventListener('keydown', event => {
      // Keep keyboard entry in this editor instead of opening a second
      // Chromium calendar on top of the visible month.
      if ((event.altKey && event.key === 'ArrowDown') || event.key === 'F4') {
        event.preventDefault();
        focusDay();
      }
      if (event.key === 'Enter' && !event.isComposing && !event.repeat &&
        !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        range.querySelector('#rangeApply').click();
      }
    });
  }
  calendar.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.month) {
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + Number(button.dataset.month), 1, 12);
      draw();
    } else {
      field.value = button.dataset.day + 'T' + (field.value.split('T')[1] || '00:00');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      focusDay();
    }
  });
  grid.addEventListener('keydown', event => {
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!delta) return;
    event.preventDefault();
    cursor.setDate(cursor.getDate() + delta);
    draw();
    focusDay();
  });
  return () => edit(from);
}
