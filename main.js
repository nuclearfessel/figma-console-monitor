const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { LanRelay, pickLanIPv4 } = require('./lib/lan-relay');
const { loadPack, publicStatus } = require('./lib/system-status');
const { sync: syncSystemStatus } = require('./lib/sync-system-status');
const {
  defaultPath: dismissedUntrackedPath,
  loadDismissedSet,
  dismissUntracked,
  clearDismissed,
} = require('./lib/dismissed-untracked');
const { fixLiveDrifts } = require('./lib/fix-live-drifts');
const {
  matchConnectedFile,
  startForegroundWatcher,
} = require('./lib/figma-foreground');
const {
  maybeAutoSwitch,
  designSystemInfo,
  ensureBridgeObservedProfiles,
  setActiveProfile,
  getActiveState,
} = require('./lib/check/registry');
const { setWritableMonitorRoot } = require('./lib/pack-store');
const { loadLiveCatalog, rememberDsRoot, resolveLiveDsRoot } = require('./lib/live-surfaces');
const { resolveApiKey: resolveCursorApiKey } = require('./lib/cursor-agent-adapter');
const { createAgentBridge } = require('./lib/agent-bridge');
const { createAgentBridgeServer, DEFAULT_PORT: AGENT_BRIDGE_PORT } = require('./lib/agent-bridge-server');

const PORT_START = 9223;
const PORT_END = 9232;
// Prefer IPv4 first — MCP 2.5.1 may fall back to 127.0.0.1 when ::1 is unreachable.
const CANDIDATE_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const DEFAULT_RELAY_PORT = 9323;
const MONITOR_API_VERSION = require('./shared/monitor-api-version.json').monitorApiVersion;

// One monitor owns the LAN relay port. A second instance used to show its own QR/token
// while the first still served 9323 — phones scanned B, relay expected A → endless 401.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let tray = null;
let panel = null;
let current = { port: null, host: null };
let discoveryTimer = null;
let relay = null;
let relayEnabled = true;
let agentBridge = null;
let agentBridgeServer = null;
let lastAgentStatus = null;
let relayPort = DEFAULT_RELAY_PORT;
let relayToken = null;
/** Last relay listen error (e.g. EADDRINUSE) for Settings copy. */
let relayListenError = null;
/** @type {{ connectedFiles?: any[], activeFile?: any, targetLocked?: boolean } | null} */
let lastMonitorSnapshot = null;
let lastFollowedFileKey = null;
let foregroundWatcher = null;
let lastDesignSystemProfileId = null;

function notifyDesignSystem(info) {
  if (panel && !panel.isDestroyed()) {
    panel.webContents.send('design-system:changed', info);
  }
}

/**
 * Register Bridge-observed libraries that lack a Check! profile, then auto-switch
 * when the active file maps to another profile.
 */
function considerDesignSystemSwitch(fileKey, snapshot = null) {
  let observed = { created: [] };
  try {
    if (snapshot) observed = ensureBridgeObservedProfiles(snapshot) || { created: [] };
  } catch (err) {
    console.error('ensureBridgeObservedProfiles failed', err);
  }
  const result = maybeAutoSwitch(fileKey);
  const state = getActiveState();
  const switched = !!result.switched || state.profileId !== lastDesignSystemProfileId;
  if (switched || (observed.created && observed.created.length)) {
    lastDesignSystemProfileId = state.profileId;
    notifyDesignSystem({
      ...designSystemInfo(),
      switched: !!result.switched,
      reason: result.reason || (observed.created?.length ? 'bridge-observed' : null),
      observedCreated: observed.created || [],
    });
  }
  return result;
}

function settingsPath() {
  return path.join(app.getPath('userData'), 'relay-settings.json');
}

function loadSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), 'utf8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function saveSettings(partial) {
  const next = { ...loadSettings(), ...partial };
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2));
  return next;
}

function ensureToken() {
  const s = loadSettings();
  if (s.token && typeof s.token === 'string' && s.token.length >= 16) {
    relayToken = s.token;
  } else {
    relayToken = crypto.randomBytes(24).toString('base64url');
    saveSettings({ token: relayToken });
  }
  if (typeof s.relayPort === 'number') relayPort = s.relayPort;
  if (typeof s.relayEnabled === 'boolean') relayEnabled = s.relayEnabled;
}

