/**
 * Normalize optional Brad-style inspection + gapPolicy pack fields.
 * Monitor never blends inspection.overall into System Health.
 */

const STATION_STATUSES = new Set(['red', 'yellow', 'green', 'n/i']);
const GAP_ROUTES = new Set(['compose', 'extend', 'contribute', 'exception']);

function asIsoDate(value) {
  if (value == null || value === '') return null;
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s);
  if (Number.isFinite(t)) return new Date(t).toISOString().slice(0, 10);
  return null;
}

function stationStatusFromScore(score) {
  if (score == null || Number.isNaN(Number(score))) return 'n/i';
  const n = Number(score);
  if (n <= 3) return 'red';
  if (n <= 7) return 'yellow';
  return 'green';
}

function normalizeStation(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || raw.stationId || `station-${String(index + 1).padStart(2, '0')}`).trim();
  if (!id) return null;
  let score = raw.score;
  if (score != null) {
    score = Number(score);
    if (!Number.isFinite(score)) score = null;
  } else {
    score = null;
  }
  let status = String(raw.status || '').toLowerCase().replace(/\s+/g, '');
  if (status === 'ni' || status === 'n/a' || status === 'notinspected') status = 'n/i';
  if (!STATION_STATUSES.has(status)) {
    status = score == null ? 'n/i' : stationStatusFromScore(score);
  }
  return {
    id,
    label: raw.label ? String(raw.label) : undefined,
    score,
    status,
  };
}

function ageDays(date) {
  if (!date) return null;
  const start = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(start)) return null;
  return Math.floor((Date.now() - start) / (24 * 60 * 60 * 1000));
}

function computeDue(date, cadenceDays) {
  if (!date || cadenceDays == null) return false;
  const days = Number(cadenceDays);
  if (!Number.isFinite(days) || days <= 0) return false;
  const age = ageDays(date);
  if (age == null) return false;
  return age > days;
}

function daysOverdue(date, cadenceDays) {
  if (!computeDue(date, cadenceDays)) return 0;
  const age = ageDays(date);
  const days = Number(cadenceDays);
  if (age == null || !Number.isFinite(days)) return 0;
  return Math.max(0, age - days);
}

/**
 * Fixture / placeholder summaries are not live debt (Last inspection ≠ System Health).
 * Real sources: summary, report, agent, manual (synced), etc.
 */
function isPlaceholderSource(source, raw = {}) {
  if (raw.placeholder === true) return true;
  const src = String(source || '')
    .trim()
    .toLowerCase();
  return !src || src === 'fixture' || src === 'placeholder' || src === 'unset';
}

/**
 * @param {object|null|undefined} raw
 * @param {{ cadenceDays?: number|null }} [opts]
 */
function normalizeInspection(raw, opts = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const date = asIsoDate(raw.date || raw.inspectedAt || raw.checkedAt);
  let overall = raw.overall;
  if (overall != null) {
    overall = Number(overall);
    if (!Number.isFinite(overall)) overall = null;
    else overall = Math.max(0, Math.min(100, Math.round(overall)));
  } else {
    overall = null;
  }
  const stations = Array.isArray(raw.stations)
    ? raw.stations.map(normalizeStation).filter(Boolean)
    : [];
  const cadenceDays =
    raw.cadenceDays != null
      ? Number(raw.cadenceDays)
      : opts.cadenceDays != null
        ? Number(opts.cadenceDays)
        : null;
  const cadence =
    cadenceDays != null && Number.isFinite(cadenceDays) && cadenceDays > 0 ? cadenceDays : null;

  const source = raw.source != null && String(raw.source).trim() !== '' ? String(raw.source) : 'manual';
  const placeholder = isPlaceholderSource(source, raw);

  let status = raw.status ? String(raw.status).toLowerCase() : null;
  if (!status && overall != null) {
    if (overall >= 80) status = 'good';
    else if (overall >= 50) status = 'needs-work';
    else status = 'poor';
  }
  if (!status && !date && !stations.length && overall == null) return null;

  // Fixture grades keep data for sync/debug, but never compute overdue as actionable debt.
  const due = placeholder ? false : computeDue(date, cadence);
  return {
    date,
    overall,
    status: status || 'unavailable',
    stations,
    workOrderPath: raw.workOrderPath ? String(raw.workOrderPath) : null,
    reportPath: raw.reportPath ? String(raw.reportPath) : null,
    source,
    placeholder,
    cadenceDays: cadence,
    ageDays: ageDays(date),
    due,
    daysOverdue: due ? daysOverdue(date, cadence) : 0,
  };
}

/**
 * @param {object|null|undefined} raw
 */
function normalizeGapPolicy(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let uncovered = raw.uncovered != null ? String(raw.uncovered).toLowerCase().trim() : null;
  if (uncovered && !GAP_ROUTES.has(uncovered)) uncovered = null;
  const notes = raw.notes != null ? String(raw.notes) : null;
  const updatedAt = raw.updatedAt ? String(raw.updatedAt) : null;
  const omitUntracked = raw.omitUntracked === true;
  if (!uncovered && !notes && !updatedAt && !omitUntracked) return null;
  return {
    uncovered,
    notes,
    updatedAt,
    ...(omitUntracked ? { omitUntracked: true } : {}),
  };
}

module.exports = {
  STATION_STATUSES,
  GAP_ROUTES,
  normalizeInspection,
  normalizeGapPolicy,
  isPlaceholderSource,
  computeDue,
  ageDays,
  daysOverdue,
  stationStatusFromScore,
};
