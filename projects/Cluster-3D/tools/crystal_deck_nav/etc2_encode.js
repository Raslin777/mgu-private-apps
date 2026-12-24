'use strict';
// ETC2 RGBA (EAC alpha) encoder: the modes and choices of tools/crystal/etc2.c,
// for a PC without a C compiler. Individual, differential and planar blocks.
const EAC = [[-3, -6, -9, -15, 2, 5, 8, 14], [-3, -7, -10, -13, 2, 6, 9, 12], [-2, -5, -8, -13, 1, 4, 7, 12],
  [-2, -4, -6, -13, 1, 3, 5, 12], [-3, -6, -8, -12, 2, 5, 7, 11], [-3, -7, -9, -11, 2, 6, 8, 10],
  [-4, -7, -8, -11, 3, 6, 7, 10], [-3, -5, -8, -11, 2, 4, 7, 10], [-2, -6, -8, -10, 1, 5, 7, 9],
  [-2, -5, -8, -10, 1, 4, 7, 9], [-2, -4, -8, -10, 1, 3, 7, 9], [-2, -5, -7, -10, 1, 4, 6, 9],
  [-3, -4, -7, -10, 2, 3, 6, 9], [-1, -2, -3, -10, 0, 1, 2, 9], [-4, -6, -8, -9, 3, 5, 7, 8], [-3, -5, -7, -9, 2, 4, 6, 8]];
const ETC = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
const HALVES = [[[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]], [[0, 1, 4, 5, 8, 9, 12, 13], [2, 3, 6, 7, 10, 11, 14, 15]]];
const c8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
const ex5 = (v) => (v << 3) | (v >> 2), ex6 = (v) => (v << 2) | (v >> 4), ex7 = (v) => (v << 1) | (v >> 6);

// Pixels run down the columns: i = x * 4 + y.
function alphaBlock(a, out, at) {
  let lo = 255, hi = 0;
  for (let i = 0; i < 16; i++) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; }
  let best = Infinity, bb = lo, bt = 13, bm = 1;
  if (lo !== hi) for (let t = 0; t < 16 && best; t++) {
    const span = EAC[t][7] - EAC[t][3], guess = Math.floor((hi - lo + (span >> 1)) / span);
    for (let m = Math.max(1, guess - 1); m <= Math.min(15, guess + 1) && best; m++) {
      const mid = lo - EAC[t][3] * m, top = hi - EAC[t][7] * m;
      const from = Math.max(0, Math.min(mid, top) - m - 1), to = Math.min(255, Math.max(mid, top) + m + 1);
      const v = new Int32Array(8);
      for (let b = from; b <= to; b++) {
        let e = 0;
        for (let k = 0; k < 8; k++) v[k] = c8(b + EAC[t][k] * m);
        for (let i = 0; i < 16 && e < best; i++) {
          let c = 1e9;
          for (let k = 0; k < 8; k++) { const d = v[k] - a[i]; if (d * d < c) c = d * d; }
          e += c;
        }
        if (e < best) { best = e; bb = b; bt = t; bm = m; if (!e) break; }
      }
    }
  }
  out[at] = bb; out[at + 1] = (bm << 4) | bt;
  let bits = 0n;
  for (let i = 0; i < 16; i++) {
    let c = 1e9, q = 4;
    for (let k = 0; k < 8; k++) { const d = c8(bb + EAC[bt][k] * bm) - a[i]; if (d * d < c) { c = d * d; q = k; } }
    bits |= BigInt(q) << BigInt(45 - 3 * i);
  }
  for (let i = 0; i < 6; i++) out[at + 2 + i] = Number((bits >> BigInt(40 - 8 * i)) & 255n);
}

function half(p, idx, c, limit) {
  let best = limit, table = 0, bits = 0;
  for (let t = 0; t < 8; t++) {
    const mod = [ETC[t][0], ETC[t][1], -ETC[t][0], -ETC[t][1]];
    let e = 0, b = 0;
    for (let i = 0; i < 8 && e < best; i++) {
      const o = idx[i] * 3;
      let m = 1e9, s = 0;
      for (let k = 0; k < 4; k++) {
        const r = c8(c[0] + mod[k]) - p[o], g = c8(c[1] + mod[k]) - p[o + 1], u = c8(c[2] + mod[k]) - p[o + 2];
        const d = 3 * r * r + 6 * g * g + u * u;
        if (d < m) { m = d; s = k; }
      }
      e += m;
      b |= ((s >> 1) << (16 + idx[i])) | ((s & 1) << idx[i]);
    }
    if (e < best) { best = e; table = t; bits = b; }
  }
  return { e: best, t: table, b: bits >>> 0 };
}

function planar(o, h, v) {
  let w = 0n;
  const F = (val, sh) => { w |= BigInt(val) << BigInt(sh); };
  F(o[0], 57); F(o[1] >> 6, 56); F(o[1] & 63, 49); F(o[2] >> 5, 48); F((o[2] >> 3) & 3, 43); F(o[2] & 7, 39);
  F(h[0] >> 1, 34); F(1, 33); F(h[0] & 1, 32); F(h[1], 25); F(h[2], 19); F(v[0], 13); F(v[1], 6); F(v[2], 0);
  const bit = (sh, n) => Number((w >> BigInt(sh)) & BigInt(n));
  let d = bit(56, 7), r = bit(59, 15); if (d > 3) d -= 8; if (r + d < 0) w |= 1n << 63n;
  d = bit(48, 7); r = bit(51, 15); if (d > 3) d -= 8; if (r + d < 0) w |= 1n << 55n;
  // Blue has to overflow: that is what selects this mode.
  if (bit(43, 3) + bit(40, 3) >= 4) w |= 7n << 45n; else w |= 1n << 42n;
  return w;
}

