'use strict';
// The built package: what a head unit would be given. Run `python tools/build.py`
// first; without a package for the current version these tests are skipped.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const { tempDir, removeDir } = require('./helpers.cjs');
const fakes = require('./fakes.cjs');

const root = path.join(__dirname, '..');
const app = path.join(root, 'apps', 'my_cluster');
const spec = JSON.parse(fs.readFileSync(path.join(app, 'app.json'), 'utf8'));
const archive = path.join(root, 'dist', 'my_cluster@' + spec.version + '.tgz');
const skip = !fs.existsSync(archive) && 'no built package';

function unpack() {
    const bytes = zlib.gunzipSync(fs.readFileSync(archive));
    const files = new Map();
    let long = null;
    for (let at = 0; at + 512 <= bytes.length;) {
        const header = bytes.subarray(at, at + 512);
        let name = header.subarray(0, 100).toString().replace(/\0.*$/, '');
        if (!name) break;
        const prefix = header.subarray(345, 500).toString().replace(/\0.*$/, '');
        if (prefix) name = prefix + '/' + name;
        const size = parseInt(header.subarray(124, 136).toString().replace(/\0.*$/, '').trim() || '0', 8);
        const type = header[156];
        const data = bytes.subarray(at + 512, at + 512 + size);
        if (type === 76) long = data.toString().replace(/\0.*$/, ''); // a long name for the next entry
        else {
            if (long) { name = long; long = null; }
            if (type === 48 || type === 0) files.set(name, data);
        }
        at += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
}

test('the package is this app, starts with the head unit, and asks for internet (for themes online, off until switched on)', { skip }, () => {
    const files = unpack();
    const pkg = JSON.parse(files.get('package/package.json'));
    assert.equal(pkg.name, 'my_cluster');
    assert.equal(pkg.version, spec.version);
    assert.equal(pkg.version, JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
    assert.equal(pkg.license, 'GPL-3.0-or-later');
    assert.deepEqual(pkg.mguHmi, ['ID7']);
    assert.equal(pkg.mguAppStartType, 'autostart', 'the layout comes up without opening the app');
    assert.equal(pkg.mguInternet, true, 'without it the head unit gives the app no way out, and no theme online');
    assert.equal(spec.settings.filter(s => s.key === 'online')[0].default, 'off', 'and nothing is asked until the driver switches it on');
    assert.equal(pkg.oapAppSettings.loggingId, 'MYCL');
});

test('it holds the current source, the licences and the notice', { skip }, () => {
    const files = unpack();
    for (const file of fs.readdirSync(app).filter(f => /\.(js|wad)$/.test(f) || f === 'LICENSE' || f === 'NOTICE')) {
        const packaged = 'package/javascript/' + (file === 'main.js' ? 'app.js' : file);
        assert.ok(files.has(packaged), packaged);
        assert.ok(files.get(packaged).equals(fs.readFileSync(path.join(app, file))), file + ' is the current source');
    }
    for (const file of ['LICENSE', 'NOTICE', 'LICENSES/MIT-app-kit.txt', 'LICENSES/MIT-zod.txt', 'LICENSES/OFL-1.1-Barlow.txt'])
        assert.ok(files.has('package/' + file), file);
    const notice = files.get('package/NOTICE').toString();
    assert.match(notice, /changed copy of the car app of idv7lol, version 0\.2\.34/);
    assert.match(notice, /28098e2965a56a27e43cd6008da9665658d2185d/);
    assert.match(notice, /6ea6e491fab2290e7e73b76d18f685b81f2c819a/);
    assert.match(notice, /Mozilla Public License 2\.0/);
    assert.match(notice, /page_compiler\.js/);
    assert.match(notice, /zod 4\.6\.7/);
    assert.match(files.get('package/LICENSE').toString(), /GNU GENERAL PUBLIC LICENSE\s+Version 3/);
    const icon = files.get('package/rhmiData/variantGroups/Common/images/my_cluster_icon.png');
    assert.ok(icon.equals(fs.readFileSync(path.join(app, 'icon.png'))), 'the app\'s own icon');
});

test('it leaves out BMW\'s SDK, the kit\'s word lists for its other apps and every theme but the three that come with it', { skip }, () => {
    const files = unpack();
    const names = [...files.keys()];
    assert.ok(!names.some(name => /node_modules/.test(name)), 'no SDK');
    assert.ok(!names.some(name => /javascript\/kit\/locales\//.test(name)), 'no translation tables');
    assert.ok(!names.some(name => /qrlog-dict/.test(name)), 'nor the dictionary of log words the kit has for all its apps');
    assert.match(files.get('package/javascript/kit/qrlog.js').toString(), /catch \(e\) \{ dict = false; \}/, 'which the kit runs without');
    const locale = JSON.parse(files.get('package/javascript/kit/locale.json'));
    assert.equal(locale.language, 'en');
    assert.deepEqual(locale.strings, {});
    // themes online: the reader of a library, the request, the check of a certificate, the keys and the list of libraries
    for (const part of ['online.js', 'sources.js', 'store.js', 'net.js', 'certs.js', 'store_keys.js', 'library_keys.js'])
        assert.ok(files.has('package/javascript/' + part), part);
    assert.ok(!names.some(name => /private|secret|\.pem$|\.key$/i.test(name)), 'no key file');
    for (const [name, data] of files)
        if (/\.(js|json|txt)$/.test(name)) assert.ok(data.indexOf('PRIVATE KEY') < 0, name + ' holds no private key');
    assert.deepEqual(names.filter(name => /javascript\/theme_/.test(name)).sort(), [
        'package/javascript/theme_g12_arrowhead_serif.js', 'package/javascript/theme_g12_arrowhead_serif.wad',
        'package/javascript/theme_g12_chicane.js', 'package/javascript/theme_g12_chicane.wad',
        'package/javascript/theme_idv7lol_night_minimal.js'
    ]);
    assert.ok(!names.some(name => /\.(idv7theme|idv7pkg|pem|key|exe|bin)$/i.test(name)), 'no theme file, key or program');
    // the list of themes names those three and no other, and the Theme setting offers the same three
    const listed = require(path.join(app, 'themes_index')).themes.map(t => t.id);
    assert.deepEqual(listed, ['idv7lol-night-minimal', 'g12-arrowhead-serif', 'g12-chicane']);
    assert.deepEqual(spec.settings.filter(s => s.key === 'clusterTheme')[0].options.map(o => o[0]), listed);
    const index = files.get('package/javascript/themes_index.js');
    assert.ok(index.equals(fs.readFileSync(path.join(app, 'themes_index.js'))));
    // the head unit has little room: the whole package stays small
    assert.ok(fs.statSync(archive).size < 3 * 1024 * 1024, 'under 3 MiB packed');
    let unpacked = 0;
    for (const data of files.values()) unpacked += data.length;
    assert.ok(unpacked < 6 * 1024 * 1024, 'under 6 MiB on the head unit');
});

// The app as the package holds it, in a folder of its own, so its modules can be loaded here.
function unpackedApp(t) {
    const dir = tempDir('package');
    t.after(() => removeDir(dir));
    for (const [name, data] of unpack()) {
        if (name.indexOf('package/javascript/') !== 0) continue;
        const target = path.join(dir, name.slice('package/javascript/'.length));
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, data);
    }
    return dir;
}
const compileTool = path.join(root, '.cache', 'compiler', 'compile-theme.cjs');

test('each theme made for this app is the theme the theme page would take from its file, pictures and all', { skip: skip || (!fs.existsSync(compileTool) && 'no compiler built') }, async t => {
    const dir = unpackedApp(t);
    const built = require(path.join(dir, 'core'));
    const { ThemeLibrary } = require(path.join(dir, 'usb_themes'));
    const index = require(path.join(dir, 'themes_index'));
    const own = index.themes.filter(entry => entry.pictures);
    assert.deepEqual(own.map(entry => entry.name), ['Arrowhead Serif', 'Chicane']);
    assert.deepEqual(fs.readdirSync(path.join(root, 'themes')).sort(), own.map(entry => entry.id + '.idv7theme').sort(), 'their sources, and nothing else, are in themes/');
    const compiler = require(compileTool);
    const data = tempDir('sent');
    t.after(() => removeDir(data));
    const library = new ThemeLibrary({ dataDir: data, log: fakes.quiet });
    for (const entry of own) {
        assert.ok(!fs.existsSync(path.join(app, entry.module + '.js')) && !fs.existsSync(path.join(app, entry.pictures)), 'made by the build, not kept among the app\'s own files');
        const loaded = built.loadTheme(entry.id);
        assert.equal(loaded.key, entry.id);
        assert.equal(loaded.theme.name, entry.name);
        assert.deepEqual(Object.keys(loaded.theme.palettes), entry.palettes);
        // the same file, compiled as the theme page compiles it and taken in as the page's upload is
        const compiled = await compiler.compileFile(path.join(root, 'themes', entry.id + '.idv7theme'), { now: () => new Date('2026-12-05T00:00:00Z') });
        assert.equal(compiled.ok, true);
        assert.deepEqual(compiled.warnings, [], 'no warning: a theme with one is not built in');
        const receiver = built.receiver(library, compiled.bytes.length);
        receiver.write(compiled.bytes);
        const sent = built.loadTheme((await receiver.end()).key, library);
        assert.deepEqual(loaded.theme, sent.theme);
        const pictures = loaded.theme.images.map(image => [image.file, image.iw * image.ih * 4])
            .concat(loaded.theme.pieces.filter(piece => piece.texture).map(piece => [piece.texture.file, piece.texture.w * piece.texture.h * (piece.texture.format === 'r8' ? 1 : 4)]));
        assert.ok(pictures.length >= 10, entry.name + ' has pictures');
        for (const [file, bytes] of pictures) {
            const pixels = loaded.picture(file);
            assert.equal(pixels.length, bytes, file);
            assert.ok(pixels.equals(sent.picture(file)), file + ' is the picture the page would have saved');
        }
        assert.throws(() => loaded.picture('images/none.rgba'), /no picture/);
        assert.throws(() => loaded.picture('constructor'), /no picture/);
    }
    // packed, the two take a fraction of the room their pixels would take in the data folder
    const packed = own.reduce((sum, entry) => sum + fs.statSync(path.join(dir, entry.pictures)).size, 0);
    assert.ok(packed < 1600 * 1024, 'under 1.6 MiB of pictures for the two');
});

test('each theme that comes with the app goes on the cluster with all its layers and every picture', { skip }, t => {
    const dir = unpackedApp(t);
    const built = require(path.join(dir, 'core'));
    const index = require(path.join(dir, 'themes_index'));
    for (const entry of index.themes) {
        const data = tempDir('built-in');
        const lines = [];
        const settings = fakes.settings({ show: 'on', clusterTheme: entry.id });
        const vehicle = fakes.vehicle();
        const client = fakes.client();
        let now = 1000000;
        const core = built.makeCore(
            { settings: settings, log: fakes.logTo(lines), spec: { version: spec.version }, dataDir: data, signals: {} },
            { startVehicle: () => vehicle, client: client, carOffset: () => null, get: () => { throw new Error('a test reached for the network'); }, lease: () => null, settleMs: 0, now: () => now, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] } }
        );
        t.after(() => { core.stop(); removeDir(data); });
        // count what the engine asks the theme's picture file for
        const loaded = core.current();
        const asked = [];
        if (loaded.picture) { const real = loaded.picture; loaded.picture = name => { asked.push(name); return real(name); }; }
        assert.equal(typeof loaded.picture, entry.pictures ? 'function' : 'undefined');
        vehicle.store.set('drive.mode', 'COMFORT', now);
        for (let i = 0; i < 60; i++) { now += 1000 / 60; vehicle.store.set('engine.rpm', 900, now); vehicle.store.set('vehicle.speed', 0, now); core.engine.tick(); }
        assert.equal(core.current().key, entry.id, entry.name);
        assert.equal(core.engine.shown, true, entry.name + ' is on the cluster in Comfort');
        const status = core.engine.status();
        assert.equal(status.theme, entry.id);
        const theme = core.current().theme;
        assert.ok(status.layers >= theme.pieces.length + theme.images.length, entry.name + ': ' + status.layers + ' layers');
        if (entry.pictures) {
            const wanted = theme.images.map(image => image.file).concat(theme.pieces.filter(piece => piece.texture).map(piece => piece.texture.file));
            assert.deepEqual(Array.from(new Set(asked)).sort(), Array.from(new Set(wanted)).sort(), entry.name + ': the engine took every picture from the picture file');
        }
        assert.deepEqual(lines.filter(line => /^(warn|error) /.test(line)), [], entry.name + ' loads without a complaint');
        // the built-in themes take no room in the data folder
        assert.ok(!fs.existsSync(path.join(data, 'themes')));
    }
});

test('it holds the theme compiler for the theme page: one file a browser loads, made by the build', { skip }, () => {
    const files = unpack();
    const compiler = files.get('package/javascript/page_compiler.js');
    assert.ok(compiler, 'page_compiler.js');
    assert.ok(!fs.existsSync(path.join(app, 'page_compiler.js')), 'it is made by the build, not kept among the app\'s own files');
    const text = compiler.toString('utf8');
    assert.match(text.slice(0, 800), /theme compiler of idv7lol[\s\S]*6ea6e491fab2290e7e73b76d18f685b81f2c819a[\s\S]*zod 4\.6\.7/);
    assert.match(text, /var MyClusterCompiler=/);
    assert.ok(!/require\(|node:|XMLHttpRequest|WebSocket|\bfetch\(/.test(text), 'browser code that calls nowhere');
    assert.ok(compiler.length < 400 * 1024, 'under 400 KiB on the head unit');
    // the app serves it and never loads it itself
    const own = fs.readdirSync(app).filter(f => /\.js$/.test(f)).map(f => fs.readFileSync(path.join(app, f), 'utf8')).join('\n');
    assert.ok(!/require\(['"]\.\/page_compiler/.test(own));
    assert.match(fs.readFileSync(path.join(app, 'upload.js'), 'utf8'), /paths\.join\(__dirname, 'page_compiler\.js'\)/);
});

test('the settings it comes with: off, Comfort only, the car\'s own bottom strip, Check Control kept free, no questions to the engine unit', { skip }, () => {
    const files = unpack();
    const packed = JSON.parse(files.get('package/javascript/kit/app-spec.json'));
    assert.equal(packed.id, 'my_cluster');
    const byKey = {};
    packed.settings.forEach(s => { byKey[s.key] = s; });
    assert.equal(byKey.show.default, 'off');
    assert.equal(byKey.showIn.default, 'comfort');
    assert.deepEqual(byKey.showIn.options.map(o => (Array.isArray(o) ? o[0] : o.value !== undefined ? o.value : o)), ['comfort', 'comfort-adaptive', 'any']);
    // since 0.2.2 only where Theme per driving mode starts: kept by the app, not on a screen
    assert.equal(byKey.showIn.hidden, true);
    assert.equal(byKey.checkControl.default, 'on');
    assert.equal(byKey.bottomStrip.default, 'car');
    assert.equal(byKey.engineUnit.default, 'off');
    assert.equal(byKey.timeZone.default, 'car');
    assert.equal(byKey.clusterTheme.default, 'idv7lol-night-minimal');
    // since 0.2.4 the app's own row with every theme in the car (setting_theme.js): the kit draws no
    // drop-down for it, whose rows were only the three that come with the app
    assert.equal(byKey.clusterTheme.hidden, true);
    const hmi = files.get('package/rhmiData/uiDescriptions/ID7/uiDescription.json').toString('utf8');
    assert.ok(hmi.indexOf('SET_SHOW') >= 0 && hmi.indexOf('SET_PALETTE') >= 0, 'the other settings keep theirs');
    assert.equal(hmi.indexOf('SET_CLUSTERTHEME'), -1);
    assert.equal(byKey.online.default, 'off');
    assert.equal(byKey.themeRemove.default, 'keep');
    assert.equal(byKey.usbRemove, undefined);
    assert.deepEqual(packed.screens[0].buttons.map(b => b[0]), ['BTN_SHOW', 'BTN_THEME', 'BTN_UPLOAD', 'BTN_PAGE', 'BTN_SETTINGS']);
    const built = files.get('package/rhmiData/uiDescriptions/ID7/uiDescription.json').toString();
    for (const name of ['BTN_SHOW', 'BTN_THEME', 'BTN_UPLOAD', 'BTN_PAGE', 'BTN_SETTINGS', 'SET_BOTTOMSTRIP', 'SET_CHECKCONTROL', 'SET_ENGINEUNIT', 'SET_ONLINE', 'SET_THEMEREMOVE'])
        assert.ok(built.indexOf('"' + name + '"') >= 0, name);
    assert.ok(built.indexOf('"SET_SHOWIN"') < 0, 'Show in has no row of its own any more');
});

test('what it takes from the car is read or watched only, and its own code has no setter', { skip }, () => {
    const files = unpack();
    const manifest = JSON.parse(files.get('package/manifest.json'));
    for (const name of Object.keys(manifest.proxies)) {
        const proxy = manifest.proxies[name];
        if (!proxy || typeof proxy !== 'object' || !proxy.attributes) continue;
        for (const attribute of Object.keys(proxy.attributes))
            assert.match(proxy.attributes[attribute], /^[rs]+$/, name + '.' + attribute + ' is read or watched only');
    }
    assert.equal(manifest.proxies['de.bmw.infotainment.drivingexcitement.FES'].attributes.statusFESVehicleDynamicSwitchHMI, 'rs', 'the driving mode is watched');
    const own = fs.readdirSync(app).filter(f => /\.js$/.test(f));
    const source = own.map(f => fs.readFileSync(path.join(app, f), 'utf8')).join('\n');
    assert.ok(!/signals\.set\(|\.setAttribute\(|require\(['"]dgram['"]\)/.test(source), 'no setter');
    // no other program, but for two of the head unit's own commands that only read (0.2.6): df and
    // quota, asked by one file to say how much room there is, by name, with fixed arguments, no shell
    const runs = own.filter(f => /child_process/.test(fs.readFileSync(path.join(app, f), 'utf8')));
    assert.deepEqual(runs, ['space.js'], 'one file runs a command');
    const space = fs.readFileSync(path.join(app, 'space.js'), 'utf8');
    assert.deepEqual(Array.from(new Set((space.match(/this\.run\('[^']*'/g) || []).map(m => m.slice(10, -1)))).sort(), ['df', 'quota']);
    assert.deepEqual(space.match(/childProcess\.[A-Za-z]+/g), ['childProcess.execFile'], 'execFile only: no shell');
    assert.ok(!/shell\s*:/.test(space), 'no shell');
    // one file opens a connection out of the car, and only to a host its caller lists (net.js); the
    // render client's socket and the theme page's server stay inside the head unit and its own network
    const out = own.filter(f => /require\(['"](https|http2|tls|dns)['"]\)/.test(fs.readFileSync(path.join(app, f), 'utf8')));
    assert.deepEqual(out.sort(), ['net.js']);
    // and every caller of it lists the hosts of the libraries: GitHub's file host and idv7lol.com
    const hosts = new Set();
    for (const text of own.map(f => fs.readFileSync(path.join(app, f), 'utf8')))
        for (const m of text.match(/https:\/\/[a-z0-9.-]+/g) || []) hosts.add(m.slice(8));
    for (const host of ['raw.githubusercontent.com', 'www.idv7lol.com']) assert.ok(hosts.has(host), host);
    const sources = require(path.join(app, 'sources'));
    assert.deepEqual(Array.from(new Set(sources.allSources(['a/b']).map(s => s.host))).sort(), ['raw.githubusercontent.com', 'www.idv7lol.com']);
});
