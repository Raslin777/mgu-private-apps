/* Quality-first ETC2 RGBA8 (EAC alpha) encoder and decoder for Crystal's light layers.
 *
 * Alpha tries every EAC table and multiplier with several base values, which is
 * what keeps very dark gradients free of bands. Colour tries the individual,
 * differential and planar modes. T and H modes are never written, so the small
 * decoder in the PC simulator only needs the modes used here.
 *
 *   cc -O3 -march=native -shared -fPIC -o etc2.so etc2.c
 */
#include <stdint.h>
#include <string.h>
#include <limits.h>

static const int EAC[16][8] = {
    {-3, -6, -9, -15, 2, 5, 8, 14}, {-3, -7, -10, -13, 2, 6, 9, 12}, {-2, -5, -8, -13, 1, 4, 7, 12},
    {-2, -4, -6, -13, 1, 3, 5, 12}, {-3, -6, -8, -12, 2, 5, 7, 11}, {-3, -7, -9, -11, 2, 6, 8, 10},
    {-4, -7, -8, -11, 3, 6, 7, 10}, {-3, -5, -8, -11, 2, 4, 7, 10}, {-2, -6, -8, -10, 1, 5, 7, 9},
    {-2, -5, -8, -10, 1, 4, 7, 9}, {-2, -4, -8, -10, 1, 3, 7, 9}, {-2, -5, -7, -10, 1, 4, 6, 9},
    {-3, -4, -7, -10, 2, 3, 6, 9}, {-1, -2, -3, -10, 0, 1, 2, 9}, {-4, -6, -8, -9, 3, 5, 7, 8},
    {-3, -5, -7, -9, 2, 4, 6, 8}};
static const int ETC[8][2] = {{2, 8}, {5, 17}, {9, 29}, {13, 42}, {18, 60}, {24, 80}, {33, 106}, {47, 183}};

static inline int clamp8(int v) { return v < 0 ? 0 : v > 255 ? 255 : v; }
static inline int ex4(int v) { return v * 17; }
static inline int ex5(int v) { return (v << 3) | (v >> 2); }
static inline int ex6(int v) { return (v << 2) | (v >> 4); }
static inline int ex7(int v) { return (v << 1) | (v >> 6); }
static void put64(uint8_t *o, uint64_t v) { for (int i = 7; i >= 0; i--) { o[i] = (uint8_t)v; v >>= 8; } }
static uint64_t get64(const uint8_t *p) { uint64_t v = 0; for (int i = 0; i < 8; i++) v = v << 8 | p[i]; return v; }

static void alpha_block(const int a[16], uint8_t *out) {
    int lo = 255, hi = 0;
    for (int i = 0; i < 16; i++) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; }
    int best = INT_MAX, bb = lo, bt = 13, bm = 1;
    if (lo != hi)
        for (int t = 0; t < 16 && best; t++) {
            int span = EAC[t][7] - EAC[t][3];
            int guess = (hi - lo + span / 2) / span;
            for (int m = guess - 2; m <= guess + 2 && best; m++) {
                if (m < 1 || m > 15) continue;
                int mid = lo - EAC[t][3] * m, top = hi - EAC[t][7] * m;
                int from = (mid < top ? mid : top) - 3 * m - 1, to = (mid > top ? mid : top) + 3 * m + 1;
                if (from < 0) from = 0;
                if (to > 255) to = 255;
                for (int b = from; b <= to; b++) {
                    int e = 0, v[8];
                    for (int k = 0; k < 8; k++) v[k] = clamp8(b + EAC[t][k] * m);
                    for (int i = 0; i < 16 && e < best; i++) {
                        int c = INT_MAX;
                        for (int k = 0; k < 8; k++) { int d = v[k] - a[i]; d *= d; if (d < c) c = d; }
                        e += c;
                    }
                    if (e < best) { best = e; bb = b; bt = t; bm = m; if (!e) break; }
                }
            }
        }
    uint64_t w = (uint64_t)bb << 56 | (uint64_t)bm << 52 | (uint64_t)bt << 48;
    for (int i = 0; i < 16; i++) {
        int c = INT_MAX, q = 4;
        for (int k = 0; k < 8; k++) { int d = clamp8(bb + EAC[bt][k] * bm) - a[i]; d *= d; if (d < c) { c = d; q = k; } }
        w |= (uint64_t)q << (45 - 3 * i);
    }
    put64(out, w);
}

