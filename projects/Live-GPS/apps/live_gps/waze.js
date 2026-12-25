'use strict';
// The Waze API as OpenWeb Ninja sells it: the questions, the one way they are sent, and what can be used of the answers.
// An answer is somebody else's data. Whatever a field holds, nothing here throws for it: what cannot be used is left out.
//
// The owner's key goes into one header of the request and nowhere else. Alerts and jams are asked for by a box of some
// kilometres round the car, on a grid of about one kilometre. A search sends what was typed, and the car's place to a
// kilometre. Only a route says exactly where the car is and where it wants to go.
const geo = require('./geo');
const net = require('./net');

const HOST = 'api.openwebninja.com', BASE = 'https://' + HOST + '/waze/';
// An answer may be this large. A route's holds up to three ways there, with a point every 30 m or so: 1000 km take 4 MB.
const MB = 1024 * 1024, BYTES = { jams: 3 * MB, route: 5 * MB }, BYTES_ELSE = MB;
const ANSWER_MS = 45000;                // for a whole request, from the first name looked up to the last byte
const HOUR = 3600000, OLD_MS = 24 * HOUR, WAIT_MOST = 24 * HOUR;
const ALERTS = 300, JAMS = 300, JAM_POINTS = 60, ROUTES = 5, ROUTE_POINTS = 12000, PLACES = 20;
const QUICKER = 0.95;                    // of the time of the route the service calls the fastest: less is quicker
const LETTERS = 80;
const ASTRAY = 20000;                   // metres from the car at which a route cannot begin
const PACE = 50 / 3.6;                  // metres a second, where a route says no time

// ---- the questions ----

// A box along the compass round what lies `reach` metres ahead, a quarter of that behind and 0.6 of it to each side.
// Its edges are rounded outward to 0.01 degree, about a kilometre: the box says no more exactly where the car is.
function boxAround(place, dir, reach) {
  const far = Math.max(100, Number(reach) || 8000), long = dir ? Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1]) : 0;
  let corners = [[-0.7, -0.7], [0.7, 0.7]];             // [east, north], in parts of the reach
  if (long > 0) {
    const s = dir[0] / long, c = dir[1] / long, turn = p => [p[0] * s + p[1] * c, p[0] * c - p[1] * s];
    corners = [[1, 0.6], [1, -0.6], [-0.25, 0.6], [-0.25, -0.6]].map(turn);     // [ahead, to the right] before turning
  }
  const at = corners.map(p => [p[0] * far, p[1] * far]).map(geo.unflat(place));
  const lon = at.map(p => p[0]), lat = at.map(p => p[1]);
  const down = v => Math.floor(v * 100) / 100, up = v => Math.ceil(v * 100) / 100;
  return {
    south: Math.max(-90, down(Math.min(...lat))), west: Math.max(-180, down(Math.min(...lon))),
    north: Math.min(90, up(Math.max(...lat))), east: Math.min(180, up(Math.max(...lon))),
  };
}

// 'latitude,longitude', the order this API wants everywhere, with so many decimals at most.
function pair(lat, lon, decimals) {
  const k = Math.pow(10, decimals), short = v => String(Math.round((Number(v) || 0) * k) / k);
  return short(lat) + ',' + short(lon);
}
function url(path, fields) {
  return BASE + path + '?' + Object.keys(fields).map(k => k + '=' + encodeURIComponent(fields[k])).join('&');
}
function count(most, limit) { return Math.max(1, Math.min(limit, Math.floor(Number(most)) || 200)); }
function area(box) { return { bottom_left: pair(box.south, box.west, 4), top_right: pair(box.north, box.east, 4) }; }

