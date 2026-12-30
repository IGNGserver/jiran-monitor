package com.igng.tokenmonitor.android.data.repository

import com.igng.tokenmonitor.android.data.local.ConnectionConfig
import com.igng.tokenmonitor.android.data.local.ConnectionStorage
import com.igng.tokenmonitor.android.data.model.ModelCatalog
import com.igng.tokenmonitor.android.data.model.ReportedHistory
import com.igng.tokenmonitor.android.data.model.AccountAlertsDto
import com.igng.tokenmonitor.android.data.model.AccountRunsDto
import com.igng.tokenmonitor.android.data.model.ProbeRequest
import com.igng.tokenmonitor.android.data.model.AccountRequestDto
import com.igng.tokenmonitor.android.data.model.AccountsResponseDto
import com.igng.tokenmonitor.android.data.model.AppUpdateDto
import com.igng.tokenmonitor.android.data.model.LoginRequestDto
import com.igng.tokenmonitor.android.data.model.OAuthExchangeRequestDto
import com.igng.tokenmonitor.android.data.model.OAuthStartDto
import com.igng.tokenmonitor.android.data.model.RatesResponseDto
import com.igng.tokenmonitor.android.data.model.DeviceResponseDto
import com.igng.tokenmonitor.android.data.model.DevicesResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintAckRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintActionResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintAlertAckResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintAlertListDto
import com.igng.tokenmonitor.android.data.model.FingerprintAlertResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintHoldResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintInsightsDto
import com.igng.tokenmonitor.android.data.model.FingerprintOptionsDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileCreateRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileListDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfilePatchRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintReferenceRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintReferenceResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintReviewHoldRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunEnqueueResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunListDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintScheduleRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintScheduleResponseDto
import com.igng.tokenmonitor.android.data.model.FingerprintStatusDto
import com.igng.tokenmonitor.android.data.model.HealthDto
import com.igng.tokenmonitor.android.data.model.HubAuthorizationDto
import com.igng.tokenmonitor.android.data.model.HistoryDto
import com.igng.tokenmonitor.android.data.model.sanitizeForDisplay
import com.igng.tokenmonitor.android.data.model.PricingDeleteResponseDto
import com.igng.tokenmonitor.android.data.model.PricingListDto
import com.igng.tokenmonitor.android.data.model.PricingRequestDto
import com.igng.tokenmonitor.android.data.model.PricingResponseDto
import com.igng.tokenmonitor.android.data.model.PricingSuggestionsDto
import com.igng.tokenmonitor.android.data.model.SessionsResponseDto
import com.igng.tokenmonitor.android.data.model.SseStatsDto
import com.igng.tokenmonitor.android.data.model.StatsDto
import com.igng.tokenmonitor.android.data.model.UsageRangeDto
import com.igng.tokenmonitor.android.data.remote.HubApiFactory
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import retrofit2.HttpException

sealed interface HubResult<out T> {
  data class Success<T>(val value: T) : HubResult<T>
  data class Failure(val error: HubError) : HubResult<Nothing>
}

class SseAuthorizationException : IOException("SSE unauthorized; update the Hub credential")

/**
 * A conditional read's outcome: [document] is null when the server answered
 * `304 Not Modified`, and [etag] is the validator to send on the next read.
 */
data class HistoryFetch(val document: HistoryDto?, val etag: String?)

data class HubError(
  val message: String,
  val kind: Kind,
  /** Stable Hub error code when the server answered with the typed JSON shape. */
  val code: String? = null,
  /** Retry delay in seconds from JSON `retryAfterSeconds` or the `Retry-After` header. */
  val retryAfterSeconds: Int? = null
) {
  enum class Kind { NotConfigured, Unauthorized, Network, MalformedResponse, Api }
}

internal data class HubErrorDetails(
  val code: String? = null,
  val retryAfterSeconds: Int? = null
)

private val hubErrorCodePattern = Regex("^[a-z][a-z0-9_]{0,47}$")

