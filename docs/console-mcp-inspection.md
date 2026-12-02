# Console MCP ↔ Monitor inspection bridge

Agents should treat **[Figma Console MCP](https://docs.figma-console-mcp.southleft.com/)** ([GitHub](https://github.com/southleft/figma-console-mcp), MIT) as the live Figma evidence chain and **Monitor** as the continuous detector. Brad Frost skills (`ds-inspection`, `ds-ai-rails`, …) stay episodic.

Upstream setup / tools / troubleshooting stay on Southleft’s site — [Setup Guide](https://docs.figma-console-mcp.southleft.com/setup), [Tools](https://docs.figma-console-mcp.southleft.com/tools), [Troubleshooting](https://docs.figma-console-mcp.southleft.com/troubleshooting). This page is the Monitor overlay (shared `ruleId`s, snapshots, apply scripts).

User-facing Monitor setup: [`guide.html`](guide.html#agents) · [commands](guide.html#commands) · [attribution & links](guide.html#reference).

## Shared gap vocabulary

Use the same `ruleId` strings Monitor emits (see `lib/inspection/rule-ids.js`):

| ruleId | Meaning |
|---|---|
| `untracked-component` | Figma published root with no contract |
| `untracked-variable` | Figma variable missing from token export |
| `variant-not-in-contract` | Variant axis value not contracted |
| `machine-readable-docs` | Contracts/tokens too thin for agents |
| `agent-access-gap` | Bridge / DS root not ready |
| `docs-page-gap` / `*-storybook-gap` | Docs or Storybook surface missing |

Console MCP `generate-with-design-system` / `design-code-parity` gap ledgers should emit these IDs so Monitor and skills speak one language.

## One-time: Monitor-aware Console MCP

From the **figma-console-monitor** repo (PC that runs Bridge + agent):

```bash
# Refresh southleft/figma-console-mcp, re-apply /monitor + figma_ds_inspection_snapshot
npm run update-mcp

# Or patch an existing checkout only:
npm run apply-monitor-api
npm run apply-inspection-mcp-tool
```

Then:

1. Fully quit and reopen the agent app.
2. Open **Desktop Bridge** in Figma Desktop on the target file.
3. Launch the Monitor; pills should read **Connected to Figma**.
4. In the agent, call `figma_get_status` and confirm `bridgeConnected: true`.

Set `FIGMA_CONSOLE_MCP_ROOT` if your MCP tree is not the script default. `update-mcp` needs `gh` auth to download releases from `southleft/figma-console-mcp`.

Upstream Console MCP install (NPX / cloud) without these patches still drives Figma; Monitor-specific `/monitor` helpers and `figma_ds_inspection_snapshot` need the apply scripts above.

## Preferred evidence chain (for Brad stations)

1. Confirm Desktop Bridge + Console MCP tools (`figma_get_status`, inventories, execute).
2. Prefer whole-library Bridge crawls (Foundations + Components) over single-node native MCP reads when claiming library-wide facts.
3. Pull a deterministic snapshot before grading stations:

**Console MCP tool (Bridge inventories):**

```
figma_enable_toolsets   # toolsets: ["parity"] if the snapshot tool is not listed
figma_ds_inspection_snapshot
```

Also available as Bridge HTTP: `GET http://127.0.0.1:<bridgePort>/inspection-snapshot`.

**Desktop Monitor (Health + live-audit gap ledger):**

```bash
npm run export-inspection-snapshot
# → .tmp/inspection-snapshot.json
```

Or Monitor UI **Copy preflight** (System Health row), or phone relay `GET /inspection-snapshot` (Bearer token).

Snapshot schema: `figma-console-monitor/inspection-snapshot/v1`. Bridge MCP dump fills **inventories**; Monitor export fills **health** + **liveAudit.gapLedger**. **Not** a Brad /100 grade.

4. After a full `ds-inspection`, write `ds-inspection/monitor-summary.json` (or run `npm run sync-inspection`) so Monitor’s **Last inspection** strip updates.

## Commands (repo root)

| Command | Purpose |
|---|---|
| `npm run update-mcp` | Download/refresh local Console MCP + re-apply Monitor patches |
| `npm run apply-monitor-api` | Patch `/monitor` onto an existing MCP checkout |
| `npm run apply-inspection-mcp-tool` | Install/refresh `figma_ds_inspection_snapshot` |
| `npm run export-inspection-snapshot` | Agent preflight → `.tmp/inspection-snapshot.json` |
| `npm run sync-inspection` | Merge Brad summary into pack Last inspection |
| `npm run check` | Observe lanes + Health; rewrite `shared/system-status.json` |

## What Monitor will not do

- Run `/ds-inspection` or install Brad skills
- Embed or launch agents / in-app “Send to agent” command line
- Blend Brad’s /100 into live System Health
- Invent components when the system has a gap — surface `untracked-*` / gapPolicy instead
