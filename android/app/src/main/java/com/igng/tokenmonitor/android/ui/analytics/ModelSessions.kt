package com.igng.tokenmonitor.android.ui.analytics

import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.ui.HubUiState
import com.igng.tokenmonitor.android.ui.NormalizedSessionRow

internal fun modelSessionsFor(state: HubUiState): List<NormalizedSessionRow> {
  if (state.analyticsPeriod.needsRange) return emptyList()
  val capabilities = state.authorization?.capabilities
  val fromSnapshot = capabilities?.sessionList != true ||
    (state.deviceFilter != null && capabilities.sessionQuery != true)
  return if (fromSnapshot || state.sessionsPeriod == state.analyticsPeriod.name.lowercase()) {
    state.normalizedSessionRows()
  } else emptyList()
}

internal fun modelsFromSessions(period: PeriodDto?, clientId: String?): Pair<Map<String, Long>, Map<String, Double>> {
  val tokens = linkedMapOf<String, Long>()
  val costs = linkedMapOf<String, Double>()
  val unknownCosts = mutableSetOf<String>()
  val sessions = period?.sessions.orEmpty().values
  for (session in sessions) {
    if (clientId != null && session.client != clientId) continue
    if (session.models.isEmpty()) continue
    for ((model, modelTokens) in session.models) {
      val t = modelTokens.coerceAtLeast(0L)
      tokens[model] = (tokens[model] ?: 0L) + t
      val exact = session.modelCosts[model]
      val allocated = if (exact == null && session.modelCosts.isEmpty() && session.totalTokens > 0L) {
        session.costUsd * t.toDouble() / session.totalTokens.toDouble()
      } else null
      val attributed = exact ?: allocated
      if (attributed != null && model !in unknownCosts) costs[model] = (costs[model] ?: 0.0) + attributed
      else if (attributed == null) unknownCosts += model
    }
  }
  unknownCosts.forEach(costs::remove)
  return tokens to costs
}

/** Inverse of `period.clientModels` — the client split of one model, as attributed. */
internal fun clientsFromPeriod(period: PeriodDto?, modelId: String): Pair<Map<String, Long>, Map<String, Double>> {
  val tokens = linkedMapOf<String, Long>()
  val costs = linkedMapOf<String, Double>()
  for ((client, models) in period?.clientModels.orEmpty()) {
    val value = models[modelId] ?: continue
    tokens[client] = value
    period?.clientModelCosts?.get(client)?.get(modelId)?.let { costs[client] = it }
  }
  return tokens to costs
}

internal fun clientsFromSessions(period: PeriodDto?, modelId: String): Pair<Map<String, Long>, Map<String, Double>> {
  val tokens = linkedMapOf<String, Long>()
  val costs = linkedMapOf<String, Double>()
  val unknownCosts = mutableSetOf<String>()
  for (session in period?.sessions.orEmpty().values) {
    val modelTokens = session.models[modelId] ?: continue
    val client = session.client?.takeIf { it.isNotBlank() } ?: "unknown"
    val tokensForModel = modelTokens.coerceAtLeast(0L)
    tokens[client] = (tokens[client] ?: 0L) + tokensForModel
    val exact = session.modelCosts[modelId]
    val allocated = if (exact == null && session.modelCosts.isEmpty() && session.totalTokens > 0L) {
      session.costUsd * tokensForModel.toDouble() / session.totalTokens.toDouble()
    } else null
    val attributed = exact ?: allocated
    if (attributed != null && client !in unknownCosts) costs[client] = (costs[client] ?: 0.0) + attributed
    else if (attributed == null) unknownCosts += client
  }
  unknownCosts.forEach(costs::remove)
  return tokens to costs
}
