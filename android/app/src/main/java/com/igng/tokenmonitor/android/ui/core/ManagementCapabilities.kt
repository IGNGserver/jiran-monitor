package com.igng.tokenmonitor.android.ui.core

import com.igng.tokenmonitor.android.data.model.HubAuthorizationDto
import com.igng.tokenmonitor.android.ui.fingerprints.fingerprintCapabilitySupported

/** No privileges while pending or failed. A completed response can support either feature independently. */
sealed interface ManagementCapabilities {
  data object Loading : ManagementCapabilities
  data object Failed : ManagementCapabilities
  data class Ready(val authorization: HubAuthorizationDto) : ManagementCapabilities {
    val pricing get() = authorization.authenticated && authorization.capabilities.pricing
    val fingerprints get() = fingerprintCapabilitySupported(authorization)
  }
}
