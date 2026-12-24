package com.igng.tokenmonitor.android.ui.theme.miuix

import com.igng.tokenmonitor.android.ui.theme.ComponentStyle
import com.igng.tokenmonitor.android.ui.theme.ThemePresentation

// Only the optional MIUIX source set supplies this provider. Never resolve an unavailable
// toolkit to an imitation entry or write over a choice made in another build.
internal val miuixStyle: ComponentStyle<ThemePresentation>? =
  loadMiuixKit(MiuixComponents::class.java)?.let(::miuixPresentation)

internal fun miuixPresentation(kit: MiuixComponents) = ComponentStyle(
  id = "miuix",
  label = "MIUIX",
  description = "分组卡片、滚轮选择与自适应导航",
  presentation = ThemePresentation(
    components = kit,
    environment = { context, seed, dark -> miuixEnvironment(context, seed, dark, kit) },
    transitions = { miuixTransitions },
    compactNavigation = { route, showBar, select, content -> MiuixNavigation(kit, route, showBar, select, content) },
    wideNavigation = { route, expanded, select, content -> MiuixRail(kit, route, expanded, select, content) },
    pages = kit.pages,
    devices = { MiuixDevices(it) },
    dailyTrend = { days, metric, modifier -> MiuixDailyTrend(days, metric, modifier) },
    snackbar = { kit.Messages(it) }
  )
)
