// Adapt the persistent desktop shell to Windows 11 Mica / WinUI 3 conventions.
// The shared renderer still owns labels, live channel states, selected links,
// settings persistence and keyboard navigation.

import { MICA_ICONS_REGULAR, MICA_ICONS_FILLED } from './micaIcons.js';
import { installRangeCalendar } from '../rangeCalendar.js';

const SETTING_FIELD_ICONS = Object.freeze({
  language: 'settingLanguage',
  theme: 'settingTheme',
  currency: 'settingCurrency',
  windowSurface: 'settingSurface',
  reduceMotion: 'settingMotion',
  startAtLogin: 'settingLogin',
  startHidden: 'settingHidden',
  closeToTray: 'settingTray',
  allowInsecureHubHttp: 'settingInsecureHttp'
});

function fluentIconSvg(name, { filled = false } = {}) {
  const paths = (filled && MICA_ICONS_FILLED[name]) || MICA_ICONS_REGULAR[name];
  if (!paths) return '';
  const variant = filled && MICA_ICONS_FILLED[name] ? 'filled' : 'regular';
  return `<svg class="ui-icon mica-fluent-icon" data-icon-name="${name}" data-mica-icon="${name}:${variant}" viewBox="0 0 20 20" aria-hidden="true" focusable="false">${paths}</svg>`;
}

function upgradeIcons(root = document) {
  if (!root?.querySelectorAll) return;
  for (const svg of root.querySelectorAll('svg.ui-icon[data-icon-name]')) {
    const rawName = svg.dataset.iconName;
    const inPanelAction = Boolean(svg.closest('.panel-head-action'));
    const effectiveName = inPanelAction && rawName === 'arrowUpRight' ? 'chevronRight' : rawName;
    const activeNav = Boolean(svg.closest('.nav-btn.active'));
    const useFilled = activeNav && Boolean(MICA_ICONS_FILLED[effectiveName]);
    const signature = `${effectiveName}:${useFilled ? 'filled' : 'regular'}`;
    if (svg.dataset.micaIcon === signature) continue;
    const paths = (useFilled && MICA_ICONS_FILLED[effectiveName]) || MICA_ICONS_REGULAR[effectiveName];
    if (!paths) continue;
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.classList.add('mica-fluent-icon');
    svg.innerHTML = paths;
    svg.dataset.micaIcon = signature;
  }
}

function decorateDesktopSettings(content) {
  const stack = content.querySelector('.settings-desktop-stack');
  if (!stack) return;
  for (const row of stack.querySelectorAll('.desktop-settings-body > label.field, .desktop-settings-body > .desktop-setting-switch-row')) {
    if (row.dataset.micaCard) continue;
    const control = row.querySelector('[name]');
    const iconKey = control && SETTING_FIELD_ICONS[control.getAttribute('name')];
    if (!iconKey) continue;
    const slot = document.createElement('span');
    slot.className = 'mica-setting-icon';
    slot.setAttribute('aria-hidden', 'true');
    slot.innerHTML = fluentIconSvg(iconKey);
    row.prepend(slot);
    row.dataset.micaCard = '1';
  }
  const updateHead = stack.querySelector('.desktop-update-panel > .desktop-setting-row:first-child');
  if (updateHead && !updateHead.dataset.micaCard) {
    const slot = document.createElement('span');
    slot.className = 'mica-setting-icon';
    slot.setAttribute('aria-hidden', 'true');
    slot.innerHTML = fluentIconSvg('settingUpdate');
    updateHead.prepend(slot);
    updateHead.dataset.micaCard = '1';
  }
}

