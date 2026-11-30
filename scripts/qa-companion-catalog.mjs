/**
 * Smoke: load Simple DS contracts → catalog → compose → generate → export → validate.
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const { composePlaygroundSurface } = require('../companion/lib/compose-surface.js');
const { generateRecipe } = require('../companion/lib/generate-recipe.js');
const { exportCode } = require('../companion/lib/export-code.js');
const { validateRecipe } = require('../companion/lib/validate-recipe.js');
const { buildHostedPreview } = require('../companion/lib/hosts/index.js');
const { listFlows, composeFlowRecipe } = require('../companion/lib/flow-runner.js');

function fail(msg) {
  console.error('FAIL:', msg);
  process.exit(1);
}

const loaded = loadContractsFromProfile();
if (!loaded.ok) fail(loaded.error);
if (!loaded.contracts.length) fail('no contracts loaded');

const catalog = compileCatalog(loaded);
if (!catalog.catalogId) fail('missing catalogId');
if (!catalog.components.Button) fail('Button missing from catalog');
if (!catalog.components.Column) fail('Column primitive missing');
if (!catalog.components.Text) fail('Text primitive missing');

const recipe = composePlaygroundSurface(catalog, 'Button', {
  variant: 'primary',
  size: 'medium',
  label: 'Go',
  disabled: false,
});
if (!recipe.ok) fail(recipe.errors.join('; '));
if (!recipe.messages.some((m) => m.createSurface)) fail('missing createSurface');
if (!recipe.messages.some((m) => m.updateComponents)) fail('missing updateComponents');

const bad = composePlaygroundSurface(catalog, 'NotARealComponent', {});
if (bad.ok) fail('expected unknown component to fail');

const generated = await generateRecipe(catalog, 'Newsletter signup with email and a Subscribe button', {});
if (!generated.ok) fail(`generate failed: ${(generated.errors || []).join('; ')}`);
if (generated.source !== 'heuristic') fail(`expected heuristic source, got ${generated.source}`);

const check = validateRecipe(catalog, generated.messages);
if (!check.ok) fail(`generated recipe invalid: ${check.errors.join('; ')}`);

const code = exportCode(catalog, generated.messages, {
  profileName: loaded.profile?.name || 'Simple DS',
  format: loaded.profile?.preview?.code?.format || 'jsx',
  importFrom: loaded.profile?.preview?.code?.importFrom || '@/components',
});
if (!code?.code) fail('export produced no code');
if (!/from '@\/components'/.test(code.code)) fail('export missing component import');
if (!/GeneratedExperience/.test(code.code)) fail('export missing GeneratedExperience');

const vue = exportCode(catalog, generated.messages, { format: 'vue', profileName: 'DS' });
if (!vue.code.includes('<script setup>')) fail('vue export missing script setup');

const emptyGen = await generateRecipe(catalog, '   ', {});
if (emptyGen.ok) fail('empty prompt should fail');

const unsupported = await generateRecipe(
  catalog,
  'A spinning 3D globe with WebGL particle rain and a custom shader ocean',
  {}
);
if (unsupported.ok) fail('expected unsupported exotic prompt to fail without inventing');
if (!/doesn’t have a clear match|does not have a clear match|don’t have a clear match/i.test(
  (unsupported.errors || []).join(' ')
)) {
  fail(`expected catalog-gap copy, got: ${(unsupported.errors || []).join(' | ')}`);
}

const refined = await generateRecipe(
  catalog,
  'Make the button say Join',
  {},
  {
    refine: true,
    priorPrompt: 'Newsletter signup with email and a Subscribe button',
    priorMessages: generated.messages,
  }
);
if (!refined.ok) fail(`refine failed: ${(refined.errors || []).join('; ')}`);

const preview = buildHostedPreview({
  dsRoot: loaded.profile.dsRoot,
  profile: loaded.profile,
  catalog,
  messages: generated.messages,
  theme: 'sds-light',
});
if (!preview.hasDsCss) fail('expected DS CSS from dsRoot');
if (!preview.html.includes('sds-button') && !preview.html.includes('sds-')) {
  fail('preview HTML missing design-system classes');
}
if (!preview.html.includes('--background-brand-default')) {
  fail('preview missing foundation semantic tokens');
}
if (!preview.html.includes('--body-size-medium')) {
  fail('preview missing foundation typography tokens');
}
if (!/\.sds-button--primary\s*\{/.test(preview.html)) {
  fail('preview missing component Button CSS');
}

const flows = listFlows(loaded.profile);
if (!flows.length) fail('expected patterns/recipes flows from profile');
const newsletter = flows.find((f) => /newsletter/i.test(f.name));
if (!newsletter) fail('expected a newsletter flow');
const flowRecipe = composeFlowRecipe(catalog, newsletter);
if (!flowRecipe.ok) fail(`flow compose failed: ${(flowRecipe.errors || []).join('; ')}`);

console.log(
  `OK companion catalog: profile=${loaded.profile.id} contracts=${loaded.contracts.length} catalogId=${catalog.catalogId} generate=${generated.source} exportChars=${code.code.length} previewCss=${preview.cssFileCount} host=${preview.host} flows=${flows.length}`
);
