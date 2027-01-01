'use strict';

// Chicane Pro: two open hexagons, blue for the speed and red for the revs, and
// the M view of Sport, where the red one straightens into a leaning bar.
// Shared by the native renderer and the PC tester. Everything is drawn as
// geometry in panel pixels, with edges that fade over one pixel. No picture
// is scaled or compressed, so every line is as sharp as the panel.
//
// Both views are one geometry. Every corner knows its place in each of them,
// and the shader moves it from one to the other.
const Bracket = (function () {
  const Common = typeof module !== 'undefined' ? require('./alpine') : Alpine;
  const { ratio, num, signed, temp, distance } = Common.tools;
  const SLOPE = Math.tan(Math.PI / 6); // all slanted lines stand at 60 degrees
  const mirror = (x) => 1920 - x;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  /* ---------- scales: reading and height on the panel ---------- */
  const scales = {
    mph: [[0, 612], [20, 553], [40, 494], [60, 435], [80, 376], [100, 316.5], [120, 261.5], [160, 206.5], [200, 151.5]],
    kmh: [[0, 612], [40, 553], [80, 494], [120, 435], [160, 376], [200, 316.5], [240, 261.5], [280, 206.5], [320, 151.5]],
    rpm: [[0, 612], [1, 553], [2, 494], [3, 435], [4, 376], [5, 316.5], [6, 261.5], [7, 206.5], [8, 151.5]],
  };
  const TOP = 127; // the pointer stops here, just under the top line
  function heightOf(scale, value) {
    const s = scales[scale];
    if (!(value > 0)) return s[0][1];
    for (let i = 1; i < s.length; i++) {
      if (value <= s[i][0] || i === s.length - 1) {
        const a = s[i - 1], b = s[i];
        return Math.max(TOP, a[1] + ((value - a[0]) * (b[1] - a[1])) / (b[0] - a[0]));
      }
    }
    return TOP;
  }
  const GAUGE = { top: 427, bottom: 606.5 };
  const gaugeHeight = (f) => GAUGE.bottom + (GAUGE.top - GAUGE.bottom) * f;

  /* ---------- outlines ---------- */
  // Rounds the corners of an open or closed line. p: [x, y, radius].
  function rounded(p, closed) {
    const out = [], n = p.length;
    for (let i = 0; i < n; i++) {
      const b = p[i], r = b[2] || 0;
      if (!r || (!closed && (i === 0 || i === n - 1))) { out.push([b[0], b[1]]); continue; }
      const a = p[(i + n - 1) % n], c = p[(i + 1) % n];
      const la = Math.hypot(a[0] - b[0], a[1] - b[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
      const u = [(a[0] - b[0]) / la, (a[1] - b[1]) / la], v = [(c[0] - b[0]) / lc, (c[1] - b[1]) / lc];
      const half = Math.acos(clamp(u[0] * v[0] + u[1] * v[1], -1, 1)) / 2;
      const cut = Math.min(r / Math.tan(half), la * 0.499, lc * 0.499), rad = cut * Math.tan(half);
      const bis = [u[0] + v[0], u[1] + v[1]], bl = Math.hypot(bis[0], bis[1]), far = rad / Math.sin(half);
      const o = [b[0] + (bis[0] / bl) * far, b[1] + (bis[1] / bl) * far];
      const from = Math.atan2(b[1] + u[1] * cut - o[1], b[0] + u[0] * cut - o[0]);
      let turn = Math.atan2(b[1] + v[1] * cut - o[1], b[0] + v[0] * cut - o[0]) - from;
      while (turn > Math.PI) turn -= 2 * Math.PI;
      while (turn < -Math.PI) turn += 2 * Math.PI;
      const steps = Math.max(3, Math.ceil(Math.abs(turn) * Math.sqrt(rad) * 1.6));
      for (let k = 0; k <= steps; k++) {
        const t = from + (turn * k) / steps;
        out.push([o[0] + rad * Math.cos(t), o[1] + rad * Math.sin(t)]);
      }
    }
    return out;
  }
  // Unit normals, longer at corners so that both sides keep their distance.
  function normals(p, closed) {
    return p.map((b, i) => {
      const a = p[i - 1] || (closed ? p[p.length - 1] : null), c = p[i + 1] || (closed ? p[0] : null);
      const side = (s, e) => { const l = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1; return [-(e[1] - s[1]) / l, (e[0] - s[0]) / l]; };
      const n0 = a ? side(a, b) : side(b, c), n1 = c ? side(b, c) : n0;
      const m = [n0[0] + n1[0], n0[1] + n1[1]], l = Math.hypot(m[0], m[1]) || 1;
      const stretch = 1 / Math.max(0.35, (m[0] * n0[0] + m[1] * n0[1]) / l);
      return [(m[0] / l) * stretch, (m[1] / l) * stretch];
    });
  }

  const UNIT = 250; // panel pixels in one world unit
  const DEPTH = 5.06;
  // The camera sees exactly the panel, one world unit per 250 pixels.
  const camera = (height) => ({ fov: (Math.atan(height / 2 / UNIT / DEPTH) * 360) / Math.PI, cx: 0, cy: 0, cz: DEPTH, crx: 0, cry: 0, crz: 0 });
  const pose = (height) => ({ tx: 0, ty: (height / 2 - 323) / UNIT, tz: 0 });

  class Shape {
    constructor() { this.v = []; this.n = []; this.t = []; this.c = []; this.i = []; }
    // tag: side (0 speed, 1 revs), kind, value. o.to: the place in the M view.
    // o.group: when it shows, see GROUP. o.uv: a letter's place in the atlas.
    point(x, y, color, alpha, tag, o) {
      const g = tag || [0, 0, 0], e = o || {}, to = e.to || [x, y], group = e.group || 0;
      this.v.push((x - 960) / UNIT, (323 - y) / UNIT, (to[0] - x) / UNIT);
      this.n.push(g[0], g[1], g[2]);
      if (e.uv) this.t.push(e.uv[0], e.uv[1]); else this.t.push((y - to[1]) / UNIT, group);
      this.c.push(color[0], color[1], color[2], e.uv ? (group + 0.5) / 8 : (color[3] == null ? 1 : color[3]) * alpha);
      return this.v.length / 3 - 1;
    }
    quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
    // A filled convex outline. color: a color, or a function of the point.
    // o.to: the outline in the M view, corner for corner.
    fill(p, color, tag, o) {
      const at = typeof color === 'function' ? color : () => color, e = o || {}, q = e.to || p;
      const n = normals(p, true), k = normals(q, true);
      let area = 0;
      p.forEach((a, i) => { const b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1]; });
      const out = area > 0 ? -0.5 : 0.5; // half a pixel to each side of the edge
      const middle = (l) => [l.reduce((s, c) => s + c[0], 0) / l.length, l.reduce((s, c) => s + c[1], 0) / l.length];
      const put = (a, b, c, alpha) => this.point(a[0], a[1], at(c), alpha, tag, { group: e.group, to: b });
      const mid = middle(p), hub = put(mid, middle(q), mid, 1);
      const off = (l, m, i, d) => [l[i][0] + m[i][0] * d, l[i][1] + m[i][1] * d];
      const rim = p.map((c, i) => [put(off(p, n, i, -out), off(q, k, i, -out), c, 1), put(off(p, n, i, out), off(q, k, i, out), c, 0)]);
      rim.forEach((a, i) => {
        const b = rim[(i + 1) % rim.length];
        this.i.push(hub, a[0], b[0]);
        this.quad(a[0], a[1], b[1], b[0]);
      });
    }
    // A line of the given width. o.fade(i) scales the color along it, o.closed
    // joins its ends, o.to is the same line in the M view, point for point.
    line(p, width, color, tag, o) {
      const e = o || {}, q = e.to || p, at = typeof color === 'function' ? color : () => color;
      if (q.length !== p.length) throw new Error('A line changes its points');
      const n = normals(p, e.closed), k = normals(q, e.closed);
      const core = Math.max(0, width / 2 - 0.5), edge = width / 2 + 0.5, solid = Math.min(1, width);
      const rows = p.map((c, i) => {
        const f = e.fade ? e.fade(i) : 1;
        return [[-edge, 0], [-core, solid], [core, solid], [edge, 0]].map(([d, a]) =>
          this.point(c[0] + n[i][0] * d, c[1] + n[i][1] * d, at(c), a * f, tag, { group: e.group, to: [q[i][0] + k[i][0] * d, q[i][1] + k[i][1] * d] }));
      });
      if (e.closed) rows.push(rows[0]);
      for (let i = 1; i < rows.length; i++) for (let j = 0; j < 3; j++) this.quad(rows[i - 1][j], rows[i][j], rows[i][j + 1], rows[i - 1][j + 1]);
    }
    // The space between two outlines, cut into level rows. l, r: x at a height
    // in the normal view and in the M view.
    between(l, r, ys, color, tag, o) {
      const cross = 0.5 / Math.cos(Math.PI / 6), e = o || {};
      const rows = ys.map((y, i) => {
        const end = i === 0 || i === ys.length - 1 ? 0 : 1;
        return [[l, -cross, 0], [l, cross, 1], [r, -cross, 1], [r, cross, 0]].map(([f, d, a]) =>
          this.point(f[0](y) + d, y, color, a * end, tag, { group: e.group, to: [f[1](y) + d, y] }));
      });
      for (let i = 1; i < rows.length; i++) for (let j = 0; j < 3; j++) this.quad(rows[i - 1][j], rows[i][j], rows[i][j + 1], rows[i - 1][j + 1]);
    }
    // One line of lettering. x is the left, middle or right (align 0, .5, 1),
    // y the middle of the capitals, cap their height.
    // o.x: its place in the M view.
    text(fm, string, x, y, cap, align, color, tag, o) {
      const e = o || {}, dx = e.x === undefined ? 0 : e.x - x;
      const h = (cap / fm.cap) * fm.cellH, w = (h * fm.cellW) / fm.cellH;
      const codes = Array.from(string).map((ch) => fm.chars.indexOf(ch));
      if (codes.some((k, i) => k < 0 && string[i] !== ' ')) throw new Error('No letter for ' + string);
      const adv = codes.map((k) => (k < 0 ? 0.2 : fm.adv[k]) * h);
      let pen = x - adv.reduce((a, b) => a + b, 0) * align;
      const top = y - ((fm.base - fm.cap / 2) / fm.cellH) * h;
      codes.forEach((k, i) => {
        if (k >= 0) {
          const x0 = pen + adv[i] / 2 - w / 2, col = k % fm.cols, row = Math.floor(k / fm.cols);
          // Half a texel inside the cell, so a neighbour never bleeds in.
          const a = [0.5 / fm.cellW, 1 - 0.5 / fm.cellW], b = [0.5 / fm.cellH, 1 - 0.5 / fm.cellH];
          const p = [[a[0], b[0]], [a[1], b[0]], [a[1], b[1]], [a[0], b[1]]].map(([i, j]) =>
            this.point(x0 + i * w, top + j * h, color, 1, tag, { group: e.group, to: [x0 + i * w + dx, top + j * h], uv: [(col + i) / fm.cols, (row + j) / fm.rows] }));
          this.quad(p[0], p[1], p[2], p[3]);
        }
        pen += adv[i];
      });
    }
    geometry() {
      return { positions: new Float32Array(this.v), normals: new Float32Array(this.n), texcoords: new Float32Array(this.t),
        colors: new Float32Array(this.c), indices: new Uint16Array(this.i) };
    }
  }

  /* ---------- the picture ---------- */
  // Left-hand outlines. The right side mirrors them.
  const OUTER = [[280.3, 120], [166.6, 317, 24], [347.3, 630, 40], [961, 630]];
  const INNER = [[430, 121.5], [372.7, 121.5, 30], [249.4, 335, 26], [418, 627, 34], [470, 627]];
  const STROKE = 8;
  // The M view. The rev bar leans to the right at the same 60 degrees and keeps
  // its heights. The speed side becomes the left edge of the middle panel.
  // Its scale stays left of the cover over the panel's middle.
  const LEAN = { bar: 1130, wide: 92, panel: 398, stripe: 44, oil: -66, fuel: 99 };
  const leaning = (x) => (y) => x + (630 - y) * SLOPE;
  const barOut = leaning(LEAN.bar), barIn = leaning(LEAN.bar - LEAN.wide), panelIn = leaning(LEAN.panel);
  // When a piece shows: always, in the normal view, in the M view, in the normal
  // view without a map or road in the middle, and the panels behind the figures.
  const GROUP = { always: 0, normal: 1, m: 2, far: 3, panels: 4 };

  // x of an outline at a height. Both run downward, so there is one answer.
  function edge(path, shift) {
    const p = rounded(path), n = normals(p), q = p.map((a, i) => [a[0] + n[i][0] * shift, a[1] + n[i][1] * shift]);
    return (y) => {
      for (let i = 1; i < q.length; i++) {
        const a = q[i - 1], b = q[i];
        if (y >= a[1] && y <= b[1] && b[1] > a[1]) return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
      }
      return y < q[0][1] ? q[0][0] : q[q.length - 1][0];
    };
  }

  // The outlined M at the bottom left, in units of its height. Its slanted
  // edges stand at the same 60 degrees as everything else.
  const EMBLEM = { x: 176, y: 610, h: 25, shapes: [0, 1, 2].map((i) => {
    const x = i * 0.3616;
    return [[x + 0.558, 0], [x + 0.9196, 0], [x + 0.3616, 1], [x, 1]];
  }).concat([[[1.739, 0], [2.114, 0], [2.114, 0.333], [2.297, 0], [2.655, 0], [2.655, 1], [2.303, 1], [2.303, 0.618], [2.084, 1],
    [1.759, 1], [1.759, 0.637], [1.556, 1], [1.183, 1]].map((q) => [q[0] + 0.06, q[1]])]) };

  const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
  const PANEL_HI = [0.050, 0.120, 0.205], PANEL_LO = [0.032, 0.070, 0.118];
  const LATTICE = [0.105, 0.205, 0.345, 0.85];
  // Figures of the lettering's own, narrow width, as on signs.
  const narrow = (s) => String(s).replace(/[0-9/]/g, (ch) => String.fromCharCode(0xe020 + '0123456789/'.indexOf(ch)));
  const DIM = { speed: [0.255, 0.345, 0.440], revs: [0.455, 0.275, 0.285], gauge: [0.420, 0.455, 0.490] };

  // Panels behind the figures: corners with their radius, and the shading.
  const right = (x, y0, y) => x + (y - y0) * SLOPE; // a line leaning like "\"
  const lean = (x, y0, y) => x - (y - y0) * SLOPE;  // a line leaning like "/"
  const panels = [
    { p: [[399.2, 160, 24], [503.5, 160], [398.5, 344], [293, 344, 4]], from: 160, to: 344 },
    { p: [[511.5, 160], [565.4, 160, 24], [645, 298], [432, 298]], from: 160, to: 298 },
    { p: [[656, 302], [775.5, 302, 24], [940, 587, 5], [820.5, 587]], from: 302, to: 587, up: true },
    { p: [[428.5, 390], [700, 390], [813.7, 587], [542.2, 587, 34]], from: 390, to: 587, up: true },
  ];
  // The right-hand hexagon cuts its inner panel short.
  const cutPanel = [[1144.5, 302, 24], [1264, 302], [1096.7, 591.5, 3], [1031.5, 478.5, 24]];

  const ARM = []; // heights at which the slanted lines are sampled, closer in the bends
  for (let y = 120; y < 288; y += 14) ARM.push(y);
  for (let y = 288; y < 360; y += 3) ARM.push(y);
  for (let y = 360; y < 580; y += 20) ARM.push(y);
  for (let y = 580; y < 630; y += 2.5) ARM.push(y);
  const NORMAL = { group: GROUP.normal }, M_ONLY = { group: GROUP.m };
  const BLOCKS = [[427, 467.6], [470.4, 515.1], [517.9, 562.1], [564.9, 606.5]];
  const fuelX = (y) => 341.5 + (y - GAUGE.top) * SLOPE;
  // The three small gauges: fuel at the left, oil, and fuel beside the oil in the M view.
  // They stand on the other side of the rev bar there, so they fade over and do
  // not cross it.
  const smallGauges = [
    { side: 0, at: (x) => x, group: GROUP.normal },
    { side: 1, at: mirror, group: GROUP.normal },
    { side: 1, at: (x) => mirror(x) + LEAN.oil, group: GROUP.m },
    { side: 0, at: (x) => mirror(x) + LEAN.fuel, group: GROUP.m },
  ];
  const blocks = (s, color, tag) => smallGauges.forEach((g) => BLOCKS.forEach(([a, b]) => {
    const p = [[fuelX(a), a], [fuelX(a) + 14, a], [fuelX(b) + 14, b], [fuelX(b), b]].map((q) => [g.at(q[0]), q[1]]);
    s.fill(p, color, tag(g), { group: g.group });
  }));

  function plate(theme, km, fm) {
    const s = new Shape(), pal = theme.palette;

    // Fine lines of the background, then the panels over them.
    const web = (list) => list.forEach((l) => s.line(l, 1.5, LATTICE, null, { group: GROUP.panels }));
    const wing = [[[640, 105], [330, 642]], [[385, 548.5], [438, 642]]];
    web(wing);
    web(wing.map((l) => l.map((p) => [mirror(p[0]), p[1]])));
    web([[[530, 297], [675, 548.5]], [[820, 297], [620.5, 642]], [[530, 297], [820, 297]], [[967, 549], [913, 642]],
      [[1026.5, 151], [1310, 642]], [[1112, 297], [1652, 297]], [[967, 549], [1257, 549]]]);
    const shade = (d) => (q) => mix(d.up ? PANEL_LO : PANEL_HI, d.up ? PANEL_HI : PANEL_LO, clamp((q[1] - d.from) / (d.to - d.from), 0, 1));
    const panel = { group: GROUP.panels };
    panels.forEach((d, i) => {
      s.fill(rounded(d.p, true), shade(d), null, panel);
      if (i !== 2) s.fill(rounded(d.p.map((q) => [mirror(q[0]), q[1], q[2]]), true), shade(d), null, panel);
    });
    s.fill(rounded(cutPanel, true), shade(panels[2]), null, panel);

    // The M view's middle panel with its two darker stripes. The third, the
    // light blue one, is what becomes of the speed ribbon.
    const slab = (a, b, top, bottom) => [[panelIn(top) + a, top], [b(top), top], [b(bottom), bottom], [panelIn(bottom) + a, bottom]];
    s.fill(slab(8, (y) => barIn(y) - 9, 138, 612), (q) => mix([0.016, 0.105, 0.225], [0.012, 0.050, 0.105], clamp((612 - q[1]) / 474, 0, 1)), null, M_ONLY);
    const stripe = (i, tint) => s.fill(slab(4 + i * (LEAN.stripe + 4), (y) => panelIn(y) + 4 + i * (LEAN.stripe + 4) + LEAN.stripe, 126, 624),
      (q) => mix(tint, [0, 0, 0], 0.42 + 0.3 * clamp((q[1] - 126) / 498, 0, 1)), null, M_ONLY);
    stripe(1, [0.06, 0.16, 0.52]);
    stripe(2, [0.62, 0.05, 0.09]);

    [0, 1].forEach((side) => {
      const m = side ? mirror : (x) => x, tint = side ? pal.accent2 : pal.accent;
      const at = (list) => list.map((p) => [m(p[0]), p[1]]);
      const soft = mix(tint.slice(0, 3), [0, 0, 0], 0.62), rgb = tint.slice(0, 3);
      // Hairlines that run out into the dark.
      s.line(at([[214, 120], [281, 120]]), 1.5, rgb, null, { fade: (i) => i * 0.8, group: GROUP.normal });
      s.line(at([[284, 632], [352, 632]]), 1.5, rgb, null, { fade: (i) => i * 0.8, group: GROUP.normal });
      // A glow under the base line, and the line that closes it.
      const x0 = side ? LEAN.bar : LEAN.panel, way = side ? -1 : 1, under = [[349, 634.4], [600, 634.4], [600, 642.4], [353.6, 642.4]];
      s.fill(at(under), (q) => mix(rgb, [0, 0, 0], 0.25).concat(0.8 * clamp((600 - m(q[0])) / 250, 0, 1)), null,
        { to: under.map((q) => [x0 + way * (q[0] - 349), q[1]]) });
      s.line(at([[347, 633], [353, 642.8], [600, 642.8], [900, 642.8]]), 1.4, soft, null, { fade: (i) => [0.9, 0.9, 0.6, 0][i],
        to: [[0, 633], [6, 642.8], [180, 642.8], [330, 642.8]].map((q) => [x0 + way * q[0], q[1]]) });
    });
    // The far sides of the two hexagons.
    s.line([[959.6, 633.4], [987.5, 584.5], [770, 208]], 3, pal.accent, null, { fade: (i) => (i === 2 ? 0.55 : 1), group: GROUP.far });
    s.line([[1068.6, 633.4], [922.5, 380]], 3, pal.accent2, null, { group: GROUP.far });

    if (theme.features.mEmblem) EMBLEM.shapes.forEach((shape) => {
      const p = shape.map((q) => [EMBLEM.x + q[0] * EMBLEM.h, EMBLEM.y + q[1] * EMBLEM.h]);
      s.line(p, 1.25, [0.80, 0.84, 0.88], null, { closed: true });
    });

    // Tracks of the small gauges: slanted blocks and a thin guide.
    blocks(s, [0.175, 0.19, 0.205], () => null);
    smallGauges.forEach((g) => {
      const guide = (a, b, color) => s.line([[g.at(fuelX(a) - 5.2), a], [g.at(fuelX(b) - 5.2), b]], 2.4, color, null, { group: g.group });
      const grey = [0.52, 0.55, 0.58], red = [0.86, 0.09, 0.11];
      guide(g.side ? 451 : 427, 581, grey);
      guide(585, 606.5, g.side ? pal.accent : red);
      if (g.side) guide(427, 447, red);
    });
    return s.geometry();
  }

  // The bold outlines. They brighten beside the pointer. Kind 4 of the ribbons.
  function outline(s, theme) {
    const outer = edge(OUTER, 0), inner = edge(INNER, 0);
    [0, 1].forEach((side) => {
      const m = side ? mirror : (x) => x, tint = side ? theme.palette.accent2 : theme.palette.accent, tag = [side, 4, 0];
      const way = side ? -1 : 1, out = side ? barOut : panelIn, into = side ? barIn : (y) => panelIn(y) + LEAN.stripe;
      const at = (list) => list.map((p) => [m(p[0]), p[1]]);
      // Slanted stroke with its bend into the base line.
      const arm = ARM.map((y) => [outer(y), y]);
      s.line(at(arm.concat([[352, 630], [402, 630]])), STROKE, tint, tag, { to: ARM.map((y) => [out(y), y]).concat([[out(630), 630], [out(630) + way * 52, 630]]) });
      const taper = [[400, 626], [462, 628], [462, 634], [400, 634]];
      s.fill(at(taper), tint, tag, { to: taper.map((q) => [out(630) + way * (q[0] - 350), q[1]]) });
      // Inner outline, its ends running into the lines above and below.
      const thin = ARM.filter((y) => y > 121.5 && y < 627).map((y) => [inner(y), y]);
      s.line(at([[430, 121.5]].concat(thin, [[424, 627], [470, 627]])), 2.6, tint, tag, { fade: (i) => (i === 0 || i === thin.length + 2 ? 0 : 1),
        to: [[into(121.5) + (side ? -40 : 30), 121.5]].concat(thin.map((q) => [into(q[1]), q[1]]), [[into(627), 627], [into(627) + (side ? -46 : 30), 627]]) });
      s.line(at([[279.5, 120], [657, 120]]), 3, tint, tag, { to: [[out(120) - way * 0.8, 120], [out(120) + way * 185, 120]] });
      s.line(side ? [[1460, 631], [1067, 631]] : [[460, 631], [961, 631]], 6, tint, tag,
        { to: side ? [[LEAN.bar - 110, 631], [838, 631]] : [[LEAN.panel + 110, 631], [764, 631]] });
    });
  }

  // Ribbons. kind 0: the ribbon, 1: the bright edge that follows the value,
  // 2: ticks, 3: the warning band along the revs, 4: the bold outlines.
  function ribbons(theme) {
    const s = new Shape(), pal = theme.palette;
    outline(s, theme);
    const shift = STROKE / 2 + 1.2, outer = edge(OUTER, -shift), inner = edge(INNER, 2.2), rim = edge(OUTER, 4.2);
    const ys = [123.4, 124.6];
    for (let y = 130; y < 300; y += 10) ys.push(y);
    for (let y = 300; y < 356; y += 2) ys.push(y);
    for (let y = 356; y < 584; y += 12) ys.push(y);
    for (let y = 584; y < 624; y += 2) ys.push(y);
    ys.push(624.4, 625.6);
    const across = shift / Math.cos(Math.PI / 6);
    [0, 1].forEach((side) => {
      const m = side ? mirror : (x) => x, tint = side ? pal.accent2 : pal.accent;
      const base = mix(tint.slice(0, 3), [0.01, 0.02, 0.03], 0.86);
      const out = [(y) => m(outer(y)), side ? (y) => barOut(y) - across : (y) => panelIn(y) + across];
      const into = [(y) => m(inner(y)), side ? (y) => barIn(y) + 2.6 : (y) => panelIn(y) + LEAN.stripe - 2];
      s.between(side ? into : out, side ? out : into, ys, base, [side, 0, 0]);
      const edgeY = ARM.filter((y) => y < 629), far = side ? (y) => barOut(y) + 4.9 : (y) => panelIn(y) - 4.9;
      s.line(edgeY.map((y) => [m(rim(y)), y]), 1.8, [1, 1, 1], [side, 1, 0], { to: edgeY.map((y) => [far(y), y]), fade: (i) => Math.min(1, (edgeY.length - 1 - i) / 4) });
      scales[side ? 'rpm' : 'mph'].forEach(([, y]) => {
        const x = outer(y), tick = [[0.5, -1.3], [12, -1.3], [12, 1.3], [0.5, 1.3]];
        s.fill(tick.map((q) => [m(x + q[0]), y + q[1]]), tint.slice(0, 3), [side, 2, 0], { group: side ? GROUP.always : GROUP.normal, to: tick.map((q) => [out[1](y) + (side ? -q[0] : q[0]), y + q[1]]) });
      });
      if (side) {
        const band = (d) => [(y) => mirror(outer(y) + d), (y) => out[1](y) - d];
        s.between(band(10), band(5), ys.filter((y) => y < 612), [1, 1, 1], [1, 3, 0]);
      }
    });
    return s.geometry();
  }

  // Scale figures brighten near the pointer. tag: side, 1 if it does, its height.
  function figures(theme, km, fm) {
    const s = new Shape();
    const place = (y) => (y > 317 ? 150 + (y - 316.5) * SLOPE - 3 : lean(152, 316.5, y) - 2);
    scales[km ? 'kmh' : 'mph'].forEach(([v, y]) => s.text(fm, String(v), place(y), y, 20, 1, DIM.speed, [0, 1, y], NORMAL));
    scales.rpm.forEach(([v, y]) => s.text(fm, String(v), mirror(place(y)), y, 20, 0, DIM.revs, [1, 1, y], { x: barOut(y) + 28 }));
    s.text(fm, km ? 'km/h' : 'mph', 331, 100, 18, 0.5, DIM.speed, [0, 0, 0], NORMAL);
    s.text(fm, narrow('1/') + 'min x ' + narrow('1000'), mirror(350), 100, 18, 0.5, DIM.revs, [1, 0, 0], NORMAL);
    s.text(fm, narrow('1/') + 'min x ' + narrow('1000'), 1478, 152, 16, 0, DIM.revs, [1, 0, 0], M_ONLY);
    // The fuel figures stand right of their gauge, in the M view left of it.
    s.text(fm, '1', 370, 437, 18, 0, DIM.gauge, null, NORMAL);
    s.text(fm, '1/2', 416, 517, 18, 0, DIM.gauge, null, NORMAL);
    s.text(fm, '0', 467, 597, 18, 0, DIM.gauge, null, NORMAL);
    s.text(fm, '\ue005', 462, 557, 18.5, 0.5, DIM.gauge, [2, 2, 0], NORMAL);
    const beside = (string, x, y, cap, align, tag) => {
      if (string[0]) [[0, NORMAL], [LEAN.oil, M_ONLY]].forEach(([dx, group]) => s.text(fm, string[0], mirror(x) + dx, y, cap, align, DIM.gauge, tag && [3, 2, 0], group));
      if (string[1]) s.text(fm, string[1], mirror(x) + LEAN.fuel, y, cap, align, DIM.gauge, tag && [2, 2, 0], M_ONLY);
    };
    beside([km ? '150' : '300', '1'], 376, 437, 18, 1);
    beside([km ? '100' : '210', '1/2'], 423, 517, 18, 1);
    beside([km ? '50' : '120', '0'], 467, 597, 18, 1);
    beside([km ? '\u00b0C' : '\u00b0F', ''], 400, 477, 18, 1);
    beside(['\ue006', '\ue005'], 465, 557, 19, 0.5, true);
    return s.geometry();
  }

  // Light in the small gauges. The blocks sit exactly over their tracks.
  function gauges() {
    const s = new Shape();
    blocks(s, [1, 1, 1], (g) => [g.side, 0, 1]);
    return s.geometry();
  }

  // Shift lights, eight to a side, counted from the outside. tag: number.
  const LAMPS = 8;
  function lamps() {
    const s = new Shape(), pitch = 49.4, wide = 43;
    [(v) => v, mirror].forEach((m) => {
      for (let i = 0; i < LAMPS; i++) {
        const x = 344 + i * pitch, cell = (a, b) => [[lean(x, 65, a), a], [lean(x + wide, 65, a), a], [lean(x + wide, 65, b), b], [lean(x, 65, b), b]];
        s.fill(cell(65, 82.5).map((p) => [m(p[0]), p[1]]), [1, 1, 1], [i, 0, 0]);
        s.fill(cell(85, 88).map((p) => [m(p[0]), p[1]]), [1, 1, 1], [i, 1, 0]);
      }
    });
    return s.geometry();
  }

  const partKeys = ['plate', 'ribbons', 'figures', 'gauges', 'lamps'];
  function count(parts) {
    const stats = { partCount: 0, totalVertices: 0, totalTriangles: 0, totalIndices: 0, totalBytes: 0 };
    Object.keys(parts).forEach((k) => {
      const g = parts[k];
      stats.partCount++;
      stats.totalVertices += g.positions.length / 3;
      stats.totalIndices += g.indices.length;
      stats.totalTriangles += g.indices.length / 3;
      stats.totalBytes += ['positions', 'normals', 'texcoords', 'colors', 'indices'].reduce((n, a) => n + (g[a] ? g[a].byteLength : 0), 0);
    });
    return stats;
  }
  function buildMesh(theme, km, fm) {
    const parts = { plate: plate(theme, km, fm), ribbons: ribbons(theme), figures: figures(theme, km, fm), gauges: gauges(), lamps: lamps() };
    return { parts: parts, stats: count(parts) };
  }

  /* ---------- pages and the way between them ---------- */
  // The BC button goes through one set of pages in the normal view and another in
  // the M view. Map and drive fill the space between the hexagons.
  const NORMAL_PAGES = ['Performance', 'Vitals', 'Trip', 'G-Force', 'Map', 'Assisted Driving'];
  const M_PAGES = ['Tires', 'G-Force', 'Engine'];
  const isSport = (mode) => /SPORT|TRACK/.test(String(mode || ''));
  // Which set the button moves in now, and how many pages it has.
  const pagesOf = (sport) => (sport ? { key: 'm', count: M_PAGES.length, names: M_PAGES } : { key: 'n', count: NORMAL_PAGES.length, names: NORMAL_PAGES });

  const MORPH_MS = 720, OUT_MS = 130, IN_MS = 230, SCENE_MS = 340, SWAP_MS = 220;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  // Moves from view to view and from page to page. The old page fades out and
  // slides a little, then the new one comes in from the other side.
  function Views() { this.way = null; this.page = null; this.fade = 1; this.dir = 1; this.map = 0; this.drive = 0; this.scene = 0; }
  Views.prototype.step = function (dt, sport, index) {
    const to = sport ? 1 : 0, names = sport ? M_PAGES : NORMAL_PAGES, n = ((index % names.length) + names.length) % names.length, want = (sport ? 'm' : 'n') + n;
    const d = clamp(Number(dt) || 0, 0, 100);
    if (this.way === null) { this.way = to; this.page = want; this.fade = 1; this.map = want === 'n4' ? 1 : 0; this.drive = want === 'n5' ? 1 : 0; this.scene = Math.max(this.map, this.drive); }
    this.way = clamp(this.way + (to > this.way ? d : -d) / MORPH_MS, Math.min(this.way, to), Math.max(this.way, to));
    if (this.page !== want) {
      this.fade -= d / OUT_MS;
      if (this.fade <= 0) {
        this.fade = 0;
        const a = Number(this.page.slice(1)), same = this.page[0] === want[0];
        this.dir = same && (n < a && !(n === 0 && a === names.length - 1)) ? -1 : 1;
        this.page = want;
      }
    // A page of the other view waits until its place is free.
    } else if (Math.abs(to - this.way) < 0.42) this.fade = Math.min(1, this.fade + d / IN_MS);
    const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(2 - 2 * x, 3) / 2), m = ease(this.way);
    // The space between the hexagons opens for both of them. One picture is gone
    // before the other comes.
    const near = (now, on, ms) => clamp(now + (on ? d : -d) / ms, 0, 1), onMap = this.page === 'n4' && !sport, onRoad = this.page === 'n5' && !sport;
    this.scene = near(this.scene, onMap || onRoad, SCENE_MS);
    this.map = near(this.map, onMap && this.drive === 0, onRoad ? SWAP_MS : SCENE_MS);
    this.drive = near(this.drive, onRoad && this.map === 0, onMap ? SWAP_MS : SCENE_MS);
    const map = smooth(0, 1, this.map), drive = smooth(0, 1, this.drive), scene = smooth(0, 1, this.scene);
    const normal = 1 - smooth(0, 0.42, m), only = smooth(0.52, 1, m);
    return {
      m: m, page: this.page, fade: smooth(0, 1, this.fade), slide: (1 - smooth(0, 1, this.fade)) * 16 * this.dir, sport: !!sport,
      map: map, drive: drive, scene: scene, picture: Math.max(map, drive), normal: normal, only: only,
      // Groups 1 to 4 of the geometry.
      show: [normal, only, normal * (1 - scene), normal * (1 - 0.94 * scene)],
    };
  };
  // At rest on one page: for pictures and tests.
  Views.at = function (sport, index) { return new Views().step(0, sport, index); };

  /* ---------- live lettering ---------- */
  // key: edge or middle x, middle of the capitals y, their height, width,
  // alignment, tracking, scale of the second part, inks. o.m: its place, height
  // and alignment in the M view. o.scene: how far it moves beside a map or road.
  const CELL = 96 / 57, MIDDLE = (77 - 28.5) / 96;
  const layout = {};
  const boxOf = (x, y, cap, w, align) => { const h = cap * CELL; return [x - w * align, y - MIDDLE * h, w, h]; };
  function line(key, x, y, cap, w, align, opts) {
    const o = opts || {};
    layout[key] = { box: boxOf(x, y, cap, w, align).map(Math.round), align: align, tracking: o.tracking || 0, scale: o.scale || 1, ink: o.ink || 'hi', ink2: o.ink2 || 'sub',
      strip: !!o.strip, on: o.on || 'always', m: o.m ? boxOf(o.m[0], o.m[1], o.m[2], (w * o.m[2]) / cap, align) : null, far: o.far || null, places: o.places || null };
  }
  line('left', 842, 211, 22, 48, 0.5, { ink: 'left', m: [914, 211, 22] });
  line('beam', 960, 211, 20, 48, 0.5, { ink: 'beam', m: [1033, 211, 20] });
  line('right', 1078, 211, 22, 48, 0.5, { ink: 'right', m: [1152, 211, 22] });
  line('mode', 960, 246, 15, 200, 0.5, { ink: 'mode', tracking: 0.07, m: [1013, 247, 15] });
  line('limit', 960, 311, 21, 72, 0.5, { ink: 'plate', m: [1600, 262, 21], far: [406, 164] });
  line('limitWord', 960, 285, 9, 60, 0.5, { ink: 'plate', tracking: 0.03, m: [1600, 236, 9], far: [406, 164] });
  line('speed', 631, 344, 57, 270, 1, { m: [908, 474, 50] });
  line('unit', 626, 392, 19, 90, 1, { ink: 'sub', m: [974, 486, 15] });
  line('gear', 1419, 344, 57, 230, 0.5, { m: [958, 345, 86] });
  line('page', 474, 424, 13, 200, 0, { ink: 'sub', tracking: 0.02, on: 'panel', places: { m: [232, 222, 14, 0] } });
  // Rows of the board computer lean with the panels they stand in. In the M view
  // they stand in one column, or at the four wheels.
  const rows = [[498, 716, 459], [532, 750, 519], [mirror(716), mirror(498), 459], [mirror(750), mirror(532), 519]];
  const WIDGET = [202, 196, 300, 404];
  const column = [272, 336, 400, 464], M_LEFT = 232, M_RIGHT = 454;
  const wheels = [[284, 318, 1], [408, 318, 0], [284, 452, 1], [408, 452, 0]];
  rows.forEach(([x0, x1, y], i) => {
    const w = wheels[i], late = 532 + 32 * i;
    line('label' + i, x0, y, 14.5, 112, 0, { ink: 'sub', on: 'panel', places: { m: [M_LEFT, column[i], 14.5, 0], tires: [w[0], w[1] + 27, 13.5, w[2]], g: [M_LEFT, late, 14.5, 0] } });
    line('value' + i, x1 + 3, y, 19, 150, 1, { scale: 0.72, on: 'panel', places: { m: [M_RIGHT, column[i], 19, 1], tires: [w[0], w[1], 22, w[2]], g: [424, late, 19, 1] } });
  });
  line('peak', 668, 562, 14.5, 200, 0.5, { scale: 0.8, on: 'panel' });
  // The way ahead on the map, the street, and what is missing if there is no map.
  line('turn', 530, 486, 34, 70, 0.5, { on: 'map' });
  line('turnDist', 560, 478, 21, 150, 0, { scale: 0.72, on: 'map' });
  line('turnRoad', 560, 506, 13.5, 190, 0, { ink: 'sub', on: 'map' });
  line('street', 960, 543, 14.5, 320, 0.5, { on: 'map' });
  line('credit', 1168, 604, 8, 170, 0.5, { ink: 'faint', on: 'map' });
  line('cruise', 530, 486, 27, 60, 0.5, { ink: 'cruise', on: 'drive' });
  line('cruiseSet', 558, 486, 22, 150, 0, { scale: 0.72, ink: 'cruise', on: 'drive' });
  line('note', 960, 410, 16, 620, 0.5, { on: 'scene' });
  line('hint', 960, 438, 12.5, 620, 0.5, { ink: 'sub', on: 'scene' });
  // The bottom row, only without the car's own strip.
  line('clock', 176, 686, 19, 170, 0, { scale: 0.72, strip: true });
  line('range', 372, 686, 19, 190, 0, { scale: 0.72, strip: true });
  line('odo', 960, 686, 19, 260, 0.5, { scale: 0.72, strip: true });
  line('outside', 1744, 686, 19, 150, 1, { scale: 0.72, strip: true });

  // The speed limit has three places, too far apart to travel between: it fades
  // from one to the next. [which, strength]
  function limitAt(view) {
    if (view.m > 0.47) return [2, view.only];
    const way = view.scene;
    return [way < 0.5 ? 0 : 1, view.normal * Math.abs(1 - 2 * way)];
  }
  // Where a line of text stands now, how strong it is and to which side it
  // keeps. The sign and its frame move together.
  const kindOf = (page) => (page[0] === 'n' ? null : page === 'm0' ? 'tires' : page === 'm1' ? 'g' : 'm');
  function placeOf(key, view) {
    const l = layout[key];
    let box = l.box, align = l.align;
    if (l.places && view.page[0] === 'm') {
      const q = l.places[kindOf(view.page)] || l.places.m;
      align = q[3];
      box = boxOf(q[0], q[1], q[2], (l.box[2] * q[2] * CELL) / l.box[3], align);
    }
    if (l.far) {
      const at = limitAt(view), b = at[0] === 2 ? l.m : at[0] ? [box[0] + l.far[0], box[1] + l.far[1], box[2], box[3]] : box;
      return { box: b.map(Math.round), align: align, alpha: at[1] };
    }
    if (l.m && view.m > 0) box = box.map((v, i) => v + (l.m[i] - v) * view.m);
    const dx = l.on === 'panel' ? view.slide : 0;
    const alpha = l.on === 'panel' ? view.fade * (view.page[0] === 'n' ? view.normal : view.only)
      : l.on === 'map' ? view.map * view.normal : l.on === 'drive' ? view.drive * view.normal : l.on === 'scene' ? view.picture * view.normal
        : key === 'unit' ? 1 - 0.15 * view.m : 1;
    return { box: [box[0] + dx, box[1], box[2], box[3]].map(Math.round), align: align, alpha: alpha };
  }

  // Bars, page dots and the G-force circle share one layer.
  const screen = [470, 404, 980, 184];
  const bars = rows.map(([x0, x1, y]) => [x0, x1, y + 24]);
  const reticle = [1296, 503, 70];
  const sign = [926, 264, 68, 84];
  // Background of the map and the road, and the spot they may cover.
  const stage = [500, 150, 920, 484];
  function signAt(view) {
    const n = layout.limit.box, at = placeOf('limit', view).box;
    return [sign[0] + at[0] - n[0], sign[1] + at[1] - n[1], sign[2], sign[3]];
  }
  const shows = (key, height) => !layout[key].strip || height > 700;

  const LOW = 15; // percent of fuel, when the car reports no reserve
  const pair = (value, unit) => [{ text: String(value) }, { text: unit || '', secondary: true }];
  const GEARS = 'PRNDSM';
  const wide = (gear) => String(gear).split('').map((ch) => (GEARS.indexOf(ch) < 0 ? ch : String.fromCharCode(0xe010 + GEARS.indexOf(ch)))).join('');

  // A cold engine should not be pushed. The warning band starts lower until
  // the oil is warm, as on M cars. The figures are an estimate, not BMW's.
  function warning(m, oil) {
    const cold = oil == null ? 0 : clamp((70 - oil) / 50, 0, 1);
    const red = m.redlineRpm - 1500 * cold;
    return [heightOf('rpm', (red - 600) / 1000), heightOf('rpm', red / 1000)];
  }

  // Fuel and oil move like damped gauges.
  function settle(previous, next, dt) {
    if (!previous) return next;
    const k = 1 - Math.exp(-clamp(dt, 0, 1000) / 900);
    const ease = (a, b) => (a == null || b == null ? b : a + (b - a) * k);
    return { fuel: ease(previous.fuel, next.fuel), oil: ease(previous.oil, next.oil) };
  }

  const GREEN = [0.16, 0.90, 0.40, 1], BLUE = [0.22, 0.52, 1, 1], AMBER = [1, 0.66, 0.05, 1], UNLIT = [0.12, 0.14, 0.165, 1];
  const FLASH_MS = 192; // 2.6 flashes a second, below the photosensitive limit of 3
  const words = (s) => String(s).replace(/ /g, '\u2009');
  // Only letters the atlas has. Street names come from the car and from the map.
  const plain = (fm, s, most) => {
    const kept = Array.from(String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')).filter((ch) => ch === ' ' || fm.chars.indexOf(ch) >= 0).join('').replace(/\s+/g, ' ').trim();
    return words(narrow(kept.length > most ? kept.slice(0, most - 1).trim() + '.' : kept));
  };
  // Crystal Deck Nav's notes come in capitals.
  const sentence = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : '');
  const CORNERS = ['FL', 'FR', 'RL', 'RR'];
  const TURNS = { left: '\ue007', right: '\ue008', straight: '\ue009' };

  // car.nav: { street, note, hint, credit, next } of the map, car.drive: { note, hint }.
  function frame(theme, car, km, view, clock, t, fm) {
    const p = theme.palette, m = theme.materials, f = theme.features;
    const mode = String(car.mode || '--').replace('_PLUS', '+').replace(/_/g, ' ');
    const sport = isSport(mode), eco = /ECO/.test(mode);
    const revs = car.rawRpm == null ? car.rpm : car.rawRpm;
    const over = revs != null && revs >= m.redlineRpm;
    const flash = over && f.rpmGaugeShiftFlash ? (Math.floor(t / FLASH_MS) % 2 ? 0.12 : 1) : 1;
    const lit = f.shiftBar && sport && revs != null && revs > m.shiftStartRpm
      ? Math.min(LAMPS, 1 + Math.floor(ratio(revs, m.shiftStartRpm, m.redlineRpm) * LAMPS)) : 0;
    const settled = car.settled || { fuel: car.fuel, oil: car.oil };
    const low = !!car.low || (car.fuel != null && car.fuel < LOW);
    const hot = car.oil != null && car.oil >= 135;
    const dist = km ? 'km' : 'mi', deg = km ? '\u00b0C' : '\u00b0F';
    const boost = Common.boostReading(car.boost, km);
    const boostRow = ['Boost', boost[0].replace('+', ''), boost[1], ratio(car.boost, -0.5, 2)];
    const torque = ['Torque', num(car.torque == null || km ? car.torque : car.torque * 0.737562), km ? 'Nm' : 'lb-ft', ratio(car.torque, 0, 800)];
    const oil = ['Oil temp', num(temp(car.oil, km)), deg, ratio(car.oil, 50, 150)];
    const coolant = ['Coolant', num(temp(car.coolant, km)), deg, ratio(car.coolant, 40, 130)];
    const lateral = ['Lateral', signed(car.gx, 2), 'g', -1], accel = ['Accel', signed(car.gy, 2), 'g', -1], none = ['', '', '', -1];
    const tires = car.tires;
    const wheel = (c) => {
      const bar = tires && tires.p[c], degrees = tires && tires.t[c];
      return [degrees == null ? '' : num(temp(degrees, km)) + deg, bar == null ? '--' : km ? num(bar, 1) : num(bar * 14.5038), '', -1];
    };
    const table = {
      n0: () => [boostRow, torque, oil, coolant],
      n1: () => [oil, coolant, ['Engine', num(car.rpm), 'rpm', ratio(car.rpm, 0, 8000)], ['Stability', car.dsc || '--', '', -1]],
      n2: () => [
        ['Session', num(distance(car.tripKm, km), 1), dist, -1],
        ['Average', Common.averageReading(car.avgL, km), km ? 'l/100' : 'mpg', -1],
        ['Fuel left', num(car.litres == null ? null : car.litres / (km ? 1 : 3.78541), 1), km ? 'l' : 'gal', -1],
        ['Fuel level', num(car.fuel), '%', ratio(car.fuel, 0, 100)],
      ],
      n3: () => [lateral, accel, none, none],
      m0: () => CORNERS.map(wheel),
      m1: () => [lateral, accel, none, none],
      m2: () => [boostRow, torque, oil, coolant],
    }[view.page];
    const list = table ? table() : [none, none, none, none];
    const index = Number(view.page.slice(1)), title = (view.page[0] === 'm' ? M_PAGES : NORMAL_PAGES)[index];
    const fx = car.effects || { left: 0, right: 0 };
    const beam = car.highBeam ? 2 : car.lowLeft || car.lowRight ? 1 : 0;
    const gear = String(car.gear || '--');
    const limit = car.limit > 0 ? Math.round(car.limit) : 0;
    const parts = String(car.clockLabel || clock).split(' ');
    const nav = car.nav || {}, next = nav.next || {}, away = String(next.dist || '').split(' ');
    const drive = car.drive || {}, notes = view.map > view.drive ? nav : drive;
    const cruise = car.cruise && car.cruise.speed > 0 ? car.cruise : null;
    const line1 = (s) => [{ text: s }];
    const text = {
      left: line1('\ue001'), right: line1('\ue002'), beam: line1(beam ? (beam === 2 ? '\ue004' : '\ue003') : ''),
      mode: line1(words(car.demo ? 'DEMO' : mode)),
      limit: line1(limit ? narrow(limit) : ''),
      limitWord: line1(limit && !km ? 'LIMIT' : ''),
      speed: line1(num(car.speed)),
      unit: line1(km ? 'km/h' : 'mph'),
      gear: line1(wide((/^\d+$/.test(gear) && car.prog ? car.prog + '\u2009' : '') + gear)),
      page: view.page === 'm0' ? [{ text: words(tires ? 'Tires (' + (km ? 'bar)' : 'psi)') : 'Tires: no reading') }] : line1(title),
      peak: view.page === 'n3' ? [{ text: words('Peak '), secondary: true }, { text: num(car.peakG, 2) }, { text: 'g', secondary: true }] : line1(''),
      turn: line1(next.dist || next.name ? TURNS[next.turn] || TURNS.straight : ''),
      turnDist: pair(String(away[0] || '').replace(/[^0-9.,]/g, '').slice(0, 6), plain(fm, away.slice(1).join(' '), 6)),
      turnRoad: line1(plain(fm, next.name, 20)),
      street: line1(plain(fm, nav.street, 28)),
      credit: line1(nav.credit ? words('(c) OpenStreetMap') : ''),
      cruise: line1(cruise ? '\ue00a' : ''),
      cruiseSet: cruise ? pair(num(cruise.speed), km ? 'km/h' : 'mph') : line1(''),
      note: line1(words(sentence(notes.note))), hint: line1(words(notes.hint || '')),
      clock: pair(parts[0], parts[1]),
      range: [{ text: '\ue005' }].concat(pair(num(distance(car.rangeKm, km)), dist)),
      odo: pair(num(distance(car.odoKm, km)), dist),
      outside: pair(num(temp(car.extC, km)), deg),
    };
    const tones = CORNERS.map((c) => (tires && tires.p[c] != null && tires.target[c] ? (tires.p[c] / tires.target[c] < 0.85 ? 2 : tires.p[c] / tires.target[c] < 0.93 || tires.p[c] / tires.target[c] > 1.15 ? 1 : 0) : 0));
    list.forEach((r, i) => {
      text['label' + i] = line1(words(r[0]));
      text['value' + i] = pair(r[1], words(r[2]));
    });
    const inks = {
      hi: p.textHi, sub: p.textSub, faint: [0.42, 0.48, 0.55, 1], plate: [0.03, 0.035, 0.04, 1],
      mode: car.demo ? AMBER : sport ? [1, 0.20, 0.20, 1] : eco ? [0.30, 0.72, 1, 1] : p.textHi,
      left: fx.left ? GREEN : UNLIT, right: fx.right ? GREEN : UNLIT, beam: beam === 2 ? BLUE : GREEN,
      cruise: cruise && cruise.active ? GREEN : p.textSub,
    };
    const scale = km ? 'kmh' : 'mph', off = 9999;
    const level = [car.speed == null ? off : heightOf(scale, car.speed), car.rpm == null ? off : heightOf('rpm', car.rpm / 1000)];
    // Not u_m: the renderer keeps that name for its model matrix.
    const at = { morph: [view.m], show: view.show };
    const gforce = car.gx == null || car.gy == null ? 0 : 1, g = [clamp(car.gx || 0, -1.2, 1.2), clamp(car.gy || 0, -1.2, 1.2)];
    const where = {};
    return {
      text: text,
      place: (key) => where[key] || (where[key] = placeOf(key, view)),
      // The color of a line, faded with its page.
      ink: (key, secondary) => {
        const l = layout[key], n = /^value(\d)$/.exec(key);
        let c = inks[l[secondary ? 'ink2' : 'ink']];
        if (n && view.page === 'm0' && tones[n[1]]) c = tones[n[1]] === 2 ? [1, 0.2, 0.16, 1] : AMBER;
        return [c[0], c[1], c[2], c[3] * (where[key] || (where[key] = placeOf(key, view))).alpha];
      },
      plate: at,
      ribbons: Object.assign({
        level: level, warn: warning(m, car.oil), pulse: [flash],
        blue_lo: p.arcLo, blue_hi: p.arcHi, red_lo: p.accent2, red_hi: p.arcRed,
      }, at),
      figures: Object.assign({ level: level, alert: [low ? 1 : 0, hot ? 1 : 0] }, at),
      gauges: Object.assign({
        level: [settled.fuel == null ? off : gaugeHeight(ratio(settled.fuel, 0, 100)), settled.oil == null ? off : gaugeHeight(ratio(settled.oil, 48.9, 148.9))],
        alert: [low ? 1 : 0, hot ? 1 : 0],
      }, at),
      lamps: Object.assign({ count: [lit, over ? flash : 1, over ? 1 : 0, sport && f.shiftBar ? smooth(0.2, 0.9, view.m) : 0] }, at),
      screen: {
        bars: list.map((r) => r[3]), state: [view.page[0] === 'n' ? index : 0, gforce, table && view.page[0] === 'n' ? view.fade * view.normal : 0],
        g: g, accent2: p.accent2, slide: [view.slide],
      },
      widget: {
        bars: list.map((r) => r[3]), state: [view.page[0] === 'm' ? index : 0, gforce, view.fade * view.only * (view.page[0] === 'm' ? 1 : 0)],
        g: g, tone: tones.map((v, i) => (tires && tires.p[CORNERS[i]] != null ? v : -1)), accent2: p.accent2, slide: [view.slide],
      },
      sign: { kind: [limit ? (km ? 2 : 1) : 0, limitAt(view)[1]] },
      signAt: signAt(view),
      stage: { look: [view.map * view.normal * (nav.note ? 0.45 : 1), view.drive * view.normal] },
    };
  }

  // Half the plate behind a line laid out by layoutLine, or none.
  function plateHalf(lay, slot) {
    const seen = Array.from(lay.centres).filter((v, i) => lay.codes[i] >= 0);
    return seen.length ? Math.min(168, ((seen[seen.length - 1] - seen[0]) * slot.h) / 2 + 26) : 0;
  }
  const DEMO_TIRES = { p: { FL: 2.45, FR: 2.46, RL: 2.72, RR: 2.70 }, t: { FL: 37, FR: 36, RL: 34, RR: 34 }, target: { FL: 2.4, FR: 2.4, RL: 2.7, RR: 2.7 } };

  return {
    plateHalf: plateHalf, DEMO_TIRES: DEMO_TIRES,
    camera: camera, pose: pose, layout: layout, shows: shows, placeOf: placeOf, screen: screen, bars: bars, reticle: reticle, sign: sign, stage: stage, widget: WIDGET,
    column: column, wheels: wheels, columnX: [M_LEFT, M_RIGHT], partKeys: partKeys, Views: Views, pagesOf: pagesOf, NORMAL_PAGES: NORMAL_PAGES, M_PAGES: M_PAGES,
    buildMesh: buildMesh, frame: frame, settle: settle, heightOf: heightOf, scales: scales, warning: warning, isSport: isSport, wide: wide, narrow: narrow,
    MORPH_MS: MORPH_MS, LAMPS: LAMPS, FLASH_MS: FLASH_MS, GROUP: GROUP, UNIT: UNIT, smooth: smooth, count: count,
  };
})();
if (typeof module !== 'undefined') module.exports = Bracket;
