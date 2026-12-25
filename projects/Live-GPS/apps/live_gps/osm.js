'use strict';
// Roads from OpenStreetMap: which square of the map a place is in, the question for a square, the one for what is new in
// it, and the small form its roads are saved in. Map data (c) OpenStreetMap contributors, Open Database License.
//
// The map is taken in squares of two sizes from a public Overpass server: 'n' (near) with every road a car drives on,
// 'w' (wide) with the main roads only. Nothing in this file talks to anything or touches a file.
const { NORTH, EAST } = require('./geo');

// The roads a car drives on. A road's rank is its place in this list.
const ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'];
const TIERS = {
  n: { size: 0.05, ranks: ROADS.map((road, rank) => rank) },   // degrees: about 5.5 km by 4 km
  w: { size: 0.2, ranks: [0, 1, 2, 3, 8, 9, 10, 11] },         // 22 km by 17 km
};
const FORM = 1;           // of a saved square
const SCALE = 1e6;        // places are kept as whole millionths of a degree (11 cm)
// Metres a road's line may be off by when places are left out that lie on it anyway. That is less than a pixel at the
// closest view, and leaves out more than half of a city's places.
const SLACK = 0.3;
const LONG = 80;          // characters of a name
const LANES = 12;
const ASTRAY = 2;         // degrees from the middle of a square that none of its roads reaches
const SERVER_MEMORY = 128 * 1024 * 1024; // the server lets a question in sooner the less it asks for; its own is 512 MB
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;       // as the servers write it
const EARLIER = 3600000;  // ms before a square's own time from which on it is asked for news: some changes come in late
const KEY = /^([nw])_(0|-?[1-9]\d{0,3})_(0|-?[1-9]\d{0,3})$/;

// The square a place is in, by name: its size, then two whole numbers.
function keyOf(tier, place) {
  const index = v => Math.floor(v / TIERS[tier].size + 1e-9);
  return tier + '_' + index(place[1]) + '_' + index(place[0]);
}
// Its south, west, north and east edge in degrees; null for what is no square on the globe.
function edges(key) {
  const m = typeof key === 'string' ? KEY.exec(key) : null;
  if (!m) return null;
  const size = TIERS[m[1]].size, y = Number(m[2]), x = Number(m[3]), edge = v => Math.round(v * size * 1e4) / 1e4;
  const box = [edge(y), edge(x), edge(y + 1), edge(x + 1)];
  return box[0] >= -90 && box[1] >= -180 && box[2] <= 90 && box[3] <= 180 ? box : null;
}
function isKey(key) { return edges(key) !== null; }
function tierOf(key) { return isKey(key) ? key.charAt(0) : ''; }
function boxOf(key) {
  const box = edges(key);
  if (!box) throw new Error('not a square');
  return box;
}

// The question for one square, in the server's own language: each road's line and the few tags used here. That is less
// than half of what the plain answer ("out tags geom") would send over the phone's connection.
const START = '[out:json][timeout:25][maxsize:' + SERVER_MEMORY + '];';
const SHAPE = 'convert w ::id=id(),::geom=geom(),' + ['highway', 'lanes', 'area', 'name', 'ref', 'oneway', 'junction'].map(t => t + '=t["' + t + '"]').join(',') +
  ';out geom;';
function roadsOf(key) {
  const box = boxOf(key).join(',');
  return 'way["highway"~"^(' + TIERS[tierOf(key)].ranks.map(rank => ROADS[rank]).join('|') + ')$"](' + box + ')';
}
function query(key) { return START + roadsOf(key) + ';' + SHAPE; }
// What is new in a square since a time that a server gave: how many roads there are now, and those that were made or
// changed, or have a place that was moved. That is a few KB, where the whole square is some hundred, or thousands.
function newsQuery(key, base) {
  if (!TIME.test(base)) throw new Error('not a time');
  const newer = '(newer:"' + new Date(Date.parse(base) - EARLIER).toISOString().slice(0, 19) + 'Z")';
  return START + roadsOf(key) + '->.a;.a out count;node(w.a)' + newer + '->.n;(way.a' + newer + ';way.a(bn.n););' + SHAPE;
}
// The time up to which a server's data goes, as its answer says; '' where it does not.
function timeOf(reply) {
  const t = reply && reply.osm3s && reply.osm3s.timestamp_osm_base;
  return typeof t === 'string' && TIME.test(t) ? t : '';
}

