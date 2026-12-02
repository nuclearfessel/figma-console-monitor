# Enable GitHub Pages

The site is static HTML under `docs/` (`index.html`, `guide.html`, `site.css`) deployed by [`.github/workflows/pages.yml`](https://github.com/nuclearfessel/figma-console-monitor/blob/main/.github/workflows/pages.yml).

## One-time Settings

1. Repo → **Settings** → **Pages**.
2. **Build and deployment** → **Source** → **GitHub Actions**.
3. After a successful **Docs site** run, open:

```text
https://nuclearfessel.github.io/figma-console-monitor/
```

## Trigger a deploy

Push `docs/**` or `.github/workflows/pages.yml` to `main`, or run **Docs site** from Actions.

## Local preview

Serve the folder (any static server), for example:

```bash
npx --yes serve docs
```
