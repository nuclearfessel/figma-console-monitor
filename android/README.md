# Android companion

Health client for the desktop monitor **LAN relay** (not a direct MCP bind).

Built APKs are copied to the monorepo **`release/android/`** folder (same tree as Windows / Mac / Linux / iOS builds).

```powershell
# from repo root
npm run pack:android
adb install -r .\release\android\FigmaConsoleMonitor-debug.apk
```

Expected `monitorApiVersion`: **4** (`MonitorContract.EXPECTED_API_VERSION` / `shared/monitor-api-version.json`).

See the [root README](../README.md) for pairing and `update-mcp`.
