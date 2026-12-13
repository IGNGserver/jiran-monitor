// Windows 10 Fluent Design runtime layer for Acrylic:
// 1. NavigationView 48px compact toggle + overlay acrylic expansion + quiet sync summary
// 2. Connected Pipe selection indicator animation (NavigationView & Pivot period tabs)
// 3. Reveal Highlight 2.0 (proximity border spillover + hover ambient fill + press burst)
// 4. User-initiated Win10 Fluent Motion transitions (Entrance / Drill-In / Slide)
//
// Never replays transitions on silent SSE/collector data refreshes and detaches all
// pointer work when hidden, inactive, solid-fallback, high-contrast or reduced-motion.

const WIN10_DECELERATE = 'cubic-bezier(0.1, 0.9, 0.2, 1)';
const REVEAL_PROXIMITY_PX = 128;

const REVEAL_ITEM_SELECTOR = [
  '.acrylic-menu',
  '.nav-btn',
  '.period-tabs .choice-option',
  '.page-commands fluent-button',
  '#customRangeBtn',
  '.device-filter fluent-dropdown',
  '.settings-section-link',
  '.tool-select-row',
  '.device-list-row',
  '.home-interactive-row',
  '.home-limit-card',
  '.drawer-actions fluent-button',
  '.usage-header-actions fluent-button',
  '.model-toolbar-actions fluent-button'
].join(', ');

const REVEAL_GROUP_SELECTOR = [
  '#navigationPane',
  '#periodTabs',
  '.scope-commandbar',
  '.page-commands',
  '.settings-section-nav',
  '.tool-select-list',
  '.device-list',
  '.home-limits-grid',
  '.stack',
  '.drawer-actions',
  '.usage-header-actions',
  '.model-toolbar-actions'
].join(', ');

function trackIndicator(group, selector, pseudoElement, enabled) {
  if (!group) return () => {};
  const identity = item => item?.id || item?.htmlFor;
  let previous = identity(group.querySelector(selector));
  let animation;
  const syncTooltips = () => {
    if (group.id !== 'primaryNav' || typeof group.querySelectorAll !== 'function') return;
    for (const link of group.querySelectorAll('.nav-btn')) {
      const label = link.textContent?.trim();
      if (label && link.title !== label) link.title = label;
    }
  };
  syncTooltips();
  const observer = new MutationObserver(() => {
    syncTooltips();
    const current = group.querySelector(selector);
    if (identity(current) === previous) return;
    // Navigation replaces the links. Measure both positions in the new DOM
    // so a resize, scroll or language switch cannot leave stale coordinates.
    const from = previous && document.getElementById(previous)?.closest('.nav-btn, .choice-option');
    previous = identity(current);
    animation?.cancel();
    if (!current || !from || !enabled() || !current.getClientRects().length) return;
    const a = from.getBoundingClientRect();
    const b = current.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    const vertical = pseudoElement === '::before';
    animation = current.animate([
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: `translate(${dx * .38}px, ${dy * .38}px) ${vertical ? 'scaleY(1.75)' : 'scaleX(1.55)'}`, offset: .42 },
      { transform: 'none' }
    ], { pseudoElement, duration: vertical ? 240 : 180, easing: WIN10_DECELERATE });
  });
  observer.observe(group, { subtree: true, childList: true, attributeFilter: ['class'] });
  return () => animation?.cancel();
}

function installNavigationView() {
  const app = document.getElementById('app');
  const sidebar = document.getElementById('navigationPane');
  const sourceMenu = document.getElementById('menuToggle');
  if (!app || !sidebar || !sourceMenu || typeof sourceMenu.cloneNode !== 'function') return;

  if (!sidebar.querySelector('.acrylic-menu')) {
    const compact = matchMedia('(860px < width < 1008px)');
    const menu = sourceMenu.cloneNode(true);
    menu.removeAttribute('id');
    menu.classList.remove('mobile-only');
    menu.classList.add('acrylic-menu');
    const syncLabel = () => {
      const label = sourceMenu.getAttribute('aria-label') || 'Navigation';
      menu.setAttribute('aria-label', label);
      menu.title = label;
    };
    syncLabel();
    sidebar.prepend(menu);

    const setExpanded = (open) => {
      sidebar.classList.toggle('acrylic-expanded', open);
      menu.setAttribute('aria-expanded', String(compact.matches ? open : !app.classList.contains('acrylic-collapsed')));
    };
    setExpanded(false);

    menu.addEventListener('click', () => {
      if (compact.matches) {
        setExpanded(!sidebar.classList.contains('acrylic-expanded'));
      } else {
        const collapsed = app.classList.toggle('acrylic-collapsed');
        menu.setAttribute('aria-expanded', String(!collapsed));
      }
    });
    compact.addEventListener('change', () => setExpanded(false));
    sidebar.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && sidebar.classList.contains('acrylic-expanded')) {
        setExpanded(false);
        menu.focus();
      }
    });
    sidebar.addEventListener('click', (event) => {
      if (event.target?.closest?.('.nav-btn') && sidebar.classList.contains('acrylic-expanded')) {
        setExpanded(false);
      }
    });
    const closeOutside = (event) => {
      if (sidebar.classList.contains('acrylic-expanded') && !sidebar.contains(event.target)) {
        setExpanded(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    new MutationObserver(syncLabel).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  }

  // Keep Desktop Sync status quiet and collapsible inside the Win10 sidebar footer.
  const status = document.getElementById('desktopSyncStatus');
  if (status && typeof document.createElement === 'function' && !status.querySelector(':scope > details')) {
    const head = status.querySelector('.desktop-sync-head');
    const grid = status.querySelector('.desktop-sync-grid');
    if (head && grid) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.className = head.className;
      summary.append(...head.childNodes);
      details.append(summary, grid);
      status.replaceChildren(details);
    }
  }
}

