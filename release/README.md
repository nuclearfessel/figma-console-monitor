# Release artifacts

**Builds happen on GitHub Actions only** (`.github/workflows/release.yml`). Do not pack platforms on a laptop as part of **Go!**.

## Shared versioning

Desktop, Android, and iOS share one version (`package.json` + Android `versionName` + iOS `MARKETING_VERSION`).

- Starts at **0.0.1**
- Patch goes **0.0.1 → … → 0.0.9**, then minor **0.1.0**
- Same through **0.9.9 → 1.0.0 → 1.0.1 → … → 1.9.9 → 2.0.0**, and so on
- Each ship creates a **new** GitHub Release (`v0.0.1`, `v0.0.2`, …); CI then bumps the repo for the next ship (`[skip ci]`)
- **All Releases are kept** on GitHub (never pruned). Each Release title is `version — headline`; the body uses Keep a Changelog sections (**Added / Changed / Deprecated / Removed / Fixed / Security**) with **bold lead + short prose** bullets (scannable, not a commit dump), plus a compact Downloads list
- The same notes are mirrored on the docs site **Changelog** page (`docs/changelog.html`, synced by `scripts/sync-changelog-page.mjs` after each Release)
- This laptop still holds **one** current Windows portable + **one** Android APK under `release/windows/` and `release/android/`

| Platform | Where it ships |
|---|---|
| **Windows** | GitHub Release — portable `FigmaConsoleMonitor-Portable-<version>.exe` |
| **Android** | GitHub Release — sideload `FigmaConsoleMonitor-<version>.apk` |
| **macOS** | App Store Connect / **TestFlight** when signing is ready; portable zip also on the Release |
| **iOS** | App Store Connect / **TestFlight** (see `ios/README.md` + `IOS-TESTFLIGHT-STATUS.txt`) |

After CI publishes a Release, **Go!** runs `scripts/update-local-clients.ps1`, which downloads the new **Windows** + **Android** assets into:

```
release/windows/   ← one portable .exe (from GitHub)
release/android/   ← FigmaConsoleMonitor-debug.apk (from GitHub)
```

…then relaunches Windows and `adb install -r` on a connected phone.

`release/mac/` and `release/ios/` are not filled by local packs anymore — use TestFlight (and the Release status text files) for those. Signing secrets for iOS are documented in [`ios/README.md`](../ios/README.md).
