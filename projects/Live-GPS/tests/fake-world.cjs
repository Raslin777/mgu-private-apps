'use strict';
// A made-up world for the tests: a clock, a car that drives, an invented town with one main road, and servers that
// answer from it. Nothing here touches the network. Runs on Node 8 too (tools/check-node8.cjs uses it).
const path = require('path');
const { URL } = require('url');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { World, SERVICES, SPEED } = require(path.join(app, 'world'));
const geo = require(path.join(app, 'geo'));
const { Camera } = require(path.join(app, 'camera'));
const { folder } = require('./temp.cjs');

const HOME = [20.02, 50.02];            // the main road runs north through it
const KEY = 'ak_TESTONLY0123456789abcdefXYZ';
const NOW = Date.UTC(2026, 5, 1, 12, 0, 0);
const API = 'api.openwebninja.com';

// A square of roads as the map server would send it: the main road, and a side street about every 200 m.
// edit(roads): what mappers have done to them since. Then the question for what is new is answered from that as well.
function mapAnswer(url, base, edit) {
  const text = decodeURIComponent(String(url).replace(/\+/g, ' ')), m = text.match(/\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)/);
  if (!m) throw new Error('no box in the question: ' + text.slice(0, 200));
  const s = +m[1], w = +m[2], n = +m[3], e = +m[4], elements = [];
  const way = (id, highway, name, ref, pts, oneway) => elements.push({ type: 'w', id, geometry: { type: 'LineString', coordinates: pts },
    tags: { highway, lanes: '2', area: '', name, ref, oneway: oneway || '', junction: '' } });
  if (w <= HOME[0] && e > HOME[0]) {
    for (let i = Math.floor(s * 100 + 1e-6); i < n * 100 - 1e-6; i++) way(1000 + i, 'primary', 'North Road', 'US 5', [[HOME[0], i / 100], [HOME[0], i / 100 + 0.005], [HOME[0], i / 100 + 0.01]]);
  }
  if (/residential/.test(text)) {
    for (let i = Math.ceil(s * 500 - 1e-6); i < n * 500 - 1e-6; i++) way(500000 + i * 100 + Math.round(w * 20), 'residential', 'Street ' + i % 100, '', [[w, i / 500], [Math.max(w, Math.min(e, HOME[0])), i / 500], [e, i / 500]]);
  }
  const now = edit ? edit(elements.slice()) : elements, news = /out count/.test(text) ? now.filter(e => elements.indexOf(e) < 0) : null;
  const list = news ? [{ type: 'count', id: 0, tags: { ways: String(now.length), total: String(now.length) } }].concat(news) : now;
  return Buffer.from(JSON.stringify({ version: 0.6, osm3s: { timestamp_osm_base: base || '' }, elements: list }));
}
// A place some metres north and east of another.
function beside(place, north, east) { return geo.moved(geo.moved(place, [0, 1], north), [1, 0], east); }

