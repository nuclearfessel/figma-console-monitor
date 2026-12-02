/**
 * Real repairs for Live drift (not dismiss-as-fix).
 * Untracked stays on the Clear / dismiss path — not handled here.
 */
const fs = require('fs');
const path = require('path');
const { parseVariantAxes, isUnpublishedFigmaName } = require('./live-audit');

const FIGMA_ONLY_RULES = new Set([
  'dependency-file-offline',
  'missing-library-subscription',
  'publisher-unpublished',
  'upstream-var-missing',
  'upstream-var-unseen',
]);

const UNREPAIRABLE_RULES = new Set([
  ...FIGMA_ONLY_RULES,
  'not-checked-limp',
  'lane-fail',
  'tokens-not-found',
  'token-missing-in-figma',
  'untracked-variable',
  'collection-gap',
  'untracked-component',
]);

function inventoryRoots(inventory) {
  const sets = inventory?.sets || [];
  const comps = inventory?.components || [];
  const byName = new Map();
  for (const s of sets) {
    if (!s?.name || isUnpublishedFigmaName(s.name)) continue;
    byName.set(s.name, { id: s.id, name: s.name, kind: 'set', propDefs: s.propDefs || {}, variants: s.variants || [] });
  }
  for (const c of comps) {
    if (!c?.name || isUnpublishedFigmaName(c.name)) continue;
    if (byName.has(c.name)) continue;
    byName.set(c.name, { id: c.id, name: c.name, kind: 'component', propDefs: c.propDefs || {}, variants: [] });
  }
  return byName;
}

function contractPathForName(dsRoot, name) {
  const dirs = [
    path.join(dsRoot, 'ops', 'contracts'),
    path.join(dsRoot, 'src', 'contracts'),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    const direct = path.join(dir, `${name}.contract.json`);
    if (fs.existsSync(direct)) return direct;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.contract.json')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (raw?.name === name) return path.join(dir, f);
      } catch {
        // skip bad file
      }
    }
  }
  return null;
}

