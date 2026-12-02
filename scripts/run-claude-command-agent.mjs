#!/usr/bin/env node
/**
 * Run a Monitor command via Claude Agent SDK (resume session when possible).
 * Env: MONITOR_COMMAND_TEXT, MONITOR_REPO_ROOT, CLAUDE_SESSION_ID,
 *      MONITOR_AGENT_ID_OUT, MONITOR_DELIVERY_RESULT_OUT, MONITOR_DELIVERY_ERR_OUT
 */
import fs from 'node:fs';
import path from 'node:path';

const text = String(process.env.MONITOR_COMMAND_TEXT || '').trim();
const repoRoot = process.env.MONITOR_REPO_ROOT || process.cwd();
const priorSession = String(process.env.CLAUDE_SESSION_ID || '').trim();
const idOut = process.env.MONITOR_AGENT_ID_OUT || '';
const resultOut = process.env.MONITOR_DELIVERY_RESULT_OUT || '';
const errOut = process.env.MONITOR_DELIVERY_ERR_OUT || '';

function writeJson(file, obj) {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj), 'utf8');
}

function writeErr(message) {
  writeJson(errOut, { error: String(message).slice(0, 500), at: new Date().toISOString() });
}

async function main() {
  if (!text) {
    writeErr('empty command');
    process.exitCode = 1;
    return;
  }

  let query;
  try {
    ({ query } = await import('@anthropic-ai/claude-agent-sdk'));
  } catch (err) {
    writeErr(`Claude Agent SDK missing: ${err && err.message ? err.message : err}`);
    process.exitCode = 1;
    return;
  }

  const options = {
    cwd: repoRoot,
    permissionMode: 'bypassPermissions',
  };
  if (priorSession) options.resume = priorSession;

  let sessionId = priorSession || null;
  let lastText = '';
  try {
    for await (const message of query({ prompt: text, options })) {
      if (message?.session_id) sessionId = String(message.session_id);
      if (message?.type === 'result' && message?.result) {
        lastText = String(message.result);
      } else if (message?.type === 'assistant' && Array.isArray(message?.message?.content)) {
        const parts = message.message.content
          .filter((c) => c.type === 'text' && c.text)
          .map((c) => c.text);
        if (parts.length) lastText = parts.join('\n');
      }
    }
  } catch (err) {
    writeErr(err && err.message ? err.message : String(err));
    process.exitCode = 1;
    return;
  }

  if (sessionId) writeJson(idOut, { sessionId, agentId: sessionId, updatedAt: new Date().toISOString() });
  writeJson(resultOut, {
    resultPreview: String(lastText || 'Done').slice(0, 500),
    sessionId,
    at: new Date().toISOString(),
  });
}

main().catch((err) => {
  writeErr(err && err.message ? err.message : String(err));
  process.exitCode = 1;
});
