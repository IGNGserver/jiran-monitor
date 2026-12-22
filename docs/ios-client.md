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

Overview, Analysis, Quota and Devices stay at the top of the iPadOS 18+ sidebar.
Usage details groups Sessions and Projects. Hub management groups
Accounts, Subscriptions and Pricing. On this device contains Widgets and
Settings. Each destination keeps its own navigation stack. Shortcuts to
these pages select their existing tabs. The quota widget selects Quota
directly. The badge on Quota counts accounts in the Sync issues filter, including
stale or failed reports. A low balance alone does not trigger a badge.
On iPhone and iPadOS 17 the four primary tabs are followed by Manage, which
contains the same secondary groups. Shortcuts select primary tabs directly
and push secondary pages with a Back button.

Resize the window to read the summary and trend side by side or in a single
column. Accessibility text sizes use one column. If the full token count
doesn’t fit, Overview uses the system compact number format and keeps the
full value in its accessibility label. Use Settings to choose the system,
light or dark appearance and an accent. The default Jiran accent uses a contrast-adjusted blue. Existing explicit choices, including System, still apply to navigation
and actions. Data colors remain stable across changes to the accent.

The app uses native Liquid Glass navigation and controls on iOS and iPadOS 26
and later when built with the corresponding SDK. Earlier systems use their
native controls. Data stays on opaque grouped backgrounds. Build with Xcode 27
for the Analysis tab picker on iOS 27. Large text uses a menu instead.
On wide iPad windows with iPadOS 26 or later, the system toolbar hosts the
Overview presets and calendar, Analysis tabs, Devices period, and Quota
and Accounts filters. Chart controls stay within their cards. Earlier
systems, narrow windows, large text and custom date ranges use the period
menu on Overview. Leading and trailing toolbar items that contain a segmented
picker hide the shared toolbar background. The picker supplies its own glass,
including the track and selection. Adjacent buttons keep their system backgrounds.
On iOS and iPadOS 26 and later, an inline SwiftUI picker uses a local
`UIToolbar` and `UIHostingConfiguration` to get the same selection treatment
as the top bar. Its single item hides the shared background. This applies to
Token and cost in Overview, Devices, Projects, Trend and Activity, as well as
inline scope and settings controls. Large text still uses the menu.
Only the Analysis page switcher uses the tabs role. Token and cost charts use the macOS blue and amber palette.
Quota values use higher-contrast text than the corresponding meter.
The system controls touch, pointer tracking and the transition on release. Cards use system grouped colors and SwiftUI concentric
corners where available. System Reduce Motion takes precedence over app
motion preferences.

On iOS and iPadOS 27, Xcode 27 builds include a Refresh button in the
Overview toolbar. Press Command-R on a connected keyboard or pull down
to refresh. With all devices selected, tap Recent trend to open the full
history for the selected metric. The preview shows up to seven daily
entries and the history chart shows up to 90. Both use the Hub's reporting
dates independently of the summary period. Tap a day or drag horizontally
to inspect another day. Its date and value stay visible below the chart
when you lift your finger. VoiceOver users can adjust the reading
to move between reporting dates. Cost bars and selected values
use the same exchange rate and fall back to USD when no rate is available.

Projects, Sessions and Analysis keep their period, device and page filters
in one row. As the available width decreases, menus first show their full
titles without icons and then use symbols. Open a menu to read its choices.
VoiceOver announces the filter and its current value. Long rows can scroll
horizontally at the largest text sizes.
On iPhone with iOS 26 or later, tap the search button in the navigation
bar to expand a search field. On iPad, search uses the standard toolbar
placement and adapts as the window changes size.

