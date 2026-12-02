/**
 * Six-category System Health scorer (Console MCP–aligned weights).
 * Marks variable-dependent categories unavailable when Bridge vars are missing
 * (does not emit fake zeros).
 */
const { clamp, getStatus, getSeverity, finding, category } = require('./types');
const { applyOwnershipMutes } = require('./ownership-mute');
const { healthConfig } = require('./adapter');
const { adaptSnapshotForHealth } = require('./adapter');

const WEIGHTS = {
  'naming-semantics': 0.2,
  'token-architecture': 0.2,
  'component-metadata': 0.2,
  accessibility: 0.15,
  consistency: 0.15,
  coverage: 0.1,
};

function unavailableFinding(id, label, reason) {
  return finding({
    id,
    label,
    score: 0,
    severity: 'info',
    details: reason,
    unavailable: true,
  });
}

function unavailableCategory(id, label, shortLabel, weight, reason) {
  return category({
    id,
    label,
    shortLabel,
    weight,
    score: 0,
    unavailable: true,
    findings: [unavailableFinding(`${id}-unavailable`, label, reason)],
  });
}

function varsUnavailableReason(data) {
  if (data.foundationsConnected) {
    return 'Variable data not crawled yet — focus Foundations briefly or Refresh health.';
  }
  return 'Variable data unavailable — open the Foundations library with Desktop Bridge and refresh health.';
}

function varType(v) {
  return String(v.resolvedType || v.type || '').toUpperCase();
}