// ---- whole numbers as text ----
// A list of whole numbers takes a third of the room this way that it takes as JSON, and a third of the time to read:
// five bits a character, the low ones first, the sixth says that more follow; the sign is the lowest bit of all. The
// 64 characters are those from # on, without the backslash, so that JSON adds nothing to them.
function letter(v) { return v < 57 ? v + 35 : v + 36; }

class Writer {
  constructor() { this.bytes = Buffer.allocUnsafe(8192); this.n = 0; }
  put(v) {
    if (this.n + 16 > this.bytes.length) {
      const more = Buffer.allocUnsafe(this.bytes.length * 2);
      this.bytes.copy(more);
      this.bytes = more;
    }
    let rest = v < 0 ? -2 * v - 1 : 2 * v;
    // Not with shifts: the number of a road is close to the end of what those can hold.
    while (rest >= 32) { this.bytes[this.n++] = letter(rest % 32 + 32); rest = Math.floor(rest / 32); }
    this.bytes[this.n++] = letter(rest);
  }
  text() { return this.bytes.toString('latin1', 0, this.n); }
}
function numbers(text) {
  const out = [];
  let v = 0, unit = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i), bits = c > 92 ? c - 36 : c - 35;
    v += (bits & 31) * unit;
    if (bits > 31) { unit *= 32; continue; }
    out.push(v % 2 ? -(v + 1) / 2 : v / 2);
    v = 0; unit = 1;
  }
  return out;
}

// ---- the server's answer, made small ----
function whole(v, low, high) {
  const n = typeof v === 'string' && /^\s*\d{1,2}\s*$/.test(v) ? Number(v) : typeof v === 'number' ? v : NaN;
  return n >= low && n <= high && Math.round(n) === n ? n : 0;
}
function tidy(text) {
  const s = text.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim();
  // Not half of a character that takes two.
  return s.length <= LONG ? s : s.slice(0, LONG).replace(/[\ud800-\udbff]$/, '').trim();
}
// 1 as drawn, -1 against, 0 both ways. A motorway and a roundabout are one way where nothing is said.
function wayOf(tag, rank, round) {
  if (tag === 'yes' || tag === 'true' || tag === '1') return 1;
  if (tag === '-1' || tag === 'reverse') return -1;
  return !tag && (rank === 0 || round) ? 1 : 0;
}

