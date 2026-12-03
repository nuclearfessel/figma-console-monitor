/**
 * Headless Electron runner for docs pages QA (Guide TOC prune + theme/header).
 * Invoked by scripts/qa-docs-site.mjs — do not run alone unless debugging.
 */
const { app, BrowserWindow } = require("electron");
const path = require("path");

const DOCS = path.join(__dirname, "..", "docs");

const TOC_TEST = `(() => {
  function openLabels() {
    return [...document.querySelectorAll(".guide-toc details.guide-toc-acc[open]")]
      .map((d) => (d.querySelector("summary a") || {}).textContent.trim());
  }
  function ghostOpen() {
    return [...document.querySelectorAll(".guide-toc details.guide-toc-acc[open]")].some((d) => {
      let p = d.parentElement;
      while (p) {
        if (p.matches && p.matches("details.guide-toc-acc") && !p.open) return true;
        p = p.parentElement;
      }
      return false;
    });
  }
  function clickHref(hash) {
    const a = document.querySelector('.guide-toc a[href="' + hash + '"]');
    if (!a) throw new Error("missing " + hash);
    a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  }
  function eq(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  const results = [];
  function check(name, pass, detail) {
    results.push({ name, pass: !!pass, detail: detail || null });
  }

  return (async () => {
    if (!document.querySelector(".guide-page .guide-toc")) {
      return { ok: false, results: [{ name: "toc present", pass: false, detail: "no .guide-toc" }] };
    }

    clickHref("#agents-skills-ops-link");
    await sleep(40);
    check(
      "How they link opens 3 levels",
      eq(openLabels(), ["With an agent", "Optional agent skills", "design-system-ops"]),
      openLabels()
    );

    clickHref("#agents-roles");
    await sleep(40);
    check(
      "Who does what closes Optional + design-system-ops",
      eq(openLabels(), ["With an agent"]),
      openLabels()
    );

    clickHref("#agents-skills-ops-link");
    await sleep(40);
    clickHref("#agents-skills");
    await sleep(40);
    check(
      "up one level to Optional closes design-system-ops",
      eq(openLabels(), ["With an agent", "Optional agent skills"]),
      openLabels()
    );

    clickHref("#agents-skills-ops-use");
    await sleep(40);
    clickHref("#agents-skills-brad");
    await sleep(40);
    check(
      "Brad Frost closes design-system-ops",
      eq(openLabels(), ["With an agent", "Optional agent skills"]),
      openLabels()
    );

    clickHref("#agents-skills-ops-link");
    await sleep(40);
    clickHref("#install");
    await sleep(40);
    check("Install closes agents tree", eq(openLabels(), ["Install"]), openLabels());

    clickHref("#agents-skills-ops-link");
    await sleep(40);
    clickHref("#overview");
    await sleep(40);
    check("Overview closes all accordions", eq(openLabels(), []), openLabels());

    clickHref("#install");
    await sleep(30);
    clickHref("#setup");
    await sleep(30);
    check("Setup vs Install peer exclusivity", eq(openLabels(), ["First-run setup"]), openLabels());

    clickHref("#agents-skills-ops-link");
    await sleep(40);
    const optional = document.querySelector('.guide-toc a[href="#agents-skills"]').closest("details");
    optional.open = false;
    await sleep(40);
    const opsOpen = document.querySelector('.guide-toc a[href="#agents-skills-ops"]').closest("details").open;
    check(
      "closing Optional via open=false closes ops",
      !optional.open && !opsOpen,
      { optOpen: optional.open, opsOpen, open: openLabels() }
    );

    clickHref("#agents-roles");
    await sleep(40);
    check("no ghost nested under closed parent", !ghostOpen(), {
      ghost: ghostOpen(),
      open: openLabels(),
    });

    await sleep(80);
    check(
      "instant class cleared after sync",
      !document.querySelector(".guide-toc.guide-toc--instant")
    );

    const failed = results.filter((r) => !r.pass);
    return { ok: failed.length === 0, passed: results.length - failed.length, total: results.length, failed, results };
  })();
})()`;

