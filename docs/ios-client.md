# Jiran for iPhone and iPad

The native SwiftUI client requires iOS or iPadOS 17 and a Jiran Hub. It uses
the Classic theme in light or dark mode. It displays fleet usage, trends,
sessions, projects and quotas. Management actions write to the connected Hub.
Usage collection stays on the computers running the desktop app or agent.

## Install and connect

1. Download `Jiran-iOS-<version>.ipa` from the selected GitHub Release. Pull
   request builds appear in the `jiran-ios-unsigned` Actions artifact for seven days.
2. Re-sign the app and its embedded WidgetKit extension with profiles authorized
   for the target device. The unsigned IPA cannot be installed directly. For
   widgets, both profiles need the same App Group. The group in both
   `JiranAppGroup` Info.plist entries must match the signed entitlement.
   If your team uses different identifiers, build with its `JIRAN_BUNDLE` and
   `JIRAN_GROUP` values and sign both targets in Xcode.
3. Enter the Hub HTTPS URL, including any proxy path prefix, and owner secret.
   HTTP requires explicit opt-in and is limited to local addresses. Use it only
   on a trusted network because it transmits credentials in clear text.
4. Sign in once before adding widgets. The app writes a display snapshot to
   the App Group and asks WidgetKit to refresh. iOS determines the actual
   background schedule. An expired snapshot or a new fleet day prompts a refresh.

Current Hubs exchange the owner secret for a revocable device token. Keychain
stores the Hub URL and token on this device. For old Hubs without device
sessions, the compatibility path keeps the owner secret in Keychain instead.
Signing out clears the connection and widget data and requests revocation
of the previous session. If the Hub was unreachable, revoke that session from
the Hub dashboard. Widgets never receive the Hub URL, credentials or session archive.

## Development and verification

Run `npm run prepare:ios` to generate version settings, branding and the icon
catalog. Run `npm run verify:ios` to check the project structure, then open
`ios/Jiran.xcodeproj` and use the shared Jiran scheme. The CI job runs XCTest
and a first-launch UI test on an iPhone simulator. For the integration test,
start `node scripts/ios-test-hub.cjs ios/JiranTests/Loopback.json` before
building the tests and stop it and remove the temporary JSON afterwards.
It binds only to loopback and uses an in-memory repository. The test target
receives the temporary configuration. The app and extension do not.

The CI archive check builds for generic iOS, verifies the app and extension
executables and the injected version, and checks ZIP integrity. Check a
re-signed installation on hardware before distributing to users. Verify
Keychain persistence through relaunch, widget sharing and deep links,
background refresh, local network permission and provider authorization.
