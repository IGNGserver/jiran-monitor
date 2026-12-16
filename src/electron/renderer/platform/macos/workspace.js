// Keep both the unified and split macOS toolbars outside the reading scrollport.
// .main remains the shared renderer's scroll owner, including during quiet refreshes.
export function installMacWorkspace(onSettingsChange) {
  const main = document.querySelector('.main');
  const title = main.querySelector('.topbar');
  const scope = main.querySelector('.scope-commandbar');
  const device = document.getElementById('deviceFilter');
  const pane = document.createElement('div');
  pane.className = 'mac-workspace';
  const toolbar = document.createElement('div');
  toolbar.className = 'mac-toolbar';
  const wide = matchMedia('(width > 860px)');
  const splitLayout = () => document.body.hasAttribute('data-macos27-style');

  // Hide the redundant device picker in single-device local mode so the unified
  // toolbar stays a calm single 52pt row; reveal automatically in multi-device
  // fleets or whenever an explicit device filter is active.
  function syncSingleDeviceScope() {
    if (!scope || !device) return;
    const options = device.querySelectorAll('fluent-option');
    const selected = device.value || device.querySelector('fluent-option[selected]')?.getAttribute('value') || '';
    const singleDevice = options.length <= 2 && (!selected || selected === 'scope:all');
    scope.toggleAttribute('data-single-device', singleDevice);
  }

  function arrange(change) {
    // Capture the outgoing focus before moving the title. Only a breakpoint
    // crossing can hand it off; initial mount and reading focus stay untouched.
    const active = change && splitLayout() ? document.activeElement : null;
    if (wide.matches && !pane.isConnected) {
      main.before(pane);
      pane.append(toolbar);
      toolbar.moveBefore(title, null);
      toolbar.moveBefore(scope, null);
      pane.moveBefore(main, null);
      if (active?.id === 'menuToggle') {
        // The shared drawer's media query may run after this one. Release
        // its compact-only lock before handing focus to the visible rail.
        document.getElementById('navigationPane').inert = false;
        const nav = document.getElementById('primaryNav');
        const link = nav.querySelector('[aria-current="page"]') || nav.querySelector('a');
        link?.focus();
      }
    } else if (!wide.matches && pane.isConnected) {
      main.moveBefore(scope, main.firstChild);
      main.moveBefore(title, scope);
      pane.parentNode.moveBefore(main, pane);
      pane.remove();
      if (active && document.getElementById('navigationPane').contains(active)) {
        document.getElementById('menuToggle').focus({ preventScroll: true });
      }
    }
    syncSingleDeviceScope();
  }
  arrange();
  wide.addEventListener('change', arrange);

  if (device) {
    const deviceObserver = new MutationObserver(syncSingleDeviceScope);
    deviceObserver.observe(device, { childList: true, subtree: true, attributes: true, attributeFilter: ['selected', 'value'] });
    device.addEventListener('change', syncSingleDeviceScope);
  }

  // Chromium can focus an off-screen sort button underneath a sticky name.
  // Honor its scroll margin without moving the reading pane or the drawer.
  document.addEventListener('focusin', event => {
    const button = event.target.closest?.('.model-workspace-table .table-sort, .model-compare-table .icon-text-btn');
    if (button?.matches(':focus-visible')) {
      button.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' });
    }
  });
  function syncScrollEdge() {
    const scrolled = main.scrollTop > 0;
    pane.toggleAttribute('data-scrolled', scrolled);
    title.toggleAttribute('data-scrolled', splitLayout() && !wide.matches && scrolled);
  }
  main.addEventListener('scroll', syncScrollEdge, { passive: true });
  wide.addEventListener('change', syncScrollEdge);
  syncScrollEdge();

  const content = document.getElementById('content');
  // Sections replace one another without a page render. Reset before the
  // toolbar measures native controls, even when both sections are long.
  content.addEventListener('settings-section-change', () => {
    if (!splitLayout()) return;
    onSettingsChange?.();
    main.scrollTop = 0;
    syncScrollEdge();
  });
  content.addEventListener('workspace-rendered', ({ detail } = {}) => {
    if (!splitLayout()) return;
    adaptReadingLabels(content);
    // Navigation restores or resets scrollTop later in the same turn. Clear
    // the previous page's divider before paint, even without a scroll event.
    if (detail && !detail.quiet) queueMicrotask(syncScrollEdge);
  });
  // A style change can reuse the current page without a shared render.
  const styleObserver = new MutationObserver(() => {
    syncScrollEdge();
    if (splitLayout()) return adaptReadingLabels(content);
    for (const strip of content.querySelectorAll('.usage-metric-strip[data-long-figure]')) {
      strip.removeAttribute('data-long-figure');
    }
    for (const gap of content.querySelectorAll('wbr.mac-account-break')) gap.remove();
  });
  styleObserver.observe(document.body, { attributes: true, attributeFilter: ['data-macos27-style'] });
}

function adaptReadingLabels(content) {
  // Make room for grouped totals without measuring the page on each refresh.
  // The container decides how many columns fit, including after a zoom change.
  for (const strip of content.querySelectorAll('.usage-metric-strip')) {
    const values = strip.querySelectorAll('.usage-metric-card > strong');
    strip.toggleAttribute('data-long-figure', Array.from(values).some(value => value.textContent.trim().length >= 14));
  }
  // A discretionary break before the domain avoids stranding a short suffix.
  // The original address stays intact for copying and accessibility.
  for (const label of content.querySelectorAll('.home-limit-name, .limit-head .row-name')) {
    if (label.childElementCount) continue;
    const text = label.textContent;
    const at = text.lastIndexOf('@');
    if (at > 0 && at < text.length - 1) {
      const gap = document.createElement('wbr');
      gap.className = 'mac-account-break';
      label.replaceChildren(text.slice(0, at), gap, text.slice(at));
    }
  }
}

// Keep the sidebar footer a single calm status row by default. Expanding shows
// the four sync channels on demand, and error/backoff states surface automatically.
export function installMacSidebarFooter() {
  const foot = document.querySelector('.sidebar-foot');
  const status = document.getElementById('streamStatus');
  const sync = document.getElementById('desktopSyncStatus');
  if (!foot || !status || !sync) return;

  let userToggled = false;
  let userExpanded = false;

  function hasAlert() {
    return Boolean(sync.querySelector('[data-state="error"], [data-state="blocked"], [data-state="backoff"]'));
  }

  function updateDisclosure() {
    const available = !sync.classList.contains('hidden');
    foot.toggleAttribute('data-sync-available', available);
    const expanded = available && (userToggled ? userExpanded : hasAlert());
    foot.toggleAttribute('data-sync-expanded', expanded);
    if (available) {
      status.setAttribute('role', 'button');
      status.setAttribute('tabindex', '0');
      status.setAttribute('aria-controls', 'desktopSyncStatus');
      status.setAttribute('aria-expanded', String(expanded));
    } else {
      status.removeAttribute('role');
      status.removeAttribute('tabindex');
      status.removeAttribute('aria-controls');
      status.removeAttribute('aria-expanded');
    }
  }

  function toggle() {
    if (sync.classList.contains('hidden')) return;
    userToggled = true;
    userExpanded = !foot.hasAttribute('data-sync-expanded');
    updateDisclosure();
  }

  status.addEventListener('click', toggle);
  status.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (event.repeat && document.body.hasAttribute('data-macos27-style')) return;
      toggle();
    }
  });

  const observer = new MutationObserver(updateDisclosure);
  observer.observe(sync, { attributes: true, subtree: true, attributeFilter: ['class', 'data-state'] });
  updateDisclosure();
}
