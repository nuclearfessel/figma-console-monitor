/**
 * Thin CLI adapters for strong-fit tools that expose a one-shot (and ideally resume) path.
 * When resume flags are unknown/unavailable, each Send starts a fresh turn but still works.
 */
const { truncate, which, runProcess, ROOT } = require('./util');

function cliAdapter({ id, label, bin, buildArgs, parseSessionId }) {
  return {
    id,
    label,
    isAvailable() {
      if (!which(bin)) return { ok: false, reason: `Install ${label} (${bin} on PATH)` };
      return { ok: true };
    },
    async send({ text, cwd, sessionId }) {
      const avail = this.isAvailable();
      if (!avail.ok) return { ok: false, error: avail.reason, sessionId: sessionId || null };
      const prompt = String(text || '').trim();
      if (!prompt) return { ok: false, error: 'empty command', sessionId: sessionId || null };

      const args = buildArgs({ prompt, sessionId });
      const { code, stdout, stderr } = await runProcess(bin, args, {
        cwd: cwd || ROOT,
        env: process.env,
      });
      const out = String(stdout || '').trim();
      const err = String(stderr || '').trim();
      let nextId = sessionId || null;
      if (typeof parseSessionId === 'function') {
        try {
          nextId = parseSessionId(out, err) || nextId;
        } catch {
          /* ignore */
        }
      }
      if (code !== 0 && !out) {
        return { ok: false, error: truncate(err || `${bin} exited ${code}`, 240), sessionId: nextId };
      }
      return {
        ok: true,
        sessionId: nextId,
        resultPreview: truncate(out || err || 'Done'),
      };
    },
  };
}

function createAiderAdapter() {
  return cliAdapter({
    id: 'aider',
    label: 'Aider',
    bin: 'aider',
    buildArgs: ({ prompt }) => ['--message', prompt, '--yes-always', '--no-pretty'],
  });
}

function createContinueAdapter() {
  // Continue CLI surface varies by install; use `cn` / `continue` when present.
  return {
    id: 'continue',
    label: 'Continue',
    isAvailable() {
      if (which('cn') || which('continue')) return { ok: true };
      return { ok: false, reason: 'Install Continue CLI (cn or continue on PATH)' };
    },
    async send(opts) {
      const bin = which('cn') ? 'cn' : 'continue';
      return cliAdapter({
        id: 'continue',
        label: 'Continue',
        bin,
        buildArgs: ({ prompt }) => ['chat', prompt],
      }).send(opts);
    },
  };
}

function createAmazonQAdapter() {
  return cliAdapter({
    id: 'amazon-q',
    label: 'Amazon Q',
    bin: 'q',
    buildArgs: ({ prompt }) => ['chat', '--no-interactive', prompt],
  });
}

function createGeminiAdapter() {
  return cliAdapter({
    id: 'gemini',
    label: 'Gemini CLI',
    bin: 'gemini',
    buildArgs: ({ prompt }) => ['--prompt', prompt],
  });
}

function createOpenCodeAdapter() {
  return cliAdapter({
    id: 'opencode',
    label: 'OpenCode',
    bin: 'opencode',
    buildArgs: ({ prompt, sessionId }) =>
      sessionId ? ['run', '--session', String(sessionId), prompt] : ['run', prompt],
    parseSessionId: (out) => {
      const m = out.match(/session[:\s]+([a-zA-Z0-9_-]+)/i);
      return m ? m[1] : null;
    },
  });
}

module.exports = {
  createAiderAdapter,
  createContinueAdapter,
  createAmazonQAdapter,
  createGeminiAdapter,
  createOpenCodeAdapter,
};
