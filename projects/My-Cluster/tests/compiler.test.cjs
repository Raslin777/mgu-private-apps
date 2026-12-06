'use strict';
// The compiler the theme page loads (page_compiler.js in the package, made by
// the build from idv7lol's theme compiler): a theme file as the Studio saves
// it goes in, a package the app takes comes out. Run in Node here, with the
// pictures decoded by the PC tool's decoder in place of a browser's canvas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const webFile = path.join(root, '.cache', 'idv7lol', 'dist', 'my_cluster', 'source', 'javascript', 'page_compiler.js');
const cliFile = path.join(root, '.cache', 'compiler', 'compile-theme.cjs');
const skip = fs.existsSync(webFile) && fs.existsSync(cliFile) ? false : 'run the build first (python tools/build.py)';
const { receiver } = require('../apps/my_cluster/core');
const { ThemeLibrary } = require('../apps/my_cluster/usb_themes');

// The file as a browser loads it: no Node around it, no Buffer, no CompressionStream.
function browser() {
    const box = { TextEncoder: TextEncoder, btoa: btoa, console: console, setTimeout: setTimeout };
    vm.runInNewContext(fs.readFileSync(webFile, 'utf8'), box, { filename: 'page_compiler.js' });
    return box.MyClusterCompiler;
}

// An 8-bit RGBA PNG of one colour per quarter, made here.
function png(width, height) {
    const crcTable = [];
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
        const out = Buffer.alloc(8 + data.length + 4);
        out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), 8 + data.length);
        return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
    const raw = Buffer.alloc(height * (1 + width * 4));
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const at = y * (1 + width * 4) + 1 + x * 4;
            raw[at] = x < width / 2 ? 240 : 30; raw[at + 1] = y < height / 2 ? 200 : 60; raw[at + 2] = 90; raw[at + 3] = x === 0 ? 128 : 255;
        }
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const style = { font: 'default', size: 40, weight: 'regular', color: '$text', align: 'center', baseline: 'middle', letterSpacing: 0, uppercase: false };
function theme(change) {
    const doc = {
        schemaVersion: 1, id: 'test-theme', name: 'Test Theme', version: '1.2.3', author: 'tests', description: 'A small theme for the tests.', license: 'CC0-1.0',
        target: { platform: 'idrive7-mgu', display: 'kombi-id7-12.3', renderer: 'cluster-render' },
        vehicleProfile: 'turbo-ice',
        layout: { width: 1920, height: 720, background: '$background', reservedZones: [] },
        palettes: { main: { name: 'Main', colors: { background: '#000000', surface: '#15171b', text: '#f4f3ef', 'text-muted': '#9a9ea6', accent: '#ffe2a0', track: '#1d1b18', success: '#3ddc84', warning: '#ff9a1f', danger: '#ff3b30' } } },
        palette: { default: 'main', byDriveMode: {}, allowManual: true },
        fonts: { default: { family: 'sans' } },
        assets: { mark: { type: 'image', name: 'Mark', data: 'data:image/png;base64,' + png(40, 24).toString('base64'), width: 40, height: 24 } },
        components: [
            { id: 'bg', type: 'rect', x: 0, y: 0, width: 1920, height: 720, props: { fill: '$background', radius: 0 } },
            { id: 'mark', type: 'image', x: 900, y: 300, width: 120, height: 72, props: { asset: 'mark', fit: 'stretch' } },
            { id: 'speed', type: 'text', x: 860, y: 400, width: 200, height: 60, binding: { signal: 'vehicle.speed', unit: 'mph' }, props: { text: '{value}', style: style, format: '0' } }
        ]
    };
    if (change) change(doc);
    return JSON.stringify(doc);
}

const fixed = () => new Date('2026-01-02T03:04:05.000Z');
const decode = url => require(cliFile).decodePicture(url);

