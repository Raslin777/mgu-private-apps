'use strict';
// ETC2 decoder for the PC tester, with and without alpha. The car samples these blocks natively.
(function (root) {
  const T = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
  const A = [[-3,-6,-9,-15,2,5,8,14],[-3,-7,-10,-13,2,6,9,12],[-2,-5,-8,-13,1,4,7,12],[-2,-4,-6,-13,1,3,5,12],
    [-3,-6,-8,-12,2,5,7,11],[-3,-7,-9,-11,2,6,8,10],[-4,-7,-8,-11,3,6,7,10],[-3,-5,-8,-11,2,4,7,10],
    [-2,-6,-8,-10,1,5,7,9],[-2,-5,-8,-10,1,4,7,9],[-2,-4,-8,-10,1,3,7,9],[-2,-5,-7,-10,1,4,6,9],
    [-3,-4,-7,-10,2,3,6,9],[-1,-2,-3,-10,0,1,2,9],[-4,-6,-8,-9,3,5,7,8],[-3,-5,-7,-9,2,4,6,8]];
  const DIST = [3, 6, 11, 16, 23, 32, 41, 64];
  const clamp = (x) => (x < 0 ? 0 : x > 255 ? 255 : x);
  const signed = (x) => (x > 3 ? x - 8 : x);
  function decode(src, w, h, opaque) {
    const out = new Uint8Array(w * h * 4);
    for (let by = 0; by < h; by += 4) for (let bx = 0; bx < w; bx += 4) {
      const s = (opaque ? 2 : 4) * (by * w / 4 + bx);
      const base = opaque ? 255 : src[s], mult = opaque ? 0 : src[s + 1] >> 4, table = A[opaque ? 0 : src[s + 1] & 15];
      const hi = opaque ? 0 : src[s + 2] * 65536 + src[s + 3] * 256 + src[s + 4], lo = opaque ? 0 : src[s + 5] * 65536 + src[s + 6] * 256 + src[s + 7];
      const c = opaque ? s : s + 8, b = src.subarray(c, c + 8);
      const put = (x, y, r, g, bl) => {
        const i = x * 4 + y, o = 4 * ((by + y) * w + bx + x);
        const k = i < 8 ? (hi >> (21 - 3 * i)) & 7 : (lo >> (21 - 3 * (i - 8))) & 7;
        out[o] = clamp(r); out[o + 1] = clamp(g); out[o + 2] = clamp(bl); out[o + 3] = clamp(base + table[k] * mult);
      };
      const diff = b[3] & 2;
      const v = [0, 1, 2].map((j) => b[j]);
      if (diff) {
        const spills = (q) => { const s = (q >> 3) + signed(q & 7); return s < 0 || s > 31; };
        // T and H blocks: two colors and a distance give four paints. They are
        // marked by a red or green sum outside its range, checked before blue.
        if (spills(v[0]) || spills(v[1])) {
          const x4 = (q) => q * 17;
          let paint;
          if (spills(v[0])) {
            const a = [((b[0] >> 1) & 12) | (b[0] & 3), b[1] >> 4, b[1] & 15].map(x4);
            const e = [b[2] >> 4, b[2] & 15, b[3] >> 4].map(x4), d = DIST[((b[3] >> 1) & 6) | (b[3] & 1)];
            paint = [a, e.map((q) => q + d), e, e.map((q) => q - d)];
          } else {
            const a = [(b[0] >> 3) & 15, ((b[0] & 7) << 1) | ((b[1] >> 4) & 1), (b[1] & 8) | ((b[1] & 3) << 1) | (b[2] >> 7)];
            const e = [(b[2] >> 3) & 15, ((b[2] & 7) << 1) | (b[3] >> 7), (b[3] >> 3) & 15];
            const n = (q) => (q[0] << 8) | (q[1] << 4) | q[2], d = DIST[(b[3] & 4) | ((b[3] & 1) << 1) | (n(a) >= n(e) ? 1 : 0)];
            const p = a.map(x4), q = e.map(x4);
            paint = [p.map((k) => k + d), p.map((k) => k - d), q.map((k) => k + d), q.map((k) => k - d)];
          }
          const ms = (b[4] << 8) | b[5], ls = (b[6] << 8) | b[7];
          for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
            const i = x * 4 + y, p = paint[((ms >> i) & 1) * 2 + ((ls >> i) & 1)];
            put(x, y, p[0], p[1], p[2]);
          }
          continue;
        }
        const b1 = (v[2] >> 3) + signed(v[2] & 7);
        if (b1 < 0 || b1 > 31) {
          const e6 = (x) => (x << 2) | (x >> 4), e7 = (x) => (x << 1) | (x >> 6);
          const O = [e6((b[0] >> 1) & 63), e7(((b[0] & 1) << 6) | ((b[1] >> 1) & 63)), e6(((b[1] & 1) << 5) | (b[2] & 24) | ((b[2] & 3) << 1) | (b[3] >> 7))];
          const H = [e6(((b[3] >> 1) & 62) | (b[3] & 1)), e7(b[4] >> 1), e6(((b[4] & 1) << 5) | (b[5] >> 3))];
          const V = [e6(((b[5] & 7) << 3) | (b[6] >> 5)), e7(((b[6] & 31) << 2) | (b[7] >> 6)), e6(b[7] & 63)];
          for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
            const p = O.map((o, j) => (x * (H[j] - o) + y * (V[j] - o) + 4 * o + 2) >> 2);
            put(x, y, p[0], p[1], p[2]);
          }
          continue;
        }
      }
      const c0 = [], c1 = [];
      v.forEach((q) => {
        if (diff) { const a = q >> 3, d = a + signed(q & 7); c0.push((a << 3) | (a >> 2)); c1.push((d << 3) | (d >> 2)); }
        else { c0.push((q >> 4) * 17); c1.push((q & 15) * 17); }
      });
      const t0 = T[b[3] >> 5], t1 = T[(b[3] >> 2) & 7], flip = b[3] & 1;
      const ms = (b[4] << 8) | b[5], ls = (b[6] << 8) | b[7];
      for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) {
        const i = x * 4 + y, second = flip ? y > 1 : x > 1, col = second ? c1 : c0;
        const m = (second ? t1 : t0)[(ls >> i) & 1] * ((ms >> i) & 1 ? -1 : 1);
        put(x, y, col[0] + m, col[1] + m, col[2] + m);
      }
    }
    return out;
  }
  // Every level of a mipmapped asset, largest first.
  function levels(src, w, h, mips, opaque) {
    const out = [];
    let at = 0;
    do {
      const bytes = opaque ? w * h / 2 : w * h;
      out.push({ w, h, data: decode(src.subarray(at, at + bytes), w, h, opaque) });
      at += bytes; w /= 2; h /= 2;
    } while (mips && w % 4 === 0 && h % 4 === 0 && w && h);
    return out;
  }
  root.ETC2 = { decode, levels };
  if (typeof module !== 'undefined') module.exports = root.ETC2;
})(typeof window !== 'undefined' ? window : {});
