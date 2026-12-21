/**
 * Build human-scannable GitHub Release notes for a version.
 *
 * Style: Keep a Changelog sections; each bullet is a bold lead + short prose
 * (southleft-like fill, but scan-friendly — one tight paragraph, no walls of text).
 *
 * Usage:
 *   node scripts/release-notes.mjs --version 0.5.1
 *   node scripts/release-notes.mjs --version 0.5.1 --print
 *   node scripts/release-notes.mjs --version 0.5.0 --since v0.4.9 --until v0.5.0
 *   node scripts/release-notes.mjs --version 0.5.1 --out notes.md --title-out title.txt
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BULLETS = 12;
const MAX_PROSE_CHARS = 280;

/** Keep a Changelog section order. */
const CHANGELOG_SECTIONS = ['Added', 'Changed', 'Deprecated', 'Removed', 'Fixed', 'Security'];

function parseArgs(argv) {
  const out = {
    version: null,
    since: null,
    until: null,
    outPath: null,
    titleOut: null,
    print: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--version') out.version = argv[++i];
    else if (a === '--since') out.since = argv[++i];
    else if (a === '--until') out.until = argv[++i];
    else if (a === '--out') out.outPath = argv[++i];
    else if (a === '--title-out') out.titleOut = argv[++i];
    else if (a === '--print') out.print = true;
    else if (a === '--help' || a === '-h') {
      console.log(
        `Usage: node scripts/release-notes.mjs --version X.Y.Z [--since vA.B.C] [--until vX.Y.Z] [--out file] [--title-out file] [--print]`
      );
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
  if (/^Release \d+\.\d+\.\d+\.?$/i.test(s)) return true;
  if (/^Merge (branch|pull request|remote-tracking)\b/i.test(s)) return true;
  if (/^Merge .* into /i.test(s)) return true;
  return false;
}

function cleanSubject(subject) {
  let s = subject.trim();
  s = s.replace(
    /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|security)(\([^)]*\))?!?:\s*/i,
    ''
  );
  if (s) s = s.charAt(0).toUpperCase() + s.slice(1);
  s = s.replace(/\.\s*$/, '');
  return s;
}

/** Bold lead: keep it short for scanning (≈ one line). */
function leadFromSubject(cleaned) {
  let lead = cleaned;
  // Prefer the clause before the first ", and " when the subject is a laundry list.
  const andIdx = lead.search(/,\s+and\s+/i);
  if (andIdx > 20 && andIdx < 90) {
    lead = lead.slice(0, andIdx);
  }
  if (lead.length > 88) {
    const cut = lead.slice(0, 85);
    const sp = cut.lastIndexOf(' ');
    lead = `${sp > 40 ? cut.slice(0, sp) : cut}…`;
  }
  return lead;
}

function cleanBody(body) {
  if (!body) return '';
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^co-authored-by:/i.test(l) && !/^signed-off-by:/i.test(l));
  let prose = lines.join(' ').replace(/\s+/g, ' ').trim();
  if (!prose) return '';
  // Cap length for scan-friendliness; break on a sentence end when possible.
  if (prose.length > MAX_PROSE_CHARS) {
    const slice = prose.slice(0, MAX_PROSE_CHARS);
    const stop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
    prose = stop > 80 ? slice.slice(0, stop + 1) : `${slice.replace(/\s+\S*$/, '')}…`;
  }
  if (prose && !/[.!?]$/.test(prose)) prose += '.';
  return prose;
}

/**
 * Map a commit subject into a Keep a Changelog type.
 * Unclassified user-facing work lands in Changed.
 */
function classify(rawSubject) {
  const s = rawSubject.trim();
  const lower = s.toLowerCase();

  const conv = s.match(
    /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|security)(\([^)]*\))?!?:/i
  );
  if (conv) {
    const type = conv[1].toLowerCase();
    if (type === 'feat') return 'Added';
    if (type === 'fix') return 'Fixed';
    if (type === 'security') return 'Security';
    return 'Changed';
  }

  const isSecurity = /\b(cve-\d+|security|vulnerabilit|xss|csrf|rce)\b/i.test(s);
  const isDeprecated = /\b(deprecat(e|ed|es|ing)|sunset)\b/i.test(s);
  const isRemoved =
    /^(remove|removed|removes|drop|dropped|drops|delete|deleted|deletes)\b/i.test(s) ||
    /\b(drop|remove|delete)s?\s+(linux|support)\b/i.test(s);
  const isFixed =
    /^(fix|fixed|fixes|repair|repairs|correct|corrects)\b/i.test(s) ||
    /\b(bugfix|hotfix|regression)\b/i.test(s);
  const isAdded =
    /^(add|added|adds|introduce|introduces|new|create|creates|enable|enables)\b/i.test(s) ||
    /^(document|documents|documented)\b/i.test(s) ||
    /^(show|shows|bring|brings)\b/i.test(s) ||
    /\band add(s|ed)?\b/i.test(s);
  const isChangedVerb =
    /^(update|updated|updates|change|changed|changes|improve|improved|improves|ship|ships|rebuild|rebuilds|replace|replaces|flatten|flattens|tighten|tightens|restack|move|moves|align|aligns|keep|lets?|let)\b/i.test(
      s
    ) || /\b(polish|layout|refactor|rename)\b/i.test(lower);

  const hits = [isSecurity, isDeprecated, isRemoved, isFixed, isAdded].filter(Boolean).length;
  if (hits >= 2 || (isChangedVerb && (isRemoved || isAdded || isFixed))) {
    return 'Changed';
  }

  if (isSecurity) return 'Security';
  if (isDeprecated) return 'Deprecated';
  if (isRemoved) return 'Removed';
  if (isFixed) return 'Fixed';
  if (isAdded) return 'Added';
  return 'Changed';
}

