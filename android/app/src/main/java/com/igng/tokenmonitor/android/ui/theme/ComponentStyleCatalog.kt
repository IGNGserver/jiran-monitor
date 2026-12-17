package com.igng.tokenmonitor.android.ui.theme

import com.igng.tokenmonitor.android.data.local.MATERIAL_STYLE_ID

/** The picker and the renderer always use the same set of installed implementations. */
internal data class ComponentStyle<T>(val id: String, val label: String, val components: T)

internal class ComponentStyleCatalog<T>(material: T, additions: List<ComponentStyle<T>>) {
  val default = ComponentStyle(MATERIAL_STYLE_ID, "Material 3 Expressive", material)
  val available = listOf(default) + additions

  init {
    require(available.all { it.id.isNotBlank() } && available.distinctBy { it.id }.size == available.size)
  }

  fun resolve(id: String?): ComponentStyle<T> = available.firstOrNull { it.id == id } ?: default
}
