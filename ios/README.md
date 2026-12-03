# iOS companion

LAN health client for the desktop monitor relay (same role as the Android app). Visual chrome matches Android/desktop (SDS Storybook-style tokens, title bar + status pills, section headers). Ships via **TestFlight** — same CI pattern as Shopped / TimeIt.

Bundle ID: `com.nuclearfessel.figmaconsolemonitor`  
Expected `monitorApiVersion`: **5** (see `shared/monitor-api-version.json`)

**iPad landscape:** at ≥960pt width the app uses `WideDashboardView` — the same multi-pane board as desktop (System Status left; File / Selection / Edits / Messages right). Narrower widths keep the phone tabs. Same breakpoint as Android tablets and the desktop app.

## Secrets (already on this repo)

Only the App Store Connect API key is required — Fastlane creates the Distribution cert, provisioning profile, and Developer Portal App ID when missing:

- `APP_STORE_CONNECT_KEY_ID`
- `APP_STORE_CONNECT_ISSUER_ID`
- `APP_STORE_CONNECT_PRIVATE_KEY` (`.p8` contents)

No hand-exported `.p12` / `.mobileprovision` / Team ID secrets.

**One-time ASC app record:** many API keys cannot `CREATE` apps. If CI says the ASC app is missing, add an iOS app once in [App Store Connect](https://appstoreconnect.apple.com/apps) — name `Figma Console Monitor`, bundle `com.nuclearfessel.figmaconsolemonitor`, SKU `figma-console-monitor`.

**App Icon:** `AppIcon-1024.png` must be opaque RGB (no alpha). Apple rejects transparent marketing icons (error 90717).

## CI

Pushing app changes to `main` (or **Go!**) runs `.github/workflows/release.yml` → `ios` job on `macos-latest`:

1. Apply shared version
2. `bundle exec fastlane testflight_release` (cert cache under `ios/fastlane/signing-cache`)
3. Upload to TestFlight
4. Attach `IOS-TESTFLIGHT-STATUS.txt` (+ IPA when produced) to the GitHub Release

Add yourself as an **Internal** TestFlight tester in App Store Connect the first time the app appears.

`Info.plist` sets `ITSAppUsesNonExemptEncryption` to `false` (HTTPS-only), so App Store Connect should not ask for export compliance on each build.

## Local (Mac only)

```bash
cd ios
bundle install
# with ASC env vars set:
BUILD_NAME=0.0.4 BUILD_NUMBER=100004 bundle exec fastlane testflight_release
```

Windows cannot compile this target; use TestFlight after CI for device installs.
