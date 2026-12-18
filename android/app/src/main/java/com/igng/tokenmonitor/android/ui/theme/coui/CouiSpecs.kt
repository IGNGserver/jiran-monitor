package com.igng.tokenmonitor.android.ui.theme.coui

import com.igng.tokenmonitor.android.data.local.ThemeSeedId
import kotlin.math.pow

/**
 * Pure Kotlin ColorOS 17 (COUI 17) calibrated constants and math utilities with zero
 * `androidx.compose.*` imports so Android JVM unit tests can verify them directly.
 */
internal object CouiSpecs {
  const val NormalSquircleWeight = 2.5f
  const val CardSquircleWeight = 3.0f
  const val LargeSquircleWeight = 3.0f
  const val CircularWeight = 2.0f

  const val LIGHT_PAGE_BG = 0xFFF0F1F2L
  const val LIGHT_CARD_BG = 0xFFFFFFFFL
  const val DARK_PAGE_BG = 0xFF000000L
  const val DARK_CARD_BG = 0x1AFFFFFFL
  const val DARK_PANEL_BG = 0xFF1E1E1EL

  data class AccentArgb(
    val lightPrimary: Long,
    val lightText: Long,
    val darkPrimary: Long,
    val darkText: Long
  )

  /**
   * Curated ColorOS 17 multi-hue theme palette (`个性化 → 颜色` style):
   * each palette carries bright luminous primary/text accents, 4 distinct overlapping
   * preview swatch dots, a 3-stop vertical bar gradient, dual ambient glow tints, and an
   * 8-color harmonized chart palette so the entire app feels lively, airy, and color-rich.
   */
  data class CouiPaletteSpec(
    val id: String,
    val labelZh: String,
    val mappedSeed: ThemeSeedId,
    val dynamicWallpaper: Boolean = false,
    val accent: AccentArgb,
    val previewDots: List<Long>,
    val barLight: Triple<Long, Long, Long>,
    val barDark: Triple<Long, Long, Long>,
    val heroGlowA: Long,
    val heroGlowB: Long,
    val chartLight: List<Long>,
    val chartDark: List<Long>
  )

