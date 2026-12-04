'use strict';
// 0.9.7: the map for 100 miles round the car. Squares are asked for a block at a time (osm.BLOCK), the answer is
// shared out to its squares and written a square at each tick, and a job in maps.js works outwards from the car.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const EventEmitter = require('node:events');
const osm = require('../apps/road_sight/osm');
const { Store, MOST_BYTES } = require('../apps/road_sight/mapstore');
const net = require('../apps/road_sight/mapnet');
const { Maps, WIDE_M, WIDE_RETRY_MS, WIDE_DAY_BYTES } = require('../apps/road_sight/maps');
const view = require('../apps/road_sight/view');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'road_sight', 'app.json'), 'utf8'));
const texts = cv => cv.texts.map(t => t.text);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'road-sight-wide-'));
// an invented place: squares of 0.05 degrees, the car in square 200_400
const KEY = '200_400', HERE = { lat: 10.02, lon: 20.02, at: 1, heading: 0 };
const at = (lat, lon) => ({ lat: lat, lon: lon });
const way = (id, tags, pts) => ({ type: 'way', id: id, geometry: pts.map(p => at(p[0], p[1])), tags: tags });

test('blocks of squares: a fixed grid of three by three, the box round some squares, and the squares within a distance', () => {
    assert.equal(osm.BLOCK, 3);
    assert.deepEqual(osm.blockOf('200_400'), ['198_399', '198_400', '198_401', '199_399', '199_400', '199_401', '200_399', '200_400', '200_401']);
    // every square of a block names the same block, also west of Greenwich and south of the equator
    for (const key of ['200_400', '-1_-1', '0_0', '-4_7', '808_-74']) {
        const block = osm.blockOf(key);
        assert.equal(block.length, 9); assert.ok(block.indexOf(key) >= 0, key); assert.ok(block.every(osm.isKey));
        block.forEach(k => assert.deepEqual(osm.blockOf(k), block));
    }
    assert.deepEqual(osm.blockOf('-1_-1')[0], '-3_-3');
    // the box round squares, and every square in it
    assert.deepEqual(osm.boxOfKeys(['200_400']), { box: osm.boxOf('200_400'), keys: ['200_400'] });
    assert.deepEqual(osm.boxOfKeys(osm.blockOf('200_400')).box, [9.9, 19.95, 10.05, 20.1]);
    assert.deepEqual(osm.boxOfKeys(['198_399', '199_400']), { box: [9.9, 19.95, 10, 20.05], keys: ['198_399', '198_400', '199_399', '199_400'] });
    // the question for a box is the question for a square, with the box and the time the server may take
    assert.equal(osm.query('200_400'), osm.queryBox(osm.boxOf('200_400'), 25));
    const q = osm.queryBox([9.9, 19.95, 10.05, 20.1], 60);
    assert.ok(q.indexOf('[out:json][timeout:60];') === 0 && q.split('(9.9,19.95,10.05,20.1)').length === 3 && /out tags geom qt;$/.test(q), q);
    // the squares within a distance: the square itself first, then outwards, none beyond
    const near = osm.within('200_400', 20000);
    assert.equal(near[0], '200_400'); assert.equal(new Set(near).size, near.length); assert.ok(near.length > 30 && near.length < 50, String(near.length));
    const far = k => { const p = k.split('_').map(Number); return Math.hypot((p[0] - 200) * 0.05 * 111320, (p[1] - 400) * 0.05 * 111320 * Math.cos(10.025 * Math.PI / 180)); };
    assert.ok(near.every(k => far(k) <= 20000)); assert.ok(near.every((k, i) => !i || far(k) >= far(near[i - 1]) - 1e-6), 'the nearest first');
    assert.deepEqual(osm.within('200_400', 100), ['200_400']);
    // 100 miles at 40 degrees north (Madrid): some 3400 squares, in some 400 blocks
    const wide = osm.within('808_-74', WIDE_M), blocks = new Set(wide.map(k => osm.blockOf(k)[0]));
    assert.equal(WIDE_M, 160934); assert.ok(wide.length > 3300 && wide.length < 3500, String(wide.length)); assert.ok(blocks.size > 380 && blocks.size < 440, String(blocks.size));
});

