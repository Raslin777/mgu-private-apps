'use strict';
// Crystal Deck Nav: map, download, route and drawing. Runs on Node 8 as well.
//   node tests/crystal_nav.test.cjs
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const app = path.join(__dirname, '..', 'apps', 'cluster_3d');
const load = (name) => require(path.join(app, name));
const Nav = load('crystal_nav'), GL = load('crystal_nav_gl'), osm = load('nav_osm');
const { NavMap, SERVICES, MAP_DATA } = load('nav_map');
const { NavStore, FULL, CUSHION } = load('nav_store');
const { NavFetch, HOSTS } = load('nav_fetch');
const { NavRoute, pathOf, lineOf } = load('nav_route');
const { SignalStore } = load('signals');
const { ClusterRender } = load('cluster_render_client');
const { Cluster3DEngine } = load('engine_3d');
const { BUNDLED_THEMES } = load('themes');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nav-'));
const quiet = { info() {}, warn() {} };
// Invented roads round an invented place in the sea.
const LAT = 10.02, LON = -30.02, NORTH = 110540, EAST = 111320 * Math.cos(LAT * Math.PI / 180);
const place = (e, n) => ({ lat: LAT + n / NORTH, lon: LON + e / EAST });
const way = (id, highway, pts, tags) => ({ type: 'way', id, tags: Object.assign({ highway }, tags), geometry: pts.map((p) => place(p[0], p[1])) });
const ANSWER = { elements: [
  way(1, 'motorway', [[0, -4000], [0, 4000]], { lanes: '3', oneway: 'yes' }), way(2, 'residential', [[-500, 300], [500, 300]]),
  way(3, 'primary', [[-900, -200], [900, -200]]), way(4, 'footway', [[0, 0], [9, 9]]), { type: 'node', id: 5 },
] };
const spot = (e, n, heading) => { const p = place(e, n); return { latitude: p.lat, longitude: p.lon, coordinatesValid: true, heading: heading || 0, status: 1, height: {} }; };
// Lets promises settle.
const settle = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
// Waits for work done in steps or off the main thread.
const until = async (done, what) => { for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 5)); assert(done(), what || 'did not come about'); };

// The head unit's services, as the kit hands them out.
function kit() {
  const k = { subs: {}, calls: [], answer: null, watch(iface, instance, handlers) {
    const sub = { iface, instance, handlers, available: true, proxy: { iface }, closed: false, shutdown() { sub.closed = true; return Promise.resolve(); } };
    k.subs[iface] = sub;
    return Promise.resolve(sub);
  }, call(proxy, method, question) { k.calls.push({ iface: proxy.iface, method, question }); return k.answer ? Promise.resolve(k.answer(question)) : Promise.reject(new Error('no')); } };
  return k;
}
const POS = SERVICES[0][1];

test('The camera puts the car on its spot and turns the map with it', () => {
  for (const h of [0, 90, 200, 305]) {
    const r = h * Math.PI / 180, car = [500, -300, Math.sin(r), Math.cos(r)];
    const at = (ahead, right) => Nav.project([500 + ahead * car[2] + right * car[3], -300 + ahead * car[3] - right * car[2]], car, 330);
    const here = at(0, 0);
    assert(Math.abs(here[0] - 960) < 1e-6 && Math.abs(here[1] - Nav.CAR_Y) < 1e-6);
    assert(at(300, 0)[1] < here[1] - 100 && Math.abs(at(300, 0)[0] - 960) < 1e-6);
    assert(at(0, 100)[0] > 1100 && at(0, -100)[0] < 820);
    assert.strictEqual(at(-5000, 0), null);
  }
  // What can be seen lies within reach(), at every height.
  for (const height of [235, 400, 660]) {
    const seen = Nav.reach(height);
    for (let a = 0; a < 360; a += 5) {
      const p = Nav.project([Math.sin(a * Math.PI / 180) * seen, Math.cos(a * Math.PI / 180) * seen], [0, 0, 0, 1], height);
      assert(!p || p[0] < 66 || p[0] > 1854 || p[1] < 209 || p[1] > 592, height + ' m high, ' + a + ' degrees: ' + p);
    }
  }
  assert.strictEqual(Nav.heightFor(0), 235);
  assert.strictEqual(Nav.heightFor(400), 660);
});

test('Roads become ribbons the renderer accepts, near ones first and never too many', () => {
  const ways = osm.open(osm.slim(ANSWER, '200_-601', 1)).ways.map((w) => ({ rank: w.rank, lanes: w.lanes, pts: w.pts.map(Nav.flat([LON, LAT])) }));
  assert.strictEqual(ways.length, 3, 'only roads a car drives on');
  const g = Nav.roads(ways, [0, 0], 1000);
  for (const part of [g.streets, g.casing, g.bed, Nav.route([[0, 0], [0, 900], [300, 900]]), Nav.EMPTY]) {
    const v = part.positions.length / 3;
    assert(v <= 65535 && part.indices.length % 3 === 0 && part.indices.length > 0);
    assert(part.normals.length === v * 3 && part.texcoords.length === v * 2 && part.colors.length === v * 4);
    part.indices.forEach((i) => assert(i < v));
    for (const a of [part.positions, part.normals, part.texcoords, part.colors]) a.forEach((n) => assert(isFinite(n)));
  }
  let far = 0;
  g.bed.positions.forEach((n, i) => { if (i % 3 === 1) far = Math.max(far, Math.abs(n)); });
  assert(far > 900 && far < 1200, 'an 8 km road is cut to what is needed: ' + far);
  // A city that is far too dense: the cap holds and the large road stays.
  const city = [{ rank: 0, lanes: 4, pts: [[-3000, 5], [3000, 5]] }];
  for (let i = 0; i < 14400; i++) city.push({ rank: 6, lanes: 0, pts: [[(i % 120) * 30 - 1800, Math.floor(i / 120) * 30 - 1800], [(i % 120) * 30 - 1785, Math.floor(i / 120) * 30 - 1785]] });
  const c = Nav.roads(city, [0, 0], 2000);
  assert(c.vertices <= Nav.MOST && c.left > 0 && c.bed !== Nav.EMPTY);
  assert(c.streets.positions.length / 3 <= Nav.MOST);
});