  val curatedPalettes: List<CouiPaletteSpec> = listOf(
    CouiPaletteSpec(
      id = "wallpaper",
      labelZh = "跟随壁纸",
      mappedSeed = ThemeSeedId.System,
      dynamicWallpaper = true,
      accent = AccentArgb(0xFF0080FF, 0xFF0077ED, 0xFF1A8CFF, 0xFF5C9DFF),
      previewDots = listOf(0xFF0080FF, 0xFF1CC5DC, 0xFFFF6B57, 0xFFFFBE2E),
      barLight = Triple(0xFF1E90FF, 0xFF4EB8FF, 0xFF88DBFF),
      barDark = Triple(0xFF3A92F5, 0xFF5CAEF2, 0xFF83CDEF),
      heroGlowA = 0xFF1E90FF,
      heroGlowB = 0xFF1CC5DC,
      chartLight = listOf(0xFF0088FF, 0xFF00C4B4, 0xFF9B4DFF, 0xFFFF7A00, 0xFF00C424, 0xFFFF4F8B, 0xFFF5B400, 0xFF3867FF),
      chartDark = listOf(0xFF3399FF, 0xFF26DAC9, 0xFFB572FF, 0xFFFF922E, 0xFF2EE052, 0xFFFF6BA0, 0xFFFFC933, 0xFF668CFF)
    ),
    CouiPaletteSpec(
      id = "blue",
      labelZh = "主题蓝",
      mappedSeed = ThemeSeedId.Blue,
      accent = AccentArgb(0xFF0080FF, 0xFF0077ED, 0xFF1A8CFF, 0xFF5C9DFF),
      previewDots = listOf(0xFF0080FF, 0xFF29B6F6, 0xFFFF5E57, 0xFFFFB800),
      barLight = Triple(0xFF1E90FF, 0xFF4CB6FF, 0xFF84D9FF),
      barDark = Triple(0xFF3D94F5, 0xFF5EAFF0, 0xFF82CCEE),
      heroGlowA = 0xFF0080FF,
      heroGlowB = 0xFF29B6F6,
      chartLight = listOf(0xFF0080FF, 0xFF00C2B8, 0xFF9B4DFF, 0xFFFF7A00, 0xFF00C424, 0xFFFF4D8D, 0xFFFFBE1A, 0xFF4A6BFF),
      chartDark = listOf(0xFF2E95FF, 0xFF26DAC9, 0xFFB572FF, 0xFFFF922E, 0xFF2EE052, 0xFFFF6BA0, 0xFFFFCE42, 0xFF708CFF)
    ),
    CouiPaletteSpec(
      id = "trendy",
      labelZh = "新潮青",
      mappedSeed = ThemeSeedId.Teal,
      accent = AccentArgb(0xFF00C4B4, 0xFF009B8E, 0xFF24DEC9, 0xFF5AECE0),
      previewDots = listOf(0xFF00C4B4, 0xFFFF5C8A, 0xFFFF8A3D, 0xFFFFD147),
      barLight = Triple(0xFF00C4B4, 0xFF3AE0D2, 0xFF8BF3EA),
      barDark = Triple(0xFF1CD6C6, 0xFF4FE3D6, 0xFF87EFE6),
      heroGlowA = 0xFF00C4B4,
      heroGlowB = 0xFFFF6B95,
      chartLight = listOf(0xFF00C4B4, 0xFFFF5C8A, 0xFFFF8A3D, 0xFF1A90FF, 0xFF9B5CFF, 0xFFFFC926, 0xFF00C853, 0xFF38B6FF),
      chartDark = listOf(0xFF24DEC9, 0xFFFF78A0, 0xFFFF9F59, 0xFF47A8FF, 0xFFB580FF, 0xFFFFD659, 0xFF2EE070, 0xFF5CC8FF)
    ),
    CouiPaletteSpec(
      id = "green",
      labelZh = "主题绿",
      mappedSeed = ThemeSeedId.Green,
      accent = AccentArgb(0xFF00C424, 0xFF00961B, 0xFF28D448, 0xFF58E672),
      previewDots = listOf(0xFF00C424, 0xFF00C896, 0xFFFF7A00, 0xFFFFC400),
      barLight = Triple(0xFF16CF36, 0xFF52E36B, 0xFF9AF2A8),
      barDark = Triple(0xFF2CD148, 0xFF5CDE72, 0xFF90EB9F),
      heroGlowA = 0xFF00C424,
      heroGlowB = 0xFF00D4A6,
      chartLight = listOf(0xFF00C424, 0xFF00B8D9, 0xFFFF8A00, 0xFF1E90FF, 0xFF9B4DFF, 0xFFFFC400, 0xFFFF577F, 0xFF00C896),
      chartDark = listOf(0xFF2CE04E, 0xFF28D0EC, 0xFFFF9F2E, 0xFF4CA8FF, 0xFFB572FF, 0xFFFFD238, 0xFFFF7396, 0xFF2EE0B2)
    ),
    CouiPaletteSpec(
      id = "sky",
      labelZh = "晴空蓝",
      mappedSeed = ThemeSeedId.Blue,
      accent = AccentArgb(0xFF18A0FB, 0xFF0A85DB, 0xFF40B4FF, 0xFF74CCFF),
      previewDots = listOf(0xFF18A0FB, 0xFF00D4B8, 0xFF7B66FF, 0xFFFFC233),
      barLight = Triple(0xFF18A0FB, 0xFF52C2FF, 0xFF9CE0FF),
      barDark = Triple(0xFF3AB0FF, 0xFF69C6FF, 0xFF9BDFFF),
      heroGlowA = 0xFF18A0FB,
      heroGlowB = 0xFF00D4B8,
      chartLight = listOf(0xFF18A0FB, 0xFF00D0B4, 0xFF7B66FF, 0xFFFF8B26, 0xFF00C853, 0xFFFF5C8A, 0xFFFFC233, 0xFF3E7BFA),
      chartDark = listOf(0xFF40B4FF, 0xFF2BE0C6, 0xFF9A8AFF, 0xFFFFA04A, 0xFF30DF74, 0xFFFF7AA2, 0xFFFFD059, 0xFF6998FF)
    ),
    CouiPaletteSpec(
      id = "mint",
      labelZh = "薄荷绿",
      mappedSeed = ThemeSeedId.Teal,
      accent = AccentArgb(0xFF00C896, 0xFF009B74, 0xFF2AE0B2, 0xFF62F0CB),
      previewDots = listOf(0xFF00C896, 0xFF26B8FF, 0xFF7ED957, 0xFFFFAD33),
      barLight = Triple(0xFF00C896, 0xFF42E0B8, 0xFF96F3DB),
      barDark = Triple(0xFF22D9AA, 0xFF57E6C1, 0xFF92F2D9),
      heroGlowA = 0xFF00C896,
      heroGlowB = 0xFF38C6FF,
      chartLight = listOf(0xFF00C896, 0xFF26B8FF, 0xFF7ED957, 0xFFFF9A2E, 0xFF8C62FF, 0xFFFF6688, 0xFFFFCC29, 0xFF00A8E8),
      chartDark = listOf(0xFF2AE0B2, 0xFF4CC6FF, 0xFF94E372, 0xFFFFB054, 0xFFA885FF, 0xFFFF829E, 0xFFFFD857, 0xFF36C0F5)
    ),
    CouiPaletteSpec(
      id = "indigo",
      labelZh = "星云靛",
      mappedSeed = ThemeSeedId.Indigo,
      accent = AccentArgb(0xFF6355FF, 0xFF5244ED, 0xFF8075FF, 0xFFA39BFF),
      previewDots = listOf(0xFF6355FF, 0xFF14B8FF, 0xFFE048F0, 0xFFFF8C5A),
      barLight = Triple(0xFF6355FF, 0xFF8E82FF, 0xFFC2BBFF),
      barDark = Triple(0xFF7A6EFF, 0xFF9C92FF, 0xFFC4BEFF),
      heroGlowA = 0xFF6355FF,
      heroGlowB = 0xFF14B8FF,
      chartLight = listOf(0xFF6355FF, 0xFF14B8FF, 0xFFE048F0, 0xFFFF8C5A, 0xFF00C896, 0xFFFFBE26, 0xFF2684FF, 0xFFFF5286),
      chartDark = listOf(0xFF8075FF, 0xFF42C8FF, 0xFFEB70F7, 0xFFFFA37A, 0xFF2CE0B2, 0xFFFFCE52, 0xFF529EFF, 0xFFFF739D)
    ),
    CouiPaletteSpec(
      id = "purple",
      labelZh = "丁香紫",
      mappedSeed = ThemeSeedId.Purple,
      accent = AccentArgb(0xFF9B4DFF, 0xFF8535EB, 0xFFB572FF, 0xFFCFA1FF),
      previewDots = listOf(0xFF9B4DFF, 0xFFFF5CA8, 0xFF2EB8FF, 0xFFFFC43D),
      barLight = Triple(0xFF9B4DFF, 0xFFBA80FF, 0xFFDCBFFF),
      barDark = Triple(0xFFAE69FF, 0xFFC691FF, 0xFFE0C2FF),
      heroGlowA = 0xFF9B4DFF,
      heroGlowB = 0xFFFF5CA8,
      chartLight = listOf(0xFF9B4DFF, 0xFFFF5CA8, 0xFF2EB8FF, 0xFFFF9826, 0xFF00C896, 0xFFFFC43D, 0xFF5B6CFF, 0xFFFF6666),
      chartDark = listOf(0xFFB572FF, 0xFFFF7CB8, 0xFF54C8FF, 0xFFFFAE4F, 0xFF2CE0B2, 0xFFFFD266, 0xFF7D8BFF, 0xFFFF8585)
    ),
    CouiPaletteSpec(
      id = "orange",
      labelZh = "落日橙",
      mappedSeed = ThemeSeedId.Orange,
      accent = AccentArgb(0xFFFF7A00, 0xFFE06600, 0xFFFF942E, 0xFFFFB266),
      previewDots = listOf(0xFFFF7A00, 0xFFFF4D5E, 0xFFFFC815, 0xFF00C2B8),
      barLight = Triple(0xFFFF7A00, 0xFFFFA142, 0xFFFFCF94),
      barDark = Triple(0xFFFF8C24, 0xFFFFAD5C, 0xFFFFD099),
      heroGlowA = 0xFFFF7A00,
      heroGlowB = 0xFFFF4D6D,
      chartLight = listOf(0xFFFF7A00, 0xFF1890FF, 0xFF00C2B8, 0xFFFF4D6D, 0xFF9B4DFF, 0xFFFFC400, 0xFF00C424, 0xFF38B6FF),
      chartDark = listOf(0xFFFF942E, 0xFF42A6FF, 0xFF28DCCE, 0xFFFF6E87, 0xFFB572FF, 0xFFFFD238, 0xFF2EE052, 0xFF5EC8FF)
    ),
    CouiPaletteSpec(
      id = "rose",
      labelZh = "绯樱粉",
      mappedSeed = ThemeSeedId.Rose,
      accent = AccentArgb(0xFFFF3B7F, 0xFFE02467, 0xFFFF6199, 0xFFFF8FB8),
      previewDots = listOf(0xFFFF3B7F, 0xFFFF785A, 0xFF9B5CFF, 0xFF20D4A8),
      barLight = Triple(0xFFFF3B7F, 0xFFFF75A4, 0xFFFFB5CE),
      barDark = Triple(0xFFFF5992, 0xFFFF85B0, 0xFFFFB8D1),
      heroGlowA = 0xFFFF3B7F,
      heroGlowB = 0xFFFF8A65,
      chartLight = listOf(0xFFFF3B7F, 0xFF9B5CFF, 0xFF1AA3FF, 0xFFFF8C38, 0xFF00C896, 0xFFFFC42E, 0xFF5B6CFF, 0xFF00C424),
      chartDark = listOf(0xFFFF6199, 0xFFB580FF, 0xFF47B8FF, 0xFFFFA35E, 0xFF2CE0B2, 0xFFFFD259, 0xFF7D8BFF, 0xFF2EE052)
    ),
    CouiPaletteSpec(
      id = "coral",
      labelZh = "珊瑚红",
      mappedSeed = ThemeSeedId.Rose,
      accent = AccentArgb(0xFFFF5247, 0xFFE0392E, 0xFFFF7066, 0xFFFF948C),
      previewDots = listOf(0xFFFF5247, 0xFFFF9124, 0xFFFFD036, 0xFF28B4FF),
      barLight = Triple(0xFFFF5247, 0xFFFF847A, 0xFFFFBEB8),
      barDark = Triple(0xFFFF6A60, 0xFFFF9189, 0xFFFFC0BA),
      heroGlowA = 0xFFFF5247,
      heroGlowB = 0xFFFF9E3D,
      chartLight = listOf(0xFFFF5247, 0xFF28B4FF, 0xFFFF9824, 0xFF00C896, 0xFF9B5CFF, 0xFFFFCC29, 0xFF3E7BFA, 0xFFFF4F8B),
      chartDark = listOf(0xFFFF7066, 0xFF52C4FF, 0xFFFFAE4F, 0xFF2CE0B2, 0xFFB580FF, 0xFFFFD857, 0xFF6998FF, 0xFFFF73A2)
    ),
    CouiPaletteSpec(
      id = "amber",
      labelZh = "琥珀金",
      mappedSeed = ThemeSeedId.Orange,
      accent = AccentArgb(0xFFF5A600, 0xFFCC8500, 0xFFFFBD2E, 0xFFFFD166),
      previewDots = listOf(0xFFF5A600, 0xFFFF6D2E, 0xFF00C29A, 0xFF2B95FF),
      barLight = Triple(0xFFF5A600, 0xFFFFC242, 0xFFFFE099),
      barDark = Triple(0xFFFFB51A, 0xFFFFCC5C, 0xFFFFE29E),
      heroGlowA = 0xFFFFB81A,
      heroGlowB = 0xFFFF7A38,
      chartLight = listOf(0xFFF5A600, 0xFF1E90FF, 0xFF00C29A, 0xFFFF6640, 0xFF9B5CFF, 0xFF00C424, 0xFFFF4D8D, 0xFF26B8FF),
      chartDark = listOf(0xFFFFBD2E, 0xFF47A8FF, 0xFF2AD9B4, 0xFFFF8466, 0xFFB580FF, 0xFF2EE052, 0xFFFF70A3, 0xFF52C8FF)
    )
  )

