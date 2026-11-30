/**
 * Idempotently patch local figma-console-mcp websocket-server.ts with /monitor APIs.
 *
 * Usage:
 *   node scripts/apply-monitor-api.mjs
 *   node scripts/apply-monitor-api.mjs --mcp "D:/ClaudeLocalExperiments/figma-console-mcp-2.0.0"
 *   node scripts/apply-monitor-api.mjs --mcp "..." --build
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MCP = 'D:\\ClaudeLocalExperiments\\figma-console-mcp-2.0.0';

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : null;
}

const mcpRoot = argValue('--mcp') || process.env.FIGMA_CONSOLE_MCP_ROOT || DEFAULT_MCP;
const shouldBuild = process.argv.includes('--build');
const target = path.join(mcpRoot, 'src', 'core', 'websocket-server.ts');

if (!fs.existsSync(target)) {
  console.error(`Missing: ${target}`);
  process.exit(1);
}

let src = fs.readFileSync(target, 'utf8');

function stripMarked(blockName, text) {
  const re = new RegExp(
    `\\n?[ \\t]*\\/\\/ <<<FIGMA_CONSOLE_MONITOR_${blockName}>>>[\\s\\S]*?\\/\\/ <<<END_FIGMA_CONSOLE_MONITOR_${blockName}>>>\\n?`,
    'g'
  );
  return text.replace(re, '\n');
}

// Remove prior patch pieces so re-apply is safe after MCP upgrades.
src = stripMarked('FIELDS', src);
src = stripMarked('METHODS', src);
src = stripMarked('ROUTES', src);
src = src.replace(/\n[ \t]*this\.scheduleMonitorNotify\(\); \/\/ FIGMA_CONSOLE_MONITOR_NOTIFY/g, '');

const fieldsBlock = `
  // <<<FIGMA_CONSOLE_MONITOR_FIELDS>>>
  /** Desktop monitor SSE subscribers (GET /monitor/stream) */
  private _monitorSseClients: Set<ServerResponse> = new Set();
  private _monitorNotifyTimer: ReturnType<typeof setTimeout> | null = null;
  // <<<END_FIGMA_CONSOLE_MONITOR_FIELDS>>>
