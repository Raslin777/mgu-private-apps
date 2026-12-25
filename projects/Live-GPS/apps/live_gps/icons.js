'use strict';
// The round badges for the kinds of alerts, the destination's flag, the arrow for the car and a few small signs, all
// drawn from plain shapes. Up to 40 badges are drawn 30 times a second: nothing here makes an array or an object
// while it draws.
const { KIND, DULL } = require('./look');

const EDGE = '#070b10', WHITE = '#ffffff', RIM = '#93a0ae', SHADE = '#c3d8f2', FLAG = { bg: '#1fa95b', fg: WHITE };
const BIG = 26;          // from this radius on there is room for the finer parts
const TURN = Math.PI / 180;

// The badge being drawn: its canvas, its middle, and how many pixels one unit is (the coloured disc has radius 1).
let g = null, ox = 0, oy = 0, k = 1;
const Q = [[0, 0], [0, 0], [0, 0], [0, 0]];
function quad(ax, ay, bx, by, cx, cy, dx, dy, c) {
  Q[0][0] = ox + ax * k; Q[0][1] = oy + ay * k; Q[1][0] = ox + bx * k; Q[1][1] = oy + by * k;
  Q[2][0] = ox + cx * k; Q[2][1] = oy + cy * k; Q[3][0] = ox + dx * k; Q[3][1] = oy + dy * k;
  g.quad(Q, c);
}
function dot(x, y, r, c) { g.circle(ox + x * k, oy + y * k, r * k, c); }
function line(ax, ay, bx, by, width, c) { g.line(ox + ax * k, oy + ay * k, ox + bx * k, oy + by * k, width * k, c); }
function box(x, y, w, h, r, c) { g.roundRect(ox + x * k, oy + y * k, w * k, h * k, r * k, c); }

// A star with five points: a kite for each, and a dot over the seams between them.
function star(x, y, r, c) {
  const inner = r * 0.42;
  for (let i = 0; i < 5; i++) {
    const a = i * 72 * TURN, l = a - 36 * TURN, n = a + 36 * TURN;
    quad(x, y, x + Math.sin(l) * inner, y - Math.cos(l) * inner, x + Math.sin(a) * r, y - Math.cos(a) * r,
      x + Math.sin(n) * inner, y - Math.cos(n) * inner, c);
  }
  dot(x, y, inner * 0.92, c);
}
// A crash: four fat diamonds across each other, the first `turn` degrees round from upright.
function crash(x, y, r, turn, c) {
  for (let i = 0; i < 4; i++) {
    const a = (turn + i * 45) * TURN, s = Math.sin(a), n = Math.cos(a), long = i & 1 ? r * 0.84 : r, wide = r * 0.47;
    quad(x + s * long, y - n * long, x + n * wide, y + s * wide, x - s * long, y + n * long, x - n * wide, y - s * wide, c);
  }
}
// A car from the side, its nose to the right. x: its middle, y: the road, w: half its length.
function carSide(x, y, w, c, gap) {
  box(x - w, y - w * 0.66, w * 2, w * 0.5, w * 0.18, c);
  quad(x - w * 0.74, y - w * 0.58, x - w * 0.44, y - w * 1.06, x + w * 0.2, y - w * 1.06, x + w * 0.6, y - w * 0.58, c);
  dot(x - w * 0.52, y - w * 0.18, w * 0.29, gap); dot(x + w * 0.52, y - w * 0.18, w * 0.29, gap);
  dot(x - w * 0.52, y - w * 0.18, w * 0.2, c); dot(x + w * 0.52, y - w * 0.18, w * 0.2, c);
}
// A car from the front. x: its middle, y: the road, w: half its width.
function carFront(x, y, w, c, gap) {
  box(x - w * 0.88, y - w * 0.44, w * 0.44, w * 0.44, w * 0.1, c); box(x + w * 0.44, y - w * 0.44, w * 0.44, w * 0.44, w * 0.1, c);
  box(x - w, y - w * 0.98, w * 2, w * 0.74, w * 0.2, c);
  quad(x - w * 0.62, y - w * 1.58, x + w * 0.62, y - w * 1.58, x + w * 0.86, y - w * 0.84, x - w * 0.86, y - w * 0.84, c);
  quad(x - w * 0.48, y - w * 1.38, x + w * 0.48, y - w * 1.38, x + w * 0.62, y - w * 0.97, x - w * 0.62, y - w * 0.97, gap);
  dot(x - w * 0.62, y - w * 0.6, w * 0.17, gap); dot(x + w * 0.62, y - w * 0.6, w * 0.17, gap);
}
// One of the cars behind it: only its outline shows between the others.
function carBehind(x, y, w, c) {
  box(x - w, y - w * 0.98, w * 2, w * 0.92, w * 0.2, c);
  quad(x - w * 0.6, y - w * 1.6, x + w * 0.6, y - w * 1.6, x + w * 0.86, y - w * 0.84, x - w * 0.86, y - w * 0.84, c);
}
// An exclamation mark, h high, round x, y.
function mark(x, y, h, c) {
  line(x, y - h * 0.4, x, y + h * 0.13, h * 0.21, c);
  dot(x, y + h * 0.39, h * 0.125, c);
}

