'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Poller, READS, UNIT, hexOf, UNIT_REST_MS, READ_REST_MS } = require('../apps/adaptive_check/reads');
const { Inputs } = require('../apps/adaptive_check/inputs');

const spec = id => READS.filter(r => r.id === id)[0];
const float = x => { const b = Buffer.alloc(4); b.writeFloatBE(x, 0); return Array.from(b); };
const settle = async () => { for (let k = 0; k < 6; k++) await Promise.resolve(); };

// a poller with its own clock, a link that answers from a table, and real inputs
function rig(replies, more) {
    const clock = { t: 5000000 }, asked = [];
    const inputs = new Inputs(() => clock.t);
    const o = Object.assign({ mode: 'all' }, more || {});
    const poller = new Poller({ read(address, identifier) {
        asked.push({ address: address, identifier: identifier, at: clock.t });
        const r = replies(address, identifier);
        if (r instanceof Error) return Promise.reject(r);
        return Promise.resolve(r ? Buffer.from(r) : r);
    } }, { now: () => clock.t, mode: () => o.mode, limitUnit: () => o.limitUnit || 'mph', put: (k, s, v) => inputs.put(k, s, v),
        missing: key => !inputs.good(key, inputs.items[key].sources[0].name) });
    const run = async ms => { const end = clock.t + ms; while (clock.t < end) { clock.t += 40; poller.tick(); await settle(); } };
    return { clock: clock, asked: asked, inputs: inputs, poller: poller, run: run, options: o };
}
const count = (asked, identifier) => asked.filter(a => a.identifier === identifier).length;
const ok = (identifier, data) => [0x62, identifier >> 8, identifier & 255].concat(data);

test('every read is a plain "read data by identifier" to one of five units, each identifier once', () => {
    assert.equal(READS.length, 14);
    const seen = {};
    READS.forEach(r => {
        assert.ok(UNIT[r.unit] > 0 && UNIT[r.unit] < 0xDF, r.id + ' goes to one unit, never to all');
        assert.ok(r.did >= 0xD000 && r.did <= 0xDFFF, r.id);
        assert.equal(seen[r.did], undefined); seen[r.did] = true;
    });
    assert.deepEqual([UNIT.gearbox, UNIT.brakes, UNIT.steering, UNIT.camera, UNIT.suspension], [0x18, 0x29, 0x30, 0x5D, 0x76]);
});

test('the answers are decoded as the units give them', () => {
    assert.deepEqual(spec('pedal').decode([0x00, 0x2D]), { percent: 45 });
    assert.equal(spec('pedal').decode([0x00, 0xC8]), null, '200 % is not a pedal value');
    assert.deepEqual(spec('kick').decode([0x00, 0x01]), { on: true });
    assert.deepEqual(spec('brakeSwitch').decode([0x00, 0x01, 0x00, 0x00]), { on: true });
    assert.deepEqual(spec('gear').decode([0x05, 0x03]), { gear: '3', forward: true, stage: 'D', gate: false });
    assert.deepEqual(spec('gear').decode([0x10, 0x04]), { gear: '8', forward: true, stage: 'S/M gate', gate: true });
    assert.equal(spec('gear').decode([0x00, 0x00]).forward, false);
    assert.equal(spec('gear').decode([0xFF, 0xFF]), null);
    assert.equal(spec('lever').decode([0x07]).lever, 'M/S');
    const long = new Array(63).fill(0); long[62] = 3;
    assert.deepEqual(spec('chassis').decode(long), { value: 3 });
    assert.equal(spec('chassis').text({ value: 3 }), 'Sport (3)');
    assert.equal(spec('chassis').decode(long.slice(0, 40)), null, 'too short an answer is not guessed at');
    const sus = spec('suspension').decode(float(-2.5).concat(float(88), float(0), float(0), [4, 0, 0, 0, 0]));
    assert.ok(Math.abs(sus.lat + 2.5) < 1e-6); assert.equal(sus.kmh, 88); assert.equal(sus.mode, 4);
    assert.deepEqual(spec('dampers').decode([0x03, 0xE8, 0, 0, 0x03, 0xE9, 0, 0, 0x02, 0x58, 0, 0, 0x02, 0x59, 0, 0]).mA, [1000, 0, 1001, 0, 600, 0, 601, 0]);
    assert.deepEqual(spec('limit').decode([1, 45, 1, 45, 1, 45, 90]), { camera: 45, map: 45, fused: 45, mapKnown: true });
    assert.deepEqual(spec('limit').decode([0, 0, 3, 0, 0, 0, 0]), { camera: 0, map: 0, fused: 0, mapKnown: false });
    assert.ok(Math.abs(spec('yaw').decode(float(-12.5).concat([0, 1])).value + 12.5) < 1e-6);
    assert.equal(spec('lateral').decode(float(NaN).concat([0, 0])), null);
    assert.equal(spec('pressure').decode([0x01, 0x2C, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]).bar, 30);
    assert.equal(spec('steer').decode([0xFF, 0xFF, 0xDC, 0xD8]).value, -90);
    assert.equal(spec('steer').decode([0x7F, 0xFF, 0xFF, 0xFF]), null);
    assert.equal(hexOf([0x62, 0xDA, 0x2C, 0, 5]), '62 DA 2C 00 05');
});

