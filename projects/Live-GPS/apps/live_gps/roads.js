'use strict';
// The roads round the car: which of them to draw, which one the car is on, and how that one goes on.
//
// They come and go in squares of the map (osm.js). Each square has its own index, so that one leaves without touching
// the others. A road that several squares hold is one object here.
const { measure } = require('./line');

const PIECE = 120;          // metres: longer pieces of a road are split,
const PIECES = 1000;        // and one that would give more than this is no road but an error
const CELL = 250;           // metres: the index knows for each cell which roads pass through it
const SIDE = 64;            // cells to a side of an index, a power of two. It repeats after 16 km: two places may
                            // share a cell, which costs a look at a few boxes more and nothing else
const BANDS = 256;          // of distance, for thinning out what is drawn

// By rank (osm.js, ROADS): where a road comes when roads are drawn, how much further off than a small street it may
// lie before it is left out, whether it is a small street, and its lanes where the map does not say.
const KINDS = [
  { order: 12, far: 16, minor: false, lanes: 3 },    // motorway
  { order: 10, far: 8, minor: false, lanes: 2 },     // trunk
  { order: 9, far: 5, minor: false, lanes: 2 },      // primary
  { order: 7, far: 2.5, minor: false, lanes: 2 },    // secondary
  { order: 5, far: 1.6, minor: false, lanes: 2 },    // tertiary
  { order: 2, far: 1, minor: true, lanes: 2 },       // unclassified
  { order: 1, far: 1, minor: true, lanes: 2 },       // residential
  { order: 0, far: 1, minor: true, lanes: 1 },       // living_street
  { order: 11, far: 8, minor: false, lanes: 1 },     // motorway_link
  { order: 8, far: 5, minor: false, lanes: 1 },      // trunk_link
  { order: 6, far: 2.5, minor: false, lanes: 1 },    // primary_link
  { order: 4, far: 1.6, minor: false, lanes: 1 },    // secondary_link
  { order: 3, far: 1, minor: true, lanes: 1 },       // tertiary_link
];
const RANKS = KINDS.map((k, rank) => rank).sort((a, b) => KINDS[a].order - KINDS[b].order);

// Which road the car is on. One position says little: it can be ten metres off, for seconds at a time. So every road
// near the car carries a sum, the metres the car was beside it times the metres it drove there, and the road with the
// least sum is the one. The sums are in square metres.
const ON = 35;              // metres a road may be from the car that is on it,
const SEEN = 60;            // and how far off roads are followed, ready for the car to turn into them
const ACROSS = 100;         // driving straight across a road counts like being so many metres beside it,
const AGAINST = 40;         // and driving against a one-way road like so many more
const LEAVE = 150;          // the sum for turning off into a road of another name where the two meet,
const JUMP = 1500;          // and for getting to a road that does not meet the last one
const SWITCH = 100;         // a road must be so much better than the last one to take its place
const FIRST = 10;           // metres that the first position counts for,
const MOST = 40;            // the most that one step counts for,
const NOW = 4;              // and what the present position counts for on top, for this look only
const MEET = 25;            // two roads must meet this near to the car, or as much further as it drove since

// How a road goes on.
const STRAIGHT = 0.5;       // cosine of the sharpest turn into another road (60 degrees),
const SHARP = -0.5;         // and into the same one (120 degrees)
const BEND = 12;            // metres over which a direction is taken
const LOOK = 60, BACK = 0.7;  // a road that so many metres on runs back the way the line came (45 degrees) is its other side
const JOINT = 0.5;          // metres from its line where another road still ends on it, see between()
const ROUND = 600;          // metres round a roundabout at most
const LANE = 25;            // metres from a report within which the road that it is on lies

let marks = 0;              // each look at the roads has its own number: a road that bears it has been seen

