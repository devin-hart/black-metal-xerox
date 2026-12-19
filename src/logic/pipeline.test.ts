import { describe, expect, it } from 'vitest';
import {
  addNoise, applyDrift, binarize, boxesForGauss, DEFAULTS, driftFor, exportName, fitWithin, gaussianBlur, luminance,
  noiseField, parseHex, toHex, toneMap, XeroxRenderer,
} from './pipeline';

const solid = (w: number, h: number, v: number, a = 255) => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < px.length; j += 4) px.set([v, v, v, a], j);
  return px;
};

describe('luminance', () => {
  it('uses Rec.709 coefficients on 0–255 values', () => {
    const l = luminance(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]));
    expect(l[0]).toBeCloseTo(0.2126, 5);
    expect(l[1]).toBeCloseTo(0.7152, 5);
    expect(l[2]).toBeCloseTo(0.0722, 5);
    expect(l[3]).toBeCloseTo(1, 5);
  });
});

describe('noise', () => {
  it('is deterministic for a seed and size', () => {
    expect(noiseField(30, 20)).toEqual(noiseField(30, 20));
    expect(noiseField(30, 20, 1)).not.toEqual(noiseField(30, 20, 2));
  });

  it('amount 0 leaves luminance untouched; output stays in 0–1', () => {
    const lum = new Float32Array(100).fill(0.5);
    const f = noiseField(10, 10);
    expect(addNoise(lum, 10, 10, f, 10, 10, 0)).toEqual(lum);
    const loud = addNoise(new Float32Array(100).fill(0.98), 10, 10, f, 10, 10, 255);
    expect(Math.max(...loud)).toBeLessThanOrEqual(1);
    expect(Math.min(...loud)).toBeGreaterThanOrEqual(0);
  });

  it('upsamples the preview field nearest-neighbour at 2× size', () => {
    const f = noiseField(4, 4);
    const big = addNoise(new Float32Array(64).fill(0.5), 8, 8, f, 4, 4, 51);
    const small = addNoise(new Float32Array(16).fill(0.5), 4, 4, f, 4, 4, 51);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      expect(big[y * 8 + x]).toBeCloseTo(small[(y >> 1) * 4 + (x >> 1)], 6);
    }
  });
});

describe('gaussianBlur', () => {
  it('keeps a constant image constant (exact and box paths)', () => {
    for (const sigma of [1.5, 2.5, 9]) {
      const out = gaussianBlur(new Float32Array(40 * 30).fill(0.3), 40, 30, sigma);
      for (const v of out) expect(v).toBeCloseTo(0.3, 5);
    }
  });

  it('preserves total energy away from edges and spreads an impulse', () => {
    for (const sigma of [1, 2.5, 8]) {
      const w = 81, src = new Float32Array(w * w);
      src[40 * w + 40] = 1;
      const out = gaussianBlur(src, w, w, sigma);
      expect(out.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
      expect(out[40 * w + 40]).toBeLessThan(0.2);
      expect(out[40 * w + 41]).toBeCloseTo(out[41 * w + 40], 5); // symmetric
    }
  });

  it('sigma 0 is a copy, not the same buffer', () => {
    const src = new Float32Array([0.1, 0.9]);
    const out = gaussianBlur(src, 2, 1, 0);
    expect(out).toEqual(src);
    expect(out).not.toBe(src);
  });

  it('box widths match the target sigma', () => {
    const sigma = 7;
    const variance = boxesForGauss(sigma).reduce((a, w) => a + (w * w - 1) / 12, 0);
    expect(Math.sqrt(variance)).toBeCloseTo(sigma, 0);
  });
});

describe('toneMap', () => {
  it('writes exact colours, threshold inclusive, alpha preserved', () => {
    const lum = new Float32Array([0.55, 0.549, 1, 0]);
    const alpha = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 10, 0, 0, 0, 128, 0, 0, 0, 0]);
    const out = new Uint8ClampedArray(16);
    toneMap(lum, alpha, out, 0.55, [0xe4, 0xd8, 0xc1], [0x1a, 0x05, 0x08]);
    expect([...out]).toEqual([0xe4, 0xd8, 0xc1, 255, 0x1a, 0x05, 0x08, 10, 0xe4, 0xd8, 0xc1, 128, 0x1a, 0x05, 0x08, 0]);
  });
});

describe('XeroxRenderer', () => {
  it('threshold/colour changes reuse the cached grain (no flicker)', () => {
    const w = 32, h = 32, rgba = solid(w, h, 140);
    const r = new XeroxRenderer(rgba, w, h, w, h);
    const a = new Uint8ClampedArray(w * h * 4), b = new Uint8ClampedArray(w * h * 4);
    r.render(DEFAULTS, a);
    r.render({ ...DEFAULTS, highlight: [255, 0, 0] }, b);
    for (let j = 0; j < a.length; j += 4) expect(a[j] === 255).toBe(b[j] === 255 && b[j + 1] === 0);
    // A fresh renderer gives the identical result.
    const c = new Uint8ClampedArray(w * h * 4);
    new XeroxRenderer(rgba, w, h, w, h).render(DEFAULTS, c);
    expect(c).toEqual(a);
  });

  it('rejects a buffer that does not match its size', () => {
    expect(() => new XeroxRenderer(new Uint8ClampedArray(12), 2, 2, 2, 2)).toThrow(/expected 16/);
  });
});

