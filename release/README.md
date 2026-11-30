# Where the apps land

Built apps go here by platform. Desktop builds are **portable single-launch** apps (not installers).

| Folder | Contents after a successful pack |
|---|---|
| `windows/` | **One** file: `FigmaConsoleMonitor-Portable-*.exe` |
| `mac/` | Portable zipped `.app` (`npm run pack:mac` on a Mac / macOS runner) |
| `linux/` | Portable AppImage (`npm run pack:linux` on Linux) |
| `android/` | `FigmaConsoleMonitor-debug.apk` |
| `ios/` | TestFlight / device artifacts when the iOS app exists |

Pack scripts delete leftover build noise (unpacked dirs, `.7z`, duplicate exes, debug yml).

**Go!** builds all five platforms when possible, then runs `npm run update-local` to relaunch Windows and sideload Android.

`npm run update-mcp` rebuilds **windows** + **android** after helper upgrades.
