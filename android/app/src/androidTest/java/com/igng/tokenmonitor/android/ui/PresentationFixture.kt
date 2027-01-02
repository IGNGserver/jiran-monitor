package com.igng.tokenmonitor.android.ui

import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.HubAccountDto
import com.igng.tokenmonitor.android.data.model.HubAuthorizationDto
import com.igng.tokenmonitor.android.data.model.HubCapabilitiesDto
import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.data.model.LimitWindowDto
import com.igng.tokenmonitor.android.data.model.LimitsDto
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.PeriodsDto
import com.igng.tokenmonitor.android.data.model.StatsDto
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities

internal fun presentationFixture(): HubUiState {
  val periods = PeriodsDto(
    today = PeriodDto(
      totalTokens = 24576,
      costUsd = 1.25,
      clients = mapOf("codex" to 24576L),
      models = mapOf("example" to 24576L)
    )
  )
  val devices = listOf(DeviceDto(deviceId = "fixture", hostname = "Studio", periods = periods))
  val limits = LimitsDto(
    providers = listOf(
      LimitProviderDto(
        provider = "codex",
        status = "ok",
        accountKey = "demo",
        accountLabel = "Demo",
        windows = listOf(LimitWindowDto(kind = "weekly", usedPercent = 62.0))
      )
    )
  )
  return HubUiState(
    stats = StatsDto(periods = periods, devices = devices, limits = limits),
    management = ManagementCapabilities.Ready(
      HubAuthorizationDto(
        authenticated = true,
        capabilities = HubCapabilitiesDto(
          hubAccounts = true,
          accountProbes = true,
          disclaimerVersion = "fixture-v1"
        )
      )
    ),
    accounts = listOf(
      HubAccountDto(
        id = "demo",
        provider = "codex",
        name = "Demo",
        limits = limits.providers.first()
      )
    ),
    devices = devices,
    realtime = RealtimeStatus.Live
  )
}
