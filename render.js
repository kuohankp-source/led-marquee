// 節目 → 字幕機畫格。預覽和送出用同一套畫法，手機上看到的就是字幕機會顯示的。
// 節目檔格式見 FORMAT.md。

export const FORMAT = 'led-program';
export const VERSION = 1;

// 在字幕機上看得清楚的顏色（LED 的純色最亮最準）
export const LED_COLORS = [
  ['紅', '#ff0000'], ['橘', '#ff6a00'], ['黃', '#ffd000'], ['綠', '#00ff40'],
  ['青', '#00e5ff'], ['藍', '#0050ff'], ['紫', '#b000ff'], ['粉', '#ff2a8a'], ['白', '#ffffff'],
];

// 捲動速度：每一格移動幾個像素、停幾個百分之一秒
export const SPEEDS = {
  slow: { step: 1, delay: 8, label: '慢' },
  normal: { step: 1, delay: 5, label: '中' },
  fast: { step: 2, delay: 6, label: '快' },
};
const WEIGHTS = {
  thin: { font: 400, thr: 150, label: '細' },
  normal: { font: 700, thr: 125, label: '一般' },
  bold: { font: 900, thr: 95, label: '粗' },
};
const FONT_STACK = '"Noto Sans TC","Noto Sans CJK TC","Source Han Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';

const MODES = ['auto', 'static', 'scroll', 'blink'];
const clampNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const isColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const pick = (v, list, d) => (list.includes(v) ? v : d);

export function newId() { return Math.random().toString(36).slice(2, 10); }

export function defaultScreen(type = 'text') {
  if (type === 'image') return { id: newId(), type: 'image', src: '', fit: 'contain', mode: 'static', seconds: 3, speed: 'normal', repeat: 1, bg: '#000000' };
  return { id: newId(), type: 'text', text: '新畫面', color: '#ffd000', bg: '#000000', mode: 'auto', seconds: 3, speed: 'normal', repeat: 1, size: 'large', weight: 'normal', spacing: 0 };
}

export function newProgram(name = '新節目') {
  return { format: FORMAT, version: VERSION, name, brightness: 60, screens: [defaultScreen('text')] };
}

/** 把任何來源（手機存檔、匯入的檔案、AI 寫的檔案）整理成乾淨的節目物件。不合規的欄位用預設值。 */
export function normalizeProgram(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('不是節目檔');
  const list = Array.isArray(obj) ? obj : obj.screens;
  if (!Array.isArray(list)) throw new Error('節目檔裡找不到 screens（畫面清單）');
  const screens = list.map((s) => normalizeScreen(s)).filter(Boolean);
  if (!screens.length) throw new Error('節目裡沒有可用的畫面');
  return {
    format: FORMAT,
    version: VERSION,
    name: String((!Array.isArray(obj) && obj.name) || '匯入的節目').slice(0, 60),
    brightness: obj.brightness == null ? null : clampNum(obj.brightness, 1, 100, 60),
    note: obj.note ? String(obj.note).slice(0, 500) : undefined,
    screens,
  };
}

function normalizeScreen(s) {
  if (typeof s === 'string') s = { type: 'text', text: s };
  if (!s || typeof s !== 'object') return null;
  const type = s.type === 'image' ? 'image' : 'text';
  const d = defaultScreen(type);
  const base = {
    id: typeof s.id === 'string' && s.id ? s.id.slice(0, 20) : d.id,
    type,
    mode: pick(s.mode, MODES, d.mode),
    seconds: clampNum(s.seconds, 0.5, 600, d.seconds),
    speed: pick(s.speed, Object.keys(SPEEDS), d.speed),
    repeat: Math.round(clampNum(s.repeat, 1, 20, 1)),
    bg: isColor(s.bg) ? s.bg.toLowerCase() : d.bg,
  };
  if (type === 'image') {
    const src = typeof s.src === 'string' && s.src.startsWith('data:image/') ? s.src : '';
    return { ...base, src, fit: pick(s.fit, ['contain', 'cover', 'stretch'], 'contain') };
  }
  return {
    ...base,
    text: String(s.text ?? '').replace(/[\r\n]+/g, ' ').slice(0, 200),
    color: isColor(s.color) ? s.color.toLowerCase() : d.color,
    size: pick(s.size, ['large', 'medium', 'small'], d.size),
    weight: pick(s.weight, Object.keys(WEIGHTS), d.weight),
    spacing: Math.round(clampNum(s.spacing, 0, 4, 0)),
  };
}

