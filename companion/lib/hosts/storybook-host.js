/**
 * Storybook preview host — stack-agnostic (Storybook can wrap any framework).
 */
function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Convert Storybook title path to a common story id slug. */
function storyIdFromTitle(title, storyName = 'default') {
  const base = String(title || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const story = String(storyName || 'default')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${base}--${story || 'default'}`;
}

function buildStorybookPreviewDocument(opts = {}) {
  const baseUrl = String(opts.baseUrl || 'http://127.0.0.1:6006').replace(/\/$/, '');
  const title = opts.storybookTitle || opts.title || '';
  const storyName = opts.storyName || 'default';
  const id = opts.storyId || storyIdFromTitle(title, storyName);
  const src = `${baseUrl}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;
  const theme = opts.theme === 'sds-dark' ? 'sds-dark' : 'sds-light';

  const html = `<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Storybook preview</title>
  <style>
    html, body { margin: 0; height: 100%; background: #f5f5f5; }
    iframe { border: 0; width: 100%; height: 100%; display: block; }
    .banner {
      font: 12px/1.4 system-ui, sans-serif; color: #757575;
      padding: 8px 12px; border-bottom: 1px solid #e6e6e6; background: #fff;
    }
  </style>
</head>
<body>
  <div class="banner">Live Storybook · ${escapeHtml(title || id)} · requires Storybook at ${escapeHtml(baseUrl)}</div>
  <iframe title="Storybook story" src="${escapeHtml(src)}"></iframe>
</body>
</html>`;

  return {
    html,
    host: 'storybook',
    storyId: id,
    src,
    hasDsCss: true,
    cssFileCount: 0,
  };
}

module.exports = { buildStorybookPreviewDocument, storyIdFromTitle };
