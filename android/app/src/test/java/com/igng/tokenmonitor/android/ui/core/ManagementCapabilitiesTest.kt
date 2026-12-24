package com.igng.tokenmonitor.android.ui.core

import com.igng.tokenmonitor.android.data.model.HubAuthorizationDto
import com.igng.tokenmonitor.android.data.model.HubCapabilitiesDto
import com.igng.tokenmonitor.android.ui.HubUiState
import org.junit.Assert.*
import org.junit.Test

class ManagementCapabilitiesTest {
  private fun ready(owner: Boolean = true, pricing: Boolean = false, fingerprints: Boolean = false, version: Int? = 1) =
    ManagementCapabilities.Ready(HubAuthorizationDto(
      authenticated = owner,
      capabilities = HubCapabilitiesDto(pricing = pricing, hubModelFingerprints = fingerprints, modelFingerprintVersion = version)
    ))

  @Test fun onlyAnAuthorizedSnapshotEnablesOptionalRows() {
    for (owner in listOf(false, true)) for (pricing in listOf(false, true)) {
      for (fingerprints in listOf(false, true)) for (version in listOf(null, 1, 2)) {
        val result = ready(owner, pricing, fingerprints, version)
        assertEquals(owner && pricing, result.pricing)
        assertEquals(owner && fingerprints && version == 1, result.fingerprints)
      }
    }
  }

  @Test fun aFreshConnectionHasNoPreviousAuthorizationAndCanRetry() {
    val accepted = ready(pricing = true, fingerprints = true)
    val state = HubUiState(management = accepted)
    assertSame(accepted.authorization, state.authorization)
    val next = HubUiState()
    assertEquals(ManagementCapabilities.Loading, next.management)
    assertNull(next.authorization)
    val failed = next.copy(management = ManagementCapabilities.Failed)
    assertNull(failed.authorization)
    val legacy = failed.copy(management = ready())
    assertNotNull(legacy.authorization)
    assertFalse(legacy.authorization!!.capabilities.hubModelFingerprints)
  }
}
