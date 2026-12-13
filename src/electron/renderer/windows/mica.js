// Adapt the persistent desktop shell to Windows 11 Mica / WinUI 3 conventions.
// The shared renderer still owns labels, live channel states, selected links,
// settings persistence and keyboard navigation.

import { MICA_ICONS_REGULAR, MICA_ICONS_FILLED } from './micaIcons.js';
import { installRangeCalendar } from '../rangeCalendar.js';

const WIN11_EASE_ENTER = 'cubic-bezier(0.05, 0.95, 0.15, 1)';
const WIN11_EASE_EXIT = 'cubic-bezier(0.7, 0, 1, 0.5)';
const WIN11_EASE_PIPE_STRETCH = 'cubic-bezier(0.25, 0.1, 0.25, 1)';

const SETTING_FIELD_ICONS = Object.freeze({
  language: 'settingLanguage',
  theme: 'settingTheme',
  currency: 'settingCurrency',
  windowSurface: 'settingSurface',
  reduceMotion: 'settingMotion',
  startAtLogin: 'settingLogin',
  startHidden: 'settingHidden',
  closeToTray: 'settingTray',
  allowInsecureHubHttp: 'settingInsecureHttp',
  hubMode: 'settingHubMode',
  hubUrl: 'settingHubUrl',
  hubSecret: 'settingHubSecret',
  deviceId: 'settingDeviceId'
});

