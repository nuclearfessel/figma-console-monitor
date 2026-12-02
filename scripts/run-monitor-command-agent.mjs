#!/usr/bin/env node
/**
 * Child process: run a Monitor command via Cursor Agent SDK, then ack on MCP.
 * Invoked by lib/cursor-agent-adapter.js — not Electron.
 *
 * Env:
 *   CURSOR_API_KEY
 *   MONITOR_COMMAND_ID
 *   MONITOR_COMMAND_TEXT
 *   MONITOR_MCP_BASE   e.g. http://localhost:9223 or http://[::1]:9223
 *   MONITOR_REPO_ROOT
 *   CURSOR_AGENT_ID    optional — resume prior Monitor SDK session
 *   MONITOR_AGENT_ID_OUT  optional path — write new agentId JSON here
 *   MONITOR_DELIVERY_ERR_OUT optional path — write last error JSON here
 *   MONITOR_DELIVERY_RESULT_OUT optional path — write result preview JSON here
 *   MONITOR_SKIP_ACK=1 — skip MCP ack (bridge owns ack)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Agent } from '@cursor/sdk';

const apiKey = process.env.CURSOR_API_KEY || '';
const commandId = process.env.MONITOR_COMMAND_ID || '';
const commandText = process.env.MONITOR_COMMAND_TEXT || '';
const preferredBase = (process.env.MONITOR_MCP_BASE || '').replace(/\/$/, '');
const repoRoot = process.env.MONITOR_REPO_ROOT || process.cwd();
const priorAgentId = process.env.CURSOR_AGENT_ID || '';
const agentIdOut = process.env.MONITOR_AGENT_ID_OUT || '';
const errOut = process.env.MONITOR_DELIVERY_ERR_OUT || '';
const resultOut = process.env.MONITOR_DELIVERY_RESULT_OUT || '';
const skipAck = String(process.env.MONITOR_SKIP_ACK || '').trim() === '1';

const PORT_START = 9223;
const PORT_END = 9232;
const HOST_CANDIDATES = ['localhost', '[::1]', '127.0.0.1'];

function requestHostname(hostname) {
  if (hostname === '[::1]' || hostname === '::1') return '::1';
  return hostname;
}

function postJson(url, payload, timeoutMs = 8000) {
  const data = Buffer.from(JSON.stringify(payload || {}));
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: requestHostname(u.hostname),
        port: u.port,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': data.length,
        },
        timeout: timeoutMs,
        family: u.hostname === '::1' || u.hostname === '[::1]' ? 6 : undefined,
      },
      (res) => {
        const parts = [];
        res.on('data', (d) => parts.push(d));
        res.on('end', () => {
          let body = {};
          try {
            body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
          } catch {
            /* ignore */
          }
          resolve({ status: res.statusCode || 0, body });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function getJson(url, timeoutMs = 1200) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: requestHostname(u.hostname),
        port: u.port,
        path: u.pathname + u.search,
        timeout: timeoutMs,
        family: u.hostname === '::1' || u.hostname === '[::1]' ? 6 : undefined,
      },
      (res) => {
        const parts = [];
        res.on('data', (d) => parts.push(d));
        res.on('end', () => {
          try {
            resolve({
              status: res.statusCode || 0,
              body: JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'),
            });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.on('error', reject);
  });
}

async function resolveMcpBase() {
  const tried = [];
  if (preferredBase) tried.push(preferredBase);
  for (let port = PORT_START; port <= PORT_END; port++) {
    for (const host of HOST_CANDIDATES) {
      const base = `http://${host}:${port}`;
      if (!tried.includes(base)) tried.push(base);
    }
  }
  for (const base of tried) {
    try {
      const { status, body } = await getJson(`${base}/monitor`);
      if (status === 200 && body && (body.monitorApiVersion || body.status === 'ok')) {
        return base;
      }
    } catch {
      /* try next */
    }
  }
  return preferredBase || 'http://localhost:9223';
}

function writeErr(message) {
  if (!errOut || !message) return;
  try {
    fs.mkdirSync(path.dirname(errOut), { recursive: true });
    fs.writeFileSync(
      errOut,
      JSON.stringify({ error: String(message).slice(0, 500), at: new Date().toISOString() }),
      'utf8'
    );
  } catch {
    /* ignore */
  }
}

function writeResult(preview, extra = {}) {
  if (!resultOut) return;
  try {
    fs.mkdirSync(path.dirname(resultOut), { recursive: true });
    fs.writeFileSync(
      resultOut,
      JSON.stringify({
        resultPreview: String(preview || '').slice(0, 500),
        at: new Date().toISOString(),
        ...extra,
      }),
      'utf8'
    );
  } catch {
    /* ignore */
  }
}

async function ack(mcpBase, ok, note) {
  if (skipAck || !commandId) return;
  try {
    await postJson(`${mcpBase}/monitor/commands/ack`, {
      id: commandId,
      status: ok ? 'done' : 'failed',
      note: note || undefined,
    });
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    console.error('[run-monitor-command-agent] ack failed', msg);
    writeErr(`ack failed: ${msg}`);
  }
}

function writeAgentId(id) {
  if (!agentIdOut || !id) return;
  try {
    fs.mkdirSync(path.dirname(agentIdOut), { recursive: true });
    fs.writeFileSync(agentIdOut, JSON.stringify({ agentId: id, updatedAt: new Date().toISOString() }), 'utf8');
  } catch (err) {
    console.error('[run-monitor-command-agent] write agentId failed', err && err.message ? err.message : err);
  }
}

function buildPrompt(text) {
  return [
    'You are handling a command sent from the Figma Console Monitor desktop app.',
    'Console MCP (Figma Console MCP) is available in this workspace — use its tools as needed.',
    'Answer the command fully. Do not invent Monitor UI replies.',
    'The Monitor command bus already has this command in_flight; the parent process will ack when you finish.',
    '',
    'Command:',
    text,
  ].join('\n');
}

async function run() {
  const mcpBase = await resolveMcpBase();
  console.error('[run-monitor-command-agent] mcpBase', mcpBase);

  if (!apiKey) {
    writeErr('missing CURSOR_API_KEY');
    await ack(mcpBase, false, 'missing CURSOR_API_KEY');
    process.exitCode = 1;
    return;
  }
  if (!commandText.trim()) {
    writeErr('empty command');
    await ack(mcpBase, false, 'empty command');
    process.exitCode = 1;
    return;
  }

  const prompt = buildPrompt(commandText.trim());
  const model = { id: process.env.MONITOR_CURSOR_MODEL || 'composer-2.5' };
  let agent = null;

  try {
    if (priorAgentId) {
      try {
        agent = await Agent.resume(priorAgentId, { apiKey, model });
      } catch (err) {
        console.error(
          '[run-monitor-command-agent] resume failed, creating new',
          err && err.message ? err.message : err
        );
        agent = null;
      }
    }

    if (!agent) {
      agent = await Agent.create({
        apiKey,
        model,
        local: { cwd: repoRoot },
      });
    }

    writeAgentId(agent.agentId);

    // Local agents require an explicit model on send() as well as create/resume.
    const runHandle = await agent.send(prompt, { model });
    const result = await runHandle.wait();
    const status = result?.status || 'unknown';
    const ok = status === 'finished';
    const preview = String(result?.result || result?.error?.message || status || '').slice(0, 500);
    writeResult(preview, { status, agentId: agent.agentId });
    const note = ok
      ? `sdk:${status}`
      : `sdk:${status}:${result?.error?.message || ''}`.slice(0, 200);
    if (!ok) writeErr(note);
    await ack(mcpBase, ok, note);
    if (!ok) process.exitCode = 1;
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    console.error('[run-monitor-command-agent]', msg);
    writeErr(msg);
    await ack(mcpBase, false, msg.slice(0, 200));
    process.exitCode = 1;
  } finally {
    try {
      if (agent && typeof agent[Symbol.asyncDispose] === 'function') {
        await agent[Symbol.asyncDispose]();
      } else if (agent && typeof agent.close === 'function') {
        await agent.close();
      }
    } catch {
      /* ignore */
    }
  }
}

run();
