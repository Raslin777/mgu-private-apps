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

// Sedan rear body in local model coordinates, with the road at y = 0.
// The profile follows the bumper, trunk, rear screen and roof in turn.
// Each ring is swept around the rear corners, with a recessed plate pocket.
function sedanBody() {
  const panes = createBuilder(true, true, true);
  const b = createBuilder(true, true, true);
  const paint = 1,
    glass = 2,
    trim = 3,
    chrome = 4,
    lamp = 5,
    lens = 6,
    tire = 7,
    badge = 8,
    plate = 9;
  // color.w selects the hinge in ALPINE_CAR_VS. Share each edge only
  // within one moving panel so opening it never stretches the body.
  let hinge = 0;
  function vert(p, material, shade, n, target = b) {
    const normal = n || [0, 0, 1];
    return addVert(target, p[0] / S, p[1] / S, p[2] / S, ...normal, p[0], p[1], material, shade, 0, hinge);
  }
  function quad(points, mat, shade) {
    const v = b.pos.length / 3;
    points.forEach((p, i) => vert(p, mat, Array.isArray(shade) ? shade[i] : shade));
    addQuad(b, v, v + 1, v + 2, v + 3);
  }
  // Height, half width, longitudinal station, corner sweep, crown.
  const bands = [
    [13, 79, -8, 15, 0],
    [15, 98, 1, 19, 1],
    [20, 104, 5, 22, 1],
    [27, 108, 8, 23, 1],
    [34, 110, 11, 25, 2],
    [39, 111, 12, 25, 2],
    [46, 111, 13, 25, 1],
    [52, 111, 13.5, 25, 1],
    [56, 111, 13, 26, 1],
    [59, 110, 11, 26, 1],
    [61, 110, 8, 26, 1],
    [62, 110, 6, 26, 1],
    [64, 110, 7, 26, 1],
    [72, 110, 8, 27, 1],
    [79, 110, 9, 28, 1],
    [88, 110, 10, 30, 1],
    [96, 109, 10, 30, 1],
    [101, 108, 9, 31, 2],
    [106, 106, 7, 33, 3],
    [109, 104, 4, 34, 3],
    [110, 104, -4, 34, 3],
    [111, 103, -28, 32, 4],
    [113, 101, -66, 30, 5],
    [115, 99, -86, 28, 6],
    [123, 96, -103, 27, 7],
    [142, 91, -145, 23, 9],
    [154, 86, -176, 18, 10],
    [161, 83, -198, 16, 10],
    [165, 82, -217, 14, 11],
    [167, 81, -246, 12, 12],
    [168, 81, -286, 11, 12],
    [167, 81, -343, 10, 12],
    [162, 80, -355, 9, 8],
  ];
  function cross(q, t) {
    const x = t * q[1],
      edge = Math.pow(Math.abs(t), 5);
    const y = q[0] - q[4] * (0.26 * t * t + 0.74 * edge);
    const pocket = Math.max(0, Math.min(1, (45 - Math.abs(x)) / 9, (y - 62) / 6, (88 - y) / 5));
    const fender = Math.exp(-Math.pow((Math.abs(x) - 89) / 13, 2)) * Math.exp(-Math.pow((y - 103) / 11, 2));
    return [x, y + 1.4 * fender, q[2] - edge * q[3] - 3 * t * t - 3.2 * pocket + fender];
  }
  const lidVerts = {};
  function lidVertex(k) {
    if (lidVerts[k] == null) {
      lidVerts[k] = addVert(
        b,
        ...b.pos.slice(3 * k, 3 * k + 3),
        ...b.nrm.slice(3 * k, 3 * k + 3),
        ...b.uv.slice(2 * k, 2 * k + 2),
        paint,
        1,
        0,
        5
      );
    }
    return lidVerts[k];
  }
  const lidFaces = [];
  for (let j = 0; j < bands.length; j++) {
    for (let i = 0; i <= 88; i++) {
      const t = i / 44 - 1,
        p = cross(bands[j], t);
      const l = cross(bands[j], t - 0.001),
        r = cross(bands[j], t + 0.001);
      const d = cross(bands[Math.max(j - 1, 0)], t),
        u = cross(bands[Math.min(j + 1, bands.length - 1)], t);
      const a = r.map((x, k) => x - l[k]),
        c = u.map((x, k) => x - d[k]);
      const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
      const mag = Math.hypot(...n);
      const v = vert(
        p,
        paint,
        1,
        n.map((x) => x / mag)
      );
      if (i && j) {
        // The panoramic cassette replaces the center of three roof bands.
        if (j >= 29 && j <= 31 && i > 9 && i <= 79) continue;
        const corners = [v - 90, v - 89, v, v - 1];
        if (j > 11 && j <= 22 && i > 17 && i <= 71) lidFaces.push(corners);
        else addQuad(b, ...corners);
      }
    }
  }
  lidFaces.forEach((corners) => addQuad(b, ...corners.map(lidVertex)));
  // Curved rear glass with a black ceramic surround and C-pillars.
  for (let j = 0; j <= 18; j++) {
    const t = j / 18;
    for (let i = 0; i <= 56; i++) {
      const f = i / 28 - 1;
      const p = [
        f * (88 - 17 * t - 5 * Math.pow(t, 8)),
        116 + 45 * t - (1 + 4 * t) * f * f,
        -75 - 111 * t - 16 * f * f + 3 * Math.sin(t * Math.PI),
      ];
      const v = vert(p, glass, t);
      if (i && j) addQuad(b, v - 58, v - 57, v, v - 1);
    }
  }
  // Roof aerial and the narrow high-mounted stop lamp.
  quad(
    [
      [-4, 164, -202],
      [4, 164, -202],
      [1, 172, -214],
      [-1, 172, -214],
    ],
    trim,
    0.7
  );
  quad(
    [
      [-18, 155, -163],
      [18, 155, -163],
      [16, 157, -167],
      [-16, 157, -167],
    ],
    lens,
    0.5
  );
  for (let side = -1; side <= 1; side += 2) {
    const face = (points, id, light) =>
      quad(
        points.map((p) => [side * p[0], p[1], p[2]]),
        id,
        light
      );
    // Lathe each tire and recessed alloy face around its own hub. Store
    // vertices relative to the hub, with the signed axle ID in color.z.
    for (const axle of [1, 2]) {
      const z = axle === 1 ? -106 : -475;
      const half = axle === 1 ? 16 : 14;
      const segments = 40;
      const profile = [
        [-half, 0, -1, 0],
        [-half, 31, -1, 0],
        [3 - half, 35, -0.65, 0.76],
        [6 - half, 36, 0, 1],
        [half - 5, 36, 0, 1],
        [half - 2, 35.3, 0.43, 0.9],
        [half, 33.4, 0.89, 0.45],
        [half + 0.4, 31.4, 1, 0],
        [half - 0.3, 28, 1, 0],
      ];
      const alloy = [
        [half - 0.3, 28, 0.65, 0.76],
        [half + 0.2, 26.8, 1, 0],
        [half - 1, 25.6, 0.66, -0.75],
        [half - 1, 23, 1, 0],
        [half - 3, 10, 0.98, -0.17],
        [half, 6, 0.8, 0.6],
        [half, 0, 1, 0],
      ];
      for (const section of [profile, alloy]) {
        const rubber = section === profile;
        const count = section.length;
        for (let i = 0; i <= segments; i++) {
          const a = (2 * Math.PI * i) / segments,
            u = Math.cos(a),
            v = Math.sin(a);
          section.forEach(([x, r, nx, nr], j) => {
            const k = addVert(
              b,
              (side * x) / S,
              (r * v) / S,
              (r * u) / S,
              side * nx,
              nr * v,
              nr * u,
              rubber ? x / half : (r * u) / 36,
              rubber ? a : (r * v) / 36,
              rubber ? tire : 10,
              1,
              side * axle,
              1
            );
            if (i && j) addQuad(b, k - count - 1, k - count, k, k - 1);
          });
        }
      }
      // Dark wheel tub behind the steering knuckle.
      face(
        [
          [62, 13, z - 44],
          [62, 13, z + 44],
          [62, 83, z + 44],
          [62, 83, z - 44],
        ],
        trim,
        0.14
      );
    }
    hinge = 0;
    // Sculpted apron with paired inset trapezoidal chrome finishers.
    // The perimeter is rounded in section, with a recessed dark bore.
    function bumper(x, y, lift) {
      return [x, y, 14 - 27 * Math.pow(x / 111, 5) - 3 * Math.pow(x / 111, 2) + lift];
    }
    const ring = (a, r, depth) => {
      const round = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.43);
      const t = round(Math.sin(a));
      return bumper(76 + 2 * t + 21 * r * round(Math.cos(a)), 25 + 7.7 * r * t, depth);
    };
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI) / 18,
        c = ((i + 1) * Math.PI) / 18;
      const rim = (outer, inner, z0, z1, mat, value) =>
        face([ring(a, outer, z0), ring(c, outer, z0), ring(c, inner, z1), ring(a, inner, z1)], mat, value);
      rim(1.13, 1, 0.6, 1.4, trim, 0.22);
      rim(1, 0.74, 1.4, 2.3, chrome, 0.55 + 0.36 * Math.cos(a * 2 + 0.65));
      rim(0.74, 0.56, 2.3, 1.1, chrome, 0.24 - 0.19 * Math.sin(a));
      rim(0.56, 0, 1.1, 0.8, trim, 0.035);
    }
    for (let i = 0; i < 20; i++) {
      const x = i * 5.3,
        next = x + 5.3;
      const strip = (y, w, mat, tint, z) =>
        face([bumper(x, y, z), bumper(next, y, z), bumper(next, y + w, z), bumper(x, y + w, z)], mat, tint);
      strip(33.2, 1.25, chrome, 0.71, 1);
      strip(34.45, 0.86, chrome, 0.94, 1.1);
      if (i >= 14) {
        strip(41.6, 4.4, trim, 0.17, 1.3);
        strip(42.3, 2.7, lamp, 0.53, 1.8);
      }
      if (i < 10) strip(14, 6, trim, 0.21, 0.8);
    }
    // Continuous light guide and chrome blade curve around both rear corners.
    const stations = [
      [0, 92.4, 84, 13],
      [33, 92.4, 84, 13],
      [42, 92.3, 83, 13],
      [49, 92.3, 81, 13],
      [67, 92.4, 80, 11],
      [81, 92.8, 80, 7],
      [94, 93.5, 80, 0],
      [101, 93.6, 82, -6],
      [106, 93.2, 85, -12],
      [109, 92, 88, -20],
    ];
    for (let i = 1; i < stations.length; i++) {
      hinge = i <= 4 ? 5 : 0;
      const a = stations[i - 1],
        c = stations[i];
      const ribbon = (f, g, w, mat, tint, lift) => {
        const line = (q, y) => [q[0], y, q[3] + lift];
        face([line(a, f), line(c, g), line(c, g + w), line(a, f + w)], mat, tint);
      };
      if (i >= 3) {
        face(
          [
            [a[0], a[2] - 1, a[3]],
            [c[0], c[2] - 1, c[3]],
            [c[0], c[1] + 0.8, c[3]],
            [a[0], a[1] + 0.8, a[3]],
          ],
          lens,
          1
        );
        ribbon(a[2], c[2], 2.15, lamp, 1, 0.94);
        if (i < 9) ribbon(a[2] + 2.7, c[2] + 2.7, 2.1, 11, 1, 1.32);
      }
      ribbon(a[1] - 4.2, c[1] - 4.2, 2.2, chrome, 0.61, 1.42);
      ribbon(a[1] - 2.1, c[1] - 2.1, 0.76, chrome, 0.98, 1.45);
      ribbon(a[1] - 0.97, c[1] - 0.97, i < 3 ? 1.59 : 2.04, lamp, i < 3 ? 0.94 : 1, 1.77);
    }
    face(
      [
        [66, 77, 12],
        [66.9, 77, 12],
        [66.9, 95, 12],
        [66, 95, 12],
      ],
      trim,
      0.18
    );
    face(
      [
        [51, 62, 12],
        [52, 62, 12],
        [67, 79, 12],
        [66, 79, 12],
      ],
      trim,
      0.25
    );
    face(
      [
        [0, 62, 12],
        [52, 62, 12],
        [52, 63, 12],
        [0, 63, 12],
      ],
      trim,
      0.22
    );
  }
  hinge = 5;
  // Recessed M plate and centered deck roundel.
  quad(
    [
      [-31, 65, 11],
      [31, 65, 11],
      [31, 82, 11],
      [-31, 82, 11],
    ],
    chrome,
    0.41
  );
  quad(
    [
      [-30, 66, 12],
      [30, 66, 12],
      [30, 81, 12],
      [-30, 81, 12],
    ],
    plate,
    1
  );
  quad(
    [
      [-6, 94, 14],
      [6, 94, 14],
      [6, 106, 14],
      [-6, 106, 14],
    ],
    badge,
    1
  );
  // Indexed grids share normals and positions within one moving surface.
  function grid(id, cols, rows, material, sample) {
    hinge = id;
    const stride = rows + 1;
    for (let i = 0; i <= cols; i++) {
      for (let j = 0; j <= rows; j++) {
        const [p, shade, normal] = sample(i, j);
        const k = vert(p, material, shade, normal);
        if (i && j) addQuad(b, k - stride - 1, k - 1, k, k - stride);
      }
    }
  }
  require('./alpine_body')((id, points, material, tone, normal) => {
    hinge = id;
    const target = (material === 13 && id > 0) || material === 20 || material === 21 ? panes : b;
    const k = target.pos.length / 3;
    points.forEach((p, i) => vert(p, material, Array.isArray(tone) ? tone[i] : tone, normal, target));
    addQuad(target, k, k + 1, k + 2, k + 3);
  }, grid);
  return { sedan: finish(b), glazing: finish(panes) };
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

function buildAlpine(font) {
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
    sedanBody(),
    scaleMarks(font),
    { hand: hand(), emblem: buildGForceQuad(31 / S), scope: buildGForceQuad(120 / S), icons: icons() }
  );
  return { parts: parts, stats: packStats(parts) };
}

// The Pacific GT scene shares the pictograms and the rain and spray seeds.
module.exports = { buildAlpine, icons, particles };
