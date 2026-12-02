---
title: Inspection station matrix
parent: Reference
nav_order: 2
---

# Brad Frost inspection stations ↔ Monitor / Check!

Map from [bradfrost/skills `ds-inspection`](https://github.com/bradfrost/skills) stations to Figma Console Monitor Health, live-audit drifts, and Check! lanes.

**Rules**

- Brad’s **/100** and Monitor’s six-category Health **/100** stay separate. Never blend them unless a pack opt-in says so.
- Skills are **episodic** (agent sessions). Monitor is **continuous** (Bridge + status pack). Check! **burns** findings into the pack.
- Label each control the way `ds-ai-rails` does: **advisory**, **detecting**, or **blocking**.

| Station | Topic | Monitor / live-audit (detecting) | Check! / pack | Agent skill (advisory) |
|---|---|---|---|---|
| 01 | Coverage gaps | `untracked-component`, missing Storybook/docs drifts; Health **coverage** | contracts / storybookLinks / docs lanes | Full sample + work order |
| 02 | Best practices | Health **component-metadata**, **consistency** | contract metadata expectations | Station report |
| 03 | Accessibility | Health **accessibility**; Console MCP a11y tools | `accessibility` lane | Deep a11y sampling |
| 04 | Shared language | Health **naming-semantics**; name mismatches vs contracts | contract naming | Shared-language review |
| 05 | Testing / validation | Pack Storybook/docs **path presence** only | storybookLinks / docs | Test strategy review |
| 06 | Orchestration | — (not realtime) | — | Quarterly inspection |
| 07 | Governance / VCS | — | — | Quarterly inspection |
| 08 | Feedback / adoption | Optional pack adoption counts later | — | `ds-adoption-plan` |
| 09 | Machine-readable docs | Docs/contract completeness drifts (Phase 2+) | docs lane | Station report |
| 10 | Agent access | Health **unavailable** when Bridge/Foundations missing; pack `source` | sync-system-status | `ds-ai-rails` + Console MCP |

## Pack fields (Phase 1)

Optional on any status pack / live catalog:

```json
{
  "inspection": {
    "date": "2026-12-01",
    "overall": 72,
    "stations": [
      { "id": "01-coverage", "label": "Coverage gaps", "score": 6, "status": "yellow" }
    ],
    "workOrderPath": "ds-inspection/work-orders/2026-12-01-work-order.md",
    "reportPath": "ds-inspection/reports/2026-12-01-inspection.md",
    "source": "fixture",
    "cadenceDays": 90
  },
  "gapPolicy": {
    "uncovered": "extend",
    "notes": "Compose from catalog; extend locally only with an exception note.",
    "updatedAt": "2026-12-01T00:00:00.000Z"
  }
}
```

- `inspection` is shown under System Health as **Last inspection** — observe only.
- `gapPolicy.uncovered`: `compose` | `extend` | `contribute` | `exception` (from `ds-ai-rails`). When `exception`, `untracked-component` drifts are **info** (not implication-escalating fails).
- Phase 2 detecting rules: Health `token-tier-ladder`; live-audit `machine-readable-docs`, `agent-access-gap`.

## Cadence

| Layer | Cadence |
|---|---|
| Monitor Health + live drifts | Continuous while Bridge is up |
| Check! / `sync-system-status` | After meaningful DS changes |
| Brad `ds-inspection` | Quarterly deep pass (or when the pack `due` / `daysOverdue` hint lights) |

Pack `inspection.cadenceDays` (default 90) drives `due` + `daysOverdue`. Desktop **Copy preflight** (or `npm run export-inspection-snapshot`) hands agents a Mode-3 re-inspection attachment without re-crawling blindly.

## Install skills (agents only)

Monitor installers do **not** ship Brad’s repo. In an agent environment:

```bash
npx skills add bradfrost/skills -g -a cursor
```

Use Console MCP for live Figma evidence; write `ds-inspection/monitor-summary.json` (or run `npm run sync-inspection`) so the Monitor can show the last inspection without running the skill itself.

See also [`console-mcp-inspection.md`](console-mcp-inspection.md) for shared `ruleId`s, Console MCP `figma_ds_inspection_snapshot`, Bridge `GET /inspection-snapshot`, and `npm run export-inspection-snapshot`.