const SHADOW_STYLE_RULES = Object.freeze({
  'fluent-dropdown': `
    :host {
      border-radius: 4px;
    }
    .control {
      min-height: 32px;
      align-items: center;
      padding: 5px 10px 6px 11px;
      border-radius: 4px;
      background-color: var(--win-control-bg, rgba(255, 255, 255, 0.70));
      border: 1px solid var(--win-control-stroke, rgba(0, 0, 0, 0.0578));
      border-top-color: var(--win-control-border-top, var(--win-control-stroke, rgba(0, 0, 0, 0.0578)));
      border-bottom-color: var(--win-control-border-bottom, var(--win-control-stroke-elev, rgba(0, 0, 0, 0.1622)));
      box-shadow: none;
      color: var(--win-text-primary, inherit);
      transition: background-color 83ms linear, border-color 83ms linear, color 83ms linear;
    }
    :host(:hover:not([disabled])) .control {
      background-color: var(--win-control-bg-hover, rgba(249, 249, 249, 0.50));
    }
    :host(:active:not([disabled])) .control,
    :host([data-menu-open]) .control {
      background-color: var(--win-control-bg-pressed, rgba(249, 249, 249, 0.30));
      border-color: var(--win-control-stroke, rgba(0, 0, 0, 0.0578));
      color: var(--win-text-secondary, inherit);
    }
    :host([disabled]) .control {
      background-color: var(--win-control-bg-disabled, rgba(249, 249, 249, 0.30));
      color: var(--win-text-disabled, inherit);
    }
    .control::before,
    .control::after {
      display: none !important;
      content: none !important;
    }
    :host(:where(:focus-within)) .control {
      outline: none;
      box-shadow: none;
    }
    :host(:focus-visible) .control,
    :host(:has(:focus-visible)) .control {
      outline: 2px solid var(--win-focus-outer, currentColor);
      outline-offset: 1px;
      box-shadow: 0 0 0 1px var(--win-focus-inner, transparent);
    }
    :where(slot[name='indicator'] > *, ::slotted([slot='indicator'])) {
      width: 12px;
      height: 12px;
      color: var(--win-text-secondary, currentColor);
      transition: transform 110ms ${WIN11_EASE_ENTER};
    }
    :host(:active:not([disabled])) :where(slot[name='indicator'] > *, ::slotted([slot='indicator'])),
    :host([data-menu-open]) :where(slot[name='indicator'] > *, ::slotted([slot='indicator'])) {
      transform: translateY(1.5px);
    }
  `,
  'fluent-listbox': `
    :host([popover]) {
      margin-block-start: 4px;
      padding: 4px;
      row-gap: 2px;
      border-radius: 8px;
      border: 1px solid var(--win-flyout-stroke, rgba(0, 0, 0, 0.08));
      box-shadow: var(--win-shadow-flyout, 0 8px 16px rgba(0, 0, 0, 0.14));
      background-color: var(--win-acrylic-flyout, rgba(252, 252, 252, 0.85));
      opacity: 0;
      transform: translateY(-6px) scaleY(0.96);
      transform-origin: top center;
      transition:
        opacity 83ms ${WIN11_EASE_EXIT},
        transform 83ms ${WIN11_EASE_EXIT},
        display 83ms allow-discrete,
        overlay 83ms allow-discrete;
    }
    :host([popover]:popover-open) {
      opacity: 1;
      transform: translateY(0) scaleY(1);
      transition:
        opacity 115ms ${WIN11_EASE_ENTER},
        transform 167ms ${WIN11_EASE_ENTER},
        display 167ms allow-discrete,
        overlay 167ms allow-discrete;
    }
    @starting-style {
      :host([popover]:popover-open) {
        opacity: 0;
        transform: translateY(-6px) scaleY(0.96);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      :host([popover]),
      :host([popover]:popover-open) {
        transition: none;
        transform: none;
      }
    }
  `,
  'fluent-option': `
    :host {
      position: relative;
      grid-template-areas: 'start content';
      grid-template-columns: auto 1fr;
      min-height: 32px;
      padding: 6px 11px;
      border-radius: 4px;
      background-color: transparent;
      color: var(--win-text-primary, inherit);
      transition: background-color 83ms linear, color 83ms linear;
    }
    slot[name='checked-indicator'],
    .checkmark-16-filled {
      display: none !important;
    }
    :host(:hover:not([disabled])) {
      background-color: var(--win-subtle-hover, rgba(0, 0, 0, 0.0373));
      color: var(--win-text-primary, inherit);
    }
    :host(:active:not([disabled])) {
      background-color: var(--win-subtle-pressed, rgba(0, 0, 0, 0.0241));
      color: var(--win-text-secondary, inherit);
    }
    :host(:state(selected)),
    :host([aria-selected='true']),
    :host([selected]) {
      background-color: var(--win-subtle-hover, rgba(0, 0, 0, 0.0373));
      color: var(--win-text-primary, inherit);
    }
    :host(:state(selected))::before,
    :host([aria-selected='true'])::before,
    :host([selected])::before {
      content: '';
      position: absolute;
      left: 0;
      top: calc(50% - 8px);
      width: 3px;
      height: 16px;
      border-radius: 2px;
      background-color: var(--win-indicator, #0067c0);
    }
    @media (forced-colors: active) {
      :host(:state(selected))::before,
      :host([aria-selected='true'])::before,
      :host([selected])::before {
        background-color: Highlight;
        forced-color-adjust: none;
      }
    }
  `,
  'tm-tablist': `
    :host {
      gap: 4px;
      align-items: center;
      --tabPaddingBlock: 5px;
      --tabPaddingInline: 12px;
    }
    :host::before,
    :host::after,
    :host ::slotted([slot='tab'])::before {
      display: none !important;
      content: none !important;
    }
  `,
  'fluent-tab': `
    :host {
      min-height: 32px;
      padding: 5px 12px;
      border-radius: 4px;
      color: var(--win-text-secondary, inherit);
      font-weight: 400;
      background-color: transparent;
      transition: background-color 83ms linear, color 83ms linear;
    }
    :host::before,
    :host::after,
    :host([aria-selected='true'])::after,
    :host([aria-selected='false']:hover)::after,
    :host([aria-selected='true']:hover)::after {
      display: none !important;
      content: none !important;
    }
    :host(:hover:not([disabled])) {
      background-color: var(--win-subtle-hover, rgba(0, 0, 0, 0.0373));
      color: var(--win-text-primary, inherit);
    }
    :host(:active:not([disabled])) {
      background-color: var(--win-subtle-pressed, rgba(0, 0, 0, 0.0241));
      color: var(--win-text-secondary, inherit);
    }
    :host([aria-selected='true']),
    :host(.active) {
      color: var(--win-text-primary, inherit);
      font-weight: 600;
    }
    :host(:focus-visible) {
      border-radius: 4px;
      outline: 2px solid var(--win-focus-outer, currentColor);
      outline-offset: 1px;
      box-shadow: 0 0 0 1px var(--win-focus-inner, transparent);
    }
  `,
  'fluent-switch': `
    :host {
      width: 40px;
      height: 20px;
      padding: 0 3px;
      border-radius: 999px;
      background-color: var(--win-control-alt-secondary, rgba(0, 0, 0, 0.0241));
      border: 1px solid var(--win-strong-stroke, rgba(0, 0, 0, 0.4458));
      transition: background-color 110ms linear, border-color 110ms linear;
    }
    :host(:hover:not([disabled])) {
      background: var(--win-control-alt-tertiary, rgba(0, 0, 0, 0.0578));
      border-color: var(--win-strong-stroke, rgba(0, 0, 0, 0.4458));
    }
    :host(:active:not([disabled])) {
      background: var(--win-subtle-pressed, rgba(0, 0, 0, 0.08));
      border-color: var(--win-strong-stroke, rgba(0, 0, 0, 0.4458));
    }
    :host(:state(checked)),
    :host([checked]) {
      background: var(--win-accent-default, #0067c0);
      border-color: transparent;
    }
    :host(:state(checked):hover:not([disabled])),
    :host([checked]:hover:not([disabled])) {
      background: var(--win-accent-hover, #005fb8);
      border-color: transparent;
    }
    :host(:state(checked):active:not([disabled])),
    :host([checked]:active:not([disabled])) {
      background: var(--win-accent-pressed, #004e98);
      border-color: transparent;
    }
    .checked-indicator {
      width: 12px;
      height: 12px;
      border-radius: 999px;
      margin-inline-start: 0;
      background-color: var(--win-text-secondary, rgba(0, 0, 0, 0.6063));
      transition:
        width 110ms ${WIN11_EASE_ENTER},
        height 110ms ${WIN11_EASE_ENTER},
        margin-inline-start 167ms ${WIN11_EASE_ENTER},
        background-color 110ms linear;
    }
    :host(:hover:not([disabled])) .checked-indicator {
      width: 14px;
      height: 14px;
      background-color: var(--win-text-primary, rgba(0, 0, 0, 0.8956));
    }
    :host(:active:not([disabled])) .checked-indicator {
      width: 17px;
      height: 14px;
      background-color: var(--win-text-primary, rgba(0, 0, 0, 0.8956));
    }
    :host(:state(checked)) .checked-indicator,
    :host([checked]) .checked-indicator {
      background-color: var(--win-text-on-accent, #ffffff);
      margin-inline-start: calc(100% - 12px);
    }
    :host(:state(checked):hover:not([disabled])) .checked-indicator,
    :host([checked]:hover:not([disabled])) .checked-indicator {
      width: 14px;
      height: 14px;
      margin-inline-start: calc(100% - 14px);
      background-color: var(--win-text-on-accent, #ffffff);
    }
    :host(:state(checked):active:not([disabled])) .checked-indicator,
    :host([checked]:active:not([disabled])) .checked-indicator {
      width: 17px;
      height: 14px;
      margin-inline-start: calc(100% - 17px);
      background-color: var(--win-text-on-accent, #ffffff);
    }
    @media (prefers-reduced-motion: reduce) {
      :host,
      .checked-indicator {
        transition: none;
      }
    }
  `,
  'fluent-text-input': `
    .label {
      font-size: 14px;
      line-height: 20px;
      font-weight: 400;
      color: var(--win-text-primary, inherit);
      padding-bottom: 6px;
    }
    .root {
      min-height: 32px;
      border-radius: 4px;
      background-color: var(--win-control-bg, rgba(255, 255, 255, 0.70));
      border: 1px solid var(--win-control-stroke, rgba(0, 0, 0, 0.0578));
      border-bottom-color: var(--win-strong-stroke, rgba(0, 0, 0, 0.4458));
      transition: background-color 83ms linear, border-color 83ms linear;
    }
    :host(:hover:not([disabled])) .root {
      background-color: var(--win-control-bg-hover, rgba(249, 249, 249, 0.50));
      border-color: var(--win-control-stroke, rgba(0, 0, 0, 0.0578));
      border-bottom-color: var(--win-strong-stroke, rgba(0, 0, 0, 0.4458));
    }
    :host(:focus-within) .root {
      background-color: var(--win-input-bg-focus, #ffffff);
      border: 1px solid var(--win-control-stroke, rgba(0, 0, 0, 0.0578));
      border-bottom-color: transparent;
      outline: none;
    }
    .root::after {
      border-bottom: 2px solid var(--win-accent-default, #0067c0);
      transition-duration: 130ms;
      transition-timing-function: ${WIN11_EASE_ENTER};
      transition-delay: 0ms;
    }
  `
});

