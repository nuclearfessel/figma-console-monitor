/**
 * Design System Playground — Phase B: describe → catalog-bound UI + copyable code.
 */
const { app, BrowserWindow, ipcMain, protocol, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const { loadContractsFromProfile } = require('./lib/load-contracts');
const { compileCatalog } = require('./lib/compile-catalog');
const { validateRecipe } = require('./lib/validate-recipe');
const { generateRecipe } = require('./lib/generate-recipe');
const { exportCode } = require('./lib/export-code');
const { buildHostedPreview, resolvePreviewConfig } = require('./lib/hosts');
const { listFlows, composeFlowRecipe } = require('./lib/flow-runner');
const { readSettings, writeSettings, publicSettings } = require('./lib/settings');
const { parseExportedCode } = require('./lib/parse-exported-code');
const { composeMessagesFromNodes } = require('./lib/compose-surface');

function normalizeThemePref(theme) {
  if (theme === 'sds-dark' || theme === 'sds-light' || theme === 'sds-system') return theme;
  return 'sds-system';
}

function resolveTheme(pref) {
  const p = normalizeThemePref(pref);
  if (p === 'sds-dark') return 'sds-dark';
  if (p === 'sds-light') return 'sds-light';
  return nativeTheme.shouldUseDarkColors ? 'sds-dark' : 'sds-light';
}

function themeBackground(resolved) {
  return resolved === 'sds-dark' ? '#111111' : '#F5F5F5';
}

function currentThemePref() {
  return normalizeThemePref(readSettings(app.getPath('userData')).theme);
}

function applyWindowThemeBackground() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.setBackgroundColor(themeBackground(resolveTheme(currentThemePref())));
}

function codeOptsFromProfile(profile) {
  const preview = resolvePreviewConfig(profile || {});
  const code = profile?.preview?.code || {};
  return {
    profileName: profile?.name,
    format: code.format || 'jsx',
    importFrom: code.importFrom || '@/components',
    classPrefix: preview.classPrefix || '',
  };
}

function runPreview(session, messages, theme, flow) {
  return buildHostedPreview({
    dsRoot: session.profile?.dsRoot || session.dsRoot,
    profile: session.profile,
    catalog: session.catalog,
    messages: messages || [],
    theme: theme === 'sds-dark' ? 'sds-dark' : 'sds-light',
    flow: flow || null,
  });
}

const MONITOR_ROOT = path.resolve(__dirname, '..');
const ACTIVE_PATH = path.join(MONITOR_ROOT, 'shared', 'active-check-profile.json');

let mainWindow = null;
let watchTimer = null;
let lastFingerprint = '';
let latestPreviewHtml =
  '<!DOCTYPE html><html><body style="font:13px sans-serif;padding:24px;color:#757575">Waiting for preview…</body></html>';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'companion-preview',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true,
      stream: true,
    },
  },
]);

function publishPreview(html) {
  latestPreviewHtml =
    html ||
    '<!DOCTYPE html><html><body style="font:13px sans-serif;padding:24px;color:#757575">Nothing to preview.</body></html>';
  return `companion-preview://local/preview?t=${Date.now()}`;
}

function readActivePointer() {
  try {
    if (!fs.existsSync(ACTIVE_PATH)) return { profileId: null, mode: null };
    const j = JSON.parse(fs.readFileSync(ACTIVE_PATH, 'utf8'));
    return {
      profileId: j.profileId || null,
      mode: j.mode || null,
      profile: j.profile || null,
    };
  } catch {
    return { profileId: null, mode: null };
  }
}

function buildSession() {
  const pointer = readActivePointer();
  const loaded = loadContractsFromProfile();
  if (!loaded.ok) {
    return {
      ok: false,
      error: loaded.error,
      pointer,
      profile: loaded.profile,
      catalog: null,
      components: [],
      contractsDir: loaded.contractsDir,
      settings: publicSettings(app.getPath('userData')),
    };
  }
  if (loaded.profile) loaded.profile.mode = pointer.mode;
  const catalog = compileCatalog(loaded);
  const components = (loaded.contracts || [])
    .filter((c) => catalog.components[c.name] && !catalog.components[c.name]['x-contract']?.layoutPrimitive)
    .map((c) => {
      const meta = catalog.components[c.name]['x-contract'];
      return {
        name: c.name,
        storybookTitle: meta.storybookTitle,
        behaviors: meta.behaviors || [],
        playgroundProps: meta.playgroundProps || [],
      };
    });

  const flows = listFlows(loaded.profile);
  const preview = resolvePreviewConfig(loaded.profile);
  return {
    ok: true,
    error: null,
    pointer,
    profile: loaded.profile,
    catalog,
    components,
    flows,
    preview,
    contractsDir: loaded.contractsDir,
    dsRoot: loaded.profile?.dsRoot || loaded.dsRoot || null,
    settings: publicSettings(app.getPath('userData')),
  };
}

