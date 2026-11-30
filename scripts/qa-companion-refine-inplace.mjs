/**
 * QA: refining "add required validation" patches the existing InputField — no duplicate.
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const {
  generateHeuristic,
  refineHeuristic,
  generateRecipe,
  dedupeSubjectComponents,
} = require('../companion/lib/generate-recipe.js');

function fail(msg) {
  console.error('FAIL', msg);
  process.exit(2);
}

function countFields(messages, name) {
  let n = 0;
  for (const msg of messages || []) {
    for (const c of msg.updateComponents?.components || []) {
      if (c.component === name) n += 1;
    }
  }
  return n;
}

function findField(messages, name) {
  for (const msg of messages || []) {
    for (const c of msg.updateComponents?.components || []) {
      if (c.component === name) return c;
    }
  }
  return null;
}

const loaded = loadContractsFromProfile();
if (!loaded.ok) fail(loaded.error || 'no profile');
const catalog = compileCatalog(loaded);

const prior = generateHeuristic(
  catalog,
  'Newsletter signup with email and a Subscribe button'
);
if (countFields(prior, 'InputField') !== 1) {
  fail(`expected 1 InputField in prior, got ${countFields(prior, 'InputField')}`);
}

const refined = refineHeuristic(
  catalog,
  prior,
  'Update the email field with required validation'
);
if (!refined.handled) fail('refineHeuristic did not handle validation refine');
if (countFields(refined.messages, 'InputField') !== 1) {
  fail(`expected 1 InputField after refine, got ${countFields(refined.messages, 'InputField')}`);
}
const field = findField(refined.messages, 'InputField');
if (!field?.showError) fail('expected showError on InputField');
if (!field?.error) fail('expected error message on InputField');

const duped = JSON.parse(JSON.stringify(prior));
for (const msg of duped) {
  const list = msg.updateComponents?.components;
  if (!list) continue;
  const root = list.find((c) => c.id === 'root');
  const clone = {
    id: 'c99',
    component: 'InputField',
    label: 'Email',
    showError: true,
    error: 'Email is required',
  };
  list.push(clone);
  if (root) root.children = [...(root.children || []), 'c99'];
}
const cleaned = dedupeSubjectComponents(duped);
if (countFields(cleaned, 'InputField') !== 1) {
  fail(`dedupe should leave 1 InputField, got ${countFields(cleaned, 'InputField')}`);
}
if (!findField(cleaned, 'InputField')?.showError) {
  fail('dedupe should keep showError from duplicate');
}

const viaRecipe = await generateRecipe(
  catalog,
  'Add required validation to the email field',
  {},
  {
    refine: true,
    priorPrompt: 'Newsletter signup with email and a Subscribe button',
    priorMessages: prior,
  }
);
if (!viaRecipe.ok) fail(`generateRecipe refine failed: ${(viaRecipe.errors || []).join('; ')}`);
if (countFields(viaRecipe.messages, 'InputField') !== 1) {
  fail(
    `generateRecipe refine should keep 1 InputField, got ${countFields(viaRecipe.messages, 'InputField')}`
  );
}
if (!findField(viaRecipe.messages, 'InputField')?.showError) {
  fail('generateRecipe refine should set showError');
}
if (viaRecipe.source !== 'refine-heuristic') {
  fail(`expected source refine-heuristic, got ${viaRecipe.source}`);
}

console.log('OK refine-inplace validation patches existing InputField');
