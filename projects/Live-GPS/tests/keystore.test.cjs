'use strict';
// The owner's API key on the head unit: saved whole or not at all, and never in an error, a log or a printed object.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const util = require('util');
const { KeyStore, clean, writeWhole, wipe, reason, LEAST, MOST } = require('../apps/live_gps/keystore');

const KEY = 'ak_TESTONLY-0123456789.abc~DEF+/=wxyz';     // made up
const dirs = [];
const folder = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'live-gps-key-')); dirs.push(d); return d; };
process.on('exit', () => dirs.forEach((d) => {
  fs.readdirSync(d).forEach(f => fs.unlinkSync(path.join(d, f)));
  fs.rmdirSync(d);
}));
const file = () => path.join(folder(), 'waze.key');
// The real file system, but for the calls named.
const broken = calls => Object.assign({}, fs, calls);
const fail = (code, more) => () => {
  throw Object.assign(new Error(code + ': refused, open /data/secret/waze.key'), { code }, more);
};

test('a key is saved, read back by the next start, and shown by its last four characters only', () => {
  const f = file(), keys = new KeyStore(f);
  assert.strictEqual(keys.get(), '');
  assert.strictEqual(keys.masked(), '');
  assert.strictEqual(keys.set(KEY), '');
  assert.strictEqual(keys.get(), KEY);
  const next = new KeyStore(f);
  assert.strictEqual(next.get(), KEY);
  assert.strictEqual(next.masked().slice(-4), 'wxyz');
  assert.ok(next.masked().length <= 8 && KEY.indexOf(next.masked().slice(0, -4)) < 0);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), ['waze.key'], 'nothing is left beside it');
});

test('spaces and line ends are taken off, wherever they are', () => {
  const keys = new KeyStore(file());
  assert.strictEqual(keys.set('  ab cd\t12 34\r\n'), '');
  assert.strictEqual(keys.get(), 'abcd1234');
  assert.strictEqual(clean('\ufeffabcd1234\n'), 'abcd1234');
});

test('what can be no key is refused with a reason that does not repeat it', () => {
  const keys = new KeyStore(file());
  assert.strictEqual(keys.set(KEY), '');
  const bad = ['', '   ', 'ab-12', 'a'.repeat(MOST + 1), 'abcd1234\u00e9', 'abcd1234;x', 'abcd"1234', '<abcd1234>',
    null, undefined, 12345678, {}, ['abcdefgh']];
  bad.forEach((v) => {
    const why = keys.set(v);
    assert.ok(typeof why === 'string' && why.length > 5, 'no reason for ' + typeof v);
    if (typeof v === 'string' && v.trim()) assert.ok(why.indexOf(v.trim()) < 0);
    assert.strictEqual(clean(v), '');
  });
  assert.strictEqual(keys.get(), KEY, 'the saved one stays');
  assert.strictEqual(clean('a'.repeat(LEAST - 1)), '');
  assert.strictEqual(clean('a'.repeat(LEAST)), 'a'.repeat(LEAST));
  assert.strictEqual(clean('a'.repeat(MOST)), 'a'.repeat(MOST));
});

test('only the app may read the file, and it is written beside and renamed', () => {
  const f = file(), seen = [];
  const spy = broken({
    writeFileSync(name, text, opts) {
      seen.push(['write', path.basename(name), opts && opts.mode]);
      return fs.writeFileSync(name, text, opts);
    },
    renameSync(a, b) { seen.push(['rename', path.basename(a), path.basename(b)]); return fs.renameSync(a, b); },
    unlinkSync(name) { seen.push(['remove', path.basename(name)]); return fs.unlinkSync(name); },
  });
  // Half of a file from a power cut, with rights for everyone: it must not lend them to the new one.
  fs.writeFileSync(f + '.tmp', 'half', { mode: 0o666 });
  assert.strictEqual(new KeyStore(f, { fs: spy }).set(KEY), '');
  assert.deepStrictEqual(seen, [['remove', 'waze.key.tmp'], ['write', 'waze.key.tmp', 0o600],
    ['rename', 'waze.key.tmp', 'waze.key']]);
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
});

test('the key is on the disk before the old one goes, and a disk that cannot say so still takes it', () => {
  const f = file(), seen = [];
  const spy = broken({
    writeFileSync(...a) { seen.push('write'); return fs.writeFileSync(...a); }, renameSync(...a) { seen.push('rename'); return fs.renameSync(...a); },
    fsyncSync(fd) { seen.push('sync'); return fs.fsyncSync(fd); }, closeSync(fd) { seen.push('close'); return fs.closeSync(fd); },
  });
  assert.strictEqual(new KeyStore(f, { fs: spy }).set(KEY), '');
  // (Node closes the file that it writes by itself: only what comes after counts)
  assert.deepStrictEqual(seen.slice(seen.indexOf('sync')), ['sync', 'close', 'rename']);
  assert.ok(seen.indexOf('write') < seen.indexOf('sync'));
  assert.strictEqual(new KeyStore(f).get(), KEY);
  // The other small files are written again and again, and none of them is worth the wait.
  seen.length = 0;
  writeWhole(spy, file(), 'x');
  assert.ok(seen.indexOf('sync') < 0);
  ['openSync', 'fsyncSync', 'closeSync'].forEach((call) => {
    const g = file(), sick = broken({ [call]: call === 'closeSync' ? (fd) => { fs.closeSync(fd); throw new Error('EIO'); } : fail('EINVAL') });
    assert.strictEqual(new KeyStore(g, { fs: sick }).set(KEY), '', call);
    assert.strictEqual(new KeyStore(g).get(), KEY, call);
    assert.deepStrictEqual(fs.readdirSync(path.dirname(g)), ['waze.key']);
  });
});

