'use strict';
// The app as a whole: main.js with the real reader, engine, store, comparer
// and phone page, against a stand-in for the head unit and a made-up control unit.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const EventEmitter = require('node:events');
const layout = require('../apps/dme_backup/layout');
const { check } = require('../apps/dme_backup/memread');
const { Store } = require('../apps/dme_backup/store');
const realLink = require('../apps/dme_backup/link');
const { signals, frame, memory, image, tempDir, removeDir, quiet } = require('./helpers.cjs');

const app = path.join(__dirname, '..', 'apps', 'dme_backup');
const spec = JSON.parse(fs.readFileSync(path.join(app, 'app.json'), 'utf8'));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(condition, text) {
    for (let i = 0; i < 400; i++) { if (condition()) return; await wait(10); }
    assert.fail('timed out waiting for: ' + text);
}

// A control unit that answers every read from the made-up memory, a moment later.
function car() {
    const fake = signals(args => {
        const data = Array.from(args.udsData);
        const read = check(args.targetAddress, args.serviceID, data);       // throws if the app ever sends anything else
        setImmediate(() => fake.handlers.sendTasuResponse({ errorCode: 'NO_ERROR',
            udsResponse: frame(Buffer.concat([Buffer.from([0x63]), memory(read.address, read.size)])) }));
        return Promise.resolve('NO_ERROR');
    });
    return fake;
}

async function boot(t, options) {
    const o = options || {};
    const dir = o.dir || tempDir('app');
    if (!o.dir) t.after(() => removeDir(dir));
    let implementation = null, frameFn = null;
    const world = { dir: dir, moving: false, buttons: {}, labels: {}, texts: [], rects: 0, links: [], settings: Object.assign({ block: 'auto', pace: 'normal' }, o.settings || {}) };
    class TestLink extends realLink.PhoneLink {
        constructor(opts) { super(Object.assign({ port: 0, addresses: () => [] }, opts)); world.links.push(this); }
    }
    const fakeProcess = new EventEmitter();
    vm.runInNewContext(fs.readFileSync(path.join(app, 'main.js'), 'utf8'), {
        require(name) {
            if (name === './kit/mgu') return { run(config) { implementation = config; } };
            if (name === './kit/parked') return { watch() { return { moving: () => world.moving, speed: () => 0 }; } };
            if (name === './link') return Object.assign({}, realLink, { PhoneLink: TestLink });
            return require(path.join(app, name));
        }, process: fakeProcess, Date: Date
    });
    assert.equal(typeof implementation.start, 'function');
    assert.equal(implementation.background, undefined, 'nothing runs unless the app is opened');
    world.car = o.car || car();
    world.platform = new EventEmitter();
    world.process = fakeProcess;
    await implementation.start({
        app: world.platform, log: quiet, dataDir: dir, signals: world.car,
        settings: { get: key => world.settings[key] },
        ui: { onClick(id, fn) { world.buttons[id] = fn; }, async text(id, value) { world.labels[id] = value; }, async image() {}, async open() {} },
        canvas() {
            world.texts = []; world.rects = 0;
            return { clear() {}, text(s) { world.texts.push(String(s)); }, fillRect() { world.rects++; }, roundRect() {}, textWidth: (s, size) => s.length * size * 0.5 };
        },
        loop(state, fps, fn) { assert.equal(state, 'MAIN'); frameFn = fn; }
    });
    world.link = world.links[0];
    world.frame = async () => { await frameFn(); return world.texts.join('\n'); };
    world.reads = () => world.car.calls.filter(c => c.method === 'sendTasuRequest');
    // Waits until the screen says the read has stopped.
    world.stopped = async () => {
        for (let i = 0; i < 400; i++) { if (/Stopped\. Start carries on where it was\./.test(await world.frame())) return; await wait(10); }
        assert.fail('the read did not stop');
    };
    t.after(() => world.platform.emit('shutdown'));
    return world;
}

