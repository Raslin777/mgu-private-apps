'use strict';
// What the app knows and does between the pictures: where the car is, which roads lie round it, what Waze reports
// there, where the driver wants to go, and which request goes out next. The pages only show what this holds.
//
// Where the car is stays in here. It is never logged and never part of an error. What leaves the head unit: the names
// of the map squares round the car, to the OpenStreetMap servers; and to the Waze API a box of some kilometres round
// the car. Only a route request says exactly where the car is and where it wants to go.
const path = require('path');
const geo = require('./geo');
const osm = require('./osm');
const net = require('./net');
const { Position } = require('./position');
const { MapStore } = require('./mapstore');
const { MapFetch } = require('./mapfetch');
const { Roads, prepare } = require('./roads');
const { Route } = require('./route');
const { order, next } = require('./ahead');
const { pointAt } = require('./line');
const { Mover } = require('./mover');
const { STEPS, autoStep, Camera } = require('./camera');
const { wanted } = require('./mapview');
const waze = require('./waze');
const { Plan } = require('./plan');
const { Usage } = require('./usage');
const { KeyStore } = require('./keystore');
const { Places } = require('./places');
const { Demo } = require('./demo');

const SERVICES = [
  ['Positioning', 'de.bmw.infotainment.navigation.positioning.Positioning', 'Main_Instance', ['currentLocation', 'rawPositionData']],
  ['PositioningCAN', 'de.bmw.infotainment.navigation.PositioningCAN', '1', ['statusGpsPosition', 'statusGpsPositionExtension']],
  ['GPSData', 'de.bmw.infotainment.GPSData', '1', ['GPSPositionCAN', 'GPSPositionExtendedCAN']],
];
const SPEED = 'de.bmw.infotainment.vehicle.Vehicle2';

const SHOWN_MS = 3000;         // without a picture for this long the app is not on the screen
const LOST_MS = 15000;         // without a position for this long the map says so
const SPEED_MS = 10000;        // a speed older than this is not the car's any more
const FAR = 80000;             // metres from the fixed point after which a new one is taken: flat stays true enough
const WORK_MS = 1000;
const NEAR = 1800;             // metres round the car for which every street is held
const WIDE = 9000;             // and the main roads
const SQUARES = 10;            // squares held ready at most, beside those that are wanted: a big city's take 10 MB each
const PARKED_KMH = 8;          // above this the car drives, and typing is locked
const OFF_MS = 4000;           // the car drives this long before a simulated drive ends: one wrong speed does not end it
const STALE_MS = 30 * 60000;   // reports older than this come off the map
const JAMS_MS = 15 * 60000;    // and traffic after this, unless it is asked for more seldom
const REFRESH_MS = 5 * 60000;  // a route's times are asked for again after this
const CHOSEN_MS = 25000;       // how long a tapped alert stays in front
const LEFT = 500;              // metres from where the car arrived after which the trip is over and its card goes
const MOST = 200;              // reports, or stretches of traffic, in one answer: the API gives no more, and does not say which it left out
const TIGHT = 0.7, TIGHTEST = 0.3;   // how much smaller the area gets then: about half as many reports lie in it
const VIEWS = ['tilt', 'flat', 'north'];
const SIMULATED = 'This is the simulated drive. Switch it off in Settings.';
// Why no new route comes for a car that has left its own, by the state of the requests.
const STUCK = { nokey: 'It needs your API key.', badkey: 'The API key was refused.', limit: 'The request limit is reached.', offline: 'No internet to get a new one.',
  busy: 'OpenWeb Ninja does not answer.' };
// Where the key is tried when the car's place is not known yet: a public place, the middle of Chicago.
const ELSEWHERE = [-87.6298, 41.8781];

function clamp(v, low, high) { return Math.max(low, Math.min(high, v)); }
// The squares of a size that lie within `metres` of a place, its own first.
function around(tier, place, metres) {
  const north = metres / geo.NORTH, east = metres / (geo.EAST * Math.cos(place[1] * Math.PI / 180)), out = [];
  [0, -1, 1].forEach(i => [0, -1, 1].forEach(j => {
    const key = osm.keyOf(tier, [place[0] + j * east, place[1] + i * north]);
    if (out.indexOf(key) < 0) out.push(key);
  }));
  return out;
}
function boxOf(pts) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  pts.forEach(p => { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); });
  return b;
}

// A traffic line as the map draws it.
function laid(j, pts) { return { id: j.id, level: j.level, closed: j.closed, pts, box: boxOf(pts), expires: j.expires }; }

// A smaller query says nothing about places it did not cover. A saturated
// response may omit reports anywhere. Keep just one generation of omissions,
// with their original age, and always let a complete local answer remove them.
function mergeCoverage(list, previous, until, now, box, bounds) {
  if (!previous.length || until <= now) return list;
  const seen = new Set(list.map(r => r.id));
  const retained = previous.filter(r => {
    if (r.expires !== undefined || seen.has(r.id)) return false;
    if (!box) return true;
    const b = bounds(r);
    return b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3];
  });
  return list.concat(retained.map(r => Object.assign({}, r, { expires: until })));
}

