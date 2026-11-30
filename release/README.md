# Where the apps land

Every built app goes in this folder, sorted by platform.

**Desktop (Windows / Mac / Linux)** = downloadable **portable single-launch** apps — not installers. Download and run; no Setup wizard.

| Folder | What you’ll find | Usual build command |
|---|---|---|
| `windows/` | Portable `.exe` (double-click to launch) | `npm run pack:windows` |
| `mac/` | Portable zipped `.app` | `npm run pack:mac` *(needs a Mac)* |
| `linux/` | Portable AppImage | `npm run pack:linux` |
| `android/` | Android APK | `npm run pack:android` |
| `ios/` | iOS / TestFlight artifacts | Xcode / TestFlight, when the iOS app exists |

**Go!** always aims to build **all five**. On a machine that cannot produce one (for example macOS or iOS from Windows), that platform is reported as blocked and the rest still build.

`npm run update-mcp` rebuilds **windows** and **android** here after helper upgrades.

Built files are local — they are not committed to Git (except this note).
