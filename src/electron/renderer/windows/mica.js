// Adapt the persistent desktop shell only. The shared renderer owns all
// labels, live channel states, selected links and keyboard navigation.
export function installMicaWorkspace() {
  installDetailPane();
  followSelection(document.getElementById('primaryNav'), '.nav-btn.active', '::before');
  followSelection(document.getElementById('periodTabs'), '.choice-option.selected', '::after');
  installMetricTransition();
  const sidebar = document.getElementById('navigationPane');
  const compact = window.matchMedia('(860px < width < 1008px)');
  const menu = document.getElementById('menuToggle').cloneNode(true);
  menu.removeAttribute('id');
  menu.classList.remove('mobile-only');
  menu.classList.add('mica-menu');
  sidebar.prepend(menu);

  function expand(open) {
    sidebar.classList.toggle('mica-expanded', open);
    menu.setAttribute('aria-expanded', String(open));
  }
  expand(false);
  menu.addEventListener('click', () => expand(!sidebar.classList.contains('mica-expanded')));
  compact.addEventListener('change', () => expand(false));
  sidebar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sidebar.classList.contains('mica-expanded')) {
      expand(false);
      menu.focus();
    }
  });
  sidebar.addEventListener('click', (event) => {
    if (event.target.closest('.nav-btn')) expand(false);
  });
  const closeOutside = (event) => {
    if (sidebar.classList.contains('mica-expanded') && !sidebar.contains(event.target)) expand(false);
  };
  document.addEventListener('pointerdown', closeOutside);
  document.addEventListener('focusin', closeOutside);

  const status = document.getElementById('desktopSyncStatus');
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  const head = status.querySelector('.desktop-sync-head');
  summary.className = head.className;
  summary.append(...head.childNodes);
  details.append(summary, status.querySelector('.desktop-sync-grid'));
  status.replaceChildren(details);
}

// Native dialog handles modality and focus containment. Since the shared
// renderer replaces the list on navigation, restore focus by record identity.
function installDetailPane() {
  const content = document.getElementById('content');
  let restore;
  content.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-select-model], [data-select-session]');
    if (!trigger) return;
    const attr = trigger.hasAttribute('data-select-model') ? 'data-select-model' : 'data-select-session';
    restore = `[${attr}="${CSS.escape(trigger.getAttribute(attr))}"]`;
  }, true);

  const observer = new MutationObserver(() => {
    const pane = content.querySelector('.usage-detail-pane');
    if (pane?.open) return;
    if (!pane) {
      if (restore) content.querySelector(restore)?.focus({ preventScroll: true });
      restore = null;
      return;
    }
    const back = pane.querySelector('[data-close-model], [data-close-session]');
    pane.addEventListener('cancel', (event) => {
      event.preventDefault();
      back.click();
    });
    pane.addEventListener('click', (event) => {
      if (event.target === pane && event.clientX < pane.getBoundingClientRect().left) back.click();
    });
    pane.showModal();
  });
  observer.observe(content, { childList: true });
}

// Navigation links are replaced on a route change. Look up both endpoints
// in the new layout so a resize, scroll or language switch cannot leave a
// stale coordinate. No extra indicator DOM or per-frame layout listener.
function followSelection(group, selector, pseudoElement) {
  let previous;
  const vertical = group.id === 'primaryNav';
  const update = () => {
    const current = group.querySelector(selector);
    if (!current) return;
    const items = [...group.querySelectorAll(vertical ? '.nav-btn' : '.choice-option')];
    const index = items.indexOf(current);
    if (vertical) {
      for (const link of items) link.title = link.textContent.trim();
    }
    const from = items[previous];
    previous = index;
    if (!from || from === current || !group.getClientRects().length) return;
    const duration = motionTime('durationFast');
    if (!duration) return;
    const a = from.getBoundingClientRect();
    const b = current.getBoundingClientRect();
    const dx = a.left - b.left + (a.width - b.width) / 2;
    const dy = a.top - b.top + (vertical ? (a.height - b.height) / 2 : a.height - b.height);
    current.animate([
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: `translate(${dx * .45}px, ${dy * .45}px) ${vertical ? 'scaleY' : 'scaleX'}(1.6)` },
      { transform: 'none' }
    ], { duration, pseudoElement, easing: 'cubic-bezier(0, 0, 0, 1)' });
  };
  new MutationObserver(update).observe(group, vertical
    ? { childList: true }
    : { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  update();
}

function motionTime(token) {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--' + token)) || 0;
}

// Only an explicit metric switch interpolates the stack heights. Match by
// day slot within the same range. Large ranges use one compositor animation.
function installMetricTransition() {
  const content = document.getElementById('content');
  content.addEventListener('change', (event) => {
    if (!event.target.matches('[data-trends-setting="trendsMetric"]')) return;
    const duration = motionTime('durationGentle');
    const chart = content.querySelector('.trend-plot .chart-svg');
    if (!duration || !chart) return;
    const bars = chart.querySelectorAll('.chart-bar');
    const heights = bars.length > 90 ? null : new Map([...bars].map((bar) => {
      const box = bar.getBBox();
      return [box.x, box.height];
    }));
    requestAnimationFrame(() => {
      const next = content.querySelector('.trend-plot .chart-svg');
      if (!next || next === chart) return;
      const timing = { duration, easing: 'cubic-bezier(0, 0, 0, 1)' };
      const nextBars = next.querySelectorAll('.chart-bar');
      if (!heights || nextBars.length > 90) {
        next.animate([{ opacity: .4 }, { opacity: 1 }], timing);
        return;
      }
      for (const bar of nextBars) {
        const box = bar.getBBox();
        const scale = (heights.get(box.x) || 0) / Math.max(1, box.height);
        bar.animate([{ transform: 'scaleY(' + scale + ')' }, { transform: 'none' }], timing);
      }
    });
  }, true);
}
