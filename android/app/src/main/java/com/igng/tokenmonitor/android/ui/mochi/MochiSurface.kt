package com.igng.tokenmonitor.android.ui.mochi

import android.content.Context
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.ui.FoldSafeArea
import com.igng.tokenmonitor.android.ui.theme.rememberMotionEnabled
import com.igng.tokenmonitor.android.ui.theme.staticScheme
import ui.feice.mochi.anim.LocalMochiReduceMotion
import ui.feice.mochi.anim.mochiReduceMotion
import ui.feice.mochi.effect.content.*
import ui.feice.mochi.effect.overscroll.ProvideMochiOverscroll
import ui.feice.mochi.theme.*
import ui.feice.mochi.utils.MochiHapticProfile

internal val LocalFeedback = staticCompositionLocalOf { MochiHapticProfile.IosLike }
internal val LocalReveal = staticCompositionLocalOf<MochiThemeRevealState?> { null }

// Also callable by the widget worker, without a composition or a live Activity.
internal fun mochiPalette(context: Context, seed: ThemeSeedId, dark: Boolean): MochiColorScheme {
  val color = if (seed == ThemeSeedId.System && Build.VERSION.SDK_INT >= 31) {
    Color(context.getColor(android.R.color.system_accent1_500))
  } else staticScheme(seed, false).primary
  return if (dark) darkColorScheme(color) else lightColorScheme(color)
}

@Composable
internal fun MochiSurface(prefs: UserPreferences, constrainToPane: Boolean = true, content: @Composable () -> Unit) {
  val dark = when (prefs.themeMode) {
    ThemeMode.System -> isSystemInDarkTheme()
    ThemeMode.Light -> false
    ThemeMode.Dark -> true
  }
  val context = LocalContext.current
  val palette = remember(context, LocalConfiguration.current, dark, prefs.themeSeed) {
    mochiPalette(context, prefs.themeSeed, dark)
  }
  val reduce = mochiReduceMotion() || !rememberMotionEnabled(prefs.reduceMotionMode)
  val feedback = prefs.hapticsMode != HapticsMode.Off
  val view = LocalView.current
  DisposableEffect(view, feedback) {
    val original = view.isHapticFeedbackEnabled
    view.isHapticFeedbackEnabled = original && feedback
    onDispose { view.isHapticFeedbackEnabled = original }
  }
  val reveal = rememberMochiThemeRevealState()
  CompositionLocalProvider(
    LocalFeedback provides if (feedback) MochiHapticProfile.IosLike else MochiHapticProfile.Off,
    LocalMochiReduceMotion provides reduce,
    LocalReveal provides reveal
  ) {
    MochiTheme(
      colors = animateMochiColorScheme(palette, animate = !reduce && !reveal.isRevealing),
      materials = if (prefs.mochiGlass) mochiGlassMaterials() else MochiMaterials()
    ) {
      ProvideMochiOverscroll {
        MochiThemeRevealHost(reveal) {
          // The space between panes is transparent. Cover the whole window, including
          // the gutter, when the app's colour mode differs from the system.
          Box(Modifier.fillMaxSize().background(MochiDefaults.groupedBackground())) {
            if (constrainToPane) FoldSafeArea(content) else content()
          }
        }
      }
    }
  }
}
