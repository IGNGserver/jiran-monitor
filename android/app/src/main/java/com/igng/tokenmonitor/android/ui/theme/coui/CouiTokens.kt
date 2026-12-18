package com.igng.tokenmonitor.android.ui.theme.coui

import android.content.Context
import android.os.Build
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.text.PlatformTextStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.igng.tokenmonitor.android.data.local.ThemeSeedId

/**
 * Calibrated OPPO ColorOS 17 (COUI 17) color token set.
 *
 * Values follow the ColorOS 17 ROM design system (`coui_color_*`):
 * - Light mode: neutral cool-gray card canvas (`#F0F1F2`), crisp white cards (`#FFFFFF`),
 *   90% / 54% / 26% black label hierarchy, COUI Blue `#0080FF` default accent.
 * - Dark mode (ColorOS Enhanced Dark): true OLED black canvas (`#000000`), 10% white translucent
 *   cards (`#1AFFFFFF`), `#1E1E1E` floating panels/dialogs/bars, COUI Blue `#1A8CFF` accent.
 */
@Immutable
data class CouiColors(
  val isDark: Boolean,
  val primary: Color,
  val onPrimary: Color,
  val primaryText: Color,
  val primaryContainer: Color,
  val onPrimaryContainer: Color,
  val secondaryTint: Color,
  val primaryDisabled: Color,
  val focusOutline: Color,
  val pageBackground: Color,
  val cardBackground: Color,
  val cardPressed: Color,
  val surfacePanel: Color,
  val surfaceTop: Color,
  val barSurface: Color,
  val floatingBarSurface: Color,
  val floatingBarBlurTint: Color,
  val glassButtonSurface: Color,
  val glassButtonBlurTint: Color,
  val labelPrimary: Color,
  val labelSecondary: Color,
  val labelTertiary: Color,
  val labelQuaternary: Color,
  val divider: Color,
  val hairlineDivider: Color,
  val container4: Color,
  val container8: Color,
  val container12: Color,
  val container16: Color,
  val secondaryButton: Color,
  val secondaryButtonPressed: Color,
  val dialogButton: Color,
  val controlsTrack: Color,
  val pressOverlay: Color,
  val hoverOverlay: Color,
  val rimHighlightTop: Color,
  val rimHighlightBottom: Color,
  val rimBorder: Color,
  val success: Color,
  val successContainer: Color,
  val onSuccessContainer: Color,
  val warning: Color,
  val warningContainer: Color,
  val onWarningContainer: Color,
  val error: Color,
  val errorContainer: Color,
  val onErrorContainer: Color,
  val mask: Color
)

