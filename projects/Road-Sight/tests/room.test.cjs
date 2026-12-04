'use strict';
// 0.9.8: the room the map takes on the head unit. The package asks the head unit for a limit, the map keeps to what
// is left of it after a reserve (and to less where the owner chooses less), and when a square does not fit, the
// squares furthest from the car go first. Invented data throughout; no test reaches the network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const osm = require('../apps/road_sight/osm');
const { Store, MOST_BYTES, DECLARED, RESERVE, FULL, allowance } = require('../apps/road_sight/mapstore');
const net = require('../apps/road_sight/mapnet');
const { Maps, ROOMS, ROOM } = require('../apps/road_sight/maps');
const view = require('../apps/road_sight/view');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'road_sight', 'app.json'), 'utf8'));
const MB = 1048576, DAY = 20500;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'road-sight-room-'));
const texts = cv => cv.texts.map(t => t.text);
// an invented place: the car in square 200_400
const KEY = '200_400', HERE = { lat: 10.02, lon: 20.02, at: 1, heading: 0 };
const roads = key => osm.slim({ elements: [] }, key, DAY);
// something of about 1.5 KB packed, the same for every square
let seed = 11;
const FILL = Array.from({ length: 3000 }, () => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 134217728).toString(16); }).join('');
const heavy = key => ({ v: 1, key: key, fill: FILL });
const files = dir => fs.readdirSync(path.join(dir, 'map')).sort();

test('the package asks the head unit for the room the map keeps within, and the settings offer no more than that', () => {
    assert.equal(spec.maxDiskUsage, DECLARED); assert.equal(DECLARED, 100 * MB);
    assert.equal(MOST_BYTES, DECLARED - RESERVE); assert.ok(RESERVE >= 8 * MB, 'room left for the app itself, its log and its settings');
    const room = spec.settings.filter(s => s.key === 'mapRoom')[0], parks = spec.settings.filter(s => s.key === 'mapParking')[0];
    assert.deepEqual(room.options.map(o => Number(o[0])), ROOMS); assert.equal(room.default, String(ROOM)); assert.equal(room.type, 'choice');
    assert.ok(ROOMS.every(mb => mb * MB <= MOST_BYTES), 'every choice fits in what the package asks for');
    assert.deepEqual([parks.type, parks.default], ['bool', true]);
});

test('what the head unit allows the app is read from the installed package, and is the package\'s own figure where that cannot be read', () => {
    const asked = [];
    const withFile = text => allowance({ fs: { readFileSync(file, enc) { asked.push([file, enc]); if (text === null) throw Object.assign(new Error('no such file'), { code: 'ENOENT' }); return text; } } });
    assert.equal(withFile(JSON.stringify({ oapAppSettings: { maxDiskUsage: 52428800 } })), 52428800);
    assert.deepEqual([path.basename(asked[0][0]), path.dirname(asked[0][0]), asked[0][1]], ['package.json', path.join(__dirname, '..', 'apps'), 'utf8'], 'the package.json one folder above the app\'s code');
    [null, '', 'not json', '{}', JSON.stringify({ oapAppSettings: {} }), JSON.stringify({ oapAppSettings: { maxDiskUsage: '20971520' } }),
        JSON.stringify({ oapAppSettings: { maxDiskUsage: 0 } }), JSON.stringify({ oapAppSettings: { maxDiskUsage: -5 } })].forEach(text => assert.equal(withFile(text), DECLARED, String(text)));
    assert.equal(allowance(), DECLARED, 'off the car there is no such file');
});

test('the room the map may take: the owner\'s choice, and never more than the app\'s limit leaves after the reserve', () => {
    const settings = {}, maps = new Maps({ dir: tmp(), get: k => settings[k], allowance: 100 * MB });
    assert.equal(maps.room(), 64 * MB, 'the usual');
    [['16', 16], ['32', 32], [32, 32], ['64', 64], ['80', 80], ['999', 64], ['x', 64], [null, 64], ['0', 64]].forEach(c => { settings.mapRoom = c[0]; assert.equal(maps.room(), c[1] * MB, String(c[0])); });
    // a head unit that still holds the package of an older version to 20 MB: what is left of that; and one that allows less than the reserve: nothing
    settings.mapRoom = '64';
    assert.equal(new Maps({ dir: tmp(), get: k => settings[k], allowance: 20 * MB }).room(), 4 * MB);
    assert.equal(new Maps({ dir: tmp(), get: k => settings[k], allowance: 10 * MB }).room(), 0);
    assert.equal(new Maps({ dir: tmp(), get: k => settings[k] }).room(), 64 * MB, 'without a figure: the package\'s own');
    const st = maps.status(null, HERE);
    assert.deepEqual([st.room, st.allow, st.removed], [64 * MB, 100 * MB, 0]);
    // the map's own store asks the app for the room each time, so a changed setting counts at once
    settings.mapRoom = '16'; assert.equal(maps.store.most(), 16 * MB);
});

