// Translate the existing single-choice and row-action controls into NSMenus.
// Keep the original nodes for semantics, focus and delegated change handlers.
export function installMacPopups(bridge) {
  const app = document.getElementById('app');
  let fallback = false;

  async function open(event, trigger, nodes, selected, choose, reopen) {
    if (!nodes.length || !event.cancelable || fallback) return;
    event.preventDefault();
    // Fluent marks the dropdown open even on a cancelled beforetoggle. Its
    // focusout handler would then toggle the hidden listbox back open.
    if (event.type === 'beforetoggle') event.stopPropagation();
    if (app.hasAttribute('data-popup-open')) return;
    const rect = trigger.getBoundingClientRect();
    const items = nodes.map(node => ({ label: node.textContent.trim(), disabled: Boolean(node.disabled) }));
    const control = trigger.control || trigger;
    const previousExpanded = control.getAttribute('aria-expanded');
    app.setAttribute('data-popup-open', '');
    trigger.setAttribute('data-menu-open', '');
    control.setAttribute('aria-expanded', 'true');
    try {
      const index = await bridge.showWindowPopup({
        reduceMotion: document.documentElement.dataset.motion === 'reduce',
        anchorX: rect.left + rect.width / 2, anchorY: rect.top + rect.height / 2,
        items, selected, x: rect.left, y: selected >= 0 ? rect.top : rect.bottom + 3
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
      app.removeAttribute('data-popup-open');
      // Replay any data frame deferred while the native menu was tracking.
      document.dispatchEvent(new Event('toggle'));
    }
  }

  // Both keyboard and pointer activation go through the same popover event.
  document.addEventListener('keydown', event => {
    const summary = event.target.closest?.('details.row-action-menu > summary');
    if (event.key === 'ArrowDown' && summary && !summary.parentElement.open) {
      event.preventDefault();
      summary.click();
      return;
    }
    const dropdown = event.target.closest?.('fluent-dropdown');
    if (event.key === 'Tab' && dropdown && !dropdown.open && !dropdown.multiple && !dropdown.isCombobox) {
      // Let the browser advance focus without Fluent trying to open a menu.
      event.stopPropagation();
    }
  }, true);

  document.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open' || !event.target.matches('fluent-listbox')) return;
    const dropdown = event.target.closest('fluent-dropdown');
    if (!dropdown || dropdown.multiple || dropdown.isCombobox || dropdown.disabled) return;
    const options = [...event.target.querySelectorAll('fluent-option')].filter(option => !option.hidden);
    open(event, dropdown, options, options.findIndex(option => option.selected), option => {
      const index = dropdown.enabledOptions.indexOf(option);
      if (index >= 0) dropdown.selectOption(index, true);
    }, () => event.target.showPopover());
  }, true);

  document.addEventListener('click', event => {
    const summary = event.target.closest('details.row-action-menu > summary');
    if (!summary) return;
    const menu = summary.parentElement;
    const actions = [...menu.querySelectorAll('.row-action-popover fluent-button')].filter(button => !button.hidden);
    open(event, summary, actions, -1, button => button.click(), () => { menu.open = true; });
  }, true);
}
