import { installGlassToolbar } from './toolbar.js';

export function observeLiquidGlassSidebar(bridge, own, showFilter, controls) {
  const body = document.body;
  const sidebar = document.getElementById('navigationPane');
  const nav = document.getElementById('primaryNav');
  const compact = window.matchMedia('(max-width: 860px)');
  const opaque = window.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const refresh = document.getElementById('refreshBtn');
  function controlsAvailable() {
    const surfacePhase = document.documentElement.dataset.surfaceTransition;
    if (surfacePhase === 'leaving' || surfacePhase === 'entering' || surfacePhase === 'revealing') return false;
    if (document.documentElement.hasAttribute('data-theme-veil')) return false;
    if (refresh.closest('[inert]:not([data-native-owner])')) return false;
    // A closing dialog remains painted during its exit transition.
    return Array.from(document.querySelectorAll('[aria-modal="true"]'))
      .every(dialog => dialog.matches('#rangePopover[data-native-pending]') ||
        dialog.closest('[hidden], .hidden, [aria-hidden="true"]'));
  }
  const reportToolbar = installGlassToolbar(bridge, controlsAvailable, own, showFilter, controls);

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
    if (!compact.matches && !opaque.matches) {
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
  observer.observe(body, { childList: true });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang', 'data-surface-transition', 'data-theme-veil']
  });
  for (const id of ['rangePopover', 'settingsDrawer', 'app']) {
    observer.observe(document.getElementById(id), { attributes: true, attributeFilter: ['aria-hidden', 'inert', 'data-native-pending'] });
  }
  observer.observe(document.getElementById('content'), { childList: true });
  const size = new ResizeObserver(reportLayout);
  size.observe(sidebar);
  if (nav) {
    size.observe(nav);
    nav.addEventListener('scroll', syncNavScrollEdges, { passive: true });
  }
  own(() => {
    revision++;
    size.disconnect();
    observer.disconnect();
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
  opaque.addEventListener('change', () => reportLayout());
  reportLayout.syncToolbar = (force = true) => reportToolbar(force);
  reportLayout.syncToolbarImmediate = (meta) => reportToolbar.syncImmediate(meta);
  return reportLayout;
}
