# Edith Offline Companion for Android
Native Android tool companion to desktop Ether-01 / Edith 1. This preview is not a chatbot or an on-device language model. Calculator supports bounded decimals with explicit operations (division rounded to Decimal128 precision). Text statistics are deterministic: whitespace words, Unicode code points, lines and case-insensitive tokens (Locale.ROOT lowercase); maximum 1,000 code points, no files or external actions. Text is only held by the visible screen until closed or changed. No account, internet permission or paid service.

Home screen: long-press launcher home, select Widgets, then Edith Offline Companion. Two shortcuts open calculator or text stats; widget contains no user input or model output.

Android API 26+ target; debug-signed test build, not store release. CI uses an Android 15 emulator and a disposable AppWidgetHost, not physical-device testing. Build with JDK 17, Android SDK 35 and Gradle 8.9: `gradle --no-daemon assembleDebug assembleDebugAndroidTest`; see verify-android.sh for the exact emulator gate.
