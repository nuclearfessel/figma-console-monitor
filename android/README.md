# Android companion

Health client for the desktop monitor **LAN relay** (not a direct MCP bind).

Built APKs are copied to the monorepo **`release/android/`** folder (same tree as Windows / Mac / iOS builds).

```powershell
# from repo root
npm run pack:android
adb install -r .\release\android\FigmaConsoleMonitor-debug.apk
```

Expected `monitorApiVersion`: **4** (`MonitorContract.EXPECTED_API_VERSION` / `shared/monitor-api-version.json`).

**Tablet landscape:** when available width is ≥960dp the app switches to the desktop multi-pane board (System Status left; File / Selection / Edits / Messages right). Narrower widths keep the phone tabs. Same breakpoint as the desktop app and iPad companion.

See the [root README](../README.md) for pairing and `update-mcp`.
