// Native-paced macOS transitions for DOM segmented controls (Sequoia Vibrancy
// and Liquid Glass scroll/fallback states). Sidebar selection and split-view
// page switches happen instantaneously on macOS (matching NSOutlineView /
// SwiftUI List), and native Liquid Glass controls delegate their own lensing
// to AppKit / SwiftUI.

const SPRING_EASING = 'linear(0, 0.36 14%, 0.78 34%, 0.96 58%, 1.01 78%, 1 100%)';
const SEQUOIA_EASING = 'cubic-bezier(0.2, 0.8, 0.25, 1)';

function fallbackMotionEnabled() {
  const pref = document.documentElement.dataset.motion || 'system';
  if (pref === 'reduce') return false;
  if (pref === 'full' && !document.body.hasAttribute('data-macos27-style')) return true;
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function installSegmentedSpring(content, { vibrancy = false } = {}) {
  const periodTabs = vibrancy ? document.getElementById('periodTabs') : null;
  const lastByGroup = new Map();
  let lastRect = null;
  let lastGroupName = '';
  const duration = vibrancy ? 140 : 220;
  const easing = vibrancy ? SEQUOIA_EASING : SPRING_EASING;

  function resetPress() {
    if (!document.body.hasAttribute('data-macos27-style')) return;
    lastRect = null;
    lastGroupName = '';
  }
  function capturePointerDown(event) {
    resetPress();
    const option = event.target.closest?.('.period-tabs .choice-option, .seg .choice-option, .mode-toggle-group .mode-toggle');
    if (!option) return;
    const group = option.closest('fluent-radio-group');
    const name = group?.getAttribute('name');
    if (!name || getComputedStyle(group).opacity === '0') return;
    const current = group.querySelector('.selected');
    if (current && current !== option) {
      lastGroupName = name;
      lastRect = current.getBoundingClientRect();
      lastByGroup.set(name, current.querySelector('fluent-radio')?.value || '');
    }
  }

  content.addEventListener('pointerdown', capturePointerDown, true);
  content.addEventListener('pointercancel', resetPress, true);
  periodTabs?.addEventListener('pointerdown', capturePointerDown, true);

  function findGroup(name) {
    if (periodTabs && periodTabs.getAttribute('name') === name) return periodTabs;
    return content.querySelector(`fluent-radio-group[name="${CSS.escape(name)}"]`);
  }

  const observer = new MutationObserver(() => {
    if (!lastGroupName || !lastRect) return;
    const group = findGroup(lastGroupName);
    const next = group?.querySelector('.selected');
    const nextValue = next?.querySelector('fluent-radio')?.value || '';
    if (!next) return resetPress();
    if (nextValue === lastByGroup.get(lastGroupName)) return;
    const from = lastRect;
    lastRect = null;
    lastGroupName = '';
    if (!fallbackMotionEnabled() || !next.getClientRects().length || getComputedStyle(group).opacity === '0') return;
    const to = next.getBoundingClientRect();
    const dx = from.left - to.left;
    const sx = to.width > 0 ? from.width / to.width : 1;
    if (Math.abs(dx) < 1) return;
    next.animate([
      { transform: `translateX(${dx}px) scaleX(${sx})` },
      { transform: 'translateX(0) scaleX(1)' }
    ], { pseudoElement: '::before', duration, easing });
  });
  observer.observe(content, { subtree: true, childList: true, attributeFilter: ['class', 'value'] });
  if (periodTabs) observer.observe(periodTabs, { subtree: true, childList: true, attributeFilter: ['class', 'value'] });
}

// The shared chart tooltip lives on body, outside the scrolling page.
// A stationary pointer need not send a move when its chart scrolls away.
function installChartTipDismissal(content) {
  function dismiss() {
    if (!document.body.hasAttribute('data-macos27-style')) return;
    const tip = document.getElementById('chartTip');
    if (tip && !tip.classList.contains('hidden')) tip.classList.add('hidden');
  }
  content.addEventListener('pointerout', event => {
    const hit = event.target.closest?.('[data-tip]');
    if (hit && !hit.contains(event.relatedTarget)) dismiss();
  });
  document.addEventListener('scroll', dismiss, { capture: true, passive: true });
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('beforetoggle', dismiss, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismiss();
  }, true);
  window.addEventListener('blur', dismiss);
  window.addEventListener('resize', dismiss);
  return dismiss;
}

