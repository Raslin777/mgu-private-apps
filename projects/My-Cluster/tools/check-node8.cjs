'use strict';
// The head unit runs Node 8.16.2. This runs the app's own modules under that
// version: every module must compile, one whole pass is made of the theme
// page over real HTTP - pair, send a file, choose it, remove it, switch off -
// one of the app's core: the driving-mode rule, and a theme taken in, and one of
// the themes online on stand-ins (no network is asked): a signed list, a theme
// fetched, checked and put on show, a library added and taken off again.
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
    await onlinePass();
    await pagePass();
    await builtInPass();
    await storagePass();
}

// The built app's entry file and its page, drawn on the kit's software canvas (tools/preview.cjs),
// when there is a build: every screen must come out as a picture under this Node too.
async function pagePass() {
    const preview = require(path.join(__dirname, 'preview.cjs'));
    if (!preview.built) { console.log('Node ' + process.version + ': page pass skipped (no build yet: python tools/build.py)'); return; }
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'my-cluster-node8-page-'));
    try {
        const files = await preview.draw(dir);
        assert.strictEqual(files.length, preview.shots);
        assert.ok(files.length >= 13, 'the screens of online themes and of the libraries are among them');
        files.forEach(file => assert.ok(fs.statSync(file).size > 20000, path.basename(file) + ' is a drawn picture'));
        console.log('Node ' + process.version + ': page pass OK (the built app started and drew ' + files.length + ' screens)');
    } finally { removeDir(dir); }
}