const DRAW = {
  police(fg, bg, big) {
    box(-0.54, -0.62, 1.08, 0.7, 0.1, fg);
    quad(-0.54, -0.02, 0.54, -0.02, 0.32, 0.46, -0.32, 0.46, fg);
    quad(-0.33, 0.43, 0.33, 0.43, 0.02, 0.72, -0.02, 0.72, fg);
    star(0, -0.04, big ? 0.37 : 0.42, bg);
  },
  accident(fg, bg) {
    carSide(-0.2, 0.55, 0.54, fg, bg);
    crash(0.46, -0.2, 0.44, 12, fg);
  },
  hazard(fg, bg) {
    line(0, -0.5, 0.56, 0.42, 0.2, fg); line(0.56, 0.42, -0.56, 0.42, 0.2, fg); line(-0.56, 0.42, 0, -0.5, 0.2, fg);
    quad(0, -0.5, 0.56, 0.42, -0.56, 0.42, 0, -0.5, fg);
    mark(0, 0.08, 0.72, bg);
  },
  works(fg, bg, big) {
    box(-0.62, 0.42, 1.24, 0.2, 0.08, fg);
    quad(-0.13, -0.66, 0.13, -0.66, 0.42, 0.46, -0.42, 0.46, fg);
    quad(-0.225, -0.3, 0.225, -0.3, 0.29, -0.05, -0.29, -0.05, WHITE);
    if (big) quad(-0.337, 0.13, 0.337, 0.13, 0.384, 0.31, -0.384, 0.31, WHITE);
  },
  closed(fg) { box(-0.66, -0.2, 1.32, 0.4, 0.08, fg); },
  jam(fg, bg, big) {
    if (!big) { carFront(0, 0.54, 0.66, fg, bg); return; }
    carBehind(-0.44, 0.02, 0.3, fg); carBehind(0.44, 0.02, 0.3, fg);
    box(-0.56, -0.3, 1.12, 0.96, 0.2, bg);
    quad(-0.4, -0.42, 0.4, -0.42, 0.56, -0.16, -0.56, -0.16, bg);
    carFront(0, 0.6, 0.48, fg, bg);
  },
  weather(fg, bg, big) {
    const y = big ? -0.14 : 0.06;
    dot(-0.36, y + 0.12, 0.29, fg); dot(0.06, y - 0.14, 0.4, fg); dot(0.45, y + 0.15, 0.26, fg);
    box(-0.4, y + 0.08, 0.88, 0.33, 0.08, fg);
    if (big) { line(-0.28, 0.44, -0.36, 0.64, 0.1, fg); line(0.06, 0.44, -0.02, 0.64, 0.1, fg); line(0.4, 0.44, 0.32, 0.64, 0.1, fg); }
  },
  camera(fg, bg, big) {
    box(-0.26, -0.54, 0.46, 0.3, 0.08, fg);
    box(-0.66, -0.36, 1.32, 0.86, 0.14, fg);
    dot(0, 0.07, 0.31, bg); dot(0, 0.07, 0.16, fg);
    if (big) dot(0.47, -0.17, 0.07, bg);
  },
  other(fg) { mark(0, 0, 1.24, fg); },
  flag(fg, bg, big) {
    line(-0.38, -0.56, -0.38, 0.62, 0.13, fg);
    quad(-0.38, -0.6, 0.6, -0.5, 0.6, 0.14, -0.38, 0.04, fg);
    if (big) {
      quad(-0.05, -0.532, 0.26, -0.5, 0.26, -0.225, -0.05, -0.256, bg);
      quad(-0.31, -0.283, -0.05, -0.256, -0.05, 0.02, -0.31, -0.007, bg);
      quad(0.26, -0.225, 0.53, -0.198, 0.53, 0.078, 0.26, 0.05, bg);
    }
  },
};