function installPageTransitions(enabled) {
  const content = document.getElementById('content');
  if (!content || typeof content.querySelectorAll !== 'function') return () => {};
  let pending = null;
  let lastUsageTabIndex = 0;
  const animations = new Set();

  function cancelAll() {
    for (const anim of animations) anim.cancel();
    animations.clear();
  }

  function arm(kind, direction = 1) {
    pending = { kind, direction, until: Date.now() + 800 };
  }

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const tab = target.closest('tm-tablist fluent-tab');
    if (tab) {
      const list = tab.closest('tm-tablist');
      const tabs = list ? [...list.querySelectorAll('fluent-tab')] : [];
      const nextIndex = tabs.indexOf(tab);
      const dir = nextIndex >= lastUsageTabIndex ? 1 : -1;
      if (nextIndex >= 0) lastUsageTabIndex = nextIndex;
      arm('slide', dir);
      return;
    }
    if (target.closest('[data-select-model], [data-select-session]')) {
      arm('drill-in');
      return;
    }
    if (target.closest('[data-close-model], [data-close-session]')) {
      arm('drill-out');
      return;
    }
    const navLink = target.closest('#primaryNav .nav-btn, [data-jump-view]');
    if (navLink) {
      const view = navLink.dataset?.view || navLink.dataset?.jumpView;
      if (view === 'usage' || view === 'trends') arm('entrance');
    }
  }, true);

  function runAnimation(el, keyframes, duration) {
    if (!el || typeof el.animate !== 'function') return;
    const anim = el.animate(keyframes, { duration, easing: WIN10_DECELERATE });
    animations.add(anim);
    const cleanup = () => animations.delete(anim);
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  }

  const observer = new MutationObserver(() => {
    if (!pending) return;
    const job = pending;
    pending = null;
    if (!enabled() || Date.now() > job.until) return;
    cancelAll();
    if (job.kind === 'drill-in') {
      const detail = content.querySelector('.model-detail-view, .session-detail-view');
      runAnimation(detail, [
        { opacity: 0, transform: 'scale(0.965)' },
        { opacity: 1, transform: 'none' }
      ], 250);
    } else if (job.kind === 'drill-out') {
      const target = content.querySelector('.usage-tabpanel') || content.firstElementChild;
      runAnimation(target, [
        { opacity: 0, transform: 'scale(1.018)' },
        { opacity: 1, transform: 'none' }
      ], 200);
    } else if (job.kind === 'slide') {
      const panel = content.querySelector('.usage-tabpanel');
      runAnimation(panel, [
        { opacity: 0, transform: `translateX(${job.direction * 16}px)` },
        { opacity: 1, transform: 'none' }
      ], 180);
    } else if (job.kind === 'entrance') {
      // Animate safe children below any anchored tablist so CSS anchor coordinates stay exact.
      const targets = content.querySelectorAll('.usage-tabpanel, .trends-toolbar, .trend-summary, .content > .panel');
      for (const el of targets) {
        runAnimation(el, [
          { opacity: 0, transform: 'translateY(22px)' },
          { opacity: 1, transform: 'none' }
        ], 250);
      }
    }
  });
  observer.observe(content, { childList: true });
  return cancelAll;
}

function boxDistanceSquared(rect, x, y) {
  const right = rect.right ?? (rect.left + (rect.width || 0));
  const bottom = rect.bottom ?? (rect.top + (rect.height || 0));
  const dx = x < rect.left ? rect.left - x : x > right ? x - right : 0;
  const dy = y < rect.top ? rect.top - y : y > bottom ? y - bottom : 0;
  return dx * dx + dy * dy;
}

