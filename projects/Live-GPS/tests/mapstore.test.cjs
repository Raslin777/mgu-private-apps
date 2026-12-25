'use strict';
// The saved squares: what is kept and what goes, also on a head unit that gives less room than was asked for.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const osm = require(path.join(app, 'osm'));
const { MapStore, MOST_BYTES, CUSHION, FULL } = require(path.join(app, 'mapstore'));

const made = [];
function temp() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'live-gps-map-'));
  made.push(d);
  return path.join(d, 'map');
}
process.on('exit', () => made.forEach(function clear(d) {
  try {
    fs.readdirSync(d).map(n => path.join(d, n)).forEach(f => (fs.statSync(f).isDirectory() ? clear(f) : fs.unlinkSync(f)));
    fs.rmdirSync(d);
  } catch (e) { /* stays */ }
}));
const junk = n => crypto.randomBytes(n);
const row = i => 'n_1000_' + i;        // squares from west to east
const inside = (key) => { const b = osm.boxOf(key); return [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2]; };
// A square with n roads.
function square(key, n) {
  const c = inside(key), list = [];
  for (let i = 0; i < n; i++) {
    const geometry = { type: 'LineString', coordinates: [c, [c[0] + i * 1e-5, c[1] + 1e-3]] };
    list.push({ type: 'w', id: i + 1, geometry, tags: { highway: 'primary', name: 'Road ' + i } });
  }
  return osm.slim({ elements: list }, key, 5);
}
const pack = tile => zlib.gzipSync(Buffer.from(JSON.stringify(tile)));
const look = store => new Promise(done => store.check(done));

// A disk of its own that holds so many bytes: Windows may keep a file for a moment after it was removed.
function disk(limit) {
  const files = new Map(), base = f => path.basename(f);
  const used = () => { let n = 0; files.forEach((d) => { n += d.length; }); return n; };
  const quota = 'Unknown system error -122';
  const full = () => Object.assign(new Error(quota + ': ' + quota + ', write'), { code: quota, errno: -122 });
  const must = (f) => {
    if (!files.has(f)) throw Object.assign(new Error('ENOENT: no such file, open \'' + f + '\''), { code: 'ENOENT' });
    return files.get(f);
  };
  return {
    files, used, names: () => Array.from(files.keys()).map(base).sort(),
    mkdirSync() {}, readdirSync: () => Array.from(files.keys()).map(base), statSync: f => ({ size: must(f).length }),
    readFileSync: must, renameSync(a, b) { files.set(b, must(a)); files.delete(a); }, unlinkSync(f) { must(f); files.delete(f); },
    writeFileSync(f, d) {
      if (used() - (files.has(f) ? files.get(f).length : 0) + d.length > limit) throw full();
      files.set(f, d);
    },
    open(f, how, cb) { files.set(f, Buffer.alloc(0)); setImmediate(() => cb(null, f)); },
    write(f, b, from, n, at, cb) {
      const fits = used() + n <= limit;
      if (fits) files.set(f, Buffer.concat([must(f), b]));
      setImmediate(() => (fits ? cb(null, n) : cb(full())));
    },
    close(f, cb) { setImmediate(cb); }, unlink(f, cb) { files.delete(f); setImmediate(cb); },
  };
}

test('squares are saved, read back and cleared', () => {
  const dir = temp(), store = new MapStore(dir);
  assert.deepStrictEqual([store.has(row(1)), store.count(), store.size(), store.load(row(1))], [false, 0, 0, null]);
  assert.strictEqual(fs.existsSync(dir), false, 'looking makes no folder');
  const a = square(row(1), 40), b = square('w_250_0', 3);
  assert.strictEqual(store.write(row(1), pack(a)), '');
  assert.strictEqual(store.save('w_250_0', b), '');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['n_1000_1.json.gz', 'w_250_0.json.gz']);
  assert.deepStrictEqual(store.load(row(1)), osm.open(a));
  assert.deepStrictEqual(store.load('w_250_0'), osm.open(b));
  assert.strictEqual(store.load(row(1)).ways[7].name, 'Road 7');
  const onDisk = () => fs.readdirSync(dir).reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
  const later = new MapStore(dir);
  assert.deepStrictEqual([later.count(), later.has(row(1)), later.has(row(2))], [2, true, false]);
  assert.deepStrictEqual([later.size(), store.size()], [onDisk(), onDisk()]);
  // The same square again, smaller.
  assert.strictEqual(later.write(row(1), pack(square(row(1), 2))), '');
  assert.deepStrictEqual([later.count(), later.load(row(1)).ways.length], [2, 2]);
  assert.strictEqual(later.size(), onDisk());
  assert.strictEqual(later.clear(), 2);
  assert.deepStrictEqual([later.count(), later.size(), later.has(row(1)), later.load(row(1)), onDisk()], [0, 0, false, null, 0]);
  assert.strictEqual(later.clear(), 0);
  assert.strictEqual(later.write(row(1), pack(a)), '');
  assert.strictEqual(new MapStore(dir).count(), 1);
});

