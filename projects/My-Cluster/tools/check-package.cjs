'use strict';
// Puts compiled themes (.idv7pkg) through the app's own check on this PC,
// the way the theme page hands them over: received in pieces, inflated,
// checked and written to a theme shelf in a temporary folder. Says for each
// file whether the app would take it, and why not. Nothing here is the car.
//   node tools/check-package.cjs <file.idv7pkg> [more ...]
// Node 8 too, so it can be run under the head unit's version.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { receiver, loadTheme } = require('../apps/my_cluster/core');
const { ThemeLibrary } = require('../apps/my_cluster/usb_themes');

function rmrf(p) {
    if (!fs.existsSync(p)) return;
    if (fs.statSync(p).isDirectory()) { fs.readdirSync(p).forEach(n => rmrf(path.join(p, n))); fs.rmdirSync(p); } else fs.unlinkSync(p);
}

function check(file) {
    const bytes = fs.readFileSync(file);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-check-'));
    const quiet = { info() {}, warn() {}, error() {}, debug() {} };
    const library = new ThemeLibrary({ dataDir: dir, log: quiet });
    const done = result => { rmrf(dir); return result; };
    let r;
    try { r = receiver(library, bytes.length); } catch (e) { return Promise.resolve(done({ ok: false, why: e.message })); }
    try { for (let i = 0; i < bytes.length; i += 65536) r.write(bytes.slice(i, i + 65536)); }
    catch (e) { return Promise.resolve(done({ ok: false, why: e.message })); }
    return r.end().then(taken => {
        const listed = library.list().filter(t => t.key === taken.key)[0];
        let layers = null;
        // read back the way the app does before it draws a theme
        if (typeof loadTheme === 'function') {
            try { const t = loadTheme(taken.key, library); layers = t && t.theme ? (t.theme.pieces.length + t.theme.images.length) : null; } catch (e) { return done({ ok: false, why: 'kept, but not read back: ' + e.message }); }
        }
        return done({ ok: true, key: taken.key, name: taken.name, version: listed && listed.version, layers: layers });
    }, e => done({ ok: false, why: e.message }));
}

module.exports = { check };

if (require.main === module) {
    const files = process.argv.slice(2);
    if (!files.length) { console.log('usage: node tools/check-package.cjs <file.idv7pkg> [more ...]'); process.exit(2); }
    let failed = 0;
    files.reduce((before, file) => before.then(() => check(file)).then(r => {
        if (!r.ok) failed += 1;
        console.log((r.ok ? 'TAKEN   ' : 'REFUSED ') + path.basename(file) + (r.ok ? '  ' + r.name + ' ' + (r.version || '') + ' as ' + r.key + (r.layers ? ', ' + r.layers + ' layers read back' : '') : '  ' + r.why));
    }), Promise.resolve()).then(() => { console.log('node ' + process.version); process.exit(failed ? 1 : 0); });
}
