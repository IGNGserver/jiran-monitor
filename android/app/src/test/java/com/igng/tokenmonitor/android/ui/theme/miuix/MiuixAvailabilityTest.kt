package com.igng.tokenmonitor.android.ui.theme.miuix

import java.net.URL
import java.net.URLConnection
import java.net.URLStreamHandler
import java.util.Collections
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MiuixAvailabilityTest {
  interface Kit
  class Complete : Kit
  class Duplicate : Kit
  class Incomplete : Kit {
    init { throw NoClassDefFoundError("Missing kit dependency") }
  }

  // Provide only the service file in memory. ServiceLoader performs its normal discovery,
  // type check and construction without requiring Android classes or a second APK.
  private fun discover(vararg providers: String): Kit? {
    val descriptor = URL(null, "memory:miuix", object : URLStreamHandler() {
      override fun openConnection(url: URL) = object : URLConnection(url) {
        override fun connect() = Unit
        override fun getInputStream() = providers.joinToString("\n").byteInputStream()
      }
    })
    val loader = object : ClassLoader(Kit::class.java.classLoader) {
      override fun getResources(name: String) =
        if (providers.isNotEmpty() && name == "META-INF/services/${Kit::class.java.name}")
          Collections.enumeration(listOf(descriptor))
        else Collections.emptyEnumeration<URL>()
    }
    return loadMiuixKit(Kit::class.java, loader)
  }

  @Test fun absentOrUnusableKitStaysOutOfTheCatalog() {
    assertNull(loadMiuixKit(Kit::class.java, null))
    assertNull(discover())
    assertNull(discover("missing.Provider"))
    assertNull(discover(String::class.java.name))
    assertNull(discover(Incomplete::class.java.name))
    assertNull(discover(Complete::class.java.name, Duplicate::class.java.name))
  }

  @Test fun aSingleWorkingProviderIsAvailable() {
    assertTrue(discover(Complete::class.java.name) is Complete)
  }
}
