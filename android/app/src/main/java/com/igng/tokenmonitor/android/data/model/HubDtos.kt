package com.igng.tokenmonitor.android.data.model

import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

@Serializable
data class HealthDto(
  val ok: Boolean = false,
  val role: String? = null,
  val version: Int? = null,
  val apiVersion: Int? = null,
  val capabilities: HubCapabilitiesDto = HubCapabilitiesDto(),
  val deviceCount: Int? = null,
  val secretRequired: Boolean? = null,
  /** Whether this Hub can issue revocable per-device sessions. */
  val sessionAuth: Boolean = false,
  /** 0 means sessions do not expire while idle; clients do not enforce it. */
  val sessionIdleDays: Int? = null,
  val now: String? = null,
  /** IANA fleet calendar; absent means the device-local fallback. */
  val fleetTimeZone: String? = null
)

@Serializable
data class LoginRequestDto(
  val secret: String,
  val mode: String = "token",
  val platform: String = "android",
  val deviceName: String = "",
  val remember: Boolean = true
)

@Serializable
data class AuthSessionDto(
  val id: String = "",
  val deviceName: String = "",
  val platform: String = "",
  val createdAt: String? = null,
  val lastSeenAt: String? = null,
  val expiresAt: String? = null,
  val current: Boolean = false
)

@Serializable
data class LoginResponseDto(
  val ok: Boolean = false,
  val token: String? = null,
  val session: AuthSessionDto? = null
)

@Serializable
data class AuthSessionResponseDto(
  val ok: Boolean = false,
  val authenticated: Boolean = false,
  val legacy: Boolean = false,
  val session: AuthSessionDto? = null
)

@Serializable
data class AppUpdateDto(
  val platform: String = "android",
  val currentVersion: String = "",
  val currentChannel: String = "stable",
  val available: Boolean = false,
  val installable: Boolean = false,
  val latestVersion: String? = null,
  val latestChannel: String? = null,
  val releaseTag: String? = null,
  val releaseUrl: String? = null,
  val notesUrl: String? = null,
  val publishedAt: String? = null,
  val assetName: String? = null,
  val assetUrl: String? = null,
  val assetSize: Long? = null,
  val sha256: String? = null,
  val installMode: String = "apk",
  val message: String? = null
)

@Serializable
data class HubCapabilitiesDto(
  val stats: Boolean = true,
  val history: Boolean = true,
  val statsStream: Boolean = true,
  val usageRange: Boolean = false,
  val pricing: Boolean = false,
  val deviceDelete: Boolean = false,
  val deviceRename: Boolean = false,
  val publicStats: Boolean = false,
  /**
   * Whether the Hub resolves Android release metadata through `/api/updates`.
   * Older Hubs omit the flag and answer the route with 404; the client must then
   * offer the release page rather than calling the result "up to date".
   */
  val updateCheck: Boolean = false,
  /**
   * Whether the Hub serves the staged first-paint endpoints
   * (`/api/stats/summary`, `/api/devices/{id}`, `/api/sessions`).
   *
   * Absent on an older Hub, and absence must mean "not available": falling back
   * to `/api/stats` is always correct, only slower, whereas calling a
   * `statsSummary` that does not exist would fail the whole refresh.
   */
  val statsSummary: Boolean = false,
  val deviceDetail: Boolean = false,
  val sessionList: Boolean = false,
  val sessionQuery: Boolean = false,
  /**
   * Whether this Hub owns quota accounts (`/api/accounts`).  Defaults to true on
   * purpose: an older Hub that omits the field still has the endpoint, and hiding
   * account management on a missing key would be a regression, not a safety win.
   */
  val hubAccounts: Boolean? = true,
  val accountProbes: Boolean = false,
  val accountDirectory: Boolean = false,
  val disclaimerVersion: String? = null,
  /** Revocable device-session login (`/api/auth/login`). */
  val sessionAuth: Boolean = false,
  /**
   * Hub model fingerprint routes (`/api/model-fingerprints`). Absence means
   * unsupported: older Hubs omit the flag and keep working normally.
   */
  val hubModelFingerprints: Boolean = false,
  /** Major fingerprint contract version; only version 1 is supported here. */
  val modelFingerprintVersion: Int? = null
)

@Serializable
data class HubAuthorizationDto(
  val apiVersion: Int? = null,
  val capabilities: HubCapabilitiesDto = HubCapabilitiesDto(),
  val authenticated: Boolean = false
)