test('The car glides between positions sent once a second, and waits when none come', () => {
  const m = new Nav.Mover(), v = 25, dt = 16;
  let last = null, worst = 0, t = 0;
  for (let i = 0; i < 1500; i++, t += dt) {
    // Metres off, a little late, as a satellite fix is.
    if (i % 62 === 0) m.set(3 * Math.sin(i), v * t / 1000 - 6 + 3 * Math.cos(i), 0, t);
    const p = m.step(t, dt, v);
    if (last && i > 200) worst = Math.max(worst, Math.abs(p[1] - last[1] - v * dt / 1000), Math.abs(p[0] - last[0]));
    last = p.slice();
  }
  assert(worst < 0.35, 'jump of ' + worst + ' m in one frame');
  assert(Math.abs(last[1] - v * t / 1000) < 14);
  for (let i = 0; i < 1000; i++, t += dt) last = m.step(t, dt, v).slice();
  const held = m.step(t + dt, dt, v);
  assert(Math.abs(held[1] - last[1]) < 0.05, 'without positions the car does not drive on');
  // The shortest way round from 350 to 10 degrees.
  const r = new Nav.Mover(); r.set(0, 0, 350 * Math.PI / 180, 0); r.set(0, 0, 370 * Math.PI / 180 - 2 * Math.PI, 0);
  for (let i = 0; i < 40; i++) assert(r.step(i * 16, 16, 9)[3] > 0.97);
});

test('Squares are saved, read back, and the furthest go first when room is short', () => {
  const dir = temp(), store = new NavStore(dir, { most: 5000 });
  const slim = (key, n) => osm.slim({ elements: Array.from({ length: n }, (x, i) => way(i + 1, 'residential', [[i * 37 % 911, i * 53 % 977], [i * 91 % 887, i * 17 % 991], [i, i * i % 997]])) }, key, 1);
  assert.strictEqual(store.save('10_10', slim('10_10', 60)), '');
  store.centre = '10_10';
  assert.strictEqual(store.save('10_14', slim('10_14', 60)), '');
  const size = store.size();
  assert(size > 1500 && size < 5000);
  for (const key of ['10_11', '10_12', '11_10']) assert.strictEqual(store.save(key, slim(key, 60)), '', key);
  assert(!store.has('10_14') && store.has('10_10') && store.has('10_11') && store.size() <= 5000);
  assert.strictEqual(store.save('10_40', slim('10_40', 60)), FULL, 'never at the cost of nearer ones');
  assert.strictEqual(store.save('../x', {}), 'not a square');
  const again = new NavStore(dir, { most: 5000 });
  assert.strictEqual(again.count(), store.count());
  assert.strictEqual(again.load('10_10').ways.length, 60);
  // A damaged square goes, so that it is fetched again. So does a half written one.
  fs.writeFileSync(path.join(dir, 'nav-map', '10_11.json.gz'), 'broken');
  fs.writeFileSync(path.join(dir, 'nav-map', '9_9.json.gz.tmp'), 'half');
  const third = new NavStore(dir);
  assert.strictEqual(third.load('10_11'), null);
  assert(!third.has('10_11') && !fs.existsSync(path.join(dir, 'nav-map', '9_9.json.gz.tmp')));
  assert(!/10_|nav-/.test(third.error), 'an error does not name the square');
});

test('Downloads ask only for squares, only when allowed, one at a time, and back off', async () => {
  let now = 1e6, allowed = false, lease = null, reply = null;
  // The look at the free room takes a while on the head unit. Here it could be over before it is seen.
  const slow = Object.assign({}, fs, { open: (file, flags, cb) => setTimeout(() => fs.open(file, flags, cb), 50) });
  const asked = [], store = new NavStore(temp(), { fs: slow });
  const f = new NavFetch(store, { allowed: () => allowed, readLease: () => lease, now: () => now, version: 'T', get: (url, o, cb) => { asked.push({ url, o }); reply = cb; return { abort() {} }; } });
  f.tick(['200_-601']); assert.strictEqual(asked.length, 0, 'not allowed');
  allowed = true; f.tick(['200_-601']); assert(asked.length === 0 && f.state === 'offline');
  lease = { dns: ['1.1.1.1'] }; now += 6000; f.tick(['200_-601', '201_-601']);
  assert.strictEqual(asked.length, 1);
  assert.strictEqual(f.state, 'loading');
  const q = decodeURIComponent(asked[0].url.split('data=')[1]);
  assert(asked[0].url.indexOf('https://' + HOSTS[0] + '/') === 0 && asked[0].o.hosts.length === 1);
  assert(q.indexOf('(10,-30.05,10.05,-30)') > 0, q);
  f.tick(['200_-601']); assert.strictEqual(asked.length, 1, 'one question at a time');
  reply(Object.assign(new Error('HTTP 502'), { status: 502 }));
  assert.strictEqual(f.state, 'busy');
  now += 5000; f.tick(['200_-601']); assert.strictEqual(asked.length, 1, 'waits after a refusal');
  now += 11000; f.tick(['200_-601']);
  assert(asked.length === 2 && asked[1].url.indexOf(HOSTS[1]) > 0, 'then asks the other server');
  reply(null, Buffer.from('{"elements":[],"remark":"runtime error: Query timed out"}')); await until(() => !f.busy); assert.strictEqual(f.state, 'busy');
  now += 31000; f.tick(['200_-601']); reply(null, Buffer.from('<html>busy</html>')); await until(() => !f.busy); assert.strictEqual(f.state, 'busy');
  now += 61000; f.tick(['200_-601']); reply(null, Buffer.from(JSON.stringify(ANSWER))); await until(() => !f.busy);
  // The next question waits until the room left for the app has been looked at.
  assert(store.checking); now += 2000; f.tick(['201_-601']); assert.strictEqual(f.busy, null); now -= 2000;
  await until(() => !store.checking);
  assert(store.has('200_-601') && f.state === 'idle' && f.done === 1);
  now += 2000; f.tick(['200_-601']); assert.strictEqual(asked.length, 4, 'a saved square is not asked for again');
  f.tick(['201_-601']); assert.strictEqual(asked.length, 5);
  // Switched off while the answer is being read: it is dropped as well.
  reply(null, Buffer.from(JSON.stringify(ANSWER)));
  allowed = false; f.tick(['201_-601']); reply(null, Buffer.from(JSON.stringify(ANSWER)));
  await new Promise((r) => setTimeout(r, 60));
  assert(!store.has('201_-601'), 'switched off: a late answer is dropped');
});

