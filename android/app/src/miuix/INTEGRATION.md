# MIUIX integration for Jiran

The optional adapter uses [MIUIX 0.9.1](https://github.com/compose-miuix-ui/miuix/tree/v0.9.1),
a community Compose library. Xiaomi's [large-screen UX guide](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2041)
informs continuity on resize (§2.1.2), scaled text (§2.2.1), navigation (§2.2.4.9) and
keyboard focus (§2.2.5.3). The [Jiran host](../../../../docs/design/android-material.md)
keeps the controller, rails, panes, drafts, reporting dates and actions. The theme owns
the compact bar, grouped controls, device list, comparison bars and linked daily plots.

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
  brings Core and its own dependencies. No icons, blur or Navigation 3 adapter is needed.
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
