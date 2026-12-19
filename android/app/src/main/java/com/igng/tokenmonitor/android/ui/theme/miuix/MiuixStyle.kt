package com.igng.tokenmonitor.android.ui.theme.miuix

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import com.igng.tokenmonitor.android.ui.theme.ComponentStyle
import com.igng.tokenmonitor.android.ui.theme.ThemePresentation

// Only the optional MIUIX source set supplies this provider. Never resolve an unavailable
// toolkit to an imitation entry or write over a choice made in another build.
internal val miuixStyle: ComponentStyle<ThemePresentation>? =
  loadMiuixKit(MiuixComponents::class.java)?.let(::miuixPresentation)

internal fun miuixPresentation(kit: MiuixComponents) = ComponentStyle(
  id = "miuix",
  label = "MIUIX",
  description = "圆角分组、紧凑导航与联动趋势图",
  presentation = ThemePresentation(
    components = kit,
    environment = { context, seed, dark -> miuixEnvironment(context, seed, dark, kit) },
    transitions = { miuixTransitions },
    compactNavigation = { route, showBar, select, content -> MiuixNavigation(kit, route, showBar, select, content) },
    devices = { MiuixDevices(it) },
    dailyTrend = { days, metric, modifier -> MiuixDailyTrend(days, metric, modifier) },
    snackbar = { host -> SnackbarHost(host) { Snackbar(it, shape = MaterialTheme.shapes.large) } }
  )
)