In Quota, search by account name, label, email, plan or tool and choose All, Low or Sync issues. When
multiple tools report quotas, the toolbar filter stays available as you
scroll. Selecting a tool updates the accounts and counts together and
returns to the first match. Each tool occupies the full reading width. Wide windows
show each account with session and weekly meters side by side, followed
by refresh details. Multiple model pools keep separate pairs. The periods
keep their positions when percentages change. The overview still shows the
most used meter for each featured account. The app and its widgets show
the remaining percentage. Green means at least 50% remains, orange means
20% to less than 50%, and red means less than 20%. Low selects the red
range. Sync issues selects failed or stale reports. The summary counts
stale reports separately. Needs attention counts each remaining account
with low quota or a sync issue once. Narrow windows and accessibility
text sizes stack details without requiring sideways scrolling.
An empty Sync issues, Review, Low or Disabled filter explains which status has no
accounts. Select View All to restore the list. When a search or tool
filter is active, Clear Filters also resets the query and tool selection.

In landscape on 11-inch and 13-inch iPads, Analysis, Devices and Projects put
the comparison chart beside the list when the available width allows.
In Devices and Projects, the metric picker sits beside the chart title
on wide cards and below it on narrow cards or at larger text sizes.
Search preserves the original usage percentages. Model rankings can be
filtered by tool. Trend has a separate device selector and uses the Hub's
reporting dates. In Devices, filter by status or search by name, ID or
operating system. When the selected period includes prices, choose Tokens
or Cost to rank the chart and the list together. Device costs use the
display currency. Devices without a reported price stay at the end of
the cost list with a dash and have no bar. A reported zero remains a
reading. The device list shows today's report time beside the operating
system when space permits. Older reports include the date. VoiceOver
and device details give the full date and time.

