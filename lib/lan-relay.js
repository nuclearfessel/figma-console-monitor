const http = require('http');
const { URL } = require('url');

/**
 * LAN relay that proxies local MCP /monitor endpoints to Wi-Fi clients.
 * Auth: Authorization: Bearer <token>  OR  ?token=
 */
class LanRelay {
  /**
   * @param {{
   *   port?: number,
   *   token: string,
   *   getUpstream: () => ({ host: string, port: number } | null),
   *   onListening?: (info: any) => void,
   *   onError?: (err: Error) => void,
   * }} opts
   */
  constructor(opts) {
    this.port = opts.port || 9323;
    this.token = opts.token;
    this.getUpstream = opts.getUpstream;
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

  _authorized(req) {
    const auth = req.headers.authorization || '';
    if (auth.toLowerCase().startsWith('bearer ')) {
      return auth.slice(7).trim() === this.token;
    }
    try {
      const u = new URL(req.url || '/', 'http://localhost');
      return u.searchParams.get('token') === this.token;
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

  async start() {
    if (this.server) await this.stop();

    this.server = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'method_not_allowed' }));
        return;
      }

      const pathname = this._pathname(req);

      if (pathname === '/pair') {
        // public: pairing metadata without secrets beyond what QR already encodes
        const up = this.getUpstream();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          status: 'ok',
          relay: true,
          port: this.port,
          mcpConnected: !!(up && up.port),
          auth: 'bearer',
        }));
        return;
      }

      if (!this._authorized(req)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }

      const base = this._upstreamBase();
      if (!base) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'mcp_unavailable', message: 'Local MCP /monitor not found' }));
        return;
      }

      if (pathname === '/health' || pathname === '/monitor') {
        this._proxyJson(base + pathname, res);
        return;
      }

      if (pathname === '/system-status') {
        // Check! / System Status pack for phone + desktop (whatever pack is loaded)
        try {
          const { loadPack, publicStatus } = require('./system-status');
          const pack = typeof this.getSystemStatusPack === 'function'
            ? this.getSystemStatusPack()
            : loadPack();
          // Optionally merge live implication using upstream monitor snapshot
          this._withUpstreamMonitor(base, (snapshot) => {
            const body = publicStatus(pack, snapshot);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(body));
          }, () => {
            const body = publicStatus(pack, null);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(body));
          });
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'system_status_failed', message: String(err.message || err) }));
        }
        return;
      }

      if (pathname === '/monitor/stream') {
        this._proxySse(base + '/monitor/stream', req, res);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not_found' }));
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
      upRes.pipe(res);
      req.on('close', () => {
        upRes.unpipe(res);
        up.destroy();
      });
    });
    up.on('error', (err) => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'upstream_error', message: String(err.message || err) }));
      } else {
        try { res.end(); } catch {}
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

module.exports = { LanRelay, pickLanIPv4 };
