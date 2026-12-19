import { describe, expect, it } from 'vitest';
import { DEFAULTS } from './pipeline';
import {
  BUILTIN_PRESETS, checkName, parseUserPresets, settingsEqual, upsertPreset, validateSettings,
} from './presets';

describe('presets', () => {
  it('built-ins are valid settings with unique names', () => {
    for (const p of BUILTIN_PRESETS) expect(validateSettings(p.settings)).toEqual(p.settings);
    expect(new Set(BUILTIN_PRESETS.map((p) => p.name.toLowerCase())).size).toBe(BUILTIN_PRESETS.length);
  });

  it('settingsEqual compares every field including colours', () => {
    expect(settingsEqual(DEFAULTS, { ...DEFAULTS })).toBe(true);
    expect(settingsEqual(DEFAULTS, { ...DEFAULTS, noiseAmount: 41 })).toBe(false);
    expect(settingsEqual(DEFAULTS, { ...DEFAULTS, shadow: [0, 0, 1] })).toBe(false);
  });

  it('round-trips user presets through JSON', () => {
    const list = [{ name: 'Mine', settings: { ...DEFAULTS, noiseAmount: 90 } }];
    expect(parseUserPresets(JSON.stringify(list))).toEqual(list);
    expect(parseUserPresets(null)).toEqual([]);
  });

  it('rejects malformed storage with a message naming the problem', () => {
    expect(() => parseUserPresets('{nope')).toThrow(/not valid JSON/);
    expect(() => parseUserPresets('{}')).toThrow(/not a list/);
    expect(() => parseUserPresets('[{"settings":{}}]')).toThrow(/#1 has no name/);
    const bad = [{ name: 'X', settings: { ...DEFAULTS, threshold: 3 } }];
    expect(() => parseUserPresets(JSON.stringify(bad))).toThrow(/"X": "threshold" must be/);
  });

  it('loads presets saved with the removed generations field, dropping it', () => {
    const old = [{ name: 'Old', settings: { ...DEFAULTS, generations: 4 } }];
    expect(parseUserPresets(JSON.stringify(old))).toEqual([{ name: 'Old', settings: DEFAULTS }]);
  });

  it('checkName trims, and rejects empty, long and built-in names', () => {
    expect(checkName('  grim  ')).toBe('grim');
    expect(() => checkName('   ')).toThrow(/name/);
    expect(() => checkName('x'.repeat(41))).toThrow(/40/);
    expect(() => checkName('murky')).toThrow(/built-in/);
  });

  it('upsertPreset replaces same name in place, else appends', () => {
    const a = { name: 'A', settings: DEFAULTS }, b = { name: 'B', settings: DEFAULTS };
    const a2 = { name: 'a', settings: { ...DEFAULTS, threshold: 0.3 } };
    expect(upsertPreset([a, b], a2)).toEqual([a2, b]);
    expect(upsertPreset([a], b)).toEqual([a, b]);
  });
});