export function installAcrylicMotion() {
  const root = document.documentElement;
  const body = document.body;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = matchMedia('(forced-colors: active)');

  function enabled() {
    return !document.hidden && !body.hasAttribute('data-window-inactive') && !contrast.matches &&
      root.dataset.motion !== 'reduce' && (root.dataset.motion === 'full' || !reduced.matches);
  }

  installNavigationView();
  const stopNav = trackIndicator(document.getElementById('primaryNav'), '.nav-btn.active', '::before', enabled);
  const stopPeriod = trackIndicator(document.getElementById('periodTabs'), '.choice-option.selected', '::after', enabled);
  const stopTransitions = installPageTransitions(enabled);

  // Reveal Highlight 2.0: group-scoped proximity border illumination + hover fill + press burst.
  let frame = null;
  let activeGroup = null;
  let activeHit = null;
  let pressedTarget = null;
  let pointerX = 0;
  let pointerY = 0;
  const lit = new Set();
  const maxDistSq = REVEAL_PROXIMITY_PX * REVEAL_PROXIMITY_PX;

  function clearPress() {
    if (!pressedTarget) return;
    pressedTarget.removeAttribute('data-reveal-press');
    pressedTarget = null;
  }

  function clearReveal() {
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    clearPress();
    activeGroup = null;
    activeHit = null;
    for (const el of lit) {
      el.removeAttribute('data-reveal');
      el.removeAttribute('data-reveal-near');
    }
    lit.clear();
  }

  function paint() {
    frame = null;
    if (!enabled() || body.hasAttribute('data-window-solid')) return clearReveal();

    const candidates = new Set();
    if (activeHit?.isConnected) candidates.add(activeHit);
    if (activeGroup?.isConnected && typeof activeGroup.querySelectorAll === 'function') {
      for (const item of activeGroup.querySelectorAll(REVEAL_ITEM_SELECTOR)) {
        if (item.isConnected && !item.matches?.('[disabled], [aria-disabled="true"]')) {
          candidates.add(item);
        }
      }
    }
    if (!candidates.size) return clearReveal();

    // Pass 1 (read-only): measure all candidates before any DOM writes.
    const nextMeasurements = [];
    for (const item of candidates) {
      const rect = item.getBoundingClientRect();
      if (item === activeHit || boxDistanceSquared(rect, pointerX, pointerY) <= maxDistSq) {
        nextMeasurements.push([item, rect]);
      }
    }

    // Pass 2 (write-only): update CSS light coordinates and proximity/hover flags.
    const nextLit = new Set();
    for (const [item, rect] of nextMeasurements) {
      nextLit.add(item);
      item.style.setProperty('--reveal-x', (pointerX - rect.left) + 'px');
      item.style.setProperty('--reveal-y', (pointerY - rect.top) + 'px');
      item.toggleAttribute('data-reveal-near', true);
      item.toggleAttribute('data-reveal', item === activeHit);
    }
    for (const prev of lit) {
      if (!nextLit.has(prev)) {
        prev.removeAttribute('data-reveal');
        prev.removeAttribute('data-reveal-near');
      }
    }
    lit.clear();
    for (const item of nextLit) lit.add(item);
  }

  function onPointerMove(event) {
    if (event.pointerType === 'touch') return clearReveal();
    const hit = event.target?.closest?.(REVEAL_ITEM_SELECTOR) || null;
    const validHit = hit && !hit.matches?.('[disabled], [aria-disabled="true"]') ? hit : null;
    const group = event.target?.closest?.(REVEAL_GROUP_SELECTOR) || null;
    if (!validHit && !group) return clearReveal();
    activeHit = validHit;
    activeGroup = group;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function onPointerDown(event) {
    if (event.pointerType === 'touch' || !enabled()) return;
    clearPress();
    const hit = event.target?.closest?.(REVEAL_ITEM_SELECTOR);
    if (!hit || hit.matches?.('[disabled], [aria-disabled="true"]')) return;
    const rect = hit.getBoundingClientRect();
    hit.style.setProperty('--reveal-x', (event.clientX - rect.left) + 'px');
    hit.style.setProperty('--reveal-y', (event.clientY - rect.top) + 'px');
    hit.toggleAttribute('data-reveal-press', true);
    pressedTarget = hit;
  }

  function sync() {
    if (enabled() && !body.hasAttribute('data-window-solid')) {
      document.addEventListener('pointermove', onPointerMove, { passive: true });
      document.addEventListener('pointerdown', onPointerDown, { passive: true });
    } else {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerdown', onPointerDown);
      clearReveal();
      stopNav();
      stopPeriod();
      stopTransitions();
    }
  }

  document.addEventListener('pointerup', clearPress, { passive: true });
  document.addEventListener('pointerleave', clearReveal);
  document.addEventListener('pointercancel', clearReveal);
  document.addEventListener('scroll', clearReveal, true);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  contrast.addEventListener('change', sync);
  const preferences = new MutationObserver(sync);
  preferences.observe(body, { attributeFilter: ['data-window-inactive', 'data-window-solid'] });
  preferences.observe(root, { attributeFilter: ['data-motion'] });
  sync();
}