function alertsUrl(box, most) { return url('alerts', Object.assign(area(box), { max_alerts: count(most, 200) })); }
function jamsUrl(box, most) { return url('jams', Object.assign(area(box), { max_jams: count(most, 800) })); }
function routeUrl(from, to) {
  const ends = { source_coordinates: pair(from[1], from[0], 5), destination_coordinates: pair(to[1], to[0], 5) };
  return url('driving-directions', Object.assign(ends, { return_route_coordinates: 'true' }));
}
// near: the car's place, or null. To put the results near the car first, a kilometre is exact enough.
function searchUrl(text, near) {
  const fields = { q: strip(text).slice(0, 120).replace(LONE, '').trim() };
  if (near) fields.coordinates = pair(near[1], near[0], 2);
  fields.language = 'en';
  return url('autocomplete', fields);
}

// ---- what a field holds ----

function num(v) {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && isFinite(n) ? n : null;
}
function yes(v) { return v === true || v === 1 || v === 'true'; }

const CONTROL = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const LONE = /[\ud800-\udfff]/gu;       // half of a character of two parts: an address cannot be made with it
function strip(v) {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  return String(v).slice(0, 400).replace(CONTROL, '').replace(/\s+/g, ' ').trim();
}
// A name, or ''. The pages take off the accents that the fonts lack.
function words(v) { return strip(v).slice(0, LETTERS).replace(LONE, '').trim(); }
// A town. Outside the United States its name ends with the comma after which a state would stand.
function town(v) { return words(v).replace(/[\s,]+$/, ''); }

// A place, or null where there can be none. 0, 0 is how an empty field is sent.
function spot(lon, lat) {
  const e = num(lon), n = num(lat);
  if (e === null || n === null || Math.abs(e) > 180 || Math.abs(n) > 90) return null;
  return Math.abs(e) < 1e-6 && Math.abs(n) < 1e-6 ? null : [e, n];
}
function given(a, b, c) { return a !== undefined && a !== null ? a : b !== undefined && b !== null ? b : c; }
// The API's description names the numbers of a route's points lat and lon. In its answers they are y and x.
function placeIn(v) {
  if (!v || typeof v !== 'object') return null;
  return spot(given(v.longitude, v.lon, given(v.lng, v.x)), given(v.latitude, v.lat, v.y));
}

// When something was, in ms, or null. Where a time names no zone it is UTC, as the field's name says; Node would take it
// for the head unit's.
const TIME = /^\s*(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?)\d*\s*(Z|UTC|GMT|[+-]\d\d:?\d\d)?\s*$/i;
function time(v) {
  const n = num(v), m = typeof v === 'string' ? TIME.exec(v) : null;
  if (n !== null) return n > 1e12 && n < 1e14 ? n : n > 1e9 && n < 1e11 ? n * 1000 : null;
  if (!m) return null;
  const zone = m[3] && /^[+-]/.test(m[3]) ? m[3].slice(0, 3) + ':' + m[3].slice(-2) : 'Z';
  const at = Date.parse(m[1] + 'T' + m[2] + zone);
  return isFinite(at) ? at : null;
}

