---
title: Enable GitHub Pages
nav_order: 8
description: One-time repo Settings so this docs site deploys from Actions.
---

# Enable GitHub Pages

This documentation site is built from the `docs/` folder with **Just the Docs** and deployed by [`.github/workflows/pages.yml`](https://github.com/nuclearfessel/figma-console-monitor/blob/main/.github/workflows/pages.yml).

## One-time Settings

1. Open the repo on GitHub → **Settings** → **Pages**.
2. Under **Build and deployment** → **Source**, choose **GitHub Actions** (not “Deploy from a branch”).
3. Ensure the workflow **Docs site** is allowed to run (Actions enabled for the repo).
4. After the next successful run on `main` (or a manual **workflow_dispatch**), open the deployment URL shown on the workflow summary.

Expected project URL shape:

```text
https://nuclearfessel.github.io/figma-console-monitor/
```

{: .warning }
This repository is **private**. Private Pages visibility requires a GitHub plan that includes private GitHub Pages. Collaborators with repo access can use the site when Pages is enabled; it is not a public marketing site unless you change visibility.

## Trigger a deploy

- Push changes under `docs/**` or `.github/workflows/pages.yml` to `main`, or  
- Actions → **Docs site** → **Run workflow**.

## Optional: repo homepage

In **Settings** → **General** → **Website**, set:

```text
https://nuclearfessel.github.io/figma-console-monitor/
```

so the homepage link appears on the GitHub repo header.

## Local preview (optional)

```bash
cd docs
bundle install
bundle exec jekyll serve
```

Then open the local URL Jekyll prints (often `http://127.0.0.1:4000/figma-console-monitor/`).
