---
title: Console MCP inspection
parent: Reference
nav_order: 3
---

# Console MCP ↔ Monitor inspection bridge

Agents should treat **Figma Console MCP** as the live Figma evidence chain and **Monitor** as the continuous detector. Brad Frost skills (`ds-inspection`, `ds-ai-rails`, …) stay episodic.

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

## Preferred evidence chain (for Brad stations)

1. Confirm Desktop Bridge + Console MCP tools (`figma_get_status`, inventories, execute).
2. Prefer whole-library Bridge crawls (Foundations + Components) over single-node native MCP reads when claiming library-wide facts.
3. Pull a deterministic snapshot before grading stations:

**Console MCP tool (Bridge inventories):**

```
figma_ds_inspection_snapshot
```

Enable the `parity` toolset first if the tool is not listed (`figma_enable_toolsets`). Install/refresh local MCP with:

```bash
npm run apply-monitor-api
npm run apply-inspection-mcp-tool
```

Also available as Bridge HTTP: `GET http://127.0.0.1:<bridgePort>/inspection-snapshot`.

**Desktop Monitor (Health + live-audit gap ledger):**

```bash
npm run export-inspection-snapshot
# → .tmp/inspection-snapshot.json
```

Or Monitor UI **Copy preflight**, or phone relay `GET /inspection-snapshot` (Bearer token).

Snapshot schema: `figma-console-monitor/inspection-snapshot/v1`. Bridge MCP dump fills **inventories**; Monitor export fills **health** + **liveAudit.gapLedger**. **Not** a Brad /100 grade.

4. After a full `ds-inspection`, write `ds-inspection/monitor-summary.json` (or run `npm run sync-inspection`) so Monitor’s **Last inspection** strip updates.

## What Monitor will not do

- Run `/ds-inspection` or install Brad skills
- Blend Brad’s /100 into live System Health
- Invent components when the system has a gap — surface `untracked-*` / gapPolicy instead