@Serializable
data class StatsDto(
  val staleAfterMs: Long? = null,
  /** IANA calendar shared by periods, history keys and client-computed ranges. */
  val fleetTimeZone: String? = null,
  val periods: PeriodsDto = PeriodsDto(),
  val devices: List<DeviceDto> = emptyList(),
  val projectsIncomplete: Boolean? = null,
  /**
   * Session rows one or more synchronized devices dropped to stay inside the ingest
   * limit.  Without it the sessions screen's own 200-row cap looked like the whole
   * story, while the Hub had already silently omitted detail.
   */
  val sessionDetailsOmitted: Boolean? = null,
  /** A project rollup was itself too large to fit the ingest limit. */
  val periodProjectsOmitted: Boolean? = null,
  /**
   * Whose quota numbers these are: `hub` for the account service, absent when no
   * authority exists.  Surfaced so 限额 can say where it came from instead of
   * implying every device carries its own quota.
   */
  val limitsAuthority: String? = null,
  val historyPreview: HistoryDto? = null,
  /**
   * Revision of the fleet history document. The slim stream frame omits the
   * document, so this is how a client learns the document behind it moved; an
   * unchanged value means the cached copy is still current.
   */
  val historyRevision: String? = null,
  /** Per-device attribution revision; changes when a device's history source moves. */
  val deviceHistoryRevision: String? = null,
  val limits: LimitsDto? = null
)

@Serializable
data class HistoryBreakdownDto(
  val tokens: Double = 0.0,
  val cost: Double = 0.0,
  val messages: Double = 0.0
)

@Serializable
data class HistoryDayDto(
  val date: String = "",
  val tokens: Double = 0.0,
  val cost: Double = 0.0,
  val activeTimeMs: Double = 0.0,
  val perClient: Map<String, HistoryBreakdownDto> = emptyMap(),
  val perModel: Map<String, HistoryBreakdownDto> = emptyMap()
)

@Serializable
data class HistoryMonthDto(
  val month: String = "",
  val tokens: Double = 0.0,
  val cost: Double = 0.0,
  val activeTimeMs: Double = 0.0,
  val perClient: Map<String, HistoryBreakdownDto> = emptyMap(),
  val perModel: Map<String, HistoryBreakdownDto> = emptyMap()
)

/** Full /api/history payload (includes perClient/perModel stacks). */
@Serializable
data class HistoryDto(
  val daily: List<HistoryDayDto> = emptyList(),
  val monthly: List<HistoryMonthDto> = emptyList(),
  val summary: HistorySummaryDto = HistorySummaryDto()
)

typealias HistoryPreviewDto = HistoryDto

@Serializable
data class HistorySummaryDto(
  val totalTokens: Double = 0.0,
  val totalCost: Double = 0.0,
  val activeDays: Double = 0.0,
  val currentStreak: Double = 0.0,
  val longestStreak: Double = 0.0,
  val peakDayTokens: Double = 0.0,
  val favoriteModel: String? = null,
  val messages: Double = 0.0,
  val activeTimeMs: Double = 0.0
)

@Serializable
data class LimitsDto(
  val updatedAt: String? = null,
  val refreshMs: Long? = null,
  val providers: List<LimitProviderDto> = emptyList()
)

@Serializable
data class LimitProviderDto(
  val provider: String = "",
  val accountKey: String? = null,
  val accountEmail: String? = null,
  val accountLabel: String? = null,
  val accountName: String? = null,
  val plan: String? = null,
  val planType: String? = null,
  val planLabel: String? = null,
  val workspaceKind: String? = null,
  val status: String? = null,
  val source: String? = null,
  val updatedAt: String? = null,
  val balanceUsd: Double? = null,
  val balance: BalanceDto? = null,
  val resetCredits: ResetCreditsDto? = null,
  val windows: List<LimitWindowDto> = emptyList(),
  val stale: Boolean = false,
  val reporting: QuotaReportingDto? = null,
  val displayName: String? = null
)

@Serializable
data class QuotaReportingDto(
  val sourceId: String,
  val sourceName: String,
  val sourceKind: String? = null,
  val receivedAt: String? = null,
  val staleAt: String? = null,
  val expiresAt: String? = null
)

@Serializable
data class BalanceDto(
  val amount: Double? = null,
  val currency: String? = null,
  val todaySpend: Double? = null,
  val weekSpend: Double? = null,
  val monthSpend: Double? = null,
  val allTimeSpend: Double? = null
)

@Serializable
data class ResetCreditsDto(
  val availableCount: Double? = null,
  val totalCount: Double? = null,
  val available: Double? = null,
  val total: Double? = null,
  val remaining: Double? = null,
  val limit: Double? = null
)

@Serializable
data class LimitWindowDto(
  val kind: String = "",
  val label: String? = null,
  val used: Double? = null,
  val limit: Double? = null,
  val remaining: Double? = null,
  val usedPercent: Double? = null,
  val remainingPercent: Double? = null,
  val resetsAt: String? = null,
  val windowMinutes: Double? = null,
  val resetDescription: String? = null,
  val metric: String? = null,
  val detail: String? = null,
  val showMeter: Boolean = true
)

/**
 * The device-local calendar windows behind `today` / `month`, as the Hub
 * normalizes them (`src/shared/usage.js` `normalizePeriodWindows`): each window
 * carries the UTC instant it ends (`endsAt`) plus the device-local `key` for
 * reference.
 *
 * Not a `Map<String, PeriodWindowDto>`: the Hub writes the IANA `timeZone` that
 * produced the keys as a *sibling* string beside the two window objects
 * (`docs/API.md`), so a homogeneous value-typed map would fail to decode the whole
 * stats / devices / stream document the moment a host resolves a zone.
 */