export function installMicaWorkspace() {
  installDetailPane();
  const primaryNav = document.getElementById('primaryNav');
  const periodTabs = document.getElementById('periodTabs');
  const content = document.getElementById('content');
  const sidebar = document.getElementById('navigationPane');

  followSelection(primaryNav, '.nav-btn.active', '::before');
  followSelection(periodTabs, '.choice-option.selected', '::after');
  installMetricTransition();

  const isCompact = installNavigationPane(sidebar);
  installCompactTooltips(sidebar, isCompact);
  installMicaCalendar();

  // Upgrade static and dynamically rendered UI icons to official 20px Fluent
  // Regular / Filled glyphs, and stamp Windows 11 SettingsCard icons.
  upgradeIcons(document);
  decorateDesktopSettings(content);

  const navIconObserver = new MutationObserver(() => upgradeIcons(primaryNav));
  navIconObserver.observe(primaryNav, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  const contentObserver = new MutationObserver(() => {
    upgradeIcons(content);
    decorateDesktopSettings(content);
  });
  contentObserver.observe(content, { childList: true });

  // Catch app.js's initial renderStaticUiIcons() pass on shell icon slots.
  const shellSlots = document.querySelectorAll('.ui-icon-slot[data-ui-icon]');
  const slotObserver = new MutationObserver((records) => {
    for (const record of records) upgradeIcons(record.target);
  });
  for (const slot of shellSlots) slotObserver.observe(slot, { childList: true });
}

function installNavigationPane(sidebar) {
  const compactMedia = window.matchMedia('(860px < width < 1008px)');
  const wideMedia = window.matchMedia('(width >= 1008px)');

  const menu = document.getElementById('menuToggle').cloneNode(true);
  menu.removeAttribute('id');
  menu.classList.remove('mobile-only');
  menu.classList.add('mica-menu');
  const menuIconSlot = menu.querySelector('.ui-icon-slot');
  if (menuIconSlot) menuIconSlot.innerHTML = fluentIconSvg('menu');
  sidebar.prepend(menu);

  function syncMenuExpanded() {
    const expanded = compactMedia.matches
      ? sidebar.classList.contains('mica-expanded')
      : !document.body.classList.contains('mica-nav-collapsed');
    menu.setAttribute('aria-expanded', String(expanded));
  }

  function setOverlayOpen(open) {
    sidebar.classList.toggle('mica-expanded', open);
    syncMenuExpanded();
  }

  syncMenuExpanded();

  menu.addEventListener('click', () => {
    if (compactMedia.matches) {
      setOverlayOpen(!sidebar.classList.contains('mica-expanded'));
    } else if (wideMedia.matches) {
      document.body.classList.toggle('mica-nav-collapsed');
      syncMenuExpanded();
    }
  });

  compactMedia.addEventListener('change', () => setOverlayOpen(false));
  wideMedia.addEventListener('change', syncMenuExpanded);

  sidebar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sidebar.classList.contains('mica-expanded')) {
      setOverlayOpen(false);
      menu.focus();
    }
  });
  sidebar.addEventListener('click', (event) => {
    if (event.target.closest('.nav-btn') && sidebar.classList.contains('mica-expanded')) {
      setOverlayOpen(false);
    }
  });
  const closeOutside = (event) => {
    if (sidebar.classList.contains('mica-expanded') && !sidebar.contains(event.target)) {
      setOverlayOpen(false);
    }
  };
  document.addEventListener('pointerdown', closeOutside);
  document.addEventListener('focusin', closeOutside);

  // Replace the desktop sync footer header with an accessible WinUI 3 Expander
  // toggle (Fluent sync icon + rotating chevron, zero native <details> triangle).
  const status = document.getElementById('desktopSyncStatus');
  const head = status?.querySelector('.desktop-sync-head');
  const grid = status?.querySelector('.desktop-sync-grid');
  if (status && head && grid) {
    grid.id ||= 'desktopSyncGrid';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'mica-sync-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', grid.id);

    const ico = document.createElement('span');
    ico.className = 'mica-sync-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.innerHTML = fluentIconSvg('sync');

    const titleSpan = head.querySelector('[data-i18n="desktop.sync.title"]');
    if (titleSpan) titleSpan.classList.add('mica-sync-title');

    const chevron = document.createElement('span');
    chevron.className = 'mica-sync-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = fluentIconSvg('chevronDown');

    toggle.append(ico, ...head.childNodes, chevron);
    head.replaceWith(toggle);

    const setSyncOpen = (open) => {
      status.classList.toggle('mica-sync-open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };

    toggle.addEventListener('click', () => {
      if (isCompact()) {
        if (compactMedia.matches) setOverlayOpen(true);
        else if (wideMedia.matches) {
          document.body.classList.remove('mica-nav-collapsed');
          syncMenuExpanded();
        }
        setSyncOpen(true);
        return;
      }
      setSyncOpen(!status.classList.contains('mica-sync-open'));
    });
  }

  function isCompact() {
    if (compactMedia.matches) return !sidebar.classList.contains('mica-expanded');
    if (wideMedia.matches) return document.body.classList.contains('mica-nav-collapsed');
    return false;
  }

  return isCompact;
}

