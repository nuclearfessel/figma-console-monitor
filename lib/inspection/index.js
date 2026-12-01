const { normalizeInspection, normalizeGapPolicy, computeDue } = require('./normalize');
const { loadInspectionFromDsRoot, parseMarkdownReport } = require('./from-report');
const { resolveInspectionFields } = require('./resolve');
const { mergeInspectionIntoPacks } = require('./merge-into-pack');

module.exports = {
  normalizeInspection,
  normalizeGapPolicy,
  computeDue,
  loadInspectionFromDsRoot,
  parseMarkdownReport,
  resolveInspectionFields,
  mergeInspectionIntoPacks,
};
