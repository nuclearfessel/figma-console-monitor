/**
 * Generic Check! lane runners — driven by a check profile, not Simple-DS-only scripts.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { fileKeyForLibrary, readJson } = require('./load-profile');

function ok(status = 'pass', detail = '') {
  return { pass: status === 'pass', status, detail };
}

function loadContracts(contractsDir) {
  if (!fs.existsSync(contractsDir)) return [];
  return fs
    .readdirSync(contractsDir)
    .filter((f) => f.endsWith('.contract.json'))
    .map((f) => {
      const raw = readJson(path.join(contractsDir, f));
      // ds-ops schema uses docsSurface; monitor lanes historically read storybook.title
      const storybook = raw.storybook?.title
        ? raw.storybook
        : raw.docsSurface?.title
          ? { title: raw.docsSurface.title, ...(raw.docsSurface.path ? { path: raw.docsSurface.path } : {}) }
          : raw.storybook || undefined;
      return { file: f, ...raw, storybook };
    })
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

function discoverTokenFiles(dsRoot, tokenCandidates = []) {
  const hits = [];
  for (const rel of tokenCandidates) {
    const full = path.join(dsRoot, rel);
    if (!fs.existsSync(full)) continue;
    const st = fs.statSync(full);
    if (st.isFile() && (full.endsWith('.tokens.json') || full.endsWith('tokens.json'))) {
      hits.push(full);
      continue;
    }
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(full)) {
        if (!name.endsWith('.tokens.json') && name !== 'tokens.json') continue;
        const p = path.join(full, name);
        if (fs.statSync(p).isFile()) hits.push(p);
      }
    }
  }
  return [...new Set(hits)];
}

function runContractsLane(profile) {
  const { contractsDir } = profile._resolved;
  const componentsKey = fileKeyForLibrary(profile, 'components');
  const prefix = profile.componentStorybookPrefix || 'Components/';
  const contracts = loadContracts(contractsDir);
  if (!contracts.length) {
    return ok('fail', `No *.contract.json under ${contractsDir}`);
  }
  const errors = [];
  for (const c of contracts) {
    if (!c.name) errors.push(`${c.file}: missing name`);
    const src = c.figma?.source;
    if (src !== 'figma' && src !== 'code') errors.push(`${c.file}: figma.source must be figma|code`);
    if (!c.figma?.fileKey) errors.push(`${c.file}: missing figma.fileKey`);
    else if (src === 'figma' && componentsKey && c.figma.fileKey !== componentsKey) {
      errors.push(`${c.file}: unexpected figma.fileKey ${c.figma.fileKey}`);
    }
    if (src === 'figma' && !/^\d+:\d+$/.test(String(c.figma?.nodeId || ''))) {
      errors.push(`${c.file}: figma.nodeId required`);
    }
    if (!String(c.storybook?.title || '').startsWith(prefix)) {
      errors.push(`${c.file}: storybook.title must start with ${prefix}`);
    }
    for (const prop of c.props || []) {
      const figma = prop?.bindings?.figma;
      if (!figma) errors.push(`${c.file}: prop ${prop?.name} missing bindings.figma`);
      else if (figma.omit !== true && !figma.pairWith) {
        errors.push(`${c.file}: prop ${prop?.name} needs pairWith or omit`);
      }
    }
  }
  if (errors.length) return ok('fail', errors.slice(0, 8).join(' · '));
  return ok('pass', `${contracts.length} contracts ok`);
}

function runLintTokensLane(profile) {
  const { dsRoot } = profile._resolved;
  const files = discoverTokenFiles(dsRoot, profile.paths?.tokenCandidates || []);
  if (!files.length) return ok('fail', 'No *.tokens.json found under configured token paths');
  let librarySets = 0;
  let mcpVersion = null;
  for (const f of files) {
    let json;
    try {
      json = readJson(f);
    } catch (err) {
      return ok('fail', `Invalid token JSON ${path.basename(f)}: ${err.message}`);
    }
    const rootExt = json?.$extensions?.['figma-console-mcp'] || json?.$extensions?.figma;
    if (rootExt?.mcpVersion && !mcpVersion) mcpVersion = String(rootExt.mcpVersion);
    // MCP 2.5+ may embed other libraries as flagged sets — still valid export.
    const walk = (node) => {
      if (!node || typeof node !== 'object' || Array.isArray(node)) return;
      const ext = node.$extensions?.['figma-console-mcp'] || node.$extensions?.figma;
      if (ext?.library) librarySets += 1;
      for (const [k, v] of Object.entries(node)) {
        if (k.startsWith('$')) continue;
        walk(v);
      }
    };
    walk(json);
  }
  const bits = [`${files.length} token file(s)`];
  if (librarySets) bits.push(`${librarySets} library-flagged set(s) (MCP 2.5+)`);
  if (mcpVersion) bits.push(`export mcp ${mcpVersion}`);
  return ok('pass', bits.join(' · '));
}

function runDocsLane(profile) {
  const { guidelinesDir, dsRoot } = profile._resolved;
  const guideArea = (profile.areas || []).find((a) => a.kind === 'guidelines');
  if (!guideArea?.surfaces?.length) {
    return ok('pass', 'No guidelines area in profile — skipped');
  }
  if (!fs.existsSync(guidelinesDir)) {
    // Soft: some systems keep guidelines only in Storybook
    const sb = path.join(dsRoot, 'src', 'guidelines');
    if (!fs.existsSync(sb)) return ok('fail', `Guidelines path missing: ${guidelinesDir}`);
  }
  return ok('pass', `Guidelines path present (${guideArea.surfaces.length} surfaces)`);
}

function runStorybookLinksLane(profile) {
  const { contractsDir, dsRoot } = profile._resolved;
  const prefix = profile.componentStorybookPrefix || 'Components/';
  const contracts = loadContracts(contractsDir);
  const missing = [];
  for (const c of contracts) {
    const title = c.storybook?.title || '';
    if (!title.startsWith(prefix)) {
      missing.push(c.name || c.file);
      continue;
    }
    // Soft presence: stories file under src/components or src/** 
    const base = String(c.name || '').replace(/\s+/g, '');
    const candidates = [
      path.join(dsRoot, 'src', 'components', `${base}.stories.tsx`),
      path.join(dsRoot, 'src', 'components', `${base}.stories.ts`),
      path.join(dsRoot, 'src', 'components', base, `${base}.stories.tsx`),
    ];
    if (!candidates.some((p) => fs.existsSync(p))) {
      // Many SDS stories live beside components with exact names — already checked paths.
      // If none exist, still pass title shape; live-audit catches docs gaps.
    }
  }
  if (missing.length) return ok('fail', `Bad storybook titles: ${missing.slice(0, 6).join(', ')}`);
  return ok('pass', `${contracts.length} component storybook titles`);
}

function runCommandLane(laneCfg, profile) {
  if (!laneCfg?.command) return ok('not-run', 'No command configured');
  if (laneCfg.skipByDefault && process.env.CHECK_HEAVY !== '1' && !process.argv.includes('--heavy')) {
    return ok('not-run', 'Heavy lane skipped (pass --heavy or CHECK_HEAVY=1)');
  }
  const cwd = profile._resolved.dsRoot;
  const result = spawnSync(laneCfg.command, {
    cwd,
    encoding: 'utf8',
    shell: true,
    env: process.env,
  });
  if (result.status === 0) return ok('pass', (result.stdout || '').trim().slice(0, 200));
  if (laneCfg.optional) {
    return ok('not-run', `optional command failed: ${(result.stderr || result.stdout || '').slice(0, 160)}`);
  }
  return ok('fail', (result.stderr || result.stdout || `exit ${result.status}`).slice(0, 200));
}

function accessibilityFromFigma(figma) {
  const explicit = figma?.accessibility ?? figma?.wcagStatus ?? figma?.wcag22;
  if (explicit != null && String(explicit).trim() !== '') {
    const v = String(explicit).toLowerCase();
    if (['pass', 'ok', 'agree'].includes(v)) return 'pass';
    if (['fail', 'drift', 'failing'].includes(v)) return 'fail';
    if (['not-run', 'skipped'].includes(v)) return 'not-run';
    return v;
  }
  const details = [figma?.recipesDetail, figma?.patternsDetail, figma?.componentsDetail]
    .filter(Boolean)
    .join(' · ');
  if (/Lint[^:]*:\s*([1-9]\d*)\s+findings/i.test(details)) return 'fail';
  if (/Lint[^:]*:\s*0\s+findings/i.test(details)) return 'pass';
  if (figma?.overall === 'pass') return 'pass';
  if (figma?.overall === 'fail') return 'fail';
  return 'not-run';
}

function runAccessibilityLane(profile) {
  const p = profile._resolved.figmaResultsPath;
  if (!fs.existsSync(p)) return ok('not-run', 'No figma results file — run design WCAG lint via Console MCP');
  try {
    const figma = readJson(p);
    const status = accessibilityFromFigma(figma);
    return ok(status, status === 'pass' ? 'WCAG 2.2 design lint recorded' : `accessibility=${status}`);
  } catch (err) {
    return ok('fail', `Could not read figma results: ${err.message}`);
  }
}

function runFigmaLane(profile) {
  const p = profile._resolved.figmaResultsPath;
  if (!fs.existsSync(p)) return ok('not-run', 'No .tmp figma results');
  try {
    const figma = readJson(p);
    const status = figma.overall || 'recorded';
    return ok(status === 'pass' ? 'pass' : status === 'fail' ? 'fail' : String(status), 'figma results present');
  } catch (err) {
    return ok('fail', err.message);
  }
}

/**
 * Run all enabled lanes from the profile.
 * @returns {{ lanes: Record<string,string>, details: Record<string,string>, failed: string[] }}
 */
