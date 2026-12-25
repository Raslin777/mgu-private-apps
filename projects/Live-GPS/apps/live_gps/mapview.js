'use strict';
// The live map: the ground with its roads, the route, the traffic, street names, alerts, the destination and the car.
//
// It is drawn 30 times a second on a slow processor. What the scene holds is copied into flat arrays when it changes.
// For each picture the points are projected, joined into as few straight pieces as the eye allows, and drawn as thick
// lines. The loops for that make no arrays, objects or functions.
const { C, mix, JAM } = require('./look');
const { icon, arrow } = require('./icons');
const { BEHIND } = require('./camera');
const { plain } = require('./words');

// ---- how it looks ----
// Roads by class. wide: px at the car where 1 px is 1 m; it grows slower than the zoom (SWELL). least: never thinner
// than this. from, full: the scale (px to a metre, at the place) where such roads begin to show, and where they have
// their whole colour: far off, and further out, a town would be nothing but lines.
const ROADS = [
  { colour: C.small, wide: 7.2, least: 1.3, from: 0.3, full: 0.62 },       // residential street, living street
  { colour: C.small, wide: 7.8, least: 1.3, from: 0.24, full: 0.5 },       // unclassified, link of a tertiary road
  { colour: C.street, wide: 9.2, least: 1.4, from: 0.17, full: 0.34 },     // tertiary, link of a main road
  { colour: C.main, wide: 11.5, least: 1.6, from: 0.1, full: 0.19 },       // secondary
  { colour: C.big, wide: 13.5, least: 2, from: 0.06, full: 0.12 },         // primary
  { colour: mix(C.big, C.freeway, 0.5), wide: 9.5, least: 1.8, from: 0.17, full: 0.34 },     // link of the next two
  { colour: C.freeway, wide: 14.5, least: 2.2, from: 0, full: 0.01 },      // trunk road
  { colour: C.freeway, wide: 17.5, least: 2.6, from: 0, full: 0.01 },      // motorway
];
const CLASS = [7, 6, 4, 3, 2, 1, 0, 0, 5, 5, 2, 2, 1];                     // by a road's rank
const MINOR = 1, MAIN = 3;            // classes: small streets up to MINOR, main roads from MAIN on,
const CASED = 5, TRUNK = 6;           // with a dark edge from CASED on
const SWELL = 0.6;
const TONES = 9;                      // steps from the ground's colour to a road's own
const FAINT = 4;                      // a link shows from this step on: its dark edge lies over other roads
const CLOSED = 5;                     // the highest level of traffic
const LINE = 16, SLOW = 8.5;          // px, as `wide`: the route, and the traffic on it

const SHADES = ROADS.map((r) => {
  const list = [], ground = mix(C.land, C.landFar, 0.4);
  for (let i = 0; i <= TONES; i++) list.push(mix(ground, r.colour, i / TONES));
  return list;
});
const one = colour => SHADES[0].map(() => colour);        // for what has no shades
const CASING = one(C.casing), ROUTE = one(C.blue), ROUTE_EDGE = one(C.blueDark), SLOW_EDGE = one('#0a0f14');
const SKY = mix(C.landFar, '#4a6480', 0.16);              // the horizon: a little lighter than the ground
const GROUND = [[0, SKY], [0.4, C.landFar], [1, C.land]], PLAIN = [[0, C.landFar], [1, C.land]];
const HAZE = [[0, SKY], [0.3, SKY + 'b8'], [1, SKY + '00']];
const HAZY = 0.36;                                        // the part of the height over which the ground fades out
const PILL = C.land + 'd0', NAME = '#d3dce6', QUIET = '#9aa8b8';

// ---- which roads it needs ----
// Small streets are drawn up to so many metres from the car, at k pixels to a metre, and fade out toward there.
const NONE_BELOW = 0.36;                                  // and none at a zoom further out than this
function smallWithin(k, smooth) {
  return k <= NONE_BELOW ? 0 : smooth ? Math.min(1500, 2500 * k) : Math.min(420, 600 * k);
}
// What to ask for: Roads.pick(w.at, w.reach, w). `was` comes back as long as the roads picked for it do: it reaches
// further than the picture, so that the car can drive on for a while.
const SPARE = 250;                                        // metres more for small streets
function wanted(was, cam, smooth) {
  const small = smallWithin(cam.k, smooth), reach = cam.reach();
  if (was && was.smooth === smooth && reach > was.reach * 0.4) {
    const far = Math.hypot(cam.e - was.at[0], cam.n - was.at[1]);
    if (far + reach <= was.reach && (!small || far + small <= was.minor)) return was;
  }
  return { at: [cam.e, cam.n], reach: reach * 1.3 + 120, minor: small && small + SPARE, most: 24000, smooth };
}

const real = v => typeof v === 'number' && isFinite(v);
const byScore = (a, b) => b.score - a.score;
const byDepth = (a, b) => a.y - b.y;
function wider(old, size) { const a = new old.constructor(size); a.set(old); return a; }

// ---- lines in flat arrays ----
const PART = 24;                                // pieces of a long line that share a box
class Lines {
  constructor(points, lines) {
    this.e = new Float32Array(points);
    this.n = new Float32Array(points);
    this.first = new Int32Array(lines + 1);     // the first point of each line; the one after its last is the next's
    this.box = new Float32Array(lines * 4);     // e0, n0, e1, n1
    this.kind = new Uint8Array(lines);
    this.on = new Uint8Array(lines);            // 1: it goes on where the one before it ends
    this.clear();
  }
  clear() { this.points = 0; this.count = 0; }
  _room(points, lines) {
    if (points > this.e.length) {
      const size = Math.max(points, this.e.length * 2);
      this.e = wider(this.e, size);
      this.n = wider(this.n, size);
    }
    if (lines > this.kind.length) {
      const size = Math.max(lines, this.kind.length * 2);
      this.first = wider(this.first, size + 1);
      this.box = wider(this.box, size * 4);
      this.kind = wider(this.kind, size);
      this.on = wider(this.on, size);
    }
  }
  // The points from..to-1, turned round if `back`. What is no point is left out. False: fewer than two are left, and
  // no line was added.
  add(pts, from, to, kind, back, on) {
    this._room(this.points + to - from, this.count + 1);
    const E = this.e, N = this.n, start = this.points;
    let at = start, e0 = Infinity, n0 = Infinity, e1 = -Infinity, n1 = -Infinity;
    for (let i = from; i < to; i++) {
      const p = pts[back ? from + to - 1 - i : i], e = p ? p[0] : NaN, n = p ? p[1] : NaN;
      if (typeof e !== 'number' || typeof n !== 'number' || !(Math.abs(e) < 1e7) || !(Math.abs(n) < 1e7)) continue;
      E[at] = e; N[at] = n; at++;
      if (e < e0) e0 = e;
      if (e > e1) e1 = e;
      if (n < n0) n0 = n;
      if (n > n1) n1 = n;
    }
    if (at - start < 2) return false;
    const i = this.count++, b = i * 4;
    this.box[b] = e0; this.box[b + 1] = n0; this.box[b + 2] = e1; this.box[b + 3] = n1;
    this.kind[i] = kind; this.on[i] = on ? 1 : 0;
    this.first[i] = start; this.first[i + 1] = at;
    this.points = at;
    return true;
  }
  // A long line in parts of `size` pieces, each with its own box.
  addLong(pts, kind, size) {
    let on = false;
    for (let i = 0; i < pts.length - 1; i += size) {
      on = this.add(pts, i, Math.min(pts.length, i + size + 1), kind, false, on);
    }
  }
}