test('the answer for a box is shared out to its squares: a road into every square it touches, whole, and an empty square where there is none', () => {
    const keys = osm.blockOf(KEY);
    const reply = { elements: [
        way(1, { highway: 'residential' }, [[10.01, 20.01], [10.02, 20.02]]),                    // inside 200_400
        way(2, { highway: 'primary', lanes: '2' }, [[10.04, 20.04], [10.04, 20.06]]),            // from 200_400 into 200_401
        way(3, { highway: 'motorway' }, [[9.99, 19.96], [9.99, 20.09]]),                         // across 199_400 without a point in it
        way(4, { highway: 'tertiary' }, [[10.06, 20.2], [10.2, 20.2]]),                          // outside the box
        way(5, { highway: 'footway' }, [[10.01, 20.01], [10.02, 20.02]]),                        // not for cars
        { type: 'node', id: 9, lat: 9.93, lon: 19.97, tags: { highway: 'traffic_signals' } },    // in 198_399
        { type: 'node', id: 10, lat: 'x', lon: 1, tags: { highway: 'stop' } }, null, 7, { type: 'way', id: 6, tags: { highway: 'primary' } }] };
    const tiles = osm.slimBlock(reply, keys, 20500);
    assert.deepEqual(Object.keys(tiles), keys, 'a square for every square asked for');
    const ids = k => tiles[k].ways.map(w => w.i);
    assert.deepEqual([ids('200_400'), ids('200_401'), ids('199_399'), ids('199_400'), ids('199_401'), ids('198_400')], [[1, 2], [2], [3], [3], [3], []]);
    assert.deepEqual([tiles['198_399'].nodes.length, tiles['200_400'].nodes.length], [1, 0]);
    Object.keys(tiles).forEach(k => assert.deepEqual([tiles[k].v, tiles[k].key, tiles[k].day], [1, k, 20500]));
    // a road in two squares is whole in both, and what a square holds is what asking for that square alone would give
    assert.deepEqual(tiles['200_400'].ways[1], tiles['200_401'].ways[0]);
    assert.deepEqual(tiles['200_400'], osm.slim({ elements: [reply.elements[0], reply.elements[1], reply.elements[4]] }, '200_400', 20500));
    assert.ok(osm.open(tiles['198_400']) && osm.open(tiles['198_400']).ways.length === 0, 'an empty square is a square: it is not asked for again');
    // a square at a time, for the head unit: the same squares, each given once
    const lander = osm.blockTiles(reply, keys, 20500);
    assert.deepEqual(lander.keys, keys);
    keys.forEach(k => assert.deepEqual(lander.take(k), tiles[k]));
    assert.equal(lander.take('200_400'), null); assert.equal(lander.take('1_1'), null);
    for (const bad of [null, {}, { elements: 'x' }, 'text']) { assert.throws(() => osm.slimBlock(bad, keys, 1), /not a map answer/); assert.throws(() => osm.blockTiles(bad, keys, 1), /not a map answer/); }
});

function fakeRequest(reply, seen) {
    return (settings, onResponse) => {
        const req = new EventEmitter();
        req.setTimeout = ms => { req.limit = ms; }; req.destroy = () => { req.destroyed = true; };
        req.end = data => {
            const sent = data ? data.toString('utf8') : null; seen.push({ settings: settings, body: sent, req: req });
            setImmediate(() => {
                const r = reply(settings, sent);
                const res = new EventEmitter(); res.statusCode = r.status; res.headers = r.headers || {};
                onResponse(res);
                (Array.isArray(r.body) ? r.body : [r.body]).forEach(part => res.emit('data', Buffer.isBuffer(part) ? part : Buffer.from(part)));
                res.emit('end');
            });
        };
        return req;
    };
}
const askBlock = (keys, opts) => new Promise(resolve => net.fetchBlock(keys, 20500, opts, (error, squares, info) => resolve({ error: error, squares: squares, info: info })));

