/**
 * Live design↔code↔Storybook↔docs audit (detect only).
 * DS-agnostic: file keys / areas / repo root come from the active System Status pack.
 * Simple DS is a test fixture, not a product default.
 */
const fs = require('fs');
const path = require('path');
const {
  profileFromPack,
  isComponentsFile,
  isFoundationsFile,
  isLibraryFile,
  loadTokenIndex,
  loadContracts,
} = require('./ds-profile');

function drift(partial) {
  return {
    area: partial.area || '—',
    name: partial.name || '—',
    page: partial.page != null ? partial.page : null,
    nodeId: partial.nodeId || null,
    fileKey: partial.fileKey || null,
    ruleId: partial.ruleId,
    legs: partial.legs || [],
    summary: partial.summary,
    severity: partial.severity || null,
    gapRoute: partial.gapRoute || null,
  };
}

/**
 * Prefer the Components-library inventory — never audit Components contracts
 * against a Foundations/Icons crawl that overwrote a single shared slot.
 */
function pickComponentsInventory(snapshot, profile) {
  if (!snapshot) return null;
  const wants = [
    ...(profile?.componentsFileKeys || []),
    profile?.componentsFileKey,
    snapshot?.activeFile?.fileKey,
  ].filter(Boolean);
  const map = snapshot.componentInventories || {};
  for (const want of wants) {
    const hit = map[want];
    if (hit && ((hit.sets || []).length || (hit.components || []).length)) return hit;
  }
  for (const v of Object.values(map)) {
    if (
      v?.fileKey &&
      wants.includes(v.fileKey) &&
      ((v.sets || []).length || (v.components || []).length)
    ) {
      return v;
    }
  }
  const inv = snapshot.componentsInventory || null;
  if (!inv) return null;
  if (inv.fileKey && wants.length && !wants.includes(inv.fileKey)) {
    // Wrong file's sets (e.g. Foundations icons) — would false-positive node-missing.
    return null;
  }
  return inv;
}

function pickVariablesInventory(snapshot, profile) {
  if (!snapshot) return null;
  const wants = [
    ...(profile?.foundationsFileKeys || []),
    profile?.foundationsFileKey,
    snapshot?.activeFile?.fileKey,
  ].filter(Boolean);
  const map = snapshot.libraryInventories || {};
  for (const want of wants) {
    const hit = map[want];
    if (hit && (hit.variables || hit.collections)) return hit;
  }
  const inv = snapshot.variablesInventory || null;
  if (inv?.fileKey && wants.length && !wants.includes(inv.fileKey)) {
    return null;
  }
  return inv;
}

/**
 * Stable dismiss key = fileKey::nodeId only.
 * Name-scoped keys (`name:Foo`, `fileKey::name:Foo`) permanently silence any
 * future component with that name — including after a Components library
 * publish — so they are never written or matched.
 */
function dismissKey(fileKey, nodeId, _name) {
  if (fileKey && nodeId) return `${fileKey}::${nodeId}`;
  return null;
}

/** True only for fileKey::nodeId keys (rejects name: / node:: / ::name:). */
function isStableDismissKey(key) {
  if (!key || typeof key !== 'string') return false;
  if (key.startsWith('name:') || key.startsWith('node::')) return false;
  if (key.includes('::name:')) return false;
  const i = key.indexOf('::');
  if (i <= 0) return false;
  const nodeId = key.slice(i + 2);
  return Boolean(nodeId) && !nodeId.includes('::');
}

function isDismissedUntracked(dismissed, fileKey, nodeId, _name) {
  if (!dismissed || !dismissed.size) return false;
  const key = dismissKey(fileKey, nodeId, null);
  return Boolean(key && dismissed.has(key));
}

/**
 * Figma convention: components/variants whose name starts with `_` or `.`
 * are never published and stay intentionally untracked — never flag as drift.
 */
function isUnpublishedFigmaName(name) {
  const s = String(name || '').trim();
  return s.startsWith('_') || s.startsWith('.');
}

/**
 * Consumer files bind library variables with ids like
 * `VariableID:<40-char-key>/<localSuffix>`. Publisher inventories use local
 * ids (`VariableID:1:195`) plus a stable `key`. Comparing raw ids always
 * false-flags upstream-var-missing — extract the library key when present.
 */
function libraryKeyFromUsageId(id) {
  const s = String(id || '');
  const m = s.match(/^VariableID:([a-f0-9]{40})(?:\/|$)/i);
  return m ? m[1] : null;
}

/** Consumer-local variable ids (not from a subscribed library). */
function isConsumerLocalVariableId(id) {
  return /^VariableID:\d+:\d+$/.test(String(id || ''));
}