// ---- the picture being drawn ----
// The camera's numbers, the part of the picture the map may use, and four half planes on the ground round what shows.
// tol: px a line may lie beside its true place. long: px after which a line is cut. small: see smallWithin().
const V = {
  e: 0, n: 0, sin: 0, cos: 1, k: 1, t: 1, q: 0, cx: 0, cy: 0, x0: 0, y0: 0, x1: 0, y1: 0, tol: 0.35, long: 0, small: 0,
};
const HALF = new Float64Array(12);
const EDGE = 18;      // px beyond the picture's edge that still count: half the widest road
function look(cam, area, smooth) {
  V.e = cam.e; V.n = cam.n; V.sin = cam.sin; V.cos = cam.cos;
  V.k = cam.k; V.t = cam.t; V.q = cam.q; V.cx = cam.cx; V.cy = cam.cy;
  // (half a pixel in: an edge is as soft as that)
  V.x0 = area.x + 0.5; V.y0 = area.y + 0.5; V.x1 = area.x + area.w - 0.5; V.y1 = area.y + area.h - 0.5;
  V.tol = smooth ? 0.35 : 0.8;
  V.long = smooth ? 0 : 44;          // the app's own drawing pays for the whole box round a line
  V.small = smallWithin(cam.k, smooth);
  plane(0, V.cx - V.x0 + EDGE, 0, V.k);
  plane(3, V.x1 - V.cx + EDGE, 0, -V.k);
  plane(6, V.cy - V.y0 + EDGE, -V.t, 0);
  plane(9, V.y1 - V.cy + EDGE, V.t, 0);
}
// Where px * (1 + ahead * q) + ahead * a + right * r is not negative, a place is on the good side of that edge.
function plane(i, px, a, r) {
  const ahead = px * V.q + a;
  HALF[i] = ahead * V.sin + r * V.cos;
  HALF[i + 1] = ahead * V.cos - r * V.sin;
  HALF[i + 2] = px - V.e * HALF[i] - V.n * HALF[i + 1];
}
function seen(box, b) {
  for (let i = 0; i < 12; i += 3) {
    const e = HALF[i], n = HALF[i + 1];
    if (e * box[e > 0 ? b + 2 : b] + n * box[n > 0 ? b + 3 : b + 1] + HALF[i + 2] < 0) return false;
  }
  return true;
}
// The size at a height in the picture: 1 at the car.
function sizeAt(y) { return V.q > 0 ? Math.max(0, 1 + (y - V.cy) * V.q / V.t) : 1; }

// The straight pieces of this picture: xa, ya, xb, yb and the size (1 at the car), five numbers each, and the shade.
const ROOM = 12000, TAPER = 1.4;                  // px a width may change along one piece
const P = new Float32Array(ROOM * 5), SHADE = new Uint8Array(ROOM);
let used = 0;
// A road that runs across the picture shows less of its width than one that runs up it, and still less further off:
// it is a band on the ground. (Its area on the ground, seen at this depth, by its length in the picture.)
function lean(xa, ya, wa, xb, yb, wb) {
  const k = V.k * wa, t = V.t * wa, kb = V.k * wb, tb = V.t * wb, cx = V.cx, cy = V.cy;
  const right = (xb - cx) / kb - (xa - cx) / k, ahead = (cy - yb) / tb - (cy - ya) / t;
  const l = (xb - xa) * (xb - xa) + (yb - ya) * (yb - ya);
  return Math.min(1, Math.sqrt((right * right + ahead * ahead) / l) * V.t * wa * wb);
}
function piece(xa, ya, wa, xb, yb, wb, wide, shade) {
  const flat = V.q > 0 ? lean(xa, ya, wa, xb, yb, wb) : 1;
  wa *= flat; wb *= flat;
  const change = Math.abs(wb - wa) * wide;
  let parts = change > TAPER ? Math.min(24, Math.ceil(change / TAPER)) : 1;
  if (V.long > 0) {
    const slant = Math.min(Math.abs(xb - xa), Math.abs(yb - ya));
    parts = Math.max(parts, Math.min(40, Math.ceil(slant / V.long)));
  }
  if (used + parts > ROOM) return;
  const dx = (xb - xa) / parts, dy = (yb - ya) / parts, dw = (wb - wa) / parts;
  for (let i = 0; i < parts; i++) {
    const o = used * 5;
    P[o] = xa + dx * i; P[o + 1] = ya + dy * i; P[o + 2] = xa + dx * (i + 1); P[o + 3] = ya + dy * (i + 1);
    P[o + 4] = wa + dw * (i + 0.5);
    SHADE[used++] = shade;
  }
}

// Projects the points from..to-1 and adds the pieces they make. A piece goes on as long as every point it passes lies
// within V.tol of it: from its start each point leaves a narrow gap to pass through, and the gaps add up. (l and r:
// the two sides of the gap that is left. far: the way to the last point, squared.)
function trace(lines, from, to, wide, shade) {
  const E = lines.e, N = lines.n, e0 = V.e, n0 = V.n, sin = V.sin, cos = V.cos;
  const k = V.k, t = V.t, q = V.q, cx = V.cx, cy = V.cy, tol = V.tol;
  let open = false, far = 0, ax = 0, ay = 0, aw = 0, bx = 0, by = 0, bw = 0, lx = 0, ly = 0, rx = 0, ry = 0;
  let wasAhead = 0, wasRight = 0, wasDeep = 1;
  for (let i = from; i < to; i++) {
    const de = E[i] - e0, dn = N[i] - n0;
    let ahead = de * sin + dn * cos, right = de * cos - dn * sin, deep = 1 + ahead * q;
    const hidden = deep < BEHIND, a = ahead, r = right, d = deep;
    let last = false;
    if (hidden) {                             // behind the camera: the line ends, or has not begun
      if (!open) { wasAhead = a; wasRight = r; wasDeep = d; continue; }
      const s = (wasDeep - BEHIND) / (wasDeep - deep);
      ahead = wasAhead + (ahead - wasAhead) * s; right = wasRight + (right - wasRight) * s; deep = BEHIND;
      last = true;
    } else if (!open && i > from) {           // it comes from behind the camera
      const s = (BEHIND - wasDeep) / (deep - wasDeep), w = 1 / BEHIND;
      ax = cx + k * (wasRight + (right - wasRight) * s) * w;
      ay = cy - t * (wasAhead + (ahead - wasAhead) * s) * w;
      aw = w; far = 0; open = true;
    }
    wasAhead = a; wasRight = r; wasDeep = d;
    const w = 1 / deep, x = cx + k * right * w, y = cy - t * ahead * w;
    if (!open) { ax = x; ay = y; aw = w; far = 0; open = true; continue; }
    let vx = x - ax, vy = y - ay, m = vx * vx + vy * vy;
    if (far > 0) {
      if (m >= far && rx * vy - ry * vx >= 0 && vx * ly - vy * lx >= 0) {
        const s = tol / Math.sqrt(m), nlx = vx - vy * s, nly = vy + vx * s, nrx = vx + vy * s, nry = vy - vx * s;
        if (nlx * ly - nly * lx > 0) { lx = nlx; ly = nly; }
        if (rx * nry - ry * nrx > 0) { rx = nrx; ry = nry; }
        bx = x; by = y; bw = w; far = m;
      } else {
        piece(ax, ay, aw, bx, by, bw, wide, shade);
        ax = bx; ay = by; aw = bw; far = 0;
        vx = x - ax; vy = y - ay; m = vx * vx + vy * vy;
      }
    }
    if (far === 0 && m > 0.5) {
      const s = tol / Math.sqrt(m);
      lx = vx - vy * s; ly = vy + vx * s; rx = vx + vy * s; ry = vy - vx * s;
      bx = x; by = y; bw = w; far = m;
    }
    if (last) { if (far > 0) piece(ax, ay, aw, bx, by, bw, wide, shade); open = false; far = 0; }
  }
  if (open && far > 0) piece(ax, ay, aw, bx, by, bw, wide, shade);
}
// Traces the lines from..to-1 that show, those that hang together in one go. first: the point to begin with.
function traceAll(lines, from, to, wide, first) {
  let start = 0, end = 0, was = -1;
  for (let i = from; i < to; i++) {
    const kind = seen(lines.box, i * 4) ? lines.kind[i] : -1;
    if (was >= 0 && kind === was && lines.on[i]) { end = lines.first[i + 1]; continue; }
    if (was >= 0) trace(lines, start, end, wide, was);
    start = i === from && first > lines.first[i] ? first : lines.first[i]; end = lines.first[i + 1]; was = kind;
  }
  if (was >= 0) trace(lines, start, end, wide, was);
}

