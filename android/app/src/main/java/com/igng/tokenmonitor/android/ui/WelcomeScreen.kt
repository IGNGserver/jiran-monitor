package com.igng.tokenmonitor.android.ui

import android.net.Uri
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.theme.*

@Composable
internal fun WelcomeScreen(state: ConnectionUiState, vm: ConnectionViewModel, saved: () -> Unit) {
  Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding(), contentAlignment = Alignment.Center) {
    Column(Modifier.widthIn(max = 500.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
      verticalArrangement = Arrangement.spacedBy(16.dp)) {
      Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = MaterialTheme.shapes.extraLarge) {
        Column(Modifier.fillMaxWidth().padding(24.dp)) {
          Icon(painterResource(Symbols.Poll), null, Modifier.size(48.dp))
          Spacer(Modifier.height(16.dp))
          Text("欢迎使用 " + stringResource(R.string.app_name), style = MaterialTheme.typography.headlineLargeEmphasized)
          Text("连接自己的 Hub，查看所有设备的用量、费用与额度。")
        }
      }
      FormField(state.hubUrl, vm::updateUrl, "Hub 地址", placeholder = "https://hub.example.com",
        keyboardType = androidx.compose.ui.text.input.KeyboardType.Uri)
      FormField(state.secret, vm::updateSecret, "共享密钥", isPassword = true)
      if (state.hubUrl.trim().startsWith("http://", true)) {
        SwitchRow(state.allowInsecureHttp, vm::updateAllowInsecureHttp, label = "允许远程 HTTP 连接", showLabel = true)
      }
      val ready = !state.testing && state.hubUrl.isNotBlank() && state.secret.isNotBlank()
      state.message?.let { Text(it, color = if (state.health == null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.success) }
      ActionButton(if (state.testing) "正在测试…" else "测试连接", { vm.testConnection() },
        enabled = ready, variant = ActionStyle.Subtle, filledWidth = true)
      ActionButton("连接并保存", { vm.save(saved) }, enabled = ready, filledWidth = true)
    }
  }
}
