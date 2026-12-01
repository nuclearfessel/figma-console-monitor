#!/usr/bin/env node
/**
 * Generalized Check! — runs against the active design-system profile.
 *
 *   npm run check
 *   npm run check -- --profile shared/profiles/simple-ds.check.json
 *   npm run check -- --heavy          # also run optional heavy lanes (e.g. interactions)
 *
 * Point at another system with CHECK_PROFILE / DS_ROOT, or edit
 * shared/active-check-profile.json.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { runCheck } = require('../lib/check/run.js');

function argValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return null;
  return process.argv[idx + 1] || null;
}

const profilePath = argValue('--profile');
const inventoryPath = argValue('--health') || argValue('--inventory');
const result = runCheck({
  profilePath: profilePath || undefined,
  ignoreSnapshot: process.argv.includes('--fresh'),
  inventoryPath: inventoryPath || undefined,
  skipHealth: process.argv.includes('--no-health'),
});

const laneLine = Object.entries(result.lanes)
  .map(([k, v]) => `${k}:${v}`)
  .join(' · ');
console.log(`Check! profile=${result.profileId} · ${laneLine}`);
if (result.summary) {
  console.log(
    `Status pack ${result.summary.agreeCount}/${result.summary.total} agree · ${result.summary.driftCount} drift`
  );
}
if (result.health) {
  const h = result.health;
  const score =
    h.overall == null ? 'unavailable' : `${h.overall}/100 (${h.status})`;
  console.log(`System Health ${score}${h.available ? '' : ' · open Foundations + Bridge to score'}`);
  for (const line of h.summary || []) {
    console.log(`  · ${line}`);
  }
}
for (const out of result.outs || []) {
  console.log(`Wrote ${out}`);
}
for (const name of result.failed) {
  console.error(`✗ lane ${name}: ${result.details[name] || 'fail'}`);
}
if (!result.ok) {
  process.exitCode = 1;
} else {
  console.log('✓ Check! passed for hooked design system');
}
