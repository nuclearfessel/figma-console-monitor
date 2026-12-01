const http = require('http');
const { URL } = require('url');
const { readJsonBody } = require('./read-json-body');

/**
 * LAN relay that proxies local MCP /monitor endpoints to Wi-Fi clients.
 * Auth: Authorization: Bearer <token>  OR  ?token=
 *
 * Phone Clear / Fix:
 *   POST /system-status/dismiss-untracked  { entries: [{ fileKey, nodeId, name }] }
 *   POST /system-status/fix-live-drifts   { drifts: [{ ruleId, fileKey, nodeId, name, area }], snapshot? }
 * GET /system-status always applies the desktop dismissed-untracked store when wired.
 * GET /inspection-snapshot — deterministic Health + gap ledger for Brad / Console MCP skills.
 */
class LanRelay {
  /**
   * @param {{
   *   port?: number,
   *   token: string,
   *   getUpstream: () => ({ host: string, port: number } | null),
   *   getSystemStatus?: (snapshot: object | null) => object,
   *   dismissUntracked?: (entries: object[]) => Promise<object> | object,
   *   fixLiveDrifts?: (payload: object) => Promise<object> | object,
   *   onListening?: (info: any) => void,
   *   onError?: (err: Error) => void,
   * }} opts
   */
  constructor(opts) {
    this.port = opts.port || 9323;
    this.token = opts.token;
    this.getUpstream = opts.getUpstream;
    this.getSystemStatus = opts.getSystemStatus || null;
    this.dismissUntracked = opts.dismissUntracked || null;
    this.fixLiveDrifts = opts.fixLiveDrifts || null;
    this.onListening = opts.onListening || (() => {});
    this.onError = opts.onError || (() => {});
    this.server = null;
    this._listening = false;
  }

  get isListening() {
    return this._listening;
  }

  setToken(token) {
    this.token = token;
  }

  setPort(port) {
    this.port = port;
  }

  /**
   * Hot-update action handlers without restarting the socket.
   * @param {Partial<{ getSystemStatus: Function, dismissUntracked: Function, fixLiveDrifts: Function }>} handlers
   */
  setPhoneHandlers(handlers = {}) {
    if (handlers.getSystemStatus) this.getSystemStatus = handlers.getSystemStatus;
    if (handlers.dismissUntracked) this.dismissUntracked = handlers.dismissUntracked;
    if (handlers.fixLiveDrifts) this.fixLiveDrifts = handlers.fixLiveDrifts;
  }

  _authorized(req) {
    if (typeof this.token !== 'string' || this.token.length < 16) return false;
    const auth = req.headers.authorization || '';
    if (auth.toLowerCase().startsWith('bearer ')) {
      return auth.slice(7).trim() === this.token;
    }
    try {
      const u = new URL(req.url || '/', 'http://localhost');
      const q = u.searchParams.get('token');
      return typeof q === 'string' && q === this.token;
    } catch {
      return false;
    }
  }

  _pathname(req) {
    try {
      return new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return '/';
    }
  }

  _upstreamBase() {
    const up = this.getUpstream();
    if (!up || !up.port || !up.host) return null;
    return `http://${up.host}:${up.port}`;
  }

