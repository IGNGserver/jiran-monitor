import { dispatchAction } from '../../../../shared-ui/core/presentation.js';
// Place both panels using the actual toolbar slot, including when AppKit
// draws that slot above WebContents. Coordinates stay in renderer CSS pixels.
import { toDatetimeLocalValue } from '../../../../shared-ui/core/format.js';
import { anchorMoved, installMacFilter } from './macosFilter.js';
import { installRangeCalendar } from '../../rangeCalendar.js';

function place(panel, anchor) {
  const rect = anchor.getBoundingClientRect();
  const margin = 8;
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const below = innerHeight - rect.bottom;
  const above = below < height + margin * 2 && rect.top > below;
  const x = Math.max(margin, Math.min(rect.right - width, innerWidth - width - margin));
  const y = above ? rect.top - height - margin : rect.bottom + margin;
  panel.style.left = x + 'px';
  panel.style.top = Math.max(margin, Math.min(y, innerHeight - height - margin)) + 'px';
  const origin = Math.max(12, Math.min(width - 12, rect.left + rect.width / 2 - x));
  panel.style.setProperty('--panel-return', above ? '4px' : '-4px');
  panel.style.transformOrigin = origin + 'px ' + (above ? 'bottom' : 'top');
}

export function installMacPanels(bridge, { nativeOverlays = true, own } = {}) {
  const range = document.getElementById('rangePopover');
  const card = range.querySelector('.popover-card');
  const progress = document.createElement('div');
  progress.className = 'range-progress';
  progress.setAttribute('role', 'status');
  progress.innerHTML = '<fluent-spinner size="small"></fluent-spinner><span data-i18n="loading"></span>';
  card.append(progress);
  const calendarButton = document.getElementById('customRangeBtn');
  const content = document.getElementById('content');
  const filter = nativeOverlays ? installMacFilter(bridge, content, own) : null;
  const filterButton = () => content.querySelector('[data-analysis-toggle]');
  const updateCalendar = installRangeCalendar(range);
  let openFilter;
  function layout() {
    if (openFilter?.isConnected) {
      const anchor = filterButton();
      if (anchor) place(openFilter, anchor);
    }
    if (!range.classList.contains('hidden') && !range.hasAttribute('data-native-pending')) place(card, calendarButton);
  }
  const sizes = new ResizeObserver(layout);
  sizes.observe(card);
  let revision = 0;
  let presenting = false;
  let rangeAnchor;
  const from = range.querySelector('#rangeFrom');
  const to = range.querySelector('#rangeTo');
  async function showRange() {
    const current = ++revision;
    range.removeAttribute('data-native-loading');
    if (range.classList.contains('hidden')) {
      if (range.hasAttribute('data-native-pending')) {
        if (presenting) {
          const lost = document.body.hasAttribute('data-macos27-style') && anchorMoved(calendarButton, rangeAnchor);
          bridge.showRange(lost ? { anchorLost: true } : null).catch(() => {});
        }
        presenting = false;
        range.removeAttribute('data-native-pending');
      }
      return;
    }
    if (!nativeOverlays) {
      resumeCalendar();
      return;
    }
    // Keep the shared form open for quiet-render deferral, but never paint
    // a second dialog or transfer keyboard focus behind the system picker.
    rangeAnchor = calendarButton.getBoundingClientRect();
    const { x, y, width, height } = rangeAnchor;
    const motion = document.documentElement.dataset.motion;
    presenting = true;
    range.setAttribute('data-native-pending', '');
    const result = await bridge.showRange({
      x, y, width, height, locale: document.documentElement.lang || 'en',
      from: new Date(from.value).getTime(), to: new Date(to.value).getTime(),
      reduceMotion: motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches
    }).catch(() => null);
    if (current !== revision) return;
    presenting = false;
    if (result?.action === 'apply') {
      from.value = toDatetimeLocalValue(new Date(result.from));
      to.value = toDatetimeLocalValue(new Date(result.to));
      dispatchAction('applyRange');
      // Keep long scans cancellable without reopening the date editor.
      setTimeout(() => {
        if (current !== revision || !range.hasAttribute('data-native-pending')) return;
        range.setAttribute('data-native-loading', '');
        range.removeAttribute('data-native-pending');
        layout();
        range.querySelector('#rangeClose').focus({ preventScroll: true });
      }, 400);
    } else if (result) {
      dispatchAction(result.action === 'clear' ? 'clearRange' : 'openRange', false);
    } else {
      resumeCalendar();
    }
  }
  function resumeCalendar() {
    range.removeAttribute('data-native-loading');
    range.removeAttribute('data-native-pending');
    updateCalendar();
    layout();
    from.focus({ preventScroll: true });
  }
  const error = range.querySelector('#rangeError');
  const errorObserver = new MutationObserver(() => {
    if (!error.classList.contains('hidden') && range.matches('[data-native-pending], [data-native-loading]')) resumeCalendar();
  });
  errorObserver.observe(error, { attributes: true, attributeFilter: ['class'] });
  const rangeObserver = new MutationObserver(showRange);
  rangeObserver.observe(range, { attributes: true, attributeFilter: ['aria-hidden'] });

  // NSPopover is anchored in window coordinates. Keep both editors open
  // across reading scrolls only when their toolbar stays in place.
  const main = document.querySelector('.main');
  function dismissEditors() {
    filter?.check();
    if (presenting) dispatchAction('openRange', false);
  }
  function checkAnchors() {
    if (!document.body.hasAttribute('data-macos27-style')) return;
    filter?.check(true);
    if (presenting && anchorMoved(calendarButton, rangeAnchor)) dispatchAction('openRange', false);
  }
  main.addEventListener('scroll', () => {
    if (document.body.hasAttribute('data-macos27-style')) checkAnchors();
    else if (!main.closest('.mac-workspace')) dismissEditors();
    else filter?.check(true);
  }, { passive: true });
  window.addEventListener('resize', checkAnchors);
  content.addEventListener('workspace-rendered', () => {
    if (presenting) queueMicrotask(checkAnchors);
  });
  new MutationObserver(() => {
    if (main.inert) dismissEditors();
  }).observe(main, { attributes: true, attributeFilter: ['inert'] });

  document.addEventListener('beforetoggle', event => {
    const panel = event.target;
    if (panel.id !== 'analysis-filter-panel') return;
    const opening = event.newState === 'open';
    filterButton()?.setAttribute('aria-expanded', String(opening));
    if (!opening) {
      sizes.unobserve(panel);
      if (openFilter === panel) openFilter = null;
      delete panel.dataset.resumed;
      return;
    }
    if (openFilter && openFilter !== panel) sizes.unobserve(openFilter);
    openFilter = panel;
    sizes.observe(panel);
    queueMicrotask(() => {
      if (!panel.matches(':popover-open')) return;
      layout();
      if (!panel.hasAttribute('data-resumed')) panel.querySelector('fluent-dropdown:not([disabled])')?.focus({ preventScroll: true });
    });
  }, true);
  window.addEventListener('resize', layout);
  document.addEventListener('scroll', layout, { capture: true, passive: true });
  own(() => {
    revision++;
    if (presenting) bridge.showRange(null).catch(() => {});
    sizes.disconnect();
    errorObserver.disconnect();
    rangeObserver.disconnect();
  });
  return filter?.show;
}
