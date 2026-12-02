---
title: Home
nav_order: 1
description: Realtime companion for any design system in Figma — desk, phone, and agents.
permalink: /
---

# Figma Console Monitor

A realtime companion for **any design system** you’re working in Figma — not tied to one library, repo, or UI framework.

It sits next to your design file and shows whether the system is healthy: **what file you’re in**, **what’s selected**, **recent edits**, **messages from Figma**, and the latest **Check! / System Status** pack, plus live drifts across design ↔ code ↔ Storybook ↔ docs ↔ library dependencies. Same picture on your **desk** and on your **phone**. Agents share a durable command thread with the Monitor.

{: .note }
**Simple DS** in this repo is only a **test fixture** (sample status pack) used to develop and QA the monitor — not the product model. Hook the Monitor to **your** status pack / Check! profile.

This is **private team tooling**. Desktop builds are **portable single-launch apps** (download and run — no installer). Phone apps are sideloaded or TestFlight.

## Who it’s for

| You… | You’ll care about… |
|---|---|
| **Designers** | Check! drift and selection without leaving the canvas flow; status on your phone in a review. |
| **Developers / agents** | Live file, selection, edits, console messages; a clear place for builds; a command line that talks to Cursor, Claude Code, Codex, and other strong-fit agents. |

## How the pieces fit

```
Figma (Desktop Bridge plugin)
        ↓
  Local Console MCP / helper
        ↓
  Desktop Monitor  ←→  Phone (same Wi‑Fi)
        ↓
  Agent bridge (:9333)  ←→  IDE chat (MCP relay)
```

Everything stays on your machine and your network.

## Walkthrough

1. [Install]({{ site.baseurl }}/install/) — portable apps or contributor `npm start`
2. [First-run setup]({{ site.baseurl }}/setup/) — Bridge, connect pills, phone, MCP
3. [Your design system]({{ site.baseurl }}/design-systems/) — status packs for *your* libraries
4. [Using the Monitor]({{ site.baseurl }}/using-the-monitor/) — Status, Health, drifts
5. [Agents]({{ site.baseurl }}/agents/) — runtimes, durable thread, IDE relay
6. [Updates & releases]({{ site.baseurl }}/updates/) — GitHub Releases, local refresh
7. [Enable GitHub Pages]({{ site.baseurl }}/enabling-github-pages/) — one-time Settings step for this site
