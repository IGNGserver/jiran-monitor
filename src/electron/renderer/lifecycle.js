import { themeFor } from './registry.js';

// A document is owned by a single BrowserWindow. Retire installed resources on
// pagehide. A failed asset load must leave no partial cascade behind.
export async function prepareTheme(platform, surface, loadStyle, loadModule = path => import(path)) {
  const theme = themeFor(platform, surface);
  // A native presentation can only be started by the main process. A
  // document without that child always has a usable Classic presentation.
  if (theme.nativeWorkspace) return prepareTheme(platform, 'regular', loadStyle, loadModule);
  const links = [];
  const dispose = () => links.splice(0).forEach(link => link.remove());
  try {
    const styles = theme.styles.map(file => loadStyle(file, link => links.push(link)));
    const [entry] = await Promise.all([loadModule('./themes/' + theme.folder + '/index.js'), ...styles]);
    return { theme, entry, dispose };
  } catch (error) {
    dispose();
    if (theme.id === 'regular') throw error;
    console.warn('Desktop theme unavailable', error);
    return prepareTheme(platform, 'regular', loadStyle, loadModule);
  }
}

export function windowLifetime() {
  const cleanup = [];
  let closed = false;
  function own(stop) {
    if (typeof stop !== 'function') return;
    if (closed) stop();
    else cleanup.push(stop);
  }
  function dispose() {
    closed = true;
    for (const stop of cleanup.splice(0).reverse()) {
      try { stop(); } catch (error) { console.warn(error); }
    }
  }
  return { own, dispose };
}