test('a missing, unreadable or damaged file is no key, and no crash', () => {
  const f = file();
  ['', '\n', 'x', '\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000', '{"key":"abcdefgh12345678"}',
    'two words of rubbish; and more', 'z'.repeat(5000)].forEach((text) => {
    fs.writeFileSync(f, text);
    assert.strictEqual(new KeyStore(f).get(), '', JSON.stringify(text.slice(0, 20)));
  });
  fs.writeFileSync(f, Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28, 0x99, 0x10, 0xff]));
  assert.strictEqual(new KeyStore(f).get(), '');
  ['EACCES', 'EIO', 'EISDIR', 'ENOENT'].forEach((code) => {
    const keys = new KeyStore(f, { fs: broken({ readFileSync: fail(code) }) });
    assert.strictEqual(keys.get(), '');
    assert.strictEqual(keys.masked(), '');
  });
  // After any of these a new one can be saved.
  assert.strictEqual(new KeyStore(f).set(KEY), '');
  assert.strictEqual(new KeyStore(f).get(), KEY);
});

test('the file is read once, however often the pages ask', () => {
  const f = file();
  fs.writeFileSync(f, KEY + '\n');
  let reads = 0;
  const keys = new KeyStore(f, { fs: broken({ readFileSync(...a) { reads++; return fs.readFileSync(...a); } }) });
  for (let i = 0; i < 100; i++) { keys.get(); keys.masked(); }
  assert.strictEqual(reads, 1);
  const none = new KeyStore(file(), { fs: broken({ readFileSync() { reads++; throw new Error('no'); } }) });
  for (let i = 0; i < 100; i++) none.get();
  assert.strictEqual(reads, 2);
});

test('when the head unit does not take the file, the old key stays and the reason names no path and no key', () => {
  const f = file(), other = 'ANOTHER-key-of-the-owner-98765';
  assert.strictEqual(new KeyStore(f).set(KEY), '');
  const errors = [['ENOSPC'], ['EDQUOT'], ['Unknown system error -122'], ['EUNKNOWN', { errno: -122 }], ['EIO'],
    ['EROFS']];
  ['writeFileSync', 'renameSync'].forEach(call => errors.forEach((e) => {
    const keys = new KeyStore(f, { fs: broken({ [call]: fail(e[0], e[1]) }) }), why = keys.set(other);
    assert.ok(/not saved/.test(why), why);
    assert.strictEqual(/no room/.test(why), errors.indexOf(e) < 4, e[0] + ': ' + why);
    assert.ok(why.indexOf(other) < 0 && why.indexOf(KEY) < 0 && !/[\\/]data|waze\.key/.test(why), why);
    assert.strictEqual(keys.get(), KEY);
    assert.strictEqual(new KeyStore(f).get(), KEY);
    assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), ['waze.key'], 'the new key lies in no temporary file');
  }));
  assert.ok(reason(null) && reason({}) && reason(new Error('x')));
});

test('removing a key removes its file, and what a power cut left beside it', () => {
  const f = file(), keys = new KeyStore(f);
  assert.strictEqual(keys.clear(), '', 'there is none');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), [], 'and none is made');
  assert.strictEqual(keys.set(KEY), '');
  fs.writeFileSync(f + '.tmp', KEY);
  assert.strictEqual(keys.clear(), '');
  assert.strictEqual(keys.get(), '');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(f)), []);
  assert.strictEqual(new KeyStore(f).get(), '');
  // A file that cannot be removed is emptied. Where not even that works the app says so, and still forgets the key.
  assert.strictEqual(keys.set(KEY), '');
  const stuck = new KeyStore(f, { fs: broken({ unlinkSync: fail('EPERM') }) });
  assert.strictEqual(stuck.get(), KEY);
  assert.strictEqual(stuck.clear(), '');
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '');
  const dead = new KeyStore(f, { fs: broken({ unlinkSync: fail('EROFS'), writeFileSync: fail('EROFS') }) });
  const why = dead.clear();
  assert.ok(why && !/[\\/]data|waze\.key/.test(why), why);
  assert.strictEqual(dead.get(), '');
});

test('whoever prints the store does not print the key', () => {
  const keys = new KeyStore(file());
  keys.set(KEY);
  const all = util.inspect({ world: { keys } }, { depth: 9 }) + JSON.stringify({ keys }) + String(keys) +
    Object.keys(keys).join();
  assert.ok(all.indexOf(KEY) < 0 && all.indexOf('wxyz') < 0);
});

test('the shared file helpers: whole or not at all', () => {
  const f = file();
  writeWhole(fs, f, 'one');
  assert.throws(() => writeWhole(broken({ renameSync: fail('EIO') }), f, 'two'));
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'one');
  assert.ok(!fs.existsSync(f + '.tmp'));
  assert.strictEqual(wipe(fs, f), true);
  assert.strictEqual(wipe(fs, f), true, 'nothing there is as good as gone');
});
