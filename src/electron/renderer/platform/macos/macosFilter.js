import { dispatchAction } from '../../../../shared-ui/core/presentation.js';

// Use a transient AppKit panel for the multi-field editor. Only display
// titles cross IPC. Match live changes against the current shared fields
// because applying a choice replaces the content subtree.
export function installMacFilter(bridge, content, own) {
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
  function readFields(origin) {
    return [...origin.querySelectorAll('[data-analysis-filter]')].map(dropdown => {
      const options = [...dropdown.querySelectorAll('fluent-option')];
      return {
        name: dropdown.dataset.analysisFilter, disabled: dropdown.hasAttribute('disabled'),
        selected: options.findIndex(option => option.hasAttribute('selected')),
        items: options.map(option => option.textContent.trim()),
        values: options.map(option => option.getAttribute('value'))
      };
    });
  }
  function displayFields(fields) {
    return fields.map(({ name, disabled, selected, items }) => ({ name, disabled, selected, items }));
  }
  function projectActive() {
    return Boolean(content.querySelector('[data-clear-analysis=project]'));
  }
  const observer = new MutationObserver(() => {
    if (!active) return;
    if (!isCurrent()) return dismiss();
    trigger().setAttribute('aria-expanded', 'true');
    // Read the attributes produced by render(), before Fluent upgrades.
    // Keep the value lookup local even if display titles are duplicates.
    const session = active;
    const fields = readFields(panel());
    const project = projectActive();
    if (session.project === project && JSON.stringify(fields) === JSON.stringify(session.fields)) return;
    session.fields = fields;
    session.project = project;
    bridge.showFilter({
      update: true, id: session.id, fields: displayFields(fields), saved: session.saved, projectActive: project
    }).then(ok => {
      if (!ok && active === session) dismiss();
    }).catch(() => { if (active === session) dismiss(); });
  });
  observer.observe(content, { childList: true });
  own(() => { observer.disconnect(); dismiss(); });
  document.addEventListener('keydown', event => {
    if (active && event.key === 'Escape' && !event.isComposing && !document.querySelector('#rangePopover:not(.hidden)')) {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  }, true);
  document.querySelector('.main').addEventListener('scroll', () => {
    if (active?.view === 'trends') dismiss();
  }, { passive: true });

  own(bridge.onFilterSelection((id, field, index) => {
    if (!isCurrent() || active.id !== id) return;
    const entry = active.fields[field];
    const value = entry?.values[index];
    if (value === undefined) return;
    const dropdown = panel().querySelectorAll('[data-analysis-filter]')[field];
    if (!dropdown || dropdown.disabled || dropdown.dataset.analysisFilter !== entry.name) return;
    const next = dropdown.enabledOptions.findIndex(option => option.value === value);
    if (next >= 0 && dropdown.value !== value) dispatchAction('setFilter', entry.name, value);
  }));

  async function present(button, event) {
    if (!button || !bridge.showFilter || event?.defaultPrevented) return;
    const origin = panel();
    if (!origin || origin.matches(':popover-open')) return;
    event?.preventDefault();
    if (active) return dismiss();
    const id = ++revision;
    const fields = readFields(origin);
    const saved = [...origin.querySelectorAll('[data-apply-saved-view]')];
    const { x, y, width, height } = button.getBoundingClientRect();
    const motion = document.documentElement.dataset.motion;
    active = { id, fields, view: view(), project: projectActive(), saved: saved.map(node => node.textContent.trim()) };
    app.setAttribute('data-filter-open', '');
    button.setAttribute('aria-expanded', 'true');
    const result = await bridge.showFilter({
      x, y, width, height, id, locale: document.documentElement.lang || 'en',
      reduceMotion: motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches,
      fields: displayFields(fields), saved: active.saved, projectActive: active.project
    }).catch(() => null);
    const current = isCurrent();
    active = null;
    app.removeAttribute('data-filter-open');
    trigger()?.setAttribute('aria-expanded', 'false');
    if (current) {
      if (!result) {
        panel().showPopover({ source: trigger() });
      } else if (result.action === 'save' || result.action === 'clear') {
        dispatchAction(result.action === 'save' ? 'saveFilters' : 'clearFilters', 'all');
      } else if (result.action === 'apply' || result.action === 'delete') {
        const savedId = saved[result.index]?.dataset.applySavedView;
        const attr = 'data-' + result.action + '-saved-view';
        if (savedId && [...panel().querySelectorAll('[' + attr + ']')].some(node => node.getAttribute(attr) === savedId)) {
          dispatchAction(result.action === 'apply' ? 'applyFilters' : 'deleteFilters', savedId);
        }
      }
    }
    document.dispatchEvent(new Event('toggle'));
  }
  document.addEventListener('click', event => {
    void present(event.target.closest?.('[data-analysis-toggle][popovertarget]'), event);
  }, true);
  return () => present(trigger());
}
