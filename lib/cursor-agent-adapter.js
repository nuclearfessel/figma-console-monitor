/**
 * Deliver a Monitor command via Cursor Agent SDK (child Node process).
 * Takes the command on MCP first so the stop-hook skips it (dedupe).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RUNNER = path.join(ROOT, 'scripts', 'run-monitor-command-agent.mjs');
const HOST_FALLBACKS = ['localhost', '[::1]', '127.0.0.1'];

function resolveApiKey(loadSettings) {
  const fromEnv = String(process.env.CURSOR_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  try {
    const s = typeof loadSettings === 'function' ? loadSettings() : {};
    return String(s.cursorApiKey || '').trim();
  } catch {
    return '';
  }
}

/** Prefer loopback hosts that actually answer /monitor (MCP often binds ::1 only). */
function normalizeMcpBase(mcpBase) {
  const raw = String(mcpBase || '').replace(/\/$/, '');
  if (!raw) return 'http://localhost:9223';
  try {
    const u = new URL(raw);
    if (u.hostname === '127.0.0.1') {
      // Keep port; child will probe localhost / ::1 first via preferred + fallbacks.
      return `http://localhost:${u.port || '9223'}`;
    }
    return raw;
  } catch {
    return raw;
  }
}

function resolveNodeBinary() {
  // Never spawn Electron as node for ESM/SDK.
  if (process.env.MONITOR_NODE_BIN && fs.existsSync(process.env.MONITOR_NODE_BIN)) {
    return process.env.MONITOR_NODE_BIN;
  }
  return process.platform === 'win32' ? 'node.exe' : 'node';
}

/**
 * @param {{
 *   command: { id: string, text: string },
 *   mcpBase: string,
 *   postJson: (url: string, body: any) => Promise<{ status: number, body: any }>,
 *   loadSettings: () => any,
 *   saveSettings: (partial: any) => void,
 *   agentIdOutPath: string,
 *   onSpawn?: (info: { pid: number }) => void,
 *   onExit?: (code: number | null) => void,
 *   onError?: (err: Error) => void,
 * }} opts
 */
async function deliverMonitorCommand(opts) {
  const {
    command,
    mcpBase,
    postJson,
    loadSettings,
    saveSettings,
    agentIdOutPath,
    onSpawn,
    onExit,
    onError,
  } = opts;

  const apiKey = resolveApiKey(loadSettings);
  if (!apiKey) {
    return { mode: 'queued', reason: 'no-api-key' };
  }
  if (!command?.id || !command?.text) {
    return { mode: 'queued', reason: 'bad-command' };
  }
  if (!fs.existsSync(RUNNER)) {
    return { mode: 'queued', reason: 'runner-missing', error: `Missing ${RUNNER}` };
  }

  // Claim on the bus before starting SDK so stop-hook won't inject the same text.
  try {
    const take = await postJson(`${mcpBase}/monitor/commands/take`, { id: command.id });
    if (take.status !== 200 || !take.body?.ok || !take.body?.command) {
      return {
        mode: 'queued',
        reason: 'take-failed',
        error: take.body?.error || `take HTTP ${take.status}`,
      };
    }
  } catch (err) {
    return {
      mode: 'queued',
      reason: 'take-failed',
      error: String(err && err.message ? err.message : err),
    };
  }

  const settings = loadSettings() || {};
  const priorAgentId = String(settings.cursorAgentId || '').trim();
  const errOutPath = agentIdOutPath
    ? agentIdOutPath.replace(/cursor-agent-id\.json$/i, 'cursor-agent-delivery-error.json')
    : '';

  const env = {
    ...process.env,
    CURSOR_API_KEY: apiKey,
    MONITOR_COMMAND_ID: command.id,
    MONITOR_COMMAND_TEXT: String(command.text),
    MONITOR_MCP_BASE: normalizeMcpBase(mcpBase),
    MONITOR_REPO_ROOT: ROOT,
    CURSOR_AGENT_ID: priorAgentId,
    MONITOR_AGENT_ID_OUT: agentIdOutPath || '',
    MONITOR_DELIVERY_ERR_OUT: errOutPath,
  };

  let child;
  try {
    child = spawn(resolveNodeBinary(), [RUNNER], {
      cwd: ROOT,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    try {
      await postJson(`${mcpBase}/monitor/commands/ack`, {
        id: command.id,
        status: 'failed',
        note: 'sdk-spawn-failed',
      });
    } catch {
      /* ignore */
    }
    return {
      mode: 'error',
      reason: 'spawn-failed',
      error: String(err && err.message ? err.message : err),
    };
  }

  if (typeof onSpawn === 'function') onSpawn({ pid: child.pid });

  let stderr = '';
  child.stderr?.on('data', (buf) => {
    stderr += buf.toString('utf8');
    if (stderr.length > 4000) stderr = stderr.slice(-4000);
  });

  child.on('error', (err) => {
    if (typeof onError === 'function') onError(err);
  });

  child.on('exit', (code) => {
    // Pull agentId written by child
    try {
      if (agentIdOutPath && fs.existsSync(agentIdOutPath)) {
        const raw = JSON.parse(fs.readFileSync(agentIdOutPath, 'utf8'));
        if (raw?.agentId) saveSettings({ cursorAgentId: String(raw.agentId) });
      }
    } catch {
      /* ignore */
    }
    let fileErr = '';
    try {
      if (errOutPath && fs.existsSync(errOutPath)) {
        const raw = JSON.parse(fs.readFileSync(errOutPath, 'utf8'));
        fileErr = String(raw?.error || '').trim();
      }
    } catch {
      /* ignore */
    }
    if (typeof onExit === 'function') onExit(code);
    if (code && code !== 0 && typeof onError === 'function') {
      const fromStderr = stderr.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
      onError(new Error(fileErr || fromStderr || `SDK agent exited ${code}`));
    }
  });

  return { mode: 'sdk', pid: child.pid, commandId: command.id };
}

module.exports = {
  resolveApiKey,
  deliverMonitorCommand,
  normalizeMcpBase,
  HOST_FALLBACKS,
  RUNNER,
};