const SHADOW_SELECTOR = Object.keys(SHADOW_STYLE_RULES).join(',');
const shadowSheetCache = new Map();
const styledShadowRoots = new WeakSet();

function getShadowSheet(tagName) {
  const key = String(tagName || '').toLowerCase();
  const css = SHADOW_STYLE_RULES[key];
  if (!css || typeof CSSStyleSheet !== 'function') return null;
  let sheet = shadowSheetCache.get(key);
  if (!sheet) {
    try {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      shadowSheetCache.set(key, sheet);
    } catch (_) {
      return null;
    }
  }
  return sheet;
}

function attachShadowStyle(element) {
  const root = element?.shadowRoot;
  if (!root || styledShadowRoots.has(root) || !Array.isArray(root.adoptedStyleSheets)) return;
  const sheet = getShadowSheet(element.tagName);
  if (!sheet) return;
  try {
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    styledShadowRoots.add(root);
  } catch (_) {
    // Non-constructable environments silently keep light-DOM styles.
  }
}

export function applyMicaShadowStyles(root = document) {
  if (!root) return;
  if (root.matches?.(SHADOW_SELECTOR)) attachShadowStyle(root);
  if (!root.querySelectorAll) return;
  for (const element of root.querySelectorAll(SHADOW_SELECTOR)) {
    attachShadowStyle(element);
  }
}

function motionEnabled() {
  if (document.hidden || document.body?.hasAttribute('data-window-inactive')) return false;
  const pref = document.documentElement?.dataset?.motion || 'system';
  if (pref === 'reduce') return false;
  if (pref === 'full') return true;
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
}

