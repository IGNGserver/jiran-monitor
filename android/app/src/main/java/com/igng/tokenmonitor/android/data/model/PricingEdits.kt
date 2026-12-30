package com.igng.tokenmonitor.android.data.model

private fun PricingDto.scope() = listOf(model, deviceId, client, provider).map { it.trim() }

/** A Hub PUT upserts one tuple. Never implement a move by deleting the previous tuple. */
internal fun PricingRequestDto.conflict(previous: PricingDto?, latest: List<PricingDto>): String? {
  val target = listOf(model, deviceId, client, provider).map { it.trim() }
  if (target.first().isBlank() || target.zip(listOf(255, 191, 100, 255)).any { (part, max) ->
      part.length > max || part.lowercase() in setOf("__proto__", "prototype", "constructor")
    }) return "定价范围无效，请检查模型和各项名称。"
  if (previous != null && previous.scope() != target) return "修改范围请另存为新规则。"
  val match = latest.firstOrNull { it.scope() == target }
  return when {
    previous == null && match != null -> "此范围已有规则，请返回列表编辑现有规则。"
    previous != null && previous != match -> "原规则已更改或删除，请刷新后重试。"
    else -> null
  }
}
