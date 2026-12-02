const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

function truncate(text, max = 160) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

function which(cmd) {
  const isWin = process.platform === 'win32';
  const probe = isWin ? 'where' : 'which';
  try {
    const r = spawnSync(probe, [cmd], { encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) return null;
    const line = String(r.stdout || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    return line || null;
  } catch {
    return null;
  }
}

function resolveNodeBinary() {
  if (process.env.MONITOR_NODE_BIN && fs.existsSync(process.env.MONITOR_NODE_BIN)) {
    return process.env.MONITOR_NODE_BIN;
  }
  return process.platform === 'win32' ? 'node.exe' : 'node';
}

/**
 * Run a process; resolve with { code, stdout, stderr }.
 */
function runProcess(command, args, opts = {}) {
  const { cwd = ROOT, env = process.env, timeoutMs = 10 * 60 * 1000 } = opts;
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(command, args, {
      cwd,
      env,
      windowsHide: true,
      shell: false,
    });
    const timer = setTimeout(() => {
      if (settled) return;
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      settled = true;
      resolve({ code: 124, stdout, stderr: `${stderr}\ntimeout after ${timeoutMs}ms` });
    }, timeoutMs);
    child.stdout?.on('data', (b) => {
      stdout += b.toString('utf8');
      if (stdout.length > 2_000_000) stdout = stdout.slice(-1_000_000);
    });
    child.stderr?.on('data', (b) => {
      stderr += b.toString('utf8');
      if (stderr.length > 500_000) stderr = stderr.slice(-250_000);
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: err.message });
    });
    child.on('exit', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: code == null ? 1 : code, stdout, stderr });
    });
  });
}

module.exports = {
  ROOT,
  truncate,
  which,
  resolveNodeBinary,
  runProcess,
};
