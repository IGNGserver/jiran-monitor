package com.igng.tokenmonitor.android.ui.more

/** An empty editor or a non-finite number cannot be submitted as a price. */
internal fun String.nonNegativeAmount(): Double? =
  trim().toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0.0 }
