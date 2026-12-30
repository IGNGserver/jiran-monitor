package com.igng.tokenmonitor.android.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.igng.tokenmonitor.android.data.local.UserPreferencesStore
import com.igng.tokenmonitor.android.data.model.DeviceDto
import com.igng.tokenmonitor.android.data.model.FleetCalendar
import com.igng.tokenmonitor.android.data.model.AccountPreferences
import com.igng.tokenmonitor.android.data.model.ModelCatalog
import com.igng.tokenmonitor.android.data.model.ReportedCheck
import com.igng.tokenmonitor.android.data.model.AccountRequestDto
import com.igng.tokenmonitor.android.data.model.AccountAlert
import com.igng.tokenmonitor.android.data.model.AccountRun
import com.igng.tokenmonitor.android.data.model.AccountsResponseDto
import com.igng.tokenmonitor.android.data.model.ProbeDraft
import com.igng.tokenmonitor.android.data.model.ProbeEdit
import com.igng.tokenmonitor.android.data.model.canEditAccounts
import com.igng.tokenmonitor.android.data.model.canOpenAccounts
import com.igng.tokenmonitor.android.data.model.afterAcknowledgement
import com.igng.tokenmonitor.android.data.repository.persistPrice
import com.igng.tokenmonitor.android.data.model.ProbeRequest
import com.igng.tokenmonitor.android.data.model.supportsAccountProbes
import com.igng.tokenmonitor.android.data.model.validAccountId
import com.igng.tokenmonitor.android.data.model.FingerprintAckRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintProfileDto
import com.igng.tokenmonitor.android.data.model.FingerprintReferenceRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintReviewHoldRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintRunRequestDto
import com.igng.tokenmonitor.android.data.model.FingerprintScheduleRequestDto
import com.igng.tokenmonitor.android.data.model.HubAccountDto
import com.igng.tokenmonitor.android.data.model.OAuthExchangeRequestDto
import com.igng.tokenmonitor.android.data.model.OAuthStartDto
import com.igng.tokenmonitor.android.data.model.HistoryDto
import com.igng.tokenmonitor.android.data.model.HubAuthorizationDto
import com.igng.tokenmonitor.android.data.model.PeriodDto
import com.igng.tokenmonitor.android.data.model.PricingDto
import com.igng.tokenmonitor.android.data.model.PricingRequestDto
import com.igng.tokenmonitor.android.data.model.PricingSuggestionDto
import com.igng.tokenmonitor.android.data.model.StatsDto
import com.igng.tokenmonitor.android.data.model.UsageRangeDto
import com.igng.tokenmonitor.android.data.repository.HubRepository
import com.igng.tokenmonitor.android.data.repository.HubResult
import com.igng.tokenmonitor.android.data.repository.HubError
import com.igng.tokenmonitor.android.ui.core.DeviceDetailRequestCoordinator
import com.igng.tokenmonitor.android.ui.core.HistoryRefreshCoordinator
import com.igng.tokenmonitor.android.ui.core.ManagementCapabilities
import com.igng.tokenmonitor.android.ui.fingerprints.FingerprintAlertQuery
import com.igng.tokenmonitor.android.ui.fingerprints.FingerprintEditorState
import com.igng.tokenmonitor.android.ui.fingerprints.FingerprintProfileDraft
import com.igng.tokenmonitor.android.ui.fingerprints.FingerprintRequestGuard
import com.igng.tokenmonitor.android.ui.fingerprints.FingerprintRunConfirmationState
import com.igng.tokenmonitor.android.ui.fingerprints.FingerprintRunFilter
import com.igng.tokenmonitor.android.ui.fingerprints.FingerprintScheduleDialogState
import com.igng.tokenmonitor.android.ui.fingerprints.FingerprintUiState
import com.igng.tokenmonitor.android.ui.fingerprints.fingerprintBackoffMs
import com.igng.tokenmonitor.android.ui.fingerprints.fingerprintCapabilitySupported
import com.igng.tokenmonitor.android.ui.fingerprints.fingerprintDraftFromProfile
import com.igng.tokenmonitor.android.ui.fingerprints.fingerprintPlan
import com.igng.tokenmonitor.android.ui.fingerprints.fingerprintRunIsActive
import com.igng.tokenmonitor.android.ui.fingerprints.fingerprintStatusPollMs
import com.igng.tokenmonitor.android.ui.fingerprints.mergeFingerprintStatus
import com.igng.tokenmonitor.android.ui.fingerprints.newFingerprintDraft
import com.igng.tokenmonitor.android.ui.fingerprints.nextFingerprintProfileCursor
import com.igng.tokenmonitor.android.ui.fingerprints.toCreateRequest
import com.igng.tokenmonitor.android.ui.fingerprints.toPatchRequest
import com.igng.tokenmonitor.android.ui.fingerprints.upsertFingerprintAlert
import com.igng.tokenmonitor.android.ui.fingerprints.upsertFingerprintProfile
import com.igng.tokenmonitor.android.ui.fingerprints.validateFingerprintDraft
import com.igng.tokenmonitor.android.widget.WidgetUpdater
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

enum class RealtimeStatus { Live, Reconnecting, Disconnected }

/**
 * How long a failed range window stays quiet before a snapshot frame may ask again.
 *
 * The retry has to exist (a preset that failed once must recover on its own after
 * midnight), but it must not turn into a poll: in the desktop's local mode a range
 * request runs a full tokscale scan, and the same window will keep failing for the same
 * reason.  The shared UI backs off for the same interval (`PRESET_RANGE_RETRY_MS`).
 */
private const val RANGE_RETRY_MS = 30_000L

/** GET /api/model-fingerprints/profiles caps one page at 100 rows. */
private const val FINGERPRINT_PROFILE_PAGE_LIMIT = 100
/** Hub allows at most 50 profiles; keep pagination bounded even if a cursor loops. */
private const val FINGERPRINT_PROFILE_MAX_PAGES = 4

/**
 * Scope tabs in the analytics screen.
 *
 * `Today` / `Month` / `AllTime` are the three windows the collector puts on the wire,
 * read straight off the snapshot.  `Yesterday` and `Week` are *calendar* windows the
 * client computes (see `ui/core/DateRanges.kt`) and resolves through
 * `/api/usage/range`, exactly like a hand-picked range does — which is why they land in
 * `customRangeResult` rather than widening the wire shape.  `Custom` is the picked
 * range itself.  The set mirrors the shared web UI's `PERIOD_TABS`.
 */
enum class AnalyticsPeriodKind {
  Today, Yesterday, Week, Month, AllTime, Custom;

  /** Resolved through the range endpoint instead of the snapshot. */
  val needsRange: Boolean get() = this == Yesterday || this == Week || this == Custom
}

data class CustomRangeSelection(
  val startDate: String,
  val endDate: String,
  val startHour: Int,
  val endHour: Int,
  val label: String
)

data class HubUiState(
  val stats: StatsDto? = null,
  /** Last advertised fleet calendar; null keeps the system-default fallback. */
  val fleetTimeZone: String? = null,
  /** Null is Hub-wide. Persisted and shared by Overview, Analytics and Trends. */
  val deviceFilter: String? = null,
  val history: HistoryDto? = null,
  /** Device id for [history], or an empty string for the fleet document. */
  val historyIdentity: String = "",
  val historyZoneId: String? = null,
  val devices: List<DeviceDto> = emptyList(),
  val management: ManagementCapabilities = ManagementCapabilities.Loading,
  val pricing: List<PricingDto> = emptyList(),
  val pricingBusy: Boolean = false,
  val pricingError: String? = null,
  val pricingReceipt: Long = 0,
  val pricingSuggestions: List<PricingSuggestionDto> = emptyList(),
  val isLoading: Boolean = false,
  val isRefreshing: Boolean = false,
  val error: String? = null,
  val realtime: RealtimeStatus = RealtimeStatus.Disconnected,
  val analyticsPeriod: AnalyticsPeriodKind = AnalyticsPeriodKind.Today,
  val customRange: CustomRangeSelection? = null,
  val customRangeResult: UsageRangeDto? = null,
  /** Zone is part of the range request/cache identity, not just request metadata. */
  val customRangeZoneId: String = FleetCalendar.zoneId(null),
  val customRangeLoading: Boolean = false,
  /**
   * The calendar window a `Yesterday` / `Week` tab last resolved.  Kept separately
   * from [customRange] because a preset must be *re-resolved* when the date rolls
   * over — yesterday becomes today's yesterday — whereas a picked range is fixed and
   * stays whatever the user chose.
   */
  val activePresetWindow: com.igng.tokenmonitor.android.ui.core.PresetRangeWindow? = null,
  /** Hub-owned quota accounts.  Read scope is enough to list them; admin is needed to
    * change them, and the UI gates on the authenticated owner connection. */
  val accounts: List<HubAccountDto> = emptyList(),
  val accountAlerts: List<AccountAlert> = emptyList(),
  val accountRuns: Map<String, List<AccountRun>> = emptyMap(),
  val accountCatalog: ModelCatalog? = null,
  val catalogLoading: Boolean = false,
  val catalogUnavailable: Boolean = false,
  val reportedHistory: List<ReportedCheck> = emptyList(),
  val accountBusy: Boolean = false,
  /** Empty is a new account. One editor owns the in-memory credential buffer at a time. */
  val accountEditorTarget: String? = null,
  val includeArchived: Boolean = false,
  val accountsLoaded: Boolean = false,
  val acknowledgingAlerts: Set<String> = emptySet(),
  val probeEdits: Map<String, ProbeEdit> = emptyMap(),
  val accountsLoading: Boolean = false,
  val accountsError: String? = null,
  /** Pending OAuth sign-in started on the Hub; the user finishes it in a browser. */
  val oauthSession: OAuthStartDto? = null,
  /** Display rates from the Hub, so a non-USD currency is the Hub's number, not ours. */
  val rates: Map<String, Double> = emptyMap(),
  val ratesDate: String? = null,
  /**
   * Per-device history from `/api/history?deviceId=`, keyed by device id.  The fleet
   * aggregate in [history] is a different document, so the device detail cannot reuse
   * it; without this the trend the device page could draw was every machine's total.
   */
  val deviceHistories: Map<String, HistoryDto> = emptyMap(),
  val deviceHistoryErrors: Map<String, String> = emptyMap(),
  val deviceHistoryLoadingIds: Set<String> = emptySet(),
  /** Set when /api/history failed: trends and model splits fall back to the
   *  narrower historyPreview until it succeeds, so the UI can offer a retry. */
  val historyError: String? = null,
  /**
   * Per-device full periods from `/api/devices/{id}`, keyed by device id.
   *
   * The first-paint summary deliberately drops each device's session archive and
   * client×model grain, so the fleet snapshot in [devices] cannot answer a device
   * detail page. Pulling one device's detail on demand is the whole point of the
   * split; the detail page merges this over its snapshot entry.
   */
  val deviceDetails: Map<String, DeviceDto> = emptyMap(),
  /** The device whose latest request owns the two shared status fields below. */
  val deviceDetailStatusId: String? = null,
  /** Set when a device detail request failed, so the page can offer a retry. */
  val deviceDetailError: String? = null,
  val deviceDetailLoading: Boolean = false,
  /** One normalized source for the session list and detail route. */
  val sessions: List<NormalizedSessionRow> = emptyList(),
  val sessionsPeriod: String = "today",
  val sessionsLoaded: Boolean = false,
  val sessionsTotal: Int = 0,
  val sessionsShown: Int = 0,
  val sessionsLoading: Boolean = false,
  val sessionsError: String? = null,
  /** 0–4 names; ViewModel ownership survives refresh and navigation. */
  val comparisonModels: Set<String> = emptySet(),
  /** Hub model fingerprints; gated on the authenticated v1 capability. */
  val fingerprints: FingerprintUiState = FingerprintUiState()
) {
  val authorization: HubAuthorizationDto?
    get() = (management as? ManagementCapabilities.Ready)?.authorization

  fun historyForFilter(): HistoryDto? =
    history.takeIf { historyIdentity == (deviceFilter ?: "") && historyZoneId == FleetCalendar.zoneId(fleetTimeZone) }

  /** Never splice a scoped or previous-calendar document into the fleet dashboard. */
  fun fleetHistory(): HistoryDto? =
    history.takeIf { historyIdentity.isEmpty() && historyZoneId == FleetCalendar.zoneId(fleetTimeZone) }
      ?: stats?.historyPreview

  fun normalizedSessionRows(): List<NormalizedSessionRow> {
    val capabilities = authorization?.capabilities
    val staged = capabilities?.sessionList == true
    return if (staged && (deviceFilter == null || capabilities?.sessionQuery == true)) sessions else normalizeLegacySessionRows(
      ScopePeriod.resolve(this),
      analyticsPeriod.presetPeriodName()
    )
  }
}

