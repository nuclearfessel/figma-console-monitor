/**
 * Remediation map (layer C) — DS-agnostic policy for live drifts + Brad stations.
 * A = monitor-fix (deterministic Fix on this PC)
 * B = agent / human (draft PR / issue / deep pass — never invent)
 *
 * Packs do not redefine the map; gapPolicy may soften untracked severity only.
 */

const CONTROL = Object.freeze({
  DETECTING: 'detecting',
  ADVISORY: 'advisory',
  BLOCKING: 'blocking',
});

const PATH = Object.freeze({
  SHOW: 'show',
  MONITOR_FIX: 'monitor-fix', // A
  FIGMA: 'figma',
  AGENT: 'agent', // B
  HUMAN: 'human',
  CLEAR: 'clear', // dismiss untracked noise locally
  SYNC_INSPECTION: 'sync-inspection', // refresh Last inspection strip after deep pass
});

const OWNER = Object.freeze({
  MONITOR: 'monitor',
  FIGMA: 'figma',
  DS_REPO: 'ds-repo',
  AGENT: 'agent',
  HUMAN: 'human',
});

/** @type {Record<string, object>} */
const RULE_REMEDIATION = {
  'node-missing-in-file': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Rewrite contract figma.nodeId from Bridge inventory.',
  },
  'missing-node-id': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Fill missing contract nodeId from Bridge inventory.',
  },
  'storybook-title': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Set storybook.title to Components/{name}.',
  },
  'unbound-props': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Align contract props to Figma component property defs.',
  },
  'variant-not-in-contract': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Add missing Figma variant axis values into the contract.',
  },
  'code-component-gap': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'medium',
    summary: 'Stub missing code component file from contract (no invented UI).',
  },
  'docs-stories-gap': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Stub missing Storybook docs stories path.',
  },
  'docs-page-gap': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Stub missing docs page under guidelines/patterns.',
  },
  'pattern-surface-gap': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Stub pattern surface artifacts.',
  },
  'pattern-storybook-gap': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Stub pattern Storybook/docs gallery gaps.',
  },
  'foundations-storybook-gap': {
    control: CONTROL.DETECTING,
    path: PATH.MONITOR_FIX,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Stub Foundations Storybook/docs surface.',
  },

  'untracked-component': {
    control: CONTROL.DETECTING,
    path: PATH.AGENT, // B — never invent; agent/human may draft contract PR
    owner: OWNER.AGENT,
    risk: 'medium',
    summary: 'Published Figma root with no contract — draft contract/docs via agent or Clear if WIP noise.',
    altPath: PATH.CLEAR,
  },
  'untracked-variable': {
    control: CONTROL.DETECTING,
    path: PATH.AGENT,
    owner: OWNER.DS_REPO,
    risk: 'medium',
    summary: 'Figma variable missing from token export — agent/human updates export; Monitor does not invent tokens.',
  },
  'token-missing-in-figma': {
    control: CONTROL.DETECTING,
    path: PATH.FIGMA,
    owner: OWNER.FIGMA,
    risk: 'medium',
    summary: 'Exported token not in open Foundations — create/sync in Figma or fix export.',
  },
  'collection-gap': {
    control: CONTROL.DETECTING,
    path: PATH.FIGMA,
    owner: OWNER.FIGMA,
    risk: 'medium',
    summary: 'Token collection missing from open file — fix in Figma / re-export.',
  },
  'tokens-not-found': {
    control: CONTROL.DETECTING,
    path: PATH.AGENT,
    owner: OWNER.DS_REPO,
    risk: 'medium',
    summary: 'No token files under DS root — agent/human adds export pipeline.',
  },
  'machine-readable-docs': {
    control: CONTROL.DETECTING,
    path: PATH.AGENT,
    owner: OWNER.DS_REPO,
    risk: 'medium',
    summary: 'Contracts/tokens too thin for agents — deepen contracts or token export.',
  },
  'agent-access-gap': {
    control: CONTROL.ADVISORY,
    path: PATH.SHOW,
    owner: OWNER.MONITOR,
    risk: 'low',
    summary: 'Bridge or DS root not ready — connect Desktop Bridge / set pack source.',
  },

  'dependency-file-offline': {
    control: CONTROL.DETECTING,
    path: PATH.FIGMA,
    owner: OWNER.FIGMA,
    risk: 'low',
    summary: 'Open the dependency library in Figma with Bridge.',
  },
  'missing-library-subscription': {
    control: CONTROL.DETECTING,
    path: PATH.FIGMA,
    owner: OWNER.FIGMA,
    risk: 'low',
    summary: 'Subscribe to the publisher library in Figma.',
  },
  'publisher-unpublished': {
    control: CONTROL.DETECTING,
    path: PATH.FIGMA,
    owner: OWNER.FIGMA,
    risk: 'low',
    summary: 'Publish the publisher library in Figma.',
  },
  'upstream-var-missing': {
    control: CONTROL.DETECTING,
    path: PATH.FIGMA,
    owner: OWNER.FIGMA,
    risk: 'medium',
    summary: 'Upstream variable missing — fix in publisher Foundations.',
  },
  'upstream-var-unseen': {
    control: CONTROL.DETECTING,
    path: PATH.FIGMA,
    owner: OWNER.FIGMA,
    risk: 'medium',
    summary: 'Upstream variable not visible yet — refresh Bridge / publish.',
  },
  'not-checked-limp': {
    control: CONTROL.ADVISORY,
    path: PATH.AGENT,
    owner: OWNER.DS_REPO,
    risk: 'low',
    summary: 'Check! lane not run — run Check! in the DS repo.',
  },
  'lane-fail': {
    control: CONTROL.BLOCKING,
    path: PATH.AGENT,
    owner: OWNER.DS_REPO,
    risk: 'high',
    summary: 'Check! lane failed — agent/human burns findings in the DS repo.',
  },
};

