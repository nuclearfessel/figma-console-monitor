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
 * Normalize pack.libraries graph. Names are display-only; identity is id + fileKey.
 * If missing, derive a minimal publisher→consumer edge from legacy file keys.
 */
function librariesFromPack(pack) {
  if (!pack) return [];
  if (Array.isArray(pack.libraries) && pack.libraries.length) {
    return pack.libraries.map((lib) => ({
      id: String(lib.id || lib.fileKey || lib.name || ''),
      name: lib.name || lib.id || lib.fileKey || 'Library',
      fileKey: lib.fileKey || null,
      role: lib.role || (Array.isArray(lib.dependsOn) && lib.dependsOn.length ? 'consumer' : 'publisher'),
      dependsOn: Array.isArray(lib.dependsOn) ? lib.dependsOn.map(String) : [],
    })).filter((l) => l.id);
  }

  // Fixture / legacy packs: one optional publisher + one consumer.
  const libs = [];
  if (pack.foundationsFileKey) {
    libs.push({
      id: 'foundations',
      name: 'Foundations',
      fileKey: pack.foundationsFileKey,
      role: 'publisher',
      dependsOn: [],
    });
  }
  if (pack.componentsFileKey) {
    libs.push({
      id: 'components',
      name: 'Components',
      fileKey: pack.componentsFileKey,
      role: 'consumer',
      dependsOn: pack.foundationsFileKey ? ['foundations'] : [],
    });
  }
  return libs;
}

function dependencyEdges(libraries) {
  const byId = new Map((libraries || []).map((l) => [l.id, l]));
  const edges = [];
  for (const consumer of libraries || []) {
    for (const depId of consumer.dependsOn || []) {
      const upstream = byId.get(depId);
      if (!upstream) continue;
      edges.push({
        consumerId: consumer.id,
        consumerName: consumer.name,
        consumerFileKey: consumer.fileKey,
        upstreamId: upstream.id,
        upstreamName: upstream.name,
        upstreamFileKey: upstream.fileKey,
      });
    }
  }
  return edges;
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
      libraries: [],
      dependencyEdges: [],
      areas: [],
      surfaces: [],
    };
  }

  const surfaces = Array.isArray(pack.surfaces) ? pack.surfaces : [];
  const areas = unique(surfaces.map((s) => s.area));
  const libraries = librariesFromPack(pack);
  const edges = dependencyEdges(libraries);

  const componentsFileKeys = unique([
    pack.componentsFileKey,
    ...libraries.filter((l) => l.role === 'consumer').map((l) => l.fileKey),
    ...surfaces
      .filter((s) => /component/i.test(String(s.area || '')))
      .map((s) => s.fileKey),
  ]);

  const foundationsFileKeys = unique([
    pack.foundationsFileKey,
    ...libraries.filter((l) => l.role === 'publisher').map((l) => l.fileKey),
    ...surfaces
      .filter((s) => /foundation|token|variable/i.test(String(s.area || '')))
      .map((s) => s.fileKey),
  ]);

  const libraryFileKeys = unique([
    ...componentsFileKeys,
    ...foundationsFileKeys,
    ...libraries.map((l) => l.fileKey),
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
    libraries,
    dependencyEdges: edges,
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
  librariesFromPack,
  dependencyEdges,
  isComponentsFile,
  isFoundationsFile,
  isLibraryFile,
  discoverTokenFiles,
  extractTokenVariables,
  loadTokenIndex,
  loadContracts,
};
