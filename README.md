# Figma Console Monitor

A realtime companion for **any design system** you’re working in Figma — not tied to one library or repo.

It sits next to your design file and shows whether the system is healthy — **what file you’re in**, **what’s selected**, **recent edits**, **messages from Figma**, and the latest **Check! / System Status** pack (Agree, Drift, Not checked), plus live drifts across design ↔ code ↔ Storybook ↔ docs ↔ library dependencies. Same picture on your **desk** and on your **phone**.

**Simple DS** is only a local **test fixture** (sample status pack / sync script) used to develop and QA the monitor — not the product model.

This is **private team tooling** — not an App Store product. Desktop builds are **portable single-launch apps** (download and run — no installer). Phone apps are sideloaded / TestFlight.

**A2UI Companion** (**Design System Playground**) is a **separate** portable desktop app in this repo (`companion/`). Describe an experience → catalog-bound preview + copyable code, or run **Patterns & Recipes** from the Check! pack. Preview hosts are **stack-agnostic** (`css-markup`, `storybook`, or a custom module on the pack) — not tied to React. Optional API key in Settings for richer builds. Start with `npm run companion:start`. Release assets are named `A2UICompanion-Portable-*.exe` / `.AppImage` / `-mac.zip`.

---

## What you get

### On your computer
A lightweight desktop window that watches your local Figma setup. Think of it as a status board:

- Connection health (is Figma sharing? is the helper alive?)
- System Status from the loaded status pack — impact summary, pass/drift chips, area counts, live drifts
- The file and page you’re in
- What’s selected on the canvas
- Recent edits and messages from Figma
- Light / Dark / System theme
- A QR code so your phone can join over Wi‑Fi

### On your phone (Android + iOS)
The same story in a pocket-sized app: Status, Activity, Messages, and Settings. Pair once with the QR from the desktop; after that it stays in sync on your network.

**Android** sideloads from the GitHub Release. **iOS** installs from **TestFlight** (see [`ios/README.md`](ios/README.md)). **Mac** and **Linux** desktop builds are wired up for when you’re ready — Windows is what we use day to day right now.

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
```

Everything stays on your machine and your network. Nothing is published to a public store for end users.

Built apps for every platform live in one place. Desktop folders hold **portable** launchers, not installers:

```
release/
  windows/   ← portable .exe
  mac/       ← portable zipped .app
  linux/     ← portable AppImage
  android/   ← phone APK
  ios/       ← source only; install via TestFlight
```

Pushing app changes to `main` builds **all platforms on GitHub Actions** and publishes a **new versioned GitHub Release** (shared desktop + Android + iOS version: `0.0.1`…`0.0.9`→`0.1.0`…→`1.0.0`… — see [`release/README.md`](release/README.md)). Windows / Linux / Android land on the **Releases** tab as portable / sideload files; **macOS** and **iOS** go through **App Store Connect / TestFlight** when signing secrets are ready. **Go!** then pulls only the new Windows + Android builds onto this machine — it does not pack locally.

---

## Getting set up (short version)

**Desktop**
1. Have Figma open with **Desktop Bridge** running.
2. Launch the monitor (`npm start`, or the portable app under `release/windows/`).
3. Confirm the status pills look connected.

**Phone**
1. In the desktop app, open **Settings** and turn on phone sharing (QR + access code).
2. Allow the one-time firewall prompt if Windows asks.
3. Install the Android build from `release/android/`, scan the QR, same Wi‑Fi as the PC.

**After tooling updates**
Run `npm run update-mcp` on the PC — refreshes local Figma Console MCP to **2.5.1** and re-applies `/monitor` (override with `-Version latest` if needed). See `shared/monitor-api-version.json`. Platform apps build on GitHub; after a Release, `npm run update-local` pulls Windows + Android onto this machine.

**Status pack + Check!**
The monitor runs a **generalized Check!** against whichever design system it’s hooked into via a profile (`shared/active-check-profile.json`, or `CHECK_PROFILE` / `DS_ROOT`):

```bash
npm run check                 # lanes + rewrite shared/system-status.json
npm run sync-system-status    # pack sync only (fixture helper)
```

Simple DS ships as the fixture profile (`shared/profiles/simple-ds.check.json`). Packs land in `shared/packs/{id}/` and mirror to `shared/system-status.json` for the active system. With **Auto from Figma** (Settings), focusing a Bridge library file switches the active Check! pack by `fileKey`. Lock a system in Settings to stop auto-switching. SDS’s own `npm run check` still pushes here via `report-monitor` after its gate.

More detail for builders lives in [`release/README.md`](release/README.md) and [`android/README.md`](android/README.md).

---

## Design language

The UI uses a Storybook-style light/dark chrome so the monitor feels like part of a design-system workflow, not a random utility window.

---

## Privacy

This repo is private. Builds are for people on the team. Phone pairing uses a local access code on your Wi‑Fi; it is not a cloud service.