@HiltViewModel
class HubViewModel @Inject constructor(
  private val repository: HubRepository,
  private val widgetUpdater: WidgetUpdater,
  private val userPreferences: UserPreferencesStore
) : ViewModel() {
  private val _state = MutableStateFlow(
    HubUiState(deviceFilter = userPreferences.read().deviceFilter)
  )
  val state = _state.asStateFlow()
  private var sseJob: Job? = null
  private var rangeJob: Job? = null
  private var refreshJob: Job? = null
  private var historyJob: Job? = null
  private var historyRetryJob: Job? = null
  // Debounced so a burst of SSE frames writes one snapshot, not one per frame.
  private var widgetPublishJob: Job? = null
  private var hasObservedForeground = false
  private var statsFrameVersion = 0L

  /**
   * Only the newest range reply may land.  A cancelled job already cannot resume, but
   * the sequence also protects the state write from a response that was already being
   * decoded when the user moved to another scope tab.
   */
  private var rangeSequence = 0
  private var rangeFailedKey = ""
  private var rangeRetryAfterMs = 0L
  private val presetRangeCache = mutableMapOf<String, UsageRangeDto>()
  private val presetPrefetchInFlight = mutableSetOf<String>()
  private val requestJobs = mutableSetOf<Job>()
  internal val accountDraft = AccountDraft()
  fun openAccountEditor(target: String) {
    val state = _state.value
    if (state.accountBusy || !state.authorization.canOpenAccounts || state.accountEditorTarget != null) return
    if (target.isEmpty() && !state.authorization.canEditAccounts) return
    if (target.isNotEmpty() && (!validAccountId(target) || state.accounts.none { it.id == target })) return
    accountDraft.reset()
    clearOAuthSession()
    _state.value = _state.value.copy(accountEditorTarget = target, accountsError = null,
      reportedHistory = emptyList(), accountCatalog = null, catalogLoading = false, catalogUnavailable = false)
    if (target.isNotEmpty()) refreshAccountRuns(target)
  }

  fun closeAccountEditor() {
    if (_state.value.accountBusy) return
    accountDraft.reset()
    clearOAuthSession()
    runSequence++
    catalogSequence++
    _state.value = _state.value.copy(accountEditorTarget = null, probeEdits = emptyMap(),
      accountCatalog = null, catalogLoading = false, catalogUnavailable = false, reportedHistory = emptyList())
  }

  internal fun clearAccountDraft() {
    accountDraft.clear()
    clearOAuthSession()
  }

  private var oauthSequence = 0L
  private var alertSequence = 0L
  private var accountSequence = 0L
  private var runSequence = 0L
  private var catalogSequence = 0L
  private var connectionGeneration = 0L
  /** Validator for the fleet history document, so a repeat read can be a 304. */
  private var historyEtag: String? = null
  private val historyRefresh = HistoryRefreshCoordinator()
  private val deviceDetailRequests = DeviceDetailRequestCoordinator()
  private val detailJobs = mutableMapOf<String, Job>()
  private val pendingDetailRefresh = mutableSetOf<String>()
  private val deviceHistoryJobs = mutableMapOf<String, Job>()
  /** Whether a history document has been fetched at least once this session. */
  private var hasObservedHistory = false
  private var historySequence = 0L
  private var sessionsSequence = 0L

  // ─── Model fingerprint feature state ───────────────────────────────────────
  private var fingerprintStatusJob: Job? = null
  private var fingerprintOptionsJob: Job? = null
  private var fingerprintInsightsJob: Job? = null
  private var fingerprintProfilesJob: Job? = null
  private var fingerprintProfileJob: Job? = null
  private var fingerprintRunsJob: Job? = null
  private var fingerprintRunJob: Job? = null
  private var fingerprintAlertsJob: Job? = null
  private var fingerprintAlertJob: Job? = null
  private var fingerprintStatusPollJob: Job? = null
  private var fingerprintActiveRunPollJob: Job? = null
  private var polledFingerprintRunId: String? = null
  private val fingerprintWriteJobs = mutableSetOf<Job>()
  private val fingerprintGuard = FingerprintRequestGuard()
  private var fingerprintForeground = true
  private var fingerprintFeatureVisible = false
  private var fingerprintStatusFailures = 0

  private fun isCurrent(generation: Long) = generation == connectionGeneration

  private fun launchRequest(block: suspend (Long) -> Unit): Job {
    val generation = connectionGeneration
    val job = viewModelScope.launch {
      block(generation)
    }
    requestJobs += job
    job.invokeOnCompletion { requestJobs.remove(job) }
    return job
  }

  private fun cancelRequests() {
    requestJobs.toList().forEach { it.cancel() }
    requestJobs.clear()
  }

  init {
    val generation = connectionGeneration
    // Show the dashboard as soon as its snapshot arrives. Capabilities are useful
    // for optional sections, but a slow capabilities endpoint must not hold up stats.
    refreshAll()
    startRealtime(generation)
    loadManagementCapabilities()
  }

  fun retryManagementCapabilities() {
    if (_state.value.management != ManagementCapabilities.Failed) return
    _state.value = _state.value.copy(management = ManagementCapabilities.Loading)
    loadManagementCapabilities()
  }

  private fun loadManagementCapabilities() {
    launchRequest { generation ->
      val result = repository.capabilities()
      if (!isCurrent(generation)) return@launchRequest
      val management = when (result) {
        is HubResult.Success -> ManagementCapabilities.Ready(result.value)
        is HubResult.Failure -> ManagementCapabilities.Failed
      }
      _state.value = _state.value.copy(management = management)
      refreshSelectedDevice()
      syncFingerprintCapability()
      prefetchPresetRanges()
    }
  }

  suspend fun refreshAndAwaitSummary() {
    refreshAll()
    refreshJob?.join()
  }

  fun refreshAll() {
    if (refreshJob?.isActive == true) return
    val generation = connectionGeneration
    presetRangeCache.clear()
    _state.value = _state.value.copy(isLoading = _state.value.stats == null, isRefreshing = true)
    // First paint is the snapshot alone. `/api/stats` (full) and
    // `/api/stats/summary` (staged) both carry every headline number the
    // dashboard draws, so the history and rates fetches are no longer raced
    // against it: the trend tab re-asks for history when it opens, and the
    // currency block tolerates a beat of latency. Racing them used to mean the
    // slowest of three requests decided when the spinner stopped.
    val jobs = listOfNotNull(refreshStats(), refreshSelectedDevice())
    refreshJob = viewModelScope.launch {
      jobs.forEach { it.join() }
      if (isCurrent(generation)) _state.value = _state.value.copy(isRefreshing = false)
    }
    // Secondary documents load behind the first paint rather than in front of it.
    refreshRates()
    val current = _state.value
    if (current.analyticsPeriod == AnalyticsPeriodKind.Custom && current.customRange != null) {
      val range = current.customRange
      loadCustomRange(range.startDate, range.endDate, range.startHour, range.endHour, range.label)
    } else {
      // A preset is a window, not a stored period: coming back to the app after midnight
      // must re-resolve it, or 昨日/本周 keep answering a span they no longer name.
      refreshPendingRangeWindow()
    }
  }

  fun refreshHistory(): Job? {
    historyRetryJob?.cancel()
    val request = historyRefresh.startManual() ?: return historyJob
    return startHistoryRequest(request)
  }

  private fun refreshObservedHistory() {
    if (!hasObservedHistory) return
    val request = historyRefresh.startAutomatic(nowMs = monotonicMs()) ?: return
    startHistoryRequest(request)
  }

  private fun startHistoryRequest(request: HistoryRefreshCoordinator.Request): Job {
    // Conditional: the Hub answers 304 when the document has not moved. Both a
    // 200 and a 304 complete the requested revision; only a 200 replaces the body.
    val filter = _state.value.deviceFilter
    val identity = filter ?: ""
    val zone = FleetCalendar.zoneId(_state.value.fleetTimeZone)
    val sequence = ++historySequence
    var job: Job? = null
    job = launchRequest { generation ->
      val result = repository.historyIfChanged(
        etag = historyEtag.takeIf { _state.value.historyZoneId == zone }, deviceId = filter)
      val current = isCurrent(generation) && sequence == historySequence && _state.value.deviceFilter == filter &&
        zone == FleetCalendar.zoneId(_state.value.fleetTimeZone)
      when (result) {
        is HubResult.Success -> if (current) {
          result.value.etag?.let { historyEtag = it }
          val document = result.value.document
          if (document != null) {
            hasObservedHistory = true
            _state.value = _state.value.copy(history = document, historyIdentity = identity, historyZoneId = zone)
            scheduleWidgetPublish()
          }
          _state.value = _state.value.copy(historyError = null)
        }
        is HubResult.Failure -> if (current) {
          // Not fatal to the dashboard, but the fallback (historyPreview) carries no
          // per-client/per-model stacks and is capped at 30 days, so trends and the
          // client model split stay degraded until this succeeds. Record it so the
          // UI can offer a retry instead of silently showing less.
          _state.value = _state.value.copy(historyError = result.error.message)
        }
      }
      val completion = historyRefresh.complete(
        request = request,
        succeeded = current && result is HubResult.Success,
        nowMs = monotonicMs()
      )
      if (historyJob === job) historyJob = null
      if (current) scheduleHistoryRetry(completion)
    }
    historyJob = job
    return job
  }

  private fun scheduleHistoryRetry(completion: HistoryRefreshCoordinator.Completion) {
    val revision = completion.retryRevision ?: return
    val generation = connectionGeneration
    val filter = _state.value.deviceFilter
    historyRetryJob?.cancel()
    historyRetryJob = viewModelScope.launch {
      if (completion.retryDelayMs > 0) delay(completion.retryDelayMs)
      if (
        isCurrent(generation) && _state.value.deviceFilter == filter &&
        historyRefresh.observedRevision == revision
      ) {
        refreshObservedHistory()
      }
    }
  }

  private fun monotonicMs(): Long = System.nanoTime() / 1_000_000L

  fun refreshStats() = launchRequest { generation ->
    if (!isCurrent(generation)) return@launchRequest
    val frameVersion = statsFrameVersion
    // `isLoading` is the cold-start spinner, not a per-tick flag: setting it on
    // every refresh made the devices screen flicker into its skeleton while the
    // list it was replacing was still on screen.
    val coldStart = _state.value.stats == null
    _state.value = _state.value.copy(isLoading = coldStart, error = null)
    // Try summary before capability discovery; only an unsupported route falls back.
    val staged = _state.value.authorization?.capabilities?.statsSummary != false
    when (val result = repository.stats(staged)) {
      is HubResult.Success -> if (isCurrent(generation)) {
        if (frameVersion == statsFrameVersion) {
          val zoneChanged = _state.value.fleetTimeZone != result.value.fleetTimeZone
          if (zoneChanged) {
            rangeJob?.cancel()
            rangeSequence += 1
            presetRangeCache.clear()
            presetPrefetchInFlight.clear()
          }
          _state.value = _state.value.copy(
            stats = result.value,
            fleetTimeZone = result.value.fleetTimeZone,
            devices = result.value.devices,
            isLoading = false,
            customRangeResult = if (zoneChanged) null else _state.value.customRangeResult,
            customRangeLoading = if (zoneChanged) false else _state.value.customRangeLoading,
            customRangeZoneId = if (zoneChanged) FleetCalendar.zoneId(result.value.fleetTimeZone) else _state.value.customRangeZoneId
          )
          reconcileDevices()
          prefetchPresetRanges()
        } else {
          _state.value = _state.value.copy(isLoading = false)
        }
        scheduleWidgetPublish()
      }
      is HubResult.Failure -> if (isCurrent(generation)) {
        _state.value = _state.value.copy(
          isLoading = false,
          error = if (frameVersion == statsFrameVersion) result.error.message else _state.value.error
        )
      }
    }
  }

  /**
   * Publish the documents the foreground already paid for. The worker exists for
   * when the app is closed; while it is open, a card should follow the screen the
   * user just pulled to refresh instead of waiting for the next WorkManager tick.
   */
  private fun scheduleWidgetPublish() {
    if (_state.value.stats == null) return
    widgetPublishJob?.cancel()
    widgetPublishJob = viewModelScope.launch {
      delay(1200)
      val current = _state.value
      val stats = current.stats ?: return@launch
      // A widget snapshot is a cache, not the screen's source of truth; a disk
      // failure must not take down the dashboard the user is reading.
      runCatching { widgetUpdater.publish(stats, current.fleetHistory(), current.rates) }
    }
  }

  /** A display-currency change must rewrite the snapshot's rate, not just repaint. */
  fun publishWidgetsNow() {
    val current = _state.value
    val stats = current.stats ?: return
    widgetPublishJob?.cancel()
    widgetPublishJob = viewModelScope.launch {
      runCatching { widgetUpdater.publish(stats, current.fleetHistory(), current.rates) }
    }
  }

  private fun refreshSelectedDevice(): Job? = ScopePeriod.detailToLoad(_state.value)?.let(::refreshDeviceDetail)

  /** The inventory owns existence and names. Do not retain actionable orphan details. */
  private fun reconcileDevices(previous: DeviceDto? = null) {
    val s = _state.value
    val ids = s.devices.mapNotNull { it.deviceId }.toSet()
    val tracked = s.deviceDetails.keys + s.deviceHistories.keys + s.deviceHistoryErrors.keys +
      detailJobs.keys + deviceHistoryJobs.keys
    for (id in tracked - ids) invalidateDevice(id)
    val selected = s.deviceFilter ?: return
    val current = s.devices.find { it.deviceId == selected }
    if (current == null) {
      setDeviceFilter(null)
    } else if (ScopePeriod.detailToLoad(s) != null) {
      // A newer revision arriving during a slow request needs one follow-up, not a
      // request for every SSE frame. Never cancel and starve a slow connection.
      if (previous != null && previous.periods != current.periods) {
        if (detailJobs[selected]?.isActive == true) pendingDetailRefresh.add(selected)
        else refreshSelectedDevice()
      } else if (selected !in s.deviceDetails && s.deviceDetailStatusId != selected) {
        refreshSelectedDevice()
      }
    }
  }

  private fun invalidateDevice(id: String) {
    pendingDetailRefresh.remove(id)
    detailJobs.remove(id)?.cancel()
    deviceHistoryJobs.remove(id)?.cancel()
    val s = _state.value
    _state.value = s.copy(
      deviceDetails = s.deviceDetails - id,
      deviceHistories = s.deviceHistories - id,
      deviceHistoryErrors = s.deviceHistoryErrors - id,
      deviceHistoryLoadingIds = s.deviceHistoryLoadingIds - id,
      deviceDetailStatusId = s.deviceDetailStatusId?.takeUnless { it == id },
      deviceDetailError = s.deviceDetailError?.takeUnless { s.deviceDetailStatusId == id },
      deviceDetailLoading = s.deviceDetailLoading && s.deviceDetailStatusId != id
    )
  }

  /**
   * Pull one device's full periods (session archive + client×model grain).
   *
   * The first-paint summary omits them on purpose, so this is what a device detail
   * page calls on open. It is a separate cache keyed by id rather than an overwrite
   * of the fleet list: the summary's entry stays authoritative for staleness.
   */
  fun refreshDeviceDetail(deviceId: String): Job? {
    if (deviceId.isBlank()) return null
    if (_state.value.authorization?.capabilities?.deviceDetail != true) return null
    detailJobs[deviceId]?.takeIf { it.isActive }?.let { return it }
    // Allocate at invocation time, not when a coroutine happens to be scheduled.
    val request = deviceDetailRequests.begin(deviceId)
    _state.value = _state.value.copy(
      deviceDetailStatusId = deviceId,
      deviceDetailLoading = true,
      deviceDetailError = null
    )
    return launchRequest { generation ->
      val result = repository.device(deviceId)
      kotlinx.coroutines.currentCoroutineContext().ensureActive()
      when (result) {
        is HubResult.Success -> if (isCurrent(generation)) {
          val device = result.value.device?.takeIf { it.deviceId == deviceId }
          if (deviceDetailRequests.shouldPublishDetail(request)) {
            if (device != null) {
              _state.value = _state.value.copy(deviceDetails = _state.value.deviceDetails + (deviceId to device))
            } else if (result.value.device == null) {
              // An explicit tombstone must retire the old row and its actions immediately.
              _state.value = _state.value.copy(devices = _state.value.devices.filterNot { it.deviceId == deviceId })
              reconcileDevices()
            }
          }
          if (deviceDetailRequests.shouldPublishStatus(request)) {
            _state.value = _state.value.copy(
              deviceDetailStatusId = deviceId,
              deviceDetailLoading = false,
              deviceDetailError = when {
                result.value.device == null -> "设备已从当前 Hub 快照中移除。"
                device == null -> "设备标识不匹配，请重新加载。"
                else -> null
              }
            )
          }
        }
        is HubResult.Failure -> if (
          isCurrent(generation) && deviceDetailRequests.shouldPublishStatus(request)
        ) {
          _state.value = _state.value.copy(
            deviceDetailStatusId = deviceId,
            deviceDetailLoading = false,
            deviceDetailError = result.error.message
          )
        }
      }
    }.also { job ->
      detailJobs[deviceId] = job
      job.invokeOnCompletion { cause ->
        if (detailJobs.remove(deviceId, job) && pendingDetailRefresh.remove(deviceId) &&
          cause == null && _state.value.deviceFilter == deviceId) refreshSelectedDevice()
      }
    }
  }

  /** Load only the selected snapshot period; range answers have their own sessions. */
  fun refreshSessions(period: String? = null) = launchRequest { generation ->
    if (_state.value.authorization?.capabilities?.sessionList != true) return@launchRequest
    val requested = period ?: when (_state.value.analyticsPeriod) {
      AnalyticsPeriodKind.Today -> "today"
      AnalyticsPeriodKind.Month -> "month"
      AnalyticsPeriodKind.AllTime -> "allTime"
      else -> return@launchRequest
    }
    val filter = _state.value.deviceFilter
    val sequence = ++sessionsSequence
    _state.value = _state.value.copy(
      sessions = emptyList(),
      sessionsTotal = 0,
      sessionsShown = 0,
      sessionsLoading = true,
      sessionsLoaded = false,
      sessionsError = null,
      sessionsPeriod = requested
    )
    val deviceId = filter.takeIf { _state.value.authorization?.capabilities?.sessionQuery == true }
    when (val result = repository.sessions(requested, deviceId)) {
      is HubResult.Success -> if (isCurrent(generation) && sequence == sessionsSequence && _state.value.deviceFilter == filter) {
        _state.value = _state.value.copy(
          sessions = normalizeSessionRows(result.value.sessions, requested),
          sessionsLoaded = true,
          sessionsPeriod = requested,
          sessionsTotal = result.value.total,
          sessionsShown = result.value.shown.takeIf { it > 0 } ?: result.value.sessions.size,
          sessionsLoading = false
        )
      }
      is HubResult.Failure -> if (isCurrent(generation) && sequence == sessionsSequence && _state.value.deviceFilter == filter) {
        _state.value = _state.value.copy(sessionsLoading = false, sessionsError = result.error.message)
      }
    }
  }

  fun refreshDevices() = launchRequest { generation ->
    val version = statsFrameVersion
    when (val result = repository.devices()) {
      is HubResult.Success -> if (isCurrent(generation) && version == statsFrameVersion) {
        _state.value = _state.value.copy(devices = result.value.devices)
        reconcileDevices()
      }
      is HubResult.Failure -> if (isCurrent(generation)) {
        _state.value = _state.value.copy(error = result.error.message)
      }
    }
  }

  private var pricingSequence = 0L

  fun refreshPricing() = launchRequest { generation ->
    if ((_state.value.management as? ManagementCapabilities.Ready)?.pricing != true || _state.value.pricingBusy) return@launchRequest
    val sequence = ++pricingSequence
    val result = repository.pricing()
    if (!isCurrent(generation) || sequence != pricingSequence) return@launchRequest
    _state.value = when (result) {
      is HubResult.Success -> _state.value.copy(pricing = result.value.pricing, pricingError = null)
      is HubResult.Failure -> _state.value.copy(pricingError = result.error.message)
    }
    val suggestions = repository.pricingSuggestions()
    if (suggestions is HubResult.Success && isCurrent(generation) && sequence == pricingSequence) {
      _state.value = _state.value.copy(pricingSuggestions = suggestions.value.suggestions)
    }
  }

  private fun changePricing(write: suspend (List<PricingDto>) -> String?) = launchRequest { generation ->
    if ((_state.value.management as? ManagementCapabilities.Ready)?.pricing != true || _state.value.pricingBusy) return@launchRequest
    pricingSequence++
    _state.value = _state.value.copy(pricingBusy = true, pricingError = null)
    // Preflight catches stale edits. A true compare-and-swap needs Hub support.
    val latest = repository.pricing()
    if (!isCurrent(generation)) return@launchRequest
    val failure = when (latest) {
      is HubResult.Failure -> latest.error.message
      is HubResult.Success -> write(latest.value.pricing)
    }
    if (!isCurrent(generation)) return@launchRequest
    val current = _state.value
    _state.value = current.copy(pricingBusy = false, pricingError = failure,
      pricingReceipt = if (failure == null) current.pricingReceipt + 1 else current.pricingReceipt)
    if (failure == null) refreshPricing()
  }

  fun savePricing(request: PricingRequestDto, previous: PricingDto? = null) = changePricing { latest ->
    repository.persistPrice(request, previous, latest)
  }

  fun deletePricing(pricing: PricingDto) = changePricing { latest ->
    if (pricing !in latest) return@changePricing "原规则已更改或删除，请刷新后重试。"
    when (val result = repository.deletePricing(pricing.model, pricing.deviceId, pricing.client, pricing.provider)) {
      is HubResult.Success -> if (result.value.ok && result.value.deleted) null else "Hub 未确认定价已删除。"
      is HubResult.Failure -> result.error.message
    }
  }

  /** Reset every Hub-derived field when the connection target changes.
   *
   *  Without this, saving a different Hub URL/secret left the previous Hub's
   *  stats, devices and history on screen (with a live-looking status) until the
   *  new Hub happened to answer — presenting one deployment's numbers as another's.
   */
  fun onConnectionChanged() {
    accountDraft.reset()
    clearOAuthSession()
    widgetPublishJob?.cancel()
    viewModelScope.launch { runCatching { widgetUpdater.clearForConnectionChange() } }
    connectionGeneration += 1
    val generation = connectionGeneration
    rangeJob?.cancel()
    rangeJob = null
    // A different deployment can answer the same window, so a backoff recorded against
    // the previous Hub must not silence the retry on this one.
    rangeSequence += 1
    rangeFailedKey = ""
    rangeRetryAfterMs = 0L
    presetRangeCache.clear()
    presetPrefetchInFlight.clear()
    sseJob?.cancel()
    sseJob = null
    refreshJob?.cancel()
    refreshJob = null
    historyRetryJob?.cancel()
    historyRetryJob = null
    historyJob = null // cancelRequests() owns the physical request.
    historySequence += 1
    historyEtag = null
    historyRefresh.reset()
    deviceDetailRequests.reset()
    pendingDetailRefresh.clear()
    hasObservedHistory = false
    cancelFingerprintWork()
    fingerprintFeatureVisible = false
    fingerprintStatusFailures = 0
    cancelRequests()
    _state.value = HubUiState(
      isLoading = true,
      realtime = RealtimeStatus.Reconnecting,
      deviceFilter = userPreferences.read().deviceFilter
    )
    refreshAll()
    startRealtime(generation)
    loadManagementCapabilities()
  }

  fun dismissError() { _state.value = _state.value.copy(error = null) }

  fun setDeviceFilter(deviceId: String?) {
    val next = deviceId?.takeIf { it.isNotBlank() }
    if (_state.value.deviceFilter == next) {
      if (next != null && next !in _state.value.deviceDetails) refreshSelectedDevice()
      return
    }
    userPreferences.setDeviceFilter(next)
    historyRetryJob?.cancel()
    historyRetryJob = null
    historyJob?.cancel()
    historyJob = null
    historySequence += 1
    historyEtag = null
    historyRefresh.reset()
    deviceDetailRequests.reset()
    pendingDetailRefresh.clear()
    detailJobs.values.toList().forEach { it.cancel() }
    hasObservedHistory = false
    _state.value = _state.value.copy(
      deviceFilter = next,
      sessions = emptyList(),
      sessionsLoaded = false,
      history = null,
      historyIdentity = next ?: "",
      historyError = null,
      deviceDetailStatusId = null,
      deviceDetailLoading = false,
      deviceDetailError = null
    )
    refreshSelectedDevice()
    refreshHistory()
    if (!_state.value.analyticsPeriod.needsRange) refreshSessions()
  }

  fun toggleModelComparison(model: String) {
    val selected = _state.value.comparisonModels
    _state.value = _state.value.copy(
      comparisonModels = if (model in selected) selected - model
      else if (selected.size < 4) selected + model
      else selected
    )
  }

  fun clearModelComparison() { _state.value = _state.value.copy(comparisonModels = emptySet()) }

  fun setAnalyticsPeriod(kind: AnalyticsPeriodKind) {
    if (kind == AnalyticsPeriodKind.Yesterday || kind == AnalyticsPeriodKind.Week) {
      if (_state.value.authorization?.capabilities?.usageRange != true) {
        _state.value = _state.value.copy(error = "当前 Hub 不支持日历预设范围。")
        return
      }
      // Re-selecting a preset that already answers this exact window must not spend a
      // second range request; the window is the identity, not the tab.
      if (ScopePeriod.rangeAnswerIsCurrent(_state.value.copy(analyticsPeriod = kind))) {
        _state.value = _state.value.copy(analyticsPeriod = kind, customRangeLoading = false)
        return
      }
      // Serve a matching in-memory preset cache immediately for zero-jitter tab switches.
      val current = _state.value
      val zoneId = FleetCalendar.zoneId(current.fleetTimeZone)
      val window = com.igng.tokenmonitor.android.ui.core.DateRanges.presetRangeWindow(
        kind.presetPeriodName(),
        FleetCalendar.today(current.fleetTimeZone)
      )
      if (window != null) {
        val key = presetCacheKey(zoneId, window)
        val cached = presetRangeCache[key]
        if (cached != null &&
          (cached.startDate == null || cached.startDate == window.startDate.toString()) &&
          (cached.endDate == null || cached.endDate == window.endDate.toString())
        ) {
          rangeJob?.cancel()
          rangeSequence += 1
          _state.value = current.copy(
            analyticsPeriod = kind,
            customRange = CustomRangeSelection(
              startDate = window.startDate.toString(),
              endDate = window.endDate.toString(),
              startHour = window.startHour,
              endHour = window.endHour,
              label = window.label()
            ),
            customRangeResult = cached,
            customRangeLoading = false,
            activePresetWindow = window,
            customRangeZoneId = zoneId,
            error = null
          )
          return
        }
      }
      // Select first, then ask: `retryScopeRange()` derives the window from the kind, so
      // the tab the user chose and the span that answers it cannot drift apart.
      _state.value = _state.value.copy(analyticsPeriod = kind)
      retryScopeRange()
      return
    }
    if (kind == AnalyticsPeriodKind.Custom) {
      if (_state.value.authorization?.capabilities?.usageRange != true) {
        _state.value = _state.value.copy(error = "当前 Hub 不支持自定义时间范围。")
        return
      }
      // Clear any previous range result: the tab renders customRangeResult
      // whenever the period is Custom, so keeping it would show the old range's
      // numbers under the new selection.
      rangeJob?.cancel()
      _state.value = _state.value.copy(
        analyticsPeriod = AnalyticsPeriodKind.Custom,
        customRange = null,
        customRangeResult = null,
        customRangeLoading = false,
        activePresetWindow = null
      )
      return
    }
    rangeJob?.cancel()
    // A snapshot period is *never* answered by a range payload.  Dropping the cached
    // answer here is what stops 今日/本月/全部 from keeping the number of whatever
    // preset was selected last — the overview used to prefer the cache for every tab,
    // so one fetched range silently replaced the whole scope bar.
    _state.value = _state.value.copy(
      analyticsPeriod = kind,
      customRange = null,
      customRangeResult = null,
      customRangeLoading = false,
      activePresetWindow = null
    )
    refreshSelectedDevice()
    refreshSessions()
  }

  /**
   * Ask the current scope tab's window again, after a failure or a manual retry.
   *
   * Both surfaces need the same rule, and it has to be the rule that *selected* the
   * window in the first place: a preset re-derives its calendar span (so a retry after
   * midnight asks for today's week), while a picked range re-sends the days the user
   * chose.  Reusing [setAnalyticsPeriod] would not work for `Custom`, which clears the
   * selection and waits for the picker.
   */
  fun retryScopeRange() {
    val current = _state.value
    val kind = current.analyticsPeriod
    if (!kind.needsRange) return
    if (kind == AnalyticsPeriodKind.Custom) {
      val range = current.customRange ?: return
      loadCustomRange(range.startDate, range.endDate, range.startHour, range.endHour, range.label)
      return
    }
    val window = com.igng.tokenmonitor.android.ui.core.DateRanges.presetRangeWindow(
      kind.presetPeriodName(),
      FleetCalendar.today(current.fleetTimeZone)
    ) ?: return
    // Tapping the tab that is already being fetched must not spend a second request: the
    // in-flight call already describes this exact window.
    if (_state.value.customRangeLoading && window.stillMatches(_state.value.activePresetWindow)) return
    loadCustomRange(
      startDate = window.startDate.toString(),
      endDate = window.endDate.toString(),
      startHour = window.startHour,
      endHour = window.endHour,
      label = window.label(),
      period = kind,
      presetWindow = window
    )
  }

  /**
   * Re-resolve a preset whose calendar window has moved, and retry one that failed.
   *
   * `Yesterday` and `Week` are windows, not stored periods: after local midnight the
   * cached answer describes a different span, and keeping it would show last week's
   * total under 本周.  [ScopePeriod.pendingRangeWindow] only turns non-null when the
   * window genuinely stopped matching, so calling this on every stream frame costs a
   * date comparison rather than a request — the same rule the shared UI uses
   * (`pendingPresetRangeWindow()` in `src/shared-ui/app.js`), and the reason a preset
   * never re-scans tokscale per tick in local mode.
   */
  private fun refreshPendingRangeWindow(
    today: java.time.LocalDate = FleetCalendar.today(_state.value.fleetTimeZone)
  ) {
    if (_state.value.authorization?.capabilities?.usageRange != true) return
    if (_state.value.customRangeLoading) return
    val window = ScopePeriod.pendingRangeWindow(_state.value, today) ?: return
    val key = rangeKey(window.startDate.toString(), window.endDate.toString(), window.startHour, window.endHour)
    if (key == rangeFailedKey && System.currentTimeMillis() < rangeRetryAfterMs) return
    retryScopeRange()
  }

  private fun rangeKey(startDate: String, endDate: String, startHour: Int, endHour: Int): String =
    "${FleetCalendar.zoneId(_state.value.fleetTimeZone)}:$startDate:$endDate:$startHour:$endHour"

  private fun presetCacheKey(
    zoneId: String,
    window: com.igng.tokenmonitor.android.ui.core.PresetRangeWindow
  ): String = "$zoneId|${window.startDate}|${window.endDate}"

  /** Silently warm Yesterday and Week range caches behind the first paint. */
  private fun prefetchPresetRanges() {
    val current = _state.value
    if (current.authorization?.capabilities?.usageRange != true) return
    val zone = FleetCalendar.zone(current.fleetTimeZone)
    val today = FleetCalendar.today(current.fleetTimeZone)
    for (kind in listOf(AnalyticsPeriodKind.Yesterday, AnalyticsPeriodKind.Week)) {
      if (current.analyticsPeriod == kind && ScopePeriod.rangeAnswerIsCurrent(current)) continue
      val window = com.igng.tokenmonitor.android.ui.core.DateRanges.presetRangeWindow(
        kind.presetPeriodName(), today
      ) ?: continue
      val cacheKey = presetCacheKey(zone.id, window)
      if (cacheKey in presetRangeCache || !presetPrefetchInFlight.add(cacheKey)) continue
      val instants = runCatching {
        com.igng.tokenmonitor.android.ui.core.DateRanges.windowInstants(
          window.startDate, window.endDate, window.startHour, window.endHour, zone
        )
      }.getOrNull()
      launchRequest { generation ->
        try {
          when (val result = repository.usageRange(
            window.startDate.toString(),
            window.endDate.toString(),
            window.startHour,
            window.endHour,
            instants?.from,
            instants?.to
          )) {
            is HubResult.Success -> if (isCurrent(generation) && FleetCalendar.zoneId(_state.value.fleetTimeZone) == zone.id) {
              presetRangeCache[cacheKey] = result.value
            }
            is HubResult.Failure -> Unit
          }
        } finally {
          presetPrefetchInFlight.remove(cacheKey)
        }
      }
    }
  }

  fun loadCustomRange(
    startDate: String,
    endDate: String,
    startHour: Int = 0,
    endHour: Int = 23,
    label: String? = null,
    period: AnalyticsPeriodKind = AnalyticsPeriodKind.Custom,
    presetWindow: com.igng.tokenmonitor.android.ui.core.PresetRangeWindow? = null
  ) {
    if (_state.value.authorization?.capabilities?.usageRange != true) {
      _state.value = _state.value.copy(error = "当前 Hub 不支持自定义时间范围。")
      return
    }
    val rangeLabel = label ?: formatRangeLabel(startDate, endDate, startHour, endHour)
    val selection = CustomRangeSelection(startDate, endDate, startHour, endHour, rangeLabel)
    val zone = FleetCalendar.zone(_state.value.fleetTimeZone)
    val key = rangeKey(startDate, endDate, startHour, endHour)
    // Send the local window's absolute instants alongside the day labels: the Hub
    // aggregates history on the labels but filters the event ledger on the instants, and
    // without them it would derive them from its own clock (see `windowInstants`).
    val instants = runCatching {
      com.igng.tokenmonitor.android.ui.core.DateRanges.windowInstants(
        java.time.LocalDate.parse(startDate),
        java.time.LocalDate.parse(endDate),
        startHour,
        endHour,
        zone
      )
    }.getOrNull()
    val sequence = ++rangeSequence
    rangeJob?.cancel()
    val generation = connectionGeneration
    // Drop the previous window's answer *before* the request: while this is in flight the
    // tab must render a loading state, not the numbers of the scope the user just left.
    _state.value = _state.value.copy(
      analyticsPeriod = period,
      customRange = selection,
      customRangeResult = null,
      customRangeLoading = true,
      activePresetWindow = presetWindow,
      customRangeZoneId = zone.id,
      error = null
    )
    rangeJob = viewModelScope.launch {
      if (!isCurrent(generation)) return@launch
      when (val result = repository.usageRange(startDate, endDate, startHour, endHour, instants?.from, instants?.to)) {
        is HubResult.Success -> if (isCurrent(generation) && sequence == rangeSequence) {
          if (presetWindow != null && startHour == presetWindow.startHour && endHour == presetWindow.endHour) {
            presetRangeCache[presetCacheKey(zone.id, presetWindow)] = result.value
          }
          _state.value = _state.value.copy(
            customRangeResult = result.value,
            customRangeLoading = false
          )
          rangeFailedKey = ""
        }
        is HubResult.Failure -> if (isCurrent(generation) && sequence == rangeSequence) {
          // Keep the failure honest: no result, so the tab shows a retry affordance
          // instead of a number it never obtained.
          _state.value = _state.value.copy(
            customRangeResult = null,
            customRangeLoading = false,
            error = result.error.message
          )
          rangeFailedKey = key
          rangeRetryAfterMs = System.currentTimeMillis() + RANGE_RETRY_MS
        }
      }
    }
  }

  /** Restart the live stream, e.g. after the secret or the Hub target changed. */
  fun restartRealtime() { sseJob?.cancel(); sseJob = null; startRealtime() }

  /** Start or stop the live stream as the app moves between foreground and background.
   *
   *  viewModelScope outlives onStop, so the SSE loop used to keep an authenticated
   *  connection open, answer 15s pings and re-dial on a 1-30s backoff forever while
   *  the app was backgrounded — battery/radio drain and Hub-side connection churn
   *  for a client the user believes is idle.
   */
  fun setForeground(foreground: Boolean) {
    if (foreground) {
      if (hasObservedForeground && sseJob?.isActive != true) refreshAll()
      hasObservedForeground = true
      startRealtime()
      fingerprintForeground = true
      if (fingerprintCapabilityEnabled()) {
        refreshFingerprintStatus()
        startFingerprintStatusPolling()
        if (fingerprintFeatureVisible) {
          ensureFingerprintLoaded()
          val current = _state.value.fingerprints
          val active = current.selectedRun()?.takeIf { fingerprintRunIsActive(it.state) }?.id
            ?: current.activeRunId
          if (active != null) startFingerprintActiveRunPolling(active)
        }
      }
    } else {
      sseJob?.cancel()
      sseJob = null
      fingerprintForeground = false
      cancelFingerprintReads()
      _state.value = _state.value.copy(
        realtime = RealtimeStatus.Disconnected,
        fingerprints = _state.value.fingerprints.afterBackground()
      )
    }
  }

  private fun startRealtime(generation: Long = connectionGeneration) {
    if (!isCurrent(generation) || sseJob?.isActive == true) return
    sseJob = viewModelScope.launch {
      val configured = try {
        withContext(Dispatchers.IO) { repository.connection().isComplete }
      } catch (error: CancellationException) {
        throw error
      } catch (_: Exception) {
        if (isCurrent(generation)) {
          _state.value = _state.value.copy(
            realtime = RealtimeStatus.Disconnected,
            error = "无法读取本机连接设置，请重新保存连接信息。"
          )
        }
        return@launch
      }
      if (!configured) {
        _state.value = _state.value.copy(realtime = RealtimeStatus.Disconnected)
        return@launch
      }
      var backoffMs = 1_000L
      while (isActive && isCurrent(generation)) {
        _state.value = _state.value.copy(realtime = RealtimeStatus.Reconnecting)
        val streamResult = runCatching {
          repository.statsEvents().collect { event ->
            if (isCurrent(generation)) {
              event.stats?.let { stats ->
              // Keep the device list in step with the stream's latest stale flags.
              // A frame without a device list retains the last REST snapshot.
              val previous = _state.value
              val devices = stats.devices.ifEmpty { previous.devices }
              statsFrameVersion += 1
              val zoneChanged = _state.value.fleetTimeZone != stats.fleetTimeZone
              if (zoneChanged) {
                rangeJob?.cancel()
                rangeSequence += 1
                presetRangeCache.clear()
                presetPrefetchInFlight.clear()
              }
              _state.value = _state.value.copy(
                stats = stats,
                fleetTimeZone = stats.fleetTimeZone,
                devices = devices,
                isLoading = false,
                realtime = RealtimeStatus.Live,
                error = null,
                customRangeResult = if (zoneChanged) null else _state.value.customRangeResult,
                customRangeLoading = if (zoneChanged) false else _state.value.customRangeLoading,
                customRangeZoneId = if (zoneChanged) FleetCalendar.zoneId(stats.fleetTimeZone) else _state.value.customRangeZoneId
              )
              if (stats.devices.isNotEmpty()) {
                reconcileDevices(previous.devices.find { it.deviceId == previous.deviceFilter })
              }
              // A snapshot frame is also the clock check for a preset scope tab: past
              // local midnight the cached window no longer names 昨日/本周, so it is
              // re-resolved here.  The predicate is a date comparison unless the window
              // actually moved, so this never turns into a request per frame.
              refreshPendingRangeWindow()
              // The slim frame omits history; its `historyRevision` is the signal
              // that the document behind it moved. Re-ask only then — and that ask
              // is conditional, so an unchanged document costs a 304.
              val revision = stats.historyRevision
              if (revision != null && revision != historyRefresh.observedRevision) {
                historyRefresh.observe(revision)
                // A newer revision supersedes an older retry delay. If a request is
                // active, its completion schedules this revision immediately.
                historyRetryJob?.cancel()
                refreshObservedHistory()
              }
            }
            }
            backoffMs = 1_000L
          }
        }.onFailure {
          if (isActive && isCurrent(generation)) _state.value = _state.value.copy(realtime = RealtimeStatus.Disconnected)
        }
        if (streamResult.exceptionOrNull() is com.igng.tokenmonitor.android.data.repository.SseAuthorizationException) {
          if (isCurrent(generation)) _state.value = _state.value.copy(error = "未授权：请重新登录或检查 Hub 密钥。")
          return@launch
        }
        if (isActive && isCurrent(generation)) {
          _state.value = _state.value.copy(realtime = RealtimeStatus.Reconnecting)
          // Buffered SSE must not prevent lightweight REST from recovering data.
          if (backoffMs >= 4_000L) refreshStats().join()
          delay((backoffMs * kotlin.random.Random.nextLong(800L, 1201L) / 1000L).coerceAtMost(30_000L))
          backoffMs = (backoffMs * 2).coerceAtMost(30_000L)
        }
      }
    }
  }

  // ─── Model fingerprints (`/api/model-fingerprints`) ────────────────────────

  private fun fingerprintCapabilityEnabled() = fingerprintCapabilitySupported(_state.value.authorization)

  private fun cancelFingerprintReads() {
    fingerprintStatusPollJob?.cancel()
    fingerprintStatusPollJob = null
    fingerprintActiveRunPollJob?.cancel()
    fingerprintActiveRunPollJob = null
    fingerprintStatusJob?.cancel()
    fingerprintStatusJob = null
    fingerprintOptionsJob?.cancel()
    fingerprintOptionsJob = null
    fingerprintInsightsJob?.cancel()
    fingerprintInsightsJob = null
    fingerprintProfilesJob?.cancel()
    fingerprintProfilesJob = null
    fingerprintProfileJob?.cancel()
    fingerprintProfileJob = null
    fingerprintRunsJob?.cancel()
    fingerprintRunsJob = null
    fingerprintRunJob?.cancel()
    fingerprintRunJob = null
    fingerprintAlertsJob?.cancel()
    fingerprintAlertsJob = null
    fingerprintAlertJob?.cancel()
    fingerprintAlertJob = null
    fingerprintGuard.reset()
    fingerprintStatusFailures = 0
  }

  private fun cancelFingerprintWork() {
    cancelFingerprintReads()
    fingerprintWriteJobs.toList().forEach { it.cancel() }
    fingerprintWriteJobs.clear()
  }

  private fun clearFingerprintState() {
    cancelFingerprintWork()
    val current = _state.value
    if (current.fingerprints != FingerprintUiState()) {
      _state.value = current.copy(fingerprints = FingerprintUiState())
    }
  }

  private fun syncFingerprintCapability() {
    if (!fingerprintCapabilityEnabled()) {
      clearFingerprintState()
      return
    }
    if (!_state.value.fingerprints.supported) {
      _state.value = _state.value.copy(fingerprints = FingerprintUiState(supported = true))
    }
    if (fingerprintForeground) {
      refreshFingerprintStatus()
      startFingerprintStatusPolling()
    }
    if (fingerprintFeatureVisible) ensureFingerprintLoaded()
  }

  private fun ensureFingerprintSupported(): Boolean {
    if (!fingerprintForeground) return false
    if (fingerprintCapabilityEnabled()) {
      if (!_state.value.fingerprints.supported) {
        _state.value = _state.value.copy(
          fingerprints = _state.value.fingerprints.copy(supported = true)
        )
      }
      return true
    }
    clearFingerprintState()
    return false
  }

  private fun launchFingerprintWrite(block: suspend (Long) -> Unit): Job {
    val generation = connectionGeneration
    val job = viewModelScope.launch { block(generation) }
    fingerprintWriteJobs += job
    job.invokeOnCompletion { fingerprintWriteJobs.remove(job) }
    return job
  }

  private fun withFingerprintError(state: FingerprintUiState, error: HubError): FingerprintUiState =
    state.copy(
      busy = false,
      error = error.message,
      errorCode = error.code,
      retryAfterSeconds = error.retryAfterSeconds,
      stale = state.stale || state.status != null || state.profiles.isNotEmpty() ||
        state.runs.isNotEmpty() || state.alerts.isNotEmpty()
    )

  /** Status can advance while another screen is visible. Revalidate cached lists on entry. */
  private fun ensureFingerprintLoaded() {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    loadFingerprintOptions()
    refreshFingerprintStatus()
    loadFingerprintProfiles()
    loadFingerprintRuns(append = false)
    loadFingerprintAlerts(append = false)
    current.selectedRunId?.let(::loadFingerprintRun)
    current.selectedAlertId?.let(::loadFingerprintAlert)
    startFingerprintStatusPolling()
  }

  fun setFingerprintFeatureVisible(visible: Boolean) {
    fingerprintFeatureVisible = visible
    if (!visible) {
      fingerprintActiveRunPollJob?.cancel()
      fingerprintActiveRunPollJob = null
      return
    }
    if (!ensureFingerprintSupported() || !fingerprintForeground) return
    ensureFingerprintLoaded()
    startFingerprintStatusPolling()
    val current = _state.value.fingerprints
    val active = current.selectedRun()?.takeIf { fingerprintRunIsActive(it.state) }?.id
      ?: current.activeRunId
    if (active != null) startFingerprintActiveRunPolling(active)
  }

  private fun startFingerprintStatusPolling() {
    if (!fingerprintForeground || !fingerprintCapabilityEnabled()) return
    if (fingerprintStatusPollJob?.isActive == true) return
    val generation = connectionGeneration
    fingerprintStatusPollJob = viewModelScope.launch {
      while (
        isActive && isCurrent(generation) && fingerprintForeground &&
        fingerprintCapabilityEnabled()
      ) {
        val delayMs = if (fingerprintStatusFailures == 0) {
          fingerprintStatusPollMs(
            featureVisible = fingerprintFeatureVisible,
            jitterSample = kotlin.random.Random.nextDouble()
          )
        } else {
          fingerprintBackoffMs(
            fingerprintStatusFailures,
            _state.value.fingerprints.retryAfterSeconds
          )
        }
        delay(delayMs)
        if (!isCurrent(generation) || !fingerprintForeground || !fingerprintCapabilityEnabled()) break
        refreshFingerprintStatus()
        fingerprintStatusJob?.join()
      }
    }
  }

  private fun startFingerprintActiveRunPolling(runId: String) {
    if (!fingerprintForeground || !fingerprintFeatureVisible || !fingerprintCapabilityEnabled()) return
    // Two profiles may be running. Give the open detail priority over list refreshes.
    if (fingerprintActiveRunPollJob?.isActive == true) {
      if (polledFingerprintRunId == runId || _state.value.fingerprints.selectedRunId != runId) return
      fingerprintActiveRunPollJob?.cancel()
    }
    polledFingerprintRunId = runId
    val generation = connectionGeneration
    val startedAtMs = System.currentTimeMillis()
    fingerprintActiveRunPollJob = viewModelScope.launch {
      while (
        isActive && isCurrent(generation) && fingerprintForeground &&
        fingerprintCapabilityEnabled()
      ) {
        val elapsedMs = System.currentTimeMillis() - startedAtMs
        delay(if (elapsedMs < 30_000L) 2_000L else 5_000L)
        if (!isCurrent(generation) || !fingerprintForeground) break
        when (val result = repository.fingerprintRun(runId)) {
          is HubResult.Success -> {
            if (!isCurrent(generation)) break
            val detail = result.value
            val run = detail.run
            if (run == null) {
              val state = _state.value.fingerprints
              _state.value = _state.value.copy(
                fingerprints = state.copy(
                  activeRunId = state.activeRunId?.takeIf { it != runId },
                  selectedRunDetail = if (state.selectedRunId == runId) null else state.selectedRunDetail
                )
              )
              break
            }
            val active = fingerprintRunIsActive(run.state)
            val state = _state.value.fingerprints
            _state.value = _state.value.copy(
              fingerprints = state.copy(
                selectedRunDetail = if (state.selectedRunId == runId) detail else state.selectedRunDetail,
                runs = state.runs.map { if (it.id == run.id) run else it },
                activeRunId = if (active) run.id else state.activeRunId?.takeIf { it != runId },
                stale = false,
                error = null,
                errorCode = null,
                retryAfterSeconds = null
              )
            )
            if (!active) {
              refreshFingerprintStatus()
              loadFingerprintProfiles()
              loadFingerprintRuns(append = false)
              loadFingerprintAlerts(append = false)
              break
            }
          }
          is HubResult.Failure -> {
            if (result.error.kind == HubError.Kind.Unauthorized || result.error.code == "not_found") break
            delay(fingerprintBackoffMs(1, result.error.retryAfterSeconds))
          }
        }
      }
    }
  }

  fun closeFingerprintInsights() {
    fingerprintInsightsJob?.cancel()
    fingerprintInsightsJob = null
    fingerprintGuard.invalidate("insights")
    val current = _state.value.fingerprints
    if (current.insights != null || current.insightsError != null) {
      _state.value = _state.value.copy(fingerprints = current.copy(insights = null, insightsError = null))
    }
  }

  fun loadFingerprintInsights(referenceId: String?) {
    if (!ensureFingerprintSupported() || !fingerprintFeatureVisible) return
    val previous = _state.value.fingerprints
    if (previous.options?.insightsVersion != 1 ||
      (referenceId != null && previous.profiles.none { it.referenceId == referenceId })) return
    fingerprintInsightsJob?.cancel()
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("insights", generation)
    _state.value = _state.value.copy(fingerprints = previous.copy(
      insights = previous.insights?.takeIf { it.reference?.id == referenceId }, insightsError = null
    ))
    fingerprintInsightsJob = viewModelScope.launch {
      val result = repository.fingerprintInsights(referenceId)
      if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation) || !fingerprintFeatureVisible) return@launch
      val current = _state.value.fingerprints
      if (current.options?.insightsVersion != 1) return@launch
      val next = when (result) {
        is HubResult.Success -> {
          val report = result.value
          if (report.reference?.id != referenceId || report.items.distinctBy { it.profileId }.size != report.items.size) {
            current.copy(insights = null, insightsError = "参考渠道已更改，请刷新后重试。")
          } else current.copy(insights = report, insightsError = null)
        }
        is HubResult.Failure -> current.copy(insights = null, insightsError = result.error.message)
      }
      _state.value = _state.value.copy(fingerprints = next)
    }
  }

  fun loadFingerprintOptions() {
    if (!ensureFingerprintSupported()) return
    if (fingerprintOptionsJob?.isActive == true) return
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("options", generation)
    _state.value = _state.value.copy(
      fingerprints = _state.value.fingerprints.copy(optionsLoading = true)
    )
    fingerprintOptionsJob = viewModelScope.launch {
      val result = repository.fingerprintOptions()
      if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation)) return@launch
      val current = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> _state.value = _state.value.copy(
          fingerprints = current.copy(
            options = result.value,
            optionsLoading = false,
            stale = false,
            error = null,
            errorCode = null,
            retryAfterSeconds = null,
            lastLoadedAt = result.value.asOf ?: current.lastLoadedAt
          )
        )
        is HubResult.Failure -> _state.value = _state.value.copy(
          fingerprints = current.copy(
            optionsLoading = false,
            error = result.error.message,
            errorCode = result.error.code,
            retryAfterSeconds = result.error.retryAfterSeconds,
            stale = current.stale || current.status != null || current.profiles.isNotEmpty()
          )
        )
      }
    }
  }

  fun refreshFingerprintStatus() {
    if (!ensureFingerprintSupported()) return
    if (fingerprintStatusJob?.isActive == true) return
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("status", generation)
    val previous = _state.value.fingerprints.status
    val current = _state.value.fingerprints
    _state.value = _state.value.copy(
      fingerprints = current.copy(statusLoading = true)
    )
    fingerprintStatusJob = viewModelScope.launch {
      val since = previous?.revision?.takeIf { it.isNotBlank() }
      val result = repository.fingerprintStatus(since)
      if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation)) return@launch
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val merged = mergeFingerprintStatus(state.status, result.value)
          val revisionChanged = state.status == null ||
            (merged.revision.isNotBlank() && merged.revision != state.status?.revision)
          fingerprintStatusFailures = 0
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              status = merged,
              statusLoading = false,
              statusStale = false,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              lastLoadedAt = result.value.asOf ?: state.lastLoadedAt
            )
          )
          if (fingerprintFeatureVisible && revisionChanged && !result.value.unchanged) {
            loadFingerprintProfiles()
            loadFingerprintAlerts(append = false)
            loadFingerprintRuns(append = false)
          }
        }
        is HubResult.Failure -> {
          fingerprintStatusFailures += 1
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              statusLoading = false,
              statusStale = true,
              stale = state.stale || state.status != null || state.profiles.isNotEmpty() ||
                state.alerts.isNotEmpty(),
              error = result.error.message,
              errorCode = result.error.code,
              retryAfterSeconds = result.error.retryAfterSeconds
            )
          )
        }
      }
    }
  }

  fun loadFingerprintProfiles() {
    if (!ensureFingerprintSupported()) return
    if (fingerprintProfilesJob?.isActive == true) return
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("profiles", generation)
    _state.value = _state.value.copy(
      fingerprints = _state.value.fingerprints.copy(profilesLoading = true)
    )
    fingerprintProfilesJob = viewModelScope.launch {
      val collected = mutableListOf<FingerprintProfileDto>()
      var cursor: String? = null
      var pageCount = 0
      var lastAsOf: String? = null
      var failure: HubError? = null
      while (pageCount < FINGERPRINT_PROFILE_MAX_PAGES) {
        val result = repository.fingerprintProfiles(
          limit = FINGERPRINT_PROFILE_PAGE_LIMIT,
          cursor = cursor
        )
        if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation)) return@launch
        when (result) {
          is HubResult.Success -> {
            pageCount += 1
            val page = result.value
            collected += page.items
            lastAsOf = page.asOf ?: lastAsOf
            val next = nextFingerprintProfileCursor(page.items, page.nextCursor, cursor)
            if (next == null) break
            cursor = next
          }
          is HubResult.Failure -> {
            failure = result.error
            break
          }
        }
      }
      val items = collected.distinctBy { it.id }
      val failed = failure
      val current = _state.value.fingerprints
      if (failed != null && items.isEmpty()) {
        _state.value = _state.value.copy(
          fingerprints = current.copy(
            profilesLoading = false,
            stale = current.stale || current.profiles.isNotEmpty(),
            error = failed.message,
            errorCode = failed.code,
            retryAfterSeconds = failed.retryAfterSeconds
          )
        )
        return@launch
      }
      val selected = current.selectedProfileId?.let { id -> items.firstOrNull { it.id == id } }
        ?: current.selectedProfile?.let { profile -> items.firstOrNull { it.id == profile.id } }
      val activeFromProfiles = items.mapNotNull { it.activeRunId }.firstOrNull()
      val nextActive = activeFromProfiles ?: current.activeRunId?.takeIf { id ->
        current.runs.any { it.id == id && fingerprintRunIsActive(it.state) } ||
          (current.selectedRunDetail?.run?.id == id &&
            fingerprintRunIsActive(current.selectedRunDetail?.run?.state))
      }
      _state.value = _state.value.copy(
        fingerprints = current.copy(
          profiles = items,
          profilesLoading = false,
          selectedProfileId = selected?.id,
          selectedProfile = selected,
          activeRunId = nextActive,
          stale = failed != null,
          error = failed?.message,
          errorCode = failed?.code,
          retryAfterSeconds = failed?.retryAfterSeconds,
          lastLoadedAt = lastAsOf ?: current.lastLoadedAt
        )
      )
      if (fingerprintFeatureVisible && nextActive != null) startFingerprintActiveRunPolling(nextActive)
    }
  }

  fun loadFingerprintProfile(id: String) {
    if (!ensureFingerprintSupported()) return
    fingerprintProfileJob?.cancel()
    fingerprintProfileJob = null
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("profile", generation)
    val current = _state.value.fingerprints
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        selectedProfileId = id,
        selectedProfile = current.profile(id) ?: current.selectedProfile?.takeIf { it.id == id },
        profileLoadingId = id
      )
    )
    fingerprintProfileJob = viewModelScope.launch {
      val result = repository.fingerprintProfile(id)
      if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation)) return@launch
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val profile = result.value.profile
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = upsertFingerprintProfile(state.profiles, profile),
              selectedProfileId = profile?.id ?: id,
              selectedProfile = profile ?: state.selectedProfile,
              profileLoadingId = null,
              activeRunId = profile?.activeRunId ?: state.activeRunId,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              lastLoadedAt = result.value.asOf ?: state.lastLoadedAt
            )
          )
          if (fingerprintFeatureVisible) profile?.activeRunId?.let { startFingerprintActiveRunPolling(it) }
        }
        is HubResult.Failure -> _state.value = _state.value.copy(
          fingerprints = state.copy(
            profileLoadingId = null,
            stale = state.stale || state.selectedProfile != null,
            error = result.error.message,
            errorCode = result.error.code,
            retryAfterSeconds = result.error.retryAfterSeconds
          )
        )
      }
    }
  }

  fun selectFingerprintProfile(id: String?) {
    if (id == null) {
      val current = _state.value.fingerprints
      _state.value = _state.value.copy(
        fingerprints = current.copy(selectedProfileId = null, selectedProfile = null)
      )
      return
    }
    val current = _state.value.fingerprints
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        selectedProfileId = id,
        selectedProfile = current.profile(id) ?: current.selectedProfile?.takeIf { it.id == id }
      )
    )
    loadFingerprintProfile(id)
  }

  fun loadFingerprintRuns(append: Boolean = false, filter: FingerprintRunFilter? = null) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    val nextFilter = filter ?: current.runFilter
    if (!append && nextFilter != current.runFilter) {
      fingerprintRunsJob?.cancel()
      fingerprintRunsJob = null
      fingerprintGuard.invalidate("runs")
    } else if (fingerprintRunsJob?.isActive == true) {
      return
    }
    if (append && current.runsNextCursor == null) return
    val cursor = if (append) current.runsNextCursor else null
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("runs", generation)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        runFilter = nextFilter,
        runsLoading = true,
        runs = if (nextFilter == current.runFilter) current.runs else emptyList(),
        runsNextCursor = if (nextFilter == current.runFilter) current.runsNextCursor else null
      )
    )
    fingerprintRunsJob = viewModelScope.launch {
      val result = repository.fingerprintRuns(
        profileId = nextFilter.profileId,
        source = nextFilter.source,
        state = nextFilter.state,
        identity = nextFilter.identity,
        behavior = nextFilter.behavior,
        operationId = nextFilter.operationId,
        from = nextFilter.from,
        to = nextFilter.to,
        cursor = cursor,
        limit = nextFilter.limit
      )
      if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation)) return@launch
      val state = _state.value.fingerprints
      if (state.runFilter != nextFilter) return@launch
      when (result) {
        is HubResult.Success -> {
          val items = if (append) {
            (state.runs + result.value.items).distinctBy { it.id }
          } else {
            result.value.items
          }
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              runs = items,
              runsNextCursor = result.value.nextCursor,
              runsLoading = false,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              lastLoadedAt = result.value.asOf ?: state.lastLoadedAt
            )
          )
        }
        is HubResult.Failure -> _state.value = _state.value.copy(
          fingerprints = state.copy(
            runsLoading = false,
            stale = state.stale || state.runs.isNotEmpty(),
            error = result.error.message,
            errorCode = result.error.code,
            retryAfterSeconds = result.error.retryAfterSeconds
          )
        )
      }
    }
  }

  fun setFingerprintRunFilter(filter: FingerprintRunFilter) {
    if (filter == _state.value.fingerprints.runFilter) return
    fingerprintRunsJob?.cancel()
    fingerprintRunsJob = null
    fingerprintGuard.invalidate("runs")
    val current = _state.value.fingerprints
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        runFilter = filter,
        runs = emptyList(),
        runsNextCursor = null
      )
    )
    loadFingerprintRuns(append = false, filter = filter)
  }

  fun loadFingerprintRun(id: String) {
    if (!ensureFingerprintSupported()) return
    fingerprintRunJob?.cancel()
    fingerprintRunJob = null
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("run", generation)
    val current = _state.value.fingerprints
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        selectedRunId = id,
        selectedRunDetail = current.selectedRunDetail?.takeIf { it.run?.id == id },
        runDetailLoading = true
      )
    )
    fingerprintRunJob = viewModelScope.launch {
      val result = repository.fingerprintRun(id)
      if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation)) return@launch
      val state = _state.value.fingerprints
      if (state.selectedRunId != id) return@launch
      when (result) {
        is HubResult.Success -> {
          val detail = result.value
          val run = detail.run
          val stillActive = fingerprintRunIsActive(run?.state)
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              selectedRunDetail = detail,
              runs = if (run != null) state.runs.map { if (it.id == run.id) run else it } else state.runs,
              runDetailLoading = false,
              activeRunId = if (stillActive && run != null) run.id else state.activeRunId?.takeIf { it != id },
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              lastLoadedAt = detail.asOf ?: state.lastLoadedAt
            )
          )
          if (stillActive && run != null) startFingerprintActiveRunPolling(run.id)
        }
        is HubResult.Failure -> _state.value = _state.value.copy(
          fingerprints = state.copy(
            runDetailLoading = false,
            stale = state.stale || state.selectedRunDetail != null,
            error = result.error.message,
            errorCode = result.error.code,
            retryAfterSeconds = result.error.retryAfterSeconds
          )
        )
      }
    }
  }

  fun selectFingerprintRun(id: String?) {
    if (id == null) {
      fingerprintRunJob?.cancel()
      fingerprintRunJob = null
      fingerprintActiveRunPollJob?.cancel()
      fingerprintActiveRunPollJob = null
      fingerprintGuard.invalidate("run")
      val current = _state.value.fingerprints
      _state.value = _state.value.copy(
        fingerprints = current.copy(
          selectedRunId = null,
          selectedRunDetail = null,
          runDetailLoading = false
        )
      )
      return
    }
    loadFingerprintRun(id)
  }

  fun loadFingerprintAlerts(append: Boolean = false, filter: FingerprintAlertQuery? = null) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    val nextQuery = filter ?: current.alertQuery
    if (!append && nextQuery != current.alertQuery) {
      fingerprintAlertsJob?.cancel()
      fingerprintAlertsJob = null
      fingerprintGuard.invalidate("alerts")
    } else if (fingerprintAlertsJob?.isActive == true) {
      return
    }
    if (append && current.alertsNextCursor == null) return
    val cursor = if (append) current.alertsNextCursor else null
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("alerts", generation)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        alertQuery = nextQuery,
        alertsLoading = true,
        alerts = if (nextQuery == current.alertQuery) current.alerts else emptyList(),
        alertsNextCursor = if (nextQuery == current.alertQuery) current.alertsNextCursor else null
      )
    )
    fingerprintAlertsJob = viewModelScope.launch {
      val result = repository.fingerprintAlerts(
        state = nextQuery.tab.apiState,
        severity = nextQuery.severity,
        profileId = nextQuery.profileId,
        family = nextQuery.family,
        from = nextQuery.from,
        to = nextQuery.to,
        cursor = cursor,
        limit = null
      )
      if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation)) return@launch
      val state = _state.value.fingerprints
      if (state.alertQuery != nextQuery) return@launch
      when (result) {
        is HubResult.Success -> {
          val items = if (append) {
            (state.alerts + result.value.items).distinctBy { it.id }
          } else {
            result.value.items
          }
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              alerts = items,
              alertsNextCursor = result.value.nextCursor,
              alertsLoading = false,
              selectedAlert = state.selectedAlertId?.let { id -> items.firstOrNull { it.id == id } }
                ?: state.selectedAlert,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              lastLoadedAt = result.value.asOf ?: state.lastLoadedAt
            )
          )
        }
        is HubResult.Failure -> _state.value = _state.value.copy(
          fingerprints = state.copy(
            alertsLoading = false,
            stale = state.stale || state.alerts.isNotEmpty(),
            error = result.error.message,
            errorCode = result.error.code,
            retryAfterSeconds = result.error.retryAfterSeconds
          )
        )
      }
    }
  }

  fun setFingerprintAlertQuery(query: FingerprintAlertQuery) {
    if (query == _state.value.fingerprints.alertQuery) return
    fingerprintAlertsJob?.cancel()
    fingerprintAlertsJob = null
    fingerprintGuard.invalidate("alerts")
    val current = _state.value.fingerprints
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        alertQuery = query,
        alerts = emptyList(),
        alertsNextCursor = null
      )
    )
    loadFingerprintAlerts(append = false, filter = query)
  }

  fun loadFingerprintAlert(id: String) {
    if (!ensureFingerprintSupported()) return
    fingerprintAlertJob?.cancel()
    fingerprintAlertJob = null
    val generation = connectionGeneration
    val ticket = fingerprintGuard.begin("alert", generation)
    val current = _state.value.fingerprints
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        selectedAlertId = id,
        selectedAlert = current.alert(id) ?: current.selectedAlert?.takeIf { it.id == id },
        alertLoadingId = id
      )
    )
    fingerprintAlertJob = viewModelScope.launch {
      val result = repository.fingerprintAlert(id)
      if (!isCurrent(generation) || !fingerprintGuard.accepts(ticket, generation)) return@launch
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val alert = result.value.alert
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              selectedAlertId = alert?.id ?: id,
              selectedAlert = alert ?: state.selectedAlert,
              alerts = state.alerts.map { if (it.id == id && alert != null) alert else it },
              alertLoadingId = null,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null
            )
          )
        }
        is HubResult.Failure -> _state.value = _state.value.copy(
          fingerprints = state.copy(
            alertLoadingId = null,
            stale = state.stale || state.selectedAlert != null,
            error = result.error.message,
            errorCode = result.error.code,
            retryAfterSeconds = result.error.retryAfterSeconds
          )
        )
      }
    }
  }

  fun selectFingerprintAlert(id: String?) {
    if (id == null) {
      fingerprintAlertJob?.cancel()
      fingerprintAlertJob = null
      fingerprintGuard.invalidate("alert")
      val current = _state.value.fingerprints
      _state.value = _state.value.copy(
        fingerprints = current.copy(selectedAlertId = null, selectedAlert = null, alertLoadingId = null)
      )
      return
    }
    loadFingerprintAlert(id)
  }

  fun openFingerprintEditor(profileId: String? = null) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    val profile = profileId?.let { id ->
      current.profile(id) ?: current.selectedProfile?.takeIf { it.id == id }
    }
    if (profileId != null && profile == null) return
    val editingId = profile?.id
    val draft = if (profile != null) fingerprintDraftFromProfile(profile) else newFingerprintDraft(current.options)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        editor = FingerprintEditorState(
          profileId = editingId,
          baseRevision = profile?.configRevision,
          pendingProfileId = editingId ?: UUID.randomUUID().toString().lowercase(),
          draft = draft
        ),
        message = null
      )
    )
  }

  fun closeFingerprintEditor() {
    val current = _state.value.fingerprints
    if (current.editor?.busy == true) return
    _state.value = _state.value.copy(
      fingerprints = current.copy(editor = null, inputClearEpoch = current.inputClearEpoch + 1)
    )
  }

  fun updateFingerprintDraft(transform: (FingerprintProfileDraft) -> FingerprintProfileDraft) {
    val current = _state.value.fingerprints
    val editor = current.editor ?: return
    if (editor.busy) return
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        editor = editor.copy(
          draft = transform(editor.draft),
          error = null,
          errorCode = null,
          retryAfterSeconds = null
        )
      )
    )
  }

  fun createFingerprintProfile(
    draft: FingerprintProfileDraft,
    apiKey: String,
    profileId: String = UUID.randomUUID().toString().lowercase()
  ) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (current.busy || current.editor?.busy == true) return
    val fallbackEditor = current.editor ?: FingerprintEditorState(
      pendingProfileId = profileId,
      draft = draft
    )
    val validation = validateFingerprintDraft(draft, current.options, editingProfile = null, apiKey = apiKey)
    if (validation != null) {
      _state.value = _state.value.copy(
        fingerprints = current.copy(
          editor = fallbackEditor.copy(draft = draft, error = validation, errorCode = null, retryAfterSeconds = null),
          inputClearEpoch = current.inputClearEpoch + 1
        )
      )
      return
    }
    // Build the request synchronously, then drop the key from every state field:
    // the only remaining reference lives inside this coroutine until completion.
    val request = draft.toCreateRequest(profileId, apiKey)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        busy = true,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null,
        inputClearEpoch = current.inputClearEpoch + 1,
        editor = fallbackEditor.copy(
          pendingProfileId = profileId,
          draft = draft,
          busy = true,
          error = null,
          errorCode = null,
          retryAfterSeconds = null
        )
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.createFingerprintProfile(request)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val profile = result.value.profile
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = upsertFingerprintProfile(state.profiles, profile),
              selectedProfileId = profile?.id ?: state.selectedProfileId,
              selectedProfile = profile ?: state.selectedProfile,
              editor = null,
              busy = false,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = "配置已保存。保存不会发起生成请求。",
              inputClearEpoch = state.inputClearEpoch + 1
            )
          )
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintRuns(append = false)
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              editor = state.editor?.copy(
                busy = false,
                error = result.error.message,
                errorCode = result.error.code,
                retryAfterSeconds = result.error.retryAfterSeconds
              ),
              inputClearEpoch = state.inputClearEpoch + 1
            )
          )
          if (result.error.code == "profile_exists") loadFingerprintProfiles()
        }
      }
    }
  }

  fun updateFingerprintProfile(
    profileId: String,
    baseRevision: Long,
    draft: FingerprintProfileDraft,
    apiKey: String? = null
  ) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (current.busy || current.editor?.busy == true || profileId in current.mutatingProfileIds) return
    val editingProfile = current.profile(profileId)
      ?: current.selectedProfile?.takeIf { it.id == profileId }
    val fallbackEditor = current.editor ?: FingerprintEditorState(
      profileId = profileId,
      baseRevision = baseRevision,
      pendingProfileId = profileId,
      draft = draft
    )
    val validation = editingProfile?.let {
      validateFingerprintDraft(draft, current.options, it, apiKey)
    }
    if (validation != null) {
      _state.value = _state.value.copy(
        fingerprints = current.copy(
          editor = fallbackEditor.copy(draft = draft, error = validation),
          inputClearEpoch = current.inputClearEpoch + 1
        )
      )
      return
    }
    val request = draft.toPatchRequest(baseRevision, apiKey)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        busy = true,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null,
        mutatingProfileIds = current.mutatingProfileIds + profileId,
        inputClearEpoch = current.inputClearEpoch + 1,
        editor = fallbackEditor.copy(
          profileId = profileId,
          draft = draft,
          busy = true,
          error = null,
          errorCode = null,
          retryAfterSeconds = null
        )
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.patchFingerprintProfile(profileId, request)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val profile = result.value.profile
          val invalidated = result.value.invalidated
          val invalidatedParts = listOfNotNull(
            if (invalidated?.evidence == true) "证据与引用已重置" else null,
            if (invalidated?.schedule == true) "定时需重新确认" else null
          )
          val suffix = if (invalidatedParts.isEmpty()) "" else "（${invalidatedParts.joinToString("；")}）"
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = upsertFingerprintProfile(state.profiles, profile),
              selectedProfile = if (state.selectedProfileId == profileId) {
                profile ?: state.selectedProfile
              } else {
                state.selectedProfile
              },
              selectedProfileId = state.selectedProfileId,
              editor = if (state.editor?.profileId == profileId) null else state.editor,
              busy = false,
              mutatingProfileIds = state.mutatingProfileIds - profileId,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = "配置已更新$suffix",
              inputClearEpoch = state.inputClearEpoch + 1
            )
          )
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintProfile(profileId)
          loadFingerprintRuns(append = false)
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              mutatingProfileIds = state.mutatingProfileIds - profileId,
              editor = state.editor?.copy(
                busy = false,
                error = result.error.message,
                errorCode = result.error.code,
                retryAfterSeconds = result.error.retryAfterSeconds
              ),
              inputClearEpoch = state.inputClearEpoch + 1
            )
          )
          if (result.error.code == "stale_revision") {
            loadFingerprintProfile(profileId)
            loadFingerprintProfiles()
          }
        }
      }
    }
  }

  fun deleteFingerprintProfile(id: String, baseRevision: Long) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (id in current.mutatingProfileIds) return
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        mutatingProfileIds = current.mutatingProfileIds + id,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.deleteFingerprintProfile(id, baseRevision)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val wasSelected = state.selectedProfileId == id
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = state.profiles.filterNot { it.id == id },
              selectedProfileId = if (wasSelected) null else state.selectedProfileId,
              selectedProfile = if (wasSelected) null else state.selectedProfile,
              editor = if (state.editor?.profileId == id) null else state.editor,
              selectedRunId = if (wasSelected) null else state.selectedRunId,
              selectedRunDetail = if (wasSelected) null else state.selectedRunDetail,
              mutatingProfileIds = state.mutatingProfileIds - id,
              busy = false,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = "配置已删除。已接受的请求仍可能计费，历史记录会按保留期过期。",
              inputClearEpoch = state.inputClearEpoch + 1
            )
          )
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintRuns(append = false)
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              mutatingProfileIds = state.mutatingProfileIds - id
            )
          )
          if (result.error.code == "stale_revision" || result.error.code == "already_active") {
            loadFingerprintProfile(id)
            loadFingerprintProfiles()
            refreshFingerprintStatus()
          }
        }
      }
    }
  }

  fun clearFingerprintCredential(id: String, baseRevision: Long) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (id in current.mutatingProfileIds) return
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        mutatingProfileIds = current.mutatingProfileIds + id,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.clearFingerprintCredential(id, baseRevision)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val profile = result.value.profile
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = upsertFingerprintProfile(state.profiles, profile),
              selectedProfile = if (state.selectedProfileId == id) {
                profile ?: state.selectedProfile
              } else {
                state.selectedProfile
              },
              mutatingProfileIds = state.mutatingProfileIds - id,
              editor = state.editor?.let { editor ->
                if (editor.profileId == id && profile != null) editor.copy(baseRevision = profile.configRevision)
                else editor
              },
              inputClearEpoch = state.inputClearEpoch + 1,
              busy = false,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = "已清除凭据，定时已暂停。"
            )
          )
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              mutatingProfileIds = state.mutatingProfileIds - id
            )
          )
          if (result.error.code == "stale_revision" || result.error.code == "already_active") {
            loadFingerprintProfile(id)
            loadFingerprintProfiles()
          }
        }
      }
    }
  }

  private fun setFingerprintSchedule(
    id: String,
    baseRevision: Long,
    enabled: Boolean,
    intervalMinutes: Int? = null
  ) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (id in current.mutatingProfileIds) return
    val profile = current.profile(id) ?: current.selectedProfile?.takeIf { it.id == id }
    val effectiveInterval = intervalMinutes ?: profile?.schedule?.intervalMinutes ?: 1440
    val planVersion = if (enabled) {
      profile?.schedulePlans?.get(effectiveInterval.toString())?.takeIf { it.isNotBlank() }
    } else {
      null
    }
    if (enabled && planVersion.isNullOrBlank()) {
      val message = "计划尚未就绪，请刷新配置后重试。"
      _state.value = _state.value.copy(
        fingerprints = withFingerprintError(current, HubError(message, HubError.Kind.Api, code = "invalid_plan"))
          .copy(
            scheduleDialog = current.scheduleDialog?.takeIf { it.profileId == id }?.copy(
              error = message,
              errorCode = "invalid_plan"
            )
          )
      )
      loadFingerprintProfile(id)
      return
    }
    val request = FingerprintScheduleRequestDto(
      baseRevision = baseRevision,
      enabled = enabled,
      intervalMinutes = if (enabled) effectiveInterval else null,
      acceptedPlanVersion = if (enabled) planVersion else null
    )
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        mutatingProfileIds = current.mutatingProfileIds + id,
        busy = true,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null,
        scheduleDialog = current.scheduleDialog?.takeIf { it.profileId == id }?.copy(
          enabled = enabled,
          intervalMinutes = effectiveInterval,
          busy = true,
          error = null,
          errorCode = null,
          retryAfterSeconds = null
        )
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.putFingerprintSchedule(id, request)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val profile = result.value.profile
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = upsertFingerprintProfile(state.profiles, profile),
              selectedProfile = if (state.selectedProfileId == id) {
                profile ?: state.selectedProfile
              } else {
                state.selectedProfile
              },
              scheduleDialog = if (state.scheduleDialog?.profileId == id) null else state.scheduleDialog,
              mutatingProfileIds = state.mutatingProfileIds - id,
              busy = false,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = if (enabled) "已启用定时检查；应用关闭后 Hub 仍会按计划运行。" else "已暂停定时检查。"
            )
          )
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              mutatingProfileIds = state.mutatingProfileIds - id,
              scheduleDialog = state.scheduleDialog?.takeIf { it.profileId == id }?.copy(
                busy = false,
                error = result.error.message,
                errorCode = result.error.code,
                retryAfterSeconds = result.error.retryAfterSeconds
              )
            )
          )
          if (result.error.code == "stale_revision" || result.error.code == "invalid_plan") {
            loadFingerprintProfile(id)
            loadFingerprintProfiles()
            refreshFingerprintStatus()
          }
        }
      }
    }
  }

  fun openFingerprintScheduleDialog(profileId: String) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    val profile = current.profile(profileId)
      ?: current.selectedProfile?.takeIf { it.id == profileId }
      ?: return
    val intervals = current.options?.intervalsMinutes.orEmpty().ifEmpty { listOf(360, 720, 1440, 10080) }
    val existing = profile.schedule.intervalMinutes?.takeIf { it in intervals } ?: 1440
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        scheduleDialog = FingerprintScheduleDialogState(
          profileId = profile.id,
          baseRevision = profile.configRevision,
          enabled = profile.schedule.enabled,
          intervalMinutes = existing
        )
      )
    )
  }

  fun closeFingerprintScheduleDialog() {
    val current = _state.value.fingerprints
    if (current.scheduleDialog?.busy == true) return
    _state.value = _state.value.copy(fingerprints = current.copy(scheduleDialog = null))
  }

  fun setFingerprintScheduleDialogEnabled(enabled: Boolean) {
    val current = _state.value.fingerprints
    val dialog = current.scheduleDialog ?: return
    if (dialog.busy) return
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        scheduleDialog = dialog.copy(
          enabled = enabled,
          error = null,
          errorCode = null,
          retryAfterSeconds = null
        )
      )
    )
  }

  fun selectFingerprintScheduleInterval(minutes: Int) {
    val current = _state.value.fingerprints
    val dialog = current.scheduleDialog ?: return
    if (dialog.busy) return
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        scheduleDialog = dialog.copy(
          intervalMinutes = minutes,
          error = null,
          errorCode = null,
          retryAfterSeconds = null
        )
      )
    )
  }

  fun confirmFingerprintSchedule() {
    val current = _state.value.fingerprints
    val dialog = current.scheduleDialog ?: return
    val profile = current.profile(dialog.profileId) ?: return
    if (dialog.busy || profile.configRevision != dialog.baseRevision) return
    if (dialog.enabled && (!current.executionReady || !profile.manualCheckReady || profile.activeRunId != null)) return
    setFingerprintSchedule(
      id = dialog.profileId,
      baseRevision = dialog.baseRevision,
      enabled = dialog.enabled,
      intervalMinutes = if (dialog.enabled) dialog.intervalMinutes else null
    )
  }

  fun openFingerprintRunConfirmation(profileId: String) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    val profile = current.profile(profileId)
      ?: current.selectedProfile?.takeIf { it.id == profileId }
      ?: return
    val activeRunId = profile.activeRunId
    if (activeRunId != null) {
      _state.value = _state.value.copy(
        fingerprints = current.copy(
          message = "已有检查正在进行，已打开进度。",
          runConfirmation = null
        )
      )
      loadFingerprintRun(activeRunId)
      return
    }
    if (profile.planVersion.isBlank()) {
      _state.value = _state.value.copy(
        fingerprints = withFingerprintError(
          current,
          HubError("计划尚未就绪，请刷新配置后重试。", HubError.Kind.Api, code = "invalid_plan")
        )
      )
      loadFingerprintProfile(profile.id)
      return
    }
    val plan = fingerprintPlan(current.options, profile.recipe)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        message = null,
        runConfirmation = FingerprintRunConfirmationState(
          profileId = profile.id,
          baseRevision = profile.configRevision,
          acceptedPlanVersion = profile.planVersion,
          operationId = UUID.randomUUID().toString().lowercase(),
          plannedRequests = plan.requests,
          maxOutputUnits = plan.maxOutputUnits
        )
      )
    )
  }

  fun dismissFingerprintRunConfirmation() {
    val current = _state.value.fingerprints
    if (current.runConfirmation?.busy == true) return
    _state.value = _state.value.copy(fingerprints = current.copy(runConfirmation = null))
  }

  fun confirmFingerprintRun() {
    val current = _state.value.fingerprints
    val confirmation = current.runConfirmation ?: return
    val profile = current.profile(confirmation.profileId) ?: return
    if (confirmation.busy || !current.executionReady || !profile.credentialConfigured ||
      profile.activeRunId != null || profile.configRevision != confirmation.baseRevision ||
      profile.planVersion != confirmation.acceptedPlanVersion) return
    runFingerprint(
      id = confirmation.profileId,
      baseRevision = confirmation.baseRevision,
      acceptedPlanVersion = confirmation.acceptedPlanVersion,
      operationId = confirmation.operationId
    )
  }

  private fun runFingerprint(
    id: String,
    baseRevision: Long,
    acceptedPlanVersion: String,
    operationId: String
  ) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (id in current.mutatingProfileIds) return
    val request = FingerprintRunRequestDto(
      operationId = operationId,
      baseRevision = baseRevision,
      acceptedPlanVersion = acceptedPlanVersion
    )
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        mutatingProfileIds = current.mutatingProfileIds + id,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null,
        runConfirmation = current.runConfirmation?.takeIf { it.profileId == id }?.copy(
          busy = true,
          error = null,
          errorCode = null,
          retryAfterSeconds = null
        )
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.runFingerprint(id, request)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val enqueue = result.value
          val updatedProfiles = state.profiles.map { profile ->
            if (profile.id == id) profile.copy(activeRunId = enqueue.runId) else profile
          }
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = updatedProfiles,
              selectedProfile = if (state.selectedProfileId == id) {
                state.selectedProfile?.copy(activeRunId = enqueue.runId)
              } else {
                state.selectedProfile
              },
              runConfirmation = if (state.runConfirmation?.profileId == id) null else state.runConfirmation,
              selectedRunId = enqueue.runId,
              selectedRunDetail = state.selectedRunDetail?.takeIf { it.run?.id == enqueue.runId },
              runDetailLoading = true,
              activeRunId = enqueue.runId,
              mutatingProfileIds = state.mutatingProfileIds - id,
              busy = false,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = if (enqueue.duplicate) "已存在同一操作，已连接到原检查。" else "检查已加入队列。"
            )
          )
          loadFingerprintRun(enqueue.runId)
          startFingerprintActiveRunPolling(enqueue.runId)
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintRuns(append = false)
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          val error = result.error
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, error).copy(
              mutatingProfileIds = state.mutatingProfileIds - id,
              runConfirmation = state.runConfirmation?.takeIf { it.profileId == id }?.copy(
                busy = false,
                duplicate = error.code == "already_active",
                error = error.message,
                errorCode = error.code,
                retryAfterSeconds = error.retryAfterSeconds
              )
            )
          )
          if (error.code == "already_active") {
            loadFingerprintProfile(id)
            loadFingerprintProfiles()
            refreshFingerprintStatus()
            loadFingerprintRuns(append = false)
          } else if (error.code == "stale_revision" || error.code == "invalid_plan") {
            loadFingerprintProfile(id)
            loadFingerprintProfiles()
          } else if (
            error.code == "route_cooldown" || error.code == "budget_exhausted" ||
            error.code == "manual_limit" || error.code == "rate_limited"
          ) {
            refreshFingerprintStatus()
          }
        }
      }
    }
  }

  fun cancelFingerprintRun(id: String) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (id in current.cancellingRunIds) return
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        cancellingRunIds = current.cancellingRunIds + id,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.cancelFingerprintRun(id)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val action = result.value
          val selected = state.selectedRunDetail
          val selectedRun = selected?.run
          val nextState = action.state
          val updatedSelected = if (selected != null && selectedRun != null && selectedRun.id == id && nextState != null) {
            selected.copy(run = selectedRun.copy(state = nextState))
          } else {
            selected
          }
          val stillActive = nextState != null && fingerprintRunIsActive(nextState)
          val updatedRuns = if (nextState != null) {
            val stateValue = nextState
            state.runs.map { run ->
              if (run.id == id) run.copy(state = stateValue) else run
            }
          } else {
            state.runs
          }
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              selectedRunDetail = updatedSelected,
              runs = updatedRuns,
              activeRunId = if (stillActive) state.activeRunId else state.activeRunId?.takeIf { it != id },
              cancellingRunIds = state.cancellingRunIds - id,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = if (action.cancelRequested == false) "检查已结束。" else "已请求取消检查；已发出的请求仍可能计费。"
            )
          )
          if (state.selectedRunId == id) loadFingerprintRun(id)
          if (polledFingerprintRunId == id && !stillActive) {
            fingerprintActiveRunPollJob?.cancel()
            fingerprintActiveRunPollJob = null
          }
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintRuns(append = false)
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              cancellingRunIds = state.cancellingRunIds - id
            )
          )
        }
      }
    }
  }

  fun pinFingerprintReference(id: String, baseRevision: Long, runIds: List<String>) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (id in current.mutatingProfileIds) return
    val request = FingerprintReferenceRequestDto(baseRevision = baseRevision, runIds = runIds)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        mutatingProfileIds = current.mutatingProfileIds + id,
        busy = true,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.putFingerprintReference(id, request)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val profile = result.value.profile
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = upsertFingerprintProfile(state.profiles, profile),
              selectedProfile = if (state.selectedProfileId == id) {
                profile ?: state.selectedProfile
              } else {
                state.selectedProfile
              },
              mutatingProfileIds = state.mutatingProfileIds - id,
              busy = false,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = if (runIds.isEmpty()) "已解除引用。" else "已固定引用；引用只比较所选两次检查的稳定答案。"
            )
          )
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintProfile(id)
          loadFingerprintRuns(append = false)
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              mutatingProfileIds = state.mutatingProfileIds - id
            )
          )
          if (result.error.code == "stale_revision" || result.error.code == "invalid_reference") {
            loadFingerprintProfile(id)
            loadFingerprintProfiles()
            loadFingerprintRuns(append = false)
          }
        }
      }
    }
  }

  fun reviewFingerprintHold(id: String, baseRevision: Long) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (id in current.mutatingProfileIds) return
    val request = FingerprintReviewHoldRequestDto(baseRevision)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        mutatingProfileIds = current.mutatingProfileIds + id,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.reviewFingerprintHold(id, request)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val profile = result.value.profile
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              profiles = upsertFingerprintProfile(state.profiles, profile),
              selectedProfile = if (state.selectedProfileId == id) {
                profile ?: state.selectedProfile
              } else {
                state.selectedProfile
              },
              mutatingProfileIds = state.mutatingProfileIds - id,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = "已复核来源冷却限制。"
            )
          )
          refreshFingerprintStatus()
          loadFingerprintProfiles()
          loadFingerprintProfile(id)
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              mutatingProfileIds = state.mutatingProfileIds - id
            )
          )
          if (result.error.code == "stale_revision") loadFingerprintProfile(id)
        }
      }
    }
  }

  fun ackFingerprintAlert(id: String, baseRevision: Long) {
    if (!ensureFingerprintSupported()) return
    val current = _state.value.fingerprints
    if (id in current.mutatingAlertIds) return
    val request = FingerprintAckRequestDto(baseRevision)
    _state.value = _state.value.copy(
      fingerprints = current.copy(
        mutatingAlertIds = current.mutatingAlertIds + id,
        error = null,
        errorCode = null,
        retryAfterSeconds = null,
        message = null
      )
    )
    launchFingerprintWrite { generation ->
      val result = repository.ackFingerprintAlert(id, request)
      if (!isCurrent(generation)) return@launchFingerprintWrite
      val state = _state.value.fingerprints
      when (result) {
        is HubResult.Success -> {
          val alert = result.value.alert
          val upserted = if (alert != null) upsertFingerprintAlert(state.alerts, alert) else state.alerts
          val removeFromOpen = alert != null &&
            state.alertQuery.tab.apiState == "open" && alert.state != "open"
          _state.value = _state.value.copy(
            fingerprints = state.copy(
              alerts = if (removeFromOpen) upserted.filterNot { it.id == id } else upserted,
              selectedAlert = if (state.selectedAlertId == id) alert ?: state.selectedAlert else state.selectedAlert,
              mutatingAlertIds = state.mutatingAlertIds - id,
              stale = false,
              error = null,
              errorCode = null,
              retryAfterSeconds = null,
              message = "已确认提醒。确认不会关闭监控，也不会重置连续记录。"
            )
          )
          refreshFingerprintStatus()
          loadFingerprintAlerts(append = false)
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(
            fingerprints = withFingerprintError(state, result.error).copy(
              mutatingAlertIds = state.mutatingAlertIds - id
            )
          )
          if (result.error.code == "stale_revision") {
            loadFingerprintAlert(id)
            loadFingerprintAlerts(append = false)
            refreshFingerprintStatus()
          }
        }
      }
    }
  }

  /** Signals the screen to forget its transient secret input; never stores a key. */
  fun clearFingerprintSecretState() {
    val current = _state.value.fingerprints
    _state.value = _state.value.copy(
      fingerprints = current.copy(inputClearEpoch = current.inputClearEpoch + 1)
    )
  }

  fun dismissFingerprintMessage() {
    val current = _state.value.fingerprints
    if (current.message != null) {
      _state.value = _state.value.copy(fingerprints = current.copy(message = null))
    }
  }

  fun clearFingerprintError() {
    val current = _state.value.fingerprints
    if (current.error != null || current.errorCode != null || current.retryAfterSeconds != null) {
      _state.value = _state.value.copy(
        fingerprints = current.copy(error = null, errorCode = null, retryAfterSeconds = null)
      )
    }
  }

