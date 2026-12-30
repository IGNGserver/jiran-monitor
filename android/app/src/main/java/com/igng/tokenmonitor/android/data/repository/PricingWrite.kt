package com.igng.tokenmonitor.android.data.repository

import com.igng.tokenmonitor.android.data.model.PricingDto
import com.igng.tokenmonitor.android.data.model.PricingRequestDto
import com.igng.tokenmonitor.android.data.model.conflict

/** A rejected copy has no rollback step because the original rule is never touched. */
internal suspend fun HubRepository.persistPrice(
  request: PricingRequestDto, previous: PricingDto?, latest: List<PricingDto>
): String? {
  request.conflict(previous, latest)?.let { return it }
  return when (val result = putPricing(request)) {
    is HubResult.Success -> if (result.value.ok) null else "Hub 未确认定价已保存。"
    is HubResult.Failure -> result.error.message
  }
}
