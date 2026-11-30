(() => {
  const promptEl = document.getElementById('prompt');
  const btnGenerate = document.getElementById('btn-generate');
  const genStatus = document.getElementById('gen-status');
  const errorsEl = document.getElementById('errors');
  const surfaceRoot = document.getElementById('surface-root');
  const recipeJson = document.getElementById('recipe-json');
  const codeOut = document.getElementById('code-out');
  const codeHint = document.getElementById('code-hint');
  const codeTips = document.getElementById('code-tips');
  const codeStatus = document.getElementById('code-status');
  const codeErrorsEl = document.getElementById('code-errors');
  const btnCopy = document.getElementById('btn-copy');
  const systemDot = document.getElementById('system-dot');
  const systemLabel = document.getElementById('system-label');
  const systemMeta = document.getElementById('system-meta');
  const emptyState = document.getElementById('empty-state');
  const previewFrame = document.getElementById('preview-frame');
  const previewIframe = document.getElementById('preview-iframe');
  const previewSub = document.getElementById('preview-sub');
  const startersEl = document.getElementById('starters');
  const scrim = document.getElementById('settings-scrim');
  const drawer = document.getElementById('settings-drawer');
  const refineBlock = document.getElementById('refine-block');
  const refineEl = document.getElementById('refine');
  const btnRefine = document.getElementById('btn-refine');
  const btnNew = document.getElementById('btn-new');
  const modeDescribeBtn = document.getElementById('mode-describe');
  const modeFlowsBtn = document.getElementById('mode-flows');
  const modeDescribePanel = document.getElementById('mode-describe-panel');
  const modeFlowsPanel = document.getElementById('mode-flows-panel');
  const flowKind = document.getElementById('flow-kind');
  const flowSelect = document.getElementById('flow-select');
  const btnRunFlow = document.getElementById('btn-run-flow');
  const flowStatus = document.getElementById('flow-status');

  let session = null;
  let lastCode = '';
  let lastMessages = null;
  let lastFlowId = null;
  let lastPrompt = '';
  let busy = false;
  let applyingCode = false;
  let previewObjectUrl = null;
  let uiMode = 'describe';
  let codeApplyTimer = null;
  let suppressCodeInput = false;

  // Legacy storage key shared with Console Monitor — not a product-scope claim.
  const THEME_KEY = 'simple-ds.monitor.theme';
  const themeSegmented = document.getElementById('theme-segmented');
  const themeThumb = document.getElementById('theme-segmented-thumb');
  const themeLightBtn = document.getElementById('btn-theme-light');
  const themeSystemBtn = document.getElementById('btn-theme-system');
  const themeDarkBtn = document.getElementById('btn-theme-dark');
  const systemDarkMq = window.matchMedia('(prefers-color-scheme: dark)');
  let themeThumbReady = false;
  let lastResolvedTheme = null;

  function normalizeThemePref(theme) {
    if (theme === 'sds-dark' || theme === 'sds-light' || theme === 'sds-system') return theme;
    return 'sds-system';
  }

  function resolveTheme(pref) {
    const p = normalizeThemePref(pref);
    if (p === 'sds-dark') return 'sds-dark';
    if (p === 'sds-light') return 'sds-light';
    return systemDarkMq.matches ? 'sds-dark' : 'sds-light';
  }

  function readThemePref() {
    try {
      const t = localStorage.getItem(THEME_KEY);
      if (t === 'sds-dark' || t === 'sds-light' || t === 'sds-system') return t;
    } catch {}
    return normalizeThemePref(document.documentElement.getAttribute('data-theme-pref'));
  }

  function syncThemeThumb(animate) {
    if (!themeSegmented || !themeThumb) return;
    const active = themeSegmented.querySelector('button.is-active');
    if (!active) return;
    const trackPad = 2;
    const left = active.offsetLeft - trackPad;
    const width = active.offsetWidth;
    if (!animate || !themeThumbReady) {
      themeSegmented.classList.add('no-thumb-anim');
    } else {
      themeSegmented.classList.remove('no-thumb-anim');
    }
    themeThumb.style.width = `${width}px`;
    themeThumb.style.transform = `translateX(${left}px)`;
    if (!themeThumbReady) {
      requestAnimationFrame(() => {
        themeSegmented.classList.remove('no-thumb-anim');
        themeThumbReady = true;
      });
    }
  }

  async function refreshPreviewForTheme() {
    if (!lastMessages || busy) return;
    try {
      const built = await window.companionApi.buildPreview(
        lastMessages,
        currentTheme(),
        lastFlowId || undefined
      );
      if (built?.ok) setPreview(built, built.html);
    } catch {
      /* keep current preview */
    }
  }

  function applyThemePref(theme, opts = {}) {
    const pref = normalizeThemePref(theme);
    const resolved = resolveTheme(pref);
    const changed = resolved !== lastResolvedTheme;
    lastResolvedTheme = resolved;
    document.documentElement.setAttribute('data-theme-pref', pref);
    document.documentElement.setAttribute('data-theme', resolved);
    try {
      localStorage.setItem(THEME_KEY, pref);
    } catch {}
    const buttons = [
      [themeLightBtn, 'sds-light'],
      [themeDarkBtn, 'sds-dark'],
      [themeSystemBtn, 'sds-system'],
    ];
    for (const [btn, value] of buttons) {
      const on = pref === value;
      btn?.classList.toggle('is-active', on);
      btn?.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    requestAnimationFrame(() => syncThemeThumb(opts.animate !== false));
    window.companionApi.setTheme?.(pref)?.catch?.(() => {});
    if (changed && opts.rebuildPreview !== false) refreshPreviewForTheme();
  }

  function setPreview(resultOrUrl, html) {
    if (!previewIframe) return false;
    const url =
      typeof resultOrUrl === 'string'
        ? resultOrUrl
        : resultOrUrl?.previewUrl || null;
    if (url) {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        previewObjectUrl = null;
      }
      previewIframe.removeAttribute('srcdoc');
      previewIframe.src = url;
      return true;
    }
    if (!html) return false;
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    const blob = new Blob([html], { type: 'text/html' });
    previewObjectUrl = URL.createObjectURL(blob);
    previewIframe.removeAttribute('srcdoc');
    previewIframe.src = previewObjectUrl;
    return true;
  }

  function currentTheme() {
    return resolveTheme(readThemePref());
  }

  const STARTERS = [
    'Newsletter signup with email and a Subscribe button',
    'Simple login: email, password, and Continue',
    'Settings row with a switch and Save',
    'Feature card with a short title and primary action',
    'Page header with navigation links and a search field',
    'A carousel slide with pagination controls',
  ];

  document.getElementById('btn-min')?.addEventListener('click', () => window.companionApi.minimize());
  document.getElementById('btn-close')?.addEventListener('click', () => window.companionApi.close());
  document.getElementById('btn-settings')?.addEventListener('click', () => openSettings());
  document.getElementById('btn-settings-close')?.addEventListener('click', () => closeSettings());
  scrim?.addEventListener('click', () => closeSettings());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('settings-open')) closeSettings();
  });

  function openSettings() {
    document.body.classList.add('settings-open');
    if (scrim) scrim.hidden = false;
    drawer?.setAttribute('aria-hidden', 'false');
    loadSettingsForm();
    requestAnimationFrame(() => syncThemeThumb(false));
  }

  function closeSettings() {
    document.body.classList.remove('settings-open');
    drawer?.setAttribute('aria-hidden', 'true');
    if (scrim) {
      const hide = () => {
        scrim.hidden = true;
      };
      scrim.addEventListener('transitionend', hide, { once: true });
      setTimeout(hide, 250);
    }
  }

  async function loadSettingsForm() {
    const s = await window.companionApi.getSettings();
    document.getElementById('set-provider').value = s.provider || 'openai';
    document.getElementById('set-model').value = s.model || '';
    document.getElementById('set-base').value = s.baseUrl || '';
    document.getElementById('set-key').value = '';
    document.getElementById('settings-key-state').textContent = s.hasApiKey
      ? 'An API key is saved on this computer.'
      : 'No API key yet — local catalog matching still works.';
  }

  document.getElementById('btn-settings-save')?.addEventListener('click', async () => {
    const partial = {
      provider: document.getElementById('set-provider').value,
      model: document.getElementById('set-model').value.trim(),
      baseUrl: document.getElementById('set-base').value.trim(),
    };
    const key = document.getElementById('set-key').value.trim();
    if (key) partial.apiKey = key;
    const pub = await window.companionApi.saveSettings(partial);
    document.getElementById('settings-key-state').textContent = pub.hasApiKey
      ? 'Saved. Builds can use AI when helpful.'
      : 'Saved. Still using local catalog matching.';
    document.getElementById('set-key').value = '';
    updateKeyHint(pub);
  });

  function updateKeyHint(settings) {
    if (!session) return;
    if (settings?.hasApiKey) {
      systemMeta.textContent = `${session.components?.length || 0} contracted components · AI available`;
    } else if (session.ok) {
      systemMeta.textContent = `${session.components?.length || 0} contracted components · local matching`;
    }
  }

  function showErrors(errs) {
    if (!errs?.length) {
      errorsEl.hidden = true;
      errorsEl.textContent = '';
      return;
    }
    errorsEl.hidden = false;
    errorsEl.textContent = errs.join('\n');
  }

  function showCodeErrors(errs) {
    if (!codeErrorsEl) return;
    if (!errs?.length) {
      codeErrorsEl.hidden = true;
      codeErrorsEl.textContent = '';
      return;
    }
    codeErrorsEl.hidden = false;
    codeErrorsEl.textContent = errs.join('\n');
  }

  function setCodeEditor(value, { enable = true } = {}) {
    lastCode = value || '';
    suppressCodeInput = true;
    if (codeApplyTimer) {
      clearTimeout(codeApplyTimer);
      codeApplyTimer = null;
    }
    if (codeOut) {
      codeOut.value = lastCode;
      codeOut.disabled = !enable || !lastCode;
    }
    // Keep suppression until after any sync/async input events from the value write.
    requestAnimationFrame(() => {
      suppressCodeInput = false;
    });
    if (btnCopy) btnCopy.disabled = !lastCode;
  }

  function setCodeStatus(text) {
    if (codeStatus) codeStatus.textContent = text || '';
  }

  function updateCodeTips(format) {
    if (!codeTips) return;
    const fmt = String(format || 'jsx').toLowerCase();
    let items;
    if (fmt === 'vue') {
      items = [
        ['Change a prop', 'edit values like <code>label="Subscribe"</code> or <code>variant="primary"</code>. Bound values use <code>:size="\'small\'"</code>.'],
        [
          'Field validation',
          'on fields, add <code>showError</code> and <code>error="Enter a valid email"</code>. Help text: <code>showDescription</code> <code>description="…"</code>.',
        ],
        ['Booleans', 'add a bare flag (<code>disabled</code> / <code>showError</code>) or remove it; use <code>:showError="true"</code> when needed.'],
        ['Comments', '<code>&lt;!-- notes --&gt;</code> in the template (and <code>//</code> in script) are fine and ignored by the preview.'],
        ['Stay in catalog', 'only contracted component names refresh the preview; invented tags show an error instead.'],
      ];
    } else if (fmt === 'html' || fmt === 'web-component' || fmt === 'webcomponent') {
      items = [
        ['Change a prop', 'edit attributes like <code>label="Subscribe"</code> or <code>variant="primary"</code> on the generated tags.'],
        [
          'Field validation',
          'on fields, add <code>showError</code> and <code>error="Enter a valid email"</code>. Help text: <code>showDescription</code> <code>description="…"</code>.',
        ],
        ['Booleans', 'add a bare attribute (<code>disabled</code> / <code>showError</code>) or remove it.'],
        ['Comments', '<code>&lt;!-- notes --&gt;</code> are fine and ignored by the preview.'],
        ['Stay in catalog', 'only contracted component tags/classes refresh the preview; invented ones show an error instead.'],
      ];
    } else {
      items = [
        ['Change a prop', 'edit values like <code>label="Subscribe"</code> or <code>variant="primary"</code>. Preview updates after you pause typing.'],
        [
          'Field validation',
          'on <code>InputField</code> / <code>TextareaField</code> / <code>SelectField</code>, add <code>showError</code> and <code>error="Enter a valid email"</code>. Optional help: <code>showDescription</code> <code>description="…"</code>.',
        ],
        ['Booleans', 'add a bare flag (<code>disabled</code>, <code>showError</code>) or remove it; use <code>{true}</code> / <code>{false}</code> when needed.'],
        ['Comments', '<code>// notes</code> or <code>{/* notes */}</code> are fine and ignored by the preview.'],
        ['Stay in catalog', 'only contracted component names refresh the preview; invented tags show an error instead.'],
      ];
    }
    codeTips.innerHTML = items
      .map(([title, body]) => `<li><strong>${title}</strong> — ${body}</li>`)
      .join('');
  }

  async function applyCodeFromEditor() {
    if (busy || applyingCode || !session?.ok) return;
    const code = codeOut?.value ?? '';
    if (!code.trim()) return;
    applyingCode = true;
    setCodeStatus('Updating preview…');
    try {
      const result = await window.companionApi.applyCode(code, currentTheme(), lastMessages);
      if (!result.ok) {
        showCodeErrors(result.errors || ['Could not apply that code to the catalog.']);
        setCodeStatus('Fix errors to update preview');
        return;
      }
      lastCode = code;
      lastMessages = result.messages || null;
      lastFlowId = null;
      showCodeErrors([]);
      emptyState.hidden = true;
      previewFrame.hidden = false;
      recipeJson.textContent = JSON.stringify(result.messages, null, 2);
      if (setPreview(result, result.previewHtml)) {
        surfaceRoot.hidden = true;
        if (previewIframe) previewIframe.hidden = false;
      }
      previewSub.textContent = 'Updated from code edit';
      setCodeStatus('Preview updated');
      setTimeout(() => {
        if (codeStatus?.textContent === 'Preview updated') setCodeStatus('');
      }, 1600);
    } catch (err) {
      showCodeErrors([String(err)]);
      setCodeStatus('Update failed');
    } finally {
      applyingCode = false;
    }
  }

  function scheduleCodeApply() {
    if (suppressCodeInput) return;
    if (codeApplyTimer) clearTimeout(codeApplyTimer);
    setCodeStatus('Pending…');
    codeApplyTimer = setTimeout(() => {
      codeApplyTimer = null;
      applyCodeFromEditor();
    }, 400);
  }

  function setSystemStatus(s) {
    if (!s?.ok) {
      systemDot.className = 'dot red';
      systemLabel.textContent = 'No design system connected';
      systemMeta.textContent =
        s?.error ||
        'Open Console Monitor and select a system — this playground follows that choice.';
      btnGenerate.disabled = true;
      return;
    }
    systemDot.className = 'dot green';
    systemLabel.textContent = s.profile?.name || s.profile?.id || 'Design system';
    updateKeyHint(s.settings);
    btnGenerate.disabled = busy;
  }

  function renderStarters() {
    startersEl.innerHTML = '';
    for (const text of STARTERS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.addEventListener('click', () => {
        promptEl.value = text;
        promptEl.focus();
      });
      startersEl.appendChild(b);
    }
  }

  function findComponents(messages) {
    const map = new Map();
    for (const msg of messages || []) {
      for (const node of msg.updateComponents?.components || []) {
        if (node.id) map.set(node.id, node);
      }
    }
    return map;
  }

  function renderNode(node, byId) {
    if (!node) return document.createTextNode('');
    const type = node.component;

    if (type === 'Column') {
      const el = document.createElement('div');
      el.className = `surface-column gap-${node.gap || 'md'}`;
      for (const childId of node.children || []) {
        el.appendChild(renderNode(byId.get(childId), byId));
      }
      return el;
    }

    if (type === 'Text') {
      const el = document.createElement('p');
      el.className = `surface-text ${node.variant || 'body'}`;
      el.textContent = node.text || '';
      return el;
    }

    const el = document.createElement('div');
    const lower = type.toLowerCase();
    const isField = lower.includes('field') || lower.includes('input') || lower.includes('select');
    const isCard = lower.includes('card') || lower.includes('dialog') || lower.includes('notification');
    el.className = isField ? 'host-widget host-field' : isCard ? 'host-widget host-card' : 'host-widget';
    el.dataset.component = type;
    if (node.variant) el.dataset.variant = String(node.variant);
    if (node.size) el.dataset.size = String(node.size);
    if (node.disabled) el.dataset.disabled = 'true';

    const label =
      node.label ||
      node.text ||
      node.placeholder ||
      (typeof node.children === 'string' ? node.children : null) ||
      type;
    const title = document.createElement('strong');
    title.textContent = String(label);
    el.appendChild(title);
    return el;
  }

  function paintPreviewFallback(messages) {
    const byId = findComponents(messages);
    const root = byId.get('root') || byId.get('subject');
    surfaceRoot.hidden = false;
    if (previewIframe) previewIframe.hidden = true;
    surfaceRoot.innerHTML = '';
    if (!root) {
      surfaceRoot.innerHTML = '<div class="meta">Nothing to preview.</div>';
      return;
    }
    surfaceRoot.appendChild(renderNode(root, byId));
  }

  async function paintPreview(messages, result) {
    lastMessages = messages;
    recipeJson.textContent = JSON.stringify(messages, null, 2);
    if (setPreview(result, result?.previewHtml)) {
      surfaceRoot.hidden = true;
      previewIframe.hidden = false;
      return result?.previewMeta || {
        hasDsCss: true,
        cssFileCount: result?.previewMeta?.cssFileCount,
      };
    }
    try {
      const built = await window.companionApi.buildPreview(messages, currentTheme());
      if (built?.ok && setPreview(built, built.html)) {
        surfaceRoot.hidden = true;
        previewIframe.hidden = false;
        return {
          hasDsCss: built.hasDsCss,
          cssFileCount: built.cssFileCount,
          foundationFiles: built.foundationFiles,
        };
      }
    } catch {
      /* fall through */
    }
    paintPreviewFallback(messages);
    return { hasDsCss: false };
  }

  function setRefineVisible(show) {
    if (!refineBlock) return;
    refineBlock.hidden = !show;
  }

  async function showResult(result, usedPrompt) {
    emptyState.hidden = true;
    previewFrame.hidden = false;
    lastMessages = result.messages || null;
    lastFlowId = result.flow?.id || result.flowId || lastFlowId;
    lastPrompt = usedPrompt || result.prompt || lastPrompt;
    const meta = await paintPreview(result.messages, result);
    setCodeEditor(result.code?.code || '', { enable: true });
    showCodeErrors([]);
    setCodeStatus('');
    updateCodeTips(result.code?.language || 'jsx');
    codeHint.textContent = result.code?.filename
      ? `${result.code.filename} · edit props or comments below · ${result.profileName || 'your system'} contracts`
      : 'Edit props or comments below to update the preview';
    const sourceNote =
      result.source === 'llm'
        ? 'Built with AI (catalog-checked)'
        : result.source === 'heuristic-fallback'
          ? 'Local build (AI draft needed fixes)'
          : 'Built from your component library';
    const hostNote = meta?.host ? ` · host ${meta.host}` : '';
    const cssNote =
      meta?.hasDsCss === false
        ? ' · styles missing for this system'
        : meta?.cssFileCount
          ? ` · ${meta.cssFileCount} foundation & component styles`
          : '';
    previewSub.textContent = sourceNote + hostNote + cssNote;
    setRefineVisible(true);
    if (result.errors?.length) showErrors(result.errors);
    else showErrors([]);
  }

  async function runGenerate({ refine } = { refine: false }) {
    if (busy) return;
    const prompt = refine ? refineEl.value.trim() : promptEl.value.trim();
    if (!prompt) {
      showErrors([
        refine
          ? 'Describe what to change in the preview.'
          : 'Describe the experience you want to build.',
      ]);
      return;
    }
    if (!session?.ok) {
      showErrors(['Open Console Monitor and select a design system first.']);
      return;
    }
    if (refine && !lastMessages) {
      showErrors(['Build a preview first, then refine it.']);
      return;
    }
    busy = true;
    btnGenerate.disabled = true;
    if (btnRefine) btnRefine.disabled = true;
    genStatus.textContent = refine ? 'Updating…' : 'Building…';
    showErrors([]);
    try {
      const result = await window.companionApi.generate(prompt, currentTheme(), {
        refine: Boolean(refine),
        priorPrompt: refine ? lastPrompt : null,
        priorMessages: refine ? lastMessages : null,
      });
      if (!result.ok) {
        showErrors(result.errors || ['Could not build that from this design system.']);
        genStatus.textContent = '';
        return;
      }
      if (!refine) lastFlowId = null;
      // Prefer server-combined prompt so chained refines keep one prior transcript.
      await showResult(
        result,
        refine ? result.prompt || `${lastPrompt}\n\nUpdate: ${prompt}` : prompt
      );
      if (refine) refineEl.value = '';
      genStatus.textContent = 'Done';
    } catch (err) {
      showErrors([String(err)]);
      genStatus.textContent = '';
    } finally {
      busy = false;
      btnGenerate.disabled = !session?.ok;
      if (btnRefine) btnRefine.disabled = !session?.ok;
    }
  }

  btnGenerate.addEventListener('click', () => {
    runGenerate({ refine: false });
  });
  btnRefine?.addEventListener('click', () => {
    runGenerate({ refine: true });
  });
  btnNew?.addEventListener('click', () => {
    lastMessages = null;
    lastFlowId = null;
    lastPrompt = '';
    lastCode = '';
    if (refineEl) refineEl.value = '';
    setRefineVisible(false);
    promptEl.value = '';
    promptEl.focus();
    emptyState.hidden = false;
    previewFrame.hidden = true;
    setCodeEditor('', { enable: false });
    showCodeErrors([]);
    setCodeStatus('');
    codeHint.textContent =
      'After you build a preview, edit the code here to update it. Only contracted components and props apply.';
    previewSub.textContent = 'Waiting for a description';
    recipeJson.textContent = '';
    showErrors([]);
    genStatus.textContent = '';
  });

  promptEl.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      runGenerate({ refine: false });
    }
  });
  refineEl?.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      runGenerate({ refine: true });
    }
  });

  codeOut?.addEventListener('input', () => {
    scheduleCodeApply();
  });

  btnCopy.addEventListener('click', async () => {
    const text = codeOut?.value || lastCode;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      btnCopy.textContent = 'Copied';
      setTimeout(() => {
        btnCopy.textContent = 'Copy';
      }, 1200);
    } catch {
      btnCopy.textContent = 'Copy failed';
    }
  });

  function populateFlows() {
    if (!flowSelect) return;
    const kind = flowKind?.value || 'all';
    const flows = (session?.flows || []).filter((f) => kind === 'all' || f.kind === kind);
    flowSelect.innerHTML = '';
    if (!flows.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No patterns/recipes in this pack';
      flowSelect.appendChild(opt);
      if (btnRunFlow) btnRunFlow.disabled = true;
      return;
    }
    for (const f of flows) {
      const opt = document.createElement('option');
      opt.value = f.id;
      opt.textContent = `${f.kind === 'recipes' ? 'Recipe' : 'Pattern'} · ${f.name}`;
      flowSelect.appendChild(opt);
    }
    if (btnRunFlow) btnRunFlow.disabled = !session?.ok;
  }

  function setMode(mode) {
    uiMode = mode;
    const describe = mode === 'describe';
    if (modeDescribePanel) modeDescribePanel.hidden = !describe;
    if (modeFlowsPanel) modeFlowsPanel.hidden = describe;
    modeDescribeBtn?.classList.toggle('is-active', describe);
    modeFlowsBtn?.classList.toggle('is-active', !describe);
    modeDescribeBtn?.setAttribute('aria-selected', describe ? 'true' : 'false');
    modeFlowsBtn?.setAttribute('aria-selected', describe ? 'false' : 'true');
    if (!describe) populateFlows();
  }

  async function runFlow() {
    if (busy) return;
    const flowId = flowSelect?.value;
    if (!flowId) {
      showErrors(['Choose a pattern or recipe.']);
      return;
    }
    if (!session?.ok) {
      showErrors(['Open Console Monitor and select a design system first.']);
      return;
    }
    busy = true;
    if (btnRunFlow) btnRunFlow.disabled = true;
    if (flowStatus) flowStatus.textContent = 'Running…';
    showErrors([]);
    try {
      const result = await window.companionApi.runFlow(flowId, currentTheme());
      if (!result.ok) {
        showErrors(result.errors || ['Could not run that flow.']);
        if (flowStatus) flowStatus.textContent = '';
        return;
      }
      lastFlowId = flowId;
      await showResult({ ...result, flowId }, result.flow?.name || flowId);
      setRefineVisible(false);
      if (flowStatus) {
        flowStatus.textContent = result.blueprint
          ? `Blueprint · ${result.blueprint}`
          : result.source?.includes('storybook')
            ? 'Storybook host'
            : 'Done';
      }
      genStatus.textContent = '';
    } catch (err) {
      showErrors([String(err)]);
      if (flowStatus) flowStatus.textContent = '';
    } finally {
      busy = false;
      if (btnRunFlow) btnRunFlow.disabled = !session?.ok;
    }
  }

  function applySession(s) {
    session = s;
    setSystemStatus(s);
    if (s?.preview?.host) {
      systemMeta.textContent = `${s.components?.length || 0} contracted components · preview host ${s.preview.host}`;
    }
    if (uiMode === 'flows') populateFlows();
  }

  modeDescribeBtn?.addEventListener('click', () => setMode('describe'));
  modeFlowsBtn?.addEventListener('click', () => setMode('flows'));
  flowKind?.addEventListener('change', populateFlows);
  btnRunFlow?.addEventListener('click', () => {
    runFlow();
  });

  themeLightBtn?.addEventListener('click', () => applyThemePref('sds-light'));
  themeSystemBtn?.addEventListener('click', () => applyThemePref('sds-system'));
  themeDarkBtn?.addEventListener('click', () => applyThemePref('sds-dark'));

  const onSystemThemeChange = () => {
    if (readThemePref() === 'sds-system') applyThemePref('sds-system');
  };
  if (typeof systemDarkMq.addEventListener === 'function') {
    systemDarkMq.addEventListener('change', onSystemThemeChange);
  } else if (typeof systemDarkMq.addListener === 'function') {
    systemDarkMq.addListener(onSystemThemeChange);
  }
  window.addEventListener('resize', () => syncThemeThumb(false));

  renderStarters();
  setMode('describe');

  (async () => {
    let theme = readThemePref();
    try {
      const fromMain = await window.companionApi.getTheme?.();
      if (fromMain === 'sds-dark' || fromMain === 'sds-light' || fromMain === 'sds-system') {
        theme = fromMain;
      }
    } catch {}
    applyThemePref(theme, { animate: false, rebuildPreview: false });
  })();

  window.companionApi.getSession().then(applySession).catch((err) => {
    setSystemStatus({ ok: false, error: String(err) });
  });
  window.companionApi.onSession(applySession);
})();
