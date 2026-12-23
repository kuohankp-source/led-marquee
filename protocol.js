// iPixel Color 字幕機藍牙協定（Web Bluetooth 版）
// 協定來源：開源專案 pypixelcolor（MIT）與 ipixel-remote（MIT）的逆向結果。
// 這個檔案只放「怎麼跟字幕機講話」，畫面怎麼畫放在 index.html。

export const NAME_PREFIX = 'LED_BLE_';

// 可能的服務與特徵 UUID（大多數機型是 fa02 寫入 / fa03 回報，少數是 ae01 / ae02）
const uuid16 = (s) => `0000${s}-0000-1000-8000-00805f9b34fb`;
export const OPTIONAL_SERVICES = [
  '000000fa-0000-1000-8000-00805f9b34fb',
  uuid16('fa00'), uuid16('fa01'), uuid16('fa02'), uuid16('fa03'),
  uuid16('ae00'), uuid16('ae01'), uuid16('ae02'), uuid16('ae10'), uuid16('ae30'),
];
const WRITE_IDS = ['fa02', 'ae01'];
const NOTIFY_IDS = ['fa03', 'ae02'];

// 型號代碼 → 像素尺寸（寬 × 高）。對照表以外的代碼要手動填尺寸。
export const TYPE_SIZE = {
  128: [64, 64], 129: [32, 32], 130: [32, 16], 131: [64, 16], 132: [96, 16],
  133: [64, 20], 134: [128, 32], 135: [144, 16], 136: [192, 16], 137: [48, 24],
  138: [64, 32], 139: [96, 32], 140: [128, 32], 141: [96, 32], 142: [160, 32],
  143: [192, 32], 144: [256, 32], 145: [320, 32], 146: [384, 32], 147: [448, 32],
};

const CHUNK = 244;          // 每次藍牙寫入的大小
const WINDOW = 12 * 1024;   // 每段大資料的大小，送完一段要等字幕機回覆