test('the app is an ordinary app: no autostart, no write access, and only the two interfaces it needs', () => {
    assert.equal(spec.autostart, undefined);
    assert.deepEqual(Object.keys(spec.signals).sort(), ['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu', 'de.bmw.infotainment.vehicle.Vehicle2']);
    assert.deepEqual(spec.signals['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu']._methods, ['sendTasuRequest']);
    assert.deepEqual(spec.signals['de.bmw.infotainment.vehicle.Vehicle2'], { statusCarSpeed2: 'rs' });
    assert.ok(!/"[^"]*":\s*"[^"]*w[^"]*"/.test(JSON.stringify(spec.signals).replace(/"_[a-z]+":/g, '')), 'no field is asked for with write access');
    assert.equal(spec.version, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version);
    assert.match(spec.description, /Read only\. Not car-tested\./);
    for (const s of spec.settings) assert.ok(s.options.some(option => option[0] === s.default), s.key);
});

test('opening the app sends nothing to the car; Start reads, Stop stops, and only memory reads ever leave', async t => {
    const w = await boot(t);
    for (const [id] of spec.screens[0].buttons) if (id !== 'BTN_SETTINGS') assert.equal(typeof w.buttons[id], 'function', id);
    assert.equal(w.buttons.BTN_SETTINGS, undefined, 'the Settings button is left to the app kit');
    assert.equal(w.car.calls.length, 0, 'nothing is asked of the car until Start is pressed');
    assert.deepEqual(w.labels, { BTN_START: 'Start', BTN_PHONE: 'Phone page', BTN_DELETE: 'Delete backup' });
    let shown = await w.frame();
    assert.match(shown, /DME BACKUP/); assert.match(shown, /Nothing read yet/); assert.match(shown, /then choose Start/);
    assert.match(shown, /Read only: the app sends memory reads \(service 23\) to the engine control unit and nothing else\. Nothing is written to the car\./);
    await w.buttons.BTN_START();
    await until(() => w.reads().length >= 5, 'five reads');
    shown = await w.frame();
    assert.match(shown, /Reading/); assert.match(shown, /Blocks of 4087 bytes/); assert.match(shown, /Asked: 23 24 80 02/);
    await w.buttons.BTN_STOP();
    await w.stopped();
    const asked = w.reads().length;
    await wait(120);
    assert.equal(w.reads().length, asked, 'no more reads after Stop');
    assert.equal(w.labels.BTN_START, 'Carry on');
    // every request that left: one method, service 23, unit 12, inside the readable ranges, pause between them kept
    for (const call of w.car.calls) {
        assert.equal(call.method, 'sendTasuRequest');
        assert.deepEqual([call.args.sourceAddress, call.args.targetAddress, call.args.serviceID, call.args.subroutineID], [0xF2, 0x12, 0x23, 0]);
        check(call.args.targetAddress, call.args.serviceID, Array.from(call.args.udsData));
    }
    const state = JSON.parse(fs.readFileSync(path.join(w.dir, 'dme-backup.json'), 'utf8'));
    assert.ok(state.done > 0 && !state.complete);
    const part = fs.readFileSync(path.join(w.dir, 'dme-backup.part'));
    assert.ok(part.slice(0x28000, 0x28000 + state.done).equals(memory(0x80028000, state.done)));
    assert.ok(part.slice(0, 0x28000).every(b => b === layout.FILL));
    // Carry on reads from where it stopped
    await w.buttons.BTN_START();
    await until(() => w.reads().length > asked, 'a read after carrying on');
    const next = Array.from(w.reads()[asked].args.udsData);
    assert.equal(((next[1] << 24) | (next[2] << 16) | (next[3] << 8) | next[4]) >>> 0, 0x80028000 + state.done);
    await w.buttons.BTN_STOP();
});

test('nothing is read while the car moves', async t => {
    const w = await boot(t);
    w.moving = true;
    await w.buttons.BTN_START();
    await wait(150);
    assert.equal(w.reads().length, 0);
    assert.match(await w.frame(), /Paused: the car is moving/);
    await w.buttons.BTN_STOP();
});

