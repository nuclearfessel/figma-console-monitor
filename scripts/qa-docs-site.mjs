#!/usr/bin/env node
/**
 * Exhaustive docs-site QA (static + live Guide TOC prune).
 *
 *   node scripts/qa-docs-site.mjs
 *   npm run qa:docs
 *
 * Exit 0 only when every check passes. Used by Pages CI so nested-TOC prune
 * cannot silently regress the way it did when the fix never left the branch.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = path.join(ROOT, "docs");
const require = createRequire(import.meta.url);

const findings = [];
function add(sev, page, msg) {
  findings.push({ sev, page, msg });
}

function extractVars(block) {
  const set = new Set();
  for (const m of block.matchAll(/--([a-z0-9-]+)\s*:/g)) set.add(m[1]);
  return set;
}

console.log("\n=== Docs site QA — static ===\n");

const pages = ["index.html", "guide.html", "changelog.html"];
for (const page of pages) {
  const file = path.join(DOCS, page);
  const html = fs.readFileSync(file, "utf8");

  for (const need of ["site.css", "theme.js", "back-to-top.js", "assets/app-mark.svg"]) {
    if (!html.includes(need)) add("error", page, `missing ref: ${need}`);
  }
  if (page === "guide.html") {
    for (const need of ["guide-toc.js", "toc-active.js", "toc-panel.js"]) {
      if (!html.includes(need)) add("error", page, `missing script: ${need}`);
    }
  }
  if (page === "changelog.html") {
    for (const need of ["toc-active.js", "toc-panel.js"]) {
      if (!html.includes(need)) add("error", page, `missing script: ${need}`);
    }
  }

  if (html.includes("site-header-start")) {
    add("error", page, "stale site-header-start still present");
  }
  if (!html.includes("site-header-end")) {
    add("error", page, "missing site-header-end grouping");
  }

  const hdr = html.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0] || "";
  if (!/site-brand[\s\S]*site-header-end[\s\S]*site-nav[\s\S]*theme-toggle/.test(hdr)) {
    add("error", page, "header order wrong (expect brand → header-end(nav+theme))");
  }
  const toggleButtons = (hdr.match(/<button[^>]*data-theme-toggle/g) || []).length;
  if (toggleButtons !== 1) {
    add("error", page, `theme toggle buttons = ${toggleButtons} (want 1)`);
  }

  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]);
  const idSet = new Set(ids);
  const seen = Object.create(null);
  for (const id of ids) seen[id] = (seen[id] || 0) + 1;
  for (const [id, n] of Object.entries(seen)) {
    if (n > 1) add("error", page, `duplicate id #${id} x${n}`);
  }

  for (const h of new Set([...html.matchAll(/href=["']#([^"']+)["']/g)].map((m) => m[1]))) {
    if (!idSet.has(h)) add("error", page, `broken in-page anchor #${h}`);
  }

  for (const m of html.matchAll(
    /(?:src|href)=["']((?:\.\/)?[A-Za-z0-9._/-]+\.(?:js|css|svg|png|jpg|webp))["']/g
  )) {
    const p = m[1].replace(/^\.\//, "");
    if (!fs.existsSync(path.join(DOCS, p))) add("error", page, `missing file ${p}`);
  }
}

if (!fs.existsSync(path.join(ROOT, "LICENSE"))) {
  add("error", "LICENSE", "root LICENSE file missing");
}
const indexHtml = fs.readFileSync(path.join(DOCS, "index.html"), "utf8");
if (!/blob\/main\/LICENSE/.test(indexHtml)) {
  add("error", "index.html", "footer MIT must link to GitHub LICENSE");
}

const css = fs.readFileSync(path.join(DOCS, "site.css"), "utf8");
if (css.includes("site-header-start")) {
  add("error", "site.css", "stale .site-header-start rules remain");
}
if (!css.includes("site-header-end")) {
  add("error", "site.css", "missing .site-header-end rules");
}
if (!css.includes("guide-toc--instant")) {
  add("error", "site.css", "missing .guide-toc--instant (bulk accordion motion)");
}

const lightMatch = css.match(/:root,\s*\nhtml\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/);
const darkMatch = css.match(/html\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/);
if (!lightMatch || !darkMatch) {
  add("error", "site.css", "could not parse light/dark theme blocks");
} else {
  const light = extractVars(lightMatch[1]);
  const dark = extractVars(darkMatch[1]);
  const required = [
    "bg",
    "panel",
    "chrome",
    "line",
    "text",
    "muted",
    "link",
    "sky",
    "on-sky",
    "btn-primary-bg",
    "btn-primary-fg",
    "btn-primary-hover-bg",
    "btn-secondary-bg",
    "btn-secondary-fg",
    "btn-secondary-hover-bg",
    "btn-action-bg",
    "btn-action-hover-bg",
    "toc-hover-fill",
    "toc-nested-bg",
    "toc-nested2-bg",
    "toc-active-fill",
    "shot-screen-bg",
  ];
  for (const v of required) {
    if (!light.has(v)) add("error", "site.css", `light missing --${v}`);
    if (!dark.has(v)) add("error", "site.css", `dark missing --${v}`);
  }
}

const tocJs = fs.readFileSync(path.join(DOCS, "guide-toc.js"), "utf8");
const tocMust = [
  ["syncToLink", /function\s+syncToLink\s*\(/],
  ["ancestorsOf", /function\s+ancestorsOf\s*\(/],
  ["prune non-ancestors", /keep\.indexOf\(details\)\s*===\s*-1/],
  ["force-close nested under kept", /keep\.indexOf\(nested\)\s*===\s*-1/],
  ["capture-phase click", /addEventListener\(\s*["']click["'][\s\S]*?,\s*true\s*\)/],
  ["closePanel helper", /function\s+closePanel\s*\(/],
  ["collapseNested helper", /function\s+collapseNested\s*\(/],
  ["MutationObserver on open", /MutationObserver/],
  ["instant motion class", /guide-toc--instant/],
];
for (const [label, re] of tocMust) {
  if (!re.test(tocJs)) {
    add("error", "guide-toc.js", `missing required prune behavior: ${label}`);
  }
}

for (const js of ["theme.js", "back-to-top.js", "guide-toc.js", "toc-active.js", "toc-panel.js"]) {
  const src = fs.readFileSync(path.join(DOCS, js), "utf8");
  try {
    // eslint-disable-next-line no-new-func
    new Function(src);
  } catch (err) {
    add("error", js, `syntax: ${err.message}`);
  }
}

const staticErrors = findings.filter((f) => f.sev === "error");
for (const f of findings) {
  console.log(`${f.sev.toUpperCase().padEnd(5)} ${f.page}: ${f.msg}`);
}
console.log(
  staticErrors.length
    ? `\nStatic FAILED (${staticErrors.length} errors)\n`
    : `\nStatic OK (${findings.length} notes)\n`
);

if (staticErrors.length) {
  process.exitCode = 1;
  console.error("Skipping live TOC tests until static is clean.");
  process.exit(1);
}

console.log("=== Docs site QA — live Guide TOC (Electron) ===\n");

const electronPath = require("electron");
const runner = path.join(ROOT, "scripts", "qa-docs-toc-electron.cjs");
const run = spawnSync(electronPath, [runner], {
  cwd: ROOT,
  encoding: "utf8",
  env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
  timeout: 120_000,
});

const out = `${run.stdout || ""}${run.stderr || ""}`.trim();
if (out) console.log(out);

if (run.status !== 0) {
  console.error("\nLive TOC FAILED");
  process.exitCode = 1;
  process.exit(run.status || 1);
}

console.log("\n✓ Docs site QA passed (static + live TOC prune)\n");
process.exit(0);
