/**
 * Build an HTML preview document styled by the active DS foundations + components.
 * Stack-agnostic: CSS + markup hosts only — no framework runtime assumed.
 */
const { collectCssFromConfig } = require('./hosts/css-collector');
const { resolvePreviewConfig } = require('./hosts/resolve-preview-config');

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function kebab(name) {
  return String(name || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/\s+/g, '-')
    .toLowerCase();
}

function collectCss(dsRoot, previewConfig) {
  const cfg = previewConfig || resolvePreviewConfig({});
  return collectCssFromConfig(dsRoot, cfg);
}

function findComponents(messages) {
  const map = new Map();
  for (const msg of messages || []) {
    for (const node of msg.updateComponents?.components || []) {
      if (node?.id) map.set(node.id, node);
    }
  }
  return map;
}

function boolish(v) {
  return v === true || v === 'true';
}

function renderButtonLike(base, node) {
  const variant = node.variant || 'primary';
  const size = node.size || 'medium';
  const label = escapeHtml(node.label || node.text || 'Button');
  const disabled = boolish(node.disabled) ? ' disabled' : '';
  return (
    `<button type="button" class="${base} ${base}--${escapeHtml(variant)} ${base}--${escapeHtml(size)}"${disabled}>` +
    `<span class="${base}__label">${label}</span>` +
    `</button>`
  );
}

function fieldKindFromNode(node, controlTag) {
  const label = String(node.label || node.placeholder || '');
  if (controlTag === 'textarea') return 'textarea';
  if (controlTag === 'select') return 'select';
  if (/password/i.test(label)) return 'password';
  if (/email/i.test(label)) return 'email';
  return 'text';
}

function renderField(base, node, controlTag = 'input', prefix = 'sds-') {
  const id = `pv-${escapeHtml(node.id || base)}`;
  const label = escapeHtml(node.label || 'Label');
  const placeholder = escapeHtml(node.placeholder || '');
  const disabled = boolish(node.disabled) ? ' disabled' : '';
  const showLabel = node.showLabel !== false && node.showLabel !== 'false';
  const showDescription =
    boolish(node.showDescription) ||
    (node.showDescription !== false &&
      node.showDescription !== 'false' &&
      Boolean(node.description) &&
      node.showDescription == null);
  const showError = boolish(node.showError);
  const description = escapeHtml(node.description || '');
  const error = escapeHtml(node.error || 'Error message');
  const field = `${prefix}field`;
  const errorClass = showError ? ` ${field}--error` : '';
  const invalidAttrs = showError ? ' aria-invalid="true"' : '';
  const kind = fieldKindFromNode(node, controlTag);
  const validateAttrs = ` data-preview-validate="${kind}"${showError ? ' data-preview-error-initial="true"' : ''}`;
  let control;
  if (controlTag === 'textarea') {
    control = `<textarea id="${id}" class="${field}__control ${base}__control" placeholder="${placeholder}"${disabled}${invalidAttrs}${validateAttrs}></textarea>`;
  } else if (controlTag === 'select') {
    control = `<select id="${id}" class="${field}__control ${base}__control"${disabled}${invalidAttrs}${validateAttrs}><option value="">${placeholder || 'Select'}</option><option value="us">United States</option><option value="ca">Canada</option><option value="uk">United Kingdom</option></select>`;
  } else {
    const type = kind === 'password' ? 'password' : kind === 'email' ? 'email' : 'text';
    control = `<input id="${id}" class="${field}__control ${base}__control" type="${type}" placeholder="${placeholder}"${disabled}${invalidAttrs}${validateAttrs} />`;
  }
  return (
    `<div class="${field} ${base}${errorClass}" data-preview-field>` +
    (showLabel ? `<label class="${field}__label" for="${id}">${label}</label>` : '') +
    (showDescription && description
      ? `<p class="${field}__description">${description}</p>`
      : '') +
    control +
    `<p class="${field}__error"${showError ? '' : ' hidden'}>${error}</p>` +
    `</div>`
  );
}

