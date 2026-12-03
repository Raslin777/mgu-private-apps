'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const layout = require('../apps/dme_backup/layout');
const { Comparer } = require('../apps/dme_backup/compare');
const { image, tempDir, removeDir } = require('./helpers.cjs');

const whole = image();
const sha = buffer => crypto.createHash('sha256').update(buffer).digest('hex');
function backupFile(t, bytes) {
    const dir = tempDir('compare');
    t.after(() => removeDir(dir));
    const file = path.join(dir, 'dme-backup.bin');
    fs.writeFileSync(file, bytes || whole);
    return file;
}
function run(file, upload, options, step) {
    const comparer = new Comparer(Object.assign({ image: file, done: layout.TOTAL, complete: true, sha256: sha(fs.readFileSync(file)) }, options || {}));
    for (let at = 0; at < upload.length; at += step || 65536) comparer.write(upload.slice(at, at + (step || 65536)));
    return comparer.end();
}
const offset = address => address - layout.BASE;

test('the same file: identical, every readable byte compared, and the two hashes agree', t => {
    const r = run(backupFile(t), whole);
    assert.equal(r.identical, true); assert.equal(r.sameFile, true); assert.equal(r.sizeOk, true);
    assert.deepEqual([r.compared, r.different, r.notRead, r.areaCount], [layout.TOTAL, 0, 0, 0]);
    assert.deepEqual(r.closed, { bytes: 0x800000 - layout.TOTAL, filler: 0x800000 - layout.TOTAL, other: 0 });
    assert.equal(r.sha256, sha(whole)); assert.equal(r.backupSha256, r.sha256);
    assert.equal(r.headline, 'Identical: all 8,093,696 readable bytes are the same as in the file.');
    assert.ok(r.lines.some(l => /Calibration.*: same/.test(l)) && r.lines.some(l => /filler only/.test(l)));
    assert.ok(r.lines.some(l => /the same file, byte for byte/.test(l)));
});

test('differences are counted per part and listed as areas with their addresses', t => {
    const stock = Buffer.from(whole);
    const flip = address => { stock[offset(address)] ^= 0xFF; };
    [0x80700100, 0x80700101, 0x80700102, 0x80700110].forEach(flip);      // one area: the gap is under 16 bytes
    flip(0x80700200);                                                       // a second area, a single byte
    for (let a = 0x80123456; a < 0x80123456 + 300; a++) flip(a);           // program
    flip(0x80028000); flip(0x8005FFFF);                                     // the first and the last byte of the lower block
    const r = run(backupFile(t), stock);
    assert.equal(r.identical, false); assert.equal(r.sameFile, false);
    assert.deepEqual([r.compared, r.different, r.areaCount], [layout.TOTAL, 307, 5]);
    const by = key => r.regions.filter(x => x.key === key)[0];
    assert.deepEqual([by('lower').different, by('program').different, by('calibration').different], [2, 300, 5]);
    assert.deepEqual(r.areas, [
        { from: '80028000', to: '80028000', bytes: 1 }, { from: '8005FFFF', to: '8005FFFF', bytes: 1 },
        { from: '80123456', to: '80123581', bytes: 300 }, { from: '80700100', to: '80700110', bytes: 4 }, { from: '80700200', to: '80700200', bytes: 1 }]);
    assert.equal(r.headline, '307 of 8,093,696 bytes differ, in 5 areas.');
    assert.ok(r.lines.indexOf('  80123456 to 80123581  300 bytes') >= 0 && r.lines.indexOf('  80700200  1 byte') >= 0);
    // however the file is cut into pieces on its way, the result is the same
    const odd = run(backupFile(t), stock, null, 70001);
    assert.deepEqual([odd.different, odd.areas, odd.sha256], [r.different, r.areas, r.sha256]);
    const tiny = run(backupFile(t), stock.slice(0, 0x30000), null, 4097);
    assert.equal(tiny.sizeOk, false);
});

test('only the first areas are listed, but all are counted', t => {
    const stock = Buffer.from(whole);
    for (let i = 0; i < 100; i++) stock[offset(0x80700000 + i * 64)] ^= 1;
    const r = run(backupFile(t), stock);
    assert.deepEqual([r.different, r.areaCount, r.areas.length], [100, 100, 24]);
    assert.ok(r.lines.some(l => /the first 24 of 100 areas/.test(l)));
});

