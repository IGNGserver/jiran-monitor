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
  const split = () => document.body.hasAttribute('data-macos27-style');
  const updateCalendar = installRangeCalendar(range, {
    revealDay(button) {
      // Keep the cursor visible at large zoom without scrolling the page.
      if (split()) button.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest', behavior: 'instant' });
    }
  });
  const filterTab = () => content.querySelector('.usage-tabpanel')?.getAttribute('aria-labelledby');
  const menus = new Map();
  function trackMenu(menu, event) {
    if (event.newState !== 'open') {
      menus.delete(menu);
      return;
    }
    // Dropdowns are restored independently of the parent filter.
    if (menu.closest('#analysis-filter-panel[popover]:not(:popover-open)')) {
      event.preventDefault();
      return;
    }
    menu.removeAttribute('data-anchor-lost');
    queueMicrotask(() => {
      if (!menu.isConnected || !menu.matches(':popover-open')) return;
      const trigger = menu.closest('fluent-dropdown');
      if (trigger) menus.set(menu, { trigger, rect: trigger.getBoundingClientRect() });
    });
  }
  function checkMenus() {
    for (const [menu, { trigger, rect }] of menus) {
      if (!menu.isConnected || !menu.matches(':popover-open')) menus.delete(menu);
      else if (anchorMoved(trigger, rect)) {
        menu.setAttribute('data-anchor-lost', '');
        menu.hidePopover();
      }
    }
  }
  let openFilter;
  let filterAnchor;
  let originalTab;
  function releaseFilter() {
    if (openFilter) sizes.unobserve(openFilter);
    openFilter = undefined;
    filterAnchor = undefined;
    originalTab = undefined;
  }
  function layout() {
    if (openFilter?.isConnected && (!split() || openFilter.matches(':popover-open'))) {
      const anchor = filterButton();
      // Like the native editor, a fallback belongs to one stationary
      // trigger. Never clamp a detached editor against the window edge.
      if (split() && (!anchor || originalTab !== filterTab() || (filterAnchor && anchorMoved(anchor, filterAnchor)))) {
        openFilter.setAttribute('data-anchor-lost', '');
        openFilter.hidePopover();
      } else if (anchor) {
        if (split() && !filterAnchor) filterAnchor = anchor.getBoundingClientRect();
        place(openFilter, anchor);
      }
    }
    if (!range.classList.contains('hidden') && !range.hasAttribute('data-native-pending')) {
      // A running scan keeps its cancel button even if the toolbar moves.
      if (split() && rangeAnchor && !range.hasAttribute('data-native-loading')
        && !range.querySelector('#rangeApply').disabled && anchorMoved(calendarButton, rangeAnchor)) {
        dismissMovedRange();
      } else place(card, calendarButton);
    }
    if (menus.size) checkMenus();
  }
  const sizes = new ResizeObserver(layout);
  sizes.observe(card);
  let revision = 0;
  let presenting = false;
  let rangeAnchor;
  const from = range.querySelector('#rangeFrom');
  const to = range.querySelector('#rangeTo');
  function dismissMovedRange() {
    range.setAttribute('data-anchor-lost', '');
    dispatchAction('openRange', false);
  }
  async function showRange() {
    const current = ++revision;
    range.removeAttribute('data-native-loading');
    if (range.classList.contains('hidden')) {
      if (range.hasAttribute('data-native-pending')) {
        if (presenting) {
          const lost = split() && anchorMoved(calendarButton, rangeAnchor);
          bridge.showRange(lost ? { anchorLost: true } : null).catch(() => {});
        }
        presenting = false;
        range.removeAttribute('data-native-pending');
      }
      return;
    }
    if (split()) range.removeAttribute('data-anchor-lost');
    if (nativeOverlays || split()) rangeAnchor = calendarButton.getBoundingClientRect();
    if (!nativeOverlays) {
      resumeCalendar();
      return;
    }
    // Keep the shared form open for quiet-render deferral, but never paint
    // a second dialog or transfer keyboard focus behind the system picker.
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
    if (split() && anchorMoved(calendarButton, rangeAnchor)) return dismissMovedRange();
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
    if (split()) card.scrollTop = 0;
    layout();
    from.focus({ preventScroll: true });
  }
  const error = range.querySelector('#rangeError');
  const errorObserver = new MutationObserver(() => {
    if (error.classList.contains('hidden')) return;
    // A failed scan returns to the editable draft at the current window
    // size. The old anchor may have moved while progress was displayed.
    if (split() && !range.classList.contains('hidden')) rangeAnchor = calendarButton.getBoundingClientRect();
    if (range.matches('[data-native-pending], [data-native-loading]')) resumeCalendar();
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
    if (!split()) return;
    filter?.check(true);
    if (presenting && anchorMoved(calendarButton, rangeAnchor)) dispatchAction('openRange', false);
  }
  main.addEventListener('scroll', () => {
    if (split()) checkAnchors();
    else if (!main.closest('.mac-workspace')) dismissEditors();
    else filter?.check(true);
  }, { passive: true });
  window.addEventListener('resize', checkAnchors);
  content.addEventListener('workspace-rendered', () => {
    if (presenting) queueMicrotask(checkAnchors);
    if (menus.size) queueMicrotask(checkMenus);
    if (split() && openFilter) queueMicrotask(() => {
      if (openFilter && !openFilter.isConnected) releaseFilter();
    });
  });
  new MutationObserver(() => {
    if (main.inert) {
      dismissEditors();
      if (split() && (openFilter || menus.size)) layout();
    }
  }).observe(main, { attributes: true, attributeFilter: ['inert'] });

  document.addEventListener('beforetoggle', event => {
    const panel = event.target;
    const opening = event.newState === 'open';
    if (panel.id !== 'analysis-filter-panel') {
      if (split() && panel.matches('fluent-listbox')) trackMenu(panel, event);
      return;
    }
    // The shared snapshot can restore a filter within the same view.
    // Usage has several tabs within that view, each with its own editor.
    const resuming = opening && split() && openFilter && panel.hasAttribute('data-resumed');
    if (resuming && originalTab !== filterTab()) {
      event.preventDefault();
      releaseFilter();
      delete panel.dataset.resumed;
      filterButton()?.setAttribute('aria-expanded', 'false');
      return;
    }
    filterButton()?.setAttribute('aria-expanded', String(opening));
    if (!opening) {
      // Fluent uses manual popovers, which outlive a closed auto popover.
      if (split()) {
        for (const menu of panel.querySelectorAll('fluent-listbox:popover-open')) menu.hidePopover();
      }
      if (openFilter === panel) releaseFilter();
      delete panel.dataset.resumed;
      return;
    }
    const previousAnchor = resuming ? filterAnchor : undefined;
    if (openFilter) releaseFilter();
    if (split()) {
      panel.removeAttribute('data-anchor-lost');
      filterAnchor = previousAnchor;
      originalTab = filterTab();
    }
    openFilter = panel;
    sizes.observe(panel);
    queueMicrotask(() => {
      if (openFilter !== panel || !panel.matches(':popover-open')) return;
      layout();
      if (openFilter === panel && !panel.hasAttribute('data-resumed')) panel.querySelector('fluent-dropdown:not([disabled])')?.focus({ preventScroll: true });
    });
  }, true);
  window.addEventListener('resize', layout);
  document.addEventListener('scroll', layout, { capture: true, passive: true });
  own(() => {
    revision++;
    menus.clear();
    if (presenting) bridge.showRange(null).catch(() => {});
    sizes.disconnect();
    errorObserver.disconnect();
    rangeObserver.disconnect();
  });
  return filter?.show;
}
