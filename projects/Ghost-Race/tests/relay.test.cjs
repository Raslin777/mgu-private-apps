'use strict';
// What the app sends is what the relay takes, and both work out the same times. The relay's own code is beside this folder.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { fakeCar } = require('./fake-car.cjs');
const { scrambled } = require('../apps/ghost_race/unit');
const file = path.join(__dirname, '..', '..', 'relay', 'src', 'run.js'), skip = !fs.existsSync(file) && 'the relay is not beside the app';
const rounded = r => { const o = {}; ['sixty', 'eighth', 'quarter', 'roll'].forEach((k) => { o[k] = r[k] === null || r[k] === undefined ? null : +Number(r[k]).toFixed(2); }); return o; };

test('the relay takes a run as the app sends it, a standing and a rolling one', { skip }, async () => {
  const relay = await import(pathToFileURL(file).href), sent = [];
  const c = fakeCar({ get: (url, o, cb) => { if (/runs$|names$/.test(url)) sent.push(JSON.parse(JSON.stringify(o.json))); setImmediate(() => cb(null, Buffer.from('{"entry":1,"result":{}}'), { headers: {} })); } }), w = c.world;
  w.store.set('name', 'Ann'); w.store.set('car', { model: 'BMW M340i', class: 'tuned' });
  const go = c.launch(1);
  c.run(1500, () => 0); c.run(16000, s => (s < 14 ? go(s) : 0));
  w.again(); w.setCourse('roll'); c.run(2500, () => 80); c.run(12000, s => Math.min(230, 80 + s * 15)); c.run(3000, () => 90);
  const runs = w.store.data.runs.slice(); assert.strictEqual(runs.length, 2, 'two runs kept');
  for (const run of runs) {
    assert.strictEqual(w.whyNot(run), ''); w.post(run); await new Promise(done => setTimeout(done, 20));
    const took = relay.readRun(sent[sent.length - 1]);
    assert.strictEqual(took.car.model, 'BMW M340i'); assert.strictEqual(took.car.class, 'tuned');
    const mine = rounded(run.result), theirs = rounded(relay.results(took.trace));
    Object.keys(mine).forEach(k => assert.ok(mine[k] === theirs[k] || Math.abs(mine[k] - theirs[k]) <= 0.02, k + ': the app says ' + mine[k] + ', the relay ' + theirs[k]));
  }
  assert.ok(runs.some(r => r.result.quarter) && runs.some(r => r.result.roll), JSON.stringify(runs.map(r => r.result)));
  w.takeName('Ann B', () => {}); await new Promise(done => setTimeout(done, 20));
  assert.doesNotThrow(() => relay.readName(sent[sent.length - 1])); assert.strictEqual(sent[sent.length - 1].name, 'Ann B');
});

// The relay as it is written, on a small table of its own instead of Cloudflare's database.
const relayFile = path.join(path.dirname(file), 'index.js'), SERIAL = '4711008152', text = s => Array.from(Buffer.from(s)), soon = ms => new Promise(done => setTimeout(done, ms || 20));
const NODE = Number(process.versions.node.split('.')[0]), noRelay = (!fs.existsSync(relayFile) || NODE < 22) && 'needs the relay beside the app and a newer Node';
async function relay() {
  const { DatabaseSync } = require('node:sqlite'), worker = (await import(pathToFileURL(relayFile).href)).default;
  const db = new DatabaseSync(':memory:'), all = [], free = { limit: async () => ({ success: true }) };
  db.exec(fs.readFileSync(path.join(path.dirname(relayFile), 'names.sql'), 'utf8'));
  const env = { GITHUB_TOKEN: 'x', RACE_REPO: 'a/b', PAUSED: '', LIMIT_SENDER: free, LIMIT_ALL: free,
    DB: { prepare: sql => ({ bind: (...a) => ({ async run() { db.prepare(sql).run(...a); }, async first() { return db.prepare(sql).get(...a) || null; } }) }) } };
  const get = (url, o, cb) => {
    if (!o.json) { setImmediate(() => cb(Object.assign(new Error('HTTP 404'), { status: 404, body: '' }))); return; }
    const body = JSON.stringify(o.json); all.push([new URL(url).pathname, body]);
    worker.fetch(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body }), env).then(async (r) => { const t = await r.text(); if (r.ok) cb(null, Buffer.from(t), { headers: {} }); else cb(Object.assign(new Error('HTTP ' + r.status), { status: r.status, body: t })); });
  };
  return { get, all };
}
const take = (w, name) => new Promise(done => w.takeName(name, done));

test('the app removed and installed again: the name is back before the driver types one', { skip: noRelay }, async () => {
  const net = await relay(), unit = async () => scrambled(text(SERIAL));
  const a = fakeCar({ get: net.get, unit }); a.run(100); await soon();
  assert.strictEqual(a.world.store.data.linked, false); assert.ok((await take(a.world, 'Ann')).ok);
  a.run(100); await soon(); assert.strictEqual(a.world.store.data.linked, true);
  const asked = net.all.length; a.run(200000); await soon(); assert.strictEqual(net.all.length, asked, 'once linked it is not asked again');
  // a new folder: everything the app kept is gone
  const b = fakeCar({ get: net.get, unit }), was = b.world.store.secret; assert.notStrictEqual(was, a.world.store.secret);
  b.run(100); await soon();
  assert.strictEqual(b.world.store.data.name, 'Ann'); assert.strictEqual(b.world.store.data.linked, true); assert.match(b.world.note.text, /Welcome back, Ann/);
  assert.ok((await take(b.world, 'Ann')).ok); assert.ok((await take(b.world, 'Ann 2')).ok);
  // another car wants the name
  const o = fakeCar({ get: net.get, unit: async () => scrambled(text('9998887776')) }); assert.match((await take(o.world, 'Ann')).why, /taken/);
  assert.ok(!JSON.stringify(net.all).includes(SERIAL)); assert.ok(!fs.readFileSync(path.join(b.dataDir, 'ghost_race.json'), 'utf8').includes(scrambled(text(SERIAL))));
});
test('a driver who types at once after a reinstall is still the same driver', { skip: noRelay }, async () => {
  const net = await relay(), unit = () => soon(60).then(() => scrambled(text(SERIAL)));
  const a = fakeCar({ get: net.get, unit }); assert.ok((await take(a.world, 'Ann')).ok); a.run(100); await soon(120);
  const b = fakeCar({ get: net.get, unit }); assert.ok((await take(b.world, 'ANN')).ok, 'the old name can be typed again'); assert.strictEqual(b.world.store.data.name, 'ANN');
});
test('the code gives the name back on another head unit, and that one remembers it', { skip: noRelay }, async () => {
  const net = await relay(), a = fakeCar({ get: net.get, unit: async () => scrambled(text(SERIAL)) }); await take(a.world, 'Ann');
  const unit = async () => scrambled(text('9998887776')), b = fakeCar({ get: net.get, unit }); b.run(100); await soon(); assert.strictEqual(b.world.store.data.name, null);
  const said = await new Promise((done) => { assert.strictEqual(b.world.useCode(a.world.store.codeShown, done), ''); });
  assert.strictEqual(said.name, 'Ann'); assert.strictEqual(b.world.store.data.linked, true);
  const d = fakeCar({ get: net.get, unit }); d.run(100); await soon(); assert.strictEqual(d.world.store.data.name, 'Ann');
  assert.notStrictEqual(b.world.useCode('nonsense', () => assert.fail()), '');
});
