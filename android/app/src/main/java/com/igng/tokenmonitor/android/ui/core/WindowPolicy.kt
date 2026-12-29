package com.igng.tokenmonitor.android.ui.core

enum class NavigationLayout { Bottom, Rail, ExpandedRail }
data class WindowPolicy(val navigation: NavigationLayout, val panes: Int, val tabletop: Boolean)

/** Classify the live window, then reserve space for navigation, insets and scaled text. */
fun windowPolicy(
  width: Int, height: Int, fontScale: Float, book: Boolean, tabletop: Boolean
): WindowPolicy {
  val navigation = when {
    tabletop || width < 600 || height < 480 || (book && width < 920) -> NavigationLayout.Bottom
    width >= 1200 && !book -> NavigationLayout.ExpandedRail
    else -> NavigationLayout.Rail
  }
  val available = width - when (navigation) {
    NavigationLayout.Bottom -> 0
    NavigationLayout.Rail -> 96
    NavigationLayout.ExpandedRail -> 280
  }
  val panes = when {
    tabletop -> 2
    book -> 2
    height < 480 -> 1
    width >= 1600 && available >= 1260 * fontScale.coerceAtLeast(1f) -> 3
    width >= 840 && available >= 700 * fontScale.coerceIn(1f, 1.6f) -> 2
    else -> 1
  }
  return WindowPolicy(navigation, panes, tabletop)
}

fun topDestination(route: String?) = when (route?.substringBefore('/')) {
  "analytics", "client", "model", "models", "projects", "session", "sessions" -> "analytics"
  "devices", "device" -> "devices"
  "accounts", "account", "quota", "status", "fingerprints" -> "accounts"
  "overview" -> "overview"
  else -> "more"
}
