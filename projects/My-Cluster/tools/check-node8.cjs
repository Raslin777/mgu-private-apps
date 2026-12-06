'use strict';
// The head unit runs Node 8.16.2. This runs the app's own modules under that
// version: every module must compile, one whole pass is made of the theme
// page over real HTTP - pair, send a file, choose it, remove it, switch off -
// and one of the app's core: the driving-mode rule, and a theme taken in.
// With a build, the built app's page is drawn and each theme that comes with
// the app is put on the cluster from the built app's own files.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const http = require('http');
const assert = require('assert');
const crypto = require('crypto');

if (!/^v8\./.test(process.version)) {
    const root = path.join(__dirname, '..');
    const places = [root].concat(['Camera-Cluster', 'HUD-Blindspot', 'Ai-Coder', 'Road-Sight'].map(name => path.join(root, '..', name)));
    const exe = places.map(place => path.join(place, '.cache', 'node8.exe')).filter(file => fs.existsSync(file))[0];
    if (!exe) { console.error('No Node 8 found (looked for .cache/node8.exe here and beside the other apps).'); process.exit(1); }
    const result = require('child_process').spawnSync(exe, [__filename], { stdio: 'inherit' });
    if (result.error) console.error(result.error.message);
    process.exit(result.error ? 1 : result.status);
}

const app = path.join(__dirname, '..', 'apps', 'my_cluster');
const own = fs.readdirSync(app).filter(f => /\.js$/.test(f));
for (const file of own)
    new vm.Script('(function(require,module,exports){' + fs.readFileSync(path.join(app, file), 'utf8') + '\n})', { filename: file });

const ThemePage = require(path.join(app, 'upload')).ThemePage;

function ask(port, method, url, headers, body) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: port, method: method, path: url, headers: headers || {}, agent: false }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const raw = Buffer.concat(chunks);
                let json = null;
                try { json = JSON.parse(raw.toString('utf8')); } catch (e) { json = null; }
                resolve({ status: res.statusCode, headers: res.headers, raw: raw, json: json });
            });
        });
        req.on('error', reject);
        req.end(body);
    });
}

async function run() {
    const shelf = [{ key: 'night', name: 'Night', uploaded: false, current: true }];
    const got = [];
    const compilerFile = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'my-cluster-node8-')), 'page_compiler.js');
    fs.writeFileSync(compilerFile, crypto.randomBytes(300000));
    const page = new ThemePage({
        port: 0, addresses: () => [], compilerFile: compilerFile,
        handlers: {
            state: () => ({ status: 'ok', themes: shelf }),
            allowed: () => '',
            receive(name) {
                const chunks = [];
                return {
                    write(chunk) { chunks.push(chunk); },
                    end() { got.push(Buffer.concat(chunks)); shelf.push({ key: 'up:x', name: name, uploaded: true, current: false }); return Promise.resolve({ key: 'up:x', name: name }); },
                    abort() {}
                };
            },
            choose(key) { shelf.forEach(x => { x.current = x.key === key; }); return ''; },
            remove(key) { shelf.splice(shelf.findIndex(x => x.key === key), 1); return ''; }
        }
    });
    await page.start();
    const port = page.port;
    assert.strictEqual((await ask(port, 'GET', '/')).status, 200);
    // the compiler for theme files is handed to the browser as a file (it never runs here)
    const handed = await ask(port, 'GET', '/compiler.js');
    assert.strictEqual(handed.status, 200);
    assert.ok(handed.raw.equals(fs.readFileSync(compilerFile)));
    assert.strictEqual((await ask(port, 'GET', '/api/state')).status, 401);
    const code = JSON.stringify({ code: page.code });
    const paired = await ask(port, 'POST', '/api/pair', { 'content-type': 'application/json', 'content-length': Buffer.byteLength(code) }, code);
    assert.strictEqual(paired.status, 200);
    const token = paired.json.token;
    const bytes = crypto.randomBytes(2 * 1024 * 1024 + 3);
    const sent = await ask(port, 'POST', '/api/theme', { 'x-link-token': token, 'content-type': 'application/octet-stream', 'content-length': bytes.length, 'x-file-name': encodeURIComponent('my theme.idv7pkg') }, bytes);
    assert.strictEqual(sent.status, 200);
    assert.ok(got[0].equals(bytes));
    assert.strictEqual(sent.json.installed.name, 'my theme.idv7pkg');
    const key = JSON.stringify({ key: 'up:x' });
    const json = { 'x-link-token': token, 'content-type': 'application/json', 'content-length': Buffer.byteLength(key) };
    const chosen = await ask(port, 'POST', '/api/choose', json, key);
    assert.strictEqual(chosen.status, 200);
    assert.strictEqual(chosen.json.themes[1].current, true);
    assert.strictEqual((await ask(port, 'POST', '/api/remove', json, key)).json.themes.length, 1);
    const source = await ask(port, 'POST', '/api/theme', { 'x-link-token': token, 'content-type': 'application/octet-stream', 'content-length': 10, 'x-file-name': 'a.idv7theme' }, Buffer.alloc(10));
    assert.strictEqual(source.status, 415);
    page.stop();
    assert.strictEqual(page.running, false);
    console.log('Node ' + process.version + ': ' + own.length + ' module(s) compile; theme page pass OK (compiler file handed out, pair, 2 MiB file, choose, remove, refuse, off)');
    await corePass();
    await pagePass();
    await builtInPass();
}

