package com.igng.tokenmonitor.android.ui.mochi

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.haptics.*
import com.igng.tokenmonitor.android.ui.theme.StyleFamily
import com.igng.tokenmonitor.android.ui.theme.installedFrontends
import com.igng.tokenmonitor.android.ui.theme.themeSeedSwatch
import com.igng.tokenmonitor.android.ui.update.openInstallPermissionSettings
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.effect.content.revealOrChange
import ui.feice.mochi.icons.MochiLucideIcon
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.theme.MochiTheme

@Composable
internal fun Management(
  s: HubUiState,
  vm: HubViewModel,
  prefs: UserPreferences,
  preferences: PreferencesViewModel,
  connection: ConnectionUiState,
  connect: ConnectionViewModel,
  updates: UpdateViewModel,
  open: (String) -> Unit
) {
  val scheme = MochiTheme.colorScheme
  val haptics = rememberAppHaptics()
  val largeText = LocalDensity.current.fontScale >= 1.3f
  val updateState by updates.state.collectAsStateWithLifecycle()
  val selectedStyle = installedFrontends.resolve(prefs.componentStyleId)
  var selectedPane by remember { mutableStateOf("appearance") }

  fun openSub(route: String, split: Boolean) {
    if (split && route in setOf("appearance", "settings/connection", "updates")) selectedPane = route
    else open(route)
  }

  val directory: @Composable (Boolean) -> Unit = { split ->
    MochiLazyLargeTitleScaffold("管理", contentSpacing = 20.dp) {
      val ready = s.management
      if (ready !is ManagementCapabilities.Ready || !ready.authorization.authenticated ||
        ready.pricing || (ready.fingerprints && !ready.authorization.capabilities.accountProbes)) {
        item(key = "mgmt-hub") {
          MochiListSection(header = "Hub 管理") {
            if (ready is ManagementCapabilities.Ready) {
              if (!ready.pricing && !ready.fingerprints && !ready.authorization.authenticated) {
                MochiListRow("当前连接仅可查看用量")
              }
              if (ready.pricing) {
                MochiListRow(
                  "手动定价",
                  leadingStyle = MochiListLeadingStyle.Tile,
                  leading = { MochiTileIcon("tag", MochiSemantic.orange(scheme.isDark)) },
                  chevron = true,
                  onClick = { open("pricing") }
                )
              }
              if (ready.fingerprints && !ready.authorization.capabilities.accountProbes) {
                val unread = s.fingerprints.status?.unacknowledgedCount?.takeIf { it > 0 }
                MochiListRow(
                  "模型指纹",
                  leadingStyle = MochiListLeadingStyle.Tile,
                  leading = { MochiTileIcon("shield-check", MochiSemantic.violet(scheme.isDark)) },
                  trailing = unread?.let { count -> { MochiBadge(count.toString()) } },
                  chevron = true,
                  onClick = { open("fingerprints") }
                )
              }
            } else if (ready == ManagementCapabilities.Failed) {
              MochiListRow("未能读取 Hub 功能", value = "重试", onClick = vm::retryManagementCapabilities)
            } else {
              MochiListRow("正在读取 Hub 功能", loading = true)
            }
          }
        }
      }

      item(key = "mgmt-display") {
        MochiListSection(header = "外观与显示") {
          MochiListRow(
            "外观",
            value = "${selectedStyle.shortLabel} · ${prefs.themeMode.labelZh}",
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("palette", scheme.primary) },
            chevron = true,
            onClick = { openSub("appearance", split) }
          )
          MochiListPickerRow(
            "显示货币",
            DisplayCurrency.entries.map { it.code }.toImmutableList(),
            prefs.currency.ordinal,
            { preferences.setCurrency(DisplayCurrency.entries[it]) },
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("coins", MochiSemantic.positive(scheme.isDark)) }
          )
          if (!largeText) {
            MochiListRow(
              "首页额度账户数",
              leadingStyle = MochiListLeadingStyle.Tile,
              leading = { MochiTileIcon("sliders-horizontal", MochiSemantic.teal(scheme.isDark)) },
              trailing = { MochiStepper(prefs.homeLimitAccountCount, preferences::setHomeLimitAccountCount, range = 1..12) }
            )
          }
          MochiListRow(
            "桌面小组件",
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("layout-grid", MochiSemantic.info(scheme.isDark)) },
            chevron = true,
            onClick = { open("widgets") }
          )
        }
      }

      if (largeText) item(key = "mgmt-home-count") {
        MochiListSection(header = "首页额度") {
          HomeAccountCount(prefs, preferences, "账户数")
        }
      }

      item(key = "mgmt-interaction") {
        MochiListSection(header = "交互与反馈") {
          MochiListPickerRow(
            if (largeText) "动效" else "动态效果",
            ReduceMotionMode.entries.map {
              if (largeText) it.labelZh.removeSuffix("动态效果") else it.labelZh
            }.toImmutableList(),
            prefs.reduceMotionMode.ordinal,
            { preferences.setReduceMotionMode(ReduceMotionMode.entries[it]) },
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("sparkles", MochiSemantic.pink(scheme.isDark)) }
          )
          MochiListRow(
            "触感反馈",
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("vibrate", MochiSemantic.violet(scheme.isDark)) },
            trailing = {
              MochiSwitch(
                prefs.hapticsMode != HapticsMode.Off,
                { preferences.setHapticsMode(if (it) HapticsMode.Enhanced else HapticsMode.Off) },
                hapticProfile = LocalFeedback.current
              )
            }
          )
          MochiListRow(
            "试听触感",
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("waves", MochiSemantic.info(scheme.isDark)) },
            enabled = prefs.hapticsMode != HapticsMode.Off,
            onClick = { haptics.perform(HapticEvent.Success) }
          )
        }
      }

      item(key = "mgmt-app") {
        val rtText = when (s.realtime) {
          RealtimeStatus.Live -> "已连接"
          RealtimeStatus.Reconnecting -> "重连中"
          else -> "已断开"
        }
        val hasUpdate = updateState.info?.available == true
        MochiListSection(header = "连接与版本") {
          MochiListRow(
            "Hub 连接",
            value = rtText,
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = {
              MochiTileIcon(
                "server",
                if (s.realtime == RealtimeStatus.Live) MochiSemantic.positive(scheme.isDark) else scheme.error
              )
            },
            chevron = true,
            onClick = { openSub("settings/connection", split) }
          )
          MochiListRow(
            "版本与更新",
            value = updateState.currentVersion,
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("circle-arrow-up", MochiSemantic.info(scheme.isDark)) },
            trailing = if (hasUpdate) ({ MochiBadge("新") }) else null,
            chevron = true,
            onClick = { openSub("updates", split) }
          )
        }
      }
    }
  }

  BoxWithConstraints(Modifier.fillMaxSize()) {
    val wide = canSplit()
    if (wide) {
      MochiListDetailScaffold(false, { directory(true) }) {
        key(selectedPane) {
          when (selectedPane) {
            "settings/connection" -> ConnectionPage(connection, connect, vm, true, back = false)
            "updates" -> Updates(updates, back = false)
            else -> Appearance(prefs, preferences, back = false)
          }
        }
      }
    } else directory(false)
  }
}

