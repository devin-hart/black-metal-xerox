// Xerox pipeline: luminance → seeded grain → Gaussian blur → hard threshold → two-tone map,
// optionally re-copied N times (drift → fresh grain → blur → threshold at COPY_THRESHOLD).
// Pure functions over typed arrays (no DOM) so they run in Vitest and on any resolution.

export type RGB = readonly [number, number, number];

export interface Settings {
  threshold: number; // 0–1
  blurRadius: number; // Gaussian sigma in preview pixels, 0–10
  noiseAmount: number; // 0–255
  generations: number; // 1–MAX_GENERATIONS; 1 = a single copy
  highlight: RGB;
  shadow: RGB;
}

export const MAX_GENERATIONS = 8;

export const DEFAULTS: Settings = {
  threshold: 0.55,
  blurRadius: 1.5,
  noiseAmount: 40,
  generations: 1,
  highlight: [255, 255, 255],
  shadow: [0, 0, 0],
};

export const NOISE_SEED = 0x7a1e5;
const DRIFT_SEED = 0x3c0b7;

/** Copy passes (generation 2+) threshold here: neutral, so detail erodes without the image going lighter or darker. */
export const COPY_THRESHOLD = 0.5;
/** Per-generation misfeed: enlargement, max rotation (radians), max shift (fraction of width/height). */
export const DRIFT_SCALE = 0.004;
export const DRIFT_ANGLE = (0.25 * Math.PI) / 180;
export const DRIFT_SHIFT = 0.002;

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

// ---------- Generations (copy of a copy) ----------

export interface Drift {
  scale: number;
  angle: number; // radians
  dx: number; // fraction of width
  dy: number; // fraction of height
}

/** Seeded misfeed for generation g (2+). Same g → same drift at every resolution. */
export function driftFor(g: number): Drift {
  const r = mulberry32(DRIFT_SEED + g * 7919);
  return {
    scale: 1 + DRIFT_SCALE,
    angle: (r() * 2 - 1) * DRIFT_ANGLE,
    dx: (r() * 2 - 1) * DRIFT_SHIFT,
    dy: (r() * 2 - 1) * DRIFT_SHIFT,
  };
}

/**
 * Scales/rotates about the centre and shifts, bilinear-sampled. Distances are in pixels derived
 * from w/h, so the result is resolution-independent. Area pulled in from outside is paper (1).
 */
export function applyDrift(src: Float32Array, w: number, h: number, d: Drift): Float32Array {
  const out = new Float32Array(w * h);
  const cx = w / 2, cy = h / 2;
  const cos = Math.cos(-d.angle) / d.scale;
  const sin = Math.sin(-d.angle) / d.scale;
  const ox = d.dx * w, oy = d.dy * h;
  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - cy - oy;
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - cx - ox;
      const sx = cos * px - sin * py + cx - 0.5;
      const sy = sin * px + cos * py + cy - 0.5;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const fx = sx - x0, fy = sy - y0;
      const inX0 = x0 >= 0 && x0 < w, inX1 = x0 + 1 >= 0 && x0 + 1 < w;
      const inY0 = y0 >= 0 && y0 < h, inY1 = y0 + 1 >= 0 && y0 + 1 < h;
      const a = inX0 && inY0 ? src[y0 * w + x0] : 1;
      const b = inX1 && inY0 ? src[y0 * w + x0 + 1] : 1;
      const c = inX0 && inY1 ? src[(y0 + 1) * w + x0] : 1;
      const e = inX1 && inY1 ? src[(y0 + 1) * w + x0 + 1] : 1;
      out[y * w + x] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
    }
  }
  return out;
}

/** Binary copy of `lum` at `threshold` as 0/1 floats. */
export function binarize(lum: Float32Array, threshold: number): Float32Array {
  const out = new Float32Array(lum.length);
  for (let i = 0; i < lum.length; i++) out[i] = lum[i] >= threshold ? 1 : 0;
  return out;
}

// ---------- Cached renderer ----------

/**
 * Runs the pipeline on one image. Caches the first grain+blur pass (key: grain, blur) and the
 * copy passes (key: + threshold, generations), so colour changes only redo the tone map and
 * the grain never changes between redraws.
 * Grain fields are generated at preview size (fw×fh) per generation and upsampled; blur sigma is
 * multiplied by `scale` (this image's width / preview width), so a full-res export matches the preview.
 */
export class XeroxRenderer {
  private readonly lum: Float32Array;
  private readonly fields = new Map<number, Float32Array>();
  private blurred: Float32Array | null = null;
  private blurKey = '';
  private copied: Float32Array | null = null;
  private copyKey = '';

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
  }

  get scale(): number {
    return this.width / this.fw;
  }

  private field(g: number): Float32Array {
    let f = this.fields.get(g);
    if (!f) {
      f = noiseField(this.fw, this.fh, NOISE_SEED + (g - 1) * 0x9e37);
      this.fields.set(g, f);
    }
    return f;
  }

  private pass(src: Float32Array, g: number, s: Settings): Float32Array {
    const noisy = addNoise(src, this.width, this.height, this.field(g), this.fw, this.fh, s.noiseAmount);
    return gaussianBlur(noisy, this.width, this.height, s.blurRadius * this.scale);
  }

  render(s: Settings, out: Uint8ClampedArray): void {
    const gens = Math.max(1, Math.min(MAX_GENERATIONS, Math.round(s.generations)));
    const key = `${s.noiseAmount}|${s.blurRadius}`;
    if (!this.blurred || key !== this.blurKey) {
      this.blurred = this.pass(this.lum, 1, s);
      this.blurKey = key;
      this.copied = null;
    }
    if (gens === 1) {
      toneMap(this.blurred, this.rgba, out, s.threshold, s.highlight, s.shadow);
      return;
    }
    const copyKey = `${key}|${s.threshold}|${gens}`;
    if (!this.copied || copyKey !== this.copyKey) {
      let cur = this.blurred;
      let thr = s.threshold;
      for (let g = 2; g <= gens; g++) {
        const moved = applyDrift(binarize(cur, thr), this.width, this.height, driftFor(g));
        cur = this.pass(moved, g, s);
        thr = COPY_THRESHOLD;
      }
      this.copied = cur;
      this.copyKey = copyKey;
    }
    toneMap(this.copied, this.rgba, out, COPY_THRESHOLD, s.highlight, s.shadow);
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