test('the question for a block: one question to the one server for the box round its squares; too large an answer is told apart from a refusal', async () => {
    const seen = [], body = JSON.stringify({ elements: [way(1, { highway: 'residential' }, [[10.01, 20.01], [10.02, 20.02]])] });
    let reply = () => ({ status: 200, headers: { 'content-encoding': 'gzip' }, body: zlib.gzipSync(Buffer.from(body)) });
    const opts = { request: fakeRequest((s, b) => reply(s, b), seen), leasePath: null, version: '0.9.7' };
    let r = await askBlock(['198_399', '200_401'], opts);
    assert.equal(r.error, null);
    assert.deepEqual([seen.length, seen[0].settings.host, seen[0].settings.method, seen[0].settings.path], [1, 'overpass-api.de', 'POST', '/api/interpreter']);
    assert.equal(decodeURIComponent(seen[0].body.replace(/^data=/, '')), osm.queryBox([9.9, 19.95, 10.05, 20.1], 60), 'the box round the squares, and nothing else');
    assert.ok(seen[0].req.limit >= 120000, 'a block is waited for longer than a square');
    assert.deepEqual(r.squares.keys, osm.blockOf(KEY)); assert.equal(r.squares.take('200_400').ways.length, 1); assert.equal(r.squares.take('198_399').ways.length, 0);
    assert.ok(r.info.wire > 0 && r.info.ms >= 0);
    // not a block, or names that are no squares: nothing is sent
    for (const bad of [[], null, ['200_400', 'x'], '200_400']) { r = await askBlock(bad, opts); assert.match(r.error.message, /not a block/); }
    assert.equal(seen.length, 1);
    // the server is busy or asks to wait: worth another try. Too large an answer: asking again does not help
    reply = () => ({ status: 429, body: 'slow down' }); r = await askBlock(osm.blockOf(KEY), opts); assert.deepEqual([r.error.again, !!r.error.big], [true, false]);
    reply = () => ({ status: 502, body: 'at capacity' }); r = await askBlock(osm.blockOf(KEY), opts); assert.deepEqual([r.error.again, !!r.error.big, r.error.message], [true, false, 'the server answered 502']);
    reply = () => ({ status: 400, body: 'bad' }); r = await askBlock(osm.blockOf(KEY), opts); assert.equal(r.error.again, false);
    reply = () => ({ status: 200, body: [Buffer.alloc(5 * 1024 * 1024), Buffer.alloc(4 * 1024 * 1024)] }); r = await askBlock(osm.blockOf(KEY), opts);
    assert.deepEqual([r.error.message, r.error.big, r.error.again], ['the answer is too large', true, false]);
    reply = () => ({ status: 200, body: '{"elements":[],"remark":"runtime error: Query timed out in \\"query\\" at line 1 after 61 seconds."}' }); r = await askBlock(osm.blockOf(KEY), opts);
    assert.deepEqual([r.error.message, r.error.again], ['the server could not finish the question', true]);
    reply = () => ({ status: 200, body: '<html>' }); r = await askBlock(osm.blockOf(KEY), opts); assert.match(r.error.message, /not a map/); assert.equal(r.error.again, false);
});

// A downloader over a real store in a scratch folder, with questions answered by hand.
function rig(storeOf) {
    const dir = tmp(), store = storeOf ? storeOf(new Store(dir)) : new Store(dir), t = { clock: 100000, allowed: true, singles: [], blocks: [], out: null, store: store };
    t.answer = keys => [null, Array.isArray(keys) ? osm.blockTiles({ elements: [] }, osm.boxOfKeys(keys).keys, 1) : osm.slim({ elements: [] }, keys, 1), { wire: 1000, ms: 700 }];
    const wait = (list, what, done) => { list.push(what); const handle = { destroyed: false, destroy() { this.destroyed = true; } }; t.handle = handle; t.out = () => { t.out = null; done.apply(null, t.answer(what)); }; return handle; };
    t.down = new net.Downloader(store, { allowed: () => t.allowed, now: () => t.clock, fetch: (key, day, opts, done) => wait(t.singles, key, done), fetchBlock: (keys, day, opts, done) => wait(t.blocks, keys, done) });
    t.tick = ms => { t.clock += ms === undefined ? 1000 : ms; t.down.tick(t.clock); };
    t.finish = () => { assert.ok(t.out, 'a question is out'); t.out(); };
    return t;
}

