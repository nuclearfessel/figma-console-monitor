/**
 * Design-system Check! profile registry + active selection.
 * Auto mode: Bridge activeFile.fileKey → matching profile.
 * Locked mode: Settings picker holds the profile until unlocked.
 */
const fs = require('fs');
const path = require('path');
const { MONITOR_ROOT, readJson } = require('./load-profile');

function writableRoot() {
  try {
    return require('../pack-store').effectiveMonitorRoot();
  } catch {
    return MONITOR_ROOT;
  }
}

const PROFILES_DIR = path.join(MONITOR_ROOT, 'shared', 'profiles');
/** Install-tree default (may be read-only inside app.asar). */
const ACTIVE_PATH_INSTALL = path.join(MONITOR_ROOT, 'shared', 'active-check-profile.json');
const PACKS_DIR = path.join(MONITOR_ROOT, 'shared', 'packs');

/** Writable active pointer — portable must not write into asar. */
function activePointerPath() {
  const live = path.join(writableRoot(), 'shared', 'active-check-profile.json');
  if (path.resolve(writableRoot()) !== path.resolve(MONITOR_ROOT)) return live;
  // Dev checkout: prefer repo file; still allow userData override if present.
  if (fs.existsSync(live) && !fs.existsSync(ACTIVE_PATH_INSTALL)) return live;
  return ACTIVE_PATH_INSTALL;
}

function activePackPath(profileId) {
  const live = path.join(writableRoot(), 'shared', 'packs', profileId, 'system-status.json');
  if (fs.existsSync(live)) return live;
  return path.join(PACKS_DIR, profileId, 'system-status.json');
}

function canonicalPackPath() {
  const live = path.join(writableRoot(), 'shared', 'system-status.json');
  if (fs.existsSync(live)) return live;
  return path.join(MONITOR_ROOT, 'shared', 'system-status.json');
}

/** @deprecated use activePointerPath() — kept for tests that import ACTIVE_PATH */
const ACTIVE_PATH = ACTIVE_PATH_INSTALL;

function listProfileFiles() {
  if (!fs.existsSync(PROFILES_DIR)) return [];
  return fs
    .readdirSync(PROFILES_DIR)
    .filter((f) => f.endsWith('.check.json'))
    .map((f) => path.join(PROFILES_DIR, f))
    .sort();
}

/**
 * @returns {Array<{ id: string, name: string, profilePath: string, relativePath: string, fileKeys: string[], libraries: object[] }>}
 */
function listProfiles() {
  const out = [];
  for (const profilePath of listProfileFiles()) {
    try {
      const raw = readJson(profilePath);
      const id = String(raw.id || path.basename(profilePath, '.check.json'));
      const fileKeys = [
        ...new Set(
          (raw.libraries || [])
            .map((l) => l.fileKey)
            .filter((k) => typeof k === 'string' && k.length > 0)
        ),
      ];
      out.push({
        id,
        name: raw.name || id,
        profilePath,
        relativePath: path.relative(MONITOR_ROOT, profilePath).replace(/\\/g, '/'),
        fileKeys,
        libraries: raw.libraries || [],
        fixture: !!raw.fixture,
      });
    } catch {
      // skip bad profile
    }
  }
  return out;
}

/** fileKey → profileId (contracted library keys only). */
function fileKeyIndex(profiles = listProfiles()) {
  const map = new Map();
  for (const p of profiles) {
    for (const key of p.fileKeys) {
      if (!map.has(key)) map.set(key, p.id);
    }
  }
  return map;
}

function resolveProfileIdForFileKey(fileKey, profiles = listProfiles()) {
  if (!fileKey) return null;
  return fileKeyIndex(profiles).get(fileKey) || null;
}

function getActiveState() {
  const profiles = listProfiles();
  let mode = 'auto';
  let profileRel = null;
  let profileId = null;
  try {
    const candidates = [
      path.join(writableRoot(), 'shared', 'active-check-profile.json'),
      ACTIVE_PATH_INSTALL,
    ];
    const seen = new Set();
    for (const candidate of candidates) {
      const key = path.resolve(candidate);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!fs.existsSync(candidate)) continue;
      const pointer = readJson(candidate);
      mode = pointer.mode === 'locked' ? 'locked' : 'auto';
      profileRel = pointer.profile || pointer.path || null;
      profileId = pointer.profileId || null;
      break;
    }
  } catch {
    // defaults
  }

  if (!profileId && profileRel) {
    const abs = path.isAbsolute(profileRel) ? profileRel : path.resolve(MONITOR_ROOT, profileRel);
    const hit = profiles.find((p) => path.resolve(p.profilePath) === path.resolve(abs));
    profileId = hit?.id || null;
  }
  if (!profileId && profiles.length) {
    profileId = profiles.find((p) => p.id === 'simple-ds')?.id || profiles[0].id;
  }

  const active = profiles.find((p) => p.id === profileId) || profiles[0] || null;
  return {
    mode,
    profileId: active?.id || null,
    profile: active,
    profiles,
  };
}

