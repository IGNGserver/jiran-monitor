package com.igng.tokenmonitor.android.data.remote

import com.igng.tokenmonitor.android.data.model.ModelCatalog
import com.igng.tokenmonitor.android.data.model.ReportedHistory
import com.igng.tokenmonitor.android.data.model.AccountAlertsDto
import com.igng.tokenmonitor.android.data.model.AccountRunsDto
import com.igng.tokenmonitor.android.data.model.ProbeRequest
import com.igng.tokenmonitor.android.data.model.AccountRequestDto
import com.igng.tokenmonitor.android.data.model.AccountsResponseDto
import com.igng.tokenmonitor.android.data.model.AppUpdateDto
import com.igng.tokenmonitor.android.data.model.AuthSessionResponseDto
import com.igng.tokenmonitor.android.data.model.LoginRequestDto
import com.igng.tokenmonitor.android.data.model.LoginResponseDto
import com.igng.tokenmonitor.android.data.model.OAuthExchangeRequestDto
import com.igng.tokenmonitor.android.data.model.OAuthStartDto
import com.igng.tokenmonitor.android.data.model.RatesResponseDto
import com.igng.tokenmonitor.android.data.model.DevicesResponseDto
import com.igng.tokenmonitor.android.data.model.DeviceResponseDto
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
import com.igng.tokenmonitor.android.data.model.PricingDeleteResponseDto
import com.igng.tokenmonitor.android.data.model.PricingListDto
import com.igng.tokenmonitor.android.data.model.PricingRequestDto
import com.igng.tokenmonitor.android.data.model.PricingResponseDto
import com.igng.tokenmonitor.android.data.model.PricingSuggestionsDto
import com.igng.tokenmonitor.android.data.model.SessionsResponseDto
import com.igng.tokenmonitor.android.data.model.StatsDto
import com.igng.tokenmonitor.android.data.model.UsageRangeDto
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

interface HubApi {
  @GET("api/health") suspend fun health(): HealthDto
  @GET("api/capabilities") suspend fun capabilities(): HubAuthorizationDto
  /** Exchange the owner secret for a revocable per-device token. */
  @POST("api/auth/login") suspend fun login(@Body request: LoginRequestDto): LoginResponseDto
  @GET("api/auth/session") suspend fun authSession(): AuthSessionResponseDto
  @DELETE("api/auth/session") suspend fun logout(): Response<Unit>
  /**
   * Legacy endpoint retained for old Hub protocol tests. AppUpdateRepository does
   * not call it: device updates read the static repository feed directly.
   * The legacy Hub resolves the release
   * channel from [currentVersion] and returns the APK URL and SHA-256; the
   * old phone did not talk to GitHub for the check itself.
   */
  @GET("api/updates") suspend fun updateInfo(
    @Query("platform") platform: String = "android",
    @Query("currentVersion") currentVersion: String
  ): AppUpdateDto
  @GET("api/stats") suspend fun stats(): StatsDto
  /**
   * First-paint snapshot: the same aggregate as [stats], minus the per-device
   * session archive and client×model grain. `/api/stats` now costs megabytes on a
   * large fleet, and the dashboard draws none of the detail it drops.
   */
  @GET("api/stats/summary") suspend fun statsSummary(): StatsDto
  /**
   * One device's complete periods, including the session archive the summary
   * omits. A device page needs one machine, not the whole fleet.
   */
  @GET("api/devices/{id}") suspend fun device(@Path("id") id: String): DeviceResponseDto
  /** The aggregate session list, paged by display cap on the Hub. */
  @GET("api/sessions") suspend fun sessions(
    @Query("period") period: String? = null,
    @Query("deviceId") deviceId: String? = null
  ): SessionsResponseDto
  // [deviceId] scopes the daily/monthly history to one machine.  Without the parameter
  // every trend the client drew was the whole fleet aggregated, which is why the
  // device detail could not show a device's own history.
  @GET("api/history") suspend fun history(@Query("deviceId") deviceId: String? = null): HistoryDto
  /**
   * Conditional history read. Returns the raw [Response] because a `304` is a
   * success for the caller but not a 2xx, so Retrofit would otherwise fail it.
   */
  @GET("api/history")
  suspend fun historyConditional(
    @Query("deviceId") deviceId: String? = null,
    @Header("If-None-Match") ifNoneMatch: String? = null
  ): Response<HistoryDto>
  @GET("api/devices") suspend fun devices(): DevicesResponseDto
  @GET("api/usage/range") suspend fun usageRange(
    @Query("startDate") startDate: String,
    @Query("endDate") endDate: String,
    @Query("startHour") startHour: Int = 0,
    @Query("endHour") endHour: Int = 23,
    @Query("from") from: String? = null,
    @Query("to") to: String? = null
  ): UsageRangeDto
  @GET("api/pricing") suspend fun pricing(): PricingListDto
  @GET("api/pricing/suggestions") suspend fun pricingSuggestions(): PricingSuggestionsDto
  @PUT("api/pricing") suspend fun putPricing(@Body request: PricingRequestDto): PricingResponseDto
  @DELETE("api/pricing") suspend fun deletePricing(
    @Query("model") model: String,
    @Query("deviceId") deviceId: String = "",
    @Query("client") client: String = "",
    @Query("provider") provider: String = ""
  ): PricingDeleteResponseDto

