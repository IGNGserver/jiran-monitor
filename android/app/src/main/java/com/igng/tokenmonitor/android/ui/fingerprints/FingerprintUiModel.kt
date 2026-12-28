package com.igng.tokenmonitor.android.ui.fingerprints

import com.igng.tokenmonitor.android.data.model.FingerprintAlertDto
import com.igng.tokenmonitor.android.data.model.FingerprintChannelDto
import com.igng.tokenmonitor.android.data.model.FingerprintCredentialDto
import com.igng.tokenmonitor.android.data.model.FingerprintObservedModelDto
import com.igng.tokenmonitor.android.data.model.FingerprintInsightsDto
import com.igng.tokenmonitor.android.data.model.FingerprintOptionsDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileCreateRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfilePatchRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintRecipeDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintStatusDto
import com.igng.tokenmonitor.android.data.model.HubAuthorizationDto
import java.net.URI
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/**
 * Compose-free state, reducers and label helpers for Hub model fingerprints.
 *
 * Secrets never live in this file: a draft contains only non-secret fields and
 * a write-only API key is passed directly to the ViewModel when submitting.
 */

enum class FingerprintAlertTab(val label: String, val apiState: String) {
  NeedsAttention("待关注", "open"),
  Acknowledged("已确认", "acknowledged"),
  Resolved("已解决", "resolved")
}

data class FingerprintAlertQuery(
  val tab: FingerprintAlertTab = FingerprintAlertTab.NeedsAttention,
  val severity: String? = null,
  val profileId: String? = null,
  val family: String? = null,
  val from: String? = null,
  val to: String? = null
)

data class FingerprintRunFilter(
  val profileId: String? = null,
  val source: String? = null,
  val state: String? = null,
  val identity: String? = null,
  val behavior: String? = null,
  val operationId: String? = null,
  val from: String? = null,
  val to: String? = null,
  val limit: Int? = null
)

data class FingerprintProfileDraft(
  val name: String = "",
  val baseUrl: String = "",
  val protocol: String = "openai_responses",
  val requestedModel: String = "",
  val expectedModel: String = "",
  val expectedTouched: Boolean = false,
  val aliasesText: String = "",
  val recipeId: String = "identity_v1",
  val preset: String = "standard",
  val outputCap: Int = 128,
  val allowPrivateNetwork: Boolean = false
)

data class FingerprintPlan(
  val requests: Int,
  val maxOutputUnits: Int
) {
  val mayIncurCharges: Boolean get() = requests > 0
  fun summary(): String = "$requests 次请求 · 最多 $maxOutputUnits 输出单位 · 可能产生费用"
}

data class FingerprintScheduleCost(
  val callsPerRun: Int,
  val unitsPerRun: Int,
  val runsPerDay: Double,
  val callsPerDay: Double,
  val unitsPerDay: Double
) {
  fun summary(): String {
    val calls = formatWhole(callsPerDay)
    val units = formatWhole(unitsPerDay)
    return "每次 ${callsPerRun} 次请求 / 最多 $unitsPerRun 输出单位 · 每天最坏 $calls 次请求 / $units 输出单位"
  }

  private fun formatWhole(value: Double): String =
    if (value == value.toLong().toDouble()) value.toLong().toString()
    else String.format(Locale.US, "%.1f", value)
}

data class FingerprintEditorState(
  val profileId: String? = null,
  val baseRevision: Long? = null,
  val pendingProfileId: String = "",
  val draft: FingerprintProfileDraft = FingerprintProfileDraft(),
  val busy: Boolean = false,
  val error: String? = null,
  val errorCode: String? = null,
  val retryAfterSeconds: Int? = null
)

data class FingerprintScheduleDialogState(
  val profileId: String = "",
  val baseRevision: Long,
  val enabled: Boolean = false,
  val intervalMinutes: Int = 1440,
  val busy: Boolean = false,
  val error: String? = null,
  val errorCode: String? = null,
  val retryAfterSeconds: Int? = null
)

data class FingerprintRunConfirmationState(
  val profileId: String = "",
  val baseRevision: Long = 0,
  val acceptedPlanVersion: String = "",
  val operationId: String = "",
  val plannedRequests: Int = 0,
  val maxOutputUnits: Int = 0,
  val busy: Boolean = false,
  val duplicate: Boolean = false,
  val error: String? = null,
  val errorCode: String? = null,
  val retryAfterSeconds: Int? = null
) {
  fun planSummary(): String = "$plannedRequests 次请求 · 最多 $maxOutputUnits 输出单位 · 可能产生费用"
}

internal fun fingerprintPercent(value: Double?, signed: Boolean = false): String {
  if (value == null || !value.isFinite()) return "—"
  val prefix = if (signed && value > 0) "+" else ""
  return prefix + String.format(Locale.ROOT, "%.1f%%", value * 100).replace(".0%", "%")
}

