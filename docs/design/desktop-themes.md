# Desktop themes

Choose a window material independently of the light, dark or system colour preference.
Changing the material creates a new BrowserWindow. Each document installs one presentation.
The Hub and Classic use the default shared views.

## Where to make a change

Paths below are relative to `src/electron/renderer/`.

| Theme | Presentation | Window and control ownership |
| --- | --- | --- |
| Classic | `classic` | Shared Fluent 2 UI, available everywhere and the only choice on Linux, Windows 10 and macOS ≤ 15 |
| Mica | `platform/winui` and `native/windows/Jiran.Mica` | Windows 11 build 22621 or later. A WinUI 3 window owns the backdrop, layout, controls, flyouts and keyboard focus |
| Liquid Glass | `macos-liquid-glass` | macOS 26/27 native sidebar material and AppKit controls when eligible. DOM controls during clipping or attachment failure |

A package can replace a view, style existing markup, or install native presenters.
It owns its entry, style sheets, control geometry and policy. Import reusable window mechanics
from `platform/`. Review every opting-in theme when changing those helpers. Never import a
sibling theme. Keep `desktop.css` limited to common window mechanics.

## Adding a theme

1. Give the package a stable id, platform, label key, ordered style list and optional capability
   in `registry.js`. Add localized option text in the shared catalog. Paths come
   from this static registry. Only the main process resolves OS support, legacy preferences and
   native window configuration in `../windowAppearance.js`. Keep the existing default choice
   in mind when changing the last supported entry for a platform.
2. Export `presentation` and `mount` from the package's `index.js`. For a minimal entry start
   with Classic. Opt into the helpers you need. A page override receives the current
   preferences, locale and data accessors. Use the same escaping and translated labels as the
   shared views. Treat the model as read-only.
3. Put state transitions in shared actions. Use `publishControl` for state needed by native
   widgets. Keep DOM geometry and capability checks inside the adapter. Register teardown
   with `own`. A returned function runs after the first shared render.
4. Test supported and unsupported hosts, startup with old settings, failed assets and loss
   of native attachment. Adding a surface must preserve Classic and the Hub.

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
  prepares Classic. A renderer fallback leaves the saved preference intact and the Settings
  page announces that Classic is active, with a retry action for a recovered native helper.
  A change to the native window material still requires window recreation.
- Native selection and DOM interactions use the same commands in `src/shared-ui/app.js`
  and `src/shared-ui/core/workspaceActions.js`. Send a stable value and validate it against
  the current options. Preserve dirty text edits when saving individual native settings.
- A menu returns an index, dismissal or a request for HTML fallback. Resolve the index
  against the menu snapshot. Native row actions retain a focus key. For a generic Fluent
  dropdown its own selection API still owns change events and keyboard state.
- Liquid Glass owns the fallback control only after a successful attachment. Obsolete
  replies cannot claim new controls. A focused DOM control, modal ancestor, covered region
  or scrolling content keeps its HTML interaction. Suspend quiet refreshes during tracking.
- Surface changes carry the reading scroll position and the originating focus target through
  the native transition. The curtain waits for its actual compositor animation and releases
  immediately when reduced motion, increased contrast or reduced transparency is enabled.

## macOS Liquid Glass

Use one workspace and toolbar on macOS 26 and 27. The retired `macos27Style`
setting has no effect. Keep the 8px floating inset and 16px corners on 26 and
edge-to-edge navigation on 27. Only window geometry and available AppKit
APIs vary. Keep DOM navigation links on the native sidebar backdrop. The selected row uses the
active system accent and switches to neutral when the window resigns key status.
Use the public split-view sidebar API and Regular glass fallback. Expose the
backdrop only after native attachment. Keep the reading surface opaque. A
compact drawer, accessibility fallback or sidebar failure must leave toolbar
ownership intact. Check both generations with a contrasting background, in
light and dark appearances, and after resizing across 860px.

