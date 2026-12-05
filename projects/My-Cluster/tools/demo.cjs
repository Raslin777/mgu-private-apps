'use strict';
// The theme page on this PC, against a made-up shelf of themes in a temporary
// folder. Nothing here is the car: it is for trying the page in a browser.
//   node tools/demo.cjs [port]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ThemePage } = require('../apps/my_cluster/upload');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-demo-'));
const shelf = [{ key: 'night', name: 'Night Minimal', uploaded: false, current: true }];
const page = new ThemePage({
    port: Number(process.argv[2]) || 8379,
    idleMs: 0,
    handlers: {
        state: () => ({ status: 'Demo on this PC. Drawing ' + shelf.filter(x => x.current)[0].name + ' (Comfort).', themes: shelf }),
        allowed: () => '',
        receive(name, size) {
            const file = path.join(dir, Date.now() + '.part');
            const out = fs.openSync(file, 'w');
            return {
                write(chunk) { fs.writeSync(out, chunk); },
                end() {
                    fs.closeSync(out);
                    const bytes = fs.readFileSync(file);
                    fs.unlinkSync(file);
                    // The demo's stand-in for the app's own check: a compiled theme is gzip'd JSON.
                    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('this is not a compiled theme (no gzip data in it)');
                    const id = name.replace(/\.idv7pkg$/i, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-');
                    const key = 'up:' + id;
                    const at = shelf.findIndex(x => x.key === key);
                    if (at >= 0) shelf.splice(at, 1);
                    shelf.push({ key: key, name: id + ' (' + bytes.length + ' bytes)', uploaded: true, current: false });
                    console.log('received', name, size, 'bytes');
                    return { key: key, name: id };
                },
                abort() { try { fs.closeSync(out); } catch (e) { /* closed */ } try { fs.unlinkSync(file); } catch (e) { /* gone */ } }
            };
        },
        choose(key) { shelf.forEach(x => { x.current = x.key === key; }); console.log('chosen', key); return ''; },
        remove(key) {
            const at = shelf.findIndex(x => x.key === key);
            if (!shelf[at].uploaded) return 'Only themes sent from this page can be removed';
            if (shelf[at].current) shelf[0].current = true;
            shelf.splice(at, 1);
            console.log('removed', key);
            return '';
        }
    }
});
page.start().then(() => {
    console.log('Theme page demo: http://127.0.0.1:' + page.port + '/#' + page.code);
    console.log('code ' + page.code + '   (Ctrl+C stops it)');
}, error => { console.error(error.message); process.exit(1); });
process.on('SIGINT', () => { page.stop(); process.exit(0); });
