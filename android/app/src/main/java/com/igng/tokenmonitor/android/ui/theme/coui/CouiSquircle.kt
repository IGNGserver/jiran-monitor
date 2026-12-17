package com.igng.tokenmonitor.android.ui.theme.coui

import androidx.compose.runtime.Immutable
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp

/**
 * Official OPPO ColorOS 17 (COUI 17) smooth corner tokens (`coui_round_corner_*_16_1`).
 *
 * ColorOS 17 renders smooth rounded rectangles via Oplus superellipse quarters
 * `|x|^n + |y|^n = r^n` where `n` is the smoothing weight:
 * - [Normal]: card lists, grouped preference cards, input cards (`weight = 2.5f`, card radius `24.dp`)
 * - [Large]: cards, buttons, alert dialogs, bottom sheets (`weight = 3.0f`, dialog radius `28.dp`)
 * - [Full]: soft capsules (switches, segmented buttons, floating navigation bar, pill buttons)
 */
object CouiCorner {
  const val CircularWeight = 2.0f
  const val DefaultG2Weight = 2.45f

  val Full = 72.dp

  object Normal {
    const val Weight = 2.5f
    val XS = 5.dp
    val S = 10.dp
    val M = 15.dp
    val L = 19.dp
    /** ColorOS 17 standard card & card-list outer corner radius. */
    val XL = 24.dp
    val XXL = 29.dp
  }

  object Large {
    const val Weight = 3.0f
    val S = 11.dp
    val M = 17.dp
    val L = 23.dp
    /** ColorOS 17 alert dialog & hero container radius. */
    val XL = 28.dp
    val XXL = 34.dp
  }
}

/**
 * ColorOS 17 smooth superellipse shape (`OplusPathSmooth.addSmoothRoundRect`).
 * Supports uniform or per-corner radii so grouped card list rows can round only
 * their outer top/bottom edges while keeping seamless interior hairlines.
 */
@Immutable
class CouiSquircleShape(
  private val topStart: Dp,
  private val topEnd: Dp,
  private val bottomEnd: Dp,
  private val bottomStart: Dp,
  private val weight: Float = CouiCorner.Normal.Weight
) : Shape {
  constructor(
    cornerRadius: Dp,
    weight: Float = CouiCorner.Normal.Weight
  ) : this(cornerRadius, cornerRadius, cornerRadius, cornerRadius, weight)

  override fun createOutline(
    size: Size,
    layoutDirection: LayoutDirection,
    density: Density
  ): Outline {
    val ltr = layoutDirection == LayoutDirection.Ltr
    val tl = with(density) { (if (ltr) topStart else topEnd).toPx() }
    val tr = with(density) { (if (ltr) topEnd else topStart).toPx() }
    val br = with(density) { (if (ltr) bottomEnd else bottomStart).toPx() }
    val bl = with(density) { (if (ltr) bottomStart else bottomEnd).toPx() }
    val path = Path().apply {
      addCouiSquircleRect(
        rect = Rect(0f, 0f, size.width, size.height),
        topLeft = tl,
        topRight = tr,
        bottomRight = br,
        bottomLeft = bl,
        weight = weight
      )
    }
    return Outline.Generic(path)
  }

  override fun equals(other: Any?): Boolean =
    other is CouiSquircleShape &&
      other.topStart == topStart &&
      other.topEnd == topEnd &&
      other.bottomEnd == bottomEnd &&
      other.bottomStart == bottomStart &&
      other.weight == weight

  override fun hashCode(): Int {
    var result = topStart.hashCode()
    result = 31 * result + topEnd.hashCode()
    result = 31 * result + bottomEnd.hashCode()
    result = 31 * result + bottomStart.hashCode()
    result = 31 * result + weight.hashCode()
    return result
  }
}

