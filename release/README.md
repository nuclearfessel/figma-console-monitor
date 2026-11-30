# Release artifacts

**Builds happen on GitHub Actions only** (`.github/workflows/release.yml`). Do not pack platforms on a laptop as part of **Go!**.

| Platform | Where it ships |
|---|---|
| **Windows** | GitHub Release — portable `FigmaConsoleMonitor-Portable-*.exe` |
| **Linux** | GitHub Release — portable AppImage |
| **Android** | GitHub Release — sideload APK |
| **macOS** | App Store Connect / **TestFlight** when signing is ready; portable zip also on the Release |
| **iOS** | App Store Connect / **TestFlight** when `ios/` exists |

After CI publishes a Release, **Go!** runs `scripts/update-local-clients.ps1`, which downloads the new **Windows** + **Android** assets into:

```
release/windows/   ← one portable .exe (from GitHub)
release/android/   ← FigmaConsoleMonitor-debug.apk (from GitHub)
```

…then relaunches Windows and `adb install -r` on a connected phone.

`release/mac/` and `release/ios/` are not filled by local packs anymore — use TestFlight (and the Release status text files) for those.
