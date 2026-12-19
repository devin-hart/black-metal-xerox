// Xerox pipeline: luminance → seeded grain → Gaussian blur → hard threshold → two-tone map.
// Pure functions over typed arrays (no DOM) so they run in Vitest and on any resolution.

export type RGB = readonly [number, number, number];

export interface Settings {
  threshold: number; // 0–1
  blurRadius: number; // Gaussian sigma in preview pixels, 0–10
  noiseAmount: number; // 0–255
  highlight: RGB;
  shadow: RGB;
}

export const DEFAULTS: Settings = {
  threshold: 0.55,
  blurRadius: 1.5,
  noiseAmount: 40,
  highlight: [255, 255, 255],
  shadow: [0, 0, 0],
};

export const NOISE_SEED = 0x7a1e5;

/** sRGB-encoded luminance, 0–1. Coefficients per spec (applied to encoded values, no linearization). */
export function luminance(rgba: Uint8ClampedArray): Float32Array {
  const n = rgba.length >> 2;
  const out = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    out[i] = (0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2]) / 255;
  }
  return out;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Zero-mean grain field, values in [-1, 1). Same seed + size → same field. */
export function noiseField(w: number, h: number, seed = NOISE_SEED): Float32Array {
  const rand = mulberry32(seed);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = rand() * 2 - 1;
  return out;
}

/**
 * Adds grain to luminance (new buffer, clamped 0–1). The field is sampled nearest-neighbour,
 * so a field generated at preview size gives the export the same grain pattern, scaled up.
 */
export function addNoise(
  lum: Float32Array, w: number, h: number,
  field: Float32Array, fw: number, fh: number,
  amount: number,
): Float32Array {
  const out = new Float32Array(lum.length);
  if (amount <= 0) {
    out.set(lum);
    return out;
  }
  const k = amount / 255;
  const fxOf = new Int32Array(w);
  for (let x = 0; x < w; x++) fxOf[x] = Math.min(fw - 1, Math.floor((x * fw) / w));
  for (let y = 0; y < h; y++) {
    const frow = Math.min(fh - 1, Math.floor((y * fh) / h)) * fw;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const v = lum[row + x] + field[frow + fxOf[x]] * k;
      out[row + x] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  return out;
}

// ---------- Blur ----------

/** Sigma at or below this uses an exact Gaussian kernel; above it, a 3-pass box approximation (O(1) per pixel). */
export const EXACT_SIGMA_MAX = 2;

function gaussianKernel(sigma: number): Float32Array {
  const r = Math.ceil(sigma * 3);
  const k = new Float32Array(r * 2 + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + r] = v;
    sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return k;
}

/**
 * 1D convolution along rows (stride 1) or columns (stride w), edges clamped.
 * Each line is copied once into an edge-padded buffer so the inner loop is branch-free and contiguous.
 */
function convolve(src: Float32Array, dst: Float32Array, w: number, h: number, k: Float32Array, vertical: boolean): void {
  const r = (k.length - 1) >> 1;
  const taps = k.length;
  const len = vertical ? h : w;
  const lines = vertical ? w : h;
  const step = vertical ? w : 1;
  const lineStep = vertical ? 1 : w;
  const pad = new Float32Array(len + 2 * r);
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    for (let i = 0; i < len; i++) pad[i + r] = src[base + i * step];
    const first = pad[r];
    const lastV = pad[r + len - 1];
    for (let i = 0; i < r; i++) {
      pad[i] = first;
      pad[r + len + i] = lastV;
    }
    for (let i = 0; i < len; i++) {
      let acc = 0;
      for (let t = 0; t < taps; t++) acc += pad[i + t] * k[t];
      dst[base + i * step] = acc;
    }
  }
}

/** Box widths whose 3-pass convolution approximates a Gaussian of the given sigma (Kovesi). */
export function boxesForGauss(sigma: number, n = 3): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  return Array.from({ length: n }, (_, i) => (i < m ? wl : wu));
}