// Takes in roads as the server sends them, a list at a time, and gives the form that is saved: a column of numbers for
// each thing known of a road, every place as its step from the one before, and each name once.
class Square {
  constructor(key, day) {
    if (!isKey(key)) throw new Error('not a square');
    this.key = key;
    this.day = day;
    const box = boxOf(key);
    this.middle = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];      // latitude, longitude
    this.takes = ROADS.map((road, rank) => TIERS[tierOf(key)].ranks.indexOf(rank) >= 0);
    this.names = [''];
    this.known = new Map([['', 0]]);
    this.id = new Writer();
    this.kind = new Writer();
    this.name = new Writer();
    this.ref = new Writer();
    this.size = new Writer();
    this.steps = new Writer();
    this.last = [0, 0, 0];   // number, latitude and longitude of what was written last
    this.line = [];
    this.keep = [];
    this.todo = [];
    this.flat = [];
    this.count = 0;          // roads in the answer, also those that are left out here
    this.base = '';          // the time up to which the data goes
  }

  _name(text) {
    if (typeof text !== 'string' || !text) return 0;
    let at = this.known.get(text);
    if (at !== undefined) return at;
    const s = tidy(text);
    at = this.known.get(s);
    if (at === undefined) { at = this.names.length; this.names.push(s); this.known.set(s, at); }
    this.known.set(text, at);
    return at;
  }

  // A road's places, latitude and longitude in turn, from either form of answer: a list of { lat, lon }, or a line or
  // ring of [lon, lat].
  _line(shape) {
    const line = this.line, pairs = !!shape && !Array.isArray(shape);
    const list = !pairs ? shape : shape.type === 'LineString' ? shape.coordinates
      : shape.type === 'Polygon' && Array.isArray(shape.coordinates) ? shape.coordinates[0] : null;
    line.length = 0;
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p) continue;
      const lon = pairs ? p[0] : p.lon, lat = pairs ? p[1] : p.lat;
      if (typeof lon !== 'number' || typeof lat !== 'number' || !(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) continue;
      // The server sends roads whole, also beyond the square. One that reaches two degrees from it holds a wrong place.
      if (Math.abs(lat - this.middle[0]) > ASTRAY || Math.abs(lon - this.middle[1]) > ASTRAY) continue;
      line.push(Math.round(lat * SCALE), Math.round(lon * SCALE));
    }
  }

  // Which places are needed: both ends, and in between the one furthest off the straight line, again and again, until
  // none is further off than SLACK. Returns how many.
  _thin() {
    const line = this.line, keep = this.keep, todo = this.todo, n = line.length / 2;
    const ky = NORTH / SCALE, kx = EAST / SCALE * Math.cos(line[0] / SCALE * Math.PI / 180);
    let count = 2;
    for (let i = 0; i < n; i++) keep[i] = i === 0 || i === n - 1;
    todo.push(0, n - 1);
    while (todo.length) {
      const b = todo.pop(), a = todo.pop();
      const ay = line[2 * a], ax = line[2 * a + 1], dy = (line[2 * b] - ay) * ky, dx = (line[2 * b + 1] - ax) * kx;
      const long = dx * dx + dy * dy;
      let most = SLACK * SLACK, at = -1;
      for (let i = a + 1; i < b; i++) {
        const y = (line[2 * i] - ay) * ky, x = (line[2 * i + 1] - ax) * kx;
        const t = long ? Math.max(0, Math.min(1, (x * dx + y * dy) / long)) : 0;
        const ey = y - t * dy, ex = x - t * dx, off = ex * ex + ey * ey;
        if (off > most) { most = off; at = i; }
      }
      if (at < 0) continue;
      keep[at] = true;
      count++;
      todo.push(a, at, at, b);
    }
    return count;
  }

  add(list) {
    this.count += list.length;
    for (let i = 0; i < list.length; i++) {
      const e = list[i], tags = e && (e.type === 'w' || e.type === 'way') ? e.tags : null;
      if (!tags || typeof tags !== 'object' || tags.area === 'yes') continue;
      const rank = ROADS.indexOf(tags.highway);
      if (rank < 0 || !this.takes[rank]) continue;
      this._line(e.geometry);
      const line = this.line, n = line.length / 2;
      if (n < 2) continue;
      const count = this._thin();
      // Both ends in one place and nothing between them: no road to draw.
      if (count === 2 && line[0] === line[2 * n - 2] && line[1] === line[2 * n - 1]) continue;
      // Up to there the double of a number is exact as well, which put() needs.
      const id = Number.isInteger(e.id) && e.id > 0 && e.id < 4e15 ? e.id : 0, flat = this.flat;
      const round = tags.junction === 'roundabout' || tags.junction === 'circular';
      const lanes = whole(tags.lanes, 1, LANES), way = wayOf(tags.oneway, rank, round) + 1 + (round ? 3 : 0);
      flat.length = 0;
      for (let k = 0; k < n; k++) if (this.keep[k]) flat.push(line[2 * k], line[2 * k + 1]);
      this.put({ id, kind: rank + ROADS.length * (lanes + (LANES + 1) * way), name: tags.name, ref: tags.ref, flat });
    }
  }
  // One road as it is saved. flat: its places in whole numbers, latitude and longitude in turn.
  put(road) {
    const last = this.last, flat = road.flat;
    this.id.put(road.id - last[0]);
    this.kind.put(road.kind);
    this.name.put(this._name(road.name));
    this.ref.put(this._name(road.ref));
    this.size.put(flat.length / 2);
    last[0] = road.id;
    for (let i = 0; i < flat.length; i += 2) {
      this.steps.put(flat[i] - last[1]);
      this.steps.put(flat[i + 1] - last[2]);
      last[1] = flat[i];
      last[2] = flat[i + 1];
    }
  }

  done() {
    return { v: FORM, key: this.key, day: this.day, base: this.base, count: this.count, names: this.names, id: this.id.text(), kind: this.kind.text(),
      name: this.name.text(), ref: this.ref.text(), size: this.size.text(), steps: this.steps.text() };
  }
}