// The themes that come with the app, from the built app's own files: each one chosen, started
// and put on the cluster in Comfort on the tests' stand-ins, and every picture of the two
// that carry pictures unpacked from its picture file (pictures.js) at the size its layer needs.
async function builtInPass() {
    const stage = path.join(__dirname, '..', '.cache', 'idv7lol', 'dist', 'my_cluster', 'source', 'javascript');
    if (!fs.existsSync(path.join(stage, 'core.js'))) { console.log('Node ' + process.version + ': built-in themes pass skipped (no build yet: python tools/build.py)'); return; }
    const fakes = require(path.join(__dirname, '..', 'tests', 'fakes.cjs'));
    const built = require(path.join(stage, 'core'));
    const index = require(path.join(stage, 'themes_index'));
    assert.strictEqual(index.themes.filter(entry => entry.pictures).length, 2);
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
            { settings: settings, log: fakes.logTo(lines), spec: { version: '0.1.2' }, dataDir: dir, signals: {} },
            { startVehicle: () => vehicle, client: fakes.client(), carOffset: () => null, get: noNetwork, lease: () => null,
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

// No pass here asks a network: a core that is given no stand-in for its requests has this one.
function noNetwork() { throw new Error('the check reached for the network'); }

// Themes online as the head unit's Node runs them, on a stand-in for the network: the list of a
// library is taken only with the signature of its key (checked by this Node's own crypto), a
// theme is fetched, checked, saved and put on show, a library is added by name and taken off, and
// the app's own request refuses what is not https or not a library's host before it connects.
async function onlinePass() {
    const fakes = require(path.join(__dirname, '..', 'tests', 'fakes.cjs'));
    const sources = require(path.join(app, 'sources'));
    const net = require(path.join(app, 'net'));
    const certs = require(path.join(app, 'certs'));
    const makeCore = require(path.join(app, 'core')).makeCore;
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'my-cluster-node8-online-'));
    const key = fakes.signer();
    const other = fakes.signer();
    const library = Object.assign(sources.librarySource(), { keys: [key.publicKey] });
    const bytes = fakes.themePackage({ id: 'node8-online', name: 'Node 8 online' });
    const item = fakes.catalogItem(bytes, { id: 'node8-online', name: 'Node 8 online' });
    const files = {};
    files[library.base + 'catalog.json'] = fakes.catalogFile([item], { sign: other.sign });
    files[library.base + 'themes/node8-online.idv7pkg'] = bytes;
    const web = fakes.network(files);
    const settings = fakes.settings({ online: 'on' });
    const vehicle = fakes.vehicle();
    let now = 1000000;
    const core = makeCore(
        { settings: settings, log: fakes.quiet, spec: { version: '0.2.1' }, dataDir: dir, signals: {} },
        { startVehicle: () => vehicle, client: fakes.client(), carOffset: () => null, get: web.get, lease: () => ({ dns: ['10.0.0.1'], interface: 'wlan0' }),
            sources: added => [library].concat(added.map(repo => sources.githubSource(repo))),
            settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] } }
    );
    const online = core.online;
    const settle = () => fakes.until(() => !online.busy && web.open === 0, 'the library to be done');
    const again = () => { online.stores.forEach(store => { store.triedAt = 0; store.loadedAt = 0; }); online.look(true); return settle(); };
    try {
        online.look(true);
        await settle();
        assert.ok(/not signed by the My Cluster library/.test(online.summary()[0].error), 'a list signed with another key is refused: ' + online.summary()[0].error);
        assert.strictEqual(online.entries().length, 0);
        files[library.base + 'catalog.json'] = fakes.catalogFile([item], { sign: key.sign, seq: 2 });
        await again();
        assert.strictEqual(online.summary()[0].error, '');
        assert.strictEqual(online.entries().length, 1);
        const meta = await new Promise((resolve, reject) => online.install(online.entries()[0], (err, m) => (err ? reject(err) : resolve(m))));
        core.chooseTheme(meta.key);
        assert.strictEqual(core.current().theme.name, 'Node 8 online');
        assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'themes', 'node8-online', 'meta.json'), 'utf8')).source, 'library');
        assert.strictEqual(online.entries().length, 0);
        // a library a driver adds: no signature, the same check of every theme
        assert.strictEqual(online.add('https://github.com/Someone/Their-Themes'), '');
        const theirs = sources.githubSource('Someone/Their-Themes');
        const second = fakes.themePackage({ id: 'node8-theirs', name: 'Node 8 theirs' });
        files[theirs.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(second, { id: 'node8-theirs', name: 'Node 8 theirs' }),
            fakes.catalogItem(second, { id: 'node8-elsewhere', url: 'https://example.com/x.idv7pkg' })]);
        await again();
        assert.deepStrictEqual(online.entries().map(e => [e.item.id, e.source.added]), [['node8-theirs', true]], 'a theme kept on another host is not listed');
        assert.strictEqual(online.remove(theirs.id), '');
        assert.strictEqual(online.summary().length, 1);
        assert.strictEqual(web.most, 1, 'one request at a time');
        assert.ok(web.asked.every(r => r.hosts.length === 1 && r.hosts[0] === 'raw.githubusercontent.com'));
        // switched off: nothing more is asked
        const asked = web.asked.length;
        settings.set('online', 'off');
        assert.strictEqual(online.look(true), false);
        assert.strictEqual(web.asked.length, asked);
        // the request itself, with no connection made
        const refuse = (url, opts) => new Promise(resolve => net.get(url, Object.assign({ connect: () => { throw new Error('a connection was opened'); } }, opts), err => resolve(err ? err.message : '')));
        assert.ok(/only https/.test(await refuse('http://raw.githubusercontent.com/a/b/HEAD/catalog.json', { hosts: ['raw.githubusercontent.com'], maxBytes: 10 })));
        assert.ok(/not a store address/.test(await refuse('https://example.com/a', { hosts: ['raw.githubusercontent.com'], maxBytes: 10 })));
        assert.ok(certs.nodeRoots().length > 50, 'this Node carries the roots a certificate is checked against');
    } finally {
        core.stop();
        removeDir(dir);
    }
    console.log('Node ' + process.version + ': online pass OK (a list with the wrong signature refused, a signed one read, a theme fetched, checked and put on show, a library added and taken off; no network asked)');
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

