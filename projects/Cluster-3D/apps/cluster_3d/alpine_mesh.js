'use strict';

const {
  createBuilder,
  addVert,
  addQuad,
  finish,
  packStats,
  buildDialLabels,
  buildGForceQuad,
} = require('./mesh_builder');
const DEG = Math.PI / 180;
// Design in pixels on the focal plane. Keep recessed parts registered to
// the dial and screen edges when moving them along the optical axis.
const F = 323 / Math.tan(14 * DEG);
const S = F / 5.06;
function point(b, x, y, z, u, v, col) {
  const s = (1 - z / F) / S;
  return addVert(b, x * s, y * s, z / S, 0, 0, 1, u, v, col[0], col[1], col[2], 1);
}

function instrument() {
  const b = createBuilder(false, true, true);
  // Radius, depth, reflectivity. The crystal, recessed scale, chapter ring
  // and brushed outer lip are connected by sloping annular surfaces.
  const profile = [
    [0, -18, 0],
    [155, -18, 0],
    [158, -16, 0.12],
    [160, -14, 0.74],
    [161, -13, 0.17],
    [165, -30, 0.05],
    [168, -32, 0.26],
    [171, -33, 0],
    [221, -50, 0],
    [224, -49, 0.17],
    [226, -46, 0.05],
    [262, 6, 0],
    [264, 10, 0.1],
    [265, 13, 0.9],
    [267, 10, 0.12],
    [281, 21, 0],
    [283, 24, 0.35],
    [285, 32, 0.92],
    [287, 33, 0.38],
    [294, 34, 0.64],
    [296, 30, 1],
    [298, 23, 0.15],
    [300, 18, 0.38],
    [303, 0, 0.04],
    [306, -22, 0.1],
  ];
  // At cluster resolution the deviation from a circle is under 0.04 px.
  const segments = 208;
  for (let i = 0; i <= segments; i++) {
    const a = (2 * Math.PI * i) / segments;
    profile.forEach((p, j) => {
      const n = point(b, p[0] * Math.cos(a), p[0] * Math.sin(a), p[1], p[0], p[1], [p[2], 0, 0]);
      if (i && j) addQuad(b, n - profile.length - 1, n - profile.length, n, n - 1);
    });
  }
  return finish(b);
}

function scaleMarks(font) {
  const b = createBuilder(false, true, true);
  const labels = [];
  for (let i = 0; i <= 80; i++) {
    const angle = 230 - (280 * i) / 80;
    const a = angle * DEG;
    const major = i % 10 === 0,
      middle = i % 5 === 0;
    const start = major ? 223 : middle ? 236 : 247;
    const w = major ? 4.3 : middle ? 2.5 : 1.1;
    function mark(r, offset, z, light) {
      return point(
        b,
        r * Math.cos(a) - offset * Math.sin(a),
        r * Math.sin(a) + offset * Math.cos(a),
        z,
        i / 80,
        r,
        [light, major ? 1 : 0, 0]
      );
    }
    const root = (start - 260) * 1.45 + 19;
    const v = mark(start, -w, root, 0.42);
    mark(start, w, root, 0.49);
    mark(261, w, 21, 0.69);
    mark(261, -w, 21, 0.34);
    mark(start + 2, -w * 0.69, root + 5, 0.98);
    mark(start + 2, w * 0.69, root + 5, 0.98);
    mark(260, w * 0.69, 26, 0.87);
    mark(260, -w * 0.69, 26, 1.16);
    for (let k = 0; k < 4; k++) addQuad(b, v + k, v + ((k + 1) % 4), v + ((k + 1) % 4) + 4, v + k + 4);
    addQuad(b, v + 4, v + 5, v + 6, v + 7);
    if (major)
      labels.push({
        text: String(i / 10),
        angleDeg: angle,
        radius: (201 * (1 + 20 / F)) / S,
        z: -20 / S,
        height: 40 / S,
        color: [0.93, 0.96, 1, 1],
      });
  }
  return { marks: finish(b), numbers: buildDialLabels(labels, font) };
}