// Is this an answer with roads in it? A question the server could not finish comes back as a short one with a remark.
function check(reply) {
  if (!reply || typeof reply !== 'object' || !Array.isArray(reply.elements)) throw new Error('not a map answer');
  if (/runtime error|timed out|out of memory/i.test(String(reply.remark || ''))) throw new Error('not finished');
}
// The server's answer made small: what is saved. Throws on anything that is not such an answer.
function slim(reply, key, day) {
  check(reply);
  const square = new Square(key, day);
  square.add(reply.elements);
  square.base = timeOf(reply);
  return square.done();
}

// The same from the bytes of an answer, a part at each step(), so that the pictures go on in between: a city's main
// roads are 5 MB, which would hold the head unit up for half a second and take 40 MB of its memory at once.
const PART = 64 * 1024;                    // bytes read in a step
const CUT = Buffer.from('\n},\n{');        // between two roads. No text in the answer can hold a plain line's end.
class Answer {
  constructor(body, key, day) {
    this.body = body;
    this.square = new Square(key, day);
    const list = body.indexOf('"elements"');
    this.head = list < 0 ? 0 : body.indexOf('[', list) + 1;  // where the roads begin
    this.at = this.head;
    this.tile = null;                      // what is saved, once step() has said true
  }

  // True when it is done. Throws as slim() does.
  step() {
    const body = this.body, cut = this.head ? body.indexOf(CUT, this.at + PART) : -1;
    if (cut > 0) {
      let part = null;
      try { part = JSON.parse('[' + body.toString('utf8', this.at, cut + 2) + ']'); } catch (e) { part = null; }
      if (part) {
        this.square.add(part);
        this.at = cut + 4;
        return false;
      }
      // Written in another way than expected: all of it at once.
      this.square = new Square(this.square.key, this.square.day);
      this.at = this.head;
    }
    const text = body.toString('utf8', 0, this.head) + body.toString('utf8', this.at);
    let rest = null;
    // Without the error JSON has for it: a newer Node's holds a piece of the text.
    try { rest = JSON.parse(text); } catch (e) { rest = null; }
    check(rest);
    this.square.add(rest.elements);
    this.square.base = timeOf(rest);
    this.tile = this.square.done();
    return true;
  }
}

// ---- a saved square, opened again ----
const COLUMNS = ['id', 'kind', 'name', 'ref', 'size', 'steps'];
// Its columns as numbers. Null for anything that is not a saved square.
function columns(tile) {
  if (!tile || tile.v !== FORM || !isKey(tile.key) || !Array.isArray(tile.names)) return null;
  if (COLUMNS.some(c => typeof tile[c] !== 'string')) return null;
  const names = tile.names, id = numbers(tile.id), kind = numbers(tile.kind), name = numbers(tile.name);
  const ref = numbers(tile.ref), size = numbers(tile.size), steps = numbers(tile.steps), n = id.length;
  if ([kind, name, ref, size].some(c => c.length !== n)) return null;
  let sum = 0;
  for (let i = 0; i < n; i++) { if (!(size[i] >= 2)) return null; sum += size[i]; }
  return sum * 2 === steps.length ? { n, names, id, kind, name, ref, size, steps } : null;
}
// Every road with its line as places. Null for anything that is not a saved square.
function open(tile) {
  const c = columns(tile);
  if (!c) return null;
  const { n, names, id, kind, name, ref, size, steps } = c, ways = new Array(n);
  let at = 0, last = 0, lat = 0, lon = 0;
  for (let i = 0; i < n; i++) {
    const pts = new Array(size[i]);
    for (let k = 0; k < pts.length; k++) {
      lat += steps[at++];
      lon += steps[at++];
      pts[k] = [lon / SCALE, lat / SCALE];
    }
    last += id[i];
    const rank = kind[i] % ROADS.length, more = (kind[i] - rank) / ROADS.length;
    const lanes = more % (LANES + 1), way = (more - lanes) / (LANES + 1);
    ways[i] = {
      id: last, rank, lanes, name: names[name[i]] || '', ref: names[ref[i]] || '',
      oneway: way % 3 - 1, round: way >= 3, pts,
    };
  }
  return { key: tile.key, day: tile.day, ways };
}