// ---------- CRC32 ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---------- PNG（24 位元 RGB、無透明，字幕機吃這種最穩） ----------
function pngChunk(type, data) {
  const len = data ? data.length : 0;
  const buf = new Uint8Array(12 + len);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, len);
  for (let i = 0; i < 4; i++) buf[4 + i] = type.charCodeAt(i);
  if (data) buf.set(data, 8);
  dv.setUint32(8 + len, crc32(buf.subarray(4, 8 + len)));
  return buf;
}
async function zlibDeflate(raw) {
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
/** rgba: Uint8ClampedArray（canvas getImageData 的 data），回傳 PNG 檔案位元組 */
export async function encodePNG(rgba, w, h) {
  const raw = new Uint8Array(h * (1 + w * 3));
  let p = 0;
  for (let y = 0; y < h; y++) {
    raw[p++] = 0; // 不做濾波
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      raw[p++] = rgba[i]; raw[p++] = rgba[i + 1]; raw[p++] = rgba[i + 2];
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = 2; // 8 位元、RGB
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', await zlibDeflate(raw)),
    pngChunk('IEND', null),
  ];
  const out = new Uint8Array(parts.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of parts) { out.set(a, o); o += a.length; }
  return out;
}

// ---------- 封包 ----------
const le16 = (n) => [n & 0xff, (n >> 8) & 0xff];
const le32 = (n) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

/** 把整個 PNG（kind='png'）或 GIF（kind='gif'）切成要送的段落。slot 0 = 只顯示、不存到節目格。 */
export function buildFileWindows(fileBytes, kind = 'png', slot = 0) {
  const size = le32(fileBytes.length);
  const crc = le32(crc32(fileBytes));
  const out = [];
  for (let pos = 0, idx = 0; pos < fileBytes.length; pos += WINDOW, idx++) {
    const part = fileBytes.subarray(pos, Math.min(pos + WINDOW, fileBytes.length));
    const opt = idx === 0 ? 0x00 : 0x02;
    const head = kind === 'gif'
      ? [0x03, 0x00, opt, ...size, ...crc, 0x02, slot]
      : [0x02, 0x00, opt, ...size, ...crc, 0x00, slot];
    const frameLen = head.length + part.length;
    const msg = new Uint8Array(2 + frameLen);
    msg.set(le16(frameLen + 2), 0);
    msg.set(head, 2);
    msg.set(part, 2 + head.length);
    out.push(msg);
  }
  return out;
}

export function cmdDeviceInfo(d = new Date()) {
  return new Uint8Array([8, 0, 1, 0x80, d.getHours(), d.getMinutes(), d.getSeconds(), 0]);
}
export const cmdFirmware = () => new Uint8Array([4, 0, 5, 0x80]);
/** 節目格（字幕機自己的記憶體，斷電後還在）：1–10。0 = 只顯示、不存。 */
export const SLOT_MIN = 1, SLOT_MAX = 10;
const checkSlot = (n) => {
  n = Number(n);
  if (!Number.isInteger(n) || n < SLOT_MIN || n > SLOT_MAX) throw new Error(`節目格要是 ${SLOT_MIN}–${SLOT_MAX}`);
  return n;
};
/** 切換顯示某個節目格（pypixelcolor show_slot） */
export const cmdShowSlot = (n) => new Uint8Array([7, 0, 8, 0x80, 1, 0, checkSlot(n)]);
/** 刪除某個節目格（pypixelcolor delete），只刪這一格，不動設定 */
export const cmdDeleteSlot = (n) => new Uint8Array([7, 0, 2, 1, 1, 0, checkSlot(n)]);
export { checkSlot };
/** 亮度 1–100（字幕機本身的設定，會一直保留） */
export const cmdBrightness = (level) => new Uint8Array([5, 0, 4, 0x80, Math.max(1, Math.min(100, Math.round(level)))]);

// ---------- 一台字幕機的連線 ----------
const shortId = (u) => (u.length > 8 ? u.slice(4, 8) : u).toLowerCase();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Panel {
  constructor(device, log = () => {}) {
    this.device = device;
    this.name = device.name || '(沒有名稱)';
    this.log = (m) => log(`[${this.name}] ${m}`);
    this.typeCode = null;
    this.width = null;
    this.height = null;
    this.firmware = null;
    this._ack = null;
    this._waitFor = null;
    this._queue = Promise.resolve();
    this.onDisconnect = null;
    this.fast = false; // true = 分包不等逐包回應（較快），每 12KB 仍會等字幕機回覆
    device.addEventListener('gattserverdisconnected', () => {
      this.log('連線中斷');
      if (this.onDisconnect) this.onDisconnect(this);
    });
  }

  get connected() { return !!(this.device.gatt && this.device.gatt.connected); }

  async connect() {
    this.log('連線中…');
    const server = await this.device.gatt.connect();
    await sleep(600);
    const services = await server.getPrimaryServices();
    let w = null, n = null;
    for (const s of services) {
      let chars;
      try { chars = await s.getCharacteristics(); } catch { continue; }
      let cw = null, cn = null;
      for (const c of chars) {
        const id = shortId(c.uuid);
        if (WRITE_IDS.includes(id)) cw = c;
        if (NOTIFY_IDS.includes(id)) cn = c;
      }
      if (cw && cn) { w = cw; n = cn; if (['fa00', '00fa'].includes(shortId(s.uuid))) break; }
    }
    if (!w || !n) throw new Error('找不到字幕機的寫入/回報通道，可能是不同協定的機型');
    this.writeChar = w;
    this.notifyChar = n;
    this.log(`通道：寫入 ${shortId(w.uuid)}、回報 ${shortId(n.uuid)}`);
    n.addEventListener('characteristicvaluechanged', (e) => this._onNotify(e));
    await n.startNotifications();
    await this.queryInfo();
  }

  disconnect() { if (this.connected) this.device.gatt.disconnect(); }

  _onNotify(e) {
    const v = new Uint8Array(e.target.value.buffer.slice(e.target.value.byteOffset, e.target.value.byteOffset + e.target.value.byteLength));
    const hex = [...v].map((b) => b.toString(16).padStart(2, '0')).join(' ');
    if (this._waitFor && this._waitFor.match(v)) {
      const r = this._waitFor.resolve; this._waitFor = null; r(v); return;
    }
    if (v.length >= 5 && v[0] === 0x05 && [0, 1, 3].includes(v[4])) {
      if (this._ack) { const r = this._ack; this._ack = null; r(v); }
      return;
    }
    this.log(`收到 ${hex}`);
  }

  _enqueue(fn) {
    const run = this._queue.then(fn, fn);
    this._queue = run.catch(() => {});
    return run;
  }

  async _write(bytes) {
    const p = this.writeChar.properties;
    if (p.write && !(this.fast && p.writeWithoutResponse)) await this.writeChar.writeValueWithResponse(bytes);
    else { await this.writeChar.writeValueWithoutResponse(bytes); await sleep(this.fast ? 8 : 20); }
  }

  _expect(match, ms) {
    return new Promise((resolve) => {
      const t = setTimeout(() => { this._waitFor = null; resolve(null); }, ms);
      this._waitFor = { match, resolve: (v) => { clearTimeout(t); resolve(v); } };
    });
  }

  _expectAck(ms) {
    return new Promise((resolve) => {
      const t = setTimeout(() => { this._ack = null; resolve(null); }, ms);
      this._ack = (v) => { clearTimeout(t); resolve(v); };
    });
  }

  /** 查詢型號與尺寸（這個指令也會把字幕機的時鐘對成手機時間，iPixel 連線時也會這樣做） */
  queryInfo() {
    return this._enqueue(async () => {
      const wait = this._expect((v) => v.length >= 5 && v[2] === 0x01 && v[3] === 0x80, 4000);
      await this._write(cmdDeviceInfo());
      const r = await wait;
      if (!r) { this.log('查詢型號沒有回應，請手動填尺寸'); return; }
      this.typeCode = r[4];
      const size = TYPE_SIZE[r[4]];
      if (size) { [this.width, this.height] = size; this.log(`型號代碼 ${r[4]}，尺寸 ${size[0]}×${size[1]}`); }
      else this.log(`型號代碼 ${r[4]} 不在對照表，請手動填尺寸`);

      const wait2 = this._expect((v) => v.length >= 8 && v[2] === 0x05 && v[3] === 0x80, 3000);
      await this._write(cmdFirmware());
      const f = await wait2;
      if (f) this.firmware = `${f[4]}.${String(f[5]).padStart(2, '0')} / ${f[6]}.${String(f[7]).padStart(2, '0')}`;
    });
  }

  /** 傳一個 PNG 或 GIF 檔，回傳花了幾毫秒。onProgress(已送 bytes, 總 bytes) */
  sendFile(fileBytes, kind = 'png', slot = 0, onProgress = null) {
    return this._enqueue(async () => {
      const t0 = performance.now();
      const windows = buildFileWindows(fileBytes, kind, slot);
      const total = windows.reduce((s, m) => s + m.length, 0);
      let sent = 0;
      for (let i = 0; i < windows.length; i++) {
        const ack = this._expectAck(10000);
        const msg = windows[i];
        for (let o = 0; o < msg.length; o += CHUNK) {
          const part = msg.subarray(o, o + CHUNK);
          await this._write(part);
          sent += part.length;
          if (onProgress) onProgress(sent, total);
        }
        const r = await ack;
        if (!r) throw new Error(`第 ${i + 1} 段沒有收到字幕機回覆`);
      }
      return performance.now() - t0;
    });
  }

  /** 把 PNG / GIF 存進節目格 1–10（斷電後還在）。跟 sendFile 一樣的封包，只差最後一個 byte。 */
  saveFile(fileBytes, kind, slot, onProgress = null) {
    return this.sendFile(fileBytes, kind, checkSlot(slot), onProgress);
  }

  /** 送一個短指令（例如亮度）。字幕機有回覆就回傳 true */
  sendCommand(bytes) {
    return this._enqueue(async () => {
      const ack = this._expectAck(2500);
      await this._write(bytes);
      return !!(await ack);
    });
  }
}
