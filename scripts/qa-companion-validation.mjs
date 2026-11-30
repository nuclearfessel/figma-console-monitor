/**
 * Validation checks for prototype surfaces:
 * - every catalog component playground validates
 * - every pattern/recipe with a blueprint validates
 * - form fields carry showError + error for realistic page prototypes
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const { composePlaygroundSurface } = require('../companion/lib/compose-surface.js');
const { listFlows, composeFlowRecipe } = require('../companion/lib/flow-runner.js');
const { generateHeuristic } = require('../companion/lib/generate-recipe.js');
const { validateRecipe } = require('../companion/lib/validate-recipe.js');
const { isValidatableField } = require('../companion/lib/field-validation.js');
const { buildHostedPreview } = require('../companion/lib/hosts/index.js');

function fail(msg) {
  console.error('FAIL', msg);
  process.exit(2);
}

function fieldNodes(messages) {
  const out = [];
  for (const msg of messages || []) {
    for (const c of msg.updateComponents?.components || []) {
      if (isValidatableField(c.component)) out.push(c);
    }
  }
  return out;
}

const loaded = loadContractsFromProfile();
if (!loaded.ok) fail(loaded.error || 'no profile');
const catalog = compileCatalog(loaded);

const names = Object.keys(catalog.components).filter(
  (n) => !catalog.components[n]['x-contract']?.layoutPrimitive
);

let componentFails = 0;
for (const name of names) {
  const recipe = composePlaygroundSurface(catalog, name, {});
  if (!recipe.ok) {
    console.error('COMPONENT_INVALID', name, (recipe.errors || []).join('; '));
    componentFails += 1;
    continue;
  }
  if (isValidatableField(name)) {
    const subject = recipe.messages
      .flatMap((m) => m.updateComponents?.components || [])
      .find((c) => c.id === 'subject');
    if (!subject?.showError || !subject?.error) {
      console.error('COMPONENT_NO_VALIDATION', name, subject);
      componentFails += 1;
      continue;
    }
    const preview = buildHostedPreview({
      dsRoot: loaded.profile.dsRoot,
      profile: loaded.profile,
      catalog,
      messages: recipe.messages,
      theme: 'sds-light',
    });
    if (!(preview.html || '').includes('sds-field--error')) {
      console.error('COMPONENT_NO_ERROR_CHROME', name);
      componentFails += 1;
    }
  }
}
if (componentFails) fail(`${componentFails} component playground validation check(s) failed`);
console.log(`OK components=${names.length} playground validated`);

const flows = listFlows(loaded.profile);
let flowChecked = 0;
let flowSkipped = 0;
let flowFails = 0;
for (const flow of flows) {
  const composed = composeFlowRecipe(catalog, flow);
  if (!composed.ok && /No deterministic blueprint/i.test((composed.errors || [])[0] || '')) {
    flowSkipped += 1;
    continue;
  }
  flowChecked += 1;
  if (!composed.ok) {
    console.error('FLOW_INVALID', flow.id, (composed.errors || []).join('; '));
    flowFails += 1;
    continue;
  }
  const fields = fieldNodes(composed.messages);
  for (const f of fields) {
    if (!f.showError || !f.error) {
      console.error('FLOW_FIELD_NO_VALIDATION', flow.id, f.component, f.label);
      flowFails += 1;
    }
  }
}
if (flowFails) fail(`${flowFails} flow validation check(s) failed`);
console.log(`OK flows checked=${flowChecked} skipped(no-blueprint)=${flowSkipped}`);

const heuristic = generateHeuristic(catalog, 'Newsletter signup with email and a Subscribe button');
const hCheck = validateRecipe(catalog, heuristic);
if (!hCheck.ok) fail(`heuristic recipe invalid: ${hCheck.errors.join('; ')}`);
const hFields = fieldNodes(heuristic);
if (!hFields.length) fail('heuristic newsletter missing InputField');
for (const f of hFields) {
  if (!f.showError || !f.error) fail(`heuristic field missing validation: ${f.label || f.component}`);
}
console.log('OK heuristic describe→build includes field validation');

console.log('OK companion validation checks');
