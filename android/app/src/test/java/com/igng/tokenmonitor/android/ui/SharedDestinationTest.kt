package com.igng.tokenmonitor.android.ui

import org.junit.Assert.*
import org.junit.Test

class SharedDestinationTest {
  @Test fun pendingDeepLinkOutranksStyleChangesAndIsNotReplayed() {
    assertNull(handoffAfterSave("analytics/models", true, "settings", "pricing"))
    assertNull(handoffAfterSave(null, false, "settings", null))
    assertEquals("analytics/models", handoffAfterSave(null, false, "settings", "analytics/models"))
    assertEquals("status", handoffAfterSave(null, true, "status", "settings"))
  }

  @Test fun rootsAndSharedTargetsSurviveButTransientActionsNeverTransfer() {
    assertEquals("settings", sharedDestination("appearance"))
    assertEquals("analytics/trends", sharedDestination("analytics/trends"))
    assertEquals("account/demo", sharedDestination("account/demo"))
    assertEquals("accounts", sharedDestination("account/bad/route"))
    assertEquals("devices", sharedDestination("device/a"))
    assertEquals("analytics", sharedDestination("model/demo?fleet=true"))
    assertEquals("more", sharedDestination("install"))
  }
}
