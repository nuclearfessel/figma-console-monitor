/**
 * Collect foundation + component CSS from any dsRoot using profile globs.
 */
const fs = require('fs');
const path = require('path');

function readIfExists(filePath) {
  try {
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return fs.readFileSync(filePath, 'utf8');
    }
  } catch {
    /* ignore */
  }
  return '';
}

function matchGlob(dsRoot, globPattern, out, seen) {
  // Minimal glob: support **, *, and exact relative paths.
  const normalized = globPattern.replace(/\\/g, '/');
  if (!normalized.includes('*')) {
    const full = path.join(dsRoot, normalized);
    const body = readIfExists(full);
    if (body) {
      const rel = normalized;
      if (!seen.has(rel)) {
        seen.add(rel);
        out.push({ rel, body });
      }
    }
    return;
  }

  const parts = normalized.split('/');
  function walk(dir, partIndex) {
    if (partIndex >= parts.length) return;
    const part = parts[partIndex];
    if (!fs.existsSync(dir)) return;

    if (part === '**') {
      // match zero or more directories, then remaining pattern
      walk(dir, partIndex + 1);
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(path.join(dir, entry.name), partIndex);
      }
      return;
    }

    if (part.includes('*')) {
      const re = new RegExp('^' + part.replace(/\./g, '\\.').replace(/\*/g, '.*') + '$');
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!re.test(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (partIndex === parts.length - 1) {
          if (entry.isFile() && entry.name.endsWith('.css')) {
            const rel = path.relative(dsRoot, full).replace(/\\/g, '/');
            const body = readIfExists(full);
            if (body && !seen.has(rel)) {
              seen.add(rel);
              out.push({ rel, body });
            }
          }
        } else if (entry.isDirectory()) {
          walk(full, partIndex + 1);
        }
      }
      return;
    }

    const next = path.join(dir, part);
    if (partIndex === parts.length - 1) {
      const body = readIfExists(next);
      if (body) {
        const rel = path.relative(dsRoot, next).replace(/\\/g, '/');
        if (!seen.has(rel)) {
          seen.add(rel);
          out.push({ rel, body });
        }
      }
      return;
    }
    walk(next, partIndex + 1);
  }

  walk(dsRoot, 0);
}

function hoistThemeSelectors(css, hoistThemes = []) {
  let out = css;
  for (const theme of hoistThemes) {
    const re = new RegExp(
      '\\[data-theme=["\']' + theme.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\']\\]',
      'g'
    );
    out = out.replace(re, ':root, html');
  }
  return out;
}

function collectCssFromConfig(dsRoot, previewConfig) {
  if (!dsRoot || !fs.existsSync(dsRoot)) return { css: '', files: [] };
  const files = [];
  const seen = new Set();
  const cssCfg = previewConfig?.css || {};
  for (const glob of [
    ...(cssCfg.tokenGlobs || []),
    ...(cssCfg.foundationGlobs || []),
    ...(cssCfg.componentGlobs || []),
  ]) {
    matchGlob(dsRoot, glob, files, seen);
  }

  let css = files
    .map((f) => `/* ${f.rel} */\n${f.body}`)
    .join('\n\n')
    .replace(/@import\s+['"][^'"]+['"]\s*;?/g, '/* import inlined separately */');

  css = hoistThemeSelectors(css, cssCfg.hoistThemes || ['mode-1', 'desktop']);

  return { css, files: files.map((f) => f.rel) };
}

module.exports = { collectCssFromConfig, matchGlob, hoistThemeSelectors };