  fun resolvePalette(seed: ThemeSeedId, couiPaletteId: String = ""): CouiPaletteSpec {
    if (couiPaletteId.isNotBlank()) {
      curatedPalettes.firstOrNull { it.id == couiPaletteId }?.let { return it }
    }
    return when (seed) {
      ThemeSeedId.System -> curatedPalettes.first { it.id == "wallpaper" }
      ThemeSeedId.Blue -> curatedPalettes.first { it.id == "blue" }
      ThemeSeedId.Indigo -> curatedPalettes.first { it.id == "indigo" }
      ThemeSeedId.Green -> curatedPalettes.first { it.id == "green" }
      ThemeSeedId.Purple -> curatedPalettes.first { it.id == "purple" }
      ThemeSeedId.Teal -> curatedPalettes.first { it.id == "trendy" }
      ThemeSeedId.Orange -> curatedPalettes.first { it.id == "orange" }
      ThemeSeedId.Rose -> curatedPalettes.first { it.id == "rose" }
    }
  }

  fun accentForSeed(seed: ThemeSeedId): AccentArgb = resolvePalette(seed).accent

  /**
   * Exact COUI 17 `COUISwitch` thumb stretch curve: peaks at 1.3x at 34.7% of travel.
   */
  fun switchThumbStretch(fraction: Float): Float {
    val peak = 0.34725848f
    val amount = 0.30f
    val clamped = fraction.coerceIn(0f, 1f)
    return if (clamped < peak) {
      1f + (clamped / peak) * amount
    } else {
      1f + amount - ((clamped - peak) / (1f - peak)) * amount
    }
  }
}

