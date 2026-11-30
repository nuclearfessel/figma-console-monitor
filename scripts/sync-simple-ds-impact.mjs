#!/usr/bin/env node
/**
 * Build a compact catalog of Simple DS Figma ↔ code/Storybook surfaces
 * for the desktop + Android monitors' "code impact" panel.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SDS = path.resolve(ROOT, '..', 'simple-ds');
const SDS_ROOT = process.env.SIMPLE_DS_ROOT || DEFAULT_SDS;
const CONTRACTS_DIR = path.join(SDS_ROOT, 'src', 'contracts');

const FOUNDATIONS_FILE_KEY = 'tb6xrgqtemqZobLxnZw1Dd';
const COMPONENTS_FILE_KEY = 'c4gC14LDU788zhrMOZQk35';

function loadContracts() {
  if (!fs.existsSync(CONTRACTS_DIR)) {
    throw new Error(`Simple DS contracts not found at ${CONTRACTS_DIR}`);
  }
  return fs
    .readdirSync(CONTRACTS_DIR)
    .filter((f) => f.endsWith('.contract.json'))
    .map((f) => {
      const raw = JSON.parse(fs.readFileSync(path.join(CONTRACTS_DIR, f), 'utf8'));
      return {
        name: raw.name,
        source: raw.figma?.source || 'figma',
        fileKey: raw.figma?.fileKey || null,
        nodeId: raw.figma?.nodeId || null,
        storybookTitle: raw.storybook?.title || null,
        affectsCode: raw.figma?.source !== 'code',
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const catalog = {
  generatedAt: new Date().toISOString(),
  source: SDS_ROOT,
  foundationsFileKey: FOUNDATIONS_FILE_KEY,
  componentsFileKey: COMPONENTS_FILE_KEY,
  foundationsLabel: 'Simple DS - Foundations',
  componentsLabel: 'Simple DS - Components',
  contracts: loadContracts(),
  notes: {
    foundations:
      'Edits here can change generated tokens and Storybook foundations after export. Code stays out of alignment until tokens are regenerated and checks pass.',
    componentsMirrored:
      'Edits on a contracted component can drift Storybook and published code until you sync Figma → code and re-run Simple DS checks.',
    componentsUntracked:
      'In the Components library, but not matched to a contracted surface — may not change published code/Storybook yet.',
    outside:
      'Outside Simple DS Foundations/Components libraries — these edits will not change Simple DS code or Storybook by themselves.',
    codeFirst:
      'Code-first / composition guide — Figma is not the source of truth for this surface.',
  },
};

const outPaths = [
  path.join(ROOT, 'shared', 'simple-ds-impact.json'),
  path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'simple-ds-impact.json'),
];

for (const out of outPaths) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(catalog, null, 2) + '\n');
  console.log(`Wrote ${out} (${catalog.contracts.length} contracts)`);
}
