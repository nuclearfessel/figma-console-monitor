const fs = require('fs');
const path = require('path');
const os = require('os');
const { ROOT, truncate, resolveNodeBinary, runProcess, which } = require('./util');

const RUNNER = path.join(ROOT, 'scripts', 'run-claude-command-agent.mjs');

function createClaudeAdapter() {
  return {
    id: 'claude',
    label: 'Claude Code',
    isAvailable() {
      if (!fs.existsSync(RUNNER)) return { ok: false, reason: 'Claude runner missing' };
      const hasCli = Boolean(which('claude'));
      const hasKey = Boolean(String(process.env.ANTHROPIC_API_KEY || '').trim());
      if (!hasCli && !hasKey) {
        return { ok: false, reason: 'Install Claude Code CLI or set ANTHROPIC_API_KEY' };
      }
      return { ok: true };
    },
    async send({ text, cwd, sessionId, settings = {} }) {
      const avail = this.isAvailable();
      if (!avail.ok) return { ok: false, error: avail.reason, sessionId: sessionId || null };

      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-claude-'));
      const idOut = path.join(tmp, 'session.json');
      const errOut = path.join(tmp, 'error.json');
      const resultOut = path.join(tmp, 'result.json');

      const { code, stderr } = await runProcess(resolveNodeBinary(), [RUNNER], {
        cwd: cwd || ROOT,
        env: {
          ...process.env,
          MONITOR_COMMAND_TEXT: String(text || ''),
          MONITOR_REPO_ROOT: cwd || ROOT,
          CLAUDE_SESSION_ID: sessionId || settings.claudeSessionId || '',
          MONITOR_AGENT_ID_OUT: idOut,
          MONITOR_DELIVERY_ERR_OUT: errOut,
          MONITOR_DELIVERY_RESULT_OUT: resultOut,
        },
      });

      let nextId = sessionId || null;
      let preview = '';
      let fileErr = '';
      try {
        if (fs.existsSync(idOut)) {
          const raw = JSON.parse(fs.readFileSync(idOut, 'utf8'));
          nextId = String(raw.sessionId || raw.agentId || nextId || '');
        }
      } catch {
        /* ignore */
      }
      try {
        if (fs.existsSync(resultOut)) {
          preview = truncate(JSON.parse(fs.readFileSync(resultOut, 'utf8')).resultPreview || '');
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
        return {
          ok: false,
          error: truncate(fileErr || stderr || `Claude exited ${code}`, 240),
          sessionId: nextId,
          resultPreview: preview,
        };
      }
      return { ok: true, sessionId: nextId, resultPreview: preview || truncate('Done') };
    },
  };
}

module.exports = { createClaudeAdapter };