function unexpired(list, now) {
  return list.some(r => r.expires <= now) ? list.filter(r => r.expires === undefined || r.expires > now) : list;
}

// Whether a place and the badge that stands over it can be seen: whole, and not under a card. spare: px more on all sides.
function inSight(cam, at, area, keep, spare) {
  if (!cam.to(at[0], at[1])) return false;
  const side = 24 + spare, x0 = cam.x - side, x1 = cam.x + side, y0 = cam.y - 52 - spare, y1 = cam.y + spare;
  if (x0 < area.x || x1 > area.x + area.w || y0 < area.y || y1 > area.y + area.h) return false;
  return !keep.some(k => x1 > k.x && x0 < k.x + k.w && y1 > k.y && y0 < k.y + k.h);
}

// How soon a square comes into the picture, in metres to drive: what lies ahead first, what lies behind last. The main
// roads of the large squares are seen from further away than the streets of the small ones.
function until(key, place, dir) {
  const box = osm.boxOf(key), east = (clamp(place[0], box[1], box[3]) - place[0]) * geo.EAST * Math.cos(place[1] * Math.PI / 180);
  const north = (clamp(place[1], box[0], box[2]) - place[1]) * geo.NORTH, far = Math.sqrt(east * east + north * north);
  const ahead = dir && far > 0 ? (east * dir[0] + north * dir[1]) / far : 0;
  return far * (ahead > 0 ? 2.5 - 1.5 * ahead : 2.5 - 5.5 * ahead) - (osm.tierOf(key) === 'n' ? 1200 : 4000);
}

class World {
  // o: dataDir, version, get(key) and set(key, value) of the settings, signals (the kit's), log, and for tests: now, net, deps
  constructor(o) {
    this.now = o.now || Date.now;
    this.setting = o.get;
    this.save = o.set || (() => {});
    this.signals = o.signals || null;
    this.log = o.log || { info() {}, warn() {} };
    const dir = o.dataDir, web = o.net || net;
    this.uplink = { at: -1e9, lease: null };
    this.offset = 0;                                     // minutes the local day lies from UTC's, as the longitude says
    const lease = () => {
      // Asked several times a second; the file is read every two seconds.
      const t = this.now();
      if (t - this.uplink.at >= 2000 || t < this.uplink.at) this.uplink = { at: t, lease: web.readLease(dir) };
      return this.uplink.lease;
    };
    this.lease = lease;
    this.store = new MapStore(path.join(dir, 'map'), o.deps);
    this.fetch = new MapFetch(this.store, {
      allowed: () => this.active() && !this.demo && this.setting('download') !== false,
      readLease: lease, get: web.get, now: this.now, version: o.version, fresh: (key) => { this.anew[key] = true; },
    });
    this.keys = new KeyStore(path.join(dir, 'waze.key'), o.deps);
    this.places = new Places(path.join(dir, 'places.json'), o.deps);
    this.usage = new Usage(path.join(dir, 'usage.json'), Object.assign({ now: this.now, zone: () => this.offset }, o.deps));
    this.plan = new Plan({
      now: this.now, usage: this.usage,
      gap: () => clamp(Number(this.setting('gap')) || 60, 30, 600) * 1000,
      limit: () => Math.max(0, Number(this.setting('limit')) || 0),
    });
    this.waze = new waze.Waze({ get: web.get, readLease: lease, key: () => this.keys.get(), now: this.now, version: o.version });
    this.position = new Position({ offered: name => (this.subs[name] ? this.subs[name].available : null) });
    this.subs = {};
    this.stopped = false;
    this.shownAt = -1e9;
    this.shown = false;
    this.said = {};
    this.speed = { kmh: null, at: -1e9 };
    this.zoom = { auto: true, step: 1 };     // as the speed or the driver sets it
    this.step = 1;                           // as it is: further out while a picked alert would else not be seen
    this.fit = true;                         // that is, unless the driver zooms by hand after picking it
    this.away = null;                        // a picked alert that is not in the picture
    this.probe = new Camera();
    this.k = STEPS[1];
    this.keyState = this.keys.get() ? 'saved' : 'none';
    this.keyText = '';
    this.look = { state: 'idle', text: '', results: [] };
    this.trip = null;
    this.trips = 0;
    this.pressed = null;
    this.demo = null;
    this._clear();
  }