@Composable
internal fun SettingsPage(prefs: UserPreferences, vm: PreferencesViewModel, open: (String) -> Unit, back: Boolean = true) {
  val scheme = MochiTheme.colorScheme
  val haptics = rememberAppHaptics()
  val largeText = LocalDensity.current.fontScale >= 1.3f
  val selectedStyle = installedFrontends.resolve(prefs.componentStyleId)
  Page("设置", back = back) {
    item {
      MochiListSection(header = "显示") {
        MochiListRow(
          "外观",
          value = selectedStyle.shortLabel,
          leadingStyle = MochiListLeadingStyle.Tile,
          leading = { MochiTileIcon("palette", scheme.primary) },
          chevron = true,
          onClick = { open("appearance") }
        )
        MochiListPickerRow(
          "显示货币",
          DisplayCurrency.entries.map { it.code }.toImmutableList(),
          prefs.currency.ordinal,
          { vm.setCurrency(DisplayCurrency.entries[it]) },
          leadingStyle = MochiListLeadingStyle.Tile,
          leading = { MochiTileIcon("coins", MochiSemantic.positive(scheme.isDark)) }
        )
        if (!largeText) HomeAccountCount(prefs, vm, "首页额度账户数")
      }
    }
    if (largeText) item {
      MochiListSection(header = "首页额度") {
        HomeAccountCount(prefs, vm, "账户数")
      }
    }
    item {
      MochiListSection(header = "交互") {
        MochiListPickerRow(
          if (largeText) "动效" else "动态效果",
          ReduceMotionMode.entries.map {
            if (largeText) it.labelZh.removeSuffix("动态效果") else it.labelZh
          }.toImmutableList(),
          prefs.reduceMotionMode.ordinal,
          { vm.setReduceMotionMode(ReduceMotionMode.entries[it]) },
          leadingStyle = MochiListLeadingStyle.Tile,
          leading = { MochiTileIcon("sparkles", MochiSemantic.pink(scheme.isDark)) }
        )
        SwitchSetting("触感反馈", prefs.hapticsMode != HapticsMode.Off) {
          vm.setHapticsMode(if (it) HapticsMode.Enhanced else HapticsMode.Off)
        }
        MochiListRow(
          "试听触感",
          enabled = prefs.hapticsMode != HapticsMode.Off,
          onClick = { haptics.perform(HapticEvent.Success) }
        )
      }
    }
    item {
      MochiListSection(header = "应用") {
        MochiListRow(
          "Hub 连接",
          leadingStyle = MochiListLeadingStyle.Tile,
          leading = { MochiTileIcon("server", MochiSemantic.positive(scheme.isDark)) },
          chevron = true,
          onClick = { open("settings/connection") }
        )
        MochiListRow(
          "版本与更新",
          leadingStyle = MochiListLeadingStyle.Tile,
          leading = { MochiTileIcon("circle-arrow-up", MochiSemantic.info(scheme.isDark)) },
          chevron = true,
          onClick = { open("updates") }
        )
      }
    }
  }
}

