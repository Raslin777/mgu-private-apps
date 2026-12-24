'use strict';
/**
 * Splits Crystal Deck's picture into glass and landscape, for Crystal Deck Nav.
 *
 *   node tools/crystal_deck_nav/make_glass.js [folder for check pictures]
 *
 * Reads   apps/cluster_3d/crystal_deck_plate.wad   the traced scene, valley and all
 * Writes  apps/cluster_3d/crystal_nav_glass.wad    the light of the glass alone, same encoding
 *         apps/cluster_3d/crystal_nav_clear.wad    in alpha: how much of what is behind shows through
 *
 * The panel blends in display values: shown = glass + clear * behind. The traced
 * picture holds one landscape only, so what the glass lets through cannot be
 * measured. It is set here by hand for each kind of glass, and the old landscape
 * is taken out as a smooth estimate. Tracing the glass over two backgrounds would
 * give both exactly.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const ETC2 = require('../etc2_mips');
const { encode } = require('./etc2_encode');

const APP = path.join(__dirname, '..', '..', 'apps', 'cluster_3d');
const W = 1920, H = 648, N = W * H;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lin = (v) => Math.pow(Math.max(0, v), 2.2), show = (v) => Math.pow(clamp(v, 0, 1), 1 / 2.2);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---- the traced picture ----------------------------------------------------
const packed = zlib.inflateSync(fs.readFileSync(path.join(APP, 'crystal_deck_plate.wad')));
function unpack(data) {
  const d = ETC2.levels(data, W, H, false, false)[0].data, out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const y = d[i * 4 + 3] / 255, co = (d[i * 4] / 255 - 0.50196) * 0.6, cg = (d[i * 4 + 1] / 255 - 0.50196) * 0.6;
    out[i * 3] = clamp(y - cg + co, 0, 1); out[i * 3 + 1] = clamp(y + cg, 0, 1); out[i * 3 + 2] = clamp(y - cg - co, 0, 1);
  }
  return out;
}
const old = unpack(packed);
// The painted route ran under the console's upper edge and left its light there.
for (let y = 566; y < 584; y++) for (let x = 868; x < 1052; x++) for (let k = 0; k < 3; k++) {
  old[(y * W + x) * 3 + k] = old[(y * W + (x < 960 ? 867 - (x - 868) % 60 : 1052 + (1051 - x) % 60)) * 3 + k];
}
// A hill of the old valley shows inside the gear cube, behind the figure.
for (let y = 454; y < 550; y++) for (let k = 0; k < 3; k++) {
  let mean = 0;
  for (let x = 590; x < 678; x++) mean += old[(y * W + x) * 3 + k] / 88;
  for (let x = 590; x < 678; x++) { const at = (y * W + x) * 3 + k, t = Math.min(1, (x - 589) / 10, (678 - x) / 10, (y - 453) / 10, (550 - y) / 10); old[at] += (mean - old[at]) * t; }
}

// ---- shapes ----------------------------------------------------------------
// Coverage of a polygon, 4 x 4 samples a pixel.
function cover(polys) {
  const out = new Float32Array(N);
  polys.forEach((p) => {
    const ys = p.map((q) => q[1]), y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(H, Math.ceil(Math.max(...ys)));
    for (let y = y0; y < y1; y++) for (let s = 0; s < 4; s++) {
      const sy = y + (s + 0.5) / 4, cut = [];
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        if ((a[1] <= sy) !== (b[1] <= sy)) cut.push(a[0] + (b[0] - a[0]) * (sy - a[1]) / (b[1] - a[1]));
      }
      cut.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cut.length; k += 2) {
        const a = clamp(cut[k], 0, W), b = clamp(cut[k + 1], 0, W);
        for (let x = Math.floor(a); x < b; x++) out[y * W + x] += Math.max(0, Math.min(b, x + 1) - Math.max(a, x)) / 4;
      }
    }
  });
  for (let i = 0; i < N; i++) out[i] = Math.min(1, out[i]);
  return out;
}
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
function soften(a, sigma, channels) {
  const c = channels || 1, r = Math.ceil(sigma * 3), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { k.push(Math.exp(-i * i / 2 / sigma / sigma)); sum += k[k.length - 1]; }
  const t = new Float32Array(a.length), o = new Float32Array(a.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let q = 0; q < c; q++) {
    let v = 0;
    for (let i = -r; i <= r; i++) v += a[(y * W + clamp(x + i, 0, W - 1)) * c + q] * k[i + r];
    t[(y * W + x) * c + q] = v / sum;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let q = 0; q < c; q++) {
    let v = 0;
    for (let i = -r; i <= r; i++) v += t[(clamp(y + i, 0, H - 1) * W + x) * c + q] * k[i + r];
    o[(y * W + x) * c + q] = v / sum;
  }
  return o;
}
// Front edge of the upper deck, from tools/crystal_deck/backdrop.py. The glass is 17.5 px thick there.
const EDGE = [[-10, 289.5], [28, 289.5], [382.5, 289.5], [407.5, 268], [442.5, 247], [507, 223], [582, 206.7], [657, 196.3], [722, 191.7], [748, 194], [772, 208], [793, 232], [814, 246.5], [842, 250],
  [1078, 250], [1106, 246.5], [1127, 232], [1148, 208], [1172, 194], [1198, 191.7], [1257, 198.7], [1326, 212.4], [1396, 230.4], [1465.5, 254.6], [1512, 278.8], [1537, 289.5], [1893, 289.5], [1930, 289.5]];
const land = cover([EDGE.map((p) => [p[0], p[1] + 17.5]).concat([[1930, 700], [-10, 700]])]);
const pane = soften(cover([box(455, 487, 563, 562), box(1198, 464, 1527, 536), [[27, 440], [264, 440], [322, 536], [80, 536]], [[566, 631], [1346, 631], [1204, 577], [709, 577]]]), 1.2);
const solid = soften(cover([[[103, 473], [226, 471], [264, 549], [236, 566], [140, 566]], [[567, 451], [585, 433.5], [698, 433.5], [698, 557], [683, 573], [568, 573]],
  [[1664, 458], [1853, 458], [1894, 481], [1894, 491], [1696, 493], [1664, 465]], [[1664, 529], [1853, 529], [1894, 552], [1894, 562], [1696, 564], [1664, 536]]]), 1);
const shelf = soften(cover([[[13, 587], [85, 535], [353, 535], [353, 547], [283, 600], [13, 600]], [[334, 588], [406, 536], [746, 536], [746, 548], [714, 601], [334, 601]],
  [[1165, 536], [1534, 536], [1580, 589], [1580, 602], [1196, 602], [1165, 548]], [[1562, 536], [1840, 536], [1904, 587], [1904, 600], [1634, 600], [1562, 548]]]), 0.8);
// Lit outlines of the upright panes keep their light in full.
function stroke(points, w) {
  return points.slice(1).map((b, i) => {
    const a = points[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), x = (b[1] - a[1]) / d * w, y = (a[0] - b[0]) / d * w;
    return [[a[0] - x, a[1] - y], [a[0] + x, a[1] + y], [b[0] + x, b[1] + y], [b[0] - x, b[1] - y]];
  });
}
const ring = (x0, y0, x1, y1, r) => [[x0 + r, y0], [x1 - r, y0], [x1 - 2, y0 + 2], [x1, y0 + r], [x1, y1 - r], [x1 - 2, y1 - 2], [x1 - r, y1], [x0 + r, y1], [x0 + 2, y1 - 2], [x0, y1 - r], [x0, y0 + r], [x0 + 2, y0 + 2], [x0 + r, y0]];
const rim = soften(cover([].concat(stroke(ring(452.5, 484, 566, 565, 7), 1.5), stroke(ring(1195, 461, 1530, 567.5, 7), 1.5),
  stroke([[75, 545], [21, 437], [270, 437], [280, 440], [288, 452], [332, 545]], 1.5),
  stroke([[556.5, 632.7], [709.5, 574.5], [1204.5, 574.5], [1356, 632.7], [556.5, 632.7]], 1.2))), 0.6);

// ---- the valley's own light, row by row, where no glass stands before it ---
const free = [];
for (let x = 420; x < 860; x += 3) free.push(x);
for (let x = 1060; x < 1500; x += 3) free.push(x);
const row = [];
for (let y = 0; y < H; y++) row.push([0, 1, 2].map((k) => lin(free.map((x) => old[(y * W + x) * 3 + k]).sort((a, b) => a - b)[Math.floor(free.length * 0.42)])));
const valley = row.map((_, y) => [0, 1, 2].map((k) => {
  let s = 0;
  for (let j = -14; j <= 14; j++) s += row[clamp(y + j, 312, 430)][k];
  return s / 29;
}));

// ---- glass and clearness ---------------------------------------------------
// The map's ground, as crystal_nav_gl.js NAV_BG paints it. The split is exact for it.
const { groundAt } = require(path.join(APP, 'crystal_nav'));
const blurred = soften(old, 16, 3);
const glass = Float32Array.from(old), clear = new Float32Array(N);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, frame = ss(66, 84, x + 0.5) * ss(66, 84, W - x - 0.5), here = land[i] * frame;
  if (here < 0.002) continue;
  const side = Math.min(ss(70, 470, x), ss(70, 430, W - x)), foot = 1 - ss(540, 592, y), haze = (1 - 0.45 * ss(330, 600, y)) * (1 - side) * 0.8;
  const ground = groundAt(y + 0.5);
  let through = 0;
  const light = [0, 1, 2].map((k) => {
    const o = lin(old[i * 3 + k]), was = lin(blurred[i * 3 + k]), est = valley[y][k] * (0.3 + 0.7 * side) * foot;
    // open air: side haze and the fade above the console, as in backdrop.py
    let pass = (0.16 + 0.84 * side) * foot, own = lin([31, 45, 54][k] / 255) * haze * foot + lin([5, 8, 11][k] / 255) * (1 - foot);
    const lay = (weight, l, p) => { own += (l + own * p - own) * weight; pass += (pass * p - pass) * weight; };
    lay(shelf[i], Math.max(0, o - est * 0.30) * 0.95, 0.34);
    lay(pane[i] * (1 - rim[i]), Math.max(0, was - est * 0.50) * 0.85, 0.52);
    lay(solid[i], o * 0.88, 0.14);
    if (rim[i] > 0) own += Math.max(0, o - own - pass * lin(ground[k])) * rim[i];
    own = o * (1 - here) + own * here; pass *= here;
    // from light to display values, exact on the ground
    const dark = show(own), lit = show(own + pass * lin(ground[k]));
    through += clamp((lit - dark) / ground[k], 0, 1) * [0.3, 0.5, 0.2][k];
    return own;
  });
  clear[i] = through;
  for (let k = 0; k < 3; k++) {
    // one clearness for three colours: the rest of the difference goes to the glass
    const o = lin(old[i * 3 + k]);
    const target = light[k];
    glass[i * 3 + k] = through > 0.98 && target < 1e-5 ? 0 : show(Math.min(target, Math.max(o, target)));
  }
}

// ---- pack ------------------------------------------------------------------
const rgba = new Uint8Array(N * 4), alpha = new Uint8Array(N * 4);
const c8 = (c) => clamp(Math.round(c / 0.6 * 255 + 128), 0, 255);
for (let i = 0; i < N; i++) {
  const r = glass[i * 3], g = glass[i * 3 + 1], b = glass[i * 3 + 2];
  rgba[i * 4] = c8((r - b) / 2); rgba[i * 4 + 1] = c8((2 * g - r - b) / 4);
  rgba[i * 4 + 2] = (rgba[i * 4] + rgba[i * 4 + 1]) >> 1;
  rgba[i * 4 + 3] = clamp(Math.round((r + 2 * g + b) / 4 * 255), 0, 255);
  alpha[i * 4 + 3] = Math.round(clear[i] * 255);
}
// Blocks the split did not touch keep the traced picture's own bytes.
const touched = (x, y) => { for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (land[(y + j) * W + x + i] > 0.002) return true; return false; };
const a = Uint8Array.from(packed), b = new Uint8Array(N);
console.log('blocks encoded:', encode(rgba, W, H, a, touched), '+', encode(alpha, W, H, b), 'of', N / 16);
const back = unpack(a), seen = ETC2.levels(b, W, H, false, false)[0].data;
let e = 0, ec = 0, worst = 0;
for (let i = 0; i < N; i++) {
  for (let k = 0; k < 3; k++) { const d = back[i * 3 + k] - glass[i * 3 + k]; e += d * d; worst = Math.max(worst, Math.abs(d)); }
  const d = (seen[i * 4 + 3] - alpha[i * 4 + 3]) / 255; ec += d * d;
}
console.log('glass %s dB, worst %s levels; clear %s dB', (-10 * Math.log10(e / N / 3)).toFixed(1), Math.round(worst * 255), (-10 * Math.log10(ec / N + 1e-12)).toFixed(1));
for (const [name, data] of [['crystal_nav_glass.wad', a], ['crystal_nav_clear.wad', b]]) {
  const out = zlib.deflateSync(Buffer.from(data), { level: 9 });
  fs.writeFileSync(path.join(APP, name), out);
  console.log(name, data.length, 'bytes,', out.length, 'packed');
}
if (process.argv[2]) {
  // raw pictures to look at: ffmpeg -f rawvideo -pix_fmt rgb24 -s 1920x648 -i glass.rgb glass.png
  const raw = Buffer.alloc(N * 3), one = Buffer.alloc(N * 3);
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) { raw[i * 3 + k] = clamp(back[i * 3 + k] * 255 + 0.5, 0, 255); one[i * 3 + k] = seen[i * 4 + 3]; }
  fs.writeFileSync(path.join(process.argv[2], 'glass.rgb'), raw);
  fs.writeFileSync(path.join(process.argv[2], 'clear.rgb'), one);
}
if (process.env.ROWS) for (let y = 196; y < 600; y += 24) console.log(y, valley[y].map((v) => (show(v * 0.62) * 255).toFixed(1)).join(' '));
