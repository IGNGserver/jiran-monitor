# Android design and verification

Jiran defaults to [Mochi](android-mochi.md). This guide covers the classic AndroidX implementation of [Material 3 Expressive](https://developer.android.com/develop/ui/compose/designsystems/material3)
with [adaptive Compose layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive).
The Android app is a Hub client. The application ID, device-local connection, saved preferences, reporting calendar,
authentication, API capability gates and widget snapshot format remain compatible.

[Phone overview](android-overview.webp) · [Tablet overview](android-tablet.webp) · [Dark quota detail](android-quota.webp)

These classic screenshots use a local fixture Hub with synthetic data.

## Reading and navigation

The five destinations are Overview, Analysis, Accounts, Devices and Management.
Start with the selected period, its token total and cost. Tap the total for a precise count.
Put the most urgent account directly below that summary. Show tools, models, remaining allowances, trends
and devices in descending reading priority. In a split layout, move sources, trend and devices to the supporting pane.
Overview always uses fleet figures. A drill-down from Overview carries the fleet scope and preserves
the device filter saved in Analysis.

Analysis contains tools, models and trends with links to sessions and projects.
Long press a model or use the comparison control to stage two to four models. A metric compares values
on one scale and shows a dash for unavailable components. Tapping or dragging on a trend selects a reporting date.
Left and right keys and the accessibility progress action select the same points. Keep the date pinned across
refreshes. Date pickers use UTC midnight for calendar selection and report whole hours in the fleet time zone.
Closing the picker discards uncommitted changes. Week totals start on Monday.

Quota rows keep per-account identity, status, remaining share and reset data. Select an account to see its
details in a second pane or expand the row on a phone. Devices retain their diagnostics, contributions and
management actions. Accounts includes Health and probe settings. Management groups pricing, widgets and settings. The settings tabs
separate appearance, interaction and connection, and application updates. Actions continue to use Hub capabilities.

## Component styles

Open Management → Settings → Appearance (管理 → 设置 → 外观). The component style (组件风格)
selects the presentation on this device. The appearance mode (外观模式) still selects system,
light or dark. Accent colour (主题色), motion and haptics also remain independent.
With one installed style the page shows its name. With several, it shows a single-choice list.

`UserPreferencesStore` retains the requested ID under `component_style`. The frontend catalog
in `ui/theme/ComponentStyles.kt` selects Mochi for absent, blank or unknown IDs. An explicit
`m3e` keeps Material 3 Expressive. ColorOS 17 · COUI keeps `coui17`. Opening a build without
a saved `miuix` presentation selects Mochi on screen and leaves `miuix` on disk. Installing a build with that presentation restores
it. Only an explicit change in Settings writes a new choice.

The Material navigation bar uses the standard height where labels fit and a short bar for
low or narrow windows. The bar measures its own inset and yields to the keyboard.
Selected destinations use filled or heavier Rounded glyphs. COUI overrides only the
analysis, quota and management glyphs in navigation.

Management keeps widgets and local settings in fixed positions. Each connection
starts with a pending capability read. The final group is derived from one authenticated
snapshot, with a separate retry state on failure. Stale results cannot restore a previous
connection’s permissions.

### Shared contract for the manufacturer and classic host

The host owns the Hub connection, ViewModels, capability checks, period and currency semantics,
device filter, drafts, route stack, deep links, adaptive panes and reduced-motion policy.
`JiranTheme` and `AdaptiveNavigation` move the existing content between providers and navigation
shells. Keep the controller and live state outside replaceable content. Never key the app by style.
Both activities use the same effective `LocalComponentStyle`. Seed swatches and launcher widgets
read its colour scheme without mounting a Compose tree in the widget worker.

A `ComponentStyle<ThemePresentation>` supplies the ID, label, picker description and implementation.
Its environment provides the colour roles and wraps content once. The presentation chooses
controls, navigation transitions, compact and wide navigation, navigation icons and snackbar rendering.
The optional `ThemePages` interface accepts page chrome, metric cards, settings groups, management
icons, refresh indicators and period/date choices. The host owns the date range, drafts and selections. Use each toolkit’s
own interaction patterns. Existing controls may reuse `MaterialComponents` defaults. Keep
`src/debug` test implementations out of `src/release`.

Page and chart replacements are independent. `devices` receives the ordered fleet, online subset,
loading state, selection and the host’s `openDevice` action in both panes. `dailyTrend` receives
the reporting days, metric and available space. For example, a theme can supply only
`dailyTrend = { days, metric, modifier -> MyTrend(days, metric, modifier) }` and keep the
current device page. Omitting a renderer keeps the existing implementation. Other pages and
charts still use their existing paths. When another replacement needs shared inputs, agree on a
typed input and actions with a fallback and test before changing the shared caller. Never copy a
ViewModel, parse routes in the theme or add another style switch to a shared screen.

### Parallel theme work

Integrate the foundation first. Each theme can then develop independently. Coordinate shared
contract or dependency changes with the integration owner. Each branch can supply its entry
without editing the shared registry. Keep theme imports within their own package and shared code.

| Theme | Entry under `ui/theme/` | Acceptance specific to this branch |
| --- | --- | --- |
| Material 3 Expressive | `m3e/MaterialStyle.kt` | Keep explicit `m3e` selections. Check expressive controls, wallpaper colours, transitions and wide navigation. |
| ColorOS 17 | `coui/CouiStyle.kt` | Keep saved `coui17` selections. Check the pre-31 fallback, kit provider on 31+, floating bar clearance, IME and wide rails. |
| MIUIX | `miuix/MiuixStyle.kt` | Use the [MIUIX UI, Preference and Glass provider](../../android/app/src/miuix/INTEGRATION.md). Check the floating bar, opaque fallback, scaled tabs, grouped preferences, rail navigation and restoration after reinstalling the kit. |

[MIUIX analysis](android-miuix-analytics.png) and [management](android-miuix-management.png)
show the phone layout with sample data in light and dark modes. These software-rendered
captures show the opaque navigation fallback.

For each branch, switch from the other installed styles through Appearance and back, cold-start
and verify the saved choice, mode, seed and device filter. Check the same fixture for totals,
missing values, permissions, device drill-down and reporting dates. Check a live refresh with a
draft, back navigation, widget links, portrait, a folding window, large type, TalkBack, keyboard
and reduced motion. Capture the results for each presentation. Page order within a destination,
chart geometry, controls and timing can differ.

Run `ComponentStyleCatalogTest` for resolution and `ComponentStyleTest` on an isolated debug
emulator for picker changes, provider and navigation continuity, widget colours and renderer
dispatch. The debug style 调试 · 标签与列表 also exercises control replacement on both folds.

## Colour, type and motion

In the Material presentation use `MaterialExpressiveTheme` and Material colour, shape and typography roles.
Keep the system wallpaper option on Android 12 and newer. The seven static seed pairs in `Color.kt` use
Material Color Utilities 0.3.0 Tonal Spot with explicit light primary colours. System falls back to indigo
on older versions. The extra success and warning roles have matching foregrounds and a text equivalent.
Use tabular digits for prominent totals. Use Material Symbols Rounded for Material actions and the canonical
client artwork for product logos. The packaged license is under `app/src/main/assets`.

In Material use the expressive motion scheme for navigation, disclosure, emphasis and chart transitions.
System animation scale and the in-app reduced-motion preference govern custom motion. A refresh keeps
the current document visible. The pull indicator overlays the list and never inserts a header row.
Use at least 48 dp interaction targets, native selection and button semantics, and explicit labels
for icon-only controls. Keep the [five widgets](android-widgets.md) on the effective theme palette.

## Resizing and folding

Read the live window and posture from AndroidX. Keep the navigation controller outside the adaptive shell.
The thresholds below are Jiran layout decisions based on the [window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes).
Measure the available width after reserving navigation and allowing for font scale.

| Available window | Navigation and layout |
| --- | --- |
| Below 600 dp or shorter than 480 dp | Compact bottom navigation and a single main pane |
| 600 to 839 dp | Collapsed rail and one reading pane |
| 840 to 1199 dp | Rail and two panes when readable |
| 1200 to 1599 dp | Expanded rail with bounded reading columns |
| 1600 dp and up | Model details can add a third pane for related sessions |

A [separating hinge](https://developer.android.com/develop/ui/compose/layouts/adaptive/foldables/make-your-app-fold-aware)
overrides the normal pane count. Vertical folds use excluded bounds. Tabletop puts the destination above
the fold and support content below. Keep the detail visible as the window narrows. Preserve scroll,
editor identity, active tab, date and selection. Credential text and OAuth codes stay in memory and clear
on dismissal, submission, provider switch or connection change. Never serialize them into saved state.

## Verification

Run `npm run verify:android` for static colour contrast and component checks and `npm run verify` for repository
checks. In the Android directory run `./gradlew :app:testDebugUnitTest :app:runUnitTests :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug`.
Run `./gradlew :app:connectedDebugAndroidTest` on an isolated emulator. The instrumentation suite publishes
WindowManager folding features and checks pane bounds and selection continuity. It requires no Hub credentials.

Before shipping, test a real phone, tablet and folding device with a non-production Hub. Check the following.

- Switch repeatedly between 320, 600, 840, 1200 and 1600 dp, multi-window and both hinge orientations.
  Resize while inspecting a model, editing a price and choosing a reporting range.
- Check dark and light mode, wallpaper colours, 200% text, TalkBack, keyboard focus, reduced motion and system back.
- Exercise initial setup, an unreachable Hub, a read-only account, stale and partial data, reconnection,
  session pagination, comparison, credentials, update verification and every widget size and deep link.
- Verify that unknown values stay distinct from zero and that a live frame leaves open controls and drafts intact.
