package com.igng.tokenmonitor.android.ui.mochi

import android.content.Context
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import com.igng.tokenmonitor.android.data.local.ReduceMotionMode
import com.igng.tokenmonitor.android.data.local.ThemeSeedId

internal fun seedPrimaryColor(seed: ThemeSeedId): Color = when (seed) {
  ThemeSeedId.System, ThemeSeedId.Indigo -> Color(0xFF5141C6)
  ThemeSeedId.Blue -> Color(0xFF205AC4)
  ThemeSeedId.Green -> Color(0xFF256836)
  ThemeSeedId.Purple -> Color(0xFF833DA9)
  ThemeSeedId.Teal -> Color(0xFF006A65)
  ThemeSeedId.Orange -> Color(0xFF9A4600)
  ThemeSeedId.Rose -> Color(0xFFAA2860)
}

internal fun resolveSeedColor(context: Context, seed: ThemeSeedId): Color =
  if (seed == ThemeSeedId.System && Build.VERSION.SDK_INT >= 31) {
    Color(context.getColor(android.R.color.system_accent1_500))
  } else {
    seedPrimaryColor(seed)
  }

@Composable
internal fun themeSeedSwatch(seed: ThemeSeedId): Color {
  val context = LocalContext.current
  val config = LocalConfiguration.current
  return remember(seed, context, config) { resolveSeedColor(context, seed) }
}

@Composable
internal fun rememberMotionEnabled(mode: ReduceMotionMode): Boolean {
  val resolver = LocalContext.current.contentResolver
  val scale = Settings.Global.ANIMATOR_DURATION_SCALE
  fun enabled() = Settings.Global.getFloat(resolver, scale, 1f) > 0f
  var system by remember(resolver) { mutableStateOf(enabled()) }
  DisposableEffect(resolver) {
    val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
      override fun onChange(selfChange: Boolean) { system = enabled() }
    }
    resolver.registerContentObserver(Settings.Global.getUriFor(scale), false, observer)
    onDispose { resolver.unregisterContentObserver(observer) }
  }
  return system && mode != ReduceMotionMode.Reduced
}

internal data class StatusColorSet(
  val success: Color,
  val successContainer: Color,
  val onSuccessContainer: Color,
  val warning: Color,
  val warningContainer: Color,
  val onWarningContainer: Color
)

/** Contrast-verified status tones shared by home-screen widgets (independent of accent hue). */
internal object WidgetStatusColors {
  private val dark = StatusColorSet(
    success = Color(0xFF80DDB9),
    successContainer = Color(0xFF054032),
    onSuccessContainer = Color(0xFFAAF2D6),
    warning = Color(0xFFFFB77E),
    warningContainer = Color(0xFF563316),
    onWarningContainer = Color(0xFFFFDFC7)
  )

  private val light = StatusColorSet(
    success = Color(0xFF04624A),
    successContainer = Color(0xFFAAF2D6),
    onSuccessContainer = Color(0xFF003828),
    warning = Color(0xFF894100),
    warningContainer = Color(0xFFFFDFC7),
    onWarningContainer = Color(0xFF592900)
  )

  fun forMode(isDark: Boolean): StatusColorSet = if (isDark) dark else light
}
