'use strict';
// The live map of Crystal Deck Nav: where the car is, which roads lie round it
// and where BMW's route goes on. The renderer (crystal_nav_native.js) asks for
// one frame at a time.
//
// Listens only, but for one question to the head unit's own map service
// (nav_route.js). Where the car is stays in this file and in the names of the
// saved squares: it is never logged and never shown. Nothing starts before the
// theme is first used, and nothing at all while the map is off in the settings.
const Nav = require('./crystal_nav');
const osm = require('./nav_osm');
const packed = require('./packed');
const { Position } = require('./nav_position');
const { NavStore } = require('./nav_store');
const { NavFetch } = require('./nav_fetch');
const { NavRoute } = require('./nav_route');

const SERVICES = [
  ['Positioning', 'de.bmw.infotainment.navigation.positioning.Positioning', 'Main_Instance', ['currentLocation', 'rawPositionData']],
  ['PositioningCAN', 'de.bmw.infotainment.navigation.PositioningCAN', '1', ['statusGpsPosition', 'statusGpsPositionExtension']],
  ['GPSData', 'de.bmw.infotainment.GPSData', '1', ['GPSPositionCAN', 'GPSPositionExtendedCAN']],
];
const MAP_DATA = 'de.bmw.infotainment.navigation.mapdata.MapData';
const BUILD_MS = 2500;          // the renderer takes new geometry once a second at most
const LINE_MS = 1200;
const FAR = 150000;             // metres from the fixed point after which a new one is taken
const LOST_MS = 15000;          // without a position for this long the map says so
const WORK_MS = 1000;

const SLICE_MS = 2;             // of each picture, for making new roads
const SQUARES = 5;              // squares held ready. Four are the most that lie round the car.

function none() { return Nav.PARTS.reduce((o, k) => { o[k] = Nav.EMPTY; return o; }, { vertices: 0 }); }
function clock() { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }

class NavMap {
  constructor(o) {
    this.values = o.values;                       // the app's signal store
    this.mode = o.mode || (() => 'saved');        // off | saved | download
    this.signals = o.signals || null;             // the kit's SOME/IP calls
    this.now = o.now || Date.now;
    this.log = o.log || { info() {}, warn() {} };
    this.saved = o.saved || new NavStore(o.dataDir, o.deps);
    this.fetch = new NavFetch(this.saved, {
      allowed: () => this.used && this.mode() === 'download',
      readLease: o.readLease, get: o.get, now: this.now, version: o.version,
    });
    this.place = new Position({ offered: (name) => (this.subs[name] ? this.subs[name].available : null) });
    this.route = new NavRoute({ now: this.now, ask: (question, ms) => this._ask(question, ms) });
    this.subs = {};
    this.opening = false;
    this.used = false;        // the theme is on the panel
    this.stopped = false;
    this.origin = null;
    this.mover = new Nav.Mover();
    this.height = Nav.heightFor(0);
    this.tiles = new Map();   // squares laid out flat round the origin
    this.roads = null;        // { version, at, reach, have, parts }
    this.job = null;          // the next ones, while they are being made
    this.line = { version: 0, from: -1, part: Nav.EMPTY, on: false };
    this.lineAt = -1e9;
    this.version = 0;
    this.demo = null;
    this.workAt = -1e9;
    this.seenAt = -1e9;
    this.fixAt = null;
    this.car = null;
  }

  // The renderer says when the theme comes and goes. Without it nothing is held.
  use(on) {
    if (this.used === on) return;
    this.used = on;
    if (!on) { this.job = null; this.tiles.clear(); }
    // Themes or settings may have taken room since the last drive.
    else this.saved.check();
    this.workAt = -1e9;
    if (!on) this.fetch.tick([]);
  }

  _open() {
    if (this.opening || !this.signals || !this.signals.watch) return;
    this.opening = true;
    const watch = (name, iface, instance, handlers) => Promise.resolve(this.signals.watch(iface, instance, handlers, { info() {}, warn: (m) => this.log.warn(m) }))
      .then((sub) => {
        if (!sub) return;
        if (this.stopped) { if (sub.shutdown) sub.shutdown(); return; }
        this.subs[name] = sub;
      }).catch(() => {});
    SERVICES.forEach(([name, iface, instance, members]) => {
      const handlers = {};
      members.forEach((m) => { handlers[m] = (v) => { if (!this.stopped && this.mode() !== 'off') this.place.note(name, m, v, this.now()); }; });
      watch(name, iface, instance, handlers);
    });
    watch('MapData', MAP_DATA, 'Main_Instance', { mpp: (v) => { if (!this.stopped && this.mode() !== 'off') this.route.note(v); } });
  }

