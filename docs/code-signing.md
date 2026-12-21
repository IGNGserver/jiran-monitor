# Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

## Signed artifacts

The current release workflow Authenticode-signs Jiran's Windows builds for both x64 and ARM64: the application executable (`Jiran.exe`), the NSIS installer (`Jiran-Setup-<version>-x64.exe` / `Jiran-Setup-<version>-arm64.exe`), and the portable build (`Jiran-<version>-x64.exe` / `Jiran-<version>-arm64.exe`). The expected publisher is **SignPath Foundation**.

## Verify a download

In Windows Explorer, right-click the `.exe`, select **Properties**, then open **Digital Signatures**. The signer should be SignPath Foundation and Windows should report that the signature is valid.

You can also inspect the downloads for your architecture in PowerShell:

```powershell
Get-AuthenticodeSignature ".\Jiran-Setup-<version>-x64.exe", ".\Jiran-<version>-x64.exe" | Format-List Path, Status, SignerCertificate, TimeStamperCertificate
```

For ARM64:

```powershell
Get-AuthenticodeSignature ".\Jiran-Setup-<version>-arm64.exe", ".\Jiran-<version>-arm64.exe" | Format-List Path, Status, SignerCertificate, TimeStamperCertificate
```

A genuine Jiran release should show `Valid` status, SignPath Foundation as the signer, and timestamp information.

After installation, the same check can be run against `Jiran.exe` in the application's installation directory.

## Signing controls

- Signing requests originate from the repository's [release workflow](../.github/workflows/release.yml), which builds on GitHub-hosted runners: x64 on `windows-latest` and ARM64 on `windows-11-arm`.
- Every production signing request requires manual approval in SignPath.
- The version-controlled [application](../.github/signpath/application-artifact-configuration.xml) and [release artifact](../.github/signpath/artifact-configuration.xml) configurations restrict signed files by exact path, product name, and product version. The application configuration takes `version` and signs `application/Jiran.exe`; the release artifact configuration takes required `version` and `arch` (`x64` or `arm64`) parameters and signs `installer/Jiran-Setup-${version}-${arch}.exe` and `portable/Jiran-${version}-${arch}.exe`.
- The application executable is signed before packaging; the resulting installer and portable wrapper are signed afterward, separately for each architecture.
- Before publishing, the release workflow verifies all three signatures for each architecture, their signer, and their timestamps.

## Team roles

- Committers and reviewers: [@IGNGserver](https://github.com/IGNGserver)
- Approvers: [@IGNGserver](https://github.com/IGNGserver)

## Privacy

- Privacy policy: [Jiran privacy policy](privacy.md)