function gap(low, high, v) { return v < low ? low - v : v > high ? v - high : 0; }
function finite(p) { return !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]); }
function hop(a, b) { const x = b[0] - a[0], y = b[1] - a[1]; return Math.sqrt(x * x + y * y); }
// Two roads share a place where they have the same point. A decimetre allows for the arithmetic.
function touch(p, q) { return Math.abs(p[0] - q[0]) < 0.1 && Math.abs(p[1] - q[1]) < 0.1; }
// The piece of a line that p lies on, between its two points; -1 for none. osm.js leaves out places that lie on a
// straight line anyway, and with them most of those in the middle of a road where another one ends.
function between(p, pts) {
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k], b = pts[k + 1], x = b[0] - a[0], y = b[1] - a[1], e = p[0] - a[0], n = p[1] - a[1];
    const long = x * x + y * y, t = (e * x + n * y) / long, off = e * y - n * x;
    if (t > 0 && t < 1 && off * off < JOINT * JOINT * long && !touch(p, a) && !touch(p, b)) return k;
  }
  return -1;
}

/* ---------- roads from the ways of a square ---------- */

// A place's name: one whole number for its longitude and latitude in millionths of a degree. The longitude counts
// round after 33 degrees, which keeps the number exact.
function nameOf(place) {
  return (Math.round(place[0] * 1e6) & 0x1ffffff) * 0x10000000 + Math.round(place[1] * 1e6) + 90000000;
}

// What cannot be a road (no two places, no known kind) is left out.
function prepare(ways, local) {
  const out = [];
  (Array.isArray(ways) ? ways : []).forEach((w) => { const road = roadOf(w, local); if (road) out.push(road); });
  return out;
}
function roadOf(w, local) {
  if (!w || !Array.isArray(w.pts) || !KINDS[w.rank]) return null;
  const pts = [];
  let a = null, z = null, q = null, length = 0, e0 = Infinity, n0 = Infinity, e1 = -Infinity, n1 = -Infinity;
  for (let i = 0; i < w.pts.length; i++) {
    const place = w.pts[i];
    if (!finite(place)) continue;
    const p = local(place);
    if (q) {
      const x = p[0] - q[0], y = p[1] - q[1], d = Math.sqrt(x * x + y * y);
      if (!d) continue;
      const n = d > PIECE ? Math.ceil(d / PIECE) : 1;
      if (n > PIECES) return null;
      for (let k = 1; k < n; k++) pts.push([q[0] + x * k / n, q[1] + y * k / n]);
      length += d;
    } else a = place;
    pts.push(p);
    q = p; z = place;
    if (p[0] < e0) e0 = p[0];
    if (p[1] < n0) n0 = p[1];
    if (p[0] > e1) e1 = p[0];
    if (p[1] > n1) n1 = p[1];
  }
  if (pts.length < 2) return null;
  return {
    id: w.id || 0, rank: w.rank, lanes: w.lanes || 0, name: w.name || '', ref: w.ref || '', oneway: w.oneway || 0,
    round: !!w.round, pts, box: [e0, n0, e1, n1], length, first: nameOf(a), last: nameOf(z), mark: 0,
    held: 0, twin: null,      // see Roads._in
  };
}

/* ---------- the index of a square ---------- */

