package com.igng.tokenmonitor.android.ui.components

import androidx.compose.material3.MaterialTheme
import com.igng.tokenmonitor.android.ui.theme.*
import com.igng.tokenmonitor.android.ui.components.Symbols
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import androidx.compose.material3.Text
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.igng.tokenmonitor.android.data.model.LimitProviderDto
import com.igng.tokenmonitor.android.data.model.LimitWindowDto
import com.igng.tokenmonitor.android.data.model.LimitsDto
import com.igng.tokenmonitor.android.ui.theme.GroupShapes
import com.igng.tokenmonitor.android.ui.theme.Space
import java.util.Locale
import kotlin.math.min

private val providerLabels = mapOf(
  "claude" to "Claude",
  "codex" to "Codex",
  "cursor" to "Cursor",
  "antigravity" to "Antigravity",
  "opencode" to "OpenCode",
  "deepseek" to "DeepSeek",
  "minimax" to "MiniMax",
  "mimo" to "MiMo",
  "grok" to "Grok",
  "copilot" to "Copilot",
  "kiro" to "Kiro",
  "zai" to "Z.ai",
  "zaiteam" to "Z.ai Team",
  "volcengine" to "Volcengine",
  "qoder" to "Qoder",
  "openrouter" to "OpenRouter",
  "kimi" to "Kimi",
  "ollama" to "Ollama"
)

fun providerDisplayName(id: String): String =
  providerLabels[id.lowercase(Locale.US)] ?: id.replaceFirstChar {
    if (it.isLowerCase()) it.titlecase(Locale.getDefault()) else it.toString()
  }

@Composable
private fun rememberExpandedKeysSaver(): androidx.compose.runtime.saveable.Saver<Set<String>, Any> =
  remember {
    androidx.compose.runtime.saveable.listSaver<Set<String>, String>(
      save = { it.toList() },
      restore = { it.toSet() }
    )
  }
fun windowKindLabel(kind: String): String = when (kind.lowercase(Locale.US)) {
  "session" -> "会话"
  "weekly" -> "每周"
  "billing" -> "账期"
  // The shared schema also has `named` (a labelled allowance) and `credits`;
  // without these the row printed the raw English enum token.
  "named" -> "额度"
  "credits" -> "积分"
  else -> kind
}

/**
 * The identity of one limit-account row.
 *
 * `accountKey` is the Hub's stable identity and is preferred. When an account
 * has none, every identity field it *does* carry is folded in; only as a last
 * resort is the row's index used, and that index is deliberately kept out of the
 * stable part so a reorder does not change the row's identity. The old fallback
 * put the index in the middle of the string, so a refresh that inserted, removed
 * or reordered an account renamed every row after it and silently collapsed the
 * one the user had expanded.
 *
 * Pure and free of Compose types, so the JVM suite can pin it.
 */
internal fun limitRowIdentity(provider: LimitProviderDto, index: Int): String {
  val accountKey = provider.accountKey?.takeIf { it.isNotBlank() }
  if (accountKey != null) return "key:$accountKey"
  val providerId = provider.provider.trim().lowercase(Locale.US)
  // Fields that actually distinguish two accounts of the same provider. When one
  // exists the index is deliberately excluded, so a reorder cannot rename the row.
  val fields = listOf(
    provider.accountEmail,
    provider.accountLabel,
    provider.accountName,
    provider.workspaceKind,
    provider.plan
  ).mapNotNull { it?.takeIf { value -> value.isNotBlank() } }
  if (fields.isEmpty()) return "row:$providerId#$index"
  return "row:$providerId|" + fields.joinToString("|")
}

/**
 * Every metered window of one account, in the order the Hub sent it.
 *
 * Deliberately unbounded: an account can carry more than the three cadences the
 * old row showed (Antigravity bills several models, each with a session and a
 * weekly window). Truncating here hides quota the user is about to run out of,
 * so the list length follows the payload rather than the layout.
 *
 * Pure and Compose-free so the JVM suite can pin the "no truncation" property.
 */
internal fun meteredLimitWindows(provider: LimitProviderDto): List<LimitWindowDto> =
  provider.windows.filter { window -> window.showMeter && windowUsedPercent(window) != null }

internal data class LimitWindowGroup(val title: String, val items: List<LimitWindowDto>)

