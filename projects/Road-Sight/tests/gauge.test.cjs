'use strict';
// 0.9.7: the camera's distances, measured against the car's own speed (gauge.js), and what the picture does with the result.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const scene = require('../apps/road_sight/scene');
const { Steady } = require('../apps/road_sight/steady');
const { Gauge, GAUGE, ANCHOR, FEET, scaleFor, keepable, gapFor, text } = require('../apps/road_sight/gauge');
const { SAMPLES } = require('../tools/preview.cjs');
const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'road_sight', 'app.json'), 'utf8'));
const copy = v => JSON.parse(JSON.stringify(v));
const STEP = 0.05;   // seconds between two of the camera's messages

// A drive at `speed` m/s past `cars` parked road users, one after another, each first seen `from` metres ahead and
// passed; the camera sends `scale` times the metres (plus `offset`), with `noise` on top.
function drive(gauge, scale, opts) {
    const o = Object.assign({ speed: 14, cars: 8, from: 40, offset: 6, noise: 0, state: 'parked', side: 3, start: 1000 }, opts);
    let now = o.start, seed = 7;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
    for (let c = 0; c < o.cars; c++) {
        for (let real = o.from; real > 1; real -= o.speed * STEP) {
            now += STEP * 1000;
            const sent = scale * real + o.offset + o.noise * rand();
            gauge.note([{ id: 100 + c + (o.ids || 0), sent: sent, side: o.side, state: o.state, predicted: false, crossing: false }], o.speed, now, STEP, true);
        }
    }
    return now;
}

test('a parked road user comes nearer as fast as the car drives: that measures what the camera\'s number counts in', () => {
    // metres: the number falls by one for each metre driven
    let g = new Gauge(); drive(g, 1);
    let v = g.value();
    assert.ok(Math.abs(v.k - 1) < 0.02, 'metres: ' + v.k); assert.equal(v.sure, true); assert.equal(v.users, 8); assert.ok(v.n >= GAUGE.sure);
    // twice the metres, and feet, each with the noise of a real camera on it
    g = new Gauge(); drive(g, 2, { noise: 0.6 }); v = g.value();
    assert.ok(Math.abs(v.k - 2) < 0.1 && v.sure, 'twice: ' + JSON.stringify(v));
    g = new Gauge(); drive(g, FEET, { noise: 0.8, from: 30 }); v = g.value();
    assert.ok(Math.abs(v.k - FEET) < 0.2 && v.sure, 'feet: ' + JSON.stringify(v));
    // where the number counts from does not matter: only how it falls
    g = new Gauge(); drive(g, 1, { offset: 0 }); assert.ok(Math.abs(g.value().k - 1) < 0.02);
    // the value is worked out once and kept until a new sample comes
    const kept = g.value(); assert.equal(g.value(), kept);
});

test('it is sure only with enough samples from enough road users that agree; before that nothing changes', () => {
    const g = new Gauge();
    assert.deepEqual(g.value(), { k: null, n: 0, users: 0, spread: null, sure: false }, 'nothing measured yet');
    drive(g, 2, { cars: 3 });
    let v = g.value();
    assert.ok(v.n >= GAUGE.sure - 4 && v.users === 3 && v.sure === false, 'three road users are too few: ' + JSON.stringify(v));
    assert.deepEqual(scaleFor('auto', v, undefined).k, 1, 'so the picture stays as it was');
    assert.match(scaleFor('auto', v, undefined).how, /not measured yet/);
    drive(g, 2, { cars: 3, ids: 50 }); v = g.value();
    assert.equal(v.sure, true); assert.equal(scaleFor('auto', v, undefined).k, 2);
    // samples that do not agree are not a measurement, however many
    const mixed = new Gauge();
    drive(mixed, 1, { cars: 4 }); drive(mixed, 2.4, { cars: 4, ids: 50 }); drive(mixed, 3.6, { cars: 4, ids: 90, from: 30 });
    assert.equal(mixed.value().sure, false, JSON.stringify(mixed.value()));
    // only the last samples count: an old reading gives way to a new one
    const turned = new Gauge(); drive(turned, 1, { cars: 12 }); drive(turned, 2, { cars: 30, ids: 500 });
    assert.ok(Math.abs(turned.value().k - 2) < 0.05 && turned.value().n === GAUGE.keep);
});

