'use strict';
// The head unit runs Node 8.16.2. This runs the app's own modules under that
// version: every module must compile, and one whole pass is made of what the
// app does - a read through the reader and the engine into a file, the phone
// page over real HTTP, a comparison of an 8 MiB file and a download.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');
const assert = require('assert');
const crypto = require('crypto');

if (!/^v8\./.test(process.version)) {
    const root = path.join(__dirname, '..');
    const places = [root].concat(['HUD-Blindspot', 'Ai-Coder', 'Road-Sight', 'Camera-Cluster'].map(name => path.join(root, '..', name)));
    const exe = places.map(place => path.join(place, '.cache', 'node8.exe')).filter(file => fs.existsSync(file))[0];
    if (!exe) { console.error('No Node 8 found (looked for .cache/node8.exe here and beside the other apps).'); process.exit(1); }
    const result = require('child_process').spawnSync(exe, [__filename], { stdio: 'inherit' });
    if (result.error) console.error(result.error.message);
    process.exit(result.error ? 1 : result.status);
}

const app = path.join(__dirname, '..', 'apps', 'dme_backup');
for (const file of fs.readdirSync(app).filter(f => /\.js$/.test(f)))
    new vm.Script('(function(require,module,exports){' + fs.readFileSync(path.join(app, file), 'utf8') + '\n})', { filename: file });

const layout = require(path.join(app, 'layout'));
const memread = require(path.join(app, 'memread'));
const Store = require(path.join(app, 'store')).Store;
const Backup = require(path.join(app, 'backup')).Backup;
const Comparer = require(path.join(app, 'compare')).Comparer;
const PhoneLink = require(path.join(app, 'link')).PhoneLink;
const view = require(path.join(app, 'view'));

const log = { info() {}, warn() {} };
const byteAt = address => ((address * 7) ^ (address >>> 9) ^ (address >>> 17)) & 0xFF;
function memory(address, size) { const b = Buffer.alloc(size); for (let i = 0; i < size; i++) b[i] = byteAt(address + i); return b; }
// Best effort: on Windows a file that was just served can still be held for a moment.
function removeDir(dir) {
    try {
        fs.readdirSync(dir).forEach(name => fs.unlinkSync(path.join(dir, name)));
        fs.rmdirSync(dir);
    } catch (e) { /* left for the system's own clean-up of its temporary folder */ }
}
function ask(port, method, url, headers, body) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: port, method: method, path: url, headers: headers || {}, agent: false }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(chunks) }));
        });
        req.on('error', reject);
        req.end(body);
    });
}

