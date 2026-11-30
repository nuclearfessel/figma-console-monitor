/**
 * QA: pack integrity + live-audit / library-sync regression checks.
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const { auditLive } = require('../lib/live-audit.js');
const { profileFromPack, librariesFromPack, dependencyEdges } = require('../lib/ds-profile.js');
const { publicStatus, liveImplication } = require('../lib/system-status.js');

let failed = 0;
function ok(msg) {
  console.log(`PASS  ${msg}`);
}
function bad(msg) {
  failed += 1;
  console.error(`FAIL  ${msg}`);
}

const packPath = path.join(ROOT, 'shared', 'simple-ds-system-status.json');
const androidPack = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'simple-ds-system-status.json'
);
const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
const packA = JSON.parse(fs.readFileSync(androidPack, 'utf8'));

// --- Pack integrity ---
if (!pack.source) bad('pack.source missing');
else ok('pack.source present');
if (!Array.isArray(pack.libraries) || pack.libraries.length < 2) bad('pack.libraries missing/short');
else ok(`pack.libraries (${pack.libraries.length})`);

for (const lib of pack.libraries) {
  if (!lib.id || !lib.fileKey) bad(`library missing id/fileKey: ${JSON.stringify(lib)}`);
  if (lib.dependsOn && !Array.isArray(lib.dependsOn)) bad(`${lib.id} dependsOn not array`);
}
ok('library nodes have id+fileKey');

const ids = new Set(pack.libraries.map((l) => l.id));
if (ids.size !== pack.libraries.length) bad('duplicate library ids');
else ok('library ids unique');

for (const lib of pack.libraries) {
  for (const d of lib.dependsOn || []) {
    if (!ids.has(d)) bad(`${lib.id} dependsOn unknown id ${d}`);
  }
}
ok('dependsOn ids resolve');

if (JSON.stringify(pack.libraries) !== JSON.stringify(packA.libraries)) {
  bad('android assets pack.libraries != shared pack.libraries');
} else ok('android pack libraries match shared');

const profile = profileFromPack(pack);
if (profile.dependencyEdges.length !== 1) bad(`expected 1 SDS edge, got ${profile.dependencyEdges.length}`);
else ok('SDS fixture has one dependency edge');

// Legacy pack without libraries still derives edge
const legacy = {
  source: pack.source,
  foundationsFileKey: pack.foundationsFileKey,
  componentsFileKey: pack.componentsFileKey,
  surfaces: [],
};
const derived = librariesFromPack(legacy);
const derEdges = dependencyEdges(derived);
if (derEdges.length !== 1) bad('legacy pack did not derive Foundations→Components edge');
else ok('legacy pack derives edge');

// --- Disk-only audit should stay quiet on healthy SDS pack ---
const disk = auditLive({ pack, snapshot: null });
if (!disk.ok) bad(`disk audit not ok: ${disk.detail}`);
else ok('disk audit ok');
if (disk.liveDrifts.length !== 0) {
  bad(`disk-only drifts unexpected: ${disk.liveDrifts.map((d) => d.ruleId).join(', ')}`);
} else ok('disk-only: 0 drifts (healthy fixture)');

// --- Multi-upstream arbitrary names ---
const multi = {
  ...pack,
  libraries: [
    { id: 'a', name: 'Brand Tokens', fileKey: 'AAA', role: 'publisher', dependsOn: [] },
    { id: 'b', name: 'Type Ramp', fileKey: 'BBB', role: 'publisher', dependsOn: [] },
    {
      id: 'comp',
      name: 'UI Kit',
      fileKey: 'DDD',
      role: 'consumer',
      dependsOn: ['a', 'b'],
    },
  ],
};
const offline = auditLive({
  pack: multi,
  snapshot: {
    activeFile: { fileKey: 'DDD' },
    connectedFiles: [{ fileKey: 'DDD' }, { fileKey: 'AAA' }, { fileKey: 'BBB' }],
    monitorApiVersion: 3,
    libraryInventories: {},
  },
});
const offlineLib = offline.liveDrifts.filter((d) => d.ruleId === 'dependency-file-offline');
if (offlineLib.length !== 2) bad(`expected 2 offline edges, got ${offlineLib.length}`);
else ok('multi-upstream offline limps (2)');
if (!offlineLib.every((d) => /both libraries are Bridge-connected/i.test(d.summary))) {
  bad('offline message should say both connected when inventories pending');
} else ok('offline message distinguishes connected-but-pending');

const staleMcp = auditLive({
  pack,
  snapshot: {
    activeFile: { fileKey: pack.componentsFileKey },
    connectedFiles: [
      { fileKey: pack.componentsFileKey },
      { fileKey: pack.foundationsFileKey },
    ],
    // no monitorApiVersion / libraryInventories → stale MCP process
  },
});
const staleMsg = staleMcp.liveDrifts.find((d) => d.ruleId === 'dependency-file-offline');
if (!staleMsg || !/monitorApiVersion missing/i.test(staleMsg.summary)) {
  bad('stale MCP should explain monitorApiVersion missing');
} else ok('stale MCP messaging');

const snap = {
  activeFile: { fileKey: 'DDD' },
  libraryInventories: {
    AAA: {
      fileKey: 'AAA',
      unpublishedCount: 1,
      variables: [
        { id: 'VariableID:1', key: 'k1', name: 'color/bg' },
        { id: 'VariableID:2', key: 'k2', name: 'color/fg' },
      ],
    },
  },
  librarySubscriptions: {
    DDD: {
      collections: [
        {
          libraryName: 'Brand Tokens',
          name: 'Color',
          key: 'c1',
          variables: [{ key: 'k1', name: 'color/bg' }],
        },
      ],
    },
  },
  libraryUsage: { DDD: { variableIds: ['VariableID:1', 'VariableID:gone'] } },
};
const live = auditLive({ pack: multi, snapshot: snap });
const rules = live.liveDrifts
  .filter((d) => d.area === 'Libraries')
  .reduce((m, d) => m.set(d.ruleId, (m.get(d.ruleId) || 0) + 1), new Map());
if (!rules.get('publisher-unpublished')) bad('missing publisher-unpublished');
else ok('publisher-unpublished');
if (!rules.get('upstream-var-unseen')) bad('missing upstream-var-unseen');
else ok('upstream-var-unseen');
if (!rules.get('missing-library-subscription')) bad('missing missing-library-subscription for Type Ramp');
else ok('missing-library-subscription');
if (!rules.get('upstream-var-missing')) bad('missing upstream-var-missing');
else ok('upstream-var-missing');

// Legs must include libraries
const badLegs = live.liveDrifts.filter(
  (d) => d.area === 'Libraries' && !(d.legs || []).includes('libraries')
);
if (badLegs.length) bad('Libraries drifts missing libraries leg');
else ok('libraries leg present');

// --- publicStatus wiring ---
const status = publicStatus(pack, snap);
if (!status.ok) bad('publicStatus not ok');
else ok('publicStatus ok');
if (!Array.isArray(status.liveDrifts)) bad('publicStatus.liveDrifts missing');
else ok(`publicStatus.liveDrifts (${status.liveDrifts.length})`);

const implIdle = liveImplication(pack, null);
if (implIdle.level !== 'idle') bad(`expected idle implication, got ${implIdle.level}`);
else ok('implication idle without file');

// --- Untracked component still works ---
const compSnap = {
  activeFile: { fileKey: pack.componentsFileKey, fileName: 'Components' },
  componentsInventory: {
    fileKey: pack.componentsFileKey,
    source: 'bridge-full',
    coverage: 'all-pages',
    sets: [{ id: '999:1', name: 'BrandNewThing', variants: [], propDefs: {} }],
    components: [],
  },
};
const cAudit = auditLive({ pack, snapshot: compSnap });
const untracked = cAudit.liveDrifts.filter((d) => d.ruleId === 'untracked-component');
if (!untracked.length) bad('untracked-component not detected');
else ok('untracked-component still works');

// `_` / `.` prefixed components are unpublished — never drift as untracked
const { isUnpublishedFigmaName } = require('../lib/live-audit.js');
if (!isUnpublishedFigmaName('_Hidden') || !isUnpublishedFigmaName('.Internal')) {
  bad('isUnpublishedFigmaName should match _ and . prefixes');
} else ok('isUnpublishedFigmaName helper');
if (isUnpublishedFigmaName('Button') || isUnpublishedFigmaName('')) {
  bad('isUnpublishedFigmaName false positives');
} else ok('isUnpublishedFigmaName ignores normal names');

const prefixSnap = {
  activeFile: { fileKey: pack.componentsFileKey, fileName: 'Components' },
  componentsInventory: {
    fileKey: pack.componentsFileKey,
    source: 'bridge-full',
    coverage: 'all-pages',
    sets: [
      { id: 'u1', name: '_PrivateSet', variants: [], propDefs: {} },
      { id: 'u2', name: '.DotSet', variants: [], propDefs: {} },
      { id: 'u3', name: 'BrandNewThing', variants: [], propDefs: {} },
    ],
    components: [
      { id: 'u4', name: '_WIP' },
      { id: 'u5', name: '.Draft' },
    ],
  },
};
const prefixAudit = auditLive({ pack, snapshot: prefixSnap });
const prefixUntracked = prefixAudit.liveDrifts.filter((d) => d.ruleId === 'untracked-component');
const prefixedLeak = prefixUntracked.filter((d) => isUnpublishedFigmaName(d.name));
if (prefixedLeak.length) {
  bad(`unpublished prefixes leaked as untracked: ${prefixedLeak.map((d) => d.name).join(', ')}`);
} else ok('unpublished _/. prefixes never untracked-drift');
if (!prefixUntracked.some((d) => d.name === 'BrandNewThing')) {
  bad('normal untracked component still required');
} else ok('normal untracked still flagged beside unpublished');

// Empty full inventory must NOT mark all nodes missing
const emptyInv = {
  activeFile: { fileKey: pack.componentsFileKey },
  componentsInventory: {
    fileKey: pack.componentsFileKey,
    source: 'bridge-full',
    coverage: 'all-pages',
    sets: [],
    components: [],
  },
};
const emptyAudit = auditLive({ pack, snapshot: emptyInv });
const nodeMissing = emptyAudit.liveDrifts.filter((d) => d.ruleId === 'node-missing-in-file');
if (nodeMissing.length) bad(`empty inventory false-positived node-missing (${nodeMissing.length})`);
else ok('empty inventory does not false-positive node-missing');

// --- apply-monitor-api patch markers ---
const patch = fs.readFileSync(path.join(ROOT, 'scripts', 'apply-monitor-api.mjs'), 'utf8');
for (const needle of [
  'monitorApiVersion: 3',
  'libraryInventories',
  'refreshAllConnectedInventories',
  'refreshLibrarySyncInventory',
]) {
  if (!patch.includes(needle)) bad(`apply-monitor-api missing ${needle}`);
  else ok(`patch contains ${needle}`);
}

console.log(failed ? `\n${failed} failure(s)` : '\nAll QA checks passed');
process.exit(failed ? 1 : 0);
