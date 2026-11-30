/**
 * Watch the Windows foreground window title and match it to a connected
 * Figma Desktop Bridge file. Plugin viewport/focus events do not fire on a
 * plain file-window switch — OS title is the reliable signal.
 */
const { spawn } = require('child_process');

const PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public class FcmForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
}
"@
$last = ''
while ($true) {
  try {
    $h = [FcmForeground]::GetForegroundWindow()
    $sb = New-Object System.Text.StringBuilder 1024
    [void][FcmForeground]::GetWindowText($h, $sb, $sb.Capacity)
    $t = $sb.ToString()
    if ($t -ne $last) {
      $last = $t
      Write-Output $t
    }
  } catch {}
  Start-Sleep -Milliseconds 400
}
`;

/**
 * @param {string} title
 * @param {Array<{ fileKey?: string, fileName?: string }>} files
 * @returns {{ fileKey: string, fileName: string } | null}
 */
function matchConnectedFile(title, files) {
  if (!title || typeof title !== 'string') return null;
  if (!/figma/i.test(title)) return null;
  const list = Array.isArray(files) ? files : [];
  if (!list.length) return null;

  const cleaned = title
    .replace(/\s*[-–—]\s*Figma(\s+Dev)?\s*$/i, '')
    .replace(/\s*[-–—]\s*FigJam\s*$/i, '')
    .trim();

  let best = null;
  let bestLen = -1;
  for (const f of list) {
    const name = String(f?.fileName || '').trim();
    const key = String(f?.fileKey || '').trim();
    if (!name || !key) continue;
    if (cleaned === name || cleaned.includes(name) || title.includes(name)) {
      if (name.length > bestLen) {
        best = { fileKey: key, fileName: name };
        bestLen = name.length;
      }
    }
  }
  return best;
}

/**
 * Start a long-lived PowerShell watcher. Calls onTitle(title) when the
 * foreground window title changes. No-op on non-Windows.
 */
function startForegroundWatcher(onTitle) {
  if (process.platform !== 'win32') {
    return { stop() {} };
  }

  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
  );

  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).replace(/\r$/, '');
      buf = buf.slice(idx + 1);
      if (line) {
        try {
          onTitle(line);
        } catch {
          // ignore consumer errors
        }
      }
    }
  });

  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      try {
        child.kill();
      } catch {
        // ignore
      }
    },
  };
}

module.exports = {
  matchConnectedFile,
  startForegroundWatcher,
};