function sessionFingerprint(session) {
  return JSON.stringify({
    ok: session.ok,
    profileId: session.profile?.id,
    mode: session.pointer?.mode,
    n: session.components?.length,
    catalogId: session.catalog?.catalogId,
    err: session.error,
    hasKey: session.settings?.hasApiKey,
  });
}

function broadcastSession() {
  const session = buildSession();
  const fp = sessionFingerprint(session);
  if (fp === lastFingerprint) return session;
  lastFingerprint = fp;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('companion:session', session);
  }
  return session;
}

function createWindow() {
  const bg = themeBackground(resolveTheme(currentThemePref()));
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 1120,
    minHeight: 700,
    title: 'Design System Playground',
    frame: false,
    backgroundColor: bg,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindow.loadFile(path.join(__dirname, 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function startWatch() {
  if (watchTimer) clearInterval(watchTimer);
  watchTimer = setInterval(() => {
    try {
      broadcastSession();
    } catch {
      /* ignore */
    }
  }, 1500);
  try {
    fs.watchFile(ACTIVE_PATH, { interval: 800 }, () => broadcastSession());
  } catch {
    /* ignore */
  }
}

app.whenReady().then(() => {
  protocol.handle('companion-preview', () =>
    new Response(latestPreviewHtml, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      },
    })
  );
  createWindow();
  startWatch();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (watchTimer) clearInterval(watchTimer);
  try {
    fs.unwatchFile(ACTIVE_PATH);
  } catch {
    /* ignore */
  }
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('companion:getSession', () => buildSession());

ipcMain.handle('companion:getSettings', () => publicSettings(app.getPath('userData')));

ipcMain.handle('companion:theme:get', () => currentThemePref());

ipcMain.handle('companion:theme:set', (_evt, theme) => {
  const next = normalizeThemePref(theme);
  writeSettings(app.getPath('userData'), { theme: next });
  applyWindowThemeBackground();
  return next;
});

nativeTheme.on('updated', () => {
  if (currentThemePref() === 'sds-system') applyWindowThemeBackground();
});

ipcMain.handle('companion:saveSettings', (_evt, partial) => {
  const pub = writeSettings(app.getPath('userData'), partial || {});
  lastFingerprint = '';
  broadcastSession();
  return pub;
});

ipcMain.handle('companion:generate', async (_evt, { prompt, theme, refine, priorPrompt, priorMessages }) => {
  const session = buildSession();
  if (!session.ok || !session.catalog) {
    return {
      ok: false,
      errors: [
        'No design system is connected. Open Console Monitor and select a system first.',
      ],
      messages: [],
      code: null,
      source: null,
    };
  }
  const settings = readSettings(app.getPath('userData'));
  const result = await generateRecipe(session.catalog, prompt, settings, {
    refine: Boolean(refine),
    priorPrompt,
    priorMessages,
  });
  if (!result.ok) {
    return {
      ok: false,
      errors: result.errors || [
        'Could not build that experience from this design system.',
      ],
      messages: [],
      code: null,
      source: result.source,
    };
  }
  const code = exportCode(session.catalog, result.messages, codeOptsFromProfile(session.profile));
  const preview = runPreview(session, result.messages, theme);
  const previewUrl = publishPreview(preview.html);
  return {
    ok: true,
    errors: result.errors || [],
    warnings: result.warnings || [],
    messages: result.messages,
    code,
    previewHtml: preview.html,
    previewUrl,
    previewMeta: {
      host: preview.host,
      cssFileCount: preview.cssFileCount,
      hasDsCss: preview.hasDsCss,
      foundationFiles: preview.foundationFiles || [],
    },
    source: result.source,
    prompt: result.prompt || prompt,
    profileName: session.profile?.name,
    dsRoot: session.dsRoot || session.profile?.dsRoot || null,
  };
});

ipcMain.handle('companion:buildPreview', (_evt, { messages, theme, flowId }) => {
  const session = buildSession();
  if (!session.ok) {
    return { ok: false, html: '', error: session.error };
  }
  let flow = null;
  let msgs = messages || [];
  if (flowId) {
    flow = (session.flows || []).find((f) => f.id === flowId) || null;
  }
  const preview = runPreview(session, msgs, theme, flow);
  const previewUrl = publishPreview(preview.html);
  return {
    ok: preview.ok !== false,
    html: preview.html,
    previewUrl,
    host: preview.host,
    cssFileCount: preview.cssFileCount,
    hasDsCss: preview.hasDsCss,
    foundationFiles: preview.foundationFiles || [],
  };
});

ipcMain.handle('companion:applyCode', (_evt, { code, theme, priorMessages }) => {
  const session = buildSession();
  if (!session.ok || !session.catalog) {
    return {
      ok: false,
      errors: [
        'No design system is connected. Open Console Monitor and select a system first.',
      ],
      messages: [],
    };
  }
  const opts = codeOptsFromProfile(session.profile);
  const parsed = parseExportedCode({
    code: code || '',
    format: opts.format,
    catalog: session.catalog,
    classPrefix: opts.classPrefix,
  });
  if (!parsed.ok) {
    return {
      ok: false,
      errors: parsed.errors?.length
        ? parsed.errors
        : ['Could not read catalog components from that code.'],
      messages: [],
      nodes: parsed.nodes || [],
    };
  }
  const composed = composeMessagesFromNodes(session.catalog, parsed.nodes, {
    priorMessages: priorMessages || [],
  });
  if (!composed.ok) {
    return {
      ok: false,
      errors: composed.errors || ['Edited code failed catalog validation.'],
      messages: composed.messages || [],
      nodes: parsed.nodes,
    };
  }
  const preview = runPreview(session, composed.messages, theme);
  const previewUrl = publishPreview(preview.html);
  return {
    ok: true,
    errors: [],
    messages: composed.messages,
    nodes: parsed.nodes,
    previewHtml: preview.html,
    previewUrl,
    previewMeta: {
      host: preview.host,
      cssFileCount: preview.cssFileCount,
      hasDsCss: preview.hasDsCss,
      foundationFiles: preview.foundationFiles || [],
    },
    format: opts.format,
    profileName: session.profile?.name,
  };
});

ipcMain.handle('companion:runFlow', async (_evt, { flowId, theme }) => {
  const session = buildSession();
  if (!session.ok || !session.catalog) {
    return {
      ok: false,
      errors: ['No design system is connected.'],
    };
  }
  const flow = (session.flows || []).find((f) => f.id === flowId);
  if (!flow) {
    return { ok: false, errors: ['That pattern or recipe was not found in this pack.'] };
  }

  // Prefer Storybook host when profile asks for it; otherwise catalog blueprint.
  if (session.preview?.host === 'storybook' && flow.storybookTitle) {
    const preview = runPreview(session, [], theme, flow);
    const previewUrl = publishPreview(preview.html);
    return {
      ok: true,
      errors: [],
      messages: [],
      code: {
        language: 'text',
        filename: 'storybook-url.txt',
        code: `${flow.storybookTitle}\n`,
      },
      previewHtml: preview.html,
      previewUrl,
      previewMeta: { host: 'storybook', hasDsCss: true, cssFileCount: 0 },
      source: 'flow-storybook',
      flow,
      profileName: session.profile?.name,
    };
  }

  const composed = composeFlowRecipe(session.catalog, flow);
  if (!composed.ok) {
    // Fall back to Storybook iframe if we have a title
    if (flow.storybookTitle) {
      const preview = buildHostedPreview({
        dsRoot: session.dsRoot,
        profile: { ...session.profile, preview: { ...(session.profile.preview || {}), host: 'storybook' } },
        catalog: session.catalog,
        messages: [],
        theme,
        flow,
      });
      const previewUrl = publishPreview(preview.html);
      return {
        ok: true,
        errors: composed.errors || [],
        messages: [],
        code: {
          language: 'text',
          filename: 'storybook-url.txt',
          code: `Open Storybook: ${flow.storybookTitle}\n`,
        },
        previewHtml: preview.html,
        previewUrl,
        previewMeta: { host: 'storybook', hasDsCss: true, cssFileCount: 0 },
        source: 'flow-storybook-fallback',
        flow,
        profileName: session.profile?.name,
      };
    }
    return {
      ok: false,
      errors: composed.errors || ['Could not run that flow.'],
      flow,
    };
  }

  const code = exportCode(session.catalog, composed.messages, codeOptsFromProfile(session.profile));
  const preview = runPreview(session, composed.messages, theme, flow);
  const previewUrl = publishPreview(preview.html);
  return {
    ok: true,
    errors: [],
    messages: composed.messages,
    code,
    previewHtml: preview.html,
    previewUrl,
    previewMeta: {
      host: preview.host,
      cssFileCount: preview.cssFileCount,
      hasDsCss: preview.hasDsCss,
      foundationFiles: preview.foundationFiles || [],
    },
    source: 'flow',
    flow,
    blueprint: composed.blueprint,
    profileName: session.profile?.name,
  };
});

ipcMain.handle('companion:validate', (_evt, { messages }) => {
  const session = buildSession();
  if (!session.ok || !session.catalog) {
    return { ok: false, errors: [session.error || 'No catalog'] };
  }
  return validateRecipe(session.catalog, messages || []);
});

ipcMain.on('companion:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
});

ipcMain.on('companion:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});
