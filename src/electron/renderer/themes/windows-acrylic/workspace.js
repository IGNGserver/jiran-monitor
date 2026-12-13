// Windows 10 Fluent Design runtime layer for Acrylic:
// 1. NavigationView 48px compact toggle + overlay acrylic expansion + animated sync expander
// 2. Win10 sharp 4px x 24px selection indicator transitions (no Win11 elastic pill stretch)
// 3. Reveal Highlight 2.0 (proximity border spillover + surface-aware ambient fill + press burst)
// 4. User-initiated Win10 Fluent Motion transitions (Settings sections / Drill-In / Slide / Details / Charts)
// 5. Embedded Win10 CalendarView for custom date ranges + sharp Acrylic collapsed tooltips
//
// Never replays transitions on silent SSE/collector data refreshes and detaches all
// pointer work when hidden, inactive, solid-fallback, high-contrast or reduced-motion.

const WIN10_DECELERATE = 'cubic-bezier(0.1, 0.9, 0.2, 1)';
const REVEAL_PROXIMITY_PX = 128;

const SYNC_ICON_SVG = '<svg class="ui-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13 7.5A5 5 0 0 0 4.3 4.2M3 8.5a5 5 0 0 0 8.7 3.3"/><path d="M3.5 2v2.5H6M12.5 14v-2.5H10"/></svg>';
const CHEVRON_DOWN_SVG = '<svg class="ui-icon" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.25 4.25 6 8l3.75-3.75"/></svg>';

const REVEAL_ITEM_SELECTOR = [
  '.acrylic-menu',
  '.nav-btn',
  '.acrylic-sync-toggle',
  '.period-tabs .choice-option',
  '.seg .choice-option',
  '.mode-toggle',
  'fluent-dropdown',
  '.page-commands fluent-button',
  '#customRangeBtn',
  '.filter-trigger-btn',
  '.panel-head-action',
  '.settings-section-link',
  '.desktop-settings-body fluent-button',
  '.tool-select-row',
  '.device-list-row',
  '.usage-table-row > summary',
  '.device-status-details > summary',
  '.row-action-menu > summary',
  '.row-action-popover fluent-button',
  '.home-interactive-row',
  '.home-limit-card',
  '.drawer-actions fluent-button',
  '.usage-header-actions fluent-button',
  '.model-toolbar-actions fluent-button'
].join(', ');

const REVEAL_GROUP_SELECTOR = [
  '#navigationPane',
  '.sidebar-foot',
  '#periodTabs',
  '.scope-commandbar',
  '.page-commands',
  '.seg',
  '.mode-toggle-group',
  '.settings-section-nav',
  '.desktop-settings-body',
  '.trends-toolbar',
  '.analysis-filter-grid',
  '.view-toolbar',
  '.tool-select-list',
  '.device-list',
  '.usage-table',
  '.row-action-popover',
  '.home-limits-grid',
  '.stack',
  '.drawer-actions',
  '.popover-body',
  '.drawer-body',
  '.usage-header-actions',
  '.model-toolbar-actions'
].join(', ');

function trackIndicator(group, selector, pseudoElement, enabled) {
  if (!group) return () => {};
  const identity = item => item?.id || item?.htmlFor;
  let previous = identity(group.querySelector(selector));
  let animation;
  const observer = new MutationObserver(() => {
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
    // Classic Win10 crisp deceleration glide (no Win11 elastic scaleY/scaleX pill bulge).
    animation = current.animate([
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: 'none' }
    ], { pseudoElement, duration: vertical ? 180 : 167, easing: WIN10_DECELERATE });
  });
  observer.observe(group, { subtree: true, childList: true, attributeFilter: ['class'] });
  return () => animation?.cancel();
}

