package com.igng.tokenmonitor.android.ui.theme

import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import com.igng.tokenmonitor.android.data.local.ReduceMotionMode

internal val LocalMotionEnabled = staticCompositionLocalOf { true }

@Composable
fun motionEnabled() = LocalMotionEnabled.current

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