@Composable
private fun HomeAccountCount(prefs: UserPreferences, vm: PreferencesViewModel, title: String) {
  MochiListRow(title, trailing = {
    MochiStepper(prefs.homeLimitAccountCount, vm::setHomeLimitAccountCount, range = 1..12)
  })
}

@Composable
internal fun MochiStyleShortcutDialog(select: (String) -> Unit, dismiss: () -> Unit) {
  val alternatives = installedFrontends.available.filter { !it.isMochi && it.family != StyleFamily.Debug }
  MochiConfirmationDialog(
    visible = true,
    title = stringResource(R.string.style_shortcut),
    onDismissRequest = dismiss,
    message = "当前使用 Mochi。切换后，长按桌面图标可再次选择。",
    actions = (alternatives.map { style ->
      MochiDialogAction(style.shortLabel, onClick = { select(style.id) })
    } + MochiDialogAction("取消", MochiDialogActionRole.Cancel)).toImmutableList()
  )
}

@Composable
internal fun Appearance(prefs: UserPreferences, vm: PreferencesViewModel, back: Boolean = true) {
  var glass by remember { mutableStateOf(false) }
  val reveal = LocalReveal.current
  val selected = installedFrontends.resolve(prefs.componentStyleId)
  val selectStyle = LocalSelectStyle.current ?: vm::setComponentStyle
  val scheme = MochiTheme.colorScheme
  Page("外观", back = back) {
    installedFrontends.available.groupBy { it.family }.forEach { (group, entries) ->
      item(group.name) {
        MochiListSection(
          header = group.title,
          footer = when (group) {
            StyleFamily.Manufacturer -> "由计然适配。在外观中选择 Mochi 或「切换界面风格」即可返回。"
            StyleFamily.Classic -> "在外观中选择 Mochi 即可返回。"
            else -> null
          }
        ) {
          entries.forEach { style ->
            MochiListRow(
              style.shortLabel,
              checked = style == selected,
              selected = style == selected,
              role = Role.RadioButton,
              onClick = { if (prefs.componentStyleId != style.id) selectStyle(style.id) }
            )
          }
        }
      }
    }
    item {
      MochiListSection(header = "Mochi 外观") {
        MochiListPickerRow(
          "明暗",
          ThemeMode.entries.map { it.labelZh }.toImmutableList(),
          prefs.themeMode.ordinal,
          { reveal.revealOrChange { vm.setThemeMode(ThemeMode.entries[it]) } },
          leadingStyle = MochiListLeadingStyle.Tile,
          leading = { MochiTileIcon("palette", scheme.primary) }
        )
        MochiListPickerRow(
          "主题色",
          ThemeSeedId.entries.map { it.labelZh }.toImmutableList(),
          prefs.themeSeed.ordinal,
          { reveal.revealOrChange { vm.setThemeSeed(ThemeSeedId.entries[it]) } },
          leading = {
            val swatch = themeSeedSwatch(prefs.themeSeed)
            Canvas(Modifier.size(20.dp)) { drawCircle(swatch) }
          }
        )
        SwitchSetting("液态玻璃", prefs.mochiGlass) {
          if (it) glass = true else reveal.revealOrChange { vm.setMochiGlass(false) }
        }
      }
    }
  }
  if (glass) MochiDialog(
    true,
    onDismissRequest = { glass = false },
    title = "开启液态玻璃？",
    icon = { MochiLucideIcon("triangle-alert") },
    message = "导航栏和浮层的实时模糊会增加耗电。部分设备会使用毛玻璃或实色。",
    actions = persistentListOf(
      MochiDialogAction("取消", MochiDialogActionRole.Cancel),
      MochiDialogAction("开启玻璃", MochiDialogActionRole.Primary) {
        glass = false
        reveal.revealOrChange { vm.setMochiGlass(true) }
      }
    )
  )
}

