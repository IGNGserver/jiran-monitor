package com.igng.tokenmonitor.android

import android.app.Application
import android.os.Build
import com.igng.tokenmonitor.android.ui.theme.coui.initCouiKitStyle
import dagger.hilt.android.HiltAndroidApp

@HiltAndroidApp
class TokenMonitorApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      initCouiKitStyle()
    }
  }
}