Place the sidebar action at the leading edge before the title, following the
[sidebar](https://developer.apple.com/design/human-interface-guidelines/sidebars)
and [toolbar](https://developer.apple.com/design/human-interface-guidelines/toolbars) guidance.
Keep the glass button mounted when switching between Show Sidebar and Hide Sidebar.
Check Control-Command-S in a wide window, then resize across 860px and back.
The compact drawer is modal and independent of the wide sidebar's visibility.

All six segment groups request the AppKit tabs role when available.
Fit each control directly into one Regular glass host. Check the selected segment
in a key window because an automatic value picker can still show a solid accent
and dividers inside glass.
Measure localized labels in the actual native control and present a native pop-up button
if the group cannot fit. Keep fixed controls mounted through scroll, pool hidden native
instances across page and tab switches inside a single action-free `CATransaction`, and
align user-initiated navigation and tab switches synchronously on the same frame before
releasing pooled views on full clears or teardown.

While dragging the Overview scrollbar, watch both segmented controls in the
activity summary. Reverse direction, stop, and scroll them behind the header.
They should follow their labels, retain selection, and leave no controls over
the header. Check the wide and compact layouts. A scroll frame can send
`positions` through `window:glassToolbar` for attached controls whose size
and ownership are unchanged. Use measured bounds for sticky content, keep
only the latest pending position, and send a full layout when coverage,
visibility, or ownership changes.

In split mode, keep one instance of each Overview chart control across width
changes. Stack recent activity, rankings and the activity summary independently of
the quota and device column. Pin that column only when it fits. Show rankings
as full-width lists when their counts differ by two or more. Keep the reporting
window beside the active-day count and the metric picker with the calendar.
Stop reading fades on scroll, resize and deactivation. Show the provider
filter above its totals and keep searches and sorting beneath Usage tabs. Pin a
tool or device picker only when its last item fits below the header. Changing
the selected row reveals its detail heading. Quiet updates preserve the offset.

Expand [Daily details](macos-daily-details.png) under a chart and compare the
dates and values with the plotted series. The screenshot uses sample data
and renderer controls with AppKit attachment disabled. Check that missing
readings stay distinct from zero and that long ranges group rows by month.

Keep one native Back button beside the Usage tabs on model and session
details. Focus the record title on entry. Back and Command–[ restore the
list and its originating row within the same scope. Check that disabled
column controls stay in AppKit during an empty search and re-enable on
clear. During repeated navigation, cancel the current reading fade and
keep shared totals steady. Leave selection animation to AppKit.

Settings sub-navigation renders as a concentric rounded secondary menu card inside the
reading canvas (never a second Liquid Glass sidebar), using neutral secondary selection
and 16 px monochrome system-accent wireframe icons so hierarchy steps down cleanly from
the primary sidebar.

The presentation commits changed regions synchronously before the shared renderer
restores interaction state. Compare input markup before custom elements upgrade.
The reading area may fade changed content on user navigation while keeping Settings
category switches instantaneous alongside their native controls. Keep unchanged cards,
the pinned header, background refreshes and reduced-motion updates still.

## Windows Mica

Build the Windows helper with the .NET 8 SDK and NuGet access. Run
`node scripts/build-winui.js` in the Windows build workspace after `npm ci`.
Development and Windows packaging invoke this automatically. The x64 helper ships with
the .NET runtime and Windows App SDK in `resources/native/winui/`. Keep its resources,
language packs and native libraries beside the executable.

The [Mica design guidance](https://learn.microsoft.com/windows/apps/design/style/mica)
places one system backdrop at the window base. Keep the title and navigation on that
base. Use WinUI theme resources for the reading surface and cards. Give a list and
its detail pane a common reading surface. Let WinUI manage inactive and high-contrast
states, popup surfaces, switch tracking, selection indicators, key handling and focus.
Use the [Windows controls catalog](https://learn.microsoft.com/windows/apps/design/controls/)
to select controls. Preserve the native selector item instances and their focus when changing selection.
The controller echoes the window's selection sequence. A pending navigation can supersede an earlier
reply, but commands on records still require the current view and a registered key.
Update metrics, cards and keyed list items in place. Resolve the `system` colour preference
explicitly from the Electron host's `resolvedTheme` and live `UISettings` background luminance
(listening to `ColorValuesChanged`), declare Windows 10/11 OS compatibility in `app.manifest`,
and sync `AppWindow.TitleBar.PreferredTheme` and popup/dialog themes with the resolved tone.
Animate changed content entrances with composition translation and opacity (250 ms on navigation,
167 ms within a page), and smoothly interpolate vertical height transitions on resizing cards,
KPI strips and collapsible notice/toolbar/loading slots (~190–200 ms ease-out, released to `Auto`
on completion or width resize) so sibling regions glide in lockstep without gaps or jumps. Skip
motion when reduced motion is enabled or Windows animations are disabled, and skip entrance
animations on quiet frames.

The plot uses calendar dates in the reporting zone. For dense bars the available width determines
whether to combine readings into Monday-based weeks or calendar months. The axis names the unit.
Clip the first and last bucket to the selected interval, mark partial data and preserve gaps.
Never aggregate the source history in place. Each colour has one path. The mouse and keyboard
share a readout with exact values, series and shares. Use Left/Right, Home/End and Escape.
Check the calendar logic with `dotnet run --project tests/windows/MicaPlot -c Release` in scratch.

Electron creates one hidden controller for the window. The controller runs shared
workspace actions and exports only display fields and stable command keys. The C#
process owns the visible window. The parent starts it with inherited standard streams.
One UTF-8 JSON object per line carries the initial client-area physical bounds, maximized and
surface-transition state, page frames, visibility, dialogs and notifications. The child reports
readiness, visibility, commands, dialog results, close requests, transition acknowledgements and
changes in client-area physical bounds and maximized state. Both Classic and Mica exchange visible
client-area geometry and normal/maximized state across surface switches, and Mica locks input
behind a matching native transition curtain while retiring or entering. Only the current window can
publish frames. Only registered commands for the current page can act on its data.
Keep Hub credentials out of page frames and diagnostic output.

The parent defers snapshots while hidden and replays the latest state on restore. A failed
Mica launch reports the fallback in Settings and retries the saved surface without forcing
the user to select it again.
A material change replaces both processes' window state. Closing the pipe terminates
the helper. If it is missing or fails during startup or operation, the current session
opens Classic. The Windows web imitation and popup DLL have been removed. The saved preference survives a restart.

## Verification

Run `npm run verify` in the local build scratch copy. With Playwright and Chromium available,
run `node scripts/browser/desktop-appearance.js`. Set `APPEARANCE_SCREENSHOTS` to a scratch
directory to save light and dark screenshots for each supported combination. The browser
fixture simulates the native bridge and tests the fallback and keyboard paths.

Run `JIRAN_GLASS_RENDERER_SMOKE=1 node scripts/browser/native-theme-smoke.js` for the
Electron renderer check with synthetic data. This verifies tab and metric identity,
layout, accent selection, reduced motion and the compact breakpoint. On headless Linux,
prefix the Node command with `xvfb-run -a`.

Run `node scripts/browser/native-theme-smoke.js` on each host with Electron installed.
Build the corresponding helper first with `node scripts/build-macos-menu.js` on macOS
or `node scripts/build-winui.js` on Windows. The smoke uses a visible WinUI window on Windows,
a temporary profile and fixture data. Linux can use `xvfb-run -a`. Check actual compositing,
pointer tracking, scaling, narrow windows, screen readers and accessibility preferences in
an interactive desktop session before accepting visual changes.


On Windows run `node scripts/browser/winui-smoke.js` after building the helper.
Set `WINUI_SMOKE_ONLY=1` when running `node scripts/browser/native-theme-smoke.js`
to test the Electron controller, its visible WinUI child and tray restoration.
Set `WINUI_SCREENSHOTS` to an empty scratch directory to check UI Automation and
capture the fixture window for all six pages. CI uploads these images for three days.
Use a Windows 11 desktop to check 100%, 150% and 200% DPI, a change of monitor,
system accent, transparency disabled, high contrast, Narrator and keyboard navigation.
Check tray close and restore, quit, a Classic → Mica → Classic round trip and clean
startup without a machine-wide Windows App SDK installation.