// The entries of an answer, or null where there is no list of them. An older form of the API has it one level further
// down, under a name.
const LISTS = {
  alerts: ['alerts'], jams: ['jams'], route: ['routes', 'directions'], search: ['places', 'results', 'suggestions'],
};
function listOf(json, kind) {
  const inner = json && typeof json === 'object' && json.data !== undefined, data = inner ? json.data : json;
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return null;
  const lists = Object.keys(data).filter(n => Array.isArray(data[n]));
  const name = (LISTS[kind] || []).filter(n => lists.indexOf(n) >= 0)[0] || (inner ? lists[0] : '');
  return name ? data[name] : null;
}
const RAD = Math.PI / 180, ROUND = 2 * Math.PI;
function turned(by) { return by > Math.PI ? by - ROUND : by < -Math.PI ? by + ROUND : by; }
// Fewer points for the same line: one drawn through those left passes within `near` metres of the others. Each point is
// looked at once. From the last one kept there is a range of directions in which a straight line passes near enough to
// all since then. Where none is left, or the line turns back, the point before is kept too.
function slim(pts, near) {
  const out = [pts[0]];
  let from = 0, any = true, way = 0, low = 0, high = 0, far = 0;
  for (let i = 1; i < pts.length; i++) {
    for (;;) {
      const a = pts[from], p = pts[i], east = (p[0] - a[0]) * geo.EAST * Math.cos(a[1] * RAD), north = (p[1] - a[1]) * geo.NORTH;
      const d = Math.sqrt(east * east + north * north), dir = Math.atan2(north, east), t = any ? 0 : turned(dir - way);
      if (i > from + 1 && (d < far - near || t < low || t > high)) {
        from = i - 1; any = true; far = low = high = 0;
        out.push(pts[from]);
        continue;
      }
      far = Math.max(far, d);
      if (d > near) {
        const half = Math.asin(near / d);
        if (any) { any = false; way = dir; low = -half; high = half; } else { low = Math.max(low, t - half); high = Math.min(high, t + half); }
      }
      break;
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
// No more than `most` points of a line. The first to go are those it can do best without; both ends stay.
function thin(pts, most) {
  let out = pts;
  for (let near = 1.5; out.length > most; near *= 2) out = slim(pts, near);
  return out;
}
// The points in a row that `read` finds, without those that repeat the one before. Null for less than a line.
function lineOf(list, read) {
  const pts = [];
  for (let i = 0; i < list.length; i++) {
    const p = read(list[i]), last = pts[pts.length - 1];
    if (p && !(last && last[0] === p[0] && last[1] === p[1])) pts.push(p);
  }
  return pts.length > 1 ? pts : null;
}
function longOf(pts) {
  let metres = 0;
  for (let i = 1; i < pts.length; i++) metres += geo.apart(pts[i - 1], pts[i]);
  return metres;
}
// How long a line is: as the answer says, else measured.
function metresOf(v, pts) { const n = num(v); return n > 0 ? n : longOf(pts); }
function atLeast0(v) { const n = num(v); return n !== null && n >= 0 ? n : null; }

// ---- alerts ----

// Waze's names for what was reported: the kind of the app, and the title the driver reads.
const NAMES = {
  POLICE: ['police', 'Police'],
  POLICE_VISIBLE: ['police', 'Police'],
  POLICE_HIDING: ['police', 'Hidden police'],
  POLICE_WITH_MOBILE_CAMERA: ['camera', 'Mobile camera'],
  CAMERA: ['camera', 'Camera'],
  SPEED_CAMERA: ['camera', 'Speed camera'],
  RED_LIGHT_CAMERA: ['camera', 'Red light camera'],
  ACCIDENT: ['accident', 'Accident'],
  ACCIDENT_MINOR: ['accident', 'Minor accident'],
  ACCIDENT_MAJOR: ['accident', 'Major accident'],
  JAM: ['jam', 'Traffic jam'],
  JAM_LIGHT_TRAFFIC: ['jam', 'Light traffic'],
  JAM_MODERATE_TRAFFIC: ['jam', 'Moderate traffic'],
  JAM_HEAVY_TRAFFIC: ['jam', 'Heavy traffic'],
  JAM_STAND_STILL_TRAFFIC: ['jam', 'Standstill traffic'],
  ROAD_CLOSED: ['closed', 'Road closed'],
  ROAD_CLOSED_CONSTRUCTION: ['closed', 'Road closed, road work'],
  ROAD_CLOSED_EVENT: ['closed', 'Road closed, event'],
  ROAD_CLOSED_HAZARD: ['closed', 'Road closed, hazard'],
  TURN_CLOSED: ['closed', 'Turn closed'],
  CONSTRUCTION: ['works', 'Road work'],
  HAZARD: ['hazard', 'Hazard'],
  WEATHERHAZARD: ['hazard', 'Hazard'],
  HAZARD_ON_ROAD: ['hazard', 'Hazard on the road'],
  HAZARD_ON_ROAD_CONSTRUCTION: ['works', 'Road work'],
  HAZARD_ON_ROAD_OBJECT: ['hazard', 'Object on the road'],
  HAZARD_ON_ROAD_POT_HOLE: ['hazard', 'Pothole'],
  HAZARD_ON_ROAD_ROAD_KILL: ['hazard', 'Roadkill'],
  HAZARD_ON_ROAD_CAR_STOPPED: ['hazard', 'Stopped car on road'],
  HAZARD_ON_ROAD_ICE: ['hazard', 'Ice on the road'],
  HAZARD_ON_ROAD_OIL: ['hazard', 'Oil on the road'],
  HAZARD_ON_ROAD_LANE_CLOSED: ['hazard', 'Lane closed'],
  HAZARD_ON_ROAD_TRAFFIC_LIGHT_FAULT: ['hazard', 'Broken traffic light'],
  HAZARD_ON_ROAD_EMERGENCY_VEHICLE: ['hazard', 'Emergency vehicle'],
  HAZARD_ON_SHOULDER: ['hazard', 'Hazard on the shoulder'],
  HAZARD_ON_SHOULDER_CAR_STOPPED: ['hazard', 'Car on the shoulder'],
  HAZARD_ON_SHOULDER_ANIMALS: ['hazard', 'Animals on the shoulder'],
  HAZARD_ON_SHOULDER_MISSING_SIGN: ['hazard', 'Missing sign'],
  HAZARD_WEATHER: ['weather', 'Bad weather'],
  HAZARD_WEATHER_FOG: ['weather', 'Fog'],
  HAZARD_WEATHER_FLOOD: ['weather', 'Flooded road'],
  HAZARD_WEATHER_HAIL: ['weather', 'Hail'],
  HAZARD_WEATHER_HEAVY_RAIN: ['weather', 'Heavy rain'],
  HAZARD_WEATHER_HEAVY_SNOW: ['weather', 'Heavy snow'],
  HAZARD_WEATHER_FREEZING_RAIN: ['weather', 'Freezing rain'],
  HAZARD_WEATHER_MONSOON: ['weather', 'Monsoon rain'],
  HAZARD_WEATHER_TORNADO: ['weather', 'Tornado'],
  HAZARD_WEATHER_HURRICANE: ['weather', 'Hurricane'],
  HAZARD_WEATHER_HEAT_WAVE: ['weather', 'Heat wave'],
};
// For a type that is not in the table: the first of these words its name holds.
const TELLS = [
  ['CAMERA', 'CAMERA'], ['POLICE', 'POLICE'], ['ACCIDENT', 'ACCIDENT'], ['CRASH', 'ACCIDENT'],
  ['ROAD_CLOSED', 'ROAD_CLOSED'], ['CONSTRUCTION', 'CONSTRUCTION'], ['WEATHER', 'HAZARD_WEATHER'],
  ['HAZARD', 'HAZARD'], ['JAM', 'JAM'], ['TRAFFIC', 'JAM'],
];
const OTHER = ['other', 'Waze report'];

function code(v) { return typeof v === 'string' ? v.slice(0, LETTERS).toUpperCase().replace(/[^A-Z0-9]+/g, '_') : ''; }
function told(name) { const t = TELLS.filter(p => name.indexOf(p[0]) >= 0)[0]; return t ? NAMES[t[1]] : null; }
// [kind, title] for a report. A subtype that is not known has its type's title. Its kind still follows its own name
// where that says more than the type: some new camera of the police is a camera.
function sortOf(type, subtype) {
  const t = code(type), s = code(subtype);
  if (NAMES[s]) return NAMES[s];
  const own = NAMES[t] || told(t) || told(s) || OTHER;
  const kind = s.indexOf('CAMERA') >= 0 ? 'camera' : s.indexOf('HAZARD_WEATHER') === 0 ? 'weather' : own[0];
  return [kind, own[1]];
}
// Closures and roadworks stay for weeks. Any other report has had its day.
function lasts(kind, subtype) { return kind === 'closed' || kind === 'works' || code(subtype).indexOf('CLOSED') >= 0; }

// Which way the traffic goes that a report is for, [east, north], or null where Waze does not say. It comes in degrees
// from north. 0 is what an empty field may hold.
function wayOf(v) {
  const n = num(v);
  return n > 0 && n <= 360 ? [Math.sin(n * RAD), Math.cos(n * RAD)] : null;
}

// server: the server's time in ms, or null. now: the head unit's, for when the server's is not known.
function readAlerts(json, server, now) {
  const clock = num(server) || num(now) || Date.now(), list = listOf(json, 'alerts') || [], seen = new Set(), out = [];
  for (let i = 0; i < list.length && out.length < ALERTS; i++) {
    const a = list[i], place = placeIn(a);
    if (!place) continue;
    const sort = sortOf(a.type, a.subtype), at = time(a.publish_datetime_utc);
    if (at !== null && clock - at > OLD_MS && !lasts(sort[0], a.subtype)) continue;
    // The pages tell alerts apart by their id, from one answer to the next: one without gets its kind and place.
    const id = words(a.alert_id) || sort[0] + '@' + place[1].toFixed(5) + ',' + place[0].toFixed(5);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, kind: sort[0], title: sort[1], place, way: wayOf(a.heading), street: words(a.street), city: town(a.city), at,
      up: Math.round(atLeast0(a.num_thumbs_up) || 0), trust: atLeast0(a.alert_reliability) });
  }
  return out;
}

// ---- jams ----

// kmh and delay (seconds) are null where the answer does not say: a closed road has neither.
function readJams(json) {
  const list = listOf(json, 'jams') || [], seen = new Set(), out = [];
  for (let i = 0; i < list.length && out.length < JAMS; i++) {
    const j = list[i], pts = j && Array.isArray(j.line_coordinates) ? lineOf(j.line_coordinates, placeIn) : null;
    if (!pts) continue;
    const said = given(num(j.level), num(j.severity), 3);
    const closed = said >= 5 || code(j.block_alert_type).indexOf('ROAD_CLOSED') === 0;
    const id = words(j.jam_id) || pts[0][1].toFixed(5) + ',' + pts[0][0].toFixed(5) + ',' + pts.length;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, level: closed ? 5 : Math.max(1, Math.min(4, Math.round(said))), closed,
      kmh: atLeast0(j.speed_kmh), delay: atLeast0(j.delay_seconds), metres: metresOf(j.length_meters, pts),
      street: words(j.street), city: town(j.city), pts: thin(pts, JAM_POINTS) });
  }
  return out;
}