/** Brad ds-inspection stations — episodic; Monitor never grades these live. */
const STATION_REMEDIATION = {
  '01-coverage': {
    control: CONTROL.ADVISORY,
    path: PATH.AGENT,
    owner: OWNER.AGENT,
    risk: 'medium',
    summary: 'Coverage gaps — agent deep pass + contracts/Storybook PRs; never invent components.',
  },
  '02-best-practices': {
    control: CONTROL.ADVISORY,
    path: PATH.AGENT,
    owner: OWNER.HUMAN,
    risk: 'medium',
    summary: 'Best practices — agent draft + human review.',
  },
  '03-accessibility': {
    control: CONTROL.ADVISORY,
    path: PATH.HUMAN,
    owner: OWNER.HUMAN,
    risk: 'high',
    summary: 'Accessibility — WCAG evidence + human/agent PRs; Monitor Health is not WCAG.',
  },
  '04-shared-language': {
    control: CONTROL.ADVISORY,
    path: PATH.AGENT,
    owner: OWNER.DS_REPO,
    risk: 'medium',
    summary: 'Shared language — naming alignment across Figma/code/docs.',
  },
  '05-testing': {
    control: CONTROL.ADVISORY,
    path: PATH.HUMAN,
    owner: OWNER.HUMAN,
    risk: 'high',
    summary: 'Testing / validation — CI and Storybook coverage; human-owned.',
  },
  '06-orchestration': {
    control: CONTROL.ADVISORY,
    path: PATH.HUMAN,
    owner: OWNER.HUMAN,
    risk: 'high',
    summary: 'Orchestration — release/process; not Monitor auto-fix.',
  },
  '07-governance': {
    control: CONTROL.ADVISORY,
    path: PATH.HUMAN,
    owner: OWNER.HUMAN,
    risk: 'high',
    summary: 'Governance / VCS — human process.',
  },
  '08-feedback': {
    control: CONTROL.ADVISORY,
    path: PATH.HUMAN,
    owner: OWNER.HUMAN,
    risk: 'medium',
    summary: 'Feedback / adoption — product org; optional adoption-plan skill.',
  },
  '09-machine-docs': {
    control: CONTROL.DETECTING,
    path: PATH.AGENT,
    owner: OWNER.DS_REPO,
    risk: 'medium',
    summary: 'Machine-readable docs — deepen contracts/tokens; Monitor may detect thin catalogs.',
  },
  '10-agent-access': {
    control: CONTROL.ADVISORY,
    path: PATH.SHOW,
    owner: OWNER.MONITOR,
    risk: 'low',
    summary: 'Agent access — Bridge + pack source readiness.',
  },
};

