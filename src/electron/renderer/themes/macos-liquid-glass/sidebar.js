import { installDataMenu } from './dataMenu.js';
import { t } from '../../../../shared-ui/core/i18n.js';
import { installGlassToolbar } from './toolbar.js';

export function observeLiquidGlassSidebar(bridge, own, showFilter, controls, prefs) {
  const body = document.body;
  const sidebar = document.getElementById('navigationPane');
  const nav = document.getElementById('primaryNav');
  const compact = window.matchMedia('(max-width: 860px)');
  const opaque = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const refresh = document.getElementById('refreshBtn');
  const scrim = document.getElementById('navScrim');
  function controlsAvailable({ reopeningDrawer = false } = {}) {
    const surfacePhase = document.documentElement.dataset.surfaceTransition;
    if (surfacePhase === 'leaving' || surfacePhase === 'entering' || surfacePhase === 'revealing') return false;
    if (document.documentElement.hasAttribute('data-theme-veil')) return false;
    if (refresh.closest('[inert]:not([data-native-owner])')) return false;
    // Inert and aria-hidden change immediately. The scrim and dialogs can
    // still paint over the window until their discrete display transition ends.
    // Opening the same drawer can reverse its own dismissal. Keep the
    // native controls underneath blocked through the entire transition.
    if (compact.matches && scrim?.getClientRects().length &&
        !(reopeningDrawer && scrim.classList.contains('hidden'))) return false;
    return Array.from(document.querySelectorAll('[aria-modal="true"]')).every(dialog => {
      if (dialog.matches('#rangePopover[data-native-pending]')) return true;
      if (!dialog.closest('[hidden], .hidden, [aria-hidden="true"]')) return false;
      return !dialog.getClientRects().length;
    });
  }
  // A compact drawer is modal. A wide sidebar is a window-local preference
  // and must never set nav-open or make the reading pane inert.
  const toggle = document.getElementById('menuToggle');
  let collapsed = false;
  function syncToggle() {
    const hidden = !compact.matches && collapsed;
    body.toggleAttribute('data-sidebar-collapsed', hidden);
    const expanded = compact.matches ? body.classList.contains('nav-open') : !hidden;
    const key = expanded ? 'nav.hideSidebar' : 'nav.showSidebar';
    const label = t(document.documentElement.lang, key);
    if (toggle.getAttribute('aria-expanded') !== String(expanded)) toggle.setAttribute('aria-expanded', String(expanded));
    if (toggle.getAttribute('aria-label') !== label) toggle.setAttribute('aria-label', label);
    if (toggle.title !== label) toggle.title = label;
    if (toggle.dataset.i18nAria !== key) toggle.dataset.i18nAria = key;
  }

  function toggleSidebar({ fromNativeButton = false } = {}) {
    if (compact.matches || !controlsAvailable()) return;
    // AppKit clicks don't change Chromium's last focused link. Keep the
    // native button mounted, even if that link still has a keyboard ring.
    const active = document.activeElement;
    if (!fromNativeButton && sidebar.contains(active) && active.matches(':focus-visible')) {
      toggle.inert = false;
      toggle.focus({ preventScroll: true });
    }
    collapsed = !collapsed;
    syncToggle();
    reportToolbar.syncImmediate();
    void reportLayout();
  }
  function onClick(event) {
    if (compact.matches) return;
    event.stopImmediatePropagation();
    toggleSidebar();
  }
  function onShortcut(event) {
    if (event.defaultPrevented || event.isComposing || !event.metaKey || !event.ctrlKey
      || event.altKey || event.shiftKey || event.code !== 'KeyS' || compact.matches
      || !controlsAvailable() || document.querySelector(':popover-open, .row-action-menu[open]')) return;
    event.preventDefault();
    if (!event.repeat) toggleSidebar();
  }
  toggle.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onShortcut);
  const toggleObserver = new MutationObserver(() => {
    if (compact.matches) void reportLayout();
    else syncToggle();
  });
  toggleObserver.observe(toggle, { attributes: true, attributeFilter: ['aria-expanded'] });
  own(() => {
    toggleObserver.disconnect();
    toggle.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onShortcut);
    body.removeAttribute('data-sidebar-collapsed');
  });
  const reportToolbar = installGlassToolbar(bridge, controlsAvailable, own, showFilter, controls, prefs, toggleSidebar);

  function syncNavScrollEdges() {
    if (!nav) return;
    nav.toggleAttribute('data-scrolled-top', nav.scrollTop > 1);
    nav.toggleAttribute('data-scrolled-bottom', nav.scrollTop + nav.clientHeight < nav.scrollHeight - 1);
  }

  let lastLayout;
  let revision = 0;

  function reportLayout(force = false) {
    if (body.dataset.windowSurface !== 'liquid-glass') return Promise.resolve(false);
    if (document.documentElement.dataset.surfaceTransition === 'leaving') return Promise.resolve(false);
    syncToggle();
    syncNavScrollEdges();
    let bounds = null;
    if (!collapsed && !compact.matches && !opaque.matches) {
      const { x, y, width, height } = sidebar.getBoundingClientRect();
      const radius = Number.parseFloat(getComputedStyle(sidebar).borderTopLeftRadius);
      bounds = { x, y, width, height, radius };
    } else {
      body.removeAttribute('data-native-glass-sidebar');
      body.removeAttribute('data-native-glass-sidebar-mode');
    }

    const toolbarSync = reportToolbar(force === true);
    const expanded = toggle.getAttribute('aria-expanded') === 'true';
    const layout = JSON.stringify([bounds, document.documentElement.lang, expanded]);
    if (force !== true && layout === lastLayout) return Promise.resolve(toolbarSync);
    const request = ++revision;
    lastLayout = layout;
    const sidebarSync = Promise.resolve(bridge.setLiquidGlassSidebar(bounds, expanded)).then((attached) => {
      if (request !== revision) return false;
      const isAttached = Boolean(attached?.sidebar);
      body.toggleAttribute('data-native-glass-sidebar', isAttached);
      if (isAttached && typeof attached.mode === 'string' && attached.mode) {
        body.dataset.nativeGlassSidebarMode = attached.mode;
      } else {
        body.removeAttribute('data-native-glass-sidebar-mode');
      }
      return isAttached;
    }).catch(() => {
      if (request !== revision) return false;
      body.removeAttribute('data-native-glass-sidebar');
      body.removeAttribute('data-native-glass-sidebar-mode');
      lastLayout = undefined;
      return false;
    });
    return Promise.all([sidebarSync, toolbarSync]).then(([attached]) => attached);
  }

  const observer = new MutationObserver(reportLayout);
  const overlayObserver = new MutationObserver(() => {
    reportToolbar();
  });
  overlayObserver.observe(document.querySelector('.main'), { attributes: true, attributeFilter: ['inert'] });
  overlayObserver.observe(document.getElementById('content'), {
    subtree: true, childList: true, attributes: true, attributeFilter: ['aria-modal', 'aria-hidden']
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang', 'data-surface-transition', 'data-theme-veil']
  });
  for (const id of ['rangePopover', 'settingsDrawer', 'app']) {
    observer.observe(document.getElementById(id), { attributes: true, attributeFilter: ['aria-hidden', 'inert', 'data-native-pending'] });
  }
  observer.observe(document.getElementById('content'), { childList: true });
  const size = new ResizeObserver(entries => {
    // Expanding sync details or switching to the rail can clip a link that
    // already has focus. A second focus() on the same link won't reveal it.
    const active = document.activeElement;
    if (nav?.contains(active) && entries.some(entry => entry.target === nav)
      && nav.scrollHeight > nav.clientHeight) {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest', behavior: 'instant' });
    }
    reportLayout();
  });
  size.observe(sidebar);
  if (nav) {
    size.observe(nav);
    nav.addEventListener('scroll', syncNavScrollEdges, { passive: true });
  }
  own(() => {
    revision++;
    size.disconnect();
    observer.disconnect();
    overlayObserver.disconnect();
    if (nav) {
      nav.removeEventListener('scroll', syncNavScrollEdges);
      nav.removeAttribute('data-scrolled-top');
      nav.removeAttribute('data-scrolled-bottom');
    }
    body.removeAttribute('data-native-glass-sidebar-mode');
  });
  function onWindowFocus() {
    // A focus change doesn't move a mounted sidebar. Only bypass the normal
    // geometry checks when a previous native attachment needs another try.
    const missingSidebar = !collapsed && !compact.matches && !opaque.matches
      && !body.hasAttribute('data-native-glass-sidebar');
    reportLayout(missingSidebar || reportToolbar.needsRetry());
  }
  document.addEventListener('visibilitychange', reportLayout);
  window.addEventListener('resize', reportLayout);
  window.addEventListener('focus', onWindowFocus);
  own(() => {
    document.removeEventListener('visibilitychange', reportLayout);
    window.removeEventListener('resize', reportLayout);
    window.removeEventListener('focus', onWindowFocus);
  });
  compact.addEventListener('change', () => reportLayout());
  opaque.addEventListener('change', () => reportLayout(true));
  reportLayout.syncToolbar = (force = true) => reportToolbar(force);
  const publishMenu = bridge.setDataMenu && installDataMenu(bridge, controls, controlsAvailable, own);
  reportLayout.syncToolbarImmediate = meta => {
    reportToolbar.syncImmediate(meta);
    publishMenu?.(meta?.view);
  };
  return reportLayout;
}
