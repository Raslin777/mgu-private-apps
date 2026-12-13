'use strict';
// Room in the data folder (0.2.6): a theme's pictures packed in one file, the themes installed
// unpacked before packed later, what a failed install left removed, and an install that finds
// the head unit's room for the app used up (EDQUOT, "Unknown system error -122" on the car).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { tempDir, removeDir } = require('./helpers.cjs');
const fakes = require('./fakes.cjs');
const usb = require(path.join(fakes.APP, 'usb_themes'));
const { makeCore, BASE_VERSION } = require(path.join(fakes.APP, 'core'));
const SHADERS = require(path.join(fakes.APP, 'shaders'));
const index = require(path.join(fakes.APP, 'themes_index'));

const FONTS = index.fonts.length ? index.fonts : ['sans'];
const OPTS = { appVersion: BASE_VERSION, shaders: SHADERS, fonts: FONTS };
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// A package with pictures: { name: [w, h, fill] }, fill 'zero' (packs to almost nothing) or
// 'noise' (does not pack at all).
function withPictures(id, version, pics) {
    return fakes.themePackage({
        id: id, name: id,
        change(pkg) {
            pkg.version = version || '1.0.0';
            Object.keys(pics).forEach((name, i) => {
                const [w, h, fill] = pics[name];
                const px = fill === 'noise' ? crypto.randomBytes(w * h * 4) : Buffer.alloc(w * h * 4, fill === 'zero' ? 0 : 7);
                pkg.theme.images.push({ key: 'pic' + i, file: name, x: 10 + i, y: 10, w: w, h: h, iw: w, ih: h, z: 50 + i, opacity: 1 });
                pkg.images[name] = px.toString('base64');
            });
        }
    });
}
const checkedOf = bytes => usb.readPackage(bytes, OPTS);

// A theme as 0.2.5 and before wrote it: each picture a file of its own in images/.
function installOld(dir, bytes, source) {
    const checked = checkedOf(bytes);
    const target = path.join(dir, 'themes', checked.meta.id);
    fs.mkdirSync(path.join(target, 'images'), { recursive: true });
    Object.keys(checked.images).forEach(file => fs.writeFileSync(path.join(target, file), checked.images[file]));
    fs.writeFileSync(path.join(target, 'theme.json'), JSON.stringify(checked.theme));
    fs.writeFileSync(path.join(target, 'meta.json'), JSON.stringify(Object.assign({}, checked.meta, { hash: sha(bytes), source: source || 'library', installedAt: '2026-12-01T00:00:00.000Z' })));
    return checked;
}

function sizeOf(p) {
    const st = fs.lstatSync(p);
    if (!st.isDirectory()) return st.size;
    return fs.readdirSync(p).reduce((sum, f) => sum + sizeOf(path.join(p, f)), 0);
}

// The head unit's quota for the app: a write past `bytes` in `dir` fails as on the car (Node 8
// has no name for EDQUOT), leaving the file made but empty.
function quota(t, dir, bytes) {
    const real = fs.writeFileSync;
    const state = { refused: 0 };
    fs.writeFileSync = function (file, data) {
        if (String(file).indexOf(dir) === 0) {
            const n = typeof data === 'string' ? Buffer.byteLength(data) : data.length;
            if (sizeOf(dir) + n > bytes) {
                state.refused++;
                real.call(fs, file, Buffer.alloc(0));
                const e = new Error('Unknown system error -122: Unknown system error -122, write');
                e.errno = -122;
                e.code = 'Unknown system error -122';
                e.syscall = 'write';
                throw e;
            }
        }
        return real.apply(fs, arguments);
    };
    state.lift = () => { fs.writeFileSync = real; };
    t.after(state.lift);
    return state;
}

function library(t, lines) {
    const dir = tempDir('storage');
    t.after(() => removeDir(dir));
    return { dir: dir, lib: new usb.ThemeLibrary({ dataDir: dir, log: lines ? fakes.logTo(lines) : fakes.quiet }) };
}