// ─── Accounts (Hub-owned quota credentials) ──────────────────────────────────

  fun refreshAccounts(includeArchived: Boolean = _state.value.includeArchived) = launchRequest { generation ->
    if (!_state.value.authorization.canOpenAccounts) return@launchRequest
    val sequence = ++accountSequence
    _state.value = _state.value.copy(accountsLoaded = false, accountsLoading = true, accountsError = null)
    val result = repository.accounts(_state.value.authorization?.capabilities?.accountDirectory == true, includeArchived)
    if (!isCurrent(generation) || sequence != accountSequence) return@launchRequest
    _state.value = when (result) {
      is HubResult.Success -> {
        val accounts = result.value.accounts
        val ids = accounts.map { it.id }.toSet()
        val target = _state.value.accountEditorTarget
        if (!target.isNullOrEmpty() && target !in ids) closeAccountEditor()
        _state.value.copy(accounts = accounts, accountsLoaded = true, accountsLoading = false, includeArchived = includeArchived,
          probeEdits = _state.value.probeEdits.filterKeys { it in ids })
      }
      is HubResult.Failure -> _state.value.copy(accountsLoading = false, accountsError = result.error.message)
    }
  }

  // Called from a RESUMED-only composition effect. A stale poll cannot undo an ack.
  suspend fun pollAccountAlerts() {
    if (!fingerprintForeground || !_state.value.authorization.supportsAccountProbes) return
    val generation = connectionGeneration
    val sequence = ++alertSequence
    val result = repository.accountAlerts()
    if (isCurrent(generation) && sequence == alertSequence && fingerprintForeground && result is HubResult.Success) {
      val open = result.value.mismatches()
      val changed = open != _state.value.accountAlerts
      _state.value = _state.value.copy(accountAlerts = open)
      if (changed && _state.value.accounts.isNotEmpty() && !_state.value.accountBusy) refreshAccounts()
    }
  }

  fun acknowledgeAccountAlert(id: String, onAcknowledged: () -> Unit) = launchRequest { generation ->
    val state = _state.value
    if (!state.authorization.supportsAccountProbes || id in state.acknowledgingAlerts ||
      state.accountAlerts.none { it.alertId == id }) return@launchRequest
    _state.value = state.copy(acknowledgingAlerts = state.acknowledgingAlerts + id, accountsError = null)
    val result = repository.acknowledgeAccountAlert(id)
    if (!isCurrent(generation)) return@launchRequest
    val current = _state.value
    if (result is HubResult.Success) alertSequence++
    _state.value = current.copy(acknowledgingAlerts = current.acknowledgingAlerts - id,
      accountAlerts = current.accountAlerts.afterAcknowledgement(id, result is HubResult.Success, onAcknowledged),
      accountsError = (result as? HubResult.Failure)?.error?.message)
  }

  fun refreshAccountModels(id: String, force: Boolean = false) = launchRequest { generation ->
    val state = _state.value
    if (!state.authorization.supportsAccountProbes || state.authorization?.capabilities?.accountDirectory != true ||
      state.accountEditorTarget != id || !validAccountId(id) || state.accounts.none { it.id == id && it.canDiscover }) return@launchRequest
    val sequence = ++catalogSequence
    _state.value = state.copy(catalogLoading = true, catalogUnavailable = false)
    val result = repository.accountModels(id, force)
    if (!isCurrent(generation) || sequence != catalogSequence || _state.value.accountEditorTarget != id) return@launchRequest
    val catalog = (result as? HubResult.Success)?.value
    _state.value = _state.value.copy(accountCatalog = catalog ?: _state.value.accountCatalog?.copy(stale = true),
      catalogLoading = false, catalogUnavailable = catalog?.models.isNullOrEmpty())
  }

  fun refreshAccountRuns(id: String) = launchRequest { generation ->
    val state = _state.value
    if (!state.authorization.canOpenAccounts || !validAccountId(id)) return@launchRequest
    val account = state.accounts.firstOrNull { it.id == id } ?: return@launchRequest
    val sequence = ++runSequence
    if (!account.managed) {
      if (state.authorization?.capabilities?.accountDirectory != true) return@launchRequest
      val history = repository.reportedHistory(id)
      if (!isCurrent(generation) || sequence != runSequence) return@launchRequest
      _state.value = when (history) {
        is HubResult.Success -> _state.value.copy(reportedHistory = history.value.modelChecks)
        is HubResult.Failure -> _state.value.copy(accountsError = history.error.message)
      }
      return@launchRequest
    }
    if (!state.authorization.supportsAccountProbes) return@launchRequest
    val result = repository.accountRuns(id)
    if (!isCurrent(generation) || sequence != runSequence) return@launchRequest
    _state.value = when (result) {
      is HubResult.Success -> _state.value.copy(accountRuns = mapOf(id to result.value.runs))
      is HubResult.Failure -> _state.value.copy(accountsError = result.error.message)
    }
  }

  fun runConfirmedProbe(id: String, models: List<String>) = launchRequest { generation ->
    val state = _state.value
    val account = state.accounts.firstOrNull { it.id == id } ?: return@launchRequest
    if (state.accountBusy || !state.authorization.supportsAccountProbes || !account.enabled ||
      !account.canRun || !account.fingerprintProbeEnabled || id in state.probeEdits || models.isEmpty() ||
      ProbeDraft(account).patch(state.authorization?.capabilities?.disclaimerVersion) == null ||
      account.fingerprintConfig?.models?.map { it.requestedModel } != models) return@launchRequest
    _state.value = state.copy(accountBusy = true, accountsError = null)
    val result = repository.runAccountProbe(id, ProbeRequest(confirmed = true, models = models))
    if (!isCurrent(generation)) return@launchRequest
    _state.value = _state.value.copy(accountBusy = false)
    if (result is HubResult.Failure) _state.value = _state.value.copy(accountsError = result.error.message)
    else refreshAccounts()
    refreshAccountRuns(id)
    pollAccountAlerts()
  }

  // Mutations return a single redacted account (or just ok on delete), never the list.
  private fun changeAccount(
    editorTarget: String? = null, probeId: String? = null, credentialAction: Boolean = false,
    operation: suspend () -> HubResult<AccountsResponseDto>
  ) = launchRequest { generation ->
    val state = _state.value
    val preferencesOnly = !credentialAction && editorTarget != null && probeId == editorTarget &&
      state.authorization.canOpenAccounts && state.accounts.any { it.id == editorTarget && !it.managed }
    if (state.accountBusy || (!state.authorization.canEditAccounts && !preferencesOnly) ||
      (editorTarget != null && editorTarget != state.accountEditorTarget) ||
      (credentialAction && !editorTarget.isNullOrEmpty() &&
        state.accounts.none { it.id == editorTarget && it.canEditCredential })) return@launchRequest
    _state.value = state.copy(accountBusy = true, accountsError = null)
    val result = operation()
    if (!isCurrent(generation)) return@launchRequest
    val failure = when (result) {
      is HubResult.Success -> if (result.value.ok) null else "Hub 未确认更改，请刷新后核对。"
      is HubResult.Failure -> result.error.message
    }
    val current = _state.value
    _state.value = current.copy(accountBusy = false, accountsError = failure,
      probeEdits = if (probeId != null && failure == null) current.probeEdits - probeId else current.probeEdits)
    if (failure == null) {
      if (editorTarget != null) closeAccountEditor()
      refreshAccounts()
      refreshAll()
    }
  }

  fun updateProbeEdit(id: String, edit: ProbeEdit?) {
    val state = _state.value
    if (!state.authorization.supportsAccountProbes || state.accountBusy) return
    _state.value = state.copy(probeEdits = if (edit?.dirty == true) state.probeEdits + (id to edit)
      else state.probeEdits - id)
  }

  /** Apply presentation changes first. A failed second write never replays credentials or a paid run. */
  fun saveAccountConfiguration(id: String, edit: ProbeEdit, preferences: AccountPreferences, enabled: Boolean) {
    val state = _state.value
    val auth = state.authorization
    if (!auth.canOpenAccounts || state.accountEditorTarget != id || state.accountsLoading || state.accountBusy ||
      !validAccountId(id) || (!edit.stopping && !preferences.valid())) return
    val account = state.accounts.firstOrNull { it.id == id } ?: return
    val directory = auth?.capabilities?.accountDirectory == true
    val changes = preferences.changes(account.preferences, account.managed)
    val patch = if (edit.dirty) {
      if (!auth.supportsAccountProbes || !account.managed || ProbeDraft(account) != edit.baseline) return
      edit.request(auth?.capabilities?.disclaimerVersion) ?: return
    } else AccountRequestDto()
    val replace = if (account.canEditCredential && !edit.stopping) kotlinx.serialization.json.buildJsonObject {
      accountDraft.values.forEach { (key, value) ->
        if (value.isNotBlank()) put(key, kotlinx.serialization.json.JsonPrimitive(value.trim()))
      }
    }.takeIf { it.isNotEmpty() } else null
    val newLabel = preferences.alias.takeIf { !directory && it != account.label.orEmpty() }
    val managedChange = account.managed && (edit.dirty || enabled != account.enabled || replace != null || newLabel != null)
    if (!managedChange && (!directory || changes.isEmpty())) return
    changeAccount(editorTarget = id, probeId = id) {
      if (directory && changes.isNotEmpty() && !edit.stopping) {
        val saved = repository.patchAccountPreferences(id, changes)
        if (saved !is HubResult.Success || !saved.value.ok || !managedChange ||
          _state.value.accountEditorTarget != id) return@changeAccount saved
        // Reflect the confirmed write even if the managed account PATCH fails.
        val current = _state.value
        _state.value = current.copy(accounts = current.accounts.map {
          if (it.id == id) it.copy(preferences = preferences, displayName = preferences.alias.ifBlank { it.displayName }) else it
        })
      }
      val request = if (edit.stopping) patch else patch.copy(
        enabled = enabled.takeIf { it != account.enabled }, label = newLabel, credential = replace
      )
      if (edit.dirty) repository.saveAccountProbes(id, request) else repository.patchAccount(id, request)
    }
  }

  fun addAccount(
    provider: String, name: String?, label: String?, credential: kotlinx.serialization.json.JsonObject?
  ) = changeAccount(editorTarget = "") {
    repository.addAccount(AccountRequestDto(
      provider = provider, name = name?.trim()?.ifEmpty { null }, label = label?.trim()?.ifEmpty { null },
      enabled = true, credential = credential?.takeIf { it.isNotEmpty() }, quotaProbeEnabled = false
    ))
  }

  fun deleteAccount(accountId: String) {
    if (_state.value.accounts.any { it.id == accountId && it.managed }) changeAccount { repository.deleteAccount(accountId) }
  }

  fun refreshAccountQuota(accountId: String) {
    if (_state.value.accounts.any { it.id == accountId && it.managed }) changeAccount { repository.refreshAccount(accountId) }
  }

  /** Begin a Hub-side OAuth sign-in.  The caller opens [OAuthStartDto.authUrl]. */
  fun startOAuth(provider: String) = launchRequest { generation ->
    val state = _state.value
    val target = state.accountEditorTarget ?: return@launchRequest
    if (!state.authorization.canEditAccounts || state.accountBusy ||
      (target.isNotEmpty() && state.accounts.none { it.id == target && it.provider == provider && it.canEditCredential })) {
      return@launchRequest
    }
    clearOAuthSession()
    val sequence = ++oauthSequence
    val result = repository.startOAuth(provider)
    if (sequence != oauthSequence) return@launchRequest
    when (result) {
      is HubResult.Success -> if (isCurrent(generation)) _state.value = _state.value.copy(
        oauthSession = result.value.takeIf { it.ok && !it.sessionId.isNullOrBlank() },
        accountsError = if (result.value.ok) null else result.value.error
      )
      is HubResult.Failure -> if (isCurrent(generation)) _state.value = _state.value.copy(
        accountsError = result.error.message
      )
    }
  }

  fun clearOAuthSession() {
    oauthSequence++
    _state.value = _state.value.copy(oauthSession = null)
  }

  /**
   * Complete the sign-in with whatever the provider handed back.  The field is
   * permissive by contract (callback URL, query string, or bare code), so this forwards
   * the paste verbatim instead of parsing it and getting the third shape wrong.
   *
   * [accountId] re-authorizes that account in place; without it the Hub adds a new
   * account.  Editing an existing OAuth account must pass it, or "finish login"
   * would try to create a duplicate and come back as `account_duplicate`.
   */
  fun exchangeOAuth(
    sessionId: String,
    pasted: String,
    name: String?,
    label: String?,
    accountId: String? = null
  ) = changeAccount(editorTarget = accountId.orEmpty(), credentialAction = true) {
    // A code may be consumed even on a timeout. Never re-submit it.
    clearAccountDraft()
    repository.exchangeOAuth(
      OAuthExchangeRequestDto(
        sessionId = sessionId, redirectUrl = pasted.trim(), name = name?.trim()?.ifEmpty { null },
        label = label?.trim()?.ifEmpty { null }, accountId = accountId?.trim()?.ifEmpty { null },
        quotaProbeEnabled = if (accountId == null) false else null
      )
    )
  }

  fun clearAccountCredential(accountId: String) = changeAccount(editorTarget = accountId, credentialAction = true) {
    repository.clearAccountCredential(accountId)
  }

  // ─── Display rates ──────────────────────────────────────────────────────────

  /**
   * Per-device history, keyed by device id.  `/api/history?deviceId=` is a separate
   * document from the fleet aggregate, so the device detail needs its own cache
   * instead of re-querying on every recomposition.
   */
  fun refreshDeviceHistory(deviceId: String): Job {
    deviceHistoryJobs[deviceId]?.takeIf { it.isActive }?.let { return it }
    _state.value = _state.value.copy(
      deviceHistoryLoadingIds = _state.value.deviceHistoryLoadingIds + deviceId
    )
    return launchRequest { generation ->
      val result = repository.history(deviceId)
      kotlinx.coroutines.currentCoroutineContext().ensureActive()
      if (!isCurrent(generation)) return@launchRequest
      val s = _state.value
      _state.value = when (result) {
        is HubResult.Success -> s.copy(
          deviceHistories = s.deviceHistories + (deviceId to result.value),
          deviceHistoryErrors = s.deviceHistoryErrors - deviceId,
          deviceHistoryLoadingIds = s.deviceHistoryLoadingIds - deviceId
        )
        is HubResult.Failure -> s.copy(
          deviceHistoryErrors = s.deviceHistoryErrors + (deviceId to result.error.message),
          deviceHistoryLoadingIds = s.deviceHistoryLoadingIds - deviceId
        )
      }
    }.also { job ->
      deviceHistoryJobs[deviceId] = job
      job.invokeOnCompletion {
        deviceHistoryJobs.remove(deviceId, job)
        val s = _state.value
        if (deviceId in s.deviceHistoryLoadingIds) {
          _state.value = s.copy(deviceHistoryLoadingIds = s.deviceHistoryLoadingIds - deviceId)
        }
      }
    }
  }

  fun renameDevice(deviceId: String, hostname: String) = launchRequest { generation ->
    when (val result = repository.renameDevice(deviceId, hostname)) {
      is HubResult.Success -> if (isCurrent(generation)) {
        statsFrameVersion++
        pendingDetailRefresh.remove(deviceId)
        detailJobs.remove(deviceId)?.cancel()
        _state.value = _state.value.copy(
          devices = result.value.devices,
          deviceDetails = _state.value.deviceDetails - deviceId,
          error = null
        )
        if (result.value.devices.any { it.deviceId == deviceId }) refreshDeviceDetail(deviceId)
        refreshStats()
      }
      is HubResult.Failure -> if (isCurrent(generation)) _state.value = _state.value.copy(
        error = result.error.message
      )
    }
  }

  fun deleteDevice(deviceId: String) = launchRequest { generation ->
    when (val result = repository.deleteDevice(deviceId)) {
      is HubResult.Success -> if (isCurrent(generation)) {
        statsFrameVersion++
        invalidateDevice(deviceId)
        _state.value = _state.value.copy(devices = result.value.devices, error = null)
        if (_state.value.deviceFilter == deviceId) setDeviceFilter(null)
        refreshStats()
      }
      is HubResult.Failure -> if (isCurrent(generation)) _state.value = _state.value.copy(
        error = result.error.message
      )
    }
  }

  fun refreshRates() = launchRequest { generation ->
    when (val result = repository.rates()) {
      is HubResult.Success -> if (isCurrent(generation)) {
        _state.value = _state.value.copy(
          rates = result.value.rates,
          ratesDate = result.value.date
        )
        scheduleWidgetPublish()
      }
      is HubResult.Failure -> Unit
    }
  }

}

