/**
 * Writable config root for packaged (portable/asar) runs.
 *
 * Status packs in app.asar are bootstrap hints only (libraries / last source path).
 * Live contracted inventory comes from lib/live-surfaces.js against the DS repo.
 * This module remembers userData paths and can read seed JSON — it does not
 * rebuild pack.surfaces as source of truth.
 */
const fs = require('fs');
const path = require('path');
const { MONITOR_ROOT } = require('./check/load-profile');

/** @type {string|null} */
let writableRootOverride = null;

function installMonitorRoot() {
  return MONITOR_ROOT;
}

function isAsarPath(p = MONITOR_ROOT) {
  return String(p || '').replace(/\\/g, '/').includes('app.asar');
}

/**
 * Electron main should call this with app.getPath('userData') on ready.
 * Outside Electron, APPDATA / FIGMA_CONSOLE_MONITOR_USERDATA is used when packaged.
 */
function setWritableMonitorRoot(dir) {
  if (dir && typeof dir === 'string') {
    writableRootOverride = path.resolve(dir);
  }
}

function defaultUserDataRoot() {
  if (process.env.FIGMA_CONSOLE_MONITOR_USERDATA) {
    return path.resolve(process.env.FIGMA_CONSOLE_MONITOR_USERDATA);
  }
  if (process.env.APPDATA) {
    return path.join(process.env.APPDATA, 'figma-console-monitor');
  }
  return null;
}

/**
 * Writable root for live-ds-root tip, dismissals live beside Electron userData.
 * Packaged apps must not write into app.asar.
 */
function effectiveMonitorRoot() {
  if (writableRootOverride) return writableRootOverride;
  if (isAsarPath(MONITOR_ROOT)) {
    const ud = defaultUserDataRoot();
    if (ud) return ud;
  }
  return MONITOR_ROOT;
}

function sharedPackCandidates() {
  const roots = [];
  const writable = effectiveMonitorRoot();
  if (writable) roots.push(writable);
  const install = installMonitorRoot();
  if (install && path.resolve(install) !== path.resolve(writable)) {
    roots.push(install);
  }
  const files = [];
  try {
    const { getActiveState, activePackPath } = require('./check/registry');
    const { profileId } = getActiveState();
    if (profileId) {
      for (const root of roots) {
        files.push(path.join(root, 'shared', 'packs', profileId, 'system-status.json'));
      }
      try {
        files.unshift(activePackPath(profileId));
      } catch {
        // ignore
      }
    }
  } catch {
    // registry optional
  }
  for (const root of roots) {
    files.push(
      path.join(root, 'shared', 'system-status.json'),
      path.join(root, 'shared', 'simple-ds-system-status.json')
    );
  }
  return [...new Set(files)];
}

function readPackFile(file) {
  try {
    if (!file || !fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Bootstrap pack only — libraries / source path hint. Surfaces are ignored by live catalog. */
function readPackRaw() {
  for (const file of sharedPackCandidates()) {
    const pack = readPackFile(file);
    if (pack) return pack;
  }
  return null;
}

function resolveDsRootFromPack(pack) {
  if (pack?.source && typeof pack.source === 'string' && fs.existsSync(pack.source)) {
    return path.resolve(pack.source);
  }
  try {
    const { loadCheckProfile } = require('./check/load-profile');
    return loadCheckProfile().dsRoot;
  } catch {
    return null;
  }
}

module.exports = {
  installMonitorRoot,
  isAsarPath,
  setWritableMonitorRoot,
  effectiveMonitorRoot,
  sharedPackCandidates,
  readPackRaw,
  resolveDsRootFromPack,
};
