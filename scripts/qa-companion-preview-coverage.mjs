/**
 * Audit every catalog component against the css-markup preview host.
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
const { buildHostedPreview } = require('../companion/lib/hosts/index.js');

function kebab(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase();
}

const loaded = loadContractsFromProfile();
if (!loaded.ok) {
  console.error('FAIL', loaded.error);
  process.exit(1);
}
const catalog = compileCatalog(loaded);
const names = Object.keys(catalog.components)
  .filter((n) => !catalog.components[n]['x-contract']?.layoutPrimitive)
  .sort();

/** Components that legitimately share the InputField-style field chrome. */
const TEXT_ENTRY_FIELDS = new Set([
  'InputField',
  'TextareaField',
  'SelectField',
  'DateInputField',
  'DatePickerField',
]);

/** Structural markers that prove a dedicated host (not just a shared class name). */
const STRUCTURE = {
  SliderField: ['type="range"', 'sds-slider-field__control'],
  Accordion: ['sds-accordion__trigger', 'sds-accordion__chevron', 'sds-accordion__panel'],
  Tabs: ['role="tablist"', 'sds-tabs__tab'],
  Tooltip: ['role="tooltip"', 'sds-tooltip__beak-fill', 'sds-tooltip__content'],
  Footer: ['sds-footer__brand', 'sds-footer__columns'],
  Menu: ['role="menu"', 'sds-menu-item__icon'],
  MenuItem: ['role="menuitem"', 'sds-menu-item__icon', 'sds-menu-item__label'],
  Image: ['<img', 'sds-image'],
  Icons: ['data-icon=', 'sds-icons'],
  Flex: ['sds-flex', 'sds-flex-item'],
  FlexItem: ['sds-flex-item'],
  Pagination: ['sds-pagination'],
  CheckboxField: ['sds-choice__box', 'sds-checkbox-field'],
  RadioField: ['sds-radio-field__box', 'sds-radio-field__dot'],
  SwitchField: ['sds-switch-field__track', 'sds-switch-field__thumb'],
  Tag: ['sds-tag__label', 'sds-tag--brand'],
  Notification: ['sds-notification__main', 'sds-notification--message'],
  Dialog: ['sds-dialog__scrim', 'sds-dialog--card', 'sds-dialog__body'],
};

const missing = [];
const recipeFail = [];
for (const name of names) {
  const recipe = composePlaygroundSurface(catalog, name, {});
  if (!recipe.ok) {
    recipeFail.push({ name, errors: recipe.errors });
    continue;
  }
  const preview = buildHostedPreview({
    dsRoot: loaded.profile.dsRoot,
    profile: loaded.profile,
    catalog,
    messages: recipe.messages,
    theme: 'sds-light',
  });
  const html = preview.html || '';
  const expectedClass = `sds-${kebab(name)}`;
  const isFallback = html.includes(`data-preview-component="${name}"`);
  const hasClass = html.includes(expectedClass);
  const markers = STRUCTURE[name] || [];
  const missingMarkers = markers.filter((m) => !html.includes(m));
  // Non-text-entry *Field components must not collapse to a plain text input.
  const falseField =
    /Field$/i.test(name) &&
    !TEXT_ENTRY_FIELDS.has(name) &&
    html.includes('type="text"') &&
    !html.includes('type="range"') &&
    !html.includes('type="checkbox"') &&
    !html.includes('type="radio"');
  if (isFallback || !hasClass || missingMarkers.length || falseField) {
    missing.push({
      name,
      isFallback,
      hasClass,
      expectedClass,
      missingMarkers,
      falseField,
    });
  }
}

console.log(`catalog=${names.length} missingPreview=${missing.length} recipeFail=${recipeFail.length}`);
for (const m of missing) {
  const extra = [
    m.falseField ? 'falseField=1' : '',
    m.missingMarkers?.length ? `markers=${m.missingMarkers.join('|')}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  console.log(
    `MISSING ${m.name} fallback=${m.isFallback} hasClass=${m.hasClass} expect=${m.expectedClass}${extra ? ` ${extra}` : ''}`
  );
}
for (const r of recipeFail) {
  console.log(`RECIPE_FAIL ${r.name}: ${(r.errors || []).join('; ')}`);
}
if (missing.length || recipeFail.length) process.exit(2);
console.log('OK all catalog components have dedicated preview markup');
