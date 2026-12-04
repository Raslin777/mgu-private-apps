'use strict';
// The built package: what a head unit would be given. Run `python tools/build.py`
// first; without a package for the current version this test is skipped.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.join(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version;
const archive = path.join(root, 'dist', 'dme_backup@' + version + '.tgz');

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

test('the package holds the current source, the licences, and no SDK, key or control unit data', { skip: !fs.existsSync(archive) && 'no built package' }, () => {
    const files = unpack();
    const pkg = JSON.parse(files.get('package/package.json'));
    assert.equal(pkg.version, version);
    assert.deepEqual(pkg.mguHmi, ['ID7']);
    assert.equal(pkg.mguAppStartType, undefined, 'the app starts only when it is opened');
    assert.equal(pkg.requires, undefined, 'and needs no other app');

    const app = path.join(root, 'apps', 'dme_backup');
    for (const file of fs.readdirSync(app).filter(f => /\.js$/.test(f))) {
        const packaged = file === 'main.js' ? 'app.js' : file;
        assert.ok(files.has('package/javascript/' + packaged), packaged);
        assert.ok(files.get('package/javascript/' + packaged).equals(fs.readFileSync(path.join(app, file))), file + ' is the current source');
    }
    for (const file of ['NOTICE.md', 'LICENSE', 'LICENSE-app-kit', 'LICENSES/MIT-app-kit.txt'])
        assert.ok(files.has('package/' + file), file);

    const names = [...files.keys()];
    assert.ok(!names.some(name => /node_modules\/oap-sdk|\.pem$|\.key$|\.exe$|\.bin$|\.part$|schema\.json$/i.test(name)), 'no SDK, key, program or image file');
    // nothing near the size of a control unit image
    for (const [name, data] of files) assert.ok(data.length < 2 * 1024 * 1024, name + ' is small');
});

test('the package asks the head unit for the diagnostic relay and the car\'s speed, and for nothing that changes the car', { skip: !fs.existsSync(archive) && 'no built package' }, () => {
    const files = unpack();
    const manifest = JSON.parse(files.get('package/manifest.json'));
    const tasu = manifest.proxies['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu'];
    assert.equal(tasu.instances, 'SystemFunctionsInternalTasuInst1');
    assert.deepEqual(tasu.methods, ['sendTasuRequest']);
    assert.deepEqual(tasu.broadcasts, ['sendTasuResponse']);
    const speed = manifest.proxies['de.bmw.infotainment.vehicle.Vehicle2'];
    assert.deepEqual(speed.attributes, { statusCarSpeed2: 'rs' }, 'the speed is read and watched, never set');
    // the app's own source names one method of one interface, in one place
    const source = fs.readdirSync(path.join(root, 'apps', 'dme_backup')).filter(f => /\.js$/.test(f) && f !== 'qrcodegen.js')
        .map(f => fs.readFileSync(path.join(root, 'apps', 'dme_backup', f), 'utf8')).join('\n');
    assert.equal(source.split('signals.call(').length - 1, 1, 'one place sends');
    assert.equal(source.split("'sendTasuRequest'").length - 1, 1);
    assert.ok(!/signals\.set\(|\.setAttribute\(|kit\/diag|kit\/car/.test(source), 'no setter and none of the kit\'s own diagnostics');
});

test('the built screen has the five buttons, and the settings can be opened', { skip: !fs.existsSync(archive) && 'no built package' }, () => {
    const files = unpack();
    const built = files.get('package/rhmiData/uiDescriptions/ID7/uiDescription.json').toString();
    const spec = require('../apps/dme_backup/app.json');
    const wanted = ['BTN_START', 'BTN_STOP', 'BTN_PHONE', 'BTN_DELETE', 'BTN_SETTINGS', 'SETTINGS']
        .concat(spec.settings.filter(x => !x.hidden).map(x => 'SET_' + x.key.toUpperCase()));
    for (const name of wanted) assert.ok(built.indexOf('"' + name + '"') >= 0, name);
    const packed = JSON.parse(files.get('package/javascript/kit/app-spec.json'));
    assert.equal(packed.id, 'dme_backup');
    assert.deepEqual(packed.screens[0].buttons.map(b => b[0]), ['BTN_START', 'BTN_STOP', 'BTN_PHONE', 'BTN_DELETE', 'BTN_SETTINGS']);
    assert.ok(/ui\.comp\('BTN_SETTINGS'\)/.test(files.get('package/javascript/kit/mgu.js').toString()), 'the packed kit opens the settings from its button');
    assert.deepEqual(packed.settings.map(s => s.key), ['block', 'pace']);
});

// The app kit's build copies its own translation tables, for all of the kit's apps, into every package it makes.
// This app is in English and the running kit reads kit/locale.json alone, so tools/build.py leaves the tables out.
const tablesArchive = path.join(root, 'dist', 'dme_backup@' + JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version + '.tgz');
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