// The built app's entry file and its page, drawn on the kit's software canvas (tools/preview.cjs),
// when there is a build: every screen must come out as a picture under this Node too.
async function pagePass() {
    const preview = require(path.join(__dirname, 'preview.cjs'));
    if (!preview.built) { console.log('Node ' + process.version + ': page pass skipped (no build yet: python tools/build.py)'); return; }
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'my-cluster-node8-page-'));
    try {
        const files = await preview.draw(dir);
        assert.strictEqual(files.length, 8);
        files.forEach(file => assert.ok(fs.statSync(file).size > 20000, path.basename(file) + ' is a drawn picture'));
        console.log('Node ' + process.version + ': page pass OK (the built app started and drew ' + files.length + ' screens)');
    } finally { removeDir(dir); }
}

// The themes that come with the app, from the built app's own files: each one chosen, started
// and put on the cluster in Comfort on the tests' stand-ins, and every picture of the three
// that carry pictures unpacked from its picture file (pictures.js) at the size its layer needs.
async function builtInPass() {
    const stage = path.join(__dirname, '..', '.cache', 'idv7lol', 'dist', 'my_cluster', 'source', 'javascript');
    if (!fs.existsSync(path.join(stage, 'core.js'))) { console.log('Node ' + process.version + ': built-in themes pass skipped (no build yet: python tools/build.py)'); return; }
    const fakes = require(path.join(__dirname, '..', 'tests', 'fakes.cjs'));
    const built = require(path.join(stage, 'core'));
    const index = require(path.join(stage, 'themes_index'));
    assert.strictEqual(index.themes.filter(entry => entry.pictures).length, 3);
    let pictures = 0;
    let bytes = 0;
    let slowest = 0;
    for (const entry of index.themes) {
        const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'my-cluster-node8-theme-'));
        const lines = [];
        const settings = fakes.settings({ show: 'on', clusterTheme: entry.id });
        const vehicle = fakes.vehicle();
        let now = 1000000;
        const started = Date.now();
        const core = built.makeCore(
            { settings: settings, log: fakes.logTo(lines), spec: { version: '0.1.1' }, dataDir: dir, signals: {} },
            { startVehicle: () => vehicle, client: fakes.client(), carOffset: () => null, usbRoots: [path.join(dir, 'no-sticks')],
                settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] } }
        );
        try {
            vehicle.store.set('drive.mode', 'COMFORT', now);
            for (let i = 0; i < 60; i++) { now += 1000 / 60; vehicle.store.set('engine.rpm', 900, now); vehicle.store.set('vehicle.speed', 0, now); core.engine.tick(); }
            slowest = Math.max(slowest, Date.now() - started);
            assert.strictEqual(core.current().key, entry.id);
            assert.strictEqual(core.engine.shown, true, entry.name + ' is on the cluster in Comfort');
            assert.strictEqual(core.engine.status().theme, entry.id);
            assert.deepStrictEqual(lines.filter(line => /^(warn|error) /.test(line)), [], entry.name + ' loads without a complaint');
            const theme = core.current().theme;
            if (entry.pictures) theme.images.forEach(image => {
                const pixels = core.current().picture(image.file);
                assert.strictEqual(pixels.length, image.iw * image.ih * 4, image.file);
                pictures += 1;
                bytes += pixels.length;
            });
            assert.ok(!fs.existsSync(path.join(dir, 'themes')), 'nothing is unpacked into the data folder');
        } finally {
            core.stop();
            removeDir(dir);
        }
    }
    console.log('Node ' + process.version + ': built-in themes pass OK (' + index.themes.length + ' themes on the cluster from the built app, ' + pictures + ' picture layers, ' +
        (bytes / 1048576).toFixed(1) + ' MiB of pixels unpacked from their picture files; slowest start ' + slowest + ' ms on this PC)');
}