// Draws the pieces from..to-1: `wide` px at the car but never under `least`, and `rim` px more on each side.
function paint(cv, from, to, wide, least, rim, colours) {
  const x0 = V.x0, y0 = V.y0, x1 = V.x1, y1 = V.y1;
  for (let i = from; i < to; i++) {
    const o = i * 5, xa = P[o], ya = P[o + 1], xb = P[o + 2], yb = P[o + 3], w = P[o + 4], colour = colours[SHADE[i]];
    const width = Math.max(least, wide * w) + 2 * rim * Math.min(1, 0.35 + 0.65 * w), h = width / 2;
    const left = xa < xb ? xa : xb, right = xa < xb ? xb : xa, top = ya < yb ? ya : yb, low = ya < yb ? yb : ya;
    if (left - h >= x0 && right + h <= x1 && top - h >= y0 && low + h <= y1) cv.line(xa, ya, xb, yb, width, colour);
    else if (right + h > x0 && left - h < x1 && low + h > y0 && top - h < y1) border(cv, xa, ya, xb, yb, h, colour);
  }
}
// A piece at the edge of the picture. Where its whole width fits it is a line; the rest is cut off along the edge.
function border(cv, xa, ya, xb, yb, h, colour) {
  const dx = xb - xa, dy = yb - ya;
  if (!cut(xa, ya, dx, dy, V.x0 + h, V.y0 + h, V.x1 - h, V.y1 - h)) { strip(cv, xa, ya, xb, yb, h, colour); return; }
  const s0 = CUT[0], s1 = CUT[1];
  cv.line(xa + dx * s0, ya + dy * s0, xa + dx * s1, ya + dy * s1, h * 2, colour);
  if (s0 > 0) strip(cv, xa, ya, xa + dx * s0, ya + dy * s0, h, colour);
  if (s1 < 1) strip(cv, xa + dx * s1, ya + dy * s1, xb, yb, h, colour);
}
// The part of a line, from xa, ya on by dx, dy, that lies in a box: into CUT, 0 where the line begins and 1 where it
// ends. False: none of it does.
const CUT = new Float64Array(2);
function cut(xa, ya, dx, dy, x0, y0, x1, y1) {
  let s0 = 0, s1 = 1;
  for (let i = 0; i < 4; i++) {
    const d = i === 0 ? dx : i === 1 ? -dx : i === 2 ? dy : -dy;
    const room = i === 0 ? xa - x0 : i === 1 ? x1 - xa : i === 2 ? ya - y0 : y1 - ya;
    if (d > 0) s0 = Math.max(s0, -room / d);
    else if (d < 0) s1 = Math.min(s1, room / -d);
    else if (room < 0) return false;
  }
  CUT[0] = s0; CUT[1] = s1;
  return s0 < s1;
}
let sx = new Float64Array(12), sy = new Float64Array(12), tx = new Float64Array(12), ty = new Float64Array(12);
const Q = [[0, 0], [0, 0], [0, 0], [0, 0]];
// The band h px to each side of a line, without what lies outside the picture. It is a little longer than the line:
// between two that only touch, a fine dark line would show.
function strip(cv, xa, ya, xb, yb, h, colour) {
  const l = Math.sqrt((xb - xa) * (xb - xa) + (yb - ya) * (yb - ya));
  if (!(l > 0.01)) return;
  const ux = (xb - xa) / l, uy = (yb - ya) / l, nx = -uy * h, ny = ux * h;
  xa -= ux; ya -= uy; xb += ux; yb += uy;
  sx[0] = xa + nx; sy[0] = ya + ny; sx[1] = xb + nx; sy[1] = yb + ny;
  sx[2] = xb - nx; sy[2] = yb - ny; sx[3] = xa - nx; sy[3] = ya - ny;
  let count = 4;
  for (let side = 0; side < 4 && count > 2; side++) {
    let out = 0;
    for (let i = 0; i < count; i++) {
      const j = i + 1 === count ? 0 : i + 1, a = inside(side, sx[i], sy[i]), b = inside(side, sx[j], sy[j]);
      if (a >= 0) { tx[out] = sx[i]; ty[out++] = sy[i]; }
      if ((a >= 0) === (b >= 0)) continue;
      const s = a / (a - b);
      tx[out] = sx[i] + (sx[j] - sx[i]) * s; ty[out++] = sy[i] + (sy[j] - sy[i]) * s;
    }
    const x = sx, y = sy;
    sx = tx; sy = ty; tx = x; ty = y;
    count = out;
  }
  for (let i = 1; i + 1 < count; i += 2) {
    corner(0, 0); corner(1, i); corner(2, i + 1); corner(3, Math.min(i + 2, count - 1));
    cv.quad(Q, colour);
    // Two such shapes side by side leave a fine line between them.
    if (i > 1) cv.line(near(sx[0], sx[i]), near(sy[0], sy[i]), near(sx[i], sx[0]), near(sy[i], sy[0]), 1.6, colour);
  }
}
function inside(side, x, y) {
  return side === 0 ? x - V.x0 : side === 1 ? V.x1 - x : side === 2 ? y - V.y0 : V.y1 - y;
}
function corner(i, j) { Q[i][0] = sx[j]; Q[i][1] = sy[j]; }
function near(a, b) { return a * 0.95 + b * 0.05; }

// Light dashes on a closed road. They are measured in metres, so that they stay where they are on the ground.
let dashed = 0;
function dashes(cv, cam, lines, i, wide) {
  const step = Math.pow(2, Math.round(Math.log2(30 / V.k))), long = step * 0.45, end = lines.first[i + 1] - 1;
  let along = 0;
  for (let j = lines.first[i]; j < end; j++) {
    const e = lines.e[j], n = lines.n[j], de = lines.e[j + 1] - e, dn = lines.n[j + 1] - n;
    const l = Math.sqrt(de * de + dn * dn);
    for (let d = Math.ceil((along - long) / step) * step; l > 0 && d < along + l; d += step) {
      const a = Math.max(0, d - along) / l, b = Math.min(l, d + long - along) / l;
      if (b <= a || !cam.to(e + de * a, n + dn * a)) continue;
      const x = cam.x, y = cam.y, w = cam.w;
      if (step * V.k * w < 12 || x < V.x0 || x > V.x1 || y < V.y0 || y > V.y1) continue;
      if (!cam.to(e + de * b, n + dn * b)) continue;
      if (++dashed > 400) return;
      dash(cv, x, y, cam.x, cam.y, Math.max(1.5, wide * w) / 2, '#ffd6d6');
    }
    along += l;
  }
}
function dash(cv, xa, ya, xb, yb, h, colour) {
  const x0 = V.x0 + h, y0 = V.y0 + h, x1 = V.x1 - h, y1 = V.y1 - h;
  const whole = xa >= x0 && xa <= x1 && xb >= x0 && xb <= x1 && ya >= y0 && ya <= y1 && yb >= y0 && yb <= y1;
  if (whole) cv.line(xa, ya, xb, yb, h * 2, colour); else border(cv, xa, ya, xb, yb, h, colour);
}

// ---- places in the picture that are taken ----
const TAKEN = new Float32Array(400 * 4);
let taken = 0, fixed = 0;             // fixed: how many of them stay where they are when the ground moves
function take(x0, y0, x1, y1) {
  if (taken >= 400) return;
  const o = taken++ * 4;
  TAKEN[o] = x0; TAKEN[o + 1] = y0; TAKEN[o + 2] = x1; TAKEN[o + 3] = y1;
}
// Whether what reaches hw px to each side of x, y, and hh px up and down, is clear of the places from..to-1.
function free(x, y, hw, hh, from, to) {
  const x0 = x - hw, y0 = y - hh, x1 = x + hw, y1 = y + hh;
  for (let i = from * 4, end = to * 4; i < end; i += 4) {
    if (x0 < TAKEN[i + 2] && x1 > TAKEN[i] && y0 < TAKEN[i + 3] && y1 > TAKEN[i + 1]) return false;
  }
  return true;
}
// Takes the places along the pieces from..to-1, h px to each side, as long as there are no more than `most` in all.
function takeAlong(from, to, step, h, most) {
  for (let i = from; i !== to && taken < most; i += step) {
    const o = i * 5, dx = P[o + 2] - P[o], dy = P[o + 3] - P[o + 1], r = h * P[o + 4] + 2;
    const parts = Math.min(40, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 22));
    for (let j = 0; j <= parts; j++) {
      const x = P[o] + dx * j / parts, y = P[o + 1] + dy * j / parts;
      if (x > V.x0 && x < V.x1 && y > V.y0 && y < V.y1) take(x - r, y - r, x + r, y + r);
    }
  }
}

// ---- what stands on the signs ----
const SHORT = new Map([
  ['Street', 'St'], ['Avenue', 'Ave'], ['Boulevard', 'Blvd'], ['Drive', 'Dr'], ['Road', 'Rd'], ['Place', 'Pl'],
  ['Court', 'Ct'], ['Lane', 'Ln'], ['Parkway', 'Pkwy'], ['Expressway', 'Expy'], ['Highway', 'Hwy'], ['Freeway', 'Fwy'],
  ['Terrace', 'Ter'], ['Square', 'Sq'], ['Circle', 'Cir'], ['Turnpike', 'Tpke'], ['Trail', 'Trl'],
]);
const TOWARD = new Map([
  ['North', 'N'], ['South', 'S'], ['East', 'E'], ['West', 'W'],
  ['Northeast', 'NE'], ['Northwest', 'NW'], ['Southeast', 'SE'], ['Southwest', 'SW'],
]);
// A street's name as its sign has it. Empty where the head unit's fonts have no letters for it.
function short(name) {
  const w = plain(name).split(' ');
  let z = w.length - 1;
  if (z > 1 && TOWARD.has(w[0])) w[0] = TOWARD.get(w[0]);
  if (z > 1 && TOWARD.has(w[z])) { w[z] = TOWARD.get(w[z]); z--; }
  if (z > 0 && SHORT.has(w[z])) w[z] = SHORT.get(w[z]);
  return w.join(' ');
}
const INTER = /^I[ -](\d+[A-Z]?)$/, US = /^US[ -](\d+[A-Z]?)$/;
const STATE = new RegExp('^(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|'
  + 'S[CDR]|T[NX]|UT|V[AT]|W[AIVY]) (\\d+[A-Z]?)$');