function collectCommits(sinceTag, untilRef) {
  const end = untilRef || 'HEAD';
  const range = sinceTag ? `${sinceTag}..${end}` : end;
  // Subject + body separated by form-feed so bodies may contain newlines.
  let log;
  try {
    log = git(['log', range, '--pretty=format:%s%x0c%b%x0c', '--no-merges']);
  } catch {
    log = git(['log', '-20', '--pretty=format:%s%x0c%b%x0c', '--no-merges']);
  }
  if (!log) return [];

  const chunks = log.split('\f').map((c) => c.replace(/^\n+|\n+$/g, ''));
  const items = [];
  const seen = new Set();

  for (let i = 0; i + 1 < chunks.length; i += 2) {
    const subject = chunks[i];
    const body = chunks[i + 1] || '';
    if (shouldSkipSubject(subject)) continue;
    const cleaned = cleanSubject(subject);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const lead = leadFromSubject(cleaned);
    const prose = cleanBody(body);
    items.push({
      raw: subject.trim(),
      lead,
      prose,
      section: classify(subject),
    });
  }
  return items;
}

function sectionOrder(items) {
  return CHANGELOG_SECTIONS.filter((name) => items.some((i) => i.section === name));
}

/** Scan-friendly bullet: bold lead, optional one short prose paragraph. */
function formatBullet(item) {
  if (item.prose) {
    // Avoid repeating the lead if body already starts with it.
    const prose =
      item.prose.toLowerCase().startsWith(item.lead.toLowerCase().slice(0, 24))
        ? item.prose
        : item.prose;
    return `- **${item.lead}.** ${prose}`;
  }
  return `- **${item.lead}.**`;
}

function downloadBlurb(version) {
  return [
    '### Downloads',
    '',
    `- **Windows** — portable: \`FigmaConsoleMonitor-Portable-${version}.exe\` (download and run)`,
    `- **Android** — sideload: \`FigmaConsoleMonitor-${version}.apk\``,
    `- **macOS** — portable zip on this Release when attached; otherwise TestFlight`,
    '- **iOS** — TestFlight (not sideloaded from this page)',
  ].join('\n');
}

function buildTitle(version, items) {
  if (!items.length) return String(version);
  let headline = items[0].lead;
  // Title line: lowercase after the em dash (southleft pattern), keep short.
  headline = headline.charAt(0).toLowerCase() + headline.slice(1);
  if (headline.length > 72) {
    const cut = headline.slice(0, 69);
    const sp = cut.lastIndexOf(' ');
    headline = `${sp > 30 ? cut.slice(0, sp) : cut}…`;
  }
  return `${version} — ${headline}`;
}

function buildNotes(version, items) {
  const lines = [];

  let list = items;
  let overflow = 0;
  if (list.length > MAX_BULLETS) {
    overflow = list.length - MAX_BULLETS;
    list = list.slice(0, MAX_BULLETS);
  }

  if (list.length === 0) {
    lines.push('### Changed', '', '- **No user-facing changes noted.**', '');
  } else {
    for (const name of sectionOrder(list)) {
      const bullets = list.filter((i) => i.section === name);
      if (!bullets.length) continue;
      lines.push(`### ${name}`, '');
      for (const b of bullets) lines.push(formatBullet(b));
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
  const until = args.until || null;
  const items = collectCommits(since, until);
  const notes = buildNotes(version, items);
  const title = buildTitle(version, items);

  if (args.outPath) {
    fs.writeFileSync(path.resolve(ROOT, args.outPath), notes, 'utf8');
  }
  if (args.titleOut) {
    fs.writeFileSync(path.resolve(ROOT, args.titleOut), `${title}\n`, 'utf8');
  }
  if (args.print || !args.outPath) {
    process.stdout.write(notes);
  }
  console.error(
    `# release-notes: version=${version} title=${JSON.stringify(title)} since=${since || '(none)'} until=${until || 'HEAD'} bullets=${items.length}`
  );
}

main();