function fluentIconSvg(name, { filled = false, extraClass = '' } = {}) {
  const paths = (filled && MICA_ICONS_FILLED[name]) || MICA_ICONS_REGULAR[name];
  if (!paths) return '';
  const variant = filled && MICA_ICONS_FILLED[name] ? 'filled' : 'regular';
  const cls = extraClass ? `ui-icon mica-fluent-icon ${extraClass}` : 'ui-icon mica-fluent-icon';
  return `<svg class="${cls}" data-icon-name="${name}" data-mica-icon="${name}:${variant}" viewBox="0 0 20 20" aria-hidden="true" focusable="false">${paths}</svg>`;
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

function prependSettingIcon(container, iconKey) {
  if (!container || container.dataset.micaCard || !iconKey) return;
  const slot = document.createElement('span');
  slot.className = 'mica-setting-icon';
  slot.setAttribute('aria-hidden', 'true');
  slot.innerHTML = fluentIconSvg(iconKey);
  container.prepend(slot);
  container.dataset.micaCard = '1';
}

function decorateDesktopSettings(content) {
  const stack = content?.querySelector?.('.settings-desktop-stack');
  if (!stack) return;
  for (const row of stack.querySelectorAll('.desktop-settings-body > label.field, .desktop-settings-body > .desktop-setting-switch-row')) {
    if (row.dataset.micaCard) continue;
    const control = row.querySelector('[name]');
    const iconKey = control && SETTING_FIELD_ICONS[control.getAttribute('name')];
    prependSettingIcon(row, iconKey);
  }
  const hubMode = stack.querySelector('.desktop-settings-body > fluent-radio-group.mode-toggle-group[name="hubMode"]');
  if (hubMode && !hubMode.dataset.micaCard) {
    prependSettingIcon(hubMode, SETTING_FIELD_ICONS.hubMode);
  }
  const hubSecretBlock = stack.querySelector('.desktop-settings-body > .desktop-hub-secret');
  if (hubSecretBlock && !hubSecretBlock.dataset.micaCard) {
    prependSettingIcon(hubSecretBlock, SETTING_FIELD_ICONS.hubSecret);
  }
  const updateHead = stack.querySelector('.desktop-update-panel > .desktop-setting-row:first-child');
  if (updateHead && !updateHead.dataset.micaCard) {
    prependSettingIcon(updateHead, 'settingUpdate');
  }
}

// Intercept single-select fluent-dropdown and row-action menus so Windows 11
// Mica renders true OS DWM-composited Acrylic popups via JiranWinNative.dll,
// falling back transparently to the upgraded WinUI 3 CSS popover when needed.
export function installMicaPopups(bridge) {
  if (!bridge || typeof bridge.showWindowPopup !== 'function') return;
  const app = document.getElementById('app');
  let fallback = false;

  async function open(event, trigger, nodes, selected, choose, reopen) {
    if (!nodes.length || !event.cancelable || fallback) return;
    event.preventDefault();
    if (event.type === 'beforetoggle') event.stopPropagation();
    if (app?.hasAttribute('data-popup-open')) return;

    const rect = trigger.getBoundingClientRect();
    const items = nodes.map((node) => ({
      label: node.textContent.trim(),
      disabled: Boolean(node.disabled),
      ...(node.classList?.contains('danger-btn') ? { danger: true } : {})
    }));
    const control = trigger.control || trigger;
    const previousExpanded = control.getAttribute('aria-expanded');

    app?.setAttribute('data-popup-open', '');
    trigger.setAttribute('data-menu-open', '');
    control.setAttribute('aria-expanded', 'true');
    try {
      const index = await bridge.showWindowPopup({
        items,
        selected,
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
        minWidth: Math.max(rect.width, selected >= 0 ? 140 : 168)
      }).catch(() => null);
      if (!trigger.isConnected || trigger.closest('[inert]') || trigger.disabled) return;
      if (index === null) {
        fallback = true;
        reopen();
      } else if (index === -1 || index === selected) {
        control.focus({ preventScroll: true });
      } else if (nodes[index]?.isConnected && !nodes[index].disabled) {
        choose(nodes[index]);
      }
    } finally {
      if (previousExpanded === null) control.removeAttribute('aria-expanded');
      else control.setAttribute('aria-expanded', fallback ? 'true' : 'false');
      fallback = false;
      trigger.removeAttribute('data-menu-open');
      app?.removeAttribute('data-popup-open');
      // Replay any background stats frame deferred while the native popup tracked.
      document.dispatchEvent(new Event('toggle'));
    }
  }

  document.addEventListener('keydown', (event) => {
    const summary = event.target.closest?.('details.row-action-menu > summary');
    if (event.key === 'ArrowDown' && summary && !summary.parentElement.open) {
      event.preventDefault();
      summary.click();
      return;
    }
    const dropdown = event.target.closest?.('fluent-dropdown');
    if (event.key === 'Tab' && dropdown && !dropdown.open && !dropdown.multiple && !dropdown.isCombobox) {
      event.stopPropagation();
    }
  }, true);

  document.addEventListener('beforetoggle', (event) => {
    if (event.newState !== 'open' || !event.target.matches?.('fluent-listbox')) return;
    const dropdown = event.target.closest('fluent-dropdown');
    if (!dropdown || dropdown.multiple || dropdown.isCombobox || dropdown.disabled) return;
    const options = [...event.target.querySelectorAll('fluent-option')].filter((option) => !option.hidden);
    open(event, dropdown, options, options.findIndex((option) => option.selected), (option) => {
      const index = dropdown.enabledOptions?.indexOf(option) ?? -1;
      if (index >= 0) dropdown.selectOption(index, true);
    }, () => event.target.showPopover?.());
  }, true);

  document.addEventListener('click', (event) => {
    const summary = event.target.closest?.('details.row-action-menu > summary');
    if (!summary) return;
    const menu = summary.parentElement;
    const actions = [...menu.querySelectorAll('.row-action-popover fluent-button')].filter((button) => !button.hidden);
    open(event, summary, actions, -1, (button) => button.click(), () => { menu.open = true; });
  }, true);
}

// Place a fixed/popover WinUI 3 Flyout anchored to a trigger, flipping cleanly
// when near viewport edges and exposing directional enter offsets.
function placeAnchoredFlyout(panel, anchor, { preferred = 'below', align = 'end', gap = 6, margin = 8 } = {}) {
  if (!panel || !anchor?.isConnected) return;
  const rect = anchor.getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  const width = panel.offsetWidth || 260;
  const height = panel.offsetHeight || 160;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let x;
  let y;
  let enterY;
  let enterX = 0;

  if (preferred === 'right') {
    x = rect.right + gap;
    if (x + width > vw - margin) x = Math.max(margin, rect.left - width - gap);
    y = Math.max(margin, Math.min(rect.bottom - height, vh - height - margin));
    enterX = -8;
    enterY = 0;
  } else {
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openAbove = preferred === 'above'
      ? (spaceAbove >= height + gap || spaceAbove >= spaceBelow)
      : (spaceBelow < height + gap && spaceAbove > spaceBelow);
    x = align === 'start'
      ? Math.max(margin, Math.min(rect.left, vw - width - margin))
      : Math.max(margin, Math.min(rect.right - width, vw - width - margin));
    y = openAbove
      ? Math.max(margin, rect.top - height - gap)
      : Math.min(vh - height - margin, rect.bottom + gap);
    enterY = openAbove ? 8 : -8;
  }

  panel.style.left = `${Math.round(x)}px`;
  panel.style.top = `${Math.round(y)}px`;
  panel.style.setProperty('--flyout-enter-x', `${enterX}px`);
  panel.style.setProperty('--flyout-enter-y', `${enterY}px`);
}

function installAnchoredPanels(content) {
  const range = document.getElementById('rangePopover');
  const rangeCard = range?.querySelector('.popover-card');
  const calendarButton = document.getElementById('customRangeBtn');
  const filterButton = () => content?.querySelector('[data-analysis-toggle]');
  let openFilter = null;

  const layout = () => {
    if (openFilter?.isConnected && openFilter.matches?.(':popover-open')) {
      const anchor = filterButton();
      if (anchor) placeAnchoredFlyout(openFilter, anchor, { preferred: 'below', align: 'end', gap: 6 });
    }
    if (range && rangeCard && calendarButton && !range.classList.contains('hidden')) {
      placeAnchoredFlyout(rangeCard, calendarButton, { preferred: 'below', align: 'end', gap: 6 });
    }
  };

  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
  if (rangeCard) sizes?.observe(rangeCard);

  document.addEventListener('beforetoggle', (event) => {
    const panel = event.target;
    if (panel?.id !== 'analysis-filter-panel') return;
    const opening = event.newState === 'open';
    filterButton()?.setAttribute('aria-expanded', String(opening));
    if (!opening) {
      sizes?.unobserve(panel);
      if (openFilter === panel) openFilter = null;
      delete panel.dataset.resumed;
      return;
    }
    if (openFilter && openFilter !== panel) sizes?.unobserve(openFilter);
    openFilter = panel;
    sizes?.observe(panel);
    queueMicrotask(() => {
      if (!panel.matches?.(':popover-open')) return;
      applyMicaShadowStyles(panel);
      upgradeIcons(panel);
      layout();
      if (!panel.hasAttribute('data-resumed')) {
        panel.querySelector('fluent-dropdown:not([disabled])')?.focus({ preventScroll: true });
      }
    });
  }, true);

  if (range) {
    new MutationObserver(() => {
      if (!range.classList.contains('hidden')) {
        requestAnimationFrame(layout);
      }
    }).observe(range, { attributes: true, attributeFilter: ['class', 'aria-hidden'] });
  }

  window.addEventListener('resize', layout);
  document.addEventListener('scroll', layout, { capture: true, passive: true });
}

function installNavigationPane(sidebar) {
  const compactMedia = window.matchMedia('(860px < width < 1008px)');
  const wideMedia = window.matchMedia('(width >= 1008px)');

  const menuSource = document.getElementById('menuToggle');
  const menu = menuSource.cloneNode(true);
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

  function isCompact() {
    if (compactMedia.matches) return !sidebar.classList.contains('mica-expanded');
    if (wideMedia.matches) return document.body.classList.contains('mica-nav-collapsed');
    return false;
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

  // Convert the desktop sync status card into a WinUI 3 In-App Acrylic Flyout
  // popover that opens upward (or rightward in 48px compact rail) without ever
  // shifting the Settings nav item above it.
  const status = document.getElementById('desktopSyncStatus');
  const head = status?.querySelector('.desktop-sync-head');
  const grid = status?.querySelector('.desktop-sync-grid');
  if (status && head && grid) {
    grid.id ||= 'desktopSyncGrid';
    grid.classList.add('mica-sync-flyout');
    grid.setAttribute('popover', 'auto');
    grid.setAttribute('role', 'dialog');

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'mica-sync-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-haspopup', 'dialog');
    toggle.setAttribute('aria-controls', grid.id);
    toggle.setAttribute('popovertarget', grid.id);

    const ico = document.createElement('span');
    ico.className = 'mica-sync-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.innerHTML = fluentIconSvg('sync');

    const titleSpan = head.querySelector('[data-i18n="desktop.sync.title"]');
    if (titleSpan) titleSpan.classList.add('mica-sync-title');
    const sourceSpan = head.querySelector('#desktopSnapshotSource');

    const chevron = document.createElement('span');
    chevron.className = 'mica-sync-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = fluentIconSvg('chevronDown');

    toggle.append(ico, ...head.childNodes, chevron);
    head.replaceWith(toggle);

    // Mirror title + source inside the flyout header so 48px compact mode still
    // presents complete status context.
    const flyoutHead = document.createElement('div');
    flyoutHead.className = 'mica-sync-flyout-head';
    const flyoutTitle = document.createElement('strong');
    flyoutTitle.className = 'mica-sync-flyout-title';
    const flyoutSource = document.createElement('span');
    flyoutSource.className = 'mica-sync-flyout-source';
    flyoutHead.append(flyoutTitle, flyoutSource);
    grid.prepend(flyoutHead);

    const syncFlyoutMeta = () => {
      const titleText = titleSpan?.textContent?.trim() || '';
      const sourceText = sourceSpan?.textContent?.trim() || '';
      flyoutTitle.textContent = titleText;
      flyoutSource.textContent = sourceText;
      if (titleText) grid.setAttribute('aria-label', titleText);
    };
    syncFlyoutMeta();
    const metaObserver = new MutationObserver(syncFlyoutMeta);
    if (titleSpan) metaObserver.observe(titleSpan, { childList: true, characterData: true, subtree: true });
    if (sourceSpan) metaObserver.observe(sourceSpan, { childList: true, characterData: true, subtree: true });

    const positionSyncFlyout = () => {
      if (!grid.matches?.(':popover-open')) return;
      const compact = isCompact();
      const rect = toggle.getBoundingClientRect();
      grid.style.minWidth = compact ? '236px' : `${Math.max(228, Math.round(rect.width))}px`;
      placeAnchoredFlyout(grid, toggle, {
        preferred: compact ? 'right' : 'above',
        align: 'start',
        gap: compact ? 8 : 6
      });
    };

    const setSyncOpenState = (open) => {
      status.classList.toggle('mica-sync-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      if (open) {
        syncFlyoutMeta();
        requestAnimationFrame(positionSyncFlyout);
      }
    };

    if (typeof grid.showPopover === 'function') {
      grid.addEventListener('beforetoggle', (event) => {
        if (event.newState === 'open') {
          syncFlyoutMeta();
          queueMicrotask(positionSyncFlyout);
        }
      });
      grid.addEventListener('toggle', (event) => {
        setSyncOpenState(event.newState === 'open');
        if (event.newState === 'open') positionSyncFlyout();
      });
      window.addEventListener('resize', positionSyncFlyout);
      sidebar.addEventListener('scroll', positionSyncFlyout, { passive: true });
    } else {
      toggle.addEventListener('click', () => {
        setSyncOpenState(!status.classList.contains('mica-sync-open'));
      });
    }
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

  const prevBtn = range.querySelector('.range-calendar .calendar-head [data-month="-1"]');
  const nextBtn = range.querySelector('.range-calendar .calendar-head [data-month="1"]');
  if (prevBtn) prevBtn.innerHTML = fluentIconSvg('chevronDown', { extraClass: 'mica-chevron-up' });
  if (nextBtn) nextBtn.innerHTML = fluentIconSvg('chevronDown');

  const grid = range.querySelector('.range-calendar .calendar-days');
  range.querySelector('.range-calendar')?.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-month]');
    if (!btn || !grid || !motionEnabled() || typeof grid.animate !== 'function') return;
    const dir = Number(btn.dataset.month) > 0 ? 1 : -1;
    grid.animate([
      { opacity: 0.25, transform: `translateY(${dir * 8}px)` },
      { opacity: 1, transform: 'translateY(0)' }
    ], { duration: 150, easing: WIN11_EASE_ENTER });
  });

  const observer = new MutationObserver(() => {
    if (!range.classList.contains('hidden')) refresh();
  });
  observer.observe(range, { attributes: true, attributeFilter: ['class', 'aria-hidden'] });
}