internal fun fingerprintRate(part: Int, total: Int): String {
  if (total <= 0 || part !in 0..total) return "—"
  return fingerprintPercent(part.toDouble() / total) + " · $part/$total"
}

internal fun fingerprintReview(value: String?) = when (value) {
  "consistent" -> "参考渠道最近一次检测与固定基准一致。"
  "not_checked" -> "本期没有固定基准后的参考渠道检测记录。"
  "inconclusive" -> "参考渠道最近一次检测证据不足，建议查看该批次详情。"
  "drift_candidate" -> "参考渠道最近一次检测已偏离固定基准。判断其他渠道前，请先复核基准。"
  "label_mismatch" -> "参考渠道最近返回的模型名称与配置不符，请先复核参考渠道。"
  else -> null
}

internal fun fingerprintExclusion(key: String?) = when (key) {
  "failed" -> "检测失败"
  "unavailable" -> "样本缺失或版本不符"
  "unscorable" -> "回答格式不符"
  "unstable" -> "重复题回答不一致"
  else -> null
}

internal fun fingerprintDifferences(tasks: List<Int>?) =
  tasks.orEmpty().filter { it in 1..6 }.takeIf { it.isNotEmpty() }?.let { "差异题号 · " + it.joinToString() }

internal fun fingerprintEvidence(row: FingerprintChannelDto): List<String> = buildList {
  val pair = row.patternEvidence
  if (pair != null) {
    add("两组交替答案分别出现 ${pair.first} 次和 ${pair.second} 次。")
    fingerprintDifferences(pair.differentTasks)?.let { add(it) }
  } else if (row.recipe == "comparison_v1" && row.alternating == null && row.runs > 0) {
    add("稳定批次未满 4 批，暂时无法判断是否交替。")
  }
  val excluded = row.excluded.orEmpty().mapNotNull { (key, count) ->
    if (count > 0) fingerprintExclusion(key)?.let { "$it × $count" } else null
  }
  if (excluded.isNotEmpty()) add("未计入答案统计的批次 · " + excluded.joinToString(" · "))
}

data class FingerprintUiState(
  val supported: Boolean = false,
  val status: FingerprintStatusDto? = null,
  val statusStale: Boolean = false,
  val options: FingerprintOptionsDto? = null,
  val insights: FingerprintInsightsDto? = null,
  val insightsError: String? = null,
  val profiles: List<FingerprintProfileDto> = emptyList(),
  val selectedProfileId: String? = null,
  val selectedProfile: FingerprintProfileDto? = null,
  val runs: List<FingerprintRunDto> = emptyList(),
  val runsNextCursor: String? = null,
  val runFilter: FingerprintRunFilter = FingerprintRunFilter(),
  val selectedRunId: String? = null,
  val selectedRunDetail: FingerprintRunResponseDto? = null,
  val alerts: List<FingerprintAlertDto> = emptyList(),
  val alertsNextCursor: String? = null,
  val alertQuery: FingerprintAlertQuery = FingerprintAlertQuery(),
  val selectedAlertId: String? = null,
  val selectedAlert: FingerprintAlertDto? = null,
  val loading: Boolean = false,
  val busy: Boolean = false,
  val stale: Boolean = false,
  val error: String? = null,
  val errorCode: String? = null,
  val retryAfterSeconds: Int? = null,
  val message: String? = null,
  val activeRunId: String? = null,
  val optionsLoading: Boolean = false,
  val statusLoading: Boolean = false,
  val profilesLoading: Boolean = false,
  val profileLoadingId: String? = null,
  val runsLoading: Boolean = false,
  val runDetailLoading: Boolean = false,
  val alertsLoading: Boolean = false,
  val alertLoadingId: String? = null,
  val cancellingRunIds: Set<String> = emptySet(),
  val mutatingProfileIds: Set<String> = emptySet(),
  val mutatingAlertIds: Set<String> = emptySet(),
  val editor: FingerprintEditorState? = null,
  val scheduleDialog: FingerprintScheduleDialogState? = null,
  val runConfirmation: FingerprintRunConfirmationState? = null,
  /** Monotonic counter that tells the screen to clear its transient write-only input. */
  val inputClearEpoch: Int = 0,
  val lastLoadedAt: String? = null
) {
  val alertFilter: FingerprintAlertQuery get() = alertQuery
  // Lists and status load independently. A successful page cannot clear a failed status check.
  val executionReady: Boolean get() = supported && !statusStale && status?.ready == true

  fun afterBackground(): FingerprintUiState = copy(
    insights = null,
    insightsError = null,
    stale = true,
    statusStale = true,
    optionsLoading = false,
    statusLoading = false,
    profilesLoading = false,
    profileLoadingId = null,
    runsLoading = false,
    runDetailLoading = false,
    alertsLoading = false,
    alertLoadingId = null,
    inputClearEpoch = inputClearEpoch + 1
  )

  fun profile(id: String?): FingerprintProfileDto? =
    id?.let { target -> profiles.firstOrNull { it.id == target } }

  fun alert(id: String?): FingerprintAlertDto? =
    id?.let { target -> alerts.firstOrNull { it.id == target } }

  fun selectedRun(): FingerprintRunDto? =
    selectedRunDetail?.run ?: selectedRunId?.let { id -> runs.firstOrNull { it.id == id } }
}

