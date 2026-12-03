'use strict';
// Tries the app's phone page on a PC, without a car: the real reader, engine,
// comparer and page run against a control unit that is made up here. Nothing
// is sent anywhere but to that made-up unit, and the "backup" it produces is
// test data, not a control unit's contents.
//
//   node tools/demo.cjs          the page answers on this PC only (127.0.0.1)
//   node tools/demo.cjs --lan    also on this PC's network addresses, to try it from a phone
//
// The folder it prints holds the made-up backup and two "stock" files to
// compare with: one identical, one with a few bytes changed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'dme_backup');
const layout = require(path.join(app, 'layout'));
const memread = require(path.join(app, 'memread'));
const Store = require(path.join(app, 'store')).Store;
const Backup = require(path.join(app, 'backup')).Backup;
const Comparer = require(path.join(app, 'compare')).Comparer;
const link = require(path.join(app, 'link'));

const lan = process.argv.indexOf('--lan') >= 0;
const log = { info() {}, warn(text) { console.log('  ' + text); } };
const byteAt = address => ((address * 7) ^ (address >>> 9) ^ (address >>> 17)) & 0xFF;
function memory(address, size) { const b = Buffer.alloc(size); for (let i = 0; i < size; i++) b[i] = byteAt(address + i); return b; }

// The made-up control unit behind the made-up relay: it answers a checked read after 10 ms.
const signals = {
    async proxy() { return { shutdown() {} }; },
    async on(p, name, fn) { signals.answer = fn; },
    async onAvailable(p, fn) { fn(true); },
    call(p, method, args) {
        const read = memread.check(args.targetAddress, args.serviceID, Array.from(args.udsData));
        const head = Buffer.from([0xF0, 0xF2, 0x71, 0x01, 0x0F, 0x0B, 0x12, (read.size + 1) >> 8, (read.size + 1) & 0xFF, 0x63]);
        setTimeout(() => signals.answer({ errorCode: 'NO_ERROR', udsResponse: Buffer.concat([head, memory(read.address, read.size)]) }), 10);
        return Promise.resolve('NO_ERROR');
    }
};

async function run() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dme-backup-demo-'));
    const same = Buffer.alloc(layout.IMAGE_SIZE, layout.FILL);
    layout.RANGES.forEach(r => memory(r.start, r.end - r.start + 1).copy(same, r.start - layout.BASE));
    fs.writeFileSync(path.join(dir, 'demo-stock-same.bin'), same);
    const changed = Buffer.from(same);
    for (const at of [0x123456, 0x7A0000, 0x7A0001, 0x7A0002, 0x7C1000]) changed[at] ^= 0x5A;
    fs.writeFileSync(path.join(dir, 'demo-stock-changed.bin'), changed);

    const reader = new memread.MemoryReader(signals, log);
    await reader.start();
    const store = new Store(dir);
    const backup = new Backup({ reader: reader, store: store, log: log, gapMs: () => 0 });
    let comparison = null;
    const page = new link.PhoneLink({
        addresses: lan ? link.addresses : () => [],
        idleMs: 0,
        handlers: {
            state: () => Object.assign(backup.snapshot(), { comparison: comparison }),
            compare() {
                const image = store.image();
                if (!image || !backup.state.done) throw new Error('Nothing has been read yet, so there is nothing to compare with');
                return new Comparer({ image: image, done: backup.state.done, complete: backup.state.complete, sha256: backup.state.sha256 });
            },
            compared(result) { comparison = result; console.log('  compared: ' + result.headline); },
            download() {
                const file = backup.state.complete ? store.finished() : null;
                return file ? { path: file, size: layout.IMAGE_SIZE, name: 'dme-backup-' + String(backup.state.sha256).slice(0, 8) + '.bin' } : null;
            }
        }
    });
    await page.start();
    const info = page.info();
    console.log('DME Backup demo: made-up control unit, test data only.');
    console.log('  Page:   http://127.0.0.1:' + page.port + '/#' + page.code + (info.shown ? '   or   ' + info.shown : ''));
    console.log('  Code:   ' + page.code);
    console.log('  Files:  ' + dir);
    console.log('  The read starts now and takes under a minute. Ctrl+C ends the demo.');
    backup.start();
    backup.finishedRun.then(() => { const s = backup.snapshot(); console.log('  read ended: ' + s.status + (s.error ? ' / ' + s.error : '') + (s.sha256 ? '   SHA-256 ' + s.sha256 : '')); });
    process.on('SIGINT', () => { backup.halt(); page.stop(); reader.stop(); process.exit(0); });
}
run().catch(error => { console.error(error); process.exit(1); });
