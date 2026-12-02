/**
 * Smoke: light theme surface tokens stay stepped (readable vs dark-mode elevation).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let failed = 0;
function ok(msg) {
  console.log(`PASS  ${msg}`);
}
function bad(msg) {
  failed += 1;
  console.error(`FAIL  ${msg}`);
}
function assert(cond, msg) {
  if (cond) ok(msg);
  else bad(msg);
}

const lightMatch = html.match(
  /html\[data-theme="sds-light"\][\s\S]*?(?=html\[data-theme="sds-dark"\])/
);
assert(!!lightMatch, 'light theme block present');
const block = lightMatch ? lightMatch[0] : '';

function token(name) {
  const m = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  return m ? m[1].trim() : null;
}

function hexParts(h) {
  const s = String(h || '').replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

function lum(h) {
  const [r, g, b] = hexParts(h).map((c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const L1 = lum(a);
  const L2 = lum(b);
  const hi = Math.max(L1, L2);
  const lo = Math.min(L1, L2);
  return (hi + 0.05) / (lo + 0.05);
}

const bg = token('bg');
const panel = token('panel');
const chrome = token('chrome');
const line = token('line');
const chip = token('chip');
const gray100 = token('gray-100');
const muted = token('muted');

assert(bg && panel && bg !== panel, `bg !== panel (${bg} vs ${panel})`);
assert(gray100 && gray100 !== panel, `gray-100 inset !== panel (${gray100})`);
assert(chip && chip !== panel, `chip !== panel (${chip})`);
assert(chrome && chrome !== bg, `chrome !== canvas bg (${chrome} vs ${bg})`);
assert(line && line !== '#E6E6E6', `line strengthened (got ${line})`);
assert(muted && muted !== '#757575', `muted darkened for light readability (got ${muted})`);
if (bg && panel) {
  const ratio = contrast(panel, bg);
  assert(ratio >= 1.15, `panel vs bg contrast >= 1.15 (got ${ratio.toFixed(3)})`);
}
assert(
  html.includes('box-shadow: 0 1px 2px rgba(17, 17, 17, 0.06)'),
  'wide layout sections get light-only elevation shadow'
);
assert(
  html.includes('html[data-theme="sds-dark"] body.layout-wide section') &&
    html.includes('box-shadow: none'),
  'dark mode keeps section shadow off'
);

console.log('— wide desktop layout —');
assert(
  /grid-template-columns:\s*minmax\([^)]+, 2fr\)\s+minmax\([^)]+, 1fr\)\s+minmax\([^)]+, 1fr\)/.test(
    html
  ),
  'layout-wide system column is half width (2fr vs 1fr+1fr)'
);
assert(
  html.includes('"system file selection"') && html.includes('"system edits console"'),
  'layout-wide stacks file→selection and edits→console'
);
assert(
  /width:\s*1200/.test(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8')),
  'default BrowserWindow width opens layout-wide (≥960)'
);

if (failed) {
  console.error(`\n${failed} failure(s)`);
  process.exitCode = 1;
} else {
  console.log('\nAll light-theme QA checks passed.');
}
