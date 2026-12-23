'use strict';

// ETC2 RGB decoder for the PC tester. The car uploads the same blocks to its
// GPU. Decoding them here shows the exact pixels the panel will get.
const Etc2 = (function () {
  const MOD = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
  const DIST = [3, 6, 11, 16, 23, 32, 41, 64];
  const byte = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const x4 = (v) => (v << 4) | v, x5 = (v) => (v << 3) | (v >> 2), x6 = (v) => (v << 2) | (v >> 4), x7 = (v) => (v << 1) | (v >> 6);

  function decode(data, w, h) {
    const out = new Uint8Array(w * h * 4);
    let at = 0;
    for (let by = 0; by < h; by += 4) {
      for (let bx = 0; bx < w; bx += 4, at += 8) {
        const b = data.subarray(at, at + 8);
        const set = (x, y, r, g, bl) => {
          const o = ((by + y) * w + bx + x) * 4;
          out[o] = byte(r); out[o + 1] = byte(g); out[o + 2] = byte(bl); out[o + 3] = 255;
        };
        const index = (x, y) => {
          const n = x * 4 + y;
          const bit = (hi) => (b[hi - (n >> 3)] >> (n & 7)) & 1;
          return bit(5) * 2 + bit(7);
        };
        const flip = b[3] & 1;
        let c1, c2;
        if (!(b[3] & 2)) {
          c1 = [x4(b[0] >> 4), x4(b[1] >> 4), x4(b[2] >> 4)];
          c2 = [x4(b[0] & 15), x4(b[1] & 15), x4(b[2] & 15)];
        } else {
          const base = [b[0] >> 3, b[1] >> 3, b[2] >> 3];
          const sum = base.map((v, i) => v + (((b[i] & 7) << 29) >> 29));
          const bad = sum.findIndex((v) => v < 0 || v > 31);
          if (bad === 2) {
            // Planar: three corner colors, interpolated. Used on gradients.
            const o = [x6((b[0] >> 1) & 63), x7(((b[0] & 1) << 6) | ((b[1] >> 1) & 63)),
              x6(((b[1] & 1) << 5) | (b[2] & 24) | ((b[2] & 3) << 1) | (b[3] >> 7))];
            const hz = [x6(((b[3] >> 1) & 62) | (b[3] & 1)), x7(b[4] >> 1), x6(((b[4] & 1) << 5) | (b[5] >> 3))];
            const v = [x6(((b[5] & 7) << 3) | (b[6] >> 5)), x7(((b[6] & 31) << 2) | (b[7] >> 6)), x6(b[7] & 63)];
            for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
              const c = o.map((q, i) => (x * (hz[i] - q) + y * (v[i] - q) + 4 * q + 2) >> 2);
              set(x, y, c[0], c[1], c[2]);
            }
            continue;
          }
          if (bad >= 0) {
            let paint;
            if (bad === 0) {
              const a = [x4(((b[0] >> 1) & 12) | (b[0] & 3)), x4(b[1] >> 4), x4(b[1] & 15)];
              const c = [x4(b[2] >> 4), x4(b[2] & 15), x4(b[3] >> 4)];
              const d = DIST[((b[3] >> 1) & 6) | (b[3] & 1)];
              paint = [a, c.map((q) => q + d), c, c.map((q) => q - d)];
            } else {
              const a = [(b[0] >> 3) & 15, ((b[0] & 7) << 1) | ((b[1] >> 4) & 1), (b[1] & 8) | ((b[1] & 3) << 1) | (b[2] >> 7)];
              const c = [(b[2] >> 3) & 15, ((b[2] & 7) << 1) | (b[3] >> 7), (b[3] >> 3) & 15];
              const n = (q) => (q[0] << 8) | (q[1] << 4) | q[2];
              const d = DIST[(b[3] & 4) | ((b[3] & 1) << 1) | (n(a) >= n(c) ? 1 : 0)];
              const p = a.map(x4), q = c.map(x4);
              paint = [p.map((v) => v + d), p.map((v) => v - d), q.map((v) => v + d), q.map((v) => v - d)];
            }
            for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
              const c = paint[index(x, y)];
              set(x, y, c[0], c[1], c[2]);
            }
            continue;
          }
          c1 = base.map(x5);
          c2 = sum.map(x5);
        }
        const t1 = MOD[b[3] >> 5], t2 = MOD[(b[3] >> 2) & 7];
        for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
          const second = flip ? y > 1 : x > 1;
          const c = second ? c2 : c1, i = index(x, y);
          const m = (second ? t2 : t1)[i & 1] * (i & 2 ? -1 : 1);
          set(x, y, c[0] + m, c[1] + m, c[2] + m);
        }
      }
    }
    return out;
  }
  return { decode };
})();
if (typeof module !== 'undefined') module.exports = Etc2;