function renderNode(node, byId, prefix = 'sds-') {
  if (!node) return '';
  const type = node.component;
  const p = (suffix) => `${prefix}${suffix}`;

  if (type === 'Column') {
    const kidsNodes = (node.children || []).map((id) => byId.get(id)).filter(Boolean);
    const kids = kidsNodes.map((child) => renderNode(child, byId, prefix)).join('\n');
    // SDS Spacing & rhythm: form stacks use --space-600 (sds-form); general stacks use --space-300/400.
    const looksLikeForm = kidsNodes.some((child) =>
      /Field$|^Search$/i.test(String(child.component || ''))
    );
    if (looksLikeForm) {
      return `<form class="${p('form')}" data-preview-form novalidate>${kids}</form>`;
    }
    const gapToken =
      node.gap === 'sm'
        ? 'var(--space-200)'
        : node.gap === 'lg'
          ? 'var(--space-600)'
          : 'var(--space-400)';
    return `<div class="${p('stack')}" style="gap:${gapToken}">${kids}</div>`;
  }

  if (type === 'Text') {
    const variant = node.variant || 'body';
    const tag = variant === 'h2' ? 'h2' : 'p';
    return `<${tag} class="${p('font-sans')} preview-text preview-text--${escapeHtml(variant)}">${escapeHtml(node.text || '')}</${tag}>`;
  }

  switch (type) {
    case 'Button':
      return renderButtonLike(p('button'), node);
    case 'ButtonDanger':
      return renderButtonLike(p('button-danger'), node);
    case 'IconButton': {
      const variant = node.variant || 'primary';
      const size = node.size || 'medium';
      const disabled = boolish(node.disabled) ? ' disabled' : '';
      const base = p('icon-button');
      return (
        `<button type="button" class="${base} ${base}--${escapeHtml(variant)} ${base}--${escapeHtml(size)}" aria-label="${escapeHtml(node.label || node['aria-label'] || 'Icon')}"${disabled}>` +
        `<span class="${base}__icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16" fill="none"><circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.5"/></svg></span>` +
        `</button>`
      );
    }
    case 'TextLink':
      return `<a class="${p('text-link')}" href="#">${escapeHtml(node.label || node.text || 'Link')}</a>`;
    case 'InputField':
    case 'DateInputField':
    case 'DatePickerField':
      return renderField(p(kebab(type)), node, 'input', prefix);
    case 'TextareaField':
      return renderField(p('textarea-field'), node, 'textarea', prefix);
    case 'SelectField':
      return renderField(p('select-field'), node, 'select', prefix);
    case 'CheckboxField': {
      const id = `pv-${escapeHtml(node.id || 'check')}`;
      const valueType = node.valueType || 'checked';
      const unchecked = valueType === 'unchecked';
      const indeterminate = valueType === 'indeterminate';
      const checked = !unchecked ? ' checked' : '';
      const ariaChecked = indeterminate ? 'mixed' : unchecked ? 'false' : 'true';
      const disabled = boolish(node.disabled);
      const showDescription =
        node.showDescription === true ||
        node.showDescription === 'true' ||
        (node.showDescription == null && Boolean(node.description));
      const icon =
        valueType === 'checked'
          ? `<span class="${p('choice')}__icon ${p('choice')}__icon--check"><svg viewBox="0 0 11 7" fill="none" aria-hidden="true"><path d="M1 3.5l3 3L10 1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`
          : indeterminate
            ? `<span class="${p('choice')}__icon ${p('choice')}__icon--minus"><svg viewBox="0 0 10 2" fill="none" aria-hidden="true"><path d="M1 1h8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></span>`
            : '';
      return (
        `<label class="${p('choice')} ${p('checkbox-field')}${disabled ? ` ${p('choice')}--disabled` : ''}" for="${id}">` +
        `<span class="${p('choice')}__row"><span class="${p('choice')}__control">` +
        `<input id="${id}" type="checkbox" class="${p('choice')}__input"${checked} aria-checked="${ariaChecked}"${disabled ? ' disabled' : ''}${showDescription ? ` aria-describedby="${id}-description"` : ''} />` +
        `<span class="${p('choice')}__box" aria-hidden="true">${icon}</span></span>` +
        `<span class="${p('choice')}__label">${escapeHtml(node.label || 'Label')}</span></span>` +
        (showDescription
          ? `<span class="${p('choice')}__row"><span class="${p('choice')}__spacer" aria-hidden="true"></span><span class="${p('choice')}__description" id="${id}-description">${escapeHtml(node.description || 'Description')}</span></span>`
          : '') +
        `</label>`
      );
    }
    case 'RadioField': {
      const id = `pv-${escapeHtml(node.id || 'radio')}`;
      const valueType = node.valueType || 'checked';
      const checked = valueType === 'checked' || boolish(node.checked) ? ' checked' : '';
      const disabled = boolish(node.disabled);
      const showDescription =
        node.showDescription === true ||
        node.showDescription === 'true' ||
        (node.showDescription == null && Boolean(node.description));
      return (
        `<label class="${p('choice')} ${p('radio-field')}${disabled ? ` ${p('choice')}--disabled` : ''}" for="${id}">` +
        `<span class="${p('choice')}__row"><span class="${p('choice')}__control">` +
        `<input id="${id}" type="radio" name="preview-radio" class="${p('choice')}__input"${checked}${disabled ? ' disabled' : ''}${showDescription ? ` aria-describedby="${id}-description"` : ''} />` +
        `<span class="${p('radio-field')}__box" aria-hidden="true"><span class="${p('radio-field')}__dot"></span></span></span>` +
        `<span class="${p('choice')}__label">${escapeHtml(node.label || 'Label')}</span></span>` +
        (showDescription
          ? `<span class="${p('choice')}__row"><span class="${p('choice')}__spacer" aria-hidden="true"></span><span class="${p('choice')}__description" id="${id}-description">${escapeHtml(node.description || 'Description')}</span></span>`
          : '') +
        `</label>`
      );
    }
    case 'Search': {
      const placeholder = escapeHtml(node.placeholder || 'Search');
      return (
        `<div class="${p('search')}">` +
        `<input class="${p('field')}__control ${p('search')}__control" type="search" placeholder="${placeholder}" />` +
        `<span class="${p('search')}__icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16" fill="none"><circle cx="7" cy="7" r="4.5" stroke="currentColor" stroke-width="1.3"/><path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg></span>` +
        `</div>`
      );
    }
    case 'SwitchField': {
      const id = `pv-${escapeHtml(node.id || 'switch')}`;
      const disabled = boolish(node.disabled);
      const showLabel = node.showLabel !== false && node.showLabel !== 'false';
      const showDescription =
        node.showDescription === true ||
        node.showDescription === 'true' ||
        (node.showDescription == null && Boolean(node.description));
      // Default preview: on unless explicitly unchecked.
      const isOn =
        node.valueType === 'unchecked'
          ? false
          : node.valueType === 'checked' || boolish(node.checked) || node.valueType == null;
      const base = p('switch-field');
      return (
        `<label class="${base}${disabled ? ` ${base}--disabled` : ''}" for="${id}">` +
        `<span class="${base}__row">` +
        (showLabel ? `<span class="${base}__label">${escapeHtml(node.label || 'Label')}</span>` : '') +
        `<span class="${base}__control">` +
        `<input id="${id}" type="checkbox" role="switch" class="${base}__input"${isOn ? ' checked' : ''}${disabled ? ' disabled' : ''}${showDescription ? ` aria-describedby="${id}-description"` : ''} />` +
        `<span class="${base}__track" aria-hidden="true"><span class="${base}__thumb"></span></span>` +
        `</span></span>` +
        (showDescription
          ? `<span class="${base}__description" id="${id}-description">${escapeHtml(node.description || 'Description')}</span>`
          : '') +
        `</label>`
      );
    }
    case 'Pagination': {
      const base = p('pagination');
      const total = Math.max(1, Number(node.total) || 5);
      const current = Math.min(Math.max(1, Number(node.current) || 1), total);
      const pages = [];
      for (let i = 1; i <= Math.min(total, 7); i++) pages.push(i);
      return (
        `<nav class="${base}" aria-label="Pagination">` +
        `<button type="button" class="${base}__edge" ${current <= 1 ? 'disabled' : ''}><span>Previous</span></button>` +
        `<ol class="${base}__list">` +
        pages
          .map((n) => {
            const active = n === current ? ` ${base}__page--current` : '';
            return `<li><button type="button" class="${base}__page${active}" aria-current="${n === current ? 'page' : 'false'}">${n}</button></li>`;
          })
          .join('') +
        `</ol>` +
        `<button type="button" class="${base}__edge" ${current >= total ? 'disabled' : ''}><span>Next</span></button>` +
        `</nav>`
      );
    }
    case 'Tag': {
      // SDS: scheme × variant (e.g. sds-tag--brand sds-tag--primary)
      const scheme = node.scheme || 'brand';
      const variant = node.variant || 'primary';
      const base = p('tag');
      return (
        `<span class="${base} ${base}--${escapeHtml(scheme)} ${base}--${escapeHtml(variant)}">` +
        `<span class="${base}__label">${escapeHtml(node.label || node.text || 'Tag')}</span>` +
        `</span>`
      );
    }
    case 'Navigation': {
      const direction = node.direction || 'row';
      const items = ['Home', 'Products', 'Pricing', 'About'];
      const base = p('navigation');
      return (
        `<nav class="${base} ${base}--${escapeHtml(direction)}" aria-label="Primary">` +
        `<ul class="${base}__list">` +
        items
          .map(
            (label, i) =>
              `<li><a class="${base}__pill${i === 0 ? ` ${base}__pill--current` : ''}" href="#">${escapeHtml(label)}</a></li>`
          )
          .join('') +
        `</ul></nav>`
      );
    }
    case 'Card': {
      const variant = node.variant || 'stroke';
      const direction = node.direction || 'horizontal';
      const heading = escapeHtml(node.heading || node.label || 'Title');
      const body = escapeHtml(node.body || node.text || '');
      const buttonLabel = escapeHtml(node.buttonLabel || 'Button');
      const base = p('card');
      const btn = p('button');
      return (
        `<article class="${base} ${base}--${escapeHtml(variant)} ${base}--${escapeHtml(direction)} ${base}--asset-icon">` +
        `<div class="${base}__asset" aria-hidden="true"><svg width="32" height="32" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.5"/></svg></div>` +
        `<div class="${base}__body"><div class="${base}__text">` +
        `<h3 class="${base}__heading">${heading}</h3>` +
        (body ? `<p class="${base}__copy">${body}</p>` : '') +
        `</div>` +
        `<div class="${base}__actions"><div class="${p('button-group')} ${p('button-group')}--start">` +
        `<button type="button" class="${btn} ${btn}--neutral ${btn}--medium"><span class="${btn}__label">${buttonLabel}</span></button>` +
        `</div></div></div></article>`
      );
    }
    case 'Header': {
      const brand = escapeHtml(node.brand || 'Brand');
      const base = p('header');
      const btn = p('button');
      return (
        `<header class="${base}"><div class="${base}__bar">` +
        `<p class="${base}__brand">${brand}</p>` +
        `<nav class="${base}__nav ${base}__nav--desktop" aria-label="Primary"><ul>` +
        `<li><a href="#" class="is-active">Products</a></li>` +
        `<li><a href="#">Solutions</a></li>` +
        `<li><a href="#">Resources</a></li>` +
        `</ul></nav>` +
        `<div class="${base}__actions">` +
        `<button type="button" class="${btn} ${btn}--subtle ${btn}--small"><span class="${btn}__label">Sign in</span></button>` +
        `<button type="button" class="${btn} ${btn}--primary ${btn}--small"><span class="${btn}__label">Sign up</span></button>` +
        `</div></div></header>`
      );
    }
    case 'Notification': {
      const base = p('notification');
      const variant = node.variant === 'alert' ? 'alert' : 'message';
      const dismissible = node.dismissible !== false && node.dismissible !== 'false';
      const hasButton = node.hasButton !== false && node.hasButton !== 'false';
      const btn = p('button');
      const btnDanger = p('button-danger');
      const actionBtn =
        variant === 'alert'
          ? `<button type="button" class="${btnDanger} ${btnDanger}--primary ${btnDanger}--small ${base}__button"><span class="${btnDanger}__label">${escapeHtml(node.buttonLabel || 'Button')}</span></button>`
          : `<button type="button" class="${btn} ${btn}--neutral ${btn}--small ${base}__button"><span class="${btn}__label">${escapeHtml(node.buttonLabel || 'Button')}</span></button>`;
      return (
        `<div class="${base} ${base}--${variant}${dismissible ? ` ${base}--dismissible` : ''}" role="${variant === 'alert' ? 'alert' : 'status'}">` +
        `<div class="${base}__main">` +
        `<span class="${base}__icon" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.5"/><path d="M12 8v5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="12" cy="16" r="1" fill="currentColor"/></svg></span>` +
        `<div class="${base}__stack"><div class="${base}__text">` +
        `<p class="${base}__title">${escapeHtml(node.title || node.label || 'Title')}</p>` +
        `<p class="${base}__body">${escapeHtml(node.body || node.text || 'Body text.')}</p>` +
        `</div>${hasButton ? actionBtn : ''}</div></div>` +
        (dismissible
          ? `<button type="button" class="${base}__dismiss" aria-label="Dismiss notification"><svg viewBox="0 0 16 16" width="16" height="16" fill="none"><path d="M4 4l8 8M12 4L4 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>`
          : '') +
        `</div>`
      );
    }
    case 'Dialog': {
      const base = p('dialog');
      const type = node.type === 'bottomSheet' ? 'bottom-sheet' : 'card';
      const title = escapeHtml(node.title || node.label || 'Text Heading');
      const body = escapeHtml(node.body || node.text || 'Dialog body content.');
      const iconBtn = p('icon-button');
      return (
        `<div class="${base}__scrim ${base}__scrim--${type} ${base}__scrim--contained">` +
        `<div class="${base} ${base}--${type} ${base}--dismissible" role="dialog" aria-modal="true">` +
        `<button type="button" class="${iconBtn} ${iconBtn}--subtle ${iconBtn}--small ${base}__close" aria-label="Close dialog">` +
        `<span class="${iconBtn}__icon" aria-hidden="true"><svg viewBox="0 0 20 20" width="16" height="16" fill="none"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></span>` +
        `</button>` +
        `<h2 class="${base}__title">${title}</h2>` +
        `<div class="${base}__body">${body}</div>` +
        `</div></div>`
      );
    }
    case 'ButtonGroup': {
      return (
        `<div class="${p('button-group')} ${p('button-group')}--${escapeHtml(node.align || 'start')}">` +
        renderButtonLike(p('button'), { ...node, label: node.label || 'Action', variant: 'neutral' }) +
        renderButtonLike(p('button'), { ...node, label: 'Primary', variant: 'primary' }) +
        `</div>`
      );
    }
    case 'SliderField': {
      const id = `pv-${escapeHtml(node.id || 'slider')}`;
      const base = p('slider-field');
      const field = p('field');
      const value = node.value != null ? Number(node.value) : 50;
      const max = node.max != null ? Number(node.max) : 100;
      const min = node.min != null ? Number(node.min) : 0;
      return (
        `<div class="${field} ${base}">` +
        `<div class="${base}__label-row">` +
        `<label class="${field}__label" for="${id}">${escapeHtml(node.label || 'Label')}</label>` +
        `<output class="${base}__value" for="${id}">${value}-${max}</output>` +
        `</div>` +
        `<input id="${id}" type="range" class="${base}__control" min="${min}" max="${max}" value="${value}" />` +
        `</div>`
      );
    }
    case 'Accordion': {
      const base = p('accordion');
      const title = escapeHtml(node.title || 'Title');
      const content = escapeHtml(
        typeof node.content === 'string'
          ? node.content
          : 'Answer the frequently asked question in a simple sentence.'
      );
      const chevron = `<svg viewBox="0 0 20 20" fill="none" aria-hidden="true" class="${base}__chevron"><path d="M5 8l5 5 5-5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      return (
        `<div class="${base}">` +
        `<div class="${base}__item ${base}__item--open">` +
        `<button type="button" class="${base}__trigger" aria-expanded="true"><span class="${base}__title">${title}</span>${chevron}</button>` +
        `<div class="${base}__panel" role="region">${content}</div>` +
        `</div>` +
        `<div class="${base}__item ${base}__item--closed">` +
        `<button type="button" class="${base}__trigger" aria-expanded="false"><span class="${base}__title">Another question</span>${chevron}</button>` +
        `</div>` +
        `</div>`
      );
    }
    case 'Tabs': {
      const base = p('tabs');
      const label = escapeHtml(node.label || 'Label');
      return (
        `<div class="${base}">` +
        `<div role="tablist" class="${base}__list">` +
        `<button type="button" role="tab" class="${base}__tab ${base}__tab--selected" aria-selected="true">${label}</button>` +
        `<button type="button" role="tab" class="${base}__tab" aria-selected="false">${label}</button>` +
        `<button type="button" role="tab" class="${base}__tab" aria-selected="false">${label}</button>` +
        `</div>` +
        `<div role="tabpanel" class="${base}__panel">First panel content.</div>` +
        `</div>`
      );
    }
    case 'Tooltip': {
      const base = p('tooltip');
      const placement = node.placement || 'top';
      return (
        `<div class="${base} ${base}--${escapeHtml(placement)}" role="tooltip">` +
        `<span class="${base}__beak" aria-hidden="true"><span class="${base}__beak-stroke"></span><span class="${base}__beak-fill"></span></span>` +
        `<div class="${base}__content">` +
        `<p class="${base}__title">${escapeHtml(node.title || 'Title')}</p>` +
        (node.hasBody === false
          ? ''
          : `<p class="${base}__body">${escapeHtml(node.body || 'Body text')}</p>`) +
        `</div></div>`
      );
    }
    case 'Footer': {
      const base = p('footer');
      return (
        `<footer class="${base}">` +
        `<div class="${base}__brand"><p class="${base}__brand-name">${escapeHtml(node.brand || 'Brand')}</p>` +
        `<p class="${base}__brand-body">Token-driven components and patterns for product UI.</p></div>` +
        `<div class="${base}__columns">` +
        `<div class="${base}__col"><p class="${base}__title">Explore</p><a href="#">Design</a><a href="#">Prototyping</a></div>` +
        `<div class="${base}__col"><p class="${base}__title">Resources</p><a href="#">Blog</a><a href="#">Best practices</a></div>` +
        `</div></footer>`
      );
    }
    case 'Menu': {
      const base = p('menu');
      const item = p('menu-item');
      const icon =
        `<span class="${item}__icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16" fill="none"><circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.5"/></svg></span>`;
      return (
        `<div role="menu" class="${base}">` +
        `<button type="button" role="menuitem" class="${item}">${icon}<span class="${item}__body"><span class="${item}__row"><span class="${item}__label">Menu Label</span></span></span></button>` +
        `<button type="button" role="menuitem" class="${item}">${icon}<span class="${item}__body"><span class="${item}__row"><span class="${item}__label">Another item</span></span></span></button>` +
        `</div>`
      );
    }
    case 'MenuItem': {
      const base = p('menu-item');
      const disabled = boolish(node.disabled) ? ` ${base}--disabled` : '';
      const hasIcon = node.hasIcon !== false && node.hasIcon !== 'false';
      const icon = hasIcon
        ? `<span class="${base}__icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="16" height="16" fill="none"><circle cx="8" cy="8" r="5.5" stroke="currentColor" stroke-width="1.5"/></svg></span>`
        : '';
      return (
        `<button type="button" role="menuitem" class="${base}${disabled}"${boolish(node.disabled) ? ' disabled' : ''}>` +
        icon +
        `<span class="${base}__body"><span class="${base}__row">` +
        `<span class="${base}__label">${escapeHtml(node.label || 'Menu Label')}</span>` +
        (node.hasShortcut !== false
          ? `<span class="${base}__shortcut">${escapeHtml(node.shortcut || '⇧A')}</span>`
          : '') +
        `</span>` +
        (node.hasDescription !== false
          ? `<span class="${base}__description">${escapeHtml(node.description || 'Menu description.')}</span>`
          : '') +
        `</span></button>`
      );
    }
    case 'Image': {
      const base = p('image');
      const aspect = node.aspect || '16-9';
      const alt = escapeHtml(node.alt || 'Image');
      // Placeholder when src omitted — still uses DS image chrome.
      const src =
        node.src ||
        'data:image/svg+xml,' +
          encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect fill="#E6E6E6" width="100%" height="100%"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#757575" font-family="system-ui" font-size="18">Image</text></svg>`
          );
      return `<img class="${base} ${base}--${escapeHtml(aspect)}" alt="${alt}" src="${escapeHtml(src)}" />`;
    }
    case 'Icons': {
      const base = p('icons');
      const size = Number(node.size) || 24;
      return (
        `<span class="${base}" data-icon="${escapeHtml(node.name || 'icon')}" aria-hidden="true">` +
        `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.5"/><path d="M12 8v4l3 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>` +
        `</span>`
      );
    }
    case 'Flex': {
      const base = p('flex');
      const grid = node.grid || 'auto';
      const item = p('flex-item');
      return (
        `<div class="${base} ${base}--${escapeHtml(grid)}">` +
        `<div class="${item}"><div class="${p('card')} ${p('card')}--stroke" style="padding:12px">Item</div></div>` +
        `<div class="${item}"><div class="${p('card')} ${p('card')}--stroke" style="padding:12px">Item</div></div>` +
        `<div class="${item}"><div class="${p('card')} ${p('card')}--stroke" style="padding:12px">Item</div></div>` +
        `</div>`
      );
    }
    case 'FlexItem': {
      const base = p('flex-item');
      const span = node.span ? ` ${base}--${escapeHtml(node.span)}` : '';
      return `<div class="${base}${span}"><div class="${p('card')} ${p('card')}--stroke" style="padding:12px">${escapeHtml(node.label || 'Flex item')}</div></div>`;
    }
    default: {
      const base = p(kebab(type));
      const variant = node.variant ? ` ${base}--${escapeHtml(node.variant)}` : '';
      const size = node.size ? ` ${base}--${escapeHtml(node.size)}` : '';
      const label = escapeHtml(
        node.label || node.text || node.heading || node.placeholder || type
      );
      // Only map true text-entry fields through the shared field chrome.
      if (/^(Input|Textarea|Select|DateInput|DatePicker)Field$/i.test(type)) {
        return renderField(base, node, 'input', prefix);
      }
      return `<div class="${base}${variant}${size}" data-preview-component="${escapeHtml(type)}"><span class="${base}__label">${label}</span></div>`;
    }
  }
}