test('a square that does not fit: the squares furthest from the car go first, and never one that is nearer than it', () => {
    let cap = Infinity;
    const dir = tmp(), store = new Store(dir, { most: () => cap });
    store.centre = KEY;
    const A = KEY, B = '200_402', C = '205_400', D = '201_400', E = '209_400', F = '200_401';   // 0, 2, 5, 1, 9 and 1 squares from the car
    [A, B, C].forEach(k => assert.equal(store.save(k, heavy(k)), ''));
    const one = store.size() / 3;
    assert.ok(one > 1200 && one < 2500, 'about 1.5 KB each: ' + one);
    // room for the three and no more: a nearer fourth takes the place of the furthest
    cap = store.size() + 100;
    assert.equal(store.save(D, heavy(D)), '');
    assert.deepEqual([store.has(A), store.has(B), store.has(C), store.has(D), store.removed], [true, true, false, true, 1]);
    assert.deepEqual(files(dir), [A, D, B].map(k => k + '.json.gz').sort()); assert.ok(store.size() <= cap);
    // one further off than all that is here is not written, and nothing goes for it
    const refused = store.save(E, heavy(E));
    assert.match(refused, /^the room for the map is used up \(0 MB\)$/); assert.equal(refused.indexOf(FULL), 0);
    assert.deepEqual([store.has(E), store.count(), store.removed, store.error], [false, 3, 1, ''], 'no error of the head unit: the map is as large as it may be');
    assert.deepEqual(files(dir), [A, D, B].map(k => k + '.json.gz').sort(), 'and nothing half written is left');
    // car parks count too: those of the furthest square here do not fit, and it is not removed for its own
    assert.equal(store.saveLots(B, heavy(B)).indexOf(FULL), 0); assert.equal(store.has(B), true);
    cap = store.size() + one + 100; assert.equal(store.saveLots(B, heavy(B)), '');
    // and they go with their square
    cap = store.size() + 100;
    assert.equal(store.save(F, heavy(F)), '');
    assert.deepEqual([store.has(B), store.hasLots(B), store.lotSize(), store.has(F), store.removed], [false, false, 0, true, 2]);
    assert.deepEqual(files(dir), [A, F, D].map(k => k + '.json.gz').sort());
    // a square that is here already is written again in the room it has
    cap = store.size() + 10;
    assert.equal(store.save(A, heavy(A)), ''); assert.equal(store.count(), 3);
    // where the car is, is not known: nothing is removed for a square
    let small = Infinity;
    const lost = new Store(tmp(), { most: () => small });
    assert.equal(lost.save(A, heavy(A)), ''); small = lost.size() + 100;
    assert.equal(lost.save(D, heavy(D)).indexOf(FULL), 0); assert.deepEqual([lost.count(), lost.removed], [1, 0]);
    // the room in the text is what the map may take
    small = 64 * MB; lost.bytes = 64 * MB; assert.equal(lost.save(D, heavy(D)), 'the room for the map is used up (64 MB)');
});

test('the room made smaller in the settings: within a minute the furthest squares go until the rest fits, and the page says so', () => {
    const t = { clock: 86400000 * DAY + 3600000, settings: { mapOnline: false } };
    const one = (() => { const s = new Store(tmp()); s.save(KEY, roads(KEY)); return s.size(); })();
    t.maps = new Maps({ dir: tmp(), get: k => t.settings[k], now: () => t.clock, uplink: () => 'uplink ready', allowance: RESERVE + one * 12, fetch: () => { throw new Error('nothing is fetched here'); } });
    const run = seconds => { for (let i = 0; i < seconds; i++) { t.clock += 1000; t.maps.tick(null, HERE); } };
    const eight = osm.around(KEY, 8); eight.forEach(k => assert.equal(t.maps.store.save(k, roads(k)), ''));
    run(5); assert.deepEqual([t.maps.store.count(), t.maps.status(null, HERE).removed], [8, 0]);
    // room for three (the squares differ by a byte or two)
    t.maps.allow = RESERVE + one * 3 + 6;
    run(61);
    // a square is narrower than it is tall here, so the ones east and west are the nearer
    const far = k => { const p = k.split('_').map(Number); return Math.sqrt(Math.pow(p[0] - 200, 2) + Math.pow((p[1] - 400) * Math.cos(10.025 * Math.PI / 180), 2)); };
    const left = eight.filter(k => t.maps.store.has(k));
    assert.deepEqual(left.slice().sort(), eight.slice().sort((a, b) => far(a) - far(b)).slice(0, 3).sort(), 'the three nearest stay');
    assert.deepEqual(left.slice().sort(), ['200_399', KEY, '200_401']);
    assert.ok(t.maps.store.size() <= t.maps.room());
    const cv = stubCanvas(); view.drawOsm(cv, t.maps.status(null, HERE), null, null);
    assert.match(texts(cv).join('\n'), /3 squares, 0 KB of the 0 KB the map may take {3}\| {3}car parks for 0 squares {3}\| {3}5 far squares removed to make room/);
    // a store by itself: nothing goes while the car's square is not known, and what goes is counted
    let cap = Infinity;
    const store = new Store(tmp(), { most: () => cap });
    eight.forEach(k => store.save(k, heavy(k))); cap = store.size() / 2;
    assert.equal(store.trim(), 0); store.centre = KEY;
    assert.equal(store.trim(), 4); assert.deepEqual([store.count(), store.removed, store.has(KEY)], [4, 4, true]); assert.equal(store.trim(), 0);
});

