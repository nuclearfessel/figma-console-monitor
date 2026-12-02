/**
 * Build a System Status pack from a Check! profile + lane results + optional snapshot overrides.
 */
const fs = require('fs');
const path = require('path');
const { fileKeyForLibrary, readJson } = require('./load-profile');
const { loadContracts } = require('./lanes');

function surfaceAgrees(checks) {
  return !checks.some((c) => c.status === 'Drift');
}

function applyOverrides(surface, overrides) {
  if (!overrides?.length) return surface;
  const checks = surface.checks.map((check) => {
    const hit = overrides.find(
      (o) => o.area === surface.area && o.name === surface.name && o.checkId === check.id
    );
    if (!hit) return check;
    return { ...check, status: hit.status, detail: hit.detail ?? check.detail };
  });
  return { ...surface, checks, agrees: surfaceAgrees(checks) };
}

function buildSurfacesFromProfile(profile, contracts, snapshot) {
  const overrides = snapshot?.overrides || [];
  const rows = [];
  const prefix = profile.componentStorybookPrefix || 'Components/';

  for (const area of profile.areas || []) {
    const fileKey = fileKeyForLibrary(profile, area.libraryId);

    if (area.kind === 'foundations') {
      for (const s of area.surfaces || []) {
        rows.push(
          applyOverrides(
            {
              area: area.id,
              name: s.name,
              storybookTitle: s.storybookTitle || null,
              fileKey,
              nodeId: s.nodeId || null,
              source: 'figma',
              checks: [
                { id: 'generated-tokens', label: 'Generated tokens', status: 'Not checked' },
                { id: 'live-parity', label: 'Live Figma parity', status: 'Not checked' },
              ],
              agrees: true,
            },
            overrides
          )
        );
      }
      continue;
    }

    if (area.kind === 'contracts') {
      for (const c of contracts) {
        const checks = [];
        if (c.figma?.source === 'code') {
          checks.push({
            id: 'figma-node',
            label: 'Figma node',
            status: 'Not mirrored',
            detail: 'Code-first — no library node by design.',
          });
        } else if (c.figma?.nodeId) {
          checks.push({
            id: 'figma-node',
            label: 'Figma node',
            status: 'Agree',
            detail: `${c.figma.fileKey} · ${c.figma.nodeId}`,
          });
        } else {
          checks.push({
            id: 'figma-node',
            label: 'Figma node',
            status: 'Drift',
            detail: 'Figma source set but nodeId missing.',
          });
        }
        const unbound = (c.props || []).filter(
          (p) => !p.bindings?.figma?.omit && !p.bindings?.figma?.pairWith
        );
        checks.push({
          id: 'property-names',
          label: 'Property names',
          status: unbound.length === 0 ? 'Agree' : 'Drift',
          detail:
            unbound.length === 0
              ? 'Every prop has pairWith or omit.'
              : `Unbound: ${unbound.map((p) => p.name).join(', ')}`,
        });
        checks.push({
          id: 'storybook-title',
          label: 'Storybook title',
          status: String(c.storybook?.title || '').startsWith(prefix) ? 'Agree' : 'Drift',
          detail: c.storybook?.title || '(missing)',
        });
        rows.push(
          applyOverrides(
            {
              area: area.id,
              name: c.name,
              storybookTitle: c.storybook?.title || null,
              fileKey: c.figma?.fileKey || fileKey,
              nodeId: c.figma?.nodeId || null,
              source: c.figma?.source || 'figma',
              checks,
              agrees: surfaceAgrees(checks),
            },
            overrides
          )
        );
      }
      continue;
    }

    if (area.kind === 'catalog') {
      for (const item of area.surfaces || []) {
        rows.push(
          applyOverrides(
            {
              area: area.id,
              name: item.name,
              storybookTitle: item.storybookTitle || null,
              fileKey,
              nodeId: item.nodeId || null,
              source: 'figma',
              checks: [
                {
                  id: 'figma-node',
                  label: 'Figma node',
                  status: item.nodeId ? 'Agree' : 'Not checked',
                  detail: item.nodeId || '',
                },
                { id: 'pattern-code', label: 'Pattern code', status: 'Agree' },
                {
                  id: 'storybook-story',
                  label: 'Storybook story',
                  status: 'Agree',
                  detail: item.storybookTitle || '',
                },
                { id: 'composition-parity', label: 'Composition parity', status: 'Not checked' },
              ],
              agrees: true,
            },
            overrides
          )
        );
      }
      continue;
    }

    if (area.kind === 'guidelines') {
      for (const s of area.surfaces || []) {
        rows.push(
          applyOverrides(
            {
              area: area.id,
              name: s.name,
              storybookTitle: s.storybookTitle || `Guidelines/${s.name}`,
              fileKey: null,
              nodeId: null,
              source: 'code',
              checks: [
                { id: 'design-code-intent', label: 'Design ↔ code intent', status: 'Agree' },
              ],
              agrees: true,
            },
            overrides
          )
        );
      }
    }
  }

  return rows;
}