function hand() {
  const b = createBuilder(false, true, true);
  const sections = [
    [158, 12, 29, 0.12],
    [162, 12, 34, 0.65],
    [171, 10, 37, 1],
    [252, 3.8, 42, 1],
    [281, 0.6, 46, 1],
  ];
  sections.forEach((p, j) => {
    [-1, -0.68, 0, 0.68, 1].forEach((k, i) => {
      const n = point(b, p[0], p[1] * k, p[2] - Math.abs(k) * 5, k, p[0], [p[3], 0, 0]);
      if (j && i) addQuad(b, n - 6, n - 5, n, n - 1);
    });
  });
  return finish(b);
}

// Parallel folded ranges on both sides of the pass. Each tile carries
// its own start distance so a quad never crosses the modulo boundary.
// Its last edge exactly matches the first edge of the next tile.
function mountains() {
  const b = createBuilder(false, true, true);
  const steps = 160;
  for (let layer = 0; layer < 4; layer++) {
    const period = 3840 / Math.pow(2, layer);
    const width = period * 0.125;
    for (let side = -1; side <= 1; side += 2) {
      let seed = 3879 + layer * 133 + side * 472;
      const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      const profile = [];
      for (let i = 0; i < steps; i++) {
        const a = (i * 2 * Math.PI) / steps;
        const h =
          1 +
          0.28 * Math.sin(a * 5 + side * 2 + layer * 1.6) +
          0.16 * Math.sin(a * 11 + side * 0.7) +
          0.074 * Math.cos(27 * a + side) +
          0.05 * Math.sin(39 * a) +
          0.077 * (random() - 0.5);
        const row = [];
        for (let j = 0; j <= 8; j++) {
          const t = j / 8;
          const x =
            width *
            (1 -
              0.59 * t +
              0.07 * Math.sin(13 * a + t * 5) +
              0.045 * Math.cos(25 * a + t * 3) +
              0.028 * random());
          const y =
            width * ((0.74 - 0.2 * layer) * h * Math.pow(1 - t, 1.46) + 0.024 * (random() - 0.5) - 0.063 * t);
          row.push([side * x, y, random()]);
        }
        profile.push(row);
      }
      // Keep a seam only at the ends of each strip. Its last station
      // controls wrapping so the entire strip is outside the camera
      // before it reappears at the horizon.
      const span = 8;
      for (let end = span; end <= steps; end += span) {
        for (let i = end - span; i <= end; i++) {
          const idx = i % steps;
          for (let j = 0; j <= 8; j++) {
            const p = profile[idx][j];
            const slope =
              ((profile[(idx + 1) % steps][j][1] - profile[(idx + steps - 1) % steps][j][1]) * steps) /
              (2 * period);
            const n = addVert(
              b,
              p[0],
              p[1],
              period,
              0,
              0,
              1,
              (end * period) / steps,
              ((i - end) * period) / steps,
              layer,
              j / 8,
              slope,
              p[2]
            );
            if (i > end - span && j) addQuad(b, n - 10, n - 1, n, n - 9);
          }
        }
      }
    }
  }
  return finish(b);
}

// Evergreen rows follow the road, each tree rooted at a fixed world
// station. Whole trees wrap together outside the camera frustum.
function forest() {
  const b = createBuilder(false, true, true);
  let seed = 13473;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // The closest row catches the cornering lights above the guardrails.
  for (let layer = 0; layer < 4; layer++) {
    const period = [480, 240, 120, 80][layer],
      count = layer === 3 ? 48 : 104;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < count; i++) {
        const pos = ((i + rand()) * period) / count;
        const x = side * ((layer === 3 ? 0.079 : 0.095) + 0.031 * rand()) * period;
        const height =
          period * ((layer === 3 ? 0.035 : 0.024) + 0.019 * rand()) * (1 + 0.19 * Math.cos(i * 0.19));
        const tint = rand();
        const leftEdge = x - height * 0.25;
        const v = b.pos.length / 3;
        [-1, 1].forEach((u) => {
          [0, 1].forEach((t) => {
            addVert(
              b,
              x + u * height * 0.25,
              t * height - 2,
              period,
              0,
              0,
              1,
              u,
              t,
              pos,
              tint,
              layer,
              leftEdge
            );
          });
        });
        addQuad(b, v, v + 1, v + 3, v + 2);
      }
    }
  }
  return finish(b);
}

