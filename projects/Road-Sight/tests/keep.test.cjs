'use strict';
// Road users the camera stops reporting (0.9.5): one that has been followed for a while is remembered. It moves on
// along its lane, is kept for as long as there is a reason why the camera may not see it, and is the same road user
// again when the camera reports one where it would be by now, with the same tag. Every value here is invented.
const test = require('node:test');
const assert = require('node:assert/strict');
const scene = require('../apps/road_sight/scene');
const view = require('../apps/road_sight/view');
const { Steady, TIME, KEEP } = require('../apps/road_sight/steady');
const preview = require('../tools/preview.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');

const STEP = 66;
const car = (id, x, y, more) => Object.assign({ id: id, kind: 'car', x: x, y: y, dist: x, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, tube: '', state: 'moving',
    oncoming: false, crossing: false, speed: 12, brake: 0, flash: '', sure: null }, more);
const truck = (id, x, y, more) => car(id, x, y, Object.assign({ kind: 'truck', len: 9, wid: 2.5, hgt: 3.3 }, more));
function run(steady, from, frames, make) {
    const out = [];
    for (let i = 0; i < frames; i++) {
        const stamp = (steady._stamp || 0) + 1;
        steady._stamp = stamp;
        out.push(steady.update(Object.assign({ lanes: [], camera: [], bmw: null, warned: [], lead: null, light: null, nav: null, beside: null, laneWidth: null },
            make(i), { stamps: { camera: stamp, scene: stamp, lanes: stamp } }), from + i * STEP));
    }
    return out;
}
// A memory that has been running on an empty road for a second, so that nothing is shown "at once" any more.
function warm() { const s = new Steady(); run(s, 1000, 16, () => ({})); return s; }
const T0 = 1000 + 16 * STEP, SECOND = Math.round(1000 / STEP);
const by = (f, tag) => f.users.filter(u => u.tag === tag)[0] || null;

test('a car being passed stays beside the own car after it has left the camera\'s view, and goes when it is behind the picture', () => {
    const s = warm();
    // a car in the next lane on the left, 4.5 m a second slower: the camera reports it until it is 5 m ahead of the zero point
    const seen = run(s, T0, 84, i => ({ camera: [car(5, 30 - i * 0.3, 3.5)] })), last = seen[83].users[0];
    assert.ok(Math.abs(last.x - 5.1) < 0.6 && last.held === 0 && last.sure === 1, 'followed down to ' + last.x);
    // how far the camera sees to the side is learnt from that: about 28 degrees here, where 23 were assumed
    assert.equal(KEEP.half, 0.4); assert.ok(s.viewHalf > 0.47 && s.viewHalf < 0.5, 'the view: ' + s.viewHalf);
    // then the camera drops it from its list. Up to 0.9.4 it faded within a second; now it is remembered
    const gone = run(s, T0 + 84 * STEP, 5 * SECOND, () => ({ camera: [] }));
    const at1 = gone[SECOND].users[0], at2 = gone[2 * SECOND].users[0];
    assert.ok(at1 && at2, 'still drawn after two seconds');
    assert.deepEqual([at1.why, at2.why, at1.alpha, at2.alpha, at1.tag, at2.tag], ['view', 'view', 1, 1, last.tag, last.tag]);
    assert.ok(at1.held > 800 && at1.held < 1200 && at2.held > at1.held, 'for how long: ' + at1.held + ', ' + at2.held);
    // it goes on falling back at the speed it had, in its lane
    assert.ok(Math.abs(at1.x - (last.x - 4.5)) < 1.2 && Math.abs(at2.x - (last.x - 9)) < 2, 'where: ' + at1.x + ', ' + at2.x);
    assert.ok(Math.abs(at2.y - 3.5) < 0.2, 'beside the car: ' + at2.y);
    // its place is less sure by the second, and its key is no longer the camera's number
    assert.ok(at1.sure < 1 && at2.sure < at1.sure && at2.sure > 0.3, at1.sure + ', ' + at2.sure); assert.match(at2.key, /^camera:~\d+$/);
    // ... which the camera may give to another road user at once: the two are two
    assert.equal(s.tracks['camera:5'], undefined);
    // behind the picture it is given up
    assert.equal(gone[5 * SECOND - 1].users.length, 0, 'gone once it is ' + (-KEEP.behind) + ' m behind'); assert.equal(Object.keys(s.tracks).length, 0);
    // what the small print says while it is remembered
    assert.match(s.kept, /^remembered: 0 \| found again: 0 of 1, camera view 2[78] deg each side$/);
    const mid = warm();
    run(mid, T0, 84, i => ({ camera: [car(5, 30 - i * 0.3, 3.5)] })); run(mid, T0 + 84 * STEP, SECOND, () => ({ camera: [] }));
    assert.match(mid.kept, /^remembered: 1 \(0 behind another, 1 out of view, 0 not seen\) \| found again: 0 of 1, camera view 2[78] deg each side$/);
});

