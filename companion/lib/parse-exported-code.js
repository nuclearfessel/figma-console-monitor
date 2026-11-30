/**
 * Reverse-parse exported companion code (jsx | vue | html | web-component)
 * into catalog-bound component nodes. Not a full compiler — only the shapes
 * export-code.js emits today.
 */

function kebab(name) {
  return String(name || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/\s+/g, '-')
    .toLowerCase();
}

function catalogNames(catalog) {
  return Object.keys(catalog?.components || {}).filter(
    (n) => !catalog.components[n]['x-contract']?.layoutPrimitive
  );
}

function parseAttrValue(raw) {
  if (raw == null) return true;
  const s = String(raw).trim();
  if (s === '') return '';
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  // Strip wrapping quotes from :prop="..." / {false} leftovers
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

/**
 * Parse a JSX/HTML-like attribute string into a props object.
 * Supports: label="x", disabled, size={false}, count={3}, :size="false"
 */
function parseAttrs(attrStr, style) {
  const props = {};
  if (!attrStr) return props;
  const re =
    style === 'vue'
      ? /(?:(:?)([A-Za-z_][\w.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|([^\s"'=<>`]+)))?)/g
      : /(?:([A-Za-z_][\w.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\}|([^\s"'=<>`]+)))?)/g;

  let m;
  while ((m = re.exec(attrStr))) {
    if (style === 'vue') {
      const isBind = Boolean(m[1]);
      const name = m[2];
      if (!name || name === '/' || name === 'class' || name === 'className') continue;
      const raw = m[3] ?? m[4] ?? m[5] ?? m[6];
      if (raw == null) {
        props[name] = true;
      } else if (isBind || m[5] != null) {
        props[name] = parseAttrValue(raw);
      } else {
        props[name] = raw;
      }
    } else {
      const name = m[1] === 'className' ? 'className' : m[1];
      if (!name || name === '/' || name === 'class' || name === 'className') continue;
      const raw = m[2] ?? m[3] ?? m[4] ?? m[5];
      if (raw == null) {
        props[name] = true;
      } else if (m[4] != null) {
        props[name] = parseAttrValue(raw);
      } else {
        props[name] = typeof raw === 'string' ? raw : parseAttrValue(raw);
      }
    }
  }
  return props;
}

function filterPropsToSchema(catalog, component, props, path, errors, warnings) {
  const schema = catalog.components?.[component];
  if (!schema) {
    errors.push(`${path}: unknown component "${component}" (not in catalog)`);
    return null;
  }
  const allowed = new Set(Object.keys(schema.properties || {}));
  const cleaned = { component };
  for (const [key, val] of Object.entries(props)) {
    if (key === 'component' || key === 'id' || key === 'children') continue;
    if (!allowed.has(key)) {
      // Drop — export may include extras; don't block preview updates.
      warnings.push(`${path}: dropped illegal prop "${key}" on ${component}`);
      continue;
    }
    const propSchema = schema.properties[key];
    let next = val;
    if (propSchema?.type === 'boolean') {
      if (typeof val !== 'boolean') {
        if (val === 'true' || val === true) next = true;
        else if (val === 'false' || val === false) next = false;
        else {
          warnings.push(`${path}: dropped prop "${key}" (must be boolean)`);
          continue;
        }
      }
    }
    if (propSchema?.enum && next != null && next !== '' && !propSchema.enum.includes(next)) {
      errors.push(
        `${path}: prop "${key}" value ${JSON.stringify(next)} not in [${propSchema.enum.join(', ')}]`
      );
      continue;
    }
    cleaned[key] = next;
  }
  return cleaned;
}

function parseJsxOrVue(code, catalog, style) {
  const errors = [];
  const warnings = [];
  const names = catalogNames(catalog);
  if (!names.length) {
    return { ok: false, nodes: [], errors: ['Catalog has no components'], warnings };
  }
  // Longest names first so ButtonGroup beats Button
  const sorted = [...names].sort((a, b) => b.length - a.length);
  const nameAlt = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const tagRe = new RegExp(`<(${nameAlt})(\\s[^>]*)?\\s*(?:/>|>)`, 'g');
  const nodes = [];
  let m;
  let i = 0;
  while ((m = tagRe.exec(code))) {
    const component = m[1];
    const attrs = parseAttrs(m[2] || '', style);
    const path = `node[${i}]`;
    const cleaned = filterPropsToSchema(catalog, component, attrs, path, errors, warnings);
    if (cleaned) nodes.push(cleaned);
    i += 1;
  }

  // Flag inventing PascalCase tags that are not in the catalog
  const inventRe = /<\/?([A-Z][A-Za-z0-9]*)\b/g;
  const seenInvent = new Set();
  while ((m = inventRe.exec(code))) {
    const tag = m[1];
    if (names.includes(tag) || seenInvent.has(tag)) continue;
    // Ignore common wrappers that export never uses as DS components
    if (tag === 'GeneratedExperience') continue;
    seenInvent.add(tag);
    errors.push(`unknown component "${tag}" (not in catalog)`);
  }

  if (!nodes.length && !errors.length) {
    errors.push('No catalog components found in code');
  }
  return { ok: errors.length === 0 && nodes.length > 0, nodes, errors, warnings };
}

function parseWebComponent(code, catalog, classPrefix) {
  const errors = [];
  const warnings = [];
  const names = catalogNames(catalog);
  const prefix = classPrefix || '';
  const nodes = [];
  const byTag = new Map();
  for (const name of names) {
    const tag = `${prefix}${kebab(name)}`.replace(/^-+/, '');
    byTag.set(tag.toLowerCase(), name);
  }
  const tagAlt = [...byTag.keys()].map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  if (!tagAlt) {
    return { ok: false, nodes: [], errors: ['Catalog has no components'], warnings };
  }
  const tagRe = new RegExp(`<(${tagAlt})(\\s[^>]*)?\\s*(?:/>|>)`, 'gi');
  let m;
  let i = 0;
  while ((m = tagRe.exec(code))) {
    const component = byTag.get(m[1].toLowerCase());
    const attrs = parseAttrs(m[2] || '', 'html');
    const path = `node[${i}]`;
    const cleaned = filterPropsToSchema(catalog, component, attrs, path, errors, warnings);
    if (cleaned) nodes.push(cleaned);
    i += 1;
  }
  if (!nodes.length && !errors.length) {
    errors.push('No catalog components found in code');
  }
  return { ok: errors.length === 0 && nodes.length > 0, nodes, errors, warnings };
}

function parseHtmlClassDivs(code, catalog, classPrefix) {
  const errors = [];
  const warnings = [];
  const names = catalogNames(catalog);
  const prefix = classPrefix || '';
  const byClass = new Map();
  for (const name of names) {
    const cls = `${prefix}${kebab(name)}`.replace(/\s+/g, '');
    byClass.set(cls, name);
  }
  const nodes = [];
  const divRe = /<div\b([^>]*)>([\s\S]*?)<\/div>/gi;
  let m;
  let i = 0;
  while ((m = divRe.exec(code))) {
    const attrStr = m[1] || '';
    const classMatch = attrStr.match(/\bclass(?:Name)?\s*=\s*"([^"]*)"/i);
    if (!classMatch) continue;
    const classes = classMatch[1].split(/\s+/).filter(Boolean);
    const hit = classes.find((c) => byClass.has(c));
    if (!hit) continue;
    const component = byClass.get(hit);
    const attrs = parseAttrs(attrStr, 'html');
    delete attrs.class;
    delete attrs.className;
    // Text content becomes label when present
    const text = String(m[2] || '')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim();
    if (text && attrs.label == null && attrs.text == null) {
      const schema = catalog.components[component];
      if (schema?.properties?.label) attrs.label = text;
      else if (schema?.properties?.text) attrs.text = text;
    }
    const path = `node[${i}]`;
    const cleaned = filterPropsToSchema(catalog, component, attrs, path, errors, warnings);
    if (cleaned) nodes.push(cleaned);
    i += 1;
  }
  if (!nodes.length && !errors.length) {
    errors.push('No catalog components found in code');
  }
  return { ok: errors.length === 0 && nodes.length > 0, nodes, errors, warnings };
}

/**
 * @param {{ code: string, format?: string, catalog: object, classPrefix?: string }} opts
 */
function parseExportedCode(opts = {}) {
  const code = String(opts.code || '');
  const catalog = opts.catalog;
  const format = String(opts.format || 'jsx').toLowerCase();
  const classPrefix = opts.classPrefix || '';

  if (!catalog?.catalogId) {
    return { ok: false, nodes: [], errors: ['catalog missing catalogId'], warnings: [] };
  }
  if (!code.trim()) {
    return { ok: false, nodes: [], errors: ['Code is empty'], warnings: [] };
  }

  if (format === 'vue') return parseJsxOrVue(code, catalog, 'vue');
  if (format === 'web-component' || format === 'webcomponent') {
    return parseWebComponent(code, catalog, classPrefix);
  }
  if (format === 'html') return parseHtmlClassDivs(code, catalog, classPrefix);
  return parseJsxOrVue(code, catalog, 'jsx');
}

module.exports = { parseExportedCode, parseAttrs, catalogNames };