// Native dialog handles modality and focus containment. Smoothly animate exit
// before invoking the shared close button, and restore focus by record identity.
function installDetailPane() {
  const content = document.getElementById('content');
  let restore;
  content.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-select-model], [data-select-session]');
    if (!trigger) return;
    const attr = trigger.hasAttribute('data-select-model') ? 'data-select-model' : 'data-select-session';
    restore = `[${attr}="${CSS.escape(trigger.getAttribute(attr))}"]`;
  }, true);

  function closeWithExit(pane, back) {
    if (!pane || !back) return;
    if (pane.dataset.micaClosing === '1') return;
    if (!motionEnabled() || typeof pane.animate !== 'function') {
      back.click();
      return;
    }
    pane.dataset.micaClosing = '1';
    const anim = pane.animate([
      { opacity: 1, transform: 'translateX(0)' },
      { opacity: 0, transform: 'translateX(20px)' }
    ], { duration: 120, easing: WIN11_EASE_EXIT, fill: 'forwards' });
    const finalize = () => {
      if (pane.isConnected) back.click();
    };
    anim.onfinish = finalize;
    anim.oncancel = finalize;
  }

  const observer = new MutationObserver(() => {
    const pane = content.querySelector('.usage-detail-pane');
    if (pane?.open) return;
    if (!pane) {
      if (restore) content.querySelector(restore)?.focus({ preventScroll: true });
      restore = null;
      return;
    }
    const back = pane.querySelector('[data-close-model], [data-close-session]');
    if (back) {
      back.addEventListener('click', (event) => {
        if (pane.dataset.micaClosing === '1') return;
        if (!motionEnabled() || typeof pane.animate !== 'function') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeWithExit(pane, back);
      }, true);
    }
    pane.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeWithExit(pane, back);
    });
    pane.addEventListener('click', (event) => {
      if (event.target === pane && event.clientX < pane.getBoundingClientRect().left) {
        closeWithExit(pane, back);
      }
    });
    pane.showModal();
  });
  observer.observe(content, { childList: true });
}

