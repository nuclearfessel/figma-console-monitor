const { truncate, which, runProcess, ROOT } = require('./util');

function createCodexAdapter() {
  return {
    id: 'codex',
    label: 'Codex',
    isAvailable() {
      if (!which('codex')) return { ok: false, reason: 'Install Codex CLI (codex on PATH)' };
      return { ok: true };
    },
    async send({ text, cwd, sessionId }) {
      const avail = this.isAvailable();
      if (!avail.ok) return { ok: false, error: avail.reason, sessionId: sessionId || null };

      const prompt = String(text || '').trim();
      if (!prompt) return { ok: false, error: 'empty command', sessionId: sessionId || null };

      const args = sessionId
        ? ['exec', 'resume', '--json', String(sessionId), prompt]
        : ['exec', '--json', prompt];

      const { code, stdout, stderr } = await runProcess('codex', args, {
        cwd: cwd || ROOT,
        env: process.env,
      });

      let nextId = sessionId || null;
      let lastMessage = '';
      for (const line of String(stdout || '').split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const ev = JSON.parse(line);
          if (ev?.thread_id) nextId = String(ev.thread_id);
          if (ev?.type === 'thread.started' && ev?.thread_id) nextId = String(ev.thread_id);
          if (ev?.msg?.type === 'thread.started' && ev?.msg?.thread_id) {
            nextId = String(ev.msg.thread_id);
          }
          // Final agent message variants
          if (typeof ev?.msg === 'string') lastMessage = ev.msg;
          if (ev?.type === 'agent_message' && ev?.message) lastMessage = String(ev.message);
          if (ev?.msg?.type === 'agent_message' && ev?.msg?.message) {
            lastMessage = String(ev.msg.message);
          }
          if (ev?.type === 'result' && ev?.result) lastMessage = String(ev.result);
        } catch {
          /* non-json line — ignore for id parse */
        }
      }

      // Non-json mode falls back: last stdout chunk
      if (!lastMessage) {
        const plain = String(stdout || '').trim();
        if (plain && !plain.includes('{')) lastMessage = plain.slice(-2000);
      }

      if (code !== 0 && !lastMessage) {
        return {
          ok: false,
          error: truncate(stderr || `codex exited ${code}`, 240),
          sessionId: nextId,
        };
      }
      return {
        ok: code === 0 || Boolean(lastMessage),
        sessionId: nextId,
        resultPreview: truncate(lastMessage || (code === 0 ? 'Done' : stderr)),
        error: code !== 0 ? truncate(stderr, 240) : undefined,
      };
    },
  };
}

module.exports = { createCodexAdapter };