/**
 * Latest-request gate keyed by resource and connection generation.
 *
 * A response may only land when its generation still matches and no newer
 * request for the same resource has started. `reset()` is called on connection
 * change and on backgrounding so in-flight replies cannot repopulate state.
 */
internal class FingerprintRequestGuard {
  data class Ticket internal constructor(
    internal val resource: String,
    internal val generation: Long,
    internal val sequence: Long
  )

  private var nextSequence = 0L
  private val latest = mutableMapOf<String, Long>()

  fun begin(resource: String, generation: Long): Ticket {
    val ticket = Ticket(resource, generation, ++nextSequence)
    latest[resource] = ticket.sequence
    return ticket
  }

  fun accepts(ticket: Ticket, generation: Long): Boolean =
    ticket.generation == generation && latest[ticket.resource] == ticket.sequence

  fun invalidate(resource: String) {
    latest.remove(resource)
  }

  fun reset() {
    latest.clear()
  }
}

/** Absence or an unknown major version means unsupported. */
fun fingerprintCapabilitySupported(authorization: HubAuthorizationDto?): Boolean {
  if (authorization == null || !authorization.authenticated) return false
  val capabilities = authorization.capabilities
  return capabilities.hubModelFingerprints && capabilities.modelFingerprintVersion == 1
}

fun upsertFingerprintProfile(
  profiles: List<FingerprintProfileDto>,
  profile: FingerprintProfileDto?
): List<FingerprintProfileDto> {
  if (profile == null) return profiles
  val index = profiles.indexOfFirst { it.id == profile.id }
  if (index < 0) return listOf(profile) + profiles
  return profiles.toMutableList().also { it[index] = profile }
}

fun upsertFingerprintAlert(
  alerts: List<FingerprintAlertDto>,
  alert: FingerprintAlertDto?
): List<FingerprintAlertDto> {
  if (alert == null) return alerts
  val index = alerts.indexOfFirst { it.id == alert.id }
  if (index < 0) return listOf(alert) + alerts
  return alerts.toMutableList().also { it[index] = alert }
}

/**
 * Next cursor for the bounded profile-list page loop. An empty page, blank
 * cursor or a repeated cursor ends paging so a misbehaving Hub cannot loop us.
 */
fun nextFingerprintProfileCursor(
  items: List<FingerprintProfileDto>,
  nextCursor: String?,
  currentCursor: String?
): String? = nextCursor?.takeIf { cursor ->
  cursor.isNotBlank() && items.isNotEmpty() && cursor != currentCursor
}

fun mergeFingerprintStatus(
  previous: FingerprintStatusDto?,
  next: FingerprintStatusDto
): FingerprintStatusDto {
  if (previous == null || !next.unchanged) return next
  // `status.unchanged` repeats identical counts plus readiness fields. Preserve
  // the locally held revision/counts while still surfacing worker readiness.
  return previous.copy(
    asOf = next.asOf ?: previous.asOf,
    executionState = next.executionState.ifBlank { previous.executionState },
    blockedReason = next.blockedReason,
    ready = next.ready,
    workerReady = next.workerReady,
    dispatchEnabled = next.dispatchEnabled,
    keyringReady = next.keyringReady,
    unchanged = true
  )
}

fun newFingerprintDraft(options: FingerprintOptionsDto? = null): FingerprintProfileDraft {
  val protocol = when {
    options == null -> "openai_responses"
    options.protocols.contains("openai_responses") -> "openai_responses"
    else -> options.protocols.firstOrNull() ?: "openai_responses"
  }
  val recipeId = options?.recipes?.firstOrNull() ?: "identity_v1"
  val preset = when {
    options == null -> "standard"
    options.presets.contains("standard") -> "standard"
    else -> options.presets.firstOrNull() ?: "standard"
  }
  val cap = options?.defaultOutputCaps?.get(preset)
    ?: options?.outputCaps?.firstOrNull()
    ?: 128
  return FingerprintProfileDraft(
    protocol = protocol,
    recipeId = recipeId,
    preset = preset,
    outputCap = cap
  )
}