/**
 * Reads only the allowlisted-shaped `code` / `error` and retry delay from a Hub
 * error response. Free text and submitted values never reach the UI. JSON
 * `retryAfterSeconds` wins; the HTTP `Retry-After` header is the fallback.
 */
internal fun parseHubErrorDetails(body: String?, retryAfterHeader: String?): HubErrorDetails {
  var code: String? = null
  var retryAfter: Int? = null
  if (!body.isNullOrBlank()) {
    val objectValue = runCatching { Json.parseToJsonElement(body) }.getOrNull() as? JsonObject
    if (objectValue != null) {
      val codePrimitive = (objectValue["code"] ?: objectValue["error"]) as? JsonPrimitive
      val candidate = codePrimitive?.takeIf { it.isString }?.content?.trim()
      if (candidate != null && hubErrorCodePattern.matches(candidate)) code = candidate
      val retryPrimitive = objectValue["retryAfterSeconds"] as? JsonPrimitive
      retryAfter = retryPrimitive?.let { it.intOrNull ?: it.content.trim().toIntOrNull() }
        ?.takeIf { it >= 0 }
    }
  }
  if (retryAfter == null) {
    retryAfter = retryAfterHeader?.trim()?.toIntOrNull()?.takeIf { it >= 0 }
  }
  return HubErrorDetails(code = code, retryAfterSeconds = retryAfter)
}

internal fun fingerprintErrorKind(status: Int): HubError.Kind =
  if (status == 401) HubError.Kind.Unauthorized else HubError.Kind.Api

/**
 * Maps typed Hub codes to safe, fixed user-facing messages. Only the code and
 * retry delay from the response are interpolated, never a response body or key.
 */
internal fun fingerprintErrorMessage(status: Int, code: String?, retryAfterSeconds: Int?): String {
  val wait = retryAfterSeconds?.takeIf { it > 0 }?.let { "请在 $it 秒后重试。" }.orEmpty()
  return when (code) {
    "stale_revision" -> "配置已被其他设备修改，请刷新后重试。"
    "profile_exists" -> "该配置 ID 已存在，请刷新列表后重试。"
    "already_active" -> "已有检查正在进行，可在配置卡片或运行历史中查看进度。"
    "operation_conflict" -> "该操作 ID 与已有请求冲突，请重新发起。"
    "invalid_plan" -> "计划版本已变化，请刷新配置并重新确认。"
    "hold_active" -> "来源冷却限制仍在生效，暂时不能复核解除。"
    "invalid_reference" -> "所选运行不满足引用条件，请重新选择两次符合条件的已完成手动对比检查。"
    "invalid_recipe" -> "当前协议不支持所选参数预设或输出上限。"
    "replacement_required" -> "更改地址或协议需要重新输入 API Key。"
    "unsupported_auth" -> "当前 Hub 仅支持 API Key 认证。"
    "secure_hub_required" -> "模型指纹要求通过 HTTPS 连接 Hub。"
    "route_cooldown" -> "该线路仍在冷却中，${wait.ifEmpty { "请稍后重试。" }}"
    "budget_exhausted" -> "已超出 24 小时请求或输出预算上限，${wait.ifEmpty { "请稍后重试。" }}"
    "manual_limit" -> "手动检查发起过于频繁，${wait.ifEmpty { "请稍后重试。" }}"
    "rate_limited" -> "请求过于频繁，${wait.ifEmpty { "请稍后重试。" }}"
    "worker_paused" -> "Hub 已暂停自动执行，阅读、删除与清除凭据仍可用。"
    "keyring_unavailable" -> "Hub 密钥环不可用，暂时无法保存或使用凭据。"
    "queue_full" -> "Hub 检查队列已满，${wait.ifEmpty { "请稍后重试。" }}"
    "storage_unavailable" -> "Hub 存储暂时不可用，请稍后重试。"
    "fingerprint_unavailable" -> "当前 Hub 暂时无法提供模型指纹，其他功能不受影响。"
    "not_found" -> "请求的配置、运行或提醒已不存在，请刷新列表。"
    "invalid_fields" -> "提交内容包含 Hub 不接受的字段。"
    "invalid_body", "invalid_query", "invalid_limit", "invalid_date", "invalid_cursor", "duplicate_query" ->
      "请求参数无效，请刷新后重试。"
    else -> when {
      status == 401 -> "未授权：请重新登录或检查 Hub 密钥。"
      status == 403 -> "没有权限或连接不符合安全要求。"
      status == 404 -> "请求的配置、运行或提醒已不存在，请刷新列表。"
      status == 429 -> "请求过于频繁，${wait.ifEmpty { "请稍后重试。" }}"
      status == 503 -> "Hub 暂时不可用，${wait.ifEmpty { "请稍后重试。" }}"
      else -> "Hub 返回 HTTP $status。"
    }
  }
}

