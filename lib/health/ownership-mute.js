/**
 * Mute System Health findings that would require mutating an external /
 * community kit's ownership (naming renames, path prefixes, etc.).
 */

const DEFAULT_EXTERNAL_KIT_MUTE_IDS = [
  'naming-variable-semantic',
  'naming-path-style',
  'consistency-delimiter',
  'consistency-numeric-tokens',
];

function muteIdSet(healthCfg = {}) {
  const ids = new Set();
  if (healthCfg.externalKit === true || healthCfg.muteOwnershipFindings === true) {
    for (const id of DEFAULT_EXTERNAL_KIT_MUTE_IDS) ids.add(id);
  }
  for (const id of healthCfg.muteFindingIds || []) {
    if (id) ids.add(String(id));
  }
  return ids;
}

/**
 * @param {object[]} categories
 * @param {object} [healthCfg]
 * @returns {object[]}
 */
function applyOwnershipMutes(categories, healthCfg = {}) {
  const muted = muteIdSet(healthCfg);
  if (!muted.size) return categories || [];

  return (categories || []).map((cat) => {
    const findings = (cat.findings || []).map((f) => {
      if (!f || f.unavailable || !muted.has(f.id)) return f;
      return {
        ...f,
        score: 100,
        severity: 'info',
        details: `Ownership mute (external/community kit) — ${f.details || f.label}`,
        ownershipMuted: true,
        examples: [],
      };
    });
    const active = findings.filter((f) => !f.unavailable && !f.ownershipMuted);
    const score =
      cat.unavailable
        ? cat.score
        : active.length
          ? Math.round(active.reduce((s, f) => s + (f.score || 0), 0) / active.length)
          : 100;
    return { ...cat, score, findings };
  });
}

module.exports = {
  DEFAULT_EXTERNAL_KIT_MUTE_IDS,
  muteIdSet,
  applyOwnershipMutes,
};