fun fingerprintDraftFromProfile(profile: FingerprintProfileDto): FingerprintProfileDraft =
  FingerprintProfileDraft(
    name = profile.name,
    baseUrl = profile.baseUrl,
    protocol = profile.protocol.ifBlank { "openai_responses" },
    requestedModel = profile.requestedModel,
    expectedModel = profile.expectedModel,
    // Never mirror over an existing profile's expected model while editing.
    expectedTouched = true,
    aliasesText = profile.acceptedAliases.joinToString(", "),
    recipeId = profile.recipe.id.ifBlank { "identity_v1" },
    preset = profile.recipe.preset.ifBlank { "standard" },
    outputCap = profile.recipe.outputCap.takeIf { it > 0 } ?: 128,
    allowPrivateNetwork = profile.allowPrivateNetwork
  )

fun FingerprintProfileDraft.withName(value: String): FingerprintProfileDraft = copy(name = value)

fun FingerprintProfileDraft.withBaseUrl(value: String): FingerprintProfileDraft = copy(baseUrl = value)

fun FingerprintProfileDraft.withProtocol(value: String): FingerprintProfileDraft = copy(
  protocol = value,
  preset = if (value != "openai_chat" && preset == "legacy") "standard" else preset
)

fun FingerprintProfileDraft.withRequestedModel(value: String): FingerprintProfileDraft = copy(
  requestedModel = value,
  expectedModel = if (expectedTouched) expectedModel else value
)

fun FingerprintProfileDraft.withExpectedModel(value: String): FingerprintProfileDraft =
  copy(expectedModel = value, expectedTouched = true)

fun FingerprintProfileDraft.withAliasesText(value: String): FingerprintProfileDraft = copy(aliasesText = value)

fun FingerprintProfileDraft.withRecipeId(value: String): FingerprintProfileDraft = copy(recipeId = value)

fun FingerprintProfileDraft.withPreset(value: String): FingerprintProfileDraft = copy(preset = value)

fun FingerprintProfileDraft.withOutputCap(value: Int): FingerprintProfileDraft = copy(outputCap = value)

fun FingerprintProfileDraft.withAllowPrivateNetwork(value: Boolean): FingerprintProfileDraft =
  copy(allowPrivateNetwork = value)

fun fingerprintRecipeFromDraft(draft: FingerprintProfileDraft): FingerprintRecipeDto =
  FingerprintRecipeDto(id = draft.recipeId, preset = draft.preset, outputCap = draft.outputCap)

fun splitFingerprintAliases(text: String): List<String> =
  text.split(',', '，', ';', '；', '\n', '\r')
    .map { it.trim() }
    .filter { it.isNotEmpty() }
    .distinct()

fun parseFingerprintAliases(text: String): List<String> = splitFingerprintAliases(text).take(10)

fun fingerprintDestinationChanged(
  profile: FingerprintProfileDto,
  draft: FingerprintProfileDraft
): Boolean {
  val profileBase = profile.baseUrl.trim().trimEnd('/')
  val draftBase = draft.baseUrl.trim().trimEnd('/')
  return draftBase != profileBase || draft.protocol != profile.protocol
}

fun validateFingerprintApiKey(apiKey: String): String? {
  val key = apiKey.trim()
  if (key.isEmpty()) return "请填写 API Key。"
  if (key.length > 4096) return "API Key 过长。"
  if (key.any { it !in '!'..'~' }) return "API Key 只能包含非空白的可见 ASCII 字符。"
  return null
}