test('the furthest squares go first, and never for one that is further still', () => {
  const d = disk(1e9), store = new MapStore('data', { fs: d, most: 5000 }), keys = () => Array.from(store.known.keys()).sort();
  store.centre = inside(row(100));
  for (const i of [100, 109, 101, 98, 103]) assert.strictEqual(store.write(row(i), junk(1000)), '', String(i));
  assert.strictEqual(store.size(), 5000);
  assert.strictEqual(store.write(row(104), junk(1000)), '');
  assert.deepStrictEqual(keys(), [98, 100, 101, 103, 104].map(row).sort());
  assert.strictEqual(store.could(row(140), 1000), false);
  assert.strictEqual(store.write(row(140), junk(1000)), FULL);
  // As far as the furthest one, to the other side: they would take turns for ever.
  assert.strictEqual(store.write(row(96), junk(1000)), FULL);
  // Too large even with all the further ones gone: then none of them goes.
  assert.strictEqual(store.write(row(101), junk(4500)), FULL);
  assert.deepStrictEqual(keys(), [98, 100, 101, 103, 104].map(row).sort());
  assert.strictEqual(store.write(row(100), junk(5000)), '', 'the square the car is in takes all it needs');
  assert.deepStrictEqual(keys(), [row(100)]);
  // The car drives on, and the map goes with it.
  for (let i = 101; i < 160; i++) {
    store.centre = inside(row(i));
    assert.strictEqual(store.write(row(i), junk(1000)), '', String(i));
    assert.ok(store.size() <= 5000 && store.size() === d.used());
  }
  assert.deepStrictEqual(keys(), [155, 156, 157, 158, 159].map(row));
  // The head unit is asked for 100 MB for the whole app (app.json): 20 of them stay free of the map.
  assert.strictEqual(MOST_BYTES, 80 * 1024 * 1024);
  assert.strictEqual(require(path.join(app, 'app.json')).maxDiskUsage, MOST_BYTES + 20 * 1024 * 1024);
  assert.strictEqual(new MapStore('data', { fs: disk(1e9) }).most, MOST_BYTES);
});

test('small and big squares are compared by their nearest edge', () => {
  const store = new MapStore('data', { fs: disk(1e9), most: 4000 });
  // The big square the car is in reaches far to the east; the small one beside the car is no nearer than it.
  store.centre = [20.01, 50.01];
  const own = osm.keyOf('n', store.centre), beside = osm.keyOf('n', [20.06, 50.01]);
  const big = osm.keyOf('w', store.centre), next = osm.keyOf('w', [20.25, 50.01]);
  for (const k of [big, next, own]) assert.strictEqual(store.write(k, junk(1300)), '', k);
  assert.strictEqual(store.write(beside, junk(1300)), '');
  assert.deepStrictEqual([store.has(big), store.has(next), store.has(own), store.has(beside)], [true, false, true, true]);
  assert.strictEqual(store.write(next, junk(1300)), FULL);
  // Metres count, not degrees: far north a degree to the east is a short way.
  const north = new MapStore('data', { fs: disk(1e9), most: 2000 });
  north.centre = [20.001, 70.001];
  const east = osm.keyOf('n', [20.13, 70.001]), up = osm.keyOf('n', [20.001, 70.12]);
  assert.strictEqual(north.write(up, junk(1000)), '');
  assert.strictEqual(north.write(osm.keyOf('n', north.centre), junk(1000)), '');
  assert.strictEqual(north.write(east, junk(1000)), '', 'about 4 km against 11');
  assert.strictEqual(north.has(up), false);
});

