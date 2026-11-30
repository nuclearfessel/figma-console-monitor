/**
 * Local permanent dismissals for untracked-component drifts.
 * Stored in Electron userData — never written to the DS repo or Figma.
 */
const fs = require('fs');
const path = require('path');
const { dismissKey } = require('./live-audit');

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
      .filter(Boolean);
  } catch {
    return [];
  }
}

function loadDismissedSet(filePath) {
  return new Set(loadDismissed(filePath));
}

/**
 * @param {string} filePath
 * @param {Array<{fileKey?: string, nodeId?: string, name?: string}|string>} entries
 */
function dismissUntracked(filePath, entries) {
  const set = loadDismissedSet(filePath);
  const list = Array.isArray(entries) ? entries : [];
  for (const it of list) {
    if (typeof it === 'string' && it) {
      set.add(it);
      continue;
    }
    if (!it || typeof it !== 'object') continue;
    // Store every stable key we can so later audits still match.
    for (const key of [
      dismissKey(it.fileKey, it.nodeId, it.name),
      dismissKey(it.fileKey, it.nodeId, null),
      dismissKey(it.fileKey, null, it.name),
      dismissKey(null, it.nodeId, null),
      dismissKey(null, null, it.name),
    ].filter(Boolean)) {
      set.add(key);
    }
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
  dismissUntracked,
  clearDismissed,
};
