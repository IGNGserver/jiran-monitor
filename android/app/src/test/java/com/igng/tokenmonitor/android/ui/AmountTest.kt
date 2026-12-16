package com.igng.tokenmonitor.android.ui

import com.igng.tokenmonitor.android.ui.more.nonNegativeAmount
import org.junit.Assert.*
import org.junit.Test

class AmountTest {
  @Test fun freeAndFractionalPricesAreValid() {
    assertEquals(0.0, "0".nonNegativeAmount()!!, 0.0)
    assertEquals(0.012, " 0.012 ".nonNegativeAmount()!!, 0.0)
  }

  @Test fun blankNegativeOrNonFiniteValuesDoNotEnableSave() {
    for (value in listOf("", " ", "-0.1", "NaN", "Infinity", "1e999", "abc")) {
      assertNull(value, value.nonNegativeAmount())
    }
  }
}