internal object CouiSuperellipseMath {
  const val SEGMENTS_PER_HALF = 6
  const val SEGMENTS = SEGMENTS_PER_HALF * 2

  fun clampWeight(weight: Float): Float =
    if (weight.isNaN()) CouiSpecs.NormalSquircleWeight else weight.coerceIn(2.0f, 8.0f)

  fun effectiveRadius(radius: Float, width: Float, height: Float): Float {
    val halfMin = minOf(width, height) * 0.5f
    return if (radius.isNaN()) 0f else radius.coerceIn(0f, maxOf(halfMin, 0f))
  }

  fun unitQuarter(weight: Float): FloatArray {
    val n = clampWeight(weight).toDouble()
    val out = FloatArray(SEGMENTS * 6)
    val mid = 2.0.pow(-1.0 / n)
    val step = mid / SEGMENTS_PER_HALF
    var index = 0
    for (i in 0 until SEGMENTS_PER_HALF) {
      val a0 = step * i
      val a1 = step * (i + 1)
      val b0 = lpComplement(a0, n)
      val b1 = lpComplement(a1, n)
      val d0 = lpComplementSlope(a0, n)
      val d1 = lpComplementSlope(a1, n)
      val h = step / 3.0
      out[index++] = (a0 + h).toFloat()
      out[index++] = (b0 + h * d0).toFloat()
      out[index++] = (a1 - h).toFloat()
      out[index++] = (b1 - h * d1).toFloat()
      out[index++] = a1.toFloat()
      out[index++] = b1.toFloat()
    }
    for (i in 0 until SEGMENTS_PER_HALF) {
      val b0 = step * (SEGMENTS_PER_HALF - i)
      val b1 = step * (SEGMENTS_PER_HALF - i - 1)
      val a0 = lpComplement(b0, n)
      val a1 = lpComplement(b1, n)
      val d0 = lpComplementSlope(b0, n)
      val d1 = lpComplementSlope(b1, n)
      val h = -step / 3.0
      out[index++] = (a0 + h * d0).toFloat()
      out[index++] = (b0 + h).toFloat()
      out[index++] = (a1 - h * d1).toFloat()
      out[index++] = (b1 - h).toFloat()
      out[index++] = a1.toFloat()
      out[index++] = b1.toFloat()
    }
    out[out.size - 2] = 1f
    out[out.size - 1] = 0f
    return out
  }

  private fun lpComplement(x: Double, n: Double): Double =
    (1.0 - x.coerceAtLeast(0.0).pow(n)).coerceAtLeast(0.0).pow(1.0 / n)

  private fun lpComplementSlope(x: Double, n: Double): Double {
    if (x <= 0.0) return 0.0
    val rest = (1.0 - x.pow(n)).coerceAtLeast(1e-12)
    return -x.pow(n - 1.0) * rest.pow(1.0 / n - 1.0)
  }
}