  // Everything that belongs to one drive: the real one or a simulated one.
  _clear() {
    this.origin = this.local = this.here = null;
    this.seenAt = -1e9;
    this.street = null;
    this.streetAt = -1e9;
    this.alerts = [];
    this.jams = [];
    this.alertsAt = this.jamsAt = -1e9;
    this.asked = null;                       // the area the alerts are of, as asked for
    this.clear = 0;                          // metres of the driver's way that they cover
    this.skew = 0;
    this.tight = { alerts: 1, jams: 1 };     // how much smaller an area is asked about than usual
    this.items = [];
    this.next = null;
    this.chosen = null;
    this._ground();
  }
  // What lies round one fixed point.
  _ground() {
    this.at = this.car = null;
    this.fixKey = '';
    this.mover = new Mover();
    this.shift = [0, 0];
    this.roads = new Roads();
    this.coming = null;                      // a square on its way from the disk to the map
    this.anew = {};                          // squares whose roads have changed since they were taken from the disk
    this.wanted = [];
    this.bad = {};
    this.badAt = this.now();
    this.match = this.onward = null;
    // The number goes on: a map that has drawn number 1 would else take the first of another drive for the same.
    this.picked = { list: [], version: this.picked ? this.picked.version + 1 : 0, want: null, from: -1 };
    this.pickedAt = -1e9;
    this.workAt = this.sortAt = this.onwardAt = -1e9;
  }

  // ---- the car's services ----
  open() {
    if (!this.signals || !this.signals.watch) return;
    const quiet = { info() {}, warn: m => this.log.warn(m) };
    const watch = (name, iface, instance, handlers, opts) => Promise.resolve(this.signals.watch(iface, instance, handlers, quiet, opts))
      .then((sub) => {
        if (sub && !this.stopped) this.subs[name] = sub;
      }).catch(() => {});
    SERVICES.forEach(([name, iface, instance, members]) => {
      const handlers = {};
      members.forEach((m) => { handlers[m] = (v) => { if (!this.stopped) this.position.note(name, m, v, this.now()); }; });
      watch(name, iface, instance, handlers);
    });
    watch('Vehicle2', SPEED, '1', { statusCarSpeed2: (v) => {
      const raw = v && v.speedVehicleCentreOfGravity;
      if (typeof raw === 'number' && isFinite(raw) && raw !== 65535) this.speed = { kmh: Math.max(0, raw * 0.015625), at: this.now() };
    } }, { pollMs: 2000 });
  }
  stop() {
    this.stopped = true;
    this.fetch.stop();
    if (this.call) this.call.abort();
    if (this.usage.flush) this.usage.flush();
    // The car's services are left open. The kit goes on asking them until the process ends, a moment from now, and a
    // closed one may throw then: an error nobody catches, after which the platform wipes the app's data.
  }
  // A line in the app's log when something changed. Never a place, a name or a key.
  _say(what, text) {
    if (this.said[what] === text) return;
    this.said[what] = text;
    this.log.info('live-gps ' + what + ': ' + text);
  }

  // The speed the app shows, and that of the real car, which a simulated drive does not change: the car's own, else how
  // fast its position moves. Null where neither is known.
  kmh(now) { return this.demo ? this.demo.kmh : this.carKmh(now); }
  carKmh(now) {
    if (now - this.speed.at <= SPEED_MS) return this.speed.kmh;
    const here = this.demo ? this.position.best(now) : this.here;
    return here && here.speed !== null ? here.speed * 3.6 : null;
  }
  driving(now) { const v = this.carKmh(now); return v !== null && v > PARKED_KMH; }
  typing(now) { return this.setting('typing') === true || !this.driving(now); }

  // Background mode shares this world's position, report cache and quota.
  active() {
    return !this.stopped && (this.shown || (this.setting('background') === true &&
      !this.demo && !!this.keys.get()));
  }

  // ---- four times a second ----
  tick() {
    if (this.stopped) return;
    const now = this.now();
    this.shown = now - this.shownAt <= SHOWN_MS && now >= this.shownAt - 1000;
    this._demo(now);
    this._fix(now);
    if (!this.active()) return;
    if (now - this.workAt >= WORK_MS || now < this.workAt) { this.workAt = now; this._squares(); this._stand(now); }
    this._load(now);
    this._road(now);
    this._route(now);
    if (now - this.sortAt >= WORK_MS || now < this.sortAt) this._sort(now);
    this._requests(now);
    this._say('map', this.demo ? 'simulated drive' : this.fetch.state + ', ' + this.roads.keys().length + ' squares in use');
    if (this.fetch.checked + this.fetch.renewed) this._say('saved map', this.fetch.checked + ' squares the same, ' + this.fetch.renewed + ' renewed');
    this._say('waze', this._waze(now).state);
  }

  _demo(now) {
    // It ends by itself when the real car drives off: nobody should steer by an invented road.
    if (!this.demo || !this.driving(now)) this.stillAt = now;
    else if (now - this.stillAt > OFF_MS) this.save('simulate', false);
    const on = this.setting('simulate') === true;
    if (on === !!this.demo) {
      if (on && this.demo.again) { this.demo.again = false; this.trip = this.demo.trip(this.local); }
      return;
    }
    this._clear();
    this.trip = null;
    if (this.pressed && this.pressed.kind !== 'test') this.pressed = null;      // a key is tried in either
    this.look = { state: 'idle', text: '', results: [] };
    this.demo = on ? new Demo(now) : null;
    if (!on) return;
    this._settle(this.demo.place);
    this.roads.put('demo', prepare(this.demo.ways, this.local));
    this.trip = this.demo.trip(this.local);
  }

