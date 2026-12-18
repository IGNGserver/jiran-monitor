package com.igng.tokenmonitor.android.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp


@Immutable
data class Spacing(
  val xxs: Dp = 2.dp,
  val xs: Dp = 4.dp,
  val s: Dp = 8.dp,
  val m: Dp = 12.dp,
  val l: Dp = 16.dp,
  val xl: Dp = 20.dp,
  val xxl: Dp = 24.dp,
  val xxxl: Dp = 32.dp
)

val Space = Spacing()
