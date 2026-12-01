/**
 * Local permanent dismissals for untracked-component drifts.
 * Stored in Electron userData — never written to the DS repo or Figma.
 *
 * Keys are fileKey::nodeId only. Name-scoped dismissals used to silence every
 * future component with the same name (including after library publish).
 */
const fs = require('fs');
const path = require('path');
const { dismissKey, isStableDismissKey } = require('./live-audit');

const DEFAULT_FILENAME = 'dismissed-untracked.json';

function defaultPath(userDataDir) {
  return path.join(userDataDir, DEFAULT_FILENAME);
}

function loadDismissed(filePath) {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const items = Array.isArray(raw?.items) ? raw.items : Array.isArray(raw) ? raw : [];
    return items
      .map((it) => {
        if (typeof it === 'string') return it;
        if (it && typeof it === 'object') {
          return dismissKey(it.fileKey, it.nodeId, it.name);
        }
        return null;
      })
      .filter((key) => isStableDismissKey(key));
  } catch {
    return [];
  }
}

/**
 * Drop toxic name/node-only keys from disk so a prior Clear Untracked cannot
 * hide newly published Components roots forever.
 */
function sanitizeDismissedStore(filePath) {
  let rawItems = [];
  let hadFile = false;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    hadFile = true;
    rawItems = Array.isArray(raw?.items) ? raw.items : Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
  const before = rawItems.length;
  const items = [
    ...new Set(
      rawItems
        .map((it) => {
          if (typeof it === 'string') return it;
          if (it && typeof it === 'object') {
            return dismissKey(it.fileKey, it.nodeId, it.name);
          }
          return null;
        })
        .filter((key) => isStableDismissKey(key))
    ),
  ].sort();
  if (hadFile && items.length !== before) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2)
    );
  }
  return items;
}

function loadDismissedSet(filePath) {
  // Persist a cleaned store when legacy name-scoped keys are present.
  return new Set(sanitizeDismissedStore(filePath));
}

/**
 * @param {string} filePath
 * @param {Array<{fileKey?: string, nodeId?: string, name?: string}|string>} entries
 */
function dismissUntracked(filePath, entries) {
  const set = loadDismissedSet(filePath);
  const list = Array.isArray(entries) ? entries : [];
  for (const it of list) {
    if (typeof it === 'string' && isStableDismissKey(it)) {
      set.add(it);
      continue;
    }
    if (!it || typeof it !== 'object') continue;
    // Node id only — never name keys (those silence re-published components).
    const key = dismissKey(it.fileKey, it.nodeId, null);
    if (key) set.add(key);
  }
  const items = [...set].sort();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(
    filePath,
    JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2)
  );
  return items;
}

function clearDismissed(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(
    filePath,
    JSON.stringify({ updatedAt: new Date().toISOString(), items: [] }, null, 2)
  );
  return [];
}

module.exports = {
  DEFAULT_FILENAME,
  defaultPath,
  loadDismissed,
  loadDismissedSet,
  sanitizeDismissedStore,
  dismissUntracked,
  clearDismissed,
};
