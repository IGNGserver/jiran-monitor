package com.igng.tokenmonitor.android.ui

import com.igng.tokenmonitor.android.data.model.HealthDto
import org.junit.Assert.*
import org.junit.Test

class ConnectionUiStateTest {
  @Test fun resultOnlyBelongsToTheTestedRevisionEvenAfterChangingBack() {
    val a = ConnectionUiState(hubUrl = "https://a.example", loading = false, testing = true)
    val health = HealthDto(ok = true)
    val success = a.testResult(a.revision, "ok", health)
    assertEquals(health, success.health)
    val b = success.edited(success.copy(hubUrl = "https://b.example"))
    assertNull(b.message)
    assertNull(b.health)
    assertTrue(b.busy)
    assertSame(b, b.testResult(a.revision, "ok", health))
    val again = b.edited(b.copy(hubUrl = a.hubUrl))
    assertSame(again, again.testResult(a.revision, "failure"))
  }

  @Test fun initialLoadAndSaveBlockEdits() {
    val initial = ConnectionUiState()
    assertSame(initial, initial.edited(initial.copy(allowInsecureHttp = true)))
    val saving = initial.copy(loading = false, saving = true)
    assertSame(saving, saving.edited(saving.copy(secret = "draft")))
  }
}