@Serializable
data class PeriodWindowsDto(
  val today: PeriodWindowDto? = null,
  val month: PeriodWindowDto? = null,
  val timeZone: String? = null
)

@Serializable
data class PeriodWindowDto(
  val endsAt: String? = null,
  val key: String? = null
)

@Serializable
data class PeriodsDto(
  val today: PeriodDto = PeriodDto(),
  val month: PeriodDto = PeriodDto(),
  val allTime: PeriodDto = PeriodDto()
)

@Serializable
data class PeriodDto(
  val totalTokens: Long = 0,
  val costUsd: Double = 0.0,
  val clients: Map<String, Long> = emptyMap(),
  val clientCosts: Map<String, Double> = emptyMap(),
  val models: Map<String, Long> = emptyMap(),
  val modelCosts: Map<String, Double> = emptyMap(),
  val modelOutputs: Map<String, Long> = emptyMap(),
  val modelCacheReads: Map<String, Long> = emptyMap(),
  val modelCacheWrites: Map<String, Long> = emptyMap(),
  val clientModels: Map<String, Map<String, Long>> = emptyMap(),
  val clientModelCosts: Map<String, Map<String, Double>> = emptyMap(),
  val projects: Map<String, ProjectDto> = emptyMap(),
  val sessions: Map<String, SessionDto> = emptyMap(),
  /**
   * Sparse provenance map: a client is present only when *some* of its tokens were
   * estimated from message content rather than an exact meter.  `null`/absent means
   * "not estimated", which is not the same as `false` from a client that reported
   * nothing.  `docs/API.md` is the authority; the web UI renders these with a `~`
   * prefix, and without the field the client showed a guess with the same weight as
   * a measurement.
   */
  val clientEstimated: Map<String, Boolean> = emptyMap(),
  /**
   * Credits consumed in the provider's own metered unit.  Only Qoder publishes this,
   * and for Qoder it is the *only* exact figure: Qoder bills in credits and leaves
   * every token field of its usage block at zero, so a client that ignores this map
   * shows Qoder as using nothing at all.
   */
  val clientCredits: Map<String, Double> = emptyMap(),
  /** Client×model grain of [clientCredits]; forwarded for the same reason. */
  val clientModelCredits: Map<String, Map<String, Double>> = emptyMap(),
  /** Unified per-client token/cost provenance and native provider meters. */
  val clientMeasurements: Map<String, ClientMeasurementDto> = emptyMap(),
  /** Period-level "at least one row here was estimated". */
  val estimated: Boolean = false
)

@Serializable
data class ProjectDto(
  val label: String? = null,
  val tokens: Long = 0,
  val costUsd: Double = 0.0,
  val clients: Map<String, Long> = emptyMap()
)

@Serializable
data class SessionDto(
  val client: String? = null,
  val sessionId: String? = null,
  val projectId: String? = null,
  val projectLabel: String? = null,
  val totalTokens: Long = 0,
  val costUsd: Double = 0.0,
  val messageCount: Long = 0,
  val inputTokens: Long? = null,
  val outputTokens: Long? = null,
  val cacheReadTokens: Long? = null,
  val cacheWriteTokens: Long? = null,
  val reasoningTokens: Long? = null,
  val startedAt: String? = null,
  val lastUsedAt: String? = null,
  val models: Map<String, Long> = emptyMap(),
  val modelCosts: Map<String, Double> = emptyMap(),
  /** Credits for this session; see [PeriodDto.clientCredits]. */
  val credits: Double? = null,
  val modelCredits: Map<String, Double> = emptyMap(),
  val deviceId: String? = null,
  val deviceName: String? = null
)

@Serializable
data class NativeMeterDto(
  val value: Double = 0.0,
  val provenance: String = "unknown"
)

@Serializable
data class ClientMeasurementDto(
  val tokens: String? = null,
  val costUsd: String? = null,
  val meters: Map<String, NativeMeterDto> = emptyMap()
)

@Serializable
data class DeviceDto(
  val deviceId: String? = null,
  val hostname: String? = null,
  val platform: String? = null,
  val osName: String? = null,
  val osVersion: String? = null,
  val agentRuntime: String? = null,
  val updatedAt: String? = null,
  val receivedAt: String? = null,
  val stale: Boolean = false,
  val clientStatus: Map<String, String> = emptyMap(),
  val wslStatus: WslStatusDto? = null,
  val periods: PeriodsDto = PeriodsDto(),
  /**
   * Never populated.  The Hub deletes `limits` from every device record before it
   * answers (`src/hub/server.js`: `delete device.limits`), because quota is
   * Hub-owned account state, not per-device state — see `stats.limitsAuthority`.
   * Kept so the shape still round-trips a device record read straight off the wire,
   * and the client must not build UI on it.
   */
  val limits: LimitsDto? = null,
  /** Real calendar boundaries behind `today` / `month` / `allTime`. */
  val periodWindows: PeriodWindowsDto = PeriodWindowsDto(),
  val agentVersion: String? = null,
  val trackedClients: List<String> = emptyList(),
  val projectsEnabled: Boolean? = null
)