  @GET("api/rates") suspend fun rates(): RatesResponseDto

  @GET("api/accounts/alerts?state=open") suspend fun accountAlerts(): AccountAlertsDto
  @POST("api/accounts/alerts/{alertId}/ack") suspend fun acknowledgeAccountAlert(@Path("alertId") id: String)
  @GET("api/accounts/{id}/fingerprint/runs") suspend fun accountRuns(@Path("id") id: String): AccountRunsDto
  @POST("api/accounts/{id}/fingerprint/run") suspend fun runAccountProbe(
    @Path("id") id: String, @Body body: ProbeRequest
  ): AccountRunsDto

  @GET("api/account-directory") suspend fun accountDirectory(
    @Query("includeArchived") includeArchived: Int?
  ): AccountsResponseDto
  @GET("api/accounts/{id}/models") suspend fun accountModels(
    @Path("id") id: String, @Query("refresh") refresh: Int?
  ): ModelCatalog
  @GET("api/account-directory/{id}/history") suspend fun reportedHistory(@Path("id") id: String): ReportedHistory
  @PATCH("api/account-directory/{id}/preferences") suspend fun patchAccountPreferences(
    @Path("id") id: String, @Body request: kotlinx.serialization.json.JsonObject
  ): AccountsResponseDto
  @GET("api/accounts") suspend fun accounts(): AccountsResponseDto
  @POST("api/accounts") suspend fun addAccount(@Body request: AccountRequestDto): AccountsResponseDto
  @PATCH("api/accounts/{id}") suspend fun patchAccount(
    @Path("id") id: String,
    @Body request: AccountRequestDto
  ): AccountsResponseDto
  @DELETE("api/accounts/{id}") suspend fun deleteAccount(@Path("id") id: String): AccountsResponseDto
  @DELETE("api/accounts/{id}/credential") suspend fun clearAccountCredential(@Path("id") id: String): AccountsResponseDto
  @POST("api/accounts/{id}/refresh") suspend fun refreshAccount(@Path("id") id: String): AccountsResponseDto
  @POST("api/accounts/oauth/start") suspend fun startOAuth(@Body body: Map<String, String>): OAuthStartDto
  @POST("api/accounts/oauth/exchange") suspend fun exchangeOAuth(
    @Body request: OAuthExchangeRequestDto
  ): AccountsResponseDto

  @POST("api/devices/{id}/rename") suspend fun renameDevice(
    @Path("id") id: String,
    @Body body: Map<String, String>
  ): DevicesResponseDto
  @DELETE("api/devices/{id}") suspend fun deleteDevice(@Path("id") id: String): DevicesResponseDto

  // ─── Hub model fingerprints (`/api/model-fingerprints`) ───────────────────
  // Every route, including GET, requires owner authentication; the OkHttp
  // interceptor in HubApiFactory attaches the bearer credential automatically.

  @GET("api/model-fingerprints/options")
  suspend fun fingerprintOptions(): FingerprintOptionsDto

  @GET("api/model-fingerprints/insights")
  suspend fun fingerprintInsights(@Query("referenceId") referenceId: String?): FingerprintInsightsDto

