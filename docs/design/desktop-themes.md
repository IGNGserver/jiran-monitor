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
- Liquid Glass device rows use a native AppKit pull-down with the system ellipsis
  and a border on hover. The renderer verifies both actions against the device
  before dispatch. A covered, clipped or focused trigger keeps its HTML control.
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

On macOS 27 the expanded column uses the 232 pt width measured in System
Settings at default zoom. Keep 10 pt insets, 32 pt rows, and a 24 pt icon
slot. Use AppKit's selected content background and list text colors together.
When testing live resize, check the first frame after shrinking a window
from 1180 × 722 to 1180 × 622. The native reader must stay below the toolbar
and the controls must stay inside it before the renderer reports new bounds.
At 860 px of available reading width, both Overview layouts can show the
quota column. The 860 px window breakpoint for the drawer is independent.

All six segment groups request the AppKit tabs role when available.
On macOS 27, reserve the same height as the period tabs for the Usage tabs,
model columns, connection mode and both activity selectors, including compact
layouts. Keep macOS 26's smaller in-page controls. When the compact period
picker switches to a menu, use the system pop-up button size.
Fit each control directly into one Regular glass host. Check the selected segment
in a key window because an automatic value picker can still show a solid accent
and dividers inside glass.
Measure localized labels in the actual native control and present a native pop-up button
if the group cannot fit. Keep fixed controls mounted through scroll, pool hidden native
instances across page and tab switches inside a single action-free `CATransaction`, and
align user-initiated navigation and tab switches synchronously on the same frame before
releasing pooled views on full clears or teardown.

Keep a disabled switch, picker or segmented control mounted and update
its enabled state in AppKit. Reject stale actions while disabled. If an
enabled menu has individually disabled options, leave it with the shared
renderer so those options can't become selectable.

The [native overview in dark mode](macos-native-overview-dark.png) shows the
summary controls and calendar with sample data.

