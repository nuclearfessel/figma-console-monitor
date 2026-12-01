#!/usr/bin/env node
/**
 * Write a deterministic inspection snapshot JSON for Brad / Console MCP skills.
 *
 *   node scripts/export-inspection-snapshot.mjs
 *   node scripts/export-inspection-snapshot.mjs --out .tmp/inspection-snapshot.json
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { loadPack, publicStatus } = require('../lib/system-status.js');
const { buildInspectionSnapshot } = require('../lib/inspection/snapshot.js');

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out =
  outIdx >= 0
    ? path.resolve(args[outIdx + 1])
    : path.join(root, '.tmp', 'inspection-snapshot.json');

const status = publicStatus(loadPack(), null);
const snap = buildInspectionSnapshot(status, null);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(snap, null, 2) + '\n');
console.log(
  `Wrote ${out} · health ${snap.health?.overall ?? '—'}/100 · gaps ${snap.liveAudit?.count ?? 0}`
);
