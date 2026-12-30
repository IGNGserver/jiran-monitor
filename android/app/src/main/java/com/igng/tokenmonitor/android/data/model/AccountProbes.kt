package com.igng.tokenmonitor.android.data.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.net.URI
import java.time.ZoneId

@Serializable
data class AccountCapabilities(
  val runFingerprint: Boolean = false,
  val modelCatalog: Boolean = false,
  val manualModel: Boolean = false,
  val editCredential: Boolean = false,
  val editSchedule: Boolean = false
)

@Serializable
data class AccountPreferences(
  val alias: String = "",
  val group: String = "",
  val note: String = "",
  val notifyMismatch: Boolean = true,
  val notifyStale: Boolean = false,
  val notifyLowQuota: Boolean = false,
  val quotaIntervalMinutes: Int = 0
) {
  fun valid() = alias.length <= 64 && group.length <= 64 && note.length <= 256 &&
    (quotaIntervalMinutes == 0 || quotaIntervalMinutes in 5..10080)

  // A sparse PATCH must still transmit explicit resets to default values.
  fun changes(previous: AccountPreferences, managed: Boolean) = buildJsonObject {
    if (alias != previous.alias) put("alias", alias.trim())
    if (group != previous.group) put("group", group.trim())
    if (note != previous.note) put("note", note.trim())
    if (notifyMismatch != previous.notifyMismatch) put("notifyMismatch", notifyMismatch)
    if (notifyStale != previous.notifyStale) put("notifyStale", notifyStale)
    if (notifyLowQuota != previous.notifyLowQuota) put("notifyLowQuota", notifyLowQuota)
    if (managed && quotaIntervalMinutes != previous.quotaIntervalMinutes) put("quotaIntervalMinutes", quotaIntervalMinutes)
  }
}

@Serializable
data class ReportedCheck(
  val requestedModel: String,
  val reportedModel: String? = null,
  val status: String = "unknown",
  val checkedAt: String? = null,
  val expiresAt: String? = null,
  val confidence: Double? = null,
  val samples: Int? = null
)

@Serializable
data class ReportedHistory(val modelChecks: List<ReportedCheck> = emptyList())

@Serializable
data class ModelCatalog(val models: List<String> = emptyList(), val stale: Boolean = false)

@Serializable
data class ProbeModel(
  val requestedModel: String,
  val expectedModel: String = requestedModel,
  val acceptedAliases: List<String> = emptyList()
)

@Serializable
data class ProbeSchedule(
  val enabled: Boolean = false,
  val mode: String = "interval",
  val intervalMinutes: Int = 1440,
  val timeOfDay: String? = null,
  val timeZone: String = "UTC"
)

@Serializable
data class ProbeConfig(
  val protocol: String,
  val models: List<ProbeModel>,
  val baseUrl: String = "",
  val allowPrivateNetwork: Boolean = false,
  val schedule: ProbeSchedule = ProbeSchedule()
)

@Serializable
data class AccountRun(
  val requestedModel: String,
  val state: String,
  val identityStatus: String = "unknown",
  val reportedModel: String = "",
  val startedAt: String? = null
) {
  val status get() = if (state == "completed") identityStatus else state
}

@Serializable
data class ProbeSummary(
  val lastStatus: String = "unknown",
  val lastRunAt: String? = null,
  val models: List<AccountRun> = emptyList()
)

@Serializable
data class AccountAlert(val alertId: String, val accountId: String, val kind: String, val state: String)

@Serializable
data class AccountAlertsDto(val alerts: List<AccountAlert> = emptyList()) {
  fun mismatches() = alerts.filter {
    it.kind == "fingerprint_mismatch" && it.state == "open" &&
      validAccountId(it.accountId) && validAccountId(it.alertId)
  }.distinctBy { it.alertId }
}

@Serializable
data class AccountRunsDto(val runs: List<AccountRun>)

@Serializable
data class ProbeRequest(val confirmed: Boolean, val models: List<String>)

private val routeId = Regex("[A-Za-z0-9_-]{1,128}")
fun validAccountId(value: String) = routeId.matches(value)

val HubAuthorizationDto?.canEditAccounts: Boolean
  get() = this != null && authenticated && capabilities.hubAccounts != false

val HubAuthorizationDto?.canOpenAccounts: Boolean
  get() = canEditAccounts || (this != null && authenticated && capabilities.accountDirectory)

val HubAuthorizationDto?.supportsAccountProbes: Boolean
  get() = this != null && authenticated && capabilities.hubAccounts != false && capabilities.accountProbes

