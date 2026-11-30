/**
 * Catalog-bound recipe writer: optional LLM + heuristic fallback.
 * Always validate; never return unvalidated messages to the UI.
 */
const { validateRecipe } = require('./validate-recipe');
const { applyFieldValidation, applyValidationToMessages } = require('./field-validation');
const {
  matchBlueprint,
  filterStepsToCatalog,
} = require('./flow-runner');

function catalogComponentNames(catalog) {
  return Object.keys(catalog.components || {}).filter((name) => {
    const meta = catalog.components[name]['x-contract'];
    return !meta?.layoutPrimitive;
  });
}

function defaultPropsFor(catalog, name, prompt) {
  const meta = catalog.components[name]?.['x-contract'];
  const props = {};
  for (const p of meta?.playgroundProps || []) {
    if (p.values?.length) props[p.name] = p.values[0];
    else if (p.type === 'boolean') props[p.name] = false;
    else if (p.name === 'label') props[p.name] = labelFor(name, prompt);
    else if (p.name === 'text' || p.name === 'placeholder') {
      props[p.name] = placeholderFor(name, prompt);
    }
  }
  // Contracts sometimes omit interactive props from Figma playground axes;
  // still seed useful defaults when the schema allows them.
  if (name === 'Pagination') {
    if (catalog.components.Pagination?.properties?.current && props.current == null) {
      props.current = 1;
    }
    if (catalog.components.Pagination?.properties?.total && props.total == null) {
      props.total = 5;
    }
  }
  if (name === 'Card' && /carousel|slideshow/i.test(String(prompt || ''))) {
    if (props.heading == null) props.heading = 'Slide';
    if (props.body == null) props.body = 'Carousel slide content from your design system.';
  }
  // Prefer the visually complete state for choice controls in previews.
  if (name === 'CheckboxField' && props.valueType === 'unchecked') {
    props.valueType = 'checked';
  }
  if (name === 'RadioField' && props.valueType === 'unchecked') {
    props.valueType = 'checked';
  }
  if (name === 'SwitchField' && props.valueType === 'unchecked') {
    props.valueType = 'checked';
  }
  return props;
}

function labelFor(name, prompt) {
  const n = name.toLowerCase();
  const p = String(prompt || '');
  const quoted = p.match(/["“']([^"”']{1,40})["”']/);
  if (n.includes('button') && quoted) return quoted[1];
  if (/subscribe/i.test(p) && n.includes('button')) return 'Subscribe';
  if (/continue/i.test(p) && n.includes('button')) return 'Continue';
  if (/save/i.test(p) && n.includes('button')) return 'Save';
  if (/sign\s*up/i.test(p) && n.includes('button')) return 'Sign up';
  if (/sign\s*in|log\s*in/i.test(p) && n.includes('button')) return 'Continue';
  if (n.includes('button')) return 'Continue';
  if (n.includes('link')) return 'Learn more';
  if (n.includes('header')) return 'Header';
  if (n.includes('input') && /email/i.test(p)) return 'Email';
  if (n.includes('input') && /password/i.test(p)) return 'Password';
  return name.replace(/([a-z])([A-Z])/g, '$1 $2');
}

function placeholderFor(name, prompt) {
  const n = name.toLowerCase();
  const p = String(prompt || '');
  if (/email/i.test(p) || n.includes('email')) return 'you@example.com';
  if (/password/i.test(p)) return 'Password';
  if (n.includes('search') || /search/i.test(p)) return 'Search';
  if (n.includes('textarea')) return 'Tell us more';
  if (n.includes('input')) return 'Enter value';
  return '';
}

function scoreComponent(name, promptLower) {
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let score = 0;
  for (const w of words) {
    if (w.length < 3) continue;
    if (promptLower.includes(w)) score += w.length > 5 ? 4 : 2;
  }
  // Exact-ish name boosts
  if (
    name === 'InputField' &&
    /email|password|newsletter|login|sign\s*in|text\s*field|input|form|field/i.test(promptLower)
  ) {
    score += 10;
  }
  if (name === 'Button' && /button|subscribe|continue|save|submit|send|sign|primary|secondary/i.test(promptLower)) {
    score += 8;
  }
  if (name === 'SwitchField' && /switch|toggle|settings/i.test(promptLower)) score += 10;
  if (name === 'Search' && /search/i.test(promptLower)) score += 10;
  if (name === 'Header' && /header|nav|page header/i.test(promptLower)) score += 8;
  if (name === 'Navigation' && /nav|menu|links/i.test(promptLower)) score += 8;
  if (name === 'Card' && /card|feature/i.test(promptLower)) score += 10;
  if (name === 'Pagination' && /paginat|page\s*control|carousel|slideshow|pager/i.test(promptLower)) {
    score += 12;
  }
  if (name === 'Card' && /carousel|slideshow/i.test(promptLower)) score += 8;
  if (name === 'Image' && /carousel|slideshow|slide/i.test(promptLower)) score += 6;

  // Intent hints (narrow) — do NOT auto-add Checkbox unless asked
  const hints = [
    [/sign\s*up|register|newsletter|email/, /^InputField$|^Button$/],
    [/log\s*in|sign\s*in|password|text\s*field/, /^InputField$|^Button$/],
    [/settings|preferenc|toggle|switch/, /^SwitchField$|^Button$/],
    [/search/, /^Search$|^Header$/],
    [/nav|menu|header/, /^Header$|^Navigation$|^Search$/],
    [/card|feature/, /^Card$/],
    [/dialog|modal/, /^Dialog$/],
    [/notif|alert/, /^Notification$/],
    [/checkbox|terms|agree/, /^CheckboxField$/],
  ];
  for (const [rePrompt, reComp] of hints) {
    if (rePrompt.test(promptLower) && reComp.test(name)) score += 4;
  }

  // Penalize cousins unless explicitly requested
  if (/Danger/.test(name) && !/danger|delete|remove|destroy/i.test(promptLower)) score -= 8;
  if (/Group/.test(name) && !/group/i.test(promptLower)) score -= 6;
  if (/IconButton/.test(name) && !/icon/i.test(promptLower)) score -= 6;
  if (/Date/.test(name) && !/date|calendar|birth|dob/i.test(promptLower)) score -= 8;
  if (/Checkbox/.test(name) && !/checkbox|terms|agree|opt[\s-]?in/i.test(promptLower)) score -= 10;
  if (/TextLink/.test(name) && !/link|forgot|learn\s*more/i.test(promptLower)) score -= 8;
  return score;
}