// WinUI 3 Connected Pipe selection indicator with per-segment easing and
// distance-proportional stretch. Never replays on quiet data refreshes.
function animatePipeIndicator(fromRect, current, pseudoElement, vertical) {
  if (!fromRect || !current || !current.getClientRects?.().length) return;
  if (!motionEnabled() || typeof current.animate !== 'function') return;
  const toRect = current.getBoundingClientRect();
  const dx = fromRect.left - toRect.left + (fromRect.width - toRect.width) / 2;
  const dy = fromRect.top - toRect.top + (vertical ? (fromRect.height - toRect.height) / 2 : fromRect.height - toRect.height);
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return;

  const stretch = Math.min(2.05, 1 + Math.min(distance, 260) / 185);
  const scaleExpr = vertical ? `scaleY(${stretch.toFixed(2)})` : `scaleX(${stretch.toFixed(2)})`;
  const duration = Math.round(Math.min(240, Math.max(175, 165 + distance * 0.18)));

  current.animate([
    { transform: `translate(${dx}px, ${dy}px)`, easing: WIN11_EASE_PIPE_STRETCH },
    { transform: `translate(${dx * 0.34}px, ${dy * 0.34}px) ${scaleExpr}`, offset: 0.36, easing: WIN11_EASE_ENTER },
    { transform: 'none' }
  ], { duration, pseudoElement });
}