internal data class GroupedLimitWindows(
  val groups: List<LimitWindowGroup>,
  val ungrouped: List<LimitWindowDto>
)

private val antigravityCadenceSuffix = Regex("""\s+(?:5-hour|weekly)$""", RegexOption.IGNORE_CASE)

/**
 * Antigravity reports one session + one weekly window per model, so a flat list
 * reads as six identical bars. The desktop renderer groups them by the label
 * prefix ("Gemini 3 Pro", "Claude Sonnet", …); this is the same rule, so both
 * surfaces describe the same account the same way. Returns `null` when nothing
 * carries a cadence suffix, which keeps every other provider on the flat layout.
 */
internal fun groupAntigravityWindows(windows: List<LimitWindowDto>): GroupedLimitWindows? {
  val groups = linkedMapOf<String, MutableList<LimitWindowDto>>()
  val ungrouped = mutableListOf<LimitWindowDto>()
  for (window in windows) {
    val label = window.label?.trim().orEmpty()
    val match = antigravityCadenceSuffix.find(label)
    val kind = window.kind.lowercase(Locale.US)
    if ((kind == "session" || kind == "weekly") && match != null) {
      val title = label.removeRange(match.range).trim().ifBlank { "General" }
      // The cadence moves into the group header, so the bar itself only needs to
      // say which window it is — the same substitution the desktop renderer makes.
      groups.getOrPut(title) { mutableListOf() } += window.copy(label = windowKindLabel(kind))
    } else {
      ungrouped += window
    }
  }
  if (groups.isEmpty()) return null
  return GroupedLimitWindows(
    groups = groups.map { (title, items) -> LimitWindowGroup(title, items.toList()) },
    ungrouped = ungrouped.toList()
  )
}

/**
 * Orders limit accounts by urgency so alert/status views always surface broken
 * credentials and nearly-spent windows first. Pure and Compose-free for JVM tests.
 */
internal fun sortLimitProvidersByUrgency(providers: List<LimitProviderDto>): List<LimitProviderDto> {
  fun priority(provider: LimitProviderDto): Pair<Int, Double> {
    val status = provider.status?.trim()?.lowercase(Locale.US)
    if (status == "unauthorized") return 0 to -1.0
    if (status == "unavailable" || status == "error" || status == "ratelimited" || status == "sourceratelimited") {
      return 1 to -1.0
    }
    if (status == "notconfigured") return 7 to 101.0
    val used = meteredLimitWindows(provider).mapNotNull { windowUsedPercent(it) }.maxOrNull()
    val remaining = used?.let { (100.0 - it).coerceIn(0.0, 100.0) }
    return when {
      remaining == null -> 6 to 101.0
      remaining <= 0.0 -> 2 to remaining
      remaining < 20.0 -> 3 to remaining
      remaining < 50.0 -> 4 to remaining
      else -> 5 to remaining
    }
  }
  return providers.withIndex()
    .sortedWith(
      compareBy<IndexedValue<LimitProviderDto>>(
        { priority(it.value).first },
        { priority(it.value).second },
        { it.index }
      )
    )
    .map { it.value }
}

fun findUrgentLimit(limits: LimitsDto?): Pair<LimitProviderDto, Double>? {
  val providers = limits?.providers.orEmpty()
  // First priority: check for abnormal account/credential statuses
  for (provider in providers) {
    val status = provider.status?.trim()?.lowercase(Locale.US)
    if (status == "unauthorized") {
      return Pair(provider, -1.0)
    }
  }
  for (provider in providers) {
    val status = provider.status?.trim()?.lowercase(Locale.US)
    if (status == "unavailable" || status == "error" || status == "ratelimited" || status == "sourceratelimited") {
      return Pair(provider, -2.0)
    }
  }

  // Second priority: check for low/exhausted quota
  var mostUrgent: Pair<LimitProviderDto, Double>? = null
  for (provider in providers) {
    val meterWindows = meteredLimitWindows(provider)
    val headlineUsed = meterWindows.mapNotNull { windowUsedPercent(it) }.maxOrNull() ?: continue
    val remaining = (100.0 - headlineUsed).coerceIn(0.0, 100.0)
    if (remaining <= 25.0) {
      if (mostUrgent == null || remaining < mostUrgent.second) {
        mostUrgent = Pair(provider, remaining)
      }
    }
  }
  return mostUrgent
}

