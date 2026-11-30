/**
 * Deterministic Patterns / Recipes runner.
 * Reads Check! profile areas (kind patterns|recipes) and composes catalog-bound
 * A2UI messages — no LLM, no framework assumption.
 */
const { validateRecipe } = require('./validate-recipe');
const { applyFieldValidation } = require('./field-validation');

/** Blueprint library keyed by normalized name fragments. Components must exist in catalog. */
const BLUEPRINTS = [
  {
    match: [/newsletter/i],
    title: 'Newsletter',
    steps: [
      {
        component: 'InputField',
        label: 'Email',
        placeholder: 'you@example.com',
        showError: true,
        error: 'Enter a valid email',
      },
      { component: 'Button', label: 'Subscribe', variant: 'primary', size: 'medium' },
    ],
  },
  {
    match: [/log\s*in|sign\s*in/i],
    title: 'Log in',
    steps: [
      {
        component: 'InputField',
        label: 'Email',
        placeholder: 'you@example.com',
        showError: true,
        error: 'Enter a valid email',
      },
      {
        component: 'InputField',
        label: 'Password',
        placeholder: 'Password',
        showError: true,
        error: 'Password is required',
      },
      { component: 'Button', label: 'Continue', variant: 'primary', size: 'medium' },
      { component: 'TextLink', label: 'Forgot password?' },
    ],
  },
  {
    match: [/register|sign\s*up/i],
    title: 'Register',
    steps: [
      {
        component: 'InputField',
        label: 'Email',
        placeholder: 'you@example.com',
        showError: true,
        error: 'Enter a valid email',
      },
      {
        component: 'InputField',
        label: 'Password',
        placeholder: 'Password',
        showError: true,
        error: 'Password is required',
      },
      { component: 'CheckboxField', label: 'I agree to the terms' },
      { component: 'Button', label: 'Register', variant: 'primary', size: 'medium' },
    ],
  },
  {
    match: [/contact/i],
    title: 'Contact',
    steps: [
      {
        component: 'InputField',
        label: 'Name',
        placeholder: 'Your name',
        showError: true,
        error: 'Name is required',
      },
      {
        component: 'InputField',
        label: 'Email',
        placeholder: 'you@example.com',
        showError: true,
        error: 'Enter a valid email',
      },
      {
        component: 'TextareaField',
        label: 'Message',
        placeholder: 'How can we help?',
        showError: true,
        error: 'Message is required',
      },
      { component: 'Button', label: 'Send', variant: 'primary', size: 'medium' },
    ],
  },
  {
    match: [/shipping/i],
    title: 'Shipping',
    steps: [
      {
        component: 'InputField',
        label: 'Address',
        placeholder: 'Street address',
        showError: true,
        error: 'Address is required',
      },
      {
        component: 'InputField',
        label: 'City',
        placeholder: 'City',
        showError: true,
        error: 'City is required',
      },
      {
        component: 'SelectField',
        label: 'Country',
        placeholder: 'Select country',
        showError: true,
        error: 'Select a country',
      },
      { component: 'Button', label: 'Continue', variant: 'primary', size: 'medium' },
    ],
  },
  {
    match: [/forgot\s*password/i],
    title: 'Forgot password',
    steps: [
      {
        component: 'InputField',
        label: 'Email',
        placeholder: 'you@example.com',
        showError: true,
        error: 'Enter a valid email',
      },
      { component: 'Button', label: 'Reset password', variant: 'primary', size: 'medium' },
    ],
  },
  {
    match: [/hero.*action|actions/i],
    title: 'Hero actions',
    steps: [
      { component: 'Text', text: 'Hero', variant: 'h2', _primitive: true },
      { component: 'Button', label: 'Primary', variant: 'primary', size: 'medium' },
      { component: 'Button', label: 'Secondary', variant: 'neutral', size: 'medium' },
    ],
  },
  {
    match: [/hero/i],
    title: 'Hero',
    steps: [
      { component: 'Text', text: 'Hero', variant: 'h2', _primitive: true },
      { component: 'Button', label: 'Get started', variant: 'primary', size: 'medium' },
    ],
  },
  {
    match: [/card\s*grid|card/i],
    title: 'Card',
    steps: [{ component: 'Card', heading: 'Feature', body: 'Short supporting copy.', variant: 'stroke' }],
  },
  {
    match: [/header|chrome/i],
    title: 'Header',
    steps: [{ component: 'Header', brand: 'Brand' }],
  },
  {
    match: [/footer/i],
    title: 'Footer',
    steps: [{ component: 'Footer' }],
  },
  {
    match: [/search/i],
    title: 'Search',
    steps: [{ component: 'Search', placeholder: 'Search' }],
  },
  {
    match: [/nav/i],
    title: 'Navigation',
    steps: [{ component: 'Navigation', direction: 'row' }],
  },
  {
    match: [/accordion|page accordion/i],
    title: 'Accordion',
    steps: [{ component: 'Accordion' }],
  },
  {
    match: [/panel/i],
    title: 'Panel',
    steps: [
      { component: 'Card', heading: 'Panel', body: 'Content panel from the design system.', variant: 'stroke' },
      { component: 'Button', label: 'Learn more', variant: 'subtle', size: 'medium' },
    ],
  },
];

