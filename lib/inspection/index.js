const {
  normalizeInspection,
  normalizeGapPolicy,
  computeDue,
  ageDays,
  daysOverdue,
} = require('./normalize');
const { loadInspectionFromDsRoot, parseMarkdownReport } = require('./from-report');
const { resolveInspectionFields } = require('./resolve');
const { mergeInspectionIntoPacks } = require('./merge-into-pack');
const { RULE_IDS, gapLedgerEntry, driftsToGapLedger } = require('./rule-ids');
const { buildInspectionSnapshot, slimInventory } = require('./snapshot');
const remediation = require('./remediation');

module.exports = {
  normalizeInspection,
  normalizeGapPolicy,
  computeDue,
  ageDays,
  daysOverdue,
  loadInspectionFromDsRoot,
  parseMarkdownReport,
  resolveInspectionFields,
  mergeInspectionIntoPacks,
  RULE_IDS,
  gapLedgerEntry,
  driftsToGapLedger,
  buildInspectionSnapshot,
  slimInventory,
  ...remediation,
};
