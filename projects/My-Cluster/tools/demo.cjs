'use strict';
// The theme page on this PC: the page as the head unit serves it, with the
// app's own check behind it and a shelf of themes in a temporary folder.
// Nothing here is the car: it is for trying the page in a browser.
//   node tools/demo.cjs [port] [--keep <folder>] [--offer <file>]...
// --keep   every theme the page sends is also written to this folder, as it arrived
// --offer  the address /demo/file/0 answers with this file (/demo/file/1 with
//          the next --offer, and so on), so a test in the browser can take a
//          real theme file from this PC without a file dialog. It is part of
//          this demo only; the app has no such address.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { ThemePage } = require('../apps/my_cluster/upload');
const { receiver } = require('../apps/my_cluster/core');
const { ThemeLibrary } = require('../apps/my_cluster/usb_themes');

const args = process.argv.slice(2);
const value = name => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : '');
const keep = value('--keep');
const offers = args.filter((a, i) => i > 0 && args[i - 1] === '--offer');
// the compiler the build made for the app's package
const compiler = path.join(__dirname, '..', '.cache', 'idv7lol', 'dist', 'my_cluster', 'source', 'javascript', 'page_compiler.js');
if (!fs.existsSync(compiler)) console.log('No compiler yet (run the build first): a .idv7theme will not be taken.');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'my-cluster-demo-'));
const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const library = new ThemeLibrary({ dataDir: dir, log: quiet });
let current = 'night';
const shelf = () => [{ key: 'night', name: 'Night Minimal', uploaded: false, current: current === 'night' }]
    .concat(library.list().map(t => ({ key: t.key, name: t.name, uploaded: true, current: current === t.key })));

const page = new ThemePage({
    port: Number(args[0]) || 8379,
    idleMs: 0,
    compilerFile: compiler,
    createServer: handler => http.createServer((req, res) => {
        const asked = /^\/demo\/file\/([0-9]+)$/.exec(req.url || '');
        const offer = asked && offers[Number(asked[1])];
        if (offer && req.method === 'GET') {
            const data = fs.readFileSync(offer);
            res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': data.length, 'x-demo-name': encodeURIComponent(path.basename(offer)), 'cache-control': 'no-store' });
            res.end(data);
            return;
        }
        handler(req, res);
    }),
    handlers: {
        state: () => ({ status: 'Demo on this PC. Drawing ' + shelf().filter(x => x.current)[0].name + ' (Comfort).', themes: shelf() }),
        allowed: () => '',
        receive(name, size) {
            const r = receiver(library, size);
            const parts = [];
            return {
                write(chunk) { parts.push(chunk); r.write(chunk); },
                abort() { r.abort(); },
                end() {
                    return r.end().then(got => {
                        const bytes = Buffer.concat(parts);
                        if (keep) { fs.mkdirSync(keep, { recursive: true }); fs.writeFileSync(path.join(keep, path.basename(name)), bytes); }
                        console.log('taken', name, size, 'bytes ->', got.key, got.already ? '(already here)' : '');
                        return got;
                    }, e => { console.log('refused', name, size, 'bytes:', e.message); throw e; });
                }
            };
        },
        choose(key) { current = key; console.log('chosen', key); return ''; },
        remove(key) {
            if (key === 'night') return 'Only themes sent from this page can be removed';
            library.remove(key);
            if (current === key) current = 'night';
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