  _json(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  async start() {
    if (this.server) await this.stop();

    this.server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const pathname = this._pathname(req);

      if (pathname === '/pair') {
        const up = this.getUpstream();
        this._json(res, 200, {
          status: 'ok',
          relay: true,
          port: this.port,
          mcpConnected: !!(up && up.port),
          auth: 'bearer',
          phoneActions: {
            clearUntracked: typeof this.dismissUntracked === 'function',
            fixLiveDrifts: typeof this.fixLiveDrifts === 'function',
          },
          endpoints: {
            systemStatus: '/system-status',
            inspectionSnapshot: '/inspection-snapshot',
          },
        });
        return;
      }

      if (!this._authorized(req)) {
        this._json(res, 401, { error: 'unauthorized' });
        return;
      }

      const base = this._upstreamBase();

      if (req.method === 'POST' && pathname === '/system-status/dismiss-untracked') {
        this._handleDismiss(req, res).catch((err) => {
          this._json(res, 500, {
            error: 'dismiss_failed',
            message: String(err && err.message ? err.message : err),
          });
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/system-status/fix-live-drifts') {
        this._handleFix(req, res).catch((err) => {
          this._json(res, 500, {
            error: 'fix_failed',
            message: String(err && err.message ? err.message : err),
          });
        });
        return;
      }

      if (req.method !== 'GET') {
        this._json(res, 405, { error: 'method_not_allowed' });
        return;
      }

      if (!base && pathname !== '/system-status' && pathname !== '/inspection-snapshot') {
        this._json(res, 503, {
          error: 'mcp_unavailable',
          message: 'Local MCP /monitor not found',
        });
        return;
      }

      if (pathname === '/health' || pathname === '/monitor') {
        this._proxyJson(base + pathname, res);
        return;
      }

      if (pathname === '/system-status') {
        this._handleSystemStatus(base, res);
        return;
      }

      if (pathname === '/inspection-snapshot') {
        this._handleInspectionSnapshot(base, res);
        return;
      }

      if (pathname === '/monitor/stream') {
        this._proxySse(base + '/monitor/stream', req, res);
        return;
      }

      this._json(res, 404, { error: 'not_found' });
    });

    await new Promise((resolve, reject) => {
      this.server.once('error', (err) => {
        this._listening = false;
        this.onError(err);
        reject(err);
      });
      this.server.listen(this.port, '0.0.0.0', () => {
        this._listening = true;
        this.onListening({ port: this.port, host: '0.0.0.0' });
        resolve();
      });
    });
  }

  _handleSystemStatus(base, res) {
    try {
      const respond = (snapshot) => {
        let body;
        if (typeof this.getSystemStatus === 'function') {
          body = this.getSystemStatus(snapshot || null);
        } else {
          const { loadPack, publicStatus } = require('./system-status');
          body = publicStatus(loadPack(), snapshot || null);
        }
        if (body && typeof body === 'object') {
          body.phoneActions = {
            clearUntracked: typeof this.dismissUntracked === 'function',
            fixLiveDrifts: typeof this.fixLiveDrifts === 'function',
          };
        }
        this._json(res, 200, body);
      };

      if (!base) {
        respond(null);
        return;
      }
      this._withUpstreamMonitor(
        base,
        (snapshot) => respond(snapshot),
        () => respond(null)
      );
    } catch (err) {
      this._json(res, 500, {
        error: 'system_status_failed',
        message: String(err.message || err),
      });
    }
  }

  _handleInspectionSnapshot(base, res) {
    try {
      const respond = (snapshot) => {
        let status;
        if (typeof this.getSystemStatus === 'function') {
          status = this.getSystemStatus(snapshot || null);
        } else {
          const { loadPack, publicStatus } = require('./system-status');
          status = publicStatus(loadPack(), snapshot || null);
        }
        const { buildInspectionSnapshot } = require('./inspection');
        this._json(res, 200, buildInspectionSnapshot(status, snapshot || null));
      };

      if (!base) {
        respond(null);
        return;
      }
      this._withUpstreamMonitor(
        base,
        (snapshot) => respond(snapshot),
        () => respond(null)
      );
    } catch (err) {
      this._json(res, 500, {
        error: 'inspection_snapshot_failed',
        message: String(err.message || err),
      });
    }
  }

  async _handleDismiss(req, res) {
    if (typeof this.dismissUntracked !== 'function') {
      this._json(res, 501, { error: 'dismiss_unavailable' });
      return;
    }
    const body = await readJsonBody(req);
    const entries = Array.isArray(body.entries)
      ? body.entries
      : Array.isArray(body.items)
        ? body.items
        : [];
    const result = await this.dismissUntracked(entries);
    const base = this._upstreamBase();
    const finish = (snapshot) => {
      const status =
        typeof this.getSystemStatus === 'function'
          ? this.getSystemStatus(snapshot || null)
          : result?.status || null;
      this._json(res, 200, { ...(result || { ok: true }), status });
    };
    if (base) {
      this._withUpstreamMonitor(base, finish, () => finish(null));
    } else {
      finish(null);
    }
  }

  async _handleFix(req, res) {
    if (typeof this.fixLiveDrifts !== 'function') {
      this._json(res, 501, { error: 'fix_unavailable' });
      return;
    }
    const body = await readJsonBody(req);
    const result = await this.fixLiveDrifts({
      drifts: Array.isArray(body.drifts) ? body.drifts : [],
      snapshot: body.snapshot || null,
    });
    this._json(res, 200, result || { ok: false });
  }

  _withUpstreamMonitor(base, onOk, onFail) {
    const up = http.get(base + '/monitor', { timeout: 4000 }, (upRes) => {
      const chunks = [];
      upRes.on('data', (c) => chunks.push(c));
      upRes.on('end', () => {
        try {
          onOk(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (err) {
          onFail(err);
        }
      });
    });
    up.on('timeout', () => {
      up.destroy();
      onFail(new Error('timeout'));
    });
    up.on('error', onFail);
  }

  _proxyJson(url, res) {
    const up = http.get(url, { timeout: 5000 }, (upRes) => {
      const chunks = [];
      upRes.on('data', (c) => chunks.push(c));
      upRes.on('end', () => {
        res.writeHead(upRes.statusCode || 502, {
          'Content-Type': upRes.headers['content-type'] || 'application/json',
        });
        res.end(Buffer.concat(chunks));
      });
    });
    up.on('timeout', () => {
      up.destroy();
      if (!res.headersSent) {
        res.writeHead(504, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'upstream_timeout' }));
      }
    });
    up.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'upstream_error', message: String(err.message || err) }));
      }
    });
  }

  _proxySse(url, req, res) {
    const up = http.get(url, { timeout: 0 }, (upRes) => {
      res.writeHead(upRes.statusCode || 200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      // Don't pipe raw — strip inventory blobs so phones don't OOM / Binder-crash
      // when Desktop Bridge switches files and MCP pushes fat snapshots.
      let buf = '';
      upRes.setEncoding('utf8');
      upRes.on('data', (chunk) => {
        buf += chunk;
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx + 1);
          buf = buf.slice(idx + 1);
          try {
            res.write(slimSseLine(line));
          } catch {
            up.destroy();
            return;
          }
        }
      });
      upRes.on('end', () => {
        if (buf) {
          try {
            res.write(slimSseLine(buf));
          } catch {}
        }
        try {
          res.end();
        } catch {}
      });
      req.on('close', () => {
        up.destroy();
      });
    });
    up.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'upstream_error', message: String(err.message || err) }));
      } else {
        try {
          res.end();
        } catch {}
      }
    });
  }

  async stop() {
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    this._listening = false;
    await new Promise((resolve) => server.close(() => resolve()));
  }
}