function buttonVariantFor(phrase, catalog) {
  const enums = catalog.components?.Button?.properties?.variant?.enum || ['primary', 'neutral', 'subtle'];
  const p = String(phrase || '').toLowerCase();
  const pick = (want, ...alts) => {
    for (const v of [want, ...alts]) {
      if (enums.includes(v)) return v;
    }
    return enums[0];
  };
  if (/primary|main|submit|continue|sign|log\s*in|subscribe|send|save/i.test(p)) return pick('primary');
  if (/secondary|cancel|back|neutral/i.test(p)) return pick('neutral', 'subtle', 'primary');
  if (/tertiary|subtle|ghost|text\s*button|link\s*button/i.test(p)) return pick('subtle', 'neutral', 'primary');
  if (/danger|delete|remove|destroy/i.test(p)) {
    if (catalog.components?.ButtonDanger) return null; // signal danger component
    return pick('primary');
  }
  return pick('primary');
}

function hasComponent(catalog, name) {
  return Boolean(catalog?.components?.[name] && !catalog.components[name]['x-contract']?.layoutPrimitive);
}

/**
 * Parse explicit control phrases from NL into ordered catalog steps.
 * e.g. "text field, a primary button and a secondary button"
 */
function parseExplicitSteps(catalog, prompt) {
  const text = String(prompt || '');
  const lower = text.toLowerCase();
  const steps = [];
  const push = (step) => {
    if (!step?.component || !hasComponent(catalog, step.component)) return;
    steps.push(step);
  };

  // Fields mentioned by name / role
  const fieldPatterns = [
    [/password\s*(field|input|box)?/i, { component: 'InputField', label: 'Password', placeholder: 'Password' }],
    [/email\s*(field|input|box|address)?/i, { component: 'InputField', label: 'Email', placeholder: 'you@example.com' }],
    [/user\s*name|username/i, { component: 'InputField', label: 'Username', placeholder: 'Username' }],
    [/phone|mobile/i, { component: 'InputField', label: 'Phone', placeholder: 'Phone number' }],
    [/message|comment|notes?/i, { component: 'TextareaField', label: 'Message', placeholder: 'Tell us more' }],
    [/text\s*area|textarea/i, { component: 'TextareaField', label: 'Message', placeholder: 'Tell us more' }],
    [/text\s*field|text\s*box|input\s*field|\binput\b|text\s*input/i, { component: 'InputField', label: 'Email', placeholder: 'you@example.com' }],
    [/search(\s*field|\s*box|\s*bar)?/i, { component: 'Search', placeholder: 'Search' }],
    [/checkbox|check\s*box/i, { component: 'CheckboxField', label: 'I agree to the terms' }],
    [/switch|toggle/i, { component: 'SwitchField', label: 'Notifications' }],
    [/radio/i, { component: 'RadioField', label: 'Option' }],
    [/select|dropdown/i, { component: 'SelectField', label: 'Select' }],
    [/date\s*(picker|field|input)?/i, { component: 'DateInputField', label: 'Date' }],
  ];

  // Walk the prompt left-to-right so order matches what the user listed.
  const hits = [];
  for (const [re, proto] of fieldPatterns) {
    const m = re.exec(text);
    if (m) hits.push({ index: m.index, step: { ...proto } });
  }

  // Buttons — allow multiple (primary + secondary)
  const buttonRe =
    /\b((?:primary|secondary|tertiary|neutral|subtle|danger|cancel|submit|continue)?\s*)(button)s?\b/gi;
  let bm;
  while ((bm = buttonRe.exec(text))) {
    const phrase = `${bm[1] || ''} ${bm[2]}`.trim();
    const danger = /danger|delete/i.test(phrase) && hasComponent(catalog, 'ButtonDanger');
    if (danger) {
      hits.push({
        index: bm.index,
        step: { component: 'ButtonDanger', label: 'Delete', variant: 'primary', size: 'medium' },
      });
      continue;
    }
    const variant = buttonVariantFor(phrase || 'primary', catalog) || 'primary';
    let label = 'Continue';
    if (/secondary|cancel|back/i.test(phrase)) label = 'Cancel';
    else if (/subscribe/i.test(lower)) label = 'Subscribe';
    else if (/sign\s*up|register/i.test(lower)) label = 'Sign up';
    else if (/log\s*in|sign\s*in/i.test(lower)) label = 'Log in';
    else if (/send/i.test(lower)) label = 'Send';
    else if (/save/i.test(lower)) label = 'Save';
    else if (/primary|submit|continue/i.test(phrase)) label = /log\s*in|sign\s*in/i.test(lower) ? 'Log in' : 'Continue';
    hits.push({
      index: bm.index,
      step: { component: 'Button', label, variant, size: 'medium' },
    });
  }

  hits.sort((a, b) => a.index - b.index);

  // Dedup identical field prototypes that matched overlapping synonyms (text field + email)
  const seenFieldKeys = new Set();
  for (const h of hits) {
    const key =
      h.step.component === 'Button' || h.step.component === 'ButtonDanger'
        ? `btn:${h.step.variant}:${h.step.label}`
        : `${h.step.component}:${h.step.label || h.step.placeholder || ''}`;
    // Allow two buttons; collapse duplicate InputField synonyms unless labels differ
    if (h.step.component === 'InputField' || h.step.component === 'TextareaField') {
      const fieldKey = `${h.step.component}:${h.step.label}`;
      if (seenFieldKeys.has(fieldKey)) continue;
      // If we already have an InputField and this is the generic "text field" after email, skip
      if (
        h.step.component === 'InputField' &&
        seenFieldKeys.has('InputField:*') &&
        /email|password|username|phone/i.test(String(h.step.label)) === false &&
        hits.some((x) => x.step.component === 'InputField' && x.step.label !== h.step.label)
      ) {
        // keep specific ones; skip later generic only if a specific exists earlier
      }
      seenFieldKeys.add(fieldKey);
      seenFieldKeys.add('InputField:*');
    } else if (seenFieldKeys.has(key) && h.step.component !== 'Button') {
      continue;
    } else {
      seenFieldKeys.add(key);
    }
    push(h.step);
  }

  // Login + single text field → label Email when not specified otherwise
  if (/log\s*in|sign\s*in/i.test(lower)) {
    for (const s of steps) {
      if (s.component === 'InputField' && (!s.label || s.label === 'Input Field' || s.label === 'Email')) {
        s.label = 'Email';
        s.placeholder = s.placeholder || 'you@example.com';
      }
    }
  }

  return steps;
}

