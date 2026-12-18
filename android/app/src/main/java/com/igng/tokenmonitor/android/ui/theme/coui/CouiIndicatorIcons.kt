package com.igng.tokenmonitor.android.ui.theme.coui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Authentic OPPO ColorOS 17 borderless dual-tone translucent colorful indicator icons
 * (matching the Settings row leading icons: layered solid jewel gradient body +
 * soft translucent glass secondary layer + crisp white highlight cutout, zero gray box).
 */
internal enum class CouiIndicatorGlyph {
  WalletCard,
  SubscriptionCalendar,
  PricingCoins,
  WidgetsGrid,
  SettingsGear,
  PersonalizeCards,
  DisplaySun,
  ColorPalette,
  CurrencyDisplay,
  QuotaGauge,
  HapticsWave,
  MotionSpark,
  HubInterconnect,
  SecurityLock,
  SystemUpdate,
  ChannelBranch,
  AboutShield,
  TodayHome,
  TrendBars,
  RefreshOrbit
}

private data class DualHue(
  val start: Color,
  val end: Color,
  val soft: Color
)

private fun blueHue(dark: Boolean) = if (dark) {
  DualHue(Color(0xFF2692FF), Color(0xFF54BAFF), Color(0xFF7CC8FF))
} else {
  DualHue(Color(0xFF0076FF), Color(0xFF2EA5FF), Color(0xFF69BCFF))
}

private fun emeraldHue(dark: Boolean) = if (dark) {
  DualHue(Color(0xFF22CF46), Color(0xFF54EA74), Color(0xFF7AF094))
} else {
  DualHue(Color(0xFF08BA2C), Color(0xFF34DB58), Color(0xFF6EE688))
}

private fun leafHue(dark: Boolean) = if (dark) {
  DualHue(Color(0xFF2AD84D), Color(0xFF5CEB78), Color(0xFF82F098))
} else {
  DualHue(Color(0xFF0BC22E), Color(0xFF3BE05A), Color(0xFF72E88A))
}

private fun orangeHue(dark: Boolean) = if (dark) {
  DualHue(Color(0xFFFF7F2A), Color(0xFFFFA657), Color(0xFFFFBC82))
} else {
  DualHue(Color(0xFFFF660F), Color(0xFFFF9136), Color(0xFFFFAE6B))
}

private fun goldHue(dark: Boolean) = if (dark) {
  DualHue(Color(0xFFFFB520), Color(0xFFFFD84D), Color(0xFFFFE480))
} else {
  DualHue(Color(0xFFFFA400), Color(0xFFFFCC24), Color(0xFFFFDC66))
}

private fun cyanHue(dark: Boolean) = if (dark) {
  DualHue(Color(0xFF24B2FF), Color(0xFF5CD4FF), Color(0xFF8CE0FF))
} else {
  DualHue(Color(0xFF009EFF), Color(0xFF32C5FF), Color(0xFF7CD9FF))
}

private fun violetHue(dark: Boolean) = if (dark) {
  DualHue(Color(0xFF866BFF), Color(0xFFB29BFF), Color(0xFFCCBCFF))
} else {
  DualHue(Color(0xFF6C4DFF), Color(0xFF9A7DFF), Color(0xFFBDA8FF))
}

private fun DualHue.grad(w: Float, h: Float): Brush =
  Brush.linearGradient(listOf(start, end), start = Offset(0f, 0f), end = Offset(w, h))

