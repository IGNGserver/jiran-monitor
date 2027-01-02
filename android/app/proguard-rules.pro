# Keep generic signatures, annotations, and metadata needed by Retrofit and kotlinx.serialization.
-keepattributes Signature, InnerClasses, EnclosingMethod, RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations

# Retrofit interfaces and annotated service methods.
-keepclassmembers,allowshrinking,allowobfuscation interface * {
  @retrofit2.http.* <methods>;
}
-keep,allowobfuscation,allowshrinking interface com.igng.tokenmonitor.android.data.remote.HubApi
-dontwarn retrofit2.**
-dontwarn kotlin.Unit

# kotlinx.serialization generated serializers and DTO companions.
-keepclassmembers class kotlinx.serialization.json.** {
  *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
  kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.igng.tokenmonitor.android.data.model.**$$serializer { *; }
-keepclassmembers class com.igng.tokenmonitor.android.data.model.** {
  *** Companion;
}
-keepclasseswithmembers class com.igng.tokenmonitor.android.data.model.** {
  kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.igng.tokenmonitor.android.widget.**$$serializer { *; }
-keepclassmembers class com.igng.tokenmonitor.android.widget.** {
  *** Companion;
}
-keepclasseswithmembers class com.igng.tokenmonitor.android.widget.** {
  kotlinx.serialization.KSerializer serializer(...);
}

# OkHttp / Okio optional runtime references.
-dontwarn okio.**
-dontwarn okhttp3.internal.platform.**
-dontwarn org.codehaus.mojo.animal_sniffer.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.openjsse.**
-dontwarn org.bouncycastle.**

# App widget providers and action receiver instantiated by the Android framework.
-keep class com.igng.tokenmonitor.android.widget.*Provider { public <init>(); }
-keep class com.igng.tokenmonitor.android.widget.WidgetActionReceiver { public <init>(); }
-keep class com.igng.tokenmonitor.android.widget.WidgetConfigActivity { public <init>(); }
