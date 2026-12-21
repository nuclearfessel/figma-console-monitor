/**
 * QA: pack integrity + live-audit / library-sync regression checks.
 */
import { createRequire } from 'module';
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const { auditLive } = require('../lib/live-audit.js');
const {
  profileFromPack,
  librariesFromPack,
  dependencyEdges,
  extractTokenVariables,
} = require('../lib/ds-profile.js');
const {
  publicStatus,
  blankPublicStatus,
  liveImplication,
  orderedAreaCards,
  normalizeLanes,
} = require('../lib/system-status.js');
const { loadCheckProfile } = require('../lib/check/load-profile.js');
const { runCheck } = require('../lib/check/run.js');
const {
  listProfiles,
  resolveProfileIdForFileKey,
  maybeAutoSwitch,
  setActiveProfile,
  setAutoMode,
  clearActiveProfile,
  getActiveState,
  designSystemInfo,
  activePackPath,
  ensureBridgeObservedProfiles,
} = require('../lib/check/registry.js');

let failed = 0;
function ok(msg) {
  console.log(`PASS  ${msg}`);
}
function bad(msg) {
  failed += 1;
  console.error(`FAIL  ${msg}`);
}

const packPath = path.join(ROOT, 'shared', 'system-status.json');
const fixtureAlias = path.join(ROOT, 'shared', 'simple-ds-system-status.json');
const androidPack = path.join(
  ROOT,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'system-status.json'
);
if (!fs.existsSync(packPath)) bad('shared/system-status.json missing');
else ok('canonical system-status.json present');
if (!fs.existsSync(fixtureAlias)) bad('fixture alias simple-ds-system-status.json missing');
else ok('SDS fixture alias present');

const pack = JSON.parse(fs.readFileSync(packPath, 'utf8'));
const packA = JSON.parse(fs.readFileSync(androidPack, 'utf8'));
const packFixture = JSON.parse(fs.readFileSync(fixtureAlias, 'utf8'));

// --- Pack integrity ---
if (!pack.source) bad('pack.source missing');
else ok('pack.source present');
if (/Simple DS code/i.test(pack.purpose || '') && !/fixture/i.test(pack.purpose || '')) {
  bad('pack.purpose still reads as SDS-only product');
} else ok('pack.purpose is DS-neutral / fixture-labeled');
if (!Array.isArray(pack.libraries) || pack.libraries.length < 2) bad('pack.libraries missing/short');
else ok(`pack.libraries (${pack.libraries.length})`);
if (JSON.stringify(pack.libraries) !== JSON.stringify(packFixture.libraries)) {
  bad('fixture alias libraries != canonical pack');
} else ok('fixture alias matches canonical libraries');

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

// --- MCP 2.5+ library-flagged DTCG tokens must not false-missing against Foundations ---
{
  const extracted = extractTokenVariables({
    $extensions: { 'figma-console-mcp': { mcpVersion: '2.5.1', figmaFileKey: 'found' } },
    color: {
      $extensions: { 'figma-console-mcp': { library: true, collectionId: 'libcol', originalName: 'Palette' } },
      blue: {
        $type: 'color',
        $value: '#00f',
        $extensions: { 'figma-console-mcp': { variableId: 'VariableID:lib:1', collectionId: 'libcol' } },
      },
    },
    local: {
      $extensions: { 'figma-console-mcp': { collectionId: 'localcol', originalName: 'Local' } },
      ink: {
        $type: 'color',
        $value: '#000',
        $extensions: { 'figma-console-mcp': { variableId: 'VariableID:local:1', collectionId: 'localcol' } },
      },
    },
  });
  const libVar = extracted.variables.find((v) => v.variableId === 'VariableID:lib:1');
  const localVar = extracted.variables.find((v) => v.variableId === 'VariableID:local:1');
  if (!libVar?.library) bad('MCP 2.5 library-flagged token should set library=true');
  else ok('extractTokenVariables marks library tokens');
  if (localVar?.library) bad('local token should not be library-flagged');
  else ok('extractTokenVariables keeps local tokens local');
  if (extracted.mcpVersion !== '2.5.1') bad(`expected mcpVersion 2.5.1, got ${extracted.mcpVersion}`);
  else ok('extractTokenVariables reads mcpVersion');
}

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

// Key-match: consumer binds VariableID:<40-hex-key>/… while publisher inventory
// stores local VariableID:n:m + key — must not false-flag upstream-var-missing.
{
  const libKey = 'a'.repeat(40);
  const keySnap = {
    ...snap,
    libraryInventories: {
      AAA: {
        fileKey: 'AAA',
        unpublishedCount: 0,
        variables: [
          { id: 'VariableID:1:195', key: libKey, name: 'color/bg' },
          { id: 'VariableID:1:196', key: 'b'.repeat(40), name: 'color/fg' },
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
            variables: [
              { key: libKey, name: 'color/bg' },
              { key: 'b'.repeat(40), name: 'color/fg' },
            ],
          },
        ],
      },
    },
    libraryUsage: {
      DDD: {
        variableIds: [`VariableID:${libKey}/1:10`, `VariableID:${'b'.repeat(40)}/1:11`],
        variableKeys: [libKey, 'b'.repeat(40)],
      },
    },
  };
  const keyLive = auditLive({ pack: multi, snapshot: keySnap });
  const missing = keyLive.liveDrifts.filter((d) => d.ruleId === 'upstream-var-missing');
  if (missing.length) bad(`key-matched library vars false-flagged upstream-var-missing (${missing.length})`);
  else ok('upstream-var-missing skipped when library keys match');
}

// Legs must include libraries
const badLegs = live.liveDrifts.filter(
  (d) => d.area === 'Libraries' && !(d.legs || []).includes('libraries')
);
if (badLegs.length) bad('Libraries drifts missing libraries leg');
else ok('libraries leg present');