/** 一行一個畫面的快速輸入：放得下的用靜止，放不下的自動改捲動 */
export function programFromLines(text, name = '快速輸入的節目') {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('沒有內容');
  return { format: FORMAT, version: VERSION, name, brightness: 60, screens: lines.map((t) => ({ ...defaultScreen('text'), text: t, mode: 'auto' })) };
}

// ---------- 畫圖工具 ----------
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, h);
  return c;
}
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function fontSizeFor(size, h) {
  if (size === 'medium') return Math.max(8, Math.round(h * 0.8));
  if (size === 'small') return Math.max(8, Math.round(h * 0.6));
  return h;
}

/**
 * 把一段文字畫成「只有開或關」的像素條（高 = 字幕機高度），寬度剛好包住字。
 * 回傳 { canvas, width }。不做灰階，所以每顆 LED 不是全亮就是全暗，字最清楚。
 */
export function textStrip(scr, h, fontPx) {
  const wt = WEIGHTS[scr.weight] || WEIGHTS.normal;
  const px = fontPx || fontSizeFor(scr.size, h);
  const font = `${wt.font} ${px}px ${FONT_STACK}`;
  const text = scr.text || ' ';
  const m = makeCanvas(8, 8).getContext('2d');
  m.font = font;
  if ('letterSpacing' in m) m.letterSpacing = `${scr.spacing || 0}px`;
  const metrics = m.measureText(text);
  const tw = Math.ceil(metrics.width) + 4;
  const t = makeCanvas(tw, h);
  const c = t.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#000'; c.fillRect(0, 0, tw, h);
  c.font = font;
  if ('letterSpacing' in c) c.letterSpacing = `${scr.spacing || 0}px`;
  c.fillStyle = '#fff'; c.textBaseline = 'alphabetic';
  // 用中文字「國」的實際墨水高度置中，數字和英文跟著同一條基線
  const ref = c.measureText('國');
  const asc = ref.actualBoundingBoxAscent || px * 0.88;
  const desc = ref.actualBoundingBoxDescent || px * 0.12;
  const y = Math.round((h - (asc + desc)) / 2 + asc);
  c.fillText(text, 2, y);
  const src = c.getImageData(0, 0, tw, h).data;
  // 找出有墨水的左右範圍
  let left = tw, right = -1;
  for (let x = 0; x < tw; x++) {
    for (let yy = 0; yy < h; yy++) if (src[(yy * tw + x) * 4] > wt.thr) { if (x < left) left = x; right = x; break; }
  }
  if (right < 0) { left = 0; right = Math.max(0, Math.round(px * 0.3)); } // 只有空白
  const width = right - left + 1;
  const out = makeCanvas(width, h);
  const oc = out.getContext('2d');
  const img = oc.createImageData(width, h);
  const [r, g, b] = hexRgb(scr.color);
  const [br, bgc, bb] = hexRgb(scr.bg);
  for (let yy = 0; yy < h; yy++) for (let x = 0; x < width; x++) {
    const on = src[(yy * tw + x + left) * 4] > wt.thr;
    const o = (yy * width + x) * 4;
    img.data[o] = on ? r : br; img.data[o + 1] = on ? g : bgc; img.data[o + 2] = on ? b : bb; img.data[o + 3] = 255;
  }
  oc.putImageData(img, 0, 0);
  return { canvas: out, width };
}

/** 靜止時這段文字用多大的字才放得下；放不下回傳 null */
export function fitStatic(scr, w, h) {
  const start = fontSizeFor(scr.size, h);
  const min = Math.max(8, Math.round(h * 0.55));
  for (let px = start; px >= min; px--) {
    const s = textStrip(scr, h, px);
    if (s.width <= w) return { strip: s, px, shrunk: px < start };
  }
  return null;
}

/** 這個尺寸靜止大約放幾個中文字（大字、一般粗細） */
export function capacity(w, h, size = 'large') {
  const probe = { type: 'text', text: '國', color: '#ffffff', bg: '#000000', size, weight: 'normal', spacing: 0 };
  const one = textStrip(probe, h).width;
  const two = textStrip({ ...probe, text: '國國' }, h).width;
  const per = Math.max(1, two - one);
  return Math.max(1, Math.floor((w - one) / per) + 1);
}

