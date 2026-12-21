/**
 * Live contracted surface catalog — DS contracts + Check! profile areas.
 * The status pack/asar JSON is only a bootstrap hint (libraries, last source path).
 */
const fs = require('fs');
const path = require('path');
const {
  MONITOR_ROOT,
  loadCheckProfile,
  resolveDsRoot,
  readJson,
  fileKeyForLibrary,
} = require('./check/load-profile');
const { loadContracts: loadContractsFromDir } = require('./check/lanes');
const { buildSurfacesFromProfile, summarize } = require('./check/build-pack');

/** @type {string|null} */
let rememberedDsRoot = null;

function tipPath() {
  try {
    const { effectiveMonitorRoot, isAsarPath, installMonitorRoot } = require('./pack-store');
    const root = effectiveMonitorRoot();
    // Never write tips into the install/checkout tree (pollutes the repo).
    if (root && path.resolve(root) !== path.resolve(installMonitorRoot())) {
      return path.join(root, 'live-ds-root.json');
    }
    if (isAsarPath(installMonitorRoot()) && process.env.APPDATA) {
      return path.join(process.env.APPDATA, 'figma-console-monitor', 'live-ds-root.json');
    }
    if (process.env.FIGMA_CONSOLE_MONITOR_USERDATA) {
      return path.join(process.env.FIGMA_CONSOLE_MONITOR_USERDATA, 'live-ds-root.json');
    }
    if (process.env.APPDATA) {
      return path.join(process.env.APPDATA, 'figma-console-monitor', 'live-ds-root.json');
    }
  } catch {
    // ignore
  }
  return null;
}

function rememberDsRoot(dir) {
  if (dir && typeof dir === 'string' && fs.existsSync(dir)) {
    rememberedDsRoot = path.resolve(dir);
    try {
      const tip = tipPath();
      if (tip) {
        fs.mkdirSync(path.dirname(tip), { recursive: true });
        fs.writeFileSync(
          tip,
          JSON.stringify({ dsRoot: rememberedDsRoot, updatedAt: new Date().toISOString() }, null, 2)
        );
      }
    } catch {
      // userData optional
    }
  }
  return rememberedDsRoot;
}