/** Keep memory token = disk token = live relay token (prevents QR/auth drift). */
function syncRelayToken() {
  ensureToken();
  if (relay && relayToken) relay.setToken(relayToken);
}

function iconPath(name) {
  return path.join(__dirname, 'assets', name);
}

function loadIcon(name) {
  const img = nativeImage.createFromPath(iconPath(name));
  return img.isEmpty() ? nativeImage.createEmpty() : img;
}

function setTrayState(state) {
  if (!tray) return;
  const file =
    state === 'green' ? 'tray-green.png' :
    state === 'yellow' ? 'tray-yellow.png' :
    'tray-red.png';
  tray.setImage(loadIcon(file));
  const tip =
    state === 'green' ? 'Connected — Figma is sharing on this PC' :
    state === 'yellow' ? 'PC helper is running, but open Desktop Bridge in Figma' :
    "Can't find the PC helper — open Cursor with Figma Console connected";
  tray.setToolTip(tip);
}

function baseUrl(host, port) {
  return `http://${host}:${port}`;
}

function fetchJson(url, timeoutMs = 1200) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data) });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

function postJson(url, payload, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload || {});
    const u = new URL(url);
    const req = http.request(
      {
        hostname: u.hostname === '[::1]' ? '::1' : u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: timeoutMs,
      },
      (res) => {
        let data = '';
        res.on('data', (c) => { data += c; });
        res.on('end', () => {
          try {
            resolve({
              status: res.statusCode,
              body: data ? JSON.parse(data) : null,
            });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

/**
 * When the designer switches Figma file windows, Bridge does not fire
 * selection/viewport — follow the OS foreground window title instead.
 */
async function followForegroundFigmaFile(title) {
  if (!current?.port || !current?.host) return;
  const snap = lastMonitorSnapshot;
  if (!snap || snap.targetLocked) return;
  const files = snap.connectedFiles || [];
  if (files.length < 2) return;

  const match = matchConnectedFile(title, files);
  if (!match?.fileKey) return;
  if (match.fileKey === lastFollowedFileKey) return;
  if (snap.activeFile?.fileKey === match.fileKey) {
    lastFollowedFileKey = match.fileKey;
    return;
  }

  try {
    const { status, body } = await postJson(
      `${baseUrl(current.host, current.port)}/monitor/active`,
      { fileKey: match.fileKey, reason: 'os-foreground' }
    );
    if (status === 200 && body?.ok) {
      lastFollowedFileKey = match.fileKey;
      lastMonitorSnapshot = {
        ...snap,
        activeFile: {
          ...(snap.activeFile || {}),
          fileKey: match.fileKey,
          fileName: match.fileName,
        },
      };
      considerDesignSystemSwitch(match.fileKey, lastMonitorSnapshot);
    }
  } catch {
    // MCP may be restarting
  }
}

async function discoverEndpoint() {
  let healthOnly = null;
  for (let port = PORT_START; port <= PORT_END; port++) {
    for (const host of CANDIDATE_HOSTS) {
      try {
        const { status, body } = await fetchJson(`${baseUrl(host, port)}/health`);
        if (status !== 200 || !body || body.status !== 'ok') continue;
        try {
          const mon = await fetchJson(`${baseUrl(host, port)}/monitor`);
          if (mon.status === 200 && mon.body && mon.body.status === 'ok') {
            return { port, host };
          }
        } catch {
          if (!healthOnly) healthOnly = { port, host };
        }
      } catch {
        // next
      }
    }
  }
  return healthOnly;
}

function pairingInfo() {
  const lan = pickLanIPv4();
  const ip = lan?.address || null;
  const tokenOk = typeof relayToken === 'string' && relayToken.length >= 16;
  const pairUrl =
    ip && tokenOk ? `fcm://${ip}:${relayPort}?token=${encodeURIComponent(relayToken)}` : null;
  const httpUrl =
    ip && tokenOk
      ? `http://${ip}:${relayPort}/monitor?token=${encodeURIComponent(relayToken)}`
      : null;
  return {
    enabled: !!relayEnabled,
    listening: !!(relay && relay.isListening),
    port: relayPort,
    token: tokenOk ? relayToken : null,
    lanIp: ip,
    lanName: lan?.name || null,
    pairUrl,
    httpUrl,
    monitorApiVersion: MONITOR_API_VERSION,
    mcp: current.port ? current : null,
    listenError: relayListenError,
  };
}

async function pushRelayInfo() {
  if (!panel || panel.isDestroyed()) return;
  const info = pairingInfo();
  let qrDataUrl = null;
  if (info.pairUrl) {
    try {
      qrDataUrl = await QRCode.toDataURL(info.pairUrl, { margin: 1, width: 220 });
    } catch {}
  }
  panel.webContents.send('relay:info', { ...info, qrDataUrl });
}

function wireRelayPhoneHandlers(target) {
  if (!target) return;
  target.setPhoneHandlers({
    getSystemStatus: (snapshot) => statusWithDismissals(snapshot),
    dismissUntracked: async (entries) => runDismissUntracked(entries),
    fixLiveDrifts: async (payload) => runFixLiveDrifts(payload),
  });
}

async function ensureRelay() {
  syncRelayToken();
  if (!relayEnabled) {
    if (relay) {
      await relay.stop();
      relay = null;
    }
    relayListenError = null;
    await pushRelayInfo();
    return;
  }
  if (!relayToken) {
    relayListenError = 'missing_token';
    await pushRelayInfo();
    return;
  }
  if (!relay) {
    relay = new LanRelay({
      port: relayPort,
      token: relayToken,
      getUpstream: () => (current.port ? current : null),
      onError: (err) => {
        console.error('relay error', err);
        relayListenError = String(err && err.code ? err.code : err.message || err);
        if (panel && !panel.isDestroyed()) {
          panel.webContents.send('relay:error', String(err.message || err));
        }
      },
    });
  } else {
    relay.setToken(relayToken);
    relay.setPort(relayPort);
  }
  wireRelayPhoneHandlers(relay);
  if (!relay.isListening) {
    try {
      await relay.start();
      relayListenError = null;
      // Persist the token the live relay is actually using.
      saveSettings({ token: relayToken });
    } catch (err) {
      const code = err && err.code ? err.code : '';
      relayListenError = code || String(err && err.message ? err.message : err);
      console.error('relay start failed', err);
      if (code === 'EADDRINUSE') {
        console.error(
          `Port ${relayPort} is already in use — another Figma Console Monitor is likely still running. Close it or use that window’s QR.`
        );
      }
    }
  } else {
    // Already listening — still keep disk in sync with memory.
    saveSettings({ token: relayToken });
  }
  await pushRelayInfo();
}

function createPanel() {
  panel = new BrowserWindow({
    // Default wide enough for layout-wide (≥960) so desktop grid previews without a manual resize.
    width: 1200,
    height: 800,
    show: false,
    frame: false,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: false,
    backgroundColor: themeBackground(resolveTheme(currentThemePref())),
    minWidth: 460,
    minHeight: 480,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    icon: loadIcon('app.png'),
  });

  panel.setMinimumSize(460, 480);
  panel.loadFile(path.join(__dirname, 'index.html'));
  panel.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      panel.hide();
    }
  });
  panel.on('will-resize', (e, newBounds) => {
    if (newBounds.width >= 460) return;
    e.preventDefault();
    panel.setBounds({ ...newBounds, width: 460 });
  });
  panel.webContents.on('did-finish-load', () => {
    try {
      panel.webContents.setZoomLevel(0);
      panel.webContents.setZoomFactor(1);
    } catch {}
    pushRelayInfo();
  });
}

function togglePanel() {
  if (!panel) return;
  if (panel.isVisible()) panel.hide();
  else {
    panel.show();
    panel.focus();
  }
}

function createTray() {
  tray = new Tray(loadIcon('tray-red.png'));
  setTrayState('red');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show monitor', click: () => { panel?.show(); panel?.focus(); } },
    { label: 'Hide monitor', click: () => panel?.hide() },
    { type: 'separator' },
    {
      label: 'Open helper folder on this PC',
      click: () => shell.openPath('D:\\ClaudeLocalExperiments\\figma-console-mcp-2.0.0'),
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]));
  tray.on('double-click', togglePanel);
  tray.on('click', togglePanel);
}