// Its roads in the order they are drawn, their boxes and sizes in flat lists (a look at all of them is quick that
// way), and for each cell a chain of the roads that pass through it.
function indexOf(roads) {
  const n = roads.length, starts = new Int32Array(KINDS.length + 1), list = new Array(n);
  for (let i = 0; i < n; i++) starts[KINDS[roads[i].rank].order + 1]++;
  for (let k = 0; k < KINDS.length; k++) starts[k + 1] += starts[k];
  const place = starts.slice();
  for (let i = 0; i < n; i++) list[place[KINDS[roads[i].rank].order]++] = roads[i];
  const box = new Float32Array(n * 4), size = new Int32Array(n), whole = [Infinity, Infinity, -Infinity, -Infinity];
  const cells = { head: new Int32Array(SIDE * SIDE).fill(-1), item: new Int32Array(n * 2 + 64), next: null, used: 0 };
  cells.next = new Int32Array(cells.item.length);
  for (let i = 0; i < n; i++) {
    const b = list[i].box;
    box[i * 4] = b[0]; box[i * 4 + 1] = b[1]; box[i * 4 + 2] = b[2]; box[i * 4 + 3] = b[3];
    size[i] = list[i].pts.length;
    if (b[0] < whole[0]) whole[0] = b[0];
    if (b[1] < whole[1]) whole[1] = b[1];
    if (b[2] > whole[2]) whole[2] = b[2];
    if (b[3] > whole[3]) whole[3] = b[3];
    // Most roads lie in one cell or in two that touch, and their points need no look.
    const x0 = Math.floor(b[0] / CELL), y0 = Math.floor(b[1] / CELL);
    const x1 = Math.floor(b[2] / CELL), y1 = Math.floor(b[3] / CELL);
    if (x1 - x0 + y1 - y0 < 2) {
      enter(cells, x0, y0, i);
      if (x1 !== x0 || y1 !== y0) enter(cells, x1, y1, i);
    } else walk(cells, list[i].pts, i);
  }
  const item = cells.item.slice(0, cells.used), next = cells.next.slice(0, cells.used);
  return { list, starts, box, size, whole, head: cells.head, item, next };
}
function walk(cells, pts, i) {
  let x = Math.floor(pts[0][0] / CELL), y = Math.floor(pts[0][1] / CELL);
  enter(cells, x, y, i);
  for (let k = 1; k < pts.length; k++) {
    const u = Math.floor(pts[k][0] / CELL), v = Math.floor(pts[k][1] / CELL);
    if (u === x && v === y) continue;
    // A piece that changes both row and column passes through one of the two cells between. Both get it.
    for (let r = Math.min(y, v); r <= Math.max(y, v); r++) {
      for (let c = Math.min(x, u); c <= Math.max(x, u); c++) enter(cells, c, r, i);
    }
    x = u; y = v;
  }
}
function cellOf(x, y) { return (y & (SIDE - 1)) * SIDE + (x & (SIDE - 1)); }
function enter(cells, x, y, i) {
  const cell = cellOf(x, y), top = cells.head[cell];
  if (top >= 0 && cells.item[top] === i) return;
  if (cells.used === cells.item.length) { cells.item = longer(cells.item); cells.next = longer(cells.next); }
  cells.item[cells.used] = i;
  cells.next[cells.used] = top;
  cells.head[cell] = cells.used++;
}
function longer(list) { const out = new Int32Array(list.length * 2); out.set(list); return out; }

/* ---------- how the car lies to roads, and roads to each other ---------- */

// The same road, also where its square has been read anew since.
function alike(a, b) { return a === b || (!!a.id && a.id === b.id); }
// Whether one road is the other going on: the same name, or a number in common ('I 90;I 94' and 'I 90').
function goesOn(a, b) {
  if (a.name && a.name === b.name) return true;
  if (!a.ref || !b.ref) return false;
  if (a.ref === b.ref) return true;
  const list = b.ref.split(';');
  return a.ref.split(';').some(r => list.indexOf(r) >= 0);
}