fun validateFingerprintDraft(
  draft: FingerprintProfileDraft,
  options: FingerprintOptionsDto?,
  editingProfile: FingerprintProfileDto? = null,
  apiKey: String? = null
): String? {
  val name = draft.name.trim()
  if (name.isEmpty() || name.length > 80) return "请填写配置名称（不超过 80 字）。"
  if (name.any { it.isISOControl() || it == '<' || it == '>' || it == '@' }) {
    return "配置名称包含不支持的字符。"
  }
  val base = draft.baseUrl.trim()
  if (base.isEmpty()) return "请填写 API 基址。"
  if (base.any { it.isWhitespace() || it.isISOControl() }) return "API 基址不能包含空白或控制字符。"
  if (base.contains('?') || base.contains('#')) return "API 基址不能包含查询串或片段。"
  val lower = base.lowercase(Locale.US)
  if (!lower.startsWith("https://") && !lower.startsWith("http://")) {
    return "API 基址必须以 HTTPS 或 HTTP 开头。"
  }
  val uri = runCatching { URI(base) }.getOrNull()
  val path = uri?.rawPath.orEmpty()
  val segments = path.removePrefix("/").removeSuffix("/").lowercase(Locale.US)
  if (base.length > 512 || uri == null || uri.host.isNullOrBlank() || uri.host.orEmpty().endsWith('.') ||
    uri.userInfo != null || uri.port == 0 || uri.port > 65535 || path.length > 256 ||
    path.contains("//") || segments.split('/').any { it == "." || it == ".." || !it.matches(Regex("[a-z0-9._-]*")) } ||
    segments == "chat" || segments.substringAfterLast('/') in setOf("completions", "messages", "responses")) {
    return "请填写不含凭据和操作路径的有效 API 基址。"
  }
  if (lower.startsWith("http://") && !draft.allowPrivateNetwork &&
    options?.destinations?.lanAllowlistConfigured != true) {
    return "公共地址必须使用 HTTPS；如为私有网络网关，请显式勾选允许私有网络。"
  }
  if (draft.allowPrivateNetwork && options?.destinations?.allowPrivateNetworkOptIn == false) {
    return "当前 Hub 未开放私有网络目标。"
  }
  val protocols = options?.protocols.orEmpty()
    .ifEmpty { listOf("openai_chat", "openai_responses", "anthropic_messages") }
  if (draft.protocol !in protocols) return "不支持所选协议。"
  val recipes = options?.recipes.orEmpty().ifEmpty { listOf("identity_v1", "comparison_v1") }
  if (draft.recipeId !in recipes) return "不支持所选测试类型。"
  val presets = options?.presets.orEmpty().ifEmpty { listOf("standard", "reasoning", "legacy") }
  if (draft.preset !in presets) return "不支持所选参数预设。"
  if (draft.preset == "legacy" && draft.protocol != "openai_chat") return "legacy 预设仅支持 openai_chat。"
  val caps = options?.outputCaps.orEmpty().ifEmpty { listOf(128, 512, 2048) }
  if (draft.outputCap !in caps) return "输出上限不在 Hub 支持范围内。"
  if (draft.requestedModel.isBlank()) return "请填写请求模型名称。"
  if (draft.expectedModel.isBlank()) return "请填写预期模型名称。"
  if (draft.requestedModel.trim().length > 160 || draft.expectedModel.trim().length > 160) {
    return "模型名称过长。"
  }
  val aliases = splitFingerprintAliases(draft.aliasesText)
  if (aliases.size > 10) return "别名最多 10 个不同的精确标识。"
  val identifier = Regex("[A-Za-z0-9][A-Za-z0-9._:/+-]{0,159}")
  if ((aliases + draft.requestedModel.trim() + draft.expectedModel.trim()).any {
      !identifier.matches(it) || it.contains("://")
    }) {
    return "请求模型、预期模型和别名必须是单个精确标识，且不超过 160 字。"
  }
  val key = apiKey?.trim().orEmpty()
  val keyRequired = editingProfile == null || fingerprintDestinationChanged(editingProfile, draft)
  if (keyRequired && key.isEmpty()) {
    return if (editingProfile == null) "请填写 API Key。" else "更改地址或协议需要重新输入 API Key。"
  }
  if (key.isNotEmpty()) validateFingerprintApiKey(key)?.let { return it }
  return null
}

fun FingerprintProfileDraft.toCreateRequest(
  profileId: String,
  apiKey: String
): FingerprintProfileCreateRequestDto = FingerprintProfileCreateRequestDto(
  profileId = profileId,
  name = name.trim(),
  baseUrl = baseUrl.trim().trimEnd('/'),
  protocol = protocol,
  requestedModel = requestedModel.trim(),
  expectedModel = expectedModel.trim(),
  acceptedAliases = parseFingerprintAliases(aliasesText),
  recipe = fingerprintRecipeFromDraft(this),
  allowPrivateNetwork = allowPrivateNetwork,
  credential = FingerprintCredentialDto(kind = "api_key", apiKey = apiKey.trim())
)

fun FingerprintProfileDraft.toPatchRequest(
  baseRevision: Long,
  replacementApiKey: String? = null
): FingerprintProfilePatchRequestDto = FingerprintProfilePatchRequestDto(
  baseRevision = baseRevision,
  name = name.trim(),
  baseUrl = baseUrl.trim().trimEnd('/'),
  protocol = protocol,
  requestedModel = requestedModel.trim(),
  expectedModel = expectedModel.trim(),
  acceptedAliases = parseFingerprintAliases(aliasesText),
  recipe = fingerprintRecipeFromDraft(this),
  allowPrivateNetwork = allowPrivateNetwork,
  replaceCredential = replacementApiKey?.trim()?.takeIf { it.isNotEmpty() }
    ?.let { FingerprintCredentialDto(kind = "api_key", apiKey = it) }
)