function endpointChanged(next) {
  return next?.port !== current.port || next?.host !== current.host;
}

async function refreshDiscovery() {
  const next = await discoverEndpoint();
  const changed = endpointChanged(next);
  current = next || { port: null, host: null };

  if (!current.port) {
    setTrayState('red');
    if (panel && !panel.isDestroyed()) panel.webContents.send('monitor:endpoint', null);
  } else {
    if (changed && panel && !panel.isDestroyed()) {
      panel.webContents.send('monitor:endpoint', current);
    }
    try {
      const mon = await fetchJson(`${baseUrl(current.host, current.port)}/monitor`);
      if (mon.status === 200 && mon.body) {
        lastMonitorSnapshot = mon.body;
        persistBridgeSnapshot(mon.body);
        if (mon.body.activeFile?.fileKey) {
          lastFollowedFileKey = mon.body.activeFile.fileKey;
          considerDesignSystemSwitch(mon.body.activeFile.fileKey, mon.body);
        }
        setTrayState(mon.body.bridgeConnected ? 'green' : 'yellow');
      } else setTrayState('yellow');
    } catch {
      setTrayState('yellow');
    }
  }
  await ensureRelay();
}

ipcMain.handle('monitor:get-endpoint', async () => {
  if (current.port == null) await refreshDiscovery();
  return current.port ? current : null;
});