// A road's numbers, 'I 90;US 41': which shield each has, and what stands on it. Two at most.
function shields(ref) {
  const out = [];
  String(ref).split(';').forEach((part) => {
    const s = part.trim(), inter = INTER.exec(s), us = US.exec(s), state = STATE.exec(s), known = inter || us || state;
    if (out.length > 1 || !/^[\x20-\x7e]{1,8}$/.test(s) || out.some(o => o.whole === s)) return;
    const kind = inter ? 'inter' : us ? 'us' : state ? 'state' : 'plain';
    out.push({ kind, text: known ? known[1] : s, whole: s, w: 0 });
  });
  return out;
}
const SIGN = { font: 'bold', literal: true, align: 'center' }, WORD = { literal: true, align: 'center' };
const SIGN_H = 32, SIGN_TEXT = 22, WORD_TEXT = 23;
// A road's number, its middle at x, y, w px wide.
function shield(cv, kind, text, x, y, w) {
  const l = x - w / 2, t = y - SIGN_H / 2;
  if (kind === 'inter') {
    cv.roundRect(l - 2, t - 2, w + 4, SIGN_H + 4, 10, '#e8eef5');
    cv.roundRect(l, t, w, SIGN_H, 8, '#c92f3a');
    cv.fillRect(l, t + 8, w, 12, '#2456b0');
    cv.roundRect(l, t + 10, w, SIGN_H - 10, 8, '#2456b0');
    cv.text(text, x, y + 11.5, SIGN_TEXT, '#ffffff', SIGN);
  } else if (kind === 'plain') {
    cv.roundRect(l - 2, t, w + 4, SIGN_H, 7, '#8e9cab');
    cv.roundRect(l, t + 2, w, SIGN_H - 4, 5, '#26323f');
    cv.text(text, x, y + 8, SIGN_TEXT, '#f3f6fa', SIGN);
  } else {
    cv.roundRect(l - 2, t - 1, w + 4, SIGN_H + 2, kind === 'us' ? 9 : SIGN_H / 2 + 1, C.casing);
    cv.roundRect(l, t + 1, w, SIGN_H - 2, kind === 'us' ? 7 : SIGN_H / 2 - 1, '#dfe6ee');
    cv.text(text, x, y + 8, SIGN_TEXT, '#11161c', SIGN);
  }
}

// ---- names ----
// Names and numbers in the picture. Where they stand is decided a few times a second; in between they move with the
// ground. One that shows stays as long as there is room for it.
const LAY_MS = 350, FADE_MS = 240;
const STAYS_MS = 2500;                       // a name comes only where there will be room for it for so long
const STRAIGHT = 4;                          // metres that a straight part of a street may bend
const LOOKS = 400;                           // places looked at, at most
const APART = 1000;                          // px between two times the same name
const ASIDE = 230;                           // px beside the way ahead: where names read best
const RIM = 14;                              // px from the picture's edge where a name begins to go

// The straight parts of the roads that have a name or a number.
class Parts {
  constructor() {
    this.ends = new Float32Array(4 * 4000);  // e, n where each begins and ends
    this.kind = new Uint8Array(4000);        // its road's class
    this.word = [];                          // and what that is called: see Names._word()
    this.count = 0;
  }
  clear() { this.count = 0; this.word.length = 0; }
  add(ea, na, eb, nb, word, kind) {
    if (!word || Math.abs(eb - ea) + Math.abs(nb - na) < 30) return;
    if (this.count === this.kind.length) {
      this.ends = wider(this.ends, this.count * 8);
      this.kind = wider(this.kind, this.count * 2);
    }
    const o = this.count * 4;
    this.ends[o] = ea; this.ends[o + 1] = na; this.ends[o + 2] = eb; this.ends[o + 3] = nb;
    this.kind[this.count++] = kind;
    this.word.push(word);
  }
}

class Names {
  constructor() {
    this.byName = new Map();
    this.byRef = new Map();
    this.shown = [];
    this.order = [];
    this.turn = 0;
    this.was = { e: 0, n: 0, sin: 0, cos: 1, t: -Infinity };      // where the car was at the last lay(),
    this.ahead = this.right = this.sin = 0; this.cos = 1;         // and how far it moves and turns in STAYS_MS
  }

  // What to write for a name or a number, null where nothing can be written.
  _word(map, text, sign) {
    let word = map.get(text);
    if (word !== undefined) return word;
    if (map.size > 10000) map.clear();
    const signs = sign ? shields(text) : null, out = sign ? '' : short(text);
    // (North and South of one street count as the same name)
    word = (sign ? signs.length : out && out.length < 34)
      ? { text: out, base: out.replace(/^[NSEW] /, ''), signs, w: 0, h: 0, spots: [] } : null;
    map.set(text, word);
    return word;
  }
  _measure(cv, w) {
    if (w.w) return;
    if (!w.signs) { w.w = cv.textWidth(w.text, WORD_TEXT, WORD) + 20; w.h = 31; return; }
    w.w = -8; w.h = SIGN_H + 4;
    w.signs.forEach((s) => {
      s.w = Math.max(32, cv.textWidth(s.text, SIGN_TEXT, SIGN) + (s.kind === 'state' ? 20 : 14));
      w.w += s.w + 8;
    });
  }

  // The straight parts of a road that lies in the points from..to-1: as long as every place on it is within STRAIGHT
  // metres of the line (the same as in trace()).
  find(parts, road, lines, from, to, kind) {
    if (kind === CASED) return;
    const name = road.name && kind < TRUNK ? this._word(this.byName, road.name, false) : null;
    const ref = road.ref && kind >= MAIN ? this._word(this.byRef, road.ref, true) : null;
    if (!name && !ref) return;
    const E = lines.e, N = lines.n;
    let ea = E[from], na = N[from], eb = ea, nb = na, far = 0, lx = 0, ly = 0, rx = 0, ry = 0;
    for (let i = from + 1; i < to; i++) {
      let x = E[i] - ea, y = N[i] - na, m = x * x + y * y;
      const on = far > 0 && m >= far && rx * y - ry * x >= 0 && x * ly - y * lx >= 0;
      if (far > 0 && !on) {
        parts.add(ea, na, eb, nb, name, kind); parts.add(ea, na, eb, nb, ref, kind);
        ea = eb; na = nb; far = 0;
        x = E[i] - ea; y = N[i] - na; m = x * x + y * y;
      }
      if (m < 100) continue;
      const s = STRAIGHT / Math.sqrt(m), nlx = x - y * s, nly = y + x * s, nrx = x + y * s, nry = y - x * s;
      if (!on || nlx * ly - nly * lx > 0) { lx = nlx; ly = nly; }
      if (!on || rx * nry - ry * nrx > 0) { rx = nrx; ry = nry; }
      eb = E[i]; nb = N[i]; far = m;
    }
    parts.add(ea, na, eb, nb, name, kind); parts.add(ea, na, eb, nb, ref, kind);
  }

