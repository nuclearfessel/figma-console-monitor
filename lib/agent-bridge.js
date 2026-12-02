/**
 * Vendor-agnostic agent bridge: one in-flight turn, durable session per runtime.
 */
const path = require('path');
const { buildRegistry } = require('./agent-adapters/registry');
const { ROOT } = require('./agent-adapters/util');

const DEFAULT_RUNTIME = 'cursor';

function createAgentBridge(opts = {}) {
  const {
    loadSettings,
    saveSettings,
    getMcpBase,
    postJson,
    userDataPath,
    onStatus,
  } = opts;

  const registry = buildRegistry();
  let running = false;
  let last = {
    runtime: DEFAULT_RUNTIME,
    status: 'idle',
    resultPreview: '',
    error: null,
    at: null,
  };

  function emit(partial) {
    last = { ...last, ...partial, at: new Date().toISOString() };
    if (typeof onStatus === 'function') onStatus({ ...last });
  }

  function sessionsKey() {
    return 'agentSessions';
  }

  function getRuntime(settings) {
    const r = String(settings.activeRuntime || DEFAULT_RUNTIME).trim();
    return registry.get(r) ? r : DEFAULT_RUNTIME;
  }

  function getSessionId(settings, runtime) {
    const map = settings[sessionsKey()] || {};
    if (map[runtime]) return String(map[runtime]);
    // legacy keys
    if (runtime === 'cursor' && settings.cursorAgentId) return String(settings.cursorAgentId);
    if (runtime === 'claude' && settings.claudeSessionId) return String(settings.claudeSessionId);
    return '';
  }

  function setSessionId(runtime, sessionId) {
    if (!sessionId) return;
    const settings = loadSettings() || {};
    const map = { ...(settings[sessionsKey()] || {}) };
    map[runtime] = String(sessionId);
    const patch = { [sessionsKey()]: map };
    if (runtime === 'cursor') patch.cursorAgentId = String(sessionId);
    if (runtime === 'claude') patch.claudeSessionId = String(sessionId);
    saveSettings(patch);
  }

  async function send({ text, source = 'monitor', commandId = null }) {
    const settings = loadSettings() || {};
    const runtime = getRuntime(settings);
    const adapter = registry.get(runtime);
    if (!adapter) {
      const err = `Unknown runtime: ${runtime}`;
      emit({ status: 'error', error: err, runtime });
      return { ok: false, error: err, runtime };
    }

    const avail = adapter.isAvailable(settings);
    if (!avail?.ok) {
      const err = avail?.reason || `${runtime} unavailable`;
      emit({ status: 'error', error: err, runtime });
      return { ok: false, error: err, runtime };
    }

    if (running) {
      const err = 'Agent turn already running';
      emit({ status: 'error', error: err, runtime });
      return { ok: false, error: err, runtime };
    }

    const prompt = String(text || '').trim();
    if (!prompt) {
      return { ok: false, error: 'empty command', runtime };
    }

    running = true;
    emit({ status: 'running', error: null, resultPreview: '', runtime });

    const mcpBase = typeof getMcpBase === 'function' ? getMcpBase() : null;
    let claimedId = commandId;

    // Claim on bus when we have an id from Monitor enqueue
    if (claimedId && mcpBase && typeof postJson === 'function') {
      try {
        await postJson(`${mcpBase}/monitor/commands/take`, { id: claimedId });
      } catch {
        /* may already be current */
      }
    }

    try {
      const sessionId = getSessionId(settings, runtime);
      const result = await adapter.send({
        text: prompt,
        cwd: ROOT,
        sessionId,
        settings,
        mcpBase: mcpBase || 'http://localhost:9223',
        commandId: claimedId,
      });

      if (result?.sessionId) setSessionId(runtime, result.sessionId);

      if (claimedId && mcpBase && typeof postJson === 'function') {
        try {
          await postJson(`${mcpBase}/monitor/commands/ack`, {
            id: claimedId,
            status: result?.ok ? 'done' : 'failed',
            note: `${runtime}:${result?.ok ? 'ok' : 'fail'}`,
          });
        } catch {
          /* ignore */
        }
      }

      if (!result?.ok) {
        emit({
          status: 'error',
          error: result?.error || 'agent failed',
          resultPreview: result?.resultPreview || '',
          runtime,
        });
        return {
          ok: false,
          error: result?.error || 'agent failed',
          resultPreview: result?.resultPreview || '',
          runtime,
          sessionId: result?.sessionId || sessionId || null,
        };
      }

      emit({
        status: 'done',
        error: null,
        resultPreview: result.resultPreview || '',
        runtime,
      });
      return {
        ok: true,
        resultPreview: result.resultPreview || '',
        runtime,
        sessionId: result.sessionId || sessionId || null,
      };
    } catch (err) {
      const message = String(err && err.message ? err.message : err);
      if (claimedId && mcpBase && typeof postJson === 'function') {
        try {
          await postJson(`${mcpBase}/monitor/commands/ack`, {
            id: claimedId,
            status: 'failed',
            note: message.slice(0, 200),
          });
        } catch {
          /* ignore */
        }
      }
      emit({ status: 'error', error: message, runtime });
      return { ok: false, error: message, runtime };
    } finally {
      running = false;
    }
  }

  function status() {
    return {
      ...last,
      running,
      activeRuntime: getRuntime(loadSettings() || {}),
      runtimes: registry.list(loadSettings() || {}),
    };
  }

  function listRuntimes() {
    return registry.list(loadSettings() || {});
  }

  function setActiveRuntime(id) {
    if (!registry.get(id)) throw new Error(`Unknown runtime: ${id}`);
    saveSettings({ activeRuntime: id });
    emit({ runtime: id, status: last.status || 'idle' });
    return { ok: true, activeRuntime: id };
  }

  return {
    send,
    status,
    listRuntimes,
    setActiveRuntime,
    userDataPath,
  };
}

module.exports = { createAgentBridge, DEFAULT_RUNTIME };