const link = (id, forward) => ({ linkDescriptor: { tileDescriptor: { productId: 1, tileId: 7, updateRegionId: 2 }, linkId: id }, isPositiveDirection: forward !== false, length: 50000 });
const shape = (l, pts) => ({ linkDescriptor: l.linkDescriptor, attributeMap: { 7: [{ value: { coordinateListValue: pts.map((p) => { const q = place(p[0], p[1]); return { latitude: q.lat, longitude: q.lon, coordinatesValid: true }; }) } }] } });
const SHAPES = { 1: [[0, -200], [0, 300]], 2: [[400, 700], [0, 300]], 3: [[400, 700], [900, 700]], 4: [] };

test('Both forms of a server\'s answer give the same roads', () => {
  const lean = { elements: ANSWER.elements.filter((e) => e.type === 'way').map((e) => ({ type: 'w', id: e.id, tags: Object.assign({ lanes: '', area: '' }, e.tags),
    geometry: { type: e.id === 3 ? 'Polygon' : 'LineString', coordinates: e.id === 3 ? [e.geometry.map((g) => [g.lon, g.lat])] : e.geometry.map((g) => [g.lon, g.lat]) } })) };
  assert.deepStrictEqual(osm.slim(lean, '200_-601', 1), osm.slim(ANSWER, '200_-601', 1));
  for (const bad of [null, {}, { type: 'LineString' }, { type: 'Point', coordinates: [1, 2] }, { type: 'LineString', coordinates: [null, 5, ['x', 1]] }]) {
    assert.deepStrictEqual(osm.slim({ elements: [{ type: 'w', id: 1, tags: { highway: 'primary' }, geometry: bad }] }, '1_1', 1).ways, []);
  }
  assert.throws(() => osm.slim({}, '1_1', 1));
});

test('The way ahead is put together from the links the navigation names', async () => {
  let now = 0;
  const asked = [], r = new NavRoute({ now: () => now, ask: (q) => { asked.push(q); return Promise.resolve({ linksAttributes: q.linkFilter.map((l) => shape(l, SHAPES[l.linkDescriptor.linkId])).reverse() }); } });
  assert.strictEqual(r.tick(), false, 'nothing to ask about');
  r.note({ value: { mainPathLinks: [link(1), link(2, false), link(3)] } });
  assert(r.tick());
  assert(asked[0].linkFilter.length === 3 && asked[0].attributeFilter.length === 1 && asked[0].attributeFilter[0].attributeId === 7);
  await settle();
  const line = r.line(Nav.flat([LON, LAT])).map((p) => p.map(Math.round));
  assert.deepStrictEqual(line, [[0, -200], [0, 300], [400, 700], [900, 700]], 'turned round where needed, joined, no doubles');
  now += 5000; assert.strictEqual(r.tick(), false, 'known links are not asked about again');
  r.note({ value: { mainPathLinks: [link(3), link(4)] } }); now += 5000; r.tick(); await settle();
  assert.deepStrictEqual(lineOf([{ pts: [[0, 0], [9, 0]], forward: true }, { pts: [[900, 0], [950, 0]] }]), [[0, 0], [9, 0]], 'a gap ends it');
  assert.strictEqual(lineOf([{ pts: null }]), null);
  for (const bad of [null, 5, {}, { mainPathLinks: 3 }, { mainPathLinks: [null, 4, {}] }]) assert.deepStrictEqual(pathOf(bad), []);
  // An answer without points, or none at all, leaves the map without a line.
  const empty = new NavRoute({ now: () => now, ask: () => Promise.resolve({ LinkRequestError: 1 }) });
  empty.note({ mainPathLinks: [link(1)] }); empty.tick(); await settle(); assert.strictEqual(empty.line((p) => p), null);
  const dead = new NavRoute({ now: () => now, ask: () => Promise.reject(new Error('x')) });
  dead.note({ mainPathLinks: [link(1)] });
  for (let i = 0; i < 20; i++) { now += 2000; dead.tick(); await settle(); }
  assert(dead.fails >= 3 && dead.fails < 6, 'rests after failures: ' + dead.fails);
});

function rig(mode, more) {
  const s = new SignalStore(), signals = kit(), out = { now: 1e6, s, signals, mode, log: [], asked: [], lease: { dns: ['1.1.1.1'] } };
  out.map = new NavMap(Object.assign({ values: s, signals, mode: () => out.mode, now: () => out.now, dataDir: temp(), readLease: () => out.lease,
    log: { info: (m) => out.log.push(m), warn: (m) => out.log.push(m) }, get: (url, o, cb) => { out.asked.push(url); out.reply = cb; return { abort() {} }; } }, more));
  out.map.use(true);
  out.run = (ms, kmh, each) => { let f; for (let i = 0; i < ms; i += 50) { out.now += 50; if (each) each(i); f = out.map.frame(out.now, 50, kmh === undefined ? 0 : kmh); } return f; };
  return out;
}