function followSelection(group, selector, pseudoElement) {
  if (!group) return;
  let previousIndex = -1;
  const vertical = group.id === 'primaryNav';
  const itemSelector = vertical ? '.nav-btn' : '.choice-option';

  const update = () => {
    const current = group.querySelector(selector);
    if (!current) return;
    const items = [...group.querySelectorAll(itemSelector)];
    const index = items.indexOf(current);
    const from = previousIndex >= 0 ? items[previousIndex] : null;
    previousIndex = index;
    if (!from || from === current || !group.getClientRects?.().length) return;
    animatePipeIndicator(from.getBoundingClientRect(), current, pseudoElement, vertical);
  };

  new MutationObserver(update).observe(group, vertical
    ? { childList: true }
    : { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  update();
}

// Track dynamic SelectorBar groups inside #content (Usage tm-tablist, chart
// .seg controls, Settings hubMode) across synchronous DOM rebuilds.
function installContentSelectorPipes(content) {
  let pending = null;

  const captureFromEvent = (target) => {
    const tab = target?.closest?.('tm-tablist fluent-tab');
    if (tab) {
      const list = tab.closest('tm-tablist');
      const current = list?.querySelector('fluent-tab.active, fluent-tab[aria-selected="true"]');
      if (current && current !== tab) {
        pending = {
          kind: 'tablist',
          id: list.id || 'usage-tabs',
          fromRect: current.getBoundingClientRect(),
          fromKey: current.dataset.usageTab || current.id || ''
        };
      }
      return;
    }
    const segOption = target?.closest?.('.seg .choice-option, .mode-toggle-group .mode-toggle');
    if (segOption) {
      const group = segOption.closest('fluent-radio-group');
      const name = group?.getAttribute('name');
      const current = group?.querySelector('.selected');
      if (name && current && current !== segOption) {
        pending = {
          kind: 'radio',
          name,
          fromRect: current.getBoundingClientRect(),
          fromKey: current.querySelector('fluent-radio')?.value || ''
        };
      }
    }
  };

  content.addEventListener('pointerdown', (event) => captureFromEvent(event.target), true);
  content.addEventListener('keydown', (event) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
      captureFromEvent(event.target);
    }
  }, true);

  const observer = new MutationObserver(() => {
    if (!pending) return;
    if (pending.kind === 'tablist') {
      const list = content.querySelector('tm-tablist');
      const next = list?.querySelector('fluent-tab.active, fluent-tab[aria-selected="true"]');
      const nextKey = next?.dataset?.usageTab || next?.id || '';
      if (!next || nextKey === pending.fromKey) return;
      const fromRect = pending.fromRect;
      pending = null;
      animatePipeIndicator(fromRect, next, '::after', false);
      return;
    }
    if (pending.kind === 'radio') {
      const group = content.querySelector(`fluent-radio-group[name="${CSS.escape(pending.name)}"]`);
      const next = group?.querySelector('.selected');
      const nextKey = next?.querySelector('fluent-radio')?.value || '';
      if (!next || nextKey === pending.fromKey) return;
      const fromRect = pending.fromRect;
      pending = null;
      animatePipeIndicator(fromRect, next, '::after', false);
    }
  });
  observer.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-selected'] });
}

