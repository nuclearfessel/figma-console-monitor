/**
 * Classify whether current Figma selection / recent edits are likely to
 * change Simple DS code or put Storybook out of alignment.
 */

function loadCatalog() {
  try {
    return require('../shared/simple-ds-impact.json');
  } catch {
    return null;
  }
}

function normalizeId(id) {
  return String(id || '').trim();
}

function matchContracts(catalog, fileKey, nodeIds, nodeNames) {
  const ids = new Set((nodeIds || []).map(normalizeId).filter(Boolean));
  const names = new Set(
    (nodeNames || []).map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
  );
  const hits = [];
  for (const c of catalog.contracts || []) {
    if (c.fileKey && fileKey && c.fileKey !== fileKey) continue;
    const idHit = c.nodeId && ids.has(c.nodeId);
    const nameHit = c.name && names.has(String(c.name).toLowerCase());
    if (idHit || nameHit) hits.push(c);
  }
  return hits;
}

/**
 * @param {any} snapshot monitor /monitor JSON
 * @param {any} [catalog]
 */
function analyzeCodeImpact(snapshot, catalog = loadCatalog()) {
  if (!snapshot) {
    return {
      level: 'unknown',
      title: 'Code impact unknown',
      summary: 'No live Figma snapshot yet.',
      details: [],
      matched: [],
    };
  }
  if (!catalog) {
    return {
      level: 'unknown',
      title: 'Code impact catalog missing',
      summary: 'Run sync-simple-ds-impact to load Simple DS contracts.',
      details: [],
      matched: [],
    };
  }

  const active = snapshot.activeFile || null;
  const fileKey = active?.fileKey || null;
  const fileName = active?.fileName || '—';
  const page = active?.currentPage || null;
  const selNodes = snapshot.selection?.nodes || [];
  const nodeIds = selNodes.map((n) => n.id);
  const nodeNames = selNodes.map((n) => n.name);

  const recent = (snapshot.documentChanges || []).slice(-8);
  for (const change of recent) {
    for (const id of change.changedNodeIds || []) nodeIds.push(id);
  }

  const details = [];
  const matched = matchContracts(catalog, fileKey, nodeIds, nodeNames);

  if (!fileKey) {
    return {
      level: 'unknown',
      title: 'Waiting on a Figma file',
      summary: 'Open a file with Desktop Bridge to judge code/Storybook impact.',
      details,
      matched,
    };
  }

  if (fileKey === catalog.foundationsFileKey) {
    const level = 'tokens';
    details.push(catalog.notes.foundations);
    if (page) details.push(`Page: ${page}`);
    if (matched.length) {
      details.push(
        'Selection also matches contracted surface(s): ' +
          matched.map((m) => `${m.name} → ${m.storybookTitle || 'Storybook'}`).join('; ')
      );
    }
    return {
      level,
      title: 'May change tokens / Storybook foundations',
      summary:
        `${fileName}: Foundations edits can change generated tokens and put code out of alignment until you regenerate and checks pass.`,
      details,
      matched,
    };
  }

  if (fileKey === catalog.componentsFileKey) {
    if (matched.length) {
      const mirrored = matched.filter((m) => m.source === 'figma' && m.affectsCode !== false);
      const codeFirst = matched.filter((m) => m.source === 'code');
      if (mirrored.length) {
        details.push(catalog.notes.componentsMirrored);
        for (const m of mirrored) {
          details.push(`${m.name} ↔ ${m.storybookTitle || 'Storybook'} (Figma node ${m.nodeId || '—'})`);
        }
        return {
          level: 'drift-risk',
          title: 'Likely to drift code / Storybook',
          summary:
            `Editing contracted Simple DS component(s): ${mirrored.map((m) => m.name).join(', ')}. Sync code and re-check before treating Storybook as aligned.`,
          details,
          matched: mirrored,
        };
      }
      if (codeFirst.length) {
        details.push(catalog.notes.codeFirst);
        for (const m of codeFirst) {
          details.push(`${m.name} → ${m.storybookTitle || 'Storybook'} (code-first)`);
        }
        return {
          level: 'code-first',
          title: 'Code is the source of truth',
          summary:
            `This surface is code-first in Simple DS. Figma edits here do not automatically change published code/Storybook.`,
          details,
          matched: codeFirst,
        };
      }
    }

    details.push(catalog.notes.componentsUntracked);
    if (selNodes.length) {
      details.push(
        'Selected: ' +
          selNodes
            .slice(0, 4)
            .map((n) => `${n.name || '—'} (${n.id})`)
            .join('; ')
      );
    }
    return {
      level: 'untracked',
      title: 'Probably won’t change published code yet',
      summary:
        `${fileName}: edit is in the Components library but not matched to a contracted Storybook/code surface.`,
      details,
      matched,
    };
  }

  details.push(catalog.notes.outside);
  details.push(`Open file key: ${fileKey}`);
  return {
    level: 'none',
    title: 'Won’t change Simple DS code / Storybook',
    summary:
      `${fileName} is outside Foundations/Components. These edits stay local to Figma unless you later move them into a contracted DS surface.`,
    details,
    matched,
  };
}

module.exports = { analyzeCodeImpact, loadCatalog, matchContracts };