test('a download in blocks: one question for nine squares, written a square at each tick, then a pause; singles stay as they were', () => {
    const t = rig(), block = osm.blockOf(KEY);
    assert.equal(t.down.addJobs([block, ['300_300'], block, ['bad'], []], true), 10, 'ten squares in two questions; a block asked for twice is asked for once');
    assert.deepEqual([t.down.pending(), t.down.status().total, t.down.status().state], [10, 10, 'waiting']);
    t.tick(); assert.deepEqual([t.blocks.length, t.singles.length, t.down.status().state, t.down.status().asking, t.down.status().landing], [1, 0, 'working', 9, false]);
    assert.deepEqual(t.blocks[0], block);
    t.tick(); assert.equal(t.blocks.length, 1, 'never two questions at once');
    t.finish(); assert.equal(t.store.count(), 0, 'the answer has come; nothing is written before the next tick');
    assert.deepEqual([t.down.status().landing, t.down.status().done, t.down.pending(), t.down.status().wire], [true, 0, 10, 1000]);
    for (let i = 1; i <= 8; i++) { t.tick(); assert.equal(t.store.count(), i, 'one square at each tick'); assert.equal(t.down.status().done, 0); }
    t.tick(); assert.deepEqual([t.store.count(), t.down.status().done, t.down.pending(), t.down.status().landing, t.down.status().state], [9, 9, 1, false, 'waiting']);
    assert.ok(block.every(k => t.store.has(k)));
    // after a block the server is given a longer pause; then the single square, written at once
    t.tick(net.BLOCK_PAUSE_MS - 1001); assert.equal(t.singles.length, 0); t.tick(1001); assert.deepEqual(t.singles, ['300_300']);
    t.finish(); assert.deepEqual([t.store.has('300_300'), t.down.status().done, t.down.pending(), t.down.status().state, t.down.status().wire, t.down.all], [true, 10, 0, 'idle', 2000, 2000]);
    // squares of a block that are on the head unit already do not make it a question; one that is missing does, and only that one is counted
    assert.equal(t.down.addJobs([block], false), 0);
    assert.equal(t.down.addJobs([['300_300', '300_301']], false), 1);
    // add() is still one question a square
    assert.equal(t.down.add(['301_300', '301_301', '300_300'], false), 2); assert.deepEqual(t.down.queue.map(j => j.length), [2, 1, 1]);
    // told to stop while an answer is being written: what is written stays, the rest is dropped
    t.tick(net.BLOCK_PAUSE_MS); t.finish(); t.tick(); const had = t.store.count(); t.down.stop('stopped by you');
    assert.deepEqual([t.down.status().state, t.down.pending(), t.down.status().landing, t.store.count()], ['stopped', 0, false, had]); t.tick(); assert.equal(t.store.count(), had);
});

