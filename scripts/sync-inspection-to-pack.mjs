#!/usr/bin/env node
/**
 * Merge Brad-style ds-inspection artifacts (or the Simple DS fixture)
 * into status packs as inspection + gapPolicy — does not rebuild Check! surfaces.
 *
 * Usage:
 *   node scripts/sync-inspection-to-pack.mjs
 *   node scripts/sync-inspection-to-pack.mjs --ds-root D:\path\to\ds
 *   node scripts/sync-inspection-to-pack.mjs --fixture-only
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { mergeInspectionIntoPacks } = require('../lib/inspection/merge-into-pack.js');
const { readJsonSafe } = (() => {
  const fs = require('fs');
  return {
    readJsonSafe(file) {
      try {
        if (!fs.existsSync(file)) return null;
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        return null;
      }
    },
  };
})();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const fixtureOnly = args.includes('--fixture-only');
const dsRootIdx = args.indexOf('--ds-root');
const dsRoot = dsRootIdx >= 0 ? args[dsRootIdx + 1] : undefined;

let inspection;
let gapPolicy;
if (fixtureOnly) {
  const fixture = readJsonSafe(
    path.join(root, 'shared', 'packs', 'simple-ds', 'inspection-summary.json')
  );
  if (!fixture) {
    console.error('Missing shared/packs/simple-ds/inspection-summary.json');
    process.exit(1);
  }
  const { gapPolicy: gp, ...rest } = fixture;
  inspection = rest;
  gapPolicy = gp || null;
}

const result = mergeInspectionIntoPacks({
  monitorRoot: root,
  dsRoot: fixtureOnly ? undefined : dsRoot,
  inspection,
  gapPolicy,
  writeDsSummary: !fixtureOnly,
});

if (!result.ok) {
  console.error(result.reason || 'sync-inspection failed');
  process.exit(1);
}

console.log(
  `Inspection ${result.inspection?.overall ?? '—'}/100 · due=${Boolean(result.inspection?.due)} · gap=${result.gapPolicy?.uncovered || '—'}`
);
for (const out of result.outs) {
  console.log(`Wrote ${out}`);
}
