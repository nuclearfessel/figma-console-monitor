#!/usr/bin/env node
/**
 * Cursor stop hook: if Console MCP still has a queued Monitor-originated
 * command, auto-submit it as the next user message in this chat.
 * Skips in_flight (SDK already claimed those).
 */
import http from 'node:http';

const PORT_START = 9223;
const PORT_END = 9232;
const HOSTS = ['127.0.0.1', 'localhost'];

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(chunks.join('')));
    process.stdin.on('error', () => resolve(''));
  });
}

function getJson(url, timeoutMs = 800) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.on('error', reject);
  });
}

async function fetchPending() {
  for (let port = PORT_START; port <= PORT_END; port++) {
    for (const host of HOSTS) {
      try {
        const body = await getJson(`http://${host}:${port}/monitor/commands/pending`);
        if (body && body.ok && Array.isArray(body.commands)) return body.commands;
      } catch {
        // try next
      }
    }
  }
  return [];
}

function reply(obj) {
  process.stdout.write(JSON.stringify(obj || {}));
}

async function main() {
  let payload = {};
  try {
    const raw = await readStdin();
    if (raw.trim()) payload = JSON.parse(raw);
  } catch {
    reply({});
    return;
  }

  // Only continue a completed turn — never on errors/aborts.
  if (payload.status && payload.status !== 'completed') {
    reply({});
    return;
  }

  try {
    const commands = await fetchPending();
    const next = commands.find(
      (c) =>
        c &&
        c.status === 'queued' &&
        c.source === 'monitor' &&
        typeof c.text === 'string' &&
        c.text.trim()
    );
    if (!next) {
      reply({});
      return;
    }
    reply({ followup_message: String(next.text).trim() });
  } catch (err) {
    console.error('[monitor-command-drain]', err && err.message ? err.message : err);
    reply({});
  }
}

main();
