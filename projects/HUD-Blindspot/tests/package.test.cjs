'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.join(__dirname, '..');
function unpack() {
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version;
    const bytes = zlib.gunzipSync(fs.readFileSync(path.join(root, 'dist', 'hud_blindspot@' + version + '.tgz')));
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
test('Store archive contains the current source, required licences, ID7 metadata and no SDK or keys', () => {
    const files = unpack();
    const pkg = JSON.parse(files.get('package/package.json'));
    assert.deepEqual(pkg.mguHmi, ['ID7']); assert.equal(pkg.requires['cluster-render'], '0.6.7');
    assert.equal(pkg.mguAppStartType, 'autostart');
    for (const file of fs.readdirSync(path.join(root, 'apps', 'hud_blindspot')).filter(f => /\.js$/.test(f))) {
        const packaged = file === 'main.js' ? 'app.js' : file;
        assert.ok(files.has('package/javascript/' + packaged), packaged);
        assert.ok(files.get('package/javascript/' + packaged).equals(fs.readFileSync(path.join(root, 'apps', 'hud_blindspot', file))), file);
    }
    for (const file of ['NOTICE.md', 'LICENSE', 'LICENSE-app-kit', 'LICENSES/MPL-2.0.txt', 'LICENSES/MIT-app-kit.txt'])
        assert.ok(files.has('package/' + file), file);
    assert.ok(![...files.keys()].some(name => /node_modules\/oap-sdk|\.pem$|\.key$|schema\.json|\.exe$/.test(name)));
    // the settings can be opened: the built screen holds the Settings button, the settings screen and every setting shown
    const built = files.get('package/rhmiData/uiDescriptions/ID7/uiDescription.json').toString();
    const spec = require('../apps/hud_blindspot/app.json');
    for (const name of ['BTN_SETTINGS', 'SETTINGS'].concat(spec.settings.filter(x => !x.hidden).map(x => 'SET_' + x.key.toUpperCase()))) assert.ok(built.indexOf('"' + name + '"') >= 0, name);
    const packed = JSON.parse(files.get('package/javascript/kit/app-spec.json'));
    assert.ok(packed.screens[0].buttons.some(b => b[0] === 'BTN_SETTINGS'), 'and the app kit is told of the button');
    assert.ok(/ui\.comp\('BTN_SETTINGS'\)/.test(files.get('package/javascript/kit/mgu.js').toString()), 'which the packed kit opens the settings from');
    const manifest = JSON.parse(files.get('package/manifest.json'));
    const signal = manifest.proxies['de.bmw.dass.driverassistanceapplications.LateralCollisionAvoidance'];
    assert.equal(signal.attributes.lateralCollisionAvoidanceQualifiers, 's');
    assert.deepEqual(signal.broadcasts, ['requestWarningSteeringWheelExteriorMirror']);
    const secondary = manifest.proxies['de.bmw.dass.driverassistanceapplications.AssistedDrivingViewLateralCollisionAvoidance'];
    assert.deepEqual(secondary.broadcasts, ['assistedDrivingViewLcaInput']);
});

// The app kit's build copies its own translation tables, for all of the kit's apps, into every package it makes.
// This app is in English and the running kit reads kit/locale.json alone, so tools/build.py leaves the tables out.
const tablesArchive = path.join(root, 'dist', 'hud_blindspot@' + JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version + '.tgz');
test('the package leaves out the app kit\'s translation tables', { skip: !fs.existsSync(tablesArchive) && 'no built package' }, () => {
    const bytes = require('node:zlib').gunzipSync(fs.readFileSync(tablesArchive));
    const packed = new Map();
    for (let at = 0; at + 512 <= bytes.length;) {
        const name = bytes.subarray(at, at + 100).toString().replace(/\0.*$/, '');
        if (!name) break;
        const size = parseInt(bytes.subarray(at + 124, at + 136).toString().replace(/\0.*$/, '').trim() || '0', 8);
        if (bytes[at + 156] === 48 || bytes[at + 156] === 0) packed.set(name, bytes.subarray(at + 512, at + 512 + size));
        at += 512 + Math.ceil(size / 512) * 512;
    }
    assert.ok(packed.has('package/javascript/kit/mgu.js'), 'the running kit is in the package');
    assert.ok(![...packed.keys()].some(name => /^package\/javascript\/kit\/locales(\/|$)/.test(name)), 'no translation tables');
    const locale = JSON.parse(packed.get('package/javascript/kit/locale.json'));
    assert.equal(locale.language, 'en');
    assert.deepEqual(locale.strings || {}, {});
    for (const [name, data] of packed)
        if (/^package\/javascript\/.*\.js$/.test(name)) assert.ok(data.toString().indexOf('locales') < 0, name + ' asks for no translation table');
});
