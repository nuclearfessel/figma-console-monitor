/**
 * Assert form previews use SDS form stack spacing + validation hooks.
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const { generateHeuristic } = require('../companion/lib/generate-recipe.js');
const { composePlaygroundSurface } = require('../companion/lib/compose-surface.js');
const { buildHostedPreview } = require('../companion/lib/hosts/index.js');

function fail(msg) {
  console.error('FAIL', msg);
  process.exit(2);
}

const loaded = loadContractsFromProfile();
if (!loaded.ok) fail(loaded.error || 'no profile');
const catalog = compileCatalog(loaded);

const messages = generateHeuristic(
  catalog,
  'Newsletter signup with email and a Subscribe button'
);
const preview = buildHostedPreview({
  dsRoot: loaded.profile.dsRoot,
  profile: loaded.profile,
  catalog,
  messages,
  theme: 'sds-light',
});
const html = preview.html || '';

function stageHtml(full) {
  const m = String(full).match(/<div class="preview-stage">([\s\S]*?)<\/div>\s*<script>/);
  return m ? m[1] : full;
}

const stage = stageHtml(html);
if (!/data-preview-form/.test(stage)) {
  fail('form surface should use sds-form / data-preview-form (--space-600 gap)');
}
if (!/class="[^"]*\bsds-form\b/.test(stage)) {
  fail('form surface missing sds-form class');
}
if (!/data-preview-validate="email"/.test(stage)) fail('email field missing validate hook');
if (!/sds-field--error/.test(stage)) fail('email should start with error chrome');
if (!/data-preview-field/.test(stage)) fail('missing data-preview-field wrapper');
if (!/<script>/.test(html) || !/isValidEmail/.test(html)) {
  fail('preview missing live validation script');
}
// Ensure we are not using ad-hoc preview-column pixel rhythm overrides.
if (/preview-column--/.test(stage)) fail('legacy preview-column gap classes should be gone');

const buttonOnly = composePlaygroundSurface(catalog, 'Button', {});
const buttonPreview = buildHostedPreview({
  dsRoot: loaded.profile.dsRoot,
  profile: loaded.profile,
  catalog,
  messages: buttonOnly.messages,
  theme: 'sds-light',
});
const buttonStage = stageHtml(buttonPreview.html || '');
if (/data-preview-form/.test(buttonStage)) {
  fail('non-form surfaces should not wrap in sds-form');
}
if (!/\bsds-stack\b/.test(buttonStage)) fail('non-form column should use sds-stack');

console.log('OK preview uses system form/stack spacing + validation script');