test('only what stands still is measured, only while the car drives, and a jump starts again', () => {
    // a moving road user says nothing about the car's own speed
    let g = new Gauge(); drive(g, 2, { state: 'moving' }); assert.equal(g.value().n, 0);
    g = new Gauge(); drive(g, 2, { state: '' }); assert.equal(g.value().n, 0);
    // the camera's own guesses, crossing road users, and those far to the side are left out
    g = new Gauge();
    for (let i = 0, real = 60; real > 5; i++, real -= 0.7) g.note([{ id: 1, sent: real, side: 2, state: 'parked', predicted: true }, { id: 2, sent: real, side: 2, state: 'stopped', crossing: true },
        { id: 3, sent: real, side: 14, state: 'parked' }, { id: null, sent: real, side: 1, state: 'parked' }, { id: 4, sent: 'x', side: 1, state: 'parked' }, null], 14, 1000 + i * 50, 0.05, true);
    assert.equal(g.value().n, 0);
    // a car that stands, crawls or flies measures nothing; neither does a frame without a new message from the camera
    for (const speed of [14, 0, 2, 90, null, NaN]) {
        g = new Gauge();
        for (let i = 0, real = 60; real > 5; i++, real -= 0.7) g.note([{ id: 1, sent: real, side: 2, state: 'parked' }], speed, 1000 + i * 50, 0.05, true);
        if (speed === 14) assert.ok(g.value().n >= 4, 'at a driving speed it is measured: ' + g.value().n); else assert.equal(g.value().n, 0, 'at ' + speed);
    }
    g = new Gauge();
    for (let i = 0, real = 60; real > 5; i++, real -= 0.7) g.note([{ id: 1, sent: real, side: 2, state: 'parked' }], 14, 1000 + i * 50, 0.05, false);
    assert.equal(g.value().n, 0, 'the same list again is no new measurement');
    // the same name given to another road user (a jump no driving explains): the stretch starts again, and no sample spans the jump
    g = new Gauge();
    let now = 1000;
    const feed = (id, from, to) => { for (let real = from; real > to; real -= 0.7) { now += 50; g.note([{ id: id, sent: real, side: 2, state: 'parked' }], 14, now, 0.05, true); } };
    feed(1, 60, 52); feed(1, 30, 24); feed(1, 90, 83);
    assert.equal(g.value().n, 0, 'three short stretches, none long enough: ' + JSON.stringify(g.value()));
    // standing at a light drops what was being measured; the samples stay
    g = new Gauge(); drive(g, 2, { cars: 6 }); const before = g.value().n;
    g.note([{ id: 900, sent: 30, side: 0, state: 'stopped' }], 14, 900000, 0.05, true); g.pause(); assert.deepEqual(g.open, {}); assert.equal(g.value().n, before);
    // a sample that cannot be (the number rose while the car drove on, or fell absurdly fast) is thrown away
    g = new Gauge(); drive(g, -0.5, { offset: 80 }); assert.equal(g.value().n, 0);
    g = new Gauge(); drive(g, 9, { from: 12 }); assert.equal(g.value().n, 0);
});