test('where the camera should see a road user and reports none, it goes as quickly as it always has', () => {
    assert.equal(KEEP.clear, TIME.coast);
    const s = warm();
    run(s, T0, 40, () => ({ camera: [car(3, 40, 0)] }));
    const gone = run(s, T0 + 40 * STEP, 20, () => ({ camera: [] }));
    assert.deepEqual([gone[2].users[0].why, gone[2].users[0].alpha], ['clear', 1]);
    assert.ok(gone[11].users[0].alpha < 1, 'fading after ' + KEEP.clear + ' ms'); assert.equal(gone[17].users.length, 0);
    // a lorry behind a car is not hidden by it: the camera sees it over the car's roof
    const tall = warm();
    run(tall, T0, 40, () => ({ camera: [car(1, 20, 0), truck(2, 45, 0)] }));
    const over = run(tall, T0 + 40 * STEP, 20, () => ({ camera: [car(1, 20, 0)] }));
    assert.equal(over[2].users.filter(u => u.kind === 'truck')[0].why, 'clear'); assert.equal(over[17].users.length, 1);
    // one that was followed for less than a second is not remembered at all, nor one that was crossing
    const brief = warm();
    run(brief, T0, 10, i => ({ camera: [car(5, 8 - i * 0.3, 3.5)] }));
    const short = run(brief, T0 + 10 * STEP, 20, () => ({ camera: [] }));
    assert.equal(short[3].users[0].held, 0); assert.equal(short[17].users.length, 0);
    const cross = warm();
    run(cross, T0, 40, i => ({ camera: [car(5, 8 - i * 0.05, 3.5, { crossing: true })] }));
    assert.equal(run(cross, T0 + 40 * STEP, 20, () => ({ camera: [] }))[17].users.length, 0);
});

test('the car in front of the one ahead is kept while that one hides it, and is the same car when the camera reports it again', () => {
    const s = warm();
    const both = run(s, T0, 2 * SECOND, () => ({ camera: [car(1, 20, 0), car(2, 45, 0.2)] })).pop();
    const far = both.users.filter(u => u.x > 30)[0], tag = far.tag;
    assert.equal(both.users.length, 2); assert.ok(tag > 0 && tag !== both.users.filter(u => u.x < 30)[0].tag, 'each has a tag of its own');
    // the camera loses the far one behind the near one
    const hidden = run(s, T0 + 2 * SECOND * STEP, 3 * SECOND, () => ({ camera: [car(1, 20, 0)] }));
    const kept = by(hidden[3 * SECOND - 1], tag);
    assert.ok(kept, 'still drawn after three seconds');
    assert.deepEqual([kept.why, kept.alpha, hidden[3 * SECOND - 1].users.length], ['hidden', 1, 2]);
    assert.ok(Math.abs(kept.x - 45) < 1 && Math.abs(kept.y - 0.2) < 0.2, 'where it was: it kept the car\'s pace');
    assert.equal(kept.brake, 0, 'its lamps are not remembered');
    assert.match(s.kept, /^remembered: 1 \(1 behind another, 0 out of view, 0 not seen\)/);
    // the camera reports a car there again under a new number, a little further on: the same car, at once, without fading in
    const back = run(s, T0 + 5 * SECOND * STEP, SECOND, () => ({ camera: [car(1, 20, 0), car(9, 47.5, 0.3)] }));
    const first = by(back[0], tag), late = by(back[SECOND - 1], tag);
    assert.ok(first && late, 'the same tag');
    assert.deepEqual([first.key, first.held, first.alpha, first.found, back[0].users.length], ['camera:9', 0, 1, 1, 2]);
    // it is drawn where it was remembered and slides to where it is seen
    assert.ok(Math.abs(first.x - 45) < 0.9, 'no jump: ' + first.x); assert.ok(Math.abs(late.x - 47.5) < 0.3, 'then where the camera has it: ' + late.x);
    for (let i = 1; i < SECOND; i++) assert.ok(Math.abs(by(back[i], tag).x - by(back[i - 1], tag).x) < 0.9, 'a slide, frame ' + i);
    assert.match(s.kept, /^remembered: 0 \| found again: 1 of 1,/);
    // hidden for longer than KEEP.hidden, it is given up
    const long = warm();
    run(long, T0, 2 * SECOND, () => ({ camera: [car(1, 20, 0), car(2, 45, 0.2)] }));
    const waits = run(long, T0 + 2 * SECOND * STEP, 8 * SECOND, () => ({ camera: [car(1, 20, 0)] }));
    assert.equal(waits[5 * SECOND].users.length, 2); assert.equal(waits[8 * SECOND - 1].users.length, 1, 'after ' + KEEP.hidden + ' ms');
    // once the one in front moves aside the place is in plain view: reported there or given up within a second
    const aside = warm();
    run(aside, T0, 2 * SECOND, () => ({ camera: [car(1, 20, 0), car(2, 45, 0.2)] })); run(aside, T0 + 2 * SECOND * STEP, SECOND, () => ({ camera: [car(1, 20, 0)] }));
    const open = run(aside, T0 + 3 * SECOND * STEP, 2 * SECOND, i => ({ camera: [car(1, 20, Math.min(3.5, i * 0.4))] }));
    assert.equal(open[2 * SECOND - 1].users.length, 1, 'not seen where it should be: gone');
});

