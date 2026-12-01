/**
 * Deterministic inspection snapshot for agents / Console MCP.
 * Not a graded Brad report — inventories + Monitor Health + gap ledger only.
 */
const { driftsToGapLedger, RULE_IDS } = require('./rule-ids');

function slimInventory(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') {
    return {
      bridgeConnected: false,
      activeFile: null,
      components: null,
      variables: null,
    };
  }
  const inventories = snapshot.libraryInventories || snapshot.componentInventories || {};
  const componentKeys = Object.keys(inventories);
  let componentRoots = 0;
  for (const key of componentKeys) {
    const inv = inventories[key] || {};
    componentRoots += (inv.sets || inv.componentSets || []).length + (inv.components || []).length;
  }
  const varInv =
    snapshot.variablesInventory ||
    Object.values(snapshot.variablesInventories || {})[0] ||
    null;
  return {
    bridgeConnected: !!snapshot.bridgeConnected,
    monitorApiVersion:
      typeof snapshot.monitorApiVersion === 'number' ? snapshot.monitorApiVersion : null,
    activeFile: snapshot.activeFile
      ? {
          fileKey: snapshot.activeFile.fileKey || null,
          fileName: snapshot.activeFile.fileName || null,
          currentPage: snapshot.activeFile.currentPage || null,
        }
      : null,
    components: {
      inventoryKeys: componentKeys,
      rootCount: componentRoots,
    },
    variables: varInv
      ? {
          fileKey: varInv.fileKey || null,
          variableCount: (varInv.variables || []).length,
          collectionCount: (varInv.collections || []).length,
          source: varInv.source || null,
        }
      : null,
  };
}

/**
 * @param {object} status — publicStatus() result
 * @param {object|null} snapshot — Bridge /monitor snapshot
 * @param {{ purpose?: string }} [opts]
 */
function buildInspectionSnapshot(status, snapshot = null, opts = {}) {
  const health = status?.health || status?.healthSlim || null;
  const liveDrifts = status?.liveDrifts || [];
  const gapLedger = driftsToGapLedger(liveDrifts);
  const byRule = {};
  for (const row of gapLedger) {
    const id = row.ruleId || 'unknown';
    byRule[id] = (byRule[id] || 0) + 1;
  }

  return {
    schema: 'figma-console-monitor/inspection-snapshot/v1',
    purpose:
      opts.purpose ||
      'Deterministic preflight for Brad ds-inspection / Console MCP skills. Not a graded station report.',
    generatedAt: new Date().toISOString(),
    ruleIds: RULE_IDS,
    designSystem: {
      source: status?.source || null,
      checkProfile: status?.checkProfile || null,
      contractCount: status?.contractCount ?? null,
      ok: !!status?.ok,
    },
    inspection: status?.inspection || null,
    gapPolicy: status?.gapPolicy || null,
    health: health
      ? {
          overall: health.overall ?? null,
          status: health.status || null,
          available: health.available !== false,
          categories: (health.categories || health.slim?.categories || []).map((c) => ({
            id: c.id,
            shortLabel: c.shortLabel || c.label,
            score: c.unavailable ? null : c.score,
            unavailable: !!c.unavailable,
          })),
          summary: health.summary || [],
        }
      : null,
    liveAudit: {
      count: liveDrifts.length,
      fixableCount: liveDrifts.filter((d) => d.fixable).length,
      byRule,
      gapLedger,
    },
    lanes: status?.lanes || {},
    inventories: slimInventory(snapshot),
    implication: status?.implication
      ? {
          level: status.implication.level,
          title: status.implication.title,
          meaning: status.implication.meaning,
        }
      : null,
  };
}

module.exports = {
  buildInspectionSnapshot,
  slimInventory,
};