  // Decides anew. What is taken in the picture is in TAKEN. from: where in P the roads of each class begin. least: the
  // least class that is named. at: true in the first picture, which shows them at once.
  lay(cv, cam, area, now, parts, from, most, mostSigns, least, at) {
    this._onward(cam, now);
    const shown = this.shown, x0 = area.x + RIM, x1 = area.x + area.w - RIM, y1 = area.y + area.h - RIM;
    const y0 = area.y + (cam.q > 0 ? area.h * 0.13 : RIM);
    let names = 0, signs = 0;
    for (let i = 0; i < shown.length; i++) {
      const s = shown[i], w = s.word, x = s.x, y = s.y, hw = w.w / 2, hh = w.h / 2;
      if (!s.on) continue;
      s.on = s.kind >= least && x - hw > x0 && x + hw < x1 && y - hh > y0 && y + hh < y1 && clear(s.kind, x, y, 0.3)
        && free(x, y, hw, hh, 0, fixed) && free(x, y, hw - 16, hh - 10, fixed, taken);
      if (!s.on) continue;
      this._take(w, x, y);
      if (w.signs) signs++; else names++;
    }
    if (names >= most && signs >= mostSigns) return;
    const order = this._best(cam, area, parts, least);
    let looks = LOOKS;
    for (let i = 0; i < order.length && looks > 0; i++) {
      const spot = order[i], w = spot.word, kind = spot.kind;
      if (w.signs ? signs >= mostSigns : names >= most) continue;
      this._measure(cv, w);
      if (w.w > 330) continue;
      const xa = spot.xa, ya = spot.ya, dx = spot.xb - xa, dy = spot.yb - ya, l = Math.hypot(dx, dy);
      const steep = Math.abs(dy) > 0.35 * Math.abs(dx), hw = w.w / 2, hh = w.h / 2;
      if (!w.signs && l < (steep ? 48 : w.w * 0.85)) continue;           // it would hide the street it names
      const best = nearestTo(area, cam, xa, ya, dx, dy);
      for (let k = 0; k < 17 && looks > 0; k++) {
        // from the best place on it to both sides
        const part = best + (k & 1 ? 1 : -1) * ((k + 1) >> 1) * (steep ? 26 : 46) / l;
        if (part < 0.03 || part > 0.97) continue;
        const y = ya + dy * part;
        let x = xa + dx * part;
        looks--;
        if (y - hh < y0 || y + hh > y1 - 26 || !clear(kind, x, y, 0.5)) continue;
        if (!free(x, y, hw, hh, 0, taken)) {
          // Numbers may stand beside the middle of the road, away from the way ahead.
          if (!w.signs) continue;
          x += (hw - 12) * (x < V.cx ? -1 : 1);
          if (!free(x, y, hw, hh, 0, taken)) continue;
        }
        if (x - hw < x0 + 10 || x + hw > x1 - 10 || !this._stays(x, y, hw, hh) || this._twice(w, x)) continue;
        // (a number on a motorway can be nobody else's)
        if (kind < TRUNK && crossed(x, y, dx, dy, hw, hh, steep ? hh + 3 : 28, kind, from)) continue;
        const g = cam.back(x, y);
        shown.push({ word: w, kind, e: g[0], n: g[1], x, y, a: at ? 1 : 0, on: true });
        this._take(w, x, y);
        if (w.signs) signs++; else names++;
        break;
      }
    }
  }
  // Room round it as well: names in a pile look like a list.
  _take(w, x, y) { take(x - w.w / 2 - 22, y - w.h / 2 - 15, x + w.w / 2 + 22, y + w.h / 2 + 15); }
  // Whether the same name, or one of the same numbers, is close by.
  _twice(word, x) {
    for (let i = 0; i < this.shown.length; i++) {
      const s = this.shown[i], o = s.word;
      if (!s.on || Math.abs(s.x - x) > APART || !o.signs !== !word.signs) continue;
      if (!o.signs) { if (o.base === word.base) return true; continue; }
      for (let j = 0; j < o.signs.length; j++) {
        for (let k = 0; k < word.signs.length; k++) if (o.signs[j].whole === word.signs[k].whole) return true;
      }
    }
    return false;
  }
  // How the picture goes on: as the car has moved and turned since the last time.
  _onward(cam, now) {
    const o = this.was, ms = now - o.t, close = Math.abs(cam.e - o.e) + Math.abs(cam.n - o.n) < 200;
    const f = ms > 0 && ms < 2000 && close ? STAYS_MS / ms : 0, de = (cam.e - o.e) * f, dn = (cam.n - o.n) * f;
    const turn = f ? Math.atan2(cam.sin * o.cos - cam.cos * o.sin, cam.cos * o.cos + cam.sin * o.sin) * f : 0;
    this.ahead = de * cam.sin + dn * cam.cos; this.right = de * cam.cos - dn * cam.sin;
    this.sin = Math.sin(turn); this.cos = Math.cos(turn);
    o.e = cam.e; o.n = cam.n; o.sin = cam.sin; o.cos = cam.cos; o.t = now;
  }
  // Whether a name there is still in the picture, and clear of the cards, that much later.
  _stays(x, y, hw, hh) {
    const w = sizeAt(y), a = (V.cy - y) / (V.t * w) - this.ahead, r = (x - V.cx) / (V.k * w) - this.right;
    const ahead = r * this.sin + a * this.cos, right = r * this.cos - a * this.sin, deep = 1 + ahead * V.q;
    if (deep < BEHIND) return false;
    const u = V.cx + V.k * right / deep, v = V.cy - V.t * ahead / deep;
    return u - hw > V.x0 + RIM && u + hw < V.x1 - RIM && v + hh < V.y1 - RIM && free(u, v, hw, hh, 0, fixed);
  }

  // For each word that shows the best straight part of its roads on either side of the way ahead; the best first. For
  // a number it is the best in each of four heights as well: motorways bend.
  _best(cam, area, parts, least) {
    const order = this.order, turn = ++this.turn;
    order.length = 0;
    for (let i = 0; i < parts.count; i++) {
      const kind = parts.kind[i], word = parts.word[i];
      if (kind < least || !shows(cam, parts.ends, i * 4)) continue;
      const xa = SHOWN[0], ya = SHOWN[1], dx = SHOWN[2] - xa, dy = SHOWN[3] - ya, l = Math.hypot(dx, dy);
      if (l < (word.signs ? 8 : 34)) continue;
      const best = nearestTo(area, cam, xa, ya, dx, dy), x = xa + dx * best, y = ya + dy * best;
      if (!clear(kind, x, y, 0.5)) continue;
      const score = kind * 110 + Math.min(l, 260) * 0.4 + (word.signs ? 160 : 0)
        - Math.abs(Math.abs(x - V.cx) - ASIDE) * 0.5 - Math.abs(y - V.cy + area.h * 0.36) * 0.8;
      const height = word.signs ? Math.max(0, Math.min(3, Math.floor((y - V.y0) / area.h * 4))) : 0;
      const which = height * 2 + (x < V.cx ? 0 : 1);
      let s = word.spots[which];
      if (!s) { s = { word, kind: 0, score: 0, turn: 0, xa: 0, ya: 0, xb: 0, yb: 0 }; word.spots[which] = s; }
      if (s.turn === turn && s.score >= score) continue;
      if (s.turn !== turn) { s.turn = turn; order.push(s); }
      s.kind = kind; s.score = score; s.xa = xa; s.ya = ya; s.xb = SHOWN[2]; s.yb = SHOWN[3];
    }
    return order.sort(byScore);
  }

  // Moves them with the ground, fades them, draws them.
  draw(cv, cam, dt) {
    const shown = this.shown;
    let kept = 0;
    for (let i = 0; i < shown.length; i++) {
      const s = shown[i], w = s.word, hw = w.w / 2, hh = w.h / 2;
      s.a = Math.max(0, Math.min(1, s.a + (s.on ? dt : -dt) / FADE_MS));
      if (!cam.to(s.e, s.n) || (!s.on && s.a === 0)) continue;
      const x = cam.x, y = cam.y, room = Math.min(x - hw - V.x0, V.x1 - x - hw, y - hh - V.y0, V.y1 - y - hh);
      s.x = x; s.y = y;
      shown[kept++] = s;
      if (room < RIM) s.on = false;                    // it fades out on its way to the edge
      if (room < 2 || s.a === 0) continue;
      if (s.a < 1) cv.alpha(s.a);
      if (w.signs) {
        let left = x - hw;
        for (let k = 0; k < w.signs.length; k++) {
          const g = w.signs[k];
          shield(cv, g.kind, g.text, left + g.w / 2, y, g.w);
          left += g.w + 8;
        }
      } else {
        cv.roundRect(x - hw, y - hh, w.w, w.h, hh, PILL);
        cv.text(w.text, x, y + 8, WORD_TEXT, s.kind >= MAIN ? NAME : QUIET, WORD);
      }
      if (s.a < 1) cv.alpha(1);
    }
    shown.length = kept;
  }
}

