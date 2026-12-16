# iOS client

Jiran iOS is a native SwiftUI read and administration client for the Docker
Compose Hub. It targets iOS 17 and iPadOS 17, uses the classic Fluent 2
presentation, and shares the Hub wire contract with Android.

The app stores only a revocable Hub session token in Keychain. It does not run
the collector or upload usage. REST summary data and a slim SSE stream keep the
foreground view current. Device, history, session, range, account,
subscription, and pricing documents are requested on demand. An app-group
snapshot contains display-only values for the five WidgetKit cards. It never
contains a Hub URL, session token, credential, or raw session identifier.

`npm run prepare:ios` generates the version xcconfig, AppIcon, and client icon
catalog from repository sources. `npm run verify:ios` checks the project shape
and prevents credentials from entering the iOS source tree. Xcode and a macOS
runner are required for the simulator build and IPA archive.

The release workflow publishes `Jiran-iOS-<version>.ipa`. The first artifact is
unsigned so it can be re-signed by the recipient's approved sideloading or
enterprise process. A registered-device Ad Hoc profile can be added when the
signing secrets and device set are available.