/** Contains only probe settings. Credentials never enter the draft or saved state. */
data class ProbeDraft(
  val provider: String,
  val quota: Boolean,
  val fingerprint: Boolean,
  val accepted: String,
  val config: ProbeConfig,
  val nativeAgy: Boolean = false
) {
  constructor(account: HubAccountDto) : this(
    account.provider, account.quotaProbeEnabled, account.fingerprintProbeEnabled, account.disclaimerAcceptedVersion,
    account.fingerprintConfig ?: ProbeConfig(
      when {
        account.provider == "codex" -> "codex_cli"
        account.provider == "antigravity" && account.canDiscover -> "antigravity"
        else -> "openai_chat"
      }, emptyList(),
      schedule = ProbeSchedule(timeZone = ZoneId.systemDefault().id)
    ),
    nativeAgy = account.provider == "antigravity" && (account.canDiscover || account.fingerprintConfig?.protocol == "antigravity")
  )

  fun needsConsent(version: String?) =
    provider in subscriptions && (version.isNullOrBlank() || version != accepted)

  fun add(input: String, expected: String = "", aliases: String = ""): ProbeDraft? {
    val model = input.trim()
    val target = expected.trim().ifBlank { model }
    val alternate = aliases.split(Regex("[,，\\s]+")).filter { it.isNotBlank() }.distinct()
    if (config.models.size >= 10 || config.models.any { it.requestedModel == model } ||
      alternate.size > 32 || (alternate + model + target).any { !identifier.matches(it) || "://" in it }) return null
    return copy(config = config.copy(models = config.models + ProbeModel(model, target, alternate)))
  }

  // Stopping a paid job must never depend on invalid, hidden draft fields.
  // Reuse the last confirmed settings so stopping cannot enable other work.
  fun stopPatch(saved: ProbeDraft): AccountRequestDto? = when {
    saved.fingerprint && !fingerprint -> AccountRequestDto(
      fingerprintProbeEnabled = false,
      quotaProbeEnabled = false.takeIf { saved.quota && !quota },
      fingerprintConfig = saved.config.copy(schedule = saved.config.schedule.copy(enabled = false))
    )
    saved.fingerprint && fingerprint && saved.config.schedule.enabled && !config.schedule.enabled ->
      AccountRequestDto(fingerprintConfig = saved.config.copy(schedule = saved.config.schedule.copy(enabled = false)),
        quotaProbeEnabled = false.takeIf { saved.quota && !quota })
    else -> null
  }

  fun patch(version: String?): AccountRequestDto? {
    if ((quota || fingerprint) && needsConsent(version)) return null
    val normalized = normalizedConfig() ?: return null
    return AccountRequestDto(
      quotaProbeEnabled = quota, fingerprintProbeEnabled = fingerprint,
      disclaimerAcceptedVersion = version?.takeIf { it.isNotBlank() && accepted == it },
      fingerprintConfig = normalized
    )
  }

  fun validSettings() = normalizedConfig() != null

  private fun normalizedConfig(): ProbeConfig? {
    if (fingerprint && config.models.isEmpty()) return null
    val schedule = config.schedule
    val normalized = if (!schedule.enabled) ProbeSchedule()
    else if (schedule.mode == "daily_time") {
      if (!clock.matches(schedule.timeOfDay.orEmpty()) || runCatching { ZoneId.of(schedule.timeZone) }.isFailure) return null
      schedule.copy(intervalMinutes = 1440)
    } else {
      if (schedule.mode != "interval" || schedule.intervalMinutes !in 30..10080) return null
      schedule.copy(timeOfDay = null)
    }
    val endpoint = if (provider == "codex") {
      config.copy(protocol = "codex_cli", baseUrl = "", allowPrivateNetwork = false)
    } else if (provider == "antigravity" && nativeAgy) {
      config.copy(protocol = "antigravity", baseUrl = "", allowPrivateNetwork = false)
    } else {
      if (config.protocol !in protocols) return null
      if (config.baseUrl.isNotEmpty()) {
        val uri = runCatching { URI(config.baseUrl) }.getOrNull() ?: return null
        if (uri.scheme !in listOf("http", "https") || uri.host == null || uri.userInfo != null ||
          uri.query != null || uri.fragment != null) return null
      }
      config
    }
    return endpoint.copy(schedule = normalized)
  }

  companion object {
    private val subscriptions = setOf("codex", "antigravity", "claude", "cursor", "copilot", "gemini",
      "grok", "warp", "qoder", "opencode", "ollama")
    private val identifier = Regex("[A-Za-z0-9][A-Za-z0-9._:/+-]{0,159}")
    private val clock = Regex("(?:[01]\\d|2[0-3]):[0-5]\\d")
    val protocols = listOf("openai_chat", "openai_responses", "anthropic_messages")
    val intervals = listOf(360, 720, 1440, 10080)
  }
}

/** In-memory, per-account editor. Rotation, scrolling and opening credentials cannot lose it. */
data class ProbeEdit(
  val baseline: ProbeDraft,
  val draft: ProbeDraft = baseline,
  val name: String = "",
  val expected: String = "",
  val aliases: String = "",
  val invalid: Boolean = false
) {
  val unadded get() = name.isNotEmpty() || expected.isNotEmpty() || aliases.isNotEmpty()
  val dirty get() = draft != baseline || unadded
  val stopping get() = draft.stopPatch(baseline) != null
  val valid get() = stopping || (draft.validSettings() && (!draft.fingerprint || !unadded))
  fun request(version: String?): AccountRequestDto? =
    if (!valid) null else draft.stopPatch(baseline) ?: draft.patch(version)
}

/** A failed acknowledgement leaves both the in-app alert and the OS notification available. */
internal fun List<AccountAlert>.afterAcknowledgement(
  alertId: String, accepted: Boolean, dismiss: () -> Unit
): List<AccountAlert> {
  if (!accepted) return this
  dismiss()
  return filterNot { it.alertId == alertId }
}
