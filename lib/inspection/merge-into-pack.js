/**
 * Merge inspection + gapPolicy into existing status pack JSON files.
 * Does not rebuild surfaces — safe to run after sync-system-status.
 */
const fs = require('fs');
const path = require('path');
const { normalizeInspection, normalizeGapPolicy } = require('./normalize');
const { loadInspectionFromDsRoot } = require('./from-report');
const { resolveInspectionFields } = require('./resolve');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function defaultPackPaths(monitorRoot) {
  return [
    path.join(monitorRoot, 'shared', 'packs', 'simple-ds', 'system-status.json'),
    path.join(monitorRoot, 'shared', 'system-status.json'),
    path.join(monitorRoot, 'shared', 'simple-ds-system-status.json'),
    path.join(monitorRoot, 'android', 'app', 'src', 'main', 'assets', 'system-status.json'),
    path.join(monitorRoot, 'android', 'app', 'src', 'main', 'assets', 'simple-ds-system-status.json'),
  ];
}

/**
 * @param {object} [opts]
 * @param {string} [opts.monitorRoot]
 * @param {string} [opts.dsRoot]
 * @param {object} [opts.inspection] — override
 * @param {object} [opts.gapPolicy] — override
 * @param {string[]} [opts.packPaths]
 * @param {boolean} [opts.writeDsSummary] — also write ds-inspection/monitor-summary.json
 */
function mergeInspectionIntoPacks(opts = {}) {
  const monitorRoot = opts.monitorRoot || path.resolve(__dirname, '..', '..');
  const seedPath = path.join(monitorRoot, 'shared', 'system-status.json');
  let seed = null;
  try {
    if (fs.existsSync(seedPath)) seed = readJson(seedPath);
  } catch {
    seed = null;
  }
  const dsRoot = opts.dsRoot || seed?.source || process.env.DS_ROOT || process.env.SIMPLE_DS_ROOT;

  let inspection = normalizeInspection(opts.inspection);
  let gapPolicy = normalizeGapPolicy(opts.gapPolicy);

  if (!inspection || !gapPolicy) {
    const resolved = resolveInspectionFields({
      dsRoot,
      seed,
      profile: { id: seed?.checkProfile || 'simple-ds', inspection: { cadenceDays: 90 } },
      monitorRoot,
    });
    inspection = inspection || resolved.inspection;
    gapPolicy = gapPolicy || resolved.gapPolicy;
  }

  // If still empty, try report parse only
  if (!inspection && dsRoot) {
    const fromDs = loadInspectionFromDsRoot(dsRoot);
    inspection = normalizeInspection(fromDs.inspection);
    gapPolicy = gapPolicy || normalizeGapPolicy(fromDs.gapPolicy);
  }

  if (!inspection && !gapPolicy) {
    return { ok: false, reason: 'No inspection or gapPolicy to merge', outs: [] };
  }

  const packPaths = (opts.packPaths || defaultPackPaths(monitorRoot)).filter((p) => fs.existsSync(p));
  const outs = [];
  for (const file of packPaths) {
    const pack = readJson(file);
    if (inspection) pack.inspection = inspection;
    if (gapPolicy) pack.gapPolicy = gapPolicy;
    fs.writeFileSync(file, JSON.stringify(pack, null, 2) + '\n');
    outs.push(file);
  }

  if (opts.writeDsSummary !== false && dsRoot && fs.existsSync(dsRoot) && (inspection || gapPolicy)) {
    const summaryDir = path.join(dsRoot, 'ds-inspection');
    fs.mkdirSync(summaryDir, { recursive: true });
    const summaryPath = path.join(summaryDir, 'monitor-summary.json');
    const body = {
      ...(inspection || {}),
      gapPolicy: gapPolicy || undefined,
    };
    fs.writeFileSync(summaryPath, JSON.stringify(body, null, 2) + '\n');
    outs.push(summaryPath);
  }

  return { ok: true, inspection, gapPolicy, outs };
}

module.exports = {
  mergeInspectionIntoPacks,
  defaultPackPaths,
};
