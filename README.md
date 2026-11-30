# Figma Console Monitor

Private tooling for monitoring local Figma Console MCP / Simple DS Check! status.

| Piece | Path | What it is |
|---|---|---|
| Desktop | repo root (Electron) | Windows (and soon Mac/Linux) panel + LAN relay on TCP **9323** |
| Android | `android/` | Phone companion over Wi‑Fi (QR / token pairing) |

## Prerequisites

1. Local Figma Console MCP running (Cursor `figma-console` MCP)
2. `/monitor` patch applied (`npm run apply-monitor-api`)
3. Figma Desktop Bridge open (`Local · ready`)

## Desktop (Electron)

```powershell
npm start
# portable Windows EXE
npm run pack:portable
```

Output: `release\FigmaConsoleMonitor-Portable-*.exe`

## Android

```powershell
cd android
.\gradlew.bat assembleDebug
adb install -r .\release\FigmaConsoleMonitor-debug.apk
```

`npm run update-mcp` also rebuilds the APK into `release\android\` from the desktop scripts.

## Wi‑Fi relay

1. Enable phone sharing in the desktop Settings (QR + access code)
2. Allow the firewall rule once:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\add-firewall-rule.ps1
```

3. On the phone (same Wi‑Fi), scan the QR or paste host / port / token

Shared contract: `monitorApiVersion` in `shared\monitor-api-version.json`. If the phone shows an API mismatch, run `npm run update-mcp` and reinstall the APK.

## Keeping clients in sync after MCP upgrades

```powershell
npm run update-mcp
```

That downloads the latest Console MCP, re-applies `/monitor`, rebuilds the Windows portable EXE, and assembles the Android debug APK.
