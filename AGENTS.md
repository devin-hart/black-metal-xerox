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
| `src/main.ts` | UI wiring: load/drop, preview at ≤1600px, rAF-throttled redraw, full-res export. |
| `src/styles.css` | dirthaven.net look; tokens copied from BlastForge `src/styles.css`. |

## Gotchas
- **Never mutate the source pixels.** The renderer reads `original.data` and writes into a separate buffer.
- **Preview and export must match.** The grain field is generated once at preview size and upsampled nearest-neighbour at export; blur sigma is multiplied by `XeroxRenderer.scale`. Don't regenerate the field per resolution.
- Grain uses a fixed seed (`NOISE_SEED`). Threshold/colour changes must only re-run `toneMap` (cache key = grain + blur).
- Blur: exact Gaussian for sigma ≤ `EXACT_SIGMA_MAX` (2), 3-pass box approximation above. The exact path is O(sigma) per pixel: raising the cutoff makes scrubbing slow.
- Canvases use `{ colorSpace: 'srgb' }`; hex bytes go into ImageData unchanged so exported PNG pixels equal the hex values.
- The Claude browser pane throttles rAF to ~1 fps when hidden: time renders inside the callback, not between frames.
