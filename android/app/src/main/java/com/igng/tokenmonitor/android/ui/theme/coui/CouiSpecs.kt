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

  fun accentForSeed(seed: ThemeSeedId): AccentArgb = when (seed) {
    // Official Theme.COUI.Blue (#0080FF / #1A8CFF, text #0080FF / #5C9DFF)
    ThemeSeedId.System, ThemeSeedId.Blue -> AccentArgb(0xFF0080FF, 0xFF0080FF, 0xFF1A8CFF, 0xFF5C9DFF)
    // Official COUI Violet (#5A47FF / #7161FF)
    ThemeSeedId.Indigo -> AccentArgb(0xFF5A47FF, 0xFF5A47FF, 0xFF7161FF, 0xFF9387FF)
    // Official Theme.COUI.Green (#00BD13 / #24B232, readable text #008A0E / #47C955)
    ThemeSeedId.Green -> AccentArgb(0xFF00BD13, 0xFF008A0E, 0xFF24B232, 0xFF47C955)
    // Official COUI Purple (#A723FF / #AC33FF)
    ThemeSeedId.Purple -> AccentArgb(0xFFA723FF, 0xFF8E18E0, 0xFFAC33FF, 0xFFC56FFF)
    // Official COUI Cyan/Mint (#009B8A / #1AB883)
    ThemeSeedId.Teal -> AccentArgb(0xFF009B8A, 0xFF008274, 0xFF1AB883, 0xFF3CD4A0)
    // Official Theme.COUI.Orange (#FF7700 / #F08222)
    ThemeSeedId.Orange -> AccentArgb(0xFFFF7700, 0xFFCC5E00, 0xFFF08222, 0xFFFF9B42)
    // Official COUIOverlay.Theme.Red.Third / Rose (#E5006E / #EB3B7A)
    ThemeSeedId.Rose -> AccentArgb(0xFFE5006E, 0xFFC8005F, 0xFFEB3B7A, 0xFFFF669C)
  }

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
