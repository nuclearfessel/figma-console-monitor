/**
 * System Health — stack-agnostic Foundations/system score from Bridge inventories.
 */
const fs = require('fs');
const path = require('path');
const { scoreSystemHealth } = require('./score');
const { healthConfig, adaptSnapshotForHealth, foundationsFileKey } = require('./adapter');
const { THRESHOLDS, getStatus, getSeverity } = require('./types');

/**
 * Resolve a profile-like object for scoring (check profile or pack-derived).
 */
function resolveProfileForHealth(explicit) {
  if (explicit && (explicit.libraries || explicit.health || explicit.foundationsFileKey)) {
    return explicit;
  }
  try {
    const { loadCheckProfile } = require('../check/load-profile');
    return loadCheckProfile().profile;
  } catch {
    return explicit || {};
  }
}

/**
 * @param {object} [opts]
 * @param {object} [opts.profile]
 * @param {object|null} [opts.snapshot]
 * @param {string} [opts.persistDir] — write last-health.json here when set
 * @param {boolean} [opts.slim=false] — return slim payload only
 */
function runHealth(opts = {}) {
  const profile = resolveProfileForHealth(opts.profile);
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
  return report;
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
  resolveProfileForHealth,
  runHealth,
  attachHealth,
};