const SHELL_CSS = `
html, body {
  margin: 0;
  min-height: 100%;
  background: var(--background-default-default, #F5F5F5);
  color: var(--text-default-default, #111);
  font-family: var(--family-sans), system-ui, sans-serif;
  font-size: var(--body-size-medium, var(--scale-03, 16px));
  line-height: var(--line-height-normal, 1.4);
}
/* Page pad uses Foundations space — not ad-hoc pixels. */
body { padding: var(--space-600, 24px); box-sizing: border-box; }
.preview-stage {
  width: 100%;
  max-width: calc(var(--space-4000, 160px) * 4.5); /* roomy stage; forms self-limit via .sds-form */
  margin: 0 auto;
}
.preview-text { margin: 0; }
.preview-text--h2 {
  font-size: var(--heading-size-base, 24px);
  font-weight: var(--heading-font-weight, 600);
  letter-spacing: -0.02em;
  color: var(--text-default-default, #111);
  line-height: var(--line-height-tight, 1.3);
}
.preview-text--body, .preview-text--caption {
  font-size: var(--body-size-medium, 16px);
  color: var(--text-default-secondary, #757575);
}
.preview-empty {
  color: var(--text-default-secondary, #757575);
  font-size: var(--body-size-small, 14px);
}
/* Parent owns sibling rhythm via gap tokens (SDS Spacing & rhythm). */
[class$="-stack"] {
  display: flex;
  flex-direction: column;
  align-items: stretch;
}
[data-preview-field] [class$="-field__error"][hidden] {
  display: none !important;
}
/*
 * Focus rings use outline-offset (~2px). Keep helper/error one step farther
 * while focused so they don't crowd the control (space-200 → space-300 = +4px).
 */
[class$="-field"]:focus-within {
  gap: var(--space-300);
}
`;