test('a block the server cannot answer, or whose answer is too large, is asked for square by square', () => {
    // too large: at once, without counting it against the server
    let t = rig(); const block = osm.blockOf(KEY);
    const large = new Error('the answer is too large'); large.big = true; large.again = false;
    t.answer = keys => (Array.isArray(keys) ? [large] : [null, osm.slim({ elements: [] }, keys, 1), { wire: 10, ms: 5 }]);
    t.down.addJobs([block], true); t.tick(); t.finish();
    assert.deepEqual([t.down.queue.map(j => j.join()), t.down.status().failed, t.down.row], [block, 0, 0]);
    for (let i = 0; i < 40 && t.down.pending(); i++) { t.tick(net.PAUSE_MS); if (t.out) t.finish(); }
    assert.deepEqual([t.blocks.length, t.singles, t.down.status().done, t.down.status().failed, t.down.status().state], [1, block, 9, 0, 'idle']);
    // the server does not finish it: tried again, later and later; then square by square
    t = rig(); const busy = new Error('the server could not finish the question'); busy.again = true;
    t.answer = keys => (Array.isArray(keys) ? [busy] : [null, osm.slim({ elements: [] }, keys, 1), { wire: 10, ms: 5 }]);
    t.down.addJobs([block], true); t.tick(); t.finish();
    t.tick(net.WAIT_MS - 1); assert.equal(t.blocks.length, 1); t.tick(1); assert.equal(t.blocks.length, 2); t.finish();
    t.tick(net.WAIT_MS * 2); assert.equal(t.blocks.length, 3); t.finish();
    assert.deepEqual([t.down.queue.length, t.down.status().failed], [9, 0], 'after three tries: its nine squares, one by one');
    for (let i = 0; i < 40 && t.down.pending(); i++) { t.tick(net.PAUSE_MS); if (t.out) t.finish(); }
    assert.deepEqual([t.blocks.length, t.singles.length, t.down.status().done, t.down.status().state], [3, 9, 9, 'idle']);
    // a square that fails for good is counted, by its name, for whoever asks for squares again
    t = rig(); const no = new Error('the server answered 400'); no.again = false; t.answer = () => [no];
    t.down.add(['7_7'], true); t.tick(); t.finish(); assert.deepEqual([t.down.bad['7_7'], t.down.status().failed, t.down.pending()], [1, 1, 0]);
});

test('the head unit refuses a write: the download stops, says so, and is not started again by itself', () => {
    let saves = 0;
    const t = rig(store => { const save = store.save.bind(store); store.save = (k, tile) => (++saves > 3 ? 'writing failed (ENOSPC)' : save(k, tile)); return store; });
    t.down.addJobs([osm.blockOf(KEY), osm.blockOf('210_410')], true); t.tick(); t.finish();
    for (let i = 0; i < 6; i++) t.tick();
    assert.deepEqual([t.store.count(), t.down.status().state, t.down.status().note, t.down.refused, t.down.pending(), t.down.status().landing], [3, 'failed', 'writing failed (ENOSPC)', 'writing failed (ENOSPC)', 0, false]);
    assert.equal(t.blocks.length, 1, 'the second block is not asked for');
    assert.equal(MOST_BYTES, 84 * 1024 * 1024);   // what the package asks the head unit for, less the reserve (0.9.8)
});

// The map in the running app, the car standing in square 200_400, with a reach of 20 km in place of 100 miles.
function app(more) {
    const t = { clock: 86400000 * 20500 + 3600000, settings: { mapOnline: false, mapWide: false, mapFetch: false, mapParking: false }, singles: [], blocks: [], waiting: [], wire: 200000, fail: null };
    const answer = (list, what, done, make) => { list.push(what); t.waiting.push(() => (t.fail ? done(t.fail) : done(null, make(), { wire: t.wire, ms: 800 }))); return { destroy() {} }; };
    t.maps = new Maps(Object.assign({ dir: tmp(), get: k => t.settings[k], now: () => t.clock, uplink: () => 'uplink ready', wideMetres: 20000,
        fetch: (key, day, opts, done) => answer(t.singles, key, done, () => osm.slim({ elements: [] }, key, day)),
        fetchBlock: (keys, day, opts, done) => answer(t.blocks, keys, done, () => osm.blockTiles({ elements: [] }, osm.boxOfKeys(keys).keys, day)) }, more));
    t.run = (seconds, pos) => { for (let i = 0; i < seconds; i++) { t.clock += 1000; t.maps.tick(null, pos === undefined ? HERE : pos); t.waiting.splice(0).forEach(p => p()); } };
    t.st = pos => t.maps.status(null, pos === undefined ? HERE : pos);
    return t;
}