// --- publicStatus wiring ---
try {
  const loaded = loadCheckProfile({});
  if (loaded.profile?.id !== 'simple-ds') bad(`expected simple-ds profile, got ${loaded.profile?.id}`);
  else ok(`check profile loaded (${loaded.profile.id})`);
  const checkResult = runCheck({ writePack: true });
  if (!checkResult.lanes || checkResult.lanes.accessibility == null) {
    bad('runCheck should emit accessibility lane');
  } else ok(`runCheck accessibility=${checkResult.lanes.accessibility}`);
  if (!checkResult.summary?.areaOrder?.includes('Patterns')) {
    bad('runCheck pack should include Patterns from profile');
  } else ok('runCheck pack areas follow profile (Patterns)');
  const profiles = listProfiles();
  if (!profiles.some((p) => p.id === 'simple-ds')) bad('registry missing simple-ds profile');
  else ok(`profile registry (${profiles.length})`);
  // Use the fixture profile's own keys — never the active mirrored pack (may be another DS).
  const sdsProfile = profiles.find((p) => p.id === 'simple-ds');
  const sdsKey = sdsProfile?.fileKeys?.find((k) => k) || null;
  const mapped = resolveProfileIdForFileKey(sdsKey);
  if (mapped !== 'simple-ds') bad(`fileKey ${sdsKey} should map to simple-ds, got ${mapped}`);
  else ok('fileKey → simple-ds profile map');
  if (!fs.existsSync(activePackPath('simple-ds'))) {
    bad('per-profile pack missing at shared/packs/simple-ds/system-status.json');
  } else ok('per-profile pack written');
  setActiveProfile('simple-ds', { mode: 'locked' });
  const locked = maybeAutoSwitch(sdsKey);
  if (locked.switched) bad('auto-switch should no-op while locked');
  else ok('locked mode blocks auto-switch');
  setActiveProfile('simple-ds', { mode: 'auto' });
  if (getActiveState().mode !== 'auto') bad('failed to restore auto mode');
  else ok('auto mode restored');

  // Product / unnamed Figma files must NOT become Monitor systems.
  const productKey = 'ProductUserFlowFileKeyNotADs';
  const observed = ensureBridgeObservedProfiles({
    activeFile: { fileKey: productKey, fileName: 'TimeIt - Product user flow' },
    connectedFiles: [{ fileKey: productKey, fileName: 'TimeIt - Product user flow' }],
  });
  if (observed.created?.length) {
    bad(`Bridge must not create profiles for product files (${observed.created.join(', ')})`);
  } else ok('Bridge does not create profiles for product / non-DS files');
  const productId = resolveProfileIdForFileKey(productKey);
  if (productId) bad(`product fileKey must not map to a profile (got ${productId})`);
  else ok('product fileKey stays unmapped');

  // Bridge gate: product file clears active system; picker empty; board blank.
  setActiveProfile('simple-ds', { mode: 'auto' });
  const clearedObs = maybeAutoSwitch(productKey);
  if (!clearedObs.switched || clearedObs.profileId != null) {
    bad(`product file should clear active system (got ${JSON.stringify(clearedObs)})`);
  } else ok('auto mode clears active system on product / non-DS file');
  if (getActiveState().profileId) bad('active pointer should be null after product clear');
  else ok('active pointer cleared after product file');
  const productSnap = {
    bridgeConnected: true,
    activeFile: { fileKey: productKey, fileName: 'TimeIt - Product user flow' },
    connectedFiles: [{ fileKey: productKey, fileName: 'TimeIt - Product user flow', isActive: true }],
  };
  const productInfo = designSystemInfo(productSnap);
  if (productInfo.activeProfileId || (productInfo.profiles || []).length) {
    bad('picker must be empty when Bridge is only on a product file');
  } else ok('picker empty for product-only Bridge');
  const blankStatus = blankPublicStatus(productSnap);
  if (!blankStatus.blank || blankStatus.ok) bad('blankPublicStatus should be blank + not ok');
  else ok('blankPublicStatus for product Bridge context');

  // Mapped library file → that system active and listed.
  const libSnap = {
    bridgeConnected: true,
    activeFile: { fileKey: sdsKey, fileName: 'Simple DS Components' },
    connectedFiles: [{ fileKey: sdsKey, fileName: 'Simple DS Components', isActive: true }],
  };
  maybeAutoSwitch(sdsKey);
  const libInfo = designSystemInfo(libSnap);
  if (libInfo.activeProfileId !== 'simple-ds') {
    bad(`mapped library should activate simple-ds (got ${libInfo.activeProfileId})`);
  } else if (!(libInfo.profiles || []).some((p) => p.id === 'simple-ds')) {
    bad('picker should list simple-ds when its library is open');
  } else ok('mapped library activates and lists simple-ds');

  // Bridge absent → blank picker.
  const offlineInfo = designSystemInfo({ bridgeConnected: false });
  if (offlineInfo.activeProfileId || (offlineInfo.profiles || []).length) {
    bad('picker must be empty when Bridge is offline');
  } else ok('picker empty when Bridge offline');
  const noLiveInfo = designSystemInfo({
    bridgeConnected: true,
    activeFile: { fileKey: sdsKey, fileName: 'Simple DS Components' },
    connectedFiles: [],
  });
  if (noLiveInfo.activeProfileId || (noLiveInfo.profiles || []).length) {
    bad('picker must be empty when no live Bridge files remain');
  } else ok('picker empty when no live connected files remain');
  const noLiveBlank = blankPublicStatus({
    bridgeConnected: true,
    activeFile: { fileKey: sdsKey, fileName: 'Simple DS Components' },
    connectedFiles: [],
  });
  if (noLiveBlank.implication?.title !== 'Nothing connected via Desktop Bridge') {
    bad(`no live files should use Nothing connected copy (got ${noLiveBlank.implication?.title})`);
  } else ok('no live files → Nothing connected via Desktop Bridge');
  clearActiveProfile({ mode: 'auto' });
  const noFile = maybeAutoSwitch(null);
  if (noFile.profileId != null) bad('no-file should leave active null');
  else ok('no-file stays blank');

  // Locked preference retained in pointer; board blank when not on that library.
  setActiveProfile('simple-ds', { mode: 'locked' });
  maybeAutoSwitch(productKey); // must not clear locked preference
  if (getActiveState().profileId !== 'simple-ds' || getActiveState().mode !== 'locked') {
    bad('locked preference must survive product file');
  } else ok('locked preference retained on product file');
  const lockedBlank = designSystemInfo(productSnap);
  if (lockedBlank.activeProfileId) {
    bad('locked system must not fill board when Bridge is not on its library');
  } else ok('locked + product file → blank board display');
  const lockedLib = designSystemInfo(libSnap);
  if (lockedLib.activeProfileId !== 'simple-ds') {
    bad('locked system should surface when its library is open again');
  } else ok('locked system surfaces when its library returns');
  // Disconnecting Bridge on a library must drop it from the pulldown, Auto on or off.
  const otherProfile = profiles.find((p) => p.id !== 'simple-ds' && !p.hideFromPicker && p.fileKeys?.length);
  const otherKey = otherProfile?.fileKeys?.[0] || null;
  if (otherKey) {
    const bothSnap = {
      bridgeConnected: true,
      activeFile: { fileKey: sdsKey, fileName: 'Simple DS Components' },
      connectedFiles: [
        { fileKey: sdsKey, fileName: 'Simple DS Components', isActive: true },
        { fileKey: otherKey, fileName: otherProfile.name, isActive: false },
      ],
    };
    setActiveProfile('simple-ds', { mode: 'locked' });
    const bothLocked = designSystemInfo(bothSnap);
    const bothIds = (bothLocked.profiles || []).map((p) => p.id).sort();
    if (!bothIds.includes('simple-ds') || !bothIds.includes(otherProfile.id)) {
      bad(`locked picker should list both connected libraries (got ${bothIds.join(',')})`);
    } else ok('locked picker lists every Bridge-connected library system');
    const afterDisconnect = designSystemInfo({
      bridgeConnected: true,
      activeFile: { fileKey: otherKey, fileName: otherProfile.name },
      connectedFiles: [{ fileKey: otherKey, fileName: otherProfile.name, isActive: true }],
    });
    const leftIds = (afterDisconnect.profiles || []).map((p) => p.id);
    if (leftIds.includes('simple-ds')) {
      bad('disconnected library must leave the pulldown even while Auto is off');
    } else if (!leftIds.includes(otherProfile.id)) {
      bad(`remaining connected library should stay in pulldown (got ${leftIds.join(',')})`);
    } else ok('locked: disconnecting a library removes it from the pulldown');
    setActiveProfile('simple-ds', { mode: 'auto' });
    maybeAutoSwitch(sdsKey);
    const autoBoth = designSystemInfo(bothSnap);
    if (!(autoBoth.profiles || []).some((p) => p.id === 'simple-ds')) {
      bad('auto picker should list connected simple-ds library');
    }
    const autoGone = designSystemInfo({
      bridgeConnected: true,
      activeFile: { fileKey: otherKey, fileName: otherProfile.name },
      connectedFiles: [{ fileKey: otherKey, fileName: otherProfile.name, isActive: true }],
    });
    if ((autoGone.profiles || []).some((p) => p.id === 'simple-ds')) {
      bad('auto: disconnected library must leave the pulldown');
    } else ok('auto: disconnecting a library removes it from the pulldown');
    // MCP can keep activeFile on the closed plugin during its grace period.
    const staleActive = designSystemInfo({
      bridgeConnected: true,
      activeFile: { fileKey: sdsKey, fileName: 'Simple DS Components' },
      connectedFiles: [{ fileKey: otherKey, fileName: otherProfile.name, isActive: true }],
    });
    const staleIds = (staleActive.profiles || []).map((p) => p.id);
    if (staleIds.includes('simple-ds')) {
      bad('stale activeFile must not keep a disconnected library in the pulldown');
    } else if (!staleIds.includes(otherProfile.id)) {
      bad(`remaining live library should stay listed (got ${staleIds.join(',')})`);
    } else ok('stale activeFile does not keep a closed Bridge library in the pulldown');
  } else {
    ok('skip multi-system disconnect picker (no second Check! profile)');
  }
  // Unlocking Auto must write mode=auto, then follow the open Bridge library.
  setActiveProfile('simple-ds', { mode: 'locked' });
  if (getActiveState().mode !== 'locked') bad('setup lock before Auto unlock');
  setAutoMode();
  if (getActiveState().mode !== 'auto') bad('setAutoMode should write mode=auto while locked');
  else ok('setAutoMode unlocks Auto');
  maybeAutoSwitch(sdsKey);
  const unlocked = designSystemInfo(libSnap);
  if (unlocked.mode !== 'auto') {
    bad(`after unlock, designSystemInfo should be auto (got ${unlocked.mode})`);
  } else if (unlocked.activeProfileId !== 'simple-ds') {
    bad(`after unlock, Auto should follow open library (got ${unlocked.activeProfileId})`);
  } else ok('unlock Auto follows the open Bridge library');

  // Shipped Check! fixture keys still resolve (no Bridge stub required).
  const fixtureKey = 'QaBridgeObservedFileKey999';
  const fixtureId = resolveProfileIdForFileKey(fixtureKey);
  if (!fixtureId) bad('shipped qa-observed-system fixture should still map');
  else ok(`shipped Check! profile maps fixture key → ${fixtureId}`);
  // Always remirror the Simple DS fixture pack before the rest of the suite.
  setActiveProfile('simple-ds', { mode: 'auto' });
} catch (err) {
  bad(`generalized Check! / registry failed: ${err.message}`);
}