ipcMain.handle('monitor:discover', async () => {
  await refreshDiscovery();
  return current.port ? current : null;
});

ipcMain.handle('relay:get-info', async () => {
  const info = pairingInfo();
  let qrDataUrl = null;
  if (info.pairUrl) {
    try { qrDataUrl = await QRCode.toDataURL(info.pairUrl, { margin: 1, width: 220 }); } catch {}
  }
  return { ...info, qrDataUrl };
});

ipcMain.handle('relay:set-enabled', async (_e, enabled) => {
  relayEnabled = !!enabled;
  saveSettings({ relayEnabled });
  if (!relayEnabled && relay) {
    await relay.stop();
    relay = null;
  }
  await ensureRelay();
  return pairingInfo();
});

ipcMain.handle('relay:rotate-token', async () => {
  relayToken = crypto.randomBytes(24).toString('base64url');
  saveSettings({ token: relayToken });
  if (relay) relay.setToken(relayToken);
  await pushRelayInfo();
  return pairingInfo();
});

function dismissedStorePath() {
  return dismissedUntrackedPath(app.getPath('userData'));
}

function persistBridgeSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return;
  try {
    const dir = path.join(app.getAppPath(), '.tmp');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'last-bridge-snapshot.json'),
      JSON.stringify(snapshot) + '\n'
    );
  } catch {
    // asar / portable may be read-only — also try userData
    try {
      const dir = path.join(app.getPath('userData'), '.tmp');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'last-bridge-snapshot.json'),
        JSON.stringify(snapshot) + '\n'
      );
    } catch {
      // non-fatal
    }
  }
}

function statusWithDismissals(snapshot) {
  const fileKey = snapshot?.activeFile?.fileKey || null;
  if (snapshot || fileKey) considerDesignSystemSwitch(fileKey, snapshot || null);
  if (snapshot) persistBridgeSnapshot(snapshot);
  const status = publicStatus(loadPack(), snapshot || null, {
    dismissedUntracked: loadDismissedSet(dismissedStorePath()),
    persistHealthDir: path.join(app.getPath('userData'), 'health'),
  });
  const ds = designSystemInfo();
  return {
    ...status,
    designSystem: {
      mode: ds.mode,
      activeProfileId: ds.activeProfileId,
      activeName: ds.activeName,
    },
  };
}