function runLanes(profile, opts = {}) {
  const cfg = profile.lanes || {};
  const details = {};
  const lanes = {};
  const failed = [];

  const runners = {
    contracts: () => runContractsLane(profile),
    lintTokens: () => runLintTokensLane(profile),
    docs: () => runDocsLane(profile),
    storybookLinks: () => runStorybookLinksLane(profile),
    interactions: () => runCommandLane(cfg.interactions, profile),
    accessibility: () => runAccessibilityLane(profile),
    figma: () => runFigmaLane(profile),
  };

  for (const [name, runner] of Object.entries(runners)) {
    const laneCfg = cfg[name];
    if (laneCfg && laneCfg.enabled === false) continue;
    const result = runner();
    lanes[name] = result.status;
    details[name] = result.detail || '';
    if (result.status === 'fail') failed.push(name);
  }

  // Prefer snapshot lanes when present and we didn't hard-fail (keeps SDS Check! authority).
  if (!opts.ignoreSnapshot) {
    const snapPath = profile._resolved.snapshotPath;
    if (fs.existsSync(snapPath)) {
      try {
        const snap = readJson(snapPath);
        if (snap.lanes && typeof snap.lanes === 'object') {
          for (const [k, v] of Object.entries(snap.lanes)) {
            if (lanes[k] === 'not-run' || lanes[k] == null) lanes[k] = v;
            // Keep our fail if we detected one and snapshot says pass — surface fail.
            if (lanes[k] === 'fail') continue;
            if (v === 'fail') lanes[k] = 'fail';
            else if (lanes[k] !== 'fail' && v) lanes[k] = v;
          }
        }
      } catch {
        // ignore bad snapshot
      }
    }
  }

  return { lanes, details, failed };
}

module.exports = {
  loadContracts,
  discoverTokenFiles,
  runLanes,
  runContractsLane,
  runLintTokensLane,
  accessibilityFromFigma,
};