function highway() {
  const b = createBuilder(false, true, false);
  for (let i = 0; i <= 64; i++) {
    const t = i / 64,
      y = 259 + t * 275;
    // Reserve the nearest 670 model units for the sedan at full lock.
    const z = -770 - 120 * (1 - t);
    const a = point(b, -960, 323 - y, z, 0, t, []);
    point(b, -196, 323 - y, z, 764, t, []);
    if (i) addQuad(b, a - 2, a - 1, a + 1, a);
  }
  return finish(b);
}

// Thin, rounded instrument pictograms. The first UV coordinate selects
// the BC page. Negative values are shared across all four pages.
const ALPINE_ICONS = [
  ['boost', 'torque', 'oil', 'temp'],
  ['oil', 'temp', 'rpm', 'dsc'],
  ['road', 'drop', 'fuel', 'rpm'],
]
  .map((list, page) => list.map((kind, i) => [1373, 173 + 87 * i, page, kind]))
  .reduce((all, list) => all.concat(list), [])
  .concat([
    [110, 562, -1, 'clock'],
    [275, 562, -1, 'temp'],
    [423, 562, -1, 'road'],
  ]);
function icons(places) {
  const b = createBuilder(false, true, true);
  function icon(x, y, page, kind) {
    function v(a, c) {
      return point(b, x + a - 960, 323 - y - c, 0, page, 0, [1, 1, 1]);
    }
    function stroke(points, w) {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          c = points[i],
          len = Math.hypot(a[0] - c[0], a[1] - c[1]);
        const dx = (c[0] - a[0]) / len,
          dy = (c[1] - a[1]) / len,
          r = w || 1.22;
        const ax = a[0] - dx * 0.6,
          ay = a[1] - dy * 0.6,
          cx = c[0] + dx * 0.6,
          cy = c[1] + dy * 0.6;
        addQuad(
          b,
          v(ax - dy * r, ay + dx * r),
          v(ax + dy * r, ay - dx * r),
          v(cx + dy * r, cy - dx * r),
          v(cx - dy * r, cy + dx * r)
        );
      }
    }
    function circle(cx, cy, r, a, z) {
      const points = [];
      for (let i = 0; i <= 32; i++) {
        const u = (a + ((z - a) * i) / 32) * DEG;
        points.push([cx + r * Math.cos(u), cy + r * Math.sin(u)]);
      }
      stroke(points, 1.05);
    }
    if (kind === 'boost' || kind === 'rpm') {
      circle(0, 1, 11, 145, 395);
      stroke(
        [
          [0, 1],
          [kind === 'rpm' ? -6 : 6, -6],
        ],
        1.6
      );
      stroke([
        [-4, 8],
        [4, 8],
      ]);
      stroke([
        [-8, 0],
        [-6, 0],
      ]);
      stroke([
        [0, -7],
        [0, -5],
      ]);
      stroke([
        [6, 0],
        [8, 0],
      ]);
    } else if (kind === 'torque') {
      circle(0, 0, 10, 26, 310);
      stroke([
        [2, -9],
        [8, -7],
        [8, -13],
      ]);
      stroke([
        [-5, 0],
        [-2, -4],
        [2, -4],
        [5, 0],
        [2, 4],
        [-2, 4],
        [-5, 0],
      ]);
    } else if (kind === 'oil') {
      stroke([
        [-12, -5],
        [-7, -5],
        [-7, -2],
        [4, -2],
        [13, -7],
        [6, 6],
        [-5, 6],
        [-12, -5],
      ]);
      stroke([
        [-5, -7],
        [1, -7],
      ]);
      stroke([
        [-2, -6],
        [-2, -3],
      ]);
      stroke(
        [
          [12, 3],
          [12, 6],
        ],
        1.6
      );
    } else if (kind === 'temp') {
      circle(-3, 2, 4, 300, 600);
      stroke([
        [-5, -2],
        [-5, -11],
        [-1, -11],
        [-1, -2],
      ]);
      stroke([
        [3, -9],
        [8, -9],
      ]);
      stroke([
        [3, -4],
        [6, -4],
      ]);
      stroke([
        [-12, 9],
        [-8, 8],
        [-5, 10],
        [0, 8],
        [5, 10],
        [10, 8],
      ]);
    } else if (kind === 'fuel') {
      stroke([
        [-11, 10],
        [4, 10],
        [4, -10],
        [-8, -10],
        [-8, 9],
      ]);
      stroke([
        [-7, -2],
        [3, -2],
      ]);
      stroke([
        [4, 1],
        [7, 1],
        [7, 7],
        [11, 7],
        [11, -6],
        [7, -10],
      ]);
    } else if (kind === 'road') {
      stroke([
        [-11, 9],
        [-5, -10],
      ]);
      stroke([
        [11, 9],
        [5, -10],
      ]);
      stroke([
        [0, 9],
        [0, 4],
      ]);
      stroke([
        [0, -2],
        [0, -7],
      ]);
    } else if (kind === 'drop') {
      circle(0, 3, 7, -31, 211);
      stroke([
        [-6, -1],
        [0, -11],
        [6, -1],
      ]);
    } else if (kind === 'dsc') {
      stroke([
        [-9, 2],
        [-9, -4],
        [-5, -10],
        [5, -10],
        [9, -4],
        [9, 2],
        [-9, 2],
      ]);
      stroke([
        [-7, -4],
        [7, -4],
      ]);
      [-6, 6].forEach((d) =>
        stroke([
          [d, 4],
          [d - 2, 7],
          [d + 1, 10],
        ])
      );
    } else if (kind === 'clock') {
      circle(0, 0, 11, 0, 360);
      stroke([
        [0, -7],
        [0, 0],
        [5, 3],
      ]);
    }
  }
  (places || ALPINE_ICONS).forEach((place) => icon(...place));
  return finish(b);
}