function runDismissUntracked(entries) {
  const items = dismissUntracked(dismissedStorePath(), entries || []);
  return { ok: true, count: items.length, items };
}

async function fetchMonitorSnapshotFallback() {
  for (const host of CANDIDATE_HOSTS) {
    for (let port = PORT_START; port <= PORT_END; port++) {
      try {
        const { status, body } = await fetchJson(`${baseUrl(host, port)}/monitor`, 2000);
        if (status === 200 && body && body.status === 'ok') return body;
      } catch {
        // try next
      }
    }
  }
  return null;
}

async function runFixLiveDrifts(payload) {
  try {
    const pack = loadPack();
    const dsRoot = pack?.source || null;
    const drifts = Array.isArray(payload?.drifts) ? payload.drifts : [];
    let snapshot = payload?.snapshot || null;
    const { pickComponentsInventory } = require('./lib/live-audit');
    const { profileFromPack } = require('./lib/ds-profile');
    const profile = profileFromPack(pack);
    let inventory =
      payload?.inventory ||
      pickComponentsInventory(snapshot, profile) ||
      null;
    if (!inventory || (!(inventory.sets || []).length && !(inventory.components || []).length)) {
      const fresh = await fetchMonitorSnapshotFallback();
      if (fresh) {
        snapshot = { ...(snapshot || {}), ...fresh };
        inventory = pickComponentsInventory(snapshot, profile) || fresh.componentsInventory || inventory;
      }
    }
    // Never Fix Components contracts against a non-Components inventory.
    const wantKeys = [
      ...(profile?.componentsFileKeys || []),
      pack?.componentsFileKey,
    ].filter(Boolean);
    if (
      wantKeys.length &&
      inventory?.fileKey &&
      !wantKeys.includes(inventory.fileKey)
    ) {
      return {
        ok: false,
        repaired: [],
        failed: drifts.map((d) => ({
          name: d.name,
          ruleId: d.ruleId,
          reason: `Bridge inventory is for another file (${inventory.fileKey}) — wait for Components crawl or reopen Desktop Bridge on Components`,
        })),
        status: statusWithDismissals(snapshot),
      };
    }
    const fileKey =
      wantKeys[0] ||
      snapshot?.activeFile?.fileKey ||
      inventory?.fileKey ||
      pack?.componentsFileKey ||
      null;
    if (!dsRoot) {
      return {
        ok: false,
        repaired: [],
        failed: drifts.map((d) => ({
          name: d.name,
          ruleId: d.ruleId,
          reason: 'status pack has no source (DS root) — run sync-system-status',
        })),
        status: statusWithDismissals(snapshot),
      };
    }
    const result = fixLiveDrifts({ dsRoot, drifts, inventory, fileKey });
    if (result.repaired.length) {
      try {
        syncSystemStatus();
        for (const rel of ['./shared/system-status.json', './shared/simple-ds-system-status.json']) {
          try {
            delete require.cache[require.resolve(rel)];
          } catch {}
        }
      } catch (err) {
        return {
          ok: false,
          repaired: result.repaired,
          failed: [
            ...result.failed,
            {
              name: '—',
              ruleId: 'resync',
              reason: String(err && err.message ? err.message : err).slice(0, 400),
            },
          ],
          status: statusWithDismissals(snapshot),
        };
      }
    }
    return {
      ok: result.failed.length === 0,
      repaired: result.repaired,
      failed: result.failed,
      status: statusWithDismissals(snapshot),
    };
  } catch (err) {
    return {
      ok: false,
      repaired: [],
      failed: [
        {
          name: '—',
          ruleId: 'fix-live-drifts',
          reason: String(err && err.message ? err.message : err).slice(0, 400),
        },
      ],
    };
  }
}

ipcMain.handle('system-status:get', async (_e, snapshot) => {
  return statusWithDismissals(snapshot);
});

ipcMain.handle('inspection:snapshot', async (_e, snapshot) => {
  const { buildInspectionSnapshot } = require('./lib/inspection');
  const status = statusWithDismissals(snapshot || null);
  return buildInspectionSnapshot(status, snapshot || null);
});

