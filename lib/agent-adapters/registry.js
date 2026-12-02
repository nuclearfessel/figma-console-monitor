const { createCursorAdapter } = require('./cursor');
const { createClaudeAdapter } = require('./claude');
const { createCodexAdapter } = require('./codex');
const {
  createAiderAdapter,
  createContinueAdapter,
  createAmazonQAdapter,
  createGeminiAdapter,
  createOpenCodeAdapter,
} = require('./cli-generic');
const { createAcpAdapter } = require('./acp');

function buildRegistry() {
  const adapters = [
    createCursorAdapter(),
    createClaudeAdapter(),
    createCodexAdapter(),
    createAiderAdapter(),
    createContinueAdapter(),
    createAmazonQAdapter(),
    createGeminiAdapter(),
    createOpenCodeAdapter(),
    createAcpAdapter(),
  ];
  const byId = new Map(adapters.map((a) => [a.id, a]));
  return {
    list(settings = {}) {
      return adapters.map((a) => {
        const avail = a.isAvailable(settings) || { ok: false, reason: 'unavailable' };
        return {
          id: a.id,
          label: a.label,
          available: Boolean(avail.ok),
          reason: avail.ok ? null : avail.reason || 'unavailable',
        };
      });
    },
    get(id) {
      return byId.get(id) || null;
    },
  };
}

module.exports = { buildRegistry };
