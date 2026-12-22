package com.igng.tokenmonitor.android.data.local

import org.junit.Assert.assertEquals
import org.junit.Test

class HapticsModeTest {
  @Test fun mapsOffToOff() {
    assertEquals(HapticsMode.Off, HapticsMode.fromStorage("off"))
  }

  @Test fun migratesStandardEnhancedAndUnknownToEnhanced() {
    assertEquals(HapticsMode.Enhanced, HapticsMode.fromStorage("standard"))
    assertEquals(HapticsMode.Enhanced, HapticsMode.fromStorage("enhanced"))
    assertEquals(HapticsMode.Enhanced, HapticsMode.fromStorage(null))
    assertEquals(HapticsMode.Enhanced, HapticsMode.fromStorage(""))
    assertEquals(HapticsMode.Enhanced, HapticsMode.fromStorage("legacy"))
  }
}