// ---- routes ----

// A point of a route. Where two numbers stand without names, `turned` says that the longitude comes first.
function point(v, turned) {
  const two = typeof v === 'string' ? v.split(',') : v;
  if (!Array.isArray(two)) return placeIn(two);
  return turned ? spot(two[0], two[1]) : spot(two[1], two[0]);
}
// The points of a route from `from` to `to`, or null. How they are written is not documented, so both orders of the two
// numbers are read, and the one counts that begins and ends where the route has to. It is turned round if it runs the
// other way.
function pathOf(raw, from, to) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.coordinates) ? raw.coordinates : [];
  const off = (a, b) => (a && b ? geo.apart(a, b) : 0);
  let best = null;
  [false, true].forEach((turned) => {
    const pts = lineOf(list, v => point(v, turned));
    if (!pts) return;
    const a = pts[0], b = pts[pts.length - 1];
    const on = off(a, from) + off(b, to), back = off(b, from) + off(a, to);
    // Between ends that lie close together a small difference says nothing about the direction.
    const reverse = back < on / 2, miss = reverse ? back : on;
    if (!best || miss < best.miss) best = { pts, reverse, miss };
  });
  if (!best) return null;
  if (best.reverse) best.pts.reverse();
  return off(best.pts[0], from) > ASTRAY ? null : thin(best.pts, ROUTE_POINTS);
}
// The best route first: the one the service calls the fastest, then by time. It calls so the one it would take, and that
// is not always the quickest: where another is QUICKER by its own times, that one is first, unless it alone costs a toll.
// One for cars with several people in them comes last, since the app does not know who is in the car.
function readRoutes(json, from, to) {
  const out = (listOf(json, 'route') || []).slice(0, 4 * ROUTES).map((r, i) => {
    const pts = r && typeof r === 'object' ? pathOf(r.route_coordinates, from, to) : null;
    if (!pts) return null;
    const metres = metresOf(r.length_meters, pts), seconds = num(r.duration_seconds);
    return { full: yes(r.is_hov) ? 1 : 0, i, route: {
      name: words(r.route_name), metres, seconds: seconds > 0 ? seconds : Math.ceil(metres / PACE),
      toll: yes(r.is_toll), fastest: yes(r.is_fastest), traffic: words(r.traffic_label), pts } };
  }).filter(Boolean);
  out.sort((a, b) => a.full - b.full || a.route.seconds - b.route.seconds || a.i - b.i);
  const called = out.find(o => o.route.fastest && !o.full);
  if (called) {
    const quick = out.find(o => !o.full && (called.route.toll || !o.route.toll));
    const first = quick.route.seconds < called.route.seconds * QUICKER ? quick : called;
    out.splice(out.indexOf(first), 1);
    out.unshift(first);
  }
  return out.slice(0, ROUTES).map(o => o.route);
}

