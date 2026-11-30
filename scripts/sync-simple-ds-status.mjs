#!/usr/bin/env node
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { sync } = require('../lib/sync-system-status.js');
const { pack, outs, summary } = sync();
for (const out of outs) {
  console.log(`Wrote ${out} · ${summary.agreeCount}/${summary.total} agree · ${summary.driftCount} drift`);
}
void pack;
void path;
void fileURLToPath;
