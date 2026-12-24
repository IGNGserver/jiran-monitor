# MIUIX integration for Jiran

The optional adapter uses [MIUIX 0.9.1](https://github.com/compose-miuix-ui/miuix/tree/v0.9.1),
a community Compose library. Xiaomi's [large-screen UX guide](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2041)
informs continuity on resize (§2.1.2), scaled text (§2.2.1), navigation (§2.2.4.9) and
keyboard focus (§2.2.5.3). The [Jiran host](../../../../docs/design/android-material.md)
keeps the controller, adaptive window policy, panes, drafts, reporting dates and actions.
The installed theme supplies the scaffold, compact and wide navigation, page surfaces,
editors, feedback, device list, comparison bars and linked daily plots.

## Renderer boundaries in 0.9.1

Only the optional source set imports the toolkit. Its provider binds the existing seed,
currency, font scale, motion and accessibility settings to the components below. The
shared presentation continues to own the selected route, open menu, precision toggle
and active Hub. A theme never starts a request. Reading surfaces use opaque colors in
both modes, with no background blur or per-card shadow layers.

| Area | Toolkit control | Host adaptation |
|---|---|---|
| Workspace | `Scaffold`, `NavigationBar`, `NavigationRail`, `FloatingToolbar` | The adaptive host measures insets and keeps one live destination. The built-in bar items fix height at 64 dp and both item types use 40% opacity for inactive text. Foundation tabs support scaled labels, keyboard focus, 48 dp targets and expanded rails until the kit supports these options. The paired `miuix_nav_*` icons are original Jiran artwork. |
| Headers | `SmallTopAppBar`, `SmallTitle`, `Text` | Narrow, multiline and large-type detail headers keep the measured MIUIX layout because the small bar has a fixed title slot. Page titles live in the existing scroll container and reflow their actions at narrow widths. |
| Reading and settings | `Card`, `BasicComponent`, `HorizontalDivider` | Clip the kit card to the requested outline because the kit takes one radius. A group owns its outer shape. Multivalue rows retain the adaptive layout for long press, comparison and trailing slots that do not support intrinsic measurement. |
| Choices | `Switch`, `Checkbox`, `RadioButton`, `TabRowWithContour` | A row supplies a single accessible action. The measured strip supports long labels, radio semantics, an empty selection and reduced motion. The kit tab row assumes a valid index, clips labels to one line and always animates. |
| Forms | `TextField`, `Button`, `WindowDialog` | Honor caller-owned input, password masking, validation and busy state. A scrollable editor keeps actions reachable above the keyboard. In reduced motion, a platform dialog hosts the kit card because the window API always animates. |
| Selectors | `WindowListPopup`, `DropdownImpl`, `NumberPicker` | There is no reporting-date range control. Use year, month, day and hour wheels with keyboard and adjustable semantics. Both endpoints are local calendar values in the Hub zone. The end hour is inclusive. Reduced motion uses a radio list and step buttons because popup and wheel animations are mandatory. |
| Feedback | `SnackbarHost`, `Snackbar`, `InfiniteProgressIndicator`, `LinearProgressIndicator`, `CircularProgressIndicator` | The shared snackbar queue retains dismissal and action ownership. In reduced motion the kit snackbar uses the platform accessibility timeout without the host's slide transition. Overview keeps its existing refresh gesture and one callback. The kit paints progress, including the semantic colors of quota meters. |

Use the built-in layouts when they support these constraints without changing the app's
draft lifecycle, selected route, data semantics or keyboard access. Keep the compatibility
paths inside the MIUIX theme.

## Build configuration

In `android/app/build.gradle.kts`, these three inputs wire MIUIX into both debug and release
builds. The project already uses Maven Central and AGP's built-in Kotlin support.

```kotlin
android.sourceSets.named("main") {
  kotlin.srcDir("src/miuix/kotlin")
  resources.srcDir("src/miuix/resources")
}

dependencies {
  implementation("top.yukonga.miuix.kmp:miuix-ui-android:0.9.1")
}
```

Keep the shared catalog and preferences unchanged. Only a single constructible
`MiuixComponents` service supplies the `miuix` entry. Without it, the picker omits
MIUIX, the app and widgets fall back to `m3e`, and a saved `miuix` ID survives.
`android/app/proguard-rules.pro` keeps `MiuixComponents` and its `ServiceLoader`
implementation so R8 minification does not strip the provider.

## Compatibility and attribution

- The upstream [build constants](https://github.com/compose-miuix-ui/miuix/blob/v0.9.1/build-plugins/src/main/kotlin/BuildConfig.kt)
  specify min SDK 23, compile SDK 37 and build JDK 21. Jiran uses min SDK 26,
  compile SDK 37 and JVM target 17. Check the published bytecode and merged manifest
  before considering any change to the app toolchain.
- The [upstream versions](https://github.com/compose-miuix-ui/miuix/blob/v0.9.1/gradle/libs.versions.toml)
  use Kotlin 2.3.21, AGP 9.2.1 and Compose Multiplatform 1.11.0. Check resolution
  against Jiran's Kotlin 2.3.0, AGP 9.2.1 and AndroidX Compose BOM 2026.09.00.
  [MIUIX UI](https://github.com/compose-miuix-ui/miuix/blob/v0.9.1/miuix-ui/build.gradle.kts)
  brings Core and its own dependencies. No additional icon, blur or Navigation 3 package is needed.
- The [Android artifact](https://mvnrepository.com/artifact/top.yukonga.miuix.kmp/miuix-ui-android/0.9.1)
  declares [Apache 2.0](https://github.com/compose-miuix-ui/miuix/blob/main/LICENSE).
  Package `jiran/miuix/NOTICE.txt` with the existing complete Apache 2.0 license at
  `assets/MaterialSymbols-LICENSE.txt`. Check the resolved artifacts for additional
  notices. Typography uses the system sans family. No Xiaomi font or artwork is bundled.

## Verify both debug configurations

From the Android build copy, run the tests with the three inputs absent and present.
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
Try pre-31 and wallpaper-capable devices, 200% text, keyboard, TalkBack, IME,
disabled motion and haptics, portrait, both hinge directions and rail layouts.
Refresh during a draft and while inspecting a date. Check zero and missing values,
dual-metric currency labels, model comparison and device details against the same Hub fixture.
