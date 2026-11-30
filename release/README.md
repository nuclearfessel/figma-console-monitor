# Where the apps land

Every built install goes in this folder, sorted by platform:

| Folder | What you’ll find | Usual build command |
|---|---|---|
| `windows/` | Portable Windows app | `npm run pack:windows` |
| `mac/` | Mac app / disk image | `npm run pack:mac` *(needs a Mac)* |
| `linux/` | Linux AppImage | `npm run pack:linux` |
| `android/` | Android install (APK) | `npm run pack:android` |
| `ios/` | iOS / TestFlight artifacts | Xcode / TestFlight, when the iOS app exists |

**Go!** always aims to build **all five**. On a machine that cannot produce one (for example macOS or iOS from Windows), that platform is reported as blocked and the rest still build.

`npm run update-mcp` rebuilds **windows** and **android** here after helper upgrades.

Built files are local — they are not committed to Git (except this note).
