// Native-paced macOS spring transitions for sidebar navigation, in-card
// segmented controls, Usage sub-tabs, and Settings section switches.
// Keeps floating native chrome stationary while content panels cross-fade.

const SPRING_EASING = 'linear(0, 0.36 14%, 0.78 34%, 0.96 58%, 1.01 78%, 1 100%)';
const CONTENT_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function motionEnabled() {
  const pref = document.documentElement.dataset.motion || 'system';
  if (pref === 'reduce') return false;
  if (pref === 'full') return true;
  return !matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function animatePanelReveal(element, duration = 180) {
  if (!element || !motionEnabled() || typeof element.animate !== 'function') return;
  element.animate([
    { opacity: 0, transform: 'translateY(3px)' },
    { opacity: 1, transform: 'translateY(0)' }
  ], { duration, easing: CONTENT_EASING });
}

function installSidebarSpring() {
  const nav = document.getElementById('primaryNav');
  if (!nav) return;
  let previousId = nav.querySelector('.nav-btn.active')?.id || '';
  let activeAnim = null;

  const observer = new MutationObserver(() => {
    const current = nav.querySelector('.nav-btn.active');
    const nextId = current?.id || '';
    if (!nextId || nextId === previousId) return;
    const prevEl = previousId ? document.getElementById(previousId) : null;
    previousId = nextId;
    activeAnim?.cancel();
    if (!motionEnabled() || !prevEl || !current.getClientRects().length || !prevEl.getClientRects().length) return;
    const from = prevEl.getBoundingClientRect();
    const to = current.getBoundingClientRect();
    const dy = from.top - to.top;
    if (Math.abs(dy) < 1) return;
    activeAnim = current.animate([
      { transform: `translateY(${dy}px)` },
      { transform: 'translateY(0)' }
    ], { pseudoElement: '::before', duration: 240, easing: SPRING_EASING });
  });
  observer.observe(nav, { subtree: true, childList: true, attributeFilter: ['class'] });
}

function installSegmentedSpring(content) {
  const lastByGroup = new Map();
  let lastRect = null;
  let lastGroupName = '';

  content.addEventListener('pointerdown', event => {
    const option = event.target.closest?.('.seg .choice-option, .mode-toggle-group .mode-toggle');
    if (!option) return;
    const group = option.closest('fluent-radio-group');
    const name = group?.getAttribute('name');
    if (!name) return;
    const current = group.querySelector('.selected');
    if (current && current !== option) {
      lastGroupName = name;
      lastRect = current.getBoundingClientRect();
      lastByGroup.set(name, current.querySelector('fluent-radio')?.value || '');
    }
  }, true);

  const observer = new MutationObserver(() => {
    if (!lastGroupName || !lastRect) return;
    const group = content.querySelector(`fluent-radio-group[name="${CSS.escape(lastGroupName)}"]`);
    const next = group?.querySelector('.selected');
    const nextValue = next?.querySelector('fluent-radio')?.value || '';
    if (!next || nextValue === lastByGroup.get(lastGroupName)) return;
    const from = lastRect;
    lastRect = null;
    lastGroupName = '';
    if (!motionEnabled() || !next.getClientRects().length) return;
    const to = next.getBoundingClientRect();
    const dx = from.left - to.left;
    const sx = to.width > 0 ? from.width / to.width : 1;
    if (Math.abs(dx) < 1) return;
    next.animate([
      { transform: `translateX(${dx}px) scaleX(${sx})` },
      { transform: 'translateX(0) scaleX(1)' }
    ], { pseudoElement: '::before', duration: 220, easing: SPRING_EASING });
  });
  observer.observe(content, { subtree: true, childList: true, attributeFilter: ['class', 'value'] });
}

function installSubViewTransitions(content) {
  let lastUsageTab = content.querySelector('.usage-tabpanel')?.getAttribute('aria-labelledby') || '';
  const observer = new MutationObserver(() => {
    const panel = content.querySelector('.usage-tabpanel');
    const tabId = panel?.getAttribute('aria-labelledby') || '';
    if (tabId && lastUsageTab && tabId !== lastUsageTab) {
      animatePanelReveal(panel, 180);
    }
    lastUsageTab = tabId;
  });
  observer.observe(content, { childList: true });

  content.addEventListener('settings-section-change', event => {
    animatePanelReveal(event.target, 160);
  });
}

export function installMacMotion() {
  const content = document.getElementById('content');
  if (!content) return;
  installSidebarSpring();
  installSegmentedSpring(content);
  installSubViewTransitions(content);
}
