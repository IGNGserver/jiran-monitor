package com.igng.tokenmonitor.android.data.model

import org.junit.Assert.*
import org.junit.Test

class PricingEditsTest {
  private val original = PricingDto(id = 1L, model = "m", deviceId = "a")
  private val price = PricingRequestDto("m", "a", "", "", 1.0, 2.0, 0.0, 0.0)

  @Test fun editingOnlyChangesPricesAndRejectsStaleOrMissingRules() {
    val current = listOf(original)
    assertNull(price.conflict(original, current))
    assertNotNull(price.copy(model = "other").conflict(original, current))
    assertNotNull(price.copy(deviceId = "b").conflict(original, current))
    assertNotNull(price.copy(client = "other").conflict(original, current))
    assertNotNull(price.copy(provider = "other").conflict(original, current))
    assertNotNull(price.conflict(original, emptyList()))
    assertNotNull(price.conflict(original, listOf(original.copy(updatedAt = "later"))))
  }

  @Test fun saveAsMustChooseANewNonReservedTuple() {
    val current = listOf(original)
    assertNotNull(price.copy(model = " m ").conflict(null, current))
    assertNotNull(price.copy(deviceId = "__proto__").conflict(null, current))
    assertNotNull(price.copy(client = "x".repeat(101)).conflict(null, current))
    assertNull(price.copy(deviceId = "b").conflict(null, current))
    assertEquals(original, current.single())
  }
}
