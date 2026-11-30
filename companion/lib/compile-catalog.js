/**
 * Compile DS contracts into an A2UI-shaped catalog document.
 * Catalog = machine-readable slice (not the whole design system).
 */

function propSchema(prop) {
  const schema = {
    type: prop.values?.length ? 'string' : inferLooseType(prop.name),
    description: `Contract prop "${prop.name}"`,
  };
  if (prop.values?.length) {
    schema.enum = [...prop.values];
  }
  if (prop.bindings?.figma?.omit) {
    schema['x-omitFromPlayground'] = true;
  }
  return schema;
}

function inferLooseType(name) {
  const n = String(name || '').toLowerCase();
  if (n.startsWith('has') || n === 'disabled' || n.startsWith('is')) return 'boolean';
  return 'string';
}

function contractToComponentSchema(contract) {
  const properties = {};
  const playgroundProps = [];
  for (const prop of contract.props || []) {
    if (!prop?.name) continue;
    properties[prop.name] = propSchema(prop);
    if (!prop.bindings?.figma?.omit) {
      playgroundProps.push({
        name: prop.name,
        values: prop.values || null,
        type: properties[prop.name].type,
      });
    }
  }
  return {
    type: 'object',
    title: contract.name,
    description: contract.storybook?.title || contract.name,
    properties,
    additionalProperties: false,
    'x-contract': {
      name: contract.name,
      storybookTitle: contract.storybook?.title || null,
      figma: contract.figma || null,
      behaviors: contract.behaviors || [],
      playgroundProps,
    },
  };
}

/**
 * @param {{ profile: { id: string, name?: string }, contracts: object[] }} session
 */
function compileCatalog(session) {
  const profileId = session.profile?.id || 'unknown';
  const catalogId = `https://local.figma.console.monitor/catalogs/${profileId}/v1/catalog.json`;
  const components = {};
  for (const c of session.contracts || []) {
    components[c.name] = contractToComponentSchema(c);
  }

  // Layout primitives used by the playground surface composer (always present).
  components.Column = {
    type: 'object',
    title: 'Column',
    description: 'Vertical stack (companion layout primitive)',
    properties: {
      children: { type: 'array', items: { type: 'string' } },
      gap: { type: 'string', enum: ['sm', 'md', 'lg'] },
    },
    additionalProperties: false,
    'x-contract': {
      name: 'Column',
      storybookTitle: null,
      figma: null,
      behaviors: [],
      playgroundProps: [{ name: 'gap', values: ['sm', 'md', 'lg'], type: 'string' }],
      layoutPrimitive: true,
    },
  };
  components.Text = {
    type: 'object',
    title: 'Text',
    description: 'Text label (companion layout primitive)',
    properties: {
      text: { type: 'string' },
      variant: { type: 'string', enum: ['body', 'caption', 'h2'] },
    },
    additionalProperties: false,
    'x-contract': {
      name: 'Text',
      storybookTitle: null,
      figma: null,
      behaviors: [],
      playgroundProps: [
        { name: 'text', values: null, type: 'string' },
        { name: 'variant', values: ['body', 'caption', 'h2'], type: 'string' },
      ],
      layoutPrimitive: true,
    },
  };

  return {
    catalogId,
    version: 'v1.0',
    instructions: [
      `Catalog compiled from Check! profile "${profileId}".`,
      'Only name components listed here. Do not invent props outside each schema.',
      'Describe→build: recipes must use only components listed here.',
    ].join('\n'),
    components,
    functions: {},
    meta: {
      profileId,
      profileName: session.profile?.name || profileId,
      contractCount: (session.contracts || []).length,
      compiledAt: new Date().toISOString(),
    },
  };
}

module.exports = { compileCatalog, contractToComponentSchema };
