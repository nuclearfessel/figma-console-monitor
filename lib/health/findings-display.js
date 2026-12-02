/**
 * Partition System Health findings for UI.
 * Score-100 `info` rows are profile notes (e.g. tokensOnly deferrals), not open work.
 */

function isProfileNote(f) {
  if (!f || f.unavailable) return false;
  if (f.ownershipMuted === true) return true;
  if (String(f.severity || '') !== 'info') return false;
  const score = f.score == null ? 100 : Number(f.score);
  return !Number.isFinite(score) || score >= 100;
}

function isListedHealthFinding(f) {
  if (!f || f.unavailable) return false;
  if (f.ownershipMuted === true) return false;
  if (String(f.severity || '') === 'pass') return false;
  if (isProfileNote(f)) return false;
  return true;
}

/**
 * @param {Array<{ shortLabel?: string, label?: string, findings?: object[] }>} categories
 * @returns {{ priority: object[], other: object[], notes: object[] }}
 */
function collectHealthDisplay(categories) {
  const priority = [];
  const other = [];
  const notes = [];
  for (const c of categories || []) {
    const cat = c.shortLabel || c.label || c.id || '';
    for (const f of c.findings || []) {
      if (!f || f.unavailable) continue;
      const row = { cat, ...f };
      if (isProfileNote(f)) {
        notes.push(row);
        continue;
      }
      if (String(f.severity || '') === 'pass') continue;
      if (!isListedHealthFinding(f)) continue;
      if (f.severity === 'fail' || f.severity === 'warning') priority.push(row);
      else other.push(row);
    }
  }
  return { priority, other, notes };
}

module.exports = {
  isProfileNote,
  isListedHealthFinding,
  collectHealthDisplay,
};