object CouiShapes {
  val Card = CouiSquircleShape(CouiCorner.Normal.XL, CouiSpecs.CardSquircleWeight)
  val CardTop = CouiSquircleShape(
    topStart = CouiCorner.Normal.XL,
    topEnd = CouiCorner.Normal.XL,
    bottomEnd = 0.dp,
    bottomStart = 0.dp,
    weight = CouiSpecs.CardSquircleWeight
  )
  val CardBottom = CouiSquircleShape(
    topStart = 0.dp,
    topEnd = 0.dp,
    bottomEnd = CouiCorner.Normal.XL,
    bottomStart = CouiCorner.Normal.XL,
    weight = CouiSpecs.CardSquircleWeight
  )
  val CardMiddle = CouiSquircleShape(0.dp, CouiSpecs.CardSquircleWeight)
  val Banner = CouiSquircleShape(20.dp, CouiCorner.Normal.Weight)
  val InnerTile = CouiSquircleShape(16.dp, CouiCorner.Normal.Weight)
  val Input = CouiSquircleShape(CouiCorner.Normal.M, CouiCorner.Normal.Weight)
  val Dialog = CouiSquircleShape(CouiCorner.Large.XL, CouiCorner.Large.Weight)
  val HeroCard = CouiSquircleShape(CouiCorner.Normal.XL, CouiSpecs.CardSquircleWeight)
  val Pill = CouiSquircleShape(CouiCorner.Full, CouiCorner.CircularWeight)
}

internal fun Path.addCouiSquircleRect(
  rect: Rect,
  topLeft: Float,
  topRight: Float,
  bottomRight: Float,
  bottomLeft: Float,
  weight: Float = CouiCorner.Normal.Weight
) {
  val width = rect.width
  val height = rect.height
  if (!(width > 0f) || !(height > 0f)) return
  val left = rect.left
  val top = rect.top
  val right = rect.right
  val bottom = rect.bottom
  val rTL = CouiSuperellipseMath.effectiveRadius(topLeft, width, height)
  val rTR = CouiSuperellipseMath.effectiveRadius(topRight, width, height)
  val rBR = CouiSuperellipseMath.effectiveRadius(bottomRight, width, height)
  val rBL = CouiSuperellipseMath.effectiveRadius(bottomLeft, width, height)
  if (rTL <= 0f && rTR <= 0f && rBR <= 0f && rBL <= 0f) {
    addRect(rect)
    return
  }
  val quarter = CouiSuperellipseMath.unitQuarter(weight)
  moveTo(left + rTL, top)
  lineTo(right - rTR, top)
  if (rTR > 0f) appendCouiCorner(quarter, right - rTR, top + rTR, 0f, -1f, 1f, 0f, rTR)
  lineTo(right, bottom - rBR)
  if (rBR > 0f) appendCouiCorner(quarter, right - rBR, bottom - rBR, 1f, 0f, 0f, 1f, rBR)
  lineTo(left + rBL, bottom)
  if (rBL > 0f) appendCouiCorner(quarter, left + rBL, bottom - rBL, 0f, 1f, -1f, 0f, rBL)
  lineTo(left, top + rTL)
  if (rTL > 0f) appendCouiCorner(quarter, left + rTL, top + rTL, -1f, 0f, 0f, -1f, rTL)
  close()
}

private fun Path.appendCouiCorner(
  quarter: FloatArray,
  cx: Float,
  cy: Float,
  ux: Float,
  uy: Float,
  vx: Float,
  vy: Float,
  r: Float
) {
  fun x(a: Float, b: Float) = cx + r * (a * vx + b * ux)
  fun y(a: Float, b: Float) = cy + r * (a * vy + b * uy)
  var i = 0
  while (i < quarter.size) {
    cubicTo(
      x(quarter[i], quarter[i + 1]),
      y(quarter[i], quarter[i + 1]),
      x(quarter[i + 2], quarter[i + 3]),
      y(quarter[i + 2], quarter[i + 3]),
      x(quarter[i + 4], quarter[i + 5]),
      y(quarter[i + 4], quarter[i + 5])
    )
    i += 6
  }
}