// ---- places ----

function readPlaces(json) {
  const list = listOf(json, 'search') || [], seen = new Set(), out = [];
  for (let i = 0; i < list.length && out.length < PLACES; i++) {
    const p = list[i], place = placeIn(p);
    if (!place) continue;
    const address = words(p.address), name = words(p.name) || address;
    const both = (name + '\n' + address).toLowerCase();
    if (!name || seen.has(both)) continue;
    seen.add(both);
    out.push({ name, address: address === name ? '' : address, place });
  }
  return out;
}

// ---- sending ----

const SAY = {
  key: 'OpenWeb Ninja refused the API key.',
  limit: 'OpenWeb Ninja says the request limit is reached.',
  busy: 'OpenWeb Ninja does not work just now.',
  request: 'OpenWeb Ninja did not take the request.',
  net: 'The connection was lost.',
  offline: 'No internet connection.',
  nokey: 'Type your API key first.',
  answer: 'The answer could not be read.',
  stopped: 'Stopped.',
};
const FAR_OFF = 'OpenWeb Ninja could not be reached.', SLOW = 'OpenWeb Ninja took too long to answer.';
const UNSAFE = 'OpenWeb Ninja could not prove who it is.', LARGE = 'The answer is too large.';
// sent: the request left the head unit, so the seller has counted it.
function fault(why, sent, more) { return Object.assign({ why, text: SAY[why], status: 0, wait: 0, sent }, more); }
function whyOf(status) {
  if (status === 401 || status === 403) return 'key';
  if (status === 402 || status === 429) return 'limit';
  if (status >= 500 || status === 408) return 'busy';
  return status >= 400 ? 'request' : 'answer';
}
function header(headers, name) {
  const key = headers && typeof headers === 'object' ? Object.keys(headers).filter(k => k.toLowerCase() === name)[0] : '';
  return key ? String(headers[key]).trim() : '';
}
// How long the server asks to be left alone, in ms: written as seconds, or as a time by its own clock.
function pause(headers, server, now) {
  const v = header(headers, 'retry-after');
  const ms = /^\d+(\.\d+)?$/.test(v) ? Number(v) * 1000 : v ? Date.parse(v) - (server || now) : 0;
  return ms > 0 ? Math.min(WAIT_MOST, Math.ceil(ms)) : 0;
}
class Waze {
  // o: get and readLease (net.js), key() (the saved key or ''), now, version.
  constructor(o) {
    this.get = o.get || net.get;
    this.readLease = o.readLease || (() => null);
    this.key = o.key || (() => '');
    this.now = o.now || Date.now;
    this.version = o.version || '0';
    this.out = null;                    // the request under way
  }

