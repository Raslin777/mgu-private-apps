'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.join(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version;
const archive = path.join(root, 'dist', 'road_sight@' + version + '.tgz');
function unpack() {
    const bytes = zlib.gunzipSync(fs.readFileSync(archive));
    const files = new Map();
    for (let at = 0; at + 512 <= bytes.length;) {
        const name = bytes.subarray(at, at + 100).toString().replace(/\0.*$/, '');
        if (!name) break;
        const size = parseInt(bytes.subarray(at + 124, at + 136).toString().replace(/\0.*$/, '').trim() || '0', 8);
        if (bytes[at + 156] === 48 || bytes[at + 156] === 0) files.set(name, bytes.subarray(at + 512, at + 512 + size));
        at += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
}
test('archive holds the current source, licences and a read-only manifest, and no SDK, schema or keys',
    { skip: fs.existsSync(archive) ? false : 'run "python tools/build.py" first' }, () => {
        const files = unpack();
        const pkg = JSON.parse(files.get('package/package.json'));
        assert.deepEqual(pkg.mguHmi, ['ID7']); assert.equal(pkg.version, version);
        assert.equal(pkg.mguInternet, true, 'the Store\'s flag for the map download'); assert.equal(pkg.requires, undefined, 'and nothing else has to be installed for it');
        assert.notEqual(pkg.mguAppStartType, 'autostart', 'the viewer must not start by itself');
        const app = path.join(root, 'apps', 'road_sight');
        for (const file of fs.readdirSync(app).filter(f => /\.js$/.test(f))) {
            const packaged = file === 'main.js' ? 'app.js' : file;
            assert.ok(files.has('package/javascript/' + packaged), packaged);
            assert.ok(files.get('package/javascript/' + packaged).equals(fs.readFileSync(path.join(app, file))), file);
        }
        for (const file of ['NOTICE.md', 'LICENSE', 'LICENSE-app-kit', 'LICENSES/MIT-app-kit.txt']) assert.ok(files.has('package/' + file), file);
        assert.ok(![...files.keys()].some(name => /node_modules\/oap-sdk|\.pem$|\.key$|schema\.json|someip-interfaces|\.exe$/.test(name)));
        // 0.9.8: the room the package asks the head unit for is the one the map keeps within (mapstore.js)
        assert.equal(pkg.oapAppSettings.maxDiskUsage, require('../apps/road_sight/mapstore').DECLARED);
        // and the app kit's translation tables for all of its apps are not packed: this app is English, and the
        // running kit reads kit/locale.json alone
        assert.ok(![...files.keys()].some(name => /^package\/javascript\/kit\/locales(\/|$)/.test(name)), 'no translation tables');
        const locale = JSON.parse(files.get('package/javascript/kit/locale.json'));
        assert.equal(locale.language, 'en'); assert.deepEqual(locale.strings || {}, {});
        for (const [name, bytes] of files) if (/^package\/javascript\/.*\.js$/.test(name)) assert.ok(bytes.toString().indexOf('locales') < 0, name + ' asks for no translation table');
        // the settings can be opened: the built screen holds the Settings button, the settings screen and every setting
        const built = files.get('package/rhmiData/uiDescriptions/ID7/uiDescription.json').toString();
        const spec = require('../apps/road_sight/app.json');
        for (const name of ['BTN_SETTINGS', 'SETTINGS'].concat(spec.settings.map(x => 'SET_' + x.key.toUpperCase()))) assert.ok(built.indexOf('"' + name + '"') >= 0, name);
        const packed = JSON.parse(files.get('package/javascript/kit/app-spec.json'));
        assert.ok(packed.screens[0].buttons.some(b => b[0] === 'BTN_SETTINGS'), 'and the app kit is told of the button');
        assert.ok(/ui\.comp\('BTN_SETTINGS'\)/.test(files.get('package/javascript/kit/mgu.js').toString()), 'which the packed kit opens the settings from');
        const manifest = JSON.parse(files.get('package/manifest.json'));
        const services = require('../apps/road_sight/services');
        for (const s of services) {
            const proxy = manifest.proxies[s.iface];
            assert.ok(proxy, s.iface);
            assert.deepEqual((proxy.broadcasts || []).slice().sort(), s.events.slice().sort());
            for (const f of s.fields) assert.equal(proxy.attributes[f], 's');
            for (const value of Object.values(proxy.attributes || {})) assert.equal(value, 's', 'no readable-writable or writable attribute');
            // one method in the whole app: the question to the head unit's map service
            assert.deepEqual(proxy.methods || [], s.name === 'MapData' ? ['getDataAttributesForLinks'] : [], s.iface);
        }
        // Everything else in the manifest is the app platform's own head-unit plumbing (screen, lifecycle, user),
        // added by the app kit for every app. None of it may be a car-side service.
        const mine = new Set(services.map(s => s.iface));
        const extra = Object.keys(manifest.proxies).filter(name => !mine.has(name));
        for (const name of extra) assert.match(name, /^(de\.bmw\.infotainment\.|de\.bmw\.infrastructure\.EnvironmentalInformation$|org\.genivi\.)/, name);
        assert.ok(!extra.some(name => /\.(body|chassis|dass|powertrain|sensors|environmentalmodel)\./.test(name)));
    });