internal fun couiColorsForSeed(
  context: Context,
  seed: ThemeSeedId,
  dark: Boolean
): CouiColors {
  val palette = CouiSpecs.accentForSeed(seed)
  val (primary, primaryText) = if (Build.VERSION.SDK_INT >= 31 && seed == ThemeSeedId.System) {
    val dyn = if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
    val accent = enhanceDynamicCouiAccent(dyn.primary, dark)
    val textAccent = if (dark) enhanceDynamicCouiAccent(dyn.primary, dark = true, forText = true) else accent
    accent to textAccent
  } else if (dark) {
    Color(palette.darkPrimary) to Color(palette.darkText)
  } else {
    Color(palette.lightPrimary) to Color(palette.lightText)
  }
  val onPrimary = if (primary.luminance() > 0.62f) Color(0xFF121212) else Color.White
  return if (dark) {
    CouiColors(
      isDark = true,
      primary = primary,
      onPrimary = onPrimary,
      primaryText = primaryText,
      primaryContainer = primary.copy(alpha = 0.22f).compositeOver(Color(0xFF1C1C1E)),
      onPrimaryContainer = Color(0xFFF2F6FF),
      secondaryTint = primary.copy(alpha = 0.25f),
      primaryDisabled = primary.copy(alpha = 0.30f),
      focusOutline = primaryText.copy(alpha = 0.40f),
      pageBackground = Color(CouiSpecs.DARK_PAGE_BG),
      // Pre-composite 0x1AFFFFFF over #000000 so nested RowGroup/AppCard/DataRow never double-stack alpha.
      cardBackground = Color(CouiSpecs.DARK_CARD_BG).compositeOver(Color(CouiSpecs.DARK_PAGE_BG)),
      cardPressed = Color(0x33FFFFFF),
      surfacePanel = Color(CouiSpecs.DARK_PANEL_BG),
      surfaceTop = Color(0xFF333333),
      barSurface = Color(0xF0000000),
      floatingBarSurface = Color(0xEB202022),
      floatingBarBlurTint = Color(0xAD202022),
      glassButtonSurface = Color(0xE828282B),
      glassButtonBlurTint = Color(0xA628282B),
      labelPrimary = Color(0xEBFFFFFF),
      labelSecondary = Color(0x8CFFFFFF),
      labelTertiary = Color(0x4DFFFFFF),
      labelQuaternary = Color(0x26FFFFFF),
      divider = Color(0x2EFFFFFF),
      hairlineDivider = Color(0x22FFFFFF),
      container4 = Color(0x14FFFFFF),
      container8 = Color(0x1FFFFFFF),
      container12 = Color(0x33FFFFFF),
      container16 = Color(0x40FFFFFF),
      secondaryButton = Color(0xFF353535),
      secondaryButtonPressed = Color(0xFF474747),
      dialogButton = Color(0x1AFFFFFF),
      controlsTrack = Color(0x40FFFFFF),
      pressOverlay = Color(0x33FFFFFF),
      hoverOverlay = Color(0x26FFFFFF),
      rimHighlightTop = Color(0x42FFFFFF),
      rimHighlightBottom = Color(0x14FFFFFF),
      rimBorder = Color(0x29FFFFFF),
      success = Color(0xFF24B232),
      successContainer = Color(0xFF16331B),
      onSuccessContainer = Color(0xFF9DF0A6),
      warning = Color(0xFFF08222),
      warningContainer = Color(0xFF392B1B),
      onWarningContainer = Color(0xFFFFD3A8),
      error = Color(0xFFFF6C61),
      errorContainer = Color(0xFF3D1E1C),
      onErrorContainer = Color(0xFFFFC5C0),
      mask = Color(0x99000000)
    )
  } else {
    CouiColors(
      isDark = false,
      primary = primary,
      onPrimary = onPrimary,
      primaryText = primaryText,
      primaryContainer = primary.copy(alpha = 0.14f).compositeOver(Color.White),
      onPrimaryContainer = Color(0xE6000000),
      secondaryTint = primary.copy(alpha = 0.15f),
      primaryDisabled = primary.copy(alpha = 0.30f),
      focusOutline = primary.copy(alpha = 0.40f),
      pageBackground = Color(CouiSpecs.LIGHT_PAGE_BG),
      cardBackground = Color(CouiSpecs.LIGHT_CARD_BG),
      cardPressed = Color(0xFFE6E6E6),
      surfacePanel = Color(0xFFFFFFFF),
      surfaceTop = Color(0xFFFFFFFF),
      barSurface = Color(0xF0F0F1F2),
      floatingBarSurface = Color(0xF2F6F6F7),
      floatingBarBlurTint = Color(0x8FF5F6F7),
      glassButtonSurface = Color(0xF6F8F8F9),
      glassButtonBlurTint = Color(0x94F6F6F7),
      labelPrimary = Color(0xE6000000),
      labelSecondary = Color(0x8A000000),
      labelTertiary = Color(0x42000000),
      labelQuaternary = Color(0x14000000),
      divider = Color(0x1A000000),
      hairlineDivider = Color(0x14000000),
      container4 = Color(0x0A000000),
      container8 = Color(0x0F000000),
      container12 = Color(0x1F000000),
      container16 = Color(0x29000000),
      secondaryButton = Color(0xFFEBEBEB),
      secondaryButtonPressed = Color(0xFFDCDCDC),
      dialogButton = Color(0x14000000),
      controlsTrack = Color(0x29000000),
      pressOverlay = Color(0x1F000000),
      hoverOverlay = Color(0x14000000),
      rimHighlightTop = Color(0xD9FFFFFF),
      rimHighlightBottom = Color(0x33FFFFFF),
      rimBorder = Color(0x1F000000),
      success = Color(0xFF00BD13),
      successContainer = Color(0xFFE1F6E4),
      onSuccessContainer = Color(0xFF005C0A),
      warning = Color(0xFFFF7700),
      warningContainer = Color(0xFFFFEFE0),
      onWarningContainer = Color(0xFF8F3E00),
      error = Color(0xFFDB382C),
      errorContainer = Color(0xFFFDE8E6),
      onErrorContainer = Color(0xFF911B13),
      mask = Color(0x33000000)
    )
  }
}