// Static seeds for rain and the four local tire wakes. Signed IDs use
// the same side and axle convention as the wheel vertices.
function particles(spray) {
  const b = createBuilder(false, true, true);
  let seed = spray ? 7519 : 2571;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (let i = 0; i < (spray ? 768 : 1440); i++) {
    const group = spray ? [2, -2, 1, -1][i % 4] : 0;
    const x = random(),
      y = random(),
      depth = random(),
      density = random(),
      tint = random();
    const k = b.pos.length / 3;
    corners.forEach(([u, v]) => addVert(b, x, y, depth, 0, 0, 1, u, v, group, density, tint, 1));
    addQuad(b, k, k + 1, k + 2, k + 3);
  }
  return finish(b);
}

// Evaluate light transport once per grid vertex, not at every pixel of the
// cluster. Extra resolution at the horizon preserves thin layers of mist.
function fogGrid() {
  const b = createBuilder(false, true, false);
  const cols = 120,
    rows = 60;
  for (let j = 0; j <= rows; j++) {
    const t = (j / rows) * 2 - 1;
    const y = 260 + 165 * t + 56 * t * t * t;
    for (let i = 0; i <= cols; i++) {
      const x = (740 * i) / cols;
      const v = point(b, x - 960, 323 - y, 148, x, y, []);
      if (i && j) addQuad(b, v - cols - 2, v - cols - 1, v, v - 1);
    }
  }
  return finish(b);
}

function buildAlpine(font, vehicle) {
  const parts = Object.assign(
    {
      mountains: mountains(),
      road: highway(),
      forest: forest(),

      fog: fogGrid(),
      rain: particles(false),
      spray: particles(true),
      dial: instrument(),
    },
    require('./garage').load(vehicle),
    scaleMarks(font),
    { hand: hand(), emblem: buildGForceQuad(31 / S), scope: buildGForceQuad(120 / S), icons: icons() }
  );
  return { parts: parts, stats: packStats(parts) };
}

// The Pacific GT scene shares the pictograms and the rain and spray seeds.
module.exports = { buildAlpine, icons, particles };
