/**
 * Active design-system profile from a System Status pack.
 * Packs are fixtures/config — nothing here hardcodes Simple DS as the product default.
 */
const fs = require('fs');
const path = require('path');

function unique(arr) {
  return [...new Set(arr.filter(Boolean))];
}

/**
 * @param {object | null} pack
 */
function profileFromPack(pack) {
  if (!pack) {
    return {
      ok: false,
      dsRoot: null,
      libraryFileKeys: [],
      componentsFileKeys: [],
      foundationsFileKeys: [],
      areas: [],
      surfaces: [],
    };
  }

  const surfaces = Array.isArray(pack.surfaces) ? pack.surfaces : [];
  const areas = unique(surfaces.map((s) => s.area));

  const componentsFileKeys = unique([
    pack.componentsFileKey,
    ...surfaces
      .filter((s) => /component/i.test(String(s.area || '')))
      .map((s) => s.fileKey),
  ]);

  const foundationsFileKeys = unique([
    pack.foundationsFileKey,
    ...surfaces
      .filter((s) => /foundation|token|variable/i.test(String(s.area || '')))
      .map((s) => s.fileKey),
  ]);

  const libraryFileKeys = unique([
    ...componentsFileKeys,
    ...foundationsFileKeys,
    ...surfaces.map((s) => s.fileKey),
  ]);

  const dsRoot =
    (pack.source && fs.existsSync(pack.source) && pack.source) ||
    (process.env.DS_ROOT && fs.existsSync(process.env.DS_ROOT) && process.env.DS_ROOT) ||
    (process.env.SIMPLE_DS_ROOT &&
      fs.existsSync(process.env.SIMPLE_DS_ROOT) &&
      process.env.SIMPLE_DS_ROOT) ||
    null;

  return {
    ok: true,
    dsRoot,
    libraryFileKeys,
    componentsFileKeys,
    foundationsFileKeys,
    areas,
    surfaces,
    purpose: pack.purpose || null,
    checkedAt: pack.checkedAt || null,
  };
}

function isComponentsFile(profile, fileKey) {
  if (!fileKey || !profile) return false;
  return profile.componentsFileKeys.includes(fileKey);
}

function isFoundationsFile(profile, fileKey) {
  if (!fileKey || !profile) return false;
  return profile.foundationsFileKeys.includes(fileKey);
}

function isLibraryFile(profile, fileKey) {
  if (!fileKey || !profile) return false;
  return profile.libraryFileKeys.includes(fileKey);
}

/** Discover DTCG / tokens.json files under a DS root (generic paths). */
function discoverTokenFiles(dsRoot) {
  if (!dsRoot || !fs.existsSync(dsRoot)) return [];
  const hits = [];
  const candidates = [
    path.join(dsRoot, 'src', 'styles', 'tokens', 'tokens.tokens.json'),
    path.join(dsRoot, 'src', 'styles', 'generated', 'tokens.tokens.json'),
    path.join(dsRoot, 'tokens', 'tokens.tokens.json'),
    path.join(dsRoot, 'packages', 'tokens', 'tokens.tokens.json'),
    path.join(dsRoot, 'packages', 'tokens', 'src', 'tokens.tokens.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) hits.push(p);
  }

  // Light walk: one level under src/styles and tokens/
  for (const dir of [
    path.join(dsRoot, 'src', 'styles'),
    path.join(dsRoot, 'tokens'),
    path.join(dsRoot, 'src', 'tokens'),
  ]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.tokens.json') && name !== 'tokens.json') continue;
      const full = path.join(dir, name);
      if (fs.statSync(full).isFile() && !hits.includes(full)) hits.push(full);
    }
  }
  return hits;
}

/**
 * Flatten Figma-linked variable ids from DTCG token JSON
 * (figma-console-mcp or figma extensions).
 */
function extractTokenVariables(tokenJson) {
  const out = [];
  const collections = new Map();

  function walk(node, pathParts) {
    if (!node || typeof node !== 'object') return;
    const ext =
      node.$extensions?.['figma-console-mcp'] ||
      node.$extensions?.figma ||
      null;
    if (ext?.variableId) {
      out.push({
        variableId: ext.variableId,
        type: node.$type || null,
        description: node.$description || null,
        path: pathParts.join('.'),
        collectionId: ext.collectionId || ext.figmaCollectionId || null,
      });
    }
    if (ext?.figmaCollectionId || ext?.collectionId) {
      const id = ext.figmaCollectionId || ext.collectionId;
      collections.set(id, ext.originalName || collections.get(id) || null);
    }
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith('$')) continue;
      walk(v, [...pathParts, k]);
    }
  }

  walk(tokenJson, []);
  return {
    variables: out,
    collections: [...collections.entries()].map(([id, name]) => ({ id, name })),
  };
}

function loadTokenIndex(dsRoot) {
  const files = discoverTokenFiles(dsRoot);
  const byId = new Map();
  const collections = new Map();
  for (const file of files) {
    let json;
    try {
      json = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const extracted = extractTokenVariables(json);
    for (const v of extracted.variables) {
      if (!byId.has(v.variableId)) byId.set(v.variableId, { ...v, file });
    }
    for (const c of extracted.collections) {
      if (!collections.has(c.id)) collections.set(c.id, { ...c, file });
    }
  }
  return {
    files,
    byId,
    collections,
    count: byId.size,
  };
}

function loadContracts(dsRoot) {
  if (!dsRoot) return [];
  const dir = path.join(dsRoot, 'src', 'contracts');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.contract.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

module.exports = {
  profileFromPack,
  isComponentsFile,
  isFoundationsFile,
  isLibraryFile,
  discoverTokenFiles,
  extractTokenVariables,
  loadTokenIndex,
  loadContracts,
};
