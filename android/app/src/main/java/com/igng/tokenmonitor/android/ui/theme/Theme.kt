package com.igng.tokenmonitor.android.ui.theme

import android.content.Context
import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.LocalIsCouiStyle
import com.igng.tokenmonitor.android.ui.theme.coui.couiColorsForSeed
import com.igng.tokenmonitor.android.ui.theme.coui.couiTypography
import com.igng.tokenmonitor.android.ui.theme.coui.toMaterialColorScheme

val LocalDarkTheme = staticCompositionLocalOf { false }

internal fun appScheme(context: Context, seed: ThemeSeedId, dark: Boolean): ColorScheme =
  if (Build.VERSION.SDK_INT >= 31 && seed == ThemeSeedId.System) {
    if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
  } else staticScheme(seed, dark)

@Composable
fun themeSeedSwatch(id: ThemeSeedId): Color {
  val context = LocalContext.current
  val dark = LocalDarkTheme.current
  val isCoui = LocalIsCouiStyle.current
  return remember(id, dark, isCoui, context, LocalConfiguration.current) {
    if (isCoui) couiColorsForSeed(context, id, dark).primary
    else appScheme(context, id, dark).primary
  }
}

// Status colours stay independent of the wallpaper. Every warning also has a textual label.
val ColorScheme.success: Color get() = if (isDarkSurface) Color(0xFF80DDB9) else Color(0xFF04624A)
val ColorScheme.successContainer: Color get() = if (isDarkSurface) Color(0xFF054032) else Color(0xFFAAF2D6)
val ColorScheme.onSuccessContainer: Color get() = if (isDarkSurface) Color(0xFFAAF2D6) else Color(0xFF003828)
val ColorScheme.warning: Color get() = if (isDarkSurface) Color(0xFFFFB77E) else Color(0xFF894100)
val ColorScheme.warningContainer: Color get() = if (isDarkSurface) Color(0xFF563316) else Color(0xFFFFDFC7)
val ColorScheme.onWarningContainer: Color get() = if (isDarkSurface) Color(0xFFFFDFC7) else Color(0xFF592900)
private val ColorScheme.isDarkSurface get() = surface.red < .5f

val chartPalette: List<Color>
  @Composable get() {
    val coui = LocalCouiColors.current
    if (coui != null) return coui.chartColors
    return if (LocalDarkTheme.current) listOf(
      Color(0xFFC7BCFF), Color(0xFFFFB38D), Color(0xFF73DCBD), Color(0xFF8FCAFF),
      Color(0xFFFFACCF), Color(0xFFD4D879), Color(0xFF85D5DD), Color(0xFFE0AEFF)
    ) else listOf(
      Color(0xFF5141C6), Color(0xFF9B480C), Color(0xFF046850), Color(0xFF005EA8),
      Color(0xFFA42B63), Color(0xFF646500), Color(0xFF006873), Color(0xFF803398)
    )
  }

@Composable
fun JiranTheme(
  themeSeed: ThemeSeedId,
  themeMode: ThemeMode,
  motion: ReduceMotionMode = ReduceMotionMode.System,
  componentStyleId: String = MATERIAL_STYLE_ID,
  couiPaletteId: String = "",
  content: @Composable () -> Unit
) {
  val dark = when (themeMode) {
    ThemeMode.System -> isSystemInDarkTheme()
    ThemeMode.Dark -> true
    ThemeMode.Light -> false
  }
  val context = LocalContext.current
  val config = LocalConfiguration.current
  val resolvedStyle = componentStyles.resolve(componentStyleId)
  val isCoui = resolvedStyle.id == COUI_STYLE_ID
  val couiColors = remember(isCoui, themeSeed, couiPaletteId, dark, config, context) {
    if (isCoui) couiColorsForSeed(context, themeSeed, dark, couiPaletteId) else null
  }
  val scheme = remember(couiColors, themeSeed, dark, config, context) {
    couiColors?.toMaterialColorScheme() ?: appScheme(context, themeSeed, dark)
  }
  val enabled = rememberMotionEnabled(motion)
  CompositionLocalProvider(
    LocalComponentStyle provides resolvedStyle,
    LocalCouiColors provides couiColors,
    LocalIsCouiStyle provides isCoui,
    LocalDarkTheme provides dark,
    LocalMotionEnabled provides enabled
  ) {
    if (isCoui && couiColors != null) {
      val couiType = remember { couiTypography() }
      MaterialExpressiveTheme(
        colorScheme = scheme,
        motionScheme = if (enabled) MotionScheme.expressive() else MotionScheme.standard(),
        typography = couiType
      ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          com.igng.tokenmonitor.android.ui.theme.coui.CouiKitThemeProvider(couiColors) {
            ProvideAmbientMotion(content)
          }
        } else {
          ProvideAmbientMotion(content)
        }
      }
    } else {
      MaterialExpressiveTheme(
        colorScheme = scheme,
        motionScheme = if (enabled) MotionScheme.expressive() else MotionScheme.standard()
      ) {
        ProvideAmbientMotion(content)
      }
    }
  }
}

@Composable
internal fun <T> contentMotion(): androidx.compose.animation.core.FiniteAnimationSpec<T> =
  if (motionEnabled()) MaterialTheme.motionScheme.defaultEffectsSpec()
  else androidx.compose.animation.core.snap()

@Composable
internal fun <T> spatialMotion(): androidx.compose.animation.core.FiniteAnimationSpec<T> =
  if (motionEnabled()) MaterialTheme.motionScheme.defaultSpatialSpec()
  else androidx.compose.animation.core.snap()
