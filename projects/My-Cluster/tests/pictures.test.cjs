'use strict';
// pictures.js: the one file that holds the pictures of a theme that comes with the app.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { tempDir, removeDir } = require('./helpers.cjs');
const { open, pack, MAGIC } = require('../apps/my_cluster/pictures');

function folder(t) {
    const dir = tempDir('pictures');
    t.after(() => removeDir(dir));
    return dir;
}

test('pictures go in and come out as they were, each on its own', t => {
    const dir = folder(t);
    const pictures = {
        'images/art.rgba': crypto.randomBytes(64 * 48 * 4),
        'images/flat.rgba': Buffer.alloc(300 * 200 * 4, 7),
        'images/one.r8': Buffer.from([255]),
        'images/empty.rgba': Buffer.alloc(0)
    };
    const file = path.join(dir, 'theme_x.wad');
    const packed = pack(pictures);
    fs.writeFileSync(file, packed);
    assert.equal(packed.toString('latin1', 0, 8), MAGIC);
    assert.ok(packed.length < 64 * 48 * 4 + 2000, 'the flat picture takes next to nothing');
    const load = open(file);
    assert.deepEqual(load.names.slice().sort(), Object.keys(pictures).sort());
    for (const name of Object.keys(pictures)) assert.ok(load(name).equals(pictures[name]), name);
    // asked for twice, given twice: nothing is kept between
    assert.notEqual(load('images/art.rgba'), load('images/art.rgba'));
    // the same pictures always make the same file
    assert.ok(pack(pictures).equals(packed));
});

test('a picture that is not in the file, or a name that is no picture, is refused', t => {
    const dir = folder(t);
    const file = path.join(dir, 'theme_x.wad');
    fs.writeFileSync(file, pack({ 'images/a.rgba': Buffer.alloc(16, 1) }));
    const load = open(file);
    for (const name of ['images/b.rgba', '', 'constructor', '__proto__', 'toString', '../a.rgba'])
        assert.throws(() => load(name), /no picture/, name);
});

test('a file that is not a picture file, is cut short or is damaged says so instead of handing out wrong pixels', t => {
    const dir = folder(t);
    const good = pack({ 'images/a.rgba': crypto.randomBytes(4000), 'images/b.rgba': crypto.randomBytes(4000) });
    const write = (name, bytes) => { const file = path.join(dir, name); fs.writeFileSync(file, bytes); return file; };
    assert.throws(() => open(path.join(dir, 'missing.wad')), /ENOENT/);
    assert.throws(() => open(write('text.wad', Buffer.from('just text, nothing more'))), /not a picture file/);
    assert.throws(() => open(write('empty.wad', Buffer.alloc(0))), /not a picture file/);
    assert.throws(() => open(write('head.wad', good.slice(0, 20))), /cut short/);
    // the list is whole, the second picture is not
    const cut = open(write('cut.wad', good.slice(0, good.length - 100)));
    assert.equal(cut('images/a.rgba').length, 4000);
    assert.throws(() => cut('images/b.rgba'), /cut short/);
    // a picture whose bytes were changed does not inflate to what the list says
    const list = good.readUInt32LE(8);
    const index = JSON.parse(good.toString('utf8', 12, 12 + list));
    const wrong = Buffer.from(good);
    const at = 12 + list + index['images/a.rgba'][0];
    require('node:zlib').deflateRawSync(Buffer.alloc(10)).copy(wrong, at);
    assert.throws(() => open(write('wrong.wad', wrong))('images/a.rgba'));
});