const status = publicStatus(pack, snap);
if (!status.ok) bad('publicStatus not ok');
else ok('publicStatus ok');
if (!Array.isArray(status.liveDrifts)) bad('publicStatus.liveDrifts missing');
else ok(`publicStatus.liveDrifts (${status.liveDrifts.length})`);
if (!Array.isArray(status.areas) || !status.areas.length) {
  bad('publicStatus.areas should list pack areas with surfaces');
} else ok(`publicStatus.areas (${status.areas.length}: ${status.areas.map((a) => a.name).join(', ')})`);
if (!status.lanes || status.lanes.accessibility == null) {
  bad('publicStatus.lanes.accessibility chip missing');
} else ok(`publicStatus.lanes.accessibility = ${status.lanes.accessibility}`);
const lanesNorm = normalizeLanes({ lanes: { contracts: 'pass' } }, []);
if (lanesNorm.accessibility !== 'not-run') {
  bad(`normalizeLanes should default accessibility to not-run, got ${lanesNorm.accessibility}`);
} else ok('normalizeLanes defaults accessibility to not-run');
if (status.areas.some((a) => a.name === 'Forms' || a.name === 'Sections')) {
  bad('area cards should not invent legacy Forms/Sections when pack uses Patterns/Recipes');
} else ok('area cards follow pack areas (no legacy Forms/Sections invent)');
const threeOnly = orderedAreaCards({
  byArea: {
    Foundations: { total: 2, agreeCount: 2, driftCount: 0 },
    Components: { total: 3, agreeCount: 3, driftCount: 0 },
    Guidelines: { total: 1, agreeCount: 1, driftCount: 0 },
  },
  areaOrder: ['Foundations', 'Components', 'Guidelines'],
});
if (threeOnly.length !== 3 || threeOnly.map((a) => a.name).join() !== 'Foundations,Components,Guidelines') {
  bad(`orderedAreaCards should shrink to pack areas, got ${threeOnly.map((a) => a.name).join()}`);
} else ok('orderedAreaCards shrinks to 3 when pack has 3 areas');