const DEFAULT_RULE = Object.freeze({
  control: CONTROL.ADVISORY,
  path: PATH.SHOW,
  owner: OWNER.HUMAN,
  risk: 'medium',
  summary: 'No remediation entry — show only; do not invent fixes.',
});

/**
 * @param {string} ruleId
 * @param {{ gapPolicy?: { uncovered?: string|null } }} [ctx]
 */
function lookupRuleRemediation(ruleId, ctx = {}) {
  const id = String(ruleId || '');
  const base = RULE_REMEDIATION[id] ? { ...RULE_REMEDIATION[id], ruleId: id } : { ...DEFAULT_RULE, ruleId: id || 'unknown' };

  if (id === 'untracked-component' && ctx.gapPolicy?.uncovered === 'exception') {
    return {
      ...base,
      control: CONTROL.ADVISORY,
      path: PATH.SHOW,
      summary: `${base.summary} gapPolicy=exception — informational only.`,
    };
  }
  return base;
}

function lookupStationRemediation(stationId) {
  const id = String(stationId || '');
  const base = STATION_REMEDIATION[id];
  if (!base) return { ...DEFAULT_RULE, stationId: id || 'unknown' };
  return { ...base, stationId: id };
}

function actionLabel(path) {
  switch (path) {
    case PATH.MONITOR_FIX:
      return 'Fix on PC (A)';
    case PATH.AGENT:
      return 'Agent draft (B)';
    case PATH.HUMAN:
      return 'Human';
    case PATH.FIGMA:
      return 'Fix in Figma';
    case PATH.CLEAR:
      return 'Clear locally';
    case PATH.SYNC_INSPECTION:
      return 'Sync inspection';
    case PATH.SHOW:
    default:
      return 'Observe';
  }
}

/**
 * Annotate a drift with remediation fields (C). Does not change fixable math by itself.
 * @param {object} drift
 * @param {{ gapPolicy?: object }} [ctx]
 */
function annotateRemediation(drift, ctx = {}) {
  const rem = lookupRuleRemediation(drift?.ruleId, ctx);
  const path = rem.path;
  return {
    ...drift,
    remediation: {
      control: rem.control,
      path,
      owner: rem.owner,
      risk: rem.risk,
      summary: rem.summary,
      actionLabel: actionLabel(path),
      altPath: rem.altPath || null,
      layerA: path === PATH.MONITOR_FIX,
      layerB: path === PATH.AGENT || path === PATH.HUMAN,
    },
  };
}

function annotateDriftsRemediation(drifts, ctx = {}) {
  return (drifts || []).map((d) => annotateRemediation(d, ctx));
}

/** Inspection strip helper: station yellows → B guidance. */
function inspectionRemediationHints(inspection) {
  const stations = inspection?.stations || [];
  return stations
    .filter((s) => s.status === 'red' || s.status === 'yellow')
    .map((s) => {
      const rem = lookupStationRemediation(s.id);
      return {
        id: s.id,
        label: s.label || s.id,
        status: s.status,
        score: s.score,
        ...rem,
        actionLabel: actionLabel(rem.path),
      };
    });
}

module.exports = {
  CONTROL,
  PATH,
  OWNER,
  RULE_REMEDIATION,
  STATION_REMEDIATION,
  lookupRuleRemediation,
  lookupStationRemediation,
  annotateRemediation,
  annotateDriftsRemediation,
  inspectionRemediationHints,
  actionLabel,
};