test('the map for 100 miles round the car: off until switched on and allowed; then block after block, the nearest first, each once, until every square is there', () => {
    const t = app(), list = osm.within(KEY, 20000);
    t.run(30); assert.deepEqual([t.blocks.length, t.singles.length, t.st().wide], [0, 0, null], 'nothing by itself');
    // switched on, but map downloads not allowed: nothing, and the page says why
    t.settings.mapWide = true; t.run(30);
    assert.deepEqual([t.blocks.length, t.st().wide.why, t.st().wide.total, t.st().wide.have], [0, 'map downloads are switched off in the settings', null, null]);
    // allowed: it starts by itself with the block the car's square lies in
    t.settings.mapOnline = true; t.run(2);
    assert.deepEqual(t.blocks, [osm.blockOf(KEY)]); assert.deepEqual([t.st().wide.total, t.st().wide.have, t.st().wide.why], [list.length, 0, '']);
    t.run(3); assert.equal(t.st().wide.have, 3, 'its squares arrive one at a tick: ' + t.st().wide.have);
    // ... and goes on until every square of the list is on the head unit
    let ticks = 0;
    while (t.st().wide.why !== 'complete' && ticks < 2000) { t.run(1); ticks++; }
    const st = t.st();
    assert.deepEqual([st.wide.why, st.wide.have, st.wide.total, st.down.state, st.down.failed], ['complete', list.length, list.length, 'idle', 0]);
    assert.ok(list.every(k => t.maps.store.has(k)));
    assert.equal(t.singles.length, 0, 'no square by itself'); assert.equal(new Set(t.blocks.map(b => b[0])).size, t.blocks.length, 'no block twice');
    assert.ok(t.blocks.every(b => b.length === 9 && b.join() === osm.blockOf(b[0]).join()), 'whole blocks of the fixed grid');
    assert.ok(t.blocks.length >= 6 && t.blocks.length <= 14, String(t.blocks.length)); assert.ok(st.squares === t.blocks.length * 9 && st.squares >= list.length);
    // the nearest first: each block is asked for because of the nearest square still missing
    const order = t.blocks.map(b => Math.min.apply(null, b.map(k => list.indexOf(k)).filter(i => i >= 0)));
    assert.ok(order.every((n, i) => !i || n > order[i - 1]), order.join());
    assert.ok(st.wide.bytes === t.blocks.length * 200000, 'what was received today is counted');
    // nothing on the page or in its status says where: no square's name, no coordinate
    const all = JSON.stringify(st);
    assert.ok(all.indexOf('200_400') < 0 && !/\d{2,3}_\d{2,3}/.test(all) && !/\d{1,3}\.\d{4,}/.test(all), all);
    // complete: nothing more is asked for, however long the app runs
    const asked = t.blocks.length; t.run(120); assert.equal(t.blocks.length, asked);
    // the car has moved on by more than two squares: the list is made afresh round it, and only what is missing there is fetched
    const there = { lat: 10.02 + 0.3, lon: 20.02, at: 2, heading: 0 }; t.run(3, there);
    assert.ok(t.blocks.length > asked); assert.deepEqual(t.blocks[asked], osm.blockOf('206_400'), 'the block the car is in now');
    assert.ok(t.st(there).wide.have > 0 && t.st(there).wide.have < t.st(there).wide.total, 'part of the new list is there already');
    // switched off again: it stops asking, and the row leaves the page
    t.settings.mapWide = false; const now = t.blocks.length; t.run(200, there); assert.ok(t.blocks.length <= now + 1); assert.equal(t.st(there).wide, null);
});