@Composable
fun UrgentLimitAlertBar(
  provider: LimitProviderDto,
  remainingPercent: Double,
  onClick: () -> Unit,
  modifier: Modifier = Modifier
) {
  val colors = MaterialTheme.colorScheme
  val interaction = remember { MutableInteractionSource() }
  val pressed by interaction.collectIsPressedAsState()
  val hovered = rememberHover(interaction)
  val isUnauthorized = remainingPercent == -1.0
  val isFetchError = remainingPercent == -2.0
  val isExhausted = remainingPercent == 0.0
  val isDanger = isUnauthorized || isExhausted
  val bg = if (isDanger) colors.errorContainer else colors.warningContainer
  // Subtle status surfaces require the `*_OnSubtle` foreground aliases to maintain
  // >= 4.5:1 WCAG AA contrast in light mode (base `warningForeground` is only 2.83:1).
  val fg = if (isDanger) colors.onErrorContainer else colors.onWarningContainer
  val text = when {
    isUnauthorized -> "${providerDisplayName(provider.provider)} 凭证已过期，无法获取额度"
    isFetchError -> {
      val status = provider.status?.trim()?.lowercase(Locale.US)
      if (status == "ratelimited" || status == "sourceratelimited") {
        "${providerDisplayName(provider.provider)} 服务商正在限流"
      } else {
        "${providerDisplayName(provider.provider)} 额度获取失败，无法连接服务商"
      }
    }
    isExhausted -> "${providerDisplayName(provider.provider)} 额度已用尽"
    else -> "${providerDisplayName(provider.provider)} 额度告急，仅剩 ${String.format(Locale.US, "%.0f%%", remainingPercent)}"
  }

  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val bannerShape = if (coui != null) com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.Card else GroupShapes.cardCorner
  Row(
    modifier
      .fillMaxWidth()
      .defaultMinSize(minHeight = TouchMin)
      .clip(bannerShape)
      .background(
        when {
          pressed && coui == null -> colors.surfaceContainerHighest
          hovered && coui == null -> colors.surfaceContainerHigh
          else -> bg
        }
      )
      .then(if (coui == null) Modifier.border(0.5.dp, fg.copy(alpha = 0.35f), bannerShape) else Modifier)
      .actionable(
        interaction = interaction,
        onClick = onClick,
        role = Role.Button,
        focusShape = bannerShape
      )
      .padding(horizontal = Space.l, vertical = Space.s),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.SpaceBetween
  ) {
    Row(
      Modifier.weight(1f),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(Space.s)
    ) {
      Icon(
        painter = painterResource(Symbols.AlertBadge),
        contentDescription = null,
        tint = fg,
        modifier = Modifier.size(16.dp)
      )
      Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        fontWeight = FontWeight.SemiBold,
        color = fg,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis
      )
    }
    Spacer(Modifier.width(Space.s))
    Row(verticalAlignment = Alignment.CenterVertically) {
      Text(
        "查看",
        style = MaterialTheme.typography.bodySmall,
        fontWeight = FontWeight.SemiBold,
        color = fg
      )
      DisclosureChevron(tintOverride = fg)
    }
  }
}