`;

const methodsBlock = `
  // <<<FIGMA_CONSOLE_MONITOR_METHODS>>>
  /**
   * Snapshot for the Windows desktop monitor companion app.
   * Reads the same in-memory buffers used by selection / design-change / console tools.
   */
  getMonitorSnapshot(): Record<string, unknown> {
    const now = Date.now();
    const addr = this.address();
    const port = addr?.port ?? this.options.port;
    const connectedFiles = this.getConnectedFiles().map((f) => ({
      fileName: f.fileName,
      fileKey: f.fileKey,
      currentPage: f.currentPage ?? null,
      editorType: f.editorType ?? null,
      connectedAt: f.connectedAt,
      pluginVersion: f.pluginVersion ?? null,
      isActive: f.isActive,
    }));
    const bridgeConnected = this.isClientConnected();
    const active = this.getConnectedFileInfo();
    const selection = this.getCurrentSelection();
    const documentChanges = this.getDocumentChanges({ count: 40 });
    const consoleLogs = this.getConsoleLogs({ count: 50 });
    const connectedClients = Array.from(this.clients.values()).filter(
      (c) => c.ws.readyState === WebSocket.OPEN && now - c.lastPongAt < 90000
    ).length;

    return {
      status: 'ok',
      monitorApiVersion: 1,
      version: SERVER_VERSION,
      bundledPluginVersion: this.options.bundledPluginVersion ?? BUNDLED_PLUGIN_VERSION,
      port,
      uptime: Math.floor((now - this._startedAt) / 1000),
      bridgeConnected,
      clients: this.clients.size,
      connectedClients,
      activeFile: active
        ? {
            fileName: active.fileName,
            fileKey: active.fileKey,
            currentPage: active.currentPage ?? null,
            editorType: active.editorType ?? null,
            pluginVersion: active.pluginVersion ?? null,
            connectedAt: active.connectedAt,
          }
        : null,
      connectedFiles,
      selection: selection
        ? {
            count: selection.count,
            page: selection.page,
            timestamp: selection.timestamp,
            nodes: selection.nodes,
          }
        : null,
      documentChanges,
      consoleLogs,
      timestamp: now,
    };
  }

  /** Coalesce rapid plugin events into one SSE push. */
  private scheduleMonitorNotify(): void {
    if (this._monitorSseClients.size === 0) return;
    if (this._monitorNotifyTimer) return;
    this._monitorNotifyTimer = setTimeout(() => {
      this._monitorNotifyTimer = null;
      this.broadcastMonitorSnapshot();
    }, 75);
  }

  private broadcastMonitorSnapshot(): void {
    if (this._monitorSseClients.size === 0) return;
    const payload = \`data: \${JSON.stringify(this.getMonitorSnapshot())}\\n\\n\`;
    for (const res of [...this._monitorSseClients]) {
      if (res.writableEnded) {
        this._monitorSseClients.delete(res);
        continue;
      }
      try {
        res.write(payload);
      } catch {
        this._monitorSseClients.delete(res);
      }
    }
  }
  // <<<END_FIGMA_CONSOLE_MONITOR_METHODS>>>
`;

const routesBlock = `
    // <<<FIGMA_CONSOLE_MONITOR_ROUTES>>>
    // Desktop monitor companion: full snapshot
    if (pathname === '/monitor') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.getMonitorSnapshot()));
      return;
    }

    // Desktop monitor companion: Server-Sent Events stream
    if (pathname === '/monitor/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      if (typeof (res as any).flushHeaders === 'function') {
        (res as any).flushHeaders();
      }
      res.write(\`data: \${JSON.stringify(this.getMonitorSnapshot())}\\n\\n\`);
      this._monitorSseClients.add(res);
      const heartbeat = setInterval(() => {
        if (res.writableEnded) {
          clearInterval(heartbeat);
          return;
        }
        try {
          res.write(': ping\\n\\n');
        } catch {
          clearInterval(heartbeat);
          this._monitorSseClients.delete(res);
        }
      }, 15000);
      req.on('close', () => {
        clearInterval(heartbeat);
        this._monitorSseClients.delete(res);
      });
      return;
    }
    // <<<END_FIGMA_CONSOLE_MONITOR_ROUTES>>>
`;

// 1) Fields after heartbeat interval field
const heartbeatRe = /private _heartbeatInterval: ReturnType<typeof setInterval> \| null = null;/;
if (!heartbeatRe.test(src)) {
  console.error('Anchor not found: _heartbeatInterval field');
  process.exit(1);
}
src = src.replace(heartbeatRe, (m) => `${m}\n${fieldsBlock}`);

// 2) Methods immediately before handleHttpRequest
const handleRe = /(\n  \/\*\*\n   \* Handle HTTP requests on the same port as WebSocket\.)/;
if (!handleRe.test(src)) {
  console.error('Anchor not found: handleHttpRequest docblock');
  process.exit(1);
}
src = src.replace(handleRe, `\n${methodsBlock}$1`);

// 3) Normalize URL parsing to pathname (upstream uses `const url = req.url`)
if (src.includes('const url = req.url || \'/\';')) {
  src = src.replace(
    'const url = req.url || \'/\';',
    "const rawUrl = req.url || '/';\n    const pathname = rawUrl.split('?')[0] || '/';"
  );
  src = src.replace(
    "if (url === '/health' || url === '/')",
    "if (pathname === '/health' || pathname === '/')"
  );
} else if (!src.includes('const pathname = rawUrl.split')) {
  // Already partially patched variants — ensure pathname exists before routes
  if (!/const pathname = /.test(src)) {
    console.error('Could not establish pathname parsing in handleHttpRequest');
    process.exit(1);
  }
}

// 4) Insert routes before 404
const notFoundRe = /\n    \/\/ 404 for anything else\n    res\.writeHead\(404/;
if (!notFoundRe.test(src)) {
  console.error('Anchor not found: 404 handler');
  process.exit(1);
}
src = src.replace(notFoundRe, `\n${routesBlock}\n    // 404 for anything else\n    res.writeHead(404`);

// 5) Notify hooks on live events
function insertNotifyAfter(matchRe, label) {
  if (!matchRe.test(src)) {
    console.warn(`Warn: notify anchor missing (${label}) — skipped`);
    return;
  }
  src = src.replace(matchRe, (m) => `${m}\n        this.scheduleMonitorNotify(); // FIGMA_CONSOLE_MONITOR_NOTIFY`);
}

insertNotifyAfter(
  /this\.emit\('documentChange', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);/,
  'documentChange'
);
insertNotifyAfter(
  /this\.emit\('selectionChange', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);/,
  'selectionChange'
);
insertNotifyAfter(
  /this\.emit\('pageChange', \{ fileKey: found\?\.fileKey \?\? null, \.\.\.message\.data \}\);/,
  'pageChange'
);
insertNotifyAfter(
  /this\.emit\('consoleLog', entry\);/,
  'consoleLog'
);

// fileConnected
if (/this\.emit\('fileConnected', \{ fileKey, fileName: data\.fileName \}\);/.test(src)) {
  src = src.replace(
    /this\.emit\('fileConnected', \{ fileKey, fileName: data\.fileName \}\);/,
    (m) => `${m}\n    this.scheduleMonitorNotify(); // FIGMA_CONSOLE_MONITOR_NOTIFY`
  );
} else {
  console.warn('Warn: fileConnected anchor missing — skipped');
}

// grace-period fileDisconnected + immediate disconnected
if (/this\.emit\('fileDisconnected', \{ fileKey, fileName: client\.fileInfo\.fileName \}\);\n      \}/.test(src)) {
  src = src.replace(
    /this\.emit\('fileDisconnected', \{ fileKey, fileName: client\.fileInfo\.fileName \}\);(\n      \})/,
    (m, g1) => `this.emit('fileDisconnected', { fileKey, fileName: client.fileInfo.fileName });\n        this.scheduleMonitorNotify(); // FIGMA_CONSOLE_MONITOR_NOTIFY${g1}`
  );
}
if (/this\.emit\('disconnected'\);\n  \}\n\n  \/\*\*\n   \* Send a command to a plugin UI/.test(src)) {
  src = src.replace(
    /this\.emit\('disconnected'\);(\n  \}\n\n  \/\*\*\n   \* Send a command to a plugin UI)/,
    (m, g1) => `this.emit('disconnected');\n    this.scheduleMonitorNotify(); // FIGMA_CONSOLE_MONITOR_NOTIFY${g1}`
  );
}

fs.writeFileSync(target, src);
console.log(`Patched: ${target}`);

if (shouldBuild) {
  console.log('Building local MCP...');
  const result = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:local'], {
    cwd: mcpRoot,
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) process.exit(result.status || 1);
  console.log('Build complete. Fully quit and reopen Cursor to load the MCP process.');
} else {
  console.log('Next: npm run build:local in the MCP folder (or re-run with --build).');
}