// A round badge with its middle at x, y. kind: one of look.KIND, or 'flag' for the destination; any other: 'other'.
// across: it is for the other side of the driver's road. Then it is dull, and has two arrows that pass each other at its
// top right.
function icon(cv, kind, x, y, r, across) {
  const known = kind === 'flag' ? FLAG : Object.prototype.hasOwnProperty.call(KIND, kind) ? KIND[kind] : null;
  const c = (across === true && DULL[known ? kind : 'other']) || known || KIND.other, draw = DRAW[known ? kind : 'other'] || DRAW.other, rim = Math.max(1.6, r * 0.065);
  cv.circle(x, y, r + 1.5, EDGE);
  cv.circle(x, y, r, across === true ? RIM : WHITE);
  cv.circle(x, y, r - rim, c.bg);
  g = cv; ox = x; oy = y; k = r - rim;
  draw(c.fg, c.bg, r >= BIG);
  g = null;
  if (across === true) passing(cv, x + r * 0.74, y - r * 0.74, Math.max(8.5, r * 0.4));
}
// Two arrows side by side, one up and one down: the other side of the road.
function passing(cv, x, y, r) {
  cv.circle(x, y, r + 1.5, EDGE);
  cv.circle(x, y, r, WHITE);
  g = cv; ox = x; oy = y; k = r;
  line(-0.34, 0.52, -0.34, -0.1, 0.24, EDGE); quad(-0.34, -0.68, 0.02, -0.06, -0.7, -0.06, -0.34, -0.68, EDGE);
  line(0.34, -0.52, 0.34, 0.1, 0.24, EDGE); quad(0.34, 0.68, 0.7, 0.06, -0.02, 0.06, 0.34, 0.68, EDGE);
  g = null;
}

// The arrow's corners on the picture: the tip, the right tail, the notch, the left tail.
const ACROSS = [0, 0.74, 0, -0.74], ALONG = [1, -0.8, -0.44, -0.8];
const P = [[0, 0], [0, 0], [0, 0], [0, 0]];
function half(cv, tail, up, colour) {
  Q[0][0] = P[0][0]; Q[0][1] = P[0][1] - up; Q[1][0] = P[tail][0]; Q[1][1] = P[tail][1] - up;
  Q[2][0] = P[2][0]; Q[2][1] = P[2][1] - up; Q[3][0] = P[0][0]; Q[3][1] = P[0][1] - up;
  cv.quad(Q, colour);
}
// The car. angle: in radians, 0 up, clockwise. tilt: 0 seen from above, 1 lying back as far as the tilted map does.
function arrow(cv, x, y, r, angle, tilt) {
  const lean = Math.max(0, Math.min(1, Number(tilt) || 0)), a = Number(angle) || 0, s = Math.sin(a), n = Math.cos(a);
  const flat = 1 - 0.33 * lean, thick = r * 0.17 * lean, edge = Math.max(5, r * 0.3);
  for (let i = 0; i < 4; i++) {
    P[i][0] = x + (ACROSS[i] * n + ALONG[i] * s) * r;
    P[i][1] = y + (ACROSS[i] * s - ALONG[i] * n) * r * flat + thick / 2;
  }
  for (let i = 0; i < 4; i++) {
    const b = P[(i + 1) & 3];
    cv.line(P[i][0], P[i][1], b[0], b[1], edge, EDGE);
    if (thick > 0.5) cv.line(P[i][0], P[i][1] - thick, b[0], b[1] - thick, edge, EDGE);
  }
  if (thick > 0.5) { half(cv, 1, 0, '#2468bd'); half(cv, 3, 0, '#2468bd'); }
  // (the line fills the seam between the halves, where the road would show through)
  cv.line(P[0][0], P[0][1] - thick, P[2][0], P[2][1] - thick, 2, SHADE);
  half(cv, 1, thick, SHADE); half(cv, 3, thick, WHITE);
}

