/**
 * Deterministic code export from a validated A2UI recipe.
 * Format is profile-driven (jsx | vue | web-component | html) — not tied to React.
 */

function collectSubjectNodes(messages) {
  const byId = new Map();
  for (const msg of messages || []) {
    for (const node of msg.updateComponents?.components || []) {
      if (node?.id) byId.set(node.id, node);
    }
  }
  const root = byId.get('root');
  const subjects = [];
  if (root?.children?.length) {
    for (const id of root.children) {
      const n = byId.get(id);
      if (!n) continue;
      if (n.component === 'Text' && (n.id === 'title' || n.id === 'heading')) continue;
      if (n.component === 'Column') {
        for (const cid of n.children || []) {
          const c = byId.get(cid);
          if (c && c.component !== 'Text') subjects.push(c);
        }
      } else if (n.component !== 'Text') {
        subjects.push(n);
      }
    }
  } else {
    const subject = byId.get('subject');
    if (subject) subjects.push(subject);
  }
  return subjects.filter((n) => n.component && n.component !== 'Column' && n.component !== 'Text');
}

function propsEntries(node) {
  const skip = new Set(['id', 'component', 'children']);
  return Object.entries(node || {}).filter(([k, v]) => !skip.has(k) && v !== '' && v != null);
}

function propsToJsx(node) {
  const parts = [];
  for (const [k, v] of propsEntries(node)) {
    if (typeof v === 'boolean') {
      if (v) parts.push(k);
      else parts.push(`${k}={false}`);
      continue;
    }
    if (typeof v === 'number') {
      parts.push(`${k}={${v}}`);
      continue;
    }
    const s = String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    parts.push(`${k}="${s}"`);
  }
  return parts.length ? ' ' + parts.join(' ') : '';
}

function propsToVue(node) {
  const parts = [];
  for (const [k, v] of propsEntries(node)) {
    if (typeof v === 'boolean') {
      if (v) parts.push(k);
      else parts.push(`:${k}="false"`);
      continue;
    }
    if (typeof v === 'number') {
      parts.push(`:${k}="${v}"`);
      continue;
    }
    const s = String(v).replace(/"/g, '&quot;');
    parts.push(`${k}="${s}"`);
  }
  return parts.length ? ' ' + parts.join(' ') : '';
}

function propsToHtmlAttrs(node) {
  const parts = [];
  for (const [k, v] of propsEntries(node)) {
    const attr = k === 'className' ? 'class' : k;
    if (typeof v === 'boolean') {
      if (v) parts.push(attr);
      continue;
    }
    const s = String(v).replace(/"/g, '&quot;');
    parts.push(`${attr}="${s}"`);
  }
  return parts.length ? ' ' + parts.join(' ') : '';
}

function kebab(name) {
  return String(name || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/\s+/g, '-')
    .toLowerCase();
}

function emptyExport(system, format) {
  const filename =
    format === 'vue'
      ? 'GeneratedExperience.vue'
      : format === 'web-component'
        ? 'generated-experience.js'
        : format === 'html'
          ? 'generated-experience.html'
          : 'GeneratedExperience.jsx';
  return {
    language: format,
    filename,
    code:
      `// No contracted components in this preview yet.\n` +
      `// Describe an experience that uses ${system} components.\n`,
    components: [],
  };
}

function exportJsx(nodes, system, importFrom) {
  const names = [...new Set(nodes.map((n) => n.component))];
  const importLine = `import { ${names.join(', ')} } from '${importFrom}';`;
  const body =
    nodes.length === 1
      ? `    <${nodes[0].component}${propsToJsx(nodes[0])} />`
      : `    <div className="stack">\n${nodes
          .map((n) => `      <${n.component}${propsToJsx(n)} />`)
          .join('\n')}\n    </div>`;
  return {
    language: 'jsx',
    filename: 'GeneratedExperience.jsx',
    components: names,
    code: `/**
 * Generated from your ${system} contracts (catalog-bound).
 * Framework-agnostic JSX — adapt imports to your stack.
 */
${importLine}

export function GeneratedExperience() {
  return (
${body}
  );
}
`,
  };
}

function exportVue(nodes, system, importFrom) {
  const names = [...new Set(nodes.map((n) => n.component))];
  const body =
    nodes.length === 1
      ? `  <${nodes[0].component}${propsToVue(nodes[0])} />`
      : `  <div class="stack">\n${nodes
          .map((n) => `    <${n.component}${propsToVue(n)} />`)
          .join('\n')}\n  </div>`;
  return {
    language: 'vue',
    filename: 'GeneratedExperience.vue',
    components: names,
    code: `<!-- Generated from your ${system} contracts (catalog-bound). -->
<script setup>
import { ${names.join(', ')} } from '${importFrom}'
</script>

<template>
${body}
</template>
`,
  };
}

function exportWebComponent(nodes, system, prefix) {
  const body = nodes
    .map((n) => {
      const tag = `${prefix || ''}${kebab(n.component)}`.replace(/^-+/, '');
      return `  <${tag}${propsToHtmlAttrs(n)}></${tag}>`;
    })
    .join('\n');
  return {
    language: 'web-component',
    filename: 'generated-experience.html',
    components: [...new Set(nodes.map((n) => n.component))],
    code: `<!-- Generated from your ${system} contracts (catalog-bound). -->
<!-- Uses custom-element tag names from the design system. -->
<div class="stack">
${body}
</div>
`,
  };
}

function exportHtml(nodes, system, prefix) {
  const p = prefix || '';
  const body = nodes
    .map((n) => {
      const cls = `${p}${kebab(n.component)}`.replace(/\s+/g, '');
      const label = n.label || n.text || n.heading || n.component;
      return `  <div class="${cls}"${propsToHtmlAttrs({ ...n, label: undefined, text: undefined })}>${String(label)
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')}</div>`;
    })
    .join('\n');
  return {
    language: 'html',
    filename: 'generated-experience.html',
    components: [...new Set(nodes.map((n) => n.component))],
    code: `<!-- Generated from your ${system} contracts (catalog-bound). -->
<div class="stack">
${body}
</div>
`,
  };
}

/**
 * @param {object} catalog
 * @param {object[]} messages
 * @param {{ profileName?: string, format?: string, importFrom?: string, classPrefix?: string }} [opts]
 */
function exportCode(catalog, messages, opts = {}) {
  const nodes = collectSubjectNodes(messages);
  const system = opts.profileName || catalog?.meta?.profileName || 'design system';
  const format = String(opts.format || 'jsx').toLowerCase();
  const importFrom = opts.importFrom || '@/components';

  if (!nodes.length) return emptyExport(system, format);

  if (format === 'vue') return exportVue(nodes, system, importFrom);
  if (format === 'web-component' || format === 'webcomponent') {
    return exportWebComponent(nodes, system, opts.classPrefix);
  }
  if (format === 'html') return exportHtml(nodes, system, opts.classPrefix);
  return exportJsx(nodes, system, importFrom);
}

/** @deprecated use exportCode — kept for older callers */
function exportReactCode(catalog, messages, opts = {}) {
  return exportCode(catalog, messages, { ...opts, format: opts.format || 'jsx' });
}

module.exports = { exportCode, exportReactCode, collectSubjectNodes };