/**
 * Build catalog steps from natural language. Prefers explicit control lists,
 * then blueprints, then a tight score-based fallback — never invents extras.
 */
function planStepsFromPrompt(catalog, prompt) {
  const text = String(prompt || '').trim();
  if (!text) return [];

  const explicit = parseExplicitSteps(catalog, text);
  // Enough structure when the user listed controls (field + button(s), etc.)
  const explicitButtons = explicit.filter((s) => /Button/i.test(s.component)).length;
  const explicitFields = explicit.filter((s) => /Field$|Search|^Input/i.test(s.component)).length;
  if (explicit.length >= 2 || (explicitFields >= 1 && explicitButtons >= 1) || explicitButtons >= 2) {
    return filterStepsToCatalog(catalog, explicit);
  }

  const bp = matchBlueprint(text);
  if (bp) {
    const fromBp = filterStepsToCatalog(catalog, bp.steps);
    if (fromBp.length) {
      // If user also named a secondary button, ensure both primary + secondary exist
      if (/secondary\s+button/i.test(text) && hasComponent(catalog, 'Button')) {
        const buttons = fromBp.filter((s) => s.component === 'Button');
        if (buttons.length === 1) {
          fromBp.push({
            component: 'Button',
            label: 'Cancel',
            variant: buttonVariantFor('secondary', catalog),
            size: 'medium',
          });
        } else if (buttons.length >= 2) {
          buttons[0].variant = buttonVariantFor('primary', catalog);
          buttons[1].variant = buttonVariantFor('secondary', catalog);
          if (!/cancel|back|secondary/i.test(String(buttons[1].label || ''))) {
            buttons[1].label = 'Cancel';
          }
        }
      }
      return fromBp;
    }
  }

  // Field-list forms: "name, email, phone and a message"
  const listed = extractListedFields(catalog, text);
  if (listed.length >= 2) {
    const withBtn = [...listed];
    if (hasComponent(catalog, 'Button') && !withBtn.some((s) => s.component === 'Button')) {
      withBtn.push({
        component: 'Button',
        label: /contact|message/i.test(text) ? 'Send' : 'Continue',
        variant: 'primary',
        size: 'medium',
      });
    }
    return filterStepsToCatalog(catalog, withBtn);
  }

  if (explicit.length) return filterStepsToCatalog(catalog, explicit);

  // Tight fallback: top matches only, no junk cousins
  const names = pickComponents(catalog, text, 3);
  return filterStepsToCatalog(
    catalog,
    names.map((name) => ({ component: name, ...defaultPropsFor(catalog, name, text) }))
  );
}

function extractListedFields(catalog, prompt) {
  const text = String(prompt || '');
  const m = text.match(
    /(?:collect|with|using|fields?:|form(?:\s+with)?|include[sd]?)\s+(.+?)(?:\.|$)/i
  );
  const blob = m ? m[1] : text;
  const parts = blob
    .split(/,|\/|\band\b|&/i)
    .map((s) => s.replace(/\ba\b|\ban\b|\bthe\b/gi, '').trim())
    .filter((s) => s.length > 1 && s.length < 40);
  const steps = [];
  for (const part of parts) {
    const p = part.toLowerCase();
    if (/button|submit|primary|secondary/.test(p)) continue;
    if (/message|comment|note/.test(p) && hasComponent(catalog, 'TextareaField')) {
      steps.push({ component: 'TextareaField', label: 'Message', placeholder: 'Tell us more' });
    } else if (/email/.test(p) && hasComponent(catalog, 'InputField')) {
      steps.push({ component: 'InputField', label: 'Email', placeholder: 'you@example.com' });
    } else if (/password/.test(p) && hasComponent(catalog, 'InputField')) {
      steps.push({ component: 'InputField', label: 'Password', placeholder: 'Password' });
    } else if (/phone|mobile|tel/.test(p) && hasComponent(catalog, 'InputField')) {
      steps.push({ component: 'InputField', label: 'Phone', placeholder: 'Phone number' });
    } else if (/name/.test(p) && hasComponent(catalog, 'InputField')) {
      steps.push({ component: 'InputField', label: 'Name', placeholder: 'Your name' });
    } else if (/address/.test(p) && hasComponent(catalog, 'InputField')) {
      steps.push({ component: 'InputField', label: 'Address', placeholder: 'Street address' });
    }
  }
  return steps;
}