// A package through the app's own check, the way the theme page hands it over.
async function taken(bytes) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-compiler-'));
    try {
        const quiet = { info() {}, warn() {}, error() {}, debug() {} };
        const library = new ThemeLibrary({ dataDir: dir, log: quiet });
        const r = receiver(library, bytes.length);
        r.write(Buffer.from(bytes));
        const got = await r.end();
        return { got: got, listed: library.list(), loaded: library.load(got.key) };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('a theme file from the Studio becomes a package the app takes', { skip }, async () => {
    const r = await browser().compile(theme(), { decode: decode, now: fixed });
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    assert.equal(r.fileName, 'test-theme.idv7pkg');
    assert.equal(r.name, 'Test Theme');
    assert.equal(r.layers, 3);
    const bytes = Buffer.from(r.bytes);
    assert.deepEqual([bytes[0], bytes[1]], [0x1f, 0x8b], 'gzip, as the car takes it');
    const pkg = JSON.parse(zlib.gunzipSync(bytes).toString('utf8'));
    assert.equal(pkg.idv7pkg, 1);
    assert.equal(pkg.version, '1.2.3');
    assert.equal(pkg.createdAt, '2026-01-02T03:04:05.000Z');
    assert.equal(pkg.theme.shaders, undefined, 'a package brings no shaders of its own');
    const picture = pkg.theme.images[0];
    assert.deepEqual([picture.w, picture.h, picture.iw, picture.ih], [120, 72, 120, 72], 'the picture is fitted to its layer');
    assert.equal(Buffer.from(pkg.images[picture.file], 'base64').length, 120 * 72 * 4);
    const car = await taken(bytes);
    assert.equal(car.got.name, 'Test Theme');
    assert.equal(car.listed[0].version, '1.2.3');
    assert.equal(car.loaded.theme.pieces.length + car.loaded.theme.images.length, 3);
});

test('the page\'s compiler and the PC tool make the same package', { skip }, async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-compiler-')), 'test-theme.idv7theme');
    try {
        fs.writeFileSync(file, theme());
        const onPc = await require(cliFile).compileFile(file, { now: fixed });
        const inPage = await browser().compile(theme(), { decode: decode, now: fixed });
        assert.equal(onPc.ok, true);
        assert.ok(zlib.gunzipSync(Buffer.from(inPage.bytes)).equals(zlib.gunzipSync(onPc.bytes)));
    } finally { fs.rmSync(path.dirname(file), { recursive: true, force: true }); }
});

test('a theme with a fault is turned down with what is wrong, and nothing is made', { skip }, async () => {
    const compile = text => browser().compile(text, { decode: decode, now: fixed });
    const wrongSize = await compile(theme(doc => { doc.layout.width = 1280; }));
    assert.equal(wrongSize.ok, false);
    assert.equal(wrongSize.bytes, undefined);
    assert.ok(wrongSize.errors.some(e => /1280/.test(e.message)), JSON.stringify(wrongSize.errors));
    const noName = await compile(theme(doc => { delete doc.id; }));
    assert.equal(noName.ok, false);
    assert.match(noName.errors[0].code, /^schema\./);
    assert.match((await compile('not a theme')).errors[0].message, /not a theme file from idv7lol Studio/);
    assert.match((await compile('[1,2]')).errors[0].message, /not a theme file from idv7lol Studio/);
    assert.match((await compile(JSON.stringify({ idv7pkg: 1 }))).errors[0].message, /compiled theme already/);
    // a picture the file only names (the Studio's own files carry theirs inside)
    const outside = await compile(theme(doc => { delete doc.assets.mark.data; doc.assets.mark.path = 'mark.png'; }));
    assert.equal(outside.ok, false);
    assert.match(outside.errors[0].message, /mark \(not inside the file\)/);
    // a picture that will not decode
    const broken = await browser().compile(theme(), { decode: () => Promise.reject(new Error('no')), now: fixed });
    assert.equal(broken.ok, false);
    assert.match(broken.errors[0].message, /could not be read: mark/);
});

test('only pictures inside the file are read: a theme file cannot make the browser fetch anything', { skip }, async () => {
    // without a decoder of the test's own, the file's decoder is used; it turns an address down before any picture is made
    const r = await browser().compile(theme(doc => { doc.assets.mark.data = 'data:image/png;base64,' + 'A'.repeat(8); }), { now: fixed });
    assert.equal(r.ok, false, 'no browser here, so the picture cannot be read');
    const source = fs.readFileSync(webFile, 'utf8');
    assert.match(source, /indexOf\("data:image\/png;base64,"\)!==0/);
    assert.ok(!/XMLHttpRequest|WebSocket|sendBeacon|importScripts|EventSource|\bfetch\(/.test(source), 'the compiler calls nowhere');
    assert.ok(!/require\(|node:/.test(source), 'and is browser code');
});

test('a browser without gzip of its own still sends a file the car inflates', { skip }, () => {
    const c = browser();
    for (const size of [0, 1, 65535, 65536, 200001]) {
        const data = Buffer.alloc(size);
        for (let i = 0; i < size; i++) data[i] = (i * 31 + (i >> 8)) & 255;
        const packed = Buffer.from(c.gzipStored(new Uint8Array(data)));
        assert.ok(zlib.gunzipSync(packed).equals(data), size + ' bytes');
    }
});

test('the file says what it is made from and under which licences', { skip }, () => {
    const head = fs.readFileSync(webFile, 'utf8').slice(0, 800);
    assert.match(head, /theme compiler of idv7lol/);
    assert.match(head, /28098e2965a56a27e43cd6008da9665658d2185d/);
    assert.match(head, /GNU General Public License version 3 or later/);
    assert.match(head, /zod 4\.6\.7.*MIT License/);
});
