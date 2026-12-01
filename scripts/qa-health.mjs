/**
 * QA: System Health scorer — synthetic Bridge inventories → known scores.
 *
 *   node scripts/qa-health.mjs
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const { scoreSystemHealth, runHealth, healthConfig } = require('../lib/health');
const { scoreModeCoverageFinding, scoreTokenArchitecture, scoreConsistency } = require('../lib/health/score');
const { publicStatus } = require('../lib/system-status');
const { adaptSnapshotForHealth } = require('../lib/health/adapter');

let failed = 0;
function ok(msg) {
  console.log(`PASS  ${msg}`);
}
function bad(msg) {
  failed += 1;
  console.error(`FAIL  ${msg}`);
}
function assert(cond, msg) {
  if (cond) ok(msg);
  else bad(msg);
}

const FOUNDATIONS = 'tb6xrgqtemqZobLxnZw1Dd';
const COMPONENTS = 'c4gC14LDU788zhrMOZQk35';

const profile = {
  id: 'qa-health',
  libraries: [
    { id: 'foundations', name: 'Foundations', fileKey: FOUNDATIONS, role: 'publisher', dependsOn: [] },
    { id: 'components', name: 'Components', fileKey: COMPONENTS, role: 'consumer', dependsOn: ['foundations'] },
  ],
  health: { foundationsLibraryId: 'foundations', tokensOnly: true, required: false },
};

const richVars = {
  fileKey: FOUNDATIONS,
  source: 'bridge-full',
  coverage: 'all-local',
  collections: [
    { name: 'Color', modes: [{ name: 'Light' }, { name: 'Dark' }] },
    { name: 'Space', modes: [{ name: 'Default' }] },
    { name: 'Type', modes: [{ name: 'Default' }] },
  ],
  variables: [
    { name: 'color/brand/primary', resolvedType: 'COLOR' },
    { name: 'color/brand/secondary', resolvedType: 'COLOR' },
    { name: 'color/error/default', resolvedType: 'COLOR' },
    { name: 'color/warning/default', resolvedType: 'COLOR' },
    { name: 'color/success/default', resolvedType: 'COLOR' },
    { name: 'color/danger/default', resolvedType: 'COLOR' },
    { name: 'color/info/default', resolvedType: 'COLOR' },
    { name: 'color/positive/default', resolvedType: 'COLOR' },
    { name: 'color/disabled/default', resolvedType: 'COLOR' },
    { name: 'color/neutral/100', resolvedType: 'COLOR' },
    { name: 'space/100', resolvedType: 'FLOAT' },
    { name: 'space/200', resolvedType: 'FLOAT' },
    { name: 'radius/sm', resolvedType: 'FLOAT' },
    { name: 'font/family', resolvedType: 'STRING' },
    { name: 'flag/dense', resolvedType: 'BOOLEAN' },
  ],
};

const richSnap = {
  bridgeConnected: true,
  monitorApiVersion: 1,
  activeFile: { fileKey: FOUNDATIONS, fileName: 'Foundations' },
  libraryInventories: { [FOUNDATIONS]: richVars },
  variablesInventory: richVars,
};

console.log('— unavailable when no Bridge inventory —');
{
  const report = scoreSystemHealth(profile, null);
  assert(report.available === false, 'no snapshot → unavailable');
  assert(report.overall == null, 'no snapshot → overall null (not fake zero)');
  assert(report.status === 'unavailable', 'status unavailable');
}

console.log('— pack fileKeys used when Check! profile empty —');
{
  const { runHealth } = require('../lib/health');
  const packish = {
    foundationsFileKey: FOUNDATIONS,
    componentsFileKey: COMPONENTS,
    libraries: profile.libraries,
    health: profile.health,
    checkProfile: 'simple-ds',
  };
  const connectedEmpty = {
    bridgeConnected: true,
    activeFile: { fileKey: COMPONENTS, fileName: 'Components' },
    connectedFiles: [
      { fileKey: COMPONENTS, fileName: 'Components', isActive: true },
      { fileKey: FOUNDATIONS, fileName: 'Foundations', isActive: false },
    ],
    libraryInventories: {},
    variablesInventory: null,
  };
  const report = runHealth({ catalog: packish, snapshot: connectedEmpty });
  assert(report.fileKey === FOUNDATIONS, 'catalog foundations fileKey resolved');
  assert(report.available === false, 'connected but empty inventory → unavailable');
  assert(
    String(report.summary?.[0] || '').includes('variable inventory has not arrived'),
    'message mentions crawl wait, not missing profile'
  );
  assert(report.overall == null, 'no fake overall from tokensOnly deferral alone');
}

console.log('— tokensOnly rich inventory scores —');
{
  const report = scoreSystemHealth(profile, richSnap);
  assert(report.available === true, 'rich snap available');
  assert(typeof report.overall === 'number' && report.overall >= 50, `overall scored (${report.overall})`);
  const meta = report.categories.find((c) => c.id === 'component-metadata');
  assert(meta && !meta.unavailable && meta.score === 100, 'tokensOnly defers component metadata as 100');
  const cov = report.categories.find((c) => c.id === 'coverage');
  assert(cov && !cov.unavailable, 'coverage present');
  const naming = report.categories.find((c) => c.id === 'naming-semantics');
  assert(naming && naming.score >= 70, `naming healthy (${naming?.score})`);
  assert(Array.isArray(report.slim.categories) && report.slim.categories.length === 6, 'slim has 6 categories');
}

console.log('— missing variables → unavailable overall, not fake zeros —');
{
  const emptySnap = {
    bridgeConnected: true,
    activeFile: { fileKey: FOUNDATIONS, fileName: 'Foundations' },
    connectedFiles: [{ fileKey: FOUNDATIONS, fileName: 'Foundations', isActive: true }],
    libraryInventories: {},
  };
  const report = scoreSystemHealth(profile, emptySnap);
  assert(report.available === false, 'empty inventory → unavailable');
  assert(report.overall == null, 'overall null (not fake zero)');
  assert(
    String(report.summary?.[0] || '').toLowerCase().includes('inventory'),
    'summary explains missing inventory'
  );
}

console.log('— health.required fails Check! soft-skip default —');
{
  assert(healthConfig(profile).required === false, 'fixture required=false');
  assert(healthConfig(profile).tokensOnly === true, 'fixture tokensOnly=true');
}

console.log('— publicStatus attaches health —');
{
  const pack = {
    ok: true,
    purpose: 'qa',
    generatedAt: new Date().toISOString(),
    checkedAt: new Date().toISOString(),
    source: ROOT,
    foundationsFileKey: FOUNDATIONS,
    componentsFileKey: COMPONENTS,
    libraries: profile.libraries,
    health: profile.health,
    lanes: { contracts: 'pass' },
    summary: { total: 0, agreeCount: 0, driftCount: 0, byArea: {}, areaOrder: [], drifts: [] },
    surfaces: [],
  };
  // publicStatus may try live catalog; still should attach health field
  const status = publicStatus(pack, richSnap);
  assert(status.health != null, 'publicStatus.health present');
  assert(status.healthSlim != null, 'publicStatus.healthSlim present');
}

console.log('— runHealth persist —');
{
  const report = runHealth({ profile, snapshot: richSnap, persistDir: path.join(ROOT, '.tmp') });
  assert(report.overall != null, 'runHealth scores');
}

console.log('— mode coverage (MCP token-mode-coverage) —');
{
  // Anonymous fixtures: no product names / file keys in the scorer path.
  const primSem = scoreModeCoverageFinding([
    { name: 'Primitives', modes: [{ name: 'Default' }] },
    { name: 'Semantic', modes: [{ name: 'Light' }, { name: 'Dark' }] },
    { name: 'Size', modes: [{ name: 'Default' }] },
  ]);
  assert(primSem.score === 100, `primitive+semantic multi-mode → 100 (got ${primSem.score})`);

  const allSingle = scoreModeCoverageFinding([
    { name: 'Primitives', modes: [{ name: 'Default' }] },
    { name: 'Scale', modes: [{ name: 'Default' }] },
    { name: 'Size', modes: [{ name: 'Default' }] },
  ]);
  assert(allSingle.score === 50, `all single-mode → low/50 (got ${allSingle.score})`);

  const mostlyMulti = scoreModeCoverageFinding([
    { name: 'Color', modes: [{ name: 'Light' }, { name: 'Dark' }] },
    { name: 'Theme', modes: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] },
    { name: 'Space', modes: [{ name: 'Default' }] },
  ]);
  assert(mostlyMulti.score === 100, `mostly multi-mode → 100 (got ${mostlyMulti.score})`);

  const data = adaptSnapshotForHealth(profile, richSnap);
  const tokens = scoreTokenArchitecture(data);
  const mode = tokens.findings.find((f) => f.id === 'token-mode-coverage');
  assert(mode && mode.score === 100, 'rich fixture mode coverage 100');
  assert(String(mode.details || '').includes('modes'), 'mode finding text mentions modes');
}

console.log('— consistency delimiter among delimited names —');
{
  const data = adaptSnapshotForHealth(profile, richSnap);
  const consist = scoreConsistency(data);
  const delim = consist.findings.find((f) => f.id === 'consistency-delimiter');
  assert(delim && delim.score === 100, `slash-only names → delimiter 100 (got ${delim?.score})`);
}

if (failed) {
  console.error(`\n${failed} failure(s)`);
  process.exitCode = 1;
} else {
  console.log('\nAll System Health QA checks passed.');
}