  // A new fixed point, about every 80 km. What is known stays: it is laid out again round the new one.
  _settle(place) {
    const trip = this.trip, old = this.origin && geo.unflat(this.origin);
    this._ground();
    this.origin = place;
    this.local = geo.flat(place);
    this.alerts.forEach((a) => { a.at2 = this.local(a.place); a.flowOf = -1; });
    if (old) this.jams = this.jams.map(j => laid(j, j.pts.map(p => this.local(old(p)))));
    if (trip && trip.places) trip.route = new Route({ pts: trip.places.map(this.local), metres: trip.all.metres, seconds: trip.all.seconds });
  }

  _fix(now) {
    const best = this.demo ? this.demo.step(now) : this.position.best(now);
    if (!best) {
      if (this.here && now - this.seenAt > LOST_MS) { this.here = this.car = null; this._say('position', 'none'); }
      return;
    }
    if (!this.demo) this.offset = Math.round(best.lon / 15) * 60;
    const place = [best.lon, best.lat], dir = best.heading === null ? null : [Math.cos(best.heading), Math.sin(best.heading)];
    if (!this.origin || geo.apart(this.origin, place) > FAR) this._settle(place);
    this.seenAt = now;
    this.fixAt = best.at;
    this.at = this.local(place);
    this.here = { place, dir: dir || (this.here ? this.here.dir : null), speed: best.speed };
    const key = best.at + ':' + place[0] + ':' + place[1];
    if (key !== this.fixKey) { this.fixKey = key; this.mover.set(this.at[0], this.at[1], dir, now); }
    this._say('position', best.source || 'simulated');
  }
  _stand(now) {
    if (this.driving(now) || !this.here) this.stoodAt = null;
    else if (!this.stoodAt) this.stoodAt = now;
  }

  // Which squares are needed: the car's own, those round it, those it heads for.
  _squares() {
    if (!this.here || this.demo) return;
    const p = this.here.place, d = this.here.dir, out = [];
    // Next to the date line and the poles some of the places lie on no square.
    const add = keys => keys.forEach((k) => { if (osm.isKey(k) && out.indexOf(k) < 0) out.push(k); });
    add([osm.keyOf('n', p), osm.keyOf('w', p)]);
    add(around('n', p, NEAR));
    add(around('w', p, WIDE));
    if (d) { add(around('n', geo.moved(p, d, 4000), 700)); add(around('w', geo.moved(p, d, 14000), 1500)); }
    // After the car's own two, those it comes to first: a busy server can take a minute for each.
    const soon = {};
    out.forEach((k, i) => { soon[k] = i < 2 ? i - 1e9 : until(k, p, d); });
    this.wanted = out.sort((a, b) => soon[a] - soon[b]);
    this.store.centre = p;
    this.fetch.tick(this.wanted);
  }
  // One square at a time from the disk to the map, in three steps with pictures in between: the main roads of a big city
  // hold up the processor for a third of a second. The first two squares come at once, there is nothing to see before.
  _load(now) {
    if (!this.origin || this.demo) return;
    if (now - this.badAt > 60000) { this.bad = {}; this.badAt = now; }
    for (let left = this.roads.keys().length < 2 ? 3 : 1; left > 0; left--) this._step();
  }
  _step() {
    const c = this.coming;
    if (c && c.roads) { this.coming = null; this.roads.put(c.key, c.roads); return; }
    if (c) { c.roads = prepare(c.ways, this.local); c.ways = null; return; }
    const have = this.roads.keys(), key = this.wanted.filter(k => (have.indexOf(k) < 0 || this.anew[k]) && !this.bad[k] && this.store.has(k))[0];
    if (key) {
      delete this.anew[key];
      const tile = this.store.load(key);
      if (tile) this.coming = { key, ways: tile.ways, roads: null };
      else if (this.store.has(key)) this.bad[key] = true;            // else it was damaged and is gone: it is fetched again
    } else if (have.length > SQUARES) {
      const old = have.filter(k => this.wanted.indexOf(k) < 0)[0];
      if (old) this.roads.drop(old);
    }
  }

  // The road the car is on, its name, and how it goes on.
  _road(now) {
    if (!this.here) { this.match = this.onward = null; return; }
    this.match = this.roads.match(this.at, this.here.dir, this.match);
    const road = this.match && this.match.road;
    if (road && (road.name || road.ref)) { this.street = { name: road.name, ref: road.ref }; this.streetAt = now; }
    else if (now - this.streetAt > 4000) this.street = null;
    if (now - this.onwardAt >= WORK_MS || now < this.onwardAt) {
      this.onwardAt = now;
      this.onward = this.match && this.here.dir ? this.roads.ahead(this.match, clamp((this.kmh(now) || 0) * 130, 4000, 14000)) : null;
    }
  }

