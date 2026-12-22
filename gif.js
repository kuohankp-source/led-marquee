// 小型 GIF89a 編碼器：把多張 RGBA 畫格做成會一直重播的動畫 GIF。
// 所有畫格共用一個調色盤（最多 256 色），顏色太多時自動降低色階。

function buildPalette(frames, exactOnly = false) {
  // 從所有畫格收集顏色；超過 256 色就逐步降低每個色版的位元數
  const shifts = [[0, 0, 0], [3, 3, 3], [4, 4, 4], [4, 4, 5], [5, 5, 5], [5, 5, 6]];
  for (const [sr, sg, sb] of (exactOnly ? shifts.slice(0, 1) : shifts)) {
    const map = new Map();
    let ok = true;
    for (const f of frames) {
      const d = f.data;
      for (let i = 0; i < d.length; i += 4) {
        const key = ((d[i] >> sr) << 16) | ((d[i + 1] >> sg) << 8) | (d[i + 2] >> sb);
        if (!map.has(key)) {
          if (map.size >= 256) { ok = false; break; }
          map.set(key, map.size);
        }
      }
      if (!ok) break;
    }
    if (!ok) continue;
    const colors = [];
    for (const key of map.keys()) {
      const r = ((key >> 16) & 0xff) << sr, g = ((key >> 8) & 0xff) << sg, b = (key & 0xff) << sb;
      // 降色階時把顏色放回原本範圍的中間，避免整體偏暗
      const fix = (v, s) => (s ? Math.min(255, v + (1 << (s - 1))) : v);
      colors.push([fix(r, sr), fix(g, sg), fix(b, sb)]);
    }
    return { map, colors, shift: [sr, sg, sb] };
  }
  // 理論上 3-3-2 一定在 256 色內，走不到這裡
  throw new Error('顏色太多，無法做成 GIF');
}

function indexFrame(data, pal) {
  const [sr, sg, sb] = pal.shift;
  const out = new Uint8Array(data.length / 4);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    out[p] = pal.map.get(((data[i] >> sr) << 16) | ((data[i + 1] >> sg) << 8) | (data[i + 2] >> sb));
  }
  return out;
}

class ByteWriter {
  constructor() { this.buf = new Uint8Array(4096); this.len = 0; }
  byte(b) {
    if (this.len >= this.buf.length) { const n = new Uint8Array(this.buf.length * 2); n.set(this.buf); this.buf = n; }
    this.buf[this.len++] = b & 0xff;
  }
  bytes(arr) { for (const b of arr) this.byte(b); }
  u16(n) { this.byte(n); this.byte(n >> 8); }
  str(s) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); }
  result() { return this.buf.slice(0, this.len); }
}

// LZW 壓縮（與 omggif 相同的做法）
function lzw(w, minCodeSize, indices) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let nextCode = eoiCode + 1;
  let curSize = minCodeSize + 1;
  let table = new Map();
  let cur = 0, curBits = 0;
  const block = [];
  const flushBlock = () => { if (block.length) { w.byte(block.length); w.bytes(block); block.length = 0; } };
  const emit = (code) => {
    cur |= code << curBits;
    curBits += curSize;
    while (curBits >= 8) {
      block.push(cur & 0xff);
      if (block.length === 255) flushBlock();
      cur >>>= 8; curBits -= 8;
    }
  };

  w.byte(minCodeSize);
  emit(clearCode);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (nextCode === 4096) {
      emit(clearCode);
      nextCode = eoiCode + 1;
      curSize = minCodeSize + 1;
      table = new Map();
    } else {
      if (nextCode >= (1 << curSize)) curSize++;
      table.set(key, nextCode++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoiCode);
  if (curBits > 0) { block.push(cur & 0xff); if (block.length === 255) flushBlock(); }
  flushBlock();
  w.byte(0);
}

/**
 * frames: [{ data: RGBA 位元組, delay: 停留時間（百分之一秒） }]
 * 回傳 GIF 檔案位元組（無限重播）
 */
export function encodeGIF(frames, w, h) {
  // 先試所有畫格共用一個精確調色盤；放不下（例如照片）就每格各帶自己的調色盤
  let global = null;
  try { global = buildPalette(frames, true); } catch { global = null; }

  const out = new ByteWriter();
  out.str('GIF89a');
  out.u16(w); out.u16(h);
  if (global) {
    const { n } = tableInfo(global);
    out.byte(0xf0 | n); out.byte(0); out.byte(0);
    writeTable(out, global);
  } else {
    out.byte(0x70); out.byte(0); out.byte(0);
  }
  // 無限重播
  out.bytes([0x21, 0xff, 0x0b]); out.str('NETSCAPE2.0'); out.bytes([0x03, 0x01, 0x00, 0x00, 0x00]);

  for (const f of frames) {
    const delay = Math.max(2, Math.min(65535, Math.round(f.delay)));
    out.bytes([0x21, 0xf9, 0x04, 0x04]); out.u16(delay); out.bytes([0x00, 0x00]);
    out.byte(0x2c); out.u16(0); out.u16(0); out.u16(w); out.u16(h);
    let pal = global;
    if (global) out.byte(0);
    else {
      pal = buildPalette([f]);
      out.byte(0x80 | tableInfo(pal).n);
      writeTable(out, pal);
    }
    lzw(out, tableInfo(pal).minCodeSize, indexFrame(f.data, pal));
  }
  out.byte(0x3b);
  return out.result();
}

function tableInfo(pal) {
  let n = 0; // 調色盤大小 = 2^(n+1)
  while ((1 << (n + 1)) < pal.colors.length) n++;
  return { n, size: 1 << (n + 1), minCodeSize: Math.max(2, n + 1) };
}

function writeTable(out, pal) {
  const { size } = tableInfo(pal);
  for (let i = 0; i < size; i++) {
    const c = pal.colors[i] || [0, 0, 0];
    out.byte(c[0]); out.byte(c[1]); out.byte(c[2]);
  }
}