// WinUI 3 semantic navigation transitions:
// - Top-level page switches: light staggered EntranceNavigationTransitionInfo
// - Usage sub-tab switches: directional horizontal SlideNavigationTransitionInfo
// - <details> expansions: smooth height+opacity reveal
// Silent background stats frames never trigger any transition.
function installMicaViewTransitions(content) {
  let lastUsageTabId = '';
  let lastUsageTabIndex = -1;

  function currentUsageTabState() {
    const panel = content.querySelector('.usage-tabpanel');
    const tabId = panel?.getAttribute('aria-labelledby') || '';
    if (!panel || !tabId) return { panel: null, tabId: '', index: -1 };
    const tabs = [...content.querySelectorAll('tm-tablist fluent-tab')];
    const index = tabs.findIndex((tab) => tab.id === tabId || tab.classList.contains('active'));
    return { panel, tabId, index };
  }

  content.addEventListener('mica-view-enter', (event) => {
    const view = event.detail?.view || '';
    const state = currentUsageTabState();
    lastUsageTabId = state.tabId;
    lastUsageTabIndex = state.index;
    if (!motionEnabled()) return;

    const root = view === 'usage' ? (state.panel || content) : content;
    const targets = [...root.querySelectorAll(':scope > .panel, :scope > .settings-layout > .settings-desktop-stack > .desktop-settings-group, :scope > .usage-metric-strip, :scope > .overview-workspace > *, :scope > .devices-layout > *, :scope > .tools-layout > *, :scope > .provider-limit-groups > *')];
    const animateList = targets.length ? targets.slice(0, 5) : [root];

    animateList.forEach((node, idx) => {
      if (typeof node.animate !== 'function') return;
      node.animate([
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, offset: 0.58 },
        { opacity: 1, transform: 'translateY(0)' }
      ], {
        duration: 215,
        delay: idx * 24,
        easing: WIN11_EASE_ENTER,
        fill: 'backwards'
      });
    });
  });

  // Directional horizontal Slide when moving between Usage sub-tabs.
  new MutationObserver(() => {
    const { panel, tabId, index } = currentUsageTabState();
    if (!tabId) {
      lastUsageTabId = '';
      lastUsageTabIndex = -1;
      return;
    }
    if (lastUsageTabId && tabId !== lastUsageTabId && panel && motionEnabled() && typeof panel.animate === 'function') {
      const dir = lastUsageTabIndex >= 0 && index >= 0 && index < lastUsageTabIndex ? -1 : 1;
      panel.animate([
        { opacity: 0, transform: `translateX(${dir * 18}px)` },
        { opacity: 1, offset: 0.55 },
        { opacity: 1, transform: 'translateX(0)' }
      ], { duration: 205, easing: WIN11_EASE_ENTER });
    }
    lastUsageTabId = tabId;
    lastUsageTabIndex = index;
  }).observe(content, { childList: true });

  // Smooth height + opacity reveal on user-expanded <details> rows.
  document.addEventListener('toggle', (event) => {
    const details = event.target;
    if (details?.tagName !== 'DETAILS' || !details.open) return;
    if (details.dataset.restoredOpen) {
      delete details.dataset.restoredOpen;
      return;
    }
    if (!motionEnabled()) return;
    const body = details.querySelector('.usage-row-detail, .device-detail-body, .status-tags');
    if (!body || typeof body.animate !== 'function') return;
    const height = body.scrollHeight || 0;
    if (height > 0) {
      body.animate([
        { opacity: 0, maxHeight: '0px', transform: 'translateY(-4px)', overflow: 'hidden' },
        { opacity: 1, maxHeight: `${height}px`, transform: 'translateY(0)', overflow: 'hidden' }
      ], { duration: 190, easing: WIN11_EASE_ENTER });
    } else {
      body.animate([
        { opacity: 0, transform: 'translateY(-4px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ], { duration: 170, easing: WIN11_EASE_ENTER });
    }
  }, true);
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
    if (!duration || !chart || !motionEnabled()) return;
    const bars = chart.querySelectorAll('.chart-bar');
    const heights = bars.length > 90 ? null : new Map([...bars].map((bar) => {
      const box = bar.getBBox();
      return [box.x, box.height];
    }));
    requestAnimationFrame(() => {
      const next = content.querySelector('.trend-plot .chart-svg');
      if (!next || next === chart) return;
      const timing = { duration, easing: WIN11_EASE_ENTER };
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

export function installMicaWorkspace(bridge) {
  installMicaPopups(bridge);
  installDetailPane();

  const primaryNav = document.getElementById('primaryNav');
  const periodTabs = document.getElementById('periodTabs');
  const content = document.getElementById('content');
  const sidebar = document.getElementById('navigationPane');

  followSelection(primaryNav, '.nav-btn.active', '::before');
  followSelection(periodTabs, '.choice-option.selected', '::after');
  installContentSelectorPipes(content);
  installMicaViewTransitions(content);
  installAnchoredPanels(content);
  installMetricTransition();

  const isCompact = installNavigationPane(sidebar);
  installCompactTooltips(sidebar, isCompact);
  installMicaCalendar();

  // Upgrade static and dynamically rendered UI icons to official 20px Fluent
  // Regular / Filled glyphs, attach WinUI 3 Shadow DOM stylesheets, and stamp
  // Windows 11 SettingsCard icons.
  upgradeIcons(document);
  applyMicaShadowStyles(document);
  decorateDesktopSettings(content);

  if (typeof customElements !== 'undefined' && typeof customElements.whenDefined === 'function') {
    for (const tag of Object.keys(SHADOW_STYLE_RULES)) {
      customElements.whenDefined(tag).then(() => applyMicaShadowStyles(document)).catch(() => {});
    }
  }

  const navIconObserver = new MutationObserver(() => upgradeIcons(primaryNav));
  navIconObserver.observe(primaryNav, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  let contentSweepQueued = false;
  const sweepContent = () => {
    contentSweepQueued = false;
    upgradeIcons(content);
    applyMicaShadowStyles(content);
    decorateDesktopSettings(content);
  };
  const contentObserver = new MutationObserver(() => {
    if (contentSweepQueued) return;
    contentSweepQueued = true;
    queueMicrotask(sweepContent);
  });
  contentObserver.observe(content, { childList: true, subtree: true });

  // Catch body-level portals (e.g. .inline-prompt) and late Fluent upgrades.
  const bodyObserver = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        upgradeIcons(node);
        applyMicaShadowStyles(node);
      }
    }
  });
  bodyObserver.observe(document.body, { childList: true });

  // Catch app.js's initial renderStaticUiIcons() pass on shell icon slots.
  const shellSlots = document.querySelectorAll('.ui-icon-slot[data-ui-icon]');
  const slotObserver = new MutationObserver((records) => {
    for (const record of records) upgradeIcons(record.target);
  });
  for (const slot of shellSlots) slotObserver.observe(slot, { childList: true });
}
