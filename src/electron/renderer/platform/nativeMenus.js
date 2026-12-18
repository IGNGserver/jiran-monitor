import { rowCommand } from '../../../shared-ui/core/workspaceActions.js';
import { dispatchAction } from '../../../shared-ui/core/presentation.js';

// One tracking session per window. Null requests the HTML fallback, while -1
// means the user dismissed the menu. Both paths release deferred data frames.
export function installNativeMenus(bridge, { placement, dropdowns = true, danger = false, acceptAnchor, rowContext }) {
  if (!bridge || typeof bridge.showWindowPopup !== 'function') return;
  const lifetime = new AbortController();
  const app = document.getElementById('app');
  let fallback = false;

  async function open(event, trigger, nodes, selected, choose, reopen, labels) {
    if (!nodes.length || !event.cancelable || fallback) return;
    const cancelled = event.defaultPrevented;
    event.preventDefault();
    if (event.type === 'beforetoggle') event.stopPropagation();
    if (app?.hasAttribute('data-popup-open')) return;

    const rect = trigger.getBoundingClientRect();
    if (acceptAnchor && !acceptAnchor(trigger, rect, cancelled)) return;
    const items = nodes.map((node, index) => ({
      label: labels?.[index] ?? node.textContent.trim(),
      disabled: Boolean(node.disabled),
      ...(danger && node.classList?.contains('danger-btn') ? { danger: true } : {})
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
        ...(event.type === 'contextmenu' && event.button === 2
          ? { x: event.clientX, y: event.clientY } : placement(rect, selected))
      }).catch(() => null);
      if (lifetime.signal.aborted || !trigger.isConnected || trigger.closest('[inert]') || trigger.disabled) return;
      // A menu can outlive its panel even while its trigger is connected.
      // Validate before applying a choice, returning focus or opening HTML.
      if (acceptAnchor && !acceptAnchor(trigger, rect)) return;
      if (index === null) {
        fallback = true;
        reopen();
      } else if (index === -1 || index === selected) {
        control.focus({ preventScroll: true });
      } else if (nodes[index]?.isConnected && !nodes[index].disabled) {
        choose(nodes[index], index);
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

  if (rowContext) document.addEventListener('contextmenu', event => {
    if (event.defaultPrevented || event.target.closest('input, textarea, [contenteditable], .row-action-menu')) return;
    const commands = rowContext(event.target);
    if (!commands?.length) return;
    const trigger = commands[0].node;
    void open(event, trigger, commands.map(item => item.node), -1,
      (_, index) => commands[index].run(), () => trigger.focus({ preventScroll: true }),
      commands.map(item => item.label));
  }, { capture: true, signal: lifetime.signal });

  document.addEventListener('keydown', (event) => {
    const summary = event.target.closest?.('details.row-action-menu > summary');
    if (event.key === 'ArrowDown' && summary && !summary.parentElement.open) {
      openCommands(event, summary);
      if (!event.defaultPrevented) {
        event.preventDefault();
        summary.parentElement.open = true;
      }
      return;
    }
    if (!dropdowns) return;
    const dropdown = event.target.closest?.('fluent-dropdown');
    if (event.key === 'Tab' && dropdown && !dropdown.open && !dropdown.multiple && !dropdown.isCombobox) {
      event.stopPropagation();
    }
  }, { capture: true, signal: lifetime.signal });

  document.addEventListener('beforetoggle', (event) => {
    if (!dropdowns || event.newState !== 'open' || !event.target.matches?.('fluent-listbox')) return;
    const dropdown = event.target.closest('fluent-dropdown');
    if (!dropdown || dropdown.multiple || dropdown.isCombobox || dropdown.disabled) return;
    const options = [...event.target.querySelectorAll('fluent-option')].filter((option) => !option.hidden);
    open(event, dropdown, options, options.findIndex((option) => option.selected), (option) => {
      const index = dropdown.enabledOptions?.indexOf(option) ?? -1;
      if (index >= 0) dropdown.selectOption(index, true);
    }, () => event.target.showPopover?.());
  }, { capture: true, signal: lifetime.signal });

  function openCommands(event, summary) {
    const menu = summary.parentElement;
    const actions = [...menu.querySelectorAll('.row-action-popover fluent-button')].filter(button => !button.hidden);
    const commands = new Map(actions.map(button => [button, rowCommand(button)]));
    if (actions.some(button => !button.disabled && !commands.get(button))) return;
    void open(event, summary, actions, -1, button => dispatchAction('handleRowAction', commands.get(button)), () => { menu.open = true; });
  }

  document.addEventListener('click', event => {
    const summary = event.target.closest?.('details.row-action-menu > summary');
    if (summary) openCommands(event, summary);
  }, { capture: true, signal: lifetime.signal });
  return () => lifetime.abort();
}
