/**
 * Diagnose preview CSS inlining / theme token presence.
 */
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const { generateRecipe } = require('../companion/lib/generate-recipe.js');
const { buildPreviewDocument, collectCss } = require('../companion/lib/preview-document.js');

const loaded = loadContractsFromProfile();
if (!loaded.ok) {
  console.error('FAIL load', loaded.error);
  process.exit(1);
}

const { css, files } = collectCss(loaded.profile.dsRoot);
console.log('css files', files.length, 'chars', css.length);
console.log('early </style> in css?', css.includes('</style>'));
console.log('has brand-800', css.includes('--brand-800'));
console.log('has background-brand-default', css.includes('--background-brand-default'));
console.log('has .sds-button--primary', css.includes('.sds-button--primary'));

const catalog = compileCatalog(loaded);
const generated = await generateRecipe(catalog, 'A primary button that says Subscribe', {});
const preview = buildPreviewDocument({
  dsRoot: loaded.profile.dsRoot,
  messages: generated.messages,
  profileName: loaded.profile.name,
  theme: 'sds-light',
});

const out = path.join(root, '.tmp', 'preview-smoke.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, preview.html, 'utf8');

const styleOpen = (preview.html.match(/<style[\s>]/g) || []).length;
const styleClose = (preview.html.match(/<\/style>/g) || []).length;
console.log('style open/close', styleOpen, styleClose);
console.log('html bytes', preview.html.length);
console.log('wrote', out);
console.log('button markup', preview.html.includes('sds-button--primary'));