ipcMain.handle('system-status:resync', async () => {
  try {
    // Refresh live catalog from DS contracts — pack write is optional bootstrap only.
    setWritableMonitorRoot(app.getPath('userData'));
    const dsRoot = resolveLiveDsRoot({ force: true });
    if (dsRoot) rememberDsRoot(dsRoot);
    try {
      syncSystemStatus({
        dsRoot: dsRoot || undefined,
        monitorRoot: require('./lib/pack-store').effectiveMonitorRoot(),
      });
    } catch {
      // Live catalog does not require writing a pack; continue.
    }
    loadLiveCatalog({ dsRoot: dsRoot || undefined });
    return statusWithDismissals(null);
  } catch (err) {
    return {
      ok: false,
      error: String(err && err.message ? err.message : err).slice(0, 400),
    };
  }
});

ipcMain.handle('system-status:dismiss-untracked', async (_e, entries) => {
  return runDismissUntracked(entries);
});

ipcMain.handle('system-status:list-dismissed', async () => {
  const items = [...loadDismissedSet(dismissedStorePath())].sort();
  return { ok: true, count: items.length, items };
});

ipcMain.handle('system-status:clear-dismissed', async () => {
  clearDismissed(dismissedStorePath());
  return { ok: true, count: 0, items: [] };
});

ipcMain.handle('agent-command:current', async () => {
  if (!current?.port || !current?.host) {
    return { ok: false, error: 'no-mcp', command: null, pending: 0 };
  }
  try {
    // Prefer live snapshot field when present (SSE/poll already fetched).
    if (lastMonitorSnapshot && Object.prototype.hasOwnProperty.call(lastMonitorSnapshot, 'agentCommand')) {
      return {
        ok: true,
        command: lastMonitorSnapshot.agentCommand || null,
        pending: lastMonitorSnapshot.agentCommandPending || 0,
      };
    }
    const { status, body } = await fetchJson(
      `${baseUrl(current.host, current.port)}/monitor/commands/current`
    );
    if (status !== 200) return { ok: false, error: `http-${status}`, command: null, pending: 0 };
    return {
      ok: true,
      command: body?.command || null,
      pending: body?.pending || 0,
    };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err), command: null, pending: 0 };
  }
});

ipcMain.handle('agent-command:send', async (_e, payload) => {
  if (!current?.port || !current?.host) {
    throw new Error('Console MCP not connected — open Figma Bridge / restart Cursor MCP');
  }
  if (!agentBridge) throw new Error('Agent bridge not started');
  const text = String(payload?.text || '').trim();
  if (!text) throw new Error('Command text required');
  const mcp = baseUrl(current.host, current.port);
  const { status, body } = await postJson(`${mcp}/monitor/commands`, { text, source: 'monitor' });
  if (status !== 200 || !body?.ok) {
    throw new Error(body?.error || `HTTP ${status}`);
  }
  let command = body.command || null;
  if (lastMonitorSnapshot) {
    lastMonitorSnapshot = {
      ...lastMonitorSnapshot,
      agentCommand: command
        ? { ...command, status: 'in_flight', delivery: 'bridge' }
        : null,
      agentCommandPending: lastMonitorSnapshot.agentCommandPending || 0,
    };
  }

  if (panel && !panel.isDestroyed()) {
    panel.webContents.send('agent-command:delivery', {
      mode: 'running',
      commandId: command?.id || null,
      runtime: agentBridge.status().activeRuntime,
    });
  }

  const result = await agentBridge.send({
    text,
    source: 'monitor',
    commandId: command?.id || null,
  });

  if (lastMonitorSnapshot) {
    lastMonitorSnapshot = {
      ...lastMonitorSnapshot,
      agentCommand: null,
      agentCommandPending: 0,
    };
  }

  if (panel && !panel.isDestroyed()) {
    panel.webContents.send('agent-command:delivery', {
      mode: result.ok ? 'done' : 'error',
      commandId: command?.id || null,
      runtime: result.runtime,
      resultPreview: result.resultPreview || '',
      error: result.error || null,
    });
  }

  return {
    ok: result.ok,
    command,
    delivery: {
      mode: result.ok ? 'bridge' : 'error',
      runtime: result.runtime,
      resultPreview: result.resultPreview || '',
      error: result.error || null,
    },
  };
});