  _ask(question, ms) {
    const sub = this.subs.MapData;
    if (!sub || !sub.available || !sub.proxy || !this.signals.call) return null;
    try { return Promise.resolve(this.signals.call(sub.proxy, 'getDataAttributesForLinks', question, ms)); } catch (e) { return Promise.reject(e); }
  }

  _value(key) {
    const e = this.values && this.values.get(key);
    return e && e.valid !== false ? e.value : null;
  }

  // Squares within `metres` of a place, the car's own first.
  _squares(lon, lat, metres) {
    const a = metres / 110540, b = metres / (111320 * Math.cos(lat * Math.PI / 180)), out = [];
    [0, -1, 1].forEach((i) => [0, -1, 1].forEach((j) => {
      const key = osm.keyOf(lat + i * a, lon + j * b);
      if (out.indexOf(key) < 0) out.push(key);
    }));
    return out;
  }

  // About once a second: which squares are needed, the download, the route's shape.
  _work(best) {
    if (!best) return;
    const need = this._squares(best.lon, best.lat, Nav.reach(this.height) + 700);
    const wanted = need.slice();
    if (best.heading !== null) {
      // The square the car heads for, five kilometres on.
      const lat = best.lat + Math.sin(best.heading) * 5000 / 110540;
      const lon = best.lon + Math.cos(best.heading) * 5000 / (111320 * Math.cos(best.lat * Math.PI / 180));
      this._squares(lon, lat, 600).forEach((k) => { if (wanted.indexOf(k) < 0) wanted.push(k); });
    }
    this.saved.centre = need[0];
    this.need = need;
    this.fetch.tick(wanted);
    this.route.tick();
  }

  _tile(key) {
    if (this.tiles.has(key)) return this.tiles.get(key);
    const tile = this.saved.load(key);
    if (!tile) return null;
    const local = Nav.flat(this.origin);
    const ways = tile.ways.map((w) => ({ id: w.id, rank: w.rank, lanes: w.lanes, pts: w.pts.map(local) }));
    while (this.tiles.size >= SQUARES) this.tiles.delete(this.tiles.keys().next().value);
    this.tiles.set(key, ways);
    return ways;
  }

  // New roads when the car nears the edge of what is drawn, looks further than
  // before, or a square has arrived.
  _build(t, keys, ways, have) {
    if (this.job) return this._go(t);
    const reach = Nav.reach(this.height), r = this.roads, at = [this.car[0], this.car[1]];
    if (r && r.have === have) {
      const moved = Math.hypot(at[0] - r.at[0], at[1] - r.at[1]);
      if (moved + reach <= r.reach && r.reach < reach * 2.4) return;
    }
    if (r && t - r.builtAt < BUILD_MS) return;
    // One square read a picture, then the roads a slice at a time.
    const next = keys.filter((k) => !this.tiles.has(k))[0];
    if (next) { if (!this._tile(next)) this.tiles.set(next, []); return; }
    const wide = reach * 1.35 + 150;
    this.job = { work: new Nav.Job(ways(), at, wide), at: at, reach: wide, have: have };
  }

  _go(t) {
    const j = this.job;
    if (!j.work.step(SLICE_MS, clock)) return;
    this.job = null;
    this.roads = { version: ++this.version, builtAt: t, at: j.at, reach: j.reach, have: j.have, parts: j.work.parts };
  }

  _line(t, on, key, points) {
    const l = this.line;
    if ((l.on === on && l.from === key) || t - this.lineAt < LINE_MS) return;
    this.lineAt = t;
    this.line = { version: ++this.version, from: key, on: on, part: on ? Nav.route(points()) : Nav.EMPTY };
  }

