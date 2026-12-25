'use strict';
// Numbers and names as the driver reads them.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const words = require(path.join(__dirname, '..', 'apps', 'live_gps', 'words'));

test('distances, short and rounded as one says them', () => {
  const mi = [[0, '0 ft'], [16, '50 ft'], [140, '450 ft'], [152, '500 ft'], [161, '0.1 mi'], [1290, '0.8 mi'], [15900, '9.9 mi'], [16100, '10 mi'], [26000, '16 mi']];
  const km = [[0, '0 m'], [14, '10 m'], [96, '100 m'], [130, '150 m'], [940, '950 m'], [960, '1.0 km'], [7600, '7.6 km'], [9960, '10 km'], [26000, '26 km']];
  mi.forEach(([m, s]) => assert.strictEqual(words.distance(m, 'mi'), s));
  km.forEach(([m, s]) => assert.strictEqual(words.distance(m, 'km'), s));
  [undefined, null, NaN, -5, 'x'].forEach(m => assert.strictEqual(words.distance(m, 'mi'), '0 ft'));
});

test('speeds, ages and times', () => {
  assert.deepStrictEqual([words.speed(87, 'mi'), words.speed(87, 'km'), words.speed(-3, 'km'), words.speed(NaN, 'mi')], [54, 87, 0, 0]);
  assert.deepStrictEqual([words.speedUnit('mi'), words.speedUnit('km')], ['mph', 'km/h']);
  [[0, 'just now'], [59, 'just now'], [60, '1 min ago'], [3599, '59 min ago'], [3600, '1 h ago'], [86399, '23 h ago'], [86400, '1 day ago'], [200000, '2 days ago'], [-9, 'just now']]
    .forEach(([s, said]) => assert.strictEqual(words.ago(s), said));
  [undefined, null, NaN, Infinity, '5'].forEach(s => assert.strictEqual(words.ago(s), ''));
  [[0, '1 min'], [89, '1 min'], [3540, '59 min'], [3600, '1 h 0 min'], [7500, '2 h 5 min'], [undefined, '1 min']].forEach(([s, said]) => assert.strictEqual(words.time(s), said));
});

const NAMES = [
  ['North Lake Shore Drive', 'North Lake Shore Drive'], ['  a \t b\n\u0000c ', 'a b c'], ['A–B — C · 5° ×2 …', 'A–B — C · 5° ×2 …'],
  ['Calle de la Montaña Azul', 'Calle de la Montana Azul'], ['Łódź, Straße, Ærø, Čačak, Þór', 'Lodz, Strasse, Aero, Cacak, Thor'], ['“Zoë’s”', '"Zoe\'s"'],
  // Letters that the fonts lack are left out, and what is mostly made of them is no name.
  ['Gangnam-daero (강남대로)', 'Gangnam-daero'], ['Main St [улица]', 'Main St'], ['Route 5 ★', 'Route 5'],
  ['강남대로 (Gangnam-daero)', 'Gangnam-daero'], ['Calle 5 (Vieja)', 'Calle 5 (Vieja)'], ['Rúa (Trần)', 'Rua (Tran)', true],
  ['улица Мира 5', ''], ['강남대로', ''], ['Невский проспект', ''], ['★', ''], ['---', ''], ['()', ''], ['', ''], [' ', ''],
];
function check() {
  // (those with a third value need the language tables)
  NAMES.forEach(([name, said, tables]) => { if (!tables || String.prototype.normalize) assert.strictEqual(words.plain(name), said, name); });
  [undefined, null, 5, {}, [], NaN, true].forEach(v => assert.strictEqual(words.plain(v), ''));
  for (let i = 0; i < 0x3000; i++) assert.ok(/^[ -~°±²³·×–—…€]*$/.test(words.plain('Main ' + String.fromCharCode(i) + ' Street')), i.toString(16));
}
test('names with the letters that the fonts have', check);
test('the same on a Node without its language tables', () => {
  const real = String.prototype.normalize;
  try {
    String.prototype.normalize = undefined;                      // eslint-disable-line no-extend-native
    check();
  } finally { String.prototype.normalize = real; }               // eslint-disable-line no-extend-native
  assert.strictEqual(words.plain('Cafe\u0301'), 'Cafe', 'a mark that stands on its own');
});
