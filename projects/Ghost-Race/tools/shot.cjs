'use strict';
// Draws with the app kit's own canvas on the PC and writes a PNG.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const kit = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime');
const { Recorder, play } = require(path.join(kit, 'record'));
const { Canvas } = require(path.join(kit, 'canvas'));
// The part of the drawing the driver sees: where the head unit's renderer shows the app over the whole screen, and
// where the app draws its picture itself.
const FULL = { x: 11, y: 25, w: 1577, h: 545 };
const SMALL = { x: 0, y: 38, w: 1600, h: 482 };
// (the head unit's Node 8 knows no `recursive`)
function folder(dir) { if (!fs.existsSync(dir)) { folder(path.dirname(dir)); fs.mkdirSync(dir); } }
// tabs: { names, on, badges } puts the kit's header above the page and gives the whole screen, 1920 x 720.
function shot(file, area, draw, tabs) {
  const r = new Recorder(1600, 520);
  r.own = area === FULL;
  draw(r);
  const cv = new Canvas(1600, area === FULL ? 570 : 520);
  cv.clear('#000000');
  play(r.words(), cv);
  folder(path.dirname(file));
  fs.writeFileSync(file, png(tabs && area === FULL ? whole(cv, tabs) : cv));
  return r;
}
// A PNG of an opaque canvas, packed tighter than the kit's own: these go into the repository.
const CRC = new Int32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function chunk(name, data) {
  const out = Buffer.alloc(data.length + 12); let c = -1;
  out.writeUInt32BE(data.length, 0); out.write(name, 4, 'latin1'); data.copy(out, 8);
  for (let i = 4; i < data.length + 8; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  out.writeUInt32BE((c ^ -1) >>> 0, data.length + 8);
  return out;
}
function png(cv) {
  const w = cv.w, h = cv.h, line = w * 3, d = cv.d, rows = [];
  let up = Buffer.alloc(line);
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(line); for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) row[x * 3 + k] = d[(y * w + x) * 4 + k];
    let best = null, least = Infinity;
    for (let f = 0; f < 3; f++) {                          // as it is, less the pixel before, less the one above
      const o = Buffer.alloc(line + 1); o[0] = f; let sum = 0;
      for (let i = 0; i < line; i++) { const v = (row[i] - (f === 1 ? (i > 2 ? row[i - 3] : 0) : f === 2 ? up[i] : 0)) & 255; o[i + 1] = v; sum += v < 128 ? v : 256 - v; }
      if (sum < least) { least = sum; best = o; }
    }
    rows.push(best); up = row;
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// Where the head unit shows the page: 1.164 times as large, 71 to the right and 51 down.
const SCALE = 1.164, OX = 71, OY = 51;
function whole(page, tabs) {
  const G = require(path.join(kit, 'gauges')), { HMI, FULL: F } = require(path.join(kit, 'display')), theme = require(path.join(kit, 'themes')).theme('m');
  const head = new Recorder(1920, 720), end = G.header(head, Object.assign({}, theme, { bg: HMI.headBg }), HMI.left, 0, HMI.status.x - HMI.left, F.headH, 'Ghost Race', tabs.names, tabs.on, tabs.badges, true, true);
  if (end > HMI.status.x) throw new Error('the tabs reach under the status icons: ' + end + ' of ' + HMI.status.x);
  const out = new Canvas(1920, 720), a = page.d, b = out.d;
  out.clear('#000000');
  for (let y = F.headH; y < 720; y++) {
    const v = Math.min(page.h - 1.001, Math.max(0, (y + 0.5 - OY) / SCALE - 0.5)), y0 = Math.floor(v), fy = v - y0;
    for (let x = HMI.left; x < 1920; x++) {
      const u = Math.min(page.w - 1.001, Math.max(0, (x + 0.5 - OX) / SCALE - 0.5)), x0 = Math.floor(u), fx = u - x0, i = (y0 * page.w + x0) * 4, j = i + page.w * 4, o = (y * 1920 + x) * 4;
      for (let k = 0; k < 3; k++) b[o + k] = (a[i + k] * (1 - fx) + a[i + 4 + k] * fx) * (1 - fy) + (a[j + k] * (1 - fx) + a[j + 4 + k] * fx) * fy;
      b[o + 3] = 255;
    }
  }
  play(head.words(), out);
  return out;
}
module.exports = { shot, png, Recorder, FULL, SMALL };
