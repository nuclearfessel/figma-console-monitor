/**
 * Capture Guide screenshots for Bridge-gated Monitor states.
 *
 *   node scripts/capture-guide-screenshots.mjs
 *
 * Writes into docs/assets/screenshots/.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'assets', 'screenshots');
const require = createRequire(import.meta.url);
const electronPath = require(path.join(ROOT, 'node_modules/electron'));

fs.mkdirSync(OUT, { recursive: true });
const tmpDir = path.join(ROOT, '.tmp');
fs.mkdirSync(tmpDir, { recursive: true });

const shots = [
  {
    id: 'offline',
    file: 'desktop-bridge-offline.png',
    bridgeConnected: false,
    blank: true,
    profiles: [],
    activeProfileId: null,
    openSwitcher: false,
  },
  {
    id: 'no-library',
    file: 'desktop-no-library.png',
    bridgeConnected: true,
    blank: true,
    profiles: [],
    activeProfileId: null,
    openSwitcher: false,
    activeFile: { fileKey: 'product', fileName: 'Product user flow', currentPage: 'Home' },
  },
  {
    id: 'switcher',
    file: 'system-switcher-open.png',
    bridgeConnected: true,
    blank: false,
    profiles: [
      { id: 'simple-ds', name: 'Simple DS', observed: false },
      { id: 'doit-suite-ds', name: 'Do-It Suite DS', observed: false },
    ],
    activeProfileId: 'simple-ds',
    activeName: 'Simple DS',
    openSwitcher: true,
    activeFile: {
      fileKey: 'lib',
      fileName: 'Simple DS — Components',
      currentPage: 'Button',
    },
  },
  {
    id: 'main',
    file: 'desktop-main.png',
    bridgeConnected: true,
    blank: false,
    profiles: [{ id: 'simple-ds', name: 'Simple DS', observed: false }],
    activeProfileId: 'simple-ds',
    activeName: 'Simple DS',
    openSwitcher: false,
    activeFile: {
      fileKey: 'lib',
      fileName: 'Simple DS — Components',
      currentPage: 'Button',
    },
  },
];

function writeHarness(shot) {
  const preloadPath = path.join(tmpDir, `cap-preload-${shot.id}-${process.pid}.js`);
  const mainPath = path.join(tmpDir, `cap-main-${shot.id}-${process.pid}.js`);
  const outPath = path.join(OUT, shot.file).replace(/\\/g, '/');

  const snapshot = {
    status: 'ok',
    bridgeConnected: shot.bridgeConnected,
    version: 'qa-capture',
    activeFile: shot.activeFile || null,
    connectedFiles: shot.activeFile
      ? [{ ...shot.activeFile, isActive: true }]
      : [],
    selection: [],
    recentChanges: [],
    console: [],
  };

  const status = shot.blank
    ? {
        ok: false,
        blank: true,
        implication: {
          level: 'idle',
          title: shot.bridgeConnected
            ? 'No design system library open'
            : 'Nothing connected via Desktop Bridge',
          meaning: '',
          next: '',
        },
        areas: [],
        lanes: {},
        liveDrifts: [],
        designSystem: {
          mode: 'auto',
          activeProfileId: null,
          activeName: null,
        },
      }
    : {
        ok: true,
        blank: false,
        purpose: 'QA capture',
        summary: {
          total: 3,
          agreeCount: 3,
          driftCount: 0,
          byArea: { Components: { agree: 3, drift: 0, total: 3 } },
          areaOrder: ['Components'],
          drifts: [],
        },
        areas: [
          {
            area: 'Components',
            status: 'Agree',
            agree: 3,
            drift: 0,
            total: 3,
            surfaces: [{ name: 'Button', status: 'Agree', checks: [] }],
          },
        ],
        lanes: { accessibility: 'pass' },
        liveDrifts: [],
        health: {
          available: true,
          overall: 100,
          status: 'good',
          categories: [],
          gauges: [],
        },
        designSystem: {
          mode: 'auto',
          activeProfileId: shot.activeProfileId,
          activeName: shot.activeName,
        },
      };

  const dsInfo = {
    mode: 'auto',
    activeProfileId: shot.activeProfileId,
    activeName: shot.activeName || null,
    profiles: shot.profiles,
    bridgeGated: true,
  };

  fs.writeFileSync(
    preloadPath,
    `const { contextBridge } = require('electron');
let endpoint = null;
const snapshot = ${JSON.stringify(snapshot)};
const status = ${JSON.stringify(status)};
const dsInfo = ${JSON.stringify(dsInfo)};
contextBridge.exposeInMainWorld('monitorApi', {
  getEndpoint: async () => endpoint,
  setCaptureEndpoint: (ep) => { endpoint = ep; },
  discover: async () => endpoint,
  getRelayInfo: async () => ({ enabled: false, listening: false, monitorApiVersion: 5 }),
  onEndpoint: () => {},
  onRelayInfo: () => {},
  onDesignSystemChanged: () => {},
  setBridgeState: () => {},
  getSystemStatus: async () => status,
  getDesignSystem: async () => dsInfo,
  setDesignSystem: async () => dsInfo,
  getTheme: async () => 'sds-light',
  setTheme: async () => {},
  minimize: () => {},
  quit: () => {},
  getAbout: async () => ({ name: 'Figma Console Monitor', version: 'qa', description: 'qa' }),
  resyncSystemStatus: async () => status,
  getInspectionSnapshot: async () => ({}),
  dismissUntracked: async () => ({ ok: true, count: 0, items: [] }),
  clearDismissed: async () => ({ ok: true }),
  fixLiveDrifts: async () => ({ repaired: [], failed: [] }),
  getAlwaysOnTop: async () => true,
  setAlwaysOnTop: async () => true,
});
`,
    'utf8'
  );

  fs.writeFileSync(
    mainPath,
    `const { app, BrowserWindow } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = ${JSON.stringify(ROOT)};
const PRELOAD = ${JSON.stringify(preloadPath)};
const OUT = ${JSON.stringify(outPath)};
const OPEN_SWITCHER = ${shot.openSwitcher ? 'true' : 'false'};
const BRIDGE = ${shot.bridgeConnected ? 'true' : 'false'};
const SNAPSHOT = ${JSON.stringify(snapshot)};

app.whenReady().then(async () => {
  let server = null;
  let port = 0;
  if (BRIDGE) {
    server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.url === '/monitor' || req.url.startsWith('/monitor?')) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(SNAPSHOT));
        return;
      }
      if (req.url === '/monitor/stream') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        });
        res.write('data: ' + JSON.stringify(SNAPSHOT) + '\\n\\n');
        const t = setInterval(() => {
          try {
            res.write('data: ' + JSON.stringify(SNAPSHOT) + '\\n\\n');
          } catch {
            clearInterval(t);
          }
        }, 500);
        req.on('close', () => clearInterval(t));
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  }

  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 760,
    backgroundColor: '#E4E4E4',
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  await win.loadFile(path.join(ROOT, 'index.html'));
  if (BRIDGE) {
    await win.webContents.executeJavaScript(
      'window.monitorApi.setCaptureEndpoint({ host: "127.0.0.1", port: ' +
        port +
        ' }); document.getElementById("btn-refresh").click();'
    );
  }
  await new Promise((r) => setTimeout(r, 2200));
  if (OPEN_SWITCHER) {
    const opened = await win.webContents.executeJavaScript(\`(function () {
      const select = document.getElementById('ds-profile-select');
      if (!select) return { ok: false, reason: 'no-select' };
      const wrap = select.closest('.sb-combo');
      const trigger = wrap && wrap.querySelector('.sb-combo-trigger');
      let menu = wrap && wrap.querySelector('.sb-combo-menu');
      if (!wrap || !trigger || !menu) return { ok: false, reason: 'no-combo' };
      // Rebuild options from the select, then pin the menu on-screen for capture.
      menu.innerHTML = '';
      for (const opt of select.options) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sb-combo-option';
        btn.textContent = opt.textContent;
        btn.setAttribute('aria-selected', opt.selected ? 'true' : 'false');
        li.appendChild(btn);
        menu.appendChild(li);
      }
      wrap.classList.add('is-open');
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      const rect = trigger.getBoundingClientRect();
      // Place above the trigger with top (fixed bottom can clip under Electron capture).
      menu.style.cssText =
        'display:block!important;visibility:visible!important;opacity:1!important;' +
        'position:fixed!important;left:' + Math.max(8, rect.left) + 'px;' +
        'top:' + Math.max(8, rect.top - 96) + 'px;' +
        'width:' + Math.max(rect.width, 180) + 'px;z-index:2147483647!important;' +
        'background:#fff!important;border:1px solid #c8c8c8!important;border-radius:6px!important;' +
        'box-shadow:0 8px 24px rgba(0,0,0,.22)!important;padding:4px 0!important;margin:0!important;' +
        'list-style:none!important;max-height:none!important;overflow:visible!important;';
      menu.querySelectorAll('.sb-combo-option').forEach((btn) => {
        btn.style.cssText =
          'display:block;width:100%;box-sizing:border-box;padding:8px 12px;border:0;' +
          'background:transparent;color:#1a1a1a;font:500 12px/1.25 system-ui;text-align:left;';
      });
      const selected = menu.querySelector('[aria-selected="true"]');
      if (selected) selected.style.background = '#0369a1';
      if (selected) selected.style.color = '#fff';
      return {
        ok: true,
        opts: menu.querySelectorAll('.sb-combo-option').length,
        top: Math.max(8, rect.top - 96),
        left: rect.left,
      };
    })()\`);
    process.stdout.write('SWITCHER:' + JSON.stringify(opened) + '\\n');
    if (!opened || !opened.ok) throw new Error('switcher open failed: ' + JSON.stringify(opened));
    await new Promise((r) => setTimeout(r, 700));
  }
  const openState = await win.webContents.executeJavaScript(\`(function () {
    const menu = document.querySelector('#statusbar .sb-combo-menu');
    const open = !!document.querySelector('#statusbar .sb-combo.is-open');
    return {
      open,
      hidden: menu ? menu.hidden : null,
      opts: menu ? menu.querySelectorAll('.sb-combo-option').length : 0,
      display: menu ? getComputedStyle(menu).display : null,
      pos: menu ? getComputedStyle(menu).position : null,
    };
  })()\`);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(OUT, img.toPNG());
  console.log('CAPTURED:' + OUT + ' META:' + JSON.stringify({ OPEN_SWITCHER, openState }));
  if (server) server.close();
  app.exit(0);
}).catch((err) => {
  console.error(String(err && err.stack || err));
  app.exit(1);
});
`,
    'utf8'
  );

  return { preloadPath, mainPath, outPath };
}

async function runShot(shot) {
  const { preloadPath, mainPath, outPath } = writeHarness(shot);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  await new Promise((resolve, reject) => {
    const child = spawn(electronPath, [mainPath], {
      cwd: ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      reject(new Error(`timeout capturing ${shot.id}: ${out.slice(0, 600)}`));
    }, 60000);
    child.stdout.on('data', (d) => {
      out += d.toString();
    });
    child.stderr.on('data', (d) => {
      out += d.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      try {
        fs.unlinkSync(preloadPath);
      } catch {}
      try {
        fs.unlinkSync(mainPath);
      } catch {}
      const cap = out.match(/CAPTURED:([^\r\n]+)/);
      if (code || !cap) {
        reject(new Error(`capture ${shot.id} failed (code=${code}): ${out.slice(0, 1500)}`));
        return;
      }
      const st = fs.statSync(outPath);
      console.log(`Wrote ${path.relative(ROOT, outPath)} (${st.size} bytes)`);
      console.log(`  ${cap[1].slice(0, 240)}`);
      const sw = out.match(/SWITCHER:(\{[\s\S]*?\})/);
      if (sw) console.log(`  switcher ${sw[1]}`);
      resolve();
    });
  });
}

for (const shot of shots) {
  await runShot(shot);
}
console.log('Guide screenshots updated.');