test('a theme is saved with its pictures packed in one file, each picture as it came', t => {
    const { dir, lib } = library(t);
    const bytes = withPictures('packed', '1.0.0', { 'images/flat.rgba': [400, 300, 'zero'], 'images/art.rgba': [64, 48, 'noise'] });
    const checked = checkedOf(bytes);
    const meta = lib.install(checked, sha(bytes), 'library');
    assert.equal(meta.key, 'usb:packed');
    const folder = path.join(dir, 'themes', 'packed');
    assert.deepEqual(fs.readdirSync(folder).sort(), ['meta.json', 'pictures.wad', 'theme.json']);
    const loaded = lib.load('usb:packed');
    for (const name of Object.keys(checked.images)) assert.ok(loaded.picture(name).equals(checked.images[name]), name);
    assert.throws(() => loaded.picture('images/none.rgba'), /no picture/);
    // 480 KB of pixels, 12 KB of them noise: the picture file takes a small part of it
    const raw = Object.values(checked.images).reduce((s, b) => s + b.length, 0);
    const wad = fs.statSync(path.join(folder, 'pictures.wad')).size;
    assert.ok(wad > 12288 && wad < raw / 20, wad + ' of ' + raw);
    assert.equal(lib.unpacked().length, 0);
});

test('Node 8\'s name for a full quota, and the words the page shows for it', () => {
    const car = Object.assign(new Error('Unknown system error -122: Unknown system error -122, write'), { errno: -122, code: 'Unknown system error -122' });
    assert.equal(usb.isFull(car), true);
    assert.equal(usb.isFull(Object.assign(new Error('x'), { code: 'EDQUOT' })), true);
    assert.equal(usb.isFull(Object.assign(new Error('x'), { code: 'ENOSPC' })), true);
    assert.equal(usb.isFull(Object.assign(new Error('x'), { code: 'EACCES', errno: -13 })), false);
    assert.equal(usb.isFull(Object.assign(new Error('Unknown system error -1220'), { code: 'Unknown system error -1220' })), false);
    assert.equal(usb.isFull(null), false);
    assert.equal(usb.storageReason(car), 'My Cluster has used all the room the head unit gives it (disk quota). Delete a theme you do not use (Themes tab, Delete), then try again.');
    assert.match(usb.storageReason(Object.assign(new Error('x'), { code: 'ENOSPC' })), /^no space left on the head unit \(ENOSPC\)\. Delete a theme/);
    // no stick in it: the same words fit a download
    assert.equal(usb.storageReason(Object.assign(new Error('x'), { code: 'EROFS' })), "the head unit's storage is read-only right now (EROFS). Restart the head unit, then try again.");
    assert.doesNotMatch(usb.storageReason(Object.assign(new Error('x'), { code: 'EIO' })), /stick/);
});

test('a theme installed unpacked before 0.2.6 still shows, and is packed without a picture changing', t => {
    const lines = [];
    const { dir, lib } = library(t, lines);
    const old = installOld(dir, withPictures('old-one', '1.0.0', { 'images/a.rgba': [512, 256, 'zero'], 'images/b.rgba': [32, 32, 'noise'] }));
    const small = installOld(dir, withPictures('old-two', '1.0.0', { 'images/c.rgba': [64, 64, 'zero'] }));
    assert.deepEqual(lib.unpacked().map(x => x.id), ['old-one', 'old-two'], 'largest first');
    assert.deepEqual(lib.list().map(x => x.key), ['usb:old-one', 'usb:old-two']);
    // on show while unpacked: its pictures from images/
    const shown = lib.load('usb:old-one');
    assert.ok(shown.picture('images/a.rgba').equals(old.images['images/a.rgba']));
    const before = sizeOf(path.join(dir, 'themes', 'old-one'));
    const freed = lib.packOne('old-one');
    const folder = path.join(dir, 'themes', 'old-one');
    assert.deepEqual(fs.readdirSync(folder).sort(), ['meta.json', 'pictures.wad', 'theme.json']);
    assert.equal(before - sizeOf(folder), freed);
    assert.ok(freed > 500 * 1024, 'room made: ' + freed);
    // the copy on show takes its pictures from the new file now
    for (const name of Object.keys(old.images)) {
        assert.ok(shown.picture(name).equals(old.images[name]), name);
        assert.ok(lib.load('usb:old-one').picture(name).equals(old.images[name]), name);
    }
    assert.deepEqual(lib.unpacked().map(x => x.id), ['old-two']);
    const got = lib.shrink();
    assert.deepEqual([got.packed, got.left], [1, 0]);
    assert.ok(got.freed > 0);
    assert.deepEqual(lib.unpacked(), []);
    assert.ok(lib.load('usb:old-two').picture('images/c.rgba').equals(small.images['images/c.rgba']));
});