function readRememberedDsRoot() {
  if (rememberedDsRoot && fs.existsSync(rememberedDsRoot)) return rememberedDsRoot;
  try {
    const tip = tipPath();
    if (tip && fs.existsSync(tip)) {
      const raw = JSON.parse(fs.readFileSync(tip, 'utf8'));
      if (raw?.dsRoot && fs.existsSync(raw.dsRoot)) {
        rememberedDsRoot = path.resolve(raw.dsRoot);
        return rememberedDsRoot;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/** Bootstrap pack for library keys / last source — never trusted for surface inventory. */
function readSeedPack() {
  try {
    const { readPackRaw } = require('./pack-store');
    const raw = readPackRaw();
    if (raw) return raw;
  } catch {
    // ignore
  }
  for (const file of [
    path.join(MONITOR_ROOT, 'shared', 'system-status.json'),
    path.join(MONITOR_ROOT, 'shared', 'simple-ds-system-status.json'),
  ]) {
    try {
      if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      // try next
    }
  }
  return null;
}

function resolveLiveDsRoot(opts = {}) {
  if (opts.dsRoot && fs.existsSync(opts.dsRoot)) {
    return rememberDsRoot(opts.dsRoot);
  }

  // Prefer the active Check! profile's sibling/env — never let a stale tip from
  // another system (e.g. simple-ds) override Do-It Suite when that profile is active.
  try {
    const { resolveProfilePath, resolveDsRoot, readJson } = require('./check/load-profile');
    const profilePath = resolveProfilePath(opts.profilePath || opts.profile);
    const profile = readJson(profilePath);
    const fromProfile = resolveDsRoot(profile, {});
    if (fromProfile && fs.existsSync(fromProfile)) {
      return rememberDsRoot(fromProfile);
    }
  } catch {
    // profile path / sibling may be unavailable under asar
  }

  const seed = opts.seedPack || readSeedPack();
  if (seed?.source && fs.existsSync(seed.source)) {
    return rememberDsRoot(seed.source);
  }
  const remembered = readRememberedDsRoot();
  if (remembered) return remembered;

  for (const envName of ['DS_ROOT', 'SIMPLE_DS_ROOT', 'DOIT_SUITE_DS_ROOT']) {
    const v = process.env[envName];
    if (v && fs.existsSync(v)) return rememberDsRoot(v);
  }

  // Last-resort sibling — only when no active profile/seed/tip resolved.
  const sibling = path.resolve(MONITOR_ROOT, '..', 'simple-ds');
  if (fs.existsSync(sibling)) return rememberDsRoot(sibling);

  return null;
}

function loadActiveCheckProfile(opts = {}) {
  const dsRoot = resolveLiveDsRoot(opts);
  try {
    // Do not pass a foreign dsRoot into loadCheckProfile when the active profile
    // already resolved its own sibling — resolveLiveDsRoot now prefers the profile.
    return loadCheckProfile({
      profilePath: opts.profilePath,
      dsRoot: dsRoot || undefined,
    });
  } catch (err) {
    // Profile JSON still readable from install tree even when dsRoot missing
    try {
      const { resolveProfilePath } = require('./check/load-profile');
      const profilePath = resolveProfilePath(opts.profilePath);
      const profile = readJson(profilePath);
      const resolved = dsRoot || resolveDsRoot(profile, opts);
      if (!resolved) throw err;
      return {
        profile: {
          ...profile,
          _resolved: {
            profilePath,
            dsRoot: resolved,
            contractsDir: path.join(resolved, profile.paths?.contracts || 'src/contracts'),
            componentsDir: path.join(resolved, profile.paths?.components || 'src/components'),
            snapshotPath: path.join(
              resolved,
              profile.paths?.snapshot || 'src/system/system-status.snapshot.json'
            ),
            figmaResultsPath: path.join(
              resolved,
              profile.paths?.figmaResults || '.tmp/figma-system-status.json'
            ),
            guidelinesDir: path.join(resolved, profile.paths?.guidelines || 'src/guidelines'),
          },
        },
        profilePath,
        dsRoot: resolved,
        monitorRoot: MONITOR_ROOT,
      };
    } catch {
      throw err;
    }
  }
}

function readDsSnapshot(snapshotPath) {
  if (!snapshotPath || !fs.existsSync(snapshotPath)) return null;
  try {
    return readJson(snapshotPath);
  } catch {
    return null;
  }
}

/**
 * Overlay live-audit drifts onto surface check rows so implication/area cards
 * reflect Bridge + disk, not a frozen pack.
 */
function applyLiveDriftsToSurfaces(surfaces, liveDrifts) {
  if (!liveDrifts?.length) return surfaces;
  const byNode = new Map();
  const byName = new Map();
  for (const d of liveDrifts) {
    if (d.nodeId) byNode.set(d.nodeId, d);
    if (d.name) byName.set(String(d.name).toLowerCase(), d);
  }
  return surfaces.map((s) => {
    const hit = (s.nodeId && byNode.get(s.nodeId)) || byName.get(String(s.name || '').toLowerCase());
    if (!hit) return s;
    const checks = [
      ...(s.checks || []),
      {
        id: `live:${hit.ruleId || 'drift'}`,
        label: hit.ruleId || 'Live drift',
        status: 'Drift',
        detail: hit.summary || '',
      },
    ];
    return { ...s, checks, agrees: false };
  });
}

/**
 * Build the live status catalog used by System Status / phones.
 * Pack seed supplies libraries only when profile load needs a hint — surfaces always from DS.
 */
function loadLiveCatalog(opts = {}) {
  const seed = opts.seedPack || readSeedPack();
  let loaded;
  try {
    loaded = loadActiveCheckProfile({ ...opts, seedPack: seed });
  } catch (err) {
    return {
      ok: false,
      live: true,
      error: String(err && err.message ? err.message : err),
      source: null,
      surfaces: [],
      libraries: seed?.libraries || [],
      lanes: seed?.lanes || {},
      summary: { total: 0, agreeCount: 0, driftCount: 0, byArea: {}, areaOrder: [], drifts: [] },
      purpose:
        'Catch drift between Figma design and code/Storybook/docs — live from the design-system repo and Bridge.',
    };
  }

  const { profile, dsRoot } = loaded;
  const contractsDir = profile._resolved.contractsDir;
  const contracts = loadContractsFromDir(contractsDir);
  const snapshot = readDsSnapshot(profile._resolved.snapshotPath);
  let surfaces = buildSurfacesFromProfile(profile, contracts, snapshot);

  if (opts.liveDrifts) {
    surfaces = applyLiveDriftsToSurfaces(surfaces, opts.liveDrifts);
  }

  const summary = summarize(surfaces, profile.areaOrder || []);
  const foundations = fileKeyForLibrary(profile, 'foundations');
  const components = fileKeyForLibrary(profile, 'components');

  rememberDsRoot(dsRoot);

  let inspection = seed?.inspection || undefined;
  let gapPolicy = seed?.gapPolicy || undefined;
  try {
    const { resolveInspectionFields } = require('./inspection');
    const resolved = resolveInspectionFields({
      dsRoot,
      seed,
      profile,
      monitorRoot: MONITOR_ROOT,
    });
    if (resolved.inspection) inspection = resolved.inspection;
    if (resolved.gapPolicy) gapPolicy = resolved.gapPolicy;
  } catch {
    // inspection optional
  }

  return {
    ok: true,
    live: true,
    generatedAt: new Date().toISOString(),
    checkedAt: snapshot?.generatedAt || new Date().toISOString(),
    source: dsRoot,
    checkProfile: profile.id || null,
    foundationsFileKey: foundations,
    componentsFileKey: components,
    componentStorybookPrefix: profile.componentStorybookPrefix || undefined,
    libraries: profile.libraries || seed?.libraries || [],
    health: profile.health || seed?.health || undefined,
    liveAudit: profile.liveAudit || seed?.liveAudit || undefined,
    lanes: snapshot?.lanes || seed?.lanes || {},
    summary,
    surfaces,
    purpose:
      profile.purpose ||
      'Catch drift between Figma design and code/Storybook/docs — live from the design-system repo and Bridge.',
    fixture: profile.fixture ? profile.id : undefined,
    contractCount: contracts.length,
    inspection,
    gapPolicy,
  };
}

module.exports = {
  rememberDsRoot,
  readRememberedDsRoot,
  readSeedPack,
  resolveLiveDsRoot,
  loadActiveCheckProfile,
  loadLiveCatalog,
  applyLiveDriftsToSurfaces,
};