/* Best table and indices for one half block with the given expanded base. */
static int half(const int p[16][3], const uint8_t *wgt, const int *idx, const int c[3], int *table, uint32_t *bits, int limit) {
    int best = limit;
    for (int t = 0; t < 8; t++) {
        int mod[4] = {ETC[t][0], ETC[t][1], -ETC[t][0], -ETC[t][1]}, e = 0;
        uint32_t b = 0;
        for (int i = 0; i < 8 && e < best; i++) {
            const int *q = p[idx[i]];
            int m = INT_MAX, s = 0;
            for (int k = 0; k < 4; k++) {
                int r = clamp8(c[0] + mod[k]) - q[0], g = clamp8(c[1] + mod[k]) - q[1], u = clamp8(c[2] + mod[k]) - q[2];
                int d = 3 * r * r + 6 * g * g + u * u;
                if (d < m) { m = d; s = k; }
            }
            e += m * wgt[idx[i]] / 32;
            b |= (uint32_t)(s >> 1) << (16 + idx[i]) | (uint32_t)(s & 1) << idx[i];
        }
        if (e < best) { best = e; *table = t; *bits = b; }
    }
    return best;
}

static uint64_t planar_word(const int o[3], const int h[3], const int v[3]) {
    uint64_t w = 0;
#define F(val, sh) w |= (uint64_t)(val) << (sh)
    F(o[0], 57); F(o[1] >> 6, 56); F(o[1] & 63, 49); F(o[2] >> 5, 48); F((o[2] >> 3) & 3, 43); F(o[2] & 7, 39);
    F(h[0] >> 1, 34); F(1, 33); F(h[0] & 1, 32); F(h[1], 25); F(h[2], 19); F(v[0], 13); F(v[1], 6); F(v[2], 0);
#undef F
    int d3 = (int)(w >> 56 & 7), r5 = (int)(w >> 59 & 15); d3 = d3 > 3 ? d3 - 8 : d3;
    if (r5 + d3 < 0) w |= 1ull << 63;
    d3 = (int)(w >> 48 & 7), r5 = (int)(w >> 51 & 15); d3 = d3 > 3 ? d3 - 8 : d3;
    if (r5 + d3 < 0) w |= 1ull << 55;
    /* Blue must overflow, which is what selects planar mode. */
    int a = (int)(w >> 43 & 3), b = (int)(w >> 40 & 3);
    if (a + b >= 4) w |= 7ull << 45; else w |= 1ull << 42;
    return w;
}

