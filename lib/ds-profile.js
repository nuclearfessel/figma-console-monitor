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
    health: pack.health && typeof pack.health === 'object' ? pack.health : null,
    liveAudit: pack.liveAudit && typeof pack.liveAudit === 'object' ? pack.liveAudit : null,
    gapPolicy: pack.gapPolicy && typeof pack.gapPolicy === 'object' ? pack.gapPolicy : null,
    componentStorybookPrefix: pack.componentStorybookPrefix || null,
    checkProfile: pack.checkProfile || null,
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
 *
 * MCP 2.5+ may embed other libraries' collections as their own sets, flagged
 * `$extensions["figma-console-mcp"].library`. Those variableIds are not local
 * to the open Foundations file — live audit must not treat them as missing.
 */
function extractTokenVariables(tokenJson) {
  const out = [];
  const collections = new Map();
  const rootExt =
    tokenJson?.$extensions?.['figma-console-mcp'] ||
    tokenJson?.$extensions?.figma ||
    null;
  const mcpVersion = rootExt?.mcpVersion || tokenJson?.$extensions?.mcpVersion || null;

  function walk(node, pathParts, inLibrary) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const ext =
      node.$extensions?.['figma-console-mcp'] ||
      node.$extensions?.figma ||
      null;
    const library = !!(inLibrary || ext?.library);
    if (ext?.variableId) {
      // Opaque cross-library refs from older exports — not local file vars.
      const id = String(ext.variableId);
      const opaqueLibrary = id.startsWith('__library:') || /\{__library:/.test(id);
      out.push({
        variableId: id,
        type: node.$type || null,
        description: node.$description || null,
        path: pathParts.join('.'),
        collectionId: ext.collectionId || ext.figmaCollectionId || null,
        library: library || opaqueLibrary,
      });
    }
    if (ext?.figmaCollectionId || ext?.collectionId) {
      const id = ext.figmaCollectionId || ext.collectionId;
      const prev = collections.get(id);
      collections.set(id, {
        name: ext.originalName || prev?.name || null,
        library: !!(prev?.library || library || ext?.library),
      });
    }
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith('$')) continue;
      walk(v, [...pathParts, k], library);
    }
  }

  walk(tokenJson, [], false);
  return {
    variables: out,
    collections: [...collections.entries()].map(([id, meta]) => ({
      id,
      name: meta?.name || null,
      library: !!meta?.library,
    })),
    mcpVersion,
  };
}

function loadTokenIndex(dsRoot) {
  const files = discoverTokenFiles(dsRoot);
  const byId = new Map();
  const collections = new Map();
  let mcpVersion = null;
  for (const file of files) {
    let json;
    try {
      json = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const extracted = extractTokenVariables(json);
    if (extracted.mcpVersion && !mcpVersion) mcpVersion = extracted.mcpVersion;
    for (const v of extracted.variables) {
      if (!byId.has(v.variableId)) byId.set(v.variableId, { ...v, file });
    }
    for (const c of extracted.collections) {
      if (!collections.has(c.id)) collections.set(c.id, { ...c, file });
    }
  }
  const localCount = [...byId.values()].filter((v) => !v.library).length;
  return {
    files,
    byId,
    collections,
    count: byId.size,
    localCount,
    mcpVersion,
  };
}

function loadContracts(dsRoot) {
  if (!dsRoot) return [];
  const dirs = [
    path.join(dsRoot, 'ops', 'contracts'),
    path.join(dsRoot, 'src', 'contracts'),
  ];
  const contracts = [];
  const seen = new Set();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.contract.json')) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        const key = raw?.name || f;
        if (seen.has(key)) continue;
        seen.add(key);
        // Normalize docsSurface → storybook for live-audit title checks
        if (!raw.storybook?.title && raw.docsSurface?.title) {
          raw.storybook = { title: raw.docsSurface.title };
        }
        contracts.push(raw);
      } catch {
        // skip bad file
      }
    }
  }
  return contracts.sort((a, b) => String(a.name).localeCompare(String(b.name)));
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