// How the car lies to a road: the place on it, the metres beside it, and `cost`: those metres with the direction
// counted in. In the outer lanes of a wide road it is not beside it. past: metres beyond an end of the road.
// Of a road that bends, the pieces the car can be on come first, also while it stands across them.
function lie(road, at, dir) {
  const pts = road.pts, end = pts.length - 2, half = ((road.lanes || KINDS[road.rank].lanes) - 1) * 0.9;
  const closed = road.first === road.last;
  let least = Infinity, paid = 0, i = -1, t = 0, apart = 0, past = 0, along = 0;
  for (let k = 0; k <= end; k++) {
    const a = pts[k], x = pts[k + 1][0] - a[0], y = pts[k + 1][1] - a[1], len = Math.sqrt(x * x + y * y);
    if (!len) continue;
    const f = ((at[0] - a[0]) * x + (at[1] - a[1]) * y) / (len * len), u = f < 0 ? 0 : f > 1 ? 1 : f;
    const e = a[0] + x * u - at[0], n = a[1] + y * u - at[1], d = Math.sqrt(e * e + n * n);
    if (d > SEEN) continue;
    const over = closed ? 0 : !k && f < 0 ? -f * len : k === end && f > 1 ? (f - 1) * len : 0;
    let cost = (d > half ? d - half : 0) + over * 2, cos = 0;
    if (dir) {
      cos = (x * dir[0] + y * dir[1]) / len;
      const go = road.oneway ? cos * road.oneway : Math.abs(cos);
      cost += go > 0 ? (1 - go * go) * ACROSS : ACROSS - go * AGAINST;
    }
    const order = d > ON ? cost + 1000 : cost;
    if (order < least) { least = order; paid = cost; i = k; t = u; apart = d; past = over; along = cos; }
  }
  if (i < 0) return null;
  const a = pts[i], b = pts[i + 1], place = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return { road, i, t, apart, past, along, place, cost: paid, sum: 0, worth: 0 };
}
// Whether a car can get from road a to road b at a place they share, within so many metres of `at`. Lines that only
// cross do not count: one road may lead over the other.
function meet(a, b, at, within) {
  const n = a.pts.length - 1, m = b.pts.length - 1;
  // Nobody comes to the start of a one-way road along it, and nobody goes on from its end.
  const start = a.oneway > 0 ? 0 : a.oneway < 0 ? n : -1, end = b.oneway > 0 ? m : b.oneway < 0 ? 0 : -1;
  for (let i = 0; i <= n; i++) {
    const p = a.pts[i];
    if (i === start || Math.abs(p[0] - at[0]) > within || Math.abs(p[1] - at[1]) > within) continue;
    for (let k = 0; k <= m; k++) if (k !== end && touch(p, b.pts[k])) return true;
    if ((i === 0 || i === n) && between(p, b.pts) >= 0) return true;
  }
  for (let k = 0; k <= m; k += m) {
    const p = b.pts[k];
    if (k === end || Math.abs(p[0] - at[0]) > within || Math.abs(p[1] - at[1]) > within) continue;
    if (between(p, a.pts) >= 0) return true;
  }
  return false;
}
// The least sum with which the car can have come to be on this road. sums: those of the last look.
function entry(road, sums, at, within) {
  let sum = sums.length ? JUMP : 0;
  for (let i = 0; i < sums.length; i++) {
    const s = sums[i];
    if (s.sum >= sum) continue;
    if (alike(s.road, road)) { sum = s.sum; continue; }
    const more = goesOn(s.road, road) ? 0 : LEAVE;
    if (s.sum + more < sum && meet(s.road, road, at, within)) sum = s.sum + more;
  }
  return sum;
}
// The direction from p on to pts[i] and further, over the next metres: the first piece alone may be a crumb that points
// anywhere, or so long that it hides a bend.
function outward(p, pts, i, step, metres) {
  let q = p, left = metres || BEND;
  for (let k = i; pts[k] && left > 0; k += step) {
    const d = hop(q, pts[k]), f = d > left ? left / d : 1;
    q = [q[0] + (pts[k][0] - q[0]) * f, q[1] + (pts[k][1] - q[1]) * f];
    left -= d;
  }
  const d = hop(p, q);
  return d ? [(q[0] - p[0]) / d, (q[1] - p[1]) / d] : null;
}

// Two squares say the same of a road. (Both have its whole line, in the same whole numbers: so its length is the same
// to the last digit, and is another one as soon as a point was moved.)
function same(a, b) {
  return a.length === b.length && a.first === b.first && a.last === b.last && a.pts.length === b.pts.length &&
    a.name === b.name && a.ref === b.ref && a.rank === b.rank && a.lanes === b.lanes && a.oneway === b.oneway && a.round === b.round;
}

class Roads {
  constructor() {
    this.version = 0;       // changes whenever the roads do
    this.squares = new Map();
    this.known = new Map(); // the roads held, by id
  }

  keys() { return Array.from(this.squares.keys()); }

  put(key, roads) {
    if (this.squares.has(key)) this._out(key);
    const list = [];
    (Array.isArray(roads) ? roads : []).forEach((r) => {
      if (r && r.box && r.pts && r.pts.length > 1 && KINDS[r.rank]) list.push(this._in(r));
    });
    this.squares.set(key, indexOf(list));
    this.version++;
  }
  drop(key) {
    if (!this.squares.has(key)) return;
    this._out(key);
    this.version++;
  }
  clear() {
    if (!this.squares.size) return;
    this.squares.clear();
    this.known.clear();
    this.version++;
  }
  // The object that stands for this road: the one already held, where another square brought it. A way that was
  // changed on the map between two squares is two roads here, twins, until both squares are of the same time.
  _in(road) {
    if (!road.id) return road;
    const first = this.known.get(road.id) || null;
    for (let one = first; one; one = one.twin) if (same(one, road)) { one.held++; return one; }
    road.held = 1;
    road.twin = first;
    this.known.set(road.id, road);
    return road;
  }
  _out(key) {
    this.squares.get(key).list.forEach((road) => {
      if (!road.id || --road.held > 0) return;
      const first = this.known.get(road.id);
      if (first !== road) {
        let one = first;
        while (one && one.twin !== road) one = one.twin;
        if (one) one.twin = road.twin;
      } else if (road.twin) this.known.set(road.id, road.twin);
      else this.known.delete(road.id);
      road.twin = null;
    });
    this.squares.delete(key);
  }