const implIdle = liveImplication(pack, null);
if (implIdle.level !== 'idle') bad(`expected idle implication, got ${implIdle.level}`);
else ok('implication idle without file');

const implCompEmpty = liveImplication(pack, {
  activeFile: { fileKey: pack.componentsFileKey, fileName: 'Simple DS - Components', currentPage: 'Inputs' },
  selection: { nodes: [] },
});
if (implCompEmpty.level !== 'watch') {
  bad(`Components with empty selection should be watch, got ${implCompEmpty.level}`);
} else ok('Components empty selection → library in scope (watch)');
if (implCompEmpty.title !== 'Components library is open') {
  bad(`Components empty selection title got "${implCompEmpty.title}"`);
} else ok('Components empty selection title');
if (!/contracted Components library/i.test(implCompEmpty.meaning || '')) {
  bad('Components empty selection meaning should name contracted library');
} else ok('Components empty selection meaning wording');

const implFoundCover = liveImplication(pack, {
  activeFile: { fileKey: pack.foundationsFileKey, fileName: 'Simple DS - Foundations', currentPage: 'Cover' },
  selection: { nodes: [] },
});
if (implFoundCover.level !== 'watch') {
  bad(`Foundations Cover page should be watch, got ${implFoundCover.level}`);
} else ok('Foundations unmapped page → library in scope (watch)');
if (implFoundCover.title !== 'Foundations library is open') {
  bad(`Foundations Cover title got "${implFoundCover.title}"`);
} else ok('Foundations unmapped page title');

const implFoundColor = liveImplication(pack, {
  activeFile: { fileKey: pack.foundationsFileKey, fileName: 'Simple DS - Foundations', currentPage: 'Color' },
  selection: { nodes: [] },
});
if (implFoundColor.title !== 'You’re on a tracked surface') {
  bad(`Foundations Color page title got "${implFoundColor.title}"`);
} else ok('Foundations Color page → tracked surface');
if (!/Color/i.test(implFoundColor.where || '')) {
  bad('Foundations Color where should name Color surface(s)');
} else ok('Foundations Color where names Color surface(s)');

const implFoundIcons = liveImplication(pack, {
  activeFile: { fileKey: pack.foundationsFileKey, fileName: 'Simple DS - Foundations', currentPage: 'Icons' },
  selection: { nodes: [] },
});
if (implFoundIcons.title !== 'You’re on a tracked surface') {
  bad(`Foundations Icons page title got "${implFoundIcons.title}"`);
} else ok('Foundations Icons page → tracked surface');
if (!/Iconography/i.test(implFoundIcons.where || '')) {
  bad('Foundations Icons where should name Iconography');
} else ok('Foundations Icons where → Iconography');
if (!/Stroke/i.test(implFoundIcons.where || '')) {
  ok('Foundations Icons does not pull in Stroke & icon');
} else bad('Foundations Icons where should not include Stroke & icon');

const implFoundIconSel = liveImplication(pack, {
  activeFile: { fileKey: pack.foundationsFileKey, fileName: 'Simple DS - Foundations', currentPage: 'Icons' },
  selection: { nodes: [{ id: '1:2', name: 'arrow-right' }] },
});
if (implFoundIconSel.level === 'untracked') {
  bad('Selecting an icon on Foundations Icons must not be untracked');
} else ok('Foundations Icons glyph selection stays tracked');
if (!/Iconography/i.test(implFoundIconSel.where || '')) {
  bad('Foundations Icons glyph selection where should name Iconography');
} else ok('Foundations Icons glyph selection → Iconography');

const implCompMiss = liveImplication(pack, {
  activeFile: { fileKey: pack.componentsFileKey, fileName: 'Simple DS - Components' },
  selection: { nodes: [{ id: '9:9', name: 'ScratchFrame' }] },
});
if (implCompMiss.level !== 'untracked') {
  bad(`unmatched Components selection should be untracked, got ${implCompMiss.level}`);
} else ok('unmatched Components selection → untracked');
if (!/ScratchFrame/.test(implCompMiss.summary || '')) {
  bad('unmatched selection summary should name the selection');
} else ok('unmatched Components selection names the node');

const implFoundMiss = liveImplication(pack, {
  activeFile: { fileKey: pack.foundationsFileKey, fileName: 'Simple DS - Foundations', currentPage: 'Cover' },
  selection: { nodes: [{ id: '9:9', name: 'ScratchFrame' }] },
});
if (implFoundMiss.level !== 'untracked') {
  bad(`unmatched Foundations selection on unmapped page should be untracked, got ${implFoundMiss.level}`);
} else ok('unmatched Foundations selection on unmapped page → untracked');

// --- Untracked component still works ---
const compSnap = {
  activeFile: { fileKey: pack.componentsFileKey, fileName: 'Components' },
  componentsInventory: {
    fileKey: pack.componentsFileKey,
    source: 'bridge-full',
    coverage: 'all-pages',
    sets: [{ id: '999:1', name: 'BrandNewThing', page: 'Forms', variants: [], propDefs: {} }],
    components: [],
  },
};
const cAudit = auditLive({ pack, snapshot: compSnap });
const untracked = cAudit.liveDrifts.filter((d) => d.ruleId === 'untracked-component');
if (!untracked.length) bad('untracked-component not detected');
else ok('untracked-component still works');
if (untracked[0]?.page !== 'Forms') bad(`untracked page expected Forms, got ${untracked[0]?.page}`);
else ok('untracked drift carries inventory page');
if (untracked[0]?.fileKey !== pack.componentsFileKey) bad('untracked drift missing fileKey');
else ok('untracked drift carries fileKey');

