package com.igng.tokenmonitor.android.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState
import com.igng.tokenmonitor.android.data.model.LimitsDto
import kotlinx.coroutines.delay

@Composable
internal fun rememberActiveLimits(limits: LimitsDto?): LimitsDto? {
  // Android pauses delayed work during deep sleep. Recheck wall time on resume.
  val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
  var active by remember(limits, lifecycle) { mutableStateOf(activeLimits(limits, System.currentTimeMillis())) }
  LaunchedEffect(limits, lifecycle) {
    while (true) {
      val deadline = active.nextBoundaryMs ?: break
      delay((deadline - System.currentTimeMillis()).coerceAtLeast(1L))
      active = activeLimits(limits, System.currentTimeMillis())
    }
  }
  return active.limits
}

internal class QuotaPage(
  val projection: QuotaProjection,
  val selectSource: (String) -> Unit,
  val selectProvider: (String) -> Unit
)

@Composable
internal fun rememberQuotaPage(limits: LimitsDto?): QuotaPage {
  val accounts = rememberActiveLimits(limits)?.providers.orEmpty()
  var source by rememberSaveable { mutableStateOf("") }
  var provider by rememberSaveable { mutableStateOf("") }
  val projection = remember(accounts, source, provider) { projectQuotas(accounts, source, provider) }
  LaunchedEffect(projection, limits != null) {
    if (limits != null) {
      source = projection.sourceFilter
      provider = projection.providerFilter
    }
  }
  return QuotaPage(projection, { source = it }, { provider = it })
}