  @GET("api/model-fingerprints/status")
  suspend fun fingerprintStatus(
    @Query("since") since: String? = null
  ): FingerprintStatusDto

  @GET("api/model-fingerprints/profiles")
  suspend fun fingerprintProfiles(
    @Query("limit") limit: Int? = null,
    @Query("cursor") cursor: String? = null
  ): FingerprintProfileListDto

  @GET("api/model-fingerprints/profiles/{id}")
  suspend fun fingerprintProfile(@Path("id") id: String): FingerprintProfileResponseDto

  @POST("api/model-fingerprints/profiles")
  suspend fun createFingerprintProfile(
    @Body request: FingerprintProfileCreateRequestDto
  ): FingerprintProfileResponseDto

  @PATCH("api/model-fingerprints/profiles/{id}")
  suspend fun patchFingerprintProfile(
    @Path("id") id: String,
    @Body request: FingerprintProfilePatchRequestDto
  ): FingerprintProfileResponseDto

  @DELETE("api/model-fingerprints/profiles/{id}")
  suspend fun deleteFingerprintProfile(
    @Path("id") id: String,
    @Query("baseRevision") baseRevision: Long
  ): FingerprintActionResponseDto

  @DELETE("api/model-fingerprints/profiles/{id}/credential")
  suspend fun clearFingerprintCredential(
    @Path("id") id: String,
    @Query("baseRevision") baseRevision: Long
  ): FingerprintProfileResponseDto

  @PUT("api/model-fingerprints/profiles/{id}/schedule")
  suspend fun putFingerprintSchedule(
    @Path("id") id: String,
    @Body request: FingerprintScheduleRequestDto
  ): FingerprintScheduleResponseDto

  @PUT("api/model-fingerprints/profiles/{id}/reference")
  suspend fun putFingerprintReference(
    @Path("id") id: String,
    @Body request: FingerprintReferenceRequestDto
  ): FingerprintReferenceResponseDto

  @POST("api/model-fingerprints/profiles/{id}/review-hold")
  suspend fun reviewFingerprintHold(
    @Path("id") id: String,
    @Body request: FingerprintReviewHoldRequestDto
  ): FingerprintHoldResponseDto

  @POST("api/model-fingerprints/profiles/{id}/runs")
  suspend fun enqueueFingerprintRun(
    @Path("id") id: String,
    @Body request: FingerprintRunRequestDto
  ): FingerprintRunEnqueueResponseDto

  @GET("api/model-fingerprints/runs")
  suspend fun fingerprintRuns(
    @Query("profileId") profileId: String? = null,
    @Query("source") source: String? = null,
    @Query("state") state: String? = null,
    @Query("identity") identity: String? = null,
    @Query("behavior") behavior: String? = null,
    @Query("operationId") operationId: String? = null,
    @Query("from") from: String? = null,
    @Query("to") to: String? = null,
    @Query("cursor") cursor: String? = null,
    @Query("limit") limit: Int? = null
  ): FingerprintRunListDto

  @GET("api/model-fingerprints/runs/{id}")
  suspend fun fingerprintRun(@Path("id") id: String): FingerprintRunResponseDto

  @POST("api/model-fingerprints/runs/{id}/cancel")
  suspend fun cancelFingerprintRun(
    @Path("id") id: String,
    @Body body: Map<String, String>
  ): FingerprintActionResponseDto

  @GET("api/model-fingerprints/alerts")
  suspend fun fingerprintAlerts(
    @Query("state") state: String? = null,
    @Query("severity") severity: String? = null,
    @Query("profileId") profileId: String? = null,
    @Query("family") family: String? = null,
    @Query("from") from: String? = null,
    @Query("to") to: String? = null,
    @Query("cursor") cursor: String? = null,
    @Query("limit") limit: Int? = null
  ): FingerprintAlertListDto

  @GET("api/model-fingerprints/alerts/{id}")
  suspend fun fingerprintAlert(@Path("id") id: String): FingerprintAlertResponseDto

  @POST("api/model-fingerprints/alerts/{id}/ack")
  suspend fun ackFingerprintAlert(
    @Path("id") id: String,
    @Body request: FingerprintAckRequestDto
  ): FingerprintAlertAckResponseDto
}
