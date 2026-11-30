/**
 * Export a System Status pack for monitors (Check! vocabulary).
 * The Simple DS sibling repo is a *fixture* producer — not the product default.
 * Callable in-process from Electron main — do not spawn Electron to run this.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const FOUNDATIONS_FILE_KEY = 'tb6xrgqtemqZobLxnZw1Dd';
const COMPONENTS_FILE_KEY = 'c4gC14LDU788zhrMOZQk35';

const FOUNDATIONS = [
  'Color / Primitives',
  'Color / Semantic',
  'Iconography',
  'Radius',
  'Spacing',
  'Stroke & icon',
  'Typography',
];

const FORMS = [
  { name: 'Register', nodeId: '197:19742', title: 'Forms/Register' },
  { name: 'Log In', nodeId: '197:19740', title: 'Forms/Log In' },
  { name: 'Newsletter', nodeId: '197:19743', title: 'Forms/Newsletter' },
  { name: 'Contact', nodeId: '197:19741', title: 'Forms/Contact' },
  { name: 'Shipping', nodeId: '197:23153', title: 'Forms/Shipping' },
  { name: 'Forgot Password', nodeId: '197:19744', title: 'Forms/Forgot Password' },
];

const SECTIONS = [
  'Hero Basic',
  'Hero Actions',
  'Hero Newsletter',
  'Hero Form',
  'Hero Image',
  'Page Newsletter',
  'Page Accordion',
  'Card Grid Icon',
  'Panel Image Content',
  'Panel Image Content Reverse',
  'Header chrome',
  'Footer chrome',
];

const GUIDELINES = ['Naming', 'Spacing and rhythm', 'Writing style', 'Composition'];
const AREA_ORDER = ['Foundations', 'Components', 'Forms', 'Sections', 'Guidelines'];

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function loadContracts(sdsRoot) {
  const dir = path.join(sdsRoot, 'src', 'contracts');
  if (!fs.existsSync(dir)) throw new Error(`Missing contracts at ${dir}`);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.contract.json'))
    .map((f) => readJson(path.join(dir, f)))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function loadSnapshot(sdsRoot) {
  const p = path.join(sdsRoot, 'src', 'system', 'system-status.snapshot.json');
  if (!fs.existsSync(p)) return null;
  return readJson(p);
}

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

function buildSurfaces(contracts, snapshot) {
  const overrides = snapshot?.overrides || [];
  const rows = [];

  for (const name of FOUNDATIONS) {
    rows.push(
      applyOverrides(
        {
          area: 'Foundations',
          name,
          storybookTitle: `Foundations/${name.replace(' / ', '/')}`,
          fileKey: FOUNDATIONS_FILE_KEY,
          nodeId: null,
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

  for (const c of contracts) {
    const checks = [];
    if (c.figma?.source === 'code') {
      checks.push({
        id: 'figma-node',
        label: 'Figma node',
        status: 'Not mirrored',
        detail: 'Code-first — no Components library node by design.',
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
    const props = c.props || [];
    const unbound = props.filter(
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
      status: c.storybook?.title?.startsWith('Components/') ? 'Agree' : 'Drift',
      detail: c.storybook?.title || '(missing)',
    });
    rows.push(
      applyOverrides(
        {
          area: 'Components',
          name: c.name,
          storybookTitle: c.storybook?.title || null,
          fileKey: c.figma?.fileKey || COMPONENTS_FILE_KEY,
          nodeId: c.figma?.nodeId || null,
          source: c.figma?.source || 'figma',
          checks,
          agrees: surfaceAgrees(checks),
        },
        overrides
      )
    );
  }

  for (const form of FORMS) {
    rows.push(
      applyOverrides(
        {
          area: 'Forms',
          name: form.name,
          storybookTitle: form.title,
          fileKey: COMPONENTS_FILE_KEY,
          nodeId: form.nodeId,
          source: 'figma',
          checks: [
            { id: 'figma-node', label: 'Figma node', status: 'Agree', detail: form.nodeId },
            { id: 'composition-parity', label: 'Composition parity', status: 'Not checked' },
          ],
          agrees: true,
        },
        overrides
      )
    );
  }

  for (const name of SECTIONS) {
    rows.push(
      applyOverrides(
        {
          area: 'Sections',
          name,
          storybookTitle: `Sections/${name}`,
          fileKey: COMPONENTS_FILE_KEY,
          nodeId: null,
          source: 'figma',
          checks: [
            { id: 'pattern-code', label: 'Pattern code', status: 'Agree' },
            { id: 'composition-parity', label: 'Composition parity', status: 'Not checked' },
          ],
          agrees: true,
        },
        overrides
      )
    );
  }

  for (const name of GUIDELINES) {
    rows.push(
      applyOverrides(
        {
          area: 'Guidelines',
          name,
          storybookTitle: `Guidelines/${name}`,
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

  return rows;
}

function summarize(rows) {
  const byArea = Object.fromEntries(
    AREA_ORDER.map((area) => [area, { total: 0, agreeCount: 0, driftCount: 0, notCheckedCount: 0 }])
  );
  let agreeCount = 0;
  let driftCount = 0;
  let notMirroredCount = 0;
  let notCheckedCount = 0;
  const drifts = [];

  for (const row of rows) {
    byArea[row.area].total += 1;
    if (row.agrees) {
      agreeCount += 1;
      byArea[row.area].agreeCount += 1;
    }
    const statuses = new Set(row.checks.map((c) => c.status));
    if (statuses.has('Drift')) {
      driftCount += 1;
      byArea[row.area].driftCount += 1;
      drifts.push({
        area: row.area,
        name: row.name,
        storybookTitle: row.storybookTitle,
        fileKey: row.fileKey,
        nodeId: row.nodeId,
        checks: row.checks.filter((c) => c.status === 'Drift'),
      });
    }
    if (statuses.has('Not mirrored')) notMirroredCount += 1;
    if (statuses.has('Not checked')) {
      notCheckedCount += 1;
      byArea[row.area].notCheckedCount += 1;
    }
  }

  return {
    total: rows.length,
    agreeCount,
    driftCount,
    notMirroredCount,
    notCheckedCount,
    byArea,
    drifts,
  };
}

function sync(opts = {}) {
  const sdsRoot = opts.sdsRoot || process.env.SIMPLE_DS_ROOT || path.resolve(ROOT, '..', 'simple-ds');
  const contracts = loadContracts(sdsRoot);
  const snapshot = loadSnapshot(sdsRoot);
  const surfaces = buildSurfaces(contracts, snapshot);
  const summary = summarize(surfaces);

  const pack = {
    generatedAt: new Date().toISOString(),
    checkedAt: snapshot?.generatedAt || null,
    source: sdsRoot,
    foundationsFileKey: FOUNDATIONS_FILE_KEY,
    componentsFileKey: COMPONENTS_FILE_KEY,
    // Fixture graph: names are display-only; real DSs can declare many arbitrary upstreams.
    libraries: [
      {
        id: 'foundations',
        name: 'Foundations',
        fileKey: FOUNDATIONS_FILE_KEY,
        role: 'publisher',
        dependsOn: [],
      },
      {
        id: 'components',
        name: 'Components',
        fileKey: COMPONENTS_FILE_KEY,
        role: 'consumer',
        dependsOn: ['foundations'],
      },
    ],
    lanes: snapshot?.lanes || {},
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
      'Catch drift between Figma design and code/Storybook/docs — same gate vocabulary as Check!. Fixture pack sourced from the Simple DS test repo.',
    fixture: 'simple-ds',
  };

  const outs = [
    path.join(ROOT, 'shared', 'system-status.json'),
    path.join(ROOT, 'shared', 'simple-ds-system-status.json'), // fixture alias
    path.join(ROOT, 'android', 'app', 'src', 'main', 'assets', 'system-status.json'),
    path.join(
      ROOT,
      'android',
      'app',
      'src',
      'main',
      'assets',
      'simple-ds-system-status.json'
    ), // fixture alias
  ];

  for (const out of outs) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(pack, null, 2) + '\n');
  }

  return { pack, outs, summary };
}

module.exports = { sync };