/**
 * Bridges [CouiColors] into Material 3's [ColorScheme] so shared charts, badges,
 * and screen surfaces automatically inherit ColorOS 17's page/card layering and accents.
 */
internal fun CouiColors.toMaterialColorScheme(): ColorScheme = if (isDark) {
  val cardOpaque = Color(0xFF1A1A1A)
  val tileOpaque = Color(0xFF262626)
  darkColorScheme(
    primary = primary,
    onPrimary = onPrimary,
    primaryContainer = primaryContainer,
    onPrimaryContainer = onPrimaryContainer,
    inversePrimary = primaryText,
    secondary = primaryText,
    onSecondary = Color.White,
    secondaryContainer = Color(0xFF28282B),
    onSecondaryContainer = labelPrimary,
    tertiary = Color(0xFF5C93E5),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFF242D3B),
    onTertiaryContainer = Color(0xFFDCEBFF),
    background = pageBackground,
    onBackground = labelPrimary,
    surface = pageBackground,
    onSurface = labelPrimary,
    surfaceVariant = tileOpaque,
    onSurfaceVariant = labelSecondary,
    inverseSurface = Color(0xFFF0F1F2),
    inverseOnSurface = Color(0xFF121212),
    error = error,
    onError = Color.White,
    errorContainer = errorContainer,
    onErrorContainer = onErrorContainer,
    outline = Color(0x4DFFFFFF),
    outlineVariant = divider,
    surfaceBright = surfaceTop,
    surfaceContainerLowest = pageBackground,
    surfaceContainerLow = cardOpaque,
    surfaceContainer = surfacePanel,
    surfaceContainerHigh = tileOpaque,
    surfaceContainerHighest = tileOpaque,
    surfaceDim = pageBackground
  )
} else {
  lightColorScheme(
    primary = primary,
    onPrimary = onPrimary,
    primaryContainer = primaryContainer,
    onPrimaryContainer = onPrimaryContainer,
    inversePrimary = primaryText,
    secondary = primaryText,
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE8EEF5),
    onSecondaryContainer = labelPrimary,
    tertiary = Color(0xFF5C93E5),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFE3EEFF),
    onTertiaryContainer = Color(0xFF0A2E5C),
    background = pageBackground,
    onBackground = labelPrimary,
    surface = pageBackground,
    onSurface = labelPrimary,
    surfaceVariant = Color(0xFFE8E9EB),
    onSurfaceVariant = labelSecondary,
    inverseSurface = Color(0xFF1E1E1E),
    inverseOnSurface = Color(0xFFF5F5F5),
    error = error,
    onError = Color.White,
    errorContainer = errorContainer,
    onErrorContainer = onErrorContainer,
    outline = Color(0x3D000000),
    outlineVariant = divider,
    surfaceBright = cardBackground,
    surfaceContainerLowest = cardBackground,
    surfaceContainerLow = cardBackground,
    surfaceContainer = Color(0xFFF7F8F9),
    surfaceContainerHigh = Color(0xFFEFEFF1),
    surfaceContainerHighest = Color(0xFFF4F5F6),
    surfaceDim = Color(0xFFE4E5E7)
  )
}

/**
 * Calibrated ColorOS 17 typography (`couiText*` scale):
 * - DisplayM 36sp SemiBold / DisplayS 32sp SemiBold / HeadlineL 28sp Medium
 * - HeadlineM 20sp Medium / HeadlineS 18sp Medium / HeadlineXS 16sp Medium (list title)
 * - BodyXL 16sp / BodyL 15sp / BodyM 14sp / BodyS 13sp (summary & assignment) / BodyXS 12sp
 */