const PAGE_THEME_TEST = `(() => {
  const results = [];
  function check(name, pass, detail) {
    results.push({ name, pass: !!pass, detail: detail || null });
  }
  function hexToRgb(hex) {
    const h = String(hex).replace("#", "").trim();
    if (h.length === 3) {
      return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    }
    if (h.length === 6) {
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    return null;
  }
  function lum([r, g, b]) {
    const a = [r, g, b].map((v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  function contrast(c1, c2) {
    return (Math.max(lum(c1), lum(c2)) + 0.05) / (Math.min(lum(c1), lum(c2)) + 0.05);
  }
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function setTheme(theme) {
    try { localStorage.setItem("fcm-docs-theme", theme); } catch (e) {}
    document.documentElement.setAttribute("data-theme", theme);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  const page = document.title.slice(0, 40);
  check(page + " header-end", !!document.querySelector(".site-header-end"));
  check(page + " one theme toggle", document.querySelectorAll("[data-theme-toggle]").length === 1);

  const tokenColors = {};
  for (const theme of ["light", "dark"]) {
    setTheme(theme);
    const bg = hexToRgb(cssVar("--btn-primary-bg"));
    const fg = hexToRgb(cssVar("--btn-primary-fg"));
    if (bg && fg) {
      const ratio = contrast(bg, fg);
      check(page + " " + theme + " primary token contrast", ratio >= 4.5, {
        ratio: +ratio.toFixed(2),
        bg: cssVar("--btn-primary-bg"),
        fg: cssVar("--btn-primary-fg"),
      });
    }
    tokenColors[theme] = cssVar("--btn-primary-bg");
    if (theme === "light") {
      check(page + " light primary navy token", /^#0369a1$/i.test(cssVar("--btn-primary-bg")), cssVar("--btn-primary-bg"));
    } else {
      check(page + " dark primary cyan token", /^#5ec8f0$/i.test(cssVar("--btn-primary-bg")), cssVar("--btn-primary-bg"));
    }
    check(
      page + " " + theme + " secondary hover differs",
      cssVar("--btn-secondary-bg") !== cssVar("--btn-secondary-hover-bg"),
      { d: cssVar("--btn-secondary-bg"), h: cssVar("--btn-secondary-hover-bg") }
    );
    check(
      page + " " + theme + " primary hover differs",
      cssVar("--btn-primary-bg") !== cssVar("--btn-primary-hover-bg")
    );
  }
  check(page + " light≠dark primary tokens", tokenColors.light !== tokenColors.dark, tokenColors);

  if (/index\\.html$/i.test(location.pathname) || document.title === "Figma Console Monitor") {
    check("home MIT LICENSE href", !!document.querySelector("a[href*='LICENSE']"));
  }
  const failed = results.filter((r) => !r.pass);
  return { ok: failed.length === 0, passed: results.length - failed.length, total: results.length, failed, results };
})()`;

async function runIn(win, file, script) {
  await win.loadFile(file);
  await new Promise((r) => setTimeout(r, 200));
  return win.webContents.executeJavaScript(script, true);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  try {
    const toc = await runIn(win, path.join(DOCS, "guide.html"), TOC_TEST);
    const home = await runIn(win, path.join(DOCS, "index.html"), PAGE_THEME_TEST);
    const guideTheme = await runIn(win, path.join(DOCS, "guide.html"), PAGE_THEME_TEST);
    const changelog = await runIn(win, path.join(DOCS, "changelog.html"), PAGE_THEME_TEST);

    const bundles = [
      { name: "guide-toc", ...toc },
      { name: "home-theme", ...home },
      { name: "guide-theme", ...guideTheme },
      { name: "changelog-theme", ...changelog },
    ];
    const ok = bundles.every((b) => b.ok);
    process.stdout.write(JSON.stringify({ ok, bundles }, null, 2) + "\n");
    await app.exit(ok ? 0 : 1);
  } catch (err) {
    process.stderr.write(String(err && err.stack ? err.stack : err) + "\n");
    await app.exit(1);
  }
});

app.on("window-all-closed", (e) => e.preventDefault());
