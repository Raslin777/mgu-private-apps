'use strict';
// Fetching squares: what is asked, when, and what becomes of every kind of answer. The servers are made up.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const zlib = require('zlib');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const osm = require(path.join(app, 'osm'));
const { MapStore } = require(path.join(app, 'mapstore'));
const { MapFetch, HOSTS, MOST_BYTES, PAUSE_MS, WAIT_MS, SLOW_MS, SAME_MS, SETTLE_MS, CALM_MS, TRIES } = require(path.join(app, 'mapfetch'));

const HOME = [20.0213, 50.0217], A = osm.keyOf('n', HOME), B = osm.keyOf('n', [20.0713, 50.0217]), C = osm.keyOf('w', HOME);
const DAY = 86400000, HOUR = 3600000, NOW = 1e12;
const LEASE = { dns: ['192.0.2.1', '192.0.2.2'], interface: 'usb0' };
const SICK = 'runtime error: Query run out of memory using about 129 MB of RAM.';

// The folder of the squares, in memory.
function disk() {
  const files = new Map(), times = new Map(), later = (f, ...a) => setImmediate(() => f(...a));
  const must = (f) => {
    if (!files.has(f)) throw Object.assign(new Error('x'), { code: 'ENOENT' });
    return files.get(f);
  };
  return {
    files, mkdirSync() {}, readdirSync: () => Array.from(files.keys()).map(f => path.basename(f)),
    statSync: f => ({ size: must(f).length, mtimeMs: times.get(f) }), readFileSync: must, writeFileSync(f, d) { files.set(f, d); },
    readFile(f, cb) { let d = null, e = null; try { d = must(f); } catch (x) { e = x; } later(cb, e, d); },
    utimesSync(f, a, m) { must(f); times.set(f, m * 1000); },
    renameSync(a, b) { files.set(b, must(a)); files.delete(a); }, unlinkSync(f) { must(f); files.delete(f); },
    open(f, how, cb) { later(cb, null, f); }, write(f, b, from, n, at, cb) { later(cb, null, n); },
    close(f, cb) { later(cb); }, unlink(f, cb) { later(cb); },
  };
}
// more: allowed, lease, answer(one) called with each question as it is asked
function rig(more) {
  const r = Object.assign({ now: NOW, allowed: true, lease: LEASE, leases: 0, asked: [] }, more);
  r.disk = r.disk || disk();
  r.fresh = [];
  r.store = new MapStore('data', { fs: r.disk });
  r.store.centre = HOME;
  r.fetch = new MapFetch(r.store, {
    allowed: () => r.allowed, readLease: () => { r.leases++; return r.lease; }, now: () => r.now, version: '1.2.3', fresh: k => r.fresh.push(k),
    get(url, opts, reply) {
      const q = decodeURIComponent(url.slice(url.indexOf('?data=') + 6)), since = (/newer:"([^"]+)"/.exec(q) || [])[1] || '';
      const key = [A, B, C].filter(k => q === osm.query(k) || since && q.indexOf('(' + osm.boxOf(k).join(',') + ')') > 0)[0];
      const one = { url, opts, q, key, since, host: opts.hosts[0], reply, aborted: 0 };
      r.asked.push(one);
      if (r.answer) r.answer(one);
      return { abort() { one.aborted++; } };
    },
  });
  r.tick = (wanted, ms) => { r.now += ms || 0; r.fetch.tick(wanted); return r.asked.length; };
  r.last = () => r.asked[r.asked.length - 1];
  // Ticks once a second until something is asked: how many seconds that took.
  r.wait = (wanted) => {
    const n = r.asked.length;
    for (let s = 0; s < 3000; s++) if (r.tick(wanted, s ? 1000 : 0) > n) return s;
    return Infinity;
  };
  return r;
}
async function until(done) {
  for (let i = 0; i < 4000 && !done(); i++) await new Promise(next => setTimeout(next, 1));
  assert.ok(done(), 'it did not come about');
}
const turns = async (n) => { for (let i = 0; i < n; i++) await new Promise(next => setImmediate(next)); };
const rested = r => until(() => !r.fetch.busy && !r.store.checking);
function road(id, name) {
  const coordinates = [HOME, [HOME[0] + id * 1e-5, HOME[1] + 1e-3]];
  return { type: 'w', id, geometry: { type: 'LineString', coordinates }, tags: { highway: 'primary', name, oneway: 'yes' } };
}
const roads = n => Array.from({ length: n || 3 }, (x, i) => road(i + 1, 'Road ' + i));
const body = (list, remark) => Buffer.from(JSON.stringify({ version: 0.6, elements: list || roads(), remark }));
// The way the servers write it, which can be read in parts.
const written = n => '{\n"elements": [\n' + roads(n).map(w => '{\n' + JSON.stringify(w).slice(1, -1) + '\n}').join(',\n') + '\n]\n}';
const failure = (text, more) => Object.assign(new Error(text), more);

