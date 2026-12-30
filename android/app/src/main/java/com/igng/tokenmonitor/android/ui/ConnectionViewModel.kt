package com.igng.tokenmonitor.android.ui

import android.os.Build

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.igng.tokenmonitor.android.data.local.ConnectionConfig
import com.igng.tokenmonitor.android.data.model.HealthDto
import com.igng.tokenmonitor.android.data.repository.HubRepository
import com.igng.tokenmonitor.android.data.repository.HubResult
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class ConnectionUiState(
  val hubUrl: String = "",
  val secret: String = "",
  val allowInsecureHttp: Boolean = false,
  /** Non-blank means this device already holds a revocable Hub session. */
  val sessionToken: String = "",
  val loading: Boolean = true,
  val configured: Boolean = false,
  val testing: Boolean = false,
  val saving: Boolean = false,
  val message: String? = null,
  val health: HealthDto? = null,
  internal val revision: Long = 0L
) {
  internal fun edited(next: ConnectionUiState) =
    if (saving || loading || this == next) this
    else next.copy(revision = revision + 1, health = null, message = null)

  internal fun testResult(tested: Long, text: String, result: HealthDto? = null) =
    if (tested == revision) copy(message = text, health = result) else this

  val busy get() = loading || testing || saving
  val connectedWithSession: Boolean get() = sessionToken.isNotBlank()
}

@HiltViewModel
class ConnectionViewModel @Inject constructor(private val repository: HubRepository) : ViewModel() {
  private val _state = MutableStateFlow(ConnectionUiState())
  val state = _state.asStateFlow()

  init {
    viewModelScope.launch {
      try {
        val saved = withContext(Dispatchers.IO) { repository.connection() }
        _state.value = ConnectionUiState(
          configured = saved.hubUrl.isNotBlank() && (saved.secret.isNotBlank() || saved.sessionToken.isNotBlank()),
          hubUrl = saved.hubUrl,
          secret = saved.secret,
          allowInsecureHttp = saved.allowInsecureHttp,
          sessionToken = saved.sessionToken,
          loading = false
        )
      } catch (error: CancellationException) {
        throw error
      } catch (_: Exception) {
        _state.value = ConnectionUiState(loading = false, message = "无法读取本机连接设置，请重新保存连接信息。")
      }
    }
  }

  private fun edit(next: ConnectionUiState) {
    _state.value = _state.value.edited(next)
  }

  fun updateUrl(value: String) {
    // A device session belongs to the Hub that issued it. Changing the address
    // must not send that token to a different server.
    val nextToken = if (value.trim() == _state.value.hubUrl.trim()) _state.value.sessionToken else ""
    val clearSecret = _state.value.configured && value.trim() != _state.value.hubUrl.trim()
    edit(_state.value.copy(hubUrl = value, sessionToken = nextToken,
      secret = if (clearSecret) "" else _state.value.secret))
  }
  fun updateSecret(value: String) { edit(_state.value.copy(secret = value)) }
  fun updateAllowInsecureHttp(value: Boolean) { edit(_state.value.copy(allowInsecureHttp = value)) }

  fun testConnection() = viewModelScope.launch {
    if (_state.value.busy) return@launch
    val tested = _state.value.revision
    val config = ConnectionConfig(
      _state.value.hubUrl,
      _state.value.secret,
      _state.value.allowInsecureHttp,
      _state.value.sessionToken
    )
    _state.value = _state.value.copy(testing = true, message = null, health = null)
    try {
      val result = repository.testConnection(config)
      _state.value = when (result) {
        is HubResult.Success -> _state.value.testResult(tested, "连接成功，Hub v${result.value.version ?: "?"}", result.value)
        is HubResult.Failure -> _state.value.testResult(tested, result.error.message)
      }
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      _state.value = _state.value.testResult(tested, "测试连接失败，请重试。")
    } finally {
      _state.value = _state.value.copy(testing = false)
    }
  }

  fun save(onSaved: () -> Unit = {}) = viewModelScope.launch {
    if (_state.value.busy) return@launch
    _state.value = _state.value.copy(saving = true, message = null, health = null)
    val config = ConnectionConfig(
      _state.value.hubUrl,
      _state.value.secret,
      _state.value.allowInsecureHttp,
      _state.value.sessionToken
    )
    try {
      when (val result = repository.saveConnection(config, Build.MODEL.orEmpty())) {
        is HubResult.Success -> {
          val saved = withContext(Dispatchers.IO) { repository.connection() }
          _state.value = _state.value.copy(
            configured = true,
            secret = saved.secret,
            sessionToken = saved.sessionToken,
            message = if (saved.sessionToken.isNotBlank()) {
              "连接信息已加密保存；此设备使用独立会话。"
            } else {
              "连接信息已加密保存。"
            }
          )
        }
        is HubResult.Failure -> {
          _state.value = _state.value.copy(message = result.error.message)
          return@launch
        }
      }
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      _state.value = _state.value.copy(message = "保存连接信息失败，请重试。")
      return@launch
    } finally {
      _state.value = _state.value.copy(saving = false)
    }
    onSaved()
  }

  fun clear(onCleared: () -> Unit = {}) = viewModelScope.launch {
    if (_state.value.busy) return@launch
    _state.value = _state.value.copy(saving = true, message = null, health = null)
    try {
      when (val result = repository.clearConnection()) {
        is HubResult.Success -> _state.value = ConnectionUiState(loading = false, message = "已清除本机保存的连接信息。")
        is HubResult.Failure -> {
          _state.value = _state.value.copy(message = result.error.message)
          return@launch
        }
      }
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      _state.value = _state.value.copy(message = "清除连接信息失败，请重试。")
      return@launch
    } finally {
      _state.value = _state.value.copy(saving = false)
    }
    onCleared()
  }
}