internal fun couiTypography(): Typography = Typography(
  displayLarge = TextStyle(fontSize = 44.sp, lineHeight = 52.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.6).sp),
  displayMedium = TextStyle(fontSize = 36.sp, lineHeight = 44.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.4).sp),
  displaySmall = TextStyle(fontSize = 32.sp, lineHeight = 40.sp, fontWeight = FontWeight.SemiBold, letterSpacing = (-0.2).sp),
  headlineLarge = TextStyle(
    fontSize = 36.sp,
    lineHeight = 44.sp,
    fontWeight = FontWeight.Bold,
    letterSpacing = (-0.5).sp,
    platformStyle = PlatformTextStyle(includeFontPadding = false)
  ),
  headlineMedium = TextStyle(fontSize = 24.sp, lineHeight = 31.sp, fontWeight = FontWeight.SemiBold),
  headlineSmall = TextStyle(fontSize = 20.sp, lineHeight = 27.sp, fontWeight = FontWeight.Medium),
  titleLarge = TextStyle(fontSize = 19.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold),
  titleMedium = TextStyle(fontSize = 16.sp, lineHeight = 22.sp, fontWeight = FontWeight.Medium),
  titleSmall = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
  bodyLarge = TextStyle(fontSize = 15.5.sp, lineHeight = 22.sp, fontWeight = FontWeight.Normal),
  bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Normal),
  bodySmall = TextStyle(fontSize = 13.sp, lineHeight = 18.sp, fontWeight = FontWeight.Normal),
  labelLarge = TextStyle(fontSize = 14.sp, lineHeight = 20.sp, fontWeight = FontWeight.Medium),
  labelMedium = TextStyle(fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium),
  labelSmall = TextStyle(fontSize = 11.sp, lineHeight = 15.sp, fontWeight = FontWeight.Medium)
)

/**
 * Official ColorOS 17 Settings colorful borderless icon palette (matching real ColorOS 17
 * Settings rows: vibrant blue, green, orange, cyan, violet).
 */
internal object CouiIconHues {
  fun blue(dark: Boolean) = if (dark) Color(0xFF3399FF) else Color(0xFF0080FF)
  fun green(dark: Boolean) = if (dark) Color(0xFF28C238) else Color(0xFF00BD13)
  fun orange(dark: Boolean) = if (dark) Color(0xFFFF8A24) else Color(0xFFFF7700)
  fun cyan(dark: Boolean) = if (dark) Color(0xFF26B2FF) else Color(0xFF00A1FF)
  fun violet(dark: Boolean) = if (dark) Color(0xFF7B6BFF) else Color(0xFF5A47FF)
}

internal val LocalCouiColors = staticCompositionLocalOf<CouiColors?> { null }
internal val LocalIsCouiStyle = staticCompositionLocalOf { false }

/**
 * Keeps the user's dynamic wallpaper hue while lifting desaturated Material You pastels
 * into crisp, vivid ColorOS 17 accent vibrancy (falling back to COUI Blue on grayscale).
 */
private fun enhanceDynamicCouiAccent(source: Color, dark: Boolean, forText: Boolean = false): Color {
  val hsv = FloatArray(3)
  android.graphics.Color.colorToHSV(source.toArgb(), hsv)
  if (hsv[1] < 0.08f) {
    return when {
      dark && forText -> Color(0xFF5C9DFF)
      dark -> Color(0xFF1A8CFF)
      else -> Color(0xFF0080FF)
    }
  }
  hsv[1] = if (dark) {
    if (forText) hsv[1].coerceIn(0.55f, 0.72f) else hsv[1].coerceIn(0.72f, 0.88f)
  } else {
    hsv[1].coerceIn(0.76f, 0.94f)
  }
  hsv[2] = if (dark) {
    if (forText) hsv[2].coerceIn(0.92f, 1.0f) else hsv[2].coerceIn(0.88f, 0.98f)
  } else {
    // Keep slightly deeper brightness on yellow/cyan/green hues for crisp white foreground contrast.
    val h = hsv[0]
    val maxV = if (h in 45f..175f) 0.76f else 0.92f
    hsv[2].coerceIn(0.72f, maxV)
  }
  return Color(android.graphics.Color.HSVToColor(hsv))
}
