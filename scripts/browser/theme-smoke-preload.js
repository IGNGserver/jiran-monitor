'use strict';

// Isolated sample data for the hidden Electron smoke window.
const { contextBridge, ipcRenderer } = require('electron');
const period = { totalTokens: 120000, costUsd: 4, clients: { codex: 120000 }, models: { example: 120000 } };
const stats = { periods: { today: period, month: period, allTime: period }, devices: [], updatedAt: new Date().toISOString() };
if (process.argv.includes('--device-workspace-sample')) {
  Object.assign(period, {
    clients: { antigravity: 80000, codex: 40000 }, clientCosts: { antigravity: 4, codex: 0 },
    models: { 'gemini-4-neon-r': 60000, 'gemini-4-neon': 20000, 'gpt-6.3-astra': 40000 },
    clientModels: { antigravity: { 'gemini-4-neon-r': 60000, 'gemini-4-neon': 20000 }, codex: { 'gpt-6.3-astra': 40000 } },
    clientModelCosts: { antigravity: { 'gemini-4-neon-r': 4, 'gemini-4-neon': 0 } },
    modelCosts: { 'gemini-4-neon-r': 4, 'gemini-4-neon': 0 }
  });
  stats.devices = [{ deviceId: 'demo', hostname: 'Workstation', periods: stats.periods, updatedAt: stats.updatedAt }];
}
if (process.argv.includes('--glass-workspace-sample')) {
  period.sessions = { sample: { client: 'codex', title: 'Example session', totalTokens: 120000, tokens: 120000, models: period.models } };
  period.clientModels = { codex: period.models };
  stats.devices = [{ deviceId: 'sample-mac', hostname: 'Sample Mac', periods: stats.periods, updatedAt: stats.updatedAt }];
  stats.limits = { providers: [{ provider: 'codex', status: 'ok', windows: [
    { kind: 'weekly', remainingPercent: 7, resetsAt: new Date(Date.now() + 7200000).toISOString() }
  ] }] };
}
const daily = Array.from({ length: 14 }, (_, day) => ({
  date: new Date(Date.now() - (13 - day) * 86400000).toISOString().slice(0, 10),
  tokens: 10000 + (day * 7919) % 40000, cost: 0.1 * (day + 1)
}));
const noop = () => () => {};
const settings = { language: 'en', theme: 'system', hubMode: 'local' };

contextBridge.exposeInMainWorld('tokenMonitor', {
  publishWorkspace: frame => ipcRenderer.send('smoke:frame', frame),
  onWorkspaceEvent: callback => {
    const listener = (_, event) => callback(event);
    ipcRenderer.on('winui:event', listener);
    return () => ipcRenderer.removeListener('winui:event', listener);
  },
  getAppInfo: () => ipcRenderer.invoke('smoke:info'),
  getSettings: async () => settings,
  updateSettings: async patch => Object.assign(settings, patch),
  prefsFromSettings: s => s, prefsToSettingsPatch: p => p,
  hasSecret: async () => false, readFlag: () => null, writeFlag() {},
  onStatsPush: noop, onStreamStatus: noop, onFilterSelection: noop,
  onWindowRefresh: noop, onDeviceMenuTracking: noop, onSystemAppearance: noop,
  onToolbarAction: callback => {
    const listener = (_, slot, value) => callback(slot, value);
    ipcRenderer.on('smoke:action', listener);
    return () => ipcRenderer.removeListener('smoke:action', listener);
  },
  setGlassToolbar: layouts => ipcRenderer.invoke('smoke:toolbar', layouts),
  moveGlassToolbar: positions => ipcRenderer.invoke('smoke:toolbar', { positions }),
  setGlassToolbarSync: layouts => ipcRenderer.sendSync('smoke:toolbarSync', layouts),
  setLiquidGlassSidebar: bounds => ipcRenderer.invoke('smoke:sidebar', bounds),
  request: async url => ({ ok: true, data: url.startsWith('/api/stats') ? stats : url.startsWith('/api/history') ? { daily } : {} })
});
