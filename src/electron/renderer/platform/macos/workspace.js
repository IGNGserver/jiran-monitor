// Keep the unified 52pt macOS toolbar outside the reading scrollport.
// .main remains the shared renderer's scroll owner, including during quiet refreshes.
export function installMacWorkspace() {
  const main = document.querySelector('.main');
  const title = main.querySelector('.topbar');
  const scope = main.querySelector('.scope-commandbar');
  const device = document.getElementById('deviceFilter');
  const pane = document.createElement('div');
  pane.className = 'mac-workspace';
  const toolbar = document.createElement('div');
  toolbar.className = 'mac-toolbar';
  const wide = matchMedia('(width > 860px)');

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

  function arrange() {
    if (wide.matches && !pane.isConnected) {
      main.before(pane);
      pane.append(toolbar);
      toolbar.moveBefore(title, null);
      toolbar.moveBefore(scope, null);
      pane.moveBefore(main, null);
    } else if (!wide.matches && pane.isConnected) {
      main.moveBefore(scope, main.firstChild);
      main.moveBefore(title, scope);
      pane.parentNode.moveBefore(main, pane);
      pane.remove();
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
  main.addEventListener('scroll', () => {
    pane.toggleAttribute('data-scrolled', main.scrollTop > 0);
  }, { passive: true });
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
      toggle();
    }
  });

  const observer = new MutationObserver(updateDisclosure);
  observer.observe(sync, { attributes: true, subtree: true, attributeFilter: ['class', 'data-state'] });
  updateDisclosure();
}