const { dismissKey } = require('../lib/live-audit.js');
const dismissedKey = dismissKey(pack.componentsFileKey, '999:1', null);
const dismissedAudit = auditLive({
  pack,
  snapshot: compSnap,
  dismissedUntracked: new Set([dismissedKey]),
});
const dismissedStill = dismissedAudit.liveDrifts.filter((d) => d.ruleId === 'untracked-component');
if (dismissedStill.some((d) => d.nodeId === '999:1')) bad('dismissed nodeId still untracked');
else ok('dismissed nodeId omitted from untracked');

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

// A Check! profile (lanes/paths only — no file keys) must overlay the pack profile,
// never replace it. Regression: replacing it dropped componentsFileKeys and threw,
// leaving System Status empty.
try {
  const overlay = auditLive({
    pack,
    snapshot: emptyInv,
    profile: { id: 'qa-overlay', lanes: { docs: { enabled: false }, storybookLinks: { enabled: false } }, paths: {} },
  });
  if (!overlay.ok) bad('auditLive with a Check! profile returned not-ok');
  else if (!(overlay.profile.componentsFileKeys || []).includes(pack.componentsFileKey)) {
    bad('Check! profile overlay lost the pack componentsFileKeys');
  } else ok('Check! profile overlays (not replaces) the pack-derived profile');
} catch (err) {
  bad(`auditLive threw with a Check! profile: ${err && err.message}`);
}

// --- apply-monitor-api patch markers ---
const patch = fs.readFileSync(path.join(ROOT, 'scripts', 'apply-monitor-api.mjs'), 'utf8');
for (const needle of [
  'monitorApiVersion: 5',
  'libraryInventories',
  'refreshAllConnectedInventories',
  'refreshLibrarySyncInventory',
  'page: pageName || null',
  'walk = (n, pageName)',
  'FIGMA_CONSOLE_MONITOR_FILE_ACTIVITY',
  'FIGMA_CONSOLE_MONITOR_ACTIVE_ON_DOC',
  '__fcmReportFileActivity',
  '/monitor/active',
  'targetLocked: this._targetLocked',
]) {
  if (!patch.includes(needle)) bad(`apply-monitor-api missing ${needle}`);
  else ok(`patch contains ${needle}`);
}
for (const gone of ['enqueueAgentCommand', '/monitor/commands', 'agentCommandPending']) {
  if (patch.includes(gone)) bad(`apply-monitor-api still has ${gone}`);
  else ok(`apply-monitor-api free of ${gone}`);
}

const fg = fs.readFileSync(path.join(ROOT, 'lib', 'figma-foreground.js'), 'utf8');
for (const needle of ['matchConnectedFile', 'startForegroundWatcher', 'GetForegroundWindow']) {
  if (!fg.includes(needle)) bad(`figma-foreground missing ${needle}`);
  else ok(`figma-foreground contains ${needle}`);
}
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
for (const needle of ['followForegroundFigmaFile', 'os-foreground', '/monitor/active']) {
  if (!mainSrc.includes(needle)) bad(`main.js missing ${needle}`);
  else ok(`main.js contains ${needle}`);
}
if (/snap\.targetLocked\) return/.test(mainSrc)) {
  bad('main.js still bails on targetLocked (designer focus must win)');
} else {
  ok('main.js does not skip OS follow when targetLocked');
}
if (!patch.includes("followReason !== 'os-foreground'")) {
  bad('apply-monitor-api missing os-foreground lock bypass');
} else {
  ok('apply-monitor-api lets os-foreground clear agent pins');
}

const { matchConnectedFile } = require('../lib/figma-foreground.js');
const fgFiles = [
  { fileKey: 'comp', fileName: 'Simple DS - Components' },
  { fileKey: 'found', fileName: 'Simple DS - Foundations' },
];
const hitComp = matchConnectedFile('Simple DS - Components – Figma', fgFiles);
if (hitComp?.fileKey !== 'comp') bad(`matchConnectedFile Components got ${hitComp?.fileKey}`);
else ok('matchConnectedFile picks Components from Figma window title');
const hitFound = matchConnectedFile('Simple DS - Foundations - Figma', fgFiles);
if (hitFound?.fileKey !== 'found') bad(`matchConnectedFile Foundations got ${hitFound?.fileKey}`);
else ok('matchConnectedFile picks Foundations from Figma window title');
if (matchConnectedFile('Chrome - Google', fgFiles)) bad('matchConnectedFile matched non-Figma title');
else ok('matchConnectedFile ignores non-Figma titles');

// dismissed-untracked store helpers
const dismissedMod = require('../lib/dismissed-untracked.js');
const tmpDismiss = path.join(ROOT, '.tmp-qa-dismissed-untracked.json');
try {
  dismissedMod.clearDismissed(tmpDismiss);
  const after = dismissedMod.dismissUntracked(tmpDismiss, [
    { fileKey: 'fk', nodeId: '1:2', name: 'X' },
  ]);
  if (!after.includes('fk::1:2')) bad('dismissUntracked did not store fileKey::nodeId');
  else ok('dismissUntracked persists fileKey::nodeId');
  const loaded = dismissedMod.loadDismissedSet(tmpDismiss);
  if (!loaded.has('fk::1:2')) bad('loadDismissedSet missing key');
  else ok('loadDismissedSet reads persisted keys');
  dismissedMod.dismissUntracked(tmpDismiss, [{ nodeId: '9:9', name: 'Solo' }]);
  const loaded2 = dismissedMod.loadDismissedSet(tmpDismiss);
  if (loaded2.has('node::9:9') || loaded2.has('name:Solo')) {
    bad('dismiss without fileKey must not store name/node-only keys');
  } else ok('dismiss without fileKey skips unstable keys');

  // Legacy name-scoped keys must not silence a newly published component node
  fs.writeFileSync(
    tmpDismiss,
    JSON.stringify({
      updatedAt: new Date().toISOString(),
      items: [
        'name:BrandNewThing',
        `${pack.componentsFileKey}::name:BrandNewThing`,
        'node::999:1',
      ],
    })
  );
  const legacySet = dismissedMod.loadDismissedSet(tmpDismiss);
  if (legacySet.size !== 0) bad('sanitize should drop name/node-only dismiss keys');
  else ok('legacy name dismiss keys sanitized on load');
  const nameSilenceAudit = auditLive({
    pack,
    snapshot: compSnap,
    dismissedUntracked: new Set(['name:BrandNewThing', `${pack.componentsFileKey}::name:BrandNewThing`]),
  });
  const nameStill = nameSilenceAudit.liveDrifts.filter((d) => d.ruleId === 'untracked-component');
  if (!nameStill.some((d) => d.nodeId === '999:1')) {
    bad('name-scoped dismiss must not hide a new published component node');
  } else ok('name-scoped dismiss no longer hides new nodes');
} finally {
  try { fs.unlinkSync(tmpDismiss); } catch {}
}