  // ---- the route ----
  _route(now) {
    const t = this.trip;
    if (!t || !t.route || !this.here) return;
    if (t.state === 'done') { if (geo.apart(this.here.place, t.ended) > LEFT) this.endTrip(); return; }
    const r = t.route.update(this.at, now);
    t.s = r.s; t.metres = r.metres; t.seconds = r.seconds;
    if (r.done) { t.state = 'done'; t.ended = this.here.place; } else t.state = r.off ? 'off' : 'on';
  }
  _routeNeed(now) {
    const t = this.trip;
    if (!t || t.state === 'done' || t.state === 'failed') return '';
    if (!t.route) return 'new';
    return t.state === 'off' ? 'off' : now - t.askedAt > REFRESH_MS ? 'old' : '';
  }
  go(place) {
    this.trip = { id: ++this.trips, name: place.name || place.address || 'Destination', address: place.address || '', place: place.place,
      state: 'asking', text: '', route: null, places: null, all: null, s: 0, metres: null, seconds: null, askedAt: this.now() };
    this.places.add({ name: place.name, address: place.address, place: place.place });
    this._press({ kind: 'route' });
  }
  // Takes the place of what still waited to go out. That one will never be answered, so its page must not wait for it.
  _press(p) {
    const was = this.pressed;
    this.pressed = p;
    if (!was || was.kind === p.kind) return;
    if (was.kind === 'search') this.look = { state: 'idle', text: '', results: [] };
    else if (was.kind === 'test') { this.keyState = 'saved'; this.keyText = ''; }
  }
  endTrip() { this.trip = null; if (this.pressed && this.pressed.kind === 'route') this.pressed = null; }

  // ---- the reports ----
  // Seconds since a report was made, by the server's clock: the head unit's may be wrong.
  _age(at, now) { return typeof at === 'number' ? Math.max(0, (now + this.skew - at) / 1000) : null; }
  _sort(now) {
    this.sortAt = now;
    if (this.demo) { const d = this.demo; this.alerts = d.alerts(this.local, now); this.jams = d.jams(this.local); this.alertsAt = this.jamsAt = now; }
    if (now - this.alertsAt > STALE_MS && this.alerts.length) this.alerts = [];
    this.alerts = unexpired(this.alerts, now);
    this.jams = unexpired(this.jams, now);
    const traffic = this.demo || this.setting('traffic') !== false;
    if (this.jams.length && (!traffic || now - this.jamsAt > clamp(this._due() * 1500, JAMS_MS, STALE_MS))) this.jams = [];
    if (this.chosen && now - this.chosenAt > CHOSEN_MS) this.chosen = null;
    // What can be said about the way ahead falls at once. It rises in steps only: the number would else jump about.
    const known = this._known();
    if (known < this.clear || known > this.clear + 2500) this.clear = known;
    if (!this.here) { this.items = []; this.next = null; return; }
    const t = this.trip, route = t && t.route && t.state === 'on' ? { line: t.route.line, s: t.s } : null;
    // One for the other side of the driver's road is shown as such, and never in place of one that is for the driver.
    // Most say which side they are for. For the others the map has to do: which way the traffic runs next to them.
    this.alerts.forEach((a) => { if (!a.way && a.flowOf !== this.roads.version) { a.flowOf = this.roads.version; a.flow = this.roads.flow(a.at2); } });
    // On a route only what lies along it is on the way: the road the car is on may go on past the turn.
    const list = order(this.alerts, { at: this.at, dir: this.here.dir, road: route ? null : this.onward, route });
    this.alerts.forEach((a) => { a.other = false; });
    list.forEach((o) => { o.alert.other = o.on === 'other'; });
    const item = o => ({ id: o.alert.id, kind: o.alert.kind, title: o.alert.title, metres: o.metres, on: o.on, street: o.alert.street, city: o.alert.city,
      age: this._age(o.alert.at, now), up: o.alert.up || 0 });
    this.items = list.map(item);
    const first = next(list, clamp((this.kmh(now) || 0) * 120, 4000, 16000));
    this.next = first ? this.items[list.indexOf(first)] : null;
  }
  choose(id) { this.chosen = id; this.chosenAt = this.now(); this.fit = true; }
  // Metres along the driver's way for which the last answer says what lies there: within the area that was asked about,
  // and as far as the way is known. Beyond that nobody can say that there is nothing.
  _known() {
    const b = this.asked, t = this.trip, on = t && t.route && t.state === 'on';
    if (this.demo) return 16000;
    const line = on ? t.route.line : this.onward && this.onward.line, from = on ? t.s : 0;
    if (!b || !this.here || !line) return 0;
    const most = Math.min(16000, line.length - from), low = this.local([b.west, b.south]), high = this.local([b.east, b.north]);
    for (let s = 0; s < most; s += 250) {
      const p = pointAt(line, from + s);
      if (!(p[0] > low[0] && p[1] > low[1] && p[0] < high[0] && p[1] < high[1])) return Math.max(0, s - 250);
    }
    return Math.max(0, most);
  }