  // Every road once.
  all() {
    const out = [], mark = ++marks;
    this.squares.forEach((s) => s.list.forEach((r) => { if (r.mark !== mark) { r.mark = mark; out.push(r); } }));
    return out;
  }

  // The roads to draw within `reach` metres of `at`, least important first. Small streets only within `minor` metres.
  // Where they have more than `most` points together, every kind is drawn up to a distance of its own only: small
  // streets to the shortest, motorways to the longest (KINDS, far).
  pick(at, reach, o) {
    if (!finite(at) || !(reach > 0)) return [];
    const minor = o && o.minor >= 0 ? Math.min(o.minor, reach) : reach, most = o && o.most >= 0 ? o.most : Infinity;
    const e = at[0], n = at[1], squares = Array.from(this.squares.values()), mark = ++marks;
    const out = [], bands = [], band = new Float64Array(BANDS + 1);     // band[b]: the points of all roads in it
    let points = 0;
    for (let k = 0; k < RANKS.length; k++) {
      const kind = KINDS[RANKS[k]], within = kind.minor ? minor : reach;
      for (let j = 0; j < squares.length; j++) {
        const s = squares[j], box = s.box;
        if (gap(s.whole[0], s.whole[2], e) > within || gap(s.whole[1], s.whole[3], n) > within) continue;
        for (let i = s.starts[k]; i < s.starts[k + 1]; i++) {
          const x = gap(box[i * 4], box[i * 4 + 2], e), y = gap(box[i * 4 + 1], box[i * 4 + 3], n), d = x * x + y * y;
          if (d > within * within) continue;
          const road = s.list[i];
          if (road.mark === mark) continue;
          road.mark = mark;
          const b = Math.floor(Math.sqrt(d) / reach / kind.far * BANDS);
          out.push(road);
          bands.push(b);
          band[b] += s.size[i];
          points += s.size[i];
        }
      }
    }
    if (points <= most) return out;
    // The bands are full up to `last`. Of that one the most important roads, as long as there is room.
    let last = 0, room = most;
    while (band[last] <= room) room -= band[last++];
    for (let i = out.length - 1; i >= 0; i--) {
      if (bands[i] === last && out[i].pts.length <= room) { room -= out[i].pts.length; bands[i] = -1; }
    }
    return out.filter((r, i) => bands[i] < last);
  }

