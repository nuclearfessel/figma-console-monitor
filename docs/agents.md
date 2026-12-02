---
title: Agents
nav_order: 6
description: Multi-vendor durable agent thread — Monitor CLI and IDE chat.
---

# Agents

The Monitor command line and your IDE agent chat can drive the **same durable conversation** for the selected runtime. MCP is used for **mirror + ack + bridge calls** — not as a second brain.

Full detail: [Monitor agent commands]({{ site.baseurl }}/monitor-agent-commands/).

## Shape

- **Monitor:** command input, runtime picker, Running / Done / Error, short **Last result**. No full transcript.
- **IDE chat:** relay into that thread via MCP → Monitor bridge (`127.0.0.1:9333`).
- **Desktop Monitor must be running** for Send / `figma_monitor_agent_send` to work.

## Strong-fit runtimes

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

Unavailable runtimes show **disabled with a reason**. Interactive-only or one-shot tools are intentionally excluded.

## From the Monitor

1. Pick a runtime in the command row.
2. Type a prompt → **Send**.
3. Watch **Running** → **Done** / **Error** and the **Last result** preview.
4. **Clear** resets queued/in-flight mirror state and the result line.

## From the IDE (Cursor)

After `npm run apply-monitor-command-tools` and a full Cursor restart:

1. `figma_monitor_command_mirror` with the user message  
2. `figma_monitor_agent_send` with the same text  
3. Reply using the returned `resultPreview`  
4. `figma_monitor_command_ack`

Project skill/rule: `.cursor/skills/monitor-agent-commands/` and `.cursor/rules/monitor-command-drain.mdc`.

## Auth tips

- **Cursor:** set a user-scoped `CURSOR_API_KEY` (Monitor Settings may also store a key for the desktop process).
- **Claude / Codex / CLIs:** install and authenticate each vendor’s CLI the usual way; the adapter only shells out when the binary is available.

## Troubleshooting

| Symptom | Likely fix |
|---|---|
| Send fails / bridge error | Start the desktop Monitor; confirm port `9333` |
| Runtime greyed out | Install/auth that CLI or API key; read the disabled reason |
| IDE tools missing | Re-run apply script; fully quit Cursor; enable parity toolset if needed |
| Command line stuck Running | Ack or Clear; don’t leave mirror in-flight without ack |

## Adding an adapter

Add `lib/agent-adapters/<name>.js` (`id`, `label`, `isAvailable()`, `send()`), register it in `lib/agent-adapters/registry.js`. See [Monitor agent commands]({{ site.baseurl }}/monitor-agent-commands/).