fun fingerprintProtocolPath(protocol: String, options: FingerprintOptionsDto?): String =
  options?.protocolPaths?.get(protocol)?.takeIf { it.isNotBlank() } ?: when (protocol) {
    "openai_chat" -> "/chat/completions"
    "openai_responses" -> "/responses"
    "anthropic_messages" -> "/messages"
    else -> ""
  }

fun fingerprintResolvedUrl(
  baseUrl: String,
  protocol: String,
  options: FingerprintOptionsDto?
): String {
  val base = baseUrl.trim().trimEnd('/')
  val path = fingerprintProtocolPath(protocol, options)
  return when {
    base.isEmpty() -> path.ifEmpty { "—" }
    path.isEmpty() -> base
    else -> base + path
  }
}

fun fingerprintHost(baseUrl: String): String {
  val trimmed = baseUrl.trim()
  if (trimmed.isEmpty()) return "—"
  return runCatching { URI(trimmed).host }.getOrNull()?.takeIf { it.isNotBlank() }
    ?: trimmed.substringAfter("://").substringBefore('/').ifBlank { trimmed }
}

fun fingerprintPlan(options: FingerprintOptionsDto?, recipe: FingerprintRecipeDto): FingerprintPlan {
  val defaultRequests = if (recipe.id == "comparison_v1") 8 else 1
  val requests = (options?.recipeRequests?.get(recipe.id) ?: defaultRequests).coerceAtLeast(0)
  val outputCap = recipe.outputCap.coerceAtLeast(0)
  return FingerprintPlan(requests = requests, maxOutputUnits = requests * outputCap)
}

fun fingerprintPlanText(options: FingerprintOptionsDto?, recipe: FingerprintRecipeDto): String =
  fingerprintPlan(options, recipe).summary()

fun fingerprintScheduleCost(
  options: FingerprintOptionsDto?,
  recipe: FingerprintRecipeDto,
  intervalMinutes: Int
): FingerprintScheduleCost {
  val plan = fingerprintPlan(options, recipe)
  val runsPerDay = if (intervalMinutes > 0) kotlin.math.ceil(1440.0 / intervalMinutes) else 0.0
  return FingerprintScheduleCost(
    callsPerRun = plan.requests,
    unitsPerRun = plan.maxOutputUnits,
    runsPerDay = runsPerDay,
    callsPerDay = plan.requests * runsPerDay,
    unitsPerDay = plan.maxOutputUnits * runsPerDay
  )
}

fun fingerprintBackoffMs(failures: Int, retryAfterSeconds: Int?): Long {
  val exponent = (failures.coerceAtLeast(1) - 1).coerceIn(0, 5)
  val backoff = (15_000L shl exponent).coerceAtMost(300_000L)
  val retry = (retryAfterSeconds ?: 0).coerceAtLeast(0).toLong() * 1_000L
  return maxOf(backoff, retry)
}

fun fingerprintStatusPollMs(featureVisible: Boolean, jitterSample: Double = 0.5): Long {
  val base = if (featureVisible) 15_000L else 60_000L
  val jitter = base / 10L
  val offset = ((jitterSample.coerceIn(0.0, 1.0) * 2.0 - 1.0) * jitter).toLong()
  return (base + offset).coerceAtLeast(1_000L)
}

fun fingerprintIdentityLabel(value: String?): String = when (value?.lowercase(Locale.US)) {
  "expected" -> "与预期一致"
  "accepted_alias" -> "已接受别名"
  "unexpected" -> "名称不符"
  "mixed" -> "报告名称不一致"
  "unknown", null -> "未知"
  else -> value ?: "未知"
}

fun fingerprintBehaviorLabel(value: String?): String = when (value?.lowercase(Locale.US)) {
  "not_requested" -> "未检查行为"
  "no_reference" -> "尚无引用"
  "inconclusive" -> "证据不足"
  "consistent" -> "行为一致"
  "drift_candidate" -> "行为漂移候选"
  "unknown", null -> "未知"
  else -> value ?: "未知"
}

fun fingerprintRunStateLabel(value: String?): String = when (value?.lowercase(Locale.US)) {
  "queued" -> "排队中"
  "running" -> "运行中"
  "completed" -> "已完成"
  "failed" -> "失败"
  "cancelled" -> "已取消"
  "interrupted" -> "已中断"
  null, "" -> "未知"
  else -> value ?: "未知"
}