test('the settings choose the block size to begin with', async t => {
    const w = await boot(t, { settings: { block: '1016', pace: 'normal' } });
    await w.buttons.BTN_START();
    await until(() => w.reads().length >= 3, 'three reads');
    await w.buttons.BTN_STOP();
    const sizes = w.reads().map(c => (c.args.udsData[5] << 8) | c.args.udsData[6]);
    assert.ok(sizes.every(size => size <= 1016 && size >= 1009), String(sizes));
    assert.notEqual(sizes[0], sizes[1]);
});

test('deleting takes two presses and a stopped read', async t => {
    const w = await boot(t);
    await w.buttons.BTN_DELETE();
    assert.match(await w.frame(), /There is no backup on the head unit/);
    await w.buttons.BTN_START();
    await until(() => w.reads().length >= 3, 'three reads');
    await w.buttons.BTN_DELETE();
    assert.match(await w.frame(), /Stop the read before deleting/);
    assert.ok(fs.existsSync(path.join(w.dir, 'dme-backup.part')));
    await w.buttons.BTN_STOP();
    await w.stopped();
    await w.buttons.BTN_DELETE();
    assert.equal(w.labels.BTN_DELETE, 'Press again to delete');
    assert.match(await w.frame(), /Press Delete again within ten seconds/);
    assert.ok(fs.existsSync(path.join(w.dir, 'dme-backup.part')), 'one press deletes nothing');
    await w.buttons.BTN_DELETE();
    assert.deepEqual(fs.readdirSync(w.dir), []);
    assert.equal(w.labels.BTN_DELETE, 'Delete backup'); assert.equal(w.labels.BTN_START, 'Start');
    assert.match(await w.frame(), /The backup was deleted from the head unit/);
    // pressing something else in between cancels the first press
    await w.buttons.BTN_START();
    await until(() => w.reads().length >= 8, 'more reads');
    await w.buttons.BTN_STOP();
    await w.stopped();
    await w.buttons.BTN_DELETE();
    await w.buttons.BTN_STOP();
    assert.equal(w.labels.BTN_DELETE, 'Delete backup');
    await w.buttons.BTN_DELETE();
    assert.ok(fs.existsSync(path.join(w.dir, 'dme-backup.part')), 'still there: that was a first press again');
});

// One request to the app's phone page.
function ask(link, method, url, options) {
    const o = options || {};
    return new Promise((resolve, reject) => {
        const headers = Object.assign({}, o.headers || {});
        let body = o.body;
        if (body && !Buffer.isBuffer(body)) { body = JSON.stringify(body); headers['content-type'] = 'application/json'; }
        if (o.token) headers['x-link-token'] = o.token;
        if (body) headers['content-length'] = body.length;
        const req = http.request({ host: '127.0.0.1', port: link.port, method: method, path: url, headers: headers, agent: false }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const raw = Buffer.concat(chunks);
                let json = null;
                try { json = JSON.parse(raw.toString('utf8')); } catch (e) { json = null; }
                resolve({ status: res.statusCode, headers: res.headers, raw: raw, json: json });
            });
        });
        req.on('error', reject);
        req.end(body);
    });
}

