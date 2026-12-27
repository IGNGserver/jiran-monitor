const standardTabs = Object.freeze(['tools', 'models', 'projects', 'sessions']);
const tabsWithFingerprints = Object.freeze([...standardTabs, 'fingerprints']);

export function usageTabs(presentation) {
  return presentation?.fingerprintsInUsage ? tabsWithFingerprints : standardTabs;
}

// Commands do not read a widget. The adapters pass stable values, never a
// native menu index or a reference to a control that may have been replaced.
export function createWorkspaceActions({
  state, savePrefs, render, animateDataUpdate, ensureHistory, switchView,
  deviceIdFromOptionValue, periodTabs, presetRangeWindow, fleetTimeZone,
  loadPresetRange, cancelPresetRange, openRange, syncUrlForView
}) {
  function update(patch) {
    Object.assign(state.prefs, patch);
    savePrefs(patch);
  }

  function selectDevice(value) {
    update({ deviceFilter: deviceIdFromOptionValue(value) });
    const request = ['overview', 'trends'].includes(state.prefs.view) && ensureHistory({ force: true });
    animateDataUpdate();
    render();
    if (request) void request.then(() => { animateDataUpdate(); render({ quiet: true }); });
  }

  function selectPeriod(period) {
    if (period === 'custom') return openRange(true);
    if (!periodTabs().includes(period)) return;
    const range = presetRangeWindow(period, new Date(), fleetTimeZone());
    if (!range) cancelPresetRange();
    state.customPeriod = null;
    state.customRange = null;
    update({ period });
    const request = range && loadPresetRange(range, { notify: true });
    animateDataUpdate();
    render();
    if (request) void request.then(() => {
      if (state.prefs.period === period && state.customRange?.kind !== 'custom') render({ quiet: true });
    });
  }

  function selectUsageTab(tab) {
    if (!usageTabs(state.presentation).includes(tab)) return;
    switchView('usage', { tab, clearDetail: true });
  }

  function setFilter(dimension, value) {
    const keys = { client: 'analysisClient', model: 'analysisModel', project: 'analysisProject' };
    if (!Object.hasOwn(keys, dimension)) return;
    update({ [keys[dimension]]: String(value || '') });
    syncUrlForView(state.prefs.view, { replace: true });
    render();
  }

  function setCompareMode(enabled) {
    state.modelCompareMode = enabled;
    if (!enabled) state.modelCompareDrawerOpen = false;
    render();
  }

  function setColumns(mode) {
    state.modelShowAllColumns = mode === 'full';
    render();
  }

  function setChoice(setting, value) {
    const preferences = {
      heatmapMetric: ['tokens', 'cost'].includes(value) ? value : 'tokens',
      activeDaysWindow: value === 'year' ? 'year' : 'all',
      trendsStack: value === 'model' ? 'model' : 'client',
      trendsRange: ['7', '30', '90', '365', 'all'].includes(value) ? value : '30',
      trendsMetric: ['tokens', 'cost', 'activeTime'].includes(value) ? value : 'tokens'
    };
    if (!Object.hasOwn(preferences, setting)) return;
    update({ [setting]: preferences[setting] });
    animateDataUpdate();
    render();
  }

  return { selectDevice, selectPeriod, selectUsageTab, setFilter, setCompareMode, setColumns, setChoice };
}

// Capture a stable command before a menu starts tracking. Unknown actions
// leave the entire menu with its HTML presenter.
const rowCommands = [
  'account-refresh', 'account-toggle', 'account-edit', 'account-delete',
  'delete-device', 'rename-device', 'pricing-edit', 'pricing-delete'
];
const rowSelector = rowCommands.map(name => '[data-' + name + ']').join(',');

export function rowCommand(target) {
  const button = target.closest(rowSelector);
  if (!button || button.disabled) return null;
  const name = rowCommands.find(key => button.hasAttribute('data-' + key));
  const attribute = 'data-' + name;
  const value = button.getAttribute(attribute);
  const trigger = button.closest('.row-action-menu')?.querySelector(':scope > summary[data-management-focus]');
  const focus = trigger ? { attribute: 'data-management-focus', value: trigger.dataset.managementFocus } : { attribute, value };
  return { name, value, focus };
}