ipcMain.handle('agent-command:status', async () => ({
  ok: true,
  ...(agentBridge ? agentBridge.status() : { status: 'idle', runtimes: [] }),
  bridgePort: AGENT_BRIDGE_PORT,
}));

ipcMain.handle('agent-command:runtimes', async () => ({
  ok: true,
  activeRuntime: agentBridge ? agentBridge.status().activeRuntime : 'cursor',
  runtimes: agentBridge ? agentBridge.listRuntimes() : [],
}));

ipcMain.handle('agent-command:set-runtime', async (_e, payload) => {
  if (!agentBridge) throw new Error('Agent bridge not started');
  return agentBridge.setActiveRuntime(String(payload?.runtime || payload?.id || ''));
});

ipcMain.handle('agent-command:has-api-key', async () => ({
  ok: true,
  hasKey: Boolean(resolveCursorApiKey(loadSettings)),
}));

ipcMain.handle('agent-command:set-api-key', async (_e, payload) => {
  const key = String(payload?.apiKey || '').trim();
  if (!key) {
    saveSettings({ cursorApiKey: '' });
    return { ok: true, hasKey: Boolean(process.env.CURSOR_API_KEY) };
  }
  saveSettings({ cursorApiKey: key });
  return { ok: true, hasKey: true };
});

/** Clear in-flight + all queued Monitor commands so the line is not stuck. */
ipcMain.handle('agent-command:clear', async () => {
  if (!current?.port || !current?.host) {
    return { ok: false, error: 'no-mcp', cleared: 0 };
  }
  const mcp = baseUrl(current.host, current.port);
  let cleared = 0;
  try {
    const pendingRes = await fetchJson(`${mcp}/monitor/commands/pending`, 2000);
    const list = Array.isArray(pendingRes.body?.commands) ? pendingRes.body.commands : [];
    for (const cmd of list) {
      if (!cmd?.id) continue;
      try {
        await postJson(`${mcp}/monitor/commands/take`, { id: cmd.id }, 2000);
      } catch {
        /* may already be current */
      }
      try {
        await postJson(
          `${mcp}/monitor/commands/ack`,
          { id: cmd.id, status: 'failed', note: 'cleared-from-monitor' },
          2000
        );
        cleared += 1;
      } catch {
        /* continue */
      }
    }
    // Also ack whatever is current if pending list was empty/stale
    try {
      const cur = await fetchJson(`${mcp}/monitor/commands/current`, 2000);
      const id = cur.body?.command?.id;
      if (id) {
        await postJson(
          `${mcp}/monitor/commands/ack`,
          { id, status: 'failed', note: 'cleared-from-monitor' },
          2000
        );
        cleared += 1;
      }
    } catch {
      /* ignore */
    }
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err), cleared };
  }
  if (lastMonitorSnapshot) {
    lastMonitorSnapshot = {
      ...lastMonitorSnapshot,
      agentCommand: null,
      agentCommandPending: 0,
    };
  }
  return { ok: true, cleared };
});

ipcMain.handle('design-system:get', async () => designSystemInfo());

ipcMain.handle('design-system:set', async (_e, payload) => {
  setWritableMonitorRoot(app.getPath('userData'));
  const mode = payload?.mode === 'locked' ? 'locked' : 'auto';
  if (mode === 'auto') {
    const state = getActiveState();
    const profileId = state.profileId || state.profiles?.[0]?.id;
    if (profileId) setActiveProfile(profileId, { mode: 'auto' });
    const fileKey =
      lastMonitorSnapshot?.activeFile?.fileKey ||
      payload?.fileKey ||
      null;
    if (fileKey) considerDesignSystemSwitch(fileKey, lastMonitorSnapshot);
    const info = designSystemInfo();
    notifyDesignSystem({ ...info, switched: true, reason: 'settings-auto' });
    return info;
  }
  const profileId =
    payload?.profileId || getActiveState().profileId || getActiveState().profiles?.[0]?.id;
  if (!profileId) throw new Error('profileId required when locking design system');
  setActiveProfile(profileId, { mode: 'locked' });
  lastDesignSystemProfileId = profileId;
  const info = designSystemInfo();
  notifyDesignSystem({ ...info, switched: true, reason: 'settings-lock' });
  return info;
});

