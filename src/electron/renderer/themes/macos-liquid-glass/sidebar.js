import { installGlassToolbar } from './toolbar.js';

export function observeLiquidGlassSidebar(bridge, own, showFilter, controls, prefs) {
  const body = document.body;
  const sidebar = document.getElementById('navigationPane');
  const nav = document.getElementById('primaryNav');
  const compact = window.matchMedia('(max-width: 860px)');
  const opaque = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const refresh = document.getElementById('refreshBtn');
  const scrim = document.getElementById('navScrim');
  const splitLayout = () => body.hasAttribute('data-macos27-style');
  function controlsAvailable() {
    const surfacePhase = document.documentElement.dataset.surfaceTransition;
    if (surfacePhase === 'leaving' || surfacePhase === 'entering' || surfacePhase === 'revealing') return false;
    if (document.documentElement.hasAttribute('data-theme-veil')) return false;
    if (refresh.closest('[inert]:not([data-native-owner])')) return false;
    const split = splitLayout();
    // Inert and aria-hidden change immediately. The scrim and dialogs can
    // still paint over the window until their discrete display transition ends.
    if (split && compact.matches && scrim?.getClientRects().length) return false;
    return Array.from(document.querySelectorAll('[aria-modal="true"]')).every(dialog => {
      if (dialog.matches('#rangePopover[data-native-pending]')) return true;
      if (!dialog.closest('[hidden], .hidden, [aria-hidden="true"]')) return false;
      return !split || !dialog.getClientRects().length;
    });
  }
  const reportToolbar = installGlassToolbar(bridge, () => !(splitLayout() && opaque.matches) && controlsAvailable, own, showFilter, controls, prefs);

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
    syncNavScrollEdges();
    let bounds = null;
    if (!compact.matches && !opaque.matches && !body.hasAttribute('data-macos27-style')) {
      const { x, y, width, height } = sidebar.getBoundingClientRect();
      const radius = Number.parseFloat(getComputedStyle(sidebar).borderTopLeftRadius);
      bounds = { x, y, width, height, radius };
    } else {
      body.removeAttribute('data-native-glass-sidebar');
      body.removeAttribute('data-native-glass-sidebar-mode');
    }

    const toolbarSync = reportToolbar(force === true);
    const layout = JSON.stringify([bounds, document.documentElement.lang]);
    if (force !== true && layout === lastLayout) return Promise.resolve(toolbarSync);
    const request = ++revision;
    lastLayout = layout;
    return Promise.resolve(bridge.setLiquidGlassSidebar(bounds)).then((attached) => {
      if (request !== revision) return false;
      const isAttached = Boolean(attached?.sidebar);
      body.toggleAttribute('data-native-glass-sidebar', isAttached);
      if (isAttached && typeof attached.mode === 'string' && attached.mode) {
        body.dataset.nativeGlassSidebarMode = attached.mode;
      } else {
        body.removeAttribute('data-native-glass-sidebar-mode');
      }
      // Removing the glass sidebar also releases the old native toolbar; when
      // newly attached, refresh toolbar slots now that the sidebar is live.
      return Promise.resolve(reportToolbar(true)).then(() => isAttached);
    }).catch(() => {
      if (request !== revision) return false;
      body.removeAttribute('data-native-glass-sidebar');
      body.removeAttribute('data-native-glass-sidebar-mode');
      return false;
    });
  }

  const observer = new MutationObserver(reportLayout);
  const overlayObserver = new MutationObserver(() => {
    if (splitLayout()) reportToolbar();
  });
  overlayObserver.observe(document.querySelector('.main'), { attributes: true, attributeFilter: ['inert'] });
  overlayObserver.observe(document.getElementById('content'), {
    subtree: true, attributes: true, attributeFilter: ['aria-modal', 'aria-hidden']
  });
  observer.observe(body, { childList: true, attributeFilter: ['data-macos27-style'] });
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
    if (splitLayout() && nav?.contains(active) && entries.some(entry => entry.target === nav)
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
  document.addEventListener('visibilitychange', () => reportLayout());
  window.addEventListener('resize', () => reportLayout());
  window.addEventListener('focus', () => reportLayout(true));
  compact.addEventListener('change', () => reportLayout());
  opaque.addEventListener('change', () => {
    // Split navigation is already opaque. Hand off its controls in the
    // preference change frame, without rebuilding the sidebar.
    if (splitLayout()) reportToolbar(true);
    else reportLayout();
  });
  reportLayout.syncToolbar = (force = true) => reportToolbar(force);
  return reportLayout;
}
