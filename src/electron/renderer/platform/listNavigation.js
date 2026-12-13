import { dispatchAction } from '../../../shared-ui/core/presentation.js';

export function installListNavigation() {
  const content = document.getElementById('content');
  content.addEventListener('keydown', moveSelection);
  return () => content.removeEventListener('keydown', moveSelection);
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
  dispatchAction('selectListRow', item.dataset);
  // The shared selection handler may replace the entire list.
  content.querySelectorAll(selector)[next[event.key]]?.focus();
}