fun fingerprintOutcomeLabel(value: String?): String = when (value?.lowercase(Locale.US)) {
  "ok" -> "调用正常"
  "partial" -> "部分完成"
  "provider_error" -> "服务提供方错误"
  "transport_error" -> "网络传输错误"
  "invalid_response" -> "响应格式无效"
  "insufficient_output" -> "输出不足"
  "blocked" -> "已阻止"
  "cancelled" -> "已取消"
  "unknown_dispatch" -> "派发状态未知"
  "provider_auth_failed" -> "凭据被拒绝"
  "provider_rate_limited" -> "服务限流"
  "provider_rejected" -> "服务提供方拒绝"
  "timeout" -> "超时"
  "empty_output" -> "输出为空"
  "output_limit" -> "输出预算耗尽"
  "interrupted" -> "已中断"
  null, "" -> "—"
  else -> value ?: "—"
}

fun fingerprintSourceLabel(value: String?): String = when (value?.lowercase(Locale.US)) {
  "manual" -> "手动"
  "scheduled" -> "定时"
  null, "" -> "未知"
  else -> value ?: "未知"
}

fun fingerprintProtocolLabel(value: String): String = when (value) {
  "openai_chat" -> "OpenAI Chat Completions"
  "openai_responses" -> "OpenAI Responses"
  "anthropic_messages" -> "Anthropic Messages"
  else -> value.ifBlank { "未知协议" }
}

fun fingerprintRecipeLabel(value: String): String = when (value) {
  "identity_v1" -> "身份检查（1 次请求）"
  "comparison_v1" -> "行为对比（8 次请求）"
  else -> value.ifBlank { "未知测试" }
}

fun fingerprintPresetLabel(value: String): String = when (value) {
  "standard" -> "标准"
  "reasoning" -> "推理"
  "legacy" -> "旧版参数"
  else -> value.ifBlank { "未知预设" }
}

fun fingerprintIntervalLabel(minutes: Int?): String = when (minutes) {
  null -> "未设置"
  360 -> "每 6 小时"
  720 -> "每 12 小时"
  1440 -> "每天"
  10080 -> "每 7 天"
  else -> if (minutes % 1440 == 0) "每 ${minutes / 1440} 天" else "每 $minutes 分钟"
}

fun fingerprintIntervalShortLabel(minutes: Int): String = when (minutes) {
  360 -> "6 小时"
  720 -> "12 小时"
  1440 -> "24 小时"
  10080 -> "7 天"
  else -> "$minutes 分钟"
}

private fun parseFingerprintInstant(raw: String?): Instant? {
  val value = raw?.trim().orEmpty()
  if (value.isEmpty()) return null
  return runCatching { Instant.parse(value) }.getOrNull()
    ?: runCatching { OffsetDateTime.parse(value).toInstant() }.getOrNull()
}

fun fingerprintNextSlotText(iso: String?): String {
  val raw = iso?.takeIf { it.isNotBlank() } ?: return "启用后由 Hub 计算下一次运行时间"
  val instant = parseFingerprintInstant(raw) ?: return raw
  val local = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm", Locale.getDefault())
    .withZone(ZoneId.systemDefault())
    .format(instant)
  val utc = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm", Locale.US)
    .withZone(ZoneOffset.UTC)
    .format(instant)
  return "本地 $local · UTC $utc"
}

fun fingerprintScheduleBlockedReasonLabel(reason: String?): String = when (reason) {
  null, "", "null" -> "无阻塞"
  "missing_credential" -> "缺少 API Key，请编辑配置并重新输入凭据。"
  "manual_check_required" -> "需要先在当前配置下完成一次成功的手动检查，才能启用定时。"
  "dispatch_disabled" -> "Hub 已暂停自动执行，恢复后才能启用定时。"
  else -> "${fingerprintOutcomeLabel(reason)}：请修复后重新完成一次手动检查。"
}

fun fingerprintExecutionStateLabel(state: String?): String = when (state?.lowercase(Locale.US)) {
  "ready" -> "可用"
  "paused" -> "已暂停"
  "blocked" -> "已阻止"
  "worker_unavailable" -> "工作进程不可用"
  "keyring_unavailable" -> "密钥环不可用"
  "dispatch_disabled" -> "自动派发已关闭"
  null, "" -> "未知"
  else -> state ?: "未知"
}

fun fingerprintExecutionBlockedReasonLabel(reason: String?): String = when (reason) {
  null, "" -> ""
  "operator_disabled", "dispatch_disabled" -> "Hub 已关闭自动派发，阅读、删除与清除凭据仍可用。"
  "keyring_unavailable" -> "Hub 密钥环不可用，无法保存或使用凭据。"
  "worker_unavailable" -> "Hub 工作进程不可用，自动检查已暂停。"
  "storage_unavailable" -> "Hub 存储暂时不可用。"
  else -> "执行不可用：${fingerprintOutcomeLabel(reason)}"
}

