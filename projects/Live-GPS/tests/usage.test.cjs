'use strict';
// The count of requests in the last 31 days, on a head unit whose clock may be wrong by years.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Usage, WINDOW, WRITE_MS } = require('../apps/live_gps/usage');

const DAY = 86400000, YEAR = 365 * DAY, NOON = Date.UTC(2026, 5, 1, 12);
// Files that are only there while the test runs: some of these tests write hundreds of times.
function memory() {
  const files = {}, none = () => { throw Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }); };
  return {
    files, renames: 0,
    readFileSync(f) { return f in files ? files[f] : none(); },
    writeFileSync(f, text) { files[f] = String(text); },
    renameSync(a, b) { if (!(a in files)) none(); files[b] = files[a]; delete files[a]; this.renames++; },
    unlinkSync(f) { if (!(f in files)) none(); delete files[f]; },
  };
}
const FILE = '/data/usage.json';
// A counter with a clock that the test sets. disk: from the one before, to start the app again.
function make(disk, deps) {
  const t = { now: NOON, disk: disk || memory() };
  t.use = new Usage(FILE, Object.assign({ fs: t.disk, now: () => t.now }, deps));
  // One request with its answer a second later. server: how far the server's clock is from this one.
  t.ask = (server) => { t.use.add(); t.now += 1000; if (server !== undefined) t.use.clock(t.now + server); };
  t.has = () => [t.use.today(), t.use.month()];
  return t;
}

test('requests are counted, by today and by the last 31 days, and kept', () => {
  const t = make();
  assert.strictEqual(t.use.month(), 0);
  assert.strictEqual(t.use.today(), 0);
  for (let i = 0; i < 5; i++) t.ask(0);
  assert.deepStrictEqual(t.has(), [5, 5]);
  t.now += DAY;
  t.ask(0);
  assert.deepStrictEqual(t.has(), [1, 6]);
  t.use.flush();
  const next = make(t.disk);
  next.now = t.now;
  assert.deepStrictEqual(next.has(), [1, 6]);
});

test('a request counts for 31 days and not for 32', () => {
  const t = make();
  assert.strictEqual(WINDOW, 31);
  t.ask(0);
  t.now += 30 * DAY;
  assert.strictEqual(t.use.month(), 1);
  t.now += DAY;
  assert.strictEqual(t.use.month(), 0);
  // One a day for a year: the sum stays 31 and the file stays small.
  for (let i = 0; i < 365; i++) { t.ask(0); t.now += DAY - 1000; }
  t.now -= DAY - 1000;
  assert.strictEqual(t.use.month(), 31);
  t.use.flush();
  assert.ok(Object.keys(JSON.parse(t.disk.files[FILE]).days).length <= 62);
});

test('a head unit whose clock is years off counts by the server\'s day once it is known', () => {
  [-56 * YEAR, -6 * YEAR, -40 * DAY, -3 * DAY, 3 * DAY, 40 * DAY, 6 * YEAR].forEach((off) => {
    const t = make(), true0 = NOON - off;
    // The day before, with a clock that was right: ten requests.
    t.now = true0 - DAY;
    for (let i = 0; i < 10; i++) t.ask(0);
    t.use.flush();
    const next = make(t.disk);
    next.now = true0 + off;             // the wrong clock
    next.ask(-off);
    assert.deepStrictEqual(next.has(), [1, 11], off / DAY + ' days off');
    next.ask(-off);
    next.use.flush();
    const last = make(t.disk);
    last.now = true0;
    assert.deepStrictEqual(last.has(), [2, 12], off / DAY + ' days off, after a start');
  });
});

test('only what was counted on a wrong day moves, not what was on it before', () => {
  const t = make();
  for (let i = 0; i < 150; i++) t.ask(0);
  t.use.flush();
  // Twelve days later, and the clock starts in 1970: the first request is counted on the last day that is known.
  const next = make(t.disk);
  next.now = 5000;
  next.use.add();
  next.use.add();
  next.use.undo();
  assert.strictEqual(next.use.month(), 151);
  next.use.clock(NOON + 12 * DAY);
  assert.deepStrictEqual(next.has(), [1, 151]);
  // So the 150 fall out of the window on their own day.
  next.now += 19 * DAY;
  assert.strictEqual(next.use.month(), 1);
  next.now += 12 * DAY;
  assert.strictEqual(next.use.month(), 0);
});

