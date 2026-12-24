'use strict';

// Crystal Deck Nav: the live map behind Crystal Deck's glass. Camera, roads as
// ribbons, the car's smoothed place and the words on the map. Plain numbers in,
// plain numbers out: shared by the native renderer and the PC tester.
//
// Places are metres east and north of one fixed point (nav_map.js). It does not
// move while driving, so new roads can replace old ones without a jump.
const CrystalNav = (function () {
  const FOCAL = 1400;        // px, as the traced scene
  const PITCH = 19;          // degrees the camera looks down
  const CAR_Y = 463;         // where the car stands on the scene
  const NEAR = 20;           // metres; everything visible starts hundreds of metres out
  const LONG = 120;          // longest piece of road in one ribbon step
  const MOST = 24000;        // vertices of all roads together
  const rad = Math.PI / 180, cosP = Math.cos(PITCH * rad), sinP = Math.sin(PITCH * rad);
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function ease(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  // The map's ground in display values, from the top of the scene down. NAV_BG
  // paints the same, and tools/crystal_deck_nav/make_glass.js splits the glass for it.
  const GROUND = { far: [52 / 255, 66 / 255, 78 / 255], near: [31 / 255, 39 / 255, 47.5 / 255], from: 280, to: 430 };
  function groundAt(y) {
    const t = ease(GROUND.from, GROUND.to, y);
    return GROUND.far.map((v, i) => v + (GROUND.near[i] - v) * t);
  }

  // Metres on the ground between the point below the camera and the car.
  const down = (CAR_Y - 323) / FOCAL;
  const BACK = (cosP - down * sinP) / (sinP + down * cosP);
  function view(height) { return [height, cosP, sinP, height * BACK]; }
  // Camera height for a speed: close in town, further ahead on the highway.
  function heightFor(kmh) { return clamp(235 + 3.1 * Math.max(0, Number(kmh) || 0), 235, 660); }
  // Everything the camera can see lies this near to the car.
  function reach(height) { return height * 3.05; }
  // A place on the scene, in pixels, or null behind the camera.
  function project(p, car, height) {
    const dx = p[0] - car[0], dy = p[1] - car[1];
    const right = dx * car[3] - dy * car[2], ahead = dx * car[2] + dy * car[3] + height * BACK;
    const depth = ahead * cosP + height * sinP;
    if (depth < NEAR) return null;
    return [960 + FOCAL * right / depth, 323 + FOCAL * (height * cosP - ahead * sinP) / depth];
  }

  // Kinds of road by their rank in nav_osm.js ROADS: half width in metres, least
  // half width in pixels, colour, how fast it fades with distance, drawing order.
  const c = (r, g, b) => [r / 255, g / 255, b / 255];
  const SMALL = { half: 2.6, px: 0.45, rgb: c(92, 116, 136), fade: 0.135, order: 0, minor: true };
  const MIDDLE = { half: 3.6, px: 0.62, rgb: c(122, 150, 172), fade: 0.095, order: 1 };
  const LINK = { half: 2.6, px: 0.5, rgb: c(122, 150, 172), fade: 0.095, order: 1 };
  const LARGE = { half: 5, px: 0.8, rgb: c(150, 178, 200), fade: 0.072, order: 2 };
  const KINDS = [
    { half: 7.4, px: 1, fade: 0.056, freeway: true, order: 4 }, Object.assign({}, LARGE, { half: 6, order: 3 }), LARGE, Object.assign({}, MIDDLE, { half: 4.2, order: 1.5 }),
    MIDDLE, SMALL, SMALL, SMALL,
    { half: 3.2, px: 0.6, fade: 0.062, freeway: true, order: 3.5 }, LINK, LINK, LINK, LINK,
  ];
  const EDGE = c(150, 182, 208), BED = c(38, 50, 61);

  function Ribbon() { this.p = []; this.n = []; this.t = []; this.c = []; this.i = []; }
  // One line as a strip two vertices wide. The vertex shader gives it its width:
  // position.z is half the road in metres, normal.z the least half width in pixels.
  Ribbon.prototype.add = function (pts, half, px, rgb, strength, extra) {
    const line = [pts[0]];
    for (let k = 1; k < pts.length; k++) {
      const a = line[line.length - 1], b = pts[k], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 0.3) continue;
      const steps = Math.ceil(d / LONG);
      for (let s = 1; s <= steps; s++) line.push([a[0] + (b[0] - a[0]) * s / steps, a[1] + (b[1] - a[1]) * s / steps]);
    }
    if (line.length < 2) return 0;
    const first = this.p.length / 3;
    let far = 0, before = null;
    line.forEach((q, k) => {
      const next = line[k + 1];
      let x = 0, y = 0;
      if (next) { const d = Math.hypot(next[0] - q[0], next[1] - q[1]); x = (next[0] - q[0]) / d; y = (next[1] - q[1]) / d; }
      const from = before || [x, y], to = next ? [x, y] : from;
      let mx = from[0] + to[0], my = from[1] + to[1];
      const m = Math.hypot(mx, my);
      if (m < 0.2) { mx = to[0]; my = to[1]; } else { mx /= m; my /= m; }
      // Keep the width through a bend, but let a hairpin stay blunt.
      const wide = Math.min(1.6, 1 / Math.max(0.3, mx * to[0] + my * to[1]));
      if (k) far += Math.hypot(q[0] - line[k - 1][0], q[1] - line[k - 1][1]);
      for (let side = -1; side <= 1; side += 2) {
        this.p.push(q[0], q[1], half);
        this.n.push(my * wide, -mx * wide, px);
        this.t.push(side, extra === undefined ? far : extra);
        this.c.push(rgb[0], rgb[1], rgb[2], strength);
      }
      if (k) { const v = first + k * 2; this.i.push(v - 2, v, v - 1, v - 1, v, v + 1); }
      before = to;
    });
    return line.length * 2;
  };
  Ribbon.prototype.done = function () {
    if (!this.i.length) return EMPTY;
    return { positions: new Float32Array(this.p), normals: new Float32Array(this.n), texcoords: new Float32Array(this.t), colors: new Float32Array(this.c), indices: new Uint16Array(this.i) };
  };
  // Stands in where there is nothing to draw: one triangle far behind the camera.
  const EMPTY = { positions: new Float32Array([0, -9e5, 0, 1, -9e5, 0, 0, -9.1e5, 0]), normals: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]), texcoords: new Float32Array(6), colors: new Float32Array(12), indices: new Uint16Array([0, 1, 2]) };

  function near(pts, at, within) {
    let best = Infinity;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], b = pts[k], x = b[0] - a[0], y = b[1] - a[1], d = x * x + y * y;
      const t = d ? clamp(((at[0] - a[0]) * x + (at[1] - a[1]) * y) / d, 0, 1) : 0;
      best = Math.min(best, Math.hypot(a[0] + x * t - at[0], a[1] + y * t - at[1]));
      if (best < 1) break;
    }
    return best <= within ? best : -1;
  }
  // The part of a line that comes within reach, with one point to spare each side.
  function cut(line, at, within) {
    const out = [], pts = [line[0]];
    let run = null;
    // A straight country road may be one piece of several kilometres.
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / LONG);
      for (let s = 1; s < n; s++) pts.push([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n]);
      pts.push(b);
    }
    for (let k = 1; k < pts.length; k++) {
      if (near([pts[k - 1], pts[k]], at, within) >= 0) {
        if (!run) { run = [pts[k - 1]]; out.push(run); }
        run.push(pts[k]);
      } else run = null;
    }
    return out;
  }
  // A freeway comes in many pieces. Their beds overlap a little, so no seam shows.
  function longer(pts, by) {
    const end = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [b[0] + (b[0] - a[0]) / d * by, b[1] + (b[1] - a[1]) / d * by]; };
    const n = pts.length;
    return [end(pts[1], pts[0])].concat(pts.slice(1, n - 1), [end(pts[n - 2], pts[n - 1])]);
  }
  // Turns roads into parts of one mesh, drawn in the order of PARTS.
  // ways: [{ rank, lanes, pts: [[east, north], ...] }]. Small streets furthest out
  // go first when it gets too much.
  //
  // A dense city takes the car's processor a while. step() works for some
  // milliseconds at a time, so that the gauges never wait for the map.
  const PARTS = ['small', 'streets', 'casing', 'bed'];
  function Job(ways, at, within) {
    this.ways = ways; this.at = at; this.within = within;
    this.phase = 0; this.i = 0; this.list = []; this.taken = []; this.count = 0; this.left = 0;
    this.ribbons = {}; this.parts = null; this.made = {};
    PARTS.forEach((k) => { this.ribbons[k] = new Ribbon(); });
  }
  Job.prototype.step = function (budget, clock) {
    const start = clock ? clock() : 0;
    let n = 0;
    while (!this.parts) {
      this._one();
      if (clock && (this.phase > 2 || ++n % 8 === 0) && clock() - start >= budget) break;
    }
    return !!this.parts;
  };
  Job.prototype._one = function () {
    const at = this.at, within = this.within;
    if (this.phase === 0) {
      const w = this.ways[this.i++];
      if (!w) {
        this.list.sort((a, b) => (a.kind.minor ? 1 : 0) - (b.kind.minor ? 1 : 0) || a.d - b.d);
        this.phase = 1; this.i = 0;
        return;
      }
      const kind = KINDS[w.rank];
      if (!kind || !w.pts || w.pts.length < 2) return;
      // From high up, small streets are faint and only drawn round the car.
      const range = kind.minor ? Math.min(within * 0.8, 1500) : within;
      if (!w.box) w.box = w.pts.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
      if (w.box[0] > at[0] + range || w.box[2] < at[0] - range || w.box[1] > at[1] + range || w.box[3] < at[1] - range) return;
      const d = near(w.pts, at, range);
      if (d >= 0) this.list.push({ w: w, kind: kind, d: d });
    } else if (this.phase === 1) {
      const o = this.list[this.i++];
      if (!o) {
        this.taken.sort((a, b) => a.kind.order - b.kind.order || b.d - a.d);
        this.phase = 2; this.i = 0;
        return;
      }
      const lines = cut(o.w.pts, at, within);
      let size = 0;
      lines.forEach((l) => { size += l.length * 2; });
      if (o.kind.freeway) size *= 2;
      if (this.count + size > MOST) { this.left++; return; }
      this.count += size;
      o.lines = lines;
      this.taken.push(o);
    } else if (this.phase === 2) {
      const o = this.taken[this.i++], r = this.ribbons;
      if (!o) { this.phase = 3; this.i = 0; return; }
      const k = o.kind;
      o.lines.forEach((line) => {
        if (!k.freeway) return (k.minor ? r.small : r.streets).add(line, k.half, k.px, k.rgb, k.minor ? 0.5 : 1, k.fade);
        const half = o.w.lanes ? Math.max(3, o.w.lanes * 1.85) : k.half;
        r.casing.add(line, half + 1.7, k.px + 0.9, EDGE, 1, k.fade);
        return r.bed.add(longer(line, 2.5), half, k.px * 0.4, BED, 1, k.fade);
      });
    } else {
      const key = PARTS[this.i++];
      if (key) { this.made[key] = this.ribbons[key].done(); return; }
      this.parts = Object.assign({ vertices: this.count, left: this.left }, this.made);
    }
  };
  // All at once, for the PC tester and the tests.
  function roads(ways, at, within) {
    const job = new Job(ways, at, within);
    job.step();
    return job.parts;
  }
  function route(pts) {
    const r = new Ribbon();
    // Corners are cut twice, but by no more than 14 metres: its light would pinch there.
    for (let turn = 0; pts && turn < 2 && pts.length > 2 && pts.length < 4000; turn++) {
      const out = [pts[0]];
      for (let k = 1; k < pts.length - 1; k++) {
        [pts[k - 1], pts[k + 1]].forEach((q) => {
          const d = Math.hypot(q[0] - pts[k][0], q[1] - pts[k][1]) || 1, f = Math.min(d * 0.25, turn ? 7 : 14) / d;
          out.push([pts[k][0] + (q[0] - pts[k][0]) * f, pts[k][1] + (q[1] - pts[k][1]) * f]);
        });
      }
      out.push(pts[pts.length - 1]);
      pts = out;
    }
    if (pts && pts.length > 1) r.add(pts, 6.5, 2.3, [1, 1, 1], 1);
    return r.done();
  }
  function bytes(g) { return g.positions.byteLength + g.normals.byteLength + g.texcoords.byteLength + g.colors.byteLength + g.indices.byteLength; }

  // The car between two positions. The navigation sends one now and then; the map
  // has to glide. Runs on at the car's speed and leans toward each new position.
  function Mover() { this.at = null; this.h = null; this.fix = null; }
  Mover.prototype.set = function (e, n, h, t) {
    this.fix = { e: e, n: n, h: h, t: t };
    if (!this.at || Math.hypot(e - this.at[0], n - this.at[1]) > 150) { this.at = [e, n]; if (h !== null) this.h = h; }
    if (this.h === null) this.h = h;
  };
  Mover.prototype.step = function (t, dt, mps) {
    if (!this.at) return null;
    const v = clamp(Number(mps) || 0, 0, 100), f = this.fix, s = dt / 1000;
    if (f.h !== null && (v > 0.4 || this.h === null)) {
      let d = f.h - (this.h === null ? f.h : this.h);
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      this.h = (this.h === null ? f.h : this.h) + d * (1 - Math.exp(-dt / 420));
    }
    const h = this.h || 0, sin = Math.sin(h), cos = Math.cos(h);
    // Without a fresh position the car is carried on for three seconds, then waits.
    const age = Math.max(0, t - f.t) / 1000;
    if (age < 3) { this.at[0] += sin * v * s; this.at[1] += cos * v * s; }
    const lead = Math.min(age, 3) * v, toward = 1 - Math.exp(-dt / 650);
    this.at[0] += (f.e + sin * lead - this.at[0]) * toward;
    this.at[1] += (f.n + cos * lead - this.at[1]) * toward;
    return [this.at[0], this.at[1], sin, cos];
  };

  // Places [longitude, latitude] laid out flat, in metres round one of them.
  const NORTH = 110540, EAST = 111320;
  function flat(origin) {
    const k = Math.cos(origin[1] * rad);
    return (p) => [(p[0] - origin[0]) * EAST * k, (p[1] - origin[1]) * NORTH];
  }
  // The simulated drive: a piece of Chicago's Kennedy Expressway and Ohio Street
  // (OpenStreetMap), for the PC tester and for the app without a car.
  function Demo(data) {
    const local = flat(data.route[0]);
    this.line = data.route.map(local);
    this.ways = data.ways.map((w) => ({ id: w.id, rank: w.rank, lanes: w.lanes, pts: w.pts.map(local) }));
    this.at = [0];
    for (let i = 1; i < this.line.length; i++) this.at.push(this.at[i - 1] + Math.hypot(this.line[i][0] - this.line[i - 1][0], this.line[i][1] - this.line[i - 1][1]));
    this.length = this.at[this.at.length - 1];
    this.s = data.start || 0;
  }
  Demo.prototype.point = function (s) {
    const d = clamp(s, 0, this.length);
    let i = 1;
    while (i < this.at.length - 1 && this.at[i] < d) i++;
    const f = (d - this.at[i - 1]) / Math.max(0.001, this.at[i] - this.at[i - 1]), a = this.line[i - 1], b = this.line[i];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  };
  // Moves on and gives the car as [east, north, sin, cos] of its heading.
  Demo.prototype.step = function (dt, mps) {
    this.s += Math.max(0, mps || 0) * dt / 1000;
    if (this.s > this.length - 700) this.s = 0;
    const p = this.point(this.s), a = this.point(this.s - 12), b = this.point(this.s + 28), d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0], p[1], (b[0] - a[0]) / d, (b[1] - a[1]) / d];
  };

  // Words on the map: the street the car is on, and why there is no map.
  const layout = {
    street: { x: 960, y: 531, cap: 14, w: 330 },
    note: { x: 960, y: 384, cap: 17, w: 640 },
    hint: { x: 960, y: 414, cap: 12, w: 640 },
    credit: { x: 1100, y: 562, cap: 7, w: 150 },
  };
  // A line of text holds 32 letters at most, spaces included.
  const NOTES = {
    off: ['LIVE MAP IS OFF', 'Settings > Nav map'],
    place: ['WAITING FOR THE CAR\'S POSITION', ''],
    empty: ['NO ROADS SAVED FOR THIS AREA', 'Settings > Nav map > Download'],
    offline: ['NO INTERNET FOR THE MAP YET', 'Roads come when it is online'],
    loading: ['GETTING THE ROADS', ''],
    busy: ['THE MAP SERVER IS BUSY', 'Trying again by itself'],
    fault: ['THE MAP HAS A PROBLEM', 'It starts again by itself'],
    full: ['NO ROOM LEFT FOR THE MAP', 'Delete downloaded themes'],
  };
  return {
    FOCAL: FOCAL, PITCH: PITCH, CAR_Y: CAR_Y, MOST: MOST, FOV: 2 * Math.atan(323 / FOCAL) / rad, GROUND: GROUND, KINDS: KINDS, EMPTY: EMPTY, layout: layout, NOTES: NOTES,
    groundAt: groundAt, view: view, heightFor: heightFor, reach: reach, project: project, roads: roads, Job: Job, PARTS: PARTS, route: route, bytes: bytes, Mover: Mover, Demo: Demo, flat: flat, ease: ease,
  };
})();
if (typeof module !== 'undefined') module.exports = CrystalNav;