static void colour_block(const int p[16][3], const uint8_t *wgt, uint8_t *out) {
    static const int H[2][2][8] = {{{0, 1, 2, 3, 4, 5, 6, 7}, {8, 9, 10, 11, 12, 13, 14, 15}},
                                   {{0, 1, 4, 5, 8, 9, 12, 13}, {2, 3, 6, 7, 10, 11, 14, 15}}};
    int best = INT_MAX;
    uint64_t word = 0;
    for (int flip = 0; flip < 2; flip++) {
        double avg[2][3];
        for (int s = 0; s < 2; s++)
            for (int c = 0; c < 3; c++) {
                double sum = 0, n = 0;
                for (int i = 0; i < 8; i++) { sum += p[H[flip][s][i]][c] * (double)wgt[H[flip][s][i]]; n += wgt[H[flip][s][i]]; }
                avg[s][c] = sum / n;
            }
        /* Individual: 4 bits a channel, each half on its own. */
        int e4 = 0, t4[2] = {0, 0}, q4[2][3];
        uint32_t b4[2] = {0, 0};
        for (int s = 0; s < 2; s++) {
            int be = INT_MAX;
            for (int k = 0; k < 27; k++) {
                int off[3] = {k % 3 - 1, k / 3 % 3 - 1, k / 9 - 1}, q[3], c[3], t = 0, bad = 0;
                uint32_t b = 0;
                for (int i = 0; i < 3; i++) { q[i] = (int)(avg[s][i] / 17 + .5) + off[i]; bad |= q[i] < 0 || q[i] > 15; c[i] = ex4(q[i] & 15); }
                if (bad) continue;
                int e = half(p, wgt, H[flip][s], c, &t, &b, be);
                if (e < be) { be = e; t4[s] = t; b4[s] = b; memcpy(q4[s], q, sizeof q); }
            }
            e4 += be;
        }
        if (e4 < best) {
            best = e4;
            word = (uint64_t)q4[0][0] << 60 | (uint64_t)q4[1][0] << 56 | (uint64_t)q4[0][1] << 52 | (uint64_t)q4[1][1] << 48 |
                   (uint64_t)q4[0][2] << 44 | (uint64_t)q4[1][2] << 40 | (uint64_t)t4[0] << 37 | (uint64_t)t4[1] << 34 |
                   (uint64_t)flip << 32 | b4[0] | b4[1];
        }
        /* Differential: 5 bits, the second half within -4..3 of the first. */
        int er[2][27], tr[2][27], qr[2][27][3];
        uint32_t br[2][27];
        for (int s = 0; s < 2; s++)
            for (int k = 0; k < 27; k++) {
                int off[3] = {k % 3 - 1, k / 3 % 3 - 1, k / 9 - 1}, c[3], bad = 0;
                for (int i = 0; i < 3; i++) { qr[s][k][i] = (int)(avg[s][i] * 31 / 255 + .5) + off[i]; bad |= qr[s][k][i] < 0 || qr[s][k][i] > 31; c[i] = ex5(qr[s][k][i] & 31); }
                er[s][k] = INT_MAX; tr[s][k] = 0; br[s][k] = 0;
                if (!bad) er[s][k] = half(p, wgt, H[flip][s], c, &tr[s][k], &br[s][k], INT_MAX);
            }
        for (int i = 0; i < 27; i++)
            for (int j = 0; j < 27; j++) {
                if (er[0][i] == INT_MAX || er[1][j] == INT_MAX || er[0][i] + er[1][j] >= best) continue;
                int d[3], bad = 0;
                for (int c = 0; c < 3; c++) { d[c] = qr[1][j][c] - qr[0][i][c]; bad |= d[c] < -4 || d[c] > 3; }
                if (bad) continue;
                best = er[0][i] + er[1][j];
                word = (uint64_t)qr[0][i][0] << 59 | (uint64_t)(d[0] & 7) << 56 | (uint64_t)qr[0][i][1] << 51 | (uint64_t)(d[1] & 7) << 48 |
                       (uint64_t)qr[0][i][2] << 43 | (uint64_t)(d[2] & 7) << 40 | (uint64_t)tr[0][i] << 37 | (uint64_t)tr[1][j] << 34 |
                       1ull << 33 | (uint64_t)flip << 32 | br[0][i] | br[1][j];
            }
    }
    /* Planar: a least-squares plane per channel, for smooth gradients. */
    int o[3], h[3], v[3], e = 0;
    for (int c = 0; c < 3; c++) {
        double m = 0, sx = 0, sy = 0;
        for (int i = 0; i < 16; i++) { m += p[i][c]; sx += (i / 4 - 1.5) * p[i][c]; sy += (i % 4 - 1.5) * p[i][c]; }
        m /= 16; sx /= 20; sy /= 20;
        double O = m - 1.5 * (sx + sy);
        int max = c == 1 ? 127 : 63;
        double val[3] = {O, O + 4 * sx, O + 4 * sy};
        int *dst[3] = {o, h, v};
        for (int k = 0; k < 3; k++) { int q = (int)(val[k] * max / 255 + .5); dst[k][c] = val[k] < 0 ? 0 : q > max ? max : q; }
        /* Refine each corner by one step while it helps. */
        int (*ex)(int) = c == 1 ? ex7 : ex6;
        int be = INT_MAX, on = 1;
        while (on) {
            on = 0;
            int bo = o[c], bh = h[c], bv = v[c];
            for (int k = 0; k < 27; k++) {
                int a = o[c] + k % 3 - 1, b = h[c] + k / 3 % 3 - 1, d = v[c] + k / 9 - 1;
                if (a < 0 || b < 0 || d < 0 || a > max || b > max || d > max) continue;
                int A = ex(a), B = ex(b), D = ex(d), s = 0;
                for (int i = 0; i < 16; i++) { int r = clamp8(((i / 4) * (B - A) + (i % 4) * (D - A) + 4 * A + 2) >> 2) - p[i][c]; s += r * r * wgt[i] / 32; }
                if (s < be) { be = s; bo = a; bh = b; bv = d; on = 1; }
            }
            o[c] = bo; h[c] = bh; v[c] = bv;
        }
        e += be * (c == 0 ? 3 : c == 1 ? 6 : 1);
    }
    if (e < best) word = planar_word(o, h, v);
    put64(out, word);
}

