---
name: A2UI companion app
overview: "CLOSED / ARCHIVED (2026-11-30). Same-repo portable companion that followed the monitor’s selected system. Phases A–B and post-phase product work shipped on a feature branch, then were archived off main as not feasible to continue right now. Code recoverable via git tag archive/a2ui-companion-2026-11-30."
todos:
  - id: scaffold-companion
    content: Scaffold companion/ Electron + A2UI renderer and npm scripts
    status: completed
  - id: contract-catalog
    content: Compile DS contracts into an A2UI catalog (components + props + functions + theme); validate recipes against it
    status: completed
  - id: playground-ui
    content: Phase A catalog/renderer scaffolding (not the end-user product UX)
    status: completed
  - id: monitor-sync
    content: Follow selected system via active-check-profile watch (+ optional LAN status)
    status: completed
  - id: pack-ci
    content: Ship companion as separate portable single-launch artifacts (Win exe, Linux AppImage, Mac zip) on GitHub Releases
    status: completed
  - id: phase-b-describe-build
    content: "Phase B: NL describe → catalog-validated A2UI recipe → live preview + copyable code (designer/PM UX)"
    status: completed
  - id: phase-b-agent-validate
    content: "Phase B: agent/LLM recipe writer with catalog prompt + validate/retry; never invent components"
    status: completed
  - id: phase-b-code-export
    content: "Phase B: emit copyable code from the validated recipe (DS components only)"
    status: completed
  - id: post-hosts-flows
    content: "Post–B: pluggable preview hosts + Patterns/Recipes flow runner (stack-agnostic)"
    status: completed
  - id: post-editable-code
    content: "Post–B: editable Code panel → parse → catalog validate → preview refresh"
    status: completed
  - id: post-nl-refine
    content: "Post–B: NL planner + chained refine (replace/patch in place, no stack)"
    status: completed
  - id: archived-off-main
    content: "Archive companion off main; keep monitor work; tag snapshot; remove archive branch"
    status: completed
isProject: false
---

# Contract-driven A2UI companion (same repo) — ARCHIVED

**Status:** Closed for now (2026-11-30). Feasibility paused; companion removed from `main`.  
**Recover code:** `git fetch origin tag archive/a2ui-companion-2026-11-30` then `git checkout archive/a2ui-companion-2026-11-30` (or branch from that tag).  
**Snapshot commit:** `32002480d724b624c6246858dba6a5a32e873ecd`  
**Durable copy of this plan:** [docs/archive/a2ui-companion-plan.md](d:\ClaudeLocalExperiments\figma-console-monitor\docs\archive\a2ui-companion-plan.md)

## Product shape

A **companion product** in the same GitHub repo ([figma-console-monitor](d:\ClaudeLocalExperiments\figma-console-monitor)), but a **separate app binary** — not a second window of the monitor process. Users download and run their own portable executable, parallel to the monitor’s portable. Same DS-agnostic stance: Simple DS is the fixture; any Check! profile with contracts under `dsRoot` can drive it.

**Audience:** designers and project managers first — plain language, describe an experience, see a preview, copy code. Not a prop/contract debug tool as the primary UX.

**Phase A (done — scaffolding):** Catalog compile from contracts, recipe validation, monitor selected-system sync, portable pack/CI, basic Electron shell. Proved “cannot invent.” The component playground was scaffolding only.

**Phase B (done — product loop):** Read the selected system’s catalog → user describes a UI/experience in natural language → agent/heuristic writes an A2UI recipe using **only** that catalog → companion renders the UI and shows **copyable code**.

```mermaid
flowchart LR
  Monitor[Console Monitor]
  Active[active-check-profile]
  Catalog[A2UI catalog from contracts]
  User[Designer or PM prompt]
  Agent[Recipe writer]
  Validate[Catalog validate]
  Preview[Live preview]
  Code[Copyable code]

  Monitor -->|selected system| Active
  Active --> Catalog
  User -->|describe experience| Agent
  Catalog -->|prompt bound| Agent
  Agent -->|A2UI messages| Validate
  Validate -->|ok| Preview
  Validate -->|ok| Code
  Validate -->|retry| Agent
```

## What A2UI means for this project