function readContract(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeContract(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function findInventoryRoot(inventory, name) {
  const byName = inventoryRoots(inventory);
  if (byName.has(name)) return byName.get(name);
  const lower = String(name || '').toLowerCase();
  for (const [n, hit] of byName) {
    if (String(n).toLowerCase() === lower) return hit;
  }
  return null;
}

function fixNodeId(dsRoot, drift, inventory, fileKey) {
  const name = drift.name;
  if (!inventory || (!(inventory.sets || []).length && !(inventory.components || []).length)) {
    return { ok: false, reason: 'no components inventory in Bridge snapshot — open Components with Desktop Bridge' };
  }
  const hit = findInventoryRoot(inventory, name);
  if (!hit?.id) {
    return { ok: false, reason: `no inventory match for "${name}"` };
  }
  const filePath = contractPathForName(dsRoot, name);
  if (!filePath) return { ok: false, reason: `contract file missing for "${name}"` };
  const c = readContract(filePath);
  c.figma = c.figma || {};
  c.figma.source = c.figma.source || 'figma';
  c.figma.nodeId = hit.id;
  if (fileKey) c.figma.fileKey = fileKey;
  else if (inventory?.fileKey) c.figma.fileKey = inventory.fileKey;
  writeContract(filePath, c);
  return { ok: true, detail: `nodeId → ${hit.id}` };
}

function fixStorybookTitle(dsRoot, drift) {
  const name = drift.name;
  const filePath = contractPathForName(dsRoot, name);
  if (!filePath) return { ok: false, reason: `contract file missing for "${name}"` };
  const c = readContract(filePath);
  const existing =
    c.storybook?.title ||
    c.docsSurface?.title ||
    null;
  const prefix = existing?.startsWith('Carbon/')
    ? 'Carbon/'
    : fs.existsSync(path.join(dsRoot, 'src', 'stories', `Carbon${name}.stories.tsx`))
      ? 'Carbon/'
      : 'Components/';
  const title = `${prefix}${name}`;
  c.storybook = c.storybook || {};
  c.storybook.title = title;
  if (c.docsSurface) c.docsSurface.title = title;
  writeContract(filePath, c);
  return { ok: true, detail: `storybook.title → ${title}` };
}

function fixUnboundProps(dsRoot, drift, inventory) {
  const name = drift.name;
  const filePath = contractPathForName(dsRoot, name);
  if (!filePath) return { ok: false, reason: `contract file missing for "${name}"` };
  const c = readContract(filePath);
  const byName = inventoryRoots(inventory);
  const hit = byName.get(name);
  const propDefs = hit?.propDefs || {};
  const propDefKeys = Object.keys(propDefs);
  let changed = 0;
  for (const p of c.props || []) {
    const figma = p.bindings?.figma || {};
    if (figma.omit || figma.pairWith) continue;
    const exact = propDefKeys.find((k) => k === p.name);
    const ci = propDefKeys.find((k) => k.toLowerCase() === String(p.name).toLowerCase());
    const pair = exact || ci || null;
    p.bindings = p.bindings || {};
    p.bindings.figma = p.bindings.figma || {};
    if (pair) p.bindings.figma.pairWith = pair;
    else p.bindings.figma.omit = true;
    changed += 1;
  }
  if (!changed) return { ok: false, reason: `no unbound props on "${name}"` };
  writeContract(filePath, c);
  return { ok: true, detail: `bound/omitted ${changed} prop(s)` };
}

function fixVariantNotInContract(dsRoot, drift, inventory) {
  const name = drift.name;
  const filePath = contractPathForName(dsRoot, name);
  if (!filePath) return { ok: false, reason: `contract file missing for "${name}"` };
  const c = readContract(filePath);
  const byName = inventoryRoots(inventory);
  const hit = byName.get(name);
  if (!hit) return { ok: false, reason: `no inventory match for "${name}"` };
  const sets = inventory?.sets || [];
  const set =
    hit.kind === 'set'
      ? hit
      : sets.find((s) => s.name === name) || hit;
  let added = 0;
  for (const prop of c.props || []) {
    if (!prop.values?.length || !prop.bindings?.figma?.pairWith) continue;
    const axis = prop.bindings.figma.pairWith;
    const seen = new Set();
    for (const v of set.variants || []) {
      if (isUnpublishedFigmaName(v.name)) continue;
      const axes = parseVariantAxes(v.name);
      if (axes[axis] != null && !isUnpublishedFigmaName(axes[axis])) seen.add(axes[axis]);
    }
    const def = set.propDefs?.[axis];
    for (const opt of def?.variantOptions || []) {
      if (!isUnpublishedFigmaName(opt)) seen.add(String(opt));
    }
    for (const val of seen) {
      if (!prop.values.includes(val)) {
        prop.values.push(val);
        added += 1;
      }
    }
  }
  if (!added) return { ok: false, reason: `no missing variant values for "${name}"` };
  writeContract(filePath, c);
  return { ok: true, detail: `added ${added} variant value(s)` };
}

function fixCodeComponentGap(dsRoot, drift) {
  const name = drift.name;
  if (!name || /[\\/]/.test(name)) return { ok: false, reason: 'invalid component name' };
  const dir = path.join(dsRoot, 'src', 'components', name);
  const file = path.join(dir, `${name}.tsx`);
  if (fs.existsSync(file)) return { ok: true, detail: 'tsx already present' };
  ensureDir(dir);
  fs.writeFileSync(
    file,
    `/** Auto-stub from Figma Console Monitor Fix — replace with real implementation. */\n` +
      `export function ${name}(props: Record<string, unknown> = {}) {\n` +
      `  return null;\n` +
      `}\n` +
      `export default ${name};\n`
  );
  return { ok: true, detail: `created ${name}.tsx` };
}

function fixDocsStoriesGap(dsRoot, drift) {
  const name = drift.name;
  if (!name || /[\\/]/.test(name)) return { ok: false, reason: 'invalid component name' };
  const dir = path.join(dsRoot, 'src', 'components', name);
  const file = path.join(dir, `${name}.stories.tsx`);
  if (fs.existsSync(file)) return { ok: true, detail: 'stories already present' };
  const tsx = path.join(dir, `${name}.tsx`);
  if (!fs.existsSync(tsx)) {
    const code = fixCodeComponentGap(dsRoot, drift);
    if (!code.ok) return code;
  }
  ensureDir(dir);
  fs.writeFileSync(
    file,
    `import type { Meta, StoryObj } from '@storybook/react-vite';\n` +
      `import { ${name} } from './${name}';\n\n` +
      `const meta = {\n` +
      `  title: 'Components/${name}',\n` +
      `  component: ${name},\n` +
      `  tags: ['autodocs'],\n` +
      `} satisfies Meta<typeof ${name}>;\n\n` +
      `export default meta;\n` +
      `type Story = StoryObj<typeof meta>;\n\n` +
      `export const Default: Story = {};\n`
  );
  return { ok: true, detail: `created ${name}.stories.tsx` };
}

function fixDocsPageGap(dsRoot, drift) {
  const area = String(drift.area || '');
  const name = drift.name;
  if (/guideline/i.test(area)) {
    const dir = path.join(dsRoot, 'src', 'guidelines');
    ensureDir(dir);
    const slug = String(name || 'Overview').replace(/\s+/g, '');
    const file = path.join(dir, `${slug}.mdx`);
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, `# ${name}\n\nAuto-stub from Figma Console Monitor Fix.\n`);
    }
    return { ok: true, detail: `guidelines ${slug}.mdx` };
  }
  if (
    /recipes?/i.test(area) ||
    /sections?/i.test(area) ||
    name === 'Recipes gallery' ||
    name === 'Sections patterns'
  ) {
    const dir = path.join(dsRoot, 'src', 'patterns', 'recipes');
    ensureDir(dir);
    const overview = path.join(dir, 'Overview.mdx');
    if (!fs.existsSync(overview)) {
      fs.writeFileSync(overview, `# Recipes\n\nAuto-stub from Figma Console Monitor Fix.\n`);
    }
    return { ok: true, detail: 'recipes Overview.mdx' };
  }
  if (/patterns?/i.test(area) || name === 'Patterns catalog') {
    const dir = path.join(dsRoot, 'src', 'patterns', 'catalog');
    ensureDir(dir);
    const overview = path.join(dir, 'Overview.mdx');
    if (!fs.existsSync(overview)) {
      fs.writeFileSync(overview, `# Patterns\n\nAuto-stub from Figma Console Monitor Fix.\n`);
    }
    return { ok: true, detail: 'patterns catalog Overview.mdx' };
  }
  return { ok: false, reason: `docs-page-gap not mapped for area "${area}"` };
}