@Composable
fun LimitsSection(
  limits: LimitsDto?,
  modifier: Modifier = Modifier,
  title: String = "AI 工具限额",
  includeAllProviders: Boolean = false,
  maxAccounts: Int? = null,
  prioritizeUrgent: Boolean = false,
  footerActionLabel: String? = null,
  onFooterAction: (() -> Unit)? = null
) {
  val selection = com.igng.tokenmonitor.android.ui.LocalQuotaSelection.current
  val split = selection != null && com.igng.tokenmonitor.android.ui.LocalPaneCount.current > 1
  val raw = limits?.providers.orEmpty()
  val filtered = if (includeAllProviders) {
    raw
  } else {
    raw.filter { provider ->
      provider.windows.any { it.showMeter && windowUsedPercent(it) != null } ||
        provider.balanceUsd != null ||
        provider.balance?.amount != null ||
        provider.resetCredits != null ||
        !provider.status.isNullOrBlank()
    }
  }
  val ordered = if (prioritizeUrgent) sortLimitProvidersByUrgency(filtered) else filtered
  val providers = if (maxAccounts != null) ordered.take(maxAccounts.coerceIn(1, 12)) else ordered
  if (providers.isEmpty()) return

  // Row expansion is presentation-only state, so it survives refresh frames.  A lone
  // account opens itself: with nothing to scan against, a collapsed row would hide the
  // entire payload of the section.
  //
  // `identityContent` names the *identity* of the provider list, not its instance: a
  // stats frame decodes a brand-new list every few seconds, and keying the effect on the
  // list object would re-run (and, via the effect below, close) the expanded rows on
  // every tick.
  val providerKeys = providers.mapIndexed { index, provider -> limitRowKey(provider, index) }
  val identityContent = providerKeys.joinToString("\u0000")
  // What the user has opened, kept across refresh frames *and* rotation: it is a
  // per-visit UI state, so it is saveable rather than merely remembered.
  var expandedKeys by rememberSaveable(stateSaver = rememberExpandedKeysSaver()) {
    mutableStateOf(
      if (providerKeys.size == 1) setOf(providerKeys.first()) else emptySet<String>()
    )
  }
  // Intersected, not reset, when the account set changes: a refresh that adds or drops a
  // provider closes the expanded rows that are *gone* while leaving the ones still on
  // screen open. With a stable identity a row that merely moved keeps its open state.
  LaunchedEffect(identityContent) {
    expandedKeys = expandedKeys.intersect(providerKeys.toSet())
  }

  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val subtitleText = limits?.updatedAt?.let { "更新 ${formatRelativeTime(it)}" } ?: "来自 Hub 聚合"
  Column(modifier = modifier.fillMaxWidth()) {
    if (coui != null) {
      CouiGroupTitleBar(
        title = title,
        trailingLabel = subtitleText,
        startInset = 16.dp,
        endInset = 8.dp
      )
    }
    RowGroup {
      if (coui == null) {
        Column(
          Modifier
            .fillMaxWidth()
            .padding(
              start = Space.l,
              end = Space.l,
              top = Space.m,
              bottom = Space.s
            )
        ) {
          SectionHeader(
            title = title,
            subtitle = subtitleText
          )
        }
      }
      providers.forEachIndexed { index, provider ->
        val key = limitRowKey(provider, index)
        val peers = providers.filter {
          it.provider.trim().equals(provider.provider.trim(), ignoreCase = true)
        }
        LimitAccountRow(
          provider = provider,
          peers = peers,
          expanded = !split && (key in expandedKeys || key == selection?.value),
          selected = split && key == (selection?.value?.takeIf { it in providerKeys } ?: providerKeys.first()),
          paired = split,
          dividerAbove = coui == null || index > 0,
          onToggle = {
            if (split) selection?.value = key
            else {
              val wasOpen = key in expandedKeys || key == selection?.value
              if (key == selection?.value) selection?.value = null
              expandedKeys = if (wasOpen) expandedKeys - key else expandedKeys + key
            }
          }
        )
      }
      if (onFooterAction != null && (footerActionLabel != null || ordered.size > providers.size)) {
        if (coui != null) {
          // Real ColorOS 17 Storage/Battery centered card-footer action ("查看全部").
          val footerInteraction = remember { MutableInteractionSource() }
          HorizontalDivider(
            modifier = Modifier.padding(horizontal = 16.dp),
            thickness = 0.5.dp,
            color = coui.hairlineDivider
          )
          Box(
            modifier = Modifier
              .fillMaxWidth()
              .heightIn(min = 48.dp)
              .actionable(
                interaction = footerInteraction,
                onClick = onFooterAction,
                role = Role.Button
              ),
            contentAlignment = Alignment.Center
          ) {
            Text(
              text = footerActionLabel ?: "查看全部 ${ordered.size} 个账号",
              style = MaterialTheme.typography.titleSmall.copy(
                fontSize = 14.5.sp,
                fontWeight = FontWeight.Medium
              ),
              color = coui.primaryText
            )
          }
        } else {
          DataRow(
            primary = footerActionLabel ?: "查看全部 ${ordered.size} 个账号",
            dividerAbove = true,
            disclosure = true,
            onClick = onFooterAction
          )
        }
      }
    }
  }
}

private fun limitRowKey(provider: LimitProviderDto, index: Int): String =
  limitRowIdentity(provider, index)