// Live catalog — stale pack.surfaces must not hide contracts that exist on disk
{
  const { loadLiveCatalog } = require('../lib/live-surfaces.js');
  const tmpDs = path.join(ROOT, '.tmp-qa-live-catalog-ds');
  try {
    fs.rmSync(tmpDs, { recursive: true, force: true });
    fs.mkdirSync(path.join(tmpDs, 'src', 'contracts'), { recursive: true });
    fs.mkdirSync(path.join(tmpDs, 'src', 'system'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDs, 'src', 'contracts', 'BrandNewLive.contract.json'),
      JSON.stringify(
        {
          name: 'BrandNewLive',
          figma: {
            source: 'figma',
            fileKey: pack.componentsFileKey,
            nodeId: '777:1',
          },
          storybook: { title: 'Components/BrandNewLive' },
          props: [],
        },
        null,
        2
      )
    );
    const live = loadLiveCatalog({ dsRoot: tmpDs });
    if (!live.ok) bad(`loadLiveCatalog failed: ${live.error}`);
    else ok('loadLiveCatalog builds from DS contracts');
    const hit = (live.surfaces || []).find((s) => s.name === 'BrandNewLive' && s.nodeId === '777:1');
    if (!hit) bad('live catalog missing BrandNewLive contract surface');
    else ok('live catalog includes new contract not in pack');

    const stalePack = {
      ...pack,
      source: tmpDs,
      surfaces: (pack.surfaces || []).filter((s) => s.name !== 'BrandNewLive'),
      summary: { total: 0, byArea: {}, areaOrder: [], drifts: [] },
    };
    if ((stalePack.surfaces || []).some((s) => s.name === 'BrandNewLive')) {
      bad('stale pack fixture unexpectedly contains BrandNewLive');
    } else ok('stale pack omits BrandNewLive surfaces');

    const snap = {
      activeFile: {
        fileKey: pack.componentsFileKey,
        fileName: 'Components',
        currentPage: 'Forms',
      },
      selection: { nodes: [{ id: '777:1', name: 'BrandNewLive' }] },
    };
    const imp = liveImplication(live, snap);
    if (imp.level === 'untracked' || !/BrandNewLive/i.test(imp.where || '')) {
      bad(`liveImplication should track BrandNewLive, got ${imp.level} ${imp.title}`);
    } else ok('liveImplication tracks contract absent from pack.surfaces');

    const status = publicStatus(stalePack, snap);
    const compArea = (status.areas || []).find((a) => a.name === 'Components');
    if (!status.ok || !compArea || compArea.total < 1) {
      bad('publicStatus from stale pack should rebuild live Components surfaces');
    } else ok('publicStatus rebuilds live catalog over stale pack');
    if (status.implication?.level === 'untracked') {
      bad('publicStatus must not report untracked for live contract');
    } else ok('publicStatus does not untrack live contract');
  } finally {
    try {
      fs.rmSync(tmpDs, { recursive: true, force: true });
    } catch {}
  }
}

// Wrong-file componentsInventory must not drive Components node-missing
{
  const { pickComponentsInventory } = require('../lib/live-audit.js');
  const foundationsKey = pack.foundationsFileKey;
  const componentsKey = pack.componentsFileKey;
  const wrongSnap = {
    activeFile: { fileKey: componentsKey, fileName: 'Components' },
    componentsInventory: {
      fileKey: foundationsKey,
      source: 'bridge-full',
      sets: [{ id: 'icon:1', name: 'Zap', page: 'Icons', variants: [], propDefs: {} }],
      components: [],
    },
    componentInventories: {
      [foundationsKey]: {
        fileKey: foundationsKey,
        sets: [{ id: 'icon:1', name: 'Zap', page: 'Icons', variants: [], propDefs: {} }],
        components: [],
      },
    },
  };
  const prof = profileFromPack(pack);
  const picked = pickComponentsInventory(wrongSnap, prof);
  if (picked && picked.fileKey === foundationsKey) {
    bad('pickComponentsInventory accepted Foundations inventory for Components audit');
  } else ok('pickComponentsInventory rejects wrong-file inventory');

  const rightSnap = {
    ...wrongSnap,
    componentInventories: {
      ...wrongSnap.componentInventories,
      [componentsKey]: {
        fileKey: componentsKey,
        sets: [{ id: 'acc:1', name: 'Accordion', page: 'Components', variants: [], propDefs: {} }],
        components: [],
      },
    },
  };
  const pickedRight = pickComponentsInventory(rightSnap, prof);
  if (pickedRight?.fileKey !== componentsKey || pickedRight?.sets?.[0]?.name !== 'Accordion') {
    bad('pickComponentsInventory should prefer Components map entry');
  } else ok('pickComponentsInventory prefers Components file map');

  const wrongAudit = auditLive({ pack, snapshot: wrongSnap });
  const falseMissing = wrongAudit.liveDrifts.filter((d) => d.ruleId === 'node-missing-in-file');
  if (falseMissing.length) {
    bad(`wrong-file inventory caused ${falseMissing.length} node-missing false positives`);
  } else ok('wrong-file inventory does not false-positive node-missing');

  // Real monitor snap: must pick Components map even if active tab is Foundations
  try {
    const real = JSON.parse(fs.readFileSync(path.join(ROOT, '.tmp-monitor-snap.json'), 'utf8'));
    if (real?.componentInventories?.[componentsKey]) {
      const realPick = pickComponentsInventory(real, prof);
      if (realPick?.fileKey !== componentsKey) {
        bad(`real snap pick got ${realPick?.fileKey}, want Components`);
      } else ok('real snap picks Components inventory from map');
    }
  } catch {
    // optional when snap file absent
  }
}