  // ---- requests to the Waze API ----
  _online() { return !!this.lease(); }
  _requests(now) {
    if (this.call) return;
    const has = !!this.keys.get();
    if (this.pressed) {
      if (has && this.plan.hold() > 0) return;      // two requests never go out within three seconds
      const p = this.pressed, why = !has ? 'Type your API key first.' : this.demo && p.kind !== 'test' ? SIMULATED : this.plan.may(p.kind);
      this.pressed = null;
      if (!why) { this._send(p.kind, p); return; }
      this._refused(p, why);
    }
    if (this.demo) return;
    const kind = this.plan.due({ shown: this.active(), key: has, online: this._online(), place: this.here ? this.here.place : null, traffic: this.setting('traffic') !== false,
      route: this._routeNeed(now), still: this.stoodAt ? now - this.stoodAt : 0 });
    if (kind) this._send(kind, { kind });
  }
  // A request the driver asked for that may not go out now.
  _refused(p, why) {
    if (p.kind === 'search') this.look = { state: 'failed', text: why, results: [] };
    else if (p.kind === 'test') { this.keyState = 'failed'; this.keyText = why; }
    else if (this.trip) { this.trip.text = why; if (this.demo) this.trip.state = 'failed'; }   // else the route is asked for at the next turn
  }
  _box(now, kind) { return waze.boxAround(this.here.place, this.here.dir, clamp(8000 + (this.kmh(now) || 0) * 50, 8000, 15000) * this.tight[kind]); }
  // In a big city there is more round the car than one answer holds. Then a smaller area is asked about, so that nothing
  // near the car is missing. It grows again where there is less.
  _fit(kind, json) {
    const n = json && Array.isArray(json.data) ? json.data.length : 0, tight = this.tight[kind];
    const full = n >= MOST - 5;
    if (full) this.tight[kind] = Math.max(TIGHTEST, tight * TIGHT);
    else if (n < MOST * 0.45) this.tight[kind] = Math.min(1, tight / TIGHT);
    return full;
  }
  _send(kind, p) {
    const now = this.now(), here = this.demo ? null : this.here, trip = this.trip;
    let url, use;
    if (kind === 'alerts' || kind === 'test') {
      const box = here ? this._box(now, 'alerts') : waze.boxAround(ELSEWHERE, null, 1500);
      url = waze.alertsUrl(box, here ? MOST : 1);
      use = (json, info) => {
        if (!here) return;
        const full = this._fit('alerts', json);
        this._alerts(waze.readAlerts(json, info.server || this.now() + this.skew), full ? null : box);
      };
    } else if (kind === 'jams') {
      const box = this._box(now, 'jams');
      url = waze.jamsUrl(box, MOST);
      use = (json) => { this._jams(waze.readJams(json), this._fit('jams', json) ? null : box); };
    } else if (kind === 'search') {
      url = waze.searchUrl(p.text, here ? here.place : null);
      use = (json) => {
        const found = waze.readPlaces(json).slice(0, 20);
        this.look = { state: found.length ? 'found' : 'nothing', text: '', results: found };
      };
    } else {
      if (!trip || !here) return;
      const from = here.place;
      trip.askedAt = now;
      if (trip.state === 'failed') trip.state = 'asking';
      url = waze.routeUrl(from, trip.place);
      use = json => this._routes(trip.id, waze.readRoutes(json, from, trip.place));
    }
    if (kind === 'search') this.look = { state: 'asking', text: '', results: [] };
    if (kind === 'test') { this.keyState = 'testing'; this.keyText = ''; }
    this.plan.sent(kind);
    const demo = this.demo;
    this.call = this.waze.ask(kind === 'test' ? 'alerts' : kind, url, (error, json, info) => {
      this.call = null;
      if (this.stopped) return;
      const server = info && info.server;
      if (server) { this.skew = server - this.now(); this.usage.clock(server); }
      let bad = error || null;
      if (!bad && (kind === 'test' || demo === this.demo)) try { use(json, info || {}); } catch (e) { bad = { why: 'answer', text: 'The answer was not in the form expected.', wait: 0 }; }
      this.plan.ended(kind, bad);
      this._heard(kind, bad, trip);
    });
  }
  _heard(kind, bad, trip) {
    const text = bad ? bad.text || 'No answer.' : '';
    // Any answer that is not a refusal of the key shows that the key works.
    if (!bad) { this.keyState = 'works'; this.keyText = ''; }
    else if (bad.why === 'key') { this.keyState = 'refused'; this.keyText = text; }
    else if (kind === 'test') { this.keyState = 'failed'; this.keyText = text; }
    if (!bad) return;
    this._say('last error', kind + ' ' + bad.why + (bad.status ? ' ' + bad.status : ''));
    if (kind === 'search' && !this.demo) this.look = { state: 'failed', text, results: [] };
    if (kind === 'route' && trip && trip === this.trip && !trip.route) {
      trip.text = text;
      if (bad.why === 'request' || bad.why === 'answer') trip.state = 'failed';
    }
  }
  // box: the area they are of. Null where the answer was full: some may be missing in it.
  _alerts(list, box) {
    if (!this.local) return;
    list.forEach((a) => { a.at2 = this.local(a.place); });
    const now = this.now(), area = box && [box.west, box.south, box.east, box.north];
    this.alerts = mergeCoverage(list, this.alerts, this.alertsAt + this.reportLifetime(), now, area,
      a => [a.place[0], a.place[1], a.place[0], a.place[1]]);
    this.asked = box;
    this.alertsAt = now;
    this.sortAt = -1e9;
  }
  _jams(list, box) {
    if (!this.local) return;
    // A line across half the country is none that a car can be in: one wrong point would draw it over the whole map.
    const fresh = list.map(j => laid(j, j.pts.map(this.local))).filter(j => j.box[2] - j.box[0] <= FAR && j.box[3] - j.box[1] <= FAR);
    const now = this.now(), area = box && this.local([box.west, box.south]).concat(this.local([box.east, box.north]));
    this.jams = mergeCoverage(fresh, this.jams, this.jamsAt + this.reportLifetime(), now, area, j => j.box);
    this.jamsAt = now;
  }
  _routes(id, list) {
    const t = this.trip;
    if (!t || t.id !== id) return;                       // the driver has chosen another place since
    const best = list.filter(r => r.pts.length > 1)[0];
    if (!best) { if (!t.route) { t.state = 'failed'; t.text = 'No route came back for this place.'; } return; }
    t.places = best.pts;
    t.all = { metres: best.metres, seconds: best.seconds };
    t.route = new Route({ pts: best.pts.map(this.local), metres: best.metres, seconds: best.seconds });
    t.state = 'on';
    t.text = '';
    this._route(this.now());
  }

