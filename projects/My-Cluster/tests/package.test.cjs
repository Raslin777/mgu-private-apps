'use strict';
// The built package: what a head unit would be given. Run `python tools/build.py`
// first; without a package for the current version these tests are skipped.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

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

test('the package is this app, starts with the head unit, and asks for no internet', { skip }, () => {
    const files = unpack();
    const pkg = JSON.parse(files.get('package/package.json'));
    assert.equal(pkg.name, 'my_cluster');
    assert.equal(pkg.version, spec.version);
    assert.equal(pkg.version, JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
    assert.equal(pkg.license, 'GPL-3.0-or-later');
    assert.deepEqual(pkg.mguHmi, ['ID7']);
    assert.equal(pkg.mguAppStartType, 'autostart', 'the layout comes up without opening the app');
    assert.equal(pkg.mguInternet, undefined);
    assert.equal(pkg.oapAppSettings.loggingId, 'MYCL');
});

test('it holds the current source, the licences and the notice', { skip }, () => {
    const files = unpack();
    for (const file of fs.readdirSync(app).filter(f => /\.(js|wad)$/.test(f) || f === 'LICENSE' || f === 'NOTICE')) {
        const packaged = 'package/javascript/' + (file === 'main.js' ? 'app.js' : file);
        assert.ok(files.has(packaged), packaged);
        assert.ok(files.get(packaged).equals(fs.readFileSync(path.join(app, file))), file + ' is the current source');
    }
    for (const file of ['LICENSE', 'NOTICE', 'LICENSES/MIT-app-kit.txt', 'LICENSES/OFL-1.1-Barlow.txt'])
        assert.ok(files.has('package/' + file), file);
    const notice = files.get('package/NOTICE').toString();
    assert.match(notice, /changed copy of the car app of idv7lol, version 0\.2\.34/);
    assert.match(notice, /28098e2965a56a27e43cd6008da9665658d2185d/);
    assert.match(notice, /Mozilla Public License 2\.0/);
    assert.match(files.get('package/LICENSE').toString(), /GNU GENERAL PUBLIC LICENSE\s+Version 3/);
    const icon = files.get('package/rhmiData/variantGroups/Common/images/my_cluster_icon.png');
    assert.ok(icon.equals(fs.readFileSync(path.join(app, 'icon.png'))), 'the app\'s own icon');
});

test('it leaves out BMW\'s SDK, the kit\'s word lists for its other apps, the store and every theme but the one that comes with it', { skip }, () => {
    const files = unpack();
    const names = [...files.keys()];
    assert.ok(!names.some(name => /node_modules/.test(name)), 'no SDK');
    assert.ok(!names.some(name => /javascript\/kit\/locales\//.test(name)), 'no translation tables');
    assert.ok(!names.some(name => /qrlog-dict/.test(name)), 'nor the dictionary of log words the kit has for all its apps');
    assert.match(files.get('package/javascript/kit/qrlog.js').toString(), /catch \(e\) \{ dict = false; \}/, 'which the kit runs without');
    const locale = JSON.parse(files.get('package/javascript/kit/locale.json'));
    assert.equal(locale.language, 'en');
    assert.deepEqual(locale.strings, {});
    for (const gone of ['store.js', 'net.js', 'certs.js', 'store_keys.js'])
        assert.ok(!files.has('package/javascript/' + gone), gone + ' is not part of this app');
    assert.deepEqual(names.filter(name => /javascript\/theme_/.test(name)), ['package/javascript/theme_idv7lol_night_minimal.js']);
    assert.ok(!names.some(name => /\.(idv7theme|idv7pkg|pem|key|exe|bin)$/i.test(name)), 'no theme file, key or program');
    // the list of themes names that one theme and no other
    const listed = require(path.join(app, 'themes_index')).themes.map(t => t.id);
    assert.deepEqual(listed, ['idv7lol-night-minimal']);
    const index = files.get('package/javascript/themes_index.js');
    assert.ok(index.equals(fs.readFileSync(path.join(app, 'themes_index.js'))));
    // the head unit has little room: the whole package stays small
    assert.ok(fs.statSync(archive).size < 1536 * 1024, 'under 1.5 MiB packed');
    let unpacked = 0;
    for (const data of files.values()) unpacked += data.length;
    assert.ok(unpacked < 4 * 1024 * 1024, 'under 4 MiB on the head unit');
});

test('the settings it comes with: off, Comfort only, the car\'s own bottom strip, no questions to the engine unit', { skip }, () => {
    const files = unpack();
    const packed = JSON.parse(files.get('package/javascript/kit/app-spec.json'));
    assert.equal(packed.id, 'my_cluster');
    const byKey = {};
    packed.settings.forEach(s => { byKey[s.key] = s; });
    assert.equal(byKey.show.default, 'off');
    assert.equal(byKey.showIn.default, 'comfort');
    assert.deepEqual(byKey.showIn.options.map(o => (Array.isArray(o) ? o[0] : o.value !== undefined ? o.value : o)), ['comfort', 'comfort-adaptive', 'any']);
    assert.equal(byKey.bottomStrip.default, 'car');
    assert.equal(byKey.engineUnit.default, 'off');
    assert.equal(byKey.timeZone.default, 'car');
    assert.equal(byKey.clusterTheme.default, 'idv7lol-night-minimal');
    assert.deepEqual(packed.screens[0].buttons.map(b => b[0]), ['BTN_SHOW', 'BTN_THEME', 'BTN_UPLOAD', 'BTN_PAGE', 'BTN_SETTINGS']);
    const built = files.get('package/rhmiData/uiDescriptions/ID7/uiDescription.json').toString();
    for (const name of ['BTN_SHOW', 'BTN_THEME', 'BTN_UPLOAD', 'BTN_PAGE', 'BTN_SETTINGS', 'SET_SHOWIN', 'SET_BOTTOMSTRIP', 'SET_ENGINEUNIT'])
        assert.ok(built.indexOf('"' + name + '"') >= 0, name);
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
    const source = fs.readdirSync(app).filter(f => /\.js$/.test(f)).map(f => fs.readFileSync(path.join(app, f), 'utf8')).join('\n');
    assert.ok(!/signals\.set\(|\.setAttribute\(|child_process|require\(['"](https|tls|dgram|dns)['"]\)/.test(source), 'no setter, no other program, no connection out of the car');
});