@Composable
private fun LimitAccountRow(
  provider: LimitProviderDto,
  peers: List<LimitProviderDto>,
  expanded: Boolean,
  selected: Boolean,
  paired: Boolean,
  dividerAbove: Boolean,
  onToggle: () -> Unit
) {
  val colors = MaterialTheme.colorScheme
  val displayName = limitAccountDisplayName(provider, peers)
  val meta = buildList {
    add(providerDisplayName(provider.provider))
    limitPlanLabel(provider).takeIf { it.isNotBlank() }?.let { add(it) }
    provider.accountEmail
      ?.takeIf { it.isNotBlank() && it != displayName }
      ?.let { add(it) }
  }.joinToString(" · ")

  // `showMeter == false` means the account deliberately hides the window;
  // `windowUsedPercent == null` means the provider never told us.  Those are
  // different facts and stay different here.
  val meterWindows = meteredLimitWindows(provider)
  val headlineUsed = meterWindows.mapNotNull { windowUsedPercent(it) }.maxOrNull()
  val headlineRemaining = headlineUsed?.let { (100.0 - it).coerceIn(0.0, 100.0) }
  val status = limitStatus(headlineRemaining, provider.status)
  val balanceLines = limitBalanceLines(provider)

  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  Column(Modifier.fillMaxWidth()) {
    DataRow(
      primary = displayName,
      selected = selected,
      secondary = meta.ifBlank { null },
      tertiary = balanceLines.firstOrNull(),
      leading = { ClientMonogram(provider.provider, size = 32.dp) },
      dividerAbove = dividerAbove,
      trailingPrimary = if (coui == null) headlineRemaining?.let { String.format(Locale.US, "%.0f%%", it) } else null,
      trailingSecondary = if (coui == null && headlineRemaining != null) "剩余" else null,
      trailing = {
        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(Space.xs)
        ) {
          if (coui != null) {
            Column(
              horizontalAlignment = Alignment.End,
              verticalArrangement = Arrangement.spacedBy(3.dp)
            ) {
              LimitStatusChip(status)
              if (headlineRemaining != null) {
                Text(
                  text = "剩余 " + String.format(Locale.US, "%.0f%%", headlineRemaining),
                  style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = "tnum"),
                  color = coui.labelSecondary,
                  maxLines = 1
                )
              }
            }
          } else {
            LimitStatusChip(status)
          }
          if (!paired) LimitExpander(expanded)
        }
      },
      onClick = onToggle
    )
    AnimatedVisibility(
      visible = expanded,
      enter = expandVertically(
        animationSpec = spatialMotion()
      ) + fadeIn(contentMotion()),
      exit = shrinkVertically(
        animationSpec = spatialMotion()
      ) + fadeOut(contentMotion())
    ) {
      val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
      if (coui != null) {
        val innerBg = if (coui.isDark) Color(0x14FFFFFF) else Color(0xFFF5F5F5)
        Box(
          Modifier
            .fillMaxWidth()
            .padding(start = 12.dp, end = 12.dp, bottom = 12.dp)
            .clip(com.igng.tokenmonitor.android.ui.theme.coui.CouiShapes.InnerTile)
            .background(innerBg)
        ) {
          AccountLimitDetailsBody(
            provider = provider,
            modifier = Modifier
              .fillMaxWidth()
              .padding(horizontal = 14.dp, vertical = 12.dp)
          )
        }
      } else {
        AccountLimitDetailsBody(
          provider = provider,
          modifier = Modifier
            .fillMaxWidth()
            .background(colors.surfaceContainerHighest)
            .padding(
              start = Space.l,
              end = Space.l,
              top = Space.s,
              bottom = Space.m
            )
        )
      }
    }
  }
}

/**
 * Embedded quota breakdown for a single account without an enclosing card surface,
 * shared by [LimitAccountRow] and [com.igng.tokenmonitor.android.ui.more.AccountsScreen]
 * so account cards never nest a second card inside themselves.
 */