  // ---- what the driver presses ----
  search(text) {
    const words = String(text || '').trim();
    if (!words) return;
    this._press({ kind: 'search', text: words });
    this.look = { state: 'asking', text: '', results: [] };
  }
  saveKey(text) {
    const why = this.keys.set(text);
    if (why) return why;
    this.plan.keyChanged();
    this.testKey();
    return '';
  }
  testKey() {
    if (!this.keys.get()) return;
    this._press({ kind: 'test' });
    this.keyState = 'testing';
    this.keyText = '';
  }
  // '' or, when the file with the key could not be removed, a sentence that says so.
  removeKey() {
    const why = this.keys.clear();
    this.plan.keyChanged();
    if (this.pressed && this.pressed.kind === 'test') this.pressed = null;
    this.keyState = 'none';
    this.keyText = '';
    // Without the reports nothing may say how old they are, or that there are none.
    if (!this.demo) { this.alerts = []; this.jams = []; this.alertsAt = this.jamsAt = this.sortAt = -1e9; this.asked = null; }
    return why;
  }
  zoomBy(d) { this.zoom = { auto: false, step: clamp(this.step + d, 0, STEPS.length - 1) }; this.fit = false; }
  zoomAuto() { this.zoom.auto = this.fit = true; }
  mode() { const m = this.setting('view'); return VIEWS.indexOf(m) >= 0 ? m : 'tilt'; }
  nextView() { this.save('view', VIEWS[(VIEWS.indexOf(this.mode()) + 1) % VIEWS.length]); }

  // ---- what the pages show ----
  // One picture of the map. t: a steady clock in ms, dt: ms since the last picture, cam: the camera, area: where it draws.
  // keep: the places under cards, as drawn last.
  scene(now, dt, cam, area, smooth, keep) {
    this.shownAt = now;
    const kmh = this.kmh(now), mode = this.mode();
    if (this.zoom.auto) this.zoom.step = autoStep(kmh || 0, this.zoom.step);
    this._show(mode, area, keep || []);
    const to = STEPS[this.step];
    this.k = smooth ? this.k * Math.pow(to / this.k, 1 - Math.exp(-dt / 450)) : to;
    cam.set(mode, this.k, area);
    const m = this.here ? this.mover.step(now, dt, (kmh || 0) / 3.6) : null;
    if (m) {
      // The car is shown on the road it is on. Its own place may lie some metres beside it.
      const on = this.match, off = on && on.apart < 18 ? [on.place[0] - this.at[0], on.place[1] - this.at[1]] : [0, 0], part = smooth ? 1 - Math.exp(-dt / 700) : 1;
      this.shift[0] += (off[0] - this.shift[0]) * part;
      this.shift[1] += (off[1] - this.shift[1]) * part;
      this.car = { at: [m.at[0] + this.shift[0], m.at[1] + this.shift[1]], sin: m.sin, cos: m.cos, kmh };
      cam.place(this.car);
      this._pick(now, cam, smooth);
    } else this.car = null;
    const t = this.trip;
    return {
      now, car: this.car, mode, roads: this.picked.list, version: this.picked.version, jams: this.jams,
      route: t && t.route && t.state !== 'done' ? { line: t.route.line, s: t.s } : null,
      target: t && this.local ? this.local(t.place) : null,
      alerts: this.alerts, chosen: this.chosen, away: this.away, smooth,
    };
  }
  // A picked alert is to be seen: the map goes out as far as that takes, and comes back in as the car gets near. One
  // that shows at no zoom, because it lies behind the car, is `away`.
  _show(mode, area, keep) {
    const from = this.zoom.step, was = this.step, id = this.chosen, a = id !== null && this.car ? this.alerts.filter(o => o.id === id)[0] : null;
    this.step = from;
    this.away = null;
    if (!a || !a.at2) return;
    for (let s = from; s < STEPS.length && (this.fit || s === from); s++) {
      this.probe.set(mode, STEPS[s], area).place(this.car);
      if (inSight(this.probe, a.at2, area, keep, s < was ? 30 : 0)) { this.step = s; return; }
    }
    this.away = a;
  }
  // The roads to draw: taken anew when the car has gone some way, looks further, or a square has come.
  _pick(now, cam, smooth) {
    const p = this.picked, want = wanted(p.want, cam, smooth);
    if (want === p.want && p.from === this.roads.version) return;
    if (p.want && now - this.pickedAt < 400 && now >= this.pickedAt) return;
    this.pickedAt = now;
    this.picked = { list: this.roads.pick(want.at, want.reach, want), version: p.version + 1, want, from: this.roads.version };
  }

