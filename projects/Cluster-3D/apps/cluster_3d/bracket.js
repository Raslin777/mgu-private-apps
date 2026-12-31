'use strict';

// Chicane Pro: two open hexagons, blue for the speed and red for the revs.
// Shared by the native renderer and the PC tester. Everything is drawn as
// geometry in panel pixels, with edges that fade over one pixel. No picture
// is scaled or compressed, so every line is as sharp as the panel.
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
    // tag: side (0 speed, 1 revs), kind, value. uv defaults to panel pixels.
    point(x, y, color, alpha, tag, uv) {
      const g = tag || [0, 0, 0], k = uv || [x, y];
      this.v.push((x - 960) / UNIT, (323 - y) / UNIT, 0);
      this.n.push(g[0], g[1], g[2]);
      this.t.push(k[0], k[1]);
      this.c.push(color[0], color[1], color[2], (color[3] == null ? 1 : color[3]) * alpha);
      return this.v.length / 3 - 1;
    }
    quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
    // A filled convex outline. color: a color, or a function of the point.
    fill(p, color, tag) {
      const at = typeof color === 'function' ? color : () => color;
      const n = normals(p, true);
      let area = 0;
      p.forEach((a, i) => { const b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1]; });
      const out = area > 0 ? -0.5 : 0.5; // half a pixel to each side of the edge
      const mid = [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
      const hub = this.point(mid[0], mid[1], at(mid), 1, tag);
      const rim = p.map((q, i) => {
        const inner = [q[0] - n[i][0] * out, q[1] - n[i][1] * out], outer = [q[0] + n[i][0] * out, q[1] + n[i][1] * out];
        return [this.point(inner[0], inner[1], at(q), 1, tag), this.point(outer[0], outer[1], at(q), 0, tag)];
      });
      rim.forEach((a, i) => {
        const b = rim[(i + 1) % rim.length];
        this.i.push(hub, a[0], b[0]);
        this.quad(a[0], a[1], b[1], b[0]);
      });
    }
    // A line of the given width, closed if asked. fade(i) scales the color along it.
    line(p, width, color, tag, fade, closed) {
      const n = normals(p, closed), at = typeof color === 'function' ? color : () => color;
      const core = Math.max(0, width / 2 - 0.5), edge = width / 2 + 0.5, solid = Math.min(1, width);
      const rows = p.map((q, i) => {
        const f = fade ? fade(i) : 1;
        return [[-edge, 0], [-core, solid], [core, solid], [edge, 0]].map(([d, a]) =>
          this.point(q[0] + n[i][0] * d, q[1] + n[i][1] * d, at(q), a * f, tag));
      });
      if (closed) rows.push(rows[0]);
      for (let i = 1; i < rows.length; i++) for (let k = 0; k < 3; k++) this.quad(rows[i - 1][k], rows[i][k], rows[i][k + 1], rows[i - 1][k + 1]);
    }
    // The space between two outlines, cut into level rows.
    between(left, right, ys, color, tag) {
      const cross = 0.5 / Math.cos(Math.PI / 6);
      const rows = ys.map((y, i) => {
        const a = left(y), b = right(y), end = i === 0 || i === ys.length - 1 ? 0 : 1;
        return [[a - cross, 0], [a + cross, 1], [b - cross, 1], [b + cross, 0]].map(([x, e]) => this.point(x, y, color, e * end, tag));
      });
      for (let i = 1; i < rows.length; i++) for (let k = 0; k < 3; k++) this.quad(rows[i - 1][k], rows[i][k], rows[i][k + 1], rows[i - 1][k + 1]);
    }
    // One line of lettering. x is the left, middle or right (align 0, .5, 1),
    // y the middle of the capitals, cap their height.
    text(fm, string, x, y, cap, align, color, tag) {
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
            this.point(x0 + i * w, top + j * h, color, 1, tag, [(col + i) / fm.cols, (row + j) / fm.rows]));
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

  function plate(theme, km, fm) {
    const s = new Shape(), pal = theme.palette;
    const sides = [{ m: (x) => x, tint: pal.accent }, { m: mirror, tint: pal.accent2 }];

    // Fine lines of the background, then the panels over them.
    const web = (list) => list.forEach((l) => s.line(l, 1.5, LATTICE));
    const wing = [[[640, 105], [330, 642]], [[385, 548.5], [438, 642]]];
    web(wing);
    web(wing.map((l) => l.map((p) => [mirror(p[0]), p[1]])));
    web([[[530, 297], [675, 548.5]], [[820, 297], [620.5, 642]], [[530, 297], [820, 297]], [[967, 549], [913, 642]],
      [[1026.5, 151], [1310, 642]], [[1112, 297], [1652, 297]], [[967, 549], [1257, 549]]]);
    const shade = (d) => (q) => mix(d.up ? PANEL_LO : PANEL_HI, d.up ? PANEL_HI : PANEL_LO, clamp((q[1] - d.from) / (d.to - d.from), 0, 1));
    panels.forEach((d, i) => {
      s.fill(rounded(d.p, true), shade(d));
      if (i !== 2) s.fill(rounded(d.p.map((q) => [mirror(q[0]), q[1], q[2]]), true), shade(d));
    });
    s.fill(rounded(cutPanel, true), shade(panels[2]));

    sides.forEach(({ m, tint }, side) => {
      const at = (list) => list.map((p) => [m(p[0]), p[1]]);
      const soft = mix(tint.slice(0, 3), [0, 0, 0], 0.62);
      // Hairlines that run out into the dark, and the reflection below.
      s.line(at([[214, 120], [281, 120]]), 1.5, tint.slice(0, 3), null, (i) => i * 0.8);
      s.line(at([[284, 632], [352, 632]]), 1.5, tint.slice(0, 3), null, (i) => i * 0.8);
      s.line(at([[347, 633], [353, 642.8], [600, 642.8], [900, 642.8]]), 1.4, soft, null, (i) => [0.9, 0.9, 0.6, 0][i]);
      // A glow under the base line.
      s.fill(at([[349, 634.4], [600, 634.4], [600, 642.4], [353.6, 642.4]]), (q) => {
        const x = side ? mirror(q[0]) : q[0];
        return mix(tint.slice(0, 3), [0, 0, 0], 0.25).concat(0.8 * clamp((600 - x) / 250, 0, 1));
      });
      // Inner outline, its ends running into the lines above and below.
      const inner = rounded(INNER);
      s.line(at(inner), 2.6, tint, null, (i) => (i === 0 || i === inner.length - 1 ? 0 : 1));
      s.line(at([[279.5, 120], [657, 120]]), 3, tint);
      // The bold stroke tapers into the base line.
      s.line(at(rounded(OUTER.slice(0, 3).concat([[402, 630]]))), STROKE, tint);
      s.fill(at([[400, 626], [462, 628], [462, 634], [400, 634]]), tint);
    });
    // Base lines and the far sides of the two hexagons.
    s.line([[460, 631], [961, 631]], 6, pal.accent);
    s.line([[959.6, 633.4], [987.5, 584.5], [770, 208]], 3, pal.accent, null, (i) => (i === 2 ? 0.55 : 1));
    s.line([[1460, 631], [1067, 631]], 6, pal.accent2);
    s.line([[1068.6, 633.4], [922.5, 380]], 3, pal.accent2);

    if (theme.features.mEmblem) EMBLEM.shapes.forEach((shape) => {
      const p = shape.map((q) => [EMBLEM.x + q[0] * EMBLEM.h, EMBLEM.y + q[1] * EMBLEM.h]);
      s.line(p, 1.25, [0.80, 0.84, 0.88], null, null, true);
    });

    // Tracks of the two small gauges: slanted blocks and a thin guide.
    const track = (m) => {
      const x = (y) => 341.5 + (y - GAUGE.top) * SLOPE;
      [[427, 467.6], [470.4, 515.1], [517.9, 562.1], [564.9, 606.5]].forEach(([a, b]) =>
        s.fill([[x(a), a], [x(a) + 14, a], [x(b) + 14, b], [x(b), b]].map((p) => [m(p[0]), p[1]]), [0.175, 0.19, 0.205]));
      return (a, b, color) => s.line([[m(x(a) - 5.2), a], [m(x(b) - 5.2), b]], 2.4, color);
    };
    const fuel = track((x) => x), oil = track(mirror);
    fuel(427, 581, [0.52, 0.55, 0.58]);
    fuel(585, 606.5, [0.86, 0.09, 0.11]);
    oil(451, 581, [0.52, 0.55, 0.58]);
    oil(585, 606.5, pal.accent);
    oil(427, 447, [0.86, 0.09, 0.11]);
    return s.geometry();
  }

  // Ribbons. kind 0: the ribbon, 1: the bright edge that follows the value,
  // 2: ticks, 3: the warning band along the revs.
  function ribbons(theme) {
    const s = new Shape(), pal = theme.palette;
    const outer = edge(OUTER, -STROKE / 2 - 1.2), inner = edge(INNER, 2.2);
    const ys = [123.4, 124.6];
    for (let y = 130; y < 300; y += 10) ys.push(y);
    for (let y = 300; y < 356; y += 2) ys.push(y);
    for (let y = 356; y < 584; y += 12) ys.push(y);
    for (let y = 584; y < 624; y += 2) ys.push(y);
    ys.push(624.4, 625.6);
    [(x) => x, mirror].forEach((m, side) => {
      const a = (y) => outer(y), b = (y) => inner(y), tint = side ? pal.accent2 : pal.accent;
      const span = (l, r) => (side ? [(y) => m(r(y)), (y) => m(l(y))] : [l, r]);
      const base = mix(tint.slice(0, 3), [0.01, 0.02, 0.03], 0.86);
      s.between(...span(a, b), ys, base, [side, 0, 0]);
      const rim = rounded(OUTER.slice(0, 3).concat([[430, 630]])), n = normals(rim);
      s.line(rim.map((p, i) => [m(p[0] + n[i][0] * 4.2), p[1] + n[i][1] * 4.2]), 1.8, [1, 1, 1], [side, 1, 0],
        (i) => (i === rim.length - 1 ? 0 : 1));
      scales[side ? 'rpm' : 'mph'].forEach(([, y]) => {
        const x = outer(y);
        s.fill([[x + 0.5, y - 1.3], [x + 12, y - 1.3], [x + 12, y + 1.3], [x + 0.5, y + 1.3]].map((p) => [m(p[0]), p[1]]), tint.slice(0, 3), [side, 2, 0]);
      });
      if (side) {
        const band = (y) => outer(y) + 5;
        s.between((y) => m(band(y) + 5), (y) => m(band(y)), ys.filter((y) => y < 612), [1, 1, 1], [1, 3, 0]);
      }
    });
    return s.geometry();
  }

  // Scale figures brighten near the pointer. tag: side, 1 if it does, its height.
  function figures(theme, km, fm) {
    const s = new Shape();
    scales[km ? 'kmh' : 'mph'].forEach(([v, y]) => {
      const x = y > 317 ? 150 + (y - 316.5) * SLOPE - 3 : lean(152, 316.5, y) - 2;
      s.text(fm, String(v), x, y, 20, 1, DIM.speed, [0, 1, y]);
    });
    scales.rpm.forEach(([v, y]) => {
      const x = y > 317 ? 150 + (y - 316.5) * SLOPE - 3 : lean(152, 316.5, y) - 2;
      s.text(fm, String(v), mirror(x), y, 20, 0, DIM.revs, [1, 1, y]);
    });
    s.text(fm, km ? 'km/h' : 'mph', 331, 100, 18, 0.5, DIM.speed, [0, 0, 0]);
    s.text(fm, narrow('1/') + 'min x ' + narrow('1000'), mirror(350), 100, 18, 0.5, DIM.revs, [1, 0, 0]);
    s.text(fm, '1', 370, 437, 18, 0, DIM.gauge);
    s.text(fm, '1/2', 416, 517, 18, 0, DIM.gauge);
    s.text(fm, '0', 467, 597, 18, 0, DIM.gauge);
    s.text(fm, '\ue005', 462, 557, 18.5, 0.5, DIM.gauge, [2, 2, 0]);
    s.text(fm, km ? '150' : '300', mirror(376), 437, 18, 1, DIM.gauge);
    s.text(fm, km ? '100' : '210', mirror(423), 517, 18, 1, DIM.gauge);
    s.text(fm, km ? '50' : '120', mirror(467), 597, 18, 1, DIM.gauge);
    s.text(fm, km ? '\u00b0C' : '\u00b0F', mirror(400), 477, 18, 1, DIM.gauge);
    s.text(fm, '\ue006', mirror(465), 557, 19.5, 0.5, DIM.gauge, [3, 2, 0]);
    return s.geometry();
  }

  // Light in the two small gauges. The blocks sit exactly over their tracks.
  function gauges() {
    const s = new Shape(), x = (y) => 341.5 + (y - GAUGE.top) * SLOPE;
    [(v) => v, mirror].forEach((m, side) => {
      [[427, 467.6], [470.4, 515.1], [517.9, 562.1], [564.9, 606.5]].forEach(([a, b]) =>
        s.fill([[x(a), a], [x(a) + 14, a], [x(b) + 14, b], [x(b), b]].map((p) => [m(p[0]), p[1]]), [1, 1, 1], [side, 0, 0]));
    });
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
  function buildMesh(theme, km, fm) {
    const parts = { plate: plate(theme, km, fm), ribbons: ribbons(theme), figures: figures(theme, km, fm), gauges: gauges(), lamps: lamps() };
    const stats = { partCount: 0, totalVertices: 0, totalTriangles: 0, totalIndices: 0, totalBytes: 0 };
    partKeys.forEach((k) => {
      const g = parts[k];
      stats.partCount++;
      stats.totalVertices += g.positions.length / 3;
      stats.totalIndices += g.indices.length;
      stats.totalTriangles += g.indices.length / 3;
      stats.totalBytes += g.positions.byteLength + g.normals.byteLength + g.texcoords.byteLength + g.colors.byteLength + g.indices.byteLength;
    });
    return { parts: parts, stats: stats };
  }

  /* ---------- live lettering ---------- */
  // key: edge or middle x, middle of the capitals y, their height, width,
  // alignment, tracking, scale of the second part, inks.
  const CELL = 96 / 57, MIDDLE = (77 - 28.5) / 96;
  const layout = {};
  function line(key, x, y, cap, w, align, opts) {
    const o = opts || {}, h = Math.round(cap * CELL);
    layout[key] = { box: [Math.round(x - w * align), Math.round(y - MIDDLE * h), w, h], align: align, tracking: o.tracking || 0,
      scale: o.scale || 1, ink: o.ink || 'hi', ink2: o.ink2 || 'sub', strip: !!o.strip };
  }
  line('left', 842, 211, 22, 48, 0.5, { ink: 'left' });
  line('beam', 960, 211, 20, 48, 0.5, { ink: 'beam' });
  line('right', 1078, 211, 22, 48, 0.5, { ink: 'right' });
  line('mode', 960, 246, 15, 200, 0.5, { ink: 'mode', tracking: 0.07 });
  line('limit', 960, 311, 21, 72, 0.5, { ink: 'plate' });
  line('limitWord', 960, 285, 9, 60, 0.5, { ink: 'plate', tracking: 0.03 });
  line('speed', 631, 344, 57, 270, 1);
  line('unit', 626, 392, 19, 90, 1, { ink: 'sub' });
  line('gear', 1419, 344, 57, 230, 0.5, { ink2: 'hi' });
  line('page', 474, 424, 13, 130, 0, { ink: 'sub', tracking: 0.02 });
  // Rows of the board computer lean with the panels they stand in.
  const rows = [[498, 716, 459], [532, 750, 519], [mirror(716), mirror(498), 459], [mirror(750), mirror(532), 519]];
  rows.forEach(([x0, x1, y], i) => {
    line('label' + i, x0, y, 14.5, 112, 0, { ink: 'sub' });
    line('value' + i, x1 + 3, y, 19, 150, 1, { scale: 0.72 });
  });
  line('peak', 668, 562, 14.5, 200, 0.5, { scale: 0.8 });
  // The bottom row, only without the car's own strip.
  line('clock', 176, 686, 19, 170, 0, { scale: 0.72, strip: true });
  line('range', 372, 686, 19, 190, 0, { scale: 0.72, strip: true });
  line('odo', 960, 686, 19, 260, 0.5, { scale: 0.72, strip: true });
  line('outside', 1744, 686, 19, 150, 1, { scale: 0.72, strip: true });

  // Bars, page dots and the G-force circle share one layer.
  const screen = [470, 404, 980, 184];
  const bars = rows.map(([x0, x1, y]) => [x0, x1, y + 24]);
  const reticle = [1296, 503, 70];
  const sign = [926, 264, 68, 84];
  const shows = (key, height) => !layout[key].strip || height > 700;

  const LOW = 15; // percent of fuel, when the car reports no reserve
  const pair = (value, unit) => [{ text: String(value) }, { text: unit || '', secondary: true }];
  const GEARS = 'PRNDSM';
  const wide = (gear) => String(gear).split('').map((ch) => (GEARS.indexOf(ch) < 0 ? ch : String.fromCharCode(0xe010 + GEARS.indexOf(ch)))).join('');
  const isSport = (mode) => /SPORT|TRACK/.test(String(mode || ''));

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

  function frame(theme, car, km, page, clock, t) {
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
    const oil = ['Oil temp', num(temp(car.oil, km)), deg, ratio(car.oil, 50, 150)];
    const coolant = ['Coolant', num(temp(car.coolant, km)), deg, ratio(car.coolant, 40, 130)];
    const table = [
      [['Boost', boost[0].replace('+', ''), boost[1], ratio(car.boost, -0.5, 2)],
        ['Torque', num(car.torque == null || km ? car.torque : car.torque * 0.737562), km ? 'Nm' : 'lb-ft', ratio(car.torque, 0, 800)], oil, coolant],
      [oil, coolant, ['Engine', num(car.rpm), 'rpm', ratio(car.rpm, 0, 8000)], ['Stability', car.dsc || '--', '', -1]],
      [
        ['Session', num(distance(car.tripKm, km), 1), dist, -1],
        ['Average', Common.averageReading(car.avgL, km), km ? 'l/100' : 'mpg', -1],
        ['Fuel left', num(car.litres == null ? null : car.litres / (km ? 1 : 3.78541), 1), km ? 'l' : 'gal', -1],
        ['Fuel level', num(car.fuel), '%', ratio(car.fuel, 0, 100)],
      ],
      [['Lateral', signed(car.gx, 2), 'g', -1], ['Accel', signed(car.gy, 2), 'g', -1], ['', '', '', -1], ['', '', '', -1]],
    ][page];
    const fx = car.effects || { left: 0, right: 0 };
    const beam = car.highBeam ? 2 : car.lowLeft || car.lowRight ? 1 : 0;
    const gear = String(car.gear || '--');
    const limit = car.limit > 0 ? Math.round(car.limit) : 0;
    const parts = String(car.clockLabel || clock).split(' ');
    const text = {
      left: [{ text: '\ue001' }], right: [{ text: '\ue002' }], beam: [{ text: beam ? (beam === 2 ? '\ue004' : '\ue003') : '' }],
      mode: [{ text: words(car.demo ? 'DEMO' : mode) }],
      limit: [{ text: limit ? narrow(limit) : '' }],
      limitWord: [{ text: limit && !km ? 'LIMIT' : '' }],
      speed: [{ text: num(car.speed) }],
      unit: [{ text: km ? 'km/h' : 'mph' }],
      gear: [{ text: wide((/^\d+$/.test(gear) && car.prog ? car.prog + '\u2009' : '') + gear) }],
      page: [{ text: ['Performance', 'Vitals', 'Trip', 'G-Force'][page] }],
      peak: page === 3 ? [{ text: words('Peak '), secondary: true }, { text: num(car.peakG, 2) }, { text: 'g', secondary: true }] : [{ text: '' }],
      clock: pair(parts[0], parts[1]),
      range: [{ text: '\ue005' }].concat(pair(num(distance(car.rangeKm, km)), dist)),
      odo: pair(num(distance(car.odoKm, km)), dist),
      outside: pair(num(temp(car.extC, km)), deg),
    };
    table.forEach((r, i) => {
      text['label' + i] = [{ text: words(r[0]) }];
      text['value' + i] = pair(r[1], words(r[2]));
    });
    const inks = {
      hi: p.textHi, sub: p.textSub, plate: [0.03, 0.035, 0.04, 1],
      mode: car.demo ? AMBER : sport ? [1, 0.20, 0.20, 1] : eco ? [0.30, 0.72, 1, 1] : p.textHi,
      left: fx.left ? GREEN : UNLIT, right: fx.right ? GREEN : UNLIT, beam: beam === 2 ? BLUE : GREEN,
    };
    const scale = km ? 'kmh' : 'mph', away = 9999;
    return {
      text: text,
      ink: (key, secondary) => inks[layout[key][secondary ? 'ink2' : 'ink']],
      ribbons: {
        level: [car.speed == null ? away : heightOf(scale, car.speed), car.rpm == null ? away : heightOf('rpm', car.rpm / 1000)],
        warn: warning(m, car.oil),
        pulse: [flash],
        blue_lo: p.arcLo, blue_hi: p.arcHi, red_lo: p.accent2, red_hi: p.arcRed,
      },
      figures: {
        level: [car.speed == null ? away : heightOf(scale, car.speed), car.rpm == null ? away : heightOf('rpm', car.rpm / 1000)],
        alert: [low ? 1 : 0, hot ? 1 : 0],
      },
      gauges: {
        level: [settled.fuel == null ? away : gaugeHeight(ratio(settled.fuel, 0, 100)), settled.oil == null ? away : gaugeHeight(ratio(settled.oil, 48.9, 148.9))],
        alert: [low ? 1 : 0, hot ? 1 : 0],
      },
      lamps: { count: [lit, over ? flash : 1, over ? 1 : 0, sport && f.shiftBar ? 1 : 0] },
      screen: {
        bars: table.map((r) => r[3]),
        state: [page, car.gx == null || car.gy == null ? 0 : 1],
        g: [clamp(car.gx || 0, -1.2, 1.2), clamp(car.gy || 0, -1.2, 1.2)],
        accent: p.accent, accent2: p.accent2,
      },
      sign: { kind: [limit ? (km ? 2 : 1) : 0] },
    };
  }

  return {
    camera: camera, pose: pose, layout: layout, shows: shows, screen: screen, bars: bars, reticle: reticle, sign: sign, partKeys: partKeys,
    buildMesh: buildMesh, frame: frame, settle: settle, heightOf: heightOf, scales: scales, warning: warning, isSport: isSport, wide: wide,
    headings: Common.headings, LAMPS: LAMPS, FLASH_MS: FLASH_MS,
  };
})();
if (typeof module !== 'undefined') module.exports = Bracket;
