/**
 * System Health report types (Console MCP–aligned six categories).
 */

const THRESHOLDS = { GOOD: 90, NEEDS_WORK: 50 };

function getStatus(score) {
  if (score >= THRESHOLDS.GOOD) return 'good';
  if (score >= THRESHOLDS.NEEDS_WORK) return 'needs-work';
  return 'poor';
}

function getSeverity(score) {
  if (score >= THRESHOLDS.GOOD) return 'pass';
  if (score >= THRESHOLDS.NEEDS_WORK) return 'warning';
  return 'fail';
}

function clamp(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function finding(partial) {
  return {
    id: partial.id,
    label: partial.label,
    score: clamp(partial.score ?? 0),
    severity: partial.severity || getSeverity(partial.score ?? 0),
    details: partial.details || '',
    examples: Array.isArray(partial.examples) ? partial.examples.slice(0, 8) : [],
    unavailable: !!partial.unavailable,
  };
}

function category(partial) {
  return {
    id: partial.id,
    label: partial.label,
    shortLabel: partial.shortLabel || partial.label,
    score: clamp(partial.score ?? 0),
    weight: partial.weight,
    findings: partial.findings || [],
    unavailable: !!partial.unavailable,
  };
}

module.exports = {
  THRESHOLDS,
  getStatus,
  getSeverity,
  clamp,
  finding,
  category,
};
