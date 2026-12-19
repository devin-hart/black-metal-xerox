// Built-in looks plus user presets (stored as JSON in localStorage by main.ts).
import { MAX_GENERATIONS, type RGB, type Settings } from './pipeline';

export interface Preset {
  name: string;
  settings: Settings;
}

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];

export const BUILTIN_PRESETS: readonly Preset[] = [
  { name: 'Transilvanian', settings: { threshold: 0.5, blurRadius: 1.2, noiseAmount: 45, generations: 2, highlight: WHITE, shadow: BLACK } },
  { name: 'Fanzine', settings: { threshold: 0.55, blurRadius: 0.8, noiseAmount: 80, generations: 3, highlight: WHITE, shadow: BLACK } },
  { name: 'Blown-out', settings: { threshold: 0.35, blurRadius: 2.5, noiseAmount: 60, generations: 1, highlight: WHITE, shadow: BLACK } },
  { name: 'Murky', settings: { threshold: 0.65, blurRadius: 3.5, noiseAmount: 30, generations: 4, highlight: WHITE, shadow: BLACK } },
  // dirthaven.net bone text on the site's blood-red bleed.
  { name: 'Bone & Blood', settings: { threshold: 0.55, blurRadius: 1.5, noiseAmount: 40, generations: 2, highlight: [0xd9, 0xd2, 0xc5], shadow: [0x5e, 0x1a, 0x22] } },
];

export const STORAGE_KEY = 'xerox.presets.v1';
export const MAX_NAME = 40;

export function settingsEqual(a: Settings, b: Settings): boolean {
  return a.threshold === b.threshold && a.blurRadius === b.blurRadius && a.noiseAmount === b.noiseAmount
    && a.generations === b.generations
    && a.highlight.every((v, i) => v === b.highlight[i]) && a.shadow.every((v, i) => v === b.shadow[i]);
}

function num(x: unknown, min: number, max: number, field: string): number {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < min || x > max) {
    throw new Error(`"${field}" must be a number from ${min} to ${max}, got ${JSON.stringify(x)}`);
  }
  return x;
}

function rgb(x: unknown, field: string): RGB {
  if (!Array.isArray(x) || x.length !== 3 || !x.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) {
    throw new Error(`"${field}" must be [r, g, b] with 0–255 integers, got ${JSON.stringify(x)}`);
  }
  return [x[0], x[1], x[2]];
}

export function validateSettings(x: unknown): Settings {
  if (typeof x !== 'object' || x === null) throw new Error('settings must be an object');
  const o = x as Record<string, unknown>;
  const generations = num(o.generations, 1, MAX_GENERATIONS, 'generations');
  if (!Number.isInteger(generations)) throw new Error(`"generations" must be a whole number, got ${generations}`);
  return {
    threshold: num(o.threshold, 0, 1, 'threshold'),
    blurRadius: num(o.blurRadius, 0, 10, 'blurRadius'),
    noiseAmount: num(o.noiseAmount, 0, 255, 'noiseAmount'),
    generations,
    highlight: rgb(o.highlight, 'highlight'),
    shadow: rgb(o.shadow, 'shadow'),
  };
}

/** Trimmed name, or throws with a message for the UI. */
export function checkName(raw: string): string {
  const name = raw.trim();
  if (!name) throw new Error('Give the preset a name.');
  if (name.length > MAX_NAME) throw new Error(`Preset names are limited to ${MAX_NAME} characters.`);
  if (BUILTIN_PRESETS.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(`"${name}" is a built-in preset name. Pick another.`);
  }
  return name;
}

/** Parses stored user presets. null (nothing stored) → []. Anything malformed throws. */
export function parseUserPresets(raw: string | null): Preset[] {
  if (raw === null) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    throw new Error(`saved presets are not valid JSON (${(e as Error).message})`);
  }
  if (!Array.isArray(data)) throw new Error('saved presets are not a list');
  return data.map((p, i) => {
    if (typeof p !== 'object' || p === null || typeof (p as Preset).name !== 'string') {
      throw new Error(`saved preset #${i + 1} has no name`);
    }
    const name = (p as Preset).name;
    try {
      return { name, settings: validateSettings((p as Preset).settings) };
    } catch (e) {
      throw new Error(`saved preset "${name}": ${(e as Error).message}`);
    }
  });
}

/** Adds a preset, replacing one with the same name (case-insensitive) in place. */
export function upsertPreset(list: readonly Preset[], preset: Preset): Preset[] {
  const i = list.findIndex((p) => p.name.toLowerCase() === preset.name.toLowerCase());
  if (i === -1) return [...list, preset];
  const next = [...list];
  next[i] = preset;
  return next;
}