describe('helpers', () => {
  it('parseHex accepts only full 6-digit hex', () => {
    expect(parseHex('#FF8000')).toEqual([255, 128, 0]);
    expect(parseHex('ff8000')).toEqual([255, 128, 0]);
    for (const bad of ['#FF80', '#FF80001', '#GG0000', '', '#']) expect(parseHex(bad)).toBeNull();
    expect(toHex([255, 128, 0])).toBe('#FF8000');
  });

  it('fitWithin never upscales and keeps the aspect', () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ w: 800, h: 600 });
    expect(fitWithin(4000, 3000, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(fitWithin(1000, 5000, 1600)).toEqual({ w: 320, h: 1600 });
  });

  it('exportName swaps the extension', () => {
    expect(exportName('photo.jpg')).toBe('xerox-photo.png');
    expect(exportName('my.band.webp')).toBe('xerox-my.band.png');
    expect(exportName('noext')).toBe('xerox-noext.png');
  });
});

describe('generations', () => {
  // A soft radial blob: enough structure for copies to move and erode.
  const blob = (w: number, h: number) => {
    const px = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = Math.hypot((x + 0.5) / w - 0.5, (y + 0.5) / h - 0.5);
      const v = Math.round(255 * Math.min(1, d * 2.2 + 0.15 * Math.sin(x * 0.7) * Math.cos(y * 0.5)));
      px.set([v, v, v, 255], (y * w + x) * 4);
    }
    return px;
  };
  const run = (rgba: Uint8ClampedArray, w: number, h: number, fw: number, fh: number, generations: number) => {
    const out = new Uint8ClampedArray(w * h * 4);
    new XeroxRenderer(rgba, w, h, fw, fh).render({ ...DEFAULTS, generations }, out);
    return out;
  };

  it('drift is seeded per generation and identity-safe', () => {
    expect(driftFor(3)).toEqual(driftFor(3));
    expect(driftFor(2)).not.toEqual(driftFor(3));
    const src = new Float32Array(100).map((_, i) => (i % 7) / 7);
    const same = applyDrift(src, 10, 10, { scale: 1, angle: 0, dx: 0, dy: 0 });
    for (let i = 0; i < 100; i++) expect(same[i]).toBeCloseTo(src[i], 5);
  });

  it('area pulled in from outside the frame is paper', () => {
    const out = applyDrift(new Float32Array(100), 10, 10, { scale: 1, angle: 0, dx: 0.5, dy: 0 });
    expect(out[0]).toBe(1); // left half came from off-frame
    expect(out[9]).toBe(0);
  });

  it('binarize is inclusive at the threshold', () => {
    expect([...binarize(new Float32Array([0.49, 0.5, 0.9]), 0.5)]).toEqual([0, 1, 1]);
  });

  it('1 generation is unchanged from the single-pass pipeline; more generations differ and stay two-tone', () => {
    const w = 64, h = 48, rgba = blob(w, h);
    const one = run(rgba, w, h, w, h, 1);
    const single = new Uint8ClampedArray(w * h * 4);
    new XeroxRenderer(rgba, w, h, w, h).render(DEFAULTS, single);
    expect(one).toEqual(single);
    const four = run(rgba, w, h, w, h, 4);
    expect(four).not.toEqual(one);
    for (let j = 0; j < four.length; j += 4) expect([0, 255]).toContain(four[j]);
    expect(run(rgba, w, h, w, h, 4)).toEqual(four); // deterministic
  });

  it('colour-only change after generations reuses the cached copies', () => {
    const w = 40, h = 40, rgba = blob(w, h);
    const r = new XeroxRenderer(rgba, w, h, w, h);
    const a = new Uint8ClampedArray(w * h * 4), b = new Uint8ClampedArray(w * h * 4);
    r.render({ ...DEFAULTS, generations: 3 }, a);
    r.render({ ...DEFAULTS, generations: 3, highlight: [9, 9, 9] }, b);
    for (let j = 0; j < a.length; j += 4) expect(a[j] === 255).toBe(b[j] === 9);
  });

  it('a 2× export of 4 generations matches the preview', () => {
    const w = 80, h = 60, W = 160, H = 120;
    const prev = run(blob(w, h), w, h, w, h, 4);
    const big = run(blob(W, H), W, H, w, h, 4);
    let agree = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (prev[(y * w + x) * 4] === big[((y * 2) * W + x * 2) * 4]) agree++;
    }
    expect(agree / (w * h)).toBeGreaterThan(0.95);
  });
});