function pickLanIPv4() {
  const os = require('os');
  const nets = os.networkInterfaces();
  const preferred = [];
  const fallback = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      const entry = { address: net.address, name };
      if (/wi-?fi|wlan|wireless/i.test(name)) preferred.push(entry);
      else fallback.push(entry);
    }
  }
  return preferred[0] || fallback[0] || null;
}

const PHONE_INVENTORY_KEYS = [
  'libraryInventories',
  'componentsInventory',
  'variablesInventory',
  'stylesInventory',
  'designInventory',
  'codeConnectInventory',
];

/** Slim one SSE line for phone clients (preserve non-data lines / heartbeats). */
function slimSseLine(line) {
  if (!line.startsWith('data:')) return line;
  const nl = line.endsWith('\n') ? '\n' : '';
  const payload = line.slice(5).replace(/\r?\n$/, '').trim();
  if (!payload) return line;
  try {
    const json = JSON.parse(payload);
    for (const key of PHONE_INVENTORY_KEYS) delete json[key];
    if (Array.isArray(json.connectedFiles)) {
      json.connectedFiles = json.connectedFiles.map((item) => ({
        fileKey: item?.fileKey || '',
        fileName: item?.fileName || '',
        isActive: !!item?.isActive,
        currentPage: item?.currentPage || '',
      }));
    }
    return `data: ${JSON.stringify(json)}${nl || '\n'}`;
  } catch {
    return line;
  }
}

module.exports = { LanRelay, pickLanIPv4, slimSseLine };
