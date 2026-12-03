/**
 * Rebuild docs/changelog.html entries + version side nav from GitHub Releases
 * (newest first).
 *
 * Usage:
 *   node scripts/sync-changelog-page.mjs
 *   node scripts/sync-changelog-page.mjs --repo nuclearfessel/figma-console-monitor
 *
 * Requires `gh` auth (CI: GH_TOKEN). Strips per-release Downloads sections —
 * the site already has a Downloads nav target.
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = path.join(ROOT, 'docs/changelog.html');
const START = '<!-- CHANGELOG:START -->';
const END = '<!-- CHANGELOG:END -->';
const TOC_START = '<!-- CHANGELOG:TOC:START -->';
const TOC_END = '<!-- CHANGELOG:TOC:END -->';

function parseArgs(argv) {
  const out = { repo: 'nuclearfessel/figma-console-monitor' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo') out.repo = argv[++i];
  }
  return out;
}

function ghJson(args) {
  const raw = execFileSync('gh', args, {
    encoding: 'utf8',
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(raw);
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInline(raw) {
  const tokens = [];
  let s = String(raw);
  s = s.replace(/`([^`]+)`/g, (_, c) => {
    tokens.push(`<code>${escapeHtml(c)}</code>`);
    return `\0${tokens.length - 1}\0`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, (_, b) => {
    tokens.push(`<strong>${escapeHtml(b)}</strong>`);
    return `\0${tokens.length - 1}\0`;
  });
  s = escapeHtml(s);
  return s.replace(/\0(\d+)\0/g, (_, i) => tokens[Number(i)]);
}

/** Recover notes that were accidentally flattened to one line (newlines → spaces). */
function normalizeReleaseBody(md) {
  let text = String(md ?? '').replace(/\r\n/g, '\n');
  if (!text.includes('\n') && /###\s+\S/.test(text)) {
    text = text
      .replace(/\s+(###\s+)/g, '\n$1')
      .replace(/\s+(-\s+\*\*)/g, '\n$1')
      .trim();
  }
  return text;
}

/** Minimal markdown → HTML for our release-note shape (###, -, **, `code`). */
function notesToHtml(md) {
  let text = normalizeReleaseBody(md);
  // Drop Downloads section (site nav covers install).
  text = text.replace(/\n### Downloads\n[\s\S]*$/i, '\n').trim();
  if (!text) return '<p class="changelog-empty">No notes for this release.</p>';

  const lines = text.split('\n');
  const out = [];
  let inList = false;

  function closeList() {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  }

  for (const line of lines) {
    const h3 = line.match(/^###\s+(.+)\s*$/);
    if (h3) {
      closeList();
      out.push(`<h3>${escapeHtml(h3[1].trim())}</h3>`);
      continue;
    }
    const bullet = line.match(/^-\s+(.*)$/);
    if (bullet) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${formatInline(bullet[1])}</li>`);
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    closeList();
    out.push(`<p>${formatInline(line)}</p>`);
  }
  closeList();
  return out.join('\n');
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function versionOf(rel) {
  return String(rel.tagName || '').replace(/^v/, '');
}

/** Anchor id — must start with a letter so #fragment scroll works (0.5.0 does not). */
function anchorId(version) {
  return `v${String(version).replace(/^v/, '')}`;
}

function buildToc(releases) {
  return releases
    .map((rel) => {
      const version = versionOf(rel);
      const id = anchorId(version);
      return `            <li><a href="#${escapeHtml(id)}">${escapeHtml(version)}</a></li>`;
    })
    .join('\n');
}

function buildEntries(releases, repo) {
  const blocks = [];
  for (const rel of releases) {
    const tag = rel.tagName;
    const version = versionOf(rel);
    const id = anchorId(version);
    const title = (rel.name || tag).trim();
    const date = formatDate(rel.publishedAt);
    const url = `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`;
    const body = notesToHtml(rel.body || '');
    // Same shape as Guide sections: h2#id + body (Guide CSS owns the rules).
    blocks.push(
      [
        `<section class="changelog-release" aria-labelledby="${escapeHtml(id)}">`,
        `  <h2 id="${escapeHtml(id)}">`,
        `    <a href="${escapeHtml(url)}">${escapeHtml(title)}</a>`,
        `  </h2>`,
        date
          ? `  <p class="changelog-date"><time datetime="${escapeHtml(date)}">${escapeHtml(date)}</time></p>`
          : '',
        `  <div class="changelog-body">`,
        body
          .split('\n')
          .map((l) => `    ${l}`)
          .join('\n'),
        `  </div>`,
        `</section>`,
      ]
        .filter(Boolean)
        .join('\n')
    );
  }
  return blocks.join('\n\n');
}

function replaceBlock(html, start, end, inner) {
  if (!html.includes(start) || !html.includes(end)) {
    throw new Error(`changelog.html missing ${start} / ${end} markers`);
  }
  return html.replace(
    new RegExp(`${start}[\\s\\S]*?${end}`),
    `${start}\n${inner}\n${end}`
  );
}

function main() {
  const { repo } = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(PAGE)) {
    console.error(`Missing ${PAGE}`);
    process.exit(1);
  }

  const list = ghJson([
    'release',
    'list',
    '-R',
    repo,
    '--limit',
    '100',
    '--json',
    'tagName,name,publishedAt',
  ]);
  const releases = [];
  for (const row of list) {
    releases.push(
      ghJson([
        'release',
        'view',
        row.tagName,
        '-R',
        repo,
        '--json',
        'tagName,name,publishedAt,body',
      ])
    );
  }

  let html = fs.readFileSync(PAGE, 'utf8');
  html = replaceBlock(html, TOC_START, TOC_END, buildToc(releases));
  html = replaceBlock(html, START, END, buildEntries(releases, repo));
  fs.writeFileSync(PAGE, html, 'utf8');
  console.log(
    `Wrote ${releases.length} release(s) + TOC into docs/changelog.html`
  );
}

main();