// Room in the data folder (0.2.6) with this Node's zlib and fs: a theme saved with its pictures
// packed, one kept unpacked as before 0.2.6 packed without a picture changing, the car's name for a
// full quota, and the answers of df and quota read (made up here: nothing is run).
async function storagePass() {
    const fakes = require(path.join(__dirname, '..', 'tests', 'fakes.cjs'));
    const usb = require(path.join(app, 'usb_themes'));
    const space = require(path.join(app, 'space'));
    const opts = { appVersion: require(path.join(app, 'core')).BASE_VERSION, shaders: require(path.join(app, 'shaders')), fonts: ['sans'] };
    const pkg = (id, px) => fakes.themePackage({ id: id, change(p) {
        p.theme.images.push({ key: 'pic', file: 'images/p.rgba', x: 10, y: 10, w: 256, h: 128, iw: 256, ih: 128, z: 50, opacity: 1 });
        p.images['images/p.rgba'] = px.toString('base64');
    } });
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'my-cluster-node8-room-'));
    try {
        const lib = new usb.ThemeLibrary({ dataDir: dir, log: fakes.quiet });
        const px = Buffer.alloc(256 * 128 * 4, 0);
        crypto.randomBytes(4096).copy(px, 1000);
        const bytes = pkg('node8-packed', px);
        lib.install(usb.readPackage(bytes, opts), 'h1', 'page');
        assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'themes', 'node8-packed')).sort(), ['meta.json', 'pictures.wad', 'theme.json']);
        assert.ok(lib.load('usb:node8-packed').picture('images/p.rgba').equals(px), 'the picture as it came');
        // as 0.2.5 kept it: loose
        const old = path.join(dir, 'themes', 'node8-old');
        fs.mkdirSync(old);
        fs.mkdirSync(path.join(old, 'images'));
        fs.writeFileSync(path.join(old, 'images', 'p.rgba'), px);
        fs.writeFileSync(path.join(old, 'theme.json'), fs.readFileSync(path.join(dir, 'themes', 'node8-packed', 'theme.json')));
        fs.writeFileSync(path.join(old, 'meta.json'), JSON.stringify({ id: 'node8-old', name: 'old', version: '1', hash: 'h0' }));
        const shown = lib.load('usb:node8-old');
        assert.ok(shown.picture('images/p.rgba').equals(px));
        assert.deepStrictEqual(lib.unpacked().map(t => t.id), ['node8-old']);
        assert.ok(lib.packOne('node8-old') > 100000, 'room made');
        assert.ok(!fs.existsSync(path.join(old, 'images')));
        assert.ok(shown.picture('images/p.rgba').equals(px), 'the copy on show takes it from the new file');
        assert.strictEqual(lib.tidy(), 0);
        const car = new Error('Unknown system error -122: Unknown system error -122, write');
        car.errno = -122;
        car.code = 'Unknown system error -122';
        assert.ok(usb.isFull(car));
        assert.ok(/disk quota/.test(usb.storageReason(car)));
        const df = space.parseDf([
            'Filesystem 1024-blocks Used Available Capacity Mounted on',
            '/dev/mmcblk0p20 7935392 6210116 1315212 83% /var/opt',
            ''
        ].join('\n'));
        assert.strictEqual(df.free, 1315212 * 1024);
        const q = space.parseQuota([
            'Disk quotas for user oap_1007 (uid 1007):',
            ' Filesystem blocks quota limit grace files quota limit grace',
            '/dev/mmcblk0p20 45120* 51200 51200 6days 83 0 0',
            ''
        ].join('\n'), df.device);
        assert.deepStrictEqual(q, { used: 45120 * 1024, limit: 51200 * 1024 });
    } finally {
        removeDir(dir);
    }
    console.log('Node ' + process.version + ': storage pass OK (pictures packed on install and read back, a theme kept loose packed while on show, the car\'s -122 read as a full quota, df and quota answers read)');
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
        { startVehicle: () => vehicle, client: fakes.client(), carOffset: () => -300, get: noNetwork, lease: () => null,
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
        assert.strictEqual(handlers.state().themes.length, 4);
        assert.strictEqual(handlers.choose(got.key), '');
        assert.strictEqual(core.current().key, got.key);
        assert.strictEqual(handlers.remove(got.key), '');
        assert.strictEqual(handlers.state().themes.length, 3);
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