test('the tag: what appears must be the same kind of thing, the same way round and the same size, and stand where the remembered one would be', () => {
    const lost = () => { const s = warm(); run(s, T0, 2 * SECOND, () => ({ camera: [car(1, 20, 0), car(2, 45, 0.2)] })); run(s, T0 + 2 * SECOND * STEP, SECOND, () => ({ camera: [car(1, 20, 0)] })); return s; };
    const appear = made => { const s = lost(), tag = s.tracks[Object.keys(s.tracks).filter(k => /~/.test(k))[0]].tag; return { f: run(s, T0 + 3 * SECOND * STEP, SECOND, () => ({ camera: [car(1, 20, 0), made] })), tag: tag, s: s }; };
    const same = r => !!by(r.f[0], r.tag) && by(r.f[0], r.tag).held === 0;
    // the same car a little off: yes. A van of nearly its size: yes, a vehicle is a vehicle
    assert.equal(same(appear(car(9, 46, 0.4))), true);
    assert.equal(same(appear(car(9, 46, 0.4, { kind: 'van', wid: 2, hgt: 2.2 }))), true);
    // a lorry, a motorbike, a pedestrian, or a car coming the other way: no
    assert.equal(same(appear(truck(9, 46, 0.4))), false);
    assert.equal(same(appear(car(9, 46, 0.4, { kind: 'bike', len: 2.1, wid: 0.8, hgt: 1.5 }))), false);
    assert.equal(same(appear(car(9, 46, 0.4, { kind: 'pedestrian', len: 0.6, wid: 0.6, hgt: 1.75 }))), false);
    assert.equal(same(appear(car(9, 46, 0.4, { oncoming: true, yaw: Math.PI }))), false);
    // a car in the next lane, or one far from where it would be: no
    assert.equal(same(appear(car(9, 46, 3.7))), false);
    assert.equal(same(appear(car(9, 70, 0.2))), false);
    // the gate grows with the time it has been hidden: after a second, 3 m and twice 1.8 m of doubt
    assert.equal(same(appear(car(9, 51, 0.2))), true); assert.equal(same(appear(car(9, 53, 0.2))), false);
    // the camera's own number given again elsewhere is another road user: the remembered one stays, the new one is new
    const reused = appear(car(2, 70, -3.5));
    assert.equal(by(reused.f[5], reused.tag).why, 'hidden');
    const fresh = reused.f[5].users.filter(u => u.key === 'camera:2')[0];
    assert.ok(fresh && fresh.tag !== reused.tag && fresh.found === 0);
    // where a road user is reported that is not the remembered one, the remembered one gives way to it
    const lorry = appear(truck(9, 46, 0.4));
    assert.deepEqual(lorry.f[SECOND - 1].users.map(u => u.kind).sort(), ['car', 'truck']); assert.equal(by(lorry.f[SECOND - 1], lorry.tag), null);
});