function installNavigationView() {
  const app = document.getElementById('app');
  const sidebar = document.getElementById('navigationPane');
  const sourceMenu = document.getElementById('menuToggle');
  if (!app || !sidebar || !sourceMenu || typeof sourceMenu.cloneNode !== 'function') {
    return () => false;
  }

  const compact = matchMedia('(860px < width < 1008px)');
  const wide = matchMedia('(width >= 1008px)');

  let menu = sidebar.querySelector('.acrylic-menu');
  const syncMenuExpanded = () => {
    if (!menu) return;
    const expanded = compact.matches
      ? sidebar.classList.contains('acrylic-expanded')
      : !app.classList.contains('acrylic-collapsed');
    menu.setAttribute('aria-expanded', String(expanded));
  };

  const setExpanded = (open) => {
    sidebar.classList.toggle('acrylic-expanded', open);
    syncMenuExpanded();
  };

  if (!menu) {
    menu = sourceMenu.cloneNode(true);
    menu.removeAttribute('id');
    menu.removeAttribute('title');
    menu.classList.remove('mobile-only');
    menu.classList.add('acrylic-menu');
    const syncLabel = () => {
      const label = sourceMenu.getAttribute('aria-label') || 'Navigation';
      menu.setAttribute('aria-label', label);
    };
    syncLabel();
    sidebar.prepend(menu);
    setExpanded(false);

    menu.addEventListener('click', () => {
      if (compact.matches) {
        setExpanded(!sidebar.classList.contains('acrylic-expanded'));
      } else {
        app.classList.toggle('acrylic-collapsed');
        syncMenuExpanded();
      }
    });
    compact.addEventListener('change', () => setExpanded(false));
    wide.addEventListener?.('change', syncMenuExpanded);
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
    const labelObserver = new MutationObserver(syncLabel);
    labelObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    labelObserver.observe(sourceMenu, { attributes: true, attributeFilter: ['aria-label'] });
  }

  const isCompact = () => {
    if (compact.matches) return !sidebar.classList.contains('acrylic-expanded');
    if (wide.matches) return app.classList.contains('acrylic-collapsed');
    return false;
  };

  // Replace the desktop sync footer header with an accessible, animated Win10
  // NavigationView expander (icon column + rotating chevron + smooth grid-rows collapse).
  const status = document.getElementById('desktopSyncStatus');
  if (status && typeof document.createElement === 'function' && !status.querySelector('.acrylic-sync-toggle')) {
    const head = status.querySelector('.desktop-sync-head');
    const grid = status.querySelector('.desktop-sync-grid');
    if (head && grid) {
      grid.id ||= 'desktopSyncGrid';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'acrylic-sync-toggle';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-controls', grid.id);

      const ico = document.createElement('span');
      ico.className = 'acrylic-sync-ico';
      ico.setAttribute('aria-hidden', 'true');
      ico.innerHTML = SYNC_ICON_SVG;

      const titleSpan = head.querySelector?.('[data-i18n="desktop.sync.title"]');
      if (titleSpan) titleSpan.classList.add('acrylic-sync-title');

      const chevron = document.createElement('span');
      chevron.className = 'acrylic-sync-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.innerHTML = CHEVRON_DOWN_SVG;

      toggle.append(ico, ...(head.childNodes || []), chevron);

      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'acrylic-sync-body';
      const inner = document.createElement('div');
      inner.className = 'acrylic-sync-body-inner';
      inner.append(grid);
      bodyWrap.append(inner);

      status.replaceChildren(toggle, bodyWrap);

      const setSyncOpen = (open) => {
        status.classList.toggle('acrylic-sync-open', open);
        toggle.setAttribute('aria-expanded', String(open));
      };

      toggle.addEventListener('click', () => {
        if (isCompact()) {
          if (compact.matches) setExpanded(true);
          else {
            app.classList.remove('acrylic-collapsed');
            syncMenuExpanded();
          }
          setSyncOpen(true);
          return;
        }
        setSyncOpen(!status.classList.contains('acrylic-sync-open'));
      });
    }
  }

  return isCompact;
}

