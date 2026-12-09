'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.join(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const archive = path.join(root, 'dist', 'adaptive_check@' + version + '.tgz');
const skip = !fs.existsSync(archive) && 'no built package (run the build)';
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

test('the package holds the current source, the licences, ID7 metadata and no SDK, key or car file', { skip: skip }, () => {
    const files = unpack();
    const pkg = JSON.parse(files.get('package/package.json'));
    const spec = require('../apps/adaptive_check/app.json');
    assert.equal(pkg.name, 'adaptive_check'); assert.equal(pkg.version, version); assert.equal(spec.version, version);
    assert.deepEqual(pkg.mguHmi, ['ID7']);
    assert.equal(pkg.requires, undefined, 'needs no other app');
    assert.notEqual(pkg.mguAppStartType, 'autostart', 'starts only when opened');
    for (const file of fs.readdirSync(path.join(root, 'apps', 'adaptive_check')).filter(f => /\.js$/.test(f))) {
        const packaged = file === 'main.js' ? 'app.js' : file;
        assert.ok(files.has('package/javascript/' + packaged), packaged);
        assert.ok(files.get('package/javascript/' + packaged).equals(fs.readFileSync(path.join(root, 'apps', 'adaptive_check', file))), file);
    }
    for (const file of ['NOTICE.md', 'LICENSE', 'LICENSE-app-kit', 'LICENSES/MIT-app-kit.txt']) assert.ok(files.has('package/' + file), file);
    assert.ok(![...files.keys()].some(name => /node_modules\/oap-sdk|\.pem$|\.key$|schema\.json|\.exe$|\.prg$|\.bin$/.test(name)));
    // the app kit parts the app asks for at start are in the package
    for (const file of ['mgu.js', 'signals.js', 'readonly-diag.js', 'canvas.js']) assert.ok(files.has('package/javascript/kit/' + file), file);
});

test('the built screen has the app\'s buttons and settings, and the kit opens the settings itself', { skip: skip }, () => {
    const files = unpack();
    const spec = require('../apps/adaptive_check/app.json');
    const built = files.get('package/rhmiData/uiDescriptions/ID7/uiDescription.json').toString();
    const names = spec.screens[0].buttons.map(b => b[0]).concat(['SETTINGS', 'MAIN_GFX'], spec.settings.map(x => 'SET_' + x.key.toUpperCase()));
    for (const name of names) assert.ok(built.indexOf('"' + name + '"') >= 0, name);
    const packed = JSON.parse(files.get('package/javascript/kit/app-spec.json'));
    assert.ok(packed.screens[0].buttons.some(b => b[0] === 'BTN_SETTINGS'));
    assert.ok(/ui\.comp\('BTN_SETTINGS'\)/.test(files.get('package/javascript/kit/mgu.js').toString()));
});

test('the manifest asks only to listen, and for the one diagnostic request method', { skip: skip }, () => {
    const files = unpack();
    const manifest = JSON.parse(files.get('package/manifest.json'));
    const spec = require('../apps/adaptive_check/app.json');
    for (const iface of Object.keys(spec.signals)) {
        const proxy = manifest.proxies[iface];
        assert.ok(proxy, iface);
        assert.equal(proxy.instances, spec.signals[iface]._instances);
        // no field of the car is asked for with a setter
        for (const flag of Object.values(proxy.attributes || {})) assert.ok(/^r?s$/.test(flag), iface + ' ' + flag);
        if (iface.indexOf('InternalTasu') < 0) assert.equal(proxy.methods, undefined, iface + ' calls no method');
    }
    const tasu = manifest.proxies['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu'];
    assert.deepEqual(tasu.methods, ['sendTasuRequest']); assert.deepEqual(tasu.broadcasts, ['sendTasuResponse']);
    assert.equal(manifest.proxies['de.bmw.infotainment.navigation.currentlinkinfo.CurrentLinkInfo'].attributes.currentLinkInfo, 's');
    assert.deepEqual(manifest.proxies['de.bmw.dass.TrafficSignRecognition'].broadcasts, ['TrafficSignRecognition']);
});

test('the app\'s own code can only send a read, through the kit\'s read-only link', { skip: skip }, () => {
    const files = unpack();
    const own = [...files.keys()].filter(name => /^package\/javascript\/[^/]+\.js$/.test(name));
    assert.equal(own.length, 7);
    for (const name of own) {
        const text = files.get(name).toString();
        assert.ok(!/sendTasuRequest|callMethod|setValue|signals\.(call|set|proxy)\b/.test(text), name + ' sends nothing by itself');
        assert.ok(!/require\('(child_process|net|http|https|dgram|fs)'\)/.test(text), name + ' opens no process, socket or file');
    }
    const app = files.get('package/javascript/app.js').toString();
    assert.ok(/require\('\.\/kit\/readonly-diag'\)/.test(app));
    assert.ok(!/require\('\.\/kit\/diag'\)/.test(app), 'the kit\'s full diagnostic module is not used');
    // the link the kit ships lets service 22 through and nothing else
    const link = files.get('package/javascript/kit/readonly-diag.js').toString();
    assert.ok(/not allowed/.test(link));
});

test('the package leaves out the app kit\'s translation tables', { skip: skip }, () => {
    const files = unpack();
    assert.ok(![...files.keys()].some(name => /^package\/javascript\/kit\/locales(\/|$)/.test(name)), 'no translation tables');
    const locale = JSON.parse(files.get('package/javascript/kit/locale.json'));
    assert.equal(locale.language, 'en');
    assert.deepEqual(locale.strings || {}, {});
});