test('a remembered road user follows the road and the own car\'s speed, and is not drawn inside the own car', () => {
    const lanesAt = (ys, speed) => ({ display: 'DISPLAY', egoY: 0, egoLane: 1, speed: speed, lanes: ys.map((y, i) => ({ id: i + 1, y: y, wide: 3.5 })), objects: [],
        left: 'VISIBLE', right: 'VISIBLE', leftLane: 1, rightLane: 1, change: '', searching: false, hands: '', acc: 'OFF', following: 'NOT_FOLLOWING', wanted: null, actual: null });
    // the own car at 20 m/s beside one that holds its place; then the own car speeds up by 3 m/s: the other falls back at that pace
    const s = warm();
    run(s, T0, 2 * SECOND, () => ({ camera: [car(5, 6, 3.5)], bmw: lanesAt([0, 3.5], 20) }));
    const held = run(s, T0 + 2 * SECOND * STEP, SECOND, () => ({ camera: [], bmw: lanesAt([0, 3.5], 20) })).pop().users[0];
    assert.equal(held.why, 'view'); assert.ok(Math.abs(held.x - 6) < 0.3, 'it holds its place: ' + held.x);
    const faster = run(s, T0 + 3 * SECOND * STEP, SECOND, () => ({ camera: [], bmw: lanesAt([0, 3.5], 23) })).pop().users[0];
    assert.ok(Math.abs(faster.x - (held.x - 3)) < 0.4, 'it falls back by 3 m in a second: ' + held.x + ' -> ' + faster.x);
    // a bend: the remembered road user keeps its place across the road, along the camera's lines
    const bent = [0, 1].map(slot => ({ slot: slot, y0: slot ? -1.75 : 1.75, a: 0, c: 0.004, k1: 0, end: 60, type: 'DASHED', colour: 'WHITE' }));
    const b = warm(), path = x => 0.004 * x * x / 2;
    run(b, T0, 2 * SECOND, () => ({ lanes: bent, camera: [car(1, 20, path(20)), car(2, 45, path(45))] }));
    const round = run(b, T0 + 2 * SECOND * STEP, 2 * SECOND, i => ({ lanes: bent, camera: [car(1, 20, path(20))] })).pop();
    const far = round.users.filter(u => u.x > 30)[0];
    assert.ok(far && far.why === 'hidden' && Math.abs(far.y - path(far.x)) < 0.4, 'on the road\'s line: ' + (far && far.y)); assert.ok(far.yaw > 0.1, 'turned with it');
    // an oncoming car that leaves the view passes the own car and is gone behind it within two seconds; it is never inside the own car
    const o = warm();
    const pass = run(o, T0, 30, i => ({ camera: [car(7, 60 - i * 1.8, 3.5, { oncoming: true, yaw: Math.PI })] })).concat(run(o, T0 + 30 * STEP, 2 * SECOND, () => ({ camera: [] })));
    assert.ok(pass.some(f => f.users.length && f.users[0].held > 0 && f.users[0].x < 2), 'drawn beside the own car'); assert.equal(pass[pass.length - 1].users.length, 0);
    const own = warm();
    run(own, T0, 2 * SECOND, i => ({ camera: [car(8, 30 - i * 0.6, 0)] }));
    assert.equal(run(own, T0 + 2 * SECOND * STEP, 2 * SECOND, () => ({ camera: [] })).some(f => f.users.some(u => u.x < 0.6 + 2.2 && u.x > -5)), false);
});

test('the camera\'s own word that a road user is predicted is read, and the details view names what is drawn from memory', async () => {
    // the invented drive's camera list, with its second road user marked as predicted by the camera itself
    const users = preview.cameraUsers(preview.QUIET), key = Object.keys(users).filter(k => /ObjectRecognition$/.test(k))[0];
    const marked = Object.assign({}, users);
    marked[key] = Object.assign({}, users[key], { objectRecognitionInfo: users[key].objectRecognitionInfo.map((r, i) => (i === 1 ? Object.assign({}, r, { statusMeasurement: 'ELEMENT_PREDICTED' }) : r)) });
    const drive = await preview.simulatedDrive(null, Object.assign({}, preview.SAMPLES, marked)), built = scene.build(drive.snapshot);
    assert.deepEqual(built.camera.map(u => u.predicted).slice(0, 3), [false, true, false]);
    // the same as a number, as the interface catalog has it (2: predicted)
    marked[key] = Object.assign({}, users[key], { objectRecognitionInfo: users[key].objectRecognitionInfo.map((r, i) => (i === 0 ? Object.assign({}, r, { statusMeasurement: 2 }) : Object.assign({}, r, { statusMeasurement: 1 }))) });
    const numbered = scene.build((await preview.simulatedDrive(null, Object.assign({}, preview.SAMPLES, marked))).snapshot);
    assert.deepEqual(numbered.camera.map(u => u.predicted).slice(0, 3), [true, false, false]);
    // the small print
    const rows = scene.navText({ kept: 'remembered: 2 (1 behind another, 1 out of view, 0 not seen) | found again: 3 of 4, camera view 31 deg each side' });
    assert.ok(rows.indexOf('remembered: 2 (1 behind another, 1 out of view, 0 not seen)') >= 0 && rows.indexOf('found again: 3 of 4, camera view 31 deg each side') >= 0, JSON.stringify(rows));
    const cv = stubCanvas(), memory = new Steady();
    view.draw(cv, { snapshot: drive.snapshot, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: [], details: true, steady: memory });
    assert.equal(cv.texts.some(t => /^remembered/.test(t.text)), false, 'nothing is said while nothing is remembered');
});