const PREVIEW_VALIDATE_JS = `(function () {
  function isValidEmail(value) {
    return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(value || '').trim());
  }
  function isValid(kind, el) {
    var value = el && el.type === 'checkbox' ? el.checked : String((el && el.value) || '').trim();
    if (kind === 'email') return isValidEmail(value);
    if (kind === 'select') return Boolean(value);
    return value.length > 0;
  }
  function setError(field, on) {
    if (!field) return;
    field.classList.toggle('sds-field--error', on);
    var control = field.querySelector('[data-preview-validate]');
    var err = field.querySelector('[class$="-field__error"]');
    if (control) {
      if (on) control.setAttribute('aria-invalid', 'true');
      else control.removeAttribute('aria-invalid');
    }
    if (err) {
      if (on) err.removeAttribute('hidden');
      else err.setAttribute('hidden', '');
    }
  }
  function sync(control) {
    var field = control.closest('[data-preview-field]');
    var kind = control.getAttribute('data-preview-validate') || 'text';
    setError(field, !isValid(kind, control));
  }
  document.addEventListener('submit', function (e) {
    if (e.target && e.target.getAttribute('data-preview-form') != null) {
      e.preventDefault();
      e.target.querySelectorAll('[data-preview-validate]').forEach(sync);
    }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-preview-validate')) sync(t);
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-preview-validate')) sync(t);
  });
})();`;

