// Hub dashboard boot module.
//
// The Hub serves the shared UI from /ui/ (see src/hub/static.js) and this file
// is the only dashboard-specific glue: it installs the HTTP/SSE transport,
// points the client-icon resolver at the Hub's own icon route, and hands
// control to the shared application.
//
// The app is imported dynamically on purpose. ES module imports are evaluated
// before the importing module's body, so a static `import '/ui/app.js'` would
// run the shared UI's top-level state initialisation (which reads prefs and
// flags through the transport) before configureTransport() below had a chance
// to install one.

import { createHttpTransport } from '/ui/transport/httpTransport.js';
import { configureTransport } from '/ui/transport/index.js';
import { configureIconBase } from '/ui/core/data.js';

// Apply stored theme/motion before importing the shared UI so a dark-mode user
// never sees a light flash while modules initialize.
try {
  const stored = JSON.parse(localStorage.getItem('token-monitor.hub.prefs') || '{}') || {};
  const pref = stored.theme || 'system';
  const systemDark = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = pref === 'dark' || pref === 'light' ? pref : (systemDark ? 'dark' : 'light');
  document.documentElement.dataset.theme = resolved;
  const motionPref = stored.reduceMotion || 'system';
  document.documentElement.dataset.motion = motionPref === 'on' || motionPref === 'reduce'
    ? 'reduce'
    : motionPref === 'off' || motionPref === 'full'
      ? 'full'
      : 'system';
  const meta = document.querySelector('meta[name="theme-color"]:not([media])')
    || document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#292929' : '#f5f5f5');
} catch {
  // Ignore storage restrictions; app.js applies defaults after transport setup.
}

// Client icons stay a Hub-served asset at /icons/clients so existing
// deployments keep working; only the SVG files themselves moved into the
// shared package.
configureIconBase('/icons/clients');
configureTransport(createHttpTransport({ baseUrl: '', getSecret: () => '' }));

await import('/ui/app.js');