test('without the car\'s place nothing is removed', () => {
  for (const none of [null, undefined, 'x', [], [NaN, 1], [1], [null, null], {}]) {
    const store = new MapStore('data', { fs: disk(1e9), most: 2500 });
    store.centre = none;
    assert.strictEqual(store.write(row(1), junk(1000)), '');
    assert.strictEqual(store.write(row(2), junk(1000)), '');
    assert.strictEqual(store.write(row(3), junk(1000)), FULL);
    assert.strictEqual(store.write(row(1), junk(1400)), '', 'in the place of its older self');
    assert.deepStrictEqual([store.count(), store.size()], [2, 2400]);
  }
});

test('a damaged or half written square goes, and no error says which', () => {
  const dir = temp(), good = pack(square(row(1), 30)), first = new MapStore(dir);
  const file = i => path.join(dir, row(i) + '.json.gz');
  for (const i of [1, 2, 3, 4, 5, 6, 7]) first.write(row(i), pack(square(row(i), 30)));
  fs.writeFileSync(file(2), 'broken');
  fs.writeFileSync(file(3), good.slice(0, good.length - 40));
  fs.writeFileSync(file(4), good);      // the roads of another square
  fs.writeFileSync(file(5), zlib.gzipSync('null'));
  fs.writeFileSync(file(6), '');
  fs.writeFileSync(file(7), zlib.gzipSync('{"v":1,"key":"' + row(7) + '"'));
  fs.writeFileSync(file(9) + '.tmp', 'half');
  fs.writeFileSync(path.join(dir, 'room.tmp'), 'left by an app that was stopped');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(dir, 'n_01_2.json.gz'), 'x');
  fs.writeFileSync(path.join(dir, row(8) + '.old.bak'), 'x');
  fs.mkdirSync(path.join(dir, 'more'));
  const store = new MapStore(dir);
  assert.strictEqual(store.count(), 7);
  for (const i of [2, 3, 4, 5, 6, 7]) {
    store.error = '';
    assert.strictEqual(store.load(row(i)), null, String(i));
    assert.ok(!store.has(row(i)) && !fs.existsSync(file(i)), 'it goes, so that it is fetched again');
    assert.ok(store.error && !/\d/.test(store.error), store.error);
  }
  assert.strictEqual(store.load(row(1)).ways.length, 30);
  assert.deepStrictEqual([store.count(), store.size()], [1, good.length]);
  const left = ['more', 'n_01_2.json.gz', 'n_1000_1.json.gz', 'n_1000_8.old.bak', 'notes.txt'];
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), left, 'what is not its own stays');
  // Removed behind its back.
  fs.unlinkSync(file(1));
  assert.strictEqual(store.load(row(1)), null);
  assert.deepStrictEqual([store.count(), store.size()], [0, 0]);
});

test('what is no square, and an app without a folder', () => {
  const dir = temp(), store = new MapStore(dir);
  for (const key of ['constructor', '__proto__', 'toString', '', undefined, null, 5, '../x', row(1) + '/..']) {
    assert.strictEqual(store.has(key), false);
    assert.strictEqual(store.load(key), null);
    assert.strictEqual(store.write(key, junk(9)), 'not a square');
  }
  assert.strictEqual(fs.existsSync(dir), false);
  for (const none of [undefined, null, '']) {
    const no = new MapStore(none);
    assert.deepStrictEqual([no.count(), no.has(row(1)), no.load(row(1)), no.clear()], [0, false, null, 0]);
    assert.strictEqual(no.write(row(1), junk(9)), 'the app has no data folder');
    let asked = 0;
    no.check(() => { asked++; });
    assert.deepStrictEqual([asked, no.checking], [1, false]);
  }
});

test('the folder is closed to others, and is made where it is missing', () => {
  const seen = [], d = disk(1e9);
  d.mkdirSync = (f, mode) => { seen.push([f, mode]); throw Object.assign(new Error('x'), { code: 'EEXIST' }); };
  assert.strictEqual(new MapStore('data', { fs: d }).write(row(1), junk(9)), '');
  assert.deepStrictEqual(seen, [['data', 0o700]]);
});