function writeActivePointer({ profileId, mode, relativePath }) {
  const payload = {
    profile: relativePath,
    profileId,
    mode: mode === 'locked' ? 'locked' : 'auto',
    note:
      'mode=auto switches from Bridge fileKey; mode=locked holds Settings picker until Auto is chosen again.',
  };
  const dest = activePointerPath();
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, JSON.stringify(payload, null, 2) + '\n');
  } catch (err) {
    // Asar / read-only install tree: fall back to userData even in odd roots.
    const fallback = path.join(
      process.env.FIGMA_CONSOLE_MONITOR_USERDATA ||
        path.join(process.env.APPDATA || '', 'figma-console-monitor'),
      'shared',
      'active-check-profile.json'
    );
    if (!fallback || path.resolve(fallback) === path.resolve(dest)) throw err;
    fs.mkdirSync(path.dirname(fallback), { recursive: true });
    fs.writeFileSync(fallback, JSON.stringify(payload, null, 2) + '\n');
  }
  return payload;
}

/** Copy packs/{id}/system-status.json → shared/system-status.json (+ android mirror when present). */
function mirrorActivePack(profileId) {
  const src = activePackPath(profileId);
  if (!fs.existsSync(src)) return { mirrored: false, reason: 'pack-missing' };
  const raw = fs.readFileSync(src, 'utf8');
  const root = writableRoot();
  const dests = [
    path.join(root, 'shared', 'system-status.json'),
  ];
  if (profileId === 'simple-ds') {
    dests.push(path.join(root, 'shared', 'simple-ds-system-status.json'));
  }
  // Dev checkout only — never write into asar / bare userData.
  if (fs.existsSync(path.join(MONITOR_ROOT, 'android')) && !String(MONITOR_ROOT).includes('app.asar')) {
    dests.push(
      path.join(MONITOR_ROOT, 'shared', 'system-status.json'),
      path.join(MONITOR_ROOT, 'android', 'app', 'src', 'main', 'assets', 'system-status.json')
    );
    if (profileId === 'simple-ds') {
      dests.push(
        path.join(MONITOR_ROOT, 'shared', 'simple-ds-system-status.json'),
        path.join(MONITOR_ROOT, 'android', 'app', 'src', 'main', 'assets', 'simple-ds-system-status.json')
      );
    }
  }
  for (const dest of dests) {
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, raw);
    } catch {
      // skip read-only targets (asar)
    }
  }
  return { mirrored: true, src, dests };
}

/**
 * Activate a profile by id. Optionally set mode (auto|locked).
 */
function setActiveProfile(profileId, opts = {}) {
  const profiles = listProfiles();
  const hit = profiles.find((p) => p.id === profileId);
  if (!hit) throw new Error(`Unknown design-system profile: ${profileId}`);
  const mode = opts.mode === 'locked' ? 'locked' : opts.mode === 'auto' ? 'auto' : getActiveState().mode;
  writeActivePointer({
    profileId: hit.id,
    mode,
    relativePath: hit.relativePath,
  });
  const mirror = mirrorActivePack(hit.id);
  return { ok: true, profileId: hit.id, name: hit.name, mode, mirror };
}

/**
 * If mode is auto and fileKey maps to another profile, switch + mirror pack.
 * @returns {{ switched: boolean, profileId: string|null, reason?: string, name?: string }}
 */
function maybeAutoSwitch(fileKey) {
  const state = getActiveState();
  if (state.mode === 'locked') {
    return { switched: false, profileId: state.profileId, reason: 'locked' };
  }
  if (!fileKey) {
    return { switched: false, profileId: state.profileId, reason: 'no-file' };
  }
  const nextId = resolveProfileIdForFileKey(fileKey, state.profiles);
  if (!nextId) {
    return { switched: false, profileId: state.profileId, reason: 'unmapped-file' };
  }
  if (nextId === state.profileId) {
    return { switched: false, profileId: state.profileId, reason: 'already-active' };
  }
  const result = setActiveProfile(nextId, { mode: 'auto' });
  return {
    switched: true,
    profileId: result.profileId,
    name: result.name,
    reason: 'fileKey-match',
  };
}

function designSystemInfo() {
  const state = getActiveState();
  return {
    mode: state.mode,
    activeProfileId: state.profileId,
    activeName: state.profile?.name || state.profileId,
    profiles: state.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      fileKeys: p.fileKeys,
      fixture: p.fixture,
    })),
  };
}

module.exports = {
  PROFILES_DIR,
  PACKS_DIR,
  ACTIVE_PATH,
  ACTIVE_PATH_INSTALL,
  activePointerPath,
  listProfiles,
  fileKeyIndex,
  resolveProfileIdForFileKey,
  getActiveState,
  setActiveProfile,
  maybeAutoSwitch,
  mirrorActivePack,
  activePackPath,
  canonicalPackPath,
  designSystemInfo,
};
