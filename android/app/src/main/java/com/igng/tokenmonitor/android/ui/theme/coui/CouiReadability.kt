package com.igng.tokenmonitor.android.ui.theme.coui

import kotlin.math.pow

/** Opaque sRGB for both the Compose theme and the widget colour provider. */
internal object CouiReadability {
  private fun luminance(argb: Int): Double {
    fun channel(shift: Int): Double {
      val value = (argb ushr shift and 255) / 255.0
      return if (value <= .04045) value / 12.92 else ((value + .055) / 1.055).pow(2.4)
    }
    return .2126 * channel(16) + .7152 * channel(8) + .0722 * channel(0)
  }

  fun contrast(first: Int, second: Int): Double {
    val a = luminance(first) + .05
    val b = luminance(second) + .05
    return maxOf(a, b) / minOf(a, b)
  }

  fun onFill(fill: Int): Int =
    if (contrast(fill, 0xff000000.toInt()) >= contrast(fill, -1)) 0xff000000.toInt() else -1

  /** Only move as far towards white or black as needed on the least favourable reading surface. */
  fun textAccent(candidate: Int, container: Int, dark: Boolean): Int {
    val neutral = if (dark) 0xff393939.toInt() else 0xffdadada.toInt()
    val useContainer = if (dark) luminance(container) > luminance(neutral)
      else luminance(container) < luminance(neutral)
    val background = if (useContainer) container else neutral
    val target = if (dark) 255 else 0
    fun mix(weight: Int): Int {
      fun channel(shift: Int) = ((candidate ushr shift and 255) * (255 - weight) + target * weight + 127) / 255
      return 0xff000000.toInt() or (channel(16) shl 16) or (channel(8) shl 8) or channel(0)
    }
    var low = 0
    var high = 255
    while (low < high) {
      val mid = (low + high) / 2
      if (contrast(mix(mid), background) >= 4.5) high = mid else low = mid + 1
    }
    return mix(low)
  }
}