test('Off means off: no subscription, no question, no download', () => {
  const r = rig('off');
  const f = r.run(3000);
  assert(f.note === 'off' && f.car === null);
  assert.deepStrictEqual(Object.keys(r.signals.subs), []);
  assert(!r.asked.length && !r.signals.calls.length);
});

test('With saved roads only, the map never touches the network', async () => {
  const r = rig('saved');
  assert.strictEqual(r.run(100).note, 'place');
  await settle();
  assert.deepStrictEqual(Object.keys(r.signals.subs).sort(), SERVICES.map((x) => x[1]).concat(MAP_DATA).sort());
  assert.strictEqual(r.signals.subs[POS].instance, 'Main_Instance');
  r.signals.subs[POS].handlers.currentLocation(spot(0, 0));
  const f = r.run(4000);
  assert(f.note === 'empty' && f.car && r.asked.length === 0);
  assert.strictEqual(r.map.status().text, 'No roads saved here');
});

test('Downloading fills the map, the car drives over it, and nothing says where', async () => {
  const r = rig('download');
  r.run(100); await settle();
  let n = 0;
  const drive = () => { const at = Math.round((r.now - 1e6) / 50); if (at % 20 === 0) { n = (r.now - 1e6) / 1000 * 20; r.signals.subs[POS].handlers.currentLocation(spot(0, n)); } };
  let f = r.run(4000, 72, drive);
  assert.strictEqual(f.note, 'loading');
  assert(r.asked.length === 1 && /200_|10%2C/.test(r.asked[0]));
  r.reply(null, Buffer.from(JSON.stringify(ANSWER))); await until(() => r.map.saved.count() === 1);
  f = r.run(6000, 72, drive);
  assert.strictEqual(f.note, '');
  assert(f.roads.parts.vertices > 20 && f.roads.parts.bed !== Nav.EMPTY);
  assert(Math.abs(f.car[2]) < 0.05 && f.car[3] > 0.99, 'heading north, from how the car moves: ' + f.car);
  const first = f.roads.version;
  f = r.run(60000, 72, drive);
  assert(f.roads.version > first && f.roads.version - first < 14, 'new roads now and then: ' + (f.roads.version - first));
  assert(Math.hypot(f.car[0] - f.roads.at[0], f.car[1] - f.roads.at[1]) + Nav.reach(f.height) <= f.roads.reach + 60, 'the edge of the roads stays out of sight');
  assert.strictEqual(r.map.status().text, 'Live');
  const said = JSON.stringify([r.log, r.map.status()]);
  assert(!/10\.0|-30|200_/.test(said), said);
  // The position goes: the map holds on a moment, then says so.
  r.signals.subs[POS].available = false;
  f = r.run(2000, 72); assert(f.car, 'a short gap is bridged');
  f = r.run(20000, 72); assert(f.note === 'place' && !f.car);
  r.map.stop();
  await settle();
  assert(Object.keys(r.signals.subs).every((k) => r.signals.subs[k].closed));
});

test('The blue line shows only while BMW guides, and never for a phone', async () => {
  const r = rig('saved');
  r.signals.answer = (q) => ({ linksAttributes: q.linkFilter.map((l) => shape(l, SHAPES[l.linkDescriptor.linkId])) });
  r.run(100); await settle();
  r.signals.subs[POS].handlers.currentLocation(spot(0, 0));
  r.signals.subs[MAP_DATA].handlers.mpp({ mainPathLinks: [link(1), link(2, false), link(3)] });
  r.run(3000); await settle();
  let f = r.run(3000);
  assert.strictEqual(f.line.part, Nav.EMPTY);
  assert(r.signals.calls.length && r.signals.calls.every((c) => c.method === 'getDataAttributesForLinks' && c.iface === MAP_DATA), 'the only call there is');
  r.s.set('navigation.guided', true, r.now);
  f = r.run(3000);
  assert(f.line.part !== Nav.EMPTY && f.line.on);
  assert(r.map.status().text === 'No roads saved here');
  r.s.set('navigation.guided', false, r.now);
  assert.strictEqual(r.run(3000).line.part, Nav.EMPTY);
  // The signal comes from the guidance service: active, and no phone behind it.
  const road = load('road_signals');
  assert.deepStrictEqual([0, 'NONE', { value: 0 }, 1, 'CAR_PLAY', 2, { value: 'ANDROID_AUTO' }].map(road.phoneGuides), [false, false, false, true, true, true, true]);
});

