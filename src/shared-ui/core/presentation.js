// Each document installs one presentation before app startup. Hub and Original
// use the default renderers without any dependency on the desktop registry.
let current = Object.freeze({});
let actions;

export function configurePresentation(options = {}) {
  actions = undefined;
  current = Object.freeze({ ...options });
}

export function presentation() {
  return current;
}

export function bindWorkspaceActions(handlers) {
  actions = Object.freeze(handlers);
}

// Native events and DOM events enter the same handlers. Ignore events before
// startup or after the window has been retired.
export function dispatchAction(name, ...args) {
  if (!actions || !Object.hasOwn(actions, name)) return false;
  actions[name](...args);
  return true;
}

export function renderPage(view, fallback, model) {
  const renderer = current.views?.[view];
  return typeof renderer === 'function' ? renderer(model, fallback) : fallback();
}

// Publish semantic control state independently of the fallback widget tree.
export function publishControl(name, model) {
  current.controls?.[name]?.(model);
}