function colourBlock(p, out, at) {
  let best = Infinity, word = 0n;
  const OFF = [];
  for (let k = 0; k < 27; k++) OFF.push([k % 3 - 1, Math.floor(k / 3) % 3 - 1, Math.floor(k / 9) - 1]);
  for (let flip = 0; flip < 2; flip++) {
    const avg = HALVES[flip].map((idx) => [0, 1, 2].map((c) => idx.reduce((s, i) => s + p[i * 3 + c], 0) / 8));
    const four = avg.map((m, s) => {
      let top = { e: Infinity };
      OFF.forEach((off) => {
        const q = m.map((v, i) => Math.floor(v / 17 + 0.5) + off[i]);
        if (q.some((v) => v < 0 || v > 15)) return;
        const r = half(p, HALVES[flip][s], q.map((v) => v * 17), top.e);
        if (r.e < top.e) top = Object.assign(r, { q: q });
      });
      return top;
    });
    const tail = (a, b) => (BigInt(a.t) << 37n) | (BigInt(b.t) << 34n) | (BigInt(flip) << 32n) | BigInt((a.b | b.b) >>> 0);
    if (four[0].e + four[1].e < best) {
      const [a, b] = four;
      best = a.e + b.e;
      word = (BigInt((a.q[0] << 4) | b.q[0]) << 56n) | (BigInt((a.q[1] << 4) | b.q[1]) << 48n) | (BigInt((a.q[2] << 4) | b.q[2]) << 40n) | tail(a, b);
    }
    const five = avg.map((m, s) => OFF.map((off) => {
      const q = m.map((v, i) => Math.floor(v * 31 / 255 + 0.5) + off[i]);
      return q.some((v) => v < 0 || v > 31) ? null : Object.assign(half(p, HALVES[flip][s], q.map(ex5), Infinity), { q: q });
    }).filter(Boolean));
    five[0].forEach((a) => five[1].forEach((b) => {
      if (a.e + b.e >= best) return;
      const d = b.q.map((v, i) => v - a.q[i]);
      if (d.some((v) => v < -4 || v > 3)) return;
      best = a.e + b.e;
      word = (BigInt((a.q[0] << 3) | (d[0] & 7)) << 56n) | (BigInt((a.q[1] << 3) | (d[1] & 7)) << 48n) | (BigInt((a.q[2] << 3) | (d[2] & 7)) << 40n) | (1n << 33n) | tail(a, b);
    }));
  }
  const o = [0, 0, 0], h = [0, 0, 0], v = [0, 0, 0];
  let e = 0;
  for (let c = 0; c < 3; c++) {
    let m = 0, sx = 0, sy = 0;
    for (let i = 0; i < 16; i++) { const q = p[i * 3 + c]; m += q; sx += ((i >> 2) - 1.5) * q; sy += ((i & 3) - 1.5) * q; }
    m /= 16; sx /= 20; sy /= 20;
    const O = m - 1.5 * (sx + sy), max = c === 1 ? 127 : 63, ex = c === 1 ? ex7 : ex6;
    const fit = (x) => Math.max(0, Math.min(max, Math.floor(x * max / 255 + 0.5)));
    let now = [fit(O), fit(O + 4 * sx), fit(O + 4 * sy)], be = Infinity;
    for (let on = true; on;) {
      on = false;
      let next = now;
      OFF.forEach((off) => {
        const q = now.map((x, i) => x + off[i]);
        if (q.some((x) => x < 0 || x > max)) return;
        const A = ex(q[0]), B = ex(q[1]), D = ex(q[2]);
        let s = 0;
        for (let i = 0; i < 16; i++) { const r = c8(((i >> 2) * (B - A) + (i & 3) * (D - A) + 4 * A + 2) >> 2) - p[i * 3 + c]; s += r * r; }
        if (s < be) { be = s; next = q; on = true; }
      });
      now = next;
    }
    [o[c], h[c], v[c]] = now;
    e += be * (c === 0 ? 3 : c === 1 ? 6 : 1);
  }
  if (e < best) word = planar(o, h, v);
  for (let i = 0; i < 8; i++) out[at + i] = Number((word >> BigInt(56 - 8 * i)) & 255n);
}

// rgba: w x h x 4. want(bx, by): false keeps what `out` already holds there.
function encode(rgba, w, h, out, want) {
  const p = new Int32Array(48), a = new Int32Array(16);
  let done = 0;
  for (let y = 0, at = 0; y < h; y += 4) for (let x = 0; x < w; x += 4, at += 16) {
    if (want && !want(x, y)) continue;
    let flat = true;
    for (let i = 0; i < 16; i++) {
      const s = ((y + (i & 3)) * w + x + (i >> 2)) * 4;
      for (let c = 0; c < 3; c++) { p[i * 3 + c] = rgba[s + c]; if (p[i * 3 + c] !== p[c]) flat = false; }
      a[i] = rgba[s + 3];
    }
    alphaBlock(a, out, at);
    if (flat && !p[0] && !p[1] && !p[2]) { out.fill(0, at + 8, at + 16); out[at + 11] = 2; } // black
    else colourBlock(p, out, at + 8);
    done++;
  }
  return done;
}
module.exports = { encode };
