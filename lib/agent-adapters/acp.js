const { truncate, runProcess, ROOT } = require('./util');

/**
 * Generic ACP-ish shell: settings.acpCommand is an argv array, e.g.
 * ["my-agent", "acp"] — we pass the prompt as the final argument for a simple headless path.
 * Full JSON-RPC ACP can be layered later; this satisfies the registry slot.
 */
function createAcpAdapter() {
  return {
    id: 'acp',
    label: 'ACP agent',
    isAvailable(settings = {}) {
      const cmd = settings.acpCommand;
      if (!Array.isArray(cmd) || !cmd.length) {
        return { ok: false, reason: 'Set acpCommand argv in Monitor settings' };
      }
      return { ok: true };
    },
    async send({ text, cwd, sessionId, settings = {} }) {
      const avail = this.isAvailable(settings);
      if (!avail.ok) return { ok: false, error: avail.reason, sessionId: sessionId || null };
      const prompt = String(text || '').trim();
      if (!prompt) return { ok: false, error: 'empty command', sessionId: sessionId || null };

      const argv = [...settings.acpCommand];
      const bin = argv.shift();
      const args = [...argv];
      if (sessionId) args.push('--session', String(sessionId));
      args.push(prompt);

      const { code, stdout, stderr } = await runProcess(bin, args, {
        cwd: cwd || ROOT,
        env: process.env,
      });
      if (code !== 0 && !stdout) {
        return { ok: false, error: truncate(stderr || `ACP exited ${code}`, 240), sessionId };
      }
      return {
        ok: true,
        sessionId: sessionId || null,
        resultPreview: truncate(stdout || stderr || 'Done'),
      };
    },
  };
}

module.exports = { createAcpAdapter };