test('a check asks every read once; after that only the wanted ones, the pedal most often', async () => {
    const r = rig((address, id) => (id === 0xDA2C ? ok(id, [0, 30]) : id === 0xDA1F ? ok(id, [0, 0]) : id === 0xDA28 ? ok(id, [0, 0, 0, 0]) :
        id === 0xDBDA ? ok(id, float(1.5).concat([0, 1])) : id === 0xDBDB ? ok(id, float(0.5).concat([0, 1])) : [0x7F, 0x22, 0x31]));
    // the car's own signals for yaw rate, acceleration and steering arrive: their stand-in reads are not needed
    const feed = () => ['accelLong', 'accelLat', 'yaw'].forEach(k => r.inputs.put(k, 'dynamics service', 0));
    feed(); r.inputs.put('steer', 'steering service', 0);
    await r.run(1000);
    READS.forEach(x => assert.ok(count(r.asked, x.did) >= 1, x.id + ' was tried'));
    const before = r.asked.length;
    for (let k = 0; k < 10; k++) { feed(); r.inputs.put('steer', 'steering service', 0); await r.run(1000); }
    const later = r.asked.slice(before);
    assert.ok(count(later, 0xDA2C) >= 18 && count(later, 0xDA2C) <= 21, 'pedal twice a second: ' + count(later, 0xDA2C));
    assert.ok(count(later, 0xDA1F) >= 9 && count(later, 0xDA1F) <= 11);
    assert.equal(count(later, 0xDA27), 0, 'the selector lever is a check only');
    assert.equal(count(later, 0xDBD9) + count(later, 0xDBDA) + count(later, 0xDBDB) + count(later, 0xDB57), 0, 'no stand-in read while the signal arrives');
    assert.equal(count(later, 0xDBE5), 0, 'and no brake pressure while the brake light switch answers');
    assert.equal(r.inputs.value('pedal'), 0.3); assert.equal(r.inputs.value('brake'), false); assert.equal(r.inputs.value('kick'), false);
    // never two at once, and never faster than the clock's step
    for (let k = 1; k < r.asked.length; k++) assert.ok(r.asked[k].at > r.asked[k - 1].at);
    const snap = r.poller.snapshot();
    assert.equal(snap.filter(x => x.id === 'pedal')[0].verdict, 'answered');
    assert.equal(snap.filter(x => x.id === 'pedal')[0].text, '30 %');
    assert.match(snap.filter(x => x.id === 'chassis')[0].verdict, /^refused: identifier not known/);
});

test('stand-in reads are asked while the car does not send the value itself', async () => {
    const r = rig((address, id) => (id === 0xDBDA ? ok(id, float(3.2).concat([0, 1])) : id === 0xDB57 ? ok(id, [0, 0, 0x0B, 0xB8]) : id === 0xDBE5 ? ok(id, [0, 250, 0, 240, 0, 0, 0, 0, 0, 0, 0, 0]) : null));
    await r.run(8000);
    assert.ok(count(r.asked, 0xDBDA) >= 5);
    assert.ok(Math.abs(r.inputs.value('accelLat') - 3.2) < 1e-6);
    assert.equal(r.inputs.value('steer'), 30);
    assert.equal(r.inputs.value('brake'), true, 'brake pressure stands in for the silent brake light switch');
});

test('a unit that does not answer is left alone for a while, a refused read too', async () => {
    const r = rig((address, id) => (address === 0x18 ? null : [0x7F, 0x22, 0x31]));
    await r.run(20000);
    const gearbox = r.asked.filter(a => a.address === 0x18).length;
    assert.ok(gearbox >= 3 && gearbox <= 5, 'three tries, then rest: ' + gearbox);
    assert.ok(count(r.asked, 0xDD3D) <= 3, 'a refused read is tried three times, then rests');
    await r.run(UNIT_REST_MS);
    assert.ok(r.asked.filter(a => a.address === 0x18).length > gearbox, 'and is tried again later');
    assert.ok(READ_REST_MS >= 30000);
    assert.match(r.poller.snapshot().filter(x => x.id === 'pedal')[0].verdict, /no answer/);
});