function fixPatternGaps(dsRoot, drift) {
  const area = String(drift.area || '');
  const name = drift.name;
  if (
    /recipes?/i.test(area) ||
    /sections?/i.test(area) ||
    name === 'Recipes gallery' ||
    name === 'Sections patterns'
  ) {
    return fixDocsPageGap(dsRoot, { ...drift, area: 'Recipes' });
  }
  if (/patterns?/i.test(area) || name === 'Patterns catalog') {
    return fixDocsPageGap(dsRoot, { ...drift, area: 'Patterns' });
  }
  if (/forms?/i.test(area)) {
    const dir = path.join(dsRoot, 'src', 'patterns', 'forms');
    ensureDir(dir);
    const slug = String(name || 'Form').replace(/\s+/g, '');
    const tsx = path.join(dir, `${slug}.tsx`);
    const stories = path.join(dir, `${slug}.stories.tsx`);
    if (!fs.existsSync(tsx)) {
      fs.writeFileSync(
        tsx,
        `export function ${slug}() { return null; }\nexport default ${slug};\n`
      );
    }
    if (!fs.existsSync(stories)) {
      fs.writeFileSync(
        stories,
        `import type { Meta, StoryObj } from '@storybook/react-vite';\n` +
          `import { ${slug} } from './${slug}';\n` +
          `const meta = { title: 'Recipes/Forms/${slug}', component: ${slug}, tags: ['autodocs'] } satisfies Meta<typeof ${slug}>;\n` +
          `export default meta;\nexport const Default: StoryObj<typeof meta> = {};\n`
      );
    }
    return { ok: true, detail: `forms stub ${slug}` };
  }
  return { ok: false, reason: `pattern gap not mapped for "${name}"` };
}

