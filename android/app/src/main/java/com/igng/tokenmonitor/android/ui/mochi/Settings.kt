package com.igng.tokenmonitor.android.ui.mochi

import android.net.Uri
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.local.*
import com.igng.tokenmonitor.android.ui.*
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.haptics.*
import com.igng.tokenmonitor.android.ui.update.openInstallPermissionSettings
import kotlinx.collections.immutable.persistentListOf
import kotlinx.collections.immutable.toImmutableList
import ui.feice.mochi.basic.*
import ui.feice.mochi.effect.content.revealOrChange
import ui.feice.mochi.effect.glow.mochiPressIndication
import ui.feice.mochi.icons.MochiLucideIcon
import ui.feice.mochi.list.*
import ui.feice.mochi.navigation.*
import ui.feice.mochi.shape.MochiRoundedRectangle
import ui.feice.mochi.theme.MochiTheme

private fun hubHostLabel(url: String): String {
  val trimmed = url.trim()
  if (trimmed.isEmpty()) return "计然中枢"
  val parsed = runCatching { Uri.parse(trimmed).host }.getOrNull()
  return parsed?.takeIf { it.isNotBlank() } ?: trimmed.removePrefix("https://").removePrefix("http://").substringBefore('/')
}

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
  var selectedPane by remember { mutableStateOf("settings/connection") }
  var confirmGlass by remember { mutableStateOf(false) }
  val reveal = LocalReveal.current

  fun openSub(route: String, split: Boolean) {
    if (split && route in setOf("settings/connection", "updates")) selectedPane = route
    else open(route)
  }

  val directory: @Composable (Boolean) -> Unit = { split ->
    val rtColor = when (s.realtime) {
      RealtimeStatus.Live -> MochiSemantic.positive(scheme.isDark)
      RealtimeStatus.Reconnecting -> MochiSemantic.warning(scheme.isDark)
      else -> scheme.error
    }
    val rtText = when (s.realtime) {
      RealtimeStatus.Live -> "已连接"
      RealtimeStatus.Reconnecting -> "重连中"
      else -> "已断开"
    }
    val roleLabel = when {
      s.authorization?.authenticated == true -> "管理员"
      s.management is ManagementCapabilities.Ready -> "只读模式"
      else -> null
    }
    val ready = s.management
    val showHubSection = ready !is ManagementCapabilities.Ready ||
      !ready.authorization.authenticated ||
      ready.pricing ||
      (ready.fingerprints && !ready.authorization.capabilities.accountProbes)

    MochiLazyLargeTitleScaffold("管理", contentSpacing = 16.dp) {
      // Hero Hub connection card
      item(key = "mgmt-hero") {
        MochiListCard(modifier = Modifier.fillMaxWidth()) {
          Row(
            modifier = Modifier
              .fillMaxWidth()
              .clickable(
                interactionSource = null,
                indication = mochiPressIndication(),
                role = Role.Button,
                onClick = { openSub("settings/connection", split) }
              )
              .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
          ) {
            Box(Modifier.size(44.dp)) {
              MochiTileIcon("server", MochiSemantic.teal(scheme.isDark), size = 44.dp)
              Canvas(
                Modifier
                  .size(12.dp)
                  .align(Alignment.BottomEnd)
              ) {
                drawCircle(scheme.surface)
                drawCircle(rtColor, radius = size.minDimension * 0.36f)
              }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
              Text(
                text = hubHostLabel(connection.hubUrl),
                style = MochiTheme.textStyles.titleMedium.copy(fontWeight = FontWeight.SemiBold),
                color = scheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
              Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
              ) {
                MochiStatusPill(rtText, rtColor)
                if (roleLabel != null) {
                  MochiCompactTag(
                    text = roleLabel,
                    contentColor = scheme.onSurfaceVariant,
                    containerColor = scheme.onSurface.copy(alpha = if (scheme.isDark) 0.08f else 0.06f)
                  )
                }
              }
            }
            MochiLucideIcon(
              name = "chevron-right",
              size = 16.dp,
              tint = scheme.onSurface.copy(alpha = 0.35f)
            )
          }
        }
      }

      // 1. Hub management (capability-gated)
      if (showHubSection) {
        item(key = "mgmt-hub") {
          MochiListSection(header = "中枢管理") {
            if (ready is ManagementCapabilities.Ready) {
              if (!ready.pricing && !ready.fingerprints && !ready.authorization.authenticated) {
                MochiListRow("当前连接仅可查看用量")
              }
              if (ready.pricing) {
                MochiListRow(
                  "手动定价",
                  value = s.pricing.takeIf { it.isNotEmpty() }?.let { "${it.size} 条" },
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

      // 2. Appearance & Display (inlined directly)
      item(key = "mgmt-display") {
        MochiListSection(header = "外观与显示") {
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
          ) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.SpaceBetween
            ) {
              Text(
                "明暗模式",
                style = MochiTheme.textStyles.body.copy(fontWeight = FontWeight.Medium),
                color = scheme.onSurface
              )
              Text(
                prefs.themeMode.labelZh,
                style = MochiTheme.textStyles.footnote,
                color = scheme.onSurfaceVariant
              )
            }
            MochiSegmentedControl(
              prefs.themeMode.ordinal,
              { idx ->
                val next = ThemeMode.entries[idx]
                if (next != prefs.themeMode) {
                  reveal.revealOrChange { preferences.setThemeMode(next) }
                }
              },
              ThemeMode.entries.map { it.labelZh }.toImmutableList()
            )
          }
          MochiHorizontalDivider(Modifier.padding(start = 16.dp))
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
          ) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.SpaceBetween
            ) {
              Text(
                "主题色",
                style = MochiTheme.textStyles.body.copy(fontWeight = FontWeight.Medium),
                color = scheme.onSurface
              )
              Text(
                prefs.themeSeed.labelZh,
                style = MochiTheme.textStyles.footnote,
                color = scheme.onSurfaceVariant
              )
            }
            MochiThemeSeedStrip(
              selectedSeed = prefs.themeSeed,
              onSelect = { next ->
                reveal.revealOrChange { preferences.setThemeSeed(next) }
              }
            )
          }
          MochiHorizontalDivider(Modifier.padding(start = 16.dp))
          MochiListRow(
            "液态玻璃",
            subtitle = "卡片与浮层采用半透明材质",
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("sparkles", scheme.primary) },
            trailing = {
              MochiSwitch(
                prefs.mochiGlass,
                { enabled ->
                  if (enabled) confirmGlass = true
                  else reveal.revealOrChange { preferences.setMochiGlass(false) }
                },
                hapticProfile = LocalFeedback.current,
                modifier = Modifier.semantics { contentDescription = "液态玻璃" }
              )
            }
          )
          MochiListPickerRow(
            "显示货币",
            DisplayCurrency.entries.map { it.code }.toImmutableList(),
            prefs.currency.ordinal,
            { preferences.setCurrency(DisplayCurrency.entries[it]) },
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("coins", MochiSemantic.teal(scheme.isDark)) }
          )
          if (!largeText) {
            MochiListRow(
              "首页额度账户数",
              leadingStyle = MochiListLeadingStyle.Tile,
              leading = { MochiTileIcon("sliders-horizontal", scheme.primary) },
              trailing = {
                MochiStepper(
                  prefs.homeLimitAccountCount,
                  preferences::setHomeLimitAccountCount,
                  range = 1..12
                )
              }
            )
          } else {
            HomeAccountCount(prefs, preferences, "账户数")
          }
        }
      }

      // 3. Widgets & Interaction
      item(key = "mgmt-experience") {
        MochiListSection(header = "桌面与体验") {
          MochiListRow(
            "桌面小组件",
            value = "${prefs.widgetRefreshMinutes} 分钟",
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("layout-grid", MochiSemantic.info(scheme.isDark)) },
            chevron = true,
            onClick = { open("widgets") }
          )
          MochiListPickerRow(
            if (largeText) "动效" else "动态效果",
            ReduceMotionMode.entries.map {
              if (largeText) it.labelZh.removeSuffix("动态效果") else it.labelZh
            }.toImmutableList(),
            prefs.reduceMotionMode.ordinal,
            { preferences.setReduceMotionMode(ReduceMotionMode.entries[it]) },
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("gauge", MochiSemantic.info(scheme.isDark)) }
          )
          val hapticsOn = prefs.hapticsMode != HapticsMode.Off
          MochiListRow(
            "触感反馈",
            leadingStyle = MochiListLeadingStyle.Tile,
            leading = { MochiTileIcon("vibrate", scheme.onSurfaceVariant) },
            trailing = {
              Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
              ) {
                if (hapticsOn && !largeText) {
                  MochiButton(
                    onClick = { haptics.perform(HapticEvent.Success) },
                    style = MochiButtonStyle.Tonal
                  ) { Text("试听") }
                }
                MochiSwitch(
                  hapticsOn,
                  { preferences.setHapticsMode(if (it) HapticsMode.Enhanced else HapticsMode.Off) },
                  hapticProfile = LocalFeedback.current,
                  modifier = Modifier.semantics { contentDescription = "触感反馈" }
                )
              }
            }
          )
        }
      }

      // 4. About & Updates
      item(key = "mgmt-about") {
        val hasUpdate = updateState.info?.available == true
        MochiListSection(header = "关于与更新") {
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
            "updates" -> Updates(updates, back = false)
            else -> ConnectionPage(connection, connect, vm, true, back = false)
          }
        }
      }
    } else directory(false)
  }

  if (confirmGlass) {
    LiquidGlassConfirmDialog(
      onDismiss = { confirmGlass = false },
      onConfirm = {
        confirmGlass = false
        reveal.revealOrChange { preferences.setMochiGlass(true) }
      }
    )
  }
}