test('with a finished backup: the phone page downloads it and compares a stock file with it, and Start reads nothing', async t => {
    const dir = tempDir('app-complete');
    t.after(() => removeDir(dir));
    const whole = image();
    const sha = crypto.createHash('sha256').update(whole).digest('hex');
    fs.writeFileSync(path.join(dir, 'dme-backup.bin'), whole);
    new Store(dir).save({ version: 1, layout: require('../apps/dme_backup/store').LAYOUT_ID, done: layout.TOTAL, block: 4087, requests: 1986,
        complete: true, sha256: sha, started: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:20:00.000Z', finished: '2026-01-01T00:20:00.000Z' });
    const w = await boot(t, { dir: dir });
    let shown = await w.frame();
    assert.match(shown, /Backup complete/); assert.match(shown, /100\.0 %/); assert.ok(shown.indexOf('SHA-256 ' + sha) >= 0);
    await w.buttons.BTN_START();
    assert.equal(w.car.calls.length, 0);
    assert.match(await w.frame(), /The backup is complete\. To read the control unit again, delete the backup first\./);
    // the phone page: off until asked for, then the pairing screen with a QR code
    assert.equal(w.link.running, false);
    assert.match(await w.frame(), /Phone page off/);
    await w.buttons.BTN_PHONE();
    assert.equal(w.link.running, true); assert.equal(w.labels.BTN_PHONE, 'Phone page off');
    assert.match(await w.frame(), /The phone page needs a network/);          // this test machine offers no address
    w.link.addresses = () => ['172.16.222.1'];
    shown = await w.frame();
    assert.match(shown, /Open the phone page/); assert.ok(shown.indexOf('http://172.16.222.1:' + w.link.port + '/') >= 0);
    assert.ok(shown.indexOf(w.link.code) >= 0); assert.ok(w.rects > 200, 'the QR code is drawn');
    w.link.addresses = () => [];
    const token = (await ask(w.link, 'POST', '/api/pair', { body: { code: w.link.code } })).json.token;
    assert.match(await w.frame(), /Phone page on: no network address {5}a phone is linked/);
    const state = (await ask(w.link, 'GET', '/api/state', { token: token })).json;
    assert.deepEqual([state.complete, state.sha256, state.percent, state.total, state.comparison], [true, sha, 100, layout.TOTAL, null]);
    assert.ok(!JSON.stringify(state).includes(dir.replace(/\\/g, '\\\\')) && !/[A-Za-z]:\\\\|\/tmp\/|\/data/.test(JSON.stringify(state)), 'no path of the head unit is shown to the phone');
    // download
    const ticket = (await ask(w.link, 'POST', '/api/ticket', { token: token, body: {} })).json;
    assert.equal(ticket.url.split('/')[3], 'dme-backup-' + sha.slice(0, 8) + '.bin');
    const file = await ask(w.link, 'GET', ticket.url);
    assert.equal(file.status, 200); assert.ok(file.raw.equals(whole));
    // compare: a stock file with a changed calibration
    const stock = Buffer.from(whole);
    for (let i = 0; i < 40; i++) stock[0x7A0000 + i] ^= 0x55;
    const result = await ask(w.link, 'POST', '/api/compare', { token: token, body: stock, headers: { 'content-type': 'application/octet-stream' } });
    assert.equal(result.status, 200);
    assert.equal(result.json.headline, '40 of 8,093,696 bytes differ, in 1 area.');
    assert.match(await w.frame(), /Stock file: 40 of 8,093,696 bytes differ, in 1 area\./);
    assert.equal((await ask(w.link, 'GET', '/api/state', { token: token })).json.comparison.different, 40);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['dme-backup.bin', 'dme-backup.json'], 'the stock file is not kept');
    assert.equal(w.car.calls.length, 0, 'nothing the phone did reached the car');
    // the page goes off with the button, and with the app
    await w.buttons.BTN_PHONE();
    assert.equal(w.link.running, false); assert.equal(w.labels.BTN_PHONE, 'Phone page');
    await w.buttons.BTN_PHONE();
    assert.equal(w.link.running, true);
    w.platform.emit('shutdown');
    assert.equal(w.link.running, false);
    assert.equal(w.car.closed, true, 'and the diagnostic link is closed');
});

test('shutting the app down in the middle of a read saves how far it came', async t => {
    const w = await boot(t);
    await w.buttons.BTN_START();
    await until(() => w.reads().length >= 6, 'six reads');
    w.platform.emit('shutdown');
    const state = JSON.parse(fs.readFileSync(path.join(w.dir, 'dme-backup.json'), 'utf8'));
    assert.ok(state.done >= 4087 * 4 && !state.complete);
    const asked = w.reads().length;
    await wait(150);
    assert.ok(w.reads().length <= asked + 1, 'and the reading ends');
    w.process.emit('exit');           // a second end changes nothing
    // the next start of the app carries on from the saved place
    const again = await boot(t, { dir: w.dir });
    assert.equal(again.labels.BTN_START, 'Carry on');
    assert.match(await again.frame(), /Start carries on where it was|Carry on/);
});