test('the scale the picture uses: the setting, this drive\'s measurement, an earlier drive\'s, or none', () => {
    const sure = k => ({ k: k, n: 20, users: 8, spread: 0.1, sure: true }), unsure = { k: 2, n: 5, users: 2, spread: 0.1, sure: false };
    assert.deepEqual([scaleFor('half', null, undefined).k, scaleFor('sent', sure(2), 2).k, scaleFor('feet', null, 1).k], [2, 1, FEET], 'a setting wins over every measurement');
    assert.deepEqual([scaleFor('auto', sure(2.04), undefined).k, scaleFor('auto', sure(2.04), undefined).how], [2.04, 'measured on this drive']);
    assert.equal(scaleFor('auto', sure(1.08), undefined).k, 1, 'close to one is one: the camera counts in metres');
    assert.equal(scaleFor('auto', sure(0.93), 2).k, 1, 'and a new sure measurement replaces an older drive\'s');
    assert.deepEqual([scaleFor('auto', unsure, 1.96).k, scaleFor('auto', unsure, 1.96).how], [1.96, 'measured on an earlier drive']);
    assert.deepEqual([scaleFor('auto', null, undefined).k, scaleFor(undefined, null, 'x').k, scaleFor('auto', unsure, 0).k, scaleFor('auto', unsure, 9).k, scaleFor('auto', unsure, NaN).k], [1, 1, 1, 1, 1]);
    // a sure measurement that cannot be right is not applied
    assert.deepEqual([scaleFor('auto', sure(4.6), undefined).k, scaleFor('auto', sure(0.31), undefined).k], [1, 1]); assert.match(scaleFor('auto', sure(4.6), undefined).how, /not believable/);
    // what is kept for the next drive: a sure, believable scale that differs from the one kept
    assert.deepEqual([keepable(sure(2.043), undefined), keepable(sure(2.043), 2.04), keepable(sure(2.043), 1), keepable(unsure, undefined), keepable(null, 2), keepable(sure(7), undefined), keepable(sure(1.02), 'x')],
        [2.04, null, 2.04, null, null, null, 1.02]);
    // the gap for a scale other than one: the two photos stay where they were, whatever the scale
    for (const k of [1.5, 2, FEET]) assert.equal(gapFor(ANCHOR.sent, k), ANCHOR.gap);
    assert.ok(Math.abs(gapFor(11, 2) - 4) < 1e-9 && Math.abs(gapFor(14, 2) - 5.5) < 1e-9, 'with two: 11 is 4 m, 14 is 5.5 m, as photographed');
    assert.ok(Math.abs(gapFor(40, 2) - 18.5) < 1e-9, 'and 40 is 18.5 m, where the reading up to 0.9.6 says 33.7');
    // the small print
    assert.equal(text(null), '');
    assert.equal(text(scaleFor('auto', null, undefined)), 'distances: not measured yet: as the camera sends them | no parked or stopped road user measured on this drive yet');
    assert.equal(text(scaleFor('auto', sure(2.04), undefined)), 'distances: measured on this drive, the camera\'s number divided by 2.04 | the camera\'s number falls 2.04 for each metre driven towards a parked or stopped road user (20 samples, 8 road users)');
    assert.match(text(scaleFor('half', unsure, undefined)), /^distances: halved \(a setting\), the camera's number divided by 2 \| .*\(5 samples, 2 road users, not sure yet\)$/);
});

// A snapshot holding just the given values, as the scene tests build it.
function snapshot(values) {
    const byService = {};
    Object.keys(values).forEach(key => {
        const [service, member] = key.split('|');
        (byService[service] = byService[service] || []).push({ name: member, kind: 'event', count: 1, age: 40, rate: 17, value: values[key] });
    });
    return Object.keys(byService).map(name => ({ name: name, iface: 'x.' + name, group: 'x', id: 1, members: byService[name], total: 1, seen: 1 }));
}
const P = 'ObjectRecognitionFrontCamera2|';
const camera = () => snapshot({ [P + 'ObjectPosition']: copy(SAMPLES[P + 'ObjectPosition']), [P + 'ObjectRecognition']: copy(SAMPLES[P + 'ObjectRecognition']), [P + 'ObjectMovement']: copy(SAMPLES[P + 'ObjectMovement']) });

test('the picture with a scale: road users stand nearer, their number as sent is kept, and without one nothing changes', () => {
    const plain = scene.build(camera()), same = scene.build(camera(), { gap: scaleFor('auto', null, undefined) }), half = scene.build(camera(), { gap: scaleFor('half', null, undefined) });
    assert.ok(Math.abs(plain.lead.dist - 21.15) < 0.02 && plain.lead.sent === 27.5, 'as up to 0.9.6: ' + plain.lead.dist);
    assert.deepEqual(same.objects.map(o => [o.x, o.dist]), plain.objects.map(o => [o.x, o.dist]), 'a scale of one changes nothing');
    assert.equal(plain.gap, null); assert.equal(same.gap.k, 1);
    // halved: sent as 27.5, it stands 4.75 + (27.5 - 12.5) / 2 = 12.25 m from the car's nose, and is drawn there
    assert.ok(Math.abs(half.lead.dist - 12.25) < 1e-6 && half.lead.sent === 27.5, 'halved: ' + half.lead.dist);
    half.camera.forEach((o, i) => {
        const was = plain.camera[i];
        assert.equal(o.sent, was.sent); assert.equal(o.y, was.y, 'sideways nothing changes');
        if (o.sent > ANCHOR.sent + 8) assert.ok(o.dist < was.dist - 2 && o.x < was.x, 'nearer: ' + o.dist + ' against ' + was.dist);
        assert.ok(o.dist >= 0.3, 'never drawn into the car\'s own nose');
        assert.ok(o.x > o.dist, 'its middle lies beyond its nearest face');
    });
    // the small print says which, and shows the number as sent
    const rows = scene.rawText(half).join('\n') + '\n' + scene.navText(half).join('\n');
    assert.match(rows, /\(number \/ 2\)/); assert.match(rows, /distances: halved \(a setting\), the camera's number divided by 2/);
    assert.ok(!/number \//.test(scene.rawText(plain).join('\n')));
    // a broken scale is no scale
    for (const k of [0, -2, NaN, 'x', null]) assert.ok(Math.abs(scene.build(camera(), { gap: { k: k, how: 'x', measured: null } }).lead.dist - 21.15) < 0.02);
});

test('the memory between frames measures as it goes, from the camera\'s numbers as sent, and keeps what it measured over a pause', () => {
    const s = new Steady();
    let now = 1000, stamp = 0;
    const frame = (camera, speed) => { now += 50; stamp++; return s.update({ lanes: [], camera: camera, bmw: { speed: speed, objects: [], lanes: [] }, warned: [], lead: null, light: null, nav: null, beside: null, laneWidth: null,
        stamps: { camera: stamp, scene: stamp, lanes: stamp } }, now); };
    const parked = (id, real) => ({ id: id, kind: 'car', x: real, y: 3, dist: real, sent: 2 * real + 6, side: 3, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, tube: '', state: 'parked', oncoming: false, crossing: false, speed: 0, brake: 0, flash: '', sure: null, predicted: false });
    for (let c = 0; c < 7; c++) for (let real = 40; real > 2; real -= 14 * 0.05) frame([parked(200 + c, real)], 14);
    const v = s.gauge.value();
    assert.ok(Math.abs(v.k - 2) < 0.03 && v.sure, JSON.stringify(v));
    // a long pause resets the picture's memory, not the measurement
    now += 60000; frame([], 0);
    assert.equal(s.gauge.value().n, v.n); assert.deepEqual(s.gauge.open, {});
    // without BMW's scene there is no speed, and nothing is measured
    const t = new Steady(); let at = 1000;
    for (let real = 60; real > 5; real -= 0.7) { at += 50; t.update({ lanes: [], camera: [parked(1, real)], bmw: null, warned: [], lead: null, light: null, nav: null, beside: null, laneWidth: null, stamps: { camera: at, scene: at, lanes: at } }, at); }
    assert.equal(t.gauge.value().n, 0);
});

test('the setting: measured unless chosen otherwise, with the choices the code knows', () => {
    const s = spec.settings.find(x => x.key === 'gapScale');
    assert.ok(s && s.type === 'choice' && s.default === 'auto' && s.label);
    assert.deepEqual(s.options.map(o => o[0]), ['auto', 'sent', 'half', 'feet']);
    s.options.forEach(o => assert.ok(typeof o[1] === 'string' && o[1].length > 5 && scaleFor(o[0], null, undefined).k >= 1));
    assert.ok(!spec.settings.some(x => x.key === 'gapMeasured'), 'what was measured is kept by the app, and is not a switch');
    const main = fs.readFileSync(path.join(__dirname, '..', 'apps', 'road_sight', 'main.js'), 'utf8');
    assert.ok(/settings\.get\('gapScale'\)/.test(main) && /settings\.set\('gapMeasured'/.test(main) && /settings\.get\('gapMeasured'\)/.test(main));
});