// --- fix-live-drifts: real repairs, no dismiss ---
const { fixLiveDrifts } = require('../lib/fix-live-drifts.js');
const tmpDs = path.join(ROOT, '.tmp-qa-fix-ds');
try {
  fs.rmSync(tmpDs, { recursive: true, force: true });
  fs.mkdirSync(path.join(tmpDs, 'src', 'contracts'), { recursive: true });
  const contractFile = path.join(tmpDs, 'src', 'contracts', 'Widget.contract.json');
  fs.writeFileSync(
    contractFile,
    JSON.stringify(
      {
        name: 'Widget',
        figma: { source: 'figma', fileKey: 'comp-key', nodeId: 'OLD:1' },
        storybook: { title: 'Wrong/Widget' },
        props: [
          { name: 'size', values: ['sm'], bindings: { figma: { pairWith: 'size' } } },
          { name: 'extra', bindings: { figma: {} } },
        ],
      },
      null,
      2
    )
  );
  const inv = {
    fileKey: 'comp-key',
    sets: [
      {
        id: 'NEW:9',
        name: 'Widget',
        page: 'Forms',
        propDefs: { size: { type: 'VARIANT', variantOptions: ['sm', 'lg'] } },
        variants: [{ id: 'v1', name: 'size=sm' }, { id: 'v2', name: 'size=lg' }],
      },
    ],
    components: [],
  };
  const fixResult = fixLiveDrifts({
    dsRoot: tmpDs,
    inventory: inv,
    fileKey: 'comp-key',
    drifts: [
      { name: 'Widget', ruleId: 'node-missing-in-file', nodeId: 'OLD:1' },
      { name: 'Widget', ruleId: 'storybook-title' },
      { name: 'Widget', ruleId: 'unbound-props' },
      { name: 'Widget', ruleId: 'variant-not-in-contract' },
      { name: 'Widget', ruleId: 'code-component-gap' },
      { name: 'Widget', ruleId: 'docs-stories-gap' },
      { name: 'Lib', ruleId: 'publisher-unpublished' },
      { name: 'X', ruleId: 'untracked-component' },
    ],
  });
  const fixedRules = new Set(fixResult.repaired.map((r) => r.ruleId));
  for (const need of [
    'node-missing-in-file',
    'storybook-title',
    'unbound-props',
    'variant-not-in-contract',
    'code-component-gap',
    'docs-stories-gap',
  ]) {
    if (!fixedRules.has(need)) bad(`fixLiveDrifts missing repair for ${need}`);
    else ok(`fixLiveDrifts repaired ${need}`);
  }
  const updated = JSON.parse(fs.readFileSync(contractFile, 'utf8'));
  if (updated.figma.nodeId !== 'NEW:9') bad(`nodeId not retargeted (${updated.figma.nodeId})`);
  else ok('fixLiveDrifts retargeted nodeId');
  if (updated.storybook.title !== 'Components/Widget') bad('storybook title not fixed');
  else ok('fixLiveDrifts storybook title');
  if (!updated.props.find((p) => p.name === 'size')?.values?.includes('lg')) {
    bad('variant values not appended');
  } else ok('fixLiveDrifts appended variant values');
  const extra = updated.props.find((p) => p.name === 'extra');
  if (!(extra?.bindings?.figma?.omit || extra?.bindings?.figma?.pairWith)) {
    bad('unbound prop not bound/omitted');
  } else ok('fixLiveDrifts unbound props');
  if (!fs.existsSync(path.join(tmpDs, 'src', 'components', 'Widget', 'Widget.tsx'))) {
    bad('tsx stub missing');
  } else ok('fixLiveDrifts created tsx stub');
  if (!fs.existsSync(path.join(tmpDs, 'src', 'components', 'Widget', 'Widget.stories.tsx'))) {
    bad('stories stub missing');
  } else ok('fixLiveDrifts created stories stub');
  if (!fixResult.failed.some((f) => f.ruleId === 'publisher-unpublished')) {
    bad('Figma-only rule should fail, not fake-repair');
  } else ok('fixLiveDrifts leaves Figma-only as failed');
  if (!fixResult.failed.some((f) => f.ruleId === 'untracked-component')) {
    bad('untracked should not use Fix path');
  } else ok('fixLiveDrifts rejects untracked (Clear only)');

  // Re-audit: node-missing / storybook / code / stories gaps should be gone for Widget
  const miniPack = {
    ...pack,
    source: tmpDs,
    componentsFileKey: 'comp-key',
    foundationsFileKey: pack.foundationsFileKey,
    surfaces: [],
    libraries: pack.libraries || [],
  };
  const after = auditLive({
    pack: miniPack,
    snapshot: {
      activeFile: { fileKey: 'comp-key', fileName: 'Components' },
      componentsInventory: inv,
    },
  });
  const widgetDrifts = after.liveDrifts.filter((d) => d.name === 'Widget');
  const stillBad = widgetDrifts.filter((d) =>
    [
      'node-missing-in-file',
      'storybook-title',
      'code-component-gap',
      'docs-stories-gap',
      'unbound-props',
      'variant-not-in-contract',
    ].includes(d.ruleId)
  );
  if (stillBad.length) {
    bad(`re-audit still has ${stillBad.map((d) => d.ruleId).join(', ')}`);
  } else ok('re-audit Widget repairs cleared without dismiss');
} finally {
  try { fs.rmSync(tmpDs, { recursive: true, force: true }); } catch {}
}

// --- shared version bump scheme ---
{
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'bump-shared-version.mjs'), '--self-test'], {
    encoding: 'utf8',
  });
  if (r.status !== 0) bad(`bump-shared-version self-test failed: ${r.stderr || r.stdout}`);
  else ok('bump-shared-version self-test');
  const ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  if (!/^\d+\.\d+\.\d+$/.test(ver)) bad(`package.json version weird: ${ver}`);
  else ok(`package.json version ${ver}`);
}

