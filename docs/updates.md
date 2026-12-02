---
title: Updates & releases
nav_order: 7
description: How builds ship on GitHub and how to refresh local clients.
---

# Updates & releases

## Where builds come from

**All platforms build on GitHub Actions** (`.github/workflows/release.yml`) — not on a laptop as part of ship.

- Pushing app changes to `main` creates a **new versioned GitHub Release**.
- README / `docs/**` / `.cursor/**`-only pushes **do not** start a release (and the docs site has its own [Pages workflow]({{ site.baseurl }}/enabling-github-pages/)).
- Shared version across desktop + Android + iOS (`0.0.1`…`0.0.9`→`0.1.0`…→`1.0.0`…).
- Only the **three newest** Releases are kept.

| Platform | Ship target |
|---|---|
| Windows / Linux | Portable assets on the Release |
| Android | Sideload APK on the Release |
| macOS / iOS | App Store Connect / TestFlight when signing is configured; Mac may also attach a portable zip |

## Refresh this machine (Windows + Android)

After a Release finishes:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/update-local-clients.ps1
```

Or `npm run update-local` if wired that way. The script downloads the Release’s Windows portable `.exe` and Android APK into `release/windows/` and `release/android/`, relaunches the desktop app when needed, and `adb install -r` when a device is connected.

{: .note }
Missing adb/device does not invalidate the Windows refresh.

## Tooling updates (MCP)

```bash
npm run update-mcp
npm run apply-monitor-command-tools
```

Then fully restart Cursor. See [First-run setup]({{ site.baseurl }}/setup/).
