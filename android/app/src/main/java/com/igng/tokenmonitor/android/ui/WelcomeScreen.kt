package com.igng.tokenmonitor.android.ui

import android.os.Build
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.ui.components.*
import com.igng.tokenmonitor.android.ui.more.StyleChooserButton
import com.igng.tokenmonitor.android.ui.theme.*
import com.igng.tokenmonitor.android.ui.theme.coui.CouiKitHomeTitle
import com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors
import com.igng.tokenmonitor.android.ui.theme.coui.couiKitImePadding
import com.igng.tokenmonitor.android.ui.theme.coui.couiScroll

@Composable
internal fun WelcomeScreen(state: ConnectionUiState, vm: ConnectionViewModel, saved: () -> Unit) {
  val coui = LocalCouiColors.current
  val ready = !state.busy && state.hubUrl.isNotBlank() && state.secret.isNotBlank()
  if (coui != null) {
    val scroll = rememberScrollState()
    val imeModifier = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      Modifier.statusBarsPadding().navigationBarsPadding().couiKitImePadding()
    } else {
      Modifier.safeDrawingPadding().imePadding()
    }
    Box(
      Modifier
        .fillMaxSize()
        .background(coui.pageBackground)
        .then(imeModifier),
      contentAlignment = Alignment.Center
    ) {
      Column(
        Modifier
          .widthIn(max = 500.dp)
          .fillMaxWidth()
          .couiScroll(scroll)
          .padding(horizontal = 20.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
      ) {
        val emblemTop = lerp(coui.primary, Color.White, if (coui.isDark) 0.12f else 0.22f)
        val emblemBrush = Brush.verticalGradient(listOf(emblemTop, coui.primary))
        AppCard(contentPadding = 24.dp) {
          Box(
            Modifier
              .size(52.dp)
              .clip(CircleShape)
              .background(emblemBrush, CircleShape),
            contentAlignment = Alignment.Center
          ) {
            Icon(painterResource(Symbols.Poll), null, Modifier.size(26.dp), tint = Color.White)
          }
          Spacer(Modifier.height(16.dp))
          val heading = "欢迎使用 " + stringResource(R.string.app_name)
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            CouiKitHomeTitle(text = heading, color = coui.labelPrimary)
          } else {
            Text(heading, style = MaterialTheme.typography.headlineLarge, color = coui.labelPrimary)
          }
          Spacer(Modifier.height(6.dp))
          Text(
            "连接自己的 Hub，查看所有设备的用量、费用与额度。",
            style = MaterialTheme.typography.bodyMedium,
            color = coui.labelSecondary
          )
        }
        AppCard(contentPadding = 20.dp) {
          FormField(state.hubUrl, vm::updateUrl, "Hub 地址", enabled = !state.saving, placeholder = "https://hub.example.com",
            keyboardType = androidx.compose.ui.text.input.KeyboardType.Uri)
          Spacer(Modifier.height(14.dp))
          FormField(state.secret, vm::updateSecret, "共享密钥", enabled = !state.saving, isPassword = true)
          if (state.hubUrl.trim().startsWith("http://", true)) {
            Spacer(Modifier.height(12.dp))
            SwitchRow(state.allowInsecureHttp, vm::updateAllowInsecureHttp, enabled = !state.saving, label = "允许远程 HTTP 连接", showLabel = true)
          }
          state.message?.let {
            Spacer(Modifier.height(12.dp))
            Text(it, style = MaterialTheme.typography.bodySmall, color = if (state.health == null) coui.error else coui.success)
          }
        }
        ActionButton(if (state.testing) "正在测试…" else "测试连接", { vm.testConnection() },
          enabled = ready, variant = ActionStyle.Subtle, filledWidth = true)
        ActionButton("连接并保存", { vm.save(saved) }, enabled = ready, filledWidth = true)
        StyleChooserButton()
      }
    }
    return
  }
  Box(Modifier.fillMaxSize().safeDrawingPadding().imePadding(), contentAlignment = Alignment.Center) {
    Column(Modifier.widthIn(max = 500.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
      verticalArrangement = Arrangement.spacedBy(16.dp)) {
      val greeting: @Composable ColumnScope.() -> Unit = {
        Icon(painterResource(Symbols.Poll), null, Modifier.size(48.dp))
        Spacer(Modifier.height(16.dp))
        Text("欢迎使用 " + stringResource(R.string.app_name), style = MaterialTheme.typography.headlineLargeEmphasized)
        Text("连接自己的 Hub，查看所有设备的用量、费用与额度。")
      }
      if (LocalComponentStyle.current.presentation.pages != null) {
        AppCard(contentPadding = 24.dp, content = greeting)
      } else {
        Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = MaterialTheme.shapes.extraLarge) {
          Column(Modifier.fillMaxWidth().padding(24.dp), content = greeting)
        }
      }
      FormField(state.hubUrl, vm::updateUrl, "Hub 地址", enabled = !state.saving, placeholder = "https://hub.example.com",
        keyboardType = androidx.compose.ui.text.input.KeyboardType.Uri)
      FormField(state.secret, vm::updateSecret, "共享密钥", enabled = !state.saving, isPassword = true)
      if (state.hubUrl.trim().startsWith("http://", true)) {
        SwitchRow(state.allowInsecureHttp, vm::updateAllowInsecureHttp, enabled = !state.saving, label = "允许远程 HTTP 连接", showLabel = true)
      }
      state.message?.let { Text(it, color = if (state.health == null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.success) }
      ActionButton(if (state.testing) "正在测试…" else "测试连接", { vm.testConnection() },
        enabled = ready, variant = ActionStyle.Subtle, filledWidth = true)
      ActionButton("连接并保存", { vm.save(saved) }, enabled = ready, filledWidth = true)
      StyleChooserButton()
    }
  }
}
