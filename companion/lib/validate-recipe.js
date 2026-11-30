/**
 * Validate A2UI-shaped recipe messages against a compiled catalog ("cannot invent").
 */

function validateComponentInstance(catalog, node, path) {
  const errors = [];
  const type = node?.component;
  if (!type || typeof type !== 'string') {
    errors.push(`${path}: missing component type`);
    return errors;
  }
  const schema = catalog.components?.[type];
  if (!schema) {
    errors.push(`${path}: unknown component "${type}" (not in catalog)`);
    return errors;
  }
  const allowed = new Set(Object.keys(schema.properties || {}));
  for (const key of Object.keys(node)) {
    if (key === 'id' || key === 'component' || key === 'children') continue;
    if (!allowed.has(key)) {
      errors.push(`${path}: illegal prop "${key}" on ${type}`);
    } else {
      const propSchema = schema.properties[key];
      const val = node[key];
      if (propSchema?.enum && val != null && val !== '' && !propSchema.enum.includes(val)) {
        errors.push(
          `${path}: prop "${key}" value ${JSON.stringify(val)} not in enum [${propSchema.enum.join(', ')}]`
        );
      }
      if (propSchema?.type === 'boolean' && val != null && typeof val !== 'boolean') {
        errors.push(`${path}: prop "${key}" must be boolean`);
      }
    }
  }
  if (Array.isArray(node.children)) {
    for (const childId of node.children) {
      if (typeof childId !== 'string') {
        errors.push(`${path}: children must be component id strings`);
      }
    }
  }
  return errors;
}

/**
 * @param {object} catalog
 * @param {object[]} messages A2UI-ish messages
 */
function validateRecipe(catalog, messages) {
  const errors = [];
  if (!catalog?.catalogId) {
    return { ok: false, errors: ['catalog missing catalogId'] };
  }
  if (!Array.isArray(messages) || !messages.length) {
    return { ok: false, errors: ['recipe has no messages'] };
  }

  let surfaceId = null;
  const byId = new Map();

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    const label = `message[${i}]`;
    if (msg.createSurface) {
      const cs = msg.createSurface;
      if (!cs.surfaceId) errors.push(`${label}.createSurface: missing surfaceId`);
      if (cs.catalogId && cs.catalogId !== catalog.catalogId) {
        errors.push(
          `${label}.createSurface: catalogId mismatch (got ${cs.catalogId}, expected ${catalog.catalogId})`
        );
      }
      surfaceId = cs.surfaceId || surfaceId;
      continue;
    }
    if (msg.updateComponents) {
      const uc = msg.updateComponents;
      if (surfaceId && uc.surfaceId && uc.surfaceId !== surfaceId) {
        errors.push(`${label}.updateComponents: surfaceId mismatch`);
      }
      for (const node of uc.components || []) {
        const id = node.id || '(no-id)';
        byId.set(id, node);
        errors.push(...validateComponentInstance(catalog, node, `${label}:${id}`));
      }
      continue;
    }
    if (msg.updateDataModel) {
      continue;
    }
    if (msg.deleteSurface) {
      continue;
    }
    errors.push(`${label}: unrecognized message shape`);
  }

  for (const [id, node] of byId) {
    if (!Array.isArray(node.children)) continue;
    for (const childId of node.children) {
      if (!byId.has(childId)) {
        errors.push(`component "${id}" references missing child "${childId}"`);
      }
    }
  }

  return { ok: errors.length === 0, errors, surfaceId, componentCount: byId.size };
}

module.exports = { validateRecipe, validateComponentInstance };