@Serializable
data class WslStatusDto(
  val state: String? = null,
  val detected: List<String> = emptyList(),
  val withData: List<String> = emptyList()
)

@Serializable
data class DevicesResponseDto(val devices: List<DeviceDto> = emptyList())

/** One device's full periods, from `/api/devices/{id}`. */
@Serializable
data class DeviceResponseDto(val device: DeviceDto? = null)

/**
 * The aggregate session list from `/api/sessions`.
 *
 * [total] is the number of rows the Hub holds and [shown] the number it returned
 * after its display cap; the list is capped rather than complete, so the screen
 * can say so instead of presenting a truncated list as the whole archive.
 */
@Serializable
data class SessionsResponseDto(
  val total: Int = 0,
  val shown: Int = 0,
  val sessions: List<SessionRowDto> = emptyList()
)

/** A [SessionDto] plus the period it was drawn from. */
@Serializable
data class SessionRowDto(
  val key: String? = null,
  val period: String? = null,
  val deviceId: String? = null,
  val hostname: String? = null,
  val client: String? = null,
  val sessionId: String? = null,
  val projectId: String? = null,
  val projectLabel: String? = null,
  val totalTokens: Long = 0,
  val costUsd: Double = 0.0,
  val messageCount: Long = 0,
  val inputTokens: Long? = null,
  val outputTokens: Long? = null,
  val cacheReadTokens: Long? = null,
  val cacheWriteTokens: Long? = null,
  val reasoningTokens: Long? = null,
  val startedAt: String? = null,
  val lastUsedAt: String? = null,
  val models: Map<String, Long> = emptyMap(),
  val modelCosts: Map<String, Double> = emptyMap(),
  val credits: Double? = null,
  val modelCredits: Map<String, Double> = emptyMap()
)

@Serializable
data class PricingDto(
  val id: Long? = null,
  val model: String = "",
  /** Scope fields are always strings; empty means wildcard/any. */
  val deviceId: String = "",
  val client: String = "",
  val provider: String = "",
  val inputPricePerMillion: Double = 0.0,
  val outputPricePerMillion: Double = 0.0,
  val cacheReadPricePerMillion: Double = 0.0,
  val cacheWritePricePerMillion: Double = 0.0,
  val source: String = "manual",
  val updatedAt: String? = null
)

@Serializable
data class PricingListDto(val pricing: List<PricingDto> = emptyList())

@Serializable
data class PricingSuggestionDto(
  val deviceId: String = "",
  val client: String = "",
  val provider: String = "",
  val model: String = ""
)

@Serializable
data class PricingSuggestionsDto(val suggestions: List<PricingSuggestionDto> = emptyList())

@Serializable
data class PricingRequestDto(
  val model: String,
  val deviceId: String = "",
  val client: String = "",
  val provider: String = "",
  val inputPricePerMillion: Double,
  val outputPricePerMillion: Double,
  val cacheReadPricePerMillion: Double,
  val cacheWritePricePerMillion: Double
)

@Serializable
data class PricingResponseDto(val ok: Boolean = false, val pricing: PricingDto? = null)

@Serializable
data class PricingDeleteResponseDto(val ok: Boolean = false, val deleted: Boolean = false)

@Serializable
data class UsageRangeDto(
  val from: String = "",
  val to: String = "",
  val startDate: String? = null,
  val endDate: String? = null,
  val startHour: Int? = null,
  val endHour: Int? = null,
  val source: String = "",
  val totalTokens: Long = 0,
  val costUsd: Double = 0.0,
  val clients: Map<String, Long> = emptyMap(),
  val clientCosts: Map<String, Double> = emptyMap(),
  val models: Map<String, Long> = emptyMap(),
  val modelCosts: Map<String, Double> = emptyMap(),
  val clientModels: Map<String, Map<String, Long>> = emptyMap(),
  val clientModelCosts: Map<String, Map<String, Double>> = emptyMap(),
  val projects: Map<String, ProjectDto> = emptyMap(),
  val sessions: Map<String, SessionDto> = emptyMap(),
  /**
   * Sparse provenance map: a client is present only when *some* of its tokens were
   * estimated from message content rather than an exact meter.  `null`/absent means
   * "not estimated", which is not the same as `false` from a client that reported
   * nothing.  `docs/API.md` is the authority; the web UI renders these with a `~`
   * prefix, and without the field the client showed a guess with the same weight as
   * a measurement.
   */
  val clientEstimated: Map<String, Boolean> = emptyMap(),
  /**
   * Credits consumed in the provider's own metered unit.  Only Qoder publishes this,
   * and for Qoder it is the *only* exact figure: Qoder bills in credits and leaves
   * every token field of its usage block at zero, so a client that ignores this map
   * shows Qoder as using nothing at all.
   */
  val clientCredits: Map<String, Double> = emptyMap(),
  /** Client×model grain of [clientCredits]; forwarded for the same reason. */
  val clientModelCredits: Map<String, Map<String, Double>> = emptyMap(),
  val clientMeasurements: Map<String, ClientMeasurementDto> = emptyMap(),
  /** Period-level "at least one row here was estimated". */
  val estimated: Boolean = false
)