@Composable
fun AccountLimitDetailsBody(
  provider: LimitProviderDto,
  modifier: Modifier = Modifier
) {
  val colors = MaterialTheme.colorScheme
  val meterWindows = meteredLimitWindows(provider)
  val unavailableWindows = provider.windows.filter { it.showMeter && windowUsedPercent(it) == null }
  val balanceLines = limitBalanceLines(provider)

  Column(
    modifier = modifier.fillMaxWidth(),
    verticalArrangement = Arrangement.spacedBy(Space.m)
  ) {
    balanceLines.forEach { line ->
      Text(
        line,
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
    }

    // Every metered window is rendered, not just the first three: an account
    // with more cadences than that used to hide the rest behind the fold.
    val groupedWindows = if (provider.provider.trim().equals("antigravity", ignoreCase = true)) {
      groupAntigravityWindows(meterWindows)
    } else {
      null
    }
    if (groupedWindows != null) {
      groupedWindows.groups.forEach { group ->
        LimitWindowGroupBlock(group.title, group.items)
      }
      groupedWindows.ungrouped.forEach { window ->
        LimitWindowBar(window)
      }
    } else {
      meterWindows.forEach { window ->
        LimitWindowBar(window)
      }
    }

    val unavailableLabels = unavailableWindows
      .map { window -> window.label?.takeIf { it.isNotBlank() } ?: windowKindLabel(window.kind) }
      .distinct()
      .joinToString("、")
    if (unavailableLabels.isNotBlank()) {
      Text(
        "$unavailableLabels · 未知",
        style = MaterialTheme.typography.bodySmall,
        color = colors.onSurfaceVariant
      )
    }

    provider.windows
      .mapNotNull { window -> window.detail?.takeIf { it.isNotBlank() } }
      .distinct()
      .forEach { detail ->
        Text(
          detail,
          style = MaterialTheme.typography.labelSmall,
          color = colors.onSurfaceVariant,
          maxLines = 2,
          overflow = TextOverflow.Ellipsis
        )
      }
  }
}

/**
 * One model's cadence pair (session + weekly) under its own caption. Antigravity
 * accounts report these per model; without the caption the bars are anonymous.
 */
@Composable
private fun LimitWindowGroupBlock(
  title: String,
  windows: List<LimitWindowDto>
) {
  val colors = MaterialTheme.colorScheme
  Column(verticalArrangement = Arrangement.spacedBy(Space.s)) {
    Text(
      title,
      style = MaterialTheme.typography.bodySmall,
      fontWeight = FontWeight.SemiBold,
      color = colors.onSurfaceVariant
    )
    Column(verticalArrangement = Arrangement.spacedBy(Space.m)) {
      windows.forEach { window ->
        LimitWindowBar(window)
      }
    }
  }
}

private fun limitBalanceLines(provider: LimitProviderDto): List<String> = buildList {
  provider.balanceUsd?.let { add("USD 余额 " + formatMoneyAmount(it, "USD")) }
  provider.balance?.let { balance ->
    balance.amount?.let { amount ->
      add("余额 " + formatMoneyAmount(amount, balance.currency))
    }
    balance.todaySpend?.let { spend ->
      add("今日消耗 " + formatMoneyAmount(spend, balance.currency))
    }
    balance.weekSpend?.let { spend ->
      add("本周消耗 " + formatMoneyAmount(spend, balance.currency))
    }
    balance.monthSpend?.let { spend ->
      add("本月消耗 " + formatMoneyAmount(spend, balance.currency))
    }
    balance.allTimeSpend?.let { spend ->
      add("累计消耗 " + formatMoneyAmount(spend, balance.currency))
    }
  }
  val credits = provider.resetCredits
  if (credits != null) {
    val available = credits.availableCount ?: credits.available ?: credits.remaining
    val total = credits.totalCount ?: credits.total ?: credits.limit
    if (available != null || total != null) {
      val body = buildString {
        if (available != null) append(available.toInt())
        if (total != null) {
          if (isNotEmpty()) append(" / ")
          append(total.toInt())
        }
      }
      add("重置额度 $body")
    }
  }
}

// ─── Utilisation ────────────────────────────────────────────────────────────

@Composable
private fun LimitWindowBar(
  window: LimitWindowDto,
  modifier: Modifier = Modifier
) {
  val colors = MaterialTheme.colorScheme
  val used = windowUsedPercent(window) ?: return
  val remaining = (100.0 - used).coerceIn(0.0, 100.0)
  val status = limitStatus(remaining)
  val fill by animateColorAsState(
    targetValue = status.accent,
    animationSpec = contentMotion(),
    label = "limitBarFill"
  )
  val fraction = animateGrowFraction(
    target = (remaining / 100f).toFloat()
  )

  Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
    Row(
      Modifier.fillMaxWidth(),
      horizontalArrangement = Arrangement.SpaceBetween,
      verticalAlignment = Alignment.CenterVertically
    ) {
      Column(Modifier.weight(1f)) {
        Text(
          buildString {
            append(window.label?.takeIf { it.isNotBlank() } ?: windowKindLabel(window.kind))
            if (window.metric?.equals("credits", ignoreCase = true) == true) append(" · 积分")
          },
          style = MaterialTheme.typography.bodyMedium,
          color = colors.onSurface,
          maxLines = 1,
          overflow = TextOverflow.Ellipsis
        )
        window.resetsAt?.let {
          Text(
            "重置 ${formatRelativeTime(it)}",
            style = MaterialTheme.typography.labelSmall,
            color = colors.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis
          )
        }
      }
      Spacer(Modifier.width(Space.m))
      Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.xs)
      ) {
        Text(
          "剩余 " + String.format(Locale.US, "%.0f%%", remaining),
          style = MaterialTheme.typography.bodyMedium,
          fontWeight = FontWeight.SemiBold,
          color = status.accent,
          maxLines = 1
        )
        Text(
          status.label,
          style = MaterialTheme.typography.labelSmall,
          color = status.accent,
          maxLines = 1
        )
      }
    }
    QuotaBar(fraction = fraction, color = fill)
  }
}