// The car in a sign: a small arrow up, `wide` to each side and `high` up and down.
function pointer(y, wide, high, c) {
  quad(0, y - high, wide, y + high, 0, y + high * 0.5, 0, y - high, c);
  quad(0, y - high, 0, y + high * 0.5, -wide, y + high, 0, y - high, c);
  line(0, y - high * 0.7, 0, y + high * 0.4, 0.04, c);
}
// Small signs in one colour, s high, round x, y. `gap` is the colour behind, for the parts left open.
const SIGN = {
  plus(c) { line(-0.36, 0, 0.36, 0, 0.17, c); line(0, -0.36, 0, 0.36, 0.17, c); },
  minus(c) { line(-0.36, 0, 0.36, 0, 0.17, c); },
  close(c) { line(-0.3, -0.3, 0.3, 0.3, 0.15, c); line(-0.3, 0.3, 0.3, -0.3, 0.15, c); },
  up(c) { line(-0.34, 0.17, 0, -0.17, 0.16, c); line(0, -0.17, 0.34, 0.17, 0.16, c); },
  down(c) { line(-0.34, -0.17, 0, 0.17, 0.16, c); line(0, 0.17, 0.34, -0.17, 0.16, c); },
  check(c) { line(-0.36, 0.02, -0.1, 0.28, 0.15, c); line(-0.1, 0.28, 0.38, -0.28, 0.15, c); },
  thumb(c) {
    box(-0.5, -0.06, 0.2, 0.52, 0.05, c);
    box(-0.22, -0.1, 0.7, 0.56, 0.16, c);
    quad(-0.22, 0.02, 0.06, -0.48, 0.24, -0.4, 0.2, 0.04, c); dot(0.14, -0.4, 0.1, c);
  },
  // the three ways the map can be seen: lying back, from above, and with north up
  tilt(c) {
    line(-0.3, -0.34, 0.3, -0.34, 0.09, c); line(0.3, -0.34, 0.56, 0.36, 0.09, c); line(0.56, 0.36, -0.56, 0.36, 0.09, c); line(-0.56, 0.36, -0.3, -0.34, 0.09, c);
    pointer(0.02, 0.23, 0.15, c);
  },
  flat(c) {
    line(-0.42, -0.42, 0.42, -0.42, 0.09, c); line(0.42, -0.42, 0.42, 0.42, 0.09, c); line(0.42, 0.42, -0.42, 0.42, 0.09, c); line(-0.42, 0.42, -0.42, -0.42, 0.09, c);
    pointer(0, 0.25, 0.27, c);
  },
  north(c, gap) {
    quad(0, -0.52, 0.22, 0.04, -0.22, 0.04, 0, -0.52, c);
    quad(0, 0.52, 0.22, 0.02, -0.22, 0.02, 0, 0.52, c);
    quad(0, 0.38, 0.12, 0.1, -0.12, 0.1, 0, 0.38, gap);
  },
};
function sign(cv, name, x, y, s, colour, gap) {
  if (!Object.prototype.hasOwnProperty.call(SIGN, name)) return;
  g = cv; ox = x; oy = y; k = s;
  SIGN[name](colour, gap || EDGE);
  g = null;
}
module.exports = { icon, arrow, sign, BADGES: Object.keys(DRAW), SIGNS: Object.keys(SIGN) };