// --- phone LAN relay Clear / Fix + dismissals on /system-status ---
{
  const { LanRelay } = require('../lib/lan-relay.js');
  const http = require('http');
  const dismissedMod = require('../lib/dismissed-untracked.js');
  const { publicStatus, loadPack } = require('../lib/system-status.js');
  const tmpDismiss = path.join(ROOT, '.tmp-qa-phone-dismissed.json');
  dismissedMod.clearDismissed(tmpDismiss);

  let dismissCalls = 0;
  let fixCalls = 0;
  // LanRelay requires tokens ≥ 16 chars (same rule as production pairing).
  const qaToken = 'qa-live-audit-token';
  const relay = new LanRelay({
    port: 19323,
    token: qaToken,
    getUpstream: () => null,
    getSystemStatus: (snapshot) =>
      publicStatus(loadPack(), snapshot, {
        dismissedUntracked: dismissedMod.loadDismissedSet(tmpDismiss),
      }),
    dismissUntracked: (entries) => {
      dismissCalls += 1;
      const items = dismissedMod.dismissUntracked(tmpDismiss, entries || []);
      return { ok: true, count: items.length, items };
    },
    fixLiveDrifts: async (payload) => {
      fixCalls += 1;
      return {
        ok: true,
        repaired: (payload.drifts || []).map((d) => ({ name: d.name, ruleId: d.ruleId })),
        failed: [],
        status: publicStatus(loadPack(), null, {
          dismissedUntracked: dismissedMod.loadDismissedSet(tmpDismiss),
        }),
      };
    },
  });

  function req(method, urlPath, body) {
    return new Promise((resolve, reject) => {
      const data = body ? Buffer.from(JSON.stringify(body)) : null;
      const r = http.request(
        {
          hostname: '127.0.0.1',
          port: 19323,
          path: urlPath,
          method,
          headers: {
            Authorization: `Bearer ${qaToken}`,
            ...(data
              ? { 'Content-Type': 'application/json', 'Content-Length': data.length }
              : {}),
          },
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let json = null;
            try {
              json = JSON.parse(text);
            } catch {}
            resolve({ status: res.statusCode, json, text });
          });
        }
      );
      r.on('error', reject);
      if (data) r.write(data);
      r.end();
    });
  }

  await relay.start();
  try {
    const status1 = await req('GET', '/system-status');
    if (status1.status !== 200 || !status1.json?.phoneActions?.clearUntracked) {
      bad('system-status missing phoneActions.clearUntracked');
    } else ok('system-status advertises phoneActions');

    const cleared = await req('POST', '/system-status/dismiss-untracked', {
      entries: [{ fileKey: 'fk', nodeId: '1:2', name: 'Ghost' }],
    });
    if (cleared.status !== 200 || !cleared.json?.ok || dismissCalls !== 1) {
      bad('dismiss-untracked POST failed');
    } else ok('dismiss-untracked POST works');
    if (!cleared.json?.status) bad('dismiss response missing status');
    else ok('dismiss response includes refreshed status');

    const fixed = await req('POST', '/system-status/fix-live-drifts', {
      drifts: [{ ruleId: 'code-path-gap', name: 'Widget', area: 'Components' }],
    });
    if (fixed.status !== 200 || fixCalls !== 1 || !(fixed.json?.repaired || []).length) {
      bad('fix-live-drifts POST failed');
    } else ok('fix-live-drifts POST works');

    const unauthorized = await new Promise((resolve, reject) => {
      const r = http.request(
        {
          hostname: '127.0.0.1',
          port: 19323,
          path: '/system-status/dismiss-untracked',
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': 2 },
        },
        (res) => {
          resolve(res.statusCode);
          res.resume();
        }
      );
      r.on('error', reject);
      r.write('{}');
      r.end();
    });
    if (unauthorized !== 401) bad(`expected 401 without token, got ${unauthorized}`);
    else ok('phone actions require bearer token');
  } finally {
    await relay.stop();
    try {
      fs.unlinkSync(tmpDismiss);
    } catch {}
  }
}

// --- Monitor agent command line removed ---
{
  for (const [label, p] of [
    ['agent-bridge.js', path.join(ROOT, 'lib', 'agent-bridge.js')],
    ['agent-bridge-server.js', path.join(ROOT, 'lib', 'agent-bridge-server.js')],
    ['agent-adapters/', path.join(ROOT, 'lib', 'agent-adapters')],
    ['apply-monitor-command-tools.mjs', path.join(ROOT, 'scripts', 'apply-monitor-command-tools.mjs')],
    ['run-monitor-command-agent.mjs', path.join(ROOT, 'scripts', 'run-monitor-command-agent.mjs')],
    ['monitor-agent-commands.md', path.join(ROOT, 'docs', 'monitor-agent-commands.md')],
    ['monitor-agent-commands skill', path.join(ROOT, '.cursor', 'skills', 'monitor-agent-commands')],
    ['monitor-command-drain rule', path.join(ROOT, '.cursor', 'rules', 'monitor-command-drain.mdc')],
  ]) {
    if (fs.existsSync(p)) bad(`should be removed: ${label}`);
    else ok(`removed ${label}`);
  }

  const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  for (const needle of ['createAgentBridge', 'agent-command:send', 'AGENT_BRIDGE_PORT']) {
    if (mainSrc.includes(needle)) bad(`main.js still has ${needle}`);
    else ok(`main.js free of ${needle}`);
  }

  const rendererSrc = fs.readFileSync(path.join(ROOT, 'renderer.js'), 'utf8');
  for (const needle of ['agent-command-row', 'agent-runtime-select', 'sendAgentCommand']) {
    if (rendererSrc.includes(needle)) bad(`renderer still has ${needle}`);
    else ok(`renderer free of ${needle}`);
  }

  const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const needle of ['agent-command-row', 'agent-runtime-select', 'btn-agent-command-send']) {
    if (htmlSrc.includes(needle)) bad(`index.html still has ${needle}`);
    else ok(`index.html free of ${needle}`);
  }
  if (!htmlSrc.includes('ds-profile-select')) bad('index.html missing system switcher');
  else ok('index.html keeps system switcher');
}

console.log(failed ? `\n${failed} failure(s)` : '\nAll QA checks passed');
process.exit(failed ? 1 : 0);
