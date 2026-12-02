---
title: Using the Monitor
nav_order: 5
description: Day-to-day Status, Health, drifts, selection, and phone glance.
---

# Using the Monitor

## Desktop status board

With Bridge connected and a status pack loaded, the desktop window shows:

- **Connection** — is Figma sharing? is the helper alive?
- **System Status** — impact summary, pass/drift chips, area counts, live drifts from the pack + Bridge
- **System Health** — six-category score from live Bridge inventories (Naming, Tokens, Components, A11y, Consistency, Coverage)
- **Last inspection** — optional deep pass metadata (separate from live Health)
- **Context** — current file / page, selection, recent edits, messages from Figma
- **Theme** — Light / Dark / System
- **Command** — agent runtime picker + Send / Clear (see [Agents]({{ site.baseurl }}/agents/))

## Live drifts

Drifts compare open libraries and Bridge inventories to the loaded pack (contracts, code, Storybook, docs, dependency edges). Treat them as **observe** signals unless your own DS-repo gate decides to fail CI.

Unpublished `_` / `.` components are skipped.

## Phone

Status, Activity, Messages, and Settings stay in sync over LAN after QR pairing. Use it in reviews when you don’t want to flip back to the desktop window.

## Settings worth knowing

- **Auto from Figma** vs **locked** system — whether focusing a library file switches the active pack.
- **Phone sharing** — QR + access code; local only.
- **Agent runtime** — which strong-fit engine the command line and IDE relay use.

## Design language

UI chrome is Storybook-style light/dark so the Monitor feels like part of a design-system workflow. Brand mark: deep sky `#0369A1`, healthy status `#4ADE80` (see repo `assets/app-mark.svg`).