@Serializable
data class SseStatsDto(
  val type: String? = null,
  val reason: String? = null,
  val stats: StatsDto? = null,
  val at: String? = null
)

// ─── Hub-owned accounts and rates ───────────────────────────────────────────
//
// Managing quota accounts and reading display rates is the reason the client is
// more than a read-only mirror: quota was displayed but never managed, and cost
// was shown only in USD.  Field names follow `docs/API.md`; a credential is
// *never* present in a response, so no DTO here can hold one — the request type
// below is the only place a credential exists, and it is written and forgotten.

@Serializable
data class HubAccountDto(
  val quotaProbeEnabled: Boolean = true,
  val fingerprintProbeEnabled: Boolean = false,
  val disclaimerAcceptedVersion: String = "",
  val fingerprintConfig: ProbeConfig? = null,
  val fingerprint: ProbeSummary? = null,
  val id: String = "",
  val provider: String = "",
  val name: String? = null,
  val label: String? = null,
  val accountEmail: String? = null,
  val accountName: String? = null,
  val plan: String? = null,
  val enabled: Boolean = true,
  val status: String? = null,
  val lastSuccessAt: String? = null,
  val lastAttemptAt: String? = null,
  val lastError: String? = null,
  /** Whether the Hub still holds a credential for this account.  Absent when the
   *  Hub was asked without credential metadata, so `null` means "unknown". */
  val credentialConfigured: Boolean? = null,
  val credentialMetadata: JsonObject? = null,
  /**
   * This account's current quota snapshot.  The Hub stores one provider row per
   * account, so this is a single [LimitProviderDto] — not a [LimitsDto] wrapper.
   * Typing it as the wrapper decoded to an empty `providers` list and blanked the
   * account's 当前额度 section.
   */
  val limits: LimitProviderDto? = null,
  val displayName: String? = null,
  val origin: String = "managed",
  val archived: Boolean = false,
  val sourceName: String? = null,
  val capabilities: AccountCapabilities? = null,
  val preferences: AccountPreferences = AccountPreferences(),
  val modelChecks: List<ReportedCheck> = emptyList(),
  val alerts: List<String> = emptyList()
) {
  val managed get() = origin == "managed"
  val canRun get() = managed && capabilities?.runFingerprint != false
  val canDiscover get() = managed && capabilities?.modelCatalog == true
  val canEditCredential get() = managed && capabilities?.editCredential != false
  val canTypeModel get() = managed && capabilities?.manualModel != false
}

@Serializable
data class AccountsResponseDto(
  val ok: Boolean = false,
  val authority: String? = null,
  /**
   * Provider ids the Hub can manage (`claude`, `codex`, …).  The wire value is a
   * `List<String>` — the add-account picker uses the client's own provider table,
   * so this field is informational; typing it as `List<LimitProviderDto>` failed
   * to decode every `/api/accounts` response.
   */
  val providers: List<String> = emptyList(),
  val accounts: List<HubAccountDto> = emptyList()
)

/**
 * Create/update body.  [credential] is a provider-shaped object the caller assembles
 * and never reads back: the Hub stores it encrypted and does not echo it.
 */
@Serializable
data class AccountRequestDto(
  val provider: String = "",
  val name: String? = null,
  val label: String? = null,
  val enabled: Boolean? = null,
  val credential: kotlinx.serialization.json.JsonObject? = null,
  val quotaProbeEnabled: Boolean? = null,
  val fingerprintProbeEnabled: Boolean? = null,
  val disclaimerAcceptedVersion: String? = null,
  val fingerprintConfig: ProbeConfig? = null
) {
  override fun toString() = "AccountRequestDto(redacted)"
}

@Serializable
data class OAuthStartDto(
  val ok: Boolean = false,
  val sessionId: String? = null,
  val authUrl: String? = null,
  val provider: String? = null,
  val error: String? = null
) {
  override fun toString() = "OAuthStartDto(redacted)"
}

/**
 * Exchange body.  `redirectUrl` is deliberately permissive — a provider may hand back
 * a full callback URL, a bare query string, or just a code (`docs/API.md`); the client
 * forwards whatever the user pasted without trying to parse it.
 */
@Serializable
data class OAuthExchangeRequestDto(
  val sessionId: String = "",
  val redirectUrl: String = "",
  val name: String? = null,
  val label: String? = null,
  /** When set, the Hub re-authorizes that account in place instead of adding one. */
  val accountId: String? = null,
  val quotaProbeEnabled: Boolean? = null
) {
  override fun toString() = "OAuthExchangeRequestDto(redacted)"
}

@Serializable
data class RatesResponseDto(
  val ok: Boolean = false,
  val rates: Map<String, Double> = emptyMap(),
  val date: String? = null,
  val source: String? = null
)

