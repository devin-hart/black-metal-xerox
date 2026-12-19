# Project Instructions — Black Metal Xerox

Standing rules: https://dirthaven.net/ai. This file adds project-specific context.

Project size: **Ongoing** → AGENTS.md + SPEC.md + git. State, roadmap and decisions live in `SPEC.md`.

## Stack
- Vite + TypeScript, vanilla DOM (no framework), Canvas 2D. **No runtime dependencies**: keep it that way.
- Vitest for the pure pipeline only. Plain CSS.
- Node 22 (nvm, Linux). Deploy target: its own Vercel project at `xerox.dirthaven.net` (same setup as BlastForge).

## Commands
```bash
npm run dev        # Vite dev server
npm test           # Vitest (pipeline logic)
npm run build      # tsc --noEmit + vite build → dist/ (the check before committing)
```

## Code Map
| Path | Purpose |
| :--- | :--- |
| `SPEC.md` | Original spec summary, status, decisions. Source of truth. |
| `index.html` | All markup (controls sidebar, stage, footer). Element ids are looked up in `main.ts`. |
| `src/logic/pipeline.ts` | Pure pipeline: luminance → seeded grain → blur → threshold → two-tone; `XeroxRenderer` (caches grain+blur), hex/filename helpers. |
| `src/logic/presets.ts` | Built-in presets, user-preset validation/parsing (localStorage key `xerox.presets.v1`), `settingsEqual`. |
| `src/main.ts` | UI wiring: load/drop, preview at ≤1600px, rAF-throttled redraw, presets, full-res export. Presets render into the Presets section. |
| `src/styles.css` | App-specific styles only (layout, sliders, presets, stage). Shared look: see *Shared styles*. |
| `vite.config.ts` | `dirthaven` plugin: injects the shared `dh.css` and `dh.js`. |

## Shared styles and templates (dh.css, dh.js)
The look and shared markup come from the dirthaven.net site: `https://www.dirthaven.net/dh.css` (styles) and `/dh.js` (custom elements such as `<dh-footer>`). **Single source: the dirthaven.net repo** (`public/dh.css`, `src/pages/dh.js.ts`, `src/data/footer.ts`). Don't copy their rules or markup here; change them there.
- `vite.config.ts` (`dirthaven` plugin) injects `dh.css` as the first stylesheet and `dh.js` as a deferred script. Build → production. Dev → `http://localhost:4321` if the dirthaven.net dev server is running, else production (the dev log says which). Override: `DH_ORIGIN=<origin> npm run dev`.
- A change to either goes live here when the *site* deploys, with no deploy of this app. If this app needs a new shared rule or element, deploy the site first.
- `src/styles.css` holds app-specific rules only, and beats `dh.css` on equal specificity (loads after it). The app-shell rules in `dh.css` use `:where(.app)` (zero specificity), so a plain class here always wins.
- `--strip-width: 2200px` on `:root` keeps the max-1500px content inside the strip's solid core (~68% of the width). Change both together.
- Footer: `<dh-footer>` renders the site's links and © line. This app's own line goes inside it as `<div class="footer-credit">…</div>`; edit the links in the site repo, not here.

## Gotchas
- **Never mutate the source pixels.** The renderer reads `original.data` and writes into a separate buffer.
- **Preview and export must match.** The grain field is always generated at preview size (`fw×fh`) and upsampled nearest-neighbour; blur sigma is multiplied by `XeroxRenderer.scale`. Never generate grain at export resolution.
- Grain seed is fixed (`NOISE_SEED`). Threshold/colour changes must only re-run `toneMap` (cache key = grain + blur).
- UI labels are plain language (Darkness, Ink bleed, Grain, Paper, Ink); code names stay `threshold`, `blurRadius`, `noiseAmount`, `highlight`, `shadow`. Saved presets use the code names: renaming a field needs a new storage key or a migration. Unknown stored fields (old `generations`) are dropped on load.
- Blur: exact Gaussian for sigma ≤ `EXACT_SIGMA_MAX` (2), 3-pass box approximation above. The exact path is O(sigma) per pixel: raising the cutoff makes scrubbing slow.
- Canvases use `{ colorSpace: 'srgb' }`; hex bytes go into ImageData unchanged so exported PNG pixels equal the hex values.
- The Claude browser pane throttles rAF to ~1 fps when hidden: time renders inside the callback, not between frames.
- **Font sizes:** use `dh.css` role tokens (`var(--fs-body)`, `--fs-control`, `--fs-meta`, …), never raw px/rem. See the site's AGENTS.md.

- **SEO / link previews:** `index.html` has the canonical URL, Open Graph/Twitter tags and `WebApplication` JSON-LD. The preview image is hosted by the site (`dirthaven.net` repo, `public/images/og/xerox.jpg`); retake it there if the UI changes a lot. `public/robots.txt` allows everything.