// AppKit controls are siblings of the web view. Changing the position of
// a web view ancestor would leave those controls behind during navigation.
export function installMacMotion() {
  const content = document.getElementById('content');
  if (!content) return;
  const vibrancy = document.body.dataset.windowSurface === 'vibrancy';
  installSegmentedSpring(content, { vibrancy });
  if (vibrancy) return;
  const dismissChartTip = installChartTipDismissal(content);
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = matchMedia('(prefers-contrast: more), (forced-colors: active)');
  const motionEnabled = () => document.body.hasAttribute('data-macos27-style')
    && document.documentElement.dataset.motion !== 'reduce' && !system.matches && !contrast.matches;
  const active = new Set();
  let previous;
  let settingsSection;

  function stopReadingMotion() {
    for (const animation of active) animation.cancel();
    active.clear();
  }

  function reveal(element, duration) {
    const interrupted = active.size > 0;
    stopReadingMotion();
    if (!element || !motionEnabled()) return;
    // A translucent ancestor also fades the opaque background of sticky
    // tools, while its AppKit siblings remain at full opacity.
    const controls = '.trends-toolbar, .model-toolbar, .model-compare-bar, fluent-dropdown, fluent-switch, fluent-radio-group';
    const regions = element.querySelector?.(controls)
      ? Array.from(element.children).filter(child => !child.matches(controls) && !child.querySelector(controls))
      : [element];
    for (const region of regions) {
      const animation = region.animate([{ opacity: interrupted ? 0.92 : 0.8 }, { opacity: 1 }], {
        duration: interrupted ? 80 : duration, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)'
      });
      active.add(animation);
      animation.onfinish = animation.oncancel = () => active.delete(animation);
    }
  }

  function syncMotion() {
    if (!motionEnabled()) stopReadingMotion();
  }
  system.addEventListener('change', syncMotion);
  contrast.addEventListener('change', syncMotion);
  const observer = new MutationObserver(syncMotion);
  observer.observe(document.documentElement, { attributeFilter: ['data-motion'] });
  observer.observe(document.body, { attributeFilter: ['data-macos27-style'] });

  content.addEventListener('workspace-rendered', ({ detail: { view, quiet } }) => {
    dismissChartTip();
    const panel = view === 'usage' && content.querySelector('.usage-tabpanel');
    const tab = panel ? panel.getAttribute('aria-labelledby') : '';
    const detail = Boolean(panel && panel.querySelector('.model-detail-view'));
    const selected = content.querySelector('[data-select-tool][aria-pressed="true"], [data-select-device][aria-current="true"]');
    const selection = selected?.dataset.selectTool || selected?.dataset.selectDevice;
    const last = previous;
    previous = { view, tab, detail, selection };
    settingsSection = content.querySelector('.settings-sections > :not([hidden])')?.id;

    if (!last || quiet) return;
    if (last.view !== view) {
      reveal(panel || content, 130);
    } else if (tab && last.tab && (last.tab !== tab || last.detail !== detail)) {
      reveal(panel, 115);
    } else if (selection && last.selection && selection !== last.selection) {
      reveal(content.querySelector(':is(.tools-layout, .devices-layout) > .panel:last-child'), 125);
    }
  });

  content.addEventListener('settings-section-change', ({ target }) => {
    if (settingsSection === target.id) return;
    settingsSection = target.id;
    reveal(target, 140);
  });
}
