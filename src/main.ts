import './styles.css';
import {
  DEFAULTS, exportName, fitWithin, parseHex, toHex, XeroxRenderer,
  type RGB, type Settings,
} from './logic/pipeline';
import {
  BUILTIN_PRESETS, checkName, parseUserPresets, settingsEqual, STORAGE_KEY, upsertPreset, type Preset,
} from './logic/presets';

const PREVIEW_MAX = 1600;
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
const CTX_OPTS: CanvasRenderingContext2DSettings = { colorSpace: 'srgb', willReadFrequently: true };

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`main.ts: missing #${id} in index.html`);
  return el as T;
};

const ui = {
  file: $<HTMLInputElement>('file'),
  browse: $<HTMLButtonElement>('browse'),
  meta: $<HTMLParagraphElement>('meta'),
  threshold: $<HTMLInputElement>('threshold'),
  thresholdOut: $<HTMLOutputElement>('threshold-out'),
  blur: $<HTMLInputElement>('blur'),
  blurOut: $<HTMLOutputElement>('blur-out'),
  noise: $<HTMLInputElement>('noise'),
  noiseOut: $<HTMLOutputElement>('noise-out'),
  gens: $<HTMLInputElement>('gens'),
  gensOut: $<HTMLOutputElement>('gens-out'),
  builtinPresets: $<HTMLDivElement>('builtin-presets'),
  userPresets: $<HTMLDivElement>('user-presets'),
  saveForm: $<HTMLFormElement>('save-form'),
  presetName: $<HTMLInputElement>('preset-name'),
  highlight: $<HTMLInputElement>('highlight'),
  highlightHex: $<HTMLInputElement>('highlight-hex'),
  shadow: $<HTMLInputElement>('shadow'),
  shadowHex: $<HTMLInputElement>('shadow-hex'),
  live: $<HTMLInputElement>('live'),
  reset: $<HTMLButtonElement>('reset'),
  swap: $<HTMLButtonElement>('swap'),
  download: $<HTMLButtonElement>('download'),
  stage: $<HTMLElement>('stage'),
  view: $<HTMLCanvasElement>('view'),
  empty: $<HTMLDivElement>('empty'),
  error: $<HTMLDivElement>('error'),
  errorText: $<HTMLSpanElement>('error-text'),
  errorClose: $<HTMLButtonElement>('error-close'),
};

const viewCtx = ui.view.getContext('2d', CTX_OPTS);
if (!viewCtx) throw new Error('main.ts: 2D canvas context unavailable');

let settings: Settings = { ...DEFAULTS };

interface Loaded {
  name: string;
  bitmap: ImageBitmap; // full native resolution
  original: ImageData; // preview-size source, untouched
  processed: ImageData; // preview-size output
  renderer: XeroxRenderer;
}
let img: Loaded | null = null;

// ---------- Errors ----------

function showError(msg: string): void {
  ui.errorText.textContent = msg;
  ui.error.hidden = false;
}
ui.errorClose.addEventListener('click', () => { ui.error.hidden = true; });

// ---------- Rendering ----------

let frame = 0;
function requestRender(): void {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    draw();
  });
}

function draw(): void {
  if (!img) return;
  if (ui.live.checked) {
    img.renderer.render(settings, img.processed.data);
    viewCtx!.putImageData(img.processed, 0, 0);
  } else {
    viewCtx!.putImageData(img.original, 0, 0);
  }
}

// ---------- Loading ----------

function canvasOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', CTX_OPTS);
  if (!ctx) throw new Error(`could not create a ${w}×${h} canvas (browser limit?)`);
  return [c, ctx];
}

async function load(file: File): Promise<void> {
  if (!ACCEPTED.includes(file.type)) {
    showError(`${file.name}: unsupported type "${file.type || 'unknown'}". Use PNG, JPG or WebP.`);
    return;
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (e) {
    showError(`Could not decode ${file.name}: ${(e as Error).message}`);
    return;
  }
  const { w, h } = fitWithin(bitmap.width, bitmap.height, PREVIEW_MAX);
  const [, ctx] = canvasOf(w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  const original = ctx.getImageData(0, 0, w, h);

  img?.bitmap.close();
  img = {
    name: file.name,
    bitmap,
    original,
    processed: new ImageData(w, h),
    renderer: new XeroxRenderer(original.data, w, h, w, h),
  };
  ui.view.width = w;
  ui.view.height = h;
  ui.view.hidden = false;
  ui.empty.hidden = true;
  ui.download.disabled = false;
  ui.error.hidden = true;
  const scaled = w !== bitmap.width ? ` · preview ${w}×${h}` : '';
  ui.meta.textContent = `${file.name} · ${bitmap.width}×${bitmap.height}${scaled}`;
  draw();
}

ui.browse.addEventListener('click', () => ui.file.click());
ui.file.addEventListener('change', () => {
  const f = ui.file.files?.[0];
  if (f) void load(f);
  ui.file.value = ''; // allow re-picking the same file
});

// Drag and drop onto the canvas area. Window-level guard stops a missed drop from navigating away.
let dragDepth = 0;
ui.stage.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth++;
  ui.stage.classList.add('dragging');
});
ui.stage.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    ui.stage.classList.remove('dragging');
  }
});
ui.stage.addEventListener('dragover', (e) => e.preventDefault());
ui.stage.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  ui.stage.classList.remove('dragging');
  const f = e.dataTransfer?.files[0];
  if (f) void load(f);
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
ui.empty.addEventListener('click', () => ui.file.click());