test('a clock at 1970 does not hide what was used before', () => {
  const t = make();
  for (let i = 0; i < 7; i++) t.ask(0);
  t.use.flush();
  const next = make(t.disk);
  next.now = 5000;
  assert.strictEqual(next.use.month(), 7, 'it is never earlier than the last day a server told');
  next.use.add();
  assert.strictEqual(next.use.month(), 8);
  // Nor does it lose what goes out while no server tells the time.
  next.use.flush();
  const last = make(t.disk);
  last.now = NOON + DAY;
  assert.strictEqual(last.use.month(), 8);
});

test('a clock that jumps while the app runs loses nothing', () => {
  const t = make();
  for (let i = 0; i < 4; i++) t.ask(0);
  const real = t.now;
  t.now -= 3 * YEAR;                    // set back
  assert.strictEqual(t.use.month(), 4);
  t.ask(3 * YEAR);
  assert.deepStrictEqual(t.has(), [5, 5]);
  t.now = real + 9 * YEAR;              // set forward: until the next answer the day is not known
  t.ask(-9 * YEAR);
  assert.deepStrictEqual(t.has(), [6, 6]);
  t.now = real + 60000;
  t.ask(0);
  assert.deepStrictEqual(t.has(), [7, 7]);
  // The next day: what is known to be of the day before stays there.
  t.now = real + DAY + 9 * YEAR;
  t.ask(-9 * YEAR);
  assert.deepStrictEqual(t.has(), [1, 8]);
});

test('midnight between a request and its answer', () => {
  const t = make();
  t.now = Date.UTC(2026, 5, 1, 23, 59, 59, 500);
  t.ask(0);
  assert.deepStrictEqual(t.has(), [0, 1]);
  t.ask(0);
  assert.deepStrictEqual(t.has(), [1, 2]);
});

test('a time that cannot be one is not taken', () => {
  const t = make();
  t.ask(0);
  [undefined, null, NaN, Infinity, -1, 0, 1000, 'yesterday', String(NOON), {}, Date.UTC(1999, 0, 1),
    Date.UTC(2500, 0, 1)].forEach(v => t.use.clock(v));
  assert.deepStrictEqual(t.has(), [1, 1]);
  t.now += DAY;
  assert.deepStrictEqual(t.has(), [0, 1]);
});

test('the day can start where the car is', () => {
  // 02:00 UTC is 20:00 the evening before in the middle of America: still the day of the ten requests.
  let east = 0;
  const t = make(null, { zone: () => east });
  t.now = Date.UTC(2026, 5, 1, 18);
  east = -360;
  for (let i = 0; i < 10; i++) t.ask(0);
  t.now = Date.UTC(2026, 5, 2, 2);
  t.ask(0);
  assert.strictEqual(t.use.today(), 11);
  east = 0;                             // the place is not known for a moment
  assert.strictEqual(t.use.month(), 11);
  t.ask(0);
  east = -360;
  t.ask(0);
  assert.deepStrictEqual(t.has(), [13, 13]);
});

test('a request that never left is not counted', () => {
  const t = make();
  t.use.undo();
  assert.strictEqual(t.use.month(), 0);
  t.ask(0);
  t.use.add();
  t.use.undo();
  t.use.undo();
  assert.deepStrictEqual(t.has(), [1, 1]);
});

test('one that never left is not in the file either, however the app ends', () => {
  const t = make(), kept = () => JSON.parse(t.disk.files[FILE] || '{"days":{}}').days;
  t.use.add();
  assert.strictEqual(Object.keys(kept()).length, 1, 'written before it goes out, so that a power cut does not lose it');
  t.use.undo();
  assert.deepStrictEqual(kept(), {});
  assert.deepStrictEqual(make(t.disk).has(), [0, 0], 'the next start');
  // one that was not written yet needs no writing to be taken back
  t.now += WRITE_MS;
  t.ask(0);
  const before = t.disk.renames;
  t.use.add();
  t.use.undo();
  assert.strictEqual(t.disk.renames, before);
  assert.deepStrictEqual(make(t.disk).has(), [1, 1]);
  // and the one after it is in the file a minute later, as always
  t.now += WRITE_MS;
  t.ask(0);
  assert.deepStrictEqual(make(t.disk).has(), [2, 2]);
});