// ─── Hub model fingerprints (`/api/model-fingerprints`) ─────────────────────
//
// Wire names follow FINGERPRINT_API_CONTRACT.md. Revisions are JSON numbers and
// are modeled as Long. Write-only credentials exist only on request DTOs: no
// response DTO has a key field, and request DTOs override `toString()` so a
// stray log line cannot print one.

// PATCH merges a partial recipe into the saved recipe. Always send explicit
// defaults so changing a comparison back to an identity check takes effect.
@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class FingerprintRecipeDto(
  @EncodeDefault val id: String = "identity_v1",
  @EncodeDefault val preset: String = "standard",
  @EncodeDefault val outputCap: Int = 128
)

@Serializable
data class FingerprintLimitsDto(
  val maxProfiles: Int = 50,
  val maxEnabledSchedules: Int = 20,
  val maxQueuedRuns: Int = 20,
  val maxActiveRuns: Int = 2,
  val maxActivePerOrigin: Int = 1,
  val maxActivePerProfile: Int = 1,
  val manualAdmissionsPerMinute: Int = 4,
  val routeCooldownSeconds: Int = 60,
  val manualSuppressionSeconds: Int = 900,
  val windowHours: Int = 24,
  val requestsPerHub: Int = 96,
  val outputUnitsPerHub: Int = 49152,
  val requestsPerOrigin: Int = 48,
  val requestsPerRoute: Int = 32,
  val maxBatchRequests: Int = 8,
  val maxBatchOutputUnits: Int = 16384
)

@Serializable
data class FingerprintDestinationsDto(
  val publicHttpsOnly: Boolean = true,
  val thirdPartyPorts: Boolean = false,
  val allowPrivateNetworkOptIn: Boolean = true,
  val lanAllowlistConfigured: Boolean = false
)

@Serializable
data class FingerprintExecutionDto(
  val state: String = "blocked",
  val blockedReason: String? = null,
  val dispatchEnabled: Boolean = false,
  val workerReady: Boolean = false,
  val keyringReady: Boolean = false
)

@Serializable
data class FingerprintOptionsDto(
  val version: Int = 1,
  val protocols: List<String> = emptyList(),
  val protocolPaths: Map<String, String> = emptyMap(),
  val recipes: List<String> = emptyList(),
  val recipeRequests: Map<String, Int> = emptyMap(),
  val presets: List<String> = emptyList(),
  val defaultOutputCaps: Map<String, Int> = emptyMap(),
  val outputCaps: List<Int> = emptyList(),
  val intervalsMinutes: List<Int> = emptyList(),
  val authKinds: List<String> = emptyList(),
  val limits: FingerprintLimitsDto = FingerprintLimitsDto(),
  val destinations: FingerprintDestinationsDto = FingerprintDestinationsDto(),
  val execution: FingerprintExecutionDto = FingerprintExecutionDto(),
  val ready: Boolean = false,
  val asOf: String? = null,
  val insightsVersion: Int? = null
)

typealias FingerprintOptionsResponseDto = FingerprintOptionsDto

@Serializable
data class FingerprintInsightsDto(
  val days: Int,
  val reference: FingerprintInsightReferenceDto? = null,
  val items: List<FingerprintChannelDto>
)

@Serializable
data class FingerprintInsightReferenceDto(
  val id: String,
  val host: String,
  val expectedModel: String,
  val inputTotal: Long? = null,
  val createdAt: String,
  val review: String? = null,
  val reviewAt: String? = null
)

@Serializable
data class FingerprintAgreementDto(
  val task: Int,
  val matching: Int,
  val comparable: Int
)

@Serializable
data class FingerprintPatternDto(
  val first: Int,
  val second: Int,
  val differentTasks: List<Int>
)

@Serializable
data class FingerprintChannelDto(
  val profileId: String,
  val name: String,
  val expectedModel: String,
  val protocol: String,
  val recipe: String,
  val preset: String,
  val outputCap: Int,
  val runs: Int,
  val successful: Int,
  val medianMs: Double? = null,
  val mixedLabels: Int,
  val unexpectedLabels: Int,
  val alternating: Boolean? = null,
  val comparison: String,
  val matching: Int,
  val comparable: Int,
  val inputMedian: Double? = null,
  val inputDelta: Double? = null,
  val taskAgreement: List<FingerprintAgreementDto> = emptyList(),
  val excluded: Map<String, Int>? = null,
  val patternEvidence: FingerprintPatternDto? = null,
  val recent: List<FingerprintInsightStepDto> = emptyList()
)

@Serializable
data class FingerprintInsightStepDto(
  val id: String,
  val at: String,
  val ok: Boolean,
  val behavior: String? = null,
  val changedTasks: List<Int>? = null,
  val exclusion: String? = null
)

@Serializable
data class FingerprintScheduleDto(
  val enabled: Boolean = false,
  val intervalMinutes: Int? = null,
  val nextSlotAt: String? = null,
  val dueAt: String? = null,
  val consentAt: String? = null,
  val blockedUntil: String? = null,
  val pauseReason: String? = null,
  val lastSkip: String? = null
)

@Serializable
data class FingerprintObservedModelDto(
  val model: String = "",
  val count: Int = 0
)