// Every road as Square.put takes it.
function roadsIn(tile) {
  const c = columns(tile);
  if (!c) return null;
  const out = new Array(c.n);
  let at = 0, last = 0, lat = 0, lon = 0;
  for (let i = 0; i < c.n; i++) {
    const flat = new Array(c.size[i] * 2);
    for (let k = 0; k < flat.length; k += 2) { lat += c.steps[at++]; lon += c.steps[at++]; flat[k] = lat; flat[k + 1] = lon; }
    last += c.id[i];
    out[i] = { id: last, kind: c.kind[i], name: c.names[c.name[i]] || '', ref: c.names[c.ref[i]] || '', flat };
  }
  return out;
}
function alike(a, b) {
  if (!a || !b || a.kind !== b.kind || a.name !== b.name || a.ref !== b.ref || a.flat.length !== b.flat.length) return false;
  for (let i = 0; i < a.flat.length; i++) if (a.flat[i] !== b.flat[i]) return false;
  return true;
}

// A saved square and the answer to newsQuery() for it: the square as it is now, in short steps. The servers do not say
// which roads are gone. But they say how many there are, so it shows when that does not add up: then only the whole
// square helps. Throws on what is no such answer, and on one from a server that is behind: it knows less than is saved.
class News {
  constructor(tile, body, day) {
    this.old = tile;
    this.body = body;
    this.day = day;
    this.at = 0;
    this.tile = null;       // once step() has said true: the square to save, or null where nothing is new;
    this.same = true;       // whether its roads are the ones that are saved, for all that this app takes from them;
    this.whole = false;     // and whether the whole square has to be asked for
  }
  step() { return [this._hear, this._sort, this._join][this.at++].call(this); }
  _hear() {
    let reply = null;
    try { reply = JSON.parse(this.body.toString('utf8')); } catch (e) { reply = null; }
    this.body = null;
    check(reply);
    const first = reply.elements[0], tags = first && first.type === 'count' && first.tags, total = tags ? Number(tags.ways) : NaN;
    this.base = timeOf(reply);
    if (!(total >= 0) || !this.base) throw new Error('not a map answer');
    if (this.base < this.old.base) throw new Error('older than what is saved');
    this.total = total;
    this.list = reply.elements.slice(1);
    if (this.list.length) return false;
    this.whole = total !== this.old.count;
    return true;
  }
  _sort() {
    const old = roadsIn(this.old), square = new Square(this.old.key, this.day);
    if (!old) throw new Error('not a saved square');
    square.add(this.list);
    const known = new Map(), changed = new Set();
    old.forEach((r) => { known.set(r.id, r); });
    this.list.forEach((e) => { if (e) changed.add(e.id); });
    this.list = null;
    let more = 0;
    changed.forEach((id) => { if (!known.has(id)) more++; });
    if (this.old.count + more !== this.total) { this.whole = true; return true; }
    const late = roadsIn(square.done()), again = new Set(late.map(r => r.id));
    this.same = late.every(r => alike(r, known.get(r.id)));
    changed.forEach((id) => { if (known.has(id) && !again.has(id)) this.same = false; });
    this.roads = old.filter(r => !changed.has(r.id)).concat(late);
    return false;
  }
  _join() {
    const square = new Square(this.old.key, this.day);
    this.roads.forEach(r => square.put(r));
    square.count = this.total;
    square.base = this.base;
    this.tile = square.done();
    this.roads = null;
    return true;
  }
}

module.exports = { ROADS, TIERS, SCALE, SLACK, keyOf, isKey, tierOf, boxOf, query, newsQuery, slim, open, Answer, News };