function pickComponents(catalog, prompt, limit = 4) {
  const names = catalogComponentNames(catalog);
  const promptLower = String(prompt || '').toLowerCase();
  const ranked = names
    .map((name) => ({ name, score: scoreComponent(name, promptLower) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  let chosen = ranked.slice(0, limit).map((x) => x.name);

  if (!chosen.length) {
    const prefer = ['InputField', 'Button', 'Card', 'TextLink', 'Header'];
    chosen = prefer.filter((n) => names.includes(n)).slice(0, 3);
    if (!chosen.length) chosen = names.slice(0, Math.min(3, names.length));
  }

  if (
    /button|submit|save|continue|sign|send|subscribe|primary|secondary/i.test(promptLower) &&
    names.includes('Button') &&
    !chosen.includes('Button')
  ) {
    chosen.push('Button');
  }
  if (
    /email|password|newsletter|login|sign\s*in|text\s*field|input|form/i.test(promptLower) &&
    names.includes('InputField') &&
    !chosen.includes('InputField')
  ) {
    chosen.unshift('InputField');
  }

  // Carousel isn't a contracted component in most packs — approximate with slide + pager.
  if (/carousel|slideshow/i.test(promptLower)) {
    const approx = [];
    if (names.includes('Card')) approx.push('Card');
    else if (names.includes('Image')) approx.push('Image');
    if (names.includes('Pagination')) approx.push('Pagination');
    if (approx.length) chosen = [...approx, ...chosen.filter((n) => !approx.includes(n))];
  }

  // Drop junk that scoring may still leak
  chosen = chosen.filter((n) => {
    if (n === 'CheckboxField' && !/checkbox|terms|agree|opt[\s-]?in/i.test(promptLower)) return false;
    if (n === 'TextLink' && !/link|forgot|learn\s*more/i.test(promptLower)) return false;
    return true;
  });

  return [...new Set(chosen)].slice(0, limit);
}

function buildMessagesFromSteps(catalog, prompt, steps, surfaceId) {
  const id = surfaceId || `gen-${Date.now().toString(36)}`;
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
    const nodeId = `c${i}`;
    childIds.push(nodeId);
    const base = {
      ...defaultPropsFor(catalog, step.component, prompt),
      ...step,
    };
    const seeded = applyFieldValidation(catalog, base, { force: true });
    const { component, ...rest } = seeded;
    // Keep only catalog-allowed props
    const allowed = new Set(Object.keys(catalog.components?.[component]?.properties || {}));
    const cleaned = { id: nodeId, component };
    for (const [k, v] of Object.entries(rest)) {
      if (allowed.has(k) || k === 'children') cleaned[k] = v;
    }
    components.push(cleaned);
  });

  components[0].children = childIds;

  return [
    {
      version: 'v1.0',
      createSurface: { surfaceId: id, catalogId: catalog.catalogId },
    },
    {
      version: 'v1.0',
      updateComponents: { surfaceId: id, components },
    },
    {
      version: 'v1.0',
      updateDataModel: {
        surfaceId: id,
        path: '/',
        value: { prompt, components: steps.map((s) => s.component) },
      },
    },
  ];
}

function buildMessages(catalog, prompt, componentNames) {
  const steps = componentNames.map((name) => ({
    component: name,
    ...defaultPropsFor(catalog, name, prompt),
  }));
  return buildMessagesFromSteps(catalog, prompt, steps);
}

function surfaceIdFromMessages(messages) {
  for (const msg of messages || []) {
    if (msg?.createSurface?.surfaceId) return msg.createSurface.surfaceId;
    if (msg?.updateComponents?.surfaceId) return msg.updateComponents.surfaceId;
  }
  return null;
}

/** Replace the prior surface's components with new steps — same surface id, no append. */
function replaceSurfaceSteps(catalog, priorMessages, prompt, steps) {
  const sid = surfaceIdFromMessages(priorMessages) || `gen-${Date.now().toString(36)}`;
  return buildMessagesFromSteps(catalog, prompt, steps, sid);
}

function titleFromPrompt(prompt) {
  const t = String(prompt || '').trim().replace(/\s+/g, ' ');
  if (!t) return 'Generated experience';
  return t.length > 72 ? `${t.slice(0, 69)}…` : t;
}

function extractJsonBlock(text) {
  const raw = String(text || '').trim();
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1].trim() : raw;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return JSON.parse(body.slice(start, end + 1));
  }
  // array of messages
  const a0 = body.indexOf('[');
  const a1 = body.lastIndexOf(']');
  if (a0 >= 0 && a1 > a0) {
    return { messages: JSON.parse(body.slice(a0, a1 + 1)) };
  }
  throw new Error('Model did not return JSON');
}

function catalogDigest(catalog) {
  const lines = [];
  for (const name of catalogComponentNames(catalog)) {
    const meta = catalog.components[name]['x-contract'] || {};
    const props = (meta.playgroundProps || [])
      .map((p) => {
        if (p.values?.length) return `${p.name}: ${p.values.join('|')}`;
        return `${p.name}: ${p.type || 'string'}`;
      })
      .join(', ');
    lines.push(`- ${name}${props ? ` { ${props} }` : ''}`);
  }
  return lines.join('\n');
}

async function callOpenAiCompatible({ apiKey, baseUrl, model, system, user }) {
  const url = `${(baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`LLM HTTP ${res.status}: ${errText.slice(0, 240)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

async function callAnthropic({ apiKey, model, system, user }) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: model || 'claude-sonnet-4-20250514',
      max_tokens: 4096,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`LLM HTTP ${res.status}: ${errText.slice(0, 240)}`);
  }
  const data = await res.json();
  const parts = data.content || [];
  return parts.map((p) => p.text || '').join('\n');
}

