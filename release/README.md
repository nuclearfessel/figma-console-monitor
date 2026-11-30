# Where the apps land

Every built install goes in this folder, sorted by platform:

| Folder | What you’ll find | Usual build command |
|---|---|---|
| `windows/` | Portable Windows app | `npm run pack:windows` |
| `mac/` | Mac app / disk image | `npm run pack:mac` *(on a Mac)* |
| `linux/` | Linux AppImage | `npm run pack:linux` |
| `android/` | Android install (APK) | `npm run pack:android` |
| `ios/` | iOS / TestFlight artifacts | Xcode, when the iOS app exists |

`npm run update-mcp` rebuilds **windows** and **android** here after helper upgrades.

Built files are local — they are not committed to Git (except this note).