test('nothing is asked while it is switched off or there is no internet', () => {
  const r = rig({ allowed: false });
  for (let i = 0; i < 20; i++) assert.strictEqual(r.tick([A], 1000), 0);
  assert.deepStrictEqual([r.fetch.state, r.leases], ['idle', 0]);
  r.allowed = true;
  r.lease = null;
  assert.strictEqual(r.tick([A], 1000), 0);
  assert.strictEqual(r.fetch.state, 'offline');
  for (let i = 0; i < 4; i++) r.tick([A], 1000);
  assert.strictEqual(r.leases, 1, 'looked for every few seconds only');
  r.lease = LEASE;
  assert.ok(r.wait([A]) <= 5);
  assert.strictEqual(r.fetch.state, 'loading');
  // Nothing is missing: nothing is asked, and the lease is not looked at.
  const s = rig({ lease: null });
  s.tick([], 1000);
  assert.deepStrictEqual([s.fetch.state, s.leases, s.asked.length], ['idle', 0, 0]);
});

test('what is asked, and what goes with it', () => {
  const r = rig();
  r.tick(['constructor', 'n_1', null, A, B]);
  const one = r.last(), o = one.opts;
  assert.strictEqual(one.url, 'https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(osm.query(A)));
  assert.ok(!/[ "\n<>\\^`{|}]/.test(one.url), 'fit to be sent');
  assert.deepStrictEqual(HOSTS, ['overpass-api.de', 'overpass.private.coffee']);
  assert.deepStrictEqual([o.hosts, o.gzip, o.dns, o.headers], [['overpass-api.de'], true, LEASE.dns, undefined]);
  assert.strictEqual(o.userAgent, 'LiveGPS/1.2.3 (iDrive app)');
  assert.ok(o.maxBytes === MOST_BYTES && MOST_BYTES > 8e6 && MOST_BYTES < 20e6);
  assert.ok(o.idleMs >= 30000, 'time for a server that has a lot to do');
  // The square, not the place in it.
  assert.ok(one.q.indexOf('(50,20,50.05,20.05)') > 0 && !/0213|0217/.test(one.url));
  for (let i = 0; i < 100; i++) r.tick([B, A], 1000);
  assert.strictEqual(r.asked.length, 1, 'one question at a time');
});

test('an answer is saved, and the next square asked for after a pause', async () => {
  const r = rig(), open = r.store.fs.open;
  let look = null;
  r.store.fs.open = (f, how, cb) => { look = () => open(f, how, cb); };
  r.tick([A, B]);
  r.last().reply(null, body());
  assert.strictEqual(r.fetch.busy, A, 'still being read');
  await until(() => look);
  // Not before the room left for the app has been looked at.
  assert.deepStrictEqual([r.fetch.busy, r.store.checking], [null, true]);
  assert.strictEqual(r.tick([A, B], PAUSE_MS), 1);
  look();
  await rested(r);
  assert.deepStrictEqual([r.fetch.state, r.fetch.done, r.store.has(A)], ['idle', 1, true]);
  assert.deepStrictEqual(r.store.load(A), osm.open(osm.slim({ elements: roads() }, A, Math.floor(NOW / DAY))));
  assert.strictEqual(r.tick([A, B], 0), 2);
  assert.deepStrictEqual([r.last().key, r.fetch.state], [B, 'loading']);
  r.store.fs.open = open;
  r.last().reply(null, body([]));
  await rested(r);
  assert.strictEqual(r.store.load(B).ways.length, 0, 'the sea has no roads, and is not asked for again');
  for (let i = 0; i < 50; i++) r.tick([A, B], 60000);
  assert.deepStrictEqual([r.asked.length, r.fetch.state], [2, 'idle']);
  // At once after an answer it is too early.
  const s = rig();
  s.tick([A]);
  s.last().reply(null, body());
  await rested(s);
  assert.strictEqual(s.tick([B], PAUSE_MS - 1), 1);
  assert.strictEqual(s.tick([B], 1), 2);
});

test('after failures it waits longer and longer, and takes the servers in turn', async () => {
  const r = rig(), waits = [], hosts = [];
  r.tick([A]);
  const bad = [failure('HTTP 504', { status: 504 }), failure('no data for 60 s'), failure('connection lost'),
    failure('HTTP 429', { status: 429, headers: {} }), failure('broken answer'), failure('HTTP 400'), null];
  for (const e of bad) {
    hosts.push(r.last().host);
    r.last().reply(e, e ? undefined : Buffer.from('<html>busy</html>'));
    await rested(r);
    assert.strictEqual(r.fetch.state, 'busy');
    waits.push(r.wait([A]));
    assert.strictEqual(r.fetch.state, 'busy', 'and says so until there is an answer');
  }
  // (at first soon, for it is another server, and a busy one says so at once; and two minutes at most: at 100 km/h that is
  // 3 km, and the map reaches further ahead)
  assert.deepStrictEqual(waits, [3, 6, 12, 25, 60, 120, 120]);
  assert.deepStrictEqual(waits.slice(0, 6), WAIT_MS.map(ms => ms / 1000));
  assert.deepStrictEqual(hosts, [0, 1, 0, 1, 0, 1, 0].map(i => HOSTS[i]));
  // The one that answered is asked again, and the waits begin anew.
  assert.strictEqual(r.last().host, HOSTS[1]);
  r.last().reply(null, body());
  await rested(r);
  assert.strictEqual(r.fetch.state, 'idle');
  r.wait([B]);
  assert.strictEqual(r.last().host, HOSTS[1]);
  r.last().reply(failure('HTTP 504'));
  assert.strictEqual(r.wait([B]), 3);
});

test('an answer that only drips in is given up after three minutes, and the other server asked', async () => {
  const r = rig();
  r.tick([A]);
  const first = r.last();
  r.tick([A], SLOW_MS);
  assert.deepStrictEqual([r.asked.length, first.aborted, r.fetch.state, r.fetch.busy], [1, 0, 'loading', A]);
  r.tick([A], 1);
  assert.deepStrictEqual([r.asked.length, first.aborted, r.fetch.state, r.fetch.busy], [1, 1, 'busy', null]);
  first.reply(null, body());            // it comes after all: too late
  await turns(20);
  assert.deepStrictEqual([r.store.count(), r.fetch.done], [0, 0]);
  assert.strictEqual(r.wait([A]), 3);
  assert.strictEqual(r.last().host, HOSTS[1]);
  r.last().reply(null, body());
  await rested(r);
  assert.deepStrictEqual([r.store.has(A), r.fetch.state], [true, 'idle']);
  // The head unit's clock put back meanwhile: three minutes from then, not years.
  const s = rig();
  s.tick([A]);
  s.tick([A], -400 * DAY);
  s.tick([A], SLOW_MS);
  assert.strictEqual(s.last().aborted, 0);
  s.tick([A], 1);
  assert.strictEqual(s.last().aborted, 1);
});

test('a server that says when to come back is left alone until then, within reason, and the other one asked', () => {
  const says = s => failure('HTTP 429', { status: 429, headers: { 'retry-after': s } }), host = r => HOSTS.indexOf(r.last().host);
  // Both say so: the first one may be asked again when its own time is over (three seconds of it are gone by then).
  const said = [['120', 117], ['9', 6], ['3', 6], ['99999', 597], ['0', 6], ['-5', 6], ['', 6], [undefined, 6],
    ['Wed, 21 Oct 2026 07:28:00 GMT', 6], ['Infinity', 597]];
  for (const one of said) {
    const r = rig();
    r.tick([A]);
    r.last().reply(says(one[0]));
    assert.strictEqual(r.wait([A]), 3, String(one[0]));
    assert.strictEqual(host(r), 1);
    r.last().reply(says(one[0]));
    assert.strictEqual(r.wait([A]), one[1], String(one[0]));
    assert.strictEqual(host(r), 0);
  }
  // Only the first says so: the second is asked meanwhile, longer and longer apart, and the first when it may be.
  const r = rig(), order = [];
  r.tick([A]);
  r.last().reply(says('40'));
  for (let i = 0; i < 5; i++) { order.push([r.wait([A]), host(r)]); r.last().reply(failure('HTTP 504')); }
  assert.deepStrictEqual(order, [[3, 1], [6, 1], [12, 1], [25, 0], [60, 1]]);
  // The head unit's clock put back after that: no wait of days, and no server left out for good.
  const s = rig(), after = [];
  s.tick([A]);
  s.last().reply(says('600'));
  s.wait([A]);
  s.now -= 400 * DAY;
  for (let i = 0; i < 4; i++) { s.last().reply(failure('HTTP 504')); after.push([s.wait([A]), host(s)]); }
  assert.deepStrictEqual(after, [[6, 0], [12, 1], [25, 0], [60, 1]]);
});

test('where no server is reached it says offline, and tries again every twelve seconds', () => {
  const r = rig(), waits = [];
  r.tick([A]);
  for (let i = 0; i < 8; i++) {
    r.last().reply(failure('no connection in 15 s', { unreached: true }));
    assert.strictEqual(r.fetch.state, 'offline');
    waits.push(r.wait([A]));
  }
  assert.deepStrictEqual(waits, [3, 6, 12, 12, 12, 12, 12, 12]);
});

test('what is no answer is not saved', async () => {
  const real = body().toString(), texts = ['', '[]', 'null', real.slice(0, -4), '{"elements":[' + '['.repeat(200000),
    'The server is currently overloaded. Please try again later.'];
  const odd = texts.map(t => Buffer.from(t)).concat([null, undefined, 'text', real, {}, Buffer.from([0x1f, 0x8b, 9, 9, 9]),
    zlib.gzipSync(body()), body(roads(), SICK), Buffer.alloc(3e6, 32), Buffer.concat([body(), Buffer.alloc(MOST_BYTES, 32)])]);
  for (const answer of odd) {
    const r = rig();
    r.tick([A]);
    r.last().reply(null, answer);
    await rested(r);
    assert.deepStrictEqual([r.fetch.state, r.store.count(), r.fetch.done], ['busy', 0, 0], String(answer).slice(0, 40));
    assert.strictEqual(r.wait([A]), 3);
  }
});

test('a square no server can finish does not keep the others away', async () => {
  const r = rig(), order = [];
  r.tick([A, B, C]);
  for (let i = 0; i < 6; i++) {
    order.push(r.last().key);
    r.last().reply(null, r.last().key === A ? body([], SICK) : body());
    await rested(r);
    r.wait([A, B, C]);
  }
  assert.deepStrictEqual(order, [A, A, B, C, A, A], 'each server once, then the others, then again');
  assert.deepStrictEqual([A, B, C].map(k => r.store.has(k)), [false, true, true]);
  // Once it has come, what was before does not count: it is the first again where it is needed again.
  r.last().reply(null, body());
  await rested(r);
  assert.strictEqual(r.store.clear(), 3);
  r.wait([A, B, C]);
  assert.strictEqual(r.last().key, A);
  // A busy server says nothing about the square: that one stays the first.
  const s = rig();
  s.tick([A, B]);
  for (let i = 0; i < 4; i++) {
    assert.strictEqual(s.last().key, A);
    s.last().reply(failure('HTTP 504'));
    s.wait([A, B]);
  }
});

test('a square that is too large is asked for once', async () => {
  const r = rig();
  r.tick([A, B]);
  r.last().reply(failure('too large'));
  assert.strictEqual(r.wait([A, B]), 3);
  assert.strictEqual(r.last().key, B);
  r.last().reply(null, body());
  await rested(r);
  for (let i = 0; i < 100; i++) r.tick([A, B], 60000);
  assert.deepStrictEqual([r.asked.length, r.fetch.state], [2, 'idle']);
});

test('switched off while the server is thinking, a late answer is dropped', async () => {
  const r = rig();
  r.tick([A]);
  r.allowed = false;
  r.tick([A], 1000);
  assert.deepStrictEqual([r.last().aborted, r.fetch.state, r.fetch.busy], [1, 'idle', null]);
  r.last().reply(null, body());
  r.last().reply(failure('cancelled'));
  await turns(20);
  assert.deepStrictEqual([r.store.count(), r.fetch.state], [0, 'idle']);
  r.allowed = true;
  assert.strictEqual(r.tick([A], 1000), 2);
  assert.strictEqual(r.fetch.state, 'loading');
  // A late word on the first question does not touch the second.
  r.asked[0].reply(null, body());
  r.asked[0].reply(failure('HTTP 504'));
  await turns(20);
  assert.deepStrictEqual([r.fetch.busy, r.fetch.state, r.store.count()], [A, 'loading', 0]);
  r.last().reply(null, body());
  await rested(r);
  assert.strictEqual(r.store.count(), 1);
});

test('switched off or stopped while an answer is read or packed, it stops at once', async () => {
  const step = osm.Answer.prototype.step, long = Buffer.from(written(4000)), late = [];
  try {
    for (let n = 0; n < 14; n++) {
      for (const end of ['off', 'stop']) {
        const r = rig();
        r.tick([A]);
        r.last().reply(null, long);
        await turns(n);
        if (end === 'stop') r.fetch.stop(); else { r.allowed = false; r.tick([A]); }
        assert.strictEqual(r.fetch.busy, null);
        osm.Answer.prototype.step = function () { late.push(n); return step.call(this); };
        await turns(12);
        await new Promise(next => setTimeout(next, 5));
        osm.Answer.prototype.step = step;
        assert.strictEqual(r.store.count(), 0);
      }
    }
  } finally { osm.Answer.prototype.step = step; }
  assert.deepStrictEqual(late, [], 'no more of it is read');
});

test('stopped is stopped', async () => {
  const r = rig();
  r.tick([A]);
  r.fetch.stop();
  r.fetch.stop();
  assert.strictEqual(r.last().aborted, 1);
  r.last().reply(null, body());
  await turns(20);
  for (let i = 0; i < 10; i++) r.tick([A, B], 60000);
  assert.deepStrictEqual([r.asked.length, r.store.count()], [1, 0]);
  const idle = rig();
  idle.fetch.stop();
  assert.strictEqual(idle.tick([A]), 0);
});

test('where the map finds no room nothing is downloaded over and over', async () => {
  // No room for anything: not even asked for.
  const none = rig();
  none.store.most = 0;
  for (let i = 0; i < 20; i++) none.tick([A, B], 60000);
  assert.deepStrictEqual([none.asked.length, none.fetch.state], [0, 'full']);
  none.tick([], 60000);
  assert.strictEqual(none.fetch.state, 'idle');
  // Less room than the square turns out to need: asked for once, and again when it would fit.
  const r = rig(), big = body(Array.from({ length: 6000 }, (x, i) => road(i + 1, 'Road ' + (i * 7919 % 100003).toString(36))));
  r.store.most = 31000;
  r.tick([A]);
  r.last().reply(null, big);
  await rested(r);
  assert.deepStrictEqual([r.fetch.state, r.store.count()], ['full', 0]);
  for (let i = 0; i < 50; i++) r.tick([A], 60000);
  assert.deepStrictEqual([r.asked.length, r.fetch.state], [1, 'full']);
  assert.strictEqual(r.tick([A, B], 60000), 2, 'a square that may be smaller gets its turn');
  assert.strictEqual(r.last().key, B);
  r.last().reply(null, body());
  await rested(r);
  assert.strictEqual(r.store.has(B), true);
  r.store.most = 1e6;
  assert.strictEqual(r.tick([A], 60000), 3);
  r.last().reply(null, big);
  await rested(r);
  assert.deepStrictEqual([r.store.has(A), r.fetch.state], [true, 'idle']);
});

test('a disk that takes nothing is not tried again soon', async () => {
  for (const write of [() => 'writing failed (EIO)', () => { throw new Error('x'); }]) {
    const r = rig();
    r.store.write = write;
    r.tick([A]);
    r.last().reply(null, body());
    await rested(r);
    assert.strictEqual(r.fetch.state, 'full');
    assert.strictEqual(r.wait([A]), 600);
  }
});

test('a clock that is put right does not stop the map', () => {
  const r = rig();
  r.tick([A]);
  r.last().reply(failure('HTTP 504'));
  assert.strictEqual(r.tick([A], -400 * DAY), 2, 'back by a year: asked at once');
  r.last().reply(failure('HTTP 504'));
  assert.strictEqual(r.tick([A], 1000), 2);
  assert.strictEqual(r.tick([A], 9 * HOUR), 3, 'and ahead');
});

test('a get that answers at once', async () => {
  const r = rig({ answer: one => one.reply(failure('bad address')) });
  r.tick([A]);
  assert.deepStrictEqual([r.fetch.busy, r.fetch.handle, r.fetch.state], [null, null, 'busy']);
  r.answer = one => one.reply(null, body());
  assert.strictEqual(r.wait([A]), 3);
  await rested(r);
  assert.strictEqual(r.store.count(), 1);
});

test('a large answer is read in short steps, with the pictures in between', async () => {
  const text = written(9000), r = rig(), step = osm.Answer.prototype.step;
  let seen = 0, longest = 0, read = 0, before = -1;
  osm.Answer.prototype.step = function () {
    const from = this.at, done = step.call(this);
    if (!done) longest = Math.max(longest, this.at - from);
    assert.ok(seen > before, 'a picture between two steps');
    before = seen;
    read++;
    return done;
  };
  try {
    r.tick([A]);
    r.last().reply(null, Buffer.from(text));
    const picture = () => { seen++; if (r.fetch.busy) setImmediate(picture); };
    setImmediate(picture);
    await rested(r);
  } finally { osm.Answer.prototype.step = step; }
  assert.strictEqual(r.store.load(A).ways.length, 9000);
  assert.ok(r.store.size() < JSON.stringify(osm.slim(JSON.parse(text), A, 1)).length / 2, 'and saved packed');
  assert.ok(text.length > 1e6 && read >= Math.floor(text.length / 66000), read + ' steps for ' + text.length);
  assert.ok(longest < 70000, longest + ' bytes in one step');
});

// ---- saved squares after a start ----
const T1 = '2001-09-08T06:00:00Z', T2 = '2001-09-10T06:00:00Z', T3 = '2001-09-12T06:00:00Z';
const later = r => rig({ disk: r.disk, now: r.now + 2 * DAY });       // the app's next start, two days on
const full = (list, base) => Buffer.from(JSON.stringify({ version: 0.6, osm3s: { timestamp_osm_base: base }, elements: list }));
const news = (total, list, base) => full([{ type: 'count', id: 0, tags: { nodes: '0', ways: String(total), relations: '0', total: String(total) } }].concat(list || []), base);
// One with these squares saved, as an earlier drive left it.
async function drove(keys, base) {
  const r = rig();
  for (const k of keys) { r.wait([k]); r.last().reply(null, full(roads(), base === undefined ? T1 : base)); await rested(r); }
  assert.strictEqual(r.store.count(), keys.length);
  return r;
}
const nameOf = (r, key, id) => r.store.load(key).ways.filter(w => w.id === id).map(w => w.name)[0];

test('after a start the saved squares are there at once, and each is asked about once: only for what is new', async () => {
  const r = later(await drove([A, C])), wanted = [A, C];
  assert.deepStrictEqual([r.store.has(A), r.store.load(A).ways.length], [true, 3]);
  for (let s = 0; s < SETTLE_MS / 1000; s++) assert.strictEqual(r.tick(wanted, s ? 1000 : 0), 0, 'the start is left alone');
  r.tick(wanted, 1000);
  await until(() => r.asked.length === 1);
  assert.deepStrictEqual([r.last().key, r.last().since, r.last().q], [A, '2001-09-08T05:00:00Z', osm.newsQuery(A, T1)], 'from an hour earlier on');
  assert.strictEqual(r.fetch.state, 'idle', 'nobody has to wait for it');
  // One is as it was: its file is not written again.
  let written = 0;
  const write = r.disk.writeFileSync;
  r.disk.writeFileSync = (f, d) => { written++; write(f, d); };
  r.last().reply(null, news(3, [], T2));
  await rested(r);
  assert.deepStrictEqual([r.fetch.checked, r.fetch.renewed, written, r.fresh], [1, 0, 0, []]);
  // The other has a road with another name, and one more.
  r.tick(wanted, PAUSE_MS);
  await until(() => r.asked.length === 2);
  assert.strictEqual(r.last().key, C);
  r.last().reply(null, news(4, [road(2, 'New Road'), road(9, 'Ninth Road')], T2));
  await rested(r);
  assert.deepStrictEqual([r.fetch.checked, r.fetch.renewed, written, r.fresh], [1, 1, 1, [C]]);
  assert.deepStrictEqual([nameOf(r, C, 1), nameOf(r, C, 2), nameOf(r, C, 3), nameOf(r, C, 9)], ['Road 0', 'New Road', 'Road 2', 'Ninth Road']);
  for (let i = 0; i < 100; i++) r.tick(wanted, 60000);
  await turns(20);
  assert.strictEqual(r.asked.length, 2, 'once in a start');
  // Another start on the same day asks nothing. Two days on it asks from the new time on, and from the old one for what was the same.
  const s = rig({ disk: r.disk, now: r.now + HOUR });
  for (let i = 0; i < 200; i++) s.tick(wanted, 1000);
  await turns(20);
  assert.strictEqual(s.asked.length, 0);
  const t = later(s);
  t.tick(wanted);
  t.tick(wanted, SETTLE_MS);
  await until(() => t.asked.length === 1);
  assert.strictEqual(t.last().since, '2001-09-08T05:00:00Z');
  t.last().reply(null, news(3, [], T3));
  await rested(t);
  t.tick(wanted, PAUSE_MS);
  await until(() => t.asked.length === 2);
  assert.deepStrictEqual([t.last().key, t.last().since], [C, '2001-09-10T05:00:00Z']);
});

test('changes that this app does not show leave the map alone, but are not asked for again', async () => {
  const r = later(await drove([A]));
  r.tick([A]);
  r.tick([A], SETTLE_MS);
  await until(() => r.asked.length === 1);
  r.last().reply(null, news(3, [road(1, 'Road 0')], T2));
  await rested(r);
  assert.deepStrictEqual([r.fetch.checked, r.fetch.renewed, r.fresh], [1, 0, []]);
  await new Promise((done) => { r.store.read(A, (tile) => { assert.deepStrictEqual([tile.base, tile.count], [T2, 3]); done(); }); });
  assert.strictEqual(r.store.load(A).ways.length, 3);
});

test('where a road is gone the whole square is asked for; so is one that does not say how old it is', async () => {
  const r = later(await drove([A]));
  r.tick([A]);
  r.tick([A], SETTLE_MS);
  await until(() => r.asked.length === 1);
  r.last().reply(null, news(2, [road(2, 'New Road')], T2));
  await until(() => !r.fetch.busy);
  assert.deepStrictEqual([r.store.load(A).ways.length, r.fresh], [3, []], 'nothing is touched until it is known');
  r.tick([A], PAUSE_MS);
  await until(() => r.asked.length === 2);
  assert.strictEqual(r.last().q, osm.query(A));
  r.last().reply(null, full([road(2, 'New Road'), road(3, 'Road 2')], T2));
  await rested(r);
  assert.deepStrictEqual([r.store.load(A).ways.map(w => w.name), r.fresh], [['New Road', 'Road 2'], [A]]);
  const s = later(await drove([A], ''));
  s.tick([A]);
  s.tick([A], SETTLE_MS);
  await until(() => s.asked.length === 1);
  assert.strictEqual(s.last().q, osm.query(A));
  s.last().reply(null, full(roads(4), T2));
  await rested(s);
  assert.strictEqual(s.store.load(A).ways.length, 4);
});

test('a server that fails, knows less or talks nonsense takes nothing away from a saved square', async () => {
  const bad = [[failure('HTTP 504', { status: 504 })], [failure('no connection', { unreached: true })], [failure('too large')], [null, Buffer.from('<html>busy</html>')], [null, null],
    [null, news(3, [], T1.replace('08T', '07T'))], [null, full([], T2)], [null, news('x', [], T2)], [null, news(3, [], '')], [null, news(3, [road(1, 'X')], 'yesterday')]];
  for (const b of bad) {
    const r = later(await drove([A])), before = JSON.stringify(r.store.load(A));
    r.tick([A]);
    r.tick([A], SETTLE_MS);
    await until(() => r.asked.length === 1);
    r.last().reply(b[0], b[1]);
    await rested(r);
    assert.deepStrictEqual([r.fetch.state, r.fetch.row, r.fresh, r.fetch.checked + r.fetch.renewed, JSON.stringify(r.store.load(A)) === before], ['idle', 0, [], 0, true], String(b[0] || b[1]).slice(0, 80));
    assert.strictEqual(r.fetch.host, 1, 'the other server is next');
  }
  // It tries a few times, longer and longer apart, and then lets it be until the next start.
  const r = later(await drove([A])), at = [];
  r.tick([A]);
  for (let i = 0, n = 0; i < 2000; i++) {
    r.tick([A], 1000);
    if (r.fetch.busy) await until(() => r.asked.length > n);
    if (r.asked.length > n) { n = r.asked.length; at.push(i + 1); r.last().reply(failure('HTTP 504', { status: 504 })); }
  }
  assert.strictEqual(at.length, TRIES);
  assert.deepStrictEqual(at.map((s, i) => (i ? s - at[i - 1] : s)), at.map((s, i) => (i ? i * CALM_MS : SETTLE_MS) / 1000));
  assert.ok(TRIES > 3 && TRIES < 10);
  // Also an older whole square is no reason to give up the newer one.
  const s = later(await drove([A], T2));
  s.fetch.whole[A] = true;
  s.tick([A]);
  s.tick([A], SETTLE_MS);
  await until(() => s.asked.length === 1);
  s.last().reply(null, full(roads(1), T1));
  await rested(s);
  assert.deepStrictEqual([s.store.load(A).ways.length, s.fresh], [3, []]);
});

test('a square that is missing never waits for news about another', async () => {
  const r = later(await drove([A]));
  r.tick([A, B]);
  assert.strictEqual(r.last().q, osm.query(B), 'the missing one first');
  r.last().reply(null, full(roads(), T2));
  await rested(r);
  r.tick([A, B], SETTLE_MS);
  await until(() => r.asked.length === 2);
  const about = r.last();
  assert.deepStrictEqual([about.key, !!about.since], [A, true]);
  r.tick([A, B, C], 1000);                       // the car drives on
  assert.deepStrictEqual([about.aborted, r.fetch.busy], [1, null]);
  assert.ok(r.wait([A, B, C]) <= 2);
  assert.strictEqual(r.last().q, osm.query(C));
  about.reply(null, news(3, [road(1, 'Too late')], T2));
  r.last().reply(null, full(roads(), T2));
  await rested(r);
  assert.strictEqual(nameOf(r, A, 1), 'Road 0');
  // The one that was broken off is asked about after all.
  for (let i = 0; i < 40 && r.asked.length < 4; i++) { r.tick([A, B, C], 1000); await turns(3); }
  assert.deepStrictEqual([r.last().key, !!r.last().since], [A, true]);
});

test('a square that can never be had does not keep the news about the others away', async () => {
  const r = later(await drove([A]));
  r.tick([B, A]);
  r.last().reply(failure('too large'));
  r.tick([B, A], SETTLE_MS);
  await until(() => r.asked.length === 2);
  assert.deepStrictEqual([r.last().key, !!r.last().since], [A, true]);
  r.tick([B, A], 1000);
  r.last().reply(null, news(3, [], T2));
  await rested(r);
  assert.strictEqual(r.fetch.checked, 1);
});

test('switched off, without internet or with a broken file: no news, and no harm', async () => {
  const off = later(await drove([A]));
  off.allowed = false;
  for (let i = 0; i < 100; i++) off.tick([A], 1000);
  await turns(10);
  assert.strictEqual(off.asked.length, 0);
  const alone = later(await drove([A]));
  alone.lease = null;
  for (let i = 0; i < 100; i++) alone.tick([A], 1000);
  assert.deepStrictEqual([alone.asked.length, alone.fetch.state, alone.store.load(A).ways.length], [0, 'idle', 3]);
  alone.lease = LEASE;
  alone.tick([A], 5000);
  await until(() => alone.asked.length === 1);
  // The clock put back by years meanwhile: it cannot be told how old the square is, so it is asked about.
  const back = rig({ disk: (await drove([A])).disk, now: NOW - 400 * DAY });
  back.tick([A]);
  back.tick([A], SETTLE_MS);
  await until(() => back.asked.length === 1);
  const r = later(await drove([A]));
  r.disk.files.forEach((d, f) => r.disk.files.set(f, Buffer.from('broken')));
  r.tick([A]);
  r.tick([A], SETTLE_MS);
  await until(() => !r.store.has(A));
  assert.ok(r.wait([A]) <= 2);
  assert.strictEqual(r.last().q, osm.query(A), 'it is fetched again');
  // An answer that never ends is given up, and the square stays.
  const s = later(await drove([A]));
  s.tick([A]);
  s.tick([A], SETTLE_MS);
  await until(() => s.asked.length === 1);
  s.tick([A], SLOW_MS + 1);
  assert.deepStrictEqual([s.last().aborted, s.fetch.busy, s.fetch.state, s.store.has(A)], [1, null, 'idle', true]);
  assert.ok(SAME_MS < DAY && SAME_MS > 12 * HOUR);
});