  get busy() { return this.out !== null; }

  // Sends one request. kind: 'alerts', 'jams', 'route' or 'search'. cb(error, json, { server }) comes exactly once and
  // never before this returns, except from abort(), which ends the request with the error 'stopped'.
  ask(kind, address, cb) {
    const mine = { over: false, handle: null, timer: null };
    const end = (error, json, server) => {
      if (mine.over) return;
      mine.over = true;
      clearTimeout(mine.timer);
      if (this.out === mine) this.out = null;
      cb(error, json, { server: server || null });
    };
    const drop = (error) => { const h = mine.handle; end(error, null); if (h && h.abort) h.abort(); };
    const refuse = (why, more) => { setImmediate(() => end(fault(why, false, more), null)); return handle; };
    const handle = { abort: () => { if (!mine.over) drop(fault('stopped', !!mine.handle)); } };

    if (this.out) return refuse('busy', { text: 'Another request is still under way.' });
    this.out = mine;
    let key = '', lease = null;
    try { key = this.key(); lease = this.readLease(); } catch (e) { /* as if there were none */ }
    if (typeof key !== 'string' || !/^[\x21-\x7e]+$/.test(key)) return refuse('nokey');
    if (typeof address !== 'string' || address.indexOf(BASE) !== 0) return refuse('request');
    if (!lease) return refuse('offline');

    mine.timer = setTimeout(() => drop(fault('net', true, { text: SLOW })), ANSWER_MS);
    if (mine.timer.unref) mine.timer.unref();
    const options = {
      hosts: [HOST], headers: { 'x-api-key': key }, gzip: true, maxBytes: BYTES[kind] || BYTES_ELSE, dns: lease.dns,
      userAgent: 'LiveGPS/' + this.version + ' (iDrive app)',
    };
    try {
      mine.handle = this.get(address, options, (err, body, info) => {
        const heard = () => this._heard(kind, err, body, info, end);
        // An answer that is there before get() has returned waits, so that the caller has its handle first.
        if (mine.handle) heard(); else setImmediate(heard);
      }) || {};
    } catch (e) { return refuse('net', { text: FAR_OFF }); }
    return handle;
  }