// Node 8 has no fs.rmSync.
function removeDir(dir) {
    try {
        fs.readdirSync(dir).forEach(name => {
            const file = path.join(dir, name);
            if (fs.lstatSync(file).isDirectory()) removeDir(file); else fs.unlinkSync(file);
        });
        fs.rmdirSync(dir);
    } catch (e) { /* left for the system's own clean-up */ }
}

// The app's core as the head unit runs it, on the tests' stand-ins for the car and the render
// service: the driving-mode rule end to end, then a theme taken in, chosen and removed.
async function corePass() {
    const fakes = require(path.join(__dirname, '..', 'tests', 'fakes.cjs'));
    const makeCore = require(path.join(app, 'core')).makeCore;
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'my-cluster-node8-'));
    const settings = fakes.settings({ show: 'on' });
    const vehicle = fakes.vehicle();
    let now = 1000000;
    const core = makeCore(
        { settings: settings, log: fakes.quiet, spec: { version: '0.1.0' }, dataDir: dir, signals: {} },
        { startVehicle: () => vehicle, client: fakes.client(), carOffset: () => -300, usbRoots: [path.join(dir, 'no-sticks')],
            settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] } }
    );
    try {
        const run = () => { for (let i = 0; i < 60; i++) { now += 1000 / 60; vehicle.store.set('engine.rpm', 900, now); core.engine.tick(); } };
        const mode = value => { vehicle.store.set('drive.mode', value, now); run(); };
        run();
        assert.strictEqual(core.engine.shown, false, 'no driving mode named yet');
        mode('COMFORT');
        assert.strictEqual(core.engine.shown, true, 'up in Comfort');
        mode('SPORT');
        assert.strictEqual(core.engine.shown, false, 'down in Sport');
        mode('COMFORT');
        assert.strictEqual(core.engine.shown, true, 'up again in Comfort');
        settings.set('show', 'off');
        run();
        assert.strictEqual(core.engine.shown, false, 'down when switched off');

        const handlers = core.themePage.handlers;
        const bytes = fakes.themePackage({ id: 'node8-theme', name: 'Node 8 theme' });
        const receiver = handlers.receive('node8.idv7pkg', bytes.length);
        for (let i = 0; i < bytes.length; i += 4096) receiver.write(bytes.slice(i, i + 4096));
        const got = await receiver.end();
        assert.strictEqual(got.name, 'Node 8 theme');
        assert.strictEqual(handlers.state().themes.length, 5);
        assert.strictEqual(handlers.choose(got.key), '');
        assert.strictEqual(core.current().key, got.key);
        assert.strictEqual(handlers.remove(got.key), '');
        assert.strictEqual(handlers.state().themes.length, 4);
        assert.strictEqual(core.current().theme.name, 'Night Minimal');
        const bad = handlers.receive('bad.idv7pkg', 10);
        bad.write(Buffer.alloc(10));
        let refused = null;
        try { await bad.end(); } catch (e) { refused = e; }
        assert.ok(refused, 'a file that is no theme package is refused');
    } finally {
        core.stop();
        removeDir(dir);
    }
    console.log('Node ' + process.version + ': core pass OK (Comfort gate up and down, theme taken in, chosen, removed, a bad file refused)');
}
run().catch(error => { console.error(error && error.stack || error); process.exit(1); });