@Serializable
data class FingerprintRunSummaryDto(
  val runId: String? = null,
  val at: String? = null,
  val outcome: String? = null,
  val identity: String? = null,
  val behavior: String? = null,
  val observed: List<FingerprintObservedModelDto> = emptyList(),
  val valid: Int = 0,
  val planned: Int = 0,
  val reasonCodes: List<String> = emptyList()
)

@Serializable
data class FingerprintProfileDto(
  val id: String = "",
  val name: String = "",
  val baseUrl: String = "",
  val protocol: String = "",
  val requestedModel: String = "",
  val expectedModel: String = "",
  val acceptedAliases: List<String> = emptyList(),
  val recipe: FingerprintRecipeDto = FingerprintRecipeDto(),
  val authKind: String = "api_key",
  val credentialConfigured: Boolean = false,
  val allowPrivateNetwork: Boolean = false,
  val configRevision: Long = 0,
  val evidenceRevision: Long = 0,
  val bindingRevision: Long = 0,
  val planVersion: String = "",
  val schedulePlans: Map<String, String> = emptyMap(),
  val referenceId: String? = null,
  val schedule: FingerprintScheduleDto = FingerprintScheduleDto(),
  val manualCheckReady: Boolean = false,
  val scheduleBlockedReason: String? = null,
  val failureStreak: Int = 0,
  val lastRunId: String? = null,
  val lastGoodAt: String? = null,
  val last: FingerprintRunSummaryDto? = null,
  val lastGood: FingerprintRunSummaryDto? = null,
  val activeRunId: String? = null,
  val createdAt: String? = null
)

@Serializable
data class FingerprintReferenceDto(
  val id: String = "",
  val createdAt: String? = null,
  val sourceRunIds: List<String> = emptyList(),
  val recipeVersion: String? = null,
  val evaluatorVersion: String? = null,
  val choices: JsonElement? = null
)

@Serializable
data class FingerprintCostBoundsDto(
  val requests: Int = 0,
  val maxOutputUnits: Int = 0
)

@Serializable
data class FingerprintUsageDto(
  val input: Long? = null,
  val output: Long? = null,
  val reasoning: Long? = null
)

@Serializable
data class FingerprintRunDto(
  val id: String = "",
  val profileId: String = "",
  val state: String = "",
  val source: String = "",
  val operationId: String? = null,
  val planned: Int = 0,
  val sent: Int = 0,
  val valid: Int = 0,
  val outcome: String? = null,
  val identity: String? = null,
  val behavior: String? = null,
  val eligible: Boolean = false,
  val changed: Int? = null,
  val comparable: Int? = null,
  val observed: List<FingerprintObservedModelDto> = emptyList(),
  val reasonCodes: List<String> = emptyList(),
  val errorCode: String? = null,
  val referenceId: String? = null,
  val requestedModel: String = "",
  val expectedModel: String = "",
  val acceptedAliases: List<String> = emptyList(),
  val protocol: String = "",
  val recipe: FingerprintRecipeDto = FingerprintRecipeDto(),
  val configRevision: Long = 0,
  val evidenceRevision: Long = 0,
  val bindingRevision: Long = 0,
  val planVersion: String = "",
  val host: String = "",
  val queuedAt: String? = null,
  val startedAt: String? = null,
  val finishedAt: String? = null,
  val retryAt: String? = null,
  val costBounds: FingerprintCostBoundsDto = FingerprintCostBoundsDto(),
  val usage: FingerprintUsageDto? = null
)

@Serializable
data class FingerprintSampleDto(
  val ordinal: Int = 0,
  val taskId: String? = null,
  val state: String? = null,
  val model: String? = null,
  val choice: String? = null,
  val finishReason: String? = null,
  val outcome: String? = null,
  val errorCode: String? = null,
  val inputUnits: Long? = null,
  val outputUnits: Long? = null,
  val reasoningUnits: Long? = null,
  val elapsedMs: Long? = null,
  val sentAt: String? = null
)

@Serializable
data class FingerprintRunResponseDto(
  val run: FingerprintRunDto? = null,
  val samples: List<FingerprintSampleDto> = emptyList(),
  val samplesExpired: Boolean = false,
  val asOf: String? = null
)

typealias FingerprintRunDetailDto = FingerprintRunResponseDto