function imageStrip(scr, w, h, img, forScroll) {
  if (!img) {
    const c = makeCanvas(w, h); const x = c.getContext('2d');
    x.fillStyle = scr.bg; x.fillRect(0, 0, w, h);
    return { canvas: c, width: w };
  }
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  let dw, dh;
  if (forScroll) { dh = h; dw = Math.max(1, Math.round(iw * h / ih)); }
  else if (scr.fit === 'stretch') { dw = w; dh = h; }
  else {
    const s = scr.fit === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    dw = Math.max(1, Math.round(iw * s)); dh = Math.max(1, Math.round(ih * s));
  }
  const cw = forScroll ? dw : w;
  const c = makeCanvas(cw, h);
  const x = c.getContext('2d');
  x.fillStyle = scr.bg; x.fillRect(0, 0, cw, h);
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.drawImage(img, Math.round((cw - dw) / 2), Math.round((h - dh) / 2), dw, dh);
  return { canvas: c, width: cw };
}

// ---------- 畫面 → 畫格 ----------
function blankFrame(w, h, bg) {
  const c = makeCanvas(w, h); const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  return c;
}

/**
 * 一個畫面在 w×h 字幕機上的所有畫格：[{ canvas, delay(百分之一秒) }]
 * images：src → 已載入的圖片
 */
export function renderScreen(scr, w, h, images) {
  const frames = [];
  let mode = scr.mode;
  let staticStrip = null;
  if (scr.type === 'text' && mode !== 'scroll') {
    const fit = fitStatic(scr, w, h);
    if (fit) staticStrip = fit.strip;
    else if (mode === 'blink') staticStrip = textStrip(scr, h, Math.max(8, Math.round(h * 0.55)));
    else mode = 'scroll'; // 靜止放不下就自動捲動
  }
  if (mode === 'auto') mode = 'static';

  if (mode === 'scroll') {
    const strip = scr.type === 'text' ? textStrip(scr, h) : imageStrip(scr, w, h, images.get(scr.src), true);
    const sp = SPEEDS[scr.speed] || SPEEDS.normal;
    const total = strip.width + w; // 從右邊外面進來，走到左邊外面
    for (let r = 0; r < (scr.repeat || 1); r++) {
      for (let off = 0; off <= total; off += sp.step) {
        const c = blankFrame(w, h, scr.bg);
        c.getContext('2d').drawImage(strip.canvas, w - off, 0);
        frames.push({ canvas: c, delay: sp.delay });
      }
    }
    return { frames, mode };
  }

  const c = blankFrame(w, h, scr.bg);
  const strip = scr.type === 'text' ? staticStrip : imageStrip(scr, w, h, images.get(scr.src), false);
  c.getContext('2d').drawImage(strip.canvas, Math.round((w - strip.width) / 2), 0);
  const cs = Math.round(scr.seconds * 100);
  if (mode === 'blink') {
    const half = 50;
    const n = Math.max(1, Math.round(cs / (half * 2)));
    for (let i = 0; i < n; i++) {
      frames.push({ canvas: c, delay: half });
      frames.push({ canvas: blankFrame(w, h, scr.bg), delay: half });
    }
  } else {
    frames.push({ canvas: c, delay: cs });
  }
  return { frames, mode };
}

function applyTransform(canvas, w, h, transform) {
  if (!transform || transform === 'none') return canvas;
  const out = makeCanvas(w, h);
  const c = out.getContext('2d');
  c.imageSmoothingEnabled = false;
  if (transform === 'mirror') { c.translate(w, 0); c.scale(-1, 1); }
  else if (transform === 'flipv') { c.translate(0, h); c.scale(1, -1); }
  else if (transform === 'rot180') { c.translate(w, h); c.scale(-1, -1); }
  c.drawImage(canvas, 0, 0);
  return out;
}

/**
 * 整個節目（或只有某幾個畫面）在 w×h 上的畫格，相同的連續畫格會合併。
 * 回傳 [{ data: RGBA, delay }]
 */
// 動畫最多用幾種顏色。字幕機播色彩多的動畫會卡住（實測有照片的節目會卡、純文字不會）；
// 已知能在這種字幕機穩定播放的做法是整個動畫共用 16 色以內。
export const MAX_ANIM_COLORS = 16;

