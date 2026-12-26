'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { URL } = require('url');
const { folder } = require('./temp.cjs');
const { Store, cleanCode, secretOf, newCode } = require('../apps/ghost_race/store');
const { Online, RELAY, REPO, HOSTS } = require('../apps/ghost_race/online');
const { Cars } = require('../apps/ghost_race/cars');
const RUN = { result: { sixty: 4, eighth: 8, quarter: 12, roll: null }, trace: [[0, 0], [100, 5]], reaction: null, early: false };
const board = (n) => { const l = { id: 'a'.repeat(32), driver: 'b'.repeat(16), name: 'Ann', model: 'M3', s: n || 12, slope: null }, k = { sixty: [], eighth: [], quarter: [l], roll: [] }; return { v: 1, stock: k, tuned: { sixty: [], eighth: [], quarter: [], roll: [] } }; };
function make(answer, more) {
  const asked = [], dir = folder('online');
  const o = new Online(Object.assign({ dataDir: dir, version: '0.1.0', readLease: () => ({ dns: ['1.1.1.1'] }), now: () => make.now,
    get: (url, opts, cb) => { asked.push({ url, opts }); setImmediate(() => { const r = answer(url, opts); if (r.status && r.status > 201) cb(Object.assign(new Error('HTTP ' + r.status), { status: r.status, body: r.body || '' })); else if (r.err) cb(new Error(r.err)); else cb(null, Buffer.from(typeof r === 'string' ? r : r.text), { headers: r.headers || {} }); }); } }, more));
  return { o, asked, dir };
}
make.now = 1e12;
const p = fn => new Promise(done => fn(done));

