import { dispatchAction } from '../../../../shared-ui/core/presentation.js';

function options(field) {
  if (!field || field.disabled) return [];
  const items = [...field.querySelectorAll('fluent-option')].filter(item => !item.disabled && !item.hidden);
  const selected = field.value || items.find(item => item.hasAttribute('selected'))?.getAttribute('value');
  return items.map(item => {
    const value = item.getAttribute('value');
    return { title: item.textContent.trim(), value, checked: selected === value };
  });
}

// Read semantic state on render, never on scroll. No rows, accounts or
// settings cross the bridge. AppKit and HTML controls share these commands.
export function dataMenuState(view, controls, root) {
  const trends = view === 'trends';
  const scoped = ['overview', 'usage', 'devices'].includes(view)
    && !(view === 'usage' && root.querySelector('[data-usage-tab="fingerprints"].active'));
  const enabled = element => Boolean(element && !element.disabled && !element.hasAttribute('disabled')
    && !element.closest('[hidden], .hidden, [inert]:not([data-native-owner])'));
  const periods = trends ? options(root.querySelector('[data-trends-setting="trendsRange"]')) : [];
  if (scoped && controls.periods) {
    const model = controls.periods;
    for (const { value, title } of model.items) {
      if (value !== 'custom') periods.push({ value, title, checked: model.selected === value });
    }
    const calendar = root.getElementById('customRangeBtn');
    if (enabled(calendar)) {
      periods.push({ value: 'custom', title: calendar.getAttribute('aria-label') + '…', checked: model.selected === 'custom' });
    }
  }
  const devices = trends ? options(root.querySelector('[data-trends-device]'))
    : scoped ? options(root.getElementById('deviceFilter')) : [];
  return {
    view, periods, devices: devices.length > 1 ? devices : [],
    refresh: enabled(root.getElementById('refreshBtn')),
    exportModels: view === 'usage' && enabled(root.querySelector('[data-export-models]'))
  };
}

export function runDataCommand(state, command, value) {
  if (command === 'refresh' || command === 'exportModels') return state[command] && dispatchAction(command);
  if (command !== 'periods' && command !== 'devices') return false;
  const item = state[command].find(choice => choice.value === value);
  if (!item) return false;
  if (command === 'periods' && value === 'custom') return dispatchAction('toggleRange');
  if (item.checked) return false;
  if (command === 'devices') return dispatchAction('selectDevice', value);
  if (state.view === 'trends') return dispatchAction('setTrend', 'trendsRange', value);
  return dispatchAction('selectPeriod', value);
}

export function installDataMenu(bridge, controls, controlsAvailable, own) {
  let currentView;
  let previous;
  function publish(view = currentView) {
    if (!view) return;
    currentView = view;
    const state = dataMenuState(view, controls, document);
    const key = JSON.stringify(state);
    if (key === previous) return;
    previous = key;
    bridge.setDataMenu(state);
  }
  const observer = new MutationObserver(() => publish());
  observer.observe(document.getElementById('refreshBtn'), { attributes: true, attributeFilter: ['disabled', 'aria-busy'] });
  own(() => observer.disconnect());
  own(bridge.onDataCommand((view, command, value) => {
    if (view !== currentView || !controlsAvailable() || document.querySelector(':popover-open, .row-action-menu[open]')) return;
    runDataCommand(dataMenuState(view, controls, document), command, value);
  }));
  return publish;
}