test('an error that is not about room takes nothing away, and says its kind only', () => {
  for (const what of ['writeFileSync', 'renameSync', 'mkdirSync']) {
    const d = disk(1e9), store = new MapStore('data', { fs: d }), real = d[what];
    store.centre = inside(row(1));
    store.write(row(1), junk(500));
    d[what] = (f) => { throw Object.assign(new Error('EIO: i/o error, write \'' + f + '\''), { code: 'EIO', path: f }); };
    assert.strictEqual(store.write(row(2), junk(500)), 'writing failed (EIO)');
    assert.strictEqual(store.error, 'writing failed (EIO)');
    assert.deepStrictEqual([store.count(), store.size(), store.most, d.names()], [1, 500, MOST_BYTES, [row(1) + '.json.gz']]);
    for (const odd of [[new TypeError(row(2)), 'TypeError'], [null, 'error'], [{}, 'error']]) {
      d[what] = () => { throw odd[0]; };
      assert.strictEqual(store.write(row(2), junk(500)), 'writing failed (' + odd[1] + ')');
    }
    d[what] = real;
    assert.strictEqual(store.write(row(2), junk(500)), '');
  }
});

test('a head unit with less room than asked keeps the nearest squares and a cushion for the app', () => {
  const limit = 3e6, d = disk(limit), store = new MapStore('data', { fs: d });
  for (let i = 0; i < 60; i++) {
    store.centre = inside(row(i));
    assert.strictEqual(store.write(row(i), junk(70000)), '', String(i));
    assert.ok(store.has(row(i)), 'the square the car is in is always kept');
  }
  assert.strictEqual(d.used(), store.size());
  assert.ok(limit - d.used() >= CUSHION - 70000, 'left for settings: ' + (limit - d.used()));
  assert.ok(!store.has(row(0)) && store.has(row(58)), 'the furthest went');
  // Hardly any room at all: no map, but no error either, and nothing half written.
  for (const why of [{ code: 'ENOSPC' }, { code: 'EDQUOT' }, { errno: -122 }, { code: 'Unknown system error -122' }]) {
    const none = disk(1e9), tiny = new MapStore('data', { fs: none });
    none.writeFileSync = (f, b) => { none.files.set(f, b.slice(0, 3)); throw Object.assign(new Error('x'), why); };
    tiny.centre = inside(row(1));
    assert.strictEqual(tiny.write(row(1), junk(9)), FULL, JSON.stringify(why));
    assert.deepStrictEqual([tiny.count(), tiny.size(), none.names()], [0, 0, []]);
  }
  // Still no room after the furthest went: tried twice, not for ever.
  const last = disk(1e9), held = new MapStore('data', { fs: last });
  held.centre = inside(row(1));
  for (let i = 1; i <= 30; i++) held.write(row(i), junk(100000));
  let tries = 0;
  last.writeFileSync = () => { tries++; throw Object.assign(new Error('x'), { code: 'ENOSPC' }); };
  assert.strictEqual(held.write(row(2), junk(100000)), FULL);
  assert.strictEqual(tries, 2);
  assert.ok(held.has(row(1)) && !held.has(row(30)));
  assert.ok(held.size() <= 3e6 - CUSHION && held.size() > 1e6, String(held.size()));
});

test('at least half the cushion stays free even where the map would just fit, and it is looked at now and then only', async () => {
  for (const limit of [2.0e6, 2.5e6, 3.1e6, 4e6, 9e6]) {
    const d = disk(limit), store = new MapStore('data', { fs: d }), open = d.open, looks = [];
    d.open = (...a) => { looks.push(store.size()); open(...a); };
    d.files.set(path.join('data', 'room.tmp'), junk(1000)); // left by an app that was stopped
    for (let i = 0; i < 40; i++) {
      store.centre = inside(row(i));
      assert.strictEqual(store.write(row(i), junk(62000)), '', limit + ' ' + i);
      const before = looks.length, looked = look(store);
      assert.strictEqual(store.checking, looks.length > before);
      await looked;
      assert.strictEqual(store.checking, false);
      assert.ok(store.has(row(i)), limit + ': the car keeps its square');
      assert.ok(limit - d.used() >= CUSHION / 2, limit + ' leaves ' + (limit - d.used()));
      if (looks.length > before) assert.ok(limit - d.used() >= CUSHION, limit + ' leaves ' + (limit - d.used()) + ' after a look');
      assert.ok(d.used() === store.size() && !d.names().some(f => /tmp$/.test(f)));
    }
    if (limit === 9e6) assert.strictEqual(store.count(), 40, 'enough room: nothing goes');
    // Every look writes a file of the cushion's size, and the head unit's memory wears out: once at first, then each time
    // the map has grown by half of it.
    assert.ok(looks.length >= 1 && looks.length <= 4, limit + ': ' + looks.length + ' looks');
    looks.forEach((size, i) => { if (i) assert.ok(size - looks[i - 1] >= CUSHION / 2, looks.join(' ')); });
  }
  // A disk that writes less than it was given and calls that no error.
  const short = disk(1e9), store = new MapStore('data', { fs: short });
  store.centre = inside(row(1));
  for (const i of [1, 2, 3]) store.write(row(i), junk(300000));
  short.write = (f, b, from, n, at, cb) => setImmediate(() => cb(null, 1000));
  await look(store);
  assert.ok(store.most <= 900000 - CUSHION + 1000 || store.most === 0, String(store.most));
  assert.deepStrictEqual([store.count(), store.has(row(1))], [1, true]);
});