For wide Liquid Glass windows, `overview.js` projects the visible report and
keeps actions in the renderer. `macosOverview.js` binds those actions to one
window and one revision. `JiranOverview.dylib` hosts SwiftUI cards and Charts
in a single AppKit scroll view below the fixed toolbar. Both summary
selectors use the toolbar's `JiranSegments` class and one Regular glass
host each. On macOS 27, match the period picker's control size, fit the
capsules to the native bezel height and enable interactive glass unless
the app or system requests reduced motion. Place each glass host with
[`addFloatingSubview(_:for:)`](https://developer.apple.com/documentation/appkit/nsscrollview/addfloatingsubview%28_%3Afor%3A%29)
on the horizontal axis. SwiftUI supplies the layout slots and AppKit
scrolls them vertically in sync. Clip the whole reader to its bounds because
the floating hosts sit outside the document's clip view. Align the SwiftUI
document to the top while a disclosure animates to its new height. Show
daily readings below both halves of the summary in the same scroll view.
Keep both disclosure values on the reader so a resize or an account update
can move a card without closing its table. When ownership changes at 860px,
transfer the open states with the offset. Restore the tables first to avoid
clamping the scroll position against a shorter document. Preserve existing
month choices in the compact layout. Use the same date, token and cost
column order in both layouts regardless of the heatmap metric.
Placing the control directly inside the clip view on 27 gives the selection
an extra outline. On 26, keep the compact AppKit controls in the document.
Keep the 26 and 27 sidebar paths independent. Native
filter and retry buttons use the existing page actions. Register the scroll
area once in the window's accessibility children while it is visible. Remove
it on suspension and teardown. AppKit owns the descendant controls.
Suspend the reader behind temporary dialogs and theme transitions. The shared
page stays available in compact windows, when a filter editor needs the DOM,
or if the SDK or native module is unavailable.

Local membership reuses the same native reader below the Usage and source
selectors. `Membership.swift` places the readings, glass buttons and pop-up
menus in one scrolling document. The renderer keeps the values and actions
from `memberCards` and sends visible labels and revision-scoped indices.
When the available space is too small or the reader is unavailable, the
shared document handles all controls together. Keep these controls out of
the toolbar and workspace overlays so scrolling never needs an IPC round trip.

The theme projects visible model, project and session searches to
`NSSearchField`. The Hub connection and model verification forms use AppKit
fields and SwiftUI glass actions. Keep marked text in the system field editor.
Use `NSTableView` for model results, comparison, trend breakdowns and open
daily tables on renderer pages. Relay actions to the current source controls,
including sort, copy and comparison changes. A position report carries only geometry and
control IDs. A failed attachment restores the shared UI. Check that closing
the disclosure removes its native table and switching to local mode removes
the secure field. The isolated smoke window uses sample data only.

Both reading paths use the AppKit under-page background for the canvas and
the control background for panels. Resolve both in the selected appearance.
Keep data panels opaque and reserve Liquid Glass for interactive controls.

Build with `node scripts/build-macos-menu.js`, then run
`JIRAN_OVERVIEW_TEST=web node scripts/browser/native-theme-smoke.js` and
repeat with `JIRAN_OVERVIEW_TEST=native`. Both use the same sample data and
temporary Electron profile setup. The two-second warmup precedes eight
seconds of scroll reversals. Compare callback intervals, overlay moves and
total process CPU time as a percentage of one core. These measurements
include the test driver and exclude the collector and WindowServer. Use a
display trace for actual frame presentation. The native run also checks
the three mounted glass controls before and after changing Reduce Motion
and compares the reader and renderer colors in light and dark appearances.
It expands the calendar's daily details, checks that the summary stays in
place during expansion and collapse, and tests clipping and hit testing at
both viewport edges while reversing scroll direction. It also verifies that
the details stay open as the summary moves between columns, checks that the
compact table fits, and switches readers with each table open independently.
It then inspects the AppKit controls on all six pages, including disabled
switches and menus, and verifies the compact period and activity selectors.

While dragging the Overview scrollbar, watch both segmented controls in the
activity summary. Reverse direction, stop, and scroll them behind the header.
They should follow their labels, retain selection, and leave no controls over
the header. Check the wide and compact layouts. The native reader moves
its entire document locally. In the fallback, a scroll frame can send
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

Build the Windows helper for the target architecture with the .NET 8 SDK and NuGet access. Run
`node scripts/build-winui.js` in the Windows build workspace after `npm ci`; the default architecture
is `x64` (`win-x64`), and `node scripts/build-winui.js --arch arm64` builds the `win-arm64` helper for
ARM64 Windows. Development and Windows packaging invoke this automatically for the target
architecture. The architecture-matched helper ships with the .NET runtime and Windows App SDK in that
architecture's `resources/native/winui/` directory. Keep its resources, language packs and native
libraries beside the executable.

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

Run `JIRAN_FINGERPRINT_TEST=1 node scripts/browser/native-theme-smoke.js` on a Mac
with the native helper built. It uses a temporary Electron profile and a simulated
Hub to check **Usage → Model Fingerprints**, retry before access is granted,
the absence of a duplicate Management entry, the history table, filters,
cost confirmation and secure editor. Isolated Antigravity and Codex transcripts exercise
**Local membership** before a grant and after returning from **API channels**.
The test checks local refresh, grading, saving and both control positions.
It reverses direction at fractional scroll offsets, checks AppKit button
positions and hit targets against the document, and transfers the reading
position through a short-window fallback. All five Usage tabs must stay in place when
switching between Sessions and Model Fingerprints. The inactive filters retain
their layout but leave keyboard navigation and the native toolbar.
No provider account or paid run is needed.
Set `JIRAN_GLASS_SCREENSHOTS` to an output directory to capture the synthetic
[device actions](macos-device-actions.png), [sessions](macos-usage-sessions.png), [membership checks](desktop-membership-checks.png) and [fingerprint profiles](macos-model-fingerprints.png)
windows with their AppKit controls.

Run `node scripts/browser/native-theme-smoke.js` on each host with Electron installed.
Build the corresponding helper first with `node scripts/build-macos-menu.js` on macOS
or `node scripts/build-winui.js` on Windows (`--arch arm64` on Windows ARM64). The smoke uses a visible WinUI window on Windows,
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
