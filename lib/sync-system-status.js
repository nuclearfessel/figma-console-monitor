/**
 * Sync a System Status pack for the monitors.
 * Delegates to the generalized Check! pack builder (profile-driven).
 * Report-only entry for design-system-ops `report-monitor` (shipping or Lab).
 */
const fs = require('fs');
const path = require('path');
const { loadCheckProfile, readJson } = require('./check/load-profile');
const { buildPack } = require('./check/build-pack');
const { runCheck } = require('./check/run');
const { accessibilityFromFigma } = require('./check/lanes');

const ROOT = path.resolve(__dirname, '..');

/**
 * ds-ops may pass every known root alias so one call works on shipping + Lab.
 * @param {object} [opts]
 * @param {string} [opts.dsRoot]
 * @param {string} [opts.sdsRoot] — shipping fixture alias
 * @param {string} [opts.dsRootLegacy] — Lab fixture alias (accepted here for interop)
 * @param {string} [opts.profilePath]
 * @param {boolean} [opts.runLanes] — when true, run Check! lanes before writing pack
 */
function sync(opts = {}) {
  const dsRoot =
    opts.dsRoot ||
    opts.sdsRoot ||
    opts.dsRootLegacy ||
    process.env.DS_ROOT ||
    process.env.SIMPLE_DS_ROOT ||
    process.env.QA_FIXTURE_ROOT;
  if (opts.runLanes) {
    return runCheck({
      profilePath: opts.profilePath,
      dsRoot,
    });
  }

  const loaded = loadCheckProfile({
    profilePath: opts.profilePath,
    dsRoot,
  });
  const { profile } = loaded;
  let monitorRoot = opts.monitorRoot || loaded.monitorRoot;
  try {
    const { effectiveMonitorRoot, isAsarPath } = require('./pack-store');
    // Never write status packs into app.asar — use userData / override instead.
    if (opts.monitorRoot) {
      monitorRoot = opts.monitorRoot;
    } else if (isAsarPath(loaded.monitorRoot)) {
      monitorRoot = effectiveMonitorRoot();
    } else {
      monitorRoot = effectiveMonitorRoot();
    }
  } catch {
    // pack-store optional
  }

  // Prefer lanes already on the DS snapshot (after Check! / report-monitor).
  let lanes = {};
  try {
    if (fs.existsSync(profile._resolved.snapshotPath)) {
      const snap = readJson(profile._resolved.snapshotPath);
      lanes = { ...(snap.lanes || {}) };
    }
  } catch {
    lanes = {};
  }
  if (!lanes.accessibility) {
    try {
      if (fs.existsSync(profile._resolved.figmaResultsPath)) {
        lanes.accessibility = accessibilityFromFigma(readJson(profile._resolved.figmaResultsPath));
      } else {
        lanes.accessibility = 'not-run';
      }
    } catch {
      lanes.accessibility = 'not-run';
    }
  }

  const { pack, outs, summary } = buildPack(profile, { lanes, monitorRoot });
  return { pack, outs, summary };
}

module.exports = { sync, ROOT };
