'use strict';
// The downloaded map: asking for a square, keeping it, laying the path onto it, and what the picture takes from it.
// Every place and road here is invented (a made-up town at 10 degrees north, 20 east).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const EventEmitter = require('node:events');
const osm = require('../apps/road_sight/osm');
const { Store } = require('../apps/road_sight/mapstore');
const net = require('../apps/road_sight/mapnet');
const mm = require('../apps/road_sight/mapmatch');
const { Maps } = require('../apps/road_sight/maps');
const ahead = require('../apps/road_sight/ahead');
const view = require('../apps/road_sight/view');
const drive = require('../apps/road_sight/drive');
const { Steady } = require('../apps/road_sight/steady');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const app = path.join(__dirname, '..', 'apps', 'road_sight');
const spec = JSON.parse(fs.readFileSync(path.join(app, 'app.json'), 'utf8'));
const texts = cv => cv.texts.map(t => t.text);

// ---- an invented town: metres east and north of its middle, turned into the map server's kind of answer ----
const LAT0 = 10.02, LON0 = 20.02, KEY = '200_400';
const place = (x, y) => ({ lat: LAT0 + y / 110540, lon: LON0 + x / (111320 * Math.cos(LAT0 * Math.PI / 180)) });
const way = (id, tags, pts) => ({ type: 'way', id: id, bounds: {}, geometry: pts.map(p => place(p[0], p[1])), tags: tags });
const node = (id, tags, x, y) => Object.assign({ type: 'node', id: id, tags: tags }, place(x, y));
function town() {
    return { version: 0.6, generator: 'invented', elements: [
        // the main road, driven eastwards: four lanes in all, then three one way with arrows before the lights, then one each way
        way(1, { highway: 'primary', lanes: '4', name: 'Main Road' }, [[0, 0], [100, 0], [200, 0], [300, 0]]),
        way(2, { highway: 'primary', 'lanes:forward': '3', 'lanes:backward': '2', 'turn:lanes:forward': 'left|through|through;right' }, [[300, 0], [350, 0], [400, 0]]),
        way(4, { highway: 'primary', lanes: '2' }, [[400, 0], [410, 0], [500, 0], [600, 0], [680, 0]]),
        way(7, { highway: 'primary', lanes: '2' }, [[680, 0], [692, 0], [700, 0], [800, 0]]),   // the same road, cut in two on the map 12 m before a sign
        // a side road from the south at 200 m, a cross road with traffic lights at 400 m, another crossing at 700 m
        way(5, { highway: 'residential' }, [[200, 0], [200, -8], [200, -120]]),
        way(3, { highway: 'secondary', lanes: '2' }, [[400, -150], [400, 0], [400, 150]]),
        way(6, { highway: 'residential' }, [[700, -50], [700, 0], [700, 50]]),
        // the other carriageway of a road beside it, one way westwards, 8 m to the north: never the path's
        way(8, { highway: 'primary', oneway: 'yes', lanes: '2' }, [[800, 8], [400, 8], [0, 8]]),
        // not for cars, and not a line: left out
        way(9, { highway: 'footway' }, [[0, 5], [50, 5]]),
        way(10, { highway: 'residential' }, [[0, 0]]),
        node(100, { highway: 'traffic_signals' }, 400, 0),
        node(101, { highway: 'stop' }, 200, -8),                             // on the side road: for those coming out of it
        node(102, { highway: 'stop' }, 410, 0),                              // just past the lights: for those coming the other way
        node(103, { highway: 'stop' }, 692, 0),                              // just before the crossing at 700 m: for us
        node(104, { highway: 'give_way', direction: 'backward' }, 500, 0),   // mapped for the other direction
        node(105, { highway: 'give_way', direction: 'forward' }, 600, 0),    // mapped for ours
        node(106, { highway: 'crossing' }, 100, 0),
        { type: 'node', id: 107, lat: 'x', lon: 1, tags: { highway: 'stop' } }, null, 7] };
}
// the path as BMW's map would have it: the same road, 3 m to its right, from 20 m to 780 m
const pathPlaces = () => { const out = []; for (let x = 20; x <= 780; x += 20) { const p = place(x, -3); out.push([p.lon, p.lat]); } return out; };
function roadOf(s) {
    const places = pathPlaces(), origin = places[0], pts = ahead.local(places, origin), at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { line: { pts: pts, at: at, len: at[at.length - 1] }, origin: origin, key: 'path-1', s: s === undefined ? null : s };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'road-sight-map-'));

test('a square of the map: its name, its edges, the squares round it, and the question for it', () => {
    assert.equal(osm.keyOf(10.02, 20.02), KEY); assert.equal(osm.keyOf(38.97, -94.68), '779_-1894'); assert.equal(osm.keyOf(-0.01, -0.01), '-1_-1');
    assert.equal(osm.keyOf(10.05, 20.05), '201_401', 'an edge belongs to the square north and east of it');
    assert.deepEqual(osm.boxOf(KEY), [10, 20, 10.05, 20.05]); assert.deepEqual(osm.boxOf('779_-1894'), [38.95, -94.7, 39, -94.65]);
    assert.ok(osm.isKey(KEY) && osm.isKey('-1_-1') && !osm.isKey('200') && !osm.isKey('200_400.json') && !osm.isKey('../200_400') && !osm.isKey(7));
    const round = osm.around(KEY, 30);
    assert.equal(round.length, 30); assert.equal(round[0], KEY); assert.equal(new Set(round).size, 30);
    assert.deepEqual(round.slice(1, 5).sort(), ['199_400', '200_399', '200_401', '201_400'], 'the nearest first');
    assert.ok(round.every(k => { const p = k.split('_').map(Number); return Math.abs(p[0] - 200) <= 3 && Math.abs(p[1] - 400) <= 3; }));
    const q = osm.query(KEY);
    assert.ok(q.indexOf('(10,20,10.05,20.05)') > 0); assert.ok(/^\[out:json\]\[timeout:25\];/.test(q) && /out tags geom qt;$/.test(q));
    assert.ok(q.indexOf('residential') > 0 && q.indexOf('traffic_signals') > 0 && q.indexOf('service') < 0 && q.indexOf('footway') < 0, 'roads a car drives on, and the signs on them');
});

test('the server\'s answer is made slim and opened again: roads with their lanes and arrows, lights and signs, and nothing else', () => {
    const slim = osm.slim(town(), KEY, 20424);
    assert.deepEqual([slim.v, slim.key, slim.day, slim.ways.length, slim.nodes.length], [1, KEY, 20424, 8, 6], 'the footway, the one-point way, the crossing and the broken entries are left out');
    assert.ok(JSON.stringify(slim).indexOf('Main Road') < 0, 'no names are kept');
    const tile = osm.open(JSON.parse(JSON.stringify(slim)));
    const main = tile.ways.filter(w => w.id === 1)[0], arrows = tile.ways.filter(w => w.id === 2)[0], other = tile.ways.filter(w => w.id === 8)[0];
    assert.deepEqual([main.cls, main.lanes, main.one, main.pts.length], ['primary', 4, 0, 4]);
    const first = place(0, 0), last = place(300, 0);
    assert.ok(Math.abs(main.pts[0][0] - first.lon) < 2e-6 && Math.abs(main.pts[0][1] - first.lat) < 2e-6 && Math.abs(main.pts[3][0] - last.lon) < 2e-6, 'places survive to a fraction of a metre');
    assert.deepEqual([arrows.f, arrows.b, arrows.tf], [3, 2, 'left|through|through;right']); assert.equal(other.one, 1);
    assert.deepEqual(tile.nodes.map(n => n.kind + n.facing), ['light0', 'stop0', 'stop0', 'stop0', 'yield-1', 'yield1']);
    // what is not a map answer, or not a square of this form, is refused
    assert.throws(() => osm.slim({ remark: 'busy' }, KEY, 1)); assert.throws(() => osm.slim(null, KEY, 1)); assert.throws(() => osm.slim('<html>', KEY, 1));
    assert.equal(osm.open({ v: 2, ways: [], nodes: [] }), null); assert.equal(osm.open(null), null); assert.equal(osm.open({ v: 1, ways: 'x', nodes: [] }), null);
    assert.deepEqual(osm.open({ v: 1, key: KEY, ways: [{ i: 1, c: 0, p: [1, 2, 3] }, null, { i: 2, c: 99, p: [10000000, 20000000, 5, 5] }], nodes: [[9, 0, 1, 1], 'x'] }).ways.map(w => w.cls), ['residential']);
    // tags are read strictly: only whole lane counts, only the documented arrows
    const odd = osm.slim({ elements: [way(1, { highway: 'primary', lanes: '2.5', 'turn:lanes': 'left|<script>', oneway: '-1', layer: '1' }, [[0, 0], [10, 0]]),
        way(2, { highway: 'motorway', lanes: '40' }, [[0, 0], [10, 0]]), way(3, { highway: 'trunk', junction: 'roundabout', bridge: 'yes' }, [[0, 0], [10, 0]])] }, KEY, 1).ways;
    assert.deepEqual(odd.map(w => [w.l || 0, w.t || '', w.o || 0, w.y || 0, w.r || 0]), [[0, '', -1, 1, 0], [0, '', 1, 0, 0], [0, '', 1, 1, 1]]);
});

