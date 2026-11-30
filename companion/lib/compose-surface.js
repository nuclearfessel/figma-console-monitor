/**
 * Deterministic playground composer → A2UI-shaped messages (no LLM).
 */
const { validateRecipe } = require('./validate-recipe');
const { isValidatableField, applyFieldValidation } = require('./field-validation');

function defaultPropValue(prop) {
  if (prop.values?.length) return prop.values[0];
  if (prop.type === 'boolean') return false;
  if (prop.name === 'label' || prop.name === 'text' || prop.name === 'children') {
    return prop.name === 'children' ? '' : prop.name === 'text' ? 'Sample text' : 'Label';
  }
  return '';
}

/**
 * @param {object} catalog
 * @param {string} componentName
 * @param {Record<string, unknown>} props
 */
function composePlaygroundSurface(catalog, componentName, props = {}) {
  const schema = catalog.components?.[componentName];
  if (!schema) {
    return {
      ok: false,
      errors: [`Unknown component "${componentName}"`],
      messages: [],
    };
  }

  const meta = schema['x-contract'] || {};
  const cleaned = {};
  for (const p of meta.playgroundProps || []) {
    if (Object.prototype.hasOwnProperty.call(props, p.name)) {
      cleaned[p.name] = p.type === 'boolean' ? Boolean(props[p.name]) : props[p.name];
    } else {
      cleaned[p.name] = defaultPropValue(p);
    }
  }
  // Prototype pages/parts: validatable fields show error chrome by default
  // unless the caller explicitly opts out (showError: false).
  let subject = { component: componentName, ...cleaned };
  if (isValidatableField(componentName) && props.showError !== false) {
    subject = applyFieldValidation(catalog, subject, { force: true });
    const { component: _c, ...rest } = subject;
    const allowed = new Set(Object.keys(schema.properties || {}));
    for (const [k, v] of Object.entries(rest)) {
      if (allowed.has(k)) cleaned[k] = v;
    }
    subject = { component: componentName, ...cleaned };
  }

  const surfaceId = `playground-${componentName}`;
  const messages = [
    {
      version: 'v1.0',
      createSurface: {
        surfaceId,
        catalogId: catalog.catalogId,
      },
    },
    {
      version: 'v1.0',
      updateComponents: {
        surfaceId,
        components: [
          {
            id: 'root',
            component: 'Column',
            gap: 'md',
            children: ['subject'],
          },
          {
            id: 'subject',
            ...subject,
          },
        ],
      },
    },
    {
      version: 'v1.0',
      updateDataModel: {
        surfaceId,
        path: '/',
        value: { component: componentName, props: cleaned },
      },
    },
  ];

  const check = validateRecipe(catalog, messages);
  return {
    ok: check.ok,
    errors: check.errors,
    messages,
    surfaceId,
    props: cleaned,
  };
}

/**
 * Build a multi-component surface from reverse-parsed export nodes.
 * @param {object} catalog
 * @param {Array<{ component: string } & Record<string, unknown>>} nodes
 * @param {{ priorMessages?: object[], title?: string }} [opts]
 */
function composeMessagesFromNodes(catalog, nodes, opts = {}) {
  const list = Array.isArray(nodes) ? nodes.filter((n) => n && n.component) : [];
  if (!list.length) {
    return { ok: false, errors: ['No components to preview'], messages: [] };
  }
  if (!catalog?.catalogId) {
    return { ok: false, errors: ['catalog missing catalogId'], messages: [] };
  }

  let surfaceId = `edit-${Date.now().toString(36)}`;
  if (Array.isArray(opts.priorMessages)) {
    for (const msg of opts.priorMessages) {
      if (msg?.createSurface?.surfaceId) surfaceId = msg.createSurface.surfaceId;
    }
  }

  const childIds = [];
  const components = [
    {
      id: 'root',
      component: 'Column',
      gap: 'md',
      children: [],
    },
  ];

  list.forEach((node, i) => {
    const id = `c${i}`;
    childIds.push(id);
    const validated = applyFieldValidation(catalog, node, { force: false });
    const { component, ...rest } = validated;
    const cleaned = { id, component };
    const schema = catalog.components?.[component];
    const allowed = new Set(Object.keys(schema?.properties || {}));
    for (const [k, v] of Object.entries(rest)) {
      if (k === 'id' || k === 'children') continue;
      if (allowed.has(k)) cleaned[k] = v;
    }
    components.push(cleaned);
  });
  components[0].children = childIds;

  const messages = [
    {
      version: 'v1.0',
      createSurface: { surfaceId, catalogId: catalog.catalogId },
    },
    {
      version: 'v1.0',
      updateComponents: { surfaceId, components },
    },
    {
      version: 'v1.0',
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          source: 'code-edit',
          components: list.map((n) => n.component),
        },
      },
    },
  ];

  const check = validateRecipe(catalog, messages);
  return {
    ok: check.ok,
    errors: check.errors,
    messages,
    surfaceId,
  };
}

module.exports = { composePlaygroundSurface, composeMessagesFromNodes, defaultPropValue };
