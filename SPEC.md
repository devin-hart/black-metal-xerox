# SPEC — Black Metal Xerox

## Goal
100% client-side web app that turns a user image into stark two-tone black metal photocopy art (Transilvanian Hunger-style xerox), exported as PNG. No backend, no uploads. Styled like dirthaven.net; hosted at `xerox.dirthaven.net`.

**Pipeline (strict order, on a copy of the source):** Rec.709 luminance on sRGB values → additive zero-mean mono grain (`noiseAmount/255`, seeded Mulberry32, clamped) → separable Gaussian blur (`blurRadius` = sigma) → hard threshold (`L >= threshold` → highlight) → two-tone map, source alpha preserved.

**Controls:** threshold 0–1 (0.55), blur 0–10 step 0.1 (1.5), grain 0–255 (40), highlight `#FFFFFF`, shadow `#000000` (picker + hex text), live preview toggle, reset, swap colors, download PNG (`xerox-<name>.png`, native resolution). Accepts PNG/JPG/WebP by picker or drop.

## Current Status
- Working (verified in the browser pane with a 1100×1461 JPG and a 3300×4383 PNG): load by picker and drop, unsupported type error, all sliders, hex inputs (partial input ignored), swap, reset, live toggle, full-res export.
- Export check: 3300×4383 PNG contained exactly the two hex colours at alpha 255; 99.7% of preview pixels matched the export sampled at the same spots.
- Render cost at ~1.6 MP: ~55 ms for a grain/blur change, ~7 ms for threshold/colour.
- Not deployed. No GitHub remote yet.

## Next Step
Create the GitHub repo + Vercel project, point `xerox.dirthaven.net` at it.

## Roadmap
1. ~~Pipeline + UI per spec~~ (done)
2. Deploy (Vercel, subdomain)
3. Optional: blog post / link on dirthaven.net
4. Optional: move rendering to a Web Worker if exports of very large images freeze the tab too long

## Decisions Log
- **Vite + TS, no runtime deps** instead of a single hand-written HTML file: matches BlastForge tooling, output is still a static `dist/`.
- **Vercel subdomain** instead of Cloudflare/GitHub Pages: same as BlastForge.
- **Site style over spec's "dark gray chrome"**: black strip, red bleed, `[bracket]` links, Special Elite, `.dh-card`.
- **Preview/export parity**: grain generated at preview size and upsampled at export; blur sigma scaled by export/preview ratio. Sliders mean "at preview scale".
- **`toBlob` instead of `toDataURL`**: avoids a huge base64 string on large exports; same PNG bytes.
- **Blur = exact Gaussian ≤ sigma 2, 3-pass box approximation above** (still separable, horizontal then vertical). The exact kernel cost ~130 ms/frame at sigma 4; the box path is ~30 ms regardless of radius.
- **Hex input** accepts `#RRGGBB` or `RRGGBB`, any case; reverts to the current colour on blur.
- **Fonts** load from Google Fonts like the main site and BlastForge (the only external request; images never leave the tab).

## Dead Ends
- Timing renders across two rAFs in the Claude browser pane: the pane throttles rAF to ~1 fps when hidden, so readings were ~1 s regardless of work.
