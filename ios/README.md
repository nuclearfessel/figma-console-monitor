# iOS companion

LAN health client for the desktop monitor relay (same role as the Android app). Ships only via **TestFlight** — not sideloaded from GitHub Releases.

Bundle ID: `local.figma.consolemonitor`  
Expected `monitorApiVersion`: **3** (see `shared/monitor-api-version.json`)

## Apple Developer / App Store Connect (once)

Do this in a browser on any machine; CI needs the resulting secrets.

1. **Apple Developer Program** — same team that owns the existing `APP_STORE_CONNECT_*` API key.
2. **Identifiers** → create App ID `local.figma.consolemonitor` (Explicit). If App Store Connect rejects the `local.` prefix, register a team-owned reverse-DNS id and update `PRODUCT_BUNDLE_IDENTIFIER` in the Xcode project + `ExportOptions.plist` + this README to match.
3. **Certificates** → create **Apple Distribution** (iOS Distribution). Export as `.p12` with a password from Keychain Access (Mac) or your cert tool.
4. **Profiles** → create **App Store** provisioning profile for that App ID + Distribution cert. Download the `.mobileprovision`.
5. **App Store Connect** → **My Apps** → New App:
   - Platform: iOS
   - Bundle ID: `local.figma.consolemonitor`
   - Name / SKU: e.g. Figma Console Monitor / `fcm-ios`
6. **TestFlight** → Internal Testing → add your Apple ID as a tester (and any teammates).

### GitHub secrets

ASC upload (already on the repo):

- `APP_STORE_CONNECT_KEY_ID`
- `APP_STORE_CONNECT_ISSUER_ID`
- `APP_STORE_CONNECT_PRIVATE_KEY` (`.p8` contents)

Add signing secrets (PowerShell from the folder that holds the files):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes(".\distribution.p12")) | Set-Clipboard
# paste into:
gh secret set IOS_DISTRIBUTION_P12 -R nuclearfessel/figma-console-monitor

gh secret set IOS_DISTRIBUTION_P12_PASSWORD -R nuclearfessel/figma-console-monitor
# then paste the .p12 password when prompted

[Convert]::ToBase64String([IO.File]::ReadAllBytes(".\FigmaConsoleMonitor.mobileprovision")) | Set-Clipboard
gh secret set IOS_PROVISIONING_PROFILE -R nuclearfessel/figma-console-monitor

gh secret set IOS_TEAM_ID -R nuclearfessel/figma-console-monitor
# 10-character Team ID from developer.apple.com → Membership
```

| Secret | Value |
|---|---|
| `IOS_DISTRIBUTION_P12` | Base64 of the Distribution `.p12` |
| `IOS_DISTRIBUTION_P12_PASSWORD` | Password for that `.p12` |
| `IOS_PROVISIONING_PROFILE` | Base64 of the App Store `.mobileprovision` |
| `IOS_TEAM_ID` | Apple Team ID |

Until these four exist, the Release `ios` job builds nothing for TestFlight and writes that into `IOS-TESTFLIGHT-STATUS.txt`.

## CI

Pushing app changes to `main` (or **Go!**) runs `.github/workflows/release.yml` → `ios` job on `macos-latest`:

1. Apply shared version into the Xcode project
2. Import cert + profile
3. `xcodebuild archive` + export IPA
4. Upload to TestFlight with the ASC API key
5. Attach `IOS-TESTFLIGHT-STATUS.txt` to the GitHub Release

## Local (Mac only)

```bash
cd ios
open FigmaConsoleMonitor.xcodeproj
# or:
xcodebuild -scheme FigmaConsoleMonitor -destination 'platform=iOS Simulator,name=iPhone 16' build
```

Windows cannot compile this target; use TestFlight after CI for device installs.