test('A head unit with less room than asked keeps the nearest squares and a cushion for the app', () => {
  const limit = 3e6, files = {};
  const used = () => Object.keys(files).reduce((n, f) => n + files[f].length, 0);
  // A disk of its own: Windows may hold a file for a moment after it was removed.
  const disk = { mkdirSync() {}, readdirSync: () => Object.keys(files).map((f) => path.basename(f)), statSync: (f) => ({ size: files[f].length }), readFileSync: (f) => files[f],
    renameSync(a, b) { files[b] = files[a]; delete files[a]; }, unlinkSync(f) { if (!files[f]) throw new Error('none'); delete files[f]; },
    writeFileSync(f, d) {
      if (used() + d.length > limit) throw Object.assign(new Error('Unknown system error -122: Unknown system error -122, write'), { code: 'Unknown system error -122', errno: -122 });
      files[f] = d;
    } };
  const store = new NavStore('data', { fs: disk }), junk = (n) => require('crypto').randomBytes(n);
  for (let i = 0; i < 60; i++) {
    const key = '10_' + i;
    store.centre = key;
    assert.strictEqual(store.write(key, junk(70000)), '', key);
    assert(store.has(key), 'the square the car is in is always kept');
  }
  assert.strictEqual(used(), store.size());
  assert(limit - used() >= CUSHION - 70000, 'left for settings: ' + (limit - used()));
  assert(!store.has('10_0') && store.has('10_58'), 'the furthest went');
  // Hardly any room at all: no map, but no error either, and nothing half written.
  const tiny = new NavStore(temp(), { fs: Object.assign({}, fs, { writeFileSync() { throw Object.assign(new Error('x'), { code: 'ENOSPC' }); } }) });
  tiny.centre = '1_1';
  assert.strictEqual(tiny.write('1_1', junk(9)), FULL);
  assert.strictEqual(tiny.count(), 0);
});

test('The map leaves the cushion even where it would just fit, and asks for nothing twice', async () => {
  const disk = (limit) => {
    const files = {}, used = () => Object.keys(files).reduce((n, f) => n + files[f].length, 0);
    const no = () => Object.assign(new Error('Unknown system error -122'), { code: 'Unknown system error -122', errno: -122 });
    return { files, used, mkdirSync() {}, readdirSync: () => Object.keys(files).map((f) => path.basename(f)), statSync: (f) => ({ size: files[f].length }), readFileSync: (f) => files[f],
      renameSync(a, b) { files[b] = files[a]; delete files[a]; }, unlinkSync(f) { if (!files[f]) throw new Error('none'); delete files[f]; },
      writeFileSync(f, d) { if (used() + d.length > limit) throw no(); files[f] = d; },
      open(f, how, cb) { files[f] = Buffer.alloc(0); setImmediate(() => cb(null, f)); },
      write(f, b, from, n, at, cb) { const fits = used() + n <= limit; if (fits) files[f] = Buffer.concat([files[f], b]); setImmediate(() => (fits ? cb(null, n) : cb(no()))); },
      close(f, cb) { setImmediate(cb); }, unlink(f, cb) { delete files[f]; setImmediate(cb); } };
  };
  const junk = (n) => require('crypto').randomBytes(n), look = (s) => new Promise((r) => s.check(r));
  for (const limit of [2.0e6, 2.5e6, 3.1e6, 4e6, 9e6]) {
    const d = disk(limit), store = new NavStore('data', { fs: d });
    d.files[path.join('data', 'nav-map', 'room.tmp')] = junk(1000); // left by an app that was stopped
    for (let i = 0; i < 40; i++) {
      const key = '10_' + i;
      store.centre = key;
      assert.strictEqual(store.write(key, junk(62000)), '', limit + ' ' + key);
      await look(store);
      assert(store.has(key), limit + ': the car keeps its square');
      assert(limit - d.used() >= CUSHION, limit + ' leaves ' + (limit - d.used()));
      assert(d.used() === store.size() && !Object.keys(d.files).some((f) => /tmp$/.test(f)));
    }
    if (limit === 9e6) assert.strictEqual(store.count(), 40, 'enough room: nothing goes');
  }
  // A disk error that is not about room takes nothing away.
  const odd = disk(9e6), kept = new NavStore('data', { fs: odd });
  kept.write('1_1', junk(5000)); odd.open = (f, how, cb) => cb(Object.assign(new Error('x'), { code: 'EIO' }));
  await look(kept); assert(kept.count() === 1 && kept.most > 1e7);
  // No room at all: asked for once, said so, and not downloaded over and over.
  let now = 1e6, asked = 0, reply = null;
  const f = new NavFetch(new NavStore('data', { fs: disk(1000) }), { allowed: () => true, readLease: () => ({ dns: [] }), now: () => now, get: (u, o, cb) => { asked++; reply = cb; return { abort() {} }; } });
  f.store.centre = '200_-601';
  f.store.most = 0;
  f.tick(['200_-601']); reply(null, Buffer.from(JSON.stringify(ANSWER))); await until(() => !f.busy);
  for (let i = 0; i < 50; i++) { now += 1e6; f.tick(['200_-601']); }
  assert(asked === 1 && f.state === 'full', asked + ' ' + f.state);
  f.tick([]); assert.strictEqual(f.state, 'idle');
  f.store.most = 1e6; f.tick(['200_-601']); assert.strictEqual(asked, 2, 'asked again once it would fit');
});

test('A packed or oversized answer is refused without being opened', async () => {
  let now = 1e6, reply = null;
  const f = new NavFetch(new NavStore(temp()), { allowed: () => true, readLease: () => ({ dns: [] }), now: () => now, get: (url, o, cb) => { reply = cb; return { abort() {} }; } });
  const bomb = zlib.gzipSync(Buffer.alloc(120e6, 32)), before = process.memoryUsage().rss;
  assert(bomb.length < 200000);
  f.tick(['1_1']); reply(null, bomb);
  await until(() => !f.busy);
  assert.strictEqual(f.state, 'busy');
  assert(process.memoryUsage().rss - before < 20e6, 'memory grew by ' + (process.memoryUsage().rss - before));
  now += 1e6; f.tick(['1_1']); reply(null, Buffer.alloc(7e6, 32)); await until(() => !f.busy); assert.strictEqual(f.state, 'busy');
  for (const odd of [null, undefined, Buffer.alloc(0), Buffer.from([0x1f, 0x8b, 9, 9, 9]), Buffer.from('[]'), Buffer.from('null'), 'text']) {
    now += 1e6; f.tick(['1_1']); assert.strictEqual(f.busy, '1_1'); reply(null, odd);
    await until(() => !f.busy);
    assert(f.state === 'busy' && f.store.count() === 0, String(odd));
  }
});