@Composable
private fun QuotaBar(
  fraction: Float,
  color: Color,
  modifier: Modifier = Modifier
) {
  val clamped = fraction.coerceIn(0f, 1f)
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  if (coui != null) {
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.TIRAMISU) {
      com.igng.tokenmonitor.android.ui.theme.coui.CouiKitProgressBar(
        fraction = clamped,
        coui = coui,
        modifier = modifier,
        color = color,
        thickness = 8.dp
      )
    } else {
      androidx.compose.foundation.Canvas(modifier.fillMaxWidth().height(8.dp).clip(androidx.compose.foundation.shape.CircleShape)) {
        val radius = androidx.compose.ui.geometry.CornerRadius(size.height / 2f, size.height / 2f)
        drawRoundRect(color = coui.container8, cornerRadius = radius)
        if (clamped > 0f) {
          drawRoundRect(
            color = color,
            size = androidx.compose.ui.geometry.Size(size.width * clamped, size.height),
            cornerRadius = radius
          )
        }
      }
    }
    return
  }
  androidx.compose.material3.LinearProgressIndicator(
    progress = { clamped },
    modifier = modifier.fillMaxWidth().height(8.dp),
    color = color, trackColor = MaterialTheme.colorScheme.surfaceContainerHighest
  )
}

@Composable
private fun limitStatus(remainingPercent: Double?, providerStatus: String? = null): LimitStatus {
  val colors = MaterialTheme.colorScheme
  val normalizedStatus = providerStatus?.trim()?.lowercase(Locale.US)
  if (normalizedStatus == "unauthorized") {
    return LimitStatus(
      label = "凭证失效",
      accent = colors.error,
      onSubtle = colors.onErrorContainer,
      tint = colors.errorContainer
    )
  }
  if (normalizedStatus == "ratelimited" || normalizedStatus == "sourceratelimited") {
    return LimitStatus(
      label = "限流中",
      accent = colors.warning,
      onSubtle = colors.onWarningContainer,
      tint = colors.warningContainer
    )
  }
  if (normalizedStatus == "unavailable" || normalizedStatus == "error") {
    return LimitStatus(
      label = "获取失败",
      accent = colors.warning,
      onSubtle = colors.onWarningContainer,
      tint = colors.warningContainer
    )
  }
  if (normalizedStatus == "notconfigured") {
    return LimitStatus(
      label = "未配置",
      accent = colors.onSurfaceVariant,
      onSubtle = colors.onSurfaceVariant,
      tint = colors.onSurfaceVariant.copy(alpha = 0.14f)
    )
  }
  return when (limitRemainingTone(remainingPercent)) {
    LimitRemainingTone.Unknown -> LimitStatus(
      label = "未知",
      accent = colors.onSurfaceVariant,
      onSubtle = colors.onSurfaceVariant,
      tint = colors.onSurfaceVariant.copy(alpha = 0.14f)
    )
    LimitRemainingTone.Ok -> LimitStatus(
      label = "充裕",
      accent = colors.success,
      onSubtle = colors.onSuccessContainer,
      tint = colors.successContainer
    )
    LimitRemainingTone.Warn -> LimitStatus(
      label = "接近上限",
      accent = colors.warning,
      onSubtle = colors.onWarningContainer,
      tint = colors.warningContainer
    )
    LimitRemainingTone.Critical -> if ((remainingPercent ?: 0.0) <= 0.0) {
      LimitStatus(
        label = "已用尽",
        accent = colors.error,
        onSubtle = colors.onErrorContainer,
        tint = colors.errorContainer
      )
    } else {
      LimitStatus(
        label = "即将用尽",
        accent = colors.warning,
        onSubtle = colors.onWarningContainer,
        tint = colors.warningContainer
      )
    }
  }
}