test('a download that meets the end of the map\'s room stops without a failure; one the head unit refuses to write fails', () => {
    let clock = 86400000 * DAY;
    const made = text => { const d = new net.Downloader({ has: () => false, save: () => text }, { allowed: () => true, now: () => clock,
        fetch: (key, day, opts, done) => { done(null, roads(key), { wire: 10, ms: 5 }); return { destroy() {} }; } }); d.add(['200_400', '200_401', '200_402'], true); d.tick(clock); return d; };
    const full = made(FULL + ' (64 MB)'), broken = made('writing failed (ENOSPC)');
    assert.deepEqual([full.status().state, full.status().failed, full.status().left, full.status().note, full.refused], ['stopped', 0, 0, 'the room for the map is used up (64 MB)', 'the room for the map is used up (64 MB)']);
    assert.deepEqual([broken.status().state, broken.status().failed, broken.status().left, broken.status().note], ['failed', 3, 0, 'writing failed (ENOSPC)']);
    // adding squares again takes the word back
    full.store = { has: () => false, save: () => '' }; full.add(['200_400'], false);
    assert.deepEqual([full.status().state, full.status().note, full.refused], ['waiting', '', '']);
});

test('the map for 100 miles in a small room: as much as fits, the nearest squares, and not asked for again until the room, the place or a press changes', () => {
    const one = (() => { const s = new Store(tmp()); s.save(KEY, roads(KEY)); return s.size(); })();
    const t = { clock: 86400000 * DAY + 3600000, settings: { mapOnline: true, mapWide: true, mapParking: false }, blocks: [], waiting: [] };
    t.maps = new Maps({ dir: tmp(), get: k => t.settings[k], now: () => t.clock, uplink: () => 'uplink ready', wideMetres: 20000, allowance: RESERVE + one * 10 + 5,
        fetch: (key, day, opts, done) => { t.waiting.push(() => done(null, roads(key), { wire: 100, ms: 5 })); return { destroy() {} }; },
        fetchBlock: (keys, day, opts, done) => { t.blocks.push(keys); t.waiting.push(() => done(null, osm.blockTiles({ elements: [] }, osm.boxOfKeys(keys).keys, day), { wire: 2000, ms: 800 })); return { destroy() {} }; } });
    const run = seconds => { for (let i = 0; i < seconds; i++) { t.clock += 1000; t.maps.tick(null, HERE); t.waiting.splice(0).forEach(p => p()); } };
    const st = () => t.maps.status(null, HERE), all = osm.within(KEY, 20000);
    run(600);
    const first = st(), asked = t.blocks.length, have = all.filter(k => t.maps.store.has(k));
    assert.ok(all.length > 20 && have.length >= 8 && have.length <= 10, have.length + ' of ' + all.length + ' squares');
    assert.ok(t.maps.store.has(KEY) && t.maps.store.size() <= t.maps.room());
    assert.equal(first.wide.why, 'as much as fits is here, the nearest squares: the room for the map is used up (0 MB)');
    assert.deepEqual([first.down.state, first.down.failed, first.storeError], ['stopped', 0, '']);
    const cv = stubCanvas(); view.drawOsm(cv, first, null, null);
    assert.ok(texts(cv).some(x => /as much as fits is here, the nearest squares/.test(x)), 'the page says why it has stopped');
    assert.deepEqual(view.buttonNames('osm', first), { BTN_MORE: 'Get map', BTN_LIVE: 'Remove map' });
    // nothing is asked for again by itself
    run(900); assert.equal(t.blocks.length, asked);
    // a press tries once more, and it ends the same way
    t.maps.press(null, HERE); run(300);
    assert.ok(t.blocks.length > asked && t.blocks.length <= asked + 2); assert.match(st().wide.why, /^as much as fits is here/);
    const again = t.blocks.length;
    run(600); assert.equal(t.blocks.length, again);
    // more room: it goes on by itself, to the end. (A question is for a box of squares, so squares beyond the reach come with it.)
    t.maps.allow = RESERVE + one * 400; run(1200);
    assert.deepEqual([st().wide.have, st().wide.why], [all.length, 'complete']);
});