test('the lanes of a road in the direction driven, and its arrows', () => {
    const w = more => Object.assign({ one: 0, lanes: 0, f: 0, b: 0, middle: 0, turn: '', tf: '', tb: '' }, more);
    assert.deepEqual(osm.lanesFor(w({ lanes: 4 }), true), { n: 2, arrows: null, how: 'half of 4' });
    assert.deepEqual(osm.lanesFor(w({ lanes: 5 }), false), { n: 2, arrows: null, how: 'half of 5, taking one as a middle lane' });
    assert.deepEqual(osm.lanesFor(w({ lanes: 5, middle: 1 }), true).n, 2); assert.deepEqual(osm.lanesFor(w({ lanes: 1 }), true).n, 1);
    assert.deepEqual(osm.lanesFor(w({ lanes: 5, f: 3, b: 2 }), true), { n: 3, arrows: null, how: '' }); assert.equal(osm.lanesFor(w({ lanes: 5, f: 3, b: 2 }), false).n, 2);
    assert.deepEqual(osm.lanesFor(w({}), true), { n: null, arrows: null, how: '' }, 'no lanes mapped: not known');
    // one way: all lanes are ours, driven the way it is mapped; against it there is nothing to say
    assert.deepEqual(osm.lanesFor(w({ one: 1, lanes: 3, turn: 'left|through|right' }), true), { n: 3, arrows: [['LEFT'], ['STRAIGHT_ON'], ['RIGHT']], how: '' });
    assert.equal(osm.lanesFor(w({ one: 1, lanes: 3 }), false).n, null); assert.equal(osm.lanesFor(w({ one: -1, lanes: 2 }), false).n, 2);
    // arrows: by direction on a two-way road; they give the count where none is mapped; not used where they do not fit it, or say nothing
    assert.deepEqual(osm.lanesFor(w({ f: 3, tf: 'left|through|through;right', tb: 'left|' }), true).arrows, [['LEFT'], ['STRAIGHT_ON'], ['STRAIGHT_ON', 'RIGHT']]);
    assert.deepEqual(osm.lanesFor(w({ tb: 'left|none' }), false), { n: 2, arrows: [['LEFT'], []], how: '' });
    assert.equal(osm.lanesFor(w({ f: 2, tf: 'left|through|right' }), true).arrows, null); assert.equal(osm.lanesFor(w({ f: 2, tf: 'none|none' }), true).arrows, null);
    assert.deepEqual(osm.arrowsOf('slight_left;through||sharp_right|reverse|merge_to_left'), [['SLIGHT_LEFT', 'STRAIGHT_ON'], [], ['HARD_RIGHT'], ['UTURN_LEFT'], []]);
});

test('the map on the head unit: squares are written packed, read back, counted and removed; a broken one is not used', () => {
    const dir = tmp(), store = new Store(dir), slim = osm.slim(town(), KEY, 20424);
    assert.equal(store.test(), ''); assert.deepEqual([store.count(), store.size(), store.has(KEY)], [0, 0, false]); assert.equal(store.load(KEY), null);
    assert.equal(store.save(KEY, slim), ''); assert.equal(store.save('201_400', osm.slim({ elements: [] }, '201_400', 1)), '');
    assert.deepEqual([store.count(), store.has(KEY), store.has('1_1')], [2, true, false]); assert.ok(store.size() > 200 && store.size() < 4000, 'packed: ' + store.size());
    assert.equal(store.load(KEY).ways.length, 8); assert.equal(store.load(KEY), store.load(KEY), 'a square is opened once and held');
    assert.deepEqual(fs.readdirSync(path.join(dir, 'map')).sort(), ['200_400.json.gz', '201_400.json.gz'], 'in the app\'s own folder, nothing else left behind');
    // another start of the app finds them again
    const again = new Store(dir); assert.equal(again.count(), 2); assert.equal(again.load(KEY).nodes.length, 6);
    // a name that is not a square's is never written
    assert.notEqual(again.save('../evil', slim), ''); assert.notEqual(again.save('200_400.json', slim), '');
    // a file that is not a packed square: not used, and the app carries on
    fs.writeFileSync(path.join(dir, 'map', '5_5.json.gz'), 'not packed'); fs.writeFileSync(path.join(dir, 'map', 'notes.txt'), 'x');
    const third = new Store(dir); assert.equal(third.count(), 3); assert.equal(third.load('5_5'), null);
    assert.match(third.error, /^a square could not be read \([A-Za-z_]+\)$/, 'the kind of error only: its text would name the file, and so the square');
    assert.equal(third.clear(), 3); assert.deepEqual([third.count(), third.size()], [0, 0]); assert.deepEqual(fs.readdirSync(path.join(dir, 'map')), ['notes.txt'], 'only its own squares are removed');
    // without a data folder nothing is kept, and nothing breaks
    const none = new Store(undefined); assert.equal(none.count(), 0); assert.notEqual(none.save(KEY, slim), ''); assert.notEqual(none.test(), ''); assert.equal(none.load(KEY), null);
});

// A stand-in for https.request: answers with what `reply(settings, body)` gives ({ status, headers, body } or an Error).
function fakeRequest(reply, seen) {
    return (settings, onResponse) => {
        const req = new EventEmitter(); let sent = null;
        req.setTimeout = () => {}; req.destroy = () => { req.destroyed = true; };
        req.end = data => {
            sent = data ? data.toString('utf8') : null; seen.push({ settings: settings, body: sent });
            setImmediate(() => {
                const r = reply(settings, sent);
                if (r instanceof Error) { req.emit('error', r); return; }
                const res = new EventEmitter(); res.statusCode = r.status; res.headers = r.headers || {};
                onResponse(res);
                (Array.isArray(r.body) ? r.body : [r.body]).forEach(part => res.emit('data', Buffer.isBuffer(part) ? part : Buffer.from(part)));
                res.emit('end');
            });
        };
        return req;
    };
}
const ask = (key, opts) => new Promise(resolve => net.fetchSquare(key, 20424, opts, (error, tile, info) => resolve({ error: error, tile: tile, info: info })));