test('Roads made a slice at a time are the same, and no slice holds the gauges up', () => {
  const ways = [];
  for (let i = 0; i < 6000; i++) { const a = i * 2.39996, r = Math.sqrt(i) * 24; ways.push({ rank: i % 13, lanes: i % 5, pts: [[Math.cos(a) * r, Math.sin(a) * r], [Math.cos(a) * r + 90, Math.sin(a) * r + 40], [Math.cos(a) * r + 160, Math.sin(a) * r - 30]] }); }
  const whole = Nav.roads(ways, [0, 0], 1800);
  assert(whole.vertices > Nav.MOST * 0.9);
  // Counted on a clock that ticks once a look: a slice ends soon after its time is up.
  let looks = 0, slices = 0;
  const job = new Nav.Job(ways, [0, 0], 1800);
  while (!job.step(2, () => looks++)) assert(++slices < 20000);
  assert(slices > 100, 'slices: ' + slices);
  Nav.PARTS.forEach((k) => { assert.deepStrictEqual(Buffer.from(job.parts[k].positions.buffer), Buffer.from(whole[k].positions.buffer), k); assert.deepStrictEqual(job.parts[k].indices, whole[k].indices); });
});

test('An error in the map takes away the map only, and says nothing of the place', () => {
  const said = [], o = engine({ log: { info() {}, warn: (m) => said.push(m) } });
  try {
    o.s.set('source.demo', true, o.now); o.s.set('vehicle.speed', 80, o.now); o.s.set('engine.rpm', 3000, o.now); o.run(1500);
    const car = () => Boolean(o.cr.layers.get(o.e.refs.deck.quads.car).opts.visible);
    assert(car());
    const frame = o.nav.frame; let calls = 0;
    o.nav.frame = () => { calls++; throw new TypeError('/data/nav-map/838_-1754.json.gz'); };
    o.s.set('vehicle.speed', 120, o.now); o.run(1500);
    assert(!car() && o.e.shown && o.e.lastText.nav_note.indexOf('PROBLEM') > 0);
    assert(o.e.lastText.speed.indexOf('75') > 0, 'the speed goes on: ' + o.e.lastText.speed);
    assert.strictEqual(calls, 1, 'not tried again at once');
    assert(said.length === 1 && /TypeError/.test(said[0]) && !/838|nav-map/.test(said[0]), said[0]);
    o.nav.frame = frame; o.run(61000);
    assert(car(), 'back after a minute');
  } finally { o.e.stop(); }
});

test('A speed that is no number leaves no trace in the map', () => {
  const o = engine(), sent = [], uniform = o.cr.uniform.bind(o.cr);
  o.cr.uniform = (ref, name, v, opts) => { if (/^u_(car|view|look|flow)$/.test(name)) sent.push(...Array.from(v)); return uniform(ref, name, v, opts); };
  try {
    o.s.set('source.demo', true, o.now); o.s.set('vehicle.speed', 90, o.now); o.run(500);
    for (const odd of ['x', {}, [], true, 1e300, -1e300, '80']) { o.s.set('vehicle.speed', odd, o.now); o.run(100); }
    o.s.map['vehicle.speed'] = { value: NaN, valid: true, at: o.now }; o.run(100);
    o.s.set('vehicle.speed', 90, o.now); o.run(500);
    assert(sent.length > 100 && sent.every((n) => typeof n === 'number' && isFinite(n) && Math.abs(n) < 1e7));
    const m = new Nav.Mover(); m.set(0, 0, 0, 0); assert(m.step(16, 16, 1e300).concat(m.step(32, 16, NaN), m.step(48, 16, 'x')).every(isFinite));
  } finally { o.e.stop(); }
});

test('Few squares are held in memory, and none once the theme is gone', async () => {
  const r = rig('saved');
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) { const k = (196 + i) + '_' + (-605 + j); assert.strictEqual(r.map.saved.save(k, osm.slim(ANSWER, k, 1)), ''); }
  r.run(100); await settle();
  for (let i = 0; i < 40; i++) { r.signals.subs[POS].handlers.currentLocation(spot(i * 400, i * 300)); r.run(3000, 60); assert(r.map.tiles.size <= 5 && Object.keys(r.map.saved.open).length <= 1); }
  assert(r.map.roads && r.map.roads.have);
  r.map.use(false);
  assert(r.map.tiles.size === 0 && !r.map.job);
});

function engine(more) {
  const cr = new ClusterRender('cluster_3d'), s = new SignalStore(), o = { cr, s, now: 50000, units: 'mph', fit: 'protected', strip: 'car', refused: [] };
  const nav = o.nav = new NavMap({ values: s, now: () => o.now, dataDir: null, mode: () => 'saved' });
  // As the renderer has it: new geometry for a part no sooner than a second after its last.
  const geometry = cr.geometry.bind(cr), last = {};
  o.sent = [];
  cr.geometry = (ref, part, g) => {
    const key = ref + ':' + part, ok = geometry(ref, part, g) && !(o.now - last[key] < 1000);
    if (ok) last[key] = o.now; else o.refused.push(part);
    o.sent.push({ at: o.now, ref, part, g });
    return ok;
  };
  o.e = new Cluster3DEngine(Object.assign({ client: cr, signals: s, navMap: nav, now: () => o.now, enabled: () => true, live: () => true, settleMs: 0, log: quiet,
    themeProvider: () => BUNDLED_THEMES.find((t) => t.id === (o.theme || 'crystal-deck-nav')), units: () => o.units, panelFit: () => o.fit, bottomStrip: () => o.strip }, more));
  cr.emit('ready');
  o.run = (ms) => { for (let i = 0; i < ms; i += 16) { o.now += 16; o.e.tick(); } };
  return o;
}

