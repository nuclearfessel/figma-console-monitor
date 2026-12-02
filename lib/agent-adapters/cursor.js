const fs = require('fs');
const path = require('path');
const os = require('os');
const { ROOT, truncate, resolveNodeBinary, runProcess, which } = require('./util');

const RUNNER = path.join(ROOT, 'scripts', 'run-monitor-command-agent.mjs');

function resolveCursorApiKey(settings = {}) {
  return String(process.env.CURSOR_API_KEY || settings.cursorApiKey || '').trim();
}

function createCursorAdapter() {
  return {
    id: 'cursor',
    label: 'Cursor',
    isAvailable(settings = {}) {
      const key = resolveCursorApiKey(settings);
      if (!key) return { ok: false, reason: 'Set CURSOR_API_KEY' };
      if (!fs.existsSync(RUNNER)) return { ok: false, reason: 'Cursor runner missing' };
      return { ok: true };
    },
    async send({ text, cwd, sessionId, settings = {}, mcpBase, commandId }) {
      const avail = this.isAvailable(settings);
      if (!avail.ok) return { ok: false, error: avail.reason, sessionId: sessionId || null };

      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-cursor-'));
      const idOut = path.join(tmp, 'agent-id.json');
      const errOut = path.join(tmp, 'error.json');
      const resultOut = path.join(tmp, 'result.json');

      const env = {
        ...process.env,
        CURSOR_API_KEY: resolveCursorApiKey(settings),
        MONITOR_COMMAND_ID: commandId || '',
        MONITOR_COMMAND_TEXT: String(text || ''),
        MONITOR_MCP_BASE: mcpBase || 'http://localhost:9223',
        MONITOR_REPO_ROOT: cwd || ROOT,
        CURSOR_AGENT_ID: sessionId || settings.cursorAgentId || '',
        MONITOR_AGENT_ID_OUT: idOut,
        MONITOR_DELIVERY_ERR_OUT: errOut,
        MONITOR_DELIVERY_RESULT_OUT: resultOut,
        MONITOR_SKIP_ACK: commandId ? '' : '1',
      };

      const { code, stderr } = await runProcess(resolveNodeBinary(), [RUNNER], {
        cwd: cwd || ROOT,
        env,
      });

      let nextId = sessionId || null;
      try {
        if (fs.existsSync(idOut)) {
          const raw = JSON.parse(fs.readFileSync(idOut, 'utf8'));
          if (raw?.agentId) nextId = String(raw.agentId);
        }
      } catch {
        /* ignore */
      }

      let resultPreview = '';
      let fileErr = '';
      try {
        if (fs.existsSync(resultOut)) {
          const raw = JSON.parse(fs.readFileSync(resultOut, 'utf8'));
          resultPreview = truncate(raw.resultPreview || raw.result || '');
        }
      } catch {
        /* ignore */
      }
      try {
        if (fs.existsSync(errOut)) {
          fileErr = String(JSON.parse(fs.readFileSync(errOut, 'utf8')).error || '');
        }
      } catch {
        /* ignore */
      }

      if (code !== 0) {
        const err =
          fileErr ||
          stderr.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' | ') ||
          `Cursor agent exited ${code}`;
        return { ok: false, error: truncate(err, 240), sessionId: nextId, resultPreview };
      }
      return {
        ok: true,
        sessionId: nextId,
        resultPreview: resultPreview || truncate('Done'),
      };
    },
  };
}

module.exports = { createCursorAdapter, resolveCursorApiKey };