  // The answer, or what net.js says instead. Of a good one only its entries go on, as { status: 'OK', data: [..] }.
  _heard(kind, err, body, info, end) {
    const headers = (err && err.headers) || (info && info.headers) || null;
    const date = Date.parse(header(headers, 'date')), server = date > 0 ? date : null;
    if (err) { end(this._fault(err, headers, server), null, server); return; }
    let json = null;
    try { json = JSON.parse(String(body).replace(/^\ufeff/, '')); } catch (e) { json = null; }
    const list = listOf(json, kind) || [], status = json && json.error ? num(json.error.code) : null;
    // An answer that says itself that it is none, though it was sent as a good one.
    if (!list.length && status >= 400 && status < 600) end(this._fault({ status }, headers, server), null, server);
    // Where nothing was found the list may be missing.
    else if (list.length || (json && (Array.isArray(json.data) || code(json.status) === 'OK'))) {
      end(null, { status: 'OK', data: list }, server);
    } else end(fault('answer', true), null, server);
  }

  // An error of net.js in the app's own words.
  _fault(err, headers, server) {
    const status = num(err.status), text = String(err.message || '');
    if (status) return fault(whyOf(status), true, { status, wait: pause(headers, server, this.now()) });
    if (err.unreached) return fault('net', false, { text: /certificate/i.test(text) ? UNSAFE : FAR_OFF });
    if (/too large/i.test(text)) return fault('answer', true, { text: LARGE });
    if (/broken answer/i.test(text)) return fault('answer', true);
    return fault('net', true, /no data/i.test(text) ? { text: SLOW } : null);
  }
}

module.exports = {
  HOST, ANSWER_MS, boxAround, alertsUrl, jamsUrl, routeUrl, searchUrl,
  readAlerts, readJams, readRoutes, readPlaces, Waze, words, spot,
};
