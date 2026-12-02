/**
 * Resolve inspection + gapPolicy for Monitor publicStatus / live catalog.
 * Prefer DS monitor-summary → seed pack → fixture sidecar.
 */
const fs = require('fs');
const path = require('path');
const { normalizeInspection, normalizeGapPolicy } = require('./normalize');
const { loadInspectionFromDsRoot } = require('./from-report');

function readJsonSafe(file) {
  try {
    if (!file || !fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function fixtureSidecar(monitorRoot, profileId) {
  if (!monitorRoot || !profileId) return null;
  return path.join(monitorRoot, 'shared', 'packs', profileId, 'inspection-summary.json');
}

function pickInspectionRaw(summaryFile, seed, fixture) {
  if (summaryFile?.inspection && typeof summaryFile.inspection === 'object') {
    return { ...summaryFile.inspection, source: summaryFile.inspection.source || 'summary' };
  }
  if (
    summaryFile &&
    (summaryFile.date || summaryFile.overall != null || Array.isArray(summaryFile.stations))
  ) {
    const {
      gapPolicy: _g,
      inspection: _i,
      ...rest
    } = summaryFile;
    return { ...rest, source: rest.source || 'summary' };
  }
  if (seed?.inspection && typeof seed.inspection === 'object') {
    const insp = seed.inspection;
    const src = insp.source != null ? String(insp.source).trim() : '';
    // Pack seed without an explicit sync source is placeholder until DS summary exists.
    return src ? insp : { ...insp, source: 'fixture' };
  }
  if (fixture?.inspection) return { ...fixture.inspection, source: fixture.inspection.source || 'fixture' };
  if (fixture && (fixture.date || fixture.overall != null || fixture.stations)) {
    return { ...fixture, source: fixture.source || 'fixture' };
  }
  return null;
}

function pickGapPolicyRaw(summaryFile, seed, fixture, profile) {
  // Prefer DS summary, then the active Check! profile (so external-kit policies
  // like Carbon Community ownership mutes are not overwritten by a stale seed pack).
  return (
    summaryFile?.gapPolicy ||
    profile?.gapPolicy ||
    seed?.gapPolicy ||
    fixture?.gapPolicy ||
    null
  );
}

/**
 * @param {object} [opts]
 * @param {string} [opts.dsRoot]
 * @param {object} [opts.seed]
 * @param {object} [opts.profile]
 * @param {string} [opts.monitorRoot]
 */
function resolveInspectionFields(opts = {}) {
  const seed = opts.seed || null;
  const profile = opts.profile || null;
  const dsRoot = opts.dsRoot || seed?.source || null;
  const monitorRoot = opts.monitorRoot || path.resolve(__dirname, '..', '..');
  const cadenceDays =
    profile?.inspection?.cadenceDays ??
    seed?.inspection?.cadenceDays ??
    90;

  const paths = {
    summaryRel: profile?.inspection?.paths?.summary || 'ds-inspection/monitor-summary.json',
    reportsRel: profile?.inspection?.paths?.reportsDir || 'ds-inspection/reports',
    workOrdersRel: profile?.inspection?.paths?.workOrdersDir || 'ds-inspection/work-orders',
  };

  let fromDs = { inspection: null, gapPolicy: null };
  if (dsRoot) {
    fromDs = loadInspectionFromDsRoot(dsRoot, paths);
  }

  // Prefer structured summary file contents when loadInspection returned nested mess
  const summaryPath = dsRoot ? path.join(dsRoot, paths.summaryRel) : null;
  const summaryFile = readJsonSafe(summaryPath);

  const fixturePath = fixtureSidecar(monitorRoot, profile?.id || seed?.checkProfile || seed?.fixture);
  const fixture = readJsonSafe(fixturePath);

  const inspection = normalizeInspection(
    pickInspectionRaw(summaryFile || fromDs.inspection, seed, fixture) || fromDs.inspection,
    { cadenceDays }
  );

  const gapPolicy = normalizeGapPolicy(
    pickGapPolicyRaw(summaryFile, seed, fixture, profile) || fromDs.gapPolicy
  );

  return { inspection, gapPolicy };
}

module.exports = {
  resolveInspectionFields,
  fixtureSidecar,
};
