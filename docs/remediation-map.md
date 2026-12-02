---
title: Remediation map
parent: Reference
nav_order: 4
---

# Remediation map (C → A → B)

DS-agnostic policy for any status pack hooked into the Monitor. Machine source: `lib/inspection/remediation.js`.

## Layers

| Layer | What it does |
|---|---|
| **C** | Classify every finding: control · owner · allowed path · risk |
| **A** | Monitor-safe Fix on this PC (`path: monitor-fix`) — deterministic, no invented UI |
| **B** | Agent draft PR/issue or human work (`path: agent` / `human`) after preflight |

## Controls

- **detecting** — live Monitor / live-audit can prove it
- **advisory** — episodic or process; show, don’t fake a realtime gauge
- **blocking** — Check! / release gate should fail

## Paths

| Path | UI |
|---|---|
| `monitor-fix` | **Fix selected** (A) |
| `figma` | Fix in Figma — Monitor cannot |
| `agent` | Copy preflight → Brad/Console MCP skills → PR/issue (B) |
| `human` | Human-owned station/process |
| `clear` | Dismiss untracked noise on this PC |
| `show` | Observe only |
| `sync-inspection` | After a deep pass, refresh Last inspection |

## Live `ruleId` → path (summary)

**A — Monitor Fix:** `node-missing-in-file`, `missing-node-id`, `storybook-title`, `unbound-props`, `variant-not-in-contract`, `code-component-gap`, `docs-stories-gap`, `docs-page-gap`, `pattern-surface-gap`, `pattern-storybook-gap`, `foundations-storybook-gap`

**Figma:** library subscribe/publish/offline, upstream vars, token missing in Figma, collection gap

**B — Agent / DS repo:** `untracked-component` (or Clear), `untracked-variable`, `tokens-not-found`, `machine-readable-docs`, limp/lane findings

**Show:** `agent-access-gap`; `untracked-component` when `gapPolicy.uncovered=exception`

## Brad stations (Last inspection)

Stations 01–10 are **not** live Health. Yellow/red → B/human per `STATION_REMEDIATION`. After a real `ds-inspection`, write `ds-inspection/monitor-summary.json` and run `npm run sync-inspection`.

## Any hooked system

Same map for every pack. Packs supply contracts/tokens/docs paths; they do not redefine remediation. `gapPolicy` only softens untracked severity when the team chose `exception`.