// Whether roads of this class are clear to see at a place in the picture. least: this part of their colour or more.
function clear(kind, x, y, least) {
  const w = sizeAt(y), r = ROADS[kind];
  if (!(V.k * w > r.from + (r.full - r.from) * least)) return false;
  return kind > MINOR || Math.hypot((x - V.cx) / (V.k * w), (V.cy - y) / (V.t * w)) < V.small * (1 - least * 0.4);
}
// Where a straight part of the ground is in the picture, cut to it: xa, ya, xb, yb into SHOWN. False: it is not in it.
const BOX = new Float32Array(4), SHOWN = new Float64Array(4);
function shows(cam, list, o) {
  const ea = list[o], na = list[o + 1], eb = list[o + 2], nb = list[o + 3], de = eb - ea, dn = nb - na;
  BOX[0] = Math.min(ea, eb); BOX[1] = Math.min(na, nb); BOX[2] = Math.max(ea, eb); BOX[3] = Math.max(na, nb);
  if (!seen(BOX, 0)) return false;
  const da = 1 + ((ea - V.e) * V.sin + (na - V.n) * V.cos) * V.q, db = da + (de * V.sin + dn * V.cos) * V.q;
  const least = BEHIND * 1.01;                         // (a little in front of the camera)
  if (da < least && db < least) return false;
  const a = da < least ? (least - da) / (db - da) : 0, b = db < least ? (da - least) / (da - db) : 1;
  if (!cam.to(ea + de * a, na + dn * a)) return false;
  const xa = cam.x, ya = cam.y;
  if (!cam.to(ea + de * b, na + dn * b)) return false;
  const dx = cam.x - xa, dy = cam.y - ya;
  if (!cut(xa, ya, dx, dy, V.x0, V.y0, V.x1, V.y1)) return false;
  SHOWN[0] = xa + dx * CUT[0]; SHOWN[1] = ya + dy * CUT[0]; SHOWN[2] = xa + dx * CUT[1]; SHOWN[3] = ya + dy * CUT[1];
  return true;
}
// Names read best beside the way ahead, not on it: the part of a line nearest to one of two places there.
function nearestTo(area, cam, xa, ya, dx, dy) {
  const l = dx * dx + dy * dy || 1, side = xa + dx / 2 < cam.cx ? -1 : 1, y = cam.cy - area.h * 0.36;
  return Math.max(0.06, Math.min(0.94, ((cam.cx + side * ASIDE - xa) * dx + (y - ya) * dy) / l));
}
// Whether a name there, on a road with this direction, would seem to be another road's: one that crosses it within
// `room` px of the middle, a more important one under more than the ends of the name, a motorway anywhere under it.
function crossed(x, y, dx, dy, hw, hh, room, kind, from) {
  const l = Math.hypot(dx, dy) || 1;
  for (let c = 0; c < ROADS.length; c++) {
    const w = c >= TRUNK ? hw + 6 : c > kind ? Math.max(room, hw * 0.62) : room, h = c > kind ? hh : room;
    for (let i = from[c]; i < from[c + 1]; i++) {
      const o = i * 5, xa = P[o] - x, ya = P[o + 1] - y, xb = P[o + 2] - x, yb = P[o + 3] - y;
      if ((xa < -w && xb < -w) || (xa > w && xb > w) || (ya < -h && yb < -h) || (ya > h && yb > h)) continue;
      const ex = xb - xa, ey = yb - ya, m = ex * ex + ey * ey || 1;
      if (c > kind) { if (cut(xa, ya, ex, ey, -w, -h, w, h)) return true; continue; }
      if (Math.abs(dx * ey - dy * ex) < 0.35 * l * Math.sqrt(m)) continue;      // it runs beside this one
      const s = Math.max(0, Math.min(1, -(xa * ex + ya * ey) / m)), px = xa + ex * s, py = ya + ey * s;
      if (px * px + py * py < room * room) return true;
    }
  }
  return false;
}

// ---- alerts ----
// Which one stays where two lie on each other. The driver has least time for the first ones.
const WEIGHT = new Map([
  ['police', 3], ['accident', 3], ['closed', 3], ['camera', 3], ['hazard', 2], ['works', 2], ['weather', 2],
]);
const GROW_MS = 200, MOST_ICONS = 40;
const FLAG = 25;                                    // px: half the size of the destination's badge

// A badge over its place on the ground: a point leads down to it.
function pin(cv, kind, x, y, r, main, across) {
  const low = y + r * 1.3;
  if (main) { cv.circle(x, y, r + 8, '#2f8cff59'); cv.circle(x, y, r + 4.5, C.blue); }
  tip(cv, x, y + r * 0.7, r * 0.52 + 2, low + 2.5, '#070b10');
  tip(cv, x, y + r * 0.7, r * 0.52, low, main ? C.blue : across ? '#93a0ae' : '#ffffff');
  icon(cv, kind, x, y, r, across);
}
function tip(cv, x, top, h, low, colour) {
  Q[0][0] = x - h; Q[0][1] = top; Q[1][0] = x + h; Q[1][1] = top;
  Q[2][0] = x + 1; Q[2][1] = low; Q[3][0] = x - 1; Q[3][1] = low;
  cv.quad(Q, colour);
}
function covers(keep, x, y) {
  for (let i = 0; i < keep.length; i++) {
    const k = keep[i];
    if (k && x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h) return true;
  }
  return false;
}
// What usually lies over the map: a card at the top left, buttons along the right edge, a line at the bottom.
const USUAL = [{ x: 0, y: 0, w: 430, h: 200 }, { x: 0, y: 0, w: 90, h: 0 }, { x: 0, y: 0, w: 500, h: 60 }];
function usual(area) {
  USUAL[0].x = area.x + 14; USUAL[0].y = area.y + 14;
  USUAL[1].x = area.x + area.w - 104; USUAL[1].y = area.y; USUAL[1].h = area.h;
  USUAL[2].x = area.x + area.w / 2 - 250; USUAL[2].y = area.y + area.h - 84;
  return USUAL;
}

// ---- the map ----
const PORTION = 1000;                               // so many new roads are made ready in one picture
// Roads made ready to be drawn. group: the first line of each class.
function town() {
  return { net: new Lines(24000, 9000), group: new Int32Array(ROADS.length + 1), parts: new Parts() };
}

class MapView {
  constructor() {
    // The places that other things cover, [{ x, y, w, h }]: no name stands there, and an alert under them is not
    // pressed. To be set before draw(). null: the usual ones.
    this.keep = null;
    this.town = town();
    this.next = town();                             // the one being made ready
    this.work = null;                               // what is left to do for it: see _make()
    this.list = [];
    this.ends = new Map();
    this.from = new Int32Array(ROADS.length + 1);   // the first piece of each class in this picture
    this.names = new Names();
    this.way = new Lines(3000, 200);
    this.slow = new Lines(4000, 300);
    this.marks = [];
    this.markOf = new Map();
    this.turn = 0;
    this.order = [];
    this.hits = [];
    this.spare = [];
    this.pieces = 0;                                // in the last picture
    this.e = this.n = 0;
    this._forget();
  }
  _forget() {
    this.netOf = this.netVersion = this.wayOf = this.slowOf = this.marksOf = undefined;
    this.work = null;
    this.town.net.clear();
    this.town.group.fill(0);
    this.town.parts.clear();
    this.way.clear();
    this.slow.clear();
    this.marks.length = 0;
    this.markOf.clear();
    this.names.shown.length = 0;
    this.chosen = null;
    this.last = null;                 // when the picture before was drawn
    this.laid = -Infinity;            // and when names and alerts were last sorted out
    this.laidFor = '';
  }