function areaFlowKind(area) {
  const id = String(area?.id || '').toLowerCase();
  const kind = String(area?.kind || '').toLowerCase();
  if (id === 'recipes' || kind === 'recipes') return 'recipes';
  if (id === 'patterns' || kind === 'patterns') return 'patterns';
  // Some packs label pattern areas as "catalog" — treat by id/name.
  if (id.includes('recipe') || kind.includes('recipe')) return 'recipes';
  if (id.includes('pattern') || kind.includes('pattern')) return 'patterns';
  return null;
}

function listFlows(profile) {
  const flows = [];
  for (const area of profile?.areas || []) {
    const flowKind = areaFlowKind(area);
    if (!flowKind) continue;
    for (const surface of area.surfaces || []) {
      flows.push({
        id: `${area.id}:${surface.name}`,
        areaId: area.id,
        kind: flowKind,
        name: surface.name,
        storybookTitle: surface.storybookTitle || null,
        nodeId: surface.nodeId || null,
      });
    }
  }
  return flows;
}

function findBlueprint(flow) {
  const hay = `${flow.name || ''} ${flow.storybookTitle || ''}`;
  return matchBlueprint(hay);
}

/** Match a free-text prompt or flow name against deterministic blueprints. */
function matchBlueprint(haystack) {
  const hay = String(haystack || '');
  for (const bp of BLUEPRINTS) {
    if (bp.match.some((re) => re.test(hay))) return bp;
  }
  return null;
}

function sanitizeStepProps(catalog, step) {
  if (step._primitive || step.component === 'Text' || step.component === 'Column') {
    const { _primitive, ...rest } = step;
    return rest;
  }
  const schema = catalog.components?.[step.component];
  if (!schema) return null;
  const allowed = new Set(Object.keys(schema.properties || {}));
  const cleaned = { component: step.component };
  for (const [k, v] of Object.entries(step)) {
    if (k === 'component' || k === '_primitive') continue;
    if (allowed.has(k)) cleaned[k] = v;
  }
  return cleaned;
}

function filterStepsToCatalog(catalog, steps) {
  const out = [];
  for (const step of steps) {
    const cleaned = sanitizeStepProps(catalog, step);
    if (cleaned) out.push(cleaned);
  }
  return out;
}

/**
 * Compose a validated A2UI recipe for a flow item.
 */
function composeFlowRecipe(catalog, flow) {
  if (!catalog?.catalogId) {
    return { ok: false, errors: ['No catalog loaded.'], messages: [], flow };
  }
  const bp = findBlueprint(flow);
  if (!bp) {
    return {
      ok: false,
      errors: [
        `No deterministic blueprint for “${flow.name}”.`,
        flow.storybookTitle
          ? `Try the Storybook preview host for ${flow.storybookTitle}.`
          : 'Add a blueprint or switch preview.host to storybook for this pack.',
      ],
      messages: [],
      flow,
      blueprint: null,
    };
  }

  const steps = filterStepsToCatalog(catalog, bp.steps);
  if (!steps.length) {
    return {
      ok: false,
      errors: [
        `“${flow.name}” needs components that aren’t in this catalog yet.`,
      ],
      messages: [],
      flow,
      blueprint: bp.title,
    };
  }

  const surfaceId = `flow-${String(flow.id || flow.name).replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  const childIds = [];
  const components = [
    {
      id: 'root',
      component: 'Column',
      gap: 'md',
      children: [],
    },
  ];

  steps.forEach((step, i) => {
    const id = `f${i}`;
    childIds.push(id);
    const { _primitive, ...rest } = applyFieldValidation(catalog, step, { force: true });
    components.push({ id, ...rest });
  });
  components[0].children = childIds;

  const messages = [
    { version: 'v1.0', createSurface: { surfaceId, catalogId: catalog.catalogId } },
    { version: 'v1.0', updateComponents: { surfaceId, components } },
    {
      version: 'v1.0',
      updateDataModel: {
        surfaceId,
        path: '/',
        value: { flowId: flow.id, name: flow.name, kind: flow.kind },
      },
    },
  ];

  const check = validateRecipe(catalog, messages);
  return {
    ok: check.ok,
    errors: check.errors,
    messages,
    flow,
    blueprint: bp.title,
    surfaceId,
  };
}

module.exports = {
  listFlows,
  composeFlowRecipe,
  findBlueprint,
  matchBlueprint,
  filterStepsToCatalog,
  sanitizeStepProps,
  BLUEPRINTS,
};
