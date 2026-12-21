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

function slugifyName(name) {
  const slug = String(name || 'bridge-library')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'bridge-library';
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
        observed: !!raw.observed,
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
      observed: p.observed,
    })),
  };
}

function writeStubProfile({ id, name, fileKey }) {
  const dir = path.join(writableRoot(), 'shared', 'profiles');
  fs.mkdirSync(dir, { recursive: true });
  const profilePath = path.join(dir, `${id}.check.json`);
  if (fs.existsSync(profilePath)) return { wrote: false, profilePath };
  const profile = {
    id,
    name,
    observed: true,
    fixture: false,
    dsRoot: {
      env: ['DS_ROOT'],
      sibling: id,
    },
    paths: {
      contracts: 'src/contracts',
      components: 'src/components',
      snapshot: 'src/system/system-status.snapshot.json',
      figmaResults: '.tmp/figma-system-status.json',
    },
    libraries: [
      {
        id: 'library',
        name,
        fileKey,
        role: 'publisher',
        dependsOn: [],
      },
    ],
    areaOrder: ['Components'],
    areas: [{ id: 'Components', kind: 'contracts', libraryId: 'library' }],
    lanes: {
      contracts: { enabled: true, optional: true },
      lintTokens: { enabled: false },
      docs: { enabled: false },
      storybookLinks: { enabled: false },
      interactions: { enabled: false },
      accessibility: { enabled: false },
      figma: { enabled: true },
    },
    health: {
      foundationsLibraryId: 'library',
      tokensOnly: true,
      required: false,
    },
    purpose: `${name} — observed from Desktop Bridge (stub Check! profile).`,
  };
  fs.writeFileSync(profilePath, JSON.stringify(profile, null, 2) + '\n');
  return { wrote: true, profilePath };
}

function writeStubPack({ id, name, fileKey }) {
  const packDir = path.join(writableRoot(), 'shared', 'packs', id);
  fs.mkdirSync(packDir, { recursive: true });
  const packPath = path.join(packDir, 'system-status.json');
  if (fs.existsSync(packPath)) return { wrote: false, packPath };
  let source = null;
  try {
    const sibling = path.resolve(MONITOR_ROOT, '..', id);
    if (fs.existsSync(sibling)) source = sibling;
  } catch {
    // ignore
  }
  const pack = {
    generatedAt: new Date().toISOString(),
    checkedAt: null,
    source,
    checkProfile: id,
    foundationsFileKey: fileKey,
    componentsFileKey: fileKey,
    libraries: [
      {
        id: 'library',
        name,
        fileKey,
        role: 'publisher',
        dependsOn: [],
      },
    ],
    health: {
      foundationsLibraryId: 'library',
      tokensOnly: true,
      required: false,
    },
    lanes: {
      contracts: 'not-run',
      lintTokens: 'not-run',
      docs: 'not-run',
      storybookLinks: 'not-run',
      interactions: 'not-run',
      accessibility: 'not-run',
      figma: 'not-run',
      consumer: 'not-run',
    },
    summary: {
      total: 0,
      agreeCount: 0,
      driftCount: 0,
      notMirroredCount: 0,
      notCheckedCount: 0,
      byArea: {},
      areaOrder: ['Components'],
      drifts: [],
    },
    surfaces: [],
    purpose: `${name} — Bridge-observed stub pack.`,
  };
  fs.writeFileSync(packPath, JSON.stringify(pack, null, 2) + '\n');
  return { wrote: true, packPath };
}

/**
 * Collect library fileKeys Bridge has in view (active file, connected files, inventories).
 * Any unmapped key becomes a stub Check! profile so Settings / Auto can follow every system.
 */
function collectBridgeLibraryCandidates(snapshot) {
  const candidates = new Map();
  if (!snapshot || typeof snapshot !== 'object') return candidates;

  const add = (fileKey, fileName) => {
    const key = String(fileKey || '').trim();
    if (!key) return;
    const name = String(fileName || '').trim() || key;
    if (!candidates.has(key) || candidates.get(key) === key) {
      candidates.set(key, name);
    }
  };

  const active = snapshot.activeFile;
  if (active?.fileKey) add(active.fileKey, active.fileName || active.name);

  for (const f of snapshot.connectedFiles || []) {
    if (f?.fileKey) add(f.fileKey, f.fileName || f.name);
  }

  for (const bag of [snapshot.libraryInventories, snapshot.componentInventories]) {
    if (!bag || typeof bag !== 'object') continue;
    for (const [k, v] of Object.entries(bag)) {
      add((v && v.fileKey) || k, (v && (v.fileName || v.name)) || k);
    }
  }

  return candidates;
}

/**
 * When Bridge surfaces a library whose fileKey is not on any Check! profile,
 * write a stub profile + pack into the writable root so every system can be
 * selected / auto-followed — not only shipped fixtures like Simple DS.
 * @returns {{ created: string[] }}
 */
function ensureBridgeObservedProfiles(snapshot) {
  const candidates = collectBridgeLibraryCandidates(snapshot);
  if (!candidates.size) return { created: [] };

  const profiles = listProfiles();
  const mapped = fileKeyIndex(profiles);
  const created = [];
  for (const [fileKey, fileName] of candidates) {
    if (mapped.has(fileKey)) continue;
    let id = slugifyName(fileName);
    // Prefer a stable id from fileKey when the name is missing/generic.
    if (!fileName || fileName === fileKey) {
      id = `bridge-${fileKey.slice(0, 12).toLowerCase()}`;
    }
    let n = 2;
    const baseId = id;
    while (profiles.some((p) => p.id === id)) {
      id = `${baseId}-${n++}`;
    }
    const name = fileName && fileName !== fileKey ? fileName : `Figma library ${fileKey.slice(0, 8)}`;
    const profileWrite = writeStubProfile({ id, name, fileKey });
    writeStubPack({ id, name, fileKey });
    if (profileWrite.wrote) created.push(id);
    profiles.push({ id, fileKeys: [fileKey] });
    mapped.set(fileKey, id);
  }
  return { created };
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
  maybeAutoSwitch,
  mirrorActivePack,
  activePackPath,
  canonicalPackPath,
  designSystemInfo,
  ensureBridgeObservedProfiles,
  collectBridgeLibraryCandidates,
};