@Composable
internal fun CouiIndicatorIcon(
  glyph: CouiIndicatorGlyph,
  modifier: Modifier = Modifier,
  size: Dp = 26.dp,
  dark: Boolean = LocalCouiColors.current?.isDark == true
) {
  Canvas(modifier = modifier.size(size)) {
    val u = this.size.minDimension / 24f
    val w = this.size.width
    val h = this.size.height
    when (glyph) {
      CouiIndicatorGlyph.WalletCard -> drawWalletCard(u, w, h, blueHue(dark))
      CouiIndicatorGlyph.SubscriptionCalendar -> drawSubscriptionCalendar(u, w, h, emeraldHue(dark))
      CouiIndicatorGlyph.PricingCoins -> drawPricingCoins(u, w, h, goldHue(dark))
      CouiIndicatorGlyph.WidgetsGrid -> drawWidgetsGrid(u, w, h, cyanHue(dark))
      CouiIndicatorGlyph.SettingsGear -> drawSettingsGear(u, w, h, violetHue(dark))
      CouiIndicatorGlyph.PersonalizeCards -> drawPersonalizeCards(u, w, h, orangeHue(dark))
      CouiIndicatorGlyph.DisplaySun -> drawDisplaySun(u, w, h, goldHue(dark))
      CouiIndicatorGlyph.ColorPalette -> drawColorPalette(u, dark)
      CouiIndicatorGlyph.CurrencyDisplay -> drawCurrencyDisplay(u, w, h, emeraldHue(dark))
      CouiIndicatorGlyph.QuotaGauge -> drawQuotaGauge(u, w, h, blueHue(dark))
      CouiIndicatorGlyph.HapticsWave -> drawHapticsWave(u, w, h, leafHue(dark))
      CouiIndicatorGlyph.MotionSpark -> drawMotionSpark(u, w, h, violetHue(dark))
      CouiIndicatorGlyph.HubInterconnect -> drawHubInterconnect(u, w, h, blueHue(dark))
      CouiIndicatorGlyph.SecurityLock -> drawSecurityLock(u, w, h, blueHue(dark))
      CouiIndicatorGlyph.SystemUpdate -> drawSystemUpdate(u, w, h, emeraldHue(dark))
      CouiIndicatorGlyph.ChannelBranch -> drawChannelBranch(u, w, h, cyanHue(dark))
      CouiIndicatorGlyph.AboutShield -> drawAboutShield(u, w, h, blueHue(dark))
      CouiIndicatorGlyph.TodayHome -> drawTodayHome(u, w, h, orangeHue(dark))
      CouiIndicatorGlyph.TrendBars -> drawTrendBars(u, w, h, emeraldHue(dark))
      CouiIndicatorGlyph.RefreshOrbit -> drawRefreshOrbit(u, w, h, cyanHue(dark))
    }
  }
}

private fun DrawScope.drawWalletCard(u: Float, w: Float, h: Float, hue: DualHue) {
  // Back translucent card peeking from top-right
  drawRoundRect(
    color = hue.soft.copy(alpha = 0.56f),
    topLeft = Offset(4.5f * u, 3.2f * u),
    size = Size(16.5f * u, 11.2f * u),
    cornerRadius = CornerRadius(3.2f * u, 3.2f * u)
  )
  // Front vivid cobalt wallet body
  drawRoundRect(
    brush = hue.grad(w, h),
    topLeft = Offset(2.2f * u, 6.4f * u),
    size = Size(19.6f * u, 14.2f * u),
    cornerRadius = CornerRadius(3.8f * u, 3.8f * u)
  )
  // Right frosted clasp pill + white dot
  drawRoundRect(
    color = Color.White.copy(alpha = 0.28f),
    topLeft = Offset(14.0f * u, 11.2f * u),
    size = Size(7.8f * u, 4.8f * u),
    cornerRadius = CornerRadius(2.4f * u, 2.4f * u)
  )
  drawCircle(
    color = Color.White.copy(alpha = 0.95f),
    radius = 1.45f * u,
    center = Offset(16.6f * u, 13.6f * u)
  )
}