private inline fun <T, R> HubResult<T>.mapSuccess(transform: (T) -> R): HubResult<R> = when (this) {
  is HubResult.Success -> HubResult.Success(transform(value))
  is HubResult.Failure -> this
}

@Singleton
class HubRepository @Inject constructor(
  private val store: ConnectionStorage,
  private val apiFactory: HubApiFactory,
  private val json: Json
) {
  fun connection(): ConnectionConfig = store.read()

  /**
   * Persist a connection. A newly entered owner secret is exchanged for a
   * revocable device session; an older Hub that has no `/api/auth/login` keeps
   * the legacy secret behaviour.
   */
  suspend fun saveConnection(config: ConnectionConfig, deviceName: String = ""): HubResult<Unit> = safeCall {
    if (!config.isComplete) {
      throw IllegalArgumentException("请填写 Hub 密钥。")
    }
    val previous = withContext(Dispatchers.IO) { store.read() }
    var stored = config
    var revokeAfterSave: ConnectionConfig? = null
    if (config.secret.isNotBlank()) {
      try {
        val login = apiFactory.create(config.copy(sessionToken = "")).login(
          LoginRequestDto(
            secret = config.secret,
            mode = "token",
            platform = "android",
            deviceName = deviceName
          )
        )
        val token = login.token.orEmpty()
        if (token.isNotBlank()) {
          // Drop the owner secret once the device has its own revocable token.
          stored = config.copy(secret = "", sessionToken = token)
          if (previous.sessionToken.isNotBlank() && previous.sessionToken != token) {
            revokeAfterSave = previous
          }
        } else {
          stored = config.copy(sessionToken = "")
        }
      } catch (error: HttpException) {
        if (error.code() != 404 && error.code() != 405 && error.code() != 501) throw error
        // Old Hub: /api/auth/login does not exist. Keep the newly entered
        // legacy secret and never keep a stale session token as the active one.
        stored = config.copy(sessionToken = "")
      }
    }
    withContext(Dispatchers.IO) { store.save(stored) }
    val oldSession = revokeAfterSave
    if (oldSession != null) {
      try {
        apiFactory.create(oldSession).logout()
      } catch (error: CancellationException) {
        throw error
      } catch (_: Exception) {
        // The old session can be revoked later from the device list.
      }
    }
  }

  /** Revoke this device's session when possible, then clear local credentials. */
  suspend fun clearConnection(): HubResult<Unit> = safeCall {
    val current = withContext(Dispatchers.IO) { store.read() }
    if (current.sessionToken.isNotBlank() && current.hubUrl.isNotBlank()) {
      try {
        apiFactory.create(current).logout()
      } catch (error: CancellationException) {
        throw error
      } catch (_: Exception) {
        // Local sign-out must succeed even when the Hub is unreachable.
      }
    }
    withContext(Dispatchers.IO) { store.clear() }
  }

  suspend fun testConnection(config: ConnectionConfig): HubResult<HealthDto> = safeCall {
    // A newly typed owner secret must be what "test connection" validates even
    // when this device already holds a session for the old one.
    val testConfig = if (config.secret.isNotBlank()) config.copy(sessionToken = "") else config
    val api = apiFactory.create(testConfig)
    val health = api.health()
    require(health.ok && health.role.equals("hub", ignoreCase = true)) {
      "地址没有返回可用的 Hub。"
    }
    // /api/health is intentionally public on the Hub, so a health-only check
    // cannot prove that the saved secret can access the protected API.
    val authorization = api.capabilities()
    health.copy(
      apiVersion = authorization.apiVersion ?: health.apiVersion,
      capabilities = authorization.capabilities
    )
  }
  suspend fun capabilities(): HubResult<HubAuthorizationDto> = withConnection { config ->
    val auth = apiFactory.create(config).capabilities()
    if (apiFactory.supportsFingerprints(config)) auth else auth.copy(
      capabilities = auth.capabilities.copy(accountProbes = false, accountDirectory = false, hubModelFingerprints = false, modelFingerprintVersion = null)
    )
  }

  /**
   * The Hub's Android release check. A 404 is not "no update": it means the Hub
   * predates `/api/updates`, so [safeCall] is told to phrase it as an upgrade
   * hint instead of the generic "request failed" message.
   */
  suspend fun updateInfo(currentVersion: String): HubResult<AppUpdateDto> {
    val result = withConnection(
      notFoundMessage = "当前 Hub 不支持应用内更新，请先升级 Hub，或打开 Releases 页面手动下载。"
    ) {
      apiFactory.create(it).updateInfo(currentVersion = currentVersion)
    }
    // The Hub answers 502 when it cannot reach GitHub (for example while its
    // unauthenticated API quota is exhausted). A gateway's 502 is the same
    // user-facing condition, so phrase both as an upstream lookup failure.
    return if (result is HubResult.Failure && result.error.message == "Hub 返回 HTTP 502。") {
      HubResult.Failure(
        HubError(
          "Hub 暂时无法读取 GitHub 发布信息，请稍后重试；长期出现请检查 Hub 的更新源配置。",
          result.error.kind
        )
      )
    } else {
      result
    }
  }
  suspend fun stats(): HubResult<StatsDto> =
    withConnection { apiFactory.create(it).stats() }.mapSuccess { it.sanitizeForDisplay() }
  /**
   * [staged] asks for the first-paint summary instead of the full fleet snapshot.
   * The caller decides from the Hub's advertised capability, so an older Hub is
   * served by the unchanged `/api/stats`.
   */
  suspend fun stats(staged: Boolean): HubResult<StatsDto> =
    withConnection { apiFactory.create(it).let { api ->
      if (!staged) api.stats() else try {
        api.statsSummary()
      } catch (error: HttpException) {
        if (error.code() == 404 || error.code() == 405) api.stats() else throw error
      }
    } }
      .mapSuccess { it.sanitizeForDisplay() }
  suspend fun device(deviceId: String): HubResult<DeviceResponseDto> =
    withConnection { apiFactory.create(it).device(deviceId) }
  suspend fun sessions(period: String? = null, deviceId: String? = null): HubResult<SessionsResponseDto> =
    withConnection { apiFactory.create(it).sessions(period, deviceId) }
  suspend fun history(deviceId: String? = null): HubResult<HistoryDto> =
    withConnection { apiFactory.create(it).history(deviceId) }
      .mapSuccess { it.sanitizeForDisplay() }

  /**
   * Conditional history read.
   *
   * [HistoryFetch.document] is null when the Hub answered `304 Not Modified`, which
   * means the caller's cached document is still current and no body crossed the
   * wire. The ETag is returned so the caller can reuse it on the next read. Kept as
   * its own method because a 304 is a success to the caller but not a 2xx, so it
   * never goes through [safeCall]'s HttpException path.
   */
  suspend fun historyIfChanged(deviceId: String? = null, etag: String?): HubResult<HistoryFetch> {
    val config = try {
      withContext(Dispatchers.IO) { connection() }
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      return HubResult.Failure(HubError("无法读取本机连接设置，请重新保存连接信息。", HubError.Kind.Api))
    }
    if (!config.isComplete) {
      return HubResult.Failure(HubError("请先在设置中保存 Hub 地址和密钥。", HubError.Kind.NotConfigured))
    }
    return try {
      val response = apiFactory.create(config).historyConditional(deviceId, etag)
      HubResult.Success(HistoryFetch(
        document = if (response.code() == 304) null else response.body()?.sanitizeForDisplay(),
        etag = response.headers()["etag"]
      ))
    } catch (error: HttpException) {
      val response = error.response()
      val body = runCatching { response?.errorBody()?.string() }.getOrNull()
      val details = parseHubErrorDetails(body, response?.headers()?.get("Retry-After"))
      val message = when (error.code()) {
        401 -> "未授权：请重新登录或检查 Hub 密钥。"
        else -> "Hub 返回 HTTP ${error.code()}。"
      }
      HubResult.Failure(
        HubError(
          message = message,
          kind = if (error.code() == 401) HubError.Kind.Unauthorized else HubError.Kind.Api,
          code = details.code,
          retryAfterSeconds = details.retryAfterSeconds
        )
      )
    } catch (_: SerializationException) {
      HubResult.Failure(HubError("Hub 返回的数据格式无法解析，请确认客户端与 Hub 版本兼容。", HubError.Kind.MalformedResponse))
    } catch (error: IOException) {
      HubResult.Failure(HubError("无法连接 Hub：${error.message ?: "网络不可用"}", HubError.Kind.Network))
    }
  }
  suspend fun devices(): HubResult<DevicesResponseDto> = withConnection { apiFactory.create(it).devices() }
  suspend fun usageRange(
    startDate: String,
    endDate: String,
    startHour: Int = 0,
    endHour: Int = 23,
    from: String? = null,
    to: String? = null
  ): HubResult<UsageRangeDto> =
    withConnection { apiFactory.create(it).usageRange(startDate, endDate, startHour, endHour, from, to) }
  suspend fun pricing(): HubResult<PricingListDto> = withConnection { apiFactory.create(it).pricing() }
  suspend fun pricingSuggestions(): HubResult<PricingSuggestionsDto> =
    withConnection { apiFactory.create(it).pricingSuggestions() }
  suspend fun putPricing(request: PricingRequestDto): HubResult<PricingResponseDto> =
    withConnection { apiFactory.create(it).putPricing(request) }
  suspend fun deletePricing(
    model: String,
    deviceId: String = "",
    client: String = "",
    provider: String = ""
  ): HubResult<PricingDeleteResponseDto> =
    withConnection { apiFactory.create(it).deletePricing(model, deviceId, client, provider) }

  suspend fun rates(): HubResult<RatesResponseDto> = withConnection { apiFactory.create(it).rates() }

  suspend fun accountAlerts(): HubResult<AccountAlertsDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).accountAlerts() }
  suspend fun acknowledgeAccountAlert(id: String): HubResult<Unit> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).acknowledgeAccountAlert(id) }
  suspend fun accountRuns(id: String): HubResult<AccountRunsDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).accountRuns(id) }
  suspend fun runAccountProbe(id: String, request: ProbeRequest): HubResult<AccountRunsDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).runAccountProbe(id, request) }
  suspend fun saveAccountProbes(id: String, request: AccountRequestDto): HubResult<AccountsResponseDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).patchAccount(id, request) }

  suspend fun accounts(directory: Boolean = false, includeArchived: Boolean = false): HubResult<AccountsResponseDto> =
    withConnection(fingerprintSafe = directory) {
      if (directory) apiFactory.fingerprints(it).accountDirectory(1.takeIf { includeArchived })
      else apiFactory.create(it).accounts()
    }
  suspend fun accountModels(id: String, refresh: Boolean): HubResult<ModelCatalog> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).accountModels(id, 1.takeIf { refresh }) }
  suspend fun reportedHistory(id: String): HubResult<ReportedHistory> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).reportedHistory(id) }
  suspend fun patchAccountPreferences(id: String, changes: kotlinx.serialization.json.JsonObject): HubResult<AccountsResponseDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).patchAccountPreferences(id, changes) }
  suspend fun addAccount(request: AccountRequestDto): HubResult<AccountsResponseDto> =
    withConnection(fingerprintSafe = true) { apiFactory.create(it).addAccount(request) }
  suspend fun patchAccount(id: String, request: AccountRequestDto): HubResult<AccountsResponseDto> =
    withConnection(fingerprintSafe = true) { apiFactory.create(it).patchAccount(id, request) }
  suspend fun deleteAccount(id: String): HubResult<AccountsResponseDto> =
    withConnection { apiFactory.create(it).deleteAccount(id) }
  suspend fun clearAccountCredential(id: String): HubResult<AccountsResponseDto> =
    withConnection { apiFactory.create(it).clearAccountCredential(id) }
  suspend fun refreshAccount(id: String): HubResult<AccountsResponseDto> =
    withConnection { apiFactory.create(it).refreshAccount(id) }
  suspend fun startOAuth(provider: String): HubResult<OAuthStartDto> =
    withConnection(fingerprintSafe = true) { apiFactory.create(it).startOAuth(mapOf("provider" to provider)) }
  suspend fun exchangeOAuth(request: OAuthExchangeRequestDto): HubResult<AccountsResponseDto> =
    withConnection(fingerprintSafe = true) { apiFactory.create(it).exchangeOAuth(request) }

  suspend fun renameDevice(id: String, hostname: String): HubResult<DevicesResponseDto> =
    withConnection { apiFactory.create(it).renameDevice(id, mapOf("hostname" to hostname)) }
  suspend fun deleteDevice(id: String): HubResult<DevicesResponseDto> =
    withConnection { apiFactory.create(it).deleteDevice(id) }

  // ─── Hub model fingerprints (`/api/model-fingerprints`) ───────────────────

  suspend fun fingerprintOptions(): HubResult<FingerprintOptionsDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).fingerprintOptions() }

  suspend fun fingerprintInsights(referenceId: String?): HubResult<FingerprintInsightsDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).fingerprintInsights(referenceId) }

  suspend fun fingerprintStatus(since: String? = null): HubResult<FingerprintStatusDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).fingerprintStatus(since) }

  suspend fun fingerprintProfiles(
    limit: Int? = null,
    cursor: String? = null
  ): HubResult<FingerprintProfileListDto> =
    withConnection(fingerprintSafe = true) {
      apiFactory.fingerprints(it).fingerprintProfiles(limit = limit, cursor = cursor)
    }

  suspend fun fingerprintProfile(id: String): HubResult<FingerprintProfileResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该模型指纹配置已不存在，请刷新列表。") {
      apiFactory.fingerprints(it).fingerprintProfile(id)
    }

  suspend fun createFingerprintProfile(
    request: FingerprintProfileCreateRequestDto
  ): HubResult<FingerprintProfileResponseDto> =
    withConnection(fingerprintSafe = true) { apiFactory.fingerprints(it).createFingerprintProfile(request) }

  suspend fun patchFingerprintProfile(
    id: String,
    request: FingerprintProfilePatchRequestDto
  ): HubResult<FingerprintProfileResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该模型指纹配置已不存在，请刷新列表。") {
      apiFactory.fingerprints(it).patchFingerprintProfile(id, request)
    }

  suspend fun deleteFingerprintProfile(
    id: String,
    baseRevision: Long
  ): HubResult<FingerprintActionResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该模型指纹配置已不存在。") {
      apiFactory.fingerprints(it).deleteFingerprintProfile(id, baseRevision)
    }

  suspend fun clearFingerprintCredential(
    id: String,
    baseRevision: Long
  ): HubResult<FingerprintProfileResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该模型指纹配置已不存在，请刷新列表。") {
      apiFactory.fingerprints(it).clearFingerprintCredential(id, baseRevision)
    }

  suspend fun putFingerprintSchedule(
    id: String,
    request: FingerprintScheduleRequestDto
  ): HubResult<FingerprintScheduleResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该模型指纹配置已不存在，请刷新列表。") {
      apiFactory.fingerprints(it).putFingerprintSchedule(id, request)
    }

  suspend fun putFingerprintReference(
    id: String,
    request: FingerprintReferenceRequestDto
  ): HubResult<FingerprintReferenceResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该模型指纹配置已不存在，请刷新列表。") {
      apiFactory.fingerprints(it).putFingerprintReference(id, request)
    }

  suspend fun runFingerprint(
    id: String,
    request: FingerprintRunRequestDto
  ): HubResult<FingerprintRunEnqueueResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该模型指纹配置已不存在，请刷新列表。") {
      apiFactory.fingerprints(it).enqueueFingerprintRun(id, request)
    }

  suspend fun reviewFingerprintHold(
    id: String,
    request: FingerprintReviewHoldRequestDto
  ): HubResult<FingerprintHoldResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该模型指纹配置已不存在，请刷新列表。") {
      apiFactory.fingerprints(it).reviewFingerprintHold(id, request)
    }

  suspend fun fingerprintRuns(
    profileId: String? = null,
    source: String? = null,
    state: String? = null,
    identity: String? = null,
    behavior: String? = null,
    operationId: String? = null,
    from: String? = null,
    to: String? = null,
    cursor: String? = null,
    limit: Int? = null
  ): HubResult<FingerprintRunListDto> = withConnection(fingerprintSafe = true) {
    apiFactory.fingerprints(it).fingerprintRuns(
      profileId = profileId,
      source = source,
      state = state,
      identity = identity,
      behavior = behavior,
      operationId = operationId,
      from = from,
      to = to,
      cursor = cursor,
      limit = limit
    )
  }

  suspend fun fingerprintRun(id: String): HubResult<FingerprintRunResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该检查记录不存在或已过期。") {
      apiFactory.fingerprints(it).fingerprintRun(id)
    }

  suspend fun cancelFingerprintRun(id: String): HubResult<FingerprintActionResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该检查记录不存在或已过期。") {
      apiFactory.fingerprints(it).cancelFingerprintRun(id, emptyMap())
    }

  suspend fun fingerprintAlerts(
    state: String? = null,
    severity: String? = null,
    profileId: String? = null,
    family: String? = null,
    from: String? = null,
    to: String? = null,
    cursor: String? = null,
    limit: Int? = null
  ): HubResult<FingerprintAlertListDto> = withConnection(fingerprintSafe = true) {
    apiFactory.fingerprints(it).fingerprintAlerts(
      state = state,
      severity = severity,
      profileId = profileId,
      family = family,
      from = from,
      to = to,
      cursor = cursor,
      limit = limit
    )
  }

  suspend fun fingerprintAlert(id: String): HubResult<FingerprintAlertResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该提醒不存在或已过期。") {
      apiFactory.fingerprints(it).fingerprintAlert(id)
    }

  suspend fun ackFingerprintAlert(
    id: String,
    request: FingerprintAckRequestDto
  ): HubResult<FingerprintAlertAckResponseDto> =
    withConnection(fingerprintSafe = true, notFoundMessage = "该提醒不存在或已过期。") {
      apiFactory.fingerprints(it).ackFingerprintAlert(id, request)
    }

  fun statsEvents(): Flow<SseStatsDto> = callbackFlow {
    val config = withContext(Dispatchers.IO) { connection() }
    if (!config.isComplete) {
      close(IllegalStateException("Hub connection is not configured"))
      return@callbackFlow
    }
    val source = apiFactory.eventSource(config, apiFactory.statsRequest(config), object : EventSourceListener() {
      override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
        if (data.length > 8 * 1024 * 1024) {
          close(IOException("SSE frame is too large"))
          eventSource.cancel()
          return
        }
        runCatching { json.decodeFromString<SseStatsDto>(data).sanitizeForDisplay() }
          .onSuccess { trySend(it) }
          .onFailure { close(it) }
      }

      override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
        if (response?.code == 401) {
          close(SseAuthorizationException())
          return
        }
        close(t ?: IOException("SSE closed with HTTP ${response?.code ?: "unknown"}"))
      }
    })
    awaitClose { source.cancel() }
  }

  private suspend fun <T> withConnection(
    notFoundMessage: String? = null,
    fingerprintSafe: Boolean = false,
    call: suspend (ConnectionConfig) -> T
  ): HubResult<T> {
    val config = try {
      withContext(Dispatchers.IO) { connection() }
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      return HubResult.Failure(HubError("无法读取本机连接设置，请重新保存连接信息。", HubError.Kind.Api))
    }
    return if (!config.isComplete) {
      HubResult.Failure(HubError("请先在设置中保存 Hub 地址和密钥。", HubError.Kind.NotConfigured))
    } else if (fingerprintSafe) {
      fingerprintSafeCall(notFoundMessage) { call(config) }
    } else {
      safeCall(notFoundMessage) { call(config) }
    }
  }

  private suspend fun <T> safeCall(
    notFoundMessage: String? = null,
    call: suspend () -> T
  ): HubResult<T> = try {
    HubResult.Success(call())
  } catch (error: HttpException) {
    val response = error.response()
    val body = runCatching { response?.errorBody()?.string() }.getOrNull()
    val details = parseHubErrorDetails(body, response?.headers()?.get("Retry-After"))
    val message = when (error.code()) {
      401 -> "未授权：请重新登录或检查 Hub 密钥。"
      404 -> notFoundMessage
        ?: "请求未完成：${body.orEmpty().ifBlank { "Hub 未找到请求的资源。" }}"
      422 -> "请求未完成：${body.orEmpty().ifBlank { "请求内容无效。" }}"
      else -> "Hub 返回 HTTP ${error.code()}。"
    }
    HubResult.Failure(
      HubError(
        message = message,
        kind = if (error.code() == 401) HubError.Kind.Unauthorized else HubError.Kind.Api,
        code = details.code,
        retryAfterSeconds = details.retryAfterSeconds
      )
    )
  } catch (_: SerializationException) {
    HubResult.Failure(HubError("Hub 返回的数据格式无法解析，请确认客户端与 Hub 版本兼容。", HubError.Kind.MalformedResponse))
  } catch (error: IOException) {
    HubResult.Failure(HubError("无法连接 Hub：${error.message ?: "网络不可用"}", HubError.Kind.Network))
  } catch (error: IllegalArgumentException) {
    HubResult.Failure(HubError(error.message ?: "Hub 地址无效。", HubError.Kind.Api))
  }

  /**
   * Fingerprint-specific error handling: only typed codes, status and the retry
   * delay are surfaced; no response text or credential is ever included.
   */
  private suspend fun <T> fingerprintSafeCall(
    notFoundMessage: String? = null,
    call: suspend () -> T
  ): HubResult<T> = try {
    HubResult.Success(call())
  } catch (error: HttpException) {
    val response = error.response()
    val body = runCatching { response?.errorBody()?.string() }.getOrNull()
    val details = parseHubErrorDetails(body, response?.headers()?.get("Retry-After"))
    val status = error.code()
    val message = if (status == 404 && notFoundMessage != null) {
      notFoundMessage
    } else {
      fingerprintErrorMessage(status, details.code, details.retryAfterSeconds)
    }
    HubResult.Failure(
      HubError(
        message = message,
        kind = fingerprintErrorKind(status),
        code = details.code,
        retryAfterSeconds = details.retryAfterSeconds
      )
    )
  } catch (_: SerializationException) {
    HubResult.Failure(HubError("Hub 返回的数据格式无法解析，请确认客户端与 Hub 版本兼容。", HubError.Kind.MalformedResponse))
  } catch (_: IOException) {
    HubResult.Failure(HubError("无法连接 Hub，请检查网络后重试。", HubError.Kind.Network))
  } catch (error: IllegalArgumentException) {
    HubResult.Failure(HubError(error.message ?: "Hub 地址无效。", HubError.Kind.Api))
  }
}
