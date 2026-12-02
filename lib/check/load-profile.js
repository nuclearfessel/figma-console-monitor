/**
 * Load a design-system Check! profile (DS-agnostic).
 * Active profile: CHECK_PROFILE env, or shared/active-check-profile.json, or simple-ds fixture.
 */
const fs = require('fs');
const path = require('path');

const MONITOR_ROOT = path.resolve(__dirname, '..', '..');

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function resolveDsRoot(profile, opts = {}) {
  if (opts.dsRoot && fs.existsSync(opts.dsRoot)) return path.resolve(opts.dsRoot);
  for (const envName of profile.dsRoot?.env || []) {
    const v = process.env[envName];
    if (v && fs.existsSync(v)) return path.resolve(v);
  }
  const sibling = profile.dsRoot?.sibling;
  if (sibling) {
    const candidate = path.resolve(MONITOR_ROOT, '..', sibling);
    if (fs.existsSync(candidate)) return candidate;
  }
  if (typeof profile.dsRoot === 'string' && fs.existsSync(profile.dsRoot)) {
    return path.resolve(profile.dsRoot);
  }
  return null;
}

function resolveProfilePath(explicit) {
  if (explicit) {
    const p = path.isAbsolute(explicit) ? explicit : path.resolve(MONITOR_ROOT, explicit);
    if (!fs.existsSync(p)) throw new Error(`Check profile not found: ${p}`);
    return p;
  }
  if (process.env.CHECK_PROFILE) {
    const p = path.isAbsolute(process.env.CHECK_PROFILE)
      ? process.env.CHECK_PROFILE
      : path.resolve(MONITOR_ROOT, process.env.CHECK_PROFILE);
    if (!fs.existsSync(p)) throw new Error(`CHECK_PROFILE not found: ${p}`);
    return p;
  }
  const activeCandidates = [];
  try {
    const { effectiveMonitorRoot } = require('../pack-store');
    activeCandidates.push(path.join(effectiveMonitorRoot(), 'shared', 'active-check-profile.json'));
  } catch {
    // pack-store optional
  }
  activeCandidates.push(path.join(MONITOR_ROOT, 'shared', 'active-check-profile.json'));
  for (const active of activeCandidates) {
    try {
      if (!fs.existsSync(active)) continue;
      const pointer = readJson(active);
      const rel = pointer.profile || pointer.path;
      if (!rel) continue;
      if (path.isAbsolute(rel) && fs.existsSync(rel)) return rel;
      const roots = [MONITOR_ROOT];
      try {
        const { effectiveMonitorRoot } = require('../pack-store');
        const w = effectiveMonitorRoot();
        if (w && path.resolve(w) !== path.resolve(MONITOR_ROOT)) roots.unshift(w);
      } catch {
        // ignore
      }
      for (const root of roots) {
        const p = path.resolve(root, rel);
        if (fs.existsSync(p)) return p;
      }
    } catch {
      // try next
    }
  }
  return path.join(MONITOR_ROOT, 'shared', 'profiles', 'simple-ds.check.json');
}

function libraryById(profile, id) {
  return (profile.libraries || []).find((l) => l.id === id) || null;
}

function fileKeyForLibrary(profile, libraryId) {
  return libraryById(profile, libraryId)?.fileKey || null;
}

/**
 * @returns {{ profile, profilePath, dsRoot, monitorRoot }}
 */
function loadCheckProfile(opts = {}) {
  const profilePath = resolveProfilePath(opts.profilePath || opts.profile);
  const profile = readJson(profilePath);
  const dsRoot = resolveDsRoot(profile, opts);
  if (!dsRoot) {
    throw new Error(
      `Design-system root not found for profile "${profile.id || profilePath}". ` +
        `Set DS_ROOT / SIMPLE_DS_ROOT or place the sibling repo next to the monitor.`
    );
  }
  return {
    profile: {
      ...profile,
      _resolved: {
        profilePath,
        dsRoot,
        contractsDir: path.join(dsRoot, profile.paths?.contracts || 'src/contracts'),
        componentsDir: path.join(dsRoot, profile.paths?.components || 'src/components'),
        snapshotPath: path.join(dsRoot, profile.paths?.snapshot || 'src/system/system-status.snapshot.json'),
        figmaResultsPath: path.join(
          dsRoot,
          profile.paths?.figmaResults || '.tmp/figma-system-status.json'
        ),
        guidelinesDir: path.join(dsRoot, profile.paths?.guidelines || 'src/guidelines'),
      },
    },
    profilePath,
    dsRoot,
    monitorRoot: MONITOR_ROOT,
  };
}

module.exports = {
  MONITOR_ROOT,
  loadCheckProfile,
  resolveProfilePath,
  resolveDsRoot,
  libraryById,
  fileKeyForLibrary,
  readJson,
};