/** Running-sum box blur of radius r along rows or columns, edges clamped. */
function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, vertical: boolean): void {
  const len = vertical ? h : w;
  const lines = vertical ? w : h;
  const step = vertical ? w : 1;
  const lineStep = vertical ? 1 : w;
  const inv = 1 / (2 * r + 1);
  const last = len - 1;
  for (let l = 0; l < lines; l++) {
    const base = l * lineStep;
    let acc = 0;
    for (let t = -r; t <= r; t++) acc += src[base + (t < 0 ? 0 : t > last ? last : t) * step];
    for (let i = 0; i < len; i++) {
      dst[base + i * step] = acc * inv;
      const add = i + r + 1 > last ? last : i + r + 1;
      const sub = i - r < 0 ? 0 : i - r;
      acc += src[base + add * step] - src[base + sub * step];
    }
  }
}

/** Separable Gaussian blur: horizontal pass(es), then vertical. Returns a new buffer. */
export function gaussianBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  let a = Float32Array.from(src);
  if (sigma <= 0) return a;
  let b = new Float32Array(src.length);
  if (sigma <= EXACT_SIGMA_MAX) {
    const k = gaussianKernel(sigma);
    convolve(a, b, w, h, k, false);
    convolve(b, a, w, h, k, true);
    return a;
  }
  const radii = boxesForGauss(sigma).map((bw) => (bw - 1) >> 1);
  for (const vertical of [false, true]) {
    for (const r of radii) {
      if (r <= 0) continue;
      boxPass(a, b, w, h, r, vertical);
      [a, b] = [b, a];
    }
  }
  return a;
}

// ---------- Threshold + colour ----------

/** Hard threshold then two-tone map into `out` (RGBA). Alpha copied from `alphaSrc` (RGBA). */
export function toneMap(
  lum: Float32Array, alphaSrc: Uint8ClampedArray, out: Uint8ClampedArray,
  threshold: number, highlight: RGB, shadow: RGB,
): void {
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) {
    const c = lum[i] >= threshold ? highlight : shadow;
    out[j] = c[0];
    out[j + 1] = c[1];
    out[j + 2] = c[2];
    out[j + 3] = alphaSrc[j + 3];
  }
}

// ---------- Cached renderer ----------

/**
 * Runs the pipeline on one image, caching the grain+blur stage so threshold/colour changes
 * only redo the cheap tone map (and the grain can't change between them).
 * The grain field is generated at preview size (fw×fh) and upsampled; blur sigma is multiplied
 * by `scale` (this image's width / preview width), so a full-res export matches the preview.
 */
export class XeroxRenderer {
  private readonly lum: Float32Array;
  private readonly field: Float32Array;
  private blurred: Float32Array | null = null;
  private blurKey = '';

  constructor(
    private readonly rgba: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
    private readonly fw: number,
    private readonly fh: number,
  ) {
    if (rgba.length !== width * height * 4) {
      throw new Error(`XeroxRenderer: buffer is ${rgba.length} bytes, expected ${width * height * 4} for ${width}×${height}`);
    }
    this.lum = luminance(rgba);
    this.field = noiseField(fw, fh);
  }

  get scale(): number {
    return this.width / this.fw;
  }

  render(s: Settings, out: Uint8ClampedArray): void {
    const key = `${s.noiseAmount}|${s.blurRadius}`;
    if (!this.blurred || key !== this.blurKey) {
      const noisy = addNoise(this.lum, this.width, this.height, this.field, this.fw, this.fh, s.noiseAmount);
      this.blurred = gaussianBlur(noisy, this.width, this.height, s.blurRadius * this.scale);
      this.blurKey = key;
    }
    toneMap(this.blurred, this.rgba, out, s.threshold, s.highlight, s.shadow);
  }
}

// ---------- Hex ----------

/** Parses `#RRGGBB` (the `#` optional, any case). Anything else, including partial input, → null. */
export function parseHex(s: string): RGB | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex(c: RGB): string {
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Fits w×h inside a `max` long side, never upscaling. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const long = Math.max(w, h);
  if (long <= max) return { w, h };
  const k = max / long;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** `photo.final.jpg` → `xerox-photo.final.png`. */
export function exportName(original: string): string {
  const base = original.replace(/\.[^./\\]+$/, '') || 'image';
  return `xerox-${base}.png`;
}