ipcMain.handle('system-status:fix-live-drifts', async (_e, payload) => {
  return runFixLiveDrifts(payload);
});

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
  return normalizeThemePref(loadSettings().theme);
}

function applyWindowThemeBackground() {
  if (!panel || panel.isDestroyed()) return;
  panel.setBackgroundColor(themeBackground(resolveTheme(currentThemePref())));
}

ipcMain.handle('theme:get', async () => currentThemePref());

ipcMain.handle('theme:set', async (_e, theme) => {
  const next = normalizeThemePref(theme);
  saveSettings({ theme: next });
  applyWindowThemeBackground();
  return next;
});

ipcMain.handle('app:get-about', async () => {
  const pkg = (() => {
    try {
      return require('./package.json');
    } catch {
      return {};
    }
  })();
  return {
    name: pkg.build?.productName || 'Figma Console Monitor',
    version: app.getVersion() || pkg.version || '—',
    description:
      'Live health and drift for any Figma design system against the loaded status pack — desktop, phone, and Bridge.',
  };
});

nativeTheme.on('updated', () => {
  if (currentThemePref() === 'sds-system') applyWindowThemeBackground();
});

ipcMain.on('monitor:bridge-state', (_event, connected) => {
  if (typeof connected !== 'boolean') return;
  setTrayState(connected ? 'green' : (current.port ? 'yellow' : 'red'));
});

ipcMain.on('window:minimize', () => panel?.hide());
ipcMain.on('window:close', () => {
  app.isQuitting = true;
  app.quit();
});

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    if (!panel || panel.isDestroyed()) return;
    if (panel.isMinimized()) panel.restore();
    panel.show();
    panel.focus();
  });
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  // Portable/asar: remember writable root; resolve DS live (contracts), never trust asar surfaces.
  setWritableMonitorRoot(app.getPath('userData'));
  try {
    const dsRoot = resolveLiveDsRoot();
    if (dsRoot) rememberDsRoot(dsRoot);
    loadLiveCatalog({ dsRoot: dsRoot || undefined });
  } catch (err) {
    console.warn('[live-surfaces] initial catalog failed:', err && err.message ? err.message : err);
  }
  ensureToken();

  agentBridge = createAgentBridge({
    loadSettings,
    saveSettings,
    getMcpBase: () => (current?.port && current?.host ? baseUrl(current.host, current.port) : null),
    postJson,
    userDataPath: app.getPath('userData'),
    onStatus: (st) => {
      lastAgentStatus = st;
      if (panel && !panel.isDestroyed()) {
        panel.webContents.send('agent-command:status', st);
      }
    },
  });
  agentBridgeServer = createAgentBridgeServer({ bridge: agentBridge, port: AGENT_BRIDGE_PORT });
  try {
    await agentBridgeServer.start();
  } catch (err) {
    console.warn('[agent-bridge] listen failed:', err && err.message ? err.message : err);
  }

  createPanel();
  createTray();
  await refreshDiscovery();
  panel.show();
  discoveryTimer = setInterval(refreshDiscovery, 5000);
  if (!foregroundWatcher) {
    foregroundWatcher = startForegroundWatcher((title) => {
      followForegroundFigmaFile(title);
    });
  }
});

app.on('before-quit', async () => {
  app.isQuitting = true;
  if (discoveryTimer) clearInterval(discoveryTimer);
  if (foregroundWatcher) {
    try { foregroundWatcher.stop(); } catch {}
    foregroundWatcher = null;
  }
  if (agentBridgeServer) {
    try { await agentBridgeServer.stop(); } catch {}
  }
  if (relay) {
    try { await relay.stop(); } catch {}
  }
});

app.on('window-all-closed', (e) => {
  e.preventDefault();
});