@Composable
private fun HomeAccountCount(prefs: UserPreferences, vm: PreferencesViewModel, title: String) {
  MochiListRow(title, trailing = {
    MochiStepper(prefs.homeLimitAccountCount, vm::setHomeLimitAccountCount, range = 1..12)
  })
}

@Composable
private fun LiquidGlassConfirmDialog(onDismiss: () -> Unit, onConfirm: () -> Unit) {
  MochiDialog(
    true,
    onDismissRequest = onDismiss,
    title = "开启液态玻璃？",
    icon = { MochiLucideIcon("triangle-alert") },
    message = "导航栏和浮层的实时模糊会增加耗电。部分设备会使用毛玻璃或实色。",
    actions = persistentListOf(
      MochiDialogAction("取消", MochiDialogActionRole.Cancel, onClick = onDismiss),
      MochiDialogAction("开启玻璃", MochiDialogActionRole.Primary, onClick = onConfirm)
    )
  )
}

@Composable
internal fun Appearance(prefs: UserPreferences, vm: PreferencesViewModel, back: Boolean = true) {
  var confirmGlass by remember { mutableStateOf(false) }
  val reveal = LocalReveal.current
  val scheme = MochiTheme.colorScheme
  Page("外观", back = back) {
    item {
      MochiListSection(header = "外观与显示") {
        Column(
          modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          Text("明暗模式", style = MochiTheme.textStyles.body.copy(fontWeight = FontWeight.Medium), color = scheme.onSurface)
          MochiSegmentedControl(
            prefs.themeMode.ordinal,
            { reveal.revealOrChange { vm.setThemeMode(ThemeMode.entries[it]) } },
            ThemeMode.entries.map { it.labelZh }.toImmutableList()
          )
        }
        MochiHorizontalDivider(Modifier.padding(start = 16.dp))
        Column(
          modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
          verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
          ) {
            Text("主题色", style = MochiTheme.textStyles.body.copy(fontWeight = FontWeight.Medium), color = scheme.onSurface)
            Text(prefs.themeSeed.labelZh, style = MochiTheme.textStyles.footnote, color = scheme.onSurfaceVariant)
          }
          MochiThemeSeedStrip(prefs.themeSeed, { next -> reveal.revealOrChange { vm.setThemeSeed(next) } })
        }
        MochiHorizontalDivider(Modifier.padding(start = 16.dp))
        SwitchSetting("液态玻璃", prefs.mochiGlass) {
          if (it) confirmGlass = true else reveal.revealOrChange { vm.setMochiGlass(false) }
        }
      }
    }
  }
  if (confirmGlass) {
    LiquidGlassConfirmDialog(
      onDismiss = { confirmGlass = false },
      onConfirm = {
        confirmGlass = false
        reveal.revealOrChange { vm.setMochiGlass(true) }
      }
    )
  }
}

