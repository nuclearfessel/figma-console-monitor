---
title: Monitor agent commands
parent: Reference
nav_order: 1
---

# Monitor multi-vendor agent command line

## Shape

- **Monitor:** command input, runtime picker (`activeRuntime`), Running/Done/Error, short **Last result**. No full transcript.
- **IDE chat:** relay into the same durable thread via MCP → Monitor bridge (`127.0.0.1:9333`).
- **MCP bus:** mirror + in-flight + ack only.

## Runtimes (strong fit)

| Id | Engine |
|----|--------|
| `cursor` | Cursor Agent SDK (`CURSOR_API_KEY`) |
| `claude` | Claude Code Agent SDK / CLI |
| `codex` | `codex exec` / `codex exec resume` |
| `aider` | Aider CLI |
| `continue` | Continue CLI (`cn` / `continue`) |
| `amazon-q` | Amazon Q CLI (`q`) |
| `gemini` | Gemini CLI |
| `opencode` | OpenCode CLI |
| `acp` | Settings `acpCommand` argv |

Unavailable runtimes show as disabled with a reason.

## Flow

1. Pick runtime in the Monitor.
2. **Send** → enqueue mirror → agent bridge `send` (resume session) → ack → Done + preview.
3. From IDE: mirror → `figma_monitor_agent_send` → reply with preview → ack.

## Setup

```bash
npm run apply-monitor-api
npm run apply-monitor-command-tools
```

Restart desktop Monitor so `:9333` listens. Reload Cursor so MCP picks up agent tools.

## Adding an adapter

Add `lib/agent-adapters/<name>.js` implementing `id`, `label`, `isAvailable()`, `send()`, then register it in [`lib/agent-adapters/registry.js`](../lib/agent-adapters/registry.js).