// o: settings, skew (how far the servers' clock is ahead), answer(entry) (an Error, a data list, or null for the
// made-up one), offline(), lost(), hidden(), fail (the map servers answer with an error), edit (see mapAnswer), and for
// another start of the app: dir (its data folder), now
function make(options) {
  const o = options || {}, dir = o.dir || folder('world'), t = { now: o.now || NOW };
  const settings = Object.assign({ view: 'tilt', units: 'mi', gap: 60, traffic: true, limit: 10000, download: true, typing: false, simulate: false }, o.settings);
  const log = [], asked = [], handlers = {}, car = { place: HOME.slice(), kmh: 0, dir: [0, 1] };
  const server = () => t.now + (o.skew || 0);
  function data(kind) {
    const at = (n, e) => { const p = beside(car.place, n, e); return { latitude: p[1], longitude: p[0] }; }, spot = (n, e) => { const p = beside(car.place, n, e); return { lat: p[1], lon: p[0] }; };
    if (/alerts$/.test(kind)) {
      return [
        Object.assign({ alert_id: 'a1', type: 'POLICE', subtype: 'POLICE_HIDING', street: 'North Road', city: 'Town', publish_datetime_utc: new Date(server() - 300000).toISOString(), num_thumbs_up: 4 }, at(900, 3)),
        Object.assign({ alert_id: 'a2', type: 'HAZARD', subtype: 'HAZARD_ON_ROAD_OBJECT', street: null, city: 'Town', publish_datetime_utc: new Date(server()).toISOString() }, at(-700, 0)),
        Object.assign({ alert_id: 'a3', type: 'ROAD_CLOSED', subtype: null, street: 'Street 3', city: 'Town' }, at(1200, 900)),
      ];
    }
    if (/jams$/.test(kind)) return [{ jam_id: 7, level: 3, speed_kmh: 12, length_meters: 400, delay_seconds: 60, street: 'North Road', line_coordinates: [spot(400, 0), spot(800, 0)] }];
    if (/driving/.test(kind)) return [{ route_name: 'North Road', length_meters: 3000, duration_seconds: 300, is_toll: false, is_fastest: true, route_coordinates: [0, 500, 1000, 1500, 2000, 2500, 3000].map(n => spot(n, 0)) }];
    const lib = beside(HOME, 3000, 0);
    return [{ name: 'Library', address: '1 North Road', latitude: lib[1], longitude: lib[0] }];
  }
  const web = {
    readLease: () => (o.offline && o.offline() ? null : { dns: ['1.1.1.1'], interface: 'usb0' }),
    get(url, opt, cb) {
      const u = new URL(url), entry = { at: t.now, url, host: u.hostname, path: u.pathname, q: u.searchParams, headers: (opt && opt.headers) || {} };
      asked.push(entry);
      let gone = false;
      const reply = (err, body, extra) => setImmediate(() => {
        if (gone) return;
        gone = true;
        cb(err, body, Object.assign({ status: 200, headers: { date: new Date(server()).toUTCString() }, wire: body ? body.length : 0 }, extra));
      });
      const call = { abort() { gone = true; } };
      if (u.hostname !== API) {
        if (o.fail && o.fail()) { const e = new Error('HTTP 504'); e.status = 504; reply(e, undefined, { status: 504 }); } else reply(null, mapAnswer(url, new Date(server()).toISOString().slice(0, 19) + 'Z', o.edit));
        return call;
      }
      const answer = o.answer ? o.answer(entry) : null;
      if (answer instanceof Error) reply(answer, undefined, { status: answer.status, headers: answer.headers || {} });
      else reply(null, Buffer.from(JSON.stringify({ status: 'OK', request_id: 'r', parameters: {}, data: answer || data(u.pathname) })));
      return call;
    },
  };
  const signals = { watch(iface, instance, h) { handlers[iface] = h; return Promise.resolve({ iface, available: true, shutdown() {} }); } };
  const world = new World({ dataDir: dir, version: '0.1.0', now: () => t.now, get: k => settings[k], set: (k, v) => { settings[k] = v; }, signals,
    log: { info: m => log.push(m), warn: m => log.push(m) }, net: web });
  world.open();
  const cam = new Camera(), area = { x: 0, y: 38, w: 1600, h: 482 }, last = {};
  const pause = () => new Promise(done => setImmediate(done));
  // Lets `ms` go by, a quarter of a second at a time, the car driving on. draw(now): instead of the app's own picture.
  async function run(ms, draw) {
    for (let done = 0; done < ms; done += 250) {
      t.now += 250;
      car.place = geo.moved(car.place, car.dir, car.kmh / 3.6 * 0.25);
      if (t.now % 1000 === 0 && !(o.lost && o.lost()) && handlers[SPEED]) {
        const compass = (Math.atan2(car.dir[0], car.dir[1]) * 180 / Math.PI + 360) % 360;
        handlers[SERVICES[0][1]].currentLocation({ coordinatesValid: true, longitude: car.place[0], latitude: car.place[1], heading: compass, status: 1 });
        handlers[SPEED].statusCarSpeed2({ speedVehicleCentreOfGravity: Math.round(car.kmh / 0.015625) });
      }
      if (!(o.hidden && o.hidden())) { if (draw) draw(t.now); else last.scene = world.scene(t.now, 250, cam, area, true); }
      world.tick();
      await pause();
      await pause();
      // A square is packed for the disk on another thread, and what lies there is counted: that takes real time, more of it
      // on a busy PC.
      for (let i = 0; i < 400 && (world.fetch.busy || world.store.checking); i++) await new Promise(done => setTimeout(done, 1));
    }
  }
  const waze = () => asked.filter(a => a.host === API);
  const useKey = () => { world.keys.set(KEY); world.plan.keyChanged(); world.keyState = 'saved'; };
  return { world, run, t, car, settings, log, asked, waze, dir, last, handlers, useKey };
}
module.exports = { make, mapAnswer, beside, HOME, KEY, NOW };
