# SPEC — Black Metal Xerox

## Goal
100% client-side web app that turns a user image into stark two-tone black metal photocopy art (Transilvanian Hunger-style xerox), exported as PNG. No backend, no uploads. Styled like dirthaven.net; hosted at `xerox.dirthaven.net`.

**Pipeline (strict order, on a copy of the source):** Rec.709 luminance on sRGB values → additive zero-mean mono grain (`noiseAmount/255`, seeded Mulberry32, clamped) → separable Gaussian blur (`blurRadius` = sigma) → hard threshold (`L >= threshold` → highlight) → two-tone map, source alpha preserved.

**Controls** (UI label → code name): Darkness → threshold 0–1 (0.55), Ink bleed → blur 0–10 step 0.1 (1.5), Grain → noise 0–255 (40), Copy of a copy → generations 1–8 (1), Paper → highlight `#FFFFFF`, Ink → shadow `#000000` (picker + hex text), live preview toggle, reset, swap colors, download PNG (`xerox-<name>.png`, native resolution). Accepts PNG/JPG/WebP by picker or drop.

**Generations:** each extra generation binarizes the previous result, applies a seeded misfeed (0.4% enlargement, ±0.25° rotation, ±0.2% shift; off-frame = paper), adds fresh grain (new seed), blurs, and re-thresholds at 0.5.

**Presets:** built-ins Transilvanian, Fanzine, Blown-out, Murky, Bone & Blood (site bone #D9D2C5 on bleed #5E1A22). Presets set every control including Darkness. User presets save to localStorage; the preset matching the current settings is highlighted.

## Current Status
- Working (verified in the browser pane with a 1100×1461 JPG and a 3300×4383 PNG): load by picker and drop, unsupported type error, all sliders, hex inputs (partial input ignored), swap, reset, live toggle, full-res export.
- Export check: 3300×4383 PNG contained exactly the two hex colours at alpha 255; 99.7% of preview pixels matched the export sampled at the same spots.
- Render cost at ~1.6 MP: ~55 ms for a grain/blur change, ~7 ms for threshold/colour; each extra generation adds ~85 ms to grain/blur/threshold changes (8 generations ≈ 0.6–0.7 s).
- Generations + presets verified in the browser: 4-generation export of 3300×4383 matched the preview on 99.3% of sampled pixels; presets apply, highlight, save, survive reload, delete; corrupt storage shows an error and is ignored.
- Not deployed. Remote `origin` = github.com/devin-hart/black-metal-xerox (not pushed yet).

## Next Step
Push to `origin`, create the Vercel project, point `xerox.dirthaven.net` at it.

## Roadmap
1. ~~Pipeline + UI per spec~~ (done)
2. Deploy (Vercel, subdomain)
3. Optional: blog post / link on dirthaven.net
4. Web Worker rendering: high generation counts make Darkness scrubbing laggy (~0.6 s/frame at 8), and big exports freeze the tab
5. Other ideas: halftone mode, toner streaks/edge burn, crop/rotate, text overlay, URL-shared settings, paste from clipboard, before/after split

## Decisions Log
- **Vite + TS, no runtime deps** instead of a single hand-written HTML file: matches BlastForge tooling, output is still a static `dist/`.
- **Vercel subdomain** instead of Cloudflare/GitHub Pages: same as BlastForge.
- **Site style over spec's "dark gray chrome"**: black strip, red bleed, `[bracket]` links, Special Elite, `.dh-card`.
- **Preview/export parity**: grain generated at preview size and upsampled at export; blur sigma scaled by export/preview ratio. Sliders mean "at preview scale".
- **`toBlob` instead of `toDataURL`**: avoids a huge base64 string on large exports; same PNG bytes.
- **Blur = exact Gaussian ≤ sigma 2, 3-pass box approximation above** (still separable, horizontal then vertical). The exact kernel cost ~130 ms/frame at sigma 4; the box path is ~30 ms regardless of radius.
- **Hex input** accepts `#RRGGBB` or `RRGGBB`, any case; reverts to the current colour on blur.
- **Copy passes threshold at 0.5**, not the user's Darkness: neutral erosion instead of compounding lighter/darker.
- **Presets include Darkness**: looks differ mostly by it; dark photos need a nudge after applying.
- **Plain-language labels** (no hint text; the label is enough); colours are Paper (highlight) and Ink (shadow). Code/storage names unchanged.
- **Shared stylesheet**: base look comes from `https://www.dirthaven.net/dh.css` (single source in the dirthaven.net repo); this repo keeps app-specific CSS only. Hosted file over a package: one site deploy restyles all apps.
- **Fonts** load from Google Fonts like the main site and BlastForge (the only external request; images never leave the tab).

## Dead Ends
- Timing renders across two rAFs in the Claude browser pane: the pane throttles rAF to ~1 fps when hidden, so readings were ~1 s regardless of work.