test('The theme draws within the renderer\'s limits and moves the map with the car', () => {
  const o = engine();
  try {
    o.s.set('source.demo', true, o.now); o.s.set('vehicle.speed', 100, o.now); o.s.set('engine.rpm', 3000, o.now); o.s.set('transmission.gear', '4', o.now);
    o.run(2000);
    const q = o.e.refs.deck.quads, roads = o.cr.layers.get(q.roads), layers = Array.from(o.cr.layers.values());
    const at = () => roads.uniforms['3:u_car'].v.split(' ').map(Number);
    const before = at(); o.run(1000); const after = at();
    assert(Math.abs(Math.hypot(after[0] - before[0], after[1] - before[1]) - 27.8) < 1.5, 'moves at the car\'s speed');
    for (const p of ['4', '5', '6', '7']) assert.strictEqual(roads.uniforms[p + ':u_car'].v, roads.uniforms['3:u_car'].v);
    assert.strictEqual(o.refused.length, 0);
    const mem = o.e.memoryStats();
    assert.strictEqual(layers.filter((l) => l.kind !== 'asset').length, mem.layers);
    assert(mem.layers < 48 && layers.filter((l) => l.kind === 'asset').length <= 16, JSON.stringify(mem));
    assert(mem.rendererBytes < 9 * 1024 * 1024, 'memory ' + mem.rendererBytes);
    // From back to front: ground, roads, car, glass with the gauges, signs, words.
    const z = (k) => o.cr.layers.get(q[k]).opts.z;
    assert(z('roads') < z('car') && z('car') < z('glass') && z('glass') === z('speed') && z('glass') < z('limit'));
    assert(!q.road && !o.e.refs.cube && !q.signRoad);
    // The glass leaves the gauges' areas out, to the pixel.
    ['speed', 'revs', 'temps', 'fuel'].forEach((k, i) => { const b = o.cr.layers.get(q[k]).opts; assert.strictEqual(o.cr.layers.get(q.glass).uniforms['0:u_hole' + i].v, [b.x, b.y, b.w, b.h].join(' ')); });
    assert(o.e.lastText.nav_street.indexOf('Kennedy') > 0 && o.e.status().nav.text === 'Demo roads');
    // A gear change does not put the glass cube over the map.
    o.s.set('transmission.gear', '5', o.now); o.run(400);
    // Another theme lets go of the map, and this one takes it up again.
    o.theme = 'crystal-deck-3d'; o.run(100); assert.strictEqual(o.nav.used, false); assert(o.e.refs.cube);
    o.theme = 'crystal-deck-nav'; o.run(1500); assert.strictEqual(o.nav.used, true);
    assert(o.cr.layers.get(o.e.refs.deck.quads.roads).parts.get(5).geometry.length > 1000, 'the roads are sent again');
    // Off the demo there is no car on the map, and the reason is on the panel.
    o.s.set('source.demo', false, o.now); o.run(100);
    const quads = o.e.refs.deck.quads;
    assert(!o.cr.layers.get(quads.car).opts.visible && !o.cr.layers.get(quads.roads).opts.visible && !o.cr.layers.get(quads.pill).opts.visible);
    assert(o.e.lastText.nav_note.indexOf('WAITING') > 0);
  } finally { o.e.stop(); assert.strictEqual(o.cr.layers.size, 0); }
});

const TOO_SOON = "a part's geometry is replaced at most once a second";
const onMap = (o) => o.sent.filter((s) => s.ref === o.e.refs.deck.quads.roads);

// 0.18.0 sent the stand-ins and the first roads within the same second. The
// renderer refused them and the app went back to the theme before.
test('No part of the map is renewed within a second, whatever the map has to show', () => {
  for (const demo of [false, true]) {
    const o = engine();
    try {
      o.s.set('source.demo', demo, o.now); o.s.set('vehicle.speed', 130, o.now); o.run(20000);
      assert.deepStrictEqual(o.refused, []);
      const parts = {};
      onMap(o).forEach((s) => { (parts[s.part] = parts[s.part] || []).push(s); });
      assert.strictEqual(Object.keys(parts).length, 5);
      Object.keys(parts).forEach((p) => {
        parts[p].slice(1).forEach((s, i) => assert(s.at - parts[p][i].at >= 1100, 'part ' + p));
        assert(demo ? parts[p].length > 1 && parts[p][1].at - parts[p][0].at < 2000 : parts[p].length === 1, 'part ' + p + ' sent ' + parts[p].length);
      });
    } finally { o.e.stop(); }
  }
});

test('A renderer that refuses roads for coming too soon gets them again, and the theme stays', () => {
  const back = [], o = engine({ onReject: (prior) => back.push(prior.id) });
  try {
    o.s.set('source.demo', true, o.now); o.s.set('vehicle.speed', 0, o.now); o.run(3000);
    const ref = o.e.refs.deck.quads.roads, shown = {};
    onMap(o).forEach((s) => { shown[s.part] = s.g; });
    const before = o.sent.length;
    o.cr.emit('refused', 'mesh', ref, TOO_SOON); o.cr.emit('refused', 'mesh', ref, TOO_SOON);
    o.run(1100); assert.strictEqual(o.sent.length, before, 'not at once');
    o.run(400);
    const again = o.sent.slice(before);
    assert.deepStrictEqual(again.map((s) => s.part), [3, 4, 5, 6, 7]);
    again.forEach((s) => assert.strictEqual(s.g, shown[s.part]));
    o.run(5000); assert.strictEqual(o.sent.length, before + 5, 'once is enough');
    assert(o.e.shown && !o.e.failed && !o.e.renderError && !back.length && o.e.mountedTheme.id === 'crystal-deck-nav');
  } finally { o.e.stop(); }
});