  // Seconds within which the next reports should be here: with traffic, every other request is for them.
  reportLifetime() { return clamp(this._due() * 1000 + 60000, 300000, 900000); }
  _due() { return this.plan.every() / 1000 * (this.setting('traffic') === false ? 1 : 2) + 60; }
  _waze(now) {
    if (this.demo) return { state: 'ok', age: 0, due: 0, wait: null };
    const wait = this.plan.wait(), since = now - this.alertsAt, age = this.alertsAt > 0 && since <= STALE_MS ? since / 1000 : null, due = this._due();
    const out = state => ({ state, age, due, wait: typeof wait === 'number' ? Math.max(0, Math.round(wait / 1000)) : null });
    if (!this.keys.get()) return out('nokey');
    if (this.keyState === 'refused' || this.plan.why === 'key') return out('badkey');
    if (this.plan.why === 'limit') return out('limit');
    if (!this._online()) return out('offline');
    if (!this.here) return out('place');
    if (this.plan.why === 'busy' || this.plan.why === 'offline') return out('busy');
    return out(age === null ? 'asking' : 'ok');
  }
  _note() {
    if (this.demo) return null;
    if (!this.here) return { title: 'Waiting for the car\'s position', text: 'The map shows as soon as the head unit says where the car is.' };
    if (this.roads.keys().length) return null;
    if (this.setting('download') === false) return { title: 'No roads saved here', text: 'The map download is off. Switch it on in Settings.' };
    const text = { offline: 'No internet. The head unit needs a phone\'s hotspot or another connection.', busy: 'The map server is busy. The app asks again by itself.',
      full: 'There is no room left for the map on the head unit.' }[this.fetch.state];
    return { title: 'Getting the roads around you', text: text || 'This takes a few seconds. They are kept for the next drive.' };
  }
  _trip(now) {
    const t = this.trip;
    if (!t) return null;
    // Off the route a new one is asked for without a press. Where that cannot be, the driver has to know.
    const stuck = t.state === 'off' && !this.demo ? STUCK[this._waze(now).state] || '' : '';
    return { name: t.name, address: t.address, metres: t.metres, seconds: t.seconds, state: t.state, text: t.text || stuck };
  }
  hud(now) {
    const chosen = this.chosen === null ? null : this.items.filter(i => i.id === this.chosen)[0] || null;
    const own = this.here && !this.demo ? osm.keyOf('n', this.here.place) : '';
    const missing = own && this.roads.keys().indexOf(own) < 0 && !this.store.has(own), state = this.fetch.state;
    const roads = !missing ? '' : this.setting('download') === false ? 'off' : state === 'idle' ? 'loading' : state;
    return {
      units: this.setting('units') === 'km' ? 'km' : 'mi', kmh: this.kmh(now), street: this.street, mode: this.mode(),
      zoom: { auto: this.zoom.auto, step: this.step, steps: STEPS.length }, note: this._note(), next: this.next, chosen, items: this.items,
      clear: this.clear, trip: this._trip(now), waze: this._waze(now), roads, demo: !!this.demo,
    };
  }
  keyInfo(now) {
    return {
      has: !!this.keys.get(), masked: this.keys.masked(), typing: this.typing(now), state: this.keys.get() ? this.keyState : 'none', text: this.keyText,
      use: { month: this.usage.month(), today: this.usage.today(), limit: Math.max(0, Number(this.setting('limit')) || 0) },
      gap: clamp(Number(this.setting('gap')) || 60, 30, 600), waze: this.demo ? null : this._waze(now),
    };
  }
  goInfo(now) {
    const here = this.here, far = p => ({ name: p.name, address: p.address, place: p.place, metres: here && p.place ? geo.apart(here.place, p.place) : null });
    return {
      has: !!this.keys.get(), typing: this.typing(now), units: this.setting('units') === 'km' ? 'km' : 'mi', state: this.look.state, text: this.look.text,
      results: this.look.results.map(far), recent: this.places.list().map(far), trip: this._trip(now),
    };
  }
}
module.exports = { World, SERVICES, SPEED, around, VIEWS };