function installCompactTooltips(sidebar, isCompact) {
  if (!sidebar || typeof document.createElement !== 'function' || typeof document.body?.append !== 'function') return;
  const tip = document.createElement('div');
  tip.className = 'acrylic-tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);

  let timer = null;
  let activeTarget = null;

  function hide() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    activeTarget = null;
    tip.hidden = true;
  }

  function labelFor(target) {
    if (target.classList?.contains('nav-btn')) {
      return target.querySelector?.('.nav-label')?.textContent?.trim() || target.textContent?.trim() || '';
    }
    if (target.classList?.contains('acrylic-sync-toggle')) {
      return target.querySelector?.('.acrylic-sync-title')?.textContent?.trim() || '';
    }
    if (target.classList?.contains('acrylic-menu')) {
      return target.getAttribute?.('aria-label') || '';
    }
    return '';
  }

  function show(target) {
    if (!isCompact() || !target?.isConnected) return hide();
    const text = labelFor(target);
    if (!text) return hide();
    tip.textContent = text;
    tip.hidden = false;
    const rect = target.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const maxTop = (typeof window !== 'undefined' ? window.innerHeight : 800) - tipRect.height - 8;
    const top = Math.max(36, Math.min(maxTop, rect.top + (rect.height - tipRect.height) / 2));
    tip.style.left = `${Math.round(rect.right + 8)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function schedule(target, delay) {
    if (!isCompact()) return hide();
    if (activeTarget === target && !tip.hidden) return;
    hide();
    activeTarget = target;
    if (delay <= 0) {
      show(target);
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (activeTarget === target) show(target);
    }, delay);
  }

  const selector = '.nav-btn, .acrylic-menu, .acrylic-sync-toggle';
  sidebar.addEventListener?.('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const target = event.target?.closest?.(selector);
    if (target) schedule(target, 300);
  });
  sidebar.addEventListener?.('pointerout', (event) => {
    const target = event.target?.closest?.(selector);
    if (target && !target.contains?.(event.relatedTarget)) hide();
  });
  sidebar.addEventListener?.('focusin', (event) => {
    const target = event.target?.closest?.(selector);
    if (target && target.matches?.(':focus-visible')) schedule(target, 0);
  });
  sidebar.addEventListener?.('focusout', hide);
  sidebar.addEventListener?.('pointerdown', hide);
  sidebar.addEventListener?.('scroll', hide, { passive: true });
}

function installAcrylicCalendar(installRangeCalendar) {
  if (typeof installRangeCalendar !== 'function') return;
  const range = document.getElementById('rangePopover');
  if (!range || range.querySelector?.('.range-calendar')) return;
  const refresh = installRangeCalendar(range);
  if (typeof refresh !== 'function') return;
  const observer = new MutationObserver(() => {
    if (!range.classList?.contains('hidden')) refresh();
  });
  observer.observe(range, { attributes: true, attributeFilter: ['class', 'aria-hidden'] });
}

function installPageTransitions(enabled) {
  const content = document.getElementById('content');
  if (!content || typeof content.querySelectorAll !== 'function') return () => {};
  let pending = null;
  let lastUsageTabIndex = 0;
  let previousSettingsLinkRect = null;
  let sameSettingsSection = false;
  const animations = new Set();

  function cancelAll() {
    for (const anim of animations) anim.cancel();
    animations.clear();
  }

  function arm(kind, extra = {}) {
    pending = { kind, ...extra, until: Date.now() + 800 };
  }

  function runAnimation(el, keyframes, duration, options = {}) {
    if (!el || typeof el.animate !== 'function') return;
    const anim = el.animate(keyframes, { duration, easing: WIN10_DECELERATE, ...options });
    animations.add(anim);
    const cleanup = () => animations.delete(anim);
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  }

  function glideIndicator(target, fromRect, duration = 180) {
    if (!target || !fromRect || !target.getClientRects?.().length) return;
    const toRect = target.getBoundingClientRect();
    const dx = fromRect.left - toRect.left;
    const dy = fromRect.top - toRect.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    runAnimation(target, [
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: 'none' }
    ], duration, { pseudoElement: '::before' });
  }

  function captureActiveSettingsRect(target) {
    const link = target?.closest?.('.settings-section-link');
    if (!link) return;
    const nav = link.closest?.('.settings-section-nav');
    const current = nav?.querySelector?.('.settings-section-link[aria-current]');
    sameSettingsSection = Boolean(current && current === link);
    previousSettingsLinkRect = current && current !== link && current.getClientRects?.().length
      ? current.getBoundingClientRect()
      : null;
  }

  content.addEventListener?.('pointerdown', (event) => captureActiveSettingsRect(event.target), true);
  content.addEventListener?.('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') captureActiveSettingsRect(event.target);
  }, true);

  // Settings section rail switches toggle `section.hidden` without mutating `#content` childList,
  // so animate both the revealed section and the 4px x 24px rail indicator directly on the event.
  content.addEventListener?.('settings-section-change', (event) => {
    const fromRect = previousSettingsLinkRect;
    const unchanged = sameSettingsSection;
    previousSettingsLinkRect = null;
    sameSettingsSection = false;
    if (unchanged || !enabled()) return;
    cancelAll();
    const section = event.target;
    runAnimation(section, [
      { opacity: 0, transform: 'translateY(14px)' },
      { opacity: 1, transform: 'none' }
    ], 200);
    const activeLink = content.querySelector?.('.settings-section-link[aria-current]');
    glideIndicator(activeLink, fromRect, 180);
  });

  // Hub sync mode toggle & Trends metric/filter chart transitions.
  content.addEventListener?.('change', (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('fluent-radio-group[name="hubMode"]')) {
      arm('hub-mode');
      return;
    }
    if (target.matches?.('[data-trends-setting], [data-trends-device]')) {
      if (!enabled()) return;
      const chart = content.querySelector?.('.trend-plot .chart-svg');
      if (!chart || typeof chart.querySelectorAll !== 'function') return;
      const bars = chart.querySelectorAll('.chart-bar');
      const heights = bars.length > 90 ? null : new Map([...bars].map((bar) => {
        const box = bar.getBBox?.();
        return box ? [box.x, box.height] : [0, 0];
      }));
      requestAnimationFrame(() => {
        if (!enabled()) return;
        const next = content.querySelector?.('.trend-plot .chart-svg');
        if (!next || next === chart) return;
        const nextBars = next.querySelectorAll?.('.chart-bar') || [];
        if (!heights || nextBars.length > 90) {
          runAnimation(next, [{ opacity: 0.4 }, { opacity: 1 }], 220);
          return;
        }
        for (const bar of nextBars) {
          const box = bar.getBBox?.();
          if (!box) continue;
          const scale = (heights.get(box.x) || 0) / Math.max(1, box.height);
          runAnimation(bar, [{ transform: `scaleY(${scale})` }, { transform: 'none' }], 220);
        }
      });
    }
  }, true);

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const tab = target.closest('tm-tablist fluent-tab');
    if (tab) {
      if (tab.getAttribute?.('aria-selected') === 'true') return;
      const list = tab.closest('tm-tablist');
      const tabs = list ? [...list.querySelectorAll('fluent-tab')] : [];
      const nextIndex = tabs.indexOf(tab);
      const dir = nextIndex >= lastUsageTabIndex ? 1 : -1;
      if (nextIndex >= 0) lastUsageTabIndex = nextIndex;
      arm('slide', { direction: dir });
      return;
    }
    const toolRow = target.closest('.tool-select-row');
    if (toolRow) {
      if (toolRow.classList?.contains('selected')) return;
      const prev = content.querySelector?.('.tool-select-row.selected');
      const fromRect = prev && prev !== toolRow && prev.getClientRects?.().length ? prev.getBoundingClientRect() : null;
      arm('tool-detail', { fromRect });
      return;
    }
    const deviceRow = target.closest('.device-list-row [data-select-device]');
    if (deviceRow) {
      const row = deviceRow.closest('.device-list-row');
      if (row?.classList?.contains('selected')) return;
      const prev = content.querySelector?.('.device-list-row.selected');
      const fromRect = prev && prev !== row && prev.getClientRects?.().length ? prev.getBoundingClientRect() : null;
      arm('device-detail', { fromRect });
      return;
    }
    if (target.closest('[data-analysis-toggle]')) {
      arm('filter-panel');
      return;
    }
    if (target.closest('[data-select-model], [data-select-session]')) {
      arm('drill-in');
      return;
    }
    if (target.closest('[data-close-model], [data-close-session]')) {
      arm('drill-out');
    }
  }, true);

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
      ], 220);
    } else if (job.kind === 'drill-out') {
      const target = content.querySelector('.usage-tabpanel') || content.firstElementChild;
      runAnimation(target, [
        { opacity: 0, transform: 'scale(1.018)' },
        { opacity: 1, transform: 'none' }
      ], 180);
    } else if (job.kind === 'slide') {
      const panel = content.querySelector('.usage-tabpanel');
      runAnimation(panel, [
        { opacity: 0, transform: `translateX(${(job.direction || 1) * 16}px)` },
        { opacity: 1, transform: 'none' }
      ], 180);
    } else if (job.kind === 'tool-detail') {
      glideIndicator(content.querySelector('.tool-select-row.selected'), job.fromRect, 180);
      const detail = content.querySelector('.tools-layout > .panel:last-child');
      runAnimation(detail, [
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, transform: 'none' }
      ], 180);
    } else if (job.kind === 'device-detail') {
      glideIndicator(content.querySelector('.device-list-row.selected'), job.fromRect, 180);
      const detail = content.querySelector('.devices-layout > .panel:last-child');
      runAnimation(detail, [
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, transform: 'none' }
      ], 180);
    } else if (job.kind === 'filter-panel') {
      const panel = content.querySelector('#analysis-filter-panel:not(.hidden)');
      runAnimation(panel, [
        { opacity: 0, transform: 'translateY(-6px)' },
        { opacity: 1, transform: 'none' }
      ], 167);
    } else if (job.kind === 'hub-mode') {
      const targets = content.querySelectorAll('[data-desktop-group="connection"] .desktop-settings-body > :not(.mode-toggle-group)');
      for (const el of targets) {
        runAnimation(el, [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'none' }
        ], 180);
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

export function installAcrylicMotion({ installRangeCalendar } = {}) {
  const root = document.documentElement;
  const body = document.body;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = matchMedia('(forced-colors: active)');

  function enabled() {
    return !document.hidden && !body.hasAttribute('data-window-inactive') && !contrast.matches &&
      root.dataset.motion !== 'reduce' && (root.dataset.motion === 'full' || !reduced.matches);
  }

  const isCompact = installNavigationView();
  installCompactTooltips(document.getElementById('navigationPane'), isCompact);
  installAcrylicCalendar(installRangeCalendar);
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
  return () => {
    preferences.disconnect();
    reduced.removeEventListener('change', sync);
    contrast.removeEventListener('change', sync);
    document.removeEventListener('visibilitychange', sync);
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('pointerup', clearPress);
    document.removeEventListener('pointerleave', clearReveal);
    document.removeEventListener('pointercancel', clearReveal);
    document.removeEventListener('scroll', clearReveal, true);
    clearReveal();
    stopNav();
    stopPeriod();
    stopTransitions();
  };
}
