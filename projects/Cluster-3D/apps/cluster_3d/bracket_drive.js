'use strict';

// Chicane Pro's driving view: the lanes and road users the car reports, seen
// from behind and above. Takes what drive_feed.js has decoded, evens it out
// between two messages and gives the renderer plain numbers. Shared by the
// native renderer and the PC tester.
//
// Metres: x to the right, s ahead of the car. The car's reports count y to the
// left, so they change sides here and nowhere else.
const BracketDrive = (function () {
  const FOCAL = 640; // px
  const HEIGHT = 7.4, PITCH = 19, BEHIND = 15.5;
  const LOWER = 42; // px the picture sits below its middle, clear of the lamps above
  const REACH = 100; // metres of road drawn ahead
  const RATE = 12; // metres from dash to dash
  const LANE = 3.5; // width taken until the car says otherwise
  const NOSE = 0.6; // the reports count from here behind the car's nose
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const isNum = (v) => typeof v === 'number' && isFinite(v);

  // Each slot is one part of the mesh. A road user keeps its slot while it is seen.
  const SLOTS = [
    ['ego', 'ego'], ['car0', 'near'], ['car1', 'near'], ['car2', 'near'], ['car3', 'near'], ['car4', 'near'], ['van0', 'van'],
    ['truck0', 'truck'], ['truck1', 'truck'], ['bike0', 'bike'], ['bike1', 'bike'], ['person0', 'person'], ['person1', 'person'],
  ];
  const FITS = { car: 'car', other: 'car', van: 'van', truck: 'truck', bus: 'truck', bike: 'bike', cyclist: 'bike', pedestrian: 'person' };
  const EGO = { len: 5.1, wid: 1.9, hgt: 1.48 };

  // Far distances are drawn shorter, as BMW's own view does, so that the car
  // ahead stays large enough to see. Lanes and road users share one rule.
  const NEAR = 8, SHORT = 0.52;
  const squeeze = (s) => (s < NEAR ? s : NEAR + (s - NEAR) * SHORT);

  /* ---------- camera ---------- */
  // way 0 to 1: the camera comes down behind the car as the view opens.
  function eye(way) {
    const w = way === undefined ? 1 : way, p = ((PITCH + 5 * (1 - w)) * Math.PI) / 180;
    return [HEIGHT + 2.6 * (1 - w), Math.cos(p), Math.sin(p), BEHIND + 5 * (1 - w)];
  }
  // The mesh layer fills the stage, its middle is the picture's.
  const fov = (h) => (2 * Math.atan(h / 2 / FOCAL) * 180) / Math.PI;
  // A place on the road in pixels from the picture's middle, for the tests.
  function project(x, y, s, e) {
    const a = s + e[3], b = y - e[0], depth = a * e[1] - b * e[2];
    return [(FOCAL * x) / depth, (-FOCAL * (b * e[1] + a * e[2])) / depth + LOWER, depth];
  }

  /* ---------- geometry ---------- */
  function road() {
    const p = [], n = [], t = [], c = [], idx = [], steps = [];
    for (let s = -10; s < 30; s += 2) steps.push(s);
    for (let s = 30; s <= REACH; s += 5) steps.push(s);
    const strip = (line, kind) => {
      const first = p.length / 3;
      steps.forEach((s, k) => {
        [0, 1].forEach((side) => { p.push(0, 0, s); n.push(line, kind, side); t.push(side * 2 - 1, 0); c.push(1, 1, 1, 1); });
        if (k) { const v = first + k * 2; idx.push(v - 2, v, v - 1, v - 1, v, v + 1); }
      });
    };
    [0, 1, 2].forEach((lane) => strip(lane, 1));
    [0, 1, 2, 3].forEach((line) => strip(line, 0));
    return { positions: new Float32Array(p), normals: new Float32Array(n), texcoords: new Float32Array(t), colors: new Float32Array(c), indices: new Uint16Array(idx) };
  }
  // drive_models.wad, unpacked: a table of contents and the arrays it names. Each
  // model gets a soft shadow under it, drawn first (material 0).
  function models(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), size = view.getUint32(0, true);
    let head = '';
    for (let i = 0; i < size; i++) head += String.fromCharCode(bytes[4 + i]);
    const list = JSON.parse(head), base = 4 + size, out = {};
    Object.keys(list).forEach((key) => {
      const m = list[key], RIM = 24, extra = RIM * 2 + 1, count = m.n + extra;
      const p = new Float32Array(count * 3), n = new Float32Array(count * 3), t = new Float32Array(count * 2), c = new Float32Array(count * 4), idx = new Uint16Array(m.i + RIM * 9);
      const ring = [[0, 1], [0.42, 1], [0.66, 0]];
      let v = 0, i = 0;
      ring.forEach(([r, a], k) => {
        for (let j = 0; j < (k ? RIM : 1); j++) {
          // A rounded box, not an ellipse: it follows the body.
          const w = (2 * Math.PI * j) / RIM, x = Math.cos(w), z = Math.sin(w), f = 1 / Math.pow(Math.pow(Math.abs(x), 4) + Math.pow(Math.abs(z), 4), 0.25);
          p.set([r * f * x, 0.004, r * f * z], v * 3); n.set([0, 1, 0], v * 3); t.set([a, 0], v * 2); v++;
        }
      });
      for (let j = 0; j < RIM; j++) {
        const a = 1 + j, b = 1 + ((j + 1) % RIM);
        [0, a, b, a, a + RIM, b, b, a + RIM, b + RIM].forEach((q) => { idx[i++] = q; });
      }
      for (let j = 0; j < m.n * 3; j++) {
        p[extra * 3 + j] = view.getInt16(base + m.p[0] + j * 2, true) / 1000;
        n[extra * 3 + j] = view.getInt8(base + m.nm[0] + j) / 127;
      }
      for (let j = 0; j < m.n * 4; j++) c[extra * 4 + j] = view.getUint8(base + m.c[0] + j) / 255;
      for (let j = 0; j < m.i; j++) idx[i++] = view.getUint16(base + m.idx[0] + j * 2, true) + extra;
      out[key] = { positions: p, normals: n, texcoords: t, colors: c, indices: idx };
    });
    return out;
  }

  /* ---------- from report to picture ---------- */
  const ease = (dt, tau) => 1 - Math.exp(-clamp(dt, 0, 250) / tau);
  function Road() {
    this.off = [-LANE * 1.5, -LANE / 2, LANE / 2, LANE * 1.5];
    this.bend = [0, 0, 0];
    this.line = [0, 0, 0, 0]; this.kind = [1, 2, 2, 1]; this.tone = [0, 0, 0, 0]; this.area = [0, 0, 0];
    this.run = 0; this.lead = [20, 0, 0]; this.users = {}; this.taken = {}; this.width = LANE; this.t = 0;
  }
  // seen: { lines: [{ slot, off, kind, tone, bend: [a, c, k] }], width, sides: [left, right],
  //         users: [{ id, kind, x, s, turn, len, wid, hgt, brake, flash, mark }], lead: { s, on, warn } },
  // or null without a report. x and off to the right, turn clockwise.
  Road.prototype.step = function (seen, dt, kmh) {
    const d = clamp(Number(dt) || 0, 0, 250), v = isNum(kmh) ? clamp(kmh, 0, 400) / 3.6 : 0, k = ease(d, 220), slow = ease(d, 300);
    this.t += d;
    this.run = (this.run + (v * d) / 1000) % RATE;
    const lines = (seen && seen.lines) || [], by = {};
    lines.forEach((l) => { by[l.slot] = l; });
    if (seen && isNum(seen.width)) this.width += (clamp(seen.width, 2.4, 5) - this.width) * slow;
    else if (by[1] && by[2]) this.width += (clamp(by[2].off - by[1].off, 2.4, 5) - this.width) * slow;
    // The own lane's lines carry the bend for all of them.
    const own = [by[1], by[2]].filter(Boolean), curve = own.length ? own : [by[0], by[3]].filter(Boolean);
    if (curve.length) this.bend = this.bend.map((b, i) => b + (curve.reduce((s, l) => s + l.bend[i], 0) / curve.length - b) * k);
    const want = [null, by[1] ? by[1].off : by[2] ? by[2].off - this.width : null, by[2] ? by[2].off : by[1] ? by[1].off + this.width : null, null];
    want[0] = by[0] ? by[0].off : want[1] === null ? null : want[1] - this.width;
    want[3] = by[3] ? by[3].off : want[2] === null ? null : want[2] + this.width;
    const sides = (seen && seen.sides) || [!!by[0], !!by[3]];
    want.forEach((w, i) => {
      // A line that appears starts where it is, not where the last one was.
      if (w !== null) this.off[i] += (w - this.off[i]) * (this.line[i] < 0.02 && this.area[Math.min(i, 2)] < 0.02 ? 1 : k);
      this.line[i] += ((by[i] ? 1 : 0) - this.line[i]) * slow;
      if (by[i]) { this.kind[i] = by[i].kind; this.tone[i] = by[i].tone || 0; }
    });
    const lanes = [sides[0] && want[0] !== null, want[1] !== null, sides[1] && want[3] !== null];
    lanes.forEach((on, i) => { this.area[i] += ((on ? 1 : 0) - this.area[i]) * slow; });

    const l = seen && seen.lead;
    if (l) this.lead[0] += (l.s - this.lead[0]) * (this.lead[1] < 0.02 ? 1 : k);
    this.lead[1] += ((l && l.on ? 1 : 0) - this.lead[1]) * slow;
    this.lead[2] += ((l && l.warn ? 1 : 0) - this.lead[2]) * k;

    // Road users: each glides to its latest report, fades in, and out again.
    const met = {};
    ((seen && seen.users) || []).forEach((u) => {
      met[u.id] = true;
      let q = this.users[u.id];
      if (!q) {
        const fit = FITS[u.kind] || 'car', slot = this._slot(fit, u);
        if (!slot) return;
        q = this.users[u.id] = { slot: slot, x: u.x, s: u.s, turn: u.turn || 0, show: 0, len: u.len, wid: u.wid, hgt: u.hgt };
        this.taken[slot] = u.id;
      }
      q.x += (u.x - q.x) * k; q.s += (u.s - q.s) * k;
      let by2 = (u.turn || 0) - q.turn;
      by2 -= Math.round(by2 / (2 * Math.PI)) * 2 * Math.PI;
      q.turn += by2 * k;
      ['len', 'wid', 'hgt'].forEach((n) => { q[n] += (u[n] - q[n]) * slow; });
      q.brake = u.brake || 0; q.flash = u.flash || ''; q.mark = u.mark || '';
    });
    Object.keys(this.users).forEach((id) => {
      const q = this.users[id];
      q.show += ((met[id] ? 1 : 0) - q.show) * ease(d, met[id] ? 200 : 260);
      if (!met[id] && q.show < 0.02) { delete this.taken[q.slot]; delete this.users[id]; }
    });
  };
  // A free slot of the kind that fits. A van may borrow a car's.
  Road.prototype._slot = function (fit, u) {
    const free = (name) => { for (const [key] of SLOTS) if (key !== 'ego' && key.replace(/\d$/, '') === name && !this.taken[key]) return key; return ''; };
    const slot = free(fit) || (fit === 'van' ? free('car') : '');
    if (slot) return slot;
    // All taken: one much further away gives its place up.
    let far = null;
    Object.keys(this.users).forEach((id) => { const q = this.users[id]; if (q.slot.replace(/\d$/, '') === fit && (!far || q.s > this.users[far].s)) far = id; });
    if (far === null || Math.abs(this.users[far].s) < Math.abs(u.s) + 10) return '';
    const key = this.users[far].slot;
    delete this.users[far];
    return key;
  };

  const GREY = [0.50, 0.54, 0.60], AHEAD = [0.80, 0.84, 0.89], OWN = [0.62, 0.68, 0.77];
  // Uniforms of the road and of every slot. show: how much of the view is there.
  Road.prototype.frame = function (show, own) {
    const e = eye(show), blink = Math.floor(this.t / 340) % 2 ? 0 : 1, slots = {};
    const none = { eye: e, at: [0, 0, 1, 0], size: [1, 1, 1], paint: [0, 0, 0, 0], lamps: [0, 0, 0, 0], glow: [0, 0, 0, 0] };
    SLOTS.forEach(([key]) => { slots[key] = none; });
    if (show > 0.003) {
      const me = own || {};
      const len = me.len || EGO.len, wid = me.wid || EGO.wid;
      slots.ego = { eye: e, at: [0, NOSE - len / 2, 1, 0], size: [wid, EGO.hgt, len], paint: OWN.concat(1),
        lamps: [me.brake ? 1 : 0, me.left ? 1 : 0, me.right ? 1 : 0, 1], glow: [0, 0, 0, 0] };
      Object.keys(this.users).forEach((id) => {
        const q = this.users[id], left = q.flash === 'left' || q.flash === 'both', right = q.flash === 'right' || q.flash === 'both';
        const warn = q.mark === 'warn', lead = q.mark === 'lead';
        slots[q.slot] = {
          eye: e, at: [q.x, squeeze(q.s), Math.cos(q.turn), Math.sin(q.turn)], size: [q.wid, q.hgt, q.len], paint: (warn ? [1, 0.30, 0.24] : lead ? AHEAD : GREY).concat(clamp(q.show, 0, 1)),
          lamps: [q.brake ? 1 : 0, left ? blink : 0, right ? blink : 0, 1], glow: warn ? [0.9, 0.08, 0.05, 1] : lead ? [0.06, 0.55, 0.30, 1] : [0, 0, 0, 0],
        };
      });
    }
    return {
      road: { eye: e, off: this.off.slice(), bend: this.bend.concat(0), kind: this.kind.slice(), line: this.line.slice(), tone: this.tone.slice(), area: this.area.concat(0), lead: this.lead.concat(0), run: [this.run] },
      slots: slots,
    };
  };

  /* ---------- a drive without a car ---------- */
  // A highway for the demo drive and the PC tester. t in milliseconds.
  function demo(t) {
    const w = t / 1000, wave = (period, shift) => Math.sin((2 * Math.PI * (w + (shift || 0))) / period);
    const bend = [0.012 * wave(17), 0.0011 * wave(23, 4), 0], mid = 0.22 * wave(9), at = (off, s) => off + bend[0] * s + bend[1] * s * s;
    const users = [], put = (id, kind, off, s, o) => {
      if (s < -9 || s > 95) return;
      const size = { car: [4.7, 1.86, 1.45], van: [5.6, 2, 2.4], truck: [11, 2.5, 3.6], bike: [2.1, 0.8, 1.5] }[kind];
      users.push(Object.assign({ id: id, kind: kind, x: at(off, s), s: s, turn: Math.atan(bend[0] + 2 * bend[1] * s), len: size[0], wid: size[1], hgt: size[2] }, o));
    };
    const gap = 27 + 6 * wave(21, 2), brake = wave(21, 2 + 21 / 4 + 1.6) < -0.72 ? 1 : 0;
    const pass = (period, from, speed, shift) => from + ((w + shift) % period) * speed;
    put('lead', 'car', mid, gap + 3, { mark: 'lead', brake: brake });
    put('a' + Math.floor((w + 3) / 14), 'car', mid - LANE, pass(14, -12, 8.5, 3), {});
    put('b' + Math.floor((w + 9) / 22), 'van', mid - LANE, pass(22, -14, 6.2, 9), {});
    put('c' + Math.floor((w + 15) / 30), 'truck', mid + LANE, pass(30, 92, -3.7, 15), {});
    put('d' + Math.floor((w + 1) / 26), 'car', mid + LANE, pass(26, 92, -4.4, 1), { flash: (w + 1) % 26 > 9 && (w + 1) % 26 < 14 ? 'left' : '' });
    put('e', 'car', mid, gap + 34 + 5 * wave(13), {});
    const line = (slot, off, kind, tone) => ({ slot: slot, off: off, kind: kind, tone: tone, bend: bend });
    return {
      lines: [line(0, mid - LANE * 1.5, 2, 0), line(1, mid - LANE / 2, 1, 3), line(2, mid + LANE / 2, 1, 3), line(3, mid + LANE * 1.5, 2, 0)],
      width: LANE, sides: [true, true], users: users, lead: { s: gap + 0.5, on: true, warn: false },
    };
  }

  return { FOCAL: FOCAL, LOWER: LOWER, NEAR: NEAR, SHORT: SHORT, squeeze: squeeze, SLOTS: SLOTS, REACH: REACH, LANE: LANE, NOSE: NOSE, EGO: EGO, eye: eye, fov: fov, project: project, road: road, models: models, Road: Road, demo: demo };
})();
if (typeof module !== 'undefined') module.exports = BracketDrive;