/* weight_by_alpha: colour errors count by how bright the pixel ends up. */
void etc2_encode(const uint8_t *rgba, int w, int h, int weight_by_alpha, uint8_t *out) {
    for (int y = 0; y < h; y += 4)
        for (int x = 0; x < w; x += 4, out += 16) {
            int p[16][3], a[16];
            uint8_t g[16];
            for (int i = 0; i < 16; i++) {
                const uint8_t *s = rgba + ((y + i % 4) * w + x + i / 4) * 4;
                for (int c = 0; c < 3; c++) p[i][c] = s[c];
                a[i] = s[3];
                g[i] = weight_by_alpha ? 16 + s[3] / 2 : 32;
            }
            alpha_block(a, out);
            colour_block(p, g, out + 8);
        }
}

int etc2_decode(const uint8_t *in, int w, int h, uint8_t *rgba) {
    for (int y = 0; y < h; y += 4)
        for (int x = 0; x < w; x += 4, in += 16) {
            uint64_t a = get64(in), b = get64(in + 8);
            int base = (int)(a >> 56), m = (int)(a >> 52 & 15), t = (int)(a >> 48 & 15);
            int diff = (int)(b >> 33 & 1), flip = (int)(b >> 32 & 1), c[2][3], planar = 0;
            for (int k = 0; k < 3; k++) {
                int sh = 56 - 8 * k, v = (int)(b >> sh & 255);
                if (!diff) { c[0][k] = ex4(v >> 4); c[1][k] = ex4(v & 15); continue; }
                int d = v & 7; d = d > 3 ? d - 8 : d;
                int q = (v >> 3) + d;
                if (q < 0 || q > 31) { if (k < 2) return 1; planar = 1; q &= 31; }
                c[0][k] = ex5(v >> 3); c[1][k] = ex5(q);
            }
            int O[3], P[3], V[3];
            if (planar) {
                O[0] = ex6(b >> 57 & 63); O[1] = ex7((b >> 56 & 1) << 6 | (b >> 49 & 63)); O[2] = ex6((b >> 48 & 1) << 5 | (b >> 43 & 3) << 3 | (b >> 39 & 7));
                P[0] = ex6((b >> 34 & 31) << 1 | (b >> 32 & 1)); P[1] = ex7(b >> 25 & 127); P[2] = ex6(b >> 19 & 63);
                V[0] = ex6(b >> 13 & 63); V[1] = ex7(b >> 6 & 127); V[2] = ex6(b & 63);
            }
            for (int i = 0; i < 16; i++) {
                int px = i / 4, py = i % 4, s = flip ? py > 1 : px > 1;
                uint8_t *q = rgba + ((y + py) * w + x + px) * 4;
                int k = (int)(b >> (16 + i) & 1) << 1 | (int)(b >> i & 1), tb = (int)(b >> (s ? 34 : 37) & 7);
                int mod = (k & 1 ? ETC[tb][1] : ETC[tb][0]) * (k & 2 ? -1 : 1);
                for (int j = 0; j < 3; j++) q[j] = (uint8_t)clamp8(planar ? (px * (P[j] - O[j]) + py * (V[j] - O[j]) + 4 * O[j] + 2) >> 2 : c[s][j] + mod);
                q[3] = (uint8_t)clamp8(base + EAC[t][a >> (45 - 3 * i) & 7] * m);
            }
        }
    return 0;
}