@Composable
internal fun ConnectionPage(s: ConnectionUiState, vm: ConnectionViewModel, hub: HubViewModel, configured: Boolean, back: Boolean = configured) {
  var confirm by remember { mutableStateOf(false) }
  val canSubmit = !s.busy && s.hubUrl.isNotBlank() && (s.connectedWithSession || s.secret.isNotBlank())
  val brand = stringResource(R.string.app_name)
  Page(if (configured) "Hub 连接" else "连接$brand", back = back, actions = {
    MochiBarButton("保存", { vm.save(hub::onConnectionChanged) }, enabled = canSubmit, navId = "save")
  }) {
    if (!configured) item {
      val choose = LocalChooseStyle.current
      MochiListSection {
        MochiListRow(
          stringResource(R.string.style_shortcut),
          leadingStyle = MochiListLeadingStyle.Tile,
          leading = { MochiTileIcon("palette", MochiTheme.colorScheme.primary) },
          chevron = true,
          onClick = choose
        )
      }
    }
    item {
      Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Hub 地址", style = MochiTheme.textStyles.subhead)
        MochiTextField(s.hubUrl, vm::updateUrl, placeholder = "https://hub.example.com", enabled = !s.saving)
        Text("连接密钥", style = MochiTheme.textStyles.subhead)
        MochiTextField(
          s.secret, vm::updateSecret, secure = true, enabled = !s.saving,
          placeholder = if (s.connectedWithSession) "已使用设备会话" else "输入密钥"
        )
      }
    }
    item {
      MochiListSection(footer = if (s.allowInsecureHttp) "远程 HTTP 无法保护传输中的数据。" else null) {
        SwitchSetting("允许远程 HTTP", s.allowInsecureHttp, enabled = !s.saving, change = vm::updateAllowInsecureHttp)
        MochiListRow("测试连接", loading = s.testing, enabled = canSubmit, onClick = { vm.testConnection() })
      }
    }
    s.message?.let { item { Text(it) } }
    if (configured) item {
      MochiListSection {
        MochiListButton("清除连接", onClick = { if (!s.busy) confirm = true }, destructive = true, centered = true)
      }
    }
  }
  if (confirm) Confirm("清除连接？", "这台设备需要重新连接 Hub。", "清除连接", { confirm = false }) {
    vm.clear(hub::onConnectionChanged)
  }
}

@Composable
internal fun Updates(vm: UpdateViewModel, back: Boolean = true) {
  val s by vm.state.collectAsStateWithLifecycle()
  val context = LocalContext.current
  val uri = LocalUriHandler.current
  val info = s.info
  val idle = !s.checking && !s.downloading
  Page("版本与更新", back = back) {
    item {
      MochiListSection(
        header = stringResource(R.string.app_name),
        footer = s.message ?: if (s.channel == "preview") "检查预发布版和正式版。" else "只检查正式版，预发布版需切换通道。"
      ) {
        MochiListRow(
          "当前版本",
          value = s.currentVersion,
          subtitle = s.installedChannel?.let { if (it == "preview") "预发布版" else "正式版" }
        )
        MochiListPickerRow(
          "更新通道",
          persistentListOf("稳定版", "预发布版"),
          if (s.channel == "preview") 1 else 0,
          { vm.setChannel(if (it == 0) "stable" else "preview") },
          enabled = idle
        )
        MochiListRow("检查更新", enabled = idle, loading = s.checking, onClick = { vm.checkForUpdate() })
      }
    }
    if (info?.available == true) item {
      MochiListSection(header = info.latestVersion, footer = if (info.latestChannel == "preview") "预发布版" else "正式版") {
        when {
          s.downloading -> MochiListRow("取消下载", value = s.progress?.let { "${(it * 100).toInt()}%" }, onClick = vm::cancelDownload)
          s.needsInstallPermission -> MochiListRow("允许安装应用", onClick = {
            if (!openInstallPermissionSettings(context)) vm.onInstallSettingsUnavailable()
          })
          s.downloadedUri != null -> MochiListRow("安装已下载版本", onClick = vm::requestInstall)
          info.installable -> MochiListRow("下载更新", enabled = idle, onClick = vm::downloadUpdate)
          else -> MochiListRow("此版本需要手动下载")
        }
      }
    }
    item {
      MochiListSection(header = "关于") {
        Link("更新说明") {
          uri.openUri(info?.notesUrl ?: info?.releaseUrl ?: "https://github.com/IGNGserver/jiran-monitor/releases")
        }
        Link("项目主页") { uri.openUri("https://github.com/IGNGserver/jiran-monitor") }
      }
    }
  }
}
