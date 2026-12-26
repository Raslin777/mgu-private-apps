'use strict';
// The name comes back after a reinstall: the head unit's serial number, asked over the kit's own read-only link. The
// number itself must never get out. (What the relay makes of it: relay.test.cjs.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { fakeCar } = require('./fake-car.cjs');
const { headUnitNumber, serialIn, scrambled } = require('../apps/ghost_race/unit');
const kit = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime', 'readonly-diag.js'), skip = !fs.existsSync(kit) && 'the app kit is not here';
const text = s => Array.from(Buffer.from(s)), answer = s => [0x62, 0xF1, 0x8C].concat(text(s));
const SERIAL = '4711008152', soon = ms => new Promise(done => setTimeout(done, ms || 20));

test('a serial number counts, a filler does not', () => {
  assert.deepStrictEqual(serialIn(answer(SERIAL)), text(SERIAL));
  assert.deepStrictEqual(serialIn([0x62, 0xF1, 0x8C, 0, 0, 0x12, 0x34, 0x56, 0xFF, 0x20]), [0x12, 0x34, 0x56]);
  [null, undefined, [], [0x7F, 0x22, 0x31], [0x62, 0xF1, 0x90].concat(text(SERIAL)), answer(''), answer('0000000000'), answer('          '), answer('1111111112'), answer('0123456789'), answer('1234567890'),
    [0x62, 0xF1, 0x8C, 0xFF, 0xFF, 0xFF, 0xFF], [0x62, 0xF1, 0x8C, 0, 0, 0, 0]].forEach(b => assert.strictEqual(serialIn(b), null, JSON.stringify(b)));
  assert.match(scrambled(text(SERIAL)), /^[0-9a-f]{64}$/); assert.notStrictEqual(scrambled(text(SERIAL)), scrambled(text('4711008153')));
});

// The head unit's side of the kit's link. say(request) gives the answer's bytes, or null for silence.
function bus(say) {
  const asked = []; let hear = null;
  return { asked, proxy: async () => ({}), on: async (p, name, f) => { hear = f; }, onAvailable: async (p, f) => { f(true); },
    call: async (p, name, a) => { asked.push([a.targetAddress, a.serviceID].concat(Array.from(a.udsData))); const b = say(a); if (b) setImmediate(() => hear({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, a.targetAddress, 0, 0].concat(b)) })); return 'NO_ERROR'; } };
}
const link = (b, lines) => { const { ReadOnlyDiag } = require(kit); return headUnitNumber(quiet => new ReadOnlyDiag(b, quiet), { info: s => lines.push(s) }); };

test('one question to the head unit, nothing of the answer in the log', { skip }, async () => {
  const b = bus(() => answer(SERIAL)), lines = [], ask = link(b, lines), n = await ask();
  assert.strictEqual(n, scrambled(text(SERIAL))); assert.strictEqual(await ask(), n);
  assert.deepStrictEqual(b.asked, [[0x63, 0x22, 0xF1, 0x8C], [0x63, 0x22, 0xF1, 0x8C]]);
  assert.ok(!lines.join().includes(SERIAL) && !lines.join().includes(n), lines.join());
});
test('a refusal, silence and a head unit without the link: no number, and nothing breaks', { skip }, async () => {
  const lines = [];
  assert.strictEqual(await link(bus(() => [0x7F, 0x22, 0x31]), lines)(), ''); assert.match(lines.pop(), /refused, 31/);
  assert.strictEqual(await link({ proxy: () => Promise.reject(new Error('no such interface')) }, lines)(), ''); assert.match(lines.pop(), /no link/);
  assert.strictEqual(await link(bus(() => null), lines)(), ''); assert.match(lines.pop(), /no answer/);
});

const take = (w, name) => new Promise(done => w.takeName(name, done));
test('without a serial number everything works as before, and it stops asking', async () => {
  let tries = 0; const sent = [];
  const c = fakeCar({ unit: async () => { tries++; return ''; }, get: (url, o, cb) => { if (o.json) sent.push(url); setImmediate(() => cb(null, Buffer.from(JSON.stringify({ ok: true, name: o.json ? o.json.name || null : null })), { headers: {} })); } });
  assert.ok((await take(c.world, 'Ann')).ok); for (let i = 0; i < 6; i++) { c.run(70000); await soon(5); }
  assert.strictEqual(tries, 3); assert.strictEqual(sent.length, 1, sent.join()); assert.strictEqual(c.world.store.data.linked, false); assert.strictEqual(c.world.store.data.name, 'Ann');
});
test('no internet on the first start: asked again later; before the notice is accepted nothing is asked', async () => {
  let up = false, tries = 0; const unit = async () => { tries++; return 'a'.repeat(64); };
  const get = (url, o, cb) => setImmediate(() => (!up ? cb(new Error('connection failed')) : cb(null, Buffer.from('{"ok":true,"name":"Ann","linked":true}'), { headers: {} })));
  const c = fakeCar({ get, unit, safe: false }); c.run(1000); await soon(); assert.strictEqual(tries, 0);
  c.world.store.data.safe = true; c.run(100); await soon(); assert.strictEqual(tries, 1); assert.strictEqual(c.world.store.data.name, null);
  up = true; c.run(30000); await soon(); assert.strictEqual(c.world.store.data.name, null); c.run(40000); await soon(); assert.strictEqual(c.world.store.data.name, 'Ann'); assert.strictEqual(tries, 1);
});
