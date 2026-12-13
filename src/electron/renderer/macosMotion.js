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
  if (pref === 'full') return true;
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function installSegmentedSpring(content, { vibrancy = false } = {}) {
  const periodTabs = vibrancy ? document.getElementById('periodTabs') : null;
  const lastByGroup = new Map();
  let lastRect = null;
  let lastGroupName = '';
  const duration = vibrancy ? 140 : 220;
  const easing = vibrancy ? SEQUOIA_EASING : SPRING_EASING;

  function capturePointerDown(event) {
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
    if (!next || nextValue === lastByGroup.get(lastGroupName)) return;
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

// AppKit controls are siblings of the web view. Changing the position of
// a web view ancestor would leave those controls behind during navigation.
export function installMacMotion() {
  const content = document.getElementById('content');
  if (!content) return;
  const vibrancy = document.body.dataset.windowSurface === 'vibrancy';
  installSegmentedSpring(content, { vibrancy });
  if (vibrancy) return;
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  const motionEnabled = () => {
    const preference = document.documentElement.dataset.motion;
    return preference !== 'reduce' && (preference === 'full' || !system.matches);
  };
  let active;
  let previous;
  let settingsSection;

  function reveal(element, duration) {
    active?.cancel();
    active = undefined;
    if (!element || !document.body.hasAttribute('data-macos27-style') || !motionEnabled()) return;
    // Keep the incoming text readable even on rapid keyboard navigation.
    const animation = element.animate([{ opacity: 0.5 }, { opacity: 1 }], {
      duration, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)'
    });
    active = animation;
    animation.onfinish = animation.oncancel = () => {
      if (active === animation) active = undefined;
    };
  }

  function syncMotion() {
    if (!motionEnabled()) active?.cancel();
  }
  system.addEventListener('change', syncMotion);
  new MutationObserver(syncMotion).observe(document.documentElement, { attributeFilter: ['data-motion'] });

  content.addEventListener('workspace-rendered', ({ detail: { view, quiet } }) => {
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
      reveal(panel || content, 155);
    } else if (tab && last.tab && (last.tab !== tab || last.detail !== detail)) {
      reveal(panel, 140);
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
