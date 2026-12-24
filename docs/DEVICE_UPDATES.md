# Device updates

Desktop, Android and iOS read the repository-owned static index at
`https://raw.githubusercontent.com/IGNGserver/jiran-monitor/updates/updates.json`.
The index is published from complete GitHub Releases by the release workflow. A
release is installable only after its platform package and required metadata are
uploaded. During a progressive release, verified packages are already public
for manual download. The publisher skips every release carrying
`<!-- jiran-release:partial -->` before selecting or hashing candidates, even
on a manual feed refresh or an unrelated release event. The Hub compatibility
endpoint uses the same exclusion. Completed previews keep the prerelease flag.
The clients do not enumerate GitHub REST releases and do not use Hub
credentials for either checks or downloads.

Each device stores its own channel: `stable` accepts formal releases; `preview`
accepts formal releases and prereleases. Existing desktop `prerelease` settings
migrate to `preview`. A newer published formal release remains eligible on the
preview channel. Switching to stable while ahead waits for a strictly newer
stable release; it never installs an older package.

## Version compatibility

Project versions remain `MAJOR.MINOR.PATCH[-rev.N]`. Historical revisions sort
after the bare version because released APK versionCode and Debian package
versions already use that ordering. All application selection and installation
guards use that ordering. A desktop native-updater exception bridges SemVer's
opposite bare/revision order only for an already selected same-core revision
upgrade. Its feed is pinned to that tag, the returned version must equal the
selected version, and the exception is reset when the operation ends. Lower
versions never qualify. Existing revision builds can upgrade to a higher core
formal version.

## Request policy

Successful index bodies, ETags, the next background check, request attempts and
failure backoff are persisted locally. Automatic checks reuse a six-hour cache
with up to 30 minutes of jitter. Concurrent checks share work. Manual checks may
refresh a successful cache after 60 seconds, but cannot bypass a server cooldown.
Failures back off from one minute exponentially, capped at six hours; a longer
`Retry-After` or `X-RateLimit-Reset` always wins. A conditional 304 reuses and
revalidates the stored body. Invalid feeds and network failures do not replace
the last trusted body or pretend the application is up to date.

Desktop reads the channel selection once, then configures electron-updater with
the exact release's `releases/download/<tag>/latest*.yml`. SHA-512 metadata and
existing OS signing checks remain active. Windows requires its
architecture-matched setup installer: `latest.yml` lists both the x64 and ARM64
NSIS installers, and electron-updater selects the entry matching `process.arch`
(the top-level `path`/`sha512` stays the x64 installer for legacy consumers).
On Windows ARM64 that installer must be `Jiran-Setup-<version>-arm64.exe`; on
x64 the client accepts `Jiran-Setup-<version>-x64.exe` and the legacy bare
`Jiran-Setup-<version>.exe` still used by older releases. Linux requires its
matching package type, and macOS its matching architecture ZIP. The release-feed
x64 clients (1.5.1 through 1.13.0) only recognize the legacy bare x64 name, so
they do not see arch-suffixed releases in-app; install
`Jiran-Setup-<version>-x64.exe` manually once to migrate, after which in-app
updates resume.

Android recognizes `jiran-android-v<version>.apk` and the older
`Jiran-Android-<version>.apk` name. Clients that only recognize the older name
need a one-time manual upgrade from GitHub Releases. Install the current APK
over the existing app to resume in-app checks.

Android uses an independent HTTP client, checks package SHA-256 and download
length, then verifies package identity, selected version, signing certificate and
strictly increasing Android versionCode before handing off to the system
installer. Its channel and update cache work without a Hub connection.

## Compatibility and validation

The Hub `/api/updates` endpoint remains available for old clients, with bounded
exponential and server-directed retry cooldown. New clients never call it.
Application update does not deploy or replace the Hub/Docker installation.

Node regression tests cover persisted 304 cache reuse, request coalescing,
manual cooldown, server cooldown after restart, invalid metadata, platform
eligibility, channel switching and historical revision comparisons. Android
`RepositoryUpdateFeedTest` covers the same selection and request contract using
MockWebServer. Existing download integrity, package and platform tests remain in
place. Real installer/signing handoff requires the corresponding signed release
on a supported device; a unit test or successful compilation does not prove it.

## iOS IPA

The iOS client reads the same static feed and selects `jiran-ios-v<version>.ipa`
or the older `Jiran-iOS-<version>.ipa`.
It verifies the HTTPS download length and SHA-256 digest before saving the IPA in
the share sheet. iOS does not permit an arbitrary downloaded IPA to install
silently. The recipient must use an approved signing or sideloading process, and
the release workflow therefore publishes an unsigned archive until an Ad Hoc or
enterprise signing identity is configured.