Framing from [AI & Design Systems Resources](https://resources.aianddesign.systems/), Christine Vallaure’s [A2UI under the hood](https://christinevallaure.substack.com/p/a2ui-under-the-hood-designing-for), TJ Pitre’s A2UI explainers, and the official [catalogs](https://a2ui.org/concepts/catalogs/) / [v1.0](https://a2ui.org/specification/v1.0-a2ui/) docs:

- **A2UI is a protocol, not a product you install.** The companion *speaks* A2UI: it is the **renderer** (and Phase B hosts the agent side too). Recipes name components; they never ship raw HTML/CSS or invented widgets.
- **Catalog ≠ design system.** The DS is the human system; the **catalog** is the machine-readable slice. DS `*.contract.json` files compile into that catalog.
- **“Cannot invent” is enforced.** Validate recipes against the catalog; reject/retry illegal types and props.
- **TJ’s short version is Phase B:** AI describes intent for an interface; the app safely renders **real** design-system components — plus we export code from that same validated recipe.
- **Division of labor:** Monitor keeps the selected system honest; companion builds experiences from that system’s catalog.

## Architecture decisions (locked)

- **Same repo, separate product binary** under `companion/` — own Electron entry, portable Win/Linux/Mac artifacts, distinct Release filenames.
- **Selected system:** [shared/active-check-profile.json](shared/active-check-profile.json) + [lib/check/load-profile.js](lib/check/load-profile.js); watch for Auto/locked switches from the monitor.
- **Catalog bridge:** compile contracts → A2UI catalog; Phase A validation stays the gate for Phase B agent output.
- **Phase B generation is catalog-bound**, not freeform HTML/CSS. Optional LLM + JSON schema loop that emits v1.0 messages and reuses `validateRecipe`; heuristic fallback when no API key.
- **UX:** primary screen = prompt + preview + “Copy code.” Advanced/debug (raw messages, catalog dump) stays collapsed. No prop-matrix playground as the home screen.

## Phase A — status

Completed as scaffolding: `companion/` Electron app, contract→catalog compile, validate/compose helpers, monitor sync, pack scripts + Release workflow hooks, designer-oriented chrome pass.

## Phase B — describe, build, copy (the product)

### Experience

1. App shows which design system is active (from the monitor).
2. User types or pastes a description of an experience or UI.
3. Companion generates a catalog-valid A2UI recipe, renders a live preview.
4. Companion shows **copyable code** derived from that recipe.
5. User can refine with a follow-up prompt; regenerations stay catalog-bound.
6. Clear failures when the catalog can’t support the ask — never invent a fake component.

### Build steps (completed)

1. **Product shell** — system status, prompt, Generate, preview, code panel with Copy; Advanced for raw A2UI JSON; settings drawer (theme segmented Light/Dark/System).
2. **Agent / recipe writer** — catalog digest in prompt; OpenAI-compatible / Anthropic; validate/retry; settings API key local-only.
3. **Validate gate** — `validate-recipe.js`; no paint/export until `ok`.
4. **Preview** — hosted preview via pluggable hosts (see post–B).
5. **Code export** — deterministic JSX/Vue/web-component/HTML from validated recipe.
6. **Designer/PM copy** — no A2UI jargon in primary UI.

## Post–Phase B — steps taken (completed, then archived)

Work after the original Phase B plan, in roughly chronological order:

### Stack-agnostic preview + Patterns/Recipes

- Pluggable preview hosts: `css-markup` | `storybook` | `custom` from Check! profile (`preview` block on Simple DS pack).
- Deterministic **Patterns & Recipes** flow runner from profile areas → catalog blueprints (or Storybook host).
- SDS CSS markup rendering for fixture components; foundation/component CSS collection.
- Field validation chrome on recipes/patterns/components (`showError` / `error`, live clear when valid).
- Preview vertical rhythm via system spacing (`sds-form` / stack gaps); focus-within helper/error gap bump (~4px).

### Editable code → preview

- `parse-exported-code.js` for jsx/vue/html/web-component → catalog nodes.
- `composeMessagesFromNodes` + `companion:applyCode` IPC.
- Editable Code textarea, debounce apply, fail closed on unknown components.
- QA: `scripts/qa-companion-code-edit.mjs` and related companion QA chain.

### Natural language + refine quality

- Intent planner (`planStepsFromPrompt` / explicit control phrases) so prompts like “login with text field, primary and secondary button” map to real catalog steps (secondary → `neutral` when that’s the enum).
- Blueprints reused from flow-runner for login/contact/newsletter/etc.
- Refine **in place**: same surface id; label/variant/validation patches; remove control; add field; “replace with…” rebuilds children — **never stack a second form**.
- LLM refine rebased onto prior surface (`rebaseRefineOntoPrior`).
- Chained refine fix: weak “rebuild from refine sentence” fallback removed so a second vague refine no longer wiped the preview.
- QA: `qa-companion-nl-plan.mjs`, `qa-companion-refine-inplace.mjs`, markup/validation/rhythm/coverage scripts.

### Monitor-side polish kept on main (not archived)

- Theme segmented hover wash (not bold text) in monitor `index.html`.
- Tech-stack-agnostic note in `ds-agnostic-monitor` rule (companion host bullet removed when archiving).
- Status pack sync after Check! QA.

### Closure / archive (2026-11-30)

1. Decision: A2UI companion not feasible to continue right now; keep other monitor work.
2. Full snapshot committed on branch `archive/a2ui-companion` (`3200248` — companion/, pack/QA scripts, profile preview block, release companion wiring, README companion blurb, etc.).
3. Branch pushed to `origin/archive/a2ui-companion`.
4. `updates-fixes` / `main` stripped of companion; retained segmented hover + status packs + ds-agnostic tech-stack note.
5. QA on remaining work: `npm run check` (79/79), `qa-live-audit`, CSS checks, monitor smoke.
6. **Go!** for remaining work: commit `7dbe918` (then rebased), Release success → `v0.1.3`, local Windows updated; Android APK downloaded (no device); `updates-fixes` deleted; **`archive/a2ui-companion` intentionally kept** at that time.
7. Plan updated with all post-phase + closure steps; durable copy written under `docs/archive/`.
8. Annotated tag `archive/a2ui-companion-2026-11-30` pushed so the snapshot remains recoverable without the branch.
9. Local + remote `archive/a2ui-companion` **branch deleted** after plan save + tag.

## Out of scope (still)

- Separate GitHub repo (code lived here; shipped binary was still separate)
- Merging into one executable / one window with the monitor
- NSIS/MSI/Squirrel/deb/rpm as the primary desktop ship form
- Freeform generative HTML/CSS outside the catalog
- Relying on A2UI Basic Catalog alone as the product UI
- Phone companions (desktop first)
- Claiming a seamless Figma→catalog pipeline without hand-authored contracts
- Cloud multi-user hosting

## Why paused

Natural-language → catalog composition and multi-step refine were improving but still brittle vs. a trustworthy designer/PM product loop; pausing rather than shipping half-feasible companion binaries on Releases.

## How to resume later

```bash
git fetch origin tag archive/a2ui-companion-2026-11-30
git checkout -b updates-fixes origin/main
git checkout archive/a2ui-companion-2026-11-30 -- companion scripts/pack-companion.ps1 scripts/qa-companion-*.mjs …
# re-apply package.json / release.yml / Check! preview block carefully against latest main
```

## Sources (plan research)

- [resources.aianddesign.systems](https://resources.aianddesign.systems/) — A2UI + DS Contracts hub entries
- [A2UI under the hood — Christine Vallaure](https://christinevallaure.substack.com/p/a2ui-under-the-hood-designing-for)
- [Catalogs | A2UI](https://a2ui.org/concepts/catalogs/), [v1.0 specification](https://a2ui.org/specification/v1.0-a2ui/)
- TJ Pitre A2UI explainers (protocol = intent → real DS components, not generated markup)

## Key hooks that existed in the snapshot

- Profile + packs: `shared/profiles/simple-ds.check.json`, `shared/active-check-profile.json`, `lib/check/load-profile.js`
- Companion stack: `companion/lib/*` (catalog, validate, generate-recipe, hosts, export/parse, flow-runner, field-validation, preview-document)
- Ship: `companion/electron-builder.json`, `scripts/pack-companion.ps1`, Release workflow companion jobs (present only on the tagged snapshot, not on current `main`)
