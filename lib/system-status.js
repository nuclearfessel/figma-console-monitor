/**
 * System Status helpers for the monitors (Check! vocabulary).
 * Pack is config/fixture for whatever DS is synced — not Simple-DS-only product logic.
 */
const { auditLive } = require('./live-audit');
const { profileFromPack, isComponentsFile, isFoundationsFile, isLibraryFile } = require('./ds-profile');

function loadPack() {
  // Canonical pack name first; SDS-named file is a fixture alias only.
  const candidates = [
    '../shared/system-status.json',
    '../shared/simple-ds-system-status.json',
  ];
  for (const rel of candidates) {
    try {
      return require(rel);
    } catch {
      // try next
    }
  }
  return null;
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
  const profile = profileFromPack(pack);
  if (!pack) {
    return {
      level: 'unknown',
      title: 'System Status not loaded',
      summary: 'Sync a design-system status pack (npm run sync-system-status) so the monitor can mirror Check!.',
      related: [],
    };
  }
  if (!snapshot?.activeFile?.fileKey) {
    return {
      level: 'idle',
      title: 'No Figma file sharing',
      summary: 'Open a contracted library file with Desktop Bridge to watch for design↔code drift.',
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
      if (isFoundationsFile(profile, fileKey) && /foundation|token/i.test(String(s.area || ''))) {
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
      if (isComponentsFile(profile, fileKey) && /component/i.test(String(s.area || '')) && !s.nodeId) {
        return false;
      }
    }
    return false;
  });

  let hits = related;
  if (!hits.length && isFoundationsFile(profile, fileKey)) {
    hits = (pack.surfaces || []).filter((s) => /foundation|token/i.test(String(s.area || '')));
  }

  const drifted = hits.filter((s) => !s.agrees || s.checks.some((c) => c.status === 'Drift'));
  const unchecked = hits.filter((s) => s.checks.some((c) => c.status === 'Not checked'));

  if (!isLibraryFile(profile, fileKey)) {
    return {
      level: 'outside',
      title: 'Outside contracted libraries',
      summary: `${fileName} is not a contracted DS library file — edits here do not move System Status until they land in a contracted surface.`,
      related: [],
    };
  }

  if (drifted.length) {
    return {
      level: 'drift',
      title: 'Editing a surface that already has Drift',
      summary:
        `${fileName}${page ? ` · ${page}` : ''}: ${drifted.map((d) => d.name).join(', ')} still disagree between design, code, Storybook, or docs. Fix toward the system source of truth (same as Check!).`,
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
      title: 'In contracted DS scope',
      summary:
        `${fileName}${page ? ` · ${page}` : ''}: changes can put code/Storybook out of alignment. Related: ${namesList}. Re-run Check! after you sync.`,
      related: hits,
    };
  }

  if (isComponentsFile(profile, fileKey)) {
    // Components surfaces only match when a contracted node/name is selected —
    // not merely because the library file is open (see filter above).
    if (!sel.length) {
      return {
        level: 'watch',
        title: 'Components library in scope',
        summary:
          `${fileName}${page ? ` · ${page}` : ''}: contracted Components library is open. Select a contracted component to focus its System Status surface; live audit still watches the whole file.`,
        related: [],
      };
    }
    const selLabel = sel
      .map((n) => n.name || n.id)
      .filter(Boolean)
      .slice(0, 3)
      .join(', ');
    return {
      level: 'untracked',
      title: 'Components library — selection not in contract',
      summary:
        `${fileName}: “${selLabel}” is not a contracted System Status surface. It may not change published code/Storybook yet.`,
      related: [],
    };
  }

  if (isFoundationsFile(profile, fileKey)) {
    return {
      level: 'watch',
      title: 'Foundations library in scope',
      summary:
        `${fileName}: token/variable edits can drift generated tokens and Storybook until export + Check! pass.`,
      related: hits,
    };
  }

  return {
    level: 'watch',
    title: 'Library file in scope',
    summary: `${fileName}: contracted library file is open — live audit will flag design↔code↔Storybook↔docs gaps.`,
    related: hits,
  };
}

function publicStatus(pack, snapshot, opts = {}) {
  const live = auditLive({
    pack,
    dsRoot: pack?.source || undefined,
    snapshot: snapshot || null,
    dismissedUntracked: opts.dismissedUntracked || null,
  });
  let implication = liveImplication(pack, snapshot);

  const inventoryApiLoaded =
    snapshot != null &&
    (Object.prototype.hasOwnProperty.call(snapshot, 'libraryInventories') ||
      typeof snapshot.monitorApiVersion === 'number');
  if (snapshot?.bridgeConnected && !inventoryApiLoaded) {
    implication = {
      level: 'unchecked',
      title: 'MCP inventory patch not loaded',
      summary:
        'Figma Bridge is connected, but /monitor is not serving library inventories (stale MCP process). Fully quit and reopen Cursor after apply-monitor-api, then wait a few seconds while both library files are crawled.',
      related: [],
    };
  }

  if (live.ok && live.liveDrifts.length) {
    const libDrifts = live.liveDrifts.filter(
      (d) => d.area === 'Libraries' || (d.legs || []).includes('libraries')
    );
    const top = live.liveDrifts.slice(0, 4).map((d) => {
      if (d.ruleId === 'untracked-component') {
        const page = d.page != null && String(d.page).trim() !== '' ? d.page : '—';
        return `${page} / ${d.name}`;
      }
      return d.name;
    });
    const onLib = live.onComponentsFile || live.onFoundationsFile;
    if (libDrifts.length) {
      const behind = [...new Set(libDrifts.map((d) => d.name))].slice(0, 4).join(', ');
      const needsMcpReload = libDrifts.some((d) =>
        String(d.summary || '').includes('monitorApiVersion missing')
      );
      implication = {
        level: 'drift',
        title: needsMcpReload ? 'MCP inventory patch not loaded' : 'Library↔library sync drift',
        summary: needsMcpReload
          ? 'Bridge sees both files, but the running MCP has no library inventory API. Fully quit/reopen Cursor, then wait for the multi-file crawl.'
          : `${libDrifts.length} design-side library dependency issue(s): ${behind}. Also ${live.liveDrifts.length} total live finding(s) across libraries / design / code / Storybook / docs.`,
        related: libDrifts.slice(0, 8),
      };
    } else {
      implication = {
        level: 'drift',
        title: onLib ? 'Live drift detected' : 'Live drift / limp detected',
        summary: `${live.liveDrifts.length} open issue(s) across design↔code↔Storybook↔docs. Examples: ${top.join(', ')}.`,
        related: live.liveDrifts.slice(0, 8),
      };
    }
  }

  if (!pack) {
    return {
      ok: false,
      implication,
      liveDrifts: live.liveDrifts || [],
      liveAudit: { ok: live.ok, detail: live.detail || null },
    };
  }
  return {
    ok: true,
    purpose: pack.purpose,
    generatedAt: pack.generatedAt,
    checkedAt: pack.checkedAt,
    lanes: pack.lanes,
    summary: pack.summary,
    drifts: pack.summary?.drifts || [],
    liveDrifts: live.liveDrifts || [],
    liveAudit: {
      ok: live.ok,
      inventorySource: live.inventorySource,
      variablesInventorySource: live.variablesInventorySource,
      onComponentsFile: live.onComponentsFile,
      onFoundationsFile: live.onFoundationsFile,
      tokenCount: live.tokenCount,
      libraryEdgeCount: live.libraryEdgeCount,
      count: (live.liveDrifts || []).length,
    },
    implication,
  };
}

module.exports = {
  loadPack,
  liveImplication,
  publicStatus,
  worstStatus,
};