test('a disk that cannot be looked at takes nothing away', async () => {
  for (const what of ['open', 'write']) {
    const d = disk(9e6), store = new MapStore('data', { fs: d });
    store.centre = inside(row(1));
    store.write(row(1), junk(5000));
    store.write(row(5), junk(5000));
    d[what] = function () { arguments[arguments.length - 1](Object.assign(new Error('x'), { code: 'EIO' })); };
    await look(store);
    assert.deepStrictEqual([store.count(), store.most, store.checking], [2, MOST_BYTES, false]);
  }
});

test('one look at a time, and a map that was cleared meanwhile can grow again', async () => {
  const d = disk(2.0e6), store = new MapStore('data', { fs: d }), close = d.close;
  store.centre = inside(row(1));
  for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9]) assert.strictEqual(store.write(row(i), junk(100000)), '');
  // Cleared just after the room was found to be short.
  let gone = 0, second = false;
  d.close = (f, cb) => { gone = store.clear(); close(f, cb); };
  const looked = look(store);
  store.check(() => { second = true; });
  assert.strictEqual(second, true, 'the second is over at once');
  await looked;
  assert.strictEqual(gone, 9);
  assert.ok(store.most > 300000 && store.most < 500000, String(store.most));
  assert.strictEqual(store.write(row(1), junk(100000)), '');
  store.clear();
  assert.strictEqual(store.most, MOST_BYTES, 'and then it is found out again');
});

test('when a square was last the same as at the server is known after the next start too', async () => {
  const dir = temp(), store = new MapStore(dir), DAY = 86400000, now = Date.UTC(2026, 5, 1, 12);
  store.write(row(1), pack(square(row(1), 5)));
  store.write(row(2), pack(square(row(2), 5)));
  assert.strictEqual(store.aged(row(1), now, DAY), true, 'nobody has said so yet');
  store.touch(row(1), now);
  store.touch(row(3), now);                 // there is none
  const ages = s => [row(1), row(2), row(3)].map(k => [s.aged(k, now + DAY - 1000, DAY), s.aged(k, now + DAY + 1000, DAY)]);
  // (the second has the time of its file, which is that of this PC)
  assert.deepStrictEqual([ages(store)[0], ages(store)[2]], [[false, true], [false, false]]);
  const again = new MapStore(dir);
  assert.deepStrictEqual([again.count(), ages(again)[0], ages(again)[2]], [2, [false, true], [false, false]]);
  assert.strictEqual(again.aged(row(1), now - 5000, DAY), true, 'a clock from before that says nothing');
  assert.deepStrictEqual(again.load(row(1)), osm.open(square(row(1), 5)));
  // As it is saved, for the news about it.
  const read = key => new Promise(done => again.read(key, done));
  assert.deepStrictEqual(await read(row(1)), square(row(1), 5));
  assert.strictEqual(await read(row(3)), null);
  fs.writeFileSync(path.join(dir, row(2) + '.json.gz'), 'broken');
  assert.deepStrictEqual([await read(row(2)), again.has(row(2)), again.count()], [null, false, 1]);
  fs.unlinkSync(path.join(dir, row(1) + '.json.gz'));
  assert.deepStrictEqual([await read(row(1)), again.count(), again.size()], [null, 0, 0]);
});