function nameSegments(name) {
  return String(name || '')
    .split(/[/.]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const VISUAL_COLOR_WORDS = new Set([
  'red', 'blue', 'green', 'yellow', 'orange', 'purple', 'pink', 'black', 'white',
  'gray', 'grey', 'cyan', 'magenta', 'teal', 'indigo', 'violet', 'brown', 'lime',
  'amber', 'emerald', 'rose', 'sky', 'slate', 'zinc', 'stone', 'neutral',
]);

/** MCP-aligned: appearance leaf (blue/500) vs intent (action/primary). */
function isVisualColorName(name) {
  const parts = nameSegments(name);
  while (parts.length > 1 && /^\d/.test(parts[parts.length - 1])) parts.pop();
  const leaf = (parts[parts.length - 1] || '').toLowerCase();
  if (!leaf) return false;
  if (leaf === 'neutral') return true;
  const words = leaf
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[^a-z]+/)
    .filter(Boolean);
  return words.some((w) => VISUAL_COLOR_WORDS.has(w));
}

function isPrimitiveCollectionName(name) {
  return /\b(primitive|primitives|palette|palettes|core|base|ref|reference|tier\s*1)\b/i.test(
    String(name || '')
  );
}

function collectionNameById(collections) {
  const map = new Map();
  for (const c of collections || []) {
    if (c.id) map.set(c.id, c.name || '');
  }
  return map;
}

/**
 * Mode coverage — MCP `token-mode-coverage`.
 * Credit systems that have theming modes (max modes ≥ 2 → 100).
 * Do NOT require every collection to be multi-mode; single-mode
 * primitive/scale/size collections are valid.
 */
function scoreModeCoverageFinding(collections) {
  if (!collections.length) {
    return finding({
      id: 'token-mode-coverage',
      label: 'Mode coverage',
      score: 0,
      details: 'No collections found to evaluate mode coverage.',
    });
  }
  const maxModes = Math.max(...collections.map((c) => (c.modes || []).length));
  const score = maxModes >= 2 ? 100 : maxModes === 1 ? 50 : 0;
  return finding({
    id: 'token-mode-coverage',
    label: 'Mode coverage',
    score,
    details:
      maxModes >= 2
        ? `Collections support up to ${maxModes} modes (e.g., light/dark). Single-mode primitive/scale/size collections are valid.`
        : maxModes === 1
          ? 'Collections have only 1 mode. Consider adding light/dark modes.'
          : 'No modes detected in collections.',
  });
}

function scoreNamingSemantics(data) {
  const vars = data.variables;
  if (!data.variablesAvailable) {
    return unavailableCategory(
      'naming-semantics',
      'Naming & Semantics',
      'Naming',
      WEIGHTS['naming-semantics'],
      varsUnavailableReason(data)
    );
  }
  const colNames = collectionNameById(data.collections);
  const colors = vars.filter((v) => varType(v) === 'COLOR');
  // MCP: only judge colors outside the primitive tier (appearance names OK there).
  const semanticColors = colors.filter((v) => {
    const col = colNames.get(v.variableCollectionId) || '';
    const pathHead = nameSegments(v.name)[0] || '';
    return !isPrimitiveCollectionName(col) && !isPrimitiveCollectionName(pathHead);
  });
  const visual = semanticColors.filter((v) => isVisualColorName(v.name));
  const semanticScore = semanticColors.length
    ? clamp((1 - visual.length / semanticColors.length) * 100)
    : 100;
  const withPath = colors.filter((v) => /[/.]/.test(String(v.name || ''))).length;
  const pathScore = colors.length ? Math.round((withPath / colors.length) * 100) : 100;
  const score = clamp((semanticScore + pathScore) / 2);
  return category({
    id: 'naming-semantics',
    label: 'Naming & Semantics',
    shortLabel: 'Naming',
    weight: WEIGHTS['naming-semantics'],
    score,
    findings: [
      finding({
        id: 'naming-variable-semantic',
        label: 'Variable naming',
        score: semanticScore,
        details: semanticColors.length
          ? visual.length
            ? `${visual.length} of ${semanticColors.length} color variables use visual names instead of semantic names.`
            : `All ${semanticColors.length} color variables use semantic names.`
          : colors.length
            ? `All ${colors.length} color variables are in primitive collections, where appearance names like blue/500 are expected. There are no semantic color tokens to check.`
            : 'No color variables to evaluate.',
        examples: visual.slice(0, 5).map((v) => v.name),
      }),
      finding({
        id: 'naming-path-style',
        label: 'Path-style color names',
        score: pathScore,
        details: colors.length
          ? `${withPath}/${colors.length} color variables use path delimiters (/ or .).`
          : 'No color variables to evaluate.',
      }),
    ],
  });
}

function isSemanticCollectionName(name) {
  return /\b(semantic|semantics|alias|aliases|theme|themes|sys|system|tier\s*2)\b/i.test(
    String(name || '')
  );
}

function isComponentCollectionName(name) {
  return /\b(component|components|comp|tier\s*3)\b/i.test(String(name || ''));
}

/**
 * Brad-style tier ladder from collection names (detecting, not inventing aliases).
 * tokensOnly Foundations files are scored on Primitive → Semantic only — component-tier
 * collections live in the Components library / code, not as Foundations variable sets.
 */
function scoreTokenTierFinding(collections, variables, { tokensOnly = false } = {}) {
  const cols = collections || [];
  let primitive = 0;
  let semantic = 0;
  let component = 0;
  for (const c of cols) {
    const n = c.name || '';
    if (isPrimitiveCollectionName(n)) primitive += 1;
    else if (isComponentCollectionName(n)) component += 1;
    else if (isSemanticCollectionName(n)) semantic += 1;
    else if (cols.length >= 2) semantic += 1; // second+ non-primitive collection counts as mid-tier
  }
  // Path-depth signal when collections are flatly named
  const pathDeep = (variables || []).filter((v) => nameSegments(v.name).length >= 2).length;
  const pathRatio = variables?.length ? pathDeep / variables.length : 0;
  if (primitive === 0 && pathRatio >= 0.5 && cols.length >= 1) {
    // Hierarchical names often encode tier1/tier2 even inside one collection
    primitive = 1;
    if (pathRatio >= 0.75) semantic = Math.max(semantic, 1);
  }
  const coreTiers = [primitive > 0, semantic > 0].filter(Boolean).length;
  const tiers = [primitive > 0, semantic > 0, component > 0].filter(Boolean).length;
  let score = 40;
  if (tokensOnly) {
    // Foundations tokens-only: Primitive + Semantic is a full ladder here.
    if (coreTiers >= 2) score = 100;
    else if (coreTiers === 1) score = cols.length >= 2 ? 60 : 45;
    else if (cols.length === 0) score = 0;
  } else if (tiers >= 3) score = 100;
  else if (tiers === 2) score = 85;
  else if (tiers === 1) score = cols.length >= 2 ? 60 : 45;
  else if (cols.length === 0) score = 0;
  const parts = [];
  if (primitive) parts.push(`${primitive} primitive`);
  if (semantic) parts.push(`${semantic} semantic/alias`);
  if (component) parts.push(`${component} component`);
  let details;
  if (cols.length === 0) {
    details = tokensOnly
      ? 'No collections to judge a primitive → semantic tier ladder.'
      : 'No collections to judge a primitive → semantic → component tier ladder.';
  } else if (tokensOnly && coreTiers >= 2) {
    details = `Tier signals present: ${parts.join(', ')}. Tokens-only Foundations expects Primitive → Semantic (component usage lives in Components / code).`;
  } else if (!tokensOnly && tiers >= 3) {
    details = `Tier signals present: ${parts.join(', ')}. Three-tier architecture is detectable.`;
  } else if (!tokensOnly && tiers === 2) {
    details = `Tier signals present: ${parts.join(', ')}. Two tiers detected — add a distinct component-tier collection when this file owns component tokens.`;
  } else if (tokensOnly && coreTiers === 1) {
    details = `Partial tier ladder (${parts.join(', ') || 'unclassified'}). Prefer distinct primitive vs semantic collections.`;
  } else {
    details = `Weak tier ladder (${parts.join(', ') || 'unclassified'}). Prefer distinct primitive vs semantic${tokensOnly ? '' : ' (vs component)'} collections — same idea as ds-token-architecture.`;
  }
  return finding({
    id: 'token-tier-ladder',
    label: 'Token tier ladder',
    score,
    details,
    examples: cols.slice(0, 6).map((c) => c.name).filter(Boolean),
  });
}

function scoreTokenArchitecture(data) {
  if (!data.variablesAvailable) {
    return unavailableCategory(
      'token-architecture',
      'Token Architecture',
      'Tokens',
      WEIGHTS['token-architecture'],
      varsUnavailableReason(data)
    );
  }
  const cols = data.collections;
  const vars = data.variables;
  // MCP token-collection-org
  const colScore = cols.length >= 3 ? 100 : cols.length === 2 ? 80 : cols.length === 1 ? 50 : 0;
  // MCP token-type-distribution (COLOR / FLOAT / STRING — not BOOLEAN)
  const types = new Set(vars.map(varType).filter(Boolean));
  const want = ['COLOR', 'FLOAT', 'STRING'];
  const typeHits = want.filter((t) => types.has(t)).length;
  const typeScore = Math.round((typeHits / want.length) * 100);
  const modeFinding = scoreModeCoverageFinding(cols);
  const tierFinding = scoreTokenTierFinding(cols, vars, { tokensOnly: !!data.tokensOnly });
  const findings = [
    finding({
      id: 'token-collection-org',
      label: 'Collection organization',
      score: colScore,
      details:
        cols.length === 0
          ? 'No variable collections found. Organize variables into collections.'
          : `${cols.length} collection${cols.length === 1 ? '' : 's'} found.`,
      examples: cols.slice(0, 6).map((c) => c.name).filter(Boolean),
    }),
    modeFinding,
    tierFinding,
    finding({
      id: 'token-type-distribution',
      label: 'Type distribution',
      score: typeScore,
      details: `${typeHits} of ${want.length} expected types (COLOR, FLOAT, STRING) present. Found: ${[...types].join(', ') || 'none'}.`,
    }),
  ];
  // Bridge inventories lack valuesByMode / descriptions — do not invent alias/description zeros.
  const score = clamp(findings.reduce((sum, f) => sum + f.score, 0) / findings.length);
  return category({
    id: 'token-architecture',
    label: 'Token Architecture',
    shortLabel: 'Tokens',
    weight: WEIGHTS['token-architecture'],
    score,
    findings,
  });
}

function unpublishedName(name) {
  const s = String(name || '').trim();
  return s.startsWith('_') || s.startsWith('.');
}

function scoreComponentMetadata(data) {
  if (data.tokensOnly) {
    // Don't invent a "good" overall from deferred metadata alone when Bridge vars
    // haven't arrived yet — that reads as healthy while every real gauge is blank.
    if (!data.variablesAvailable) {
      return unavailableCategory(
        'component-metadata',
        'Component Metadata',
        'Components',
        WEIGHTS['component-metadata'],
        'Tokens-only profile — waiting on Foundations variable inventory before scoring. UI components stay deferred to the Components library.'
      );
    }
    return category({
      id: 'component-metadata',
      label: 'Component Metadata',
      shortLabel: 'Components',
      weight: WEIGHTS['component-metadata'],
      score: 100,
      findings: [
        finding({
          id: 'meta-tokens-only',
          label: 'Tokens-only library',
          score: 100,
          severity: 'info',
          details:
            'Profile marks Foundations as tokens-only — Component Metadata is deferred (UI taxonomy lives in Components).',
        }),
      ],
    });
  }
  if (!data.componentsAvailable) {
    return unavailableCategory(
      'component-metadata',
      'Component Metadata',
      'Components',
      WEIGHTS['component-metadata'],
      'Component inventory unavailable — open the Components library with Desktop Bridge.'
    );
  }
  const roots = [...data.componentSets, ...data.components].filter((c) => !unpublishedName(c.name));
  const withPage = roots.filter((c) => c.page).length;
  const sets = data.componentSets.filter((c) => !unpublishedName(c.name));
  const variantRich = sets.filter((c) => (c.variants || []).length >= 2).length;
  const pageScore = roots.length ? Math.round((withPage / roots.length) * 100) : 100;
  const variantScore = sets.length ? Math.round((variantRich / sets.length) * 100) : 100;
  const score = clamp(pageScore * 0.4 + variantScore * 0.6);
  return category({
    id: 'component-metadata',
    label: 'Component Metadata',
    shortLabel: 'Components',
    weight: WEIGHTS['component-metadata'],
    score,
    findings: [
      finding({
        id: 'meta-count',
        label: 'Published roots',
        score: roots.length ? 100 : 0,
        details: `${roots.length} published component/set root(s) (excluding _/. prefixes).`,
      }),
      finding({
        id: 'meta-variants',
        label: 'Variant structure',
        score: variantScore,
        details: `${variantRich}/${sets.length || 0} sets have 2+ variants.`,
      }),
    ],
  });
}

function scoreAccessibility(data) {
  if (!data.variablesAvailable) {
    return unavailableCategory(
      'accessibility',
      'Accessibility',
      'A11y',
      WEIGHTS.accessibility,
      'Variable data unavailable — semantic/contrast token checks need Foundations Bridge inventory.'
    );
  }
  const colors = data.variables.filter((v) => varType(v) === 'COLOR');
  const semantic = /error|warning|success|danger|info|positive|disabled|focus/i;
  const hits = colors.filter((v) => semantic.test(String(v.name || '')));
  const families = ['error', 'warning', 'success', 'danger', 'info', 'positive', 'disabled'];
  const familyHits = families.filter((f) =>
    colors.some((v) => String(v.name || '').toLowerCase().includes(f))
  ).length;
  const familyScore = Math.round((familyHits / families.length) * 100);
  // Without resolved hex pairs we cannot WCAG-score; treat semantic coverage as the live signal.
  const score = clamp(familyScore);
  return category({
    id: 'accessibility',
    label: 'Accessibility',
    shortLabel: 'A11y',
    weight: WEIGHTS.accessibility,
    score,
    findings: [
      finding({
        id: 'a11y-semantic-colors',
        label: 'Semantic color naming',
        score: familyScore,
        details: `${familyHits}/${families.length} semantic families present in color names; ${hits.length} matching variables.`,
        examples: hits.slice(0, 6).map((v) => v.name),
      }),
      finding({
        id: 'a11y-contrast-note',
        label: 'Color contrast',
        score: 100,
        severity: 'info',
        details:
          'Live Bridge inventories do not include resolved color pairs — run Console MCP audit or DS-repo Check! for WCAG pair scoring.',
      }),
    ],
  });
}

const NAME_DELIMITERS = ['/', '.', '-', '_'];

/** MCP consistency-delimiter: ratio of dominant delimiter among delimited names. */
function scoreDelimiterConsistencyFinding(variables) {
  const names = variables.map((v) => String(v.name || '')).filter(Boolean);
  if (!names.length) {
    return finding({
      id: 'consistency-delimiter',
      label: 'Naming delimiter consistency',
      score: 100,
      severity: 'info',
      details: 'No variables to evaluate.',
    });
  }
  const counts = new Map(NAME_DELIMITERS.map((d) => [d, 0]));
  for (const name of names) {
    for (const d of NAME_DELIMITERS) {
      if (name.includes(d)) counts.set(d, (counts.get(d) || 0) + 1);
    }
  }
  const withDelim = names.filter((n) => NAME_DELIMITERS.some((d) => n.includes(d)));
  if (!withDelim.length) {
    return finding({
      id: 'consistency-delimiter',
      label: 'Naming delimiter consistency',
      score: 100,
      severity: 'pass',
      details: 'No delimiters used in variable names (single-segment names).',
    });
  }
  let dominant = '/';
  let dominantCount = 0;
  for (const [d, count] of counts) {
    if (count > dominantCount) {
      dominant = d;
      dominantCount = count;
    }
  }
  const ratio = dominantCount / withDelim.length;
  const delimScore = clamp(ratio * 100);
  const nonDominant = variables
    .filter((v) => {
      const name = String(v.name || '');
      if (!NAME_DELIMITERS.some((d) => name.includes(d))) return false;
      return !name.includes(dominant);
    })
    .map((v) => v.name)
    .slice(0, 5);
  return finding({
    id: 'consistency-delimiter',
    label: 'Naming delimiter consistency',
    score: delimScore,
    details: `${Math.round(ratio * 100)}% of variables use "${dominant}" as delimiter. Consistent delimiter usage improves navigability.`,
    examples: nonDominant.length ? nonDominant : undefined,
  });
}

function scoreConsistency(data) {
  if (!data.variablesAvailable) {
    return unavailableCategory(
      'consistency',
      'Consistency',
      'Consistency',
      WEIGHTS.consistency,
      'Variable data unavailable.'
    );
  }
  const delimFinding = scoreDelimiterConsistencyFinding(data.variables);
  // Bridge inventories lack mode-name / size-value samples — keep a soft FLOAT presence signal.
  const floats = data.variables.filter((v) => varType(v) === 'FLOAT');
  const floatFinding = finding({
    id: 'consistency-numeric-tokens',
    label: 'Numeric tokens',
    score: floats.length ? 100 : 50,
    severity: floats.length ? 'pass' : 'info',
    details: `${floats.length} FLOAT variable(s) (spacing/radius/size scales).`,
  });
  const findings = [delimFinding, floatFinding];
  const score = clamp(findings.reduce((sum, f) => sum + f.score, 0) / findings.length);
  return category({
    id: 'consistency',
    label: 'Consistency',
    shortLabel: 'Consistency',
    weight: WEIGHTS.consistency,
    score,
    findings,
  });
}

function scoreCoverage(data) {
  if (data.tokensOnly) {
    if (!data.variablesAvailable) {
      return unavailableCategory(
        'coverage',
        'Coverage',
        'Coverage',
        WEIGHTS.coverage,
        'Variable data unavailable — token coverage cannot be scored yet.'
      );
    }
    const types = new Set(data.variables.map(varType).filter(Boolean));
    const want = ['COLOR', 'FLOAT', 'STRING'];
    const hits = want.filter((t) => types.has(t)).length;
    const typeScore = Math.round((hits / want.length) * 100);
    const countScore =
      data.variables.length >= 50 ? 100 : data.variables.length >= 20 ? 70 : data.variables.length ? 40 : 0;
    const colScore =
      data.collections.length >= 3 ? 100 : data.collections.length === 2 ? 70 : data.collections.length ? 40 : 0;
    const score = clamp(typeScore * 0.4 + countScore * 0.35 + colScore * 0.25);
    return category({
      id: 'coverage',
      label: 'Coverage',
      shortLabel: 'Coverage',
      weight: WEIGHTS.coverage,
      score,
      findings: [
        finding({
          id: 'cov-types',
          label: 'Token type coverage',
          score: typeScore,
          details: `Types: ${[...types].join(', ') || 'none'}.`,
        }),
        finding({
          id: 'cov-count',
          label: 'Variable count health',
          score: countScore,
          details: `${data.variables.length} local variable(s).`,
        }),
        finding({
          id: 'cov-collections',
          label: 'Collection completeness',
          score: colScore,
          details: `${data.collections.length} collection(s).`,
        }),
        finding({
          id: 'cov-core-deferred',
          label: 'Core component presence',
          score: 100,
          severity: 'info',
          details: 'Tokens-only profile — core UI component coverage deferred to the Components library.',
        }),
      ],
    });
  }

  if (!data.variablesAvailable && !data.componentsAvailable) {
    return unavailableCategory(
      'coverage',
      'Coverage',
      'Coverage',
      WEIGHTS.coverage,
      'Neither variables nor components inventory is available yet.'
    );
  }

  const types = new Set(data.variables.map(varType).filter(Boolean));
  const typeScore = data.variablesAvailable
    ? Math.round((['COLOR', 'FLOAT', 'STRING'].filter((t) => types.has(t)).length / 3) * 100)
    : 0;
  const roots = [...data.componentSets, ...data.components].filter((c) => !unpublishedName(c.name));
  const core = ['button', 'input', 'card', 'dialog', 'modal', 'nav', 'alert', 'toast'];
  const blob = roots.map((c) => String(c.name || '').toLowerCase()).join(' ');
  const coreHits = core.filter((k) => blob.includes(k)).length;
  const coreScore = data.componentsAvailable ? Math.round((coreHits / core.length) * 100) : 0;
  const score = clamp(
    (data.variablesAvailable ? typeScore * 0.5 : 0) + (data.componentsAvailable ? coreScore * 0.5 : typeScore)
  );
  return category({
    id: 'coverage',
    label: 'Coverage',
    shortLabel: 'Coverage',
    weight: WEIGHTS.coverage,
    score,
    findings: [
      finding({
        id: 'cov-types',
        label: 'Token type coverage',
        score: data.variablesAvailable ? typeScore : 0,
        unavailable: !data.variablesAvailable,
        details: data.variablesAvailable
          ? `Types: ${[...types].join(', ') || 'none'}.`
          : 'Variables unavailable.',
      }),
      finding({
        id: 'cov-core',
        label: 'Core component presence',
        score: data.componentsAvailable ? coreScore : 0,
        unavailable: !data.componentsAvailable,
        details: data.componentsAvailable
          ? `${coreHits}/${core.length} core patterns matched by name.`
          : 'Components inventory unavailable.',
      }),
    ],
  });
}

/**
 * @param {object} profile — Check! profile (resolved or raw with libraries)
 * @param {object|null} snapshot — monitor Bridge snapshot
 */
function inventoryWaitReason(data, snapshot) {
  if (!data.fileKey) {
    return 'Status pack / Check! profile has no Foundations/publisher library fileKey.';
  }
  if (!snapshot) {
    return 'No Bridge snapshot yet — connect Desktop Bridge in Figma.';
  }
  if (!data.bridgeConnected) {
    return 'Desktop Bridge is not connected.';
  }
  if (data.foundationsConnected && !data.variablesAvailable) {
    return (
      'Foundations is Bridge-connected, but variable inventory has not arrived yet. ' +
      'Focus the Foundations tab for a few seconds (or Refresh health) while the multi-file crawl finishes.'
    );
  }
  if (!data.foundationsConnected) {
    return 'Open the Foundations library with Desktop Bridge connected, then Refresh health.';
  }
  return null;
}

function scoreSystemHealth(profile, snapshot) {
  const data = adaptSnapshotForHealth(profile || {}, snapshot || null);
  const reasonSkip = inventoryWaitReason(data, snapshot);

  // Foundations health is variable-led (especially tokensOnly). Component inventory
  // alone must not hide the "vars not crawled yet" wait state.
  const waitingOnVariables = Boolean(reasonSkip && !data.variablesAvailable);
  if (waitingOnVariables && (data.tokensOnly || !data.componentsAvailable)) {
    return {
      ok: false,
      available: false,
      required: data.required,
      overall: null,
      status: 'unavailable',
      categories: [],
      summary: [reasonSkip],
      generatedAt: new Date().toISOString(),
      fileKey: data.fileKey,
      fileName: data.fileName,
      source: data.source,
      meta: {
        variableCount: 0,
        collectionCount: 0,
        componentCount: data.components.length,
        componentSetCount: data.componentSets.length,
        tokensOnly: data.tokensOnly,
        foundationsConnected: !!data.foundationsConnected,
        bridgeConnected: !!data.bridgeConnected,
      },
      slim: { overall: null, status: 'unavailable', categories: [] },
    };
  }

  const rawCategories = [
    scoreNamingSemantics(data),
    scoreTokenArchitecture(data),
    scoreComponentMetadata(data),
    scoreAccessibility(data),
    scoreConsistency(data),
    scoreCoverage(data),
  ];
  const healthCfg = healthConfig(profile || {});
  const categories = applyOwnershipMutes(rawCategories, {
    ...healthCfg,
    ...(profile?.health && typeof profile.health === 'object' ? profile.health : {}),
  });

  const scored = categories.filter((c) => !c.unavailable);
  const overall =
    scored.length === 0
      ? null
      : clamp(scored.reduce((sum, c) => sum + c.score * c.weight, 0) / scored.reduce((s, c) => s + c.weight, 0));

  const status = overall == null ? 'unavailable' : getStatus(overall);
  const summary = [];
  for (const c of categories) {
    for (const f of c.findings || []) {
      if (f.unavailable || f.ownershipMuted) continue;
      if (f.severity === 'fail' || f.severity === 'warning') {
        summary.push(`[${c.shortLabel}] ${f.label}: ${f.details || ''}`.trim());
      }
    }
  }

  const available = scored.length > 0;
  const report = {
    ok: available || !data.required,
    available,
    required: data.required,
    overall,
    status,
    categories,
    summary: summary.slice(0, 6),
    generatedAt: new Date().toISOString(),
    fileKey: data.fileKey,
    fileName: data.fileName,
    source: data.source,
    meta: {
      variableCount: data.variables.length,
      collectionCount: data.collections.length,
      componentCount: data.components.length,
      componentSetCount: data.componentSets.length,
      tokensOnly: data.tokensOnly,
    },
    slim: {
      overall,
      status,
      categories: categories.map((c) => ({
        id: c.id,
        shortLabel: c.shortLabel,
        score: c.unavailable ? null : c.score,
        unavailable: !!c.unavailable,
      })),
    },
  };
  return report;
}

module.exports = {
  WEIGHTS,
  scoreSystemHealth,
  scoreNamingSemantics,
  scoreTokenArchitecture,
  scoreTokenTierFinding,
  scoreModeCoverageFinding,
  scoreComponentMetadata,
  scoreAccessibility,
  scoreConsistency,
  scoreCoverage,
};
