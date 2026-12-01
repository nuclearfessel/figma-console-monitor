/**
 * Generalized Check! for whatever design system the monitor profile points at.
 */
const fs = require('fs');
const path = require('path');
const { loadCheckProfile } = require('./load-profile');
const { runLanes } = require('./lanes');
const { buildPack } = require('./build-pack');
const { runHealth, healthConfig } = require('../health');

function loadBridgeSnapshot(opts, monitorRoot) {
  if (opts.snapshot && typeof opts.snapshot === 'object') return opts.snapshot;
  const inventoryPath = opts.inventoryPath || opts.snapshotPath;
  if (inventoryPath && fs.existsSync(inventoryPath)) {
    try {
      return JSON.parse(fs.readFileSync(inventoryPath, 'utf8'));
    } catch {
      return null;
    }
  }
  const stamp = path.join(monitorRoot, '.tmp', 'last-bridge-snapshot.json');
  if (fs.existsSync(stamp)) {
    try {
      return JSON.parse(fs.readFileSync(stamp, 'utf8'));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * @param {object} [opts]
 * @param {string} [opts.profilePath]
 * @param {string} [opts.dsRoot]
 * @param {boolean} [opts.writePack=true]
 * @param {boolean} [opts.ignoreSnapshot]
 * @param {object} [opts.snapshot] — Bridge /monitor snapshot for System Health
 * @param {string} [opts.inventoryPath] — JSON path with Bridge snapshot
 * @param {boolean} [opts.skipHealth]
 */
function runCheck(opts = {}) {
  const loaded = loadCheckProfile(opts);
  const { profile, profilePath, dsRoot, monitorRoot } = loaded;

  const { lanes, details, failed } = runLanes(profile, {
    ignoreSnapshot: opts.ignoreSnapshot === true,
  });

  let packResult = null;
  if (opts.writePack !== false) {
    packResult = buildPack(profile, { lanes, monitorRoot });
  }

  let health = null;
  if (opts.skipHealth !== true) {
    const snapshot = loadBridgeSnapshot(opts, monitorRoot);
    health = runHealth({
      profile,
      snapshot,
      persistDir: path.join(monitorRoot, '.tmp'),
    });
    const cfg = healthConfig(profile);
    if (cfg.required && !health.available) {
      failed.push('health');
      details.health =
        health.summary?.[0] ||
        'System Health required but Bridge inventory unavailable (open Foundations + Desktop Bridge).';
    }
  }

  // Stamp for debugging / agents
  const stampDir = path.join(monitorRoot, '.tmp');
  fs.mkdirSync(stampDir, { recursive: true });
  fs.writeFileSync(
    path.join(stampDir, 'last-check.json'),
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        profileId: profile.id,
        profilePath,
        dsRoot,
        lanes,
        details,
        failed,
        summary: packResult?.summary || null,
        health: health
          ? {
              overall: health.overall,
              status: health.status,
              available: health.available,
              required: health.required,
            }
          : null,
      },
      null,
      2
    ) + '\n'
  );

  return {
    ok: failed.length === 0,
    profileId: profile.id,
    profilePath,
    dsRoot,
    lanes,
    details,
    failed,
    pack: packResult?.pack || null,
    outs: packResult?.outs || [],
    summary: packResult?.summary || null,
    health,
  };
}

module.exports = { runCheck };
