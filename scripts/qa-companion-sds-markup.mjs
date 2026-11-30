/**
 * Assert preview hosts emit SDS structural chrome (checkbox icons, radio dots, etc.).
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
process.chdir(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const { loadContractsFromProfile } = require('../companion/lib/load-contracts.js');
const { compileCatalog } = require('../companion/lib/compile-catalog.js');
const { composePlaygroundSurface } = require('../companion/lib/compose-surface.js');
const { buildHostedPreview } = require('../companion/lib/hosts/index.js');

function fail(msg) {
  console.error('FAIL', msg);
  process.exit(2);
}

const loaded = loadContractsFromProfile();
if (!loaded.ok) fail(loaded.error || 'no profile');
const catalog = compileCatalog(loaded);

function previewFor(name, props = {}) {
  const recipe = composePlaygroundSurface(catalog, name, props);
  if (!recipe.ok) fail(`${name} recipe: ${(recipe.errors || []).join('; ')}`);
  const preview = buildHostedPreview({
    dsRoot: loaded.profile.dsRoot,
    profile: loaded.profile,
    catalog,
    messages: recipe.messages,
    theme: 'sds-light',
  });
  return preview.html || '';
}

const cases = [
  {
    name: 'CheckboxField',
    props: { valueType: 'checked', label: 'Email me' },
    must: [
      'sds-choice__box',
      'sds-choice__icon--check',
      'sds-checkbox-field',
      'type="checkbox"',
    ],
  },
  {
    name: 'CheckboxField',
    props: { valueType: 'indeterminate', label: 'Partial' },
    must: ['sds-choice__icon--minus', 'aria-checked="mixed"'],
  },
  {
    name: 'RadioField',
    props: { valueType: 'checked', label: 'Option' },
    must: ['sds-radio-field__box', 'sds-radio-field__dot', 'type="radio"'],
  },
  {
    name: 'SwitchField',
    props: { valueType: 'checked', label: 'Alerts' },
    must: ['sds-switch-field__track', 'sds-switch-field__thumb', 'role="switch"'],
  },
  {
    name: 'Tag',
    props: {},
    must: ['sds-tag--brand', 'sds-tag--primary', 'sds-tag__label'],
  },
  {
    name: 'Tooltip',
    props: {},
    must: ['sds-tooltip__beak-stroke', 'sds-tooltip__beak-fill'],
  },
  {
    name: 'Dialog',
    props: {},
    must: ['sds-dialog__scrim', 'sds-dialog--card', 'sds-dialog__body'],
  },
  {
    name: 'Notification',
    props: {},
    must: ['sds-notification--message', 'sds-notification__main', 'sds-notification__dismiss'],
  },
  {
    name: 'Accordion',
    props: {},
    must: ['sds-accordion__chevron'],
  },
];

for (const c of cases) {
  if (!catalog.components[c.name]) {
    console.log('SKIP', c.name);
    continue;
  }
  const html = previewFor(c.name, c.props);
  for (const marker of c.must) {
    if (!html.includes(marker)) {
      fail(`${c.name} missing ${marker}`);
    }
  }
  console.log('OK', c.name, c.props.valueType || '');
}

console.log('OK sds markup hosts');
