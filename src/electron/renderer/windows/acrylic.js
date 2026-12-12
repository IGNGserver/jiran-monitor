// The shared renderer owns selection, focus and page transitions. Observe only
// the two stable selection groups, never the frequently replaced data tree.
function trackIndicator(group, selector, pseudoElement, enabled) {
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
    animation = current.animate([
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: `translate(${dx * .4}px, ${dy * .4}px) ${vertical ? 'scaleY' : 'scaleX'}(1.35)`, offset: .45 },
      { transform: 'none' }
    ], { pseudoElement, duration: vertical ? 220 : 180, easing: 'cubic-bezier(.1,.9,.2,1)' });
  });
  observer.observe(group, { subtree: true, childList: true, attributeFilter: ['class'] });
  return () => animation?.cancel();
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

  const stopNav = trackIndicator(document.getElementById('primaryNav'), '.nav-btn.active', '::before', enabled);
  const stopPeriod = trackIndicator(document.getElementById('periodTabs'), '.choice-option.selected', '::after', enabled);

  let frame;
  let target;
  let x;
  let y;
  function clear() {
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    if (!target) return;
    target.removeAttribute('data-reveal');
    // Leave the last coordinates in place while the CSS light fades out.
    target = null;
  }

  function paint() {
    frame = null;
    if (!target?.isConnected || !enabled()) return clear();
    const bounds = target.getBoundingClientRect();
    target.style.setProperty('--reveal-x', (x - bounds.left) + 'px');
    target.style.setProperty('--reveal-y', (y - bounds.top) + 'px');
    target.toggleAttribute('data-reveal', true);
  }

  function move(event) {
    if (event.pointerType === 'touch') return clear();
    const next = event.target.closest('.nav-btn, .page-commands fluent-button, #customRangeBtn, .device-filter fluent-dropdown');
    if (!next || next.matches('[disabled], [aria-disabled="true"]')) return clear();
    if (next !== target) clear();
    target = next;
    x = event.clientX;
    y = event.clientY;
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function sync() {
    if (enabled() && !body.hasAttribute('data-window-solid')) {
      document.addEventListener('pointermove', move, { passive: true });
    } else {
      document.removeEventListener('pointermove', move);
      clear();
      stopNav();
      stopPeriod();
    }
  }

  document.addEventListener('pointerleave', clear);
  document.addEventListener('pointercancel', clear);
  document.addEventListener('scroll', clear, true);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  contrast.addEventListener('change', sync);
  const preferences = new MutationObserver(sync);
  preferences.observe(body, { attributeFilter: ['data-window-inactive', 'data-window-solid'] });
  preferences.observe(root, { attributeFilter: ['data-motion'] });
  sync();
}