test('a unit that answers some reads and stays silent on others keeps being asked for the ones it answers', async () => {
    const r = rig((address, id) => (id === 0xDA2C ? ok(id, [0, 60]) : id === 0xDA1F ? ok(id, [0, 0]) : null));
    await r.run(10000);
    assert.ok(count(r.asked, 0xDA2C) >= 17, 'the pedal is still read twice a second: ' + count(r.asked, 0xDA2C));
    assert.equal(r.inputs.value('pedal'), 0.6);
    assert.ok(count(r.asked, 0xDA28) <= 3, 'the silent read is tried three times, then rests: ' + count(r.asked, 0xDA28));
    await r.run(READ_REST_MS);
    assert.ok(count(r.asked, 0xDA28) >= 4, 'and is tried again later');
});

test('the settings: gearbox and suspension only, or nothing at all', async () => {
    const drive = rig(() => null, { mode: 'drive' });
    await drive.run(5000);
    assert.ok(drive.asked.length > 0);
    assert.ok(drive.asked.every(a => a.address === 0x18 || a.address === 0x76));
    const off = rig(() => null, { mode: 'off' });
    await off.run(5000);
    assert.equal(off.asked.length, 0);
});

test('the speed limit is taken in the unit set, from the map first', async () => {
    const r = rig((address, id) => (id === 0xD3AA ? ok(id, [1, 55, 1, 65, 1, 55, 80]) : null));
    await r.run(2000);
    assert.ok(Math.abs(r.inputs.value('limit') - 65 * 0.44704) < 1e-6);
    const metric = rig((address, id) => (id === 0xD3AA ? ok(id, [0, 0, 1, 100, 0, 0, 0]) : null), { limitUnit: 'kmh' });
    await metric.run(2000);
    assert.ok(Math.abs(metric.inputs.value('limit') - 27.778) < 1e-6);
});

test('a link that fails is reported and tried again later, without a flood', async () => {
    const r = rig(() => new Error('transport refused: APP_REQUEST_NOT_ACCEPTED'));
    await r.run(12000);
    assert.match(r.poller.error, /transport refused/);
    assert.ok(r.asked.length <= 4, 'one try every 5 s: ' + r.asked.length);
});

// The app kit's own read-only link is what the app uses on the car. Where the kit is on this PC, check that the
// requests this app makes pass it, and that it lets nothing else through.
const kit = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime', 'readonly-diag.js');
test('the app kit\'s read-only link takes these reads and refuses everything else', { skip: !fs.existsSync(kit) && 'app kit not fetched yet (run the build)' }, async () => {
    const { ReadOnlyDiag, check } = require(kit);
    READS.forEach(r => check(UNIT[r.unit], 0x22, [r.did >> 8, r.did & 255], false));
    for (const service of [0x10, 0x11, 0x14, 0x23, 0x27, 0x28, 0x2E, 0x2F, 0x31, 0x34, 0x3D, 0x3E, 0x85])
        assert.throws(() => check(0x29, service, [0xDB, 0xD9], false), /not allowed/, 'service ' + service.toString(16));
    assert.throws(() => check(0xDF, 0x22, [0xDB, 0xD9], true), /only 22 F1 50/);
    const sent = [];
    let onReply = null;
    const signals = { async proxy() { return {}; }, async on(p, name, fn) { onReply = fn; }, async onAvailable(p, fn) { fn(true); },
        async call(p, method, args) {
            sent.push({ method: method, target: args.targetAddress, service: args.serviceID, data: Array.from(args.udsData) });
            setImmediate(() => onReply({ errorCode: 'NO_ERROR', udsResponse: Buffer.from([0xF0, 0xF2, 0x71, 1, 0xF, 0xB, args.targetAddress, 0, 5, 0x62, 0xDA, 0x2C, 0x00, 0x2A]) }));
            return 'NO_ERROR';
        } };
    const quiet = { info() {}, warn() {}, error() {} };
    const link = await new ReadOnlyDiag(signals, quiet, { silentAfter: 1000000 }).init();
    const reply = await link.read(0x18, 0xDA2C, 800);
    assert.deepEqual(sent, [{ method: 'sendTasuRequest', target: 0x18, service: 0x22, data: [0xDA, 0x2C] }]);
    assert.deepEqual(Array.from(reply), [0x62, 0xDA, 0x2C, 0x00, 0x2A]);
    assert.deepEqual(spec('pedal').decode(Array.from(reply).slice(3)), { percent: 42 });
});
