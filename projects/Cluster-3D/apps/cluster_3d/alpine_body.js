'use strict';

// Alpine GT bodywork visible away from the chase camera. Model coordinates:
// +X passenger side, +Y up, +Z rearwards, with axle centers at -106/-475.
// The hinge ID travels with every surface including trim and interior skins.
module.exports = function buildBody(emit, grid) {
  const trim = 3,
    chrome = 4,
    flank = 12,
    glass = 13,
    paint = 14,
    headlamp = 15,
    leather = 16,
    ambient = 17,
    grille = 18,
    crest = 19;
  let id = 0;
  const q = (points, mat, tone = 1, n) => emit(id, points, mat, tone, n);
  function box(x, y, z, w, h, d, m, t) {
    const a = x - w / 2,
      b = x + w / 2,
      c = z - d / 2,
      e = z + d / 2,
      k = y + h;
    q(
      [
        [a, k, e],
        [b, k, e],
        [b, k, c],
        [a, k, c],
      ],
      m,
      t,
      [0, 1, 0]
    );
    q(
      [
        [a, y, c],
        [b, y, c],
        [b, y, e],
        [a, y, e],
      ],
      m,
      t * 0.45,
      [0, -1, 0]
    );
    for (const s of [-1, 1]) {
      const u = s < 0 ? a : b,
        v = s < 0 ? c : e;
      q(
        [
          [u, y, c],
          [u, y, e],
          [u, k, e],
          [u, k, c],
        ],
        m,
        [0.46 * t, 0.46 * t, 0.88 * t, 0.88 * t],
        [s, 0, 0]
      );
      q(
        [
          [a, y, v],
          [b, y, v],
          [b, k, v],
          [a, k, v],
        ],
        m,
        [0.39 * t, 0.39 * t, 0.82 * t, 0.82 * t],
        [0, 0, s]
      );
    }
  }

  // Rounded, bolstered cushions with a slightly reclined seat back.
  function cushion(x, y, z, w, h, d, lean) {
    const rings = [
      [0, 0.04],
      [0.045, 0.76],
      [0.17, 1],
      [0.82, 1],
      [0.96, 0.78],
      [1, 0.04],
    ];
    const rounded = (t) => Math.sign(t) * Math.pow(Math.abs(t), 0.49);
    const point = (i, j) => {
      const a = (i * Math.PI) / 8;
      const [t, r] = rings[j];
      return [
        x + 0.5 * w * r * rounded(Math.cos(a)),
        y + h * t,
        z + t * lean + 0.5 * d * r * rounded(Math.sin(a)),
      ];
    };
    const tones = [0.24, 0.62, 0.88, 1, 1.08, 1.12];
    grid(id, 16, rings.length - 1, leather, (i, j) => {
      const a = (i * Math.PI) / 8;
      return [point(i, j), tones[j], [Math.cos(a), 0.5 * (j - 2.5), Math.sin(a)]];
    });
  }

  // Carpeted luggage well, weather seal and inner reinforcement on the lid.
  box(0, 55, -36, 139, 7, 79, trim, 0.33);
  box(0, 61, -71, 144, 47, 8, trim, 0.44);
  for (const s of [-1, 1]) {
    box(s * 69, 61, -32, 9, 43, 67, trim, 0.41);
    box(s * 65, 103, -33, 3, 2, 61, chrome, 0.35);
    box(s * 63, 79, -41, 2, 3, 12, ambient, 0.85);
  }
  id = 5;
  box(0, 65, 1, 126, 39, 4, trim, 0.43);
  box(0, 102, -31, 120, 3, 60, trim, 0.51);
  box(0, 100, -32, 99, 2, 41, trim, 0.25);
  box(0, 63, 5, 13, 3, 6, chrome, 0.45);
  for (const s of [-1, 1]) box(s * 55, 100, -54, 5, 7, 33, chrome, 0.4);
  id = 0;
  box(0, 13, -286, 181, 14, 366, trim, 0.27);
  box(0, 28, -163, 178, 72, 15, trim, 0.47);
  box(0, 35, -411, 177, 71, 24, trim, 0.51);
  box(0, 28, -285, 32, 26, 191, trim, 0.5);
  box(0, 52, -301, 30, 6, 64, leather, 0.83);
  box(0, 87, -397, 178, 13, 52, trim, 0.72);
  box(0, 94, -370, 174, 2, 2, ambient, 1);
  box(0, 80, -398, 163, 2, 4, ambient, 0.85);
  box(0, 100, -384, 47, 16, 4, trim, 0.31);
  box(0, 101, -381, 42, 12, 1, ambient, 0.24);
  // A recessed moving front pane travels beneath the fixed rear pane.
  // The rails belong to the roof, not the glass. Leave the opening clear
  // through the headliner so that the seats are visible from above.
  for (const s of [-1, 1]) {
    box(s * 68, 152, -281, 12, 7, 137, trim, 0.52);
    box(s * 62, 157, -281, 3, 6, 130, trim, 0.77);
    box(s * 61, 158, -281, 1.6, 1.3, 129, 17, 0.66);
    box(s * 64, 162, -281, 1.5, 1.1, 125, chrome, 0.57);
  }
  box(0, 153, -218, 136, 10, 11, trim, 0.66);
  box(0, 153, -343, 136, 10, 10, trim, 0.66);
  box(0, 154, -281, 126, 3, 5, trim, 0.42);
  for (const pane of [20, 21]) {
    const front = pane === 20;
    for (let i = 0; i < 24; i++) {
      const point = (k, t) => {
        const f = k / 12 - 1;
        return [
          64 * f,
          167.5 - 4.9 * f * f + (front ? -0.8 : 0.1),
          (front ? -344 : -282) + t * 63 - 3 * f * f,
        ];
      };
      q([point(i, 0), point(i + 1, 0), point(i + 1, 1), point(i, 1)], pane, 1, [(i - 11.5) * 0.013, 1, 0]);
    }
  }
  // Profile follows the belt line and roof rails. Leave real apertures
  // between the pillars; neither the door nor its window has a fixed copy.
  const rows = [
    // x,y, rear corner, rear door edge, front hinge, front extremity
    [100, 14, -19, -151, -425, -566],
    [106, 25, -16, -151, -425, -571],
    [109, 45, -15, -149, -425, -573],
    [109, 61, -18, -146, -425, -572],
    [111, 82, -21, -129, -425, -570],
    [109, 96, -23, -121, -425, -567],
    [103, 108, -52, -136, -423, -559],
    [97, 111, -87, -151, -417, -436],
    [90, 133, -121, -168, -389, -408],
    [83, 151, -170, -201, -355, -377],
    [81, 157, -198, -208, -349, -363],
  ];
  for (const s of [-1, 1]) {
    const front = s < 0 ? 1 : 2,
      rear = front + 2;
    const side = (pts, mat, tone = 1, n = [1, 0, 0]) =>
      q(
        pts.map(([x, y, z]) => [s * x, y, z]),
        mat,
        tone,
        [s * n[0], n[1], n[2]]
      );
    for (let j = 1; j < rows.length; j++) {
      const a = rows[j - 1],
        b = rows[j];
      function row(r, end) {
        const z = [r[2], r[3], -282, r[4], r[5]][end];
        return [r[0] - (end === 4 && j <= 6 ? 9 : 0), r[1], z];
      }
      for (let col = 0; col < 4; col++) {
        id = [0, rear, front, 0][col];
        const upper = j >= 8;
        const material = upper && id ? glass : flank;
        const pts = [row(a, col), row(a, col + 1), row(b, col + 1), row(b, col)];
        if (col === 3 && j === 7) pts[1] = [103, 108, -436];
        if (col === 3 && j === 6) pts[2] = [97, 97, -559];
        const normal = [1, (a[0] - b[0]) / (b[1] - a[1]), col === 3 ? -0.08 : 0.018];
        side(pts, material, 1, normal);
        if (!id) continue;
        const inner = pts.map(([x, y, z]) => [x - (upper ? 2 : 10), y, z]);
        if (!upper) side(inner, trim, [0.28, 0.28, 0.8, 0.8], [-1, 0, 0]);
        for (const k of [0, 1]) {
          const l = 3 - k;
          side([pts[k], inner[k], inner[l], pts[l]], trim, 0.57);
          const lip = (pt) => [pt[0] + 0.68, pt[1], pt[2] + (k ? 1 : -1) * (upper ? 3.6 : 0.85)];
          side([lip(pts[k]), pts[k], pts[l], lip(pts[l])], trim, 0.24);
        }
        if (j === 7 || j === 10) {
          const lift = ([x, y, z]) => [x + 0.9, y - (j === 7 ? 2.5 : 2), z];
          side([lift(pts[2]), lift(pts[3]), pts[3], pts[2]], chrome, 0.78);
          side([pts[2], pts[3], inner[3], inner[2]], trim, 0.57);
        }
        if (j === 1) side([pts[0], pts[1], inner[1], inner[0]], trim, 0.39);
      }
    }
    id = 0;
    // Bridge the corner of the deck and the top of the quarter panel.
    const lip = [
      [109, 95, -23],
      [108, 99, -25],
      [106, 103, -29],
      [104, 106, -33],
      [104, 107, -41],
      [103, 107, -63],
      [101, 108, -99],
    ];
    for (let i = 1; i < lip.length; i++) {
      const edge = ([x, y, z]) => [x - 1, y - 3, z - 14];
      side([lip[i - 1], lip[i], edge(lip[i]), edge(lip[i - 1])], flank);
    }
    side(
      [
        [103, 107, -63],
        [101, 108, -99],
        [97, 111, -87],
        [103, 108, -52],
      ],
      flank
    );
    // Door apertures retain a liner and polished sill with the door open.
    side(
      [
        [108, 23, -151],
        [109, 64, -146],
        [96, 66, -155],
        [94, 23, -160],
      ],
      trim,
      0.62
    );
    side(
      [
        [109, 64, -146],
        [109, 97, -122],
        [92, 103, -147],
        [96, 66, -155],
      ],
      trim,
      0.72
    );
    side(
      [
        [108, 25, -425],
        [105, 106, -423],
        [90, 106, -410],
        [93, 25, -410],
      ],
      trim,
      0.66
    );
    side(
      [
        [81, 156, -201],
        [81, 156, -355],
        [76, 150, -350],
        [76, 150, -198],
      ],
      trim,
      0.78
    );
    side(
      [
        [98, 109, -435],
        [81, 156, -363],
        [80, 161, -361],
        [97, 111, -438],
      ],
      chrome,
      0.72
    );
    // Mirror stem stays on the door. Its motor rotates a rounded cap,
    // recessed silvered glass and the LED repeater around a common pivot.
    id = front;
    box(s * 102, 104, -359, 14, 5, 10, trim, 0.52);
    box(s * 106, 107, -359, 7, 4, 8, chrome, 0.45);
    const mirror = (a, r, z) => {
      const round = (k) => Math.sign(k) * Math.pow(Math.abs(k), 0.7);
      const x = round(Math.cos(a)),
        y = round(Math.sin(a));
      return [119 + 13.8 * x * r, 115 + 7.2 * y * r - 1.3 * x, -358 + z + 1.8 * x];
    };
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12,
        b = ((i + 1) * Math.PI) / 12;
      const ring = (r0, r1, z0, z1, mat, tone, n) =>
        side([mirror(a, r0, z0), mirror(b, r0, z0), mirror(b, r1, z1), mirror(a, r1, z1)], mat, tone, n);
      const n = [Math.cos(a), Math.sin(a), -0.37];
      ring(0, 0.82, -9, -5, 22, 0.78, [0.12, 0.32, -1]);
      ring(0.82, 1, -5, 1, 22, 0.74 + 0.25 * Math.sin(a), n);
      ring(1, 1, 1, 3, 23, 1, n);
      ring(1, 0.83, 3, 4, 22, 0.49, [0.2, 0.28, 1]);
      ring(0.83, 0, 4, 3, 24, 0.9, [0.23, 0.14, 1]);
    }
    // Doors carry the handle, belt trim, leather insert, ambient light
    // and red edge reflector through their full swing.
    for (const which of [front, rear]) {
      id = which;
      const z = which === front ? -301 : -159;
      const mid = which === front ? -353 : -216;
      box(s * 110.6, 92, z, 3, 3.8, 25, chrome, 1.04);
      box(s * 110.8, 90.5, z, 2, 1.4, 26, trim, 0.47);
      box(s * 105, 22, mid, 2, 2.6, which === front ? 141 : 130, chrome, 0.76);
      box(s * 97, 62, mid, 6, 29, 111, leather, 0.78);
      box(s * 92, 58, mid, 13, 7, 88, trim, 0.74);
      box(s * 93, 87, mid, 3, 2, 106, ambient, 1);
      box(s * 91, 57, mid, 5, 1.7, 91, ambient, 0.88);
      box(s * 92, 76, mid - 29, 4, 4, 21, chrome, 0.81);
      box(s * 100, 37, which === front ? -281 : -148, 4, 7, 1.2, 5, 0.86);
    }
    id = 0;
    box(s * 94, 18, -285, 12, 8, 291, trim, 0.48);
    box(s * 95, 26, -285, 7, 1.6, 269, chrome, 0.83);
    box(s * 93, 27, -281, 9, 82, 8, trim, 0.53);
    box(s * 95, 27, -353, 4, 1.5, 48, ambient, 0.67);
    box(s * 95, 27, -215, 4, 1.5, 48, ambient, 0.67);
    side(
      [
        [94, 108, -277],
        [94, 108, -285],
        [79, 158, -285],
        [79, 158, -277],
      ],
      trim,
      0.61
    );
    for (const z of [-190, -322]) {
      const x = s * 51;
      cushion(x, 31, z - 4, 66, 19, 64, 0);
      cushion(x, 42, z + 13, 58, 64, 17, 11);
      box(x, 100, z + 20, 25, 11, 6, chrome, 0.56);
      cushion(x, 107, z + 22, 37, 24, 18, 3);
      for (const k of [-1, 1]) {
        cushion(x + 26 * k, 39, z - 5, 12, 15, 54, 0);
        cushion(x + 23 * k, 46, z + 6, 13, 56, 16, 12);
      }
    }
  }
  // Driver's wheel, center hub and spokes.
  for (let i = 0; i < 28; i++) {
    const point = (j, r) => [
      -51 + Math.cos((j * Math.PI) / 14) * r,
      92 + Math.sin((j * Math.PI) / 14) * r,
      -366,
    ];
    q([point(i, 22), point(i + 1, 22), point(i + 1, 18), point(i, 18)], trim, 0.85);
  }
  box(-51, 89, -365, 38, 4, 4, chrome, 0.52);
  box(-51, 83, -364, 17, 16, 6, trim, 0.9);
  // Curved windscreen, engine bay, intake covers and two suspension turrets.
  grid(id, 32, 1, glass, (i, t) => {
    const f = i / 16 - 1;
    const p = [f * (80 + 17 * t), 164 - 53 * t - (7 - 6 * t) * f * f, -354 - 84 * t - 9 * (1 - f * f)];
    return [p, 0.9, [0.24 * f, 0.81 - 0.06 * t, -0.58]];
  });
  box(0, 58, -494, 172, 16, 139, trim, 0.37);
  box(0, 71, -496, 88, 19, 99, trim, 0.77);
  box(0, 90, -493, 37, 5, 81, trim, 0.46);
  for (const s of [-1, 1]) {
    box(s * 33, 86, -492, 23, 10, 76, trim, 0.93);
    box(s * 26, 96, -491, 3, 1.6, 69, chrome, 0.9);
    for (let i = 0; i < 8; i++) box(s * 36, 96, -519 + 8 * i, 11, 1.6, 3, chrome, 0.47);
    box(s * 60, 74, -531, 29, 15, 43, trim, 0.96);
    box(s * 63, 72, -465, 30, 25, 34, paint, 0.86);
    box(s * 63, 97, -465, 18, 4, 18, chrome, 0.61);
    box(s * 79, 76, -500, 7, 16, 121, trim, 0.58);
    box(s * 57, 82, -500, 26, 7, 13, chrome, 0.61);
    // Outer fender, blended into the hood shoulder.
    const top = [
      [97, 111, -437],
      [104, 108, -439],
      [102, 96, -558],
      [95, 96, -559],
    ];
    q(
      top.map(([x, y, z]) => [x * s, y, z]),
      paint,
      1,
      [0.46 * s, 1, -0.1]
    );
    q(
      [
        [104 * s, 108, -439],
        [108 * s, 104, -429],
        [100 * s, 89, -569],
        [103 * s, 99, -558],
      ],
      flank,
      0.95,
      [s, 0.6, -0.1]
    );
  }
  // Crown of the hood and its pressed character lines. The underside
  // carries a dark insulation pad and two rolled returns at the edges.
  id = 6;
  function hood(i, t) {
    const f = i / 20 - 1,
      x = f * (97 - 2 * t),
      r = Math.abs(f);
    return [
      x,
      114 - 14 * t - 4 * r * r + 3 * Math.exp(-Math.pow((r - 0.64) * 13, 2)),
      -447 - 129 * t + (10 + 7 * t) * Math.pow(r, 3),
    ];
  }
  grid(id, 40, 4, paint, (i, j) => {
    const t = j / 4;
    const slope = (hood(i - 0.5, t)[1] - hood(i + 0.5, t)[1]) * 0.21;
    return [hood(i, t), 1, [slope, 1, -0.11]];
  });
  grid(id, 40, 1, trim, (i, j) => {
    const [x, y, z] = hood(i, j);
    return [[x, y - 3, z], 0.48, [0, -1, 0]];
  });
  for (const i of [0, 40]) {
    const a = hood(i, 0),
      b = hood(i, 1);
    q([a, b, [b[0], b[1] - 4, b[2]], [a[0], a[1] - 4, a[2]]], paint);
  }
  for (let i = 0; i < 40; i++) {
    const a = hood(i, 1),
      b = hood(i + 1, 1);
    q([a, b, [b[0], b[1] - 6, b[2]], [a[0], a[1] - 6, a[2]]], paint, 1, [0, 0.23, -1]);
  }
  q(
    [
      [-65, 108, -465],
      [65, 108, -465],
      [64, 98, -551],
      [-64, 98, -551],
    ],
    trim,
    0.28
  );
  q(
    [
      [-6, 103, -556],
      [6, 103, -556],
      [6, 101, -570],
      [-6, 101, -570],
    ],
    crest
  );
  id = 0;
  // Rounded nose, twin chrome kidney frames, inset vertical slats, LED
  // signatures and lower air intakes. Positive offset is toward the camera.
  const nose = (x, y, offset = 0) => [
    x * (1 - 0.04 * Math.pow((y - 52) / 48, 2)),
    y,
    -578 + 17 * Math.pow(Math.abs(x) / 101, 5) - offset,
  ];
  const chin = [
    [13, -6],
    [18, -1.4],
    [23, 0],
    [40, 1.1],
    [45, 0.6],
    [52, -0.8],
    [62, -1],
    [87, -2],
    [95, -4],
  ];
  grid(id, 36, chin.length - 1, paint, (i, j) => {
    const x = (i - 18) * 5.6;
    const [y, d] = chin[j];
    const a = chin[Math.max(0, j - 1)],
      b = chin[Math.min(chin.length - 1, j + 1)];
    return [
      nose(x, y, d),
      1,
      [Math.sign(x) * 0.84 * Math.pow(x / 101, 4), (a[1] - b[1]) / (b[0] - a[0]), -1],
    ];
  });
  for (const s of [-1, 1]) {
    const rect = (a, b, y, h, d, m, t) =>
      q(
        [nose(a * s, y, d), nose(b * s, y, d), nose(b * s, y + h, d), nose(a * s, y + h, d)],
        m,
        t,
        [0, 0, -1]
      );
    const kidney = (i, r, depth) => {
      const angle = (i * Math.PI) / 20;
      const round = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.42);
      const y = round(Math.sin(angle));
      return nose(s * (26.3 + 1.6 * y + (24 + y) * round(Math.cos(angle)) * r), 70 + 21 * r * y, depth);
    };
    for (let i = 0; i < 40; i++) {
      const k = (a, b, c, d, m, t) =>
        q([kidney(i, a, c), kidney(i + 1, a, c), kidney(i + 1, b, d), kidney(i, b, d)], m, t, [0, 0, -1]);
      k(1.08, 0.94, 1, 5, chrome, 0.9 + 0.28 * Math.cos(i * 0.31));
      k(0.94, 0.87, 5, 3, chrome, 0.47);
      k(0.87, 0, 3, 3, grille, 1);
    }
    // The headlamp cover follows the fender. The projectors and light
    // guides are shaded on the same continuous curved lens.
    grid(id, 12, 1, headlamp, (i, j) => {
      const t = i / 12;
      const a = 54 + 46 * t;
      const y = 69 + 4 * t + 17 * j;
      return [nose(s * a, y, 1.85), 1, [s * 0.8 * t * t, 0.14, -1]];
    });
    rect(0, 58, 22, 16, 2, trim, 0.14);
    for (let j = 0; j < 4; j++) rect(0, 58, 23 + j * 4, 1.3, 3, chrome, 0.34);
    rect(66, 95, 22, 25, 2, trim, 0.22);
    for (let j = 0; j < 4; j++) rect(69, 93, 24 + 4 * j, 1.1, 3, chrome, 0.4);
    rect(66, 96, 21, 3, 3, chrome, 0.93);
    rect(94, 97, 23, 23, 3, chrome, 0.84);
    rect(0, 96, 15, 1.7, 3, chrome, 0.76);
    // Wrap the bumper around the corner into the front wheel arch.
    const edge = [
      [14, 91, -566],
      [25, 97, -571],
      [45, 100, -573],
      [61, 100, -572],
      [82, 102, -570],
      [96, 100, -567],
    ];
    for (let i = 1; i < edge.length; i++) {
      const [y0, x0, z0] = edge[i - 1],
        [y1, x1, z1] = edge[i];
      q([[x0 * s, y0, z0], [x1 * s, y1, z1], nose(100.8 * s, y1), nose(100.8 * s, y0)], paint, 0.82, [
        s,
        0.07,
        -0.44,
      ]);
    }
  }
};
