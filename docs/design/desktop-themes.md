# Desktop themes

Choose a window material independently of the light, dark or system colour preference.
Changing the material creates a new BrowserWindow. Each document installs one presentation.
The Hub and Original use the default shared views.

## Where to make a change

Paths below are relative to `src/electron/renderer/`.

| Theme | Package under `themes/` | Window and control ownership |
| --- | --- | --- |
| Original | `original` | Shared Fluent UI, available everywhere and the only Linux choice |
| Acrylic | `windows-acrylic` | Win32 blur, square frame, inline dropdowns, Electron command menus, Reveal and Windows 10 navigation |
| Mica | `windows-mica` | DWM backdrop, Win32 popup DLL, optional Fluent shadow styling, SelectorBar motion and detail dialogs |
| Frosted Glass | `macos-vibrancy` | Sidebar vibrancy, classic sidebar controls and DOM toolbar. AppKit panels and menus on classic macOS, styled HTML fallbacks on newer systems |
| Liquid Glass | `macos-liquid-glass` | Native sidebar and AppKit or SwiftUI controls when eligible. DOM controls during scrolling, clipping or attachment failure |

A package can replace a view, style existing markup, or install native presenters.
It owns its entry, style sheets, control geometry and policy. Import reusable window mechanics
from `platform/`. Review every opting-in theme when changing those helpers. Never import a
sibling theme. Keep `desktop.css` limited to common window mechanics.

## Adding a theme

1. Give the package a stable id, platform, label key, ordered style list and optional capability
   and fallback in `registry.js`. Add localized option text in the shared catalog. Paths come
   from this static registry. Only the main process resolves OS support, legacy preferences and
   native window configuration in `../windowAppearance.js`. Keep the existing default choice
   in mind when changing the last supported entry for a platform.
2. Export `presentation` and `mount` from the package's `index.js`. For a minimal entry start
   with Original. Opt into the helpers you need. A page override receives the current
   preferences, locale and data accessors. Use the same escaping and translated labels as the
   shared views. Treat the model as read-only.
3. Put state transitions in shared actions. Use `publishControl` for state needed by native
   widgets. Keep DOM geometry and capability checks inside the adapter. Register teardown
   with `own`. A returned function runs after the first shared render.
4. Test supported and unsupported hosts, startup with old settings, failed assets and loss
   of native attachment. Adding a surface must preserve Original and the Hub.

For example, this package adds its own wrapper to Overview and connects an optional
native refresh command. The rest of the pages retain the default renderers.

```js
import { dispatchAction } from '../../../../shared-ui/core/presentation.js';

export const presentation = {
  views: {
    overview(_model, renderDefault) {
      return '<div class="my-overview">' + renderDefault() + '</div>';
    }
  }
};

export function mount({ bridge, own }) {
  // For a package that provides this optional bridge subscription.
  own(bridge.onToolbarAction?.(slot => {
    if (slot === 'refresh') dispatchAction('refresh');
  }));
}
```

## Interaction and fallback

- `lifecycle.js` removes partially loaded styles if a stylesheet or entry fails to load and
  prepares Original. A renderer fallback leaves the saved preference intact. A change to
  the native window material still requires window recreation.
- Native selection and DOM interactions use the same commands in `src/shared-ui/app.js`
  and `src/shared-ui/core/workspaceActions.js`. Send a stable value and validate it against
  the current options. Preserve dirty text edits when saving individual native settings.
- A menu returns an index, dismissal or a request for HTML fallback. Resolve the index
  against the menu snapshot. Native row actions retain a focus key. For a generic Fluent
  dropdown its own selection API still owns change events and keyboard state.
- Liquid Glass owns the fallback control only after a successful attachment. Obsolete
  replies cannot claim new controls. A focused DOM control, modal ancestor, covered region
  or scrolling content keeps its HTML interaction. Suspend quiet refreshes during tracking.
- Mica still uses DirectComposition and Direct2D for its native popup and Fluent web
  components for the content. Before adopting WinUI XAML controls, validate runtime
  packaging, keyboard routing, scaling, focus restoration and teardown in an Electron host.
  Likewise, a full NSToolbar replacement needs its own window layout and focus validation.
  The current Mac adapter measures DOM anchors and uses real system controls at those bounds.

## Verification

Run `npm run verify` in the local build scratch copy. With Playwright and Chromium available,
run `node scripts/browser/desktop-appearance.js`. Set `APPEARANCE_SCREENSHOTS` to a scratch
directory to save light and dark screenshots for each supported combination. The browser
fixture simulates the native bridge and tests the fallback and keyboard paths.

Run `node scripts/browser/native-theme-smoke.js` on each host with Electron installed.
Build the corresponding helper first with `node scripts/build-macos-menu.js` on macOS
or `node scripts/build-windows-native.js` on Windows. The smoke uses hidden windows,
a temporary profile and fixture data. Linux can use `xvfb-run -a`. Check actual compositing,
pointer tracking, scaling, narrow windows, screen readers and accessibility preferences in
an interactive desktop session before accepting visual changes.
