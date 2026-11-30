/**
 * Stack-agnostic preview config from a Check! profile.
 * Hosts are adapters — never assume React / Vue / Lit.
 */

const DEFAULT_PREVIEW = {
  host: 'css-markup',
  classPrefix: '',
  css: {
    tokenGlobs: [
      'src/styles/generated/tokens.css',
      'src/styles/tokens.css',
      'src/styles/tokens/**/*.css',
    ],
    foundationGlobs: [
      'src/styles/type-rhythm.css',
      'src/styles/foundation-base.css',
      'src/foundations/**/*.css',
      'src/styles/foundations/**/*.css',
    ],
    componentGlobs: [
      'src/components/**/*.css',
      'src/patterns/**/*.css',
      'packages/**/dist/*.css',
    ],
  },
  storybook: {
    baseUrl: 'http://127.0.0.1:6006',
  },
  customHost: null,
};

function resolvePreviewConfig(profile) {
  const p = profile?.preview || {};
  const host = String(p.host || DEFAULT_PREVIEW.host).toLowerCase();
  return {
    host: ['css-markup', 'storybook', 'custom'].includes(host) ? host : 'css-markup',
    classPrefix: p.classPrefix != null ? String(p.classPrefix) : DEFAULT_PREVIEW.classPrefix,
    css: {
      tokenGlobs: p.css?.tokenGlobs || DEFAULT_PREVIEW.css.tokenGlobs,
      foundationGlobs: p.css?.foundationGlobs || DEFAULT_PREVIEW.css.foundationGlobs,
      componentGlobs: p.css?.componentGlobs || DEFAULT_PREVIEW.css.componentGlobs,
      hoistThemes: p.css?.hoistThemes || ['mode-1', 'desktop'],
    },
    storybook: {
      baseUrl: p.storybook?.baseUrl || process.env.COMPANION_STORYBOOK_URL || DEFAULT_PREVIEW.storybook.baseUrl,
    },
    customHost: p.customHost || null,
  };
}

module.exports = { resolvePreviewConfig, DEFAULT_PREVIEW };
