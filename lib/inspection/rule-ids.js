/**
 * Shared live-audit / gap ledger ruleIds.
 * Console MCP generate/parity skills and Monitor live-audit should use the same vocabulary.
 */
const RULE_IDS = Object.freeze({
  UNTRACKED_COMPONENT: 'untracked-component',
  UNTRACKED_VARIABLE: 'untracked-variable',
  VARIANT_NOT_IN_CONTRACT: 'variant-not-in-contract',
  TOKEN_MISSING_IN_FIGMA: 'token-missing-in-figma',
  COLLECTION_GAP: 'collection-gap',
  TOKENS_NOT_FOUND: 'tokens-not-found',
  FOUNDATIONS_STORYBOOK_GAP: 'foundations-storybook-gap',
  DOCS_PAGE_GAP: 'docs-page-gap',
  PATTERN_STORYBOOK_GAP: 'pattern-storybook-gap',
  MACHINE_READABLE_DOCS: 'machine-readable-docs',
  AGENT_ACCESS_GAP: 'agent-access-gap',
});

/** Gap ledger entry shape for MCP skills ↔ Monitor. */
function gapLedgerEntry({
  ruleId,
  name,
  area = 'Components',
  summary = '',
  nodeId = null,
  fileKey = null,
  page = null,
  severity = null,
  gapRoute = null,
  source = 'monitor',
} = {}) {
  return {
    ruleId: ruleId || RULE_IDS.UNTRACKED_COMPONENT,
    name: name || '—',
    area,
    summary,
    nodeId,
    fileKey,
    page,
    severity,
    gapRoute,
    source,
  };
}

function driftsToGapLedger(drifts = []) {
  return (drifts || []).map((d) =>
    gapLedgerEntry({
      ruleId: d.ruleId,
      name: d.name,
      area: d.area,
      summary: d.summary,
      nodeId: d.nodeId,
      fileKey: d.fileKey,
      page: d.page,
      severity: d.severity,
      gapRoute: d.gapRoute,
      source: d.source || 'monitor',
    })
  );
}

module.exports = {
  RULE_IDS,
  gapLedgerEntry,
  driftsToGapLedger,
};