test('the wide download can be held and started again, waits after a refusal, and takes no more than its share in a day', () => {
    const t = app(); t.settings.mapOnline = true; t.settings.mapWide = true;
    t.run(2); assert.equal(t.blocks.length, 1);
    // "Stop" (the button while a download runs) holds it; "Get map" lets it go on
    t.maps.press(null, HERE); assert.equal(t.st().down.state, 'stopped'); t.run(60);
    assert.deepEqual([t.blocks.length, t.st().wide.why], [1, 'stopped by you: "Get map" starts it again']);
    t.maps.press(null, HERE); assert.equal(t.st().note, ''); t.run(3); assert.equal(t.blocks.length, 2, 'the block that was dropped is asked for again');
    assert.equal(t.singles.length, 0, 'the press does not fetch the twelve nearest by itself: the wide download takes them first anyway');
    t.run(12); assert.ok(t.st().wide.have >= 9);
    // the server refuses or is not reached: after the downloader has given up, it waits ten minutes and tries again
    const dead = new Error('getaddrinfo ENOTFOUND'); dead.again = true; t.fail = dead;
    let ticks = 0; while (t.st().down.state !== 'failed' && ticks < 600) { t.run(1); ticks++; }
    assert.equal(t.st().down.state, 'failed'); t.run(2);
    assert.match(t.st().wide.why, /^the server refused or was not reached: tried again in (9|10) min$/);
    const asked = t.blocks.length + t.singles.length; t.run(120); assert.equal(t.blocks.length + t.singles.length, asked, 'nothing is asked meanwhile');
    t.fail = null; t.clock += WIDE_RETRY_MS; t.run(20); assert.ok(t.blocks.length + t.singles.length > asked); assert.ok(t.st().wide.have >= 18, 'and it goes on: ' + t.st().wide.have);
    // enough for one day: it goes on the next day
    t.wire = WIDE_DAY_BYTES; t.run(20); const before = t.blocks.length;
    assert.equal(t.st().wide.why, 'enough taken from the shared server for one day: it goes on tomorrow'); t.run(300); assert.equal(t.blocks.length, before);
    t.wire = 1000; t.clock += 86400000; t.run(3); assert.equal(t.blocks.length, before + 1); assert.equal(t.st().wide.why, '');
    // removing the map (two presses) holds it too, so that it does not fill the head unit again at once
    t.run(15); t.maps.remove(); t.maps.remove(); assert.equal(t.st().squares, 0); const then = t.blocks.length; t.run(60);
    assert.deepEqual([t.blocks.length, t.st().wide.why, t.st().wide.have], [then, 'stopped by you: "Get map" starts it again', 0]);
    t.maps.press(null, HERE); t.run(3); assert.equal(t.blocks.length, then + 1);
    // where the car is, is not known: nothing can be asked for
    const lost = app(); lost.settings.mapOnline = true; lost.settings.mapWide = true; lost.run(30, null);
    assert.deepEqual([lost.blocks.length, lost.st(null).wide.why, lost.st(null).wide.total], [0, 'where the car is, is not known yet', null]);
    // the head unit is full: stopped for good, until the owner presses "Get map"
    const full = app(); full.settings.mapOnline = true; full.settings.mapWide = true;
    const save = full.maps.store.save.bind(full.maps.store); let saves = 0;
    full.maps.store.save = (k, tile) => (++saves > 4 ? 'writing failed (ENOSPC)' : save(k, tile));
    full.run(40); assert.deepEqual([full.blocks.length, full.st().wide.why, full.st().wide.have], [1, 'stopped: writing failed (ENOSPC)', 4]);
    full.run(900); assert.equal(full.blocks.length, 1, 'not tried again by itself');
});

test('a square that keeps failing is passed over, so that the rest is fetched', () => {
    const t = app(); t.settings.mapOnline = true; t.settings.mapWide = true;
    // the block the car is in cannot be answered in one, and one square of it not at all
    const no = new Error('the server answered 400'); no.again = false;
    const maps = new Maps({ dir: tmp(), get: k => t.settings[k], now: () => t.clock, uplink: () => 'uplink ready', wideMetres: 9000,
        fetch: (key, day, opts, done) => { t.singles.push(key); t.waiting.push(() => (key === '199_400' ? done(no) : done(null, osm.slim({ elements: [] }, key, day), { wire: 10, ms: 5 }))); return { destroy() {} }; },
        fetchBlock: (keys, day, opts, done) => { t.blocks.push(keys); t.waiting.push(() => (keys.indexOf('199_400') >= 0 ? done(no) : done(null, osm.blockTiles({ elements: [] }, osm.boxOfKeys(keys).keys, day), { wire: 10, ms: 5 }))); return { destroy() {} }; } });
    const list = osm.within(KEY, 9000);
    assert.ok(list.indexOf('199_400') >= 0);
    for (let i = 0; i < 1500 && maps.status(null, HERE).wide === null || maps.status(null, HERE).wide.why !== 'complete' && i < 1500; i++) { t.clock += 1000; maps.tick(null, HERE); t.waiting.splice(0).forEach(p => p()); }
    const st = maps.status(null, HERE);
    assert.equal(st.wide.why, 'complete'); assert.equal(st.wide.have, list.length - 1, 'every square but the one that cannot be had');
    assert.equal(t.singles.filter(k => k === '199_400').length, 2, 'tried twice by itself, then left');
});