test('shrink packs every theme still unpacked and says how much room it made', t => {
    const lines = [];
    const { dir, lib } = library(t, lines);
    installOld(dir, withPictures('one', '1.0.0', { 'images/a.rgba': [512, 256, 'zero'] }));
    installOld(dir, withPictures('two', '1.0.0', { 'images/b.rgba': [256, 256, 'zero'] }));
    const theirs = path.join(dir, 'themes', 'two', 'images', 'b.rgba');
    const loose = sizeOf(path.join(dir, 'themes', 'one', 'images')) + sizeOf(path.join(dir, 'themes', 'two', 'images'));
    const got = lib.shrink();
    assert.equal(got.packed, 2);
    assert.equal(got.left, 0);
    assert.ok(got.freed > loose - 8 * 1024 && got.freed < loose, got.freed + ' of ' + loose);
    assert.equal(fs.existsSync(theirs), false);
    assert.deepEqual(lib.unpacked(), []);
    assert.deepEqual(lib.shrink(), { freed: 0, packed: 0, left: 0 });
    assert.ok(lines.some(l => /^info themes: packed one, 512 KB to \d+ KB$/.test(l)), lines.join('\n'));
});

test('what an install that did not finish left is removed, and nothing of the themes', t => {
    const { dir, lib } = library(t);
    const bytes = withPictures('kept', '1.0.0', { 'images/a.rgba': [64, 64, 'zero'] });
    lib.install(checkedOf(bytes), sha(bytes), 'library');
    const left = path.join(dir, 'themes', '.tmp-code-rain');
    fs.mkdirSync(path.join(left, 'images'), { recursive: true });
    fs.writeFileSync(path.join(left, 'images', 'half.rgba'), Buffer.alloc(300000));
    fs.writeFileSync(path.join(dir, '.write-test-123'), '');
    assert.equal(lib.tidy(), 300000);
    assert.equal(fs.existsSync(left), false);
    assert.equal(fs.existsSync(path.join(dir, '.write-test-123')), false);
    assert.deepEqual(lib.list().map(x => x.key), ['usb:kept']);
    assert.equal(lib.tidy(), 0);
});

test('the car\'s case: the room is used up by themes kept unpacked; Install packs them and the update goes in', t => {
    const lines = [];
    const { dir, lib } = library(t, lines);
    // Code Rain 1.6.0 and another theme, as 0.2.5 kept them
    const before = installOld(dir, withPictures('code-rain', '1.6.0', { 'images/rain.rgba': [512, 512, 'zero'], 'images/glyphs.rgba': [40, 40, 'noise'] }));
    installOld(dir, withPictures('other', '1.0.0', { 'images/o.rgba': [512, 256, 'zero'] }));
    // the head unit allows only a little more than is used
    const room = quota(t, dir, sizeOf(dir) + 40 * 1024);
    const update = withPictures('code-rain', '1.6.1', { 'images/rain.rgba': [512, 512, 'zero'], 'images/glyphs.rgba': [64, 64, 'noise'] });
    const meta = lib.install(checkedOf(update), sha(update), 'library');
    assert.ok(room.refused >= 1, 'the first try found no room');
    assert.equal(meta.version, '1.6.1');
    assert.deepEqual(lib.list().map(x => [x.key, x.version]), [['usb:code-rain', '1.6.1'], ['usb:other', '1.0.0']]);
    assert.deepEqual(lib.unpacked(), [], 'the other theme packed on the way');
    assert.deepEqual(fs.readdirSync(path.join(dir, 'themes')).sort(), ['code-rain', 'other'], 'no half copy left');
    const now = checkedOf(update);
    for (const name of Object.keys(now.images)) assert.ok(lib.load('usb:code-rain').picture(name).equals(now.images[name]), name);
    assert.equal(lib.load('usb:other').picture('images/o.rgba').length, 512 * 256 * 4);
    assert.notDeepEqual(now.images['images/glyphs.rgba'].length, before.images['images/glyphs.rgba'].length);
    assert.ok(lines.some(l => /^info themes: no room for code-rain; \d+ KB freed$/.test(l)), lines.join('\n'));
});

