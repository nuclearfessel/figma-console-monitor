/**
 * System Status helpers for the monitors (Check! vocabulary).
 * Contracted inventory is live from the DS + Bridge — pack JSON is bootstrap only.
 */
const { auditLive } = require('./live-audit');
const { profileFromPack, isComponentsFile, isFoundationsFile, isLibraryFile } = require('./ds-profile');
const { loadLiveCatalog, readSeedPack } = require('./live-surfaces');

/**
 * Live status catalog (contracts + profile areas). Seed pack never defines surfaces.
 */
function loadPack() {
  try {
    const catalog = loadLiveCatalog();
    if (catalog?.ok) return catalog;
    // Still return a structured object so UI can show the resolve error.
    if (catalog && catalog.live) return catalog;
  } catch {
    // fall through
  }
  const seed = readSeedPack();
  if (!seed) return null;
  // Last resort: seed without live surfaces — mark empty so implication does not
  // trust asar rows. Callers should treat missing source as unresolved DS.
  return {
    ...seed,
    live: false,
    surfaces: [],
    summary: { total: 0, agreeCount: 0, driftCount: 0, byArea: {}, areaOrder: [], drifts: [] },
    purpose: seed.purpose,
  };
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
function foundationsHitsForPage(catalog, fileKey, page) {
  if (!page) return [];
  const pageKey = String(page).toLowerCase().trim();
  return (catalog.surfaces || []).filter((s) => {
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
        ? 'Go to a contracted Foundations page, or keep editing — live audit watches tokens/docs as the DS updates.'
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
      'What’s selected is not a contracted surface in the live design-system catalog (contracts + profile areas). It may be unpublished, prefixed (_ or .), or not contracted yet.',
    next:
      'If this should be tracked, add a contract (or profile area surface) in the design-system repo. If it’s intentional WIP, you can keep editing; Clear on Untracked (when listed) hides noise on this PC.',
  });
}

/**
 * Live implication: what the open Figma file/selection means for system drift.
 * Matches against the live catalog (DS contracts), never a frozen pack.surfaces list.
 */
function liveImplication(pack, snapshot) {
  const profile = profileFromPack(pack);
  if (!pack || pack.ok === false) {
    return makeImplication('unknown', 'Design system not resolved', {
      meaning:
        pack?.error ||
        'This monitor needs a reachable design-system root (contracts + Check! profile) to track surfaces live.',
      next: 'Set DS_ROOT / SIMPLE_DS_ROOT, or keep the DS repo as a sibling of the monitor / pointed by the last known source path.',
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

  const drifted = hits.filter((s) => !s.agrees || (s.checks || []).some((c) => c.status === 'Drift'));
  const unchecked = hits.filter((s) => (s.checks || []).some((c) => c.status === 'Not checked'));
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
        'In Figma and/or the code repo, fix the mismatched side toward the system source of truth (same as Check!). Live audit updates as Bridge and the DS repo change.',
      related: drifted,
    });
  }

  if (hits.length && unchecked.length === hits.length) {
    return makeImplication('unchecked', 'Tracked here — not fully checked yet', {
      where: whereLine(fileName, page, hitNames),
      meaning: hitFromPage
        ? 'This Foundations page maps to a contracted surface, but some Check! lanes are still “Not checked.”'
        : 'This selection maps to a contracted surface, but some Check! lanes are still “Not checked.”',
      next: 'On the PC, run Check! in the design-system repo so lane chips update from the DS snapshot.',
      related: hits,
    });
  }

  if (hits.length) {
    return makeImplication('watch', 'You’re on a tracked surface', {
      where: whereLine(fileName, page, hitNames),
      meaning: hitFromPage
        ? 'This Foundations page maps to a contracted surface that currently agrees. Edits here (including individual icons or tokens on the page) can create drift against code, Storybook, or docs until those stay in sync — nothing is broken yet.'
        : 'This selection matches a contracted surface that currently agrees. Editing it in Figma can create drift against code, Storybook, or docs until those stay in sync — nothing is broken yet.',
      next:
        'Keep editing in Figma as usual. After you sync design changes into code and Storybook, live audit and Check! lanes will reflect the system.',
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
 * Prefer DS snapshot lanes from Check!; otherwise not-run (chip still shows).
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

/** Tag drifts with Fixability (A) + remediation map (C). */
function annotateLiveDrifts(drifts, gapPolicy = null) {
  let UNREPAIRABLE_RULES = new Set(['untracked-component']);
  let FIGMA_ONLY_RULES = new Set();
  try {
    const fix = require('./fix-live-drifts');
    UNREPAIRABLE_RULES = fix.UNREPAIRABLE_RULES || UNREPAIRABLE_RULES;
    FIGMA_ONLY_RULES = fix.FIGMA_ONLY_RULES || FIGMA_ONLY_RULES;
  } catch {
    // fix module optional for read-only callers
  }
  let annotateRemediation = (d) => d;
  try {
    annotateRemediation = require('./inspection/remediation').annotateRemediation;
  } catch {
    // optional
  }
  const uncovered = gapPolicy?.uncovered || null;
  return (drifts || []).map((d) => {
    const ruleId = d?.ruleId || '';
    const figmaOnly = FIGMA_ONLY_RULES.has(ruleId);
    const fixable = ruleId !== 'untracked-component' && !UNREPAIRABLE_RULES.has(ruleId);
    const exceptionUntracked =
      ruleId === 'untracked-component' && (d.gapRoute === 'exception' || uncovered === 'exception');
    const severity =
      d.severity ||
      (exceptionUntracked ? 'info' : ruleId === 'agent-access-gap' ? 'warning' : null);
    const base = {
      ...d,
      severity,
      gapRoute: d.gapRoute || (ruleId === 'untracked-component' ? uncovered : null),
      fixable: exceptionUntracked ? false : fixable,
      figmaOnly,
      repairHint: exceptionUntracked
        ? 'gapPolicy exception — informational only'
        : fixable
          ? 'Fix on PC (A) — deterministic repair in the DS repo'
          : figmaOnly
            ? 'Fix in Figma (publish / update library / subscribe) — monitor cannot repair'
            : 'Agent/human (B) — Copy preflight, then draft PR/issue; never invent',
    };
    return annotateRemediation(base, { gapPolicy });
  });
}

/**
 * Area health cards — only areas with live surfaces.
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

/**
 * Quiet blank board when Bridge is offline or not on a Check! library.
 * Same shape as a failed catalog so desktop + Android stay stable.
 */
function snapshotHasLiveFiles(snapshot) {
  if (!snapshot) return false;
  if (Array.isArray(snapshot.connectedFiles)) {
    return snapshot.connectedFiles.some((f) => f && f.fileKey);
  }
  return !!(snapshot.bridgeConnected && snapshot.activeFile?.fileKey);
}

function blankPublicStatus(snapshot = null, reason = 'No design system library open via Desktop Bridge.') {
  const bridgeLive = !!(snapshot && snapshot.bridgeConnected && snapshotHasLiveFiles(snapshot));
  const implication = bridgeLive
    ? makeImplication('idle', 'No design system library open', {
        meaning:
          'Desktop Bridge is connected, but the open Figma file is not a contracted Components, Foundations, or design-system library for a Check! profile.',
        next: 'Open a contracted library file in Figma with Desktop Bridge running. Product files and other documents stay off the Monitor.',
      })
    : makeImplication('idle', 'Nothing connected via Desktop Bridge', {
        meaning: 'There is no design system to monitor until Desktop Bridge is sharing a contracted library file.',
        next: 'Open a Figma design-system library, run Desktop Bridge, then return here.',
      });
  return {
    ok: false,
    blank: true,
    error: reason,
    implication,
    areas: [],
    lanes: { accessibility: 'not-run' },
    liveDrifts: [],
    liveAudit: { ok: true, detail: 'blank-no-active-system' },
    health: null,
    healthSlim: null,
    inspection: null,
    inspectionHints: [],
    gapPolicy: null,
  };
}

function publicStatus(pack, snapshot, opts = {}) {
  if (opts.blank || pack?.blank) {
    return blankPublicStatus(snapshot, pack?.error || opts.reason);
  }

  // Always prefer a freshly built live catalog when possible.
  let catalog = pack;
  try {
    const liveCat = loadLiveCatalog({
      dsRoot: pack?.source || opts.dsRoot,
      seedPack: pack?.live ? pack : readSeedPack(),
    });
    if (liveCat?.ok) catalog = liveCat;
  } catch {
    catalog = pack;
  }

  let inspection = catalog?.inspection || null;
  let gapPolicy = catalog?.gapPolicy || opts.gapPolicy || null;
  try {
    const { resolveInspectionFields } = require('./inspection');
    const { MONITOR_ROOT } = require('./check/load-profile');
    const resolved = resolveInspectionFields({
      dsRoot: catalog?.source || opts.dsRoot,
      seed: catalog?.live ? readSeedPack() : catalog,
      profile: profileFromPack(catalog),
      monitorRoot: MONITOR_ROOT,
    });
    if (resolved.inspection) inspection = resolved.inspection;
    if (resolved.gapPolicy) gapPolicy = resolved.gapPolicy;
  } catch {
    // optional
  }
  if (gapPolicy && catalog && typeof catalog === 'object') {
    catalog = { ...catalog, gapPolicy, inspection: inspection || catalog.inspection };
  }

  let checkProfile = null;
  try {
    const { loadCheckProfile } = require('./check/load-profile');
    const dsRootForProfile = catalog?.source || opts.dsRoot || null;
    if (dsRootForProfile) {
      checkProfile = loadCheckProfile({ dsRoot: dsRootForProfile }).profile;
    }
  } catch {
    checkProfile = null;
  }

  const live = auditLive({
    pack: catalog,
    profile: checkProfile || undefined,
    dsRoot: catalog?.source || undefined,
    snapshot: snapshot || null,
    dismissedUntracked: opts.dismissedUntracked || null,
    gapPolicy,
  });

  // Re-apply live drifts onto surfaces for implication health.
  if (catalog?.ok && live.ok && live.liveDrifts?.length) {
    const { applyLiveDriftsToSurfaces } = require('./live-surfaces');
    const { summarize } = require('./check/build-pack');
    const surfaces = applyLiveDriftsToSurfaces(catalog.surfaces || [], live.liveDrifts);
    catalog = {
      ...catalog,
      surfaces,
      summary: summarize(surfaces, catalog.summary?.areaOrder || []),
    };
  }

  let implication = liveImplication(catalog, snapshot);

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
    const actionableDrifts = live.liveDrifts.filter((d) => d.severity !== 'info');
    const libDrifts = actionableDrifts.filter(
      (d) => d.area === 'Libraries' || (d.legs || []).includes('libraries')
    );
    const top = actionableDrifts.slice(0, 4).map((d) => {
      if (d.ruleId === 'untracked-component') {
        const page = d.page != null && String(d.page).trim() !== '' ? d.page : '—';
        return `${page} / ${d.name}`;
      }
      return d.name;
    });
    const onLib = live.onComponentsFile || live.onFoundationsFile;
    if (!actionableDrifts.length) {
      // Only gapPolicy-exception / info rows — do not escalate implication to drift.
    } else if (libDrifts.length) {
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
            meaning: `${libDrifts.length} design-side library dependency issue(s). ${actionableDrifts.length} live finding(s) total across libraries, design, code, Storybook, and docs.`,
            next:
              'Review the Live drift list below. Fix library links / published deps in Figma, then re-check. Use Fix selected when the row is repairable from this PC.',
            related: libDrifts.slice(0, 8),
          });
    } else {
      implication = makeImplication('drift', onLib ? 'Live drift detected' : 'Live drift / limp detected', {
        where: top.join(', '),
        meaning: `${actionableDrifts.length} open issue(s) across design, code, Storybook, or docs.`,
        next:
          'Open Live drift below. Use Fix selected for repairable rows on this PC; fix Figma-only rows in Figma, then sync and re-check.',
        related: actionableDrifts.slice(0, 8),
      });
    }
  }

  let health = null;
  try {
    const { runHealth } = require('./health');
    health = runHealth({
      catalog,
      snapshot: snapshot || null,
      persistDir: opts.persistHealthDir || undefined,
    });
  } catch (err) {
    health = {
      ok: false,
      available: false,
      overall: null,
      status: 'unavailable',
      categories: [],
      summary: [String(err && err.message ? err.message : err).slice(0, 200)],
      slim: { overall: null, status: 'unavailable', categories: [] },
    };
  }

  const liveDrifts = annotateLiveDrifts(live.liveDrifts || [], gapPolicy);

  let inspectionHints = [];
  if (inspection && !inspection.placeholder) {
    try {
      const { inspectionRemediationHints } = require('./inspection/remediation');
      inspectionHints = inspectionRemediationHints(inspection);
    } catch {
      inspectionHints = [];
    }
  }

  try {
    const { collectHealthDisplay } = require('./health/findings-display');
    if (health && Array.isArray(health.categories)) {
      health = { ...health, display: collectHealthDisplay(health.categories) };
    }
  } catch {
    /* display partition optional */
  }

  if (!catalog || catalog.ok === false) {
    return {
      ok: false,
      implication,
      areas: [],
      lanes: { accessibility: 'not-run' },
      liveDrifts,
      liveAudit: { ok: live.ok, detail: live.detail || catalog?.error || null },
      health,
      healthSlim: health?.slim || null,
      inspection,
      inspectionHints,
      gapPolicy,
    };
  }
  return {
    ok: true,
    purpose: catalog.purpose,
    generatedAt: catalog.generatedAt,
    checkedAt: catalog.checkedAt,
    source: catalog.source,
    live: true,
    contractCount: catalog.contractCount,
    lanes: normalizeLanes(catalog, live.liveDrifts),
    summary: catalog.summary,
    areas: orderedAreaCards(catalog.summary),
    drifts: catalog.summary?.drifts || [],
    liveDrifts,
    liveAudit: {
      ok: live.ok,
      inventorySource: live.inventorySource,
      variablesInventorySource: live.variablesInventorySource,
      onComponentsFile: live.onComponentsFile,
      onFoundationsFile: live.onFoundationsFile,
      tokenCount: live.tokenCount,
      libraryEdgeCount: live.libraryEdgeCount,
      count: liveDrifts.length,
      fixableCount: liveDrifts.filter((d) => d.fixable).length,
      layerACount: liveDrifts.filter((d) => d.remediation?.layerA).length,
      layerBCount: liveDrifts.filter((d) => d.remediation?.layerB).length,
    },
    implication,
    health,
    healthSlim: health?.slim || null,
    inspection,
    inspectionHints,
    gapPolicy,
  };
}

module.exports = {
  loadPack,
  liveImplication,
  publicStatus,
  blankPublicStatus,
  orderedAreaCards,
  annotateLiveDrifts,
  normalizeLanes,
  worstStatus,
};
