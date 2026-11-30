---
name: figma-unpublished-prefix
description: >-
  Treat Figma components and variants whose names start with _ or . as
  unpublished and untracked. Use when auditing drift, inventoring Components
  libraries, naming Figma components, or reviewing live monitor findings.
---

# Figma unpublished `_` / `.` prefix

## Rule (verbatim)

Any component or variant with a `_` or a period as a prefix in Figma is never published and will remain untracked.

Those components never show up as drifts.

## When this applies

- Live Components audit / Desktop Bridge inventory (monitor open with Bridge connected)
- Creating or renaming components in Figma
- Deciding whether a surface needs a contract, Storybook, or docs
- Reviewing `untracked-component` or variant drift findings

## Agent behavior

1. If a COMPONENT, COMPONENT_SET, or variant name starts with `_` or `.`, treat it as **unpublished / internal**.
2. **Never** report it as live drift (untracked, missing contract, Storybook/docs gap, variant-not-in-contract).
3. **Never** require code or Storybook coverage for it.
4. Prefer this prefix when intentionally hiding WIP or internal-only layers from the published library.

## Monitor

[`lib/live-audit.js`](../../lib/live-audit.js) implements `isUnpublishedFigmaName()` and skips these names when Desktop Bridge supplies a components inventory.
