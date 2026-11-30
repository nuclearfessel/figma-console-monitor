/**
 * System Status helpers for the monitors (Check! vocabulary).
 * Pack is config/fixture for whatever DS is synced — not Simple-DS-only product logic.
 */
const fs = require('fs');
const path = require('path');
const { auditLive } = require('./live-audit');
const { profileFromPack, isComponentsFile, isFoundationsFile, isLibraryFile } = require('./ds-profile');

function loadPack() {
  // Prefer active profile pack (Bridge switcher), then canonical mirror, then fixture alias.
  // Always read from disk so Check! / profile switches show up without clearing require.cache.
  const candidates = [];
  try {
    const { getActiveState, activePackPath } = require('./check/registry');
    const { profileId } = getActiveState();
    if (profileId) candidates.push(activePackPath(profileId));
  } catch {
    // registry optional during early boot
  }
  candidates.push(
    path.join(__dirname, '../shared/system-status.json'),
    path.join(__dirname, '../shared/simple-ds-system-status.json')
  );
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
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

/** Structured implication for UI hierarchy: title → where → meaning → next. */
function makeImplication(level, title, { where = '', meaning = '', next = '', related = [] } = {}) {
  const summary = [where, meaning, next].filter(Boolean).join('\n\n');
  return { level, title, where, meaning, next, summary, related };
}

function whereLine(fileName, page, surfaceNames) {
  const bits = [fileName];
  if (page) bits.push(`${page} page`);
  if (surfaceNames?.length) bits.push(surfaceNames.slice(0, 6).join(', '));
  return bits.join(' · ');
}

function libraryLabel(profile, fileKey) {
  if (isComponentsFile(profile, fileKey)) return 'Components';
  if (isFoundationsFile(profile, fileKey)) return 'Foundations';
  return 'Contracted';
}

function isFoundationsArea(surface) {
  return /foundation|token/i.test(String(surface?.area || ''));
}

/**
 * Foundations lanes are often nodeId-less family contracts (e.g. Iconography).
 * Map the open page onto those surfaces — Icons → Iconography, not Stroke & icon.
 */
function foundationsHitsForPage(pack, fileKey, page) {
  if (!page) return [];
  const pageKey = String(page).toLowerCase().trim();
  return (pack.surfaces || []).filter((s) => {
    if (!s.fileKey || s.fileKey !== fileKey || !isFoundationsArea(s)) return false;
    const nameKey = String(s.name || '').toLowerCase();
    if (/^icons?$|^iconography$/i.test(pageKey)) {
      return nameKey === 'iconography' || nameKey === 'icons';
    }
    if (/stroke/i.test(pageKey)) return /stroke/i.test(nameKey);
    if (/color/i.test(pageKey)) return /color/i.test(nameKey);
    if (/type|typograph/i.test(pageKey)) return /typograph/i.test(nameKey);
    if (/space|spacing/i.test(pageKey)) return /spac/i.test(nameKey);
    if (/radius/i.test(pageKey)) return /radius/i.test(nameKey);
    const head = nameKey.split(' / ')[0].trim();
    return pageKey === head || pageKey === nameKey || nameKey.startsWith(`${pageKey} /`);
  });
}

function libraryOpenImplication(label, fileName, page) {
  return makeImplication('watch', `${label} library is open`, {
    where: whereLine(fileName, page),
    meaning:
      label === 'Foundations'
        ? 'You’re in a contracted Foundations library. Open a foundation page (Color, Icons, Typography, …) to focus its contracted surface; live audit still watches the whole file.'
        : `You’re in a contracted ${label} library. Live audit still watches the whole file, but System Status focuses when you select a contracted surface.`,
    next:
      label === 'Foundations'
        ? 'Go to a contracted Foundations page, or keep editing and re-run Check! after you sync tokens/docs.'
        : 'Select a contracted surface on the canvas to see its specific status message.',
  });
}

function untrackedSelectionImplication(fileName, page, sel) {
  const selLabel = sel
    .map((n) => n.name || n.id)
    .filter(Boolean)
    .slice(0, 3)
    .join(', ');
  return makeImplication('untracked', 'Selection is not in the contract', {
    where: whereLine(fileName, page, [selLabel]),
    meaning:
      'What’s selected is not a contracted System Status surface. It may be unpublished, prefixed (_ or .), or simply not listed in the status pack yet — so it may not change published code/Storybook tracking.',
    next:
      'If this should be tracked, add it to the contract/status pack. If it’s intentional WIP, you can keep editing; Clear on Untracked (when listed) hides noise on this PC.',
  });
}

/**
 * Live implication: what the open Figma file/selection means for system drift.
 * Components: selection match → focus; empty → library open; miss → untracked.
 * Foundations: same, plus page → family surface (Icons → Iconography) so glyphs
 * on a contracted Foundations page are not treated as outside the contract.
 */
function liveImplication(pack, snapshot) {
  const profile = profileFromPack(pack);
  if (!pack) {
    return makeImplication('unknown', 'System Status is not loaded', {
      meaning: 'This monitor needs a synced status pack before it can mirror Check!.',
      next: 'On the PC, run npm run sync-system-status (or update-mcp) after Check!, then refresh this monitor.',
    });
  }
  if (!snapshot?.activeFile?.fileKey) {
    return makeImplication('idle', 'No Figma file is sharing yet', {
      meaning: 'Open a contracted library in Figma with Desktop Bridge connected so the monitor can watch design↔code status.',
      next: 'In Figma, open your Components or Foundations library file.',
    });
  }

  const fileKey = snapshot.activeFile.fileKey;
  const fileName = snapshot.activeFile.fileName || 'Figma file';
  const page = snapshot.activeFile.currentPage || null;
  const sel = snapshot.selection?.nodes || [];
  const names = new Set(sel.map((n) => String(n.name || '').toLowerCase()));
  const ids = new Set(sel.map((n) => n.id));

  let hits = (pack.surfaces || []).filter((s) => {
    if (!s.fileKey || s.fileKey !== fileKey) return false;
    if (s.nodeId && ids.has(s.nodeId)) return true;
    if (s.name && names.has(String(s.name).toLowerCase())) return true;
    return false;
  });
  let hitFromPage = false;
  if (!hits.length && isFoundationsFile(profile, fileKey)) {
    hits = foundationsHitsForPage(pack, fileKey, page);
    hitFromPage = hits.length > 0;
  }

  const drifted = hits.filter((s) => !s.agrees || s.checks.some((c) => c.status === 'Drift'));
  const unchecked = hits.filter((s) => s.checks.some((c) => c.status === 'Not checked'));
  const hitNames = [...new Set(hits.map((h) => h.name))];
  const driftNames = [...new Set(drifted.map((d) => d.name))];

  if (!isLibraryFile(profile, fileKey)) {
    return makeImplication('outside', 'Outside contracted libraries', {
      where: fileName,
      meaning:
        'This file is not one of the contracted design-system libraries. Edits here will not change System Status until they land in a contracted Components or Foundations surface.',
      next: 'Open a contracted library file in Figma if you want the monitor to track design↔code↔Storybook status.',
    });
  }

  if (drifted.length) {
    return makeImplication('drift', 'This selection already has Drift', {
      where: whereLine(fileName, page, driftNames),
      meaning:
        'Design, code, Storybook, or docs still disagree for the surface(s) above. Nothing is “done” until those sides match again.',
      next:
        'In Figma and/or the code repo, fix the mismatched side toward the system source of truth (same as Check!). When the fix is synced, run Check! on the PC so System Status refreshes.',
      related: drifted,
    });
  }

  if (hits.length && unchecked.length === hits.length) {
    return makeImplication('unchecked', 'Tracked here — not fully checked yet', {
      where: whereLine(fileName, page, hitNames),
      meaning: hitFromPage
        ? 'This Foundations page maps to a contracted System Status surface, but some Check! lanes are still “Not checked.”'
        : 'This selection maps to a contracted System Status surface, but some Check! lanes are still “Not checked.”',
      next: 'On the PC, run Check! (then sync the status pack if needed) so those lanes update.',
      related: hits,
    });
  }

  if (hits.length) {
    return makeImplication('watch', 'You’re on a tracked surface', {
      where: whereLine(fileName, page, hitNames),
      meaning: hitFromPage
        ? 'This Foundations page maps to a contracted System Status surface that currently agrees. Edits here (including individual icons or tokens on the page) can create drift against code, Storybook, or docs until those stay in sync — nothing is broken yet.'
        : 'This selection matches a contracted System Status surface that currently agrees. Editing it in Figma can create drift against code, Storybook, or docs until those stay in sync — nothing is broken yet.',
      next:
        'Keep editing in Figma as usual. After you sync design changes into code and Storybook, run Check! on the PC so System Status updates.',
      related: hits,
    });
  }

  const label = libraryLabel(profile, fileKey);
  if (!sel.length) {
    return libraryOpenImplication(label, fileName, page);
  }
  return untrackedSelectionImplication(fileName, page, sel);
}

/**
 * Chip order tuned for two-line wrap on narrow / mobile:
 * short chips (docs, figma) sit early so line 1 packs; longer names wrap to line 2.
 */
const LANE_ORDER = [
  'contracts',
  'lintTokens',
  'docs',
  'figma',
  'storybookLinks',
  'interactions',
  'accessibility',
];

/**
 * Ensure an accessibility lane exists for the chip strip.
 * Prefer pack.lanes.accessibility from Check!; otherwise not-run (chip still shows).
 */
function normalizeLanes(pack, liveDrifts = []) {
  const raw = { ...(pack?.lanes || {}) };
  let accessibility = raw.accessibility || pack?.accessibilityLane || null;
  if (!accessibility) accessibility = 'not-run';
  accessibility = String(accessibility).toLowerCase();
  if (accessibility === 'ok' || accessibility === 'agree') accessibility = 'pass';
  if (accessibility === 'drift' || accessibility === 'failing') accessibility = 'fail';

  const a11yLive = (liveDrifts || []).some((d) => {
    const id = String(d.ruleId || '').toLowerCase();
    const area = String(d.area || '').toLowerCase();
    return (
      id.includes('a11y') ||
      id.includes('accessib') ||
      id.includes('wcag') ||
      area === 'accessibility'
    );
  });
  if (a11yLive && accessibility === 'pass') accessibility = 'fail';

  raw.accessibility = accessibility;
  const ordered = {};
  for (const key of LANE_ORDER) {
    if (raw[key] != null && raw[key] !== '') ordered[key] = raw[key];
  }
  for (const key of Object.keys(raw).sort()) {
    if (ordered[key] == null) ordered[key] = raw[key];
  }
  return ordered;
}

/**
 * Area health cards for the loaded status pack — only areas with surfaces.
 * Prefer summary.areaOrder; never hardcode Forms/Sections as the product set.
 */
function orderedAreaCards(summary) {
  const byArea = summary?.byArea || {};
  const soft = ['Foundations', 'Components', 'Patterns', 'Recipes', 'Guidelines'];
  const present = Object.keys(byArea).filter((k) => (byArea[k]?.total || 0) > 0);
  const order = Array.isArray(summary?.areaOrder) ? summary.areaOrder.filter((a) => present.includes(a)) : [];
  const names = order.length
    ? [...order, ...present.filter((a) => !order.includes(a)).sort()]
    : [...soft.filter((a) => present.includes(a)), ...present.filter((a) => !soft.includes(a)).sort()];
  return names.map((name) => {
    const s = byArea[name] || {};
    return {
      name,
      total: s.total || 0,
      agreeCount: s.agreeCount || 0,
      driftCount: s.driftCount || 0,
      notCheckedCount: s.notCheckedCount || 0,
    };
  });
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
    implication = makeImplication('unchecked', 'MCP inventory patch not loaded', {
      meaning:
        'Figma Bridge is connected, but this monitor is not getting library inventories (usually a stale MCP process).',
      next:
        'Fully quit and reopen Cursor after apply-monitor-api, then wait a few seconds while both library files are crawled.',
    });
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
      implication = needsMcpReload
        ? makeImplication('drift', 'MCP inventory patch not loaded', {
            meaning:
              'Bridge sees both library files, but the running MCP has no library inventory API yet.',
            next: 'Fully quit and reopen Cursor, then wait for the multi-file crawl to finish.',
            related: libDrifts.slice(0, 8),
          })
        : makeImplication('drift', 'Library sync drift', {
            where: behind,
            meaning: `${libDrifts.length} design-side library dependency issue(s). ${live.liveDrifts.length} live finding(s) total across libraries, design, code, Storybook, and docs.`,
            next:
              'Review the Live drift list below. Fix library links / published deps in Figma, then re-check. Use Fix selected when the row is repairable from this PC.',
            related: libDrifts.slice(0, 8),
          });
    } else {
      implication = makeImplication('drift', onLib ? 'Live drift detected' : 'Live drift / limp detected', {
        where: top.join(', '),
        meaning: `${live.liveDrifts.length} open issue(s) across design, code, Storybook, or docs.`,
        next:
          'Open Live drift below. Use Fix selected for repairable rows on this PC; fix Figma-only rows in Figma, then sync and run Check! again.',
        related: live.liveDrifts.slice(0, 8),
      });
    }
  }

  if (!pack) {
    return {
      ok: false,
      implication,
      areas: [],
      lanes: { accessibility: 'not-run' },
      liveDrifts: live.liveDrifts || [],
      liveAudit: { ok: live.ok, detail: live.detail || null },
    };
  }
  return {
    ok: true,
    purpose: pack.purpose,
    generatedAt: pack.generatedAt,
    checkedAt: pack.checkedAt,
    lanes: normalizeLanes(pack, live.liveDrifts),
    summary: pack.summary,
    areas: orderedAreaCards(pack.summary),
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
  orderedAreaCards,
  normalizeLanes,
  worstStatus,
};
