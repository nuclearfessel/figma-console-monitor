/**
 * System Health — stack-agnostic Foundations/system score from Bridge inventories.
 */
const fs = require('fs');
const path = require('path');
const { scoreSystemHealth } = require('./score');
const { healthConfig, adaptSnapshotForHealth, foundationsFileKey } = require('./adapter');
const { THRESHOLDS, getStatus, getSeverity } = require('./types');
const {
  isProfileNote,
  isListedHealthFinding,
  collectHealthDisplay,
} = require('./findings-display');
const { applyOwnershipMutes, muteIdSet } = require('./ownership-mute');

/**
 * Pack / catalog shape is enough for Foundations fileKey + health knobs.
 * Prefer this when Check! profile can't load (portable asar without sibling DS root).
 */
function profileFromCatalog(catalog) {
  if (!catalog || typeof catalog !== 'object') return {};
  return {
    id: catalog.checkProfile || catalog.id || null,
    libraries: Array.isArray(catalog.libraries) ? catalog.libraries : [],
    foundationsFileKey: catalog.foundationsFileKey || null,
    componentsFileKey: catalog.componentsFileKey || null,
    health: catalog.health && typeof catalog.health === 'object' ? catalog.health : {},
  };
}

/**
 * Merge Check! profile (when loadable) with pack/catalog libraries + health knobs.
 */
function resolveProfileForHealth(explicit, catalog) {
  const fromPack = profileFromCatalog(catalog);
  const base =
    explicit && typeof explicit === 'object' && !Array.isArray(explicit) ? explicit : null;

  let fromCheck = null;
  try {
    const { loadCheckProfile } = require('../check/load-profile');
    // Prefer remembered live DS root so portable can still resolve the profile.
    let dsRoot;
    try {
      const { resolveLiveDsRoot } = require('../live-surfaces');
      dsRoot = resolveLiveDsRoot() || undefined;
    } catch {
      dsRoot = undefined;
    }
    fromCheck = loadCheckProfile({ dsRoot }).profile;
  } catch {
    fromCheck = null;
  }

  const merged = {
    ...fromPack,
    ...(fromCheck || {}),
    ...(base || {}),
  };
  // Never drop pack fileKeys/libraries when Check! profile omitted them.
  if (!merged.foundationsFileKey && fromPack.foundationsFileKey) {
    merged.foundationsFileKey = fromPack.foundationsFileKey;
  }
  if (!merged.componentsFileKey && fromPack.componentsFileKey) {
    merged.componentsFileKey = fromPack.componentsFileKey;
  }
  if ((!merged.libraries || !merged.libraries.length) && fromPack.libraries?.length) {
    merged.libraries = fromPack.libraries;
  }
  if ((!merged.health || !Object.keys(merged.health).length) && fromPack.health) {
    merged.health = fromPack.health;
  } else if (fromPack.health && merged.health) {
    merged.health = { ...fromPack.health, ...merged.health };
  }
  return merged;
}

/**
 * @param {object} [opts]
 * @param {object} [opts.profile]
 * @param {object|null} [opts.snapshot]
 * @param {string} [opts.persistDir] — write last-health.json here when set
 * @param {boolean} [opts.slim=false] — return slim payload only
 */
function runHealth(opts = {}) {
  const profile = resolveProfileForHealth(opts.profile, opts.catalog);
  const report = scoreSystemHealth(profile, opts.snapshot || null);

  if (opts.persistDir) {
    try {
      fs.mkdirSync(opts.persistDir, { recursive: true });
      fs.writeFileSync(
        path.join(opts.persistDir, 'last-health.json'),
        JSON.stringify(report, null, 2) + '\n'
      );
    } catch {
      // non-fatal
    }
  }

  if (opts.slim) {
    return {
      ...report.slim,
      available: report.available,
      required: report.required,
      generatedAt: report.generatedAt,
      fileKey: report.fileKey,
      fileName: report.fileName,
      source: report.source,
      meta: report.meta,
    };
  }
  return {
    ...report,
    display: collectHealthDisplay(report.categories),
  };
}

/**
 * Public status attachment: full report + slim chips for phones.
 */
function attachHealth(status, opts = {}) {
  const report = runHealth(opts);
  const next = status && typeof status === 'object' ? { ...status } : {};
  next.health = report;
  next.healthSlim = report.slim;
  return next;
}

module.exports = {
  THRESHOLDS,
  getStatus,
  getSeverity,
  healthConfig,
  foundationsFileKey,
  adaptSnapshotForHealth,
  scoreSystemHealth,
  profileFromCatalog,
  resolveProfileForHealth,
  runHealth,
  attachHealth,
  isProfileNote,
  isListedHealthFinding,
  collectHealthDisplay,
  applyOwnershipMutes,
  muteIdSet,
};
