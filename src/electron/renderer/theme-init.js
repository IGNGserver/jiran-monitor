// Synchronous pre-paint theme and surface-transition bootstrap for Electron.
// Runs in <head> before stylesheets paint so cold starts and window rebuilds
// never flash default light colors or reveal an un-curtained shell frame.
(() => {
  try {
    const params = new URLSearchParams(window.location.search);
    const root = document.documentElement;
    const requestedTheme = params.get('resolvedTheme');
    const resolvedTheme = requestedTheme === 'dark' || requestedTheme === 'light'
      ? requestedTheme
      : (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    root.dataset.theme = resolvedTheme;

    const motion = params.get('reduceMotion');
    if (motion === 'reduce' || motion === 'on') root.dataset.motion = 'reduce';
    else if (motion === 'full' || motion === 'off') root.dataset.motion = 'full';
    else if (motion === 'system') root.dataset.motion = 'system';

    if (params.get('surfaceTransition') === '1') {
      root.dataset.surfaceTransition = 'entering';
    }

    const meta = document.querySelector('meta[name="theme-color"]:not([media])')
      || document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolvedTheme === 'dark' ? '#292929' : '#f5f5f5');
  } catch {
    // Best-effort pre-paint hint; app.js applies authoritative preferences.
  }
})();
