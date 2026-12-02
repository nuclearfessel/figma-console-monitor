---
name: monitor-agent-commands
description: Sync the desktop Figma Console Monitor command line with this agent chat via the multi-vendor agent bridge. Use when Console MCP is connected, the user may type in the Monitor CLI, or you need to mirror/send/ack Monitor commands.
---

# Monitor ↔ agent (canonical bridge)

The Monitor command line and this IDE chat both drive the **same durable agent runtime** selected in the Monitor (Cursor, Claude Code, Codex, Aider, Continue, Amazon Q, Gemini, OpenCode, or ACP).

Replies in this chat should come from the **bridge result** (relay), not a second independent brain.

## Every user turn

1. Enable `parity` toolset if command tools are missing.
2. Call `figma_monitor_command_mirror` with the user’s message text.
3. Call `figma_monitor_agent_send` with the same text (hits Monitor `127.0.0.1:9333`).
4. Reply in this chat using the returned `resultPreview` / JSON (say which `runtime` ran).
5. Call `figma_monitor_command_ack` when done.

## Monitor-originated work

If `figma_monitor_commands_pending` shows queued items (legacy/stuck), `take` → treat as request → prefer `figma_monitor_agent_send` for the work → `ack`.

## Rules

- Do not invent Monitor UI replies.
- If `figma_monitor_agent_send` fails (bridge down), say so and ask the user to start the desktop Monitor.
- Runtime selection lives in the Monitor; use `figma_monitor_agent_runtimes` only to inspect availability.
