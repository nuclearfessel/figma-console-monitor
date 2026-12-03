# Figma Console Monitor

<p align="center">
  <img src="assets/app-mark.svg" alt="Figma Console Monitor mark" width="128" height="128" />
</p>

A realtime companion for **any design system** you’re working in Figma — not tied to one library or repo.

It sits next to your design file and shows whether the system is healthy — **what file you’re in**, **what’s selected**, **recent edits**, **messages from Figma**, and the latest **Check! / System Status** pack (Agree, Drift, Not checked), plus live drifts across design ↔ code ↔ Storybook ↔ docs ↔ library dependencies. Same picture on your **desktop** and on your **phone**.

It **depends on [Figma Console MCP](https://github.com/southleft/figma-console-mcp)** (MIT, [Southleft](https://southleft.com) & contributors) for Desktop Bridge and agent tools. Pair an agent via their [Setup Guide](https://docs.figma-console-mcp.southleft.com/setup); the Monitor stays the continuous Status / Health / drifts board. Docs: [docs.figma-console-mcp.southleft.com](https://docs.figma-console-mcp.southleft.com/) · Monitor walkthrough: [`docs/guide.html`](docs/guide.html).

**Simple DS** is only a local **test fixture** (sample status pack / sync script) used to develop and QA the monitor — not the product model.

This is **team tooling** — not an App Store product. Desktop builds are **portable single-launch apps** (download and run — no installer). Phone apps are sideloaded / TestFlight.

---

## What you get

### On your computer
A lightweight desktop window that watches your local Figma setup. Think of it as a status board:

- Connection health (is Figma sharing? is the helper alive?)
- System Status from the loaded status pack — impact summary, pass/drift chips, area counts, live drifts
- System Health — six-category score from live Bridge inventories (Naming, Tokens, Components, A11y, Consistency, Coverage)
- Last inspection — optional Brad-style deep pass (`inspection` / `gapPolicy` on the status pack; see [`docs/inspection-station-matrix.md`](docs/inspection-station-matrix.md)). Separate from live Health.
- The file and page you’re in
- What’s selected on the canvas
- Recent edits and messages from Figma
- Light / Dark / System theme
- A QR code so your phone can join over Wi‑Fi
- Desktop Settings → **Window** — keep the Monitor on top of other apps (on by default; turn off to let other windows cover it)

### On your phone (Android + iOS)
The same story in a pocket-sized app: Status, Activity, Messages, and Settings. Pair once with the QR from the desktop; after that it stays in sync on your network.

**Android** sideloads from the GitHub Release. **iOS** installs from **TestFlight** (see [`ios/README.md`](ios/README.md)). **Mac** desktop builds are wired up for when you’re ready — Windows is what we use day to day right now.

---

## Who it’s for

| You… | You’ll care about… |
|---|---|
| **Designers** | Seeing Check! drift and selection without leaving the flow of designing. Glancing at status on your phone in a review. |
| **Developers** | A live feed of file, selection, edits, and console messages while Desktop Bridge is running — plus a clear place built installs go. |

You don’t need to understand the internals to use it. Designers: open the desktop app, connect Figma, optionally scan the QR. Developers: see **Getting set up** below when you’re installing or updating.

---

## How the pieces fit

```
Figma (with Desktop Bridge)
        ↓
  Local helper on your PC
        ↓
  Desktop Monitor  ←→  Phone (same Wi‑Fi)
        ↑
  Agent ↔ Figma Console MCP  (same Bridge session)
```

Everything stays on your machine and your network. Nothing is published to a public store for end users. The Monitor does not embed or launch agents — connect Console MCP in whatever agent you use (Cursor, Claude, Codex, …).

Built apps for every platform live in one place. Desktop folders hold **portable** launchers, not installers:

```
release/
  windows/   ← portable .exe
  mac/       ← portable zipped .app
  android/   ← phone APK
  ios/       ← source only; install via TestFlight
```

Pushing app changes to `main` builds **Windows, Android, macOS, and iOS on GitHub Actions** and publishes a **new versioned GitHub Release** (shared desktop + Android + iOS version: `0.0.1`…`0.0.9`→`0.1.0`…→`1.0.0`… — see [`release/README.md`](release/README.md)). Windows / Android land on the **Releases** tab as portable / sideload files; **macOS** and **iOS** go through **App Store Connect / TestFlight** when signing secrets are ready. **Go!** then pulls only the new Windows + Android builds onto this machine — it does not pack locally.

---

## Docs site

Brand site (landing + guide), same pattern as Shopped / TimeIt:

- **GitHub Pages:** https://nuclearfessel.github.io/figma-console-monitor/
- **In-repo:** [`docs/index.html`](docs/index.html) · [`docs/guide.html`](docs/guide.html)
- Pages setup notes: [`docs/enabling-github-pages.md`](docs/enabling-github-pages.md)

## Getting set up (short version)

Step-by-step install, Bridge first-run, agent wiring, stuck fixes, and a **commands cheat sheet** live in the Guide:

- [`docs/guide.html#install`](docs/guide.html#install)
- [`docs/guide.html#setup`](docs/guide.html#setup)
- [`docs/guide.html#agents`](docs/guide.html#agents)
- [`docs/guide.html#commands`](docs/guide.html#commands)

**Desktop (minimum)**
1. Figma Desktop → **Plugins → Development → Figma Desktop Bridge** on the file you care about.
2. Launch the monitor (`npm start`, or the portable app under `release/windows/`).
3. Pills: **Connected to Figma** + Helper version + PC link. Refresh (↻) if the file pane is empty.
4. In your agent, connect **Figma Console MCP** to that same Bridge session; smoke-check with `figma_get_status`.

**Phone**
1. Monitor **Settings** → keep phone sharing on (allow firewall if Windows asks).
2. Install the Android build from `release/android/` (or the Release APK), scan the QR, **same Wi‑Fi**.

**Agent + Console MCP (commands people actually need)**
```bash
npm run update-mcp                 # refresh local MCP + /monitor + figma_ds_inspection_snapshot
npm run apply-monitor-api          # patch only
npm run apply-inspection-mcp-tool  # snapshot tool only
npm run export-inspection-snapshot # → .tmp/inspection-snapshot.json
```
Then fully quit/reopen the agent. In the Monitor UI use **Copy preflight** under System Health. Gap vocabulary: [`docs/console-mcp-inspection.md`](docs/console-mcp-inspection.md).

**After a GitHub Release**
`npm run update-local` pulls Windows + Android onto this machine (CI builds platforms; this laptop does not pack).

**Status pack + Check! + System Health**
The monitor runs a **generalized Check!** against whichever design system it’s hooked into via a profile (`shared/active-check-profile.json`, or `CHECK_PROFILE` / `DS_ROOT`):

```bash
npm run check                 # lanes + System Health + rewrite shared/system-status.json
npm run sync-system-status    # pack sync only (fixture helper)
npm run sync-inspection       # merge Brad-style ds-inspection → pack inspection/gapPolicy
npm run sync-inspection -- --fixture-only   # Simple DS fixture summary only
npm run export-inspection-snapshot          # agent preflight JSON (.tmp/inspection-snapshot.json)
node scripts/qa-health.mjs    # synthetic Bridge → health scorer regression
```

- **Monitor Check!** = observe: profile lanes + live catalog drifts + **System Health** gauges from Desktop Bridge inventories (detect only).
- **Last inspection** = optional episodic deep pass (Brad `ds-inspection` / Console MCP). Cadence/due on the pack; **Copy preflight** for agents. Not blended into live Health — see [`docs/inspection-station-matrix.md`](docs/inspection-station-matrix.md) and [`docs/console-mcp-inspection.md`](docs/console-mcp-inspection.md).
- **DS-repo agent Check!** (e.g. Simple DS) = full gate that can burn/fix findings. Same vocabulary; different job.

Profile knobs under `health` (e.g. `tokensOnly`, `foundationsLibraryId`) keep scoring stack-agnostic. Missing Bridge variables mark categories **unavailable** — never fake zeros. Phones get slim health chips on `/system-status`.

Simple DS ships as the fixture profile (`shared/profiles/simple-ds.check.json`). Packs land in `shared/packs/{id}/` and mirror to `shared/system-status.json` for the active system. With **Auto from Figma** (Settings), focusing a Bridge library file switches the active Check! pack by `fileKey`. Lock a system in Settings to stop auto-switching. SDS’s own `npm run check` still pushes here via `report-monitor` after its gate.

More detail for builders lives in [`release/README.md`](release/README.md) and [`android/README.md`](android/README.md).

---

## Design language

The UI uses a Storybook-style light/dark chrome so the monitor feels like part of a design-system workflow, not a random utility window.

**Brand mark** (desktop / Android / iOS app icons + README): deep sky tile `#0369A1`, white diamond cluster + telemetry arc, healthy status `#4ADE80`. UI chrome and README use the vector `assets/app-mark.svg`; raster icons are LANCZOS-downscaled from a 4× Figma export of the `Update` frame. Source of truth: Figma logo file (`Update` → `Logo / Mark` Size variants).

---

## Privacy

Phone pairing uses a local access code on your Wi‑Fi; it is not a cloud service. Builds ship via GitHub Releases / TestFlight.
