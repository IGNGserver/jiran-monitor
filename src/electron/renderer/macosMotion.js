// Native-paced macOS spring transitions for sidebar navigation,
// Usage sub-tabs, and Settings section switches.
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
    { opacity: 0 },
    { opacity: 1 }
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
  installSubViewTransitions(content);
}