function buildAgentPrompt(catalog, prompt, validationErrors, refineCtx) {
  const system = [
    'You generate A2UI v1.0 UI recipes for a design-system catalog.',
    'ONLY use component names listed below. Do not invent components or props.',
    'Enum props must use listed values. Prefer a Column root with children ids.',
    'Keep layouts simple and useful. Do NOT add a descriptive Text headline that restates the user prompt or refinement — preview should show only the requested components.',
    'When refining an existing recipe: UPDATE or REPLACE components in the existing surface. Do NOT append a second form on top of the first. Do NOT duplicate fields/buttons unless the user explicitly asks to add another.',
    'If the user re-describes the layout (e.g. “use a text field, primary button, and secondary button”), rebuild the root Column children to match — same surfaceId — rather than stacking extras.',
    'Map “secondary button” to Button with variant neutral (or subtle) when primary/neutral/subtle are the catalog enums — never invent a SecondaryButton component.',
    '“Text field” / “input” map to InputField. Prefer the fewest catalog components that satisfy the request.',
    'Field validation / required / error states: set showError and error (and optional description/showDescription) on the existing InputField/TextareaField/SelectField — never insert a duplicate field.',
    'Return ONLY JSON: { "messages": [ ...A2UI messages... ] }',
    '',
    `catalogId: ${catalog.catalogId}`,
    'Components:',
    catalogDigest(catalog),
  ].join('\n');

  let user = `User request:\n${prompt}`;
  if (refineCtx?.priorPrompt) {
    user =
      `Original request:\n${refineCtx.priorPrompt}\n\n` +
      `Refinement (apply this change IN PLACE on the previous recipe; do not duplicate existing fields/buttons):\n${prompt}`;
  }
  if (refineCtx?.priorMessages?.length) {
    user += `\n\nPrevious validated recipe JSON (revise it in place):\n${JSON.stringify(refineCtx.priorMessages).slice(0, 6000)}`;
  }
  if (validationErrors?.length) {
    user += `\n\nPrevious recipe failed validation. Fix these errors:\n- ${validationErrors.join(
      '\n- '
    )}`;
  }
  return { system, user };
}

function cloneMessages(messages) {
  return JSON.parse(JSON.stringify(messages || []));
}

function eachUpdateComponents(messages, fn) {
  for (const msg of messages || []) {
    const list = msg?.updateComponents?.components;
    if (Array.isArray(list)) fn(list, msg);
  }
}

function isFieldComponent(name) {
  return /^(Input|Textarea|Select|DateInput|DatePicker)Field$/i.test(String(name || ''));
}

function subjectNodes(components) {
  return (components || []).filter(
    (n) =>
      n &&
      n.component &&
      n.component !== 'Column' &&
      n.component !== 'Text' &&
      n.id !== 'root' &&
      n.id !== 'heading' &&
      n.id !== 'title'
  );
}

function pickButton(subjects, text) {
  const buttons = subjects.filter((n) => /Button/i.test(n.component));
  if (!buttons.length) return null;
  if (/secondary|cancel|second|neutral/i.test(text) && buttons.length > 1) return buttons[1];
  if (/primary|main|first|submit|continue|log\s*in|sign/i.test(text)) return buttons[0];
  if (/secondary|cancel/i.test(text)) return buttons[buttons.length - 1];
  return buttons[0];
}

function stepsFromMessages(messages) {
  const steps = [];
  eachUpdateComponents(messages, (components) => {
    for (const n of subjectNodes(components)) {
      const { id, ...rest } = n;
      steps.push(rest);
    }
  });
  return steps;
}

/**
 * Take an LLM (or any) refine draft and force it onto the prior surface id —
 * subjects are replaced, never concatenated with the old list.
 */
function rebaseRefineOntoPrior(catalog, priorMessages, draftMessages, prompt) {
  const steps = stepsFromMessages(draftMessages);
  if (!steps.length) return null;
  return replaceSurfaceSteps(catalog, priorMessages, prompt, steps);
}

function removeSubjectsByRefine(components, text) {
  const subjects = subjectNodes(components);
  if (!subjects.length) return false;
  const drop = new Set();

  if (/secondary\s+button|cancel\s+button|second\s+button/i.test(text)) {
    const buttons = subjects.filter((n) => n.component === 'Button');
    if (buttons.length > 1) drop.add(buttons[1].id);
    else if (buttons.length === 1 && /neutral|subtle/i.test(String(buttons[0].variant || ''))) {
      drop.add(buttons[0].id);
    }
  } else if (/primary\s+button/i.test(text) && /remove|delete|drop|without/i.test(text)) {
    const buttons = subjects.filter((n) => n.component === 'Button');
    if (buttons[0]) drop.add(buttons[0].id);
  } else if (/remove|delete|drop|without/i.test(text) && /button/i.test(text)) {
    const btn = pickButton(subjects, text);
    if (btn) drop.add(btn.id);
  }

  if (/remove|delete|drop|without/i.test(text)) {
    if (/checkbox/i.test(text)) {
      subjects.filter((n) => /Checkbox/i.test(n.component)).forEach((n) => drop.add(n.id));
    }
    if (/link/i.test(text)) {
      subjects.filter((n) => /TextLink/i.test(n.component)).forEach((n) => drop.add(n.id));
    }
    if (/password/i.test(text)) {
      subjects
        .filter((n) => /password/i.test(String(n.label || n.placeholder || '')))
        .forEach((n) => drop.add(n.id));
    }
  }

  if (!drop.size) return false;

  for (let i = components.length - 1; i >= 0; i--) {
    if (drop.has(components[i].id)) components.splice(i, 1);
  }
  for (const c of components) {
    if (c.component === 'Column' && Array.isArray(c.children)) {
      c.children = c.children.filter((id) => !drop.has(id));
    }
  }
  return true;
}

/**
 * Prefer patching the prior recipe in place (validation, labels, variants,
 * removals, or a re-described control list). Never appends a second surface.
 */
