---
title: Install
nav_order: 2
description: Get the Monitor on Windows, Linux, Android, Mac, and iOS.
---

# Install

## Recommended: GitHub Release (portable / sideload)

Open the repo **[Releases](https://github.com/nuclearfessel/figma-console-monitor/releases)** tab and download the assets for your platform.

| Platform | What you get | How you run it |
|---|---|---|
| **Windows** | Portable `.exe` | Download → run (no Setup wizard, no Start Menu install) |
| **Linux** | Portable AppImage | Download → mark executable → run |
| **Android** | Sideload APK | `adb install -r` or allow unknown sources and install |
| **macOS** | TestFlight when signing is configured; portable `.zip` may also be on the Release | TestFlight or unzip and run the `.app` |
| **iOS** | TestFlight via App Store Connect | Install from TestFlight (see `ios/README.md` in the repo) |

{: .tip }
Windows and Linux ship as **portable single-launch** apps — not NSIS/MSI/deb installers.

Built apps also land under `release/` after a local refresh from the latest Release:

```
release/
  windows/   ← portable .exe
  mac/       ← portable zipped .app (when produced)
  linux/     ← portable AppImage
  android/   ← phone APK
  ios/       ← source / TestFlight notes only
```

Details: [release/README.md](https://github.com/nuclearfessel/figma-console-monitor/blob/main/release/README.md).

## Contributors: run from source

You need Node.js and a clone of the private repo.

```bash
npm install
npm start
```

That launches the Electron desktop Monitor against your local tree. Use this when changing the Monitor itself; day-to-day designers usually prefer the portable Release build.

## Phone pairing prerequisite

Phone apps need the **desktop Monitor running** with phone sharing enabled (QR + access code) on the **same Wi‑Fi**. Install the phone build first, then continue in [First-run setup]({{ site.baseurl }}/setup/).
