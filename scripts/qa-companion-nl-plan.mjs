/**
 * QA: natural-language → catalog steps (login + primary/secondary), refine replaces in place.
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const {
  generateRecipe,
  planStepsFromPrompt,
  refineHeuristic,
} = require('../companion/lib/generate-recipe.js');

function fail(msg) {
  console.error('FAIL', msg);
  process.exit(2);
}

function subjects(messages) {
  const out = [];
  for (const msg of messages || []) {
    for (const c of msg.updateComponents?.components || []) {
      if (c?.component && c.component !== 'Column' && c.component !== 'Text') out.push(c);
    }
  }
  return out;
}

const loaded = loadContractsFromProfile();
if (!loaded.ok) fail(loaded.error || 'no profile');
const catalog = compileCatalog(loaded);

const prompt =
  'I want to create a simple login form using a text field, a primary button and a secondary button';

const planned = planStepsFromPrompt(catalog, prompt);
if (planned.length !== 3) fail(`expected 3 planned steps, got ${planned.length}: ${JSON.stringify(planned)}`);
if (planned[0].component !== 'InputField') fail(`expected InputField first, got ${planned[0].component}`);
if (planned[1].component !== 'Button' || planned[1].variant !== 'primary') {
  fail(`expected primary Button, got ${JSON.stringify(planned[1])}`);
}
if (planned[2].component !== 'Button' || planned[2].variant !== 'neutral') {
  fail(`expected secondary→neutral Button, got ${JSON.stringify(planned[2])}`);
}

const result = await generateRecipe(catalog, prompt, {});
if (!result.ok) fail(`generate failed: ${(result.errors || []).join('; ')}`);
const built = subjects(result.messages);
if (built.length !== 3) fail(`expected 3 subjects, got ${built.length}: ${built.map((b) => b.component).join(',')}`);
if (built.some((b) => b.component === 'CheckboxField' || b.component === 'TextLink')) {
  fail('unexpected junk components in login plan');
}

const labeled = refineHeuristic(catalog, result.messages, 'Make the primary button say Sign in');
if (!labeled.handled) fail('label refine not handled');
const afterLabel = subjects(labeled.messages);
if (afterLabel.length !== 3) fail(`label refine changed count to ${afterLabel.length} (must not rebuild)`);
const primary = afterLabel.find((b) => b.component === 'Button' && b.variant === 'primary');
if (!primary || primary.label !== 'Sign in') {
  fail(`expected primary label Sign in, got ${JSON.stringify(primary)}`);
}

const relabeled = refineHeuristic(
  catalog,
  result.messages,
  'Change the secondary button to Go back'
);
if (!relabeled.handled) fail('secondary label refine not handled');
const afterSecondaryLabel = subjects(relabeled.messages);
const secondary = afterSecondaryLabel.find((b) => b.component === 'Button' && b.variant === 'neutral');
if (!secondary || secondary.label !== 'Go back') {
  fail(`expected secondary label Go back, got ${JSON.stringify(secondary)}`);
}
if (afterSecondaryLabel.length !== 3) {
  fail(`secondary label refine must not drop controls, got ${afterSecondaryLabel.length}`);
}

const removed = refineHeuristic(catalog, result.messages, 'Remove the secondary button');
if (!removed.handled) fail('remove secondary not handled');
const afterRemove = subjects(removed.messages);
if (afterRemove.length !== 2) {
  fail(`remove secondary should leave 2 subjects, got ${afterRemove.length}`);
}
if (afterRemove.some((b) => b.variant === 'neutral')) {
  fail('secondary/neutral button still present after remove');
}

const replaced = refineHeuristic(
  catalog,
  result.messages,
  'Replace with an email field and one primary button'
);
if (!replaced.handled) fail('replace refine not handled');
const afterReplace = subjects(replaced.messages);
if (afterReplace.length !== 2) {
  fail(`replace should yield 2 subjects, got ${afterReplace.length}`);
}
if (afterReplace[0].component !== 'InputField' || afterReplace[1].component !== 'Button') {
  fail(`replace shape wrong: ${afterReplace.map((b) => b.component).join(',')}`);
}

// Chained refine: second pass must not wipe the surface on a vague prompt.
const afterFirst = labeled.messages;
const vague = await generateRecipe(catalog, 'make it better', {}, {
  refine: true,
  priorPrompt: prompt + '\n\nUpdate: Make the primary button say Sign in',
  priorMessages: afterFirst,
});
if (vague.ok) {
  fail('vague second refine must not rebuild the preview');
}
const second = await generateRecipe(catalog, 'Change the secondary button to Go back', {}, {
  refine: true,
  priorPrompt: prompt + '\n\nUpdate: Make the primary button say Sign in',
  priorMessages: afterFirst,
});
if (!second.ok) fail(`second refine failed: ${(second.errors || []).join('; ')}`);
const afterSecond = subjects(second.messages);
if (afterSecond.length !== 3) fail(`second refine changed count to ${afterSecond.length}`);
const sec = afterSecond.find((b) => b.component === 'Button' && b.variant === 'neutral');
if (!sec || sec.label !== 'Go back') fail(`second refine label missing: ${JSON.stringify(sec)}`);

console.log('OK nl-plan login+refine');
