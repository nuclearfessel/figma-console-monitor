/**
 * Build human-scannable GitHub Release notes for a version.
 *
 * Usage:
 *   node scripts/release-notes.mjs --version 0.5.1
 *   node scripts/release-notes.mjs --version 0.5.1 --print
 *   node scripts/release-notes.mjs --version 0.5.1 --since v0.5.0
 *   node scripts/release-notes.mjs --version 0.5.1 --out notes.md
 *
 * Bullets come from commits since the previous v* tag (or --since).
 * Skips chore version bumps, [skip ci], and empty merges.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BULLETS = 12;

function parseArgs(argv) {
  const out = { version: null, since: null, outPath: null, print: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--version') out.version = argv[++i];
    else if (a === '--since') out.since = argv[++i];
    else if (a === '--out') out.outPath = argv[++i];
    else if (a === '--print') out.print = true;
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: node scripts/release-notes.mjs --version X.Y.Z [--since vA.B.C] [--out file] [--print]`);
      process.exit(0);
    }
  }
  return out;
}

function git(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function listVersionTags() {
  const raw = git(['tag', '-l', 'v*', '--sort=-version:refname']);
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(Boolean);
}

function parseSemver(versionOrTag) {
  const m = String(versionOrTag)
    .replace(/^v/, '')
    .match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function cmpSemver(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function previousTag(currentVersion, explicitSince) {
  if (explicitSince) return explicitSince;
  const cur = parseSemver(currentVersion);
  if (!cur) return null;
  // Greatest v* tag strictly older than this version (ignore stray newer local tags).
  const older = listVersionTags()
    .map((tag) => ({ tag, v: parseSemver(tag) }))
    .filter((x) => x.v && cmpSemver(x.v, cur) < 0)
    .sort((a, b) => cmpSemver(b.v, a.v));
  return older[0]?.tag || null;
}

function shouldSkipSubject(subject) {
  const s = subject.trim();
  if (!s) return true;
  if (/\[skip ci\]/i.test(s)) return true;
  if (/^chore:\s*bump shared version\b/i.test(s)) return true;
  if (/^Merge (branch|pull request|remote-tracking)\b/i.test(s)) return true;
  if (/^Merge .* into /i.test(s)) return true;
  return false;
}

function cleanSubject(subject) {
  let s = subject.trim();
  // Drop conventional type prefix for display when we group by section.
  s = s.replace(/^(feat|fix|docs|style|refactor|perf|test|build|ci|chore)(\([^)]*\))?!?:\s*/i, '');
  // Capitalize first letter.
  if (s) s = s.charAt(0).toUpperCase() + s.slice(1);
  // Drop trailing period for bullet consistency.
  s = s.replace(/\.\s*$/, '');
  return s;
}

function classify(rawSubject) {
  const s = rawSubject.trim();
  const conv = s.match(/^(feat|fix|docs|style|refactor|perf|test|build|ci|chore)(\([^)]*\))?!?:/i);
  if (conv) {
    const type = conv[1].toLowerCase();
    if (type === 'feat') return 'Added';
    if (type === 'fix') return 'Fixed';
    return 'Changed';
  }
  if (/^(add|added|introduce|introduces|new)\b/i.test(s)) return 'Added';
  if (/^(fix|fixed|fixes|repair|repairs)\b/i.test(s)) return 'Fixed';
  if (/^(remove|removed|drop|dropped|delete|deleted)\b/i.test(s)) return 'Changed';
  if (/^(update|updated|change|changed|improve|improved|ship|ships)\b/i.test(s)) return 'Changed';
  return 'Highlights';
}

function collectCommits(sinceTag) {
  const range = sinceTag ? `${sinceTag}..HEAD` : 'HEAD';
  let log;
  try {
    log = git(['log', range, '--pretty=format:%s', '--no-merges']);
  } catch {
    // Shallow clone or missing tag — fall back to recent commits.
    log = git(['log', '-20', '--pretty=format:%s', '--no-merges']);
  }
  if (!log) return [];
  const seen = new Set();
  const items = [];
  for (const line of log.split(/\r?\n/)) {
    if (shouldSkipSubject(line)) continue;
    const cleaned = cleanSubject(line);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ raw: line.trim(), text: cleaned, section: classify(line) });
  }
  return items;
}

function sectionOrder(items) {
  const hasTyped = items.some((i) => i.section !== 'Highlights');
  if (!hasTyped) return ['Highlights'];
  // Prefer Keep-a-Changelog sections when we can classify anything.
  const order = ['Added', 'Fixed', 'Changed', 'Highlights'];
  return order.filter((name) => items.some((i) => i.section === name));
}

function downloadBlurb(version) {
  return [
    'Built entirely on GitHub Actions.',
    '',
    '**Windows (portable — download and run):**',
    `- \`FigmaConsoleMonitor-Portable-${version}.exe\``,
    '',
    `**Android (sideload):** \`FigmaConsoleMonitor-${version}.apk\` (also \`FigmaConsoleMonitor-debug.apk\`).`,
    '',
    '**macOS:** portable zip on this Release when attached; **TestFlight / App Store Connect** is the intended team install path once Mac signing is configured (see `MAC-TESTFLIGHT-STATUS.txt`).',
    '',
    '**iOS:** **TestFlight** via App Store Connect (see `IOS-TESTFLIGHT-STATUS.txt` and `ios/README.md`). Install from TestFlight — not from the Releases tab.',
  ].join('\n');
}

function buildNotes(version, items) {
  const lines = [`Figma Console Monitor **${version}**`, ''];

  let list = items;
  let overflow = 0;
  if (list.length > MAX_BULLETS) {
    overflow = list.length - MAX_BULLETS;
    list = list.slice(0, MAX_BULLETS);
  }

  if (list.length === 0) {
    lines.push('### Highlights', '', '- Maintenance and packaging updates.', '');
  } else {
    const sections = sectionOrder(list);
    for (const name of sections) {
      const bullets = list.filter((i) => i.section === name);
      if (!bullets.length) continue;
      lines.push(`### ${name}`, '');
      for (const b of bullets) lines.push(`- ${b.text}`);
      lines.push('');
    }
    if (overflow > 0) {
      lines.push(`- …and ${overflow} more.`, '');
    }
  }

  lines.push(downloadBlurb(version), '');
  return lines.join('\n').trim() + '\n';
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  let version = args.version;
  if (!version) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
      version = pkg.version;
    } catch {
      console.error('Pass --version X.Y.Z (or ensure package.json is readable).');
      process.exit(1);
    }
  }

  const since = previousTag(version, args.since);
  const items = collectCommits(since);
  const notes = buildNotes(version, items);

  if (args.outPath) {
    fs.writeFileSync(path.resolve(ROOT, args.outPath), notes, 'utf8');
  }
  if (args.print || !args.outPath) {
    process.stdout.write(notes);
  }
  if (since) {
    console.error(`# release-notes: version=${version} since=${since} bullets=${items.length}`);
  } else {
    console.error(`# release-notes: version=${version} since=(none) bullets=${items.length}`);
  }
}

main();
