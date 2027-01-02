# Android workspace (Mochi-only)

Use [Mochi Compose 0.8.5](https://github.com/feice11/mochi-compose/tree/v0.8.5/docs/zh_CN)
and the matching icons artifact together. Review the tagged integration, navigation,
list, chart and wide-screen guides when advancing either artifact.

The Android client ships one unified presentation built on Mochi Compose. Legacy
multi-theme switching (`coui17`, `miuix`, `m3e`), the `:coui` submodule, MIUIX
runtime adapters, classic Material 3 Expressive screens, and the launcher style
shortcut have been removed. Legacy `component_style` entries left behind in
SharedPreferences XML by older installs are ignored on upgrade while preserving
colour mode, theme seed, currency, haptics, reduced motion, device filter, and
widget preferences.

## Release optimization

Release builds enable R8 minification and resource shrinking
(`isMinifyEnabled = true`, `isShrinkResources = true`) with explicit keep rules
in `android/app/proguard-rules.pro` for Retrofit interfaces,
`kotlinx.serialization` DTO serializers, and Android framework widget receivers.

## Ownership and interaction

* `MainActivity` and `WidgetConfigActivity` configure `mochiEnableEdgeToEdge()`
  before `super.onCreate` and wrap content in `MochiSurface`. `MochiSurface`
  supplies the palette, material, motion preference, overscroll and theme reveal.
  Widgets resolve the exact same `mochiPalette()` alongside contrast-verified
  `WidgetStatusColors`.
* `TokenMonitorApp` owns foreground work, installer dispatch, shared state and
  widget refresh. `MochiWorkspace` uses `MochiNavHost` and `MochiTabScaffold`.
  Keep widget destinations allowlisted and encode opaque identifiers once.
* Overview uses a fleet total, precision toggle, urgent quota, sources,
  secondary periods, activity and devices. `ScopePeriod` owns the dates. A fleet
  drill-down never writes the device preference or consumes device-only sessions.
* Analysis exposes tools, models and trends. Stage two to four models for comparison.
  Use the library line chart for continuous reports. Where a chart needs real holes
  or two scales, preserve missing data and offer the same date selection through
  touch, arrow keys and accessibility actions. Anchor the calendar to report dates.
* Accounts includes Health, the target of existing quota links and widgets.
  Check the authenticated account capability before loading credentials or
  settings. Use `ProbeDraft` for validation and risk consent. Confirm the exact
  models for a manual run. Keep the legacy profile manager separate. Resolve
  notifications only for valid account IDs and consume each intent once.
* Health, Devices, Overview, Accounts, session lists and settings split with
  `MochiListDetailScaffold` at 840 dp of usable content with font scale up to 1.6.
  A separating hinge restricts the host to the larger side, or to the upper pane
  in tabletop posture via `FoldSafeArea`. When space permits, the lower pane
  displays the fleet summary without a second navigator. Consume horizontal
  insets before splitting and keep selection by stable identity during refresh.
* Management exposes Hub features through authenticated capabilities. Keep
  account credentials and model API keys out of saved UI state. An editor save
  never runs a model. Show the plan before a manual run and the daily bound
  before granting scheduled consent. The Hub owns execution and history.
  Stopping scheduled work must remain possible with incomplete local edits.
  Keep drafts open on failed writes. Saving a different pricing scope creates
  a separate rule after checking the latest list. Never delete a rule to move it.
* Keep the five widget providers, scheduler and snapshot format independent
  of screen composition. Use the system pin and installer flows.

## Acceptance checks

Run `npm run verify:android`, `:app:testDebugUnitTest`, `:app:assembleRelease`
and `:app:assembleDebugAndroidTest`. The presentation job runs
`MochiWorkspaceTest`, captures synthetic Mochi pages in light and dark modes on
a phone, a tablet and a phone at 200% font scale (`mochi-screens` artifact),
exercises Package Manager upgrades from `v1.22.0` across all legacy
`component_style` values (`unset`, `m3e`, `coui17`, `miuix`, `unknown`), runs
`:app:runUnitTests` and `:app:lintDebug`, and rejects Mochi warnings inside
`/ui/mochi/`.

Run Android compatibility for changes to startup or adaptive behaviour. Its
API 26, 29, 31, 33, 34 and 36 emulators each exercise a different width,
from 320dp to 1600dp. Test physical folds, OEM window policies and assistive
technology separately.
