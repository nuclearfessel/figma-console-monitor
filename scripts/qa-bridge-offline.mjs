/**
 * QA: Desktop Bridge offline board — System Status + File you're in heroes,
 * System footer disabled with "Nothing connected".
 *
 * Static source checks + headless Electron with a mock preload (no helper).
 *
 * Usage:
 *   node scripts/qa-bridge-offline.mjs
 *   node scripts/qa-bridge-offline.mjs --require-docs
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const electronPath = require(path.join(ROOT, 'node_modules/electron'));

let failed = 0;
function ok(msg) {
  console.log(`PASS  ${msg}`);
}
function bad(msg) {
  failed += 1;
  console.error(`FAIL  ${msg}`);
}
function assert(cond, msg) {
  if (cond) ok(msg);
  else bad(msg);
}

const renderer = fs.readFileSync(path.join(ROOT, 'renderer.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const guide = fs.readFileSync(path.join(ROOT, 'docs/guide.html'), 'utf8');
const requireDocs = process.argv.includes('--require-docs');

assert(renderer.includes('function isBridgeLive'), 'renderer defines isBridgeLive');
assert(renderer.includes('function hasLiveConnectedFiles'), 'renderer defines hasLiveConnectedFiles');
assert(
  /bridgeConnected && hasLiveConnectedFiles/.test(renderer),
  'isBridgeLive requires live connected files'
);
assert(renderer.includes('function bridgeOfflineHeroHtml'), 'renderer defines bridgeOfflineHeroHtml');
assert(renderer.includes('function noDesignSystemLibraryHeroHtml'), 'renderer defines no-library blank hero');
assert(renderer.includes('Nothing connected via Desktop Bridge'), 'offline hero copy present');
assert(renderer.includes('No design system library open'), 'no-library blank copy present');
assert(renderer.includes('renderSystemStatusOffline'), 'renderSystemStatusOffline present');
assert(renderer.includes('renderSystemStatusBlank'), 'renderSystemStatusBlank present');
assert(renderer.includes('syncDesignSystemBridgeGate'), 'syncDesignSystemBridgeGate present');
assert(renderer.includes('status?.blank'), 'System Status honors blank payload');
assert(
  /if \(!isBridgeLive\(snapshot\)\) \{\s*activeFileEl\.innerHTML = bridgeOfflineHeroHtml/.test(renderer),
  "File you're in uses offline hero when Bridge is down"
);
assert(
  /if \(!isBridgeLive\(snapshot\)\) \{\s*renderSystemStatusOffline/.test(renderer),
  'System Status short-circuits to offline when Bridge is down'
);
assert(renderer.includes("dsMetaEl.textContent = 'Nothing connected'"), 'footer meta says Nothing connected');
assert(/dsAutoEl\.disabled = !live/.test(renderer), 'Auto checkbox disabled when Bridge down');
assert(/dsSelectEl\.disabled = !live/.test(renderer), 'System select disabled when Bridge down');
assert(indexHtml.includes('.empty-hero'), 'index.html styles .empty-hero');
assert(/font-size:\s*18px/.test(indexHtml) && indexHtml.includes('empty-hero'), 'empty-hero uses large font');

if (requireDocs) {
  assert(
    guide.includes('Nothing connected via Desktop Bridge'),
    'Guide documents Nothing connected via Desktop Bridge'
  );
  assert(
    /control is disabled/i.test(guide) && /Nothing connected/i.test(guide),
    'Guide documents disabled System control + Nothing connected'
  );
  assert(
    guide.includes('desktop-no-library.png') &&
      /Bridge opens the board/i.test(guide),
    'Guide documents Bridge-gated blank board + no-library screenshot'
  );
}

const tmpDir = path.join(ROOT, '.tmp');
fs.mkdirSync(tmpDir, { recursive: true });
const preloadPath = path.join(tmpDir, `qa-bridge-offline-preload-${process.pid}.js`);
const mainPath = path.join(tmpDir, `qa-bridge-offline-main-${process.pid}.js`);

fs.writeFileSync(
  preloadPath,
  `const { contextBridge } = require('electron');
const profiles = [{ id: 'simple-ds', name: 'Simple DS', observed: false }];
contextBridge.exposeInMainWorld('monitorApi', {
  getEndpoint: async () => null,
  discover: async () => null,
  getRelayInfo: async () => ({ enabled: false, listening: false, monitorApiVersion: 5 }),
  onEndpoint: () => {},
  onRelayInfo: () => {},
  onDesignSystemChanged: () => {},
  setBridgeState: () => {},
  getSystemStatus: async () => ({ ok: true, summary: {}, lanes: {}, health: { available: true, overall: 100, status: 'good', gauges: [] } }),
  getDesignSystem: async () => ({ mode: 'auto', activeProfileId: 'simple-ds', activeName: 'Simple DS', profiles }),
  setDesignSystem: async (p) => ({ mode: p.mode || 'auto', activeProfileId: 'simple-ds', activeName: 'Simple DS', profiles }),
  getTheme: async () => 'sds-light',
  setTheme: async () => {},
  minimize: () => {},
  quit: () => {},
  getAbout: async () => ({ name: 'Figma Console Monitor', version: 'qa', description: 'qa' }),
  resyncSystemStatus: async () => ({ ok: true }),
  getInspectionSnapshot: async () => ({}),
  dismissUntracked: async () => ({ ok: true, count: 0, items: [] }),
  fixLiveDrifts: async () => ({ repaired: [], failed: [] }),
});
`,
  'utf8'
);

fs.writeFileSync(
  mainPath,
  `const { app, BrowserWindow } = require('electron');
const path = require('path');
const ROOT = ${JSON.stringify(ROOT)};
const PRELOAD = ${JSON.stringify(preloadPath)};

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 800,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await win.loadFile(path.join(ROOT, 'index.html'));
  await new Promise((r) => setTimeout(r, 1400));
  const result = await win.webContents.executeJavaScript(\`(function () {
    const status = document.getElementById('system-status');
    const file = document.getElementById('active-file');
    const meta = document.getElementById('ds-profile-meta');
    const auto = document.getElementById('ds-auto');
    const select = document.getElementById('ds-profile-select');
    const trigger = document.querySelector('#statusbar .sb-combo-trigger');
    const statusText = (status && status.textContent) || '';
    const fileText = (file && file.textContent) || '';
    const statusHero = !!(status && status.querySelector('.empty-hero'));
    const fileHero = !!(file && file.querySelector('.empty-hero'));
    const statusFs = statusHero
      ? parseFloat(getComputedStyle(status.querySelector('.empty-hero')).fontSize)
      : 0;
    const fileFs = fileHero
      ? parseFloat(getComputedStyle(file.querySelector('.empty-hero')).fontSize)
      : 0;
    const offlineOk =
      statusHero &&
      fileHero &&
      /Nothing connected via Desktop Bridge/i.test(statusText) &&
      /Nothing connected via Desktop Bridge/i.test(fileText) &&
      meta &&
      /Nothing connected/i.test(meta.textContent || '') &&
      auto &&
      auto.disabled === true &&
      select &&
      select.disabled === true &&
      statusFs >= 17 &&
      fileFs >= 17;
    return {
      offlineOk,
      statusHero,
      fileHero,
      meta: meta ? meta.textContent : null,
      autoDisabled: auto ? auto.disabled : null,
      selectDisabled: select ? select.disabled : null,
      triggerDisabled: trigger ? trigger.disabled : null,
      statusFs,
      fileFs,
    };
  })()\`);
  console.log('BRIDGE_OFFLINE_JSON:' + JSON.stringify(result));
  app.exit(0);
}).catch((err) => {
  console.error(String(err && err.stack || err));
  app.exit(1);
});
`,
  'utf8'
);

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

await new Promise((resolve) => {
  const child = spawn(electronPath, [mainPath], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  const timer = setTimeout(() => {
    bad('Electron QA timed out (30s)');
    try {
      child.kill();
    } catch {}
  }, 30000);
  child.stdout.on('data', (d) => {
    out += d.toString();
  });
  child.stderr.on('data', (d) => {
    out += d.toString();
  });
  child.on('exit', (code) => {
    clearTimeout(timer);
    const m = out.match(/BRIDGE_OFFLINE_JSON:(\{[\s\S]*\})/);
    if (!m) {
      bad('Electron QA returned no JSON payload');
      console.error(out.slice(0, 1200));
    } else {
      const payload = JSON.parse(m[1]);
      assert(payload.offlineOk, 'offline board: heroes + footer disabled + Nothing connected');
      assert(payload.statusHero, 'System Status shows .empty-hero');
      assert(payload.fileHero, "File you're in shows .empty-hero");
      assert(payload.statusFs >= 17, `System Status hero font-size >= 17 (got ${payload.statusFs})`);
      assert(payload.fileFs >= 17, `File hero font-size >= 17 (got ${payload.fileFs})`);
      assert(payload.autoDisabled === true, 'Auto disabled offline');
      assert(payload.selectDisabled === true, 'System select disabled offline');
      assert(
        /Nothing connected/i.test(payload.meta || ''),
        `footer meta is Nothing connected (got ${payload.meta})`
      );
    }
    if (code) bad(`Electron exited ${code}`);
    try {
      fs.unlinkSync(preloadPath);
    } catch {}
    try {
      fs.unlinkSync(mainPath);
    } catch {}
    resolve();
  });
});

if (failed) {
  console.error(`\nqa-bridge-offline: ${failed} failure(s)`);
  process.exit(1);
}
console.log('\nqa-bridge-offline: all checks passed');