/**
 * @param {{ dsRoot?: string|null, messages?: object[], theme?: string, profileName?: string, classPrefix?: string, previewConfig?: object }} opts
 */
function buildPreviewDocument(opts = {}) {
  const theme =
    opts.theme === 'sds-dark' || opts.theme === 'sds-light' ? opts.theme : 'sds-light';
  const previewConfig = opts.previewConfig || resolvePreviewConfig({});
  const prefix =
    opts.classPrefix != null && opts.classPrefix !== ''
      ? opts.classPrefix
      : previewConfig.classPrefix || 'sds-';
  const { css, files } = collectCss(opts.dsRoot, previewConfig);
  const byId = findComponents(opts.messages);
  const root = byId.get('root') || byId.get('subject');
  const body = root
    ? renderNode(root, byId, prefix)
    : `<p class="preview-empty">Nothing to preview.</p>`;

  const html = `<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Preview · ${escapeHtml(opts.profileName || 'Design system')}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Roboto+Mono:wght@400;500&display=swap" rel="stylesheet" />
  <style>${SHELL_CSS}</style>
  <style>${css}</style>
</head>
<body>
  <div class="preview-stage">${body}</div>
  <script>${PREVIEW_VALIDATE_JS}</script>
</body>
</html>`;

  return {
    html,
    cssFileCount: files.length,
    hasDsCss: files.length > 0,
    theme,
    foundationFiles: files.filter(
      (f) => f.includes('tokens') || f.includes('foundation') || f.includes('type-rhythm')
    ),
  };
}

module.exports = {
  buildPreviewDocument,
  collectCss,
  renderNode,
  findComponents,
  escapeHtml,
};
