// The narrow layout owns its drawer, button and focus restoration. Remember
// the wide layout's disclosure while the user resizes or zooms the window.
export function installClassicWorkspace(symbols = {}) {
  for (const [id, png] of Object.entries(symbols)) {
    document.body.style.setProperty('--symbol-' + id, 'url("data:image/png;base64,' + png + '")');
    document.body.setAttribute('data-symbol-' + id, '');
  }
  const app = document.getElementById('app');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'classic-sidebar-toggle';
  toggle.dataset.i18nAria = 'nav.toggleSidebar';
  toggle.title = '';
  toggle.setAttribute('aria-controls', 'navigationPane');
  toggle.setAttribute('aria-expanded', 'true');
  toggle.setAttribute('aria-keyshortcuts', 'Control+Meta+S');
  toggle.addEventListener('click', () => {
    const collapsed = app.toggleAttribute('data-sidebar-collapsed');
    toggle.setAttribute('aria-expanded', String(!collapsed));
  });
  document.querySelector('.topbar-left').prepend(toggle);
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.repeat || !event.ctrlKey || !event.metaKey ||
        event.altKey || event.shiftKey || event.code !== 'KeyS' || !toggle.getClientRects().length ||
        toggle.closest('[inert]') || document.querySelector(':modal, :popover-open')) return;
    event.preventDefault();
    // A keyboard shortcut can hide the link that currently has focus.
    if (document.getElementById('navigationPane').contains(document.activeElement)) toggle.focus();
    toggle.click();
  });

  const content = document.getElementById('content');
  content.addEventListener('keydown', moveSelection);
  content.addEventListener('click', animateTokenMix, true);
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
  item.click();
  // The shared selection handler may replace the entire list.
  content.querySelectorAll(selector)[next[event.key]]?.focus();
}

// Compare by metric, since zero-valued rows are omitted. Only animate an
// explicit change of tool. A live frame never enters this path.
function animateTokenMix(event) {
  const tool = event.target.closest('[data-select-tool][aria-pressed="false"]');
  if (!tool) return;
  const motion = document.documentElement.dataset.motion;
  if (document.hidden || motion === 'reduce' ||
      (motion !== 'full' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  const content = event.currentTarget;
  function metersByMetric() {
    const result = new Map();
    for (const row of content.querySelectorAll('.tools-layout .token-mix-row')) {
      const meter = row.querySelector('.share-meter > span');
      if (meter) result.set(row.querySelector('.token-mix-head > span').textContent, meter);
    }
    return result;
  }
  const previous = metersByMetric();
  requestAnimationFrame(() => {
    const current = content.querySelector('[data-select-tool][aria-pressed="true"]');
    if (tool.isConnected || current?.dataset.selectTool !== tool.dataset.selectTool) return;
    for (const [key, meter] of metersByMetric()) {
      const from = previous.get(key)?.style.width;
      const to = meter.style.width;
      if (from && from !== to) meter.animate([{ width: from }, { width: to }], { duration: 180, easing: 'ease-out' });
    }
  });
}