  // Which way the traffic runs at a place, and the metres from it to that road: [east, north, metres]. Null where no road
  // is near or the nearest one runs both ways.
  flow(at) {
    if (!finite(at)) return null;
    let best = null;
    this._near(at, LANE).forEach((road) => {
      const c = lie(road, at, null);
      if (c && c.apart <= LANE && (!best || c.apart < best.apart)) best = c;
    });
    if (!best || !best.road.oneway) return null;
    const a = best.road.pts[best.i], b = best.road.pts[best.i + 1], d = hop(a, b) * best.road.oneway;
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d, best.apart];
  }

  // The roads that come within `reach` metres of a place, as far as their boxes say.
  _near(at, reach) {
    const e = at[0], n = at[1], mark = ++marks, out = [];
    const x0 = Math.floor((e - reach) / CELL), x1 = Math.floor((e + reach) / CELL);
    const y0 = Math.floor((n - reach) / CELL), y1 = Math.floor((n + reach) / CELL);
    this.squares.forEach((s) => {
      if (gap(s.whole[0], s.whole[2], e) > reach || gap(s.whole[1], s.whole[3], n) > reach) return;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          for (let j = s.head[cellOf(x, y)]; j >= 0; j = s.next[j]) {
            const i = s.item[j], b = i * 4, road = s.list[i];
            if (road.mark === mark || gap(s.box[b], s.box[b + 2], e) > reach) continue;
            if (gap(s.box[b + 1], s.box[b + 3], n) > reach) continue;
            road.mark = mark;
            out.push(road);
          }
        }
      }
    });
    return out;
  }

  // The road the car is on, or null where none is near. dir: its direction, or null. last: what this gave the last
  // time, or null. `at` and `sums` in the answer are for the next look.
  match(at, dir, last) {
    if (!finite(at)) return null;
    const to = finite(dir) && (dir[0] || dir[1]) ? dir : null;
    const was = last && last.road && last.road.pts ? last : null, up = !was || was.forward !== false;
    const sums = was ? was.sums || [{ road: was.road, sum: 0 }] : [];
    const drove = was && was.at ? Math.min(MOST, hop(was.at, at)) : FIRST;
    const seen = [];
    let best = null, stay = null, least = Infinity;
    this._near(at, SEEN).forEach((road) => { const c = lie(road, at, to); if (c) seen.push(c); });
    seen.forEach((c) => {
      c.sum = entry(c.road, sums, at, MEET + drove) + c.cost * drove;
      if (was && alike(c.road, was.road)) stay = c;
    });
    // Where the last road has ended behind the car, one that goes on from there takes over at once.
    const over = stay && stay.past > 3 && stay.t === (up ? 1 : 0);
    if (over && seen.some(c => c !== stay && c.apart <= ON && meet(stay.road, c.road, stay.place, 1))) {
      stay.sum += LEAVE + SWITCH;
    }
    seen.forEach((c) => {
      if (c.sum < least) least = c.sum;
      c.worth = c.sum + c.cost * NOW;
      if (c.apart <= ON && (!best || c.worth < best.worth)) best = c;
    });
    if (!best) return null;
    if (stay && stay.apart <= ON && stay.worth < best.worth + (goesOn(stay.road, best.road) ? 0 : SWITCH)) best = stay;
    const road = best.road, same = best === stay;
    // Without a direction, or half across the road as in a turn: a one-way road says which way, else the last look.
    const sure = to && Math.abs(best.along) >= 0.5;
    const forward = sure ? best.along > 0 : road.oneway ? road.oneway > 0 : same ? up : !(best.along < 0);
    return {
      road, i: best.i, t: best.t, apart: best.apart, forward, place: best.place, at: [at[0], at[1]],
      sums: seen.filter(c => c.sum - least < JUMP).map(c => ({ road: c.road, sum: c.sum - least })),
    };
  }

  // The road onward from the car for so many metres, as far as it can be told: along the road itself, then along what
  // goes on from its end. match: from match(). parts: which road covers which metres of the line.
  ahead(match, metres) {
    const road = match && match.road;
    if (!road || !road.pts || !finite(match.place) || !(metres > 0)) return null;
    const step = match.forward === false ? -1 : 1, line = [[match.place[0], match.place[1]]], parts = [], been = [];
    let legs = [{ road, i: step > 0 ? match.i + 1 : match.i, step }], far = 0, named = road;
    const add = (q) => {
      const p = line[line.length - 1], d = hop(p, q), f = (metres - far) / d;
      if (f < 1) { line.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]); far = metres; }
      else if (d) { line.push(q); far += d; }
    };
    while (legs.length) {
      const leg = legs.shift(), pts = leg.road.pts, from = far;
      been.push(leg.road);
      if (leg.road.name || leg.road.ref) named = leg.road;
      for (let k = leg.i, n = 0; pts[k] && n !== leg.count && far < metres; k += leg.step, n++) add(pts[k]);
      if (leg.to && far < metres) add(leg.to);
      if (far > from) parts.push({ road: leg.road, from, to: far });
      if (far >= metres) break;
      if (!legs.length) legs = this._onward(line, leg, named, been);
    }
    return line.length > 1 ? { line: measure(line), parts } : null;
  }

  // The line has come to the end of a road: how it goes on, in legs { road, i, step, count, to }. None: it ends here.
  // i: the point of the road it goes to first. A road that it leaves before its end has a count of points and the
  // place `to` where it leaves. named: the last road with a name or a number. been: the roads the line has been on.
  _onward(line, leg, named, been) {
    const here = line[line.length - 1], end = leg.step > 0 ? leg.road.pts.length - 1 : 0;
    // The direction it came from. A line that has only just begun does not show it, its road does.
    const back = (hop(line[0], here) >= BEND && outward(here, line, line.length - 2, -1))
      || outward(here, leg.road.pts, end - leg.step, -leg.step);
    if (!back) return [];
    const came = hop(line[0], here) >= LOOK ? outward(here, line, line.length - 2, -1, LOOK) : null;
    const best = this._way(here, back, leg.road, named, been, false, came);
    const ring = leg.road.round ? null : this._way(here, back, leg.road, named, been, true);
    const over = ring && this._over(ring.legs[0], here, back, leg.road, named, been);
    return over && (!best || over.worth > best.worth) ? over.legs : best ? best.legs : [];
  }
  // The best road to go on with: one of the same name, then one with the same number, then the straightest.
  // round: looks for a roundabout instead. That may be entered at any angle. came: the way back over the last LOOK
  // metres. Where the two sides of a divided road meet, the other side starts across the road and only then runs back.
  _way(here, back, from, named, been, round, came) {
    let best = null;
    this._near(here, 1).forEach((road) => {
      if (road.round !== round || been.indexOf(road) >= 0) return;
      const kin = named.name && named.name === road.name ? 2 : goesOn(named, road) ? 1 : 0;
      const least = round ? -1 : goesOn(from, road) ? SHARP : STRAIGHT, inside = between(here, road.pts);
      for (let k = 0; k < road.pts.length; k++) {
        if (k !== inside && !touch(road.pts[k], here)) continue;
        for (let step = -1; step <= 1; step += 2) {
          const i = k === inside && step < 0 ? k : k + step;
          const out = road.oneway * step < 0 ? null : outward(here, road.pts, i, step);
          const on = out ? -(out[0] * back[0] + out[1] * back[1]) : -2, worth = kin * 4 + on;
          if (on < least || (best && worth <= best.worth)) continue;
          const far = came && !round ? outward(here, road.pts, i, step, LOOK) : null;
          if (!far || far[0] * came[0] + far[1] * came[1] < BACK) best = { worth, legs: [{ road, i, step }] };
        }
      }
    });
    return best;
  }
  // Over a roundabout: round it to the road that goes on best from the one the line came in on.
  _over(first, here, back, from, named, been) {
    const legs = [], gone = been.slice();
    let leg = first, best = null, far = 0, at = here;
    while (leg && far < ROUND) {
      const road = leg.road;
      legs.push(leg);
      gone.push(road);
      for (let k = leg.i, count = 0; road.pts[k]; k += leg.step, count++) {
        const stops = this._ends(at, road.pts[k]);
        stops.push(road.pts[k]);
        for (let j = 0; j < stops.length; j++) {
          far += hop(at, stops[j]);
          at = stops[j];
          if (touch(at, here)) return best;
          const way = this._way(at, back, from, named, gone, false);
          if (!way || (best && best.worth >= way.worth)) continue;
          const cut = { road, i: leg.i, step: leg.step, count, to: at };
          best = { worth: way.worth, legs: legs.slice(0, -1).concat(cut, way.legs) };
        }
      }
      // A ring drawn as one line goes on from its other end, a ring of several pieces with the next of them.
      if (road.first === road.last) leg = { road, i: leg.step > 0 ? 1 : road.pts.length - 2, step: leg.step };
      else { const next = this._way(at, back, from, named, gone, true); leg = next && next.legs[0]; }
    }
    return best;
  }
  // The places between two points of a roundabout where other roads end on it, in order.
  _ends(p, q) {
    const out = [], piece = [p, q];
    this._near([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], hop(p, q) / 2 + 1).forEach((road) => {
      if (road.round) return;
      [road.pts[0], road.pts[road.pts.length - 1]].forEach((e) => { if (between(e, piece) === 0) out.push(e); });
    });
    return out.sort((a, b) => hop(p, a) - hop(p, b));
  }
}

module.exports = { Roads, prepare };