function installCompactTooltips(sidebar, isCompact) {
  const tip = document.createElement('div');
  tip.className = 'mica-tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);

  let timer = null;
  let activeTarget = null;

  function hide() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    activeTarget = null;
    tip.hidden = true;
  }

  function labelFor(target) {
    if (target.classList.contains('nav-btn')) {
      return target.querySelector('.nav-label')?.textContent?.trim() || target.textContent.trim();
    }
    if (target.classList.contains('mica-sync-toggle')) {
      return target.querySelector('.mica-sync-title')?.textContent?.trim() || '';
    }
    if (target.classList.contains('mica-menu')) {
      return target.getAttribute('aria-label') || '';
    }
    return '';
  }

  function show(target) {
    if (!isCompact() || !target?.isConnected) return hide();
    const text = labelFor(target);
    if (!text) return hide();
    tip.textContent = text;
    tip.hidden = false;
    const rect = target.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const top = Math.max(36, Math.min(window.innerHeight - tipRect.height - 8, rect.top + (rect.height - tipRect.height) / 2));
    tip.style.left = `${Math.round(rect.right + 8)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function schedule(target, delay) {
    if (!isCompact()) return hide();
    if (activeTarget === target && !tip.hidden) return;
    hide();
    activeTarget = target;
    if (delay <= 0) {
      show(target);
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      if (activeTarget === target) show(target);
    }, delay);
  }

  const selector = '.nav-btn, .mica-menu, .mica-sync-toggle';
  sidebar.addEventListener('pointerover', (event) => {
    if (event.pointerType === 'touch') return;
    const target = event.target.closest(selector);
    if (target) schedule(target, 350);
  });
  sidebar.addEventListener('pointerout', (event) => {
    const target = event.target.closest(selector);
    if (target && !target.contains(event.relatedTarget)) hide();
  });
  sidebar.addEventListener('focusin', (event) => {
    const target = event.target.closest(selector);
    if (target && target.matches(':focus-visible')) schedule(target, 0);
  });
  sidebar.addEventListener('focusout', hide);
  sidebar.addEventListener('pointerdown', hide);
  sidebar.addEventListener('scroll', hide, { passive: true });
}

function installMicaCalendar() {
  const range = document.getElementById('rangePopover');
  if (!range || range.querySelector('.range-calendar')) return;
  const refresh = installRangeCalendar(range);
  const observer = new MutationObserver(() => {
    if (!range.classList.contains('hidden')) refresh();
  });
  observer.observe(range, { attributes: true, attributeFilter: ['class', 'aria-hidden'] });
}

// Native dialog handles modality and focus containment. Since the shared
// renderer replaces the list on navigation, restore focus by record identity.
function installDetailPane() {
  const content = document.getElementById('content');
  let restore;
  content.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-select-model], [data-select-session]');
    if (!trigger) return;
    const attr = trigger.hasAttribute('data-select-model') ? 'data-select-model' : 'data-select-session';
    restore = `[${attr}="${CSS.escape(trigger.getAttribute(attr))}"]`;
  }, true);

  const observer = new MutationObserver(() => {
    const pane = content.querySelector('.usage-detail-pane');
    if (pane?.open) return;
    if (!pane) {
      if (restore) content.querySelector(restore)?.focus({ preventScroll: true });
      restore = null;
      return;
    }
    const back = pane.querySelector('[data-close-model], [data-close-session]');
    pane.addEventListener('cancel', (event) => {
      event.preventDefault();
      back.click();
    });
    pane.addEventListener('click', (event) => {
      if (event.target === pane && event.clientX < pane.getBoundingClientRect().left) back.click();
    });
    pane.showModal();
  });
  observer.observe(content, { childList: true });
}

// Navigation links are replaced on a route change. Look up both endpoints
// in the new layout so a resize, scroll or language switch cannot leave a
// stale coordinate. Uses WinUI 3's two-phase stretch-and-retract pill motion.
function followSelection(group, selector, pseudoElement) {
  let previous;
  const vertical = group.id === 'primaryNav';
  const update = () => {
    const current = group.querySelector(selector);
    if (!current) return;
    const items = [...group.querySelectorAll(vertical ? '.nav-btn' : '.choice-option')];
    const index = items.indexOf(current);
    const from = items[previous];
    previous = index;
    if (!from || from === current || !group.getClientRects().length) return;
    if (document.hidden || document.body.hasAttribute('data-window-inactive')) return;
    const duration = motionTime('durationFast');
    if (!duration) return;
    const a = from.getBoundingClientRect();
    const b = current.getBoundingClientRect();
    const dx = a.left - b.left + (a.width - b.width) / 2;
    const dy = a.top - b.top + (vertical ? (a.height - b.height) / 2 : a.height - b.height);
    current.animate([
      { transform: `translate(${dx}px, ${dy}px)` },
      { transform: `translate(${dx * 0.42}px, ${dy * 0.42}px) ${vertical ? 'scaleY(1.85)' : 'scaleX(1.6)'}`, offset: 0.38 },
      { transform: 'none' }
    ], { duration: Math.max(duration, 180), pseudoElement, easing: 'cubic-bezier(0, 0, 0, 1)' });
  };
  new MutationObserver(update).observe(group, vertical
    ? { childList: true }
    : { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  update();
}

function motionTime(token) {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--' + token)) || 0;
}

// Only an explicit metric switch interpolates the stack heights. Match by
// day slot within the same range. Large ranges use one compositor animation.
function installMetricTransition() {
  const content = document.getElementById('content');
  content.addEventListener('change', (event) => {
    if (!event.target.matches('[data-trends-setting="trendsMetric"]')) return;
    const duration = motionTime('durationGentle');
    const chart = content.querySelector('.trend-plot .chart-svg');
    if (!duration || !chart) return;
    const bars = chart.querySelectorAll('.chart-bar');
    const heights = bars.length > 90 ? null : new Map([...bars].map((bar) => {
      const box = bar.getBBox();
      return [box.x, box.height];
    }));
    requestAnimationFrame(() => {
      const next = content.querySelector('.trend-plot .chart-svg');
      if (!next || next === chart) return;
      const timing = { duration, easing: 'cubic-bezier(0, 0, 0, 1)' };
      const nextBars = next.querySelectorAll('.chart-bar');
      if (!heights || nextBars.length > 90) {
        next.animate([{ opacity: 0.4 }, { opacity: 1 }], timing);
        return;
      }
      for (const bar of nextBars) {
        const box = bar.getBBox();
        const scale = (heights.get(box.x) || 0) / Math.max(1, box.height);
        bar.animate([{ transform: 'scaleY(' + scale + ')' }, { transform: 'none' }], timing);
      }
    });
  }, true);
}