private class LimitStatus(
  val label: String,
  val accent: Color,
  val onSubtle: Color,
  val tint: Color
)

/** Tinted badge carrying the status *word* next to its colour. */
@Composable
private fun LimitStatusChip(status: LimitStatus, modifier: Modifier = Modifier) {
  val fg by animateColorAsState(
    targetValue = status.onSubtle,
    animationSpec = contentMotion(),
    label = "limitChipFg"
  )
  val tint by animateColorAsState(
    targetValue = status.tint,
    animationSpec = contentMotion(),
    label = "limitChipTint"
  )
  val isCoui = com.igng.tokenmonitor.android.ui.theme.coui.LocalIsCouiStyle.current
  val chipShape = if (isCoui) androidx.compose.foundation.shape.CircleShape else GroupShapes.controlCorner
  Row(
    modifier
      .clip(chipShape)
      .background(tint)
      .then(if (!isCoui) Modifier.border(0.5.dp, fg.copy(alpha = 0.35f), chipShape) else Modifier)
      .padding(horizontal = if (isCoui) 9.dp else Space.s, vertical = if (isCoui) 3.dp else Space.xxs),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(Space.xs)
  ) {
    Box(
      Modifier
        .size(6.dp)
        .clip(if (isCoui) androidx.compose.foundation.shape.CircleShape else GroupShapes.smallCorner)
        .background(fg)
    )
    Text(
      status.label,
      style = MaterialTheme.typography.labelSmall,
      fontWeight = FontWeight.SemiBold,
      color = fg,
      maxLines = 1
    )
  }
}

@Composable
private fun LimitExpander(expanded: Boolean, modifier: Modifier = Modifier) {
  val coui = com.igng.tokenmonitor.android.ui.theme.coui.LocalCouiColors.current
  val colors = MaterialTheme.colorScheme
  val rotation by animateFloatAsState(
    targetValue = if (expanded) 180f else 0f,
    animationSpec = contentMotion(),
    label = "limitExpander"
  )
  Icon(
    painter = painterResource(Symbols.ChevronDown),
    contentDescription = if (expanded) "收起账户明细" else "展开账户明细",
    modifier = modifier
      .size(if (coui != null) 18.dp else 20.dp)
      .rotate(rotation),
    tint = when {
      coui != null && coui.isDark -> Color(0x4DFFFFFF)
      coui != null -> Color(0x42000000)
      else -> colors.onSurfaceVariant
    }
  )
}

enum class LimitRemainingTone { Ok, Warn, Critical, Unknown }

/** Desktop-aligned remaining thresholds: <20 critical, <50 warn. */
fun limitRemainingTone(remainingPercent: Double?): LimitRemainingTone {
  if (remainingPercent == null || remainingPercent.isNaN()) return LimitRemainingTone.Unknown
  val value = remainingPercent
  return when {
    value < 20.0 -> LimitRemainingTone.Critical
    value < 50.0 -> LimitRemainingTone.Warn
    else -> LimitRemainingTone.Ok
  }
}

fun windowUsedPercent(window: LimitWindowDto): Double? {
  window.usedPercent?.let { return it.coerceIn(0.0, 100.0) }
  val used = window.used
  val limit = window.limit
  if (used != null && limit != null && limit > 0) {
    return min(100.0, (used / limit) * 100.0)
  }
  window.remainingPercent?.let { return (100.0 - it).coerceIn(0.0, 100.0) }
  return null
}