test('a backup that is not complete is compared as far as it has been read', t => {
    const done = 0x38000 + 0x100000;                 // the lower block and the first MiB of the program
    const partial = Buffer.alloc(0x800000, layout.FILL);
    layout.covered(done).forEach(c => whole.copy(partial, c.from, c.from, c.to));
    const stock = Buffer.from(whole);
    stock[offset(0x80090000)] ^= 1;                  // inside what was read
    stock[offset(0x80700000)] ^= 1;                  // in a part not read yet: cannot count as a difference
    const r = run(backupFile(t, partial), stock, { done: done, complete: false, sha256: null });
    assert.deepEqual([r.compared, r.different, r.notRead], [done, 1, layout.TOTAL - done]);
    assert.equal(r.identical, false);
    assert.equal(r.headline, '1 of 1,277,952 bytes differs, in 1 area so far (6,815,744 bytes are not read yet).');
    assert.ok(r.lines.some(l => /Calibration.*: not read yet/.test(l)));
    assert.ok(r.lines.some(l => /Program.*: 1 byte differs \(5,767,168 bytes not read yet\)/.test(l)));
    assert.ok(r.lines.some(l => /not complete, so it has no SHA-256/.test(l)));
    const same = run(backupFile(t, partial), whole, { done: done, complete: false, sha256: null });
    assert.equal(same.identical, false, 'not called identical while bytes are still unread');
    assert.match(same.headline, /^No difference in the 1,277,952 bytes read so far/);
    // nothing read yet: nothing compared
    const none = run(backupFile(t, Buffer.alloc(0x800000, layout.FILL)), whole, { done: 0, complete: false, sha256: null });
    assert.deepEqual([none.compared, none.notRead], [0, layout.TOTAL]);
});

test('data in the parts that cannot be read is reported, not compared', t => {
    const stock = Buffer.from(whole);
    for (let a = 0x80000000; a < 0x80000400; a++) stock[offset(a)] = a & 0xFF;
    stock[offset(0x80060010)] = 0x00;
    const r = run(backupFile(t), stock);
    const fillerLeft = [...Array(0x400).keys()].filter(i => (i & 0xFF) === layout.FILL).length;
    assert.equal(r.different, 0);
    assert.equal(r.closed.other, 0x400 - fillerLeft + 1);
    assert.equal(r.identical, true, 'the readable bytes are all the same');
    assert.equal(r.sameFile, false, 'but it is not the same file');
    assert.ok(r.lines.some(l => /bytes of data\. The backup cannot hold these/.test(l)));
});

test('a file of another size is not compared', t => {
    for (const size of [0, 1024, 0x100000, 0x800000 - 1, 0x800000 + 1]) {
        const upload = size <= 0x800000 ? whole.slice(0, size) : Buffer.concat([whole, Buffer.from([0])]);
        const r = run(backupFile(t), upload);
        assert.equal(r.sizeOk, false); assert.equal(r.identical, false); assert.equal(r.size, size);
        assert.match(r.headline, /^Not compared: the file is [\d,]+ bytes, a full image is 8,388,608\.$/);
        assert.deepEqual(r.lines, []);
    }
});

test('the comparer keeps nothing of the file and leaves the backup untouched', t => {
    const file = backupFile(t);
    const before = fs.statSync(file).mtimeMs;
    const dir = path.dirname(file);
    const stock = Buffer.from(whole); stock[offset(0x80700000)] ^= 1;
    run(file, stock);
    assert.deepEqual(fs.readdirSync(dir), ['dme-backup.bin']);
    assert.ok(fs.readFileSync(file).equals(whole));
    assert.equal(fs.statSync(file).mtimeMs, before);
    // an upload that stops half way closes the image again
    const comparer = new Comparer({ image: file, done: layout.TOTAL, complete: true, sha256: null });
    comparer.write(whole.slice(0, 100000));
    comparer.abort(); comparer.abort();
    assert.equal(comparer.fd, null);
});