export function renderProgram(program, w, h, images, { transform = 'none', only = null } = {}) {
  const out = [];
  let prevKey = null;
  for (const scr of program.screens) {
    if (only && !only.includes(scr.id)) continue;
    for (const f of renderScreen(scr, w, h, images).frames) {
      const cv = applyTransform(f.canvas, w, h, transform);
      const data = cv.getContext('2d').getImageData(0, 0, w, h).data;
      const key = quickHash(data);
      if (out.length && key === prevKey && sameBytes(out[out.length - 1].data, data)) {
        out[out.length - 1].delay += f.delay;
      } else {
        out.push({ data, delay: f.delay });
        prevKey = key;
      }
    }
  }
  // 只要節目會動（超過一個畫面或有動畫），就把顏色限制在 16 色，預覽和送出一致
  if (program.screens.length > 1 || out.length > 1) limitColors(out, MAX_ANIM_COLORS);
  return out;
}

/**
 * 把所有畫格的顏色減到 max 種以內（中位切割法，依像素數加權），直接改 frames 裡的資料。
 * 顏色本來就夠少（純文字節目）時完全不動。
 */
export function limitColors(frames, max = MAX_ANIM_COLORS) {
  const counts = new Map();
  for (const f of frames) {
    const d = f.data;
    for (let i = 0; i < d.length; i += 4) {
      const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  if (counts.size <= max) return frames;
  const colors = [...counts].map(([k, n]) => ({ r: (k >> 16) & 255, g: (k >> 8) & 255, b: k & 255, n, k }));
  let boxes = [colors];
  const range = (box, ch) => { let lo = 255, hi = 0; for (const c of box) { if (c[ch] < lo) lo = c[ch]; if (c[ch] > hi) hi = c[ch]; } return hi - lo; };
  while (boxes.length < max) {
    // 挑「顏色範圍 × 像素數」最大、而且還能再切的盒子
    let best = -1, bestScore = -1;
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      const score = Math.max(range(b, 'r'), range(b, 'g'), range(b, 'b')) * Math.log2(2 + b.length);
      if (score > bestScore) { bestScore = score; best = i; }
    });
    if (best < 0) break;
    const box = boxes[best];
    const ch = ['r', 'g', 'b'].reduce((a, c) => (range(box, c) > range(box, a) ? c : a), 'r');
    box.sort((a, b) => a[ch] - b[ch]);
    const total = box.reduce((s, c) => s + c.n, 0);
    let acc = 0, cut = 1;
    for (let i = 0; i < box.length - 1; i++) { acc += box[i].n; if (acc >= total / 2) { cut = i + 1; break; } }
    boxes.splice(best, 1, box.slice(0, cut), box.slice(cut));
  }
  // 盒子裡如果有一個顏色佔一半以上（例如文字的純色、黑底），就原樣保留它；否則取平均
  const map = new Map();
  for (const b of boxes) {
    const total = b.reduce((s, c) => s + c.n, 0);
    let top = b[0];
    for (const c of b) if (c.n > top.n) top = c;
    let rep = top;
    if (top.n < total / 2) {
      let r = 0, g = 0, bl = 0, wsum = 0;
      for (const c of b) { const wgt = Math.sqrt(c.n); r += c.r * wgt; g += c.g * wgt; bl += c.b * wgt; wsum += wgt; }
      rep = { r: Math.round(r / wsum), g: Math.round(g / wsum), b: Math.round(bl / wsum) };
    }
    for (const c of b) map.set(c.k, rep);
  }
  for (const f of frames) {
    const d = f.data;
    for (let i = 0; i < d.length; i += 4) {
      const c = map.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
      d[i] = c.r; d[i + 1] = c.g; d[i + 2] = c.b;
    }
  }
  return frames;
}

function quickHash(d) { let h = 2166136261; for (let i = 0; i < d.length; i += 3) h = Math.imul(h ^ d[i], 16777619); return h; }
function sameBytes(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }

/** 載入節目裡的所有圖片 */
export async function loadImages(program, cache = new Map()) {
  await Promise.all(program.screens.filter((s) => s.type === 'image' && s.src && !cache.has(s.src)).map((s) => new Promise((res) => {
    const img = new Image();
    img.onload = () => { cache.set(s.src, img); res(); };
    img.onerror = () => res();
    img.src = s.src;
  })));
  return cache;
}

/** 使用者選的圖片先縮小再存（最長邊 512、高最多 128），節目檔才不會太大 */
export function shrinkImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 512 / img.naturalWidth, 128 / img.naturalHeight);
      const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
      const c = makeCanvas(w, h); const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('讀不到這張圖片')); };
    img.src = url;
  });
}

export function totalSeconds(frames) { return frames.reduce((s, f) => s + f.delay, 0) / 100; }