async function run() {
    // the guard
    assert.deepEqual(memread.request(0x80028000, 4087), [0x24, 0x80, 0x02, 0x80, 0x00, 0x0F, 0xF7]);
    assert.throws(() => memread.request(0x80060000, 16));
    assert.throws(() => memread.check(0x12, 0x2E, [0x24, 0x80, 0x08, 0, 0, 0, 16]));

    // the whole read, through the real reader, against a control unit made up here
    let calls = 0;
    const signals = {
        async proxy() { return { shutdown() {} }; },
        async on(p, name, fn) { signals.answer = fn; },
        async onAvailable(p, fn) { fn(true); },
        call(p, method, args) {
            calls++;
            assert.equal(method, 'sendTasuRequest'); assert.equal(args.serviceID, 0x23); assert.equal(args.targetAddress, 0x12);
            const read = memread.check(args.targetAddress, args.serviceID, Array.from(args.udsData));
            const head = Buffer.from([0xF0, 0xF2, 0x71, 0x01, 0x0F, 0x0B, 0x12, (read.size + 1) >> 8, (read.size + 1) & 0xFF, 0x63]);
            setImmediate(() => signals.answer({ errorCode: 'NO_ERROR', udsResponse: Buffer.concat([head, memory(read.address, read.size)]) }));
            return Promise.resolve('NO_ERROR');
        }
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dme-backup-node8-'));
    try {
        const reader = new memread.MemoryReader(signals, log);
        await reader.start();
        const store = new Store(dir);
        const backup = new Backup({ reader: reader, store: store, log: log });
        assert.equal(backup.start(), true);
        await backup.finishedRun;
        const done = backup.snapshot();
        if (done.phase !== 'complete') console.error('read ended as ' + done.phase + ': ' + done.error + ' / ' + done.status + ' / ' + JSON.stringify(done.trace));
        assert.equal(done.phase, 'complete'); assert.equal(done.done, layout.TOTAL); assert.equal(calls, done.requests);
        const file = fs.readFileSync(path.join(dir, 'dme-backup.bin'));
        assert.equal(file.length, layout.IMAGE_SIZE);
        const expected = Buffer.alloc(layout.IMAGE_SIZE, layout.FILL);
        layout.RANGES.forEach(r => memory(r.start, r.end - r.start + 1).copy(expected, r.start - layout.BASE));
        assert.ok(file.equals(expected));
        assert.equal(done.sha256, crypto.createHash('sha256').update(expected).digest('hex'));

        // the phone page over real HTTP: pair, state, compare an 8 MiB file, download
        let compared = null;
        const link = new PhoneLink({ port: 0, addresses: () => [], handlers: {
            state: () => Object.assign(backup.snapshot(), { comparison: compared }),
            compare: () => new Comparer({ image: store.image(), done: backup.state.done, complete: true, sha256: backup.state.sha256 }),
            compared(result) { compared = result; },
            download: () => ({ path: store.finished(), size: layout.IMAGE_SIZE, name: 'dme-backup-' + backup.state.sha256.slice(0, 8) + '.bin' })
        } });
        await link.start();
        const page = await ask(link.port, 'GET', '/');
        assert.equal(page.status, 200); assert.ok(/DME Backup/.test(page.raw.toString('utf8')));
        const json = { 'content-type': 'application/json' };
        const token = JSON.parse((await ask(link.port, 'POST', '/api/pair', json, JSON.stringify({ code: link.code }))).raw.toString('utf8')).token;
        assert.ok(/^[0-9a-f]{64}$/.test(token));
        const state = JSON.parse((await ask(link.port, 'GET', '/api/state', { 'x-link-token': token })).raw.toString('utf8'));
        assert.equal(state.complete, true);
        const stock = Buffer.from(expected);
        stock[0x7A0000] ^= 1; stock[0x7A0001] ^= 1; stock[0x123456] ^= 1;
        const result = await ask(link.port, 'POST', '/api/compare',
            { 'x-link-token': token, 'content-type': 'application/octet-stream', 'content-length': stock.length }, stock);
        assert.equal(result.status, 200);
        const report = JSON.parse(result.raw.toString('utf8'));
        assert.equal(report.different, 3); assert.equal(report.areaCount, 2); assert.equal(report.compared, layout.TOTAL);
        assert.equal(report.sha256, crypto.createHash('sha256').update(stock).digest('hex'));
        const ticket = JSON.parse((await ask(link.port, 'POST', '/api/ticket', Object.assign({ 'x-link-token': token }, json), '{}')).raw.toString('utf8'));
        const download = await ask(link.port, 'GET', ticket.url);
        assert.equal(download.status, 200); assert.ok(download.raw.equals(expected));
        link.stop();
        assert.equal(link.running, false);
        assert.deepEqual(fs.readdirSync(dir).sort(), ['dme-backup.bin', 'dme-backup.json']);

        // the screen, on both of its pages
        const texts = [];
        const cv = { clear() {}, text(s) { texts.push(String(s)); }, fillRect() {}, roundRect() {}, textWidth: (s, size) => s.length * size * 0.5 };
        view.draw(cv, { backup: backup.snapshot(), link: link.info(), comparison: report, notice: '' });
        view.draw(cv, { backup: backup.snapshot(), comparison: null, notice: '',
            link: { running: true, paired: false, code: '123456', note: '', url: 'http://172.16.222.1:8378/#123456', shown: 'http://172.16.222.1:8378/', others: [] } });
        assert.ok(texts.join('\n').indexOf('Backup complete') >= 0 && texts.join('\n').indexOf('Open the phone page') >= 0);
        reader.stop();
    } finally { removeDir(dir); }
    console.log('Node ' + process.version + ': all app modules compile; a whole read (' + calls + ' requests), the phone page, an 8 MiB comparison, a download and the screen run');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