internal fun UsageRangeDto.toPeriodDto(): PeriodDto = PeriodDto(
  totalTokens = totalTokens,
  costUsd = costUsd,
  clients = clients,
  clientCosts = clientCosts,
  models = models,
  modelCosts = modelCosts,
  clientModels = clientModels,
  clientModelCosts = clientModelCosts,
  projects = projects,
  sessions = sessions,
  // Provenance has to survive the fold so a range answer keeps the same
  // measurement metadata a snapshot period reports. No surface prefixes the
  // value with a marker anymore, but consumers still distinguish the two.
  clientEstimated = clientEstimated,
  clientCredits = clientCredits,
  clientModelCredits = clientModelCredits,
  clientMeasurements = clientMeasurements,
  estimated = estimated
)

fun formatRangeLabel(startDate: String, endDate: String, startHour: Int, endHour: Int): String {
  fun pad(n: Int) = n.toString().padStart(2, '0')
  val start = "$startDate ${pad(startHour)}:00"
  val end = "$endDate ${pad(endHour)}:00"
  return "$start → $end"
}

/** Ephemeral form values only. No StateHandle, disk or saved-instance serialization. */
internal class AccountDraft {
  var provider: String? = null
  var name: String? = null
  var label: String? = null
  var values = emptyMap<String, String>()
  var paste = ""
  var preferences: AccountPreferences? = null
  var enabled: Boolean? = null

  fun reset() {
    preferences = null
    enabled = null
    provider = null
    name = null
    label = null
    clear()
  }

  fun clear() {
    values = emptyMap()
    paste = ""
  }
}