// ---------- Controls ----------

function syncControls(): void {
  ui.threshold.value = String(settings.threshold);
  ui.blur.value = String(settings.blurRadius);
  ui.noise.value = String(settings.noiseAmount);
  ui.thresholdOut.value = settings.threshold.toFixed(2);
  ui.blurOut.value = settings.blurRadius.toFixed(1);
  ui.noiseOut.value = String(settings.noiseAmount);
  ui.gens.value = String(settings.generations);
  ui.gensOut.value = String(settings.generations);
  for (const key of ['highlight', 'shadow'] as const) {
    const hex = toHex(settings[key]);
    ui[key].value = hex.toLowerCase();
    if (document.activeElement !== ui[`${key}Hex`]) ui[`${key}Hex`].value = hex;
  }
  markActivePreset();
}

function update(patch: Partial<Settings>): void {
  settings = { ...settings, ...patch };
  syncControls();
  requestRender();
}

ui.threshold.addEventListener('input', () => update({ threshold: Number(ui.threshold.value) }));
ui.blur.addEventListener('input', () => update({ blurRadius: Number(ui.blur.value) }));
ui.noise.addEventListener('input', () => update({ noiseAmount: Number(ui.noise.value) }));
ui.gens.addEventListener('input', () => update({ generations: Number(ui.gens.value) }));

for (const key of ['highlight', 'shadow'] as const) {
  const picker = ui[key];
  const text = ui[`${key}Hex`];
  picker.addEventListener('input', () => {
    const c = parseHex(picker.value);
    if (c) update({ [key]: c } as Partial<Settings>);
  });
  // Partial hex is ignored until it is a full #RRGGBB.
  text.addEventListener('input', () => {
    const c: RGB | null = parseHex(text.value);
    if (c) update({ [key]: c } as Partial<Settings>);
  });
  text.addEventListener('blur', () => { text.value = toHex(settings[key]); });
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter') text.blur(); });
}

ui.live.addEventListener('change', requestRender);
ui.reset.addEventListener('click', () => update({ ...DEFAULTS }));
ui.swap.addEventListener('click', () => update({ highlight: settings.shadow, shadow: settings.highlight }));

// ---------- Export ----------

function toPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding returned nothing (image too large?)'))), 'image/png');
  });
}

async function exportPng(): Promise<void> {
  if (!img) return;
  const { bitmap, name } = img;
  const fw = img.original.width;
  const fh = img.original.height;
  const label = ui.download.textContent;
  ui.download.disabled = true;
  ui.download.textContent = '[rendering…]';
  // Let the label paint before the synchronous full-res pass blocks the thread.
  await new Promise((r) => setTimeout(r, 30));
  try {
    const [canvas, ctx] = canvasOf(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, 0, 0);
    const full = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const out = new ImageData(bitmap.width, bitmap.height);
    new XeroxRenderer(full.data, bitmap.width, bitmap.height, fw, fh).render(settings, out.data);
    ctx.putImageData(out, 0, 0);
    const blob = await toPngBlob(canvas);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportName(name);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  } catch (e) {
    showError(`Export failed: ${(e as Error).message}`);
  } finally {
    ui.download.textContent = label;
    ui.download.disabled = false;
  }
}

ui.download.addEventListener('click', () => void exportPng());

// ---------- Presets ----------

let userPresets: Preset[] = [];
try {
  userPresets = parseUserPresets(localStorage.getItem(STORAGE_KEY));
} catch (e) {
  showError(`Ignored your saved presets: ${(e as Error).message}. Saving a new preset will overwrite them.`);
}

function storeUserPresets(next: Preset[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (e) {
    showError(`Could not save presets in this browser: ${(e as Error).message}`);
    return;
  }
  userPresets = next;
  renderUserPresets();
  markActivePreset();
}

function presetButton(p: Preset): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link-btn preset';
  b.textContent = `[${p.name}]`;
  b.dataset.name = p.name;
  b.addEventListener('click', () => update({ ...p.settings }));
  return b;
}

function renderUserPresets(): void {
  ui.userPresets.replaceChildren(...userPresets.map((p) => {
    const row = document.createElement('span');
    row.className = 'user-preset';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'link-btn delete';
    del.textContent = '[×]';
    del.title = `Delete "${p.name}"`;
    del.setAttribute('aria-label', `Delete preset ${p.name}`);
    del.addEventListener('click', () => storeUserPresets(userPresets.filter((q) => q !== p)));
    row.append(presetButton(p), del);
    return row;
  }));
  ui.userPresets.hidden = userPresets.length === 0;
}

function markActivePreset(): void {
  const all = [...BUILTIN_PRESETS, ...userPresets];
  for (const b of document.querySelectorAll<HTMLButtonElement>('.preset')) {
    const p = all.find((q) => q.name === b.dataset.name);
    b.classList.toggle('is-active', !!p && settingsEqual(p.settings, settings));
  }
}

ui.builtinPresets.replaceChildren(...BUILTIN_PRESETS.map(presetButton));
renderUserPresets();

ui.saveForm.addEventListener('submit', (e) => {
  e.preventDefault();
  let name: string;
  try {
    name = checkName(ui.presetName.value);
  } catch (err) {
    showError((err as Error).message);
    return;
  }
  ui.error.hidden = true;
  storeUserPresets(upsertPreset(userPresets, { name, settings: { ...settings } }));
  ui.presetName.value = '';
});

syncControls();
