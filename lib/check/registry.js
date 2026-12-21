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

/** Install + writable profile dirs (portable writes observed profiles into userData). */
function profileDirs() {
  const dirs = [];
  const w = writableRoot();
  if (w) dirs.push(path.join(w, 'shared', 'profiles'));
  dirs.push(PROFILES_DIR);
  return [...new Set(dirs.map((d) => path.resolve(d)))];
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
  const files = [];
  const seenNames = new Set();
  for (const dir of profileDirs()) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.check.json')) continue;
      // Prefer writable/userData copy when the same filename exists in install tree.
      if (seenNames.has(f)) continue;
      seenNames.add(f);
      files.push(path.join(dir, f));
    }
  }
  return files.sort();
}

/**
 * @returns {Array<{ id: string, name: string, profilePath: string, relativePath: string, fileKeys: string[], libraries: object[], fixture?: boolean, observed?: boolean }>}
 */
function listProfiles() {
  const out = [];
  const seenIds = new Set();
  for (const profilePath of listProfileFiles()) {
    try {
      const raw = readJson(profilePath);
      const id = String(raw.id || path.basename(profilePath, '.check.json'));
      if (seenIds.has(id)) continue;
      // Bridge stubs for product / non-DS files — never offer them as systems.
      if (raw.observed) continue;
      seenIds.add(id);
      const fileKeys = [
        ...new Set(
          (raw.libraries || [])
            .map((l) => l.fileKey)
            .filter((k) => typeof k === 'string' && k.length > 0)
        ),
      ];
      const relBase =
        path.resolve(path.dirname(profilePath)) === path.resolve(PROFILES_DIR)
          ? MONITOR_ROOT
          : writableRoot();
      out.push({
        id,
        name: raw.name || id,
        profilePath,
        relativePath: path.relative(relBase, profilePath).replace(/\\/g, '/'),
        fileKeys,
        libraries: raw.libraries || [],
        fixture: !!raw.fixture,
        hideFromPicker: !!raw.hideFromPicker,
        observed: false,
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
      if (profileId === '' || profileId === undefined) profileId = null;
      break;
    }
  } catch {
    // defaults
  }

  if (!profileId && profileRel) {
    const candidates = path.isAbsolute(profileRel)
      ? [profileRel]
      : [path.resolve(writableRoot(), profileRel), path.resolve(MONITOR_ROOT, profileRel)];
    for (const abs of candidates) {
      const hit = profiles.find((p) => path.resolve(p.profilePath) === path.resolve(abs));
      if (hit) {
        profileId = hit.id;
        break;
      }
    }
  }

  // No default to simple-ds / first profile — blank until Bridge opens a Check! library.
  const active = profileId ? profiles.find((p) => p.id === profileId) || null : null;
  return {
    mode,
    profileId: active?.id || null,
    preferredProfileId: profileId || null,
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

/** Blank mirrored pack so System Status cannot show a stale catalog. */
function clearMirroredPack() {
  const blank = JSON.stringify(
    {
      ok: false,
      blank: true,
      error: 'No design system library open via Desktop Bridge.',
    },
    null,
    2
  ) + '\n';
  const root = writableRoot();
  const dests = [path.join(root, 'shared', 'system-status.json')];
  if (fs.existsSync(path.join(MONITOR_ROOT, 'android')) && !String(MONITOR_ROOT).includes('app.asar')) {
    dests.push(
      path.join(MONITOR_ROOT, 'shared', 'system-status.json'),
      path.join(MONITOR_ROOT, 'android', 'app', 'src', 'main', 'assets', 'system-status.json')
    );
  }
  for (const dest of dests) {
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, blank);
    } catch {
      // skip read-only targets
    }
  }
  return { cleared: true, dests };
}

/**
 * Clear active Check! system (auto mode). Board goes blank until Bridge
 * opens a contracted library again.
 */
function clearActiveProfile(opts = {}) {
  const state = getActiveState();
  const mode = opts.mode === 'locked' ? 'locked' : opts.mode === 'auto' ? 'auto' : state.mode;
  writeActivePointer({
    profileId: null,
    mode,
    relativePath: null,
  });
  clearMirroredPack();
  return { ok: true, profileId: null, mode };
}

/**
 * File keys that currently have an open Desktop Bridge socket.
 * `activeFile` can linger after a plugin close (MCP grace period) — do not
 * treat that stale key as still connected.
 * @returns {Set<string>}
 */
function liveBridgeFileKeys(snapshot) {
  const keys = new Set();
  if (!snapshot?.bridgeConnected) return keys;
  if (Array.isArray(snapshot.connectedFiles)) {
    for (const f of snapshot.connectedFiles) {
      if (f?.fileKey) keys.add(f.fileKey);
    }
    return keys;
  }
  if (snapshot.activeFile?.fileKey) keys.add(snapshot.activeFile.fileKey);
  return keys;
}

/** Active file key only when that file still has Bridge connected. */
function liveActiveFileKey(snapshot) {
  const key = snapshot?.activeFile?.fileKey || null;
  if (!key) return null;
  return liveBridgeFileKeys(snapshot).has(key) ? key : null;
}

/**
 * Check! profile ids whose contracted library fileKeys are live on Bridge.
 * @returns {Set<string>}
 */
function bridgeMappedProfileIds(snapshot, profiles = listProfiles()) {
  const ids = new Set();
  for (const key of liveBridgeFileKeys(snapshot)) {
    const id = resolveProfileIdForFileKey(key, profiles);
    if (id) ids.add(id);
  }
  return ids;
}

/**
 * Profile id that should fill the board right now (Bridge gate).
 * Locked preference is kept in the pointer but only surfaces when Bridge is
 * on that system's contracted library.
 */
function effectiveActiveProfileId(snapshot, state = getActiveState()) {
  if (!snapshot?.bridgeConnected) return null;
  const present = bridgeMappedProfileIds(snapshot, state.profiles);
  if (present.size === 0) return null;

  if (state.mode === 'locked') {
    const preferred = state.profileId || state.preferredProfileId;
    if (preferred && present.has(preferred)) return preferred;
    return null;
  }

  const mappedActive = resolveProfileIdForFileKey(liveActiveFileKey(snapshot), state.profiles);
  return mappedActive || null;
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
  // Keep live-ds-root tip aligned with the profile we just activated so Refresh
  // cannot audit Do-It Suite Figma against simple-ds / timeit_ds tokens.
  try {
    const { loadCheckProfile } = require('./load-profile');
    const { rememberDsRoot } = require('../live-surfaces');
    const loaded = loadCheckProfile({ profilePath: hit.profilePath });
    if (loaded?.dsRoot) rememberDsRoot(loaded.dsRoot);
  } catch {
    // optional — tip write can fail under asar
  }
  return { ok: true, profileId: hit.id, name: hit.name, mode, mirror };
}

/**
 * Unlock Settings Auto. Keeps the current preference id when one exists so
 * maybeAutoSwitch can then follow the open Bridge library.
 */
function setAutoMode() {
  const state = getActiveState();
  if (state.profileId) {
    return setActiveProfile(state.profileId, { mode: 'auto' });
  }
  writeActivePointer({
    profileId: null,
    mode: 'auto',
    relativePath: null,
  });
  return { ok: true, profileId: null, mode: 'auto' };
}

/**
 * If mode is auto and fileKey maps to another profile, switch + mirror pack.
 * Unmapped / missing file clears the active system (blank Monitor).
 * Locked mode never clears the preference and never switches.
 * @returns {{ switched: boolean, profileId: string|null, reason?: string, name?: string }}
 */
function maybeAutoSwitch(fileKey) {
  const state = getActiveState();
  if (state.mode === 'locked') {
    return { switched: false, profileId: state.profileId, reason: 'locked' };
  }
  if (!fileKey) {
    if (state.profileId) {
      clearActiveProfile({ mode: 'auto' });
      return { switched: true, profileId: null, reason: 'cleared-no-file' };
    }
    return { switched: false, profileId: null, reason: 'no-file' };
  }
  const nextId = resolveProfileIdForFileKey(fileKey, state.profiles);
  if (!nextId) {
    if (state.profileId) {
      clearActiveProfile({ mode: 'auto' });
      return { switched: true, profileId: null, reason: 'unmapped-file' };
    }
    return { switched: false, profileId: null, reason: 'unmapped-file' };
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

/**
 * Status-bar picker + active system for UI.
 * @param {object|null} snapshot Desktop Bridge monitor snapshot
 */
function designSystemInfo(snapshot = null) {
  purgeNonDesignSystemProfiles();
  let state = getActiveState();

  // Drop stale pointer ids that no longer exist — do not invent a fallback system.
  if (state.preferredProfileId && !state.profile) {
    try {
      if (state.mode === 'auto') clearActiveProfile({ mode: 'auto' });
      else {
        writeActivePointer({
          profileId: null,
          mode: 'locked',
          relativePath: null,
        });
      }
    } catch {
      // ignore
    }
    state = getActiveState();
  }

  const liveKeys = liveBridgeFileKeys(snapshot);
  if (!snapshot?.bridgeConnected || liveKeys.size === 0) {
    return {
      mode: state.mode,
      activeProfileId: null,
      activeName: null,
      bridgeGated: true,
      profiles: [],
    };
  }

  const presentIds = bridgeMappedProfileIds(snapshot, state.profiles);
  const visible = state.profiles.filter((p) => !p.hideFromPicker && presentIds.has(p.id));
  const activeId = effectiveActiveProfileId(snapshot, state);
  const active = activeId ? state.profiles.find((p) => p.id === activeId) || null : null;

  // Auto: keep pointer aligned with effective active (mirror pack when present).
  if (state.mode === 'auto' && activeId && activeId !== state.profileId) {
    try {
      setActiveProfile(activeId, { mode: 'auto' });
      state = getActiveState();
    } catch {
      // ignore
    }
  }

  return {
    mode: state.mode,
    activeProfileId: activeId,
    activeName: active?.name || null,
    preferredProfileId: state.profileId || state.preferredProfileId || null,
    bridgeGated: true,
    profiles: visible.map((p) => ({
      id: p.id,
      name: p.name,
      fileKeys: p.fileKeys,
      fixture: p.fixture,
      observed: p.observed,
    })),
  };
}

/** Retired / non-DS profiles that must not linger in userData after a rename or cleanup. */
const RETIRED_PROFILE_IDS = new Set(['timeit-ds', 'timeit-product-user-flow']);

function removeWritableProfileAndPack(id) {
  const root = writableRoot();
  if (!root) return false;
  let removed = false;
  const profilePath = path.join(root, 'shared', 'profiles', `${id}.check.json`);
  const packDir = path.join(root, 'shared', 'packs', id);
  try {
    if (fs.existsSync(profilePath)) {
      fs.unlinkSync(profilePath);
      removed = true;
    }
  } catch {
    // ignore
  }
  try {
    if (fs.existsSync(packDir)) {
      fs.rmSync(packDir, { recursive: true, force: true });
      removed = true;
    }
  } catch {
    // ignore
  }
  return removed;
}

/**
 * Drop Bridge stubs (product files, unnamed libraries) and retired DS profiles
 * from the writable root so Settings only lists real Check! design systems.
 * @returns {{ removed: string[] }}
 */
function purgeNonDesignSystemProfiles() {
  const removed = [];
  const root = writableRoot();
  if (!root) return { removed };
  // Never delete Check! profiles from the install / repo tree — only userData.
  if (path.resolve(root) === path.resolve(MONITOR_ROOT)) return { removed };
  const dir = path.join(root, 'shared', 'profiles');
  if (!fs.existsSync(dir)) return { removed };

  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.check.json')) continue;
    const profilePath = path.join(dir, f);
    let raw;
    try {
      raw = readJson(profilePath);
    } catch {
      continue;
    }
    const id = String(raw.id || path.basename(f, '.check.json'));
    if (raw.observed || RETIRED_PROFILE_IDS.has(id)) {
      if (removeWritableProfileAndPack(id)) removed.push(id);
    }
  }
  return { removed };
}

/**
 * Monitor systems come only from Check! profiles (real design systems).
 * Product files, user flows, and other Bridge-connected Figma files are never
 * registered. Existing observed stubs are purged from userData.
 *
 * Kept name: main.js and QA still call this on each Bridge snapshot.
 * @returns {{ created: string[], removed: string[] }}
 */
function ensureBridgeObservedProfiles(_snapshot) {
  const { removed } = purgeNonDesignSystemProfiles();
  return { created: [], removed };
}

module.exports = {
  PROFILES_DIR,
  PACKS_DIR,
  ACTIVE_PATH,
  ACTIVE_PATH_INSTALL,
  activePointerPath,
  profileDirs,
  listProfiles,
  fileKeyIndex,
  resolveProfileIdForFileKey,
  getActiveState,
  setActiveProfile,
  setAutoMode,
  clearActiveProfile,
  clearMirroredPack,
  liveBridgeFileKeys,
  liveActiveFileKey,
  bridgeMappedProfileIds,
  effectiveActiveProfileId,
  maybeAutoSwitch,
  mirrorActivePack,
  activePackPath,
  canonicalPackPath,
  designSystemInfo,
  ensureBridgeObservedProfiles,
  purgeNonDesignSystemProfiles,
};
