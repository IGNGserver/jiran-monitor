# Android default workspace

Use [Mochi Compose 0.8.5](https://github.com/feice11/mochi-compose/tree/v0.8.5/docs/zh_CN)
and the matching icons artifact together. Review the tagged integration, navigation,
list, chart and wide-screen guides when advancing either artifact.

## Picking an interface

The device-local `component_style` key is the only requested presentation ID.
`FrontendCatalog` resolves that request before the activity configures its window.
The widget configuration activity and the snapshot renderer use the same resolution.

| Requested ID | Effective interface | Group |
| --- | --- | --- |
| Missing, blank, unknown, unavailable kit, or `mochi` | Mochi | 默认 |
| `coui17` | ColorOS 17 · COUI | 手机厂商原生模式 |
| `miuix` when installed | MIUIX | 手机厂商原生模式 |
| `m3e` | Material 3 Expressive | 经典 |

A missing preference includes upgrades from the previous implicit default.
Keep explicit choices across upgrades and preserve an unavailable kit's ID on disk.
Device brand never changes the selection. Only a user action writes the ID.
The manufacturer label groups bundled adaptations. It makes no claim that the
phone vendor supplies or endorses them.

On launchers with app shortcuts, long-press the app icon and choose 切换界面风格
to change the interface even before connecting a Hub. Only an explicit tap in the
app changes the preference. The shortcut takes no style ID from the caller.
In Mochi, open 管理 → 设置 → 外观. In the [existing presentations](android-material.md),
choose Mochi directly in Classic or MIUIX. ColorOS has a visible 切换界面风格 action
above its unchanged component list. Tapping the active legacy row and confirming
使用 Mochi remains available. The first connection form also offers the chooser.
Show a dismissible hint once on an ordinary connected legacy launch. A new
explicit selection suppresses the hint. Leave pending external routes alone.
Crossing the Mochi boundary recreates the window. An unconsumed external target
takes precedence over the local handoff. Carry over the corresponding section or
nearest shared parent and never replay an install, confirmation or paid operation. Changes within the existing host use its original live picker.
Colour mode, seed, feedback, motion, currency, device filter and widget preferences
are independent. The opt-in glass flag only affects Mochi.

## Ownership and interaction

* MainActivity chooses window setup before onCreate. MochiSurface supplies the
  palette, material, motion preference, overscroll and theme reveal. Use the same
  palette for RemoteViews and retain the widget's severity roles.
* TokenMonitorApp owns foreground work, installer dispatch, shared state and
  widget refresh. MochiWorkspace uses MochiNavHost and MochiTabScaffold.
  Keep widget destinations allowlisted and encode opaque identifiers once.
* Overview uses a fleet total, precision toggle, urgent quota, sources,
  secondary periods, activity and devices. ScopePeriod owns the dates. A fleet
  drill-down never writes the device preference or consumes device-only sessions.
* Analysis exposes tools, models and trends. Stage two to four models for comparison.
  Use the library line chart for continuous reports. Where a chart needs real holes
  or two scales, preserve missing data and offer the same date selection through
  touch, arrow keys and accessibility actions. Anchor the calendar to report dates.
* Accounts includes Health, the target of existing quota links and widgets.
  Check the authenticated account capability before loading credentials or
  settings. Use ProbeDraft for validation and risk consent. Confirm the exact
  models for a manual run. Keep the legacy profile manager separate. Resolve
  notifications only for valid account IDs and consume each intent once.
* Health and Devices use disclosures or drill-down on phones and list/detail
  on wide screens. The overview, session list and settings also split at 840 dp
  of usable content with font scale up to 1.6. A separating hinge restricts
  the host to the larger side, or to the upper pane in tabletop posture. When
  space permits, the lower pane displays the fleet summary without a second
  navigator. Account selection drives a detail pane. Model details can use a
  third pane at 1600 dp when text fits. Consume horizontal insets before splitting.
  Keep selection by stable identity during refresh.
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

Run `npm run verify:android`, `:app:testDebugUnitTest` and
`:app:assembleDebugAndroidTest`. The presentation job also runs `:app:runUnitTests`
and `:app:lintDebug`, lists informational Mochi design findings and rejects
Mochi warnings inside the default frontend. Run the instrumentation suite on an emulator or device
separately. Building the test APK alone gives no visual evidence.

The Android presentation PR workflow builds the base and candidate with one
shared fixture. It captures the five roots, Health and the component picker in two modes
on API 35. A second baseline rendering must match before the upgraded build
is accepted. Compare every ARGB byte including dimensions, with no masks.
The COUI top bar picks a fresh gradient noise seed on each draw. The workflow
checks the two renderer source files are identical, then fixes the seed at 0.42
in both disposable CI trees. The shipped code retains the original randomness.
The test records the Compose content area. Window bars, physical devices,
live animation and the remaining screen matrix require separate checks.

For ColorOS compare the baseline and candidate using the same fixed Hub fixture,
clock, device density, locale, font scale, seed, system bars and saved `coui17`.
Wait for motion to settle. Compare light and dark screenshots for each root,
the open quota, the range picker, settings, the keyboard and widget configuration
on pre-31 and 31+ devices. Investigate every changed pixel in the app content.
Repeat on a wide window and verify the last row clears the floating bar.
Check the new return action separately. On a clean install check Mochi, then
switch to ColorOS, restart, return to Mochi, and repeat with motion reduced,
large text and a widget deep link. Never run a paid check to test the UI.

The upgrade check builds the pinned v1.22.0 sources with the same temporary
debug identity as the candidate. It seeds the old XML with a theme colour and
no interface choice, each of the three legacy styles or an unknown ID. It updates
the installed package and verifies the cold start and pre-connection chooser.
The compatibility workflow also exercises the published v1.22.0 to v1.23.0
upgrade on an empty emulator with both APK digests pinned. A release-signed
candidate still needs a separate upgrade test before distribution.

Run Android compatibility for changes to startup or adaptive behaviour. Its
API 26, 29, 31, 33, 34 and 36 emulators each exercise a different width,
from 320dp to 1600dp. These are representative combinations. Test physical
folds, OEM window policies and assistive technology separately.

The presentation job captures synthetic Mochi pages in light and dark modes on
a phone, a tablet and a phone at 200% font scale. Review the short-lived
`mochi-screens` artifact independently from the ColorOS byte comparisons.
Exercise network failures with a fake Hub. Check the original and new price
scopes after a rejected write, hide monetary values in all widget sizes, change
the device filter across a restart and stop a schedule with an invalid time draft.