The app and widgets use [Swift Charts](https://developer.apple.com/documentation/charts)
for bars. Tap a bar in a ranked comparison to inspect its value above
the chart. Tap the same row again to return to the leading value. A
selection follows its category across a reorder. Short bars below one
percent of the axis span carry a value label so that a small reading can
be distinguished from zero. The activity heat map
uses RectangleMark with the Hub calendar.
The first page shows the latest 90 calendar days. Square cells use the
desktop calendar’s 14:3 tile-to-gap ratio. On wide iPads the selector and
date details sit beside the calendar. Smaller windows stack them. Use the date arrows to
page back over the last 52 weeks and the current week. Switch between
Tokens and Cost to compare intensity within the visible period. Tap a day
to inspect its date, usage and cost. Missing reports are distinct from zero.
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
Signing out requires confirmation. Search Accounts by name, label, email,
plan or tool. With multiple accounts, All, Review and Disabled show counts
for the current search. Disabled accounts are excluded from Review.
Progress and request failures appear on the account being updated.
If the Hub provides no quota reading, the card can show a retry time,
the last successful sync or a missing-data message. A depleted quota
shows zero remaining.

Account edits remain in memory while the sheet is open, including during
rotation. Canceling or swiping down discards unsaved credentials and the
OAuth callback. Changing the provider clears its sign-in fields and keeps
the name and label. A new account needs credentials or a completed OAuth
flow. Ordinary edits send only the changed fields. If another device disables
an account, renaming it here leaves it disabled. You can clear a label by
deleting its text. Blank credential fields retain their saved values.

Search Subscriptions by the bound profile, email,
plan, tool or currency. Editing the ledger always opens all records, even
when search narrows the displayed subscriptions.

Subscription cards distinguish monthly cost from cumulative prepaid
top-ups. A plan uses the Hub calendar day and the original start date to
project the next renewal. A future manual override takes precedence until
it passes. A plan with automatic renewal off shows its end date. A prepaid
account shows its most recent top-up. Pick dates from the system calendar
and enter amounts in the displayed currency with up to two decimal places.
The Hub still receives integer hundredths.

On a wide iPad, Pricing uses a SwiftUI table. Tap a column heading to sort
by model or numeric price. Open the row menu to edit or refresh a model.
Narrow windows and accessibility sizes show cards with the same actions.
The Sort menu shares the table order and can restore the original order
from the Hub. Search and sorting persist when the layout changes.
Exceptionally long prices can use an approximation marked with ≈ in the
summary. The editor retains the full decimal value.

After the first snapshot is saved, touch and hold the Home Screen and
choose Edit → Add Widget. Search for Jiran and choose a size. When Widgets
shows preview only, check the App Group in both signing profiles first.

Open Widgets from the sidebar, Settings or Manage to preview Today, Quota,
Trend, Overview and Models. The preview starts with Overview on iPad and
Today on iPhone. It uses the same SwiftUI content as
the extension. WidgetKit controls Home Screen sizing and rendering. Hide
cost omits amounts from the shared snapshot, masks them in the preview
and removes the amount from the VoiceOver value. A narrow widget can show
a large amount in compact notation with an ≈ sign. VoiceOver retains the
full formatted amount while costs are visible.
If several accounts have the same public widget title, Overview, Quota and
the widget show matching numbers. The app assigns numbers across the full
set of matching accounts before filtering or limiting the results. With
stable account identifiers, a change in usage leaves the numbers in place.
Adding, renaming or removing an account can change them. Only the public
label and number identify the account in the snapshot. Account IDs,
login names and email addresses remain in the app. A stale report keeps
the last reading with a warning. In a narrow widget, VoiceOver reads the
full status and percentage even when the visual label is abbreviated.
The Quota widget fits up to two accounts in the small size, three in
medium and four in large. It shows fewer accounts as text grows. The
large size includes the reporting period and next reset when available.
When the app cannot access the configured App Group, the local preview
remains available and the page explains the signing requirement. A saved
snapshot confirms a local write. The widget reads it on its own schedule.
Changing currency or privacy settings preserves the age of the original
usage report. Data expires at the earlier of two requested refresh intervals
or the next midnight in the fleet time zone.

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

On a fresh simulator, run the Jiran scheme on both iPhone and iPad. The
in-memory Hub seeds sample accounts with disposable credentials and blocks
provider calls. Two accounts share a plan, with usage ranked in reverse
account order. The Hub round-trip test checks the numbers in their widget
readings, saves a name and a label separately on another account,
then checks that another client's changes and the configured credential survive.
Run the optional connected UI test with a separate instance of the disposable Hub.
Start `node scripts/ios-test-hub.cjs ios/JiranUITests/Loopback.json` before
building the UI test target. Stop it and remove that file afterwards. Only
the UI test bundle receives this fixture. The test signs in through the form,
opens a device, follows widget links and checks the round trip from a project
to a session detail and back. It verifies filter alignment and hit areas at
the default text size, confirms that canceled account edits are cleared
when the form reopens, checks that the widget cost label changes and
returns to its prior value when toggling privacy, and confirms sign-out.
On iPad it starts in landscape, checks the account numbers and the actions
for empty status filters, follows the Next key through the account
fields, and checks that whitespace alone cannot enable Save. It verifies
that device and account drafts survive rotation without unexpected alerts.
It also checks that tapping and dragging the daily chart update the selected
date without moving the chart. On iPadOS 18 and later it checks sidebar selection.
On wide iPads running iPadOS 26 or later it selects This month, drags back
to Today and dismisses the calendar without changing the active period.
It checks that switching between Tools, Models and Trend preserves the
position and width of the picker.
Use an isolated simulator because the app stores the session in its normal
Keychain.

On a 375-point-wide iPhone, check Projects with the default text size and
the largest accessibility size. The three menus should stay on one line.
Check each menu's accessibility label and selected value when only symbols
fit. Switch from Tokens to Cost, then filter by tool and open a project.
Verify that its sessions use the selected tool and that Back preserves it.

Check 11-inch and 13-inch iPads in landscape with the sidebar open. In light
and dark appearance, check both ends of the segmented controls in Overview,
Devices, Quota and Accounts. Each track should have one outline regardless
of which segment is selected. Verify chart label alignment, device details
and the two Settings columns. Check
that one account with two model pools keeps both pairs together when the
Hub reverses the order of its windows. Select a different bar and verify
that the heading and value match the corresponding list row. Tap the same
bar to clear the selection. In the daily chart, tap or drag between dates.
The reading should stay in place when the gesture ends.

Check the custom date sheet and a partially edited account while rotating
the iPad and resizing its window with the sidebar expanded and collapsed.
Verify the selection, unsaved fields and back path. Repeat in light and dark
appearance, with accessibility text sizes, Reduce Transparency, Increase
Contrast and Reduce Motion. Stop the test Hub during a refresh to check that
the retry action appears without clearing the previous data.