test('no room and nothing to pack: the page says so, the old copy stays and no half copy is left', t => {
    const lines = [];
    const { dir, lib } = library(t, lines);
    const v1 = withPictures('full', '1.0.0', { 'images/a.rgba': [64, 64, 'noise'] });
    lib.install(checkedOf(v1), sha(v1), 'library');
    quota(t, dir, sizeOf(dir) + 4 * 1024);
    const v2 = withPictures('full', '2.0.0', { 'images/a.rgba': [64, 64, 'noise'], 'images/b.rgba': [64, 64, 'noise'] });
    assert.throws(() => lib.install(checkedOf(v2), sha(v2), 'library'), {
        message: 'My Cluster has used all the room the head unit gives it (disk quota). Delete a theme you do not use (Themes tab, Delete), then try again.'
    });
    assert.deepEqual(lib.list().map(x => [x.key, x.version]), [['usb:full', '1.0.0']]);
    assert.equal(lib.load('usb:full').picture('images/a.rgba').length, 64 * 64 * 4);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'themes')), ['full']);
    assert.ok(lines.some(l => /^warn usb: could not save full: Unknown system error -122/.test(l)), lines.join('\n'));
});

test('the app packs the themes kept unpacked one at a time, only while the car stands still, the one on show included', t => {
    const dir = tempDir('storage-core');
    const lines = [];
    const old = installOld(dir, withPictures('shown', '1.0.0', { 'images/a.rgba': [256, 128, 'zero'] }));
    installOld(dir, withPictures('second', '1.0.0', { 'images/b.rgba': [128, 128, 'zero'] }));
    fs.mkdirSync(path.join(dir, 'themes', '.tmp-left'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'themes', '.tmp-left', 'x'), Buffer.alloc(1000));
    const settings = fakes.settings({ show: 'on', clusterTheme: 'usb:shown' });
    const vehicle = fakes.vehicle();
    let now = 1000000;
    const core = makeCore(
        { settings: settings, log: fakes.logTo(lines), spec: { version: '0.2.6' }, dataDir: dir, signals: {} },
        { startVehicle: () => vehicle, client: fakes.client(), carOffset: () => null, get: () => { throw new Error('a test reached for the network'); },
            lease: () => null, settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] }, packAfterMs: 60 * 60 * 1000 }
    );
    t.after(() => { core.stop(); removeDir(dir); });
    assert.equal(fs.existsSync(path.join(dir, 'themes', '.tmp-left')), false, 'leftovers go at the start');
    assert.equal(core.current().key, 'usb:shown');
    assert.ok(core.current().picture('images/a.rgba').equals(old.images['images/a.rgba']));
    vehicle.store.set('vehicle.speed', 50, now);
    assert.equal(core.packNext(), false, 'not while driving');
    assert.equal(core.library.unpacked().length, 2);
    vehicle.store.set('vehicle.speed', 0, now);
    assert.equal(core.packNext(), true);
    assert.deepEqual(core.library.unpacked().map(x => x.id), ['second']);
    assert.equal(core.packNext(), true);
    assert.equal(core.packNext(), false, 'nothing left');
    // the theme on show still has every picture, from its new file
    assert.ok(core.current().picture('images/a.rgba').equals(old.images['images/a.rgba']));
    vehicle.store.set('drive.mode', 'COMFORT', now);
    for (let i = 0; i < 60; i++) { now += 1000 / 60; vehicle.store.set('engine.rpm', 900, now); core.engine.tick(); }
    assert.equal(core.engine.shown, true);
    assert.deepEqual(lines.filter(l => /^(warn|error) /.test(l)), []);
});