fun fingerprintAlertFamilyLabel(family: String?): String = when (family?.lowercase(Locale.US)) {
  "identity" -> "报告名称"
  "behavior" -> "行为对比"
  "availability" -> "可用性"
  "coverage" -> "证据覆盖"
  "schedule" -> "定时"
  "configuration" -> "配置"
  "destination" -> "目标地址"
  "credential" -> "凭据"
  null, "" -> "未知"
  else -> family ?: "未知"
}

fun fingerprintAlertCauseLabel(cause: String?): String = when (cause?.lowercase(Locale.US)) {
  "unexpected_identity" -> "报告名称与预期不符"
  "mixed_identity" -> "一批样本报告了多个名称"
  "behavior_drift" -> "行为漂移候选"
  "provider_auth_failed" -> "服务提供方拒绝了凭据"
  "unsafe_endpoint" -> "目标地址不符合安全要求"
  "provider_rate_limited" -> "服务提供方限流"
  "availability" -> "调用失败"
  "coverage" -> "证据不足"
  "schedule_blocked" -> "定时被阻止"
  "configuration_changed" -> "配置已变化"
  "profile_deleted" -> "配置已删除"
  null, "" -> "未知原因"
  else -> cause ?: "未知原因"
}

fun fingerprintAlertStateLabel(state: String?): String = when (state?.lowercase(Locale.US)) {
  "open" -> "待关注"
  "acknowledged" -> "已确认"
  "resolved" -> "已解决"
  null, "" -> "未知"
  else -> state ?: "未知"
}

fun fingerprintSeverityLabel(severity: String?): String = when (severity?.lowercase(Locale.US)) {
  "high" -> "高"
  "warning" -> "警告"
  null, "" -> "提示"
  else -> severity ?: "提示"
}

fun fingerprintSuggestedActionLabel(action: String?): String = when (action?.lowercase(Locale.US)) {
  "review_alias" -> "审核并更新别名"
  "replace_credential" -> "替换凭据"
  "change_preset" -> "更改参数预设"
  "compare_with_reference" -> "与引用对比"
  "check_destination" -> "检查目标地址"
  "review_hold" -> "复核来源冷却"
  "retry_later" -> "稍后重试"
  "none", null, "" -> "无需操作"
  else -> action ?: "无需操作"
}

fun fingerprintObservedLabel(observed: List<FingerprintObservedModelDto>): String =
  observed.filter { it.model.isNotBlank() }
    .joinToString(", ") { "${it.model} ×${it.count}" }
    .ifBlank { "未报告" }

fun fingerprintReportedLabel(profile: FingerprintProfileDto): String =
  profile.last?.let { summary ->
    if (summary.observed.isEmpty()) "未报告" else fingerprintObservedLabel(summary.observed)
  } ?: "暂无检查"

fun fingerprintAlertSummaryText(alert: FingerprintAlertDto): String {
  val summary = alert.summary ?: return ""
  val planned = (summary["planned"] as? JsonPrimitive)?.intOrNull
  val valid = (summary["valid"] as? JsonPrimitive)?.intOrNull
  val reasons = (summary["reasonCodes"] as? JsonArray)
    ?.mapNotNull { (it as? JsonPrimitive)?.takeIf { primitive -> primitive.isString }?.content }
    .orEmpty()
  return listOfNotNull(
    if (planned != null && valid != null) "有效 $valid/$planned" else null,
    reasons.takeIf { it.isNotEmpty() }?.joinToString(", ")
  ).joinToString(" · ")
}

fun fingerprintRunIsActive(state: String?): Boolean =
  state == "queued" || state == "running"

/**
 * Runs that may be selected for a reference: completed manual comparison runs
 * of this profile with an accepted identity, matching the profile's current
 * plan and reference lineage. The Hub re-validates the pair before pinning.
 */
fun fingerprintEligibleReferenceRuns(
  runs: List<FingerprintRunDto>,
  profile: FingerprintProfileDto
): List<FingerprintRunDto> = runs
  .filter { run ->
    run.profileId == profile.id &&
      run.source == "manual" &&
      run.state == "completed" &&
      run.recipe.id == "comparison_v1" &&
      (run.identity == "expected" || run.identity == "accepted_alias") &&
      run.outcome == "ok" && run.eligible &&
      run.evidenceRevision == profile.evidenceRevision &&
      profile.planVersion.isNotBlank() && run.planVersion == profile.planVersion &&
      run.referenceId == profile.referenceId
  }
  .distinctBy { it.id }

fun fingerprintReferenceSelectionReady(
  selectedRunIds: List<String>,
  candidates: List<FingerprintRunDto>
): Boolean {
  val distinct = selectedRunIds.distinct()
  if (distinct.size != 2) return false
  val candidateIds = candidates.map { it.id }.toSet()
  return distinct.all { it in candidateIds }
}
