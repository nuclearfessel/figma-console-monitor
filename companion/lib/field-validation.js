/**
 * Prototype-oriented field validation defaults.
 * Form fields in recipes / patterns / playgrounds should show realistic
 * required + error chrome (catalog props only).
 */

const TEXT_FIELD_RE =
  /^(Input|Textarea|Select|DateInput|DatePicker)Field$/;

function isValidatableField(componentName) {
  return TEXT_FIELD_RE.test(String(componentName || ''));
}

function defaultErrorFor(node) {
  const label = String(node?.label || '').trim();
  if (/email/i.test(label)) return 'Enter a valid email';
  if (/password/i.test(label)) return 'Password is required';
  if (/name/i.test(label)) return 'Name is required';
  if (/message/i.test(label)) return 'Message is required';
  if (/address/i.test(label)) return 'Address is required';
  if (/city/i.test(label)) return 'City is required';
  if (/country/i.test(label)) return 'Select a country';
  if (label) return `${label} is required`;
  return 'This field is required';
}

/**
 * Apply catalog-allowed validation props onto a field node (mutates a copy).
 * @param {object} catalog
 * @param {object} node  { component, ...props }
 * @param {{ force?: boolean }} [opts] force=true always turns error chrome on
 */
function applyFieldValidation(catalog, node, opts = {}) {
  if (!node?.component || !isValidatableField(node.component)) return { ...node };
  const props = catalog?.components?.[node.component]?.properties || {};
  const next = { ...node };
  const force = opts.force !== false;

  if (props.showError && (force || next.showError == null)) {
    next.showError = true;
  }
  if (props.error && (force || !next.error)) {
    next.error = next.error || defaultErrorFor(next);
  }
  if (props.showDescription && next.showDescription == null && next.description) {
    next.showDescription = true;
  }
  return next;
}

/**
 * Walk A2UI messages and apply validation to every validatable field.
 */
function applyValidationToMessages(catalog, messages, opts = {}) {
  const next = JSON.parse(JSON.stringify(messages || []));
  for (const msg of next) {
    const list = msg?.updateComponents?.components;
    if (!Array.isArray(list)) continue;
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (!node?.component || node.component === 'Column' || node.component === 'Text') {
        continue;
      }
      list[i] = applyFieldValidation(catalog, node, opts);
    }
  }
  return next;
}

/**
 * Defaults for a single playground / heuristic field component.
 */
function validationPropsFor(catalog, componentName, base = {}) {
  return applyFieldValidation(catalog, { component: componentName, ...base }, { force: true });
}

module.exports = {
  isValidatableField,
  applyFieldValidation,
  applyValidationToMessages,
  validationPropsFor,
  defaultErrorFor,
};
