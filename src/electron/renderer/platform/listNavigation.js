import { dispatchAction } from '../../../shared-ui/core/presentation.js';

export function installListNavigation() {
  const content = document.getElementById('content');
  const narrow = matchMedia('(width <= 640px)');
  const main = document.querySelector('.main');
  const offsets = new Map();
  function activate(event) {
    if (!narrow.matches) return;
    const back = event.target.closest('[data-list-back]');
    const row = event.target.closest('[data-select-tool], [data-select-device]');
    if (!row && !back) return;
    // One dispatch per click, including keyboard activation. The selected key
    // stays in shared preferences so resizing alone never changes the route.
    event.stopPropagation();
    const tool = back ? back.dataset.listBack === 'tool' : row.hasAttribute('data-select-tool');
    const key = tool ? 'selectTool' : 'selectDevice';
    const selector = tool ? '[data-select-tool]' : '[data-select-device]';
    if (row) offsets.set(key, main.scrollTop);
    const previous = back && content.querySelector(selector + '.selected, .selected > ' + selector)?.dataset[key];
    dispatchAction('selectListRow', { [key]: row?.dataset[key] || '' });
    if (back) {
      main.scrollTop = offsets.get(key) || 0;
      const rows = [...content.querySelectorAll(selector)];
      const target = rows.find(item => item.dataset[key] === previous) || rows[0];
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    } else {
      main.scrollTop = 0;
      content.querySelector('[data-list-back]')?.focus({ preventScroll: true });
    }
  }
  content.addEventListener('click', activate, true);
  content.addEventListener('keydown', moveSelection);
  return () => {
    content.removeEventListener('click', activate, true);
    content.removeEventListener('keydown', moveSelection);
  };
}

function moveSelection(event) {
  if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
  const row = event.target.closest('[data-select-tool], [data-select-device]');
  if (!row) return;
  const selector = row.hasAttribute('data-select-tool') ? '[data-select-tool]' : '[data-select-device]';
  const content = event.currentTarget;
  const list = [...content.querySelectorAll(selector)];
  const index = list.indexOf(row);
  const next = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: list.length - 1 };
  if (!Object.hasOwn(next, event.key)) return;
  event.preventDefault();
  const item = list[next[event.key]];
  if (!item || item === row) return;
  if (matchMedia('(width <= 640px)').matches) return item.focus();
  dispatchAction('selectListRow', item.dataset);
  // The shared selection handler may replace the entire list.
  content.querySelectorAll(selector)[next[event.key]]?.focus();
}