test('the Map data page with the wide download: how far it is, why it waits, and what it costs', () => {
    const t = app(); t.settings.mapOnline = true; t.settings.mapWide = true;
    const page = () => { const cv = stubCanvas(); view.drawOsm(cv, t.st(), null, null); return texts(cv).join('\n'); };
    t.run(8);
    let p = page(); const total = osm.within(KEY, 20000).length;
    assert.ok(p.indexOf('Fetching the map for 100 miles round the car: 6 of ' + total + ' squares.') >= 0, p);
    assert.ok(p.indexOf('100 miles round') >= 0 && p.indexOf('6 of ' + total + ' squares are on the head unit (' + Math.floor(600 / total) + ' %)') >= 0, p);
    assert.ok(p.indexOf('being fetched, the nearest first') >= 0 && p.indexOf('KB received today') >= 0);
    assert.ok(p.indexOf('writing the answer to the head unit, a square at a time') >= 0, 'the download row says what it is doing');
    assert.ok(p.indexOf('many hours, and much mobile data') >= 0 && p.indexOf('It ends where the room the map may take (a setting) is used up. "Stop" holds it.') >= 0);
    assert.ok(p.indexOf('While driving') < 0 && p.indexOf('12 nearest') < 0, 'its row and footnote take the place of the ones for single presses');
    assert.ok(p.indexOf('never the car\'s place') >= 0 && p.indexOf('OpenStreetMap contributors') >= 0);
    assert.ok(!/\d{2,3}_\d{2,3}/.test(p) && !/\d{1,3}\.\d{4,}/.test(p), 'no square\'s name and no coordinate');
    t.maps.press(null, HERE); t.run(1); p = page();
    assert.ok(p.indexOf('stopped by you: "Get map" starts it again') >= 0);
    assert.deepEqual(view.buttonNames('osm', t.st()), { BTN_MORE: 'Get map', BTN_LIVE: 'Remove map' });
    // going on: the squares of the block that are still missing are asked for in one question, and the page no longer says "stopped"
    t.maps.press(null, HERE); t.clock += 1000; t.maps.tick(null, HERE); t.clock += 1000; t.maps.tick(null, HERE);
    assert.deepEqual(view.buttonNames('osm', t.st()), { BTN_MORE: 'Stop', BTN_LIVE: 'Remove map' });
    p = page(); assert.ok(p.indexOf('asking the server for 3 squares in one question') >= 0 && p.indexOf('3 to go') >= 0 && p.indexOf('stopped by you') < 0, p);
    t.waiting.splice(0).forEach(q => q());
    // without the setting the page is as it was
    t.settings.mapWide = false; t.run(1); p = page(); assert.ok(p.indexOf('While driving') >= 0 && p.indexOf('12 nearest') >= 0 && p.indexOf('100 miles round') < 0);
});

test('the setting: the wide download is off unless switched on, and still needs map downloads to be allowed', () => {
    const s = spec.settings.find(x => x.key === 'mapWide');
    assert.ok(s && s.type === 'bool' && s.default === false && /100 miles/.test(s.label));
    assert.equal(spec.settings.find(x => x.key === 'mapOnline').default, false);
    assert.equal(spec.version, '0.9.8');
    assert.ok(WIDE_RETRY_MS >= 300000 && WIDE_DAY_BYTES <= 400 * 1048576 && net.BLOCK_PAUSE_MS >= net.PAUSE_MS);
});
