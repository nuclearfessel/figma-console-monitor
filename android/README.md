# Android companion

Health client for the desktop monitor **LAN relay** (not a direct MCP bind).

Lives in this monorepo under `android/`. See the [root README](../README.md) for pairing and `update-mcp`.

## Install

```powershell
.\gradlew.bat assembleDebug
adb install -r .\release\FigmaConsoleMonitor-debug.apk
```

Expected `monitorApiVersion`: **1** (`MonitorContract.EXPECTED_API_VERSION`).