test('a driver: a code made once, kept, and good for coming back', () => {
  const dir = folder('store'), s = new Store(dir), code = s.data.code;
  assert.equal(cleanCode(code), code); assert.match(s.secret, /^[0-9a-f]{64}$/); assert.match(s.codeShown, /^(\w{4} ){3}\w{4}$/);
  s.data.name = 'Ann'; s.save();
  const again = new Store(dir); assert.equal(again.data.code, code); assert.equal(again.data.name, 'Ann'); assert.equal(again.secret, s.secret);
  const other = new Store(folder('store2')); assert.notEqual(other.data.code, code);
  assert.equal(other.useCode(' ' + s.codeShown.toLowerCase() + ' '), ''); assert.equal(other.secret, s.secret); assert.equal(other.data.name, null);
  assert.notEqual(other.useCode('ABC'), ''); assert.notEqual(other.useCode('0000 0000 0000 0000'), ''); assert.equal(other.secret, s.secret);
  assert.equal(new Set(Array.from({ length: 200 }, () => newCode())).size, 200); assert.notEqual(secretOf('A'), secretOf('B'));
});
test('runs: the newest first, the best kept, a broken file put aside', () => {
  const dir = folder('store'), s = new Store(dir), best = s.addRun(Object.assign({}, RUN, { result: { sixty: 3, eighth: 7, quarter: 11, roll: null } }));
  for (let i = 0; i < 40; i++) s.addRun(RUN);
  const t = new Store(dir); assert.ok(t.data.runs.length <= 31); assert.ok(t.run(best.id)); assert.equal(t.data.best.quarter.id, best.id); assert.equal(t.data.best.roll, undefined);
  t.removeRun(best.id); assert.equal(t.data.best.quarter.s, 12);
  fs.writeFileSync(path.join(dir, 'ghost_race.json'), '{"v":1,'); const b = new Store(dir); assert.equal(b.data.runs.length, 0); assert.ok(fs.existsSync(path.join(dir, 'ghost_race.json.broken')));
  fs.writeFileSync(path.join(dir, 'ghost_race.json'), JSON.stringify({ v: 1, code: 5, runs: 'x', filter: [], show: { stock: false } })); const c = new Store(dir); assert.deepEqual(c.data.runs, []); assert.deepEqual(c.data.show, { stock: false, drivers: true, own: true }); assert.ok(cleanCode(c.data.code));
});
test('a full disk is told, and ends nothing', () => {
  const s = new Store(folder('store'), { fs: Object.assign({}, fs, { writeFileSync() { throw Object.assign(new Error('/secret/path'), { errno: -122 }); } }) });
  assert.match(s.problem, /no room/); assert.equal(s.addRun(RUN).result.quarter, 12);
});
test('a name: given, taken, refused, offline', async () => {
  const say = { Good: { text: '{"ok":true,"name":"Good"}' }, Taken: { status: 409, body: '{"error":"name_taken"}' }, 'x!': { status: 422, body: '{"error":"refused","field":"name"}' }, Down: { err: 'connection failed' } };
  const { o, asked } = make((url, opts) => say[opts.json.name]), ask = n => p(d => o.takeName('s'.repeat(64), n, d));
  assert.deepEqual(await ask('Good'), { ok: true, name: 'Good' });
  const t = await ask('Taken'); assert.equal(t.ok, false); assert.match(t.why, /taken/); assert.equal(t.again, false);
  assert.match((await ask('x!')).why, /2 to 20/); assert.equal((await ask('Down')).again, true);
  assert.equal(asked[0].url, RELAY + '/v1/names'); assert.ok(asked.every(a => HOSTS.indexOf(new URL(a.url).hostname) >= 0));
  const off = make(() => '', { readLease: () => null }); const r = await p(d => off.o.takeName('s', 'Ann', d)); assert.equal(r.offline, true); assert.equal(off.asked.length, 0);
});
test('a run goes out with what the relay takes and nothing else', async () => {
  const { readRun } = require('../apps/ghost_race/rules'), dir = folder('s'), s = new Store(dir), cars = new Cars(JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'apps', 'ghost_race', 'stock.wad'))).toString('utf8')));
  s.data.car = { model: 'M340i xDrive', class: 'stock' };
  const run = s.addRun({ result: RUN.result, trace: cars.trace(900), reaction: 0.4, early: false }, { rival: 'somebody' });
  const { o, asked } = make(() => '{"ok":true,"entry":7,"result":{}}'), r = await p(d => o.postRun(s.secret, run, '0.1.0', d));
  assert.equal(r.entry, 7); assert.ok(readRun(JSON.parse(JSON.stringify(asked[0].opts.json))).result.quarter > 0);
  const no = make(() => ({ status: 422, body: '{"error":"refused","field":"car.model"}' })); assert.match((await p(d => no.o.postRun(s.secret, run, '0.1.0', d))).why, /model/);
});
test('the leaderboard: saved, asked for once at a time, a bad one refused', async () => {
  let give = JSON.stringify(board()); const { o, asked, dir } = make(() => give);
  const all = await Promise.all([p(d => o.refresh(d)), p(d => o.refresh(d))]); assert.ok(all.every(r => r.ok)); assert.equal(asked.length, 1);
  await p(d => o.refresh(d)); assert.equal(asked.length, 1); make.now += 3 * 60000; give = '{"v":1}'; const bad = await p(d => o.refresh(d)); assert.equal(bad.ok, false); assert.equal(o.board.stock.quarter[0].name, 'Ann');
  assert.equal(new Online({ dataDir: dir, readLease: () => null }).board.stock.quarter[0].s, 12);
});
test('a run of the leaderboard, checked before it is raced', async () => {
  const good = JSON.stringify({ trace: Array.from({ length: 20 }, (_, i) => [i * 100, i * 5]) }), { o, asked } = make(url => (/aaaa/.test(url) ? good : '{"trace":[[0,0],[0,9]]}'));
  assert.equal((await p(d => o.trace('a'.repeat(32), d))).trace.length, 20); await p(d => o.trace('a'.repeat(32), d)); assert.equal(asked.length, 1); assert.equal(asked[0].url, REPO + '/runs/' + 'a'.repeat(32) + '.json');
  assert.equal((await p(d => o.trace('b'.repeat(32), d))).ok, false); assert.equal((await p(d => o.trace('../x', d))).ok, false);
});
test('stock cars: a newer list is taken once a week and only when it is whole', async () => {
  const text = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'apps', 'ghost_race', 'stock.wad'))).toString('utf8'), check = d => new Cars(d), { o, asked, dir } = make((url, opts) => (opts.headers['If-None-Match'] ? { status: 304 } : { text, headers: { etag: '"abc"' } }));
  const got = await p(d => o.stock(check, d)); assert.ok(got.cars.length > 7500); o.stockAsked = false; o.stock(check, () => assert.fail()); assert.equal(asked.length, 1);
  assert.ok(Online.stockHere([dir], check)); make.now += 8 * 86400000; o.stock(check, () => assert.fail()); assert.equal(asked[1].opts.headers['If-None-Match'], '"abc"'); await new Promise(d => setTimeout(d, 20)); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'stock.about.json'), 'utf8')).at, make.now);
  fs.writeFileSync(path.join(dir, 'stock.json.gz'), zlib.gzipSync('{"v":1}')); assert.equal(Online.stockHere([dir], check), null);
});
test('a new list of cars waits until the race is over', async () => {
  const body = fs.readFileSync(path.join(__dirname, '..', 'apps', 'ghost_race', 'stock.wad'));
  let racing = true, came = 0;
  const o = new Online({ dataDir: folder(), readLease: () => ({ dns: [] }), racing: () => racing, get: (url, opts, cb) => setImmediate(() => cb(null, zlib.gunzipSync(body), { headers: {} })) });
  o.stock(d => new Cars(d), () => { came++; });
  await new Promise(d => setTimeout(d, 300)); assert.equal(came, 0);
  racing = false; await new Promise(d => setTimeout(d, 1500)); assert.equal(came, 1);
});
