package com.igng.tokenmonitor.android.ui.more

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.igng.tokenmonitor.android.R
import com.igng.tokenmonitor.android.data.model.HubAccountDto
import com.igng.tokenmonitor.android.ui.components.providerDisplayName

/** Field descriptions shared by account creation and inline credential replacement. */
internal object AccountCredentials {
  /** Providers whose credential is obtained by a Hub-side OAuth dance, not typed. */
  val oauthProviders = setOf("codex", "antigravity")

  private val fields: Map<String, List<Field>> = mapOf(
    "gemini" to listOf(Field("accessToken", R.string.probe_access), Field("refreshToken", R.string.probe_renew)),
    "warp" to listOf(Field("apiKey", "API Key")),
    "claude" to listOf(Field("accessToken", R.string.probe_access), Field("refreshToken", R.string.probe_renew)),
    "opencode" to listOf(Field("apiKey", "API Key"), Field("cookie", "Cookie")),
    "cursor" to listOf(Field("cookie", "Cookie")),
    "kimi" to listOf(Field("apiKey", "API Key"), Field("webAccessToken", R.string.probe_web_token)),
    "grok" to listOf(Field("accessToken", R.string.probe_access)),
    "copilot" to listOf(Field("accessToken", R.string.probe_access), Field("enterpriseHost", R.string.probe_host)),
    "commandcode" to listOf(Field("apiKey", "API Key"), Field("cookie", "Cookie")),
    "mimo" to listOf(Field("serviceToken", "serviceToken"), Field("userId", R.string.probe_user), Field("cookie", "Cookie")),
    "zai" to listOf(Field("apiKey", "API Key"), Field("region", R.string.probe_region)),
    "zaiteam" to listOf(Field("apiKey", "API Key"), Field("org", R.string.probe_org), Field("project", R.string.probe_project)),
    "kiro" to listOf(Field("accessToken", R.string.probe_access)),
    "qoder" to listOf(Field("cookie", "Cookie"), Field("site", R.string.probe_site)),
    "qodercn" to listOf(Field("cookie", "Cookie"), Field("site", R.string.probe_site)),
    "deepseek" to listOf(Field("apiKey", "API Key")),
    "openrouter" to listOf(Field("apiKey", "API Key")),
    "minimax" to listOf(Field("apiKey", "API Key")),
    "volcengine" to listOf(
      Field("accessKeyId", "AccessKeyId"),
      Field("secretAccessKey", "SecretAccessKey"),
      Field("apiKey", "API Key"),
      Field("region", R.string.probe_region)
    ),
    "ollama" to listOf(Field("cookie", "Cookie")),
    "thirdparty" to listOf(
      Field("adapter", R.string.probe_adapter),
      Field("baseUrl", "Base URL"),
      Field("apiKey", "API Key")
    )
  )

  /** Providers the picker offers; the union of the field table and the OAuth set. */
  val providers: List<String> = (fields.keys + oauthProviders).sorted()

  fun fieldsFor(provider: String): List<Field> = fields[provider].orEmpty()

  /** Providers with a free-form single field, used as the fallback for unknown ids. */
  fun fallbackFieldsFor(provider: String): List<Field> = listOf(Field("apiKey", "API Key"))

  data class Field(val key: String, val label: String, val resource: Int? = null) {
    constructor(key: String, resource: Int) : this(key, "", resource)
  }
}

@Composable
internal fun HubAccountDto.subtitle() = listOfNotNull(
  providerDisplayName(provider),
  if (managed) stringResource(R.string.directory_direct, stringResource(R.string.app_name)) else sourceName,
  preferences.group.takeIf { it.isNotBlank() },
  if (archived) stringResource(R.string.directory_archived_status) else status
).joinToString(" · ")

internal fun HubAccountDto.displayTitle() = listOf(displayName, label, name, accountEmail, provider)
  .firstOrNull { !it.isNullOrBlank() }.orEmpty()

@Composable
internal fun probeStatus(value: String?) = stringResource(when (value) {
  "degraded" -> R.string.directory_degraded
  "disabled" -> R.string.directory_disabled
  "expired" -> R.string.directory_expired
  "match", "expected" -> R.string.probe_expected
  "mismatch", "unexpected" -> R.string.probe_unexpected
  "accepted_alias" -> R.string.probe_accepted_alias
  "running" -> R.string.probe_running
  "failed" -> R.string.probe_failed
  else -> R.string.probe_unknown
})