function refineHeuristic(catalog, priorMessages, refineText) {
  if (!Array.isArray(priorMessages) || !priorMessages.length) {
    return { handled: false, messages: [] };
  }
  const text = String(refineText || '').trim();
  if (!text) return { handled: false, messages: [] };

  const wantsRemove = /\b(remove|delete|drop|without)\b/i.test(text);
  const wantsAddControl =
    /\badd\s+(a\s+|an\s+|another\s+|one\s+)?/i.test(text) &&
    !/\b(add\s+required|add\s+validation|add\s+error|add\s+description)\b/i.test(text);
  const isLabelTweak =
    /\b(say|rename|relabel|label|call\s+it|titled?)\b/i.test(text) ||
    /\b(change|make|set)\b.*\b(button|field|label)\b.*\bto\b/i.test(text);
  const isVariantTweak =
    !wantsRemove &&
    !/\bto\s+["']?[A-Za-z]/.test(text) && // "change button to Cancel" is a label, not variant
    /\b(make|set|change)\b.*\b(primary|secondary|tertiary|neutral|subtle)\b/i.test(text) &&
    /button/i.test(text) &&
    !/\b(replace|rebuild|using|instead|text\s*field|and\s+a)\b/i.test(text);
  const explicitForRefine = parseExplicitSteps(catalog, text);
  const looksLikeRebuild =
    !wantsAddControl &&
    !wantsRemove &&
    !isLabelTweak &&
    !isVariantTweak &&
    (/replace\b|rebuild\b|instead\s+of|change\s+(it|this|the\s+(form|preview|layout))\s+to|make\s+it\s+(a|into)\b|using\s+a\b|just\s+(an?|one)\b/i.test(
      text
    ) ||
      (explicitForRefine.length >= 2 &&
        /\b(field|button|input|checkbox|toggle|and|,)\b/i.test(text)));

  if (looksLikeRebuild) {
    const steps = planStepsFromPrompt(catalog, text);
    if (steps.length) {
      return {
        handled: true,
        messages: replaceSurfaceSteps(catalog, priorMessages, text, steps),
      };
    }
  }

  // Explicit "add a password field" / "add a checkbox" — append onto existing subjects.
  if (wantsAddControl && explicitForRefine.length) {
    const priorSteps = stepsFromMessages(priorMessages);
    return {
      handled: true,
      messages: replaceSurfaceSteps(catalog, priorMessages, text, [
        ...priorSteps,
        ...explicitForRefine,
      ]),
    };
  }

  const messages = cloneMessages(priorMessages);
  let touched = false;
  const wantsValidation =
    /validat|required|show\s*error|error\s*message|invalid|mandatory|must\s+be\s+filled/i.test(
      text
    );
  const wantsDescription = /description|help\s*text|hint\s*text/i.test(text);
  const labelMatch =
    text.match(/(?:label|button|text|field)\s*(?:to|as|=|:)\s*["“']([^"”']{1,40})["”']/i) ||
    text.match(/\b(?:say|read|called|named)\s+["“']?([^"”'.\n]{1,40}?)["”']?\s*$/i) ||
    text.match(
      /\b(?:change|make|set|rename)\b.*?\b(?:button|field|label)\b.*?\bto\s+["“']?([^"”'.\n]{1,40}?)["”']?\s*$/i
    );
  const errorMatch = text.match(
    /error(?:\s*message)?\s*(?:to|as|=|:)?\s*["“']([^"”']{1,80})["”']/i
  );

  eachUpdateComponents(messages, (components) => {
    if (wantsRemove && removeSubjectsByRefine(components, text)) {
      touched = true;
      return;
    }

    const subjects = subjectNodes(components);
    if (!subjects.length) return;

    if (wantsValidation) {
      const emailish = subjects.find(
        (n) =>
          isFieldComponent(n.component) &&
          /email/i.test(String(n.label || n.placeholder || n.id || ''))
      );
      const anyField =
        emailish ||
        subjects.find((n) => isFieldComponent(n.component)) ||
        subjects.find((n) => /Field$/i.test(n.component));
      const target =
        /email/i.test(text)
          ? emailish || subjects.find((n) => n.component === 'InputField') || anyField
          : anyField;
      if (target && catalog.components?.[target.component]?.properties) {
        const props = catalog.components[target.component].properties;
        if (props.showError) target.showError = true;
        if (props.error) {
          target.error =
            errorMatch?.[1] ||
            (/email/i.test(String(target.label || '')) || /email/i.test(text)
              ? 'Email is required'
              : 'This field is required');
        }
        if (props.showDescription && (wantsDescription || props.description)) {
          if (wantsDescription || !target.description) {
            if (props.showDescription) target.showDescription = true;
            if (props.description && wantsDescription && !target.description) {
              target.description = 'Required';
            }
          }
        }
        touched = true;
      }
    }

    if (labelMatch) {
      const nextLabel = labelMatch[1].trim().replace(/\.$/, '');
      let target = null;
      if (/button/i.test(text)) target = pickButton(subjects, text);
      if (!target && /field|email|password|input|label/i.test(text)) {
        target =
          subjects.find(
            (n) =>
              isFieldComponent(n.component) &&
              (/email/i.test(text)
                ? /email/i.test(String(n.label || n.placeholder || ''))
                : true)
          ) || subjects.find((n) => isFieldComponent(n.component));
      }
      if (!target) {
        target =
          pickButton(subjects, text) ||
          subjects.find((n) => catalog.components?.[n.component]?.properties?.label);
      }
      if (target && catalog.components?.[target.component]?.properties?.label) {
        target.label = nextLabel;
        touched = true;
      }
    }

    // Variant-only: "make the primary button secondary" / "make the button primary"
    if (isVariantTweak && !labelMatch) {
      const want = (text.match(/\b(primary|secondary|tertiary|neutral|subtle|danger)\b/i) || [])[1];
      const target = pickButton(subjects, text);
      if (want && target?.component === 'Button' && catalog.components.Button?.properties?.variant) {
        target.variant = buttonVariantFor(want, catalog);
        touched = true;
      }
    }
  });

  if (!touched) return { handled: false, messages: [] };
  return { handled: true, messages: dedupeSubjectComponents(messages) };
}

/**
 * If a refine/LLM pass duplicated the same field/button, keep one and merge props.
 */
function dedupeSubjectComponents(messages) {
  const next = cloneMessages(messages);
  eachUpdateComponents(next, (components) => {
    const subjects = subjectNodes(components);
    const keepIds = new Set(components.map((c) => c.id));
    const byKey = new Map();
    for (const node of subjects) {
      const key = `${node.component}::${String(node.label || node.placeholder || '').toLowerCase()}`;
      if (!byKey.has(key)) {
        byKey.set(key, node);
        continue;
      }
      const primary = byKey.get(key);
      // Merge validation / descriptive props onto the first instance.
      for (const [k, v] of Object.entries(node)) {
        if (k === 'id' || k === 'component' || k === 'children') continue;
        if (v === true || (typeof v === 'string' && v && !primary[k])) {
          primary[k] = v;
        } else if (primary[k] == null && v != null && v !== false) {
          primary[k] = v;
        }
      }
      keepIds.delete(node.id);
    }
    if (keepIds.size === components.length) return;

    const filtered = components.filter(
      (c) => c.component === 'Column' || c.component === 'Text' || keepIds.has(c.id)
    );
    // Drop removed ids from Column children.
    for (const c of filtered) {
      if (c.component === 'Column' && Array.isArray(c.children)) {
        c.children = c.children.filter((id) => keepIds.has(id) || id === 'heading' || id === 'title');
      }
    }
    components.length = 0;
    components.push(...filtered);
  });
  return next;
}

function rankComponents(catalog, prompt) {
  const promptLower = String(prompt || '').toLowerCase();
  return catalogComponentNames(catalog)
    .map((name) => ({ name, score: scoreComponent(name, promptLower) }))
    .sort((a, b) => b.score - a.score);
}

function catalogCoverage(catalog, prompt) {
  const ranked = rankComponents(catalog, prompt).filter((x) => x.score > 0);
  const best = ranked[0]?.score || 0;
  const planned = planStepsFromPrompt(catalog, prompt);
  const sample = catalogComponentNames(catalog).slice(0, 8);
  return {
    best,
    ranked,
    planned,
    supported: planned.length > 0 || best >= 4,
    suggestions: sample,
  };
}

function humanizeCatalogGap(catalog, prompt) {
  const names = catalogComponentNames(catalog);
  const sample = names.slice(0, 10).join(', ');
  return [
    'This design system doesn’t have a clear match for that description.',
    names.length
      ? `Try describing something that uses components like: ${sample}${names.length > 10 ? '…' : ''}.`
      : 'No contracted components are available in the selected system yet.',
  ];
}

/**
 * Drop companion chrome titles (prompt / refine headlines) from surfaces.
 */
function stripPreviewHeadlines(messages) {
  const next = cloneMessages(messages);
  eachUpdateComponents(next, (components) => {
    const drop = new Set();
    for (const node of components) {
      if (!node || node.component !== 'Text') continue;
      // Only companion chrome titles — keep intentional Text content (e.g. flow heroes).
      if (node.id === 'heading' || node.id === 'title') {
        drop.add(node.id);
      }
    }
    if (!drop.size) return;
    for (let i = components.length - 1; i >= 0; i--) {
      if (drop.has(components[i].id)) components.splice(i, 1);
    }
    for (const c of components) {
      if (c.component === 'Column' && Array.isArray(c.children)) {
        c.children = c.children.filter((id) => !drop.has(id));
      }
    }
  });
  return next;
}

function normalizeAgentMessages(parsed, catalog) {
  let messages = parsed.messages || parsed;
  if (!Array.isArray(messages)) throw new Error('Expected messages array');
  // Ensure catalogId matches
  messages = messages.map((m) => {
    if (m.createSurface) {
      return {
        ...m,
        createSurface: { ...m.createSurface, catalogId: catalog.catalogId },
      };
    }
    return m;
  });
  return stripPreviewHeadlines(messages);
}

async function generateWithLlm(catalog, prompt, settings, priorErrors, refineCtx) {
  const { system, user } = buildAgentPrompt(catalog, prompt, priorErrors, refineCtx);
  const provider = (settings.provider || 'openai').toLowerCase();
  let content;
  if (provider === 'anthropic') {
    content = await callAnthropic({
      apiKey: settings.apiKey,
      model: settings.model,
      system,
      user,
    });
  } else {
    content = await callOpenAiCompatible({
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      model: settings.model,
      system,
      user,
    });
  }
  const parsed = extractJsonBlock(content);
  return normalizeAgentMessages(parsed, catalog);
}

function generateHeuristic(catalog, prompt) {
  const steps = planStepsFromPrompt(catalog, prompt);
  if (!steps.length) {
    const names = pickComponents(catalog, prompt);
    return buildMessages(catalog, prompt, names);
  }
  return buildMessagesFromSteps(catalog, prompt, steps);
}

function composePrompt(prompt, opts = {}) {
  const text = String(prompt || '').trim();
  const prior = String(opts.priorPrompt || '').trim();
  if (!opts.refine || !prior) return { text, combined: text, refineCtx: null };
  const combined = `${prior}\n\nUpdate: ${text}`;
  return {
    text,
    combined,
    refineCtx: {
      priorPrompt: prior,
      priorMessages: opts.priorMessages || null,
    },
  };
}

/**
 * @param {object} catalog
 * @param {string} prompt
 * @param {{ apiKey?: string, provider?: string, model?: string, baseUrl?: string }} [settings]
 * @param {{ refine?: boolean, priorPrompt?: string, priorMessages?: object[] }} [opts]
 */
async function generateRecipe(catalog, prompt, settings = {}, opts = {}) {
  const { text, combined, refineCtx } = composePrompt(prompt, opts);
  if (!text) {
    return {
      ok: false,
      errors: [
        opts.refine
          ? 'Describe what to change in the preview.'
          : 'Describe the experience you want to build.',
      ],
      messages: [],
      source: null,
    };
  }
  if (!catalog?.catalogId) {
    return { ok: false, errors: ['No design system is connected.'], messages: [], source: null };
  }

  const coverage = catalogCoverage(catalog, combined);
  const hasKey = Boolean(settings.apiKey && String(settings.apiKey).trim());
  let messages;
  let source;
  let lastErrors = [];

  const finish = (payload) => {
    if (payload.messages) {
      payload.messages = stripPreviewHeadlines(
        applyValidationToMessages(catalog, payload.messages, { force: true })
      );
    }
    return payload;
  };

  // Refines should patch the existing surface — never rebuild a second field/button.
  if (opts.refine && refineCtx?.priorMessages?.length) {
    const patched = refineHeuristic(catalog, refineCtx.priorMessages, text);
    if (patched.handled) {
      const check = validateRecipe(catalog, patched.messages);
      if (check.ok) {
        return finish({
          ok: true,
          errors: [],
          messages: patched.messages,
          source: 'refine-heuristic',
          prompt: combined,
        });
      }
      lastErrors = check.errors;
    }
  }

  if (!hasKey && !coverage.supported && !opts.refine) {
    return {
      ok: false,
      errors: humanizeCatalogGap(catalog, combined),
      messages: [],
      source: 'unsupported',
      coverage,
    };
  }

  if (hasKey) {
    source = 'llm';
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        messages = await generateWithLlm(
          catalog,
          text,
          settings,
          attempt ? lastErrors : null,
          refineCtx
        );
        if (opts.refine && refineCtx?.priorMessages?.length) {
          // Never stack LLM output on top of the prior form — rebase onto same surface.
          const rebased = rebaseRefineOntoPrior(
            catalog,
            refineCtx.priorMessages,
            messages,
            text
          );
          messages = rebased || dedupeSubjectComponents(messages);
        }
        const check = validateRecipe(catalog, messages);
        if (check.ok) {
          return finish({
            ok: true,
            errors: [],
            messages,
            source: opts.refine ? 'llm-refine' : source,
            attempt: attempt + 1,
            prompt: combined,
          });
        }
        lastErrors = check.errors;
      } catch (err) {
        lastErrors = [err.message || String(err)];
      }
    }
  }

  if (!coverage.supported && !opts.refine) {
    return {
      ok: false,
      errors: humanizeCatalogGap(catalog, combined).concat(
        lastErrors.length
          ? ['AI could not map that request onto this catalog either.']
          : []
      ),
      messages: [],
      source: hasKey ? 'unsupported-after-llm' : 'unsupported',
      coverage,
    };
  }

  // On refine, replace or patch the existing surface — never stack a second copy.
  if (opts.refine && refineCtx?.priorMessages?.length) {
    const patched = refineHeuristic(catalog, refineCtx.priorMessages, text);
    if (patched.handled) {
      const check = validateRecipe(catalog, patched.messages);
      if (check.ok) {
        return finish({
          ok: true,
          errors: lastErrors.length
            ? ['Updated the existing preview after the AI draft needed fixes.']
            : [],
          messages: patched.messages,
          source: hasKey ? 'refine-heuristic-fallback' : 'refine-heuristic',
          warnings: lastErrors,
          prompt: combined,
        });
      }
    }
    // Only rebuild from refine text when it clearly describes a new composition.
    // Weak fallbacks (e.g. “make it better”) used to wipe the prior preview on the 2nd refine.
    const explicitRebuild = parseExplicitSteps(catalog, text);
    const strongRebuild =
      explicitRebuild.length >= 2 ||
      Boolean(matchBlueprint(text)) ||
      /replace\b|rebuild\b|instead\s+of|make\s+it\s+(a|into)\b|using\s+a\b|just\s+(an?|one)\b/i.test(
        text
      );
    if (strongRebuild) {
      const rebuildSteps = planStepsFromPrompt(catalog, text);
      if (rebuildSteps.length) {
        const rebuilt = replaceSurfaceSteps(
          catalog,
          refineCtx.priorMessages,
          text,
          rebuildSteps
        );
        const check = validateRecipe(catalog, rebuilt);
        if (check.ok) {
          return finish({
            ok: true,
            errors: [],
            messages: rebuilt,
            source: 'refine-replace',
            prompt: combined,
          });
        }
      }
    }
    return {
      ok: false,
      errors: [
        'Could not apply that refinement to the existing preview.',
        'Try a concrete change (e.g. “make the primary button say Join”, “remove the secondary button”, or “add a password field”), or edit props in the Code panel.',
        ...lastErrors.slice(0, 2),
      ],
      messages: [],
      source: hasKey ? 'refine-failed' : 'refine-failed',
    };
  }

  messages = generateHeuristic(catalog, combined);
  const check = validateRecipe(catalog, messages);
  if (!check.ok) {
    return {
      ok: false,
      errors: [
        'Could not build a valid preview from this design system’s components.',
        ...check.errors.slice(0, 3),
      ],
      messages: [],
      source: hasKey ? 'llm-fallback-failed' : 'heuristic',
    };
  }
  const notes = [];
  if (lastErrors.length) {
    notes.push('Built from your component library after the AI draft needed fixes.');
  }
  if (/carousel|slideshow/i.test(combined) && !catalog.components.Carousel) {
    notes.push(
      'This pack has no Carousel component — preview uses Card + Pagination from the catalog instead.'
    );
  }

  return finish({
    ok: true,
    errors: notes,
    messages,
    source: hasKey ? 'heuristic-fallback' : 'heuristic',
    warnings: lastErrors,
    prompt: combined,
  });
}

module.exports = {
  generateRecipe,
  generateHeuristic,
  refineHeuristic,
  dedupeSubjectComponents,
  rebaseRefineOntoPrior,
  pickComponents,
  planStepsFromPrompt,
  parseExplicitSteps,
  buildMessagesFromSteps,
  replaceSurfaceSteps,
  catalogComponentNames,
  catalogCoverage,
  humanizeCatalogGap,
};
