const http = require('http');

const DEFAULT_PORT = 9333;

function createAgentBridgeServer({ bridge, port = DEFAULT_PORT }) {
  let server = null;

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        try {
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve(raw ? JSON.parse(raw) : {});
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });
  }

  function json(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(data),
    });
    res.end(data);
  }

  function start() {
    if (server) return Promise.resolve({ port });
    return new Promise((resolve, reject) => {
      server = http.createServer(async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://127.0.0.1');
          if (req.method === 'GET' && url.pathname === '/agent/status') {
            return json(res, 200, { ok: true, ...bridge.status() });
          }
          if (req.method === 'GET' && url.pathname === '/agent/runtimes') {
            return json(res, 200, {
              ok: true,
              activeRuntime: bridge.status().activeRuntime,
              runtimes: bridge.listRuntimes(),
            });
          }
          if (req.method === 'POST' && url.pathname === '/agent/send') {
            const body = await readBody(req);
            const result = await bridge.send({
              text: body.text,
              source: body.source || 'ide',
              commandId: body.commandId || null,
            });
            return json(res, result.ok ? 200 : 400, { ok: result.ok, ...result });
          }
          if (req.method === 'POST' && url.pathname === '/agent/runtime') {
            const body = await readBody(req);
            const out = bridge.setActiveRuntime(String(body.runtime || body.id || ''));
            return json(res, 200, out);
          }
          json(res, 404, { ok: false, error: 'not-found' });
        } catch (err) {
          json(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
        }
      });
      server.on('error', reject);
      server.listen(port, '127.0.0.1', () => resolve({ port }));
    });
  }

  function stop() {
    return new Promise((resolve) => {
      if (!server) return resolve();
      server.close(() => {
        server = null;
        resolve();
      });
    });
  }

  return { start, stop, port };
}

module.exports = { createAgentBridgeServer, DEFAULT_PORT };
