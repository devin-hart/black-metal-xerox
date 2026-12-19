import { describe, expect, it } from 'vitest';
import {
  addNoise, boxesForGauss, DEFAULTS, exportName, fitWithin, gaussianBlur, luminance,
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
    const r = new XeroxRenderer(rgba, w, h, noiseField(w, h), w, h);
    const a = new Uint8ClampedArray(w * h * 4), b = new Uint8ClampedArray(w * h * 4);
    r.render(DEFAULTS, a);
    r.render({ ...DEFAULTS, highlight: [255, 0, 0] }, b);
    for (let j = 0; j < a.length; j += 4) expect(a[j] === 255).toBe(b[j] === 255 && b[j + 1] === 0);
    // A fresh renderer gives the identical result.
    const c = new Uint8ClampedArray(w * h * 4);
    new XeroxRenderer(rgba, w, h, noiseField(w, h), w, h).render(DEFAULTS, c);
    expect(c).toEqual(a);
  });

  it('rejects a buffer that does not match its size', () => {
    expect(() => new XeroxRenderer(new Uint8ClampedArray(12), 2, 2, noiseField(2, 2), 2, 2)).toThrow(/expected 16/);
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
