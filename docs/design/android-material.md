# Android design and verification

Jiran uses the AndroidX implementation of [Material 3 Expressive](https://developer.android.com/develop/ui/compose/designsystems/material3)
and [adaptive Compose layouts](https://developer.android.com/develop/ui/compose/layouts/adaptive).
The Android app is a Hub client. The application ID, device-local connection, saved preferences, reporting calendar,
authentication, API capability gates and widget snapshot format remain compatible.

[Phone overview](android-overview.webp) · [Tablet overview](android-tablet.webp) · [Dark quota detail](android-quota.webp)

These screenshots use a local fixture Hub with synthetic data.

## Reading and navigation

The five destinations are Overview, Analysis, Quotas, Devices and Management.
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
management actions. Management groups accounts, subscriptions, pricing, widgets and settings. The settings tabs
separate appearance, interaction and connection, and application updates. Actions continue to use Hub capabilities.

## Component styles

Open Management → Settings → Appearance (管理 → 设置 → 外观). The component style (组件风格)
controls which components render the page. The appearance mode (外观模式) still selects system,
light or dark. Accent colour (主题色), motion and haptics also remain independent.
With one installed style the page shows its name. With several, it shows a single-choice list.

`UserPreferencesStore` stores the requested ID under `component_style` in the existing local
preferences. Old installations start with `m3e`. `JiranTheme` resolves that ID on both activities
and provides the effective style through `LocalComponentStyle`. Missing or unrecognized styles
display Material 3 Expressive in the picker and throughout the app. A build that lacks a style
leaves its saved ID intact so installing a compatible build can restore it. Launcher RemoteViews
continue to use the shared colour palette.

To add a style, follow these steps.

1. Implement a stateless subclass of `MaterialComponents` in `ui/components`. Override the controls
   that differ. The inherited controls keep their Material behaviour. Preserve selection semantics,
   enabled states, accessible labels, keyboard interaction, focus, touch targets and font scaling.
2. Register a `ComponentStyle` with a stable unique ID, display label and implementation in
   `ui/theme/ComponentStyles.kt` alongside the build-specific entries. Include only implementations
   supported by the device. Source-set-specific entries live in `src/debug` or `src/release` under
   `ui/theme/BuildStyles.kt`. The catalog supplies the picker and the active renderer.
3. Use the existing functions in `Components.kt`, `Scaffold.kt` and `UiCards.kt` from screens.
   When adding a shared control, put its default arguments on that public function and its
   rendering in `MaterialComponents`. Keep drafts, callbacks, routes, window policy and Hub data
   in the shared callers. Avoid keying the app or navigation host by style ID.

The debug style 调试 · 标签与列表 replaces connected buttons with filter chips and radio rows
with Material list items. Run `ComponentStyleCatalogTest` for ID resolution and
`ComponentStyleTest` on a debug emulator for selection, state continuity and preference reload.
For a cold-start check, select the debug style, force-stop the app and reopen it. Verify the chips,
then select Material 3 Expressive again. Check both choices with a dark palette and a folded window.

## Colour, type and motion

Use `JiranTheme`, `MaterialExpressiveTheme` and Material colour, shape and typography roles.
Keep the system wallpaper option on Android 12 and newer. The seven static seed pairs in `Color.kt` use
Material Color Utilities 0.3.0 Tonal Spot with explicit light primary colours. System falls back to indigo
on older versions. The extra success and warning roles have matching foregrounds and a text equivalent.
Use tabular digits for prominent totals. Use Material Symbols Rounded for interface actions and the canonical
client artwork for product logos. The packaged license is under `app/src/main/assets`.

Use the expressive motion scheme for navigation, disclosure, emphasis and chart transitions.
System animation scale and the in-app reduced-motion preference govern custom motion. A refresh keeps
the current document visible. The pull indicator overlays the list and never inserts a header row.
Use at least 48 dp interaction targets, native selection and button semantics, and explicit labels
for icon-only controls. Keep the [five widgets](android-widgets.md) on the shared Material palette.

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
