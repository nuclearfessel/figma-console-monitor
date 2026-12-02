---
title: First-run setup
nav_order: 3
description: Connect Figma Desktop Bridge, verify the Monitor, pair a phone, and wire MCP for agents.
---

# First-run setup

## 1. Figma Desktop Bridge

1. Open **Figma Desktop** (not only the browser).
2. Open the design-system or product file you care about.
3. Start / reconnect the **Desktop Bridge** plugin so Console MCP can talk to the file over WebSocket.

{: .note }
You can have several Bridge-connected files open. The Monitor follows the **active** file when Auto is on.

## 2. Launch the Monitor

- Portable: run the Windows `.exe` or Linux AppImage from [Install]({{ site.baseurl }}/install/).
- Source: `npm start` from the repo root.

Confirm the connection pills look healthy (helper / Bridge / file). If they stay disconnected, restart Bridge, then the Monitor.

## 3. Optional: phone

1. In the desktop Monitor, open **Settings** → turn on **phone sharing** (QR + access code).
2. Allow the one-time Windows firewall prompt if asked.
3. Install the Android APK (or iOS via TestFlight), scan the QR, same Wi‑Fi as the PC.

## 4. Console MCP (agents + deep tools)

On the PC that runs Cursor / your IDE:

```bash
npm run update-mcp
npm run apply-monitor-command-tools
```

- `update-mcp` refreshes local Figma Console MCP and re-applies `/monitor` patches (see `shared/monitor-api-version.json`).
- `apply-monitor-command-tools` installs mirror / ack / agent-bridge MCP tools.

Then **fully quit and reopen Cursor** so the MCP process reloads.

## 5. Agent bridge

With the **desktop Monitor running**, it listens on `127.0.0.1:9333` for the multi-vendor agent bridge. Pick a runtime in the Monitor command row (Cursor, Claude, Codex, …) before sending. See [Agents]({{ site.baseurl }}/agents/).

## Quick checklist

- [ ] Figma Desktop + Bridge connected to the right file  
- [ ] Monitor pills green / connected  
- [ ] Status pack matches the system you intend (or Auto from Figma)  
- [ ] Phone paired if you need it  
- [ ] MCP updated + Cursor reloaded if you use IDE agents  
