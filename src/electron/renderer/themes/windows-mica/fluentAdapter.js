import { WIN11_EASE_ENTER, WIN11_EASE_EXIT } from './motion.js';
// Only this adapter depends on Fluent shadow internals.
export const SHADOW_STYLE_RULES = Object.freeze({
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
    :host-context(html[data-theme-switching]) .control,
    :host-context(html[data-theme-switching]) :where(slot[name='indicator'] > *, ::slotted([slot='indicator'])) {
      transition: none !important;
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
    :host-context(html[data-theme-switching]) {
      transition: none !important;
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
    :host-context(html[data-theme-switching]) {
      transition: none !important;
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
    :host-context(html[data-theme-switching]),
    :host-context(html[data-theme-switching]) .checked-indicator {
      transition: none !important;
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
    :host-context(html[data-theme-switching]) .root,
    :host-context(html[data-theme-switching]) .root::after {
      transition: none !important;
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
