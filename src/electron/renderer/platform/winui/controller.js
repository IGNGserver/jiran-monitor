import { dispatchAction } from '../../../../shared-ui/core/presentation.js';
import { appState, tr } from '../../../../shared-ui/core/viewContext.js';
import { routeText } from '../../../../shared-ui/views/trace.js';
import { makePage } from './pages.js';

// Actions are capabilities of the current view. IDs persist across data ticks
// but never designate another row when a sorted list changes order.
export function commands() {
  let handlers = new Map();
  return {
    reset() { handlers = new Map(); },
    bind(name, args = [], accepts = () => true) {
      const key = JSON.stringify([name, ...args]);
      handlers.set(key, value => {
        if (accepts(value)) dispatchAction(name, ...args, ...(value == null ? [] : [value]));
      });
      return key;
    },
    invoke(key, value) { handlers.get(key)?.(value); }
  };
}

export function createController(bridge) {
  const actions = commands();
  const chrome = {};
  let sequence = 0;
  let selection = 0;
  let current;
  let dialog;
  const show = (message, initial, options = {}) => new Promise(resolve => {
    if (dialog) return resolve(null);
    dialog = { id: ++sequence, resolve };
    bridge.publishWorkspace({ type: 'dialog', id: sequence, message, initial, monitor: options.monitor,
      accept: options.confirmLabel || tr(initial == null ? 'range.apply' : 'actions.save'), cancel: options.cancelLabel || tr('actions.cancel') });
  });
  const render = model => {
    try {
      actions.reset();
      current = makePage(model, chrome, actions.bind);
      bridge.publishWorkspace({ ...current, selection });
    } catch (error) {
      console.error('WinUI presentation failed', error);
      bridge.publishWorkspace({ type: 'error' });
    }
    return '';
  };
  return {
    transport: {
      ...bridge,
      confirm: async (message, options) => Boolean(await show(message, undefined, options)),
      prompt: async (message, initial) => ({ value: await show(message, initial) })
    },
    presentation: {
      backgroundController: true,
      monitorDialog: ({ model, automatic }, runs) => show(tr(automatic ? 'evidence.auto' : 'evidence.start'), undefined, {
        confirmLabel: tr(automatic ? 'evidence.authorize' : 'evidence.run'),
        monitor: {
          model, automatic, hint: tr(automatic ? 'evidence.consent' : 'evidence.hint'),
          url: tr('evidence.endpoint'), name: tr('analysis.model'), key: tr('accounts.apiKey'),
          count: tr('evidence.count'), reference: tr('evidence.reference'), none: tr('evidence.none'),
          references: runs.filter(run => run.usable).map(run => ({ id: run.id, model: run.model, title: routeText(run) }))
        }
      }),
      detailStatus: render,
      controls: { periods: model => { chrome.periods = model; } },
      chrome: model => Object.assign(chrome, model),
      notify: message => bridge.publishWorkspace({ type: 'toast', message }),
      views: Object.fromEntries(['overview', 'usage', 'trends', 'devices', 'limits', 'settings'].map(id => [id, render]))
    },
    mount({ own }) {
      own(bridge.onWorkspaceEvent(event => {
        if (event.type === 'dialogResult' && dialog && dialog.id === event.id) {
          dialog.resolve(event.value);
          dialog = null;
        } else if (event.type === 'command') {
          const advanced = Number.isSafeInteger(event.selection) && event.selection > selection;
          if (advanced) selection = event.selection;
          // Route commands are registered on every page. Never replay a stale row action.
          if (event.view !== appState().prefs.view && !current?.nav.some(item => item.key === event.key)) {
            if (advanced && current) bridge.publishWorkspace({ ...current, selection, quiet: true });
            return;
          }
          if (event.key === 'range' && chrome.range && chrome.scoped && Array.isArray(event.value)) {
            dispatchAction('submitRange', ...event.value);
          } else if (event.key === 'period' && chrome.periods.items.some(item => item.value === event.value)) {
            if (event.value !== 'custom') {
              dispatchAction('openRange', false);
              dispatchAction('selectPeriod', event.value);
            }
          } else if (event.key === 'refresh') dispatchAction('refresh');
          else actions.invoke(event.key, event.value);
        }
      }));
    }
  };
}