  /**
   * One picture. t and dt in milliseconds, kmh the car's speed or null.
   * { car: [east, north, sin, cos] or null, height, note, roads, line, street }
   */
  frame(t, dt, speed) {
    // Anything but a plain speed counts as none. It would stay in every sum after it.
    const kmh = typeof speed === 'number' && isFinite(speed) ? Math.max(0, Math.min(speed, 360)) : null;
    const demo = this._value('source.demo') === true, mode = this.mode();
    const toward = Nav.heightFor(kmh);
    this.height += (toward - this.height) * (1 - Math.exp(-dt / 2600));
    if (demo) return this._demo(t, dt, kmh);
    if (this.demo) { this.demo = null; this.car = null; this.roads = this.job = null; this.line = { version: ++this.version, from: -1, part: Nav.EMPTY, on: false }; }
    if (mode === 'off') return this._nothing('off');
    this._open();
    const now = this.now(), best = this.place.best(now);
    if (now - this.workAt >= WORK_MS) { this.workAt = now; this._work(best); }
    if (!best) {
      if (!this.car || now - this.seenAt > LOST_MS) return this._nothing('place');
    } else {
      this.seenAt = now;
      const here = [best.lon, best.lat];
      let at = this.origin && Nav.flat(this.origin)(here);
      if (!at || Math.hypot(at[0], at[1]) > FAR) {
        this.origin = here;
        at = [0, 0];
        this.tiles.clear();
        this.mover = new Nav.Mover();
        this.roads = this.job = null;
        this.line.from = -1;
      }
      const key = best.at + ':' + best.lon + ':' + best.lat;
      const h = best.heading === null ? null : Math.PI / 2 - best.heading;
      if (key !== this.fixAt) { this.fixAt = key; this.mover.set(at[0], at[1], h, t); } else if (h !== null) this.mover.fix.h = h;
    }
    this.car = this.mover.step(t, dt, kmh === null ? 0 : kmh / 3.6);
    if (!this.car) return this._nothing('place');
    const need = this.need || [], have = need.filter((k) => this.saved.has(k));
    if (have.length) {
      this._build(t, have, () => {
        const seen = {}, all = [];
        // A road that crosses an edge is in both squares.
        have.forEach((k) => (this._tile(k) || []).forEach((w) => { if (w.id && seen[w.id]) return; seen[w.id] = true; all.push(w); }));
        return all;
      }, have.slice().sort().join('|'));
    } else if (this.roads && this.roads.have !== '') {
      this.roads = Object.assign({ version: ++this.version, builtAt: t, at: [this.car[0], this.car[1]], reach: 0, have: '' }, { parts: none() });
    }
    const guided = this._value('navigation.guided') === true;
    this._line(t, guided, guided ? this.route.version : -1, () => this.route.line(Nav.flat(this.origin)));
    const note = have.length ? '' : mode !== 'download' ? 'empty' : ['offline', 'busy', 'full'].indexOf(this.fetch.state) >= 0 ? this.fetch.state : 'loading';
    return this._out(note, this._value('navigation.street') || '');
  }

  _demo(t, dt, kmh) {
    if (!this.demo) {
      const data = JSON.parse(packed('crystal_nav_demo.wad').toString('utf8'));
      this.demo = new Nav.Demo(data);
      this.roads = this.job = null;
      this.line = { version: ++this.version, from: -1, part: Nav.EMPTY, on: false };
    }
    this.car = this.demo.step(dt, (kmh || 0) / 3.6);
    this._build(t, [], () => this.demo.ways, 'demo');
    this._line(t, true, 'demo', () => this.demo.line);
    return this._out('', 'Kennedy Expressway');
  }

  _nothing(note) {
    this.car = null;
    this.last = note;
    return { car: null, height: this.height, note: note, roads: this.roads, line: this.line, street: '' };
  }

  _out(note, street) {
    this.last = note;
    return { car: this.car, height: this.height, note: note, roads: this.roads, line: this.line, street: street };
  }

  // After an error: everything worked out so far goes. The saved roads stay.
  reset() {
    this.last = 'fault';
    this.roads = this.job = this.demo = this.car = this.origin = this.fixAt = null;
    this.tiles.clear();
    this.mover = new Nav.Mover();
    this.height = Nav.heightFor(0);
    this.line = { version: ++this.version, from: -1, part: Nav.EMPTY, on: false };
  }

  // For the Cockpit page and the memory count. Says nothing about where the car is.
  status() {
    const mode = this.mode(), words = { off: 'Off (settings)', place: 'Waiting for position', empty: 'No roads saved here', offline: 'No internet', loading: 'Getting roads', busy: 'Map server busy', full: 'No room left', fault: 'Problem, restarting' };
    const text = this.last === undefined ? '--' : this.last ? words[this.last]
      : this.demo ? 'Demo roads' : 'Live' + (this.line.on && this.line.part !== Nav.EMPTY ? ' + route' : '') + (mode === 'download' ? '' : ', saved roads');
    return { text: text, squares: this.used ? this.saved.count() : 0 };
  }

  bytes() {
    const p = this.roads ? this.roads.parts : none();
    return Nav.PARTS.map((k) => p[k]).concat(this.line.part).reduce((sum, g) => sum + Nav.bytes(g), 0);
  }

  stop() {
    this.stopped = true;
    this.fetch.stop();
    this.route.stop();
    Object.keys(this.subs).forEach((k) => { const s = this.subs[k]; if (s && s.shutdown) Promise.resolve().then(() => s.shutdown()).catch(() => {}); });
    this.subs = {};
  }
}
module.exports = { NavMap, SERVICES, MAP_DATA };