  // ---- what comes from the scene ----
  // New roads are made ready beside the old ones, some in each picture: all at once would hold up that picture. At
  // first, and where they change faster than that, it is all at once.
  _net(roads, version, smooth) {
    if (roads !== this.netOf || (version !== undefined && !Object.is(version, this.netVersion))) {
      const hurry = !smooth || this.netOf === undefined || this.work !== null;
      this.netOf = roads;
      this.netVersion = version;
      this.work = this._make(this.next, Array.isArray(roads) ? roads : [], hurry ? Infinity : PORTION);
    }
    if (this.work === null || !this.work.next().done) return;
    const done = this.next;
    this.next = this.town;
    this.town = done;
    this.work = null;
  }
  // Class by class: the roads as long lines, and the parts of them that a name can stand on. It pauses after every
  // `portion` roads.
  * _make(into, all, portion) {
    const net = into.net, list = this.list;
    let some = 0;
    net.clear();
    into.parts.clear();
    for (let c = 0; c < ROADS.length; c++) {
      into.group[c] = net.count;
      list.length = 0;
      for (let i = 0; i < all.length; i++) {
        const r = all[i], pts = r && CLASS[r.rank] === c ? r.pts : null;
        if (Array.isArray(pts) && pts.length > 1 && pts[0] && pts[pts.length - 1]) list.push(r);
      }
      const mate = this._mates(list), done = new Uint8Array(list.length);
      some += list.length / 2;
      // First the chains that have an end, then the rings.
      for (let turn = 0; turn < 2; turn++) {
        for (let i = 0; i < list.length; i++) {
          if (done[i] || (!turn && mate[2 * i] >= 0 && mate[2 * i + 1] >= 0)) continue;
          if (some >= portion) { some = 0; yield; }
          some += this._chain(into, list, mate, done, mate[2 * i] < 0 ? 2 * i : 2 * i + 1, c);
        }
      }
    }
    into.group[ROADS.length] = net.count;
    list.length = 0;
  }
  // The roads that go on from one to the next. end: where the first is entered, numbered as in _mates(). Returns how
  // many they are.
  _chain(into, list, mate, done, end, c) {
    const net = into.net;
    let on = false, same = null, start = 0, count = 0;  // the roads of one name in it, from the point `start` on
    while (end >= 0 && !done[end >> 1]) {
      const r = list[end >> 1], from = net.points;
      done[end >> 1] = 1;
      count++;
      on = net.add(r.pts, 0, r.pts.length, c, (end & 1) === 1, on);
      if (!on || !same || same.name !== r.name || same.ref !== r.ref) {
        if (same) this.names.find(into.parts, same, net, start, from, c);
        same = on ? r : null;
        start = from;
      }
      end = mate[end ^ 1];
    }
    if (same) this.names.find(into.parts, same, net, start, net.points, c);
    return count;
  }
  // Which road goes on where one ends. The ends are numbered: 2 i the first point of road i, 2 i + 1 its last. The map
  // cuts a street into many short roads; put together again they are fewer pieces to draw, without seams.
  _mates(list) {
    const ends = this.ends, count = list.length * 2, de = new Float32Array(count), dn = new Float32Array(count);
    const mate = new Int32Array(count).fill(-1), next = new Int32Array(count);      // next: another one at that place
    ends.clear();
    for (let i = 0; i < count; i++) {
      const r = list[i >> 1], pts = r.pts, z = pts.length - 1, name = i & 1 ? r.last : r.first, top = ends.get(name);
      const p = i & 1 ? pts[z] : pts[0], q = i & 1 ? pts[z - 1] : pts[1];
      const e = q ? q[0] - p[0] : 0, n = q ? q[1] - p[1] : 0, l = Math.sqrt(e * e + n * n) || 1;
      de[i] = e / l; dn[i] = n / l;
      next[i] = top === undefined ? -1 : top;
      if (name !== undefined) ends.set(name, i);
    }
    // At each place the two that go on straightest belong together, then the next two.
    ends.forEach((top) => {
      for (;;) {
        let best = -0.8, a = -1, b = -1;
        for (let i = top; i >= 0; i = next[i]) {
          if (mate[i] >= 0) continue;
          for (let j = next[i]; j >= 0; j = next[j]) {
            if (mate[j] >= 0 || i >> 1 === j >> 1) continue;
            const cos = de[i] * de[j] + dn[i] * dn[j];
            if (cos < best) { best = cos; a = i; b = j; }
          }
        }
        if (a < 0) return;
        mate[a] = b; mate[b] = a;
      }
    });
    return mate;
  }
  _jams(jams) {
    if (jams === this.slowOf) return;
    this.slowOf = jams;
    this.slow.clear();
    const all = Array.isArray(jams) ? jams : [];
    // The worst last, so that they lie on top.
    for (let level = 1; level <= CLOSED; level++) {
      for (let i = 0; i < all.length; i++) {
        const j = all[i];
        if (!j || !Array.isArray(j.pts)) continue;
        const own = j.closed || j.level >= CLOSED ? CLOSED : Math.max(1, Math.min(CLOSED - 1, Math.round(j.level) || 1));
        if (own === level) this.slow.addLong(j.pts, level, PART);
      }
    }
  }

  // ---- what lies on the ground ----
  _roads(cv, zoom) {
    const net = this.town.net, group = this.town.group, box = net.box, from = this.from, swell = Math.pow(zoom, SWELL);
    const within = V.small, small = Math.min(1, (zoom - NONE_BELOW) * 10);
    for (let c = 0; c < ROADS.length; c++) {
      const r = ROADS[c], wide = r.wide * swell, least = c === CASED ? FAINT : 1;
      from[c] = used;
      let start = 0, end = 0, was = 0;                 // the run of points that are drawn in one go, and its shade
      for (let i = group[c]; i < group[c + 1]; i++) {
        const b = i * 4;
        let shade = 0;
        if (seen(box, b) && (c > MINOR || within > 0)) {
          const de = (box[b] + box[b + 2]) / 2 - V.e, dn = (box[b + 1] + box[b + 3]) / 2 - V.n;
          const deep = Math.max(BEHIND, 1 + (de * V.sin + dn * V.cos) * V.q);
          let part = (zoom / deep - r.from) / (r.full - r.from);
          if (c <= MINOR) part = Math.min(part, (1 - Math.sqrt(de * de + dn * dn) / within) * 3) * small;
          shade = part >= 1 ? TONES : part > 0 ? Math.floor(part * TONES) : 0;
          if (shade < least) shade = 0;
        }
        if (was && shade === was && net.on[i]) { end = net.first[i + 1]; continue; }
        if (was) trace(net, start, end, wide, was);
        start = net.first[i]; end = net.first[i + 1]; was = shade;
      }
      if (was) trace(net, start, end, wide, was);
      if (c < CASED) paint(cv, from[c], used, wide, r.least, 0, SHADES[c]);
    }
    from[ROADS.length] = used;
    // Links, trunk roads and motorways: first the dark edge of all, then the roads, so that they flow into each other.
    for (let c = CASED; c < ROADS.length; c++) {
      paint(cv, from[c], from[c + 1], ROADS[c].wide * swell, ROADS[c].least, c === CASED ? 2 : 2.6, CASING);
    }
    for (let c = CASED; c < ROADS.length; c++) {
      paint(cv, from[c], from[c + 1], ROADS[c].wide * swell, ROADS[c].least, 0, SHADES[c]);
    }
  }
  // From the car on. What lies behind it is gone.
  _route(cv, route, zoom) {
    const l = route && route.line, line = l && Array.isArray(l.pts) && Array.isArray(l.at) ? l : null, way = this.way;
    this.wayFrom = this.wayTo = used;
    if (line !== this.wayOf) { this.wayOf = line; way.clear(); if (line) way.addLong(line.pts, 0, PART); }
    if (!line || !way.count) return;
    const at = line.at, s = real(route.s) ? Math.max(0, route.s) : 0;
    let low = 0, high = at.length - 1;                       // the last point the car has passed
    while (low < high) { const mid = (low + high + 1) >> 1; if (at[mid] <= s) low = mid; else high = mid - 1; }
    if (low >= at.length - 1) return;
    const part = Math.floor(low / PART), i = way.first[part] + low - part * PART;
    if (part >= way.count || i + 1 >= way.points) return;
    // Its first point is where the car is, for this picture only.
    const e = way.e[i], n = way.n[i], done = at[low + 1] > at[low] ? (s - at[low]) / (at[low + 1] - at[low]) : 0;
    way.e[i] += (way.e[i + 1] - e) * done; way.n[i] += (way.n[i + 1] - n) * done;
    const wide = LINE * Math.pow(zoom, SWELL);
    traceAll(way, part, way.count, wide, i);
    way.e[i] = e; way.n[i] = n;
    this.wayTo = used;
    paint(cv, this.wayFrom, used, wide, 4.5, 2.4, ROUTE_EDGE);
    paint(cv, this.wayFrom, used, wide, 4.5, 0, ROUTE);
  }
  _traffic(cv, cam, zoom) {
    const slow = this.slow, from = used, wide = SLOW * Math.pow(zoom, SWELL);
    traceAll(slow, 0, slow.count, wide, 0);
    this.slowFrom = from; this.slowTo = used;
    paint(cv, from, used, wide, 3, 1.6, SLOW_EDGE);
    paint(cv, from, used, wide, 3, 0, JAM);
    dashed = 0;
    for (let i = slow.count - 1; i >= 0 && slow.kind[i] === CLOSED; i--) {
      if (seen(slow.box, i * 4)) dashes(cv, cam, slow, i, wide * 0.5);
    }
  }

