package com.igng.tokenmonitor.android.ui.theme.miuix

import java.util.ServiceConfigurationError
import java.util.ServiceLoader

/** The APK needs one provider and its dependencies. A missing kit is a supported build. */
internal fun <T : Any> loadMiuixKit(type: Class<T>, loader: ClassLoader? = type.classLoader): T? = try {
  loader?.let { ServiceLoader.load(type, it).singleOrNull() }
} catch (_: ServiceConfigurationError) {
  null
} catch (_: LinkageError) {
  null
}
