# MIUIX integration for Jiran

The app packages [Miuix 0.9.5-rc03](https://github.com/compose-miuix-ui/miuix/tree/v0.9.5-rc03),
a community Compose library. Xiaomi’s [HyperOS 4 overview](https://os.mi.com/) describes the
glass material, touch feedback and adaptive navigation. The [large-screen UX guide](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2041)
covers continuity on resize, scaled text, navigation and keyboard focus. Exact component
geometry and gestures come from [Miuix](https://compose-miuix-ui.github.io/miuix/components/).
The [Jiran host](../../../../docs/design/android-material.md) owns routes, adaptive panes,
drafts, reporting dates and actions.

## Renderer boundaries

Only the optional source set imports the toolkit. Keep the saved seed, currency, font scale,
motion, haptics and accessibility settings independent of the presentation.

| Area | Toolkit control | Host adaptation |
|---|---|---|
| Phone navigation | `Scaffold`, `GlassNavigationBar`, `NavigationBar` | Record the opaque page behind the bar once. Exclude the bar from the layer. The five destinations use the existing paired Jiran vectors and share one selection callback. Hide the bar for the IME and detail pages. Reserve the measured `LocalFloatingNavigationInset` at the end of the scroll content and above snackbars and comparison actions. Reserve the viewport above the bar for keyboard and touch exploration. Use measured sibling controls for large text, narrow or short windows and reduced motion. |
| Large windows | `GlassNavigationRail`, `NavigationRail` | The expanded sidebar has a dedicated opaque lane. The compact vertical rail supports scrolling and scaled labels. The shared window policy owns pane count and folding behavior. |
| Reading | `Card`, `HorizontalDivider`, `SmallTopAppBar`, `SmallTitle`, `Text` | Keep data surfaces opaque. The kit draws regular and hero card corners. Preserve custom outlines and multiline or large-type headers. |
| Preferences | `ArrowPreference`, `RadioButtonPreference`, `BasicComponent`, `Switch`, `Checkbox`, `RadioButton` | One accessible action per row. Preserve thumb dragging, keyboard focus, long press and adaptive multivalue comparisons. |
| Choices | `GlassTabRow`, `TabRowWithContour`, `GlassFloatingToolbar` | Measure labels at their selected weight. Use a scrollable strip when pills cannot fit. Keep the measured layout for large text, reduced motion and ranges outside the quick presets. |
| Forms and dates | `TextField`, `Button`, `WindowDialog`, `WindowListPopup`, `DropdownImpl`, `NumberPicker` | Preserve caller-owned drafts, password masking, validation and busy state. Both date endpoints use the Hub time zone and the end hour is inclusive. Reduced motion uses a platform dialog with a kit card, radio list and step buttons. |
| Feedback | `SnackbarHost`, `Snackbar`, `InfiniteProgressIndicator`, `LinearProgressIndicator`, `CircularProgressIndicator` | The host owns the queue and refresh gesture. Respect the accessible timeout, quota colors and reduced motion. |

## Build configuration

The app’s main source set includes `src/miuix/kotlin` and `src/miuix/resources`.
Keep `miuix-ui-android`, `miuix-preference-android` and `miuix-glass-android` on
the same version. This candidate uses Kotlin 2.4 metadata, readable by the project’s
Kotlin 2.3 compiler and Hilt 2.60.1. The published AARs require compile SDK 37.2.
The app retains min SDK 26, target SDK 36 and JVM target 17.

Pass explicit `Colors` to `MiuixTheme`. Its optional seed-based ThemeController uses
MaterialKolor 6.1.0, which moved DynamicScheme and breaks Mochi 0.8.5 at runtime.
The app excludes that transitive dependency on the MIUIX paths and uses Mochi's
4.1.1. Recheck both actual hosts on a device whenever either kit changes.

Follow the [Glass compatibility guide](https://compose-miuix-ui.github.io/miuix/guide/glass).
Only the transitive blur module requires the additional manifest override. Pass a null
backdrop for an opaque surface on API 26–32 or without hardware acceleration.
The kit draws the sidebar and toolbar against solid surfaces.

A single `MiuixComponents` service supplies the `miuix` entry. The provider and descriptor
ship in debug and release builds. Without them the picker omits MIUIX, the app and widgets
fall back to `mochi`, and the saved ID survives. The keep rules live in `app/proguard-rules.pro`.

Package `jiran/miuix/NOTICE.txt` with the complete [Apache 2.0 license](https://github.com/compose-miuix-ui/miuix/blob/v0.9.5-rc03/LICENSE)
at `assets/MaterialSymbols-LICENSE.txt`. Typography uses the system sans family.

## Verify both debug configurations

In a build copy, test with the provider sources, resources and dependencies included and omitted together.
Inspect the enabled APK for the service descriptor under `META-INF/services/` and
the notice. A provider class without a working service entry fails the picker test.

```sh
./gradlew :app:dependencyInsight --configuration debugRuntimeClasspath --dependency miuix
./gradlew :app:testDebugUnitTest :app:runUnitTests :app:assembleDebug :app:assembleDebugAndroidTest :app:lintDebug
./gradlew :app:connectedDebugAndroidTest
```

Use an isolated emulator with synthetic data. The MIUIX instrumentation fixtures can
exercise the custom renderers without the adapter. Only the enabled run exercises
the actual toolkit. Select MIUIX, change seed, mode and device filter, then cold-start.
Install the build without the adapter over it and then restore the enabled build
without clearing app data. Check the saved choice, palette, widget links and back stack.
Check the opaque bar on API 26–32 and backdrop sampling on physical API 33+ hardware.
Try wallpaper-capable devices, 200% text, keyboard, TalkBack, IME,
disabled motion and haptics, portrait, both hinge directions and rail layouts.
Refresh during a draft and while inspecting a date. Check zero and missing values,
dual-metric currency labels, model comparison and device details against the same Hub fixture.