test('the question to the map server: only to that server, packed answers unpacked, refusals and broken answers told apart', async () => {
    const seen = [], packed = zlib.gzipSync(Buffer.from(JSON.stringify(town())));
    let reply = () => ({ status: 200, headers: { 'content-encoding': 'gzip' }, body: [packed.slice(0, 100), packed.slice(100)] });
    const opts = { request: fakeRequest((s, b) => reply(s, b), seen), leasePath: null, version: '0.9.2' };
    const good = await ask(KEY, opts);
    assert.equal(good.error, null); assert.equal(good.tile.ways.length, 8); assert.equal(good.info.wire, packed.length);
    const sent = seen[0];
    assert.deepEqual([sent.settings.host, sent.settings.port, sent.settings.method, sent.settings.path], [net.HOST, 443, 'POST', '/api/interpreter']);
    assert.equal(net.HOST, 'overpass-api.de'); assert.equal(sent.settings.headers['user-agent'], 'RoadSight/0.9.2 (iDrive app)'); assert.equal(sent.settings.lookup, undefined);
    assert.equal(decodeURIComponent(sent.body.replace(/^data=/, '')), osm.query(KEY), 'the question names the square and nothing else');
    assert.ok(!/cookie|authorization|referer/i.test(Object.keys(sent.settings.headers).join(' ')));
    // not packed
    reply = () => ({ status: 200, body: JSON.stringify(town()) }); assert.equal((await ask(KEY, opts)).tile.nodes.length, 6);
    // the server asks to wait, or is busy: worth trying again. Another refusal, or an answer that is no map: not
    reply = () => ({ status: 429, body: 'slow down' }); let r = await ask(KEY, opts); assert.match(r.error.message, /429/); assert.equal(r.error.again, true);
    reply = () => ({ status: 504, body: '' }); assert.equal((await ask(KEY, opts)).error.again, true);
    reply = () => ({ status: 400, body: 'bad' }); assert.equal((await ask(KEY, opts)).error.again, false);
    reply = () => ({ status: 200, body: '<html>busy</html>' }); r = await ask(KEY, opts); assert.match(r.error.message, /not a map/); assert.equal(r.error.again, false);
    reply = () => ({ status: 200, body: JSON.stringify({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 26 seconds.' }) });
    r = await ask(KEY, opts); assert.match(r.error.message, /could not finish/); assert.equal(r.error.again, true);
    reply = () => new Error('getaddrinfo ENOTFOUND'); r = await ask(KEY, opts); assert.match(r.error.message, /ENOTFOUND/); assert.equal(r.error.again, true);
    reply = () => ({ status: 200, headers: { 'content-encoding': 'gzip' }, body: 'not packed at all' }); assert.match((await ask(KEY, opts)).error.message, /unpacked/);
    reply = () => ({ status: 200, body: [Buffer.alloc(5 * 1024 * 1024), Buffer.alloc(4 * 1024 * 1024)] }); assert.match((await ask(KEY, opts)).error.message, /too large/);
    // a name that is not a square's never becomes a question
    const before = seen.length; assert.match((await ask('10,20,11,21', opts)).error.message, /not a square/); assert.equal(seen.length, before);
    // whether the server is there: a plain question that names nothing
    reply = () => ({ status: 200, body: 'Connected as: 1\n' });
    const reached = await new Promise(resolve => net.reach(opts, (error, info) => resolve({ error: error, info: info })));
    assert.equal(reached.info.status, 200); assert.deepEqual([seen[seen.length - 1].settings.method, seen[seen.length - 1].settings.path, seen[seen.length - 1].body], ['GET', '/api/status', null]);
});

test('names are looked up with the uplink\'s name servers; without an uplink the head unit\'s own lookup is left alone', async () => {
    const files = { '/run/mgu-uplink/lease.json': JSON.stringify({ dns: ['10.0.0.1', '10.0.0.2'] }) };
    const fakeFs = { existsSync: p => files[p] !== undefined, readFileSync: p => files[p] };
    const asked = [];
    function Resolver() { this.setServers = s => { asked.push(s); }; this.resolve4 = (host, cb) => cb(null, host === net.HOST ? ['192.0.2.7'] : []); }
    const deps = { fs: fakeFs, dns: { Resolver: Resolver } };
    assert.equal(net.leaseLookup('/nowhere/lease.json', deps), null); assert.equal(net.uplink('/nowhere/lease.json', deps), 'no uplink');
    assert.equal(net.uplink(net.LEASE, deps), 'uplink ready');
    const lookup = net.leaseLookup(net.LEASE, deps);
    assert.deepEqual(await new Promise(resolve => lookup(net.HOST, {}, (e, address, family) => resolve([e, address, family]))), [null, '192.0.2.7', 4]);
    assert.deepEqual(asked[0], ['10.0.0.1', '10.0.0.2']);
    assert.deepEqual(await new Promise(resolve => lookup(net.HOST, { all: true }, (e, list) => resolve(list))), [{ address: '192.0.2.7', family: 4 }]);
    assert.ok((await new Promise(resolve => lookup('example.invalid', (e) => resolve(e)))) instanceof Error);
    files[net.LEASE] = JSON.stringify({ dns: [] }); assert.equal(net.uplink(net.LEASE, deps), 'uplink without name servers');
    assert.ok((await new Promise(resolve => lookup(net.HOST, {}, e => resolve(e)))) instanceof Error);
    files[net.LEASE] = '{broken'; assert.equal(net.uplink(net.LEASE, deps), 'uplink not readable');
    // a request made with a lease carries that lookup
    const seen = [];
    files[net.LEASE] = JSON.stringify({ dns: ['10.0.0.1'] });
    await new Promise(resolve => net.reach({ request: fakeRequest(() => ({ status: 200, body: 'ok' }), seen), leasePath: net.LEASE, fs: fakeFs, dns: deps.dns }, resolve));
    assert.equal(typeof seen[0].settings.lookup, 'function');
});

test('a download: one square at a time, with a pause between; a busy server is waited for; it stops when switched off, when told, or when nothing works', () => {
    const dir = tmp(), store = new Store(dir);
    let clock = 1000, allowed = true, calls = [], answer = key => [null, osm.slim({ elements: [] }, key, 1), { wire: 500, ms: 900 }];
    const fetch = (key, day, opts, done) => { calls.push(key); const handle = { destroyed: false, destroy() { this.destroyed = true; } }; pending = () => { pending = null; done.apply(null, answer(key)); }; return handle; };
    let pending = null;
    const down = new net.Downloader(store, { allowed: () => allowed, fetch: fetch, now: () => clock });
    const finish = () => { const p = pending; assert.ok(p, 'a question is out'); p(); };
    assert.equal(down.add(['1_1', '1_2', '1_3', 'bad name', '1_1'], true), 3); assert.equal(down.status().state, 'waiting');
    down.tick(clock); assert.deepEqual(calls, ['1_1']); assert.equal(down.status().state, 'working');
    down.tick(clock); assert.equal(calls.length, 1, 'never two at once');
    finish(); assert.deepEqual([store.has('1_1'), down.status().done, down.status().left], [true, 1, 2]);
    down.tick(clock + net.PAUSE_MS - 1); assert.equal(calls.length, 1, 'a pause between two squares');
    clock += net.PAUSE_MS; down.tick(clock); assert.deepEqual(calls, ['1_1', '1_2']);
    // the server asks to wait: the same square again, later, and later still
    const busy = new Error('the server asks to wait (429)'); busy.again = true;
    answer = () => [busy]; finish(); assert.equal(down.status().note, 'the server asks to wait (429)');
    clock += net.WAIT_MS - 1; down.tick(clock); assert.equal(calls.length, 2);
    clock += 1; down.tick(clock); assert.deepEqual(calls.slice(2), ['1_2']); finish();
    clock += net.WAIT_MS * 2; down.tick(clock); assert.equal(calls.length, 4); finish();
    assert.deepEqual([down.status().failed, down.status().left], [1, 1], 'given up after three tries; the next square is tried');
    answer = key => [null, osm.slim({ elements: [] }, key, 1), { wire: 300, ms: 400 }];
    clock += net.PAUSE_MS; down.tick(clock); finish(); assert.deepEqual([store.has('1_3'), down.status().state, down.status().done, down.status().wire], [true, 'idle', 2, 800]);
    // squares already on the head unit are not asked for again
    assert.equal(down.add(['1_1', '1_3', '2_2'], true), 1);
    // switched off in the settings while it runs: stops, and the question that is out is dropped
    clock += net.PAUSE_MS; down.tick(clock); allowed = false; const out = pending; down.add(['3_3'], false); down.tick(clock);
    out(); assert.equal(store.has('2_2'), false, 'its answer is not kept'); assert.equal(down.status().state, 'stopped');
    down.tick(clock + 100000); assert.equal(down.status().state, 'stopped'); assert.match(down.status().note, /switched off/);
    // nothing works (no internet): after a few failures in a row it stops by itself
    allowed = true; calls = []; const dead = new Error('getaddrinfo ENOTFOUND'); dead.again = true; answer = () => [dead];
    down.add(['4_1', '4_2', '4_3'], true);
    for (let i = 0; i < 40 && down.pending(); i++) { clock += net.WAIT_MS * 3; down.tick(clock); if (pending) pending(); }
    assert.deepEqual([down.status().state, down.pending()], ['failed', 0]); assert.equal(calls.length, net.GIVE_UP);
    // told to stop
    answer = key => [null, osm.slim({ elements: [] }, key, 1), { wire: 1, ms: 1 }];
    down.add(['5_1', '5_2'], true); clock += net.WAIT_MS * 3; down.tick(clock); down.stop('stopped by you');
    assert.deepEqual([down.status().state, down.pending(), down.status().note], ['stopped', 0, 'stopped by you']);
});

test('the path is laid onto the map: the road it runs on, its lanes and arrows, and what joins and stands along it', () => {
    const tile = osm.open(osm.slim(town(), KEY, 1)), places = pathPlaces(), roads = new mm.Roads([tile, tile, null], places[0]);
    assert.equal(roads.ways.length, 8, 'a road that is in two squares is taken once'); assert.equal(roads.signs.length, 6);
    const found = mm.match(roads, mm.lineOf(roads.lay(places)));
    assert.ok(Math.abs(found.looked - 760) < 1 && found.matched > 750, found.matched + ' of ' + found.looked);
    assert.deepEqual(found.stretches.map(s => [s.way.id, s.forward, s.lanes.n, s.lanes.how]), [[1, true, 2, 'half of 4'], [2, true, 3, ''], [4, true, 1, 'half of 2'], [7, true, 1, 'half of 2']],
        'the main road eastwards; never the other carriageway beside it, which runs the other way');
    const near = (a, b) => Math.abs(a - b) <= 8;
    assert.ok(near(found.stretches[0].to, 280) && near(found.stretches[1].to, 380), found.stretches.map(s => s.to).join(','));
    assert.deepEqual(found.stretches[1].lanes.arrows, [['LEFT'], ['STRAIGHT_ON'], ['STRAIGHT_ON', 'RIGHT']]);
    const things = found.things.map(t => t.kind + (t.side ? ' ' + t.side : '') + ' ' + Math.round(t.s / 10) * 10);
    assert.deepEqual(things, ['road right 180', 'road left 380', 'road right 380', 'light 380', 'yield 580', 'stop 670', 'road left 680', 'road right 680'].sort((a, b) => Number(a.split(' ').pop()) - Number(b.split(' ').pop()) || 0),
        'the side road, the crossing with its lights, the sign mapped for our direction, the stop sign before the crossing: ' + things.join(' | '));
    const side = found.things.filter(t => t.kind === 'road')[0];
    assert.ok(Math.abs(side.angle + Math.PI / 2) < 0.05 && side.wide >= 5.5, 'the side road leaves at a right angle to the right');
    // the path the other way (westwards on the same road): the lanes and arrows of that direction, the signs for it
    const back = places.slice().reverse().map(p => [p[0], p[1] + 6 / 110540]), west = mm.match(roads, mm.lineOf(roads.lay(back)));
    assert.deepEqual(west.stretches.filter(s => s.way && s.way.id === 2).map(s => [s.forward, s.lanes.n, s.lanes.arrows]), [[false, 2, null]]);
    assert.ok(west.things.some(t => t.kind === 'stop' && Math.abs(t.s - 370) < 12), 'the stop sign past the lights is for this direction: ' + JSON.stringify(west.things.filter(t => t.kind === 'stop')));
    assert.ok(west.things.some(t => t.kind === 'yield' && Math.abs(t.s - 280) < 12)); assert.ok(!west.things.some(t => t.kind === 'yield' && Math.abs(t.s - 180) < 12));
    // a path where the map has no road: nothing is made up
    const far = pathPlaces().map(p => [p[0], p[1] + 0.004]), lost = mm.match(roads, mm.lineOf(roads.lay(far)));
    assert.equal(lost.matched, 0); assert.deepEqual(lost.things, []); assert.ok(lost.stretches.every(s => s.way === null && s.lanes.n === null));
});

test('what the picture takes from it: the lanes here as a lane row, the rows further on, and what lies ahead by distance', () => {
    const tile = osm.open(osm.slim(town(), KEY, 1)), places = pathPlaces(), roads = new mm.Roads([tile], places[0]), found = mm.match(roads, mm.lineOf(roads.lay(places)));
    let v = mm.view(found, 100);
    assert.deepEqual([v.row.lanes.length, v.row.car, v.row.source, v.row.how, v.row.plate], [2, null, 'map', 'half of 4', true]);
    // the whole road here, for the picture that is drawn from the map first: four lanes in all are two each way
    assert.deepEqual([v.road.n, v.road.against, v.road.middle, v.road.guess, v.road.oneway, v.road.how], [2, 2, 0, false, false, 'half of 4']);
    assert.ok(Math.abs(v.road.len - 180) <= 8, 'and for how far: ' + v.road.len);
    assert.deepEqual(v.row.lanes[0], { take: [], other: [], on: false, info: 'NONE' });
    assert.equal(v.row.next.length, 1, 'the row with arrows before the lights is the next one'); assert.ok(Math.abs(v.row.next[0].toGo - 180) <= 8);
    assert.deepEqual(v.row.next[0].lanes.map(l => l.take), [['LEFT'], ['STRAIGHT_ON'], ['STRAIGHT_ON', 'RIGHT']]);
    assert.deepEqual(v.things.map(t => t.kind + ' ' + t.side + ' ' + Math.round(t.x / 10) * 10), ['road right 80'], 'within 260 m: the side road');
    v = mm.view(found, 300);
    assert.deepEqual([v.row.lanes.length, v.row.plate, v.row.next.length], [3, true, 0]); assert.deepEqual(v.row.lanes[2].take, ['STRAIGHT_ON', 'RIGHT']);
    assert.deepEqual([v.road.n, v.road.against, v.road.guess], [3, 2, false], 'three forward, two backward, as mapped');
    assert.deepEqual(v.things.map(t => t.kind).sort(), ['light', 'road', 'road'], 'the crossing with its lights; the sign 280 m on is beyond what is drawn');
    assert.deepEqual(mm.view(found, 300, 300).things.map(t => t.kind).sort(), ['light', 'road', 'road', 'yield']);
    v = mm.view(found, 450); assert.deepEqual([v.row.lanes.length, v.row.plate], [1, false], 'no arrows here or ahead: lanes, but no plate');
    // the car's place on the path not known: the lanes of the path's beginning, and nothing placed ahead
    v = mm.view(found, null); assert.equal(v.row.lanes.length, 2); assert.deepEqual(v.things, []);
    assert.equal(v.road, null, 'and no road to lay out: which stretch the car is on is not known');
    assert.deepEqual(mm.view(null, 10), { row: null, things: [], lanes: null, road: null });
});

test('the map in the running app: nothing is fetched until it is allowed and asked for; then the squares round the car; and no place is ever shown', () => {
    const dir = tmp(); let clock = 5000; const settings = { mapOnline: false, mapFetch: false, osmDraw: true, mapParking: false }, fetched = [];
    let pending = [];
    const fetch = (key, day, opts, done) => { fetched.push(key); pending.push(() => done(null, osm.slim(key === KEY ? town() : { elements: [] }, key, day), { wire: 1000, ms: 300 })); return { destroy() {} }; };
    const maps = new Maps({ dir: dir, get: k => settings[k], now: () => clock, fetch: fetch, uplink: () => 'uplink ready', reach: (opts, done) => done(null, { status: 200, ms: 120 }) });
    const road = roadOf(100), run = seconds => { for (let i = 0; i < seconds; i++) { clock += 1000; maps.tick(road); pending.splice(0).forEach(p => p()); } };
    assert.deepEqual(maps.look(road), { row: null, things: [], lanes: null, road: null }, 'no map yet: nothing');
    run(20); assert.deepEqual(fetched, [], 'nothing is fetched by itself');
    maps.press(road); assert.match(maps.status(road).note, /switched off/); run(5); assert.deepEqual(fetched, []);
    // allowed, and asked for: the car's square first, then the rings round it
    settings.mapOnline = true; maps.press(road);
    assert.deepEqual([maps.status(road).down.total, maps.status(road).down.state], [12, 'waiting'], 'the twelve nearest squares');
    run(3); assert.equal(fetched[0], KEY); assert.ok(fetched.length >= 2 && fetched.length <= 3, 'one after another, with a pause: ' + fetched.length);
    // as soon as the car's own square is there, the picture has its lanes
    let seen = maps.look(road);
    assert.deepEqual([seen.row.lanes.length, seen.row.source, seen.things.map(t => t.kind + ' ' + t.side + ' ' + Math.round(t.x / 10) * 10).join()], [2, 'map', 'road right 80']);
    const laid = maps.found; maps.look(road); maps.look(roadOf(140)); assert.equal(maps.found, laid, 'looking again, or from further along the same path, lays nothing out anew');
    // a second press stops it; a third starts again with the twelve nearest that are still missing
    maps.press(road); assert.deepEqual([maps.status(road).down.state, maps.status(road).down.left], ['stopped', 0]);
    const had = maps.status(road).squares; maps.press(road); assert.equal(maps.status(road).down.total, 12);
    run(60); assert.equal(maps.status(road).squares, had + 12); assert.equal(new Set(fetched).size, fetched.length, 'no square is asked for twice');
    // every further press goes further out, up to five rings round the car; then there is nothing left to fetch
    for (let i = 0; i < 12 && maps.status(road).squares < 121; i++) { maps.press(road); run(60); }
    assert.equal(maps.status(road).squares, 121); assert.equal(new Set(fetched).size, 121);
    assert.ok(fetched.every(k => { const q = k.split('_').map(Number); return Math.abs(q[0] - 200) <= 5 && Math.abs(q[1] - 400) <= 5; }));
    maps.press(road); assert.match(maps.status(road).note, /already/);
    // the page's lines: what there is to know, and no place: neither a coordinate nor a square's name
    const st = maps.status(road), all = JSON.stringify(st);
    assert.deepEqual([st.allowed, st.uplink, st.squares, st.path.line, st.path.placed, st.path.need, st.path.have, st.written], [true, 'uplink ready', 121, true, true, 1, 1, null]);
    assert.deepEqual([st.match.matched > 750, st.match.arrows, st.match.things.road, st.match.things.light, st.match.things.stop, st.match.things.yield], [true, 1, 5, 1, 1, 1]);
    assert.ok(all.indexOf('200_400') < 0 && all.indexOf('10.0') < 0 && all.indexOf('20.0') < 0 && !/\d{1,3}\.\d{4,}/.test(all), 'no place in ' + all);
    // the page open: storage and the server are tried, the server only where allowed
    maps.watch(); assert.equal(maps.status(road).written, ''); assert.deepEqual(maps.status(road).reached, { ok: true, note: '', ms: 120 });
    // while driving nothing more is fetched, unless that is switched on: then the squares the path leads into
    const elsewhere = Object.assign(roadOf(50), { origin: [20.4, 10.4], key: 'path-2' });
    fetched.length = 0; for (let i = 0; i < 12; i++) { clock += 1000; maps.tick(elsewhere); pending.splice(0).forEach(p => p()); }
    assert.deepEqual(fetched, []); assert.deepEqual(maps.look(elsewhere), { row: null, things: [], lanes: null, road: null });
    settings.mapFetch = true; for (let i = 0; i < 12; i++) { clock += 1000; maps.tick(elsewhere); pending.splice(0).forEach(p => p()); }
    assert.deepEqual(fetched, ['208_408']); settings.mapOnline = false; fetched.length = 0;
    const third = Object.assign(roadOf(50), { origin: [20.8, 10.8], key: 'path-3' });
    for (let i = 0; i < 12; i++) { clock += 1000; maps.tick(third); pending.splice(0).forEach(p => p()); }
    assert.deepEqual(fetched, [], 'not when map downloads are switched off');
    // removing the map: asked for twice
    maps.remove(); assert.match(maps.status(road).note, /Press again/); assert.equal(maps.status(road).squares, 122);
    maps.remove(); assert.equal(maps.status(road).squares, 0); assert.deepEqual(maps.look(road), { row: null, things: [], lanes: null, road: null });
    clock += 60000; maps.remove(); clock += 60000; maps.remove(); assert.match(maps.status(road).note, /Press again/, 'two presses far apart are two first presses');
    // a path without the road's course (the map service has not sent its shape), and no position of the car's own: nothing to do, said plainly
    settings.mapOnline = true; maps.press({ line: null, origin: null, key: '', s: null }); assert.match(maps.status(null).note, /not known yet/);
    assert.ok(!/\bline\b/.test(maps.status(null).note), 'and without the word the owner read as paint on the road');
});

// ---- from 0.9.2: the car's own position, and the road ahead worked out from the map itself ----
// the town again, with what lies beyond the main road's end at 800 m: it goes on eastwards as a smaller road, and
// a road of its own class leaves to the north-east; further on that smaller road ends in a T
function widerTown() {
    const t = town();
    t.elements.push(way(11, { highway: 'residential' }, [[800, 0], [900, 0], [1000, 0]]), way(12, { highway: 'primary', lanes: '2' }, [[800, 0], [900, 45], [1000, 130]]),
        way(13, { highway: 'residential' }, [[1000, -80], [1000, 0], [1000, 80]]), way(14, { highway: 'tertiary', junction: 'roundabout' }, [[1000, 130], [1010, 140], [1000, 150], [990, 140], [1000, 130]]));
    return t;
}
const spot = (x, y, heading, at) => { const p = place(x, y); return { lon: p.lon, lat: p.lat, at: at === undefined ? 1 : at, heading: heading === undefined ? 0 : heading, speed: null }; };

test('the road ahead from the map alone: the road the car is on by its place and direction, followed as it goes on', () => {
    const tile = osm.open(osm.slim(widerTown(), KEY, 1)), o = place(0, 0), roads = new mm.Roads([tile], [o.lon, o.lat]);
    const at = (x, y) => { const p = place(x, y); return roads.lay([[p.lon, p.lat]])[0]; };
    const tip = f => f.line.pts[f.line.pts.length - 1].map(Math.round);
    // eastwards on the main road, 4 m to its right: 30 m of it behind the car, and on over every cut of the map's roads
    let f = mm.follow(roads, at(50, -4), 0, null);
    assert.deepEqual([f.on, Math.round(f.s), Math.round(f.aside)], [{ id: 1, forward: true }, 30, 4]);
    // at the main road's end the road of its own class is taken, though a smaller one leaves straighter; it ends at the roundabout
    assert.deepEqual([tip(f), f.end], [[1000, 130], 'a roundabout'], 'followed to ' + tip(f));
    assert.ok(Math.abs(f.line.len - (30 + 750 + Math.hypot(100, 45) + Math.hypot(100, 85))) < 1, String(f.line.len));
    // the same road laid onto the map is what a path of the navigation's would give: its lanes, and what joins and stands along it
    const found = mm.match(roads, f.line);
    assert.deepEqual(found.stretches.filter(s => s.way).map(s => [s.way.id, s.forward, s.lanes.n]), [[1, true, 2], [2, true, 3], [4, true, 1], [7, true, 1], [12, true, 1]]);
    const things = found.things.map(t => t.kind + (t.side ? ' ' + t.side : '') + ' ' + Math.round((t.s - f.s + 50) / 10) * 10);
    for (const want of ['road right 200', 'light 400', 'road left 400', 'yield 600', 'stop 690', 'road right 700']) assert.ok(things.indexOf(want) >= 0, want + ' in ' + things.join(' | '));
    // westwards beside it: the other carriageway, which is one way that way, and never the main road against its traffic
    f = mm.follow(roads, at(50, 6), Math.PI, null);
    assert.deepEqual([f.on, tip(f)], [{ id: 8, forward: true }, [0, 8]]);
    // on the side road towards the main road: it ends there in a T, and which way the car turns is not known
    f = mm.follow(roads, at(203, -60), Math.PI / 2, null);
    assert.deepEqual([f.on, tip(f), f.end], [{ id: 5, forward: false }, [200, 0], 'the road ends in a turn']);
    // against a one-way road, across every road, or away from all of them: no road
    assert.equal(mm.follow(roads, at(50, 8), 0.02, null).on.id, 1, 'eastwards on the westward carriageway: the main road beside it is the car\'s');
    assert.equal(mm.follow(roads, at(600, 30), Math.PI / 2, null), null, 'driving across the road, on none');
    assert.equal(mm.follow(roads, at(50, 300), 0, null), null);
    // where two roads fit, the one followed a moment ago is kept: just past the fork at 800 m, pointing between its two roads
    assert.equal(mm.follow(roads, at(806, 1), 0.18, null).on.id, 11, 'the road that fits the place and the direction best');
    assert.equal(mm.follow(roads, at(806, 1), 0.18, { id: 12, forward: true }).on.id, 12, 'unless the car was on the other a moment ago');
    // a direction that fits no road here (43 degrees off both roads of a crossing): none is guessed
    assert.equal(mm.follow(roads, at(399, 1), 0.75, null), null);
    // a place on a line: how far along, and how far beside it; only within the stretch asked for
    f = mm.follow(roads, at(50, -4), 0, null);
    const on = mm.along(f.line, at(120, 3), 0, 400);
    assert.ok(Math.abs(on.s - 100) < 0.5 && Math.abs(on.aside - 3) < 0.5, JSON.stringify(on));
    assert.equal(mm.along(f.line, at(120, 3), 300, 400).aside > 150, true);
});

test('the map in the running app with the car\'s own position: the squares are fetched by it, and the road ahead comes from the map', () => {
    const dir = tmp(); let clock = 5000; const settings = { mapOnline: true, mapFetch: false, osmDraw: true, mapParking: false }, fetched = [];
    let pending = [];
    const fetch = (key, day, opts, done) => { fetched.push(key); pending.push(() => done(null, osm.slim(key === KEY ? widerTown() : { elements: [] }, key, day), { wire: 1000, ms: 300 })); return { destroy() {} }; };
    const maps = new Maps({ dir: dir, get: k => settings[k], now: () => clock, fetch: fetch, uplink: () => 'uplink ready', reach: (opts, done) => done(null, { status: 200, ms: 120 }) });
    const none = { state: 'no path', line: null, origin: null, key: '', s: null };
    // a parked car: no road from the navigation, no direction, but a position. That is enough to fetch the map round it
    let pos = spot(50, -4, null);
    assert.equal(maps.own(pos, clock, null), null); assert.equal(maps.ownWhy, 'the square the car is in is not on the head unit');
    maps.press(none, null); assert.match(maps.status(none, null).note, /not known yet/); assert.deepEqual(fetched, []);
    maps.press(none, pos); assert.equal(maps.status(none, pos).down.total, 12, 'the twelve nearest squares, by the position alone');
    for (let i = 0; i < 4; i++) { clock += 1000; maps.tick(none, pos); pending.splice(0).forEach(p => p()); }
    assert.equal(fetched[0], KEY, 'the car\'s own square first'); maps.press(none, pos);
    // the map is there, the car stands: where it is is known, the direction it will drive in is not, and no road is guessed
    clock += 1000; assert.equal(maps.own(pos, clock, 0), null); assert.match(maps.ownWhy, /direction the car drives in is not known yet/);
    let st = maps.status(none, pos); assert.deepEqual([st.path.line, st.path.own, st.path.why, st.path.need, st.path.have], [false, false, maps.ownWhy, 1, 1]);
    // it drives off eastwards: the road ahead is worked out from the map
    clock += 1000; pos = spot(50, -4, 0, clock);
    let road = maps.own(pos, clock, 10);
    assert.deepEqual([road.own, Math.round(road.s), road.end, road.key], [true, 30, 'a roundabout', 'own1']);
    assert.ok(road.key.indexOf('200') < 0, 'a road\'s name says nothing of where it is');
    let seen = maps.look(road);
    assert.deepEqual([seen.row.lanes.length, seen.row.source, seen.things.map(t => t.kind + ' ' + t.side + ' ' + Math.round(t.x / 10) * 10).join()], [2, 'map', 'road right 150']);
    // asked for with every picture, worked on once a second: in between the place is carried on at the car's speed
    const first = road.line; clock += 300; road = maps.own(spot(53, -4, 0, clock), clock, 10);
    assert.equal(road.line, first); assert.ok(Math.abs(road.s - 33) < 0.01, String(road.s));
    clock += 700; road = maps.own(spot(60, -4, 0, clock), clock, 10); assert.ok(Math.abs(road.s - 40) < 0.01); assert.equal(road.key, 'own1', 'the same road: nothing is laid out anew');
    const laid = maps.look(road); assert.equal(maps.route.found, maps.found.result); maps.look(road); assert.equal(laid.row.lanes.length, 2);
    // no speed known: the place stays where the last position put it
    clock += 500; assert.ok(Math.abs(maps.own(spot(60, -4, 0, clock - 500), clock, null).s - 40) < 0.01);
    // further along the same road the map's lanes change with it, and the lights come up ahead
    clock += 1000; road = maps.own(spot(340, -3, 0, clock), clock, 0); assert.equal(road.key, 'own1', 'still the same road');
    seen = maps.look(road); assert.deepEqual([seen.row.lanes.length, seen.things.filter(t => t.kind === 'light').map(t => Math.round(t.x / 10) * 10)], [3, [60]]);
    // the car turns into the cross road at the lights: within a second the road ahead is that one
    clock += 1000; road = maps.own(spot(403, 40, Math.PI / 2, clock), clock, 10);
    assert.deepEqual([road.key, Math.round(road.line.len - road.s)], ['own2', 110]);
    // and stands there: the direction is no longer known, the road worked out is kept while the car is on it
    clock += 1000; road = maps.own(spot(403, 60, null, clock), clock, 0); assert.deepEqual([road.key, Math.round(road.line.len - road.s)], ['own2', 90]);
    // off every road of the map, out of the squares on the head unit, or without a position: no road, and why
    clock += 1000; assert.equal(maps.own(spot(300, 300, 0, clock), clock, 0), null); assert.equal(maps.ownWhy, 'the car is on no road of this map');
    clock += 1000; assert.equal(maps.own(spot(90000, 90000, 0, clock), clock, 0), null); assert.equal(maps.ownWhy, 'the square the car is in is not on the head unit');
    clock += 1000; assert.equal(maps.own(null, clock, 0), null); assert.equal(maps.ownWhy, 'the car\'s position is not known');
    assert.deepEqual(maps.look(Object.assign({}, road)), { row: null, things: [], lanes: null, road: null }, 'a road that is no longer the one worked out says nothing');
    // while driving, with that switched on, the square the car has come into is fetched by its position
    fetched.length = 0; settings.mapFetch = true; const away = spot(90000, 90000, 0, clock);
    for (let i = 0; i < 12; i++) { clock += 1000; maps.tick(none, away); pending.splice(0).forEach(p => p()); }
    assert.equal(fetched.length, 1); assert.ok(fetched[0] !== KEY);
    // the page's values hold no place: neither a coordinate nor a square's name
    clock += 1000; pos = spot(50, -4, 0, clock); road = maps.own(pos, clock, 10); maps.look(road);
    st = maps.status(road, pos); const all = JSON.stringify(st);
    assert.deepEqual([st.path.line, st.path.own, st.path.placed, st.path.end, st.path.ahead > 900], [true, true, true, 'a roundabout', true]);
    assert.ok(st.match.matched > 900 && st.match.things.light === 1, JSON.stringify(st.match));
    assert.ok(all.indexOf('200_400') < 0 && all.indexOf('10.0') < 0 && all.indexOf('20.0') < 0 && !/\d{1,3}\.\d{4,}/.test(all), 'no place in ' + all);
    // the navigation's own road, when it comes, takes over: what was worked out is dropped
    assert.equal(maps.look(roadOf(100)).row.lanes.length, 2); assert.equal(maps.route, null);
    // removing the map removes the road worked out from it
    clock += 1000; maps.own(pos, clock, 10); assert.ok(maps.route); maps.remove(); maps.remove(); assert.equal(maps.route, null);
    clock += 1000; assert.equal(maps.own(pos, clock, 10), null);
});

test('the Map data page with the car\'s own position: which source says where the car is, where the road ahead is from, and no place', () => {
    const dir = tmp(), settings = { mapOnline: true, mapFetch: false, osmDraw: true, mapParking: false };
    let clock = 9000;
    const maps = new Maps({ dir: dir, get: k => settings[k], now: () => clock, uplink: () => 'uplink ready', reach: (o, done) => done(null, { status: 200, ms: 90 }) });
    const none = { state: 'no path', line: null, origin: null, key: '', s: null };
    const where = more => Object.assign({ known: true, source: 'the navigation\'s own position', age: 400, held: true, heading: 'as that source sends it', sentOff: false, sentWait: false, offMap: false,
        sources: [{ name: 'navigation', text: 'in use' }, { name: 'satellite fix', text: 'stands by, agrees' }, { name: 'receiver', text: 'not offered' }, { name: 'car network', text: 'silent' },
            { name: 'assistance (reckoned)', text: 'not offered' }, { name: 'assistance (satellite)', text: 'not offered' }, { name: 'satellite unit', text: 'not offered' }] }, more);
    const page = (st, road, w) => { const cv = stubCanvas(); view.drawOsm(cv, st, road, w); return texts(cv).join('\n'); };
    // parked, nothing on the head unit, a position known: the page says the map can be fetched
    let pos = spot(50, -4, null, clock), text = page(maps.status(none, pos), none, where({ heading: 'not known until the car moves' }));
    for (const want of ['No map on the head unit yet. The app knows where the car is: "Get map" fetches it.', 'known, from the navigation\'s own position, as of 0.4 s ago',
        'direction of travel: not known until the car moves',
        'navigation: in use   |   satellite fix: stands by, agrees   |   silent: car network', 'not offered: receiver, assistance (reckoned), assistance (satellite), satellite unit',
        'none yet: the navigation sends no course of the road ahead']) assert.ok(text.indexOf(want) >= 0, want + ' in ' + text);
    // no position either
    text = page(maps.status(none, null), none, where({ known: false, source: '', age: null, heading: '', sources: [{ name: 'navigation', text: 'silent' }] }));
    assert.ok(text.indexOf('not known yet: no position service has sent a position') >= 0 && text.indexOf('silent: navigation') >= 0, text);
    // the map on the head unit, the car standing: waiting for the road ahead, and why there is none
    maps.store.save(KEY, osm.slim(widerTown(), KEY, 1));
    maps.own(pos, clock, 0); text = page(maps.status(none, pos), none, where({ heading: 'not known until the car moves' }));
    assert.ok(text.indexOf('The map is on the head unit. Waiting for the road ahead.') >= 0, text);
    assert.ok(text.indexOf('and the direction the car drives in is not known yet (it is, once the car moves)') >= 0, text);
    // driving: the road ahead is worked out from the map, and the page says it is a guess at every fork
    clock += 1000; pos = spot(50, -4, 0, clock); const road = maps.own(pos, clock, 10); maps.look(road);
    text = page(maps.status(road, pos), road, where({ heading: 'from how the car moves', sentOff: true, offMap: true }));
    for (const want of ['The map is in use.', 'worked out from this map and the car\'s position: ', ' of it, to where a roundabout', 'a guess at every fork: right for as long as the car stays on this road',
        'direction of travel: from how the car moves; the one sent does not fit, and is not used', 'the navigation is off its map', 'Along the road', 'side roads, 1 traffic light']) assert.ok(text.indexOf(want) >= 0, want + ' in ' + text);
    assert.ok(text.indexOf('..') < 0, 'no row of the page is cut short: ' + text.split('\n').filter(t => t.indexOf('..') >= 0).join(' | '));
    assert.ok(!/\d{1,3}\.\d{4,}/.test(text) && text.indexOf('200_400') < 0, 'no place on the page'); assert.ok(!/\blines?\b/i.test(text), 'and no "line"');
    // Every source with something of its own to say, a direction that waits for the car, a download running and a note: the
    // page's fullest. Every row is whole, and all of them stand above the footnotes.
    const full = where({ source: 'the head unit\'s own satellite receiver', heading: 'from how the car moves', sentWait: true, offMap: true, sources: [
        { name: 'navigation', text: 'left behind: unchanged while the car moved on' }, { name: 'satellite fix', text: 'sends no position (no satellite fix)' },
        { name: 'receiver', text: 'in use' }, { name: 'car network', text: 'set aside: 1.2 km from the one in use' },
        { name: 'assistance (reckoned)', text: 'sends; fits as the map\'s measure (checked 4 of 5 times)' },
        { name: 'assistance (satellite)', text: 'sends; not used: fits no form tried' }, { name: 'satellite unit', text: 'not offered' }] });
    const cvFull = stubCanvas(), stFull = maps.status(road, pos); stFull.note = 'Press again to remove the downloaded map from the head unit.';
    view.drawOsm(cvFull, stFull, road, full);
    const fullText = texts(cvFull).join('\n');
    for (const want of ['; the one sent is not used until the car\'s movement confirms it', 'the navigation is off its map', 'navigation: left behind', 'car network: set aside: 1.2 km from the one in use',
        'assistance (satellite): sends; not used: fits no form tried', 'not offered: satellite unit', 'While driving', 'Press again to remove'])
        assert.ok(fullText.indexOf(want) >= 0, want + ' in ' + fullText);
    assert.ok(fullText.indexOf('..') < 0, 'no row is cut short: ' + fullText.split('\n').filter(t => t.indexOf('..') >= 0).join(' | '));
    const rowsY = cvFull.texts.filter(t => t.y < 436).map(t => t.y), feet = cvFull.texts.filter(t => t.y >= 436).map(t => t.y);
    assert.deepEqual(feet, [440, 462, 484, 506], 'the footnotes, and nothing else, from 436 px down: ' + JSON.stringify(cvFull.texts.filter(t => t.y >= 420).map(t => [t.y, t.text.slice(0, 30)])));
    assert.ok(Math.max.apply(null, rowsY) <= 418, 'the last row stands above them: ' + Math.max.apply(null, rowsY));
    // a map that does not reach to where the car is
    clock += 1000; const far = spot(90000, 90000, 0, clock); maps.own(far, clock, 0);
    assert.ok(page(maps.status(none, far), none, where({})).indexOf('There is a map on the head unit, but not for where the car is.') >= 0);
});

test('the Map data page says how things stand, and the drive view draws what the map places ahead', () => {
    const dir = tmp(), settings = { mapOnline: true, mapFetch: false, osmDraw: true, mapParking: false };
    const maps = new Maps({ dir: dir, get: k => settings[k], now: () => 9000, uplink: () => 'no uplink', reach: (o, done) => done(new Error('getaddrinfo ENOTFOUND overpass-api.de')) });
    maps.store.save(KEY, osm.slim(town(), KEY, 1));
    const road = roadOf(300), osmView = maps.look(road); maps.watch();
    let cv = stubCanvas(); view.drawOsm(cv, maps.status(road), road);
    const page = texts(cv).join('\n');
    for (const want of ['MAP DATA', 'The map is in use.', 'no uplink', 'the map server was not reached: getaddrinfo ENOTFOUND', '1 square, ', 'the app can write to its data folder',
        'from the navigation: the road\'s course arrives (39 points)', 'lies in 1 square, 1 on the head unit', 'the car\'s place on it is known', 'lanes mapped for',
        'the car\'s own position is not read (switched off in the settings)', '"Get map" fetches the 12 nearest squares', '"Remove map", pressed twice', 'arrows on 1 stretch', '5 side roads, 1 traffic light, 1 stop sign, 1 give-way sign',
        'the map is drawn first; the camera overrides it only when sure',
        'OpenStreetMap contributors']) assert.ok(page.indexOf(want) >= 0, want + ' in ' + page);
    assert.ok(!/\d{1,3}\.\d{4,}/.test(page) && page.indexOf('200_400') < 0, 'no place on the page');
    // the words the owner read as paint on the road are gone from this page: no "line", and no button called "More lines"
    assert.ok(!/\blines?\b/i.test(page), 'no "line" on the Map data page: ' + page.split('\n').filter(t => /\blines?\b/i.test(t)).join(' | '));
    // the two buttons with a job of their own here are named for it, here only
    assert.deepEqual(view.buttonNames('osm', maps.status(road)), { BTN_MORE: 'Get map', BTN_LIVE: 'Remove map' });
    assert.deepEqual(view.buttonNames('osm', { down: { state: 'working' } }), { BTN_MORE: 'Stop', BTN_LIVE: 'Remove map' });
    assert.deepEqual(view.buttonNames('osm', { down: { state: 'waiting' } }).BTN_MORE, 'Stop');
    for (const kind of ['scene', 'map', 'overview', 'service']) assert.deepEqual(view.buttonNames(kind, null), { BTN_MORE: 'More rows', BTN_LIVE: 'Live only' });
    cv = stubCanvas(); view.drawOsm(cv, null, null); assert.ok(texts(cv).indexOf('Not available.') >= 0);
    settings.mapOnline = false; cv = stubCanvas(); view.drawOsm(cv, new Maps({ dir: tmp(), get: k => settings[k] }).status(null), null);
    assert.ok(texts(cv).join('\n').indexOf('No map on the head unit yet.') >= 0); assert.ok(texts(cv).some(t => /map downloads are switched off in the settings/.test(t)));
    // the pages: the Map data page comes after the Map page
    assert.deepEqual(view.pages([], false).map(p => p.kind), ['scene', 'map', 'osm', 'overview']);
    // the drive view: side roads as road surface, lights and signs on posts; the camera's colour on the nearest light
    const flat = { a: 0, c: 0, k: 0, reach: 40, far: null, lanes: [{ y: 0, wide: 3.5, kind: 'same', own: true, alpha: 1 }], edges: [] };
    const draw = (things, more) => { const c = stubCanvas(); drive.drawDrive(c, { signs: [], live: true }, Object.assign({ road: flat, users: [], lead: null, light: null, travel: 0, depth: 115, guide: [], things: things }, more), 0, false); return c; };
    const of = (c, name) => c.calls.filter(x => x[0] === name).length, none = draw([]);
    const side = draw([{ x: 40, kind: 'road', side: 'right', angle: -1.57, wide: 6.6 }]);
    assert.equal(of(side, 'quad'), of(none, 'quad') + 2, 'a side road: two pieces of road surface');
    assert.equal(of(side, 'line'), of(none, 'line') + 4, 'with a kerb line on each side');
    assert.equal(of(draw([{ x: 400, kind: 'road', side: 'right', angle: -1.57, wide: 6.6 }, { x: -20, kind: 'road', side: 'left', angle: 1.57, wide: 6.6 }]), 'quad'), of(none, 'quad'), 'not beyond the road drawn, nor behind the car');
    const light = draw([{ x: 60, kind: 'light' }]);
    assert.deepEqual([of(light, 'line') - of(none, 'line'), of(light, 'roundRect') - of(none, 'roundRect'), of(light, 'circle') - of(none, 'circle')], [1, 1, 3], 'a post, a signal head, three lamps');
    const lampColours = c => c.colours.filter((x, i) => c.calls[i][0] === 'circle');
    const dark = lampColours(light), red = lampColours(draw([{ x: 60, kind: 'light' }, { x: 100, kind: 'light' }], { light: { present: true, colour: 0 } }));
    assert.equal(new Set(dark).size, 1, 'no colour without the camera\'s word'); 
    assert.equal(red.length, 9, 'two posts, the further one drawn first, then the plate of the light the camera follows');
    assert.equal(new Set(red.slice(0, 3)).size, 1, 'the further light stays dark'); assert.equal(new Set(red.slice(3, 6)).size, 2, 'the nearest one shows the camera\'s red');
    assert.equal(of(draw([{ x: 60, kind: 'stop' }]), 'circle') - of(none, 'circle'), 2); assert.equal(of(draw([{ x: 60, kind: 'yield' }]), 'quad') - of(none, 'quad'), 2);
    assert.equal(of(draw([{ x: 60, kind: 'circle' }]), 'circle'), of(none, 'circle'), 'a mini roundabout is not drawn');
    // the whole page: with no lane row from the navigation, the map's row is the plate; switched off, nothing of the map is drawn
    const plates = c => of(c, 'roundRect'), model = more => Object.assign({ snapshot: [], liveOnly: false, page: 0, scroll: 0, now: 5000, trail: [], details: false, steady: new Steady() }, more);
    const bare = stubCanvas(), withMap = stubCanvas(), off = stubCanvas(), noArrows = stubCanvas();
    view.draw(bare, model({})); view.draw(withMap, model({ osm: osmView })); view.draw(off, model({ osm: osmView, osmDraw: false })); view.draw(noArrows, model({ osm: mm.view(maps.found.result, 450) }));
    assert.equal(osmView.row.plate, true); assert.equal(plates(withMap), plates(bare) + 2 + 1, 'the plate of the map\'s row with its rim, and the signal head of the lights ahead');
    assert.equal(plates(off), plates(bare)); assert.equal(of(off, 'quad'), of(bare, 'quad'));
    assert.equal(plates(noArrows), plates(bare), 'lanes without arrows are no plate');
    // the details view names the map's lanes and what it places ahead
    const small = stubCanvas(); view.draw(small, model({ osm: osmView, details: true }));
    const print = texts(small);
    assert.ok(print.some(t => /^map lanes \(OpenStreetMap\): L \| S \| S\+R, for \d+ m$/.test(t)), JSON.stringify(print.filter(t => /map/.test(t))));
    assert.ok(print.some(t => /^map ahead: road (left|right) in \d+ m, .*light in \d+ m/.test(t)), JSON.stringify(print.filter(t => /map ahead/.test(t))));
});

test('the manifest and the code: the internet is off until allowed, only one module can use it, and it knows one server', () => {
    const setting = key => spec.settings.filter(s => s.key === key)[0];
    assert.deepEqual([setting('mapOnline').default, setting('mapFetch').default, setting('osmDraw').default], [false, false, true]);
    assert.ok([setting('mapOnline'), setting('mapFetch'), setting('osmDraw')].every(s => s.type === 'bool'));
    for (const file of fs.readdirSync(app).filter(f => /\.js$/.test(f))) {
        const code = fs.readFileSync(path.join(app, file), 'utf8');
        if (file !== 'mapnet.js') assert.ok(!/require\('(https?|net|tls|dgram|dns|child_process)'\)/.test(code), file + ' must not reach the network');
        if (file !== 'mapstore.js') assert.ok(!/writeFileSync|unlinkSync|renameSync|mkdirSync/.test(code), file + ' must not write files');
        assert.ok(!/child_process|execSync|eval\(/.test(code), file);
    }
    const netCode = fs.readFileSync(path.join(app, 'mapnet.js'), 'utf8');
    assert.deepEqual((netCode.match(/['"][a-z0-9.-]+\.(de|org|com|net|io)['"]/g) || []), ['\'overpass-api.de\''], 'one server by name');
    assert.ok(/host: HOST/.test(netCode) && !/host: [a-z]/.test(netCode.replace(/host: HOST/g, '')), 'requests go to that server only');
    // the app still writes to no car-side service: the map modules use no signal at all
    for (const file of ['osm.js', 'mapstore.js', 'mapnet.js', 'mapmatch.js', 'maps.js']) assert.ok(!/signals\./.test(fs.readFileSync(path.join(app, file), 'utf8')), file);
});
