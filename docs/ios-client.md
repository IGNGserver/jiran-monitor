# Jiran for iPhone and iPad

The native SwiftUI client requires iOS or iPadOS 17 and a Jiran Hub. It displays
fleet usage, trends, sessions, projects and quotas. Management actions write to the connected Hub.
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

## Navigation and appearance

Overview, Analysis and Devices stay at the top of the iPadOS 18+ sidebar.
Usage details groups Quota, Sessions and Projects. Hub management groups
Accounts, Subscriptions and Pricing. On this device contains Widgets and
Settings. Each destination keeps its own navigation stack. Shortcuts to
these pages select their existing tabs. The quota widget selects Quota
directly. The badge on Quota counts accounts in the Review filter, including
stale or failed reports. A low balance alone does not trigger a badge.
On iPhone and iPadOS 17 the same groups appear in More alongside the three
primary tabs. Shortcuts there push a page with a Back button.

Resize the window to read the summary and trend side by side or in a single
column. Accessibility text sizes use one column. Use Settings to choose
the system, light or dark appearance and a system accent.

The app uses native Liquid Glass navigation and controls on iOS and iPadOS 26
and later when built with the corresponding SDK. Earlier systems use their
native controls. Data stays on opaque grouped backgrounds. Build with Xcode 27
for the Analysis tab picker on iOS 27. Large text uses a menu instead.

On iOS and iPadOS 27, Xcode 27 builds include a Refresh button in the
Overview toolbar. Press Command-R on a connected keyboard or pull down
to refresh. With all devices selected, tap Recent trend to open the full
history for the selected metric. The preview shows up to seven daily
entries and the history chart shows up to 90. Both use the Hub's reporting
dates independently of the summary period. Cost bars and selected values
use the same exchange rate and fall back to USD when no rate is available.

Projects, Sessions and Analysis keep their period, device and page filters
in one row. As the available width decreases, menus first show their full
titles without icons and then use symbols. Open a menu to read its choices.
VoiceOver announces the filter and its current value. Long rows can scroll
horizontally at the largest text sizes.

In landscape on 11-inch and 13-inch iPads, Analysis and Devices put
the comparison chart beside the list when the available width allows.
Search preserves the original usage percentages. Model rankings can be
filtered by tool. Trend has a separate device selector and uses the Hub's
reporting dates. In Devices, filter by status or search by name, ID or
operating system. Tap a device to inspect tool status and usage by period.

The app and widgets use [Swift Charts](https://developer.apple.com/documentation/charts)
for bars. The activity heat map uses RectangleMark with the Hub calendar.
Scroll horizontally through the last 52 weeks and the current week. Tap a
day to read its date and usage. Missing reports are distinct from zero.
At accessibility text sizes, ranking charts show labeled values.

Projects compares usage in a Swift Charts bar chart and a ranked list.
Choose Tokens or Cost to change both. Choosing a tool restricts the ranking
to that tool’s tokens. Project costs are available only for all tools.
Open a project to see its sessions with the same tool filter. Use Back
to return to the filtered project list. Choose Sessions in the sidebar to
open the independent session list.

In Sessions, search by project, tool, model or device and sort by last use,
tokens, cost or tool. Wide windows align the tool and device, project and time,
and tokens and cost in columns. The list stacks these values in narrow windows
and at large accessibility sizes. Tap a session for model and token details.
After loading another page, a new Hub revision makes a Refresh button available
instead of discarding the additional rows. Some Hubs omit the session archive
for calendar ranges.

Settings groups the Hub connection, account management, subscriptions
and pricing separately from appearance, interaction and update preferences.
Account edits remain in memory while the sheet is open. Cancel discards
unsaved changes. Changing the provider clears its sign-in fields and keeps
the name and label.
Open Widgets from the sidebar, Settings or More to change cost visibility and the
requested refresh interval. Signing out requires confirmation.

## Development and verification

Run `npm run prepare:ios` to generate version settings, branding and the icon
catalog. Run `npm run verify:ios` to check the project structure, then open
`ios/Jiran.xcodeproj` and use the shared Jiran scheme. The CI job runs XCTest
and first-launch UI tests on an iPhone simulator. For the integration test,
start `node scripts/ios-test-hub.cjs ios/JiranTests/Loopback.json` before
building the tests and stop it and remove the temporary JSON afterwards.
It binds only to loopback and uses an in-memory repository. The test target
receives the temporary configuration. The app and extension do not.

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
opens a device, follows widget links and checks the round trip from a project
to a session detail and back. It verifies filter alignment and hit areas at
the default text size, confirms that canceled account edits are cleared
when the form reopens, opens widget preferences and confirms sign-out.
On iPad it starts in landscape and checks both device and account drafts
across rotation. On iPadOS 18 and later it also checks sidebar selection.
Use an isolated simulator because the app stores the session in its normal
Keychain.

On a 375-point-wide iPhone, check Projects with the default text size and
the largest accessibility size. The three menus should stay on one line.
Check each menu's accessibility label and selected value when only symbols
fit. Switch from Tokens to Cost, then filter by tool and open a project.
Verify that its sessions use the selected tool and that Back preserves it.

Check 11-inch and 13-inch iPads in landscape with the sidebar open. Verify
chart label alignment, device details and the two Settings columns. Check
the custom date sheet and a partially edited account while rotating
the iPad and resizing its window with the sidebar expanded and collapsed.
Verify the selection, unsaved fields and back path. Repeat in light and dark
appearance, with accessibility text sizes, Reduce Transparency, Increase
Contrast and Reduce Motion. Stop the test Hub during a refresh to check that
the retry action appears without clearing the previous data.