private fun DrawScope.drawSubscriptionCalendar(u: Float, w: Float, h: Float, hue: DualHue) {
  // Translucent binding pins + soft top strip
  drawRoundRect(
    color = hue.soft.copy(alpha = 0.65f),
    topLeft = Offset(6.8f * u, 2.2f * u),
    size = Size(2.4f * u, 4.4f * u),
    cornerRadius = CornerRadius(1.2f * u, 1.2f * u)
  )
  drawRoundRect(
    color = hue.soft.copy(alpha = 0.65f),
    topLeft = Offset(14.8f * u, 2.2f * u),
    size = Size(2.4f * u, 4.4f * u),
    cornerRadius = CornerRadius(1.2f * u, 1.2f * u)
  )
  // Back translucent calendar top cap
  drawRoundRect(
    color = hue.soft.copy(alpha = 0.52f),
    topLeft = Offset(2.6f * u, 4.4f * u),
    size = Size(18.8f * u, 7.6f * u),
    cornerRadius = CornerRadius(3.8f * u, 3.8f * u)
  )
  // Front vivid emerald body
  drawRoundRect(
    brush = hue.grad(w, h),
    topLeft = Offset(2.6f * u, 8.2f * u),
    size = Size(18.8f * u, 13.0f * u),
    cornerRadius = CornerRadius(3.8f * u, 3.8f * u)
  )
  // Crisp white checkmark
  val check = Path().apply {
    moveTo(8.4f * u, 14.8f * u)
    lineTo(11.0f * u, 17.3f * u)
    lineTo(15.8f * u, 12.2f * u)
  }
  drawPath(
    path = check,
    color = Color.White.copy(alpha = 0.95f),
    style = Stroke(width = 2.1f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
  )
}

private fun DrawScope.drawPricingCoins(u: Float, w: Float, h: Float, hue: DualHue) {
  // Back translucent coin upper-right
  drawCircle(
    color = hue.soft.copy(alpha = 0.58f),
    radius = 7.2f * u,
    center = Offset(14.8f * u, 9.4f * u)
  )
  // Front vivid amber-gold coin lower-left
  drawCircle(
    brush = hue.grad(w, h),
    radius = 7.6f * u,
    center = Offset(9.8f * u, 13.8f * u)
  )
  // Crisp white inner coin diamond emblem
  val diamond = Path().apply {
    moveTo(9.8f * u, 9.8f * u)
    lineTo(13.2f * u, 13.8f * u)
    lineTo(9.8f * u, 17.8f * u)
    lineTo(6.4f * u, 13.8f * u)
    close()
  }
  drawPath(path = diamond, color = Color.White.copy(alpha = 0.92f))
}

private fun DrawScope.drawWidgetsGrid(u: Float, w: Float, h: Float, hue: DualHue) {
  // ColorOS 17 `应用` signature 2×2 rounded squircle grid: 3 vivid tiles + 1 translucent top-right tile.
  val tile = 8.4f * u
  val r = CornerRadius(2.7f * u, 2.7f * u)
  val brush = hue.grad(w, h)
  drawRoundRect(brush = brush, topLeft = Offset(2.6f * u, 2.6f * u), size = Size(tile, tile), cornerRadius = r)
  drawRoundRect(
    color = hue.soft.copy(alpha = 0.56f),
    topLeft = Offset(13.0f * u, 2.6f * u),
    size = Size(tile, tile),
    cornerRadius = r
  )
  drawRoundRect(brush = brush, topLeft = Offset(2.6f * u, 13.0f * u), size = Size(tile, tile), cornerRadius = r)
  drawRoundRect(brush = brush, topLeft = Offset(13.0f * u, 13.0f * u), size = Size(tile, tile), cornerRadius = r)
}

private fun DrawScope.drawSettingsGear(u: Float, w: Float, h: Float, hue: DualHue) {
  val cx = 12f * u
  val cy = 12f * u
  // Translucent soft scalloped outer petals (6 rounded lobes)
  for (i in 0 until 6) {
    rotate(degrees = i * 60f, pivot = Offset(cx, cy)) {
      drawRoundRect(
        color = hue.soft.copy(alpha = 0.58f),
        topLeft = Offset(cx - 2.6f * u, 1.8f * u),
        size = Size(5.2f * u, 6.2f * u),
        cornerRadius = CornerRadius(2.4f * u, 2.4f * u)
      )
    }
  }
  // Vivid violet center wheel
  drawCircle(brush = hue.grad(w, h), radius = 7.6f * u, center = Offset(cx, cy))
  // Crisp white axle + soft inner dot
  drawCircle(color = Color.White.copy(alpha = 0.94f), radius = 3.1f * u, center = Offset(cx, cy))
  drawCircle(color = hue.start.copy(alpha = 0.35f), radius = 1.2f * u, center = Offset(cx, cy))
}

private fun DrawScope.drawPersonalizeCards(u: Float, w: Float, h: Float, hue: DualHue) {
  // Exact recreation of ColorOS 17 `桌面、锁屏与个性化`:
  // two translucent apricot flanking cards + tall vivid orange center screen card.
  val wingColor = hue.soft.copy(alpha = 0.58f)
  drawRoundRect(
    color = wingColor,
    topLeft = Offset(1.8f * u, 5.2f * u),
    size = Size(5.6f * u, 13.6f * u),
    cornerRadius = CornerRadius(2.0f * u, 2.0f * u)
  )
  drawRoundRect(
    color = wingColor,
    topLeft = Offset(16.6f * u, 5.2f * u),
    size = Size(5.6f * u, 13.6f * u),
    cornerRadius = CornerRadius(2.0f * u, 2.0f * u)
  )
  drawRoundRect(
    brush = hue.grad(w, h),
    topLeft = Offset(6.2f * u, 2.5f * u),
    size = Size(11.6f * u, 19.0f * u),
    cornerRadius = CornerRadius(2.9f * u, 2.9f * u)
  )
}

private fun DrawScope.drawDisplaySun(u: Float, w: Float, h: Float, hue: DualHue) {
  // Exact recreation of ColorOS 17 `显示与亮度`: sunny amber-gold core + 8 soft golden rays.
  val cx = 12f * u
  val cy = 12f * u
  for (i in 0 until 8) {
    rotate(degrees = i * 45f, pivot = Offset(cx, cy)) {
      drawRoundRect(
        color = hue.soft.copy(alpha = 0.72f),
        topLeft = Offset(cx - 1.15f * u, 1.6f * u),
        size = Size(2.3f * u, 3.6f * u),
        cornerRadius = CornerRadius(1.15f * u, 1.15f * u)
      )
    }
  }
  drawCircle(brush = hue.grad(w, h), radius = 5.4f * u, center = Offset(cx, cy))
}

private fun DrawScope.drawColorPalette(u: Float, dark: Boolean) {
  // Overlapping multi-hue ColorOS color droplets (Cobalt Blue + Coral Rose + Sunny Gold)
  val blue = if (dark) Color(0xFF339BFF) else Color(0xFF0080FF)
  val rose = if (dark) Color(0xFFFF6698) else Color(0xFFFF427A)
  val gold = if (dark) Color(0xFFFFC933) else Color(0xFFFFB400)
  val r = 6.2f * u
  drawCircle(color = gold.copy(alpha = 0.82f), radius = r, center = Offset(15.2f * u, 14.8f * u))
  drawCircle(color = rose.copy(alpha = 0.84f), radius = r, center = Offset(8.8f * u, 14.8f * u))
  drawCircle(color = blue.copy(alpha = 0.88f), radius = r, center = Offset(12.0f * u, 8.6f * u))
  drawCircle(color = Color.White.copy(alpha = 0.72f), radius = 2.0f * u, center = Offset(12.0f * u, 12.6f * u))
}

private fun DrawScope.drawCurrencyDisplay(u: Float, w: Float, h: Float, hue: DualHue) {
  // Back translucent ticket shifted upper-right
  drawRoundRect(
    color = hue.soft.copy(alpha = 0.54f),
    topLeft = Offset(5.2f * u, 3.4f * u),
    size = Size(16.4f * u, 12.2f * u),
    cornerRadius = CornerRadius(3.2f * u, 3.2f * u)
  )
  // Front vivid emerald card
  drawRoundRect(
    brush = hue.grad(w, h),
    topLeft = Offset(2.2f * u, 7.2f * u),
    size = Size(17.6f * u, 13.0f * u),
    cornerRadius = CornerRadius(3.4f * u, 3.4f * u)
  )
  // White coin circle + accent strip
  drawCircle(color = Color.White.copy(alpha = 0.94f), radius = 3.1f * u, center = Offset(11.0f * u, 13.7f * u))
  drawCircle(color = hue.start, radius = 1.25f * u, center = Offset(11.0f * u, 13.7f * u))
}

private fun DrawScope.drawQuotaGauge(u: Float, w: Float, h: Float, hue: DualHue) {
  val stroke = 3.0f * u
  val arcTopLeft = Offset(3.2f * u, 4.8f * u)
  val arcSize = Size(17.6f * u, 17.6f * u)
  // Soft translucent gauge background track
  drawArc(
    color = hue.soft.copy(alpha = 0.50f),
    startAngle = 150f,
    sweepAngle = 240f,
    useCenter = false,
    topLeft = arcTopLeft,
    size = arcSize,
    style = Stroke(width = stroke, cap = StrokeCap.Round)
  )
  // Vivid filled arc
  drawArc(
    brush = hue.grad(w, h),
    startAngle = 150f,
    sweepAngle = 165f,
    useCenter = false,
    topLeft = arcTopLeft,
    size = arcSize,
    style = Stroke(width = stroke, cap = StrokeCap.Round)
  )
  // Center hub & needle
  val center = Offset(12f * u, 13.6f * u)
  drawLine(
    brush = hue.grad(w, h),
    start = center,
    end = Offset(15.6f * u, 9.8f * u),
    strokeWidth = 2.2f * u,
    cap = StrokeCap.Round
  )
  drawCircle(color = hue.start, radius = 2.3f * u, center = center)
}

private fun DrawScope.drawHapticsWave(u: Float, w: Float, h: Float, hue: DualHue) {
  // Exact recreation of ColorOS 17 `声音与振动`: solid vivid leaf-green speaker + translucent waves.
  val speaker = Path().apply {
    moveTo(3.2f * u, 9.4f * u)
    lineTo(7.4f * u, 9.4f * u)
    lineTo(12.2f * u, 5.0f * u)
    quadraticTo(13.5f * u, 3.9f * u, 13.5f * u, 5.6f * u)
    lineTo(13.5f * u, 18.4f * u)
    quadraticTo(13.5f * u, 20.1f * u, 12.2f * u, 19.0f * u)
    lineTo(7.4f * u, 14.6f * u)
    lineTo(3.2f * u, 14.6f * u)
    quadraticTo(2.0f * u, 14.6f * u, 2.0f * u, 13.3f * u)
    lineTo(2.0f * u, 10.7f * u)
    quadraticTo(2.0f * u, 9.4f * u, 3.2f * u, 9.4f * u)
    close()
  }
  drawPath(path = speaker, brush = hue.grad(w, h))
  // Inner wave
  drawArc(
    color = hue.soft.copy(alpha = 0.68f),
    startAngle = -48f,
    sweepAngle = 96f,
    useCenter = false,
    topLeft = Offset(11.0f * u, 7.6f * u),
    size = Size(6.6f * u, 8.8f * u),
    style = Stroke(width = 2.1f * u, cap = StrokeCap.Round)
  )
  // Outer wave
  drawArc(
    color = hue.soft.copy(alpha = 0.44f),
    startAngle = -52f,
    sweepAngle = 104f,
    useCenter = false,
    topLeft = Offset(12.2f * u, 4.8f * u),
    size = Size(9.8f * u, 14.4f * u),
    style = Stroke(width = 2.1f * u, cap = StrokeCap.Round)
  )
}

private fun DrawScope.drawMotionSpark(u: Float, w: Float, h: Float, hue: DualHue) {
  // Trailing translucent motion echo circles + vivid luminous 4-point star/orb
  drawCircle(color = hue.soft.copy(alpha = 0.34f), radius = 4.2f * u, center = Offset(6.2f * u, 15.8f * u))
  drawCircle(color = hue.soft.copy(alpha = 0.56f), radius = 5.4f * u, center = Offset(9.8f * u, 13.2f * u))
  // Vivid 4-point star
  val cx = 14.4f * u
  val cy = 9.6f * u
  val rOut = 7.4f * u
  val rIn = 2.6f * u
  val star = Path().apply {
    moveTo(cx, cy - rOut)
    quadraticTo(cx + rIn * 0.4f, cy - rIn * 0.4f, cx + rOut, cy)
    quadraticTo(cx + rIn * 0.4f, cy + rIn * 0.4f, cx, cy + rOut)
    quadraticTo(cx - rIn * 0.4f, cy + rIn * 0.4f, cx - rOut, cy)
    quadraticTo(cx - rIn * 0.4f, cy - rIn * 0.4f, cx, cy - rOut)
    close()
  }
  drawPath(path = star, brush = hue.grad(w, h))
  drawCircle(color = Color.White.copy(alpha = 0.90f), radius = 1.5f * u, center = Offset(cx, cy))
}

private fun DrawScope.drawHubInterconnect(u: Float, w: Float, h: Float, hue: DualHue) {
  // Exact recreation of ColorOS 17 `设备互联`: translucent orbital rings + vivid blue core & nodes.
  val cx = 12f * u
  val cy = 12f * u
  drawCircle(
    color = hue.soft.copy(alpha = 0.48f),
    radius = 9.2f * u,
    center = Offset(cx, cy),
    style = Stroke(width = 1.7f * u)
  )
  drawCircle(
    color = hue.soft.copy(alpha = 0.68f),
    radius = 5.5f * u,
    center = Offset(cx, cy),
    style = Stroke(width = 1.5f * u)
  )
  drawCircle(brush = hue.grad(w, h), radius = 2.8f * u, center = Offset(cx, cy))
  // 3 orbiting vivid cobalt satellite dots
  listOf(-42.0, 95.0, 212.0).forEach { deg ->
    val rad = deg * PI / 180.0
    val r = if (deg == 95.0) 5.5f * u else 9.2f * u
    val pt = Offset(cx + (r * cos(rad)).toFloat(), cy + (r * sin(rad)).toFloat())
    drawCircle(color = hue.start, radius = 1.8f * u, center = pt)
  }
}

private fun DrawScope.drawSecurityLock(u: Float, w: Float, h: Float, hue: DualHue) {
  // Exact recreation of ColorOS 17 `指纹、面部与密码`: translucent sky-blue shackle + vivid blue body.
  drawArc(
    color = hue.soft.copy(alpha = 0.65f),
    startAngle = 180f,
    sweepAngle = 180f,
    useCenter = false,
    topLeft = Offset(7.2f * u, 2.8f * u),
    size = Size(9.6f * u, 10.0f * u),
    style = Stroke(width = 2.6f * u, cap = StrokeCap.Round)
  )
  drawLine(
    color = hue.soft.copy(alpha = 0.65f),
    start = Offset(7.2f * u, 7.8f * u),
    end = Offset(7.2f * u, 10.6f * u),
    strokeWidth = 2.6f * u
  )
  drawLine(
    color = hue.soft.copy(alpha = 0.65f),
    start = Offset(16.8f * u, 7.8f * u),
    end = Offset(16.8f * u, 10.6f * u),
    strokeWidth = 2.6f * u
  )
  // Vivid cobalt lock body
  drawRoundRect(
    brush = hue.grad(w, h),
    topLeft = Offset(3.8f * u, 9.6f * u),
    size = Size(16.4f * u, 11.8f * u),
    cornerRadius = CornerRadius(3.6f * u, 3.6f * u)
  )
  // Crisp white keyhole dot
  drawCircle(color = Color.White.copy(alpha = 0.94f), radius = 1.6f * u, center = Offset(12f * u, 14.8f * u))
  drawLine(
    color = Color.White.copy(alpha = 0.94f),
    start = Offset(12f * u, 15.6f * u),
    end = Offset(12f * u, 18.0f * u),
    strokeWidth = 1.7f * u,
    cap = StrokeCap.Round
  )
}

private fun DrawScope.drawSystemUpdate(u: Float, w: Float, h: Float, hue: DualHue) {
  // Translucent emerald glowing halo disc + vivid upward arrow badge
  drawCircle(color = hue.soft.copy(alpha = 0.48f), radius = 9.6f * u, center = Offset(12f * u, 12f * u))
  drawCircle(brush = hue.grad(w, h), radius = 6.8f * u, center = Offset(12f * u, 12f * u))
  val arrow = Path().apply {
    moveTo(8.8f * u, 12.2f * u)
    lineTo(12.0f * u, 8.8f * u)
    lineTo(15.2f * u, 12.2f * u)
  }
  drawPath(
    path = arrow,
    color = Color.White.copy(alpha = 0.96f),
    style = Stroke(width = 2.1f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
  )
  drawLine(
    color = Color.White.copy(alpha = 0.96f),
    start = Offset(12.0f * u, 9.4f * u),
    end = Offset(12.0f * u, 15.6f * u),
    strokeWidth = 2.1f * u,
    cap = StrokeCap.Round
  )
}

private fun DrawScope.drawChannelBranch(u: Float, w: Float, h: Float, hue: DualHue) {
  // Dual-tone ColorOS `移动网络` style layered opposing arrows in Sky Cyan
  val leftArrow = Path().apply {
    moveTo(8.0f * u, 4.2f * u)
    lineTo(8.0f * u, 19.6f * u)
    moveTo(4.4f * u, 8.0f * u)
    lineTo(8.0f * u, 4.2f * u)
    lineTo(11.4f * u, 8.0f * u)
  }
  drawPath(
    path = leftArrow,
    brush = hue.grad(w, h),
    style = Stroke(width = 2.6f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
  )
  val rightArrow = Path().apply {
    moveTo(16.0f * u, 19.8f * u)
    lineTo(16.0f * u, 4.4f * u)
    moveTo(12.6f * u, 16.0f * u)
    lineTo(16.0f * u, 19.8f * u)
    lineTo(19.6f * u, 16.0f * u)
  }
  drawPath(
    path = rightArrow,
    color = hue.soft.copy(alpha = 0.68f),
    style = Stroke(width = 2.6f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
  )
}

private fun DrawScope.drawAboutShield(u: Float, w: Float, h: Float, hue: DualHue) {
  // Exact recreation of ColorOS 17 `隐私与安全` shield badge with soft halo & white `i`
  val outer = Path().apply {
    moveTo(12f * u, 2.0f * u)
    lineTo(20.6f * u, 5.4f * u)
    lineTo(20.6f * u, 12.2f * u)
    quadraticTo(20.6f * u, 18.8f * u, 12f * u, 22.0f * u)
    quadraticTo(3.4f * u, 18.8f * u, 3.4f * u, 12.2f * u)
    lineTo(3.4f * u, 5.4f * u)
    close()
  }
  drawPath(path = outer, color = hue.soft.copy(alpha = 0.45f))
  val inner = Path().apply {
    moveTo(12f * u, 3.8f * u)
    lineTo(19.0f * u, 6.6f * u)
    lineTo(19.0f * u, 12.2f * u)
    quadraticTo(19.0f * u, 17.5f * u, 12f * u, 20.2f * u)
    quadraticTo(5.0f * u, 17.5f * u, 5.0f * u, 12.2f * u)
    lineTo(5.0f * u, 6.6f * u)
    close()
  }
  drawPath(path = inner, brush = hue.grad(w, h))
  drawCircle(color = Color.White.copy(alpha = 0.96f), radius = 1.3f * u, center = Offset(12f * u, 8.6f * u))
  drawLine(
    color = Color.White.copy(alpha = 0.96f),
    start = Offset(12f * u, 11.4f * u),
    end = Offset(12f * u, 16.2f * u),
    strokeWidth = 2.2f * u,
    cap = StrokeCap.Round
  )
}

private fun DrawScope.drawTodayHome(u: Float, w: Float, h: Float, hue: DualHue) {
  // Translucent warm apricot roof chevron + solid vivid orange home body
  val roof = Path().apply {
    moveTo(2.8f * u, 11.4f * u)
    lineTo(12f * u, 3.0f * u)
    lineTo(21.2f * u, 11.4f * u)
  }
  drawPath(
    path = roof,
    color = hue.soft.copy(alpha = 0.68f),
    style = Stroke(width = 3.0f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
  )
  drawRoundRect(
    brush = hue.grad(w, h),
    topLeft = Offset(4.8f * u, 9.6f * u),
    size = Size(14.4f * u, 11.4f * u),
    cornerRadius = CornerRadius(3.4f * u, 3.4f * u)
  )
  drawRoundRect(
    color = Color.White.copy(alpha = 0.94f),
    topLeft = Offset(9.8f * u, 14.0f * u),
    size = Size(4.4f * u, 7.0f * u),
    cornerRadius = CornerRadius(2.2f * u, 2.2f * u)
  )
}

private fun DrawScope.drawTrendBars(u: Float, w: Float, h: Float, hue: DualHue) {
  // 3 ascending ColorOS pill bars: translucent left/mid + vivid right peak bar
  val barW = 4.6f * u
  val r = CornerRadius(2.3f * u, 2.3f * u)
  drawRoundRect(
    color = hue.soft.copy(alpha = 0.50f),
    topLeft = Offset(3.0f * u, 12.6f * u),
    size = Size(barW, 8.6f * u),
    cornerRadius = r
  )
  drawRoundRect(
    color = hue.soft.copy(alpha = 0.74f),
    topLeft = Offset(9.7f * u, 8.2f * u),
    size = Size(barW, 13.0f * u),
    cornerRadius = r
  )
  drawRoundRect(
    brush = hue.grad(w, h),
    topLeft = Offset(16.4f * u, 3.6f * u),
    size = Size(barW, 17.6f * u),
    cornerRadius = r
  )
}

private fun DrawScope.drawRefreshOrbit(u: Float, w: Float, h: Float, hue: DualHue) {
  val stroke = 2.6f * u
  val rect = Rect(3.6f * u, 3.6f * u, 20.4f * u, 20.4f * u)
  drawCircle(
    color = hue.soft.copy(alpha = 0.42f),
    radius = 8.4f * u,
    center = Offset(12f * u, 12f * u),
    style = Stroke(width = stroke)
  )
  drawArc(
    brush = hue.grad(w, h),
    startAngle = -75f,
    sweepAngle = 250f,
    useCenter = false,
    topLeft = rect.topLeft,
    size = rect.size,
    style = Stroke(width = stroke, cap = StrokeCap.Round)
  )
  // Crisp rounded arrowhead at top-right
  val tip = Path().apply {
    moveTo(14.8f * u, 2.2f * u)
    lineTo(18.6f * u, 5.2f * u)
    lineTo(14.2f * u, 7.4f * u)
  }
  drawPath(
    path = tip,
    color = hue.start,
    style = Stroke(width = 2.3f * u, cap = StrokeCap.Round, join = StrokeJoin.Round)
  )
}
