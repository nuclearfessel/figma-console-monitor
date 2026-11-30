/**
 * Preview host dispatcher — stack-agnostic.
 * css-markup: foundations + component CSS + catalog markup (any DS with CSS)
 * storybook: iframe into whatever Storybook the pack uses (any framework)
 * custom: dsRoot module exporting buildPreview()
 */
const { resolvePreviewConfig } = require('./resolve-preview-config');
const { buildPreviewDocument } = require('../preview-document');
const { buildStorybookPreviewDocument } = require('./storybook-host');
const { buildCustomPreviewDocument } = require('./custom-host');

function buildHostedPreview(opts = {}) {
  const profile = opts.profile || {};
  const preview = resolvePreviewConfig(profile);
  const theme = opts.theme === 'sds-dark' ? 'sds-dark' : 'sds-light';
  const common = {
    dsRoot: opts.dsRoot,
    profile,
    catalog: opts.catalog,
    messages: opts.messages || [],
    theme,
    profileName: profile.name || profile.id,
    previewConfig: preview,
    classPrefix: preview.classPrefix,
    flow: opts.flow || null,
  };

  if (preview.host === 'storybook') {
    const title =
      opts.flow?.storybookTitle ||
      opts.storybookTitle ||
      preview.storybook?.defaultTitle ||
      '';
    const doc = buildStorybookPreviewDocument({
      baseUrl: preview.storybook.baseUrl,
      storybookTitle: title,
      storyName: opts.flow?.storyName || opts.storyName || 'default',
      theme,
    });
    return {
      ok: true,
      host: 'storybook',
      html: doc.html,
      cssFileCount: 0,
      hasDsCss: true,
      foundationFiles: [],
      meta: { storyId: doc.storyId, src: doc.src },
    };
  }

  if (preview.host === 'custom') {
    const doc = buildCustomPreviewDocument({
      ...common,
      customHost: preview.customHost,
    });
    return {
      ok: doc.ok !== false,
      host: 'custom',
      html: doc.html,
      cssFileCount: doc.cssFileCount || 0,
      hasDsCss: Boolean(doc.hasDsCss),
      foundationFiles: doc.foundationFiles || [],
      error: doc.error || null,
      meta: doc.meta || {},
    };
  }

  // Default: css-markup (works for any DS that ships CSS + class conventions)
  const doc = buildPreviewDocument({
    dsRoot: common.dsRoot,
    messages: common.messages,
    profileName: common.profileName,
    theme,
    classPrefix: preview.classPrefix,
    previewConfig: preview,
  });
  return {
    ok: true,
    host: 'css-markup',
    html: doc.html,
    cssFileCount: doc.cssFileCount,
    hasDsCss: doc.hasDsCss,
    foundationFiles: doc.foundationFiles || [],
    meta: {},
  };
}

module.exports = { buildHostedPreview, resolvePreviewConfig };
