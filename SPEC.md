# SPEC — Black Metal Xerox

## Goal
100% client-side web app that turns a user image into stark two-tone black metal photocopy art (Transilvanian Hunger-style xerox), exported as PNG. No backend, no uploads. Styled like dirthaven.net; hosted at `xerox.dirthaven.net`.

**Pipeline (strict order, on a copy of the source):** Rec.709 luminance on sRGB values → additive zero-mean mono grain (`noiseAmount/255`, seeded Mulberry32, clamped) → separable Gaussian blur (`blurRadius` = sigma) → hard threshold (`L >= threshold` → highlight) → two-tone map, source alpha preserved.

**Controls** (UI label → code name): Darkness → threshold 0–1 (0.55), Ink bleed → blur 0–10 step 0.1 (1.5), Grain → noise 0–255 (40), Paper → highlight `#FFFFFF`, Ink → shadow `#000000` (picker + hex text), live preview toggle, reset, swap colors, download PNG (`xerox-<name>.png`, native resolution). Accepts PNG/JPG/WebP by picker or drop.

**Presets:** built-ins Transilvanian, Fanzine, Blown-out, Murky, Bone & Blood (site bone #D9D2C5 on bleed #5E1A22). Presets set every control including Darkness. User presets save to localStorage; the preset matching the current settings is highlighted.

## Current Status
- Working (verified in the browser pane with a 1100×1461 JPG and a 3300×4383 PNG): load by picker and drop, unsupported type error, all sliders, hex inputs (partial input ignored), swap, reset, live toggle, full-res export.
- Export check: 3300×4383 PNG contained exactly the two hex colours at alpha 255; 99.7% of preview pixels matched the export sampled at the same spots.
- Render cost at ~1.6 MP: ~55 ms for a grain/blur change, ~7 ms for threshold/colour.
- Presets verified in the browser: presets apply, highlight, save, survive reload, delete; corrupt storage shows an error and is ignored.
- Deployed at https://xerox.dirthaven.net (Vercel, deploys on push to `main`). Remote `origin` = github.com/devin-hart/black-metal-xerox.

## Next Step
None queued. Next work comes from the dirthaven redesign (shared `dh.css`).

## Roadmap
1. ~~Pipeline + UI per spec~~ (done)
2. ~~Deploy (Vercel, subdomain)~~ (done 2026-12-19)
3. ~~Blog post on dirthaven.net~~ (done 2026-12-19: https://www.dirthaven.net/blog/black-metal-xerox)
4. Web Worker rendering: big exports freeze the tab for a few seconds
5. Other ideas: halftone mode, toner streaks/edge burn, crop/rotate, text overlay, URL-shared settings, paste from clipboard, before/after split

## Decisions Log
- **Vite + TS, no runtime deps** instead of a single hand-written HTML file: matches BlastForge tooling, output is still a static `dist/`.
- **Vercel subdomain** instead of Cloudflare/GitHub Pages: same as BlastForge.
- **Site style over spec's "dark gray chrome"**: black strip, red bleed, `[bracket]` links, typewriter-mono titles. No boxes since 2026-12-19: `.dh-label` hairline sections; the stage is the only framed area.
- **Preview/export parity**: grain generated at preview size and upsampled at export; blur sigma scaled by export/preview ratio. Sliders mean "at preview scale".
- **`toBlob` instead of `toDataURL`**: avoids a huge base64 string on large exports; same PNG bytes.
- **Blur = exact Gaussian ≤ sigma 2, 3-pass box approximation above** (still separable, horizontal then vertical). The exact kernel cost ~130 ms/frame at sigma 4; the box path is ~30 ms regardless of radius.
- **Hex input** accepts `#RRGGBB` or `RRGGBB`, any case; reverts to the current colour on blur.
- **Presets include Darkness**: looks differ mostly by it; dark photos need a nudge after applying.
- **"Copy of a copy" removed** (2026-12-19): little visible effect, ~85 ms per pass on every slider change. Presets retuned by matching the old copy-pass output on a test photo; the passes behaved like extra ink bleed: Transilvanian blur 1.2→1.8, Fanzine 0.8→2.8, Murky 3.5→5.5, Bone & Blood 1.5→2.1 (94.9–98.7% pixel match).
- **Plain-language labels** (no hint text; the label is enough); colours are Paper (highlight) and Ink (shadow). Code/storage names unchanged.
- **Shared stylesheet**: base look comes from `https://www.dirthaven.net/dh.css` (single source in the dirthaven.net repo); this repo keeps app-specific CSS only. Hosted file over a package: one site deploy restyles all apps.
- **Footer from the site** (`<dh-footer>` via `/dh.js`): site links + © line, this app's own line in between.
- **No web fonts**: titles use system `"Courier New", Courier, monospace` via `--type` (Special Elite dropped 2026-12-19). The only external requests are the site's `dh.css`/`dh.js`; images never leave the tab.
- **De-boxed (2026-12-19, owner preference)**: control groups are `.dh-label` (tiny uppercase word + hairline) instead of cards; a new "Output" label heads the live/reset/swap/download group; buttons bone, active preset red; the stage keeps a darker bed but no border; empty-state dashed box dropped. Stays a wide app layout.

## Dead Ends
- Copy-of-a-copy generations (re-threshold with misfeed drift + fresh grain, up to 8 passes): changed ~4% of pixels at 4 passes, read as extra blur, cost ~85 ms per pass. Use Ink bleed instead.
- Timing renders across two rAFs in the Claude browser pane: the pane throttles rAF to ~1 fps when hidden, so readings were ~1 s regardless of work.