test('Roads the renderer has no room for take away the map only', () => {
  const said = [], back = [], o = engine({ onReject: (prior) => back.push(prior.id), log: { info() {}, warn: (m) => said.push(m) } });
  try {
    o.s.set('source.demo', true, o.now); o.s.set('vehicle.speed', 60, o.now); o.run(3000);
    const ref = o.e.refs.deck.quads.roads, car = () => Boolean(o.cr.layers.get(o.e.refs.deck.quads.car).opts.visible);
    assert(car());
    for (let i = 0; i < 4; i++) o.cr.emit('refused', 'mesh', ref, "the service's pixel memory is full");
    o.run(1500);
    assert(!car() && o.e.shown && !o.e.failed && !back.length && o.e.lastText.nav_note.indexOf('PROBLEM') > 0);
    assert(said.length === 1 && /memory is full/.test(said[0]), said.join());
    o.run(62000);
    assert(car() && onMap(o).slice(-5).some((s) => s.g.positions.length > 1000), 'back after a minute, with its roads');
    // The gauges' own mesh is another matter: without it the theme is not whole.
    o.cr.emit('refused', 'mesh', o.e.refs.mesh, 'an index past the vertices');
    assert(o.e.failed && /Crystal Deck Nav \/ mesh/.test(o.e.renderError));
  } finally { o.e.stop(); }
});

test('A clock set back while driving does not hold the roads up', () => {
  const o = engine();
  try {
    o.s.set('source.demo', true, o.now); o.s.set('vehicle.speed', 0, o.now); o.run(200);
    o.now -= 40000; const from = o.sent.length; o.run(400);
    assert(o.sent.slice(from).length === 5, 'sent ' + o.sent.slice(from).length);
  } finally { o.e.stop(); }
});

test('Every fit, unit and strip setting builds, and the words fit their lines', () => {
  const o = engine();
  try {
    o.s.set('source.demo', true, o.now); o.s.set('vehicle.speed', 40, o.now);
    for (o.fit of ['protected', 'extra', 'original']) for (o.strip of ['car', 'full']) for (o.units of ['mph', 'kmh']) {
      o.run(64);
      const h = o.strip === 'car' ? 646 : 720;
      o.cr.layers.forEach((l) => { if (l.kind !== 'asset' && l.opts.y < 646) assert(l.opts.x >= 0 && l.opts.y >= 0 && l.opts.x + l.opts.w <= 1920 && l.opts.y + l.opts.h <= h, JSON.stringify(l.opts)); });
    }
  } finally { o.e.stop(); }
  const { layoutLine } = load('text'), font = load('font_sans'), { box } = load('crystal_nav_native');
  const fits = (key, words) => { const b = box(key), lay = layoutLine([{ text: words, secondary: false }], font, b.w / b.h, 0.5, b.tracking, 0.8, true);
    assert.strictEqual(Array.from(lay.codes).filter((c) => c >= 0).length, words.length, words); };
  Object.keys(Nav.NOTES).forEach((k) => { fits('note', Nav.NOTES[k][0]); fits('hint', Nav.NOTES[k][1]); });
  fits('credit', '(c) OpenStreetMap');
});

// The cluster compiles shaders in its render loop and restarts when that stalls. See the same test for Crystal Deck.
test('The shaders stay short and free of loops, and few enough to load at once', () => {
  const names = Object.keys(GL).filter((k) => !/_VS$/.test(k));
  for (const key of Object.keys(GL)) {
    const code = GL[key].replace(/\/\/[^\n]*/g, '');
    assert(!/\b(for|while|do)\b/.test(code), key + ' has a loop');
    // What each function does, times how often main reaches it.
    const fns = {};
    let rest = code;
    for (let m; (m = /\b(?:void|float|vec[234]|mat3)\s+(\w+)\s*\(([^)]*)\)\s*\{/.exec(rest));) {
      let depth = 1, i = m.index + m[0].length;
      const start = i;
      while (depth) { const c = rest[i++]; depth += c === '{' ? 1 : c === '}' ? -1 : 0; }
      fns[m[1]] = rest.slice(start, i - 1);
      rest = rest.slice(0, m.index) + rest.slice(i);
    }
    const cost = (name, what) => (fns[name].match(what) || []).length + Object.keys(fns).filter((f) => f !== name)
      .reduce((sum, f) => { const n = (fns[name].match(new RegExp('\\b' + f + '\\s*\\(', 'g')) || []).length; return n ? sum + n * cost(f, what) : sum; }, 0);
    const reads = cost('main', /texture2D\s*\(/g), ops = cost('main', /[-+*\/](?!=)|\b(?:pow|exp|smoothstep|mix|clamp|normalize|dot|max|min|step|fract|cos|sin|sqrt|length)\s*\(/g);
    if (process.env.SHOW_COST) console.log(key, reads, ops);
    assert(reads <= 3, key + ' reads ' + reads + ' textures');
    assert(ops <= 330, key + ' has about ' + ops + ' operations');
  }
  // Two more for text and the strip, one for Crystal Deck's tiles, one for its figures.
  assert(names.length + 4 <= 16, names.length + ' shaders');
});

test('Crystal Deck\'s own shaders are untouched by the open versions', () => {
  const deck = load('crystal_deck_gl');
  assert(deck.DECK_SPEED.indexOf('u_clear') < 0 && GL.NAV_SPEED.indexOf('u_clear') > 0);
  assert(deck.DECK_REVS.length < GL.NAV_REVS.length);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('PASS: ' + name); } catch (e) { failed++; console.log('FAIL: ' + name + '\n' + (e && e.stack || e)); }
  }
  console.log(failed ? failed + ' FAILED' : 'All ' + tests.length + ' passed on Node ' + process.version);
  process.exit(failed ? 1 : 0);
})();
