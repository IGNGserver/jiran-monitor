package com.igng.tokenmonitor.android.ui.theme

import com.igng.tokenmonitor.android.data.local.MATERIAL_STYLE_ID

/** Keep resolution independent of Compose, the device and preference writes. */
internal data class ComponentStyle<T>(
  val id: String,
  val label: String,
  val presentation: T,
  val description: String? = null
)

internal class ComponentStyleCatalog<T>(val default: ComponentStyle<T>, additions: List<ComponentStyle<T>>) {
  val available = listOf(default) + additions

  init {
    require(default.id == MATERIAL_STYLE_ID)
    require(available.all { it.id.isNotBlank() && it.label.isNotBlank() })
    require(available.distinctBy { it.id }.size == available.size)
  }

  fun resolve(id: String?): ComponentStyle<T> = available.firstOrNull { it.id == id } ?: default
}
