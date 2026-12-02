---
title: Your design system
nav_order: 4
description: Point the Monitor at any design system via status packs and Check! profiles.
---

# Your design system

The Monitor is **design-system agnostic**. It compares open Figma libraries (and Bridge inventories) against whatever **status pack** is loaded — contracts, tokens, Storybook/docs paths, and library dependency edges — in realtime. It does **not** assume React, Vue, Lit, SwiftUI, or any one implementation.

{: .warning }
**Simple DS** (`shared/packs/simple-ds/`, `simple-ds.check.json`) is a **fixture** for QA. Do not treat it as the product’s only supported system.

## Status packs and Check! profiles

| Piece | Role |
|---|---|
| **Status pack** | JSON describing Agree / Drift / Not checked areas, contracts, tokens, docs paths, library graph |
| **Check! profile** | How this machine runs lanes + System Health for a system (`shared/profiles/*.check.json`) |
| **Active profile** | `shared/active-check-profile.json`, or override with `CHECK_PROFILE` / `DS_ROOT` |

Packs live under `shared/packs/{id}/` and mirror into `shared/system-status.json` for the active system.

### Hook up your system

1. Add (or sync) a pack under `shared/packs/<your-id>/system-status.json`.
2. Add a Check! profile under `shared/profiles/<your-id>.check.json` with health knobs (`tokensOnly`, `foundationsLibraryId`, …) that match **your** libraries.
3. Point the Monitor at that profile (Settings system picker, or set the active profile file / env).
4. Or use **Auto from Figma**: focusing a Bridge library file switches the pack by `fileKey`. **Lock** a system in Settings to stop auto-switching.

Contributor commands (builders):

```bash
npm run check                 # lanes + System Health + rewrite shared/system-status.json
npm run sync-system-status    # pack sync helper
npm run sync-inspection       # merge Brad-style ds-inspection → pack inspection/gapPolicy
npm run export-inspection-snapshot
```

## What “healthy” means here

- **Monitor Check!** = observe: profile lanes + live catalog drifts + **System Health** gauges from Desktop Bridge inventories (detect only).
- **Last inspection** = optional episodic deep pass (Brad `ds-inspection` / Console MCP). Cadence/due on the pack; **Copy preflight** for agents. Not blended into live Health.
- A **DS-repo agent Check!** in your design-system repo (if you have one) can still burn/fix findings. Same vocabulary; different job.

Missing Bridge variables mark health categories **unavailable** — never fake zeros.

## Unpublished Figma names

Components or variants whose names start with `_` or `.` are **never published** in Figma’s model. The Monitor skips them for live drifts / untracked-component noise. Keep that convention when naming WIP components.

## Deep reference

- [Inspection station matrix]({{ site.baseurl }}/inspection-station-matrix/)
- [Console MCP inspection]({{ site.baseurl }}/console-mcp-inspection/)
- [Remediation map]({{ site.baseurl }}/remediation-map/)
