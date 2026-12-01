/**
 * Six-category System Health scorer (Console MCP–aligned weights).
 * Marks variable-dependent categories unavailable when Bridge vars are missing
 * (does not emit fake zeros).
 */
const { clamp, getStatus, getSeverity, finding, category } = require('./types');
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
  const colors = vars.filter((v) => varType(v) === 'COLOR');
  const withSlash = colors.filter((v) => String(v.name || '').includes('/')).length;
  const semanticHints = /error|warning|success|danger|info|positive|brand|neutral/i;
  const semantic = colors.filter((v) => semanticHints.test(String(v.name || ''))).length;
  const slashScore = colors.length ? Math.round((withSlash / colors.length) * 100) : 100;
  const semanticScore = colors.length ? Math.min(100, Math.round((semantic / Math.max(8, colors.length * 0.05)) * 100)) : 100;
  // Prefer path-style names; semantic families are a soft signal.
  const score = clamp(slashScore * 0.7 + Math.min(100, semanticScore) * 0.3);
  return category({
    id: 'naming-semantics',
    label: 'Naming & Semantics',
    shortLabel: 'Naming',
    weight: WEIGHTS['naming-semantics'],
    score,
    findings: [
      finding({
        id: 'naming-path-style',
        label: 'Path-style color names',
        score: slashScore,
        details: colors.length
          ? `${withSlash}/${colors.length} color variables use path delimiters (/).`
          : 'No color variables to evaluate.',
      }),
      finding({
        id: 'naming-semantic-families',
        label: 'Semantic color families',
        score: Math.min(100, semanticScore),
        details: `${semantic} color name(s) hint at semantic roles (brand/error/success/…).`,
        examples: colors
          .filter((v) => semanticHints.test(String(v.name || '')))
          .slice(0, 5)
          .map((v) => v.name),
      }),
    ],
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
  const colScore = cols.length >= 3 ? 100 : cols.length === 2 ? 70 : cols.length === 1 ? 40 : 0;
  const types = new Set(vars.map(varType).filter(Boolean));
  const want = ['COLOR', 'FLOAT', 'STRING', 'BOOLEAN'];
  const typeHits = want.filter((t) => types.has(t)).length;
  const typeScore = Math.round((typeHits / want.length) * 100);
  const multiMode = cols.filter((c) => (c.modes || []).length >= 2).length;
  const modeScore = cols.length ? Math.min(100, Math.round((multiMode / cols.length) * 100 + 40)) : 0;
  const score = clamp(colScore * 0.35 + typeScore * 0.35 + modeScore * 0.3);
  return category({
    id: 'token-architecture',
    label: 'Token Architecture',
    shortLabel: 'Tokens',
    weight: WEIGHTS['token-architecture'],
    score,
    findings: [
      finding({
        id: 'arch-collections',
        label: 'Collection organization',
        score: colScore,
        details: `${cols.length} variable collection(s).`,
        examples: cols.slice(0, 6).map((c) => c.name).filter(Boolean),
      }),
      finding({
        id: 'arch-types',
        label: 'Type distribution',
        score: typeScore,
        details: `Types present: ${[...types].join(', ') || 'none'}.`,
      }),
      finding({
        id: 'arch-modes',
        label: 'Mode coverage',
        score: modeScore,
        details: `${multiMode}/${cols.length} collection(s) define 2+ modes.`,
      }),
    ],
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
  const names = data.variables.map((v) => String(v.name || '')).filter(Boolean);
  const slash = names.filter((n) => n.includes('/')).length;
  const dash = names.filter((n) => n.includes('-') && !n.includes('/')).length;
  const dominant = slash >= dash ? 'slash' : 'dash';
  const dominantCount = dominant === 'slash' ? slash : dash;
  const delimScore = names.length ? Math.round((dominantCount / names.length) * 100) : 100;
  const floats = data.variables.filter((v) => varType(v) === 'FLOAT');
  const score = clamp(delimScore);
  return category({
    id: 'consistency',
    label: 'Consistency',
    shortLabel: 'Consistency',
    weight: WEIGHTS.consistency,
    score,
    findings: [
      finding({
        id: 'consist-delimiter',
        label: 'Naming delimiter consistency',
        score: delimScore,
        details: names.length
          ? `${dominantCount}/${names.length} names use the dominant ${dominant} style.`
          : 'No variables to evaluate.',
      }),
      finding({
        id: 'consist-floats',
        label: 'Numeric tokens',
        score: floats.length ? 100 : 50,
        severity: floats.length ? 'pass' : 'info',
        details: `${floats.length} FLOAT variable(s) (spacing/radius/size scales).`,
      }),
    ],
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
    ? Math.round((['COLOR', 'FLOAT', 'STRING', 'BOOLEAN'].filter((t) => types.has(t)).length / 4) * 100)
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

  const categories = [
    scoreNamingSemantics(data),
    scoreTokenArchitecture(data),
    scoreComponentMetadata(data),
    scoreAccessibility(data),
    scoreConsistency(data),
    scoreCoverage(data),
  ];

  const scored = categories.filter((c) => !c.unavailable);
  const overall =
    scored.length === 0
      ? null
      : clamp(scored.reduce((sum, c) => sum + c.score * c.weight, 0) / scored.reduce((s, c) => s + c.weight, 0));

  const status = overall == null ? 'unavailable' : getStatus(overall);
  const summary = [];
  for (const c of categories) {
    for (const f of c.findings || []) {
      if (f.unavailable) continue;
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
  scoreComponentMetadata,
  scoreAccessibility,
  scoreConsistency,
  scoreCoverage,
};
