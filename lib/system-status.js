/**
 * Simple DS System Status helpers for the monitors (Check! vocabulary).
 */

function loadPack() {
  try {
    return require('../shared/simple-ds-system-status.json');
  } catch {
    return null;
  }
}

function worstStatus(checks) {
  const order = ['Drift', 'Not checked', 'Not mirrored', 'N/A', 'Agree'];
  for (const tag of order) {
    if ((checks || []).some((c) => c.status === tag)) return tag;
  }
  return 'Agree';
}

/**
 * Live implication: what the open Figma file/selection means for system drift.
 */
function liveImplication(pack, snapshot) {
  if (!pack) {
    return {
      level: 'unknown',
      title: 'System Status not loaded',
      summary: 'Run sync-simple-ds-status (or update-mcp) so the monitor can mirror Check!.',
      related: [],
    };
  }
  if (!snapshot?.activeFile?.fileKey) {
    return {
      level: 'idle',
      title: 'No Figma file sharing',
      summary: 'Open Foundations or Components with Desktop Bridge to watch for design↔code drift.',
      related: [],
    };
  }

  const fileKey = snapshot.activeFile.fileKey;
  const fileName = snapshot.activeFile.fileName || 'Figma file';
  const page = snapshot.activeFile.currentPage || null;
  const sel = snapshot.selection?.nodes || [];
  const names = new Set(sel.map((n) => String(n.name || '').toLowerCase()));
  const ids = new Set(sel.map((n) => n.id));

  const related = (pack.surfaces || []).filter((s) => {
    if (s.fileKey && s.fileKey === fileKey) {
      if (s.nodeId && ids.has(s.nodeId)) return true;
      if (s.name && names.has(String(s.name).toLowerCase())) return true;
      if (fileKey === pack.foundationsFileKey && s.area === 'Foundations') {
        if (!page) return true;
        const pageKey = page.toLowerCase();
        const nameKey = String(s.name).toLowerCase();
        if (nameKey.includes(pageKey) || pageKey.includes(nameKey.split(' / ')[0])) return true;
        if (pageKey.includes('icon') && nameKey.includes('icon')) return true;
        if (pageKey.includes('color') && nameKey.includes('color')) return true;
        if (pageKey.includes('type') && nameKey.includes('typograph')) return true;
        if (pageKey.includes('space') && nameKey.includes('spac')) return true;
        if (pageKey.includes('radius') && nameKey.includes('radius')) return true;
        if (pageKey.includes('stroke') && nameKey.includes('stroke')) return true;
      }
      if (fileKey === pack.componentsFileKey && s.area === 'Components' && !s.nodeId) return false;
    }
    return false;
  });

  // If foundations file but no page match, relate all foundations.
  let hits = related;
  if (!hits.length && fileKey === pack.foundationsFileKey) {
    hits = (pack.surfaces || []).filter((s) => s.area === 'Foundations');
  }

  const drifted = hits.filter((s) => !s.agrees || s.checks.some((c) => c.status === 'Drift'));
  const unchecked = hits.filter((s) => s.checks.some((c) => c.status === 'Not checked'));

  if (fileKey !== pack.foundationsFileKey && fileKey !== pack.componentsFileKey) {
    return {
      level: 'outside',
      title: 'Outside Simple DS libraries',
      summary: `${fileName} is not Foundations/Components — edits here do not move System Status until they land in a contracted DS surface.`,
      related: [],
    };
  }

  if (drifted.length) {
    return {
      level: 'drift',
      title: 'Editing a surface that already has Drift',
      summary:
        `${fileName}${page ? ` · ${page}` : ''}: ${drifted.map((d) => d.name).join(', ')} still disagree between design and code. Fix toward the system source of truth (same as Check!).`,
      related: drifted,
    };
  }

  if (hits.length && unchecked.length === hits.length) {
    return {
      level: 'unchecked',
      title: 'In scope — not fully checked yet',
      summary:
        `${fileName}${page ? ` · ${page}` : ''}: related surfaces still have “Not checked” lanes. Run Check! to refresh System Status.`,
      related: hits,
    };
  }

  if (hits.length) {
    const namesList = [...new Set(hits.map((h) => h.name))].slice(0, 6).join(', ');
    return {
      level: 'watch',
      title: 'In contracted Simple DS scope',
      summary:
        `${fileName}${page ? ` · ${page}` : ''}: changes can put code/Storybook out of alignment. Related: ${namesList}. Re-run Check! after you sync.`,
      related: hits,
    };
  }

  if (fileKey === pack.componentsFileKey) {
    return {
      level: 'untracked',
      title: 'Components file — untracked selection',
      summary:
        `${fileName}: selection is not matched to a contracted System Status surface. It may not change published code/Storybook yet.`,
      related: [],
    };
  }

  return {
    level: 'watch',
    title: 'Foundations in scope',
    summary:
      `${fileName}: Foundations edits can drift generated tokens and Storybook until export + Check! pass.`,
    related: hits,
  };
}

function publicStatus(pack, snapshot) {
  const implication = liveImplication(pack, snapshot);
  if (!pack) {
    return { ok: false, implication };
  }
  return {
    ok: true,
    purpose: pack.purpose,
    generatedAt: pack.generatedAt,
    checkedAt: pack.checkedAt,
    lanes: pack.lanes,
    summary: pack.summary,
    drifts: pack.summary?.drifts || [],
    implication,
  };
}

module.exports = {
  loadPack,
  liveImplication,
  publicStatus,
  worstStatus,
};
