/**
 * Custom preview host — profile.preview.customHost points at a module in dsRoot
 * or an absolute path. The module must export:
 *   buildPreview({ dsRoot, profile, catalog, messages, theme, flow }) → { html, ... }
 * Any tech stack can implement that contract.
 */
const fs = require('fs');
const path = require('path');

function resolveCustomHostPath(dsRoot, customHost) {
  if (!customHost) return null;
  if (path.isAbsolute(customHost) && fs.existsSync(customHost)) return customHost;
  if (dsRoot) {
    const candidate = path.join(dsRoot, customHost);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function buildCustomPreviewDocument(opts = {}) {
  const hostPath = resolveCustomHostPath(opts.dsRoot, opts.customHost);
  if (!hostPath) {
    return {
      ok: false,
      html: `<!DOCTYPE html><html><body style="font:13px system-ui;padding:24px;color:#757575">
        Custom preview host not found. Set <code>preview.customHost</code> on the Check! profile
        to a module that exports <code>buildPreview</code>.
      </body></html>`,
      host: 'custom',
      hasDsCss: false,
      cssFileCount: 0,
      error: 'custom host module missing',
    };
  }
  // eslint-disable-next-line import/no-dynamic-require, global-require
  const mod = require(hostPath);
  const build = mod.buildPreview || mod.default?.buildPreview || mod.default;
  if (typeof build !== 'function') {
    return {
      ok: false,
      html: `<!DOCTYPE html><html><body style="font:13px system-ui;padding:24px;color:#757575">
        Custom host at <code>${hostPath}</code> must export <code>buildPreview()</code>.
      </body></html>`,
      host: 'custom',
      hasDsCss: false,
      cssFileCount: 0,
      error: 'buildPreview missing',
    };
  }
  const result = build({
    dsRoot: opts.dsRoot,
    profile: opts.profile,
    catalog: opts.catalog,
    messages: opts.messages,
    theme: opts.theme,
    flow: opts.flow || null,
  });
  return {
    ok: true,
    host: 'custom',
    hasDsCss: true,
    cssFileCount: result?.cssFileCount || 0,
    ...result,
  };
}

module.exports = { buildCustomPreviewDocument, resolveCustomHostPath };