/** Parse Figma variant child name "size=medium, variant=primary" → { size: medium, ... } */
function parseVariantAxes(variantName) {
  const out = {};
  String(variantName || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .forEach((part) => {
      const eq = part.indexOf('=');
      if (eq === -1) return;
      const key = part.slice(0, eq).trim();
      const val = part.slice(eq + 1).trim();
      if (key) out[key] = val;
    });
  return out;
}

function storiesFileExists(dsRoot, componentName) {
  const candidates = [
    path.join(dsRoot, 'src', 'components', componentName, `${componentName}.stories.tsx`),
    path.join(dsRoot, 'src', 'stories', `Carbon${componentName}.stories.tsx`),
    path.join(dsRoot, 'src', 'stories', `${componentName}.stories.tsx`),
  ];
  return candidates.some((p) => fs.existsSync(p));
}

function overviewMdxExists(dsRoot, componentName) {
  const candidates = [
    path.join(dsRoot, 'src', 'components', componentName, `${componentName}.mdx`),
    path.join(dsRoot, 'src', 'stories', `Carbon${componentName}.mdx`),
    path.join(dsRoot, 'src', 'stories', `${componentName}.mdx`),
  ];
  return candidates.some((p) => fs.existsSync(p));
}

function componentTsxExists(dsRoot, componentName) {
  const p = path.join(dsRoot, 'src', 'components', componentName, `${componentName}.tsx`);
  return fs.existsSync(p);
}

/** PascalCase → snake_case (FabExtended → fab_extended). */
function toSnakeCase(name) {
  return String(name || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
}

/**
 * Flutter coded DSes (e.g. doit_suite_ds): profile.paths.components → *.dart
 * Match class DoIt{Name} / TimeIt{Name} / {Name}, or snake_case filename.
 */
function componentDartExists(dsRoot, componentName, profile) {
  const rel = profile?.paths?.components || profile?._resolved?.componentsDir;
  const dir = rel
    ? path.isAbsolute(rel)
      ? rel
      : path.join(dsRoot, rel)
    : path.join(dsRoot, 'lib', 'src', 'components');
  if (!fs.existsSync(dir)) return false;

  const classNames = new Set([
    `DoIt${componentName}`,
    `TimeIt${componentName}`,
    componentName,
  ]);
  if (componentName.endsWith('Control')) {
    const stem = componentName.slice(0, -'Control'.length);
    classNames.add(`DoIt${stem}`);
    classNames.add(`TimeIt${stem}`);
    classNames.add(stem);
  }
  const snake = toSnakeCase(componentName);
  const snakeFiles = new Set([`${snake}.dart`]);
  if (componentName.endsWith('Control')) {
    snakeFiles.add(`${toSnakeCase(componentName.slice(0, -'Control'.length))}.dart`);
  }
  // Common shortenings / shared files used in doit_suite_ds
  if (componentName === 'FabExtended') snakeFiles.add('fab.dart');
  // MenuItem may live in menu.dart (shared) or its own menu_item.dart.
  if (componentName === 'MenuItem') {
    snakeFiles.add('menu.dart');
    snakeFiles.add('menu_item.dart');
  }
  if (componentName === 'OnChromeButton') snakeFiles.add('on_chrome_button.dart');

  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.dart'));
  } catch {
    return false;
  }
  for (const f of files) {
    if (snakeFiles.has(f)) return true;
    let text = '';
    try {
      text = fs.readFileSync(path.join(dir, f), 'utf8');
    } catch {
      continue;
    }
    for (const cn of classNames) {
      if (new RegExp(`class\\s+${cn}\\b`).test(text)) return true;
    }
  }
  return false;
}

/** Playground / package-consumer DSes (e.g. carbon-ds) ship no local component sources. */
function usesExternalComponentPackage(dsRoot) {
  if (fs.existsSync(path.join(dsRoot, 'src', 'components'))) return false;
  if (fs.existsSync(path.join(dsRoot, 'lib', 'src', 'components'))) return false;
  const pkgPath = path.join(dsRoot, 'package.json');
  if (!fs.existsSync(pkgPath)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const deps = { ...(pkg.dependencies || {}), ...(pkg.peerDependencies || {}) };
    return Boolean(deps['@carbon/react'] || deps['@carbon/web-components']);
  } catch {
    return false;
  }
}

function hasCodeSurface(dsRoot, componentName, profile) {
  return (
    componentTsxExists(dsRoot, componentName) ||
    componentDartExists(dsRoot, componentName, profile) ||
    usesExternalComponentPackage(dsRoot)
  );
}

/** Storybook/docs gaps are N/A when those lanes are disabled (Flutter / no catalog). */
function storybookDocsRequired(profile) {
  const sb = profile?.lanes?.storybookLinks;
  const docs = profile?.lanes?.docs;
  const enabled = (lane) => {
    if (lane == null) return true;
    if (typeof lane === 'boolean') return lane;
    if (typeof lane === 'string') {
      const s = lane.toLowerCase();
      // Snapshot / status-pack lane results
      if (s === 'skipped' || s === 'disabled' || s === 'off' || s === 'false' || s === 'n/a') {
        return false;
      }
      return true;
    }
    if (typeof lane === 'object' && 'enabled' in lane) return lane.enabled !== false;
    return true;
  };
  // If the profile declares lanes and both docs + storybook are off, skip gaps.
  if (profile?.lanes && typeof profile.lanes === 'object') {
    return enabled(sb) || enabled(docs);
  }
  return true;
}

function isValidComponentStorybookTitle(title, profile) {
  if (!title || typeof title !== 'string') return false;
  const prefixes = ['Components/', 'Carbon/'];
  const fromProfile = profile?.componentStorybookPrefix;
  if (fromProfile) prefixes.push(fromProfile);
  return prefixes.some((p) => title.startsWith(p));
}

function fileExistsUnder(dsRoot, relParts) {
  return fs.existsSync(path.join(dsRoot, ...relParts));
}

/** Soft resolve a Storybook/docs surface on disk from title + area. */
function surfaceArtifacts(dsRoot, surface) {
  const title = surface.storybookTitle || '';
  const area = surface.area || '';
  const name = surface.name || '';
  const found = { stories: false, docs: false, code: false, detail: [] };

  if (!dsRoot) return found;

  // Components/Name or Carbon/Name → local CSF / playground stories
  const compMatch = title.match(/^(?:Components|Carbon)\/(.+)$/);
  if (compMatch) {
    const cname = compMatch[1].split('/')[0];
    found.stories = storiesFileExists(dsRoot, cname);
    found.code = hasCodeSurface(dsRoot, cname, null);
    found.docs = found.stories || overviewMdxExists(dsRoot, cname);
    return found;
  }

  // Foundations/*
  if (/foundation|token/i.test(area) || title.startsWith('Foundations/')) {
    const foundationsDir = path.join(dsRoot, 'src', 'foundations');
    if (fs.existsSync(foundationsDir)) {
      const files = fs.readdirSync(foundationsDir);
      const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
      const needles = [
        norm(name),
        norm(name.split('/').pop()),
        norm(title.split('/').slice(1).join('/')),
      ].filter(Boolean);
      found.stories = files.some((f) => {
        if (!f.endsWith('.stories.tsx') && !f.endsWith('.stories.ts')) return false;
        const base = norm(f.replace(/\.stories\.tsx?$/, ''));
        return needles.some((n) => n && (base.includes(n) || n.includes(base)));
      });
      found.docs =
        files.some((f) => f.toLowerCase() === 'overview.mdx') ||
        files.some((f) => f.endsWith('.mdx'));
      found.code = found.stories || fileExistsUnder(dsRoot, ['src', 'foundations', 'tokenData.ts']);
    }
    return found;
  }

  // Patterns masters (Forms/Heroes/… catalog) + Recipes gallery
  if (
    /patterns?/i.test(area) ||
    title.startsWith('Patterns/') ||
    /forms?/i.test(area) ||
    title.startsWith('Forms/')
  ) {
    const formDir = path.join(dsRoot, 'src', 'patterns', 'forms');
    const catalogDir = path.join(dsRoot, 'src', 'patterns', 'catalog');
    const sectionDir = path.join(dsRoot, 'src', 'patterns', 'sections');
    const slug = name.replace(/\s+/g, '');
    const formFiles = fs.existsSync(formDir) ? fs.readdirSync(formDir) : [];
    const catalogFiles = fs.existsSync(catalogDir) ? fs.readdirSync(catalogDir) : [];
    const sectionFiles = fs.existsSync(sectionDir) ? fs.readdirSync(sectionDir) : [];
    found.stories =
      formFiles.some(
        (f) => f.endsWith('.stories.tsx') && f.toLowerCase().includes(slug.toLowerCase())
      ) ||
      catalogFiles.some((f) => f.endsWith('.stories.tsx')) ||
      sectionFiles.some((f) => f.endsWith('.stories.tsx'));
    found.code =
      formFiles.some(
        (f) =>
          (f.startsWith('Form') || f.includes(slug)) &&
          (f.endsWith('.tsx') || f.endsWith('.ts')) &&
          !f.includes('.stories.')
      ) ||
      sectionFiles.some(
        (f) =>
          f.replace(/\s+/g, '').toLowerCase().includes(slug.toLowerCase()) &&
          f.endsWith('.tsx') &&
          !f.includes('.stories.')
      ) ||
      // Header/Footer contracted as Components
      (/^header$/i.test(name) || /^footer$/i.test(name));
    found.docs =
      catalogFiles.some((f) => f.toLowerCase() === 'overview.mdx') ||
      formFiles.some((f) => f.toLowerCase() === 'overview.mdx');
    return found;
  }

  if (
    /recipes?/i.test(area) ||
    title.startsWith('Recipes/') ||
    /sections?/i.test(area) ||
    title.startsWith('Sections/')
  ) {
    const recipesDir = path.join(dsRoot, 'src', 'patterns', 'recipes');
    const formDir = path.join(dsRoot, 'src', 'patterns', 'forms');
    const sectionDir = path.join(dsRoot, 'src', 'patterns', 'sections');
    const slug = name.replace(/\s+/g, '');
    const recipeFiles = fs.existsSync(recipesDir) ? fs.readdirSync(recipesDir) : [];
    const formFiles = fs.existsSync(formDir) ? fs.readdirSync(formDir) : [];
    const sectionFiles = fs.existsSync(sectionDir) ? fs.readdirSync(sectionDir) : [];
    found.stories =
      formFiles.some(
        (f) => f.endsWith('.stories.tsx') && f.toLowerCase().includes(slug.toLowerCase())
      ) || sectionFiles.some((f) => f.endsWith('.stories.tsx'));
    found.code =
      formFiles.some(
        (f) =>
          (f.startsWith('Form') || f.includes(slug)) &&
          (f.endsWith('.tsx') || f.endsWith('.ts')) &&
          !f.includes('.stories.')
      ) ||
      sectionFiles.some((f) => f.endsWith('.tsx') && !f.includes('.stories.')) ||
      /chrome/i.test(name);
    found.docs = recipeFiles.some((f) => f.toLowerCase() === 'overview.mdx');
    return found;
  }

  if (/guideline/i.test(area) || title.startsWith('Guidelines/')) {
    const dir = path.join(dsRoot, 'src', 'guidelines');
    if (fs.existsSync(dir)) {
      const files = fs.readdirSync(dir);
      const slug = name.replace(/\s+/g, '').toLowerCase();
      found.docs = files.some((f) => {
        if (!f.endsWith('.mdx')) return false;
        return f.replace(/\.mdx$/i, '').replace(/\s+/g, '').toLowerCase().includes(slug);
      });
      found.stories = found.docs; // MDX docs pages in Storybook
      found.code = found.docs;
    }
    return found;
  }

  return found;
}

function auditComponents(ctx) {
  const { dsRoot, profile, snapshot, inventory, drifts, dismissedUntracked, pack } = ctx;
  const fileKey = snapshot?.activeFile?.fileKey || inventory?.fileKey || null;
  const onComponentsFile = isComponentsFile(profile, fileKey);
  const contracts = loadContracts(dsRoot);
  const dismissed =
    dismissedUntracked instanceof Set
      ? dismissedUntracked
      : new Set(Array.isArray(dismissedUntracked) ? dismissedUntracked : []);

  const sets = inventory?.sets || [];
  const standalone = (inventory?.components || []).filter((c) => !c.componentSetId);
  const byNodeId = new Map();
  for (const s of sets) {
    if (s.id) byNodeId.set(s.id, { kind: 'set', ...s });
    for (const v of s.variants || []) {
      if (v.id) byNodeId.set(v.id, { kind: 'variant', setId: s.id, setName: s.name, ...v });
    }
  }
  for (const c of standalone) {
    if (c.id) byNodeId.set(c.id, { kind: 'component', ...c });
  }

  const contractedNames = new Set(contracts.map((c) => c.name));
  const contractedNodeIds = new Set(contracts.map((c) => c.figma?.nodeId).filter(Boolean));
  // Related Figma masters (e.g. Button / Outlined, Phase Chip / Inactive) share one
  // contract — count their nodeIds + Figma names as tracked, not untracked-component.
  for (const c of contracts) {
    for (const rel of c.figma?.related || []) {
      if (rel?.nodeId) contractedNodeIds.add(rel.nodeId);
      if (rel?.name) contractedNames.add(rel.name);
    }
  }
  // Patterns / Recipes (and other non-component) pack surfaces count as tracked —
  // published masters without a *.contract.json are not untracked-component drift.
  const packTrackedNames = new Set();
  const packTrackedNodeIds = new Set();
  for (const s of profile.surfaces || []) {
    const area = String(s.area || '');
    if (/component/i.test(area) || /foundation|token/i.test(area) || /guideline/i.test(area)) {
      continue;
    }
    if (s.name) packTrackedNames.add(s.name);
    if (s.nodeId) packTrackedNodeIds.add(s.nodeId);
  }

  for (const c of contracts) {
    const name = c.name;
    const nodeId = c.figma?.nodeId || null;
    const source = c.figma?.source || 'figma';
    const title = c.storybook?.title;

    if (source !== 'code' && !nodeId) {
        drifts.push(
          drift({
            area: 'Components',
            name,
            nodeId: null,
            fileKey,
            ruleId: 'missing-node-id',
            legs: ['design', 'code'],
            summary: `${name}: contract has no Figma nodeId — design↔code link is broken.`,
          })
        );
    }

    const fullInventory =
      inventory?.source === 'bridge-full' || inventory?.coverage === 'all-pages';
    const inventoryHasNodes = sets.length + standalone.length > 0;
    if (
      onComponentsFile &&
      fullInventory &&
      inventoryHasNodes &&
      inventory &&
      nodeId &&
      !byNodeId.has(nodeId) &&
      source !== 'code'
    ) {
      drifts.push(
        drift({
          area: 'Components',
          name,
          nodeId,
          fileKey,
          ruleId: 'node-missing-in-file',
          legs: ['design', 'code'],
          summary: `${name}: contracted node ${nodeId} is not in the open Components library (moved, deleted, or unpublished draft).`,
        })
      );
    }

    const props = c.props || [];
    const unbound = props.filter(
      (p) => !p.bindings?.figma?.omit && !p.bindings?.figma?.pairWith
    );
    if (unbound.length) {
      drifts.push(
        drift({
          area: 'Components',
          name,
          nodeId,
          ruleId: 'unbound-props',
          legs: ['code'],
          summary: `${name}: props without pairWith/omit — ${unbound.map((p) => p.name).join(', ')}.`,
        })
      );
    }

    if (storybookDocsRequired(profile) && !isValidComponentStorybookTitle(title, profile)) {
      drifts.push(
        drift({
          area: 'Components',
          name,
          nodeId,
          ruleId: 'storybook-title',
          legs: ['storybook'],
          summary: `${name}: Storybook title missing or not under Components/ or Carbon/ (${title || 'missing'}).`,
        })
      );
    }

    if (storybookDocsRequired(profile) && !storiesFileExists(dsRoot, name)) {
      drifts.push(
        drift({
          area: 'Components',
          name,
          nodeId,
          ruleId: 'docs-stories-gap',
          legs: ['storybook', 'docs'],
          summary: `${name}: no ${name}.stories.tsx — Storybook/docs coverage is missing.`,
        })
      );
    }

    // Only when Components is the focused Bridge file — otherwise Foundations
    // focus keeps showing stale component code gaps (e.g. MenuItem in menu.dart).
    if (
      onComponentsFile &&
      !hasCodeSurface(dsRoot, name, profile) &&
      source !== 'code'
    ) {
      drifts.push(
        drift({
          area: 'Components',
          name,
          nodeId,
          fileKey,
          ruleId: 'code-component-gap',
          legs: ['code'],
          summary: `${name}: no coded surface (DoIt${name} / ${toSnakeCase(name)}.dart or ${name}.tsx).`,
        })
      );
    }

    if (onComponentsFile && inventory && nodeId) {
      const node = byNodeId.get(nodeId);
      const set =
        node?.kind === 'set'
          ? node
          : node?.kind === 'variant'
            ? sets.find((s) => s.id === node.setId)
            : sets.find((s) => s.name === name);
      // External kits (Carbon) pair axes in contracts but keep React prop enums,
      // not Figma display labels — do not flag label/value vocabulary drift.
      if (
        set?.variants?.length &&
        profile?.health?.externalKit !== true &&
        pack?.health?.externalKit !== true
      ) {
        for (const prop of props) {
          if (!prop.values?.length || !prop.bindings?.figma?.pairWith) continue;
          const axis = prop.bindings.figma.pairWith;
          const seen = new Set();
          for (const v of set.variants) {
            if (isUnpublishedFigmaName(v.name)) continue;
            const axes = parseVariantAxes(v.name);
            if (axes[axis] != null && !isUnpublishedFigmaName(axes[axis])) {
              seen.add(axes[axis]);
            }
          }
          const def = set.propDefs?.[axis] || set.componentPropertyDefinitions?.[axis];
          for (const opt of def?.variantOptions || []) {
            if (!isUnpublishedFigmaName(opt)) seen.add(String(opt));
          }

          const valueSet = new Set(
            (prop.values || []).flatMap((val) => {
              const s = String(val);
              return [s, s.toLowerCase()];
            })
          );
          const missingInContract = [...seen].filter((val) => {
            const s = String(val);
            return !valueSet.has(s) && !valueSet.has(s.toLowerCase());
          });
          if (missingInContract.length) {
            drifts.push(
              drift({
                area: 'Components',
                name,
                nodeId: set.id || nodeId,
                ruleId: 'variant-not-in-contract',
                legs: ['design', 'code', 'storybook'],
                summary: `${name}: Figma ${axis} values not in contract — ${missingInContract.join(', ')}. Storybook may not cover them.`,
              })
            );
          }
        }
      }
    }
  }

  if (onComponentsFile && inventory) {
    const designRoots = [
      ...sets.map((s) => ({ id: s.id, name: s.name, page: s.page || null, kind: 'set' })),
      ...standalone.map((c) => ({ id: c.id, name: c.name, page: c.page || null, kind: 'component' })),
    ];
    for (const root of designRoots) {
      // `_` / `.` prefix = unpublished Figma convention — never drift as untracked.
      if (isUnpublishedFigmaName(root.name)) continue;
      if (isDismissedUntracked(dismissed, fileKey, root.id, root.name)) continue;
      const matched =
        contractedNames.has(root.name) ||
        contractedNodeIds.has(root.id) ||
        packTrackedNames.has(root.name) ||
        packTrackedNodeIds.has(root.id);
      if (!matched) {
        const gapRoute = ctx.gapPolicy?.uncovered || null;
        const exception = gapRoute === 'exception';
        // External/community kits: do not emit untracked rows at all when omitted.
        const omitUntracked =
          ctx.profile?.liveAudit?.omitUntracked === true ||
          ctx.gapPolicy?.omitUntracked === true ||
          (exception && ctx.profile?.health?.externalKit === true);
        if (omitUntracked) continue;
        drifts.push(
          drift({
            area: 'Components',
            name: root.name,
            page: root.page || null,
            nodeId: root.id,
            fileKey: fileKey || null,
            ruleId: 'untracked-component',
            legs: ['design', 'code', 'storybook', 'docs'],
            severity: exception ? 'info' : 'warning',
            gapRoute,
            summary: exception
              ? `${root.name}: in Figma Components library but no contract — noted under gapPolicy exception (not treated as a fail).`
              : `${root.name}: in Figma Components library but no contract — code, Storybook, and docs are missing this surface.`,
          })
        );
      }
    }
  }

  return { onComponentsFile };
}

function auditFoundations(ctx) {
  const { dsRoot, profile, snapshot, variablesInventory, drifts } = ctx;
  const activeKey = snapshot?.activeFile?.fileKey || null;
  // Prefer Foundations inventory from the multi-file cache even when Components is focused.
  const foundationsInv =
    pickVariablesInventory(snapshot, profile) ||
    (isFoundationsFile(profile, variablesInventory?.fileKey) ? variablesInventory : null) ||
    null;
  const onFoundationsFile =
    isFoundationsFile(profile, activeKey) ||
    isFoundationsFile(profile, foundationsInv?.fileKey);
  const tokenIndex = loadTokenIndex(dsRoot);

  if (!tokenIndex.count && !foundationsInv) {
    return { onFoundationsFile, tokenCount: 0 };
  }

  const invVars = foundationsInv?.variables || [];
  const invById = new Map(invVars.map((v) => [v.id, v]));
  const fullVarInventory =
    foundationsInv?.source === 'bridge-full' ||
    foundationsInv?.coverage === 'all-local';

  // Token export → Figma (only when we have a full local variable dump on the foundations file).
  // Skip MCP 2.5+ library-resolved tokens — they live in other libraries, not this file.
  if (onFoundationsFile && fullVarInventory && foundationsInv && tokenIndex.count) {
    let missing = 0;
    const examples = [];
    for (const [id, meta] of tokenIndex.byId) {
      if (meta.library) continue;
      if (!invById.has(id)) {
        missing += 1;
        if (examples.length < 4) examples.push(meta.description || meta.path || id);
      }
    }
    if (missing > 0) {
      drifts.push(
        drift({
          area: 'Foundations',
          name: 'Token export',
          nodeId: null,
          fileKey: foundationsInv.fileKey || null,
          ruleId: 'token-missing-in-figma',
          legs: ['design', 'code'],
          summary: `${missing} exported token(s) not in open Foundations variables (e.g. ${examples.join(', ')}).`,
        })
      );
    }
  }

  // Figma → token export (untracked variables)
  if (onFoundationsFile && foundationsInv && tokenIndex.count) {
    // Bridge inventories can retain orphaned variables from deleted collections.
    // Only count vars that still belong to a collection listed on the inventory.
    const activeVarIds = new Set();
    for (const col of foundationsInv.collections || []) {
      for (const id of col.variableIds || []) activeVarIds.add(id);
    }
    const scopedVars =
      activeVarIds.size > 0 ? invVars.filter((v) => v.id && activeVarIds.has(v.id)) : invVars;
    let untracked = 0;
    const examples = [];
    for (const v of scopedVars) {
      if (!v.id) continue;
      if (!tokenIndex.byId.has(v.id)) {
        untracked += 1;
        if (examples.length < 4) examples.push(v.name || v.id);
      }
    }
    if (untracked > 0) {
      drifts.push(
        drift({
          area: 'Foundations',
          name: 'Live variables',
          nodeId: null,
          fileKey: foundationsInv.fileKey || null,
          ruleId: 'untracked-variable',
          legs: ['design', 'code', 'storybook', 'docs'],
          summary: `${untracked} Figma variable(s) not in token export — code/Storybook/docs likely lag (e.g. ${examples.join(', ')}).`,
        })
      );
    }
  }

  // Collection name / presence soft check (ignore library-flagged sets from MCP 2.5+ exports)
  if (onFoundationsFile && foundationsInv?.collections?.length && tokenIndex.collections.size) {
    const invNames = new Set(
      (foundationsInv.collections || []).map((c) => String(c.name || '').toLowerCase())
    );
    const missingCols = [...tokenIndex.collections.values()]
      .filter((c) => !c.library)
      .map((c) => c.name)
      .filter((n) => n && !invNames.has(String(n).toLowerCase()));
    if (missingCols.length) {
      drifts.push(
        drift({
          area: 'Foundations',
          name: 'Collections',
          nodeId: null,
          ruleId: 'collection-gap',
          legs: ['design', 'code'],
          summary: `Token collections missing from open file: ${missingCols.slice(0, 6).join(', ')}.`,
        })
      );
    }
  }

  // Foundations pack surfaces → Storybook / docs
  // Do not treat Components-area surfaces as Foundations just because a single-file
  // kit reuses the same fileKey for publisher + components (Carbon Community).
  const foundationSurfaces = (profile.surfaces || []).filter((s) => {
    const area = String(s.area || '');
    if (/component/i.test(area)) return false;
    const title = String(s.storybookTitle || '');
    return (
      /foundation|token/i.test(area) ||
      title.startsWith('Foundations/') ||
      (/foundation|token/i.test(title) && isFoundationsFile(profile, s.fileKey))
    );
  });
  for (const surface of foundationSurfaces) {
    const art = surfaceArtifacts(dsRoot, surface);
    if (!art.stories) {
      drifts.push(
        drift({
          area: surface.area || 'Foundations',
          name: surface.name,
          nodeId: surface.nodeId || null,
          ruleId: 'foundations-storybook-gap',
          legs: ['storybook', 'docs'],
          summary: `${surface.name}: no Foundations Storybook/docs surface found for ${surface.storybookTitle || surface.name}.`,
        })
      );
    }
  }

  // External kits (Carbon) often consume published CSS tokens — missing local
  // *.tokens.json is expected, not local debt.
  const externalKit = profile?.health?.externalKit === true;
  if (!tokenIndex.count && dsRoot && !externalKit) {
    drifts.push(
      drift({
        area: 'Foundations',
        name: 'Token files',
        nodeId: null,
        ruleId: 'tokens-not-found',
        legs: ['code'],
        summary: `No *.tokens.json found under ${dsRoot} — cannot verify variable↔token parity.`,
      })
    );
  }

  return { onFoundationsFile, tokenCount: tokenIndex.count };
}

/**
 * Station 9-ish: contracts + token exports as machine-readable sources of truth.
 */
function auditMachineReadableDocs(ctx) {
  const { dsRoot, profile, drifts, pack } = ctx;
  if (!dsRoot) return;

  let contracts = [];
  try {
    contracts = loadContracts(dsRoot) || [];
  } catch {
    contracts = [];
  }
  if (!contracts.length) {
    drifts.push(
      drift({
        area: 'System',
        name: 'Contracts',
        ruleId: 'machine-readable-docs',
        legs: ['docs', 'code'],
        severity: 'warning',
        summary:
          'No contracts found under the DS root — agents and Monitor lack a machine-readable component catalog (station 09).',
      })
    );
  } else {
    const withFigma = contracts.filter((c) => c?.figma?.nodeId).length;
    const ratio = withFigma / contracts.length;
    if (ratio < 0.5) {
      drifts.push(
        drift({
          area: 'System',
          name: 'Contract ↔ Figma links',
          ruleId: 'machine-readable-docs',
          legs: ['docs', 'design'],
          severity: 'warning',
          summary: `Only ${withFigma}/${contracts.length} contracts carry a Figma nodeId — machine-readable design↔code links are thin.`,
        })
      );
    }
  }

  const tokenIndex = loadTokenIndex(dsRoot);
  if (!tokenIndex.count && profile?.health?.externalKit !== true && pack?.health?.externalKit !== true) {
    // foundations audit may already emit tokens-not-found; keep a single system-level hint when pack expects foundations
    const expectsTokens =
      (profile.foundationsFileKeys || []).length > 0 ||
      pack?.health?.tokensOnly === true ||
      pack?.foundationsFileKey;
    if (expectsTokens && !drifts.some((d) => d.ruleId === 'tokens-not-found')) {
      drifts.push(
        drift({
          area: 'Foundations',
          name: 'Token files',
          ruleId: 'machine-readable-docs',
          legs: ['code', 'docs'],
          severity: 'warning',
          summary: 'No token export files found — token architecture is not machine-readable for agents/Check!.',
        })
      );
    }
  }
}

/** Station 10-ish: Bridge + DS root readiness for agent/Monitor access. */
function auditAgentAccess(ctx) {
  const { dsRoot, snapshot, drifts, pack } = ctx;
  if (!dsRoot) return;
  const bridge = snapshot?.bridgeConnected;
  if (snapshot && bridge === false) {
    drifts.push(
      drift({
        area: 'System',
        name: 'Desktop Bridge',
        ruleId: 'agent-access-gap',
        legs: ['design'],
        severity: 'warning',
        summary:
          'Desktop Bridge is disconnected — live Figma inventories (and agent evidence for station 10) are unavailable.',
      })
    );
    return;
  }
  if (snapshot?.bridgeConnected && !pack?.source && !dsRoot) {
    drifts.push(
      drift({
        area: 'System',
        name: 'Status pack source',
        ruleId: 'agent-access-gap',
        legs: ['docs'],
        severity: 'warning',
        summary: 'Bridge is up but no design-system root is resolved — agents cannot bind contracts to the open file.',
      })
    );
  }
}

function auditOtherAreas(ctx) {
  const { dsRoot, profile, drifts } = ctx;
  const byArea = new Map();
  for (const s of profile.surfaces || []) {
    const area = String(s.area || '');
    if (/component/i.test(area) || /foundation|token/i.test(area)) continue;
    if (!byArea.has(area)) byArea.set(area, []);
    byArea.get(area).push(s);
  }

  for (const [area, surfaces] of byArea) {
    if (/guideline/i.test(area)) {
      for (const s of surfaces) {
        const art = surfaceArtifacts(dsRoot, s);
        if (!art.docs) {
          drifts.push(
            drift({
              area,
              name: s.name,
              nodeId: s.nodeId || null,
              ruleId: 'docs-page-gap',
              legs: ['docs'],
              summary: `${s.name}: Guidelines docs page missing under src/guidelines.`,
            })
          );
        }
      }
      continue;
    }

    if (/recipes?/i.test(area) || /sections?/i.test(area)) {
      // Shared Recipes overview + section/form stories — one area-level docs check.
      const probe = surfaceArtifacts(dsRoot, {
        area: 'Recipes',
        name: surfaces[0]?.name || 'Recipes',
        storybookTitle: surfaces[0]?.storybookTitle || 'Recipes/',
      });
      const recipesDir = path.join(dsRoot, 'src', 'patterns', 'recipes');
      const sectionDir = path.join(dsRoot, 'src', 'patterns', 'sections');
      const formDir = path.join(dsRoot, 'src', 'patterns', 'forms');
      const hasStories =
        (fs.existsSync(sectionDir) &&
          fs.readdirSync(sectionDir).some((f) => f.endsWith('.stories.tsx'))) ||
        (fs.existsSync(formDir) &&
          fs.readdirSync(formDir).some((f) => f.endsWith('.stories.tsx'))) ||
        probe.stories;
      const hasDocs =
        fs.existsSync(recipesDir) &&
        fs.readdirSync(recipesDir).some((f) => f.toLowerCase() === 'overview.mdx');
      if (!hasStories) {
        drifts.push(
          drift({
            area,
            name: 'Recipes gallery',
            nodeId: null,
            ruleId: 'pattern-storybook-gap',
            legs: ['storybook', 'docs', 'code'],
            summary: 'Recipes area: no Storybook stories under patterns/forms or patterns/sections.',
          })
        );
      } else if (!hasDocs) {
        drifts.push(
          drift({
            area,
            name: 'Recipes gallery',
            nodeId: null,
            ruleId: 'docs-page-gap',
            legs: ['docs'],
            summary: 'Recipes area: Overview.mdx missing under patterns/recipes.',
          })
        );
      }
      continue;
    }

    if (/patterns?/i.test(area)) {
      const catalogDir = path.join(dsRoot, 'src', 'patterns', 'catalog');
      const hasDocs =
        fs.existsSync(catalogDir) &&
        fs.readdirSync(catalogDir).some((f) => f.toLowerCase() === 'overview.mdx');
      if (!hasDocs) {
        drifts.push(
          drift({
            area,
            name: 'Patterns catalog',
            nodeId: null,
            ruleId: 'docs-page-gap',
            legs: ['docs'],
            summary: 'Patterns area: Overview.mdx missing under patterns/catalog.',
          })
        );
      }
      // Still verify each master has code/story coverage.
      for (const s of surfaces) {
        if (/^header$/i.test(s.name) || /^footer$/i.test(s.name)) continue;
        const art = surfaceArtifacts(dsRoot, s);
        if (!art.stories && !art.code) {
          drifts.push(
            drift({
              area,
              name: s.name,
              nodeId: s.nodeId || null,
              ruleId: 'pattern-surface-gap',
              legs: ['code', 'storybook', 'docs'],
              summary: `${s.name}: no pattern code/Storybook/docs found for ${s.storybookTitle || s.name}.`,
            })
          );
        }
      }
      continue;
    }

    // Other named pattern surfaces — per surface.
    for (const s of surfaces) {
      const art = surfaceArtifacts(dsRoot, s);
      if (!art.stories && !art.code) {
        drifts.push(
          drift({
            area,
            name: s.name,
            nodeId: s.nodeId || null,
            ruleId: 'pattern-surface-gap',
            legs: ['code', 'storybook', 'docs'],
            summary: `${s.name}: no pattern code/Storybook/docs found for ${s.storybookTitle || s.name}.`,
          })
        );
      } else if (!art.stories) {
        drifts.push(
          drift({
            area,
            name: s.name,
            nodeId: s.nodeId || null,
            ruleId: 'pattern-storybook-gap',
            legs: ['storybook', 'docs'],
            summary: `${s.name}: pattern code may exist but Storybook/docs coverage is missing.`,
          })
        );
      }
    }
  }
}

/** Post-publish / Check! limps: Not checked lanes that should have resolved. */
function auditPostPublishLimps(ctx) {
  const { pack, profile, drifts } = ctx;
  if (!pack?.surfaces?.length) return;

  const checkedAt = pack.checkedAt ? Date.parse(pack.checkedAt) : NaN;
  const hasRecentCheck = Number.isFinite(checkedAt);

  for (const surface of pack.surfaces) {
    const notChecked = (surface.checks || []).filter((c) => c.status === 'Not checked');
    if (!notChecked.length) continue;

    // Always surface as limp when Check! pack exists — these are unresolved lanes.
    const labels = notChecked.map((c) => c.label || c.id).join(', ');
    const legs = [];
    for (const c of notChecked) {
      const id = String(c.id || '').toLowerCase();
      if (id.includes('figma') || id.includes('live') || id.includes('parity')) legs.push('design');
      if (id.includes('token') || id.includes('code') || id.includes('pattern') || id.includes('composition'))
        legs.push('code');
      if (id.includes('story')) legs.push('storybook');
      if (id.includes('doc')) legs.push('docs');
    }
    const uniqLegs = [...new Set(legs.length ? legs : ['design', 'code'])];

    drifts.push(
      drift({
        area: surface.area || '—',
        name: surface.name,
        nodeId: surface.nodeId || null,
        ruleId: 'not-checked-limp',
        legs: uniqLegs,
        summary: `${surface.name}: Check! still has Not checked — ${labels}.${
          hasRecentCheck ? '' : ' No checkedAt on pack — run Check! / sync.'
        }`,
      })
    );
  }

  // Soft published-library signal: contracts without nodeId while sourced from figma
  // (already covered in components); here flag pack-level lane failures.
  const lanes = pack.lanes || {};
  for (const [lane, status] of Object.entries(lanes)) {
    const val = String(status || '').toLowerCase();
    if (
      val === 'pass' ||
      val === 'ok' ||
      val === 'agree' ||
      val === 'not-run' ||
      val === 'not-checked' ||
      val === 'skipped' ||
      val === 'disabled'
    ) {
      continue;
    }
    drifts.push(
      drift({
        area: 'System',
        name: lane,
        nodeId: null,
        ruleId: 'lane-fail',
        legs: ['code'],
        summary: `Check! lane “${lane}” is ${status} — post-publish / sync may be incomplete.`,
      })
    );
  }

  void profile;
}

function normName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function namesLooselyMatch(a, b) {
  const na = normName(a);
  const nb = normName(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

/**
 * Design-side library↔library sync across pack.dependencyEdges.
 * Match upstreams by fileKey / variable-key overlap / display name — never a fixed taxonomy.
 */
function auditLibrarySync(ctx) {
  const { profile, snapshot, drifts } = ctx;
  const edges = profile.dependencyEdges || [];
  if (!edges.length) return { edgeCount: 0 };

  const libraryInventories = { ...(snapshot?.libraryInventories || {}) };
  const subscriptionsByFile = { ...(snapshot?.librarySubscriptions || {}) };
  const usageByFile = { ...(snapshot?.libraryUsage || {}) };

  // Also accept active-file shaped fields from Bridge.
  const activeKey = snapshot?.activeFile?.fileKey || null;
  if (activeKey && snapshot?.librarySubscription && !subscriptionsByFile[activeKey]) {
    subscriptionsByFile[activeKey] = snapshot.librarySubscription;
  }
  if (activeKey && snapshot?.libraryUsageActive && !usageByFile[activeKey]) {
    usageByFile[activeKey] = snapshot.libraryUsageActive;
  }
  // Mirror current variablesInventory into per-file cache if missing.
  if (activeKey && snapshot?.variablesInventory && !libraryInventories[activeKey]) {
    libraryInventories[activeKey] = snapshot.variablesInventory;
  }

  const connectedKeys = new Set(
    (snapshot?.connectedFiles || [])
      .map((f) => f?.fileKey)
      .filter(Boolean)
  );
  if (activeKey) connectedKeys.add(activeKey);
  for (const k of Object.keys(libraryInventories)) connectedKeys.add(k);
  for (const k of Object.keys(subscriptionsByFile)) connectedKeys.add(k);

  const graphKeys = new Set();
  for (const e of edges) {
    if (e.upstreamFileKey) graphKeys.add(e.upstreamFileKey);
    if (e.consumerFileKey) graphKeys.add(e.consumerFileKey);
  }
  // Only limp about offline edges when the user is actually in a graph library session.
  const inGraphSession = [...connectedKeys].some((k) => graphKeys.has(k));

  for (const edge of edges) {
    const label = `${edge.upstreamName} → ${edge.consumerName}`;
    const pubInv = edge.upstreamFileKey ? libraryInventories[edge.upstreamFileKey] : null;
    const sub = edge.consumerFileKey ? subscriptionsByFile[edge.consumerFileKey] : null;
    const usage = edge.consumerFileKey ? usageByFile[edge.consumerFileKey] : null;

    const pubVars = pubInv?.variables || [];
    const pubByKey = new Map();
    const pubById = new Map();
    for (const v of pubVars) {
      if (v.key) pubByKey.set(v.key, v);
      if (v.id) pubById.set(v.id, v);
    }

    const subCollections = sub?.collections || [];
    const subVars = [];
    for (const c of subCollections) {
      for (const v of c.variables || []) {
        subVars.push({ ...v, libraryName: c.libraryName || null, collectionName: c.name || null });
      }
    }
    const subByKey = new Map(subVars.filter((v) => v.key).map((v) => [v.key, v]));

    const matchedSubscription =
      subCollections.some((c) => namesLooselyMatch(c.libraryName, edge.upstreamName)) ||
      (pubByKey.size > 0 &&
        subVars.some((v) => v.key && pubByKey.has(v.key))) ||
      (pubById.size > 0 &&
        (usage?.variableIds || []).some((id) => pubById.has(id)));

    if (!pubInv && !sub) {
      if (inGraphSession) {
        const bothConnected =
          !!(edge.upstreamFileKey && connectedKeys.has(edge.upstreamFileKey)) &&
          !!(edge.consumerFileKey && connectedKeys.has(edge.consumerFileKey));
        const inventoryApiLoaded =
          snapshot != null &&
          (Object.prototype.hasOwnProperty.call(snapshot, 'libraryInventories') ||
            typeof snapshot.monitorApiVersion === 'number');
        let summary;
        if (!inventoryApiLoaded) {
          summary = `${label}: Desktop Bridge is up, but this MCP process is not serving library inventories yet (monitorApiVersion missing). Fully quit and reopen Cursor so the patched /monitor loads, then wait a few seconds.`;
        } else if (bothConnected) {
          summary = `${label}: both libraries are Bridge-connected, but inventories have not arrived yet — wait a few seconds for the multi-file crawl (or focus each file once).`;
        } else {
          summary = `${label}: neither upstream nor consumer library inventory is available yet — open both with Desktop Bridge (or reload) to check sync.`;
        }
        drifts.push(
          drift({
            area: 'Libraries',
            name: label,
            nodeId: null,
            ruleId: 'dependency-file-offline',
            legs: ['libraries'],
            summary,
          })
        );
      }
      continue;
    }

    if (sub && !matchedSubscription) {
      drifts.push(
        drift({
          area: 'Libraries',
          name: label,
          nodeId: null,
          ruleId: 'missing-library-subscription',
          legs: ['libraries', 'design'],
          summary: `${label}: consumer does not appear to have “${edge.upstreamName}” enabled (no matching subscription / variable overlap).`,
        })
      );
    }

    const unpublished = Number(pubInv?.unpublishedCount || 0);
    if (pubInv && unpublished > 0) {
      drifts.push(
        drift({
          area: 'Libraries',
          name: label,
          nodeId: null,
          ruleId: 'publisher-unpublished',
          legs: ['libraries', 'design'],
          summary: `${edge.upstreamName} has ${unpublished} unpublished local change(s) while ${edge.consumerName} depends on it — consumers may be behind until publish + update.`,
        })
      );
    }

    // Consumer usage still pointing at vars missing from upstream inventory.
    // Match by library key (consumer bind ids embed the key) or by local id.
    // Skip consumer-local VariableID:n:m binds — those are not upstream tokens.
    const usedIds = usage?.variableIds || [];
    const usedKeys = Array.isArray(usage?.variableKeys) ? usage.variableKeys : [];
    if (pubInv && (usedIds.length || usedKeys.length) && (pubById.size || pubByKey.size)) {
      const missing = [];
      const seenMissing = new Set();
      const pushMissing = (token) => {
        const k = String(token || '');
        if (!k || seenMissing.has(k)) return;
        seenMissing.add(k);
        missing.push(k);
      };
      for (const key of usedKeys) {
        if (key && !pubByKey.has(key)) pushMissing(key);
      }
      for (const id of usedIds) {
        const libKey = libraryKeyFromUsageId(id);
        if (libKey) {
          if (!pubByKey.has(libKey)) pushMissing(id);
          continue;
        }
        if (isConsumerLocalVariableId(id)) continue;
        if (pubById.has(id) || (typeof id === 'string' && pubByKey.has(id))) continue;
        pushMissing(id);
      }
      const tied =
        matchedSubscription ||
        usedIds.some((id) => {
          const libKey = libraryKeyFromUsageId(id);
          return (libKey && pubByKey.has(libKey)) || pubById.has(id);
        }) ||
        usedKeys.some((k) => pubByKey.has(k)) ||
        missing.length < usedIds.length + usedKeys.length;
      if (tied && missing.length) {
        drifts.push(
          drift({
            area: 'Libraries',
            name: label,
            nodeId: null,
            ruleId: 'upstream-var-missing',
            legs: ['libraries', 'design'],
            summary: `${label}: ${missing.length} bound variable(s) in the consumer are absent from the upstream inventory (deleted or moved upstream).`,
          })
        );
      }
    }

    // Upstream vars not visible in consumer subscribed catalog
    if (pubInv && sub && pubByKey.size && matchedSubscription) {
      const unseen = [];
      for (const [key, v] of pubByKey) {
        if (!subByKey.has(key)) unseen.push(v.name || key);
      }
      if (unseen.length) {
        const examples = unseen.slice(0, 4).join(', ');
        drifts.push(
          drift({
            area: 'Libraries',
            name: label,
            nodeId: null,
            ruleId: 'upstream-var-unseen',
            legs: ['libraries', 'design'],
            summary: `${label}: ${unseen.length} upstream variable(s) not in the consumer’s subscribed catalog (update library / reload consumer if you just published). e.g. ${examples}`,
          })
        );
      }
    }
  }

  return { edgeCount: edges.length };
}

/**
 * @param {{
 *   pack?: object | null,
 *   snapshot?: object | null,
 *   inventory?: object | null,
 *   variablesInventory?: object | null,
 *   sdsRoot?: string, // legacy alias for dsRoot
 * }} opts
 */
function auditLive(opts = {}) {
  const pack = opts.pack || null;
  // The pack-derived profile carries file keys, libraries and areas — the audit
  // always needs those. A Check! profile (lanes / paths for Flutter and other
  // non-Storybook stacks) is overlaid on top; it must never replace the base,
  // or componentsFileKeys goes missing and the whole status call throws.
  const baseProfile = profileFromPack(pack);
  const checkProfile = opts.profile && typeof opts.profile === 'object' ? opts.profile : null;
  const profile = checkProfile
    ? {
        ...baseProfile,
        lanes: checkProfile.lanes || baseProfile.lanes,
        paths: checkProfile.paths || baseProfile.paths,
        _resolved: checkProfile._resolved || baseProfile._resolved,
      }
    : baseProfile;
  const dsRoot =
    opts.dsRoot ||
    opts.sdsRoot ||
    profile.dsRoot ||
    null;
  const drifts = [];

  if (!dsRoot) {
    return {
      ok: false,
      liveDrifts: [],
      detail: 'Design-system root not found. Set pack.source, DS_ROOT, or sync a status pack.',
      profile,
    };
  }

  // Re-bind dsRoot onto profile for helpers
  profile.dsRoot = dsRoot;

  const snapshot = opts.snapshot || null;
  const activeKey = snapshot?.activeFile?.fileKey || null;
  // Product / user-flow / other non-library files are never audited — only
  // contracted DS library fileKeys from the Check! profile.
  if (
    activeKey &&
    Array.isArray(profile.libraryFileKeys) &&
    profile.libraryFileKeys.length > 0 &&
    !isLibraryFile(profile, activeKey)
  ) {
    return {
      ok: true,
      dsRoot,
      liveDrifts: [],
      detail:
        'Bridge is not in a contracted design-system library — live audit skipped for this file.',
      inventorySource: 'none',
      variablesInventorySource: 'none',
      onComponentsFile: false,
      onFoundationsFile: false,
      tokenCount: 0,
      libraryEdgeCount: 0,
      skippedNonLibraryFile: true,
      profile: {
        componentsFileKeys: profile.componentsFileKeys,
        foundationsFileKeys: profile.foundationsFileKeys,
        areas: profile.areas,
        libraryCount: (profile.libraries || []).length,
        dependencyEdgeCount: (profile.dependencyEdges || []).length,
      },
    };
  }

  const inventory =
    opts.inventory ||
    pickComponentsInventory(snapshot, profile) ||
    null;
  const variablesInventory =
    opts.variablesInventory ||
    pickVariablesInventory(snapshot, profile) ||
    null;

  const dismissedUntracked = opts.dismissedUntracked || null;
  const gapPolicy = opts.gapPolicy || pack?.gapPolicy || null;

  const ctx = {
    pack,
    profile,
    dsRoot,
    snapshot,
    inventory,
    variablesInventory,
    dismissedUntracked,
    gapPolicy,
    drifts,
  };

  const components = auditComponents(ctx);
  const foundations = auditFoundations(ctx);
  auditOtherAreas(ctx);
  auditMachineReadableDocs(ctx);
  auditAgentAccess(ctx);
  auditPostPublishLimps(ctx);
  const libSync = auditLibrarySync(ctx);

  return {
    ok: true,
    dsRoot,
    liveDrifts: drifts,
    inventorySource: inventory?.source || (inventory ? 'snapshot' : 'none'),
    variablesInventorySource:
      variablesInventory?.source || (variablesInventory ? 'snapshot' : 'none'),
    onComponentsFile: components.onComponentsFile,
    onFoundationsFile: foundations.onFoundationsFile,
    tokenCount: foundations.tokenCount,
    libraryEdgeCount: libSync.edgeCount,
    profile: {
      componentsFileKeys: profile.componentsFileKeys,
      foundationsFileKeys: profile.foundationsFileKeys,
      areas: profile.areas,
      libraryCount: (profile.libraries || []).length,
      dependencyEdgeCount: (profile.dependencyEdges || []).length,
    },
  };
}

/** @deprecated use auditLive — kept for callers during migration */
function auditLiveComponents(opts = {}) {
  const result = auditLive(opts);
  return {
    ok: result.ok,
    sdsRoot: result.dsRoot,
    liveDrifts: (result.liveDrifts || []).filter(
      (d) => !d.area || /component/i.test(d.area) || d.ruleId?.includes('component') || d.ruleId?.includes('variant') || d.ruleId?.includes('unbound') || d.ruleId?.includes('storybook-title') || d.ruleId?.includes('docs-stories') || d.ruleId?.includes('code-component') || d.ruleId?.includes('missing-node') || d.ruleId?.includes('untracked-component')
    ),
    inventorySource: result.inventorySource,
    onComponentsFile: result.onComponentsFile,
    detail: result.detail,
  };
}

module.exports = {
  auditLive,
  auditLiveComponents,
  loadContracts,
  parseVariantAxes,
  profileFromPack,
  isUnpublishedFigmaName,
  dismissKey,
  isStableDismissKey,
  isDismissedUntracked,
  pickComponentsInventory,
  pickVariablesInventory,
};