  // ---- what stands on it ----
  // True: they are new.
  _marks(alerts) {
    if (alerts === this.marksOf) return false;
    this.marksOf = alerts;
    const known = this.markOf, list = this.marks, all = Array.isArray(alerts) ? alerts : [], turn = ++this.turn;
    list.length = 0;
    for (let i = 0; i < all.length; i++) {
      const a = all[i], at = a && a.at2;
      if (!at || !real(at[0]) || !real(at[1])) continue;
      let m = known.get(a.id);
      if (!m) {
        m = { id: a.id, from: a, kind: '', e: 0, n: 0, a: 0, on: false, x: 0, y: 0, r: 0, weight: 0, score: 0, turn: 0 };
        known.set(a.id, m);
      }
      if (m.turn === turn) continue;                         // the same one twice
      m.turn = turn; m.from = a; m.kind = a.kind; m.e = at[0]; m.n = at[1];
      m.weight = WEIGHT.get(a.kind) || 1;
      list.push(m);
    }
    known.clear();
    for (let i = 0; i < list.length; i++) known.set(list[i].id, list[i]);
    return true;
  }
  // Where each alert stands now. A badge stands over its place, on a point. It shrinks on its way out of the picture:
  // it cannot be cut off at the edge.
  _place(cam, chosen) {
    const list = this.marks;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      m.r = 0;
      if (!cam.to(m.e, m.n)) continue;
      const x = cam.x, y = cam.y, size = cam.q > 0 ? 11 + 16 * Math.min(1.1, cam.w) : 22 + 4 * Math.min(1, cam.k);
      const room = Math.min(x - V.x0 - 9, V.x1 - 9 - x, (y - V.y0 - 9) / 2.3, V.y1 - 3 - y);
      const r = Math.min(size * (m.id === chosen ? 1.3 : 1), room);
      m.x = x; m.y = y - r * 1.3;
      m.r = r > 8 ? r : 0;
    }
  }
  // Which of those that lie on each other are shown. None lies on the destination's flag, which is at fx, fy.
  _thin(chosen, at, fx, fy, flag) {
    const list = this.marks, order = this.order;
    order.length = 0;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      if (!m.r) { m.on = false; continue; }
      m.score = m.id === chosen ? 1e9 : (m.weight - (m.from.other === true ? 3 : 0)) * 1000 + m.y + (m.on ? 300 : 0);
      order.push(m);
    }
    order.sort(byScore);
    for (let i = 0; i < order.length; i++) {
      const m = order[i];
      let room = i < MOST_ICONS && !(flag > 0 && Math.hypot(m.x - fx, m.y - fy) < (m.r + flag) * 0.8);
      for (let j = 0; j < i && room; j++) {
        const o = order[j], d = (m.r + o.r) * (m.on ? 0.82 : 0.98);
        if (o.on && (m.x - o.x) * (m.x - o.x) + (m.y - o.y) * (m.y - o.y) < d * d) room = false;
      }
      m.on = room;
      if (at) m.a = room ? 1 : 0;
    }
    list.sort(byDepth);
  }
  _icons(cv, dt, chosen, keep) {
    const list = this.marks;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < list.length; i++) {
        const m = list[i], main = m.id === chosen;
        if (main !== (pass === 1)) continue;
        m.a = Math.max(0, Math.min(1, m.a + (m.on ? dt : -dt) / GROW_MS));
        if (!m.r || !m.a) continue;
        const r = m.r * (0.5 + 0.5 * m.a);
        // (which side of the road it is for may change with the driver's way: the alert says so)
        pin(cv, m.kind, m.x, m.y + (m.r - r) * 1.3, r, main, m.from.other === true);
        if (m.on && !covers(keep, m.x, m.y)) this._hit(m, r);
      }
    }
  }
  _hit(m, r) {
    const i = this.hits.length, h = this.spare[i] || (this.spare[i] = { id: null, x: 0, y: 0, r: 0 });
    h.id = m.id; h.x = m.x; h.y = m.y; h.r = r;
    this.hits.push(h);
  }
  _car(cv, cam, car) {
    if (!cam.to(car.at[0], car.at[1])) return;
    const x = cam.x, y = cam.y, known = real(car.sin) && real(car.cos) && (car.sin !== 0 || car.cos !== 0);
    if (x - 42 < V.x0 || x + 42 > V.x1 || y - 42 < V.y0 || y + 42 > V.y1) return;
    cv.circle(x, y, 42, '#2f8cff20');
    if (known) {
      arrow(cv, x, y, 32, Math.atan2(car.sin, car.cos) - Math.atan2(cam.sin, cam.cos), cam.mode === 'tilt' ? 1 : 0);
      return;
    }
    cv.circle(x, y, 17, C.casing);
    cv.circle(x, y, 14.5, '#ffffff');
    cv.circle(x, y, 10, C.blue);
  }
  // Where no name may stand. First what does not move with the ground: under other things, round the car, on the way
  // ahead. Then the alerts, the flag, the route from the car on and the traffic, the worst first.
  _cover(keep, cam, area, fx, fy, flag) {
    taken = 0;
    for (let i = 0; i < keep.length; i++) {
      const k = keep[i];
      if (!k || !real(k.x) || !real(k.y) || !real(k.w) || !real(k.h)) continue;
      take(k.x - 5, k.y - 5, k.x + k.w + 5, k.y + k.h + 5);
    }
    take(cam.cx - 40, cam.cy - 40, cam.cx + 40, cam.cy + 40);
    const top = this.wayTo > this.wayFrom ? cam.cy - 120 : area.y;
    if (cam.mode !== 'north') take(cam.cx - 18, top, cam.cx + 18, cam.cy);
    fixed = taken;
    for (let i = 0; i < this.marks.length; i++) {
      const m = this.marks[i], r = m.r + 3;
      if (m.on && m.r) take(m.x - r, m.y - r, m.x + r, m.y + m.r * 1.35 + 3);
    }
    if (flag > 0) take(fx - flag - 3, fy - flag - 3, fx + flag + 3, fy + flag * 1.35 + 3);
    takeAlong(this.wayFrom, this.wayTo, 1, 9, 260);
    takeAlong(this.slowTo - 1, this.slowFrom - 1, -1, 5, 360);
  }

  // Draws one picture. Returns the alerts in it that can be pressed, [{ id, x, y, r }]: the same array each time, good
  // until the next picture. scene.now is in ms. Another array of roads, jams or alerts means other content, and so does
  // another version of the roads.
  draw(cv, area, scene, cam) {
    const s = scene || {}, car = s.car, smooth = s.smooth !== false, tilted = cam.mode === 'tilt';
    this.hits.length = 0;
    this.pieces = used = 0;
    cv.gradientRect(area.x, area.y, area.w, area.h, tilted ? GROUND : PLAIN);
    if (!car || !car.at || !real(car.at[0]) || !real(car.at[1])) { this._forget(); return this.hits; }
    // Somewhere else all of a sudden: nothing there is as it was.
    if (this.last !== null && Math.abs(car.at[0] - this.e) + Math.abs(car.at[1] - this.n) > 5000) this._forget();
    this.e = car.at[0]; this.n = car.at[1];
    const now = real(s.now) ? s.now : 0, first = this.last === null;
    const dt = first ? 0 : Math.max(0, Math.min(200, now - this.last));
    this.last = now;

    look(cam, area, smooth);
    this._net(s.roads, s.version, smooth);
    this._jams(s.jams);
    this._roads(cv, cam.k);
    this._route(cv, s.route, cam.k);
    this._traffic(cv, cam, cam.k);
    if (tilted) cv.gradientRect(area.x, area.y, area.w, area.h * HAZY, HAZE);

    const chosen = s.chosen === undefined ? null : s.chosen, keep = this.keep || usual(area);
    const view = cam.mode + area.w + area.h, other = first || view !== this.laidFor;
    const late = other || now - this.laid >= LAY_MS || now < this.laid;
    const fresh = this._marks(s.alerts) || chosen !== this.chosen;
    this.chosen = chosen;
    this._place(cam, chosen);
    const g = s.target, there = !!g && real(g[0]) && real(g[1]) && cam.to(g[0], g[1]);
    const fx = cam.x, fy = cam.y - FLAG * 1.3, side = Math.min(fx - V.x0, V.x1 - fx, fy - V.y0);
    const flag = there && side > FLAG + 3 && V.y1 - cam.y > 3 ? FLAG : 0;
    if (fresh || late) this._thin(chosen, other, fx, fy, flag);
    if (late) {
      const most = smooth ? 12 : 7, signs = smooth ? 6 : 4, least = smooth ? 0 : MAIN;
      this._cover(keep, cam, area, fx, fy, flag);
      this.names.lay(cv, cam, area, now, this.town.parts, this.from, most, signs, least, other);
      this.laid = now;
      this.laidFor = view;
    }
    this.names.draw(cv, cam, dt);
    if (flag) pin(cv, 'flag', fx, fy, flag, false);
    this._icons(cv, dt, chosen, keep);
    this._car(cv, cam, car);
    this.pieces = used;
    return this.hits;
  }
}

module.exports = { MapView, wanted };