function summarize(rows, areaOrderPref = []) {
  const byArea = {};
  const seenOrder = [];
  let agreeCount = 0;
  let driftCount = 0;
  let notMirroredCount = 0;
  let notCheckedCount = 0;
  const drifts = [];

  for (const row of rows) {
    const area = row.area || 'Other';
    if (!byArea[area]) {
      byArea[area] = { total: 0, agreeCount: 0, driftCount: 0, notCheckedCount: 0 };
      seenOrder.push(area);
    }
    byArea[area].total += 1;
    if (row.agrees) {
      agreeCount += 1;
      byArea[area].agreeCount += 1;
    }
    const statuses = new Set((row.checks || []).map((c) => c.status));
    if (statuses.has('Drift')) {
      driftCount += 1;
      byArea[area].driftCount += 1;
      drifts.push({
        area,
        name: row.name,
        storybookTitle: row.storybookTitle,
        fileKey: row.fileKey,
        nodeId: row.nodeId,
        checks: (row.checks || []).filter((c) => c.status === 'Drift'),
      });
    }
    if (statuses.has('Not mirrored')) notMirroredCount += 1;
    if (statuses.has('Not checked')) {
      notCheckedCount += 1;
      byArea[area].notCheckedCount += 1;
    }
  }

  const preferred = (areaOrderPref || []).filter((a) => byArea[a]);
  const rest = seenOrder.filter((a) => !(areaOrderPref || []).includes(a));
  return {
    total: rows.length,
    agreeCount,
    driftCount,
    notMirroredCount,
    notCheckedCount,
    byArea,
    areaOrder: [...preferred, ...rest],
    drifts,
  };
}

function packOutputPaths(monitorRoot, profile) {
  const id = profile.id || 'default';
  // Per-system pack + mirror to the active canonical path (Bridge switcher / phones).
  const outs = [
    path.join(monitorRoot, 'shared', 'packs', id, 'system-status.json'),
    path.join(monitorRoot, 'shared', 'system-status.json'),
  ];
  if (profile.fixture || id === 'simple-ds') {
    outs.push(path.join(monitorRoot, 'shared', 'simple-ds-system-status.json'));
  }
  // Android asset mirrors only when this monitorRoot is a full repo checkout.
  if (fs.existsSync(path.join(monitorRoot, 'android'))) {
    const androidAssets = path.join(monitorRoot, 'android', 'app', 'src', 'main', 'assets');
    outs.push(path.join(androidAssets, 'system-status.json'));
    if (profile.fixture || id === 'simple-ds') {
      outs.push(path.join(androidAssets, 'simple-ds-system-status.json'));
    }
  }
  return outs;
}

/**
 * Build + write the status pack for the loaded profile.
 */
function buildPack(profile, { lanes = null, monitorRoot } = {}) {
  const { dsRoot, contractsDir, snapshotPath } = profile._resolved;
  const contracts = loadContracts(contractsDir);
  let snapshot = null;
  if (fs.existsSync(snapshotPath)) {
    try {
      snapshot = readJson(snapshotPath);
    } catch {
      snapshot = null;
    }
  }

  const surfaces = buildSurfacesFromProfile(profile, contracts, snapshot);
  const summary = summarize(surfaces, profile.areaOrder || []);

  const foundations = fileKeyForLibrary(profile, 'foundations');
  const components = fileKeyForLibrary(profile, 'components');

  // Preserve episodic inspection / gapPolicy from prior pack or DS summary.
  let inspection;
  let gapPolicy;
  try {
    const { resolveInspectionFields } = require('../inspection');
    const seedPath = path.join(monitorRoot, 'shared', 'system-status.json');
    let seed = null;
    if (fs.existsSync(seedPath)) {
      try {
        seed = readJson(seedPath);
      } catch {
        seed = null;
      }
    }
    const resolved = resolveInspectionFields({
      dsRoot,
      seed,
      profile,
      monitorRoot,
    });
    inspection = resolved.inspection || undefined;
    gapPolicy = resolved.gapPolicy || undefined;
  } catch {
    inspection = undefined;
    gapPolicy = undefined;
  }

  const pack = {
    generatedAt: new Date().toISOString(),
    checkedAt: snapshot?.generatedAt || new Date().toISOString(),
    source: dsRoot,
    checkProfile: profile.id || null,
    foundationsFileKey: foundations,
    componentsFileKey: components,
    componentStorybookPrefix: profile.componentStorybookPrefix || undefined,
    libraries: profile.libraries || [],
    health: profile.health || undefined,
    liveAudit: profile.liveAudit || undefined,
    lanes: lanes || snapshot?.lanes || {},
    summary,
    surfaces: surfaces.map((s) => ({
      area: s.area,
      name: s.name,
      storybookTitle: s.storybookTitle,
      fileKey: s.fileKey,
      nodeId: s.nodeId,
      source: s.source,
      agrees: s.agrees,
      checks: s.checks,
    })),
    purpose:
      profile.purpose ||
      'Catch drift between Figma design and code/Storybook/docs — same gate vocabulary as Check!.',
    fixture: profile.fixture ? profile.id : undefined,
    inspection,
    gapPolicy,
  };

  const outs = packOutputPaths(monitorRoot, profile);
  for (const out of outs) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(pack, null, 2) + '\n');
  }

  return { pack, outs, summary, surfaces };
}

module.exports = {
  buildPack,
  buildSurfacesFromProfile,
  summarize,
};
