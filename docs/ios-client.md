# Jiran for iPhone and iPad

The native SwiftUI client requires iOS or iPadOS 17 and a Jiran Hub. It displays
fleet usage, trends, sessions, projects and quotas. Management actions write to the connected Hub.
Usage collection stays on the computers running the desktop app or agent.

## Install and connect

1. Download `jiran-ios-v<version>.ipa` from the selected GitHub Release. Pull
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

## Navigation and appearance

Overview, Analysis, Devices and More each keep their own navigation stack.
On iPadOS 18 and later the system can present the tabs as a sidebar. Resize
the window to read the summary and trend side by side or in a single column.
Accessibility text sizes use one column. Open Settings from the gear or More
to choose the system, light or dark appearance. Selected tabs and sidebar items use
brand blue (`#0F6CBD` in light mode and `#479EF5` in dark mode). The navigation
bar uses adaptive foreground colors. Widgets can read snapshots with or without the
legacy accent field. The old preference no longer changes their colors.

Open Quota from Overview, or Sessions and Projects from Analysis. More keeps
the same shortcuts and places the capability-dependent section after the fixed
destinations. An unsuccessful check offers a retry without moving those destinations.

![More during discovery, without support and with support](design/ios-management.png)

These simulator captures use sample data. From left to right, the Hub check
is in progress, the Hub lacks fingerprint support, and a supported Hub has
three alerts. The seven permanent destinations keep their positions.

The app uses native Liquid Glass navigation and controls on iOS and iPadOS 26
and later when built with the corresponding SDK. Earlier systems use their
native controls. Data stays on opaque grouped backgrounds. Build with Xcode 27
for the Analysis tab picker on iOS 27. Large text uses a menu instead.

## Development and verification

Run `npm run prepare:ios` to generate version settings, branding and the icon
catalog. Run `npm run verify:ios` to check the project structure, then open
`ios/Jiran.xcodeproj` and use the shared Jiran scheme. The CI job runs XCTest
and first-launch UI tests on an iPhone simulator. For the integration test,
start `node scripts/ios-test-hub.cjs ios/JiranTests/Loopback.json` before
building the tests. To include the connected UI journey, start a second process
with `node scripts/ios-test-hub.cjs ios/JiranUITests/Loopback.json`. Each
fixture binds to loopback and uses its own in-memory repository. Only the
corresponding test target receives the temporary configuration. Stop the
processes and remove both temporary files after the run.

The CI archive check builds for generic iOS, verifies the app and extension
executables and the injected version, and checks ZIP integrity. Check a
re-signed installation on hardware before distributing to users. Verify
Keychain persistence through relaunch, widget sharing and deep links,
background refresh, local network permission and provider authorization.

### Simulator checks

On a fresh simulator, run the Jiran scheme on both iPhone and iPad. Run the
optional connected UI test with a separate instance of the disposable Hub.
Start `node scripts/ios-test-hub.cjs ios/JiranUITests/Loopback.json` before
building the UI test target. Stop it and remove that file afterwards. Only
the UI test bundle receives this fixture. The test signs in through the form,
opens a device, follows widget links and signs out. Use an isolated simulator
because the app stores the session in its normal Keychain.

Check the custom date sheet and a partially edited account while rotating
the iPad and resizing its window with the sidebar expanded and collapsed.
Verify the selection, unsaved fields and back path. Repeat in light and dark
appearance, with accessibility text sizes, Reduce Transparency, Increase
Contrast and Reduce Motion. Stop the test Hub during a refresh to check that
the retry action appears without clearing the previous data.
