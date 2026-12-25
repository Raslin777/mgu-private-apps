'use strict';
// The places the driver went to last.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const util = require('util');
const geo = require('../apps/live_gps/geo');
const { Places, MOST } = require('../apps/live_gps/places');

const HOME = [20.02, 50.02];            // an invented town
const beside = (north, east) => geo.moved(HOME, [east || 0, north], 1);
const shop = (i, more) => Object.assign({ name: 'Shop ' + i, address: i + ' North Road', place: beside(i * 1000) },
  more);
const dirs = [];
const folder = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'live-gps-places-')); dirs.push(d); return d; };
process.on('exit', () => dirs.forEach((d) => {
  fs.readdirSync(d).forEach(f => fs.unlinkSync(path.join(d, f)));
  fs.rmdirSync(d);
}));
const file = () => path.join(folder(), 'places.json');
const names = p => p.list().map(e => e.name);

test('the newest first, eight at most, and all there after the next start', () => {
  const f = file(), p = new Places(f);
  assert.deepStrictEqual(p.list(), []);
  for (let i = 1; i <= 11; i++) assert.strictEqual(p.add(shop(i)), true);
  assert.strictEqual(MOST, 8);
  assert.deepStrictEqual(names(p), [11, 10, 9, 8, 7, 6, 5, 4].map(i => 'Shop ' + i));
  assert.deepStrictEqual(new Places(f).list(), p.list());
  assert.deepStrictEqual(Object.keys(p.list()[0]).sort(), ['address', 'name', 'place']);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), ['places.json']);
});

test('a place chosen again moves to the front, known by where it is or by name and address', () => {
  const p = new Places(file());
  [1, 2, 3].forEach(i => p.add(shop(i)));
  p.add({ name: 'The old shop', address: '', place: beside(1025) });
  assert.deepStrictEqual(names(p), ['The old shop', 'Shop 3', 'Shop 2'], '25 m beside it is the same place');
  p.add({ name: 'shop 2', address: '2 NORTH road', place: beside(9000) });
  assert.deepStrictEqual(names(p), ['shop 2', 'The old shop', 'Shop 3'], 'the same name and address');
  p.add({ name: 'Shop 3b', address: '3 North Road', place: beside(3040) });
  assert.strictEqual(p.list().length, 4, '40 m apart with another name is another place');
  p.add(p.list()[3]);
  assert.strictEqual(p.list().length, 4);
  assert.strictEqual(names(p)[0], 'Shop 3');
});

test('two places of one name stay two, with an address or without', () => {
  const p = new Places(file());
  p.add({ name: 'Library', address: '', place: beside(0) });
  p.add({ name: 'Library', address: '', place: beside(5000) });
  assert.strictEqual(p.list().length, 2);
  p.add({ name: 'Bakery', address: '1 North Road', place: beside(10000) });
  p.add({ name: 'Bakery', address: '9 South Road', place: beside(15000) });
  assert.strictEqual(p.list().length, 4, 'two branches of one shop');
  assert.strictEqual(p.list()[1].address, '1 North Road');
});

test('what is no place is not kept', () => {
  const f = file(), p = new Places(f);
  const nowhere = [null, [0, 0], [200, 10], [10, 91], ['a', 'b'], [NaN, 1], [1], '1,2'];
  const bad = [null, undefined, 'x', 7, {}, { name: 'A' }, { name: ' ', address: '\u0000', place: HOME }];
  bad.concat(nowhere.map(place => shop(1, { place }))).forEach(v => assert.strictEqual(p.add(v), false));
  assert.deepStrictEqual(p.list(), []);
  assert.ok(!fs.existsSync(f));
  p.add({ address: '5 South Road', place: HOME });
  assert.deepStrictEqual(p.list(), [{ name: '', address: '5 South Road', place: HOME }]);
});

test('names are made fit for the screen', () => {
  const p = new Places(file());
  p.add({ name: ' Caf\u00e9\u0000\n\u202eZo\u00eb  ', address: 'x'.repeat(300), place: ['20.5', '50.5'] });
  assert.deepStrictEqual(p.list()[0], { name: 'Caf\u00e9 Zo\u00eb', address: 'x'.repeat(80), place: [20.5, 50.5] });
});

test('a damaged file: what can be used of it is, and the rest is not', () => {
  const f = file();
  ['', 'null', '7', '"x"', '{}', '[', '{"a":[1,2', '\u0000\u0000\u0000', '[null,1,"x",[],{}]'].forEach((text) => {
    fs.writeFileSync(f, text);
    assert.deepStrictEqual(new Places(f).list(), [], text);
  });
  const mixed = [shop(1), null, { name: 'no place' }, shop(2, { place: [0, 0] }), shop(1), shop(3),
    { name: {}, address: [], place: HOME }];
  for (let i = 10; i < 40; i++) mixed.push(shop(i));
  fs.writeFileSync(f, JSON.stringify(mixed));
  const p = new Places(f);
  assert.deepStrictEqual(names(p), [1, 3, 10, 11, 12, 13, 14, 15].map(i => 'Shop ' + i));
  assert.strictEqual(p.add(shop(50)), true);
  assert.strictEqual(new Places(f).list().length, 8);
});

test('a file that cannot be read or written does not stop the app', () => {
  const f = file(), no = () => { throw Object.assign(new Error('ENOSPC: /data/places.json'), { code: 'ENOSPC' }); };
  const p = new Places(f, { fs: Object.assign({}, fs, { readFileSync: no, writeFileSync: no, renameSync: no }) });
  assert.deepStrictEqual(p.list(), []);
  assert.strictEqual(p.add(shop(1)), false);
  assert.deepStrictEqual(names(p), ['Shop 1'], 'it is there until the app stops');
});

test('the list that is handed out is the caller\'s own', () => {
  const p = new Places(file());
  p.add(shop(1));
  p.list().length = 0;
  p.list().push('x');
  assert.deepStrictEqual(names(p), ['Shop 1']);
});

test('forgetting them takes the file off as well', () => {
  const f = file(), p = new Places(f);
  assert.strictEqual(p.clear(), true, 'there is none');
  p.add(shop(1));
  fs.writeFileSync(f + '.tmp', JSON.stringify([shop(2)]));
  assert.strictEqual(p.clear(), true);
  assert.deepStrictEqual(p.list(), []);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), []);
  assert.deepStrictEqual(new Places(f).list(), []);
  p.add(shop(3));
  assert.deepStrictEqual(names(new Places(f)), ['Shop 3']);
});

test('the file is read once, and only the app may read it', () => {
  const f = file();
  let reads = 0, mode = null;
  const spy = Object.assign({}, fs, {
    readFileSync(...a) { reads++; return fs.readFileSync(...a); },
    writeFileSync(name, text, opts) { mode = opts && opts.mode; return fs.writeFileSync(name, text, opts); },
  });
  const p = new Places(f, { fs: spy });
  for (let i = 0; i < 50; i++) p.list();
  p.add(shop(1));
  assert.strictEqual(reads, 1);
  assert.strictEqual(mode, 0o600);
  assert.ok(util.inspect(p, { depth: 9 }).indexOf('Shop') < 0 && JSON.stringify(p).indexOf('Shop') < 0);
});