@Composable
internal fun ConnectionPage(
  s: ConnectionUiState,
  vm: ConnectionViewModel,
  hub: HubViewModel,
  configured: Boolean,
  back: Boolean = configured
) {
  val scheme = MochiTheme.colorScheme
  var confirm by remember { mutableStateOf(false) }
  val canSubmit = !s.busy && s.hubUrl.isNotBlank() && (s.connectedWithSession || s.secret.isNotBlank())
  val brand = stringResource(R.string.app_name)
  Page(
    if (configured) "Hub 连接" else "连接$brand",
    back = back,
    actions = {
      MochiBarButton("保存", { vm.save(hub::onConnectionChanged) }, enabled = canSubmit, navId = "save")
    }
  ) {
    item {
      MochiListSection(header = "服务器凭据", footer = "连接地址与密钥仅保存在本机加密存储中。") {
        Column(
          modifier = Modifier.fillMaxWidth().padding(14.dp),
          verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
          Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Hub 地址", style = MochiTheme.textStyles.footnote, color = scheme.onSurfaceVariant)
            MochiTextField(s.hubUrl, vm::updateUrl, placeholder = "https://hub.example.com", enabled = !s.saving)
          }
          Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("连接密钥", style = MochiTheme.textStyles.footnote, color = scheme.onSurfaceVariant)
            MochiTextField(
              s.secret,
              vm::updateSecret,
              secure = true,
              enabled = !s.saving,
              placeholder = if (s.connectedWithSession) "已使用设备会话" else "输入密钥"
            )
          }
        }
      }
    }
    item {
      MochiListSection(
        header = "连接选项",
        footer = if (s.allowInsecureHttp) "远程 HTTP 无法保护传输中的数据。" else null
      ) {
        SwitchSetting("允许远程 HTTP", s.allowInsecureHttp, enabled = !s.saving, change = vm::updateAllowInsecureHttp)
        MochiListRow("测试连接", loading = s.testing, enabled = canSubmit, onClick = { vm.testConnection() })
      }
    }
    s.message?.let { msg ->
      item {
        MochiListCard(modifier = Modifier.fillMaxWidth()) {
          Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
          ) {
            MochiLucideIcon("info", size = 18.dp, tint = scheme.primary)
            Text(msg, style = MochiTheme.textStyles.subhead, color = scheme.onSurface)
          }
        }
      }
    }
    if (configured) item {
      MochiListSection(header = "危险操作") {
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
  val scheme = MochiTheme.colorScheme
  val s by vm.state.collectAsStateWithLifecycle()
  val context = LocalContext.current
  val uri = LocalUriHandler.current
  val info = s.info
  val idle = !s.checking && !s.downloading
  val channelLabel = if (s.channel == "preview") "预发布版" else "稳定版"
  Page("版本与更新", back = back) {
    item {
      MochiListCard(modifier = Modifier.fillMaxWidth()) {
        Row(
          modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 16.dp),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(14.dp)
        ) {
          Box(
            modifier = Modifier
              .size(48.dp)
              .clip(MochiRoundedRectangle(14.dp))
              .background(scheme.primary.copy(alpha = if (scheme.isDark) 0.22f else 0.12f)),
            contentAlignment = Alignment.Center
          ) {
            MochiLucideIcon("sparkles", size = 24.dp, tint = scheme.primary)
          }
          Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
              stringResource(R.string.app_name),
              style = MochiTheme.textStyles.titleMedium.copy(fontWeight = FontWeight.SemiBold),
              color = scheme.onSurface
            )
            Row(
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              Text(
                "v${s.currentVersion}",
                style = MochiTheme.textStyles.subhead.copy(fontFeatureSettings = "tnum"),
                color = scheme.onSurfaceVariant
              )
              MochiCompactTag(
                text = s.installedChannel?.let { if (it == "preview") "预发布" else "正式版" } ?: channelLabel,
                contentColor = scheme.primary,
                containerColor = scheme.primary.copy(alpha = if (scheme.isDark) 0.18f else 0.12f)
              )
            }
          }
          if (info?.available == true) {
            MochiStatusPill("有更新", MochiSemantic.positive(scheme.isDark))
          }
        }
      }
    }
    item {
      MochiListSection(
        header = "更新设置",
        footer = s.message ?: if (s.channel == "preview") "检查预发布版和正式版。" else "只检查正式版，预发布版需切换通道。"
      ) {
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
      MochiListSection(header = "发现新版本 ${info.latestVersion}", footer = if (info.latestChannel == "preview") "预发布版" else "正式版") {
        when {
          s.downloading -> {
            Column(
              modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
              verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
              ) {
                Text("正在下载更新", style = MochiTheme.textStyles.subhead, color = scheme.onSurface)
                Text(
                  s.progress?.let { "${(it * 100).toInt()}%" } ?: "…",
                  style = MochiTheme.textStyles.subhead.copy(fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum"),
                  color = scheme.primary
                )
              }
              MochiProgressBar(
                progress = (s.progress ?: 0f).coerceIn(0f, 1f),
                modifier = Modifier.fillMaxWidth(),
                color = scheme.primary,
                height = 6.dp
              )
            }
            MochiListRow("取消下载", destructive = true, onClick = vm::cancelDownload)
          }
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
      MochiListSection(header = "更多信息") {
        Link("更新说明") {
          uri.openUri(info?.notesUrl ?: info?.releaseUrl ?: "https://github.com/IGNGserver/jiran-monitor/releases")
        }
        Link("项目主页") { uri.openUri("https://github.com/IGNGserver/jiran-monitor") }
      }
    }
  }
}