@Serializable
data class FingerprintRunListDto(
  val items: List<FingerprintRunDto> = emptyList(),
  val nextCursor: String? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintAlertDto(
  val id: String = "",
  val profileId: String = "",
  val profileName: String? = null,
  val family: String = "",
  val cause: String = "",
  val state: String = "",
  val severity: String = "",
  val revision: Long = 0,
  val occurrences: Int = 0,
  val firstSeen: String? = null,
  val lastSeen: String? = null,
  val firstRunId: String? = null,
  val lastRunId: String? = null,
  val runIds: List<String> = emptyList(),
  val acknowledgedAt: String? = null,
  val resolvedAt: String? = null,
  val resolution: String? = null,
  val summary: JsonObject? = null,
  val suggestedAction: String? = null
)

@Serializable
data class FingerprintAlertListDto(
  val items: List<FingerprintAlertDto> = emptyList(),
  val nextCursor: String? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintAlertResponseDto(
  val alert: FingerprintAlertDto? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintAlertAckResponseDto(
  val alert: FingerprintAlertDto? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintStatusDto(
  val revision: String = "",
  val asOf: String? = null,
  val executionState: String = "",
  val blockedReason: String? = null,
  val ready: Boolean = false,
  val workerReady: Boolean = false,
  val dispatchEnabled: Boolean = false,
  val keyringReady: Boolean = false,
  val openCount: Int = 0,
  val unacknowledgedCount: Int = 0,
  val acknowledgedCount: Int = 0,
  val highestSeverity: String? = null,
  val activeRunCount: Int = 0,
  val nextDueAt: String? = null,
  val recentIncidentIds: List<String> = emptyList(),
  val unchanged: Boolean = false
)

@Serializable
data class FingerprintInvalidatedDto(
  val evidence: Boolean = false,
  val reference: Boolean = false,
  val schedule: Boolean = false
)

@Serializable
data class FingerprintProfileResponseDto(
  val profile: FingerprintProfileDto? = null,
  val invalidated: FingerprintInvalidatedDto? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintProfileListDto(
  val items: List<FingerprintProfileDto> = emptyList(),
  val nextCursor: String? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintScheduleResponseDto(
  val profile: FingerprintProfileDto? = null,
  val serverTime: String? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintReferenceResponseDto(
  val profile: FingerprintProfileDto? = null,
  val reference: FingerprintReferenceDto? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintOriginHoldDto(
  val blockedUntil: String? = null,
  val reviewRequired: Boolean = false
)

@Serializable
data class FingerprintHoldResponseDto(
  val profile: FingerprintProfileDto? = null,
  val hold: FingerprintOriginHoldDto? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintRunEnqueueResponseDto(
  val runId: String = "",
  val state: String = "",
  val planned: Int = 0,
  val queuedAt: String? = null,
  val statusPath: String? = null,
  val duplicate: Boolean = false,
  val asOf: String? = null
)

@Serializable
data class FingerprintActionResponseDto(
  val id: String = "",
  val state: String? = null,
  val cancelRequested: Boolean? = null,
  val deletedAt: String? = null,
  val asOf: String? = null
)

@Serializable
data class FingerprintCredentialDto(
  val kind: String,
  val apiKey: String
) {
  override fun toString(): String = "FingerprintCredentialDto(kind=$kind, apiKey=***)"
}

@Serializable
data class FingerprintProfileCreateRequestDto(
  val profileId: String,
  val name: String,
  val baseUrl: String,
  val protocol: String,
  val requestedModel: String,
  val expectedModel: String,
  val acceptedAliases: List<String>? = null,
  val recipe: FingerprintRecipeDto? = null,
  val allowPrivateNetwork: Boolean? = null,
  val credential: FingerprintCredentialDto
) {
  override fun toString(): String =
    "FingerprintProfileCreateRequestDto(profileId=$profileId, name=$name, baseUrl=$baseUrl, " +
      "protocol=$protocol, requestedModel=$requestedModel, expectedModel=$expectedModel, " +
      "acceptedAliases=$acceptedAliases, recipe=$recipe, allowPrivateNetwork=$allowPrivateNetwork, " +
      "credential=***)"
}

@Serializable
data class FingerprintProfilePatchRequestDto(
  val baseRevision: Long,
  val name: String? = null,
  val baseUrl: String? = null,
  val protocol: String? = null,
  val requestedModel: String? = null,
  val expectedModel: String? = null,
  val acceptedAliases: List<String>? = null,
  val recipe: FingerprintRecipeDto? = null,
  val allowPrivateNetwork: Boolean? = null,
  val replaceCredential: FingerprintCredentialDto? = null
) {
  override fun toString(): String =
    "FingerprintProfilePatchRequestDto(baseRevision=$baseRevision, name=$name, baseUrl=$baseUrl, " +
      "protocol=$protocol, requestedModel=$requestedModel, expectedModel=$expectedModel, " +
      "acceptedAliases=$acceptedAliases, recipe=$recipe, allowPrivateNetwork=$allowPrivateNetwork, " +
      "replaceCredential=${if (replaceCredential != null) "***" else "null"})"
}

@Serializable
data class FingerprintScheduleRequestDto(
  val baseRevision: Long,
  val enabled: Boolean,
  val intervalMinutes: Int? = null,
  val acceptedPlanVersion: String? = null
)

@Serializable
data class FingerprintRunRequestDto(
  val operationId: String,
  val baseRevision: Long,
  val acceptedPlanVersion: String
)

@Serializable
data class FingerprintReferenceRequestDto(
  val baseRevision: Long,
  val runIds: List<String>
)

@Serializable
data class FingerprintAckRequestDto(
  val baseRevision: Long
)

@Serializable
data class FingerprintReviewHoldRequestDto(
  val baseRevision: Long
)
