// Use a transient AppKit popover for the multi-field editor. Only display
// titles cross IPC. Match live changes against the current shared fields
// because applying a choice replaces the content subtree.
export function installMacFilter(bridge, content) {
  const app = document.getElementById('app');
  const panel = () => content.querySelector('#analysis-filter-panel[popover]');
  const trigger = () => content.querySelector('[data-analysis-toggle][popovertarget]');
  let revision = 0;
  let active;
  const view = () => content.querySelector('.usage-header-bar') ? 'usage' : 'trends';
  function dismiss() {
    if (!active || active.closing) return;
    active.closing = true;
    bridge.showFilter(null).catch(() => {});
  }
  function isCurrent() {
    return active && !active.closing && active.view === view() && panel() && trigger();
  }
  new MutationObserver(() => {
    if (!active) return;
    if (!isCurrent()) dismiss();
    else trigger().setAttribute('aria-expanded', 'true');
  }).observe(content, { childList: true });
  document.addEventListener('keydown', event => {
    if (active && event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  }, true);
  document.querySelector('.main').addEventListener('scroll', () => {
    if (active?.view === 'trends') dismiss();
  }, { passive: true });

  bridge.onFilterSelection((id, field, index) => {
    if (!isCurrent() || active.id !== id) return;
    const entry = active.fields[field];
    const value = entry?.values[index];
    if (value === undefined) return;
    const dropdown = panel().querySelectorAll('[data-analysis-filter]')[field];
    if (!dropdown || dropdown.disabled || dropdown.dataset.analysisFilter !== entry.name) return;
    const next = dropdown.enabledOptions.findIndex(option => option.value === value);
    if (next >= 0 && dropdown.value !== value) dropdown.selectOption(next, true);
  });

  document.addEventListener('click', async event => {
    const button = event.target.closest?.('[data-analysis-toggle][popovertarget]');
    if (!button || !bridge.showFilter || event.defaultPrevented) return;
    const origin = panel();
    if (!origin || origin.matches(':popover-open')) return;
    event.preventDefault();
    if (active) return dismiss();
    const id = ++revision;
    const fields = [...origin.querySelectorAll('[data-analysis-filter]')].map(dropdown => {
      const options = [...dropdown.querySelectorAll('fluent-option')];
      return {
        name: dropdown.dataset.analysisFilter, disabled: Boolean(dropdown.disabled),
        selected: options.findIndex(option => option.value === dropdown.value),
        items: options.map(option => option.textContent.trim()),
        values: options.map(option => option.value)
      };
    });
    const saved = [...origin.querySelectorAll('[data-apply-saved-view]')];
    const { x, y, width, height } = button.getBoundingClientRect();
    const motion = document.documentElement.dataset.motion;
    active = { id, fields, view: view() };
    app.setAttribute('data-filter-open', '');
    button.setAttribute('aria-expanded', 'true');
    const result = await bridge.showFilter({
      x, y, width, height, id, locale: document.documentElement.lang || 'en',
      reduceMotion: motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches,
      fields: fields.map(({ name, disabled, selected, items }) => ({ name, disabled, selected, items })),
      saved: saved.map(node => node.textContent.trim()),
      projectActive: Boolean(content.querySelector('[data-clear-analysis=project]'))
    }).catch(() => null);
    const current = isCurrent();
    active = null;
    app.removeAttribute('data-filter-open');
    trigger()?.setAttribute('aria-expanded', 'false');
    if (current) {
      if (!result) {
        panel().showPopover({ source: trigger() });
      } else if (result.action === 'save' || result.action === 'clear') {
        panel().querySelector(result.action === 'save' ? '[data-save-analysis-view]' : '[data-clear-analysis]')?.click();
      } else if (result.action === 'apply' || result.action === 'delete') {
        const savedId = saved[result.index]?.dataset.applySavedView;
        const attr = 'data-' + result.action + '-saved-view';
        if (savedId) [...panel().querySelectorAll('[' + attr + ']')].find(node => node.getAttribute(attr) === savedId)?.click();
      }
    }
    document.dispatchEvent(new Event('toggle'));
  }, true);
}