function fixFoundationsStorybookGap(dsRoot, drift) {
  // Carbon / playground contracts use Carbon/* stories — do not invent Foundations stubs.
  const name = drift?.name;
  if (name && fs.existsSync(path.join(dsRoot, 'src', 'stories', `Carbon${name}.stories.tsx`))) {
    return { ok: true, detail: `already covered by Carbon/${name} playground stories` };
  }
  const dir = path.join(dsRoot, 'src', 'foundations');
  ensureDir(dir);
  const overview = path.join(dir, 'overview.mdx');
  if (!fs.existsSync(overview)) {
    fs.writeFileSync(overview, `# Foundations\n\nAuto-stub from Figma Console Monitor Fix.\n`);
  }
  const stories = path.join(dir, 'Foundations.stories.tsx');
  if (!fs.existsSync(stories)) {
    fs.writeFileSync(
      stories,
      `import type { Meta, StoryObj } from '@storybook/react-vite';\n` +
        `const meta = { title: 'Foundations/Overview', tags: ['autodocs'] } satisfies Meta;\n` +
        `export default meta;\nexport const Default: StoryObj = {};\n`
    );
  }
  return { ok: true, detail: 'foundations storybook stub' };
}

function repairOne(dsRoot, drift, inventory, fileKey) {
  const ruleId = drift.ruleId;
  if (!ruleId) return { ok: false, reason: 'missing ruleId' };
  if (UNREPAIRABLE_RULES.has(ruleId)) {
    return {
      ok: false,
      reason: FIGMA_ONLY_RULES.has(ruleId)
        ? 'requires Figma publish/subscribe — monitor cannot repair'
        : `rule "${ruleId}" is not auto-repairable`,
    };
  }

  switch (ruleId) {
    case 'node-missing-in-file':
    case 'missing-node-id':
      return fixNodeId(dsRoot, drift, inventory, fileKey);
    case 'storybook-title':
      return fixStorybookTitle(dsRoot, drift);
    case 'unbound-props':
      return fixUnboundProps(dsRoot, drift, inventory);
    case 'variant-not-in-contract':
      return fixVariantNotInContract(dsRoot, drift, inventory);
    case 'code-component-gap':
      return fixCodeComponentGap(dsRoot, drift);
    case 'docs-stories-gap':
      return fixDocsStoriesGap(dsRoot, drift);
    case 'docs-page-gap':
      return fixDocsPageGap(dsRoot, drift);
    case 'pattern-surface-gap':
    case 'pattern-storybook-gap':
      return fixPatternGaps(dsRoot, drift);
    case 'foundations-storybook-gap':
      return fixFoundationsStorybookGap(dsRoot, drift);
    default:
      return { ok: false, reason: `no repair handler for "${ruleId}"` };
  }
}

/**
 * @param {{ dsRoot: string, drifts: object[], inventory?: object, fileKey?: string }} opts
 */
function fixLiveDrifts(opts) {
  const dsRoot = opts.dsRoot;
  const drifts = Array.isArray(opts.drifts) ? opts.drifts : [];
  const inventory = opts.inventory || null;
  const fileKey = opts.fileKey || inventory?.fileKey || null;
  const repaired = [];
  const failed = [];

  if (!dsRoot || !fs.existsSync(dsRoot)) {
    return {
      ok: false,
      repaired,
      failed: drifts.map((d) => ({
        name: d.name,
        ruleId: d.ruleId,
        reason: 'dsRoot missing',
      })),
    };
  }

  for (const drift of drifts) {
    if (drift.ruleId === 'untracked-component') {
      failed.push({
        name: drift.name,
        ruleId: drift.ruleId,
        reason: 'untracked uses Clear, not Fix',
      });
      continue;
    }
    const result = repairOne(dsRoot, drift, inventory, fileKey);
    if (result.ok) {
      repaired.push({
        name: drift.name,
        ruleId: drift.ruleId,
        detail: result.detail || 'repaired',
      });
    } else {
      failed.push({
        name: drift.name,
        ruleId: drift.ruleId,
        reason: result.reason || 'repair failed',
      });
    }
  }

  return {
    ok: failed.length === 0,
    repaired,
    failed,
  };
}

module.exports = {
  fixLiveDrifts,
  repairOne,
  contractPathForName,
  inventoryRoots,
  FIGMA_ONLY_RULES,
  UNREPAIRABLE_RULES,
};