test('a damaged file counts for nothing and throws nothing', () => {
  const day = Math.floor(NOON / DAY), on = (text) => { const d = memory(); d.files[FILE] = text; return make(d); };
  const texts = ['', 'x', 'null', '7', '[]', '[1,2,3]', '{"days":', '{}', '{"days":null}', '{"days":[5,6]}',
    '{"last":"x","days":{"a":1,"-4":3,"1.5":2}}', '\u0000\u0000\u0000\u0000',
    JSON.stringify({ last: day, days: { [day]: 'many', [day - 1]: -5, [day - 2]: 1.5, [day - 3]: null,
      [day - 4]: 1e15 } })];
  texts.forEach((text) => {
    const t = on(text);
    assert.deepStrictEqual(t.has(), [0, 0], text.slice(0, 40));
    t.ask(0);
    t.use.flush();
    assert.strictEqual(make(t.disk).use.month(), 1, text.slice(0, 40));
  });
  // What is right in it stays.
  assert.strictEqual(on(JSON.stringify({ last: 'x', days: { [day]: 3, [day - 1]: {}, [day - 40]: 9 } })).use.month(),
    3);
  // A last day far ahead: the next answer puts it right.
  const t = on(JSON.stringify({ last: day + 20000, days: { [day]: 3 } }));
  t.ask(0);
  assert.strictEqual(t.use.month(), 4);
});

test('a file that can be neither read nor written: the count goes on in memory', () => {
  const no = () => { throw Object.assign(new Error('EIO: /data/usage.json'), { code: 'EIO' }); };
  let tries = 0;
  const t = make({ readFileSync: no, writeFileSync() { tries++; no(); }, renameSync: no, unlinkSync: no });
  for (let i = 0; i < 90; i++) t.ask(0);
  assert.strictEqual(t.use.month(), 90);
  assert.strictEqual(tries, 2, 'a full disk is not tried again with every request');
});

test('the real file: whole, and only for the app', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-gps-usage-')), file = path.join(dir, 'usage.json');
  try {
    const use = new Usage(file, { now: () => NOON });
    use.add();
    use.flush();
    assert.deepStrictEqual(fs.readdirSync(dir), ['usage.json']);
    assert.strictEqual(new Usage(file, { now: () => NOON }).month(), 1);
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    fs.readdirSync(dir).forEach(f => fs.unlinkSync(path.join(dir, f)));
    fs.rmdirSync(dir);
  }
});

test('at most one write a minute, and one more when the app stops', () => {
  const t = make();
  assert.strictEqual(WRITE_MS, 60000);
  for (let i = 0; i < 600; i++) t.ask(0);
  assert.strictEqual(t.disk.renames, 10, 'in ten minutes of a request a second');
  t.now -= 5 * YEAR;                    // a clock set back does not hold the writing up for years
  t.use.add();
  const before = t.disk.renames;
  assert.strictEqual(before, 11);
  t.use.add();
  t.use.flush();
  t.use.flush();
  assert.strictEqual(t.disk.renames, before + 1);
  assert.strictEqual(make(t.disk).use.month(), 602);
});

test('an app that is switched off without a word loses at most one request', () => {
  const t = make();
  for (let i = 0; i < 600; i++) { t.use.add(); t.now += 60000; t.use.clock(t.now); }
  assert.ok(t.disk.renames <= 600);
  assert.ok(make(t.disk).use.month() >= 599);
});

test('asking for the numbers is cheap: nothing is added up anew', () => {
  const t = make();
  for (let i = 0; i < 40; i++) { t.ask(0); t.now += DAY; }
  t.use.month();
  const sums = t.use.sums;
  for (let i = 0; i < 1000; i++) { t.use.month(); t.use.today(); }
  assert.strictEqual(t.use.sums, sums);
});
