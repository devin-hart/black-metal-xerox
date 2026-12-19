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
| `src/logic/pipeline.ts` | Pure pipeline: luminance → seeded grain → blur → threshold → two-tone, plus copy-of-a-copy generations (drift → fresh grain → blur → re-threshold); `XeroxRenderer` (caches first pass and copies), hex/filename helpers. |
| `src/logic/presets.ts` | Built-in presets, user-preset validation/parsing (localStorage key `xerox.presets.v1`), `settingsEqual`. |
| `src/main.ts` | UI wiring: load/drop, preview at ≤1600px, rAF-throttled redraw, presets card, full-res export. |
| `src/styles.css` | App-specific styles only (layout, sliders, presets, stage). Shared look: see *Shared styles*. |
| `vite.config.ts` | `dhCss` plugin: injects the shared `dh.css` link. |

## Shared styles (dh.css)
The look comes from `https://www.dirthaven.net/dh.css`. **Single source: `public/dh.css` in the dirthaven.net repo.** Don't copy its rules here; change them there.
- `vite.config.ts` (`dhCss` plugin) injects the `<link>` as the first stylesheet. Build → production URL. Dev → `http://localhost:4321/dh.css` if the dirthaven.net dev server is running, else production (the dev log says which). Override: `DH_CSS=<url> npm run dev`.
- A `dh.css` change goes live here when the *site* deploys, with no deploy of this app. If this app needs a new shared rule, deploy the site first.
- `src/styles.css` holds app-specific rules only, and beats `dh.css` on equal specificity (loads after it). The app-shell rules in `dh.css` use `:where(.app)` (zero specificity), so a plain class here always wins.
- `--strip-width: 2200px` on `:root` keeps the max-1500px content inside the strip's solid core (~68% of the width). Change both together.
- Footer uses the site markup: `footer.site-footer > ul.footer-links > li`, extra text in `.footer-credit`.

## Gotchas
- **Never mutate the source pixels.** The renderer reads `original.data` and writes into a separate buffer.
- **Preview and export must match.** Grain fields are always generated at preview size (`fw×fh`, one per generation) and upsampled nearest-neighbour; blur sigma is multiplied by `XeroxRenderer.scale`; generation drift is in fractions of width/height. Never generate grain at export resolution.
- Grain seeds are fixed (generation 1 = `NOISE_SEED`). Colour changes must only re-run `toneMap`. With 1 generation threshold is also tone-map only; with 2+ it re-runs the copy passes (~85 ms each at 1.6 MP).
- Copy passes threshold at `COPY_THRESHOLD` (0.5), not the Darkness slider, so the image doesn't compound lighter/darker per generation.
- UI labels are plain language (Darkness, Ink bleed, Grain, Copy of a copy, Paper, Ink); code names stay `threshold`, `blurRadius`, `noiseAmount`, `generations`, `highlight`, `shadow`. Saved presets use the code names: renaming a field needs a new storage key or a migration.
- Blur: exact Gaussian for sigma ≤ `EXACT_SIGMA_MAX` (2), 3-pass box approximation above. The exact path is O(sigma) per pixel: raising the cutoff makes scrubbing slow.
- Canvases use `{ colorSpace: 'srgb' }`; hex bytes go into ImageData unchanged so exported PNG pixels equal the hex values.
- The Claude browser pane throttles rAF to ~1 fps when hidden: time renders inside the callback, not between frames.
