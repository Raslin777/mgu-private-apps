'use strict';
// The memory between frames, the drive view it feeds, and the one question the app asks.
const test = require('node:test');
const assert = require('node:assert/strict');
const scene = require('../apps/road_sight/scene');
const view = require('../apps/road_sight/view');
const drive = require('../apps/road_sight/drive');
const { Steady, pathAt, measureLanes, TIME } = require('../apps/road_sight/steady');
const { MapAsk, ATTRIBUTE, ROAD, PER_ASK, summary, GAP_MS, REST_MS, RETRY_MS } = require('../apps/road_sight/mapask');
const { idOf, streetOf } = require('../apps/road_sight/ahead');
const { Collector } = require('../apps/road_sight/collector');
const services = require('../apps/road_sight/services');
const { simulatedDrive } = require('../tools/preview.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const texts = cv => cv.texts.map(t => t.text);

const STEP = 66;   // ms between frames
const car = (id, x, y, more) => Object.assign({ id: id, kind: 'car', x: x, y: y, dist: x, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, tube: '', state: 'moving',
    oncoming: false, crossing: false, speed: 12, brake: 0, flash: '', sure: null }, more);
const lanesAt = ys => ({ display: 'DISPLAY', egoY: 0, egoLane: 2, speed: 10, lanes: ys.map((y, i) => ({ id: i + 1, y: y, wide: 3.5 })), objects: [],
    left: 'VISIBLE', right: 'VISIBLE', leftLane: 2, rightLane: 2, change: '', searching: false, hands: '', acc: 'OFF', following: 'NOT_FOLLOWING', wanted: null, actual: null });
const sceneCar = (id, x, y, more) => Object.assign({ id: id, kind: 'CAR_WITHOUT_TRAILER', look: 'car', label: 'Car', lane: 2, x: x, y: y, len: 4.5, wid: 1.85, hgt: 1.5, speed: 12, mark: 'NONE' }, more);
// Runs frames: `make(i, time)` returns the picture of frame i, or null for "no new message" (the frame before, again).
function run(steady, from, frames, make) {
    const out = [];
    let last = steady._last || null, stamp = steady._stamp || 0;
    for (let i = 0; i < frames; i++) {
        const now = from + i * STEP, made = make(i, now);
        if (made) { stamp++; last = Object.assign({ lanes: [], camera: [], bmw: null, warned: [], lead: null, light: null, nav: null, beside: null, laneWidth: null },
            made, { stamps: { camera: stamp, scene: stamp, lanes: stamp } }); }
        out.push(steady.update(last, now));
    }
    steady._stamp = stamp; steady._last = last;
    return out;
}
// A memory that has been running on an empty road for a second, so that nothing is shown "at once" any more.
function warm() { const s = new Steady(); run(s, 1000, 16, () => ({})); return s; }
const T0 = 1000 + 16 * STEP;

test('a road user is shown after three sightings, fades in, and its noise is smoothed away', () => {
    const s = warm();
    const frames = run(s, T0, 40, i => ({ camera: [car(7, 30 + (i % 2 ? 0.6 : -0.6), 0.2 + (i % 2 ? -0.3 : 0.3))] }));
    assert.equal(frames[0].users.length, 0, 'one sighting is not enough');
    assert.equal(frames[1].users.length, 0);
    assert.equal(frames[2].users.length, 1, 'the third sighting shows it');
    assert.ok(frames[2].users[0].alpha > 0 && frames[2].users[0].alpha < 0.5, 'faintly at first');
    assert.equal(frames[8].users[0].alpha, 1);
    const late = frames.slice(20).map(f => f.users[0]);
    late.forEach(u => { assert.ok(Math.abs(u.x - 30) < 0.3, 'x ' + u.x); assert.ok(Math.abs(u.y - 0.2) < 0.15, 'y ' + u.y); });
    for (let i = 1; i < late.length; i++) assert.ok(Math.abs(late[i].x - late[i - 1].x) < 0.25, 'steps of 1.2 m in the data, a fraction of that in the picture');
    assert.equal(late[0].key, 'camera:7'); assert.equal(late[0].source, 'camera');
});

test('the first moment shows what is there at once; so does coming back after a pause', () => {
    const s = new Steady();
    const first = run(s, 500, 1, () => ({ camera: [car(1, 20, 0)], bmw: lanesAt([0]) }))[0];
    assert.equal(first.users.length, 1); assert.equal(first.users[0].alpha, 1); assert.equal(first.road.lanes[0].alpha, 1); assert.equal(first.cold, true);
    run(s, 566, 20, () => ({ camera: [car(1, 20, 0)] }));
    const back = run(s, 60000, 1, () => ({ camera: [car(2, 40, 0)] }))[0];   // the page was closed for a minute
    assert.deepEqual(back.users.map(u => u.key), ['camera:2']); assert.equal(back.users[0].alpha, 1);
});

test('between messages a road user moves on at the speed it has shown, and a lost one is carried on, then fades', () => {
    const s = warm();
    // it comes closer by 0.5 m a frame
    run(s, T0, 30, i => ({ camera: [car(3, 60 - i * 0.5, 0)] }));
    const at = T0 + 30 * STEP, before = s.tracks['camera:3'].x;
    const still = run(s, at, 3, () => null);   // three frames without a new message
    assert.ok(still[2].users[0].x < before - 1, 'it keeps coming: ' + before + ' -> ' + still[2].users[0].x);
    // then the camera drops it from its list
    const gone = run(s, at + 3 * STEP, 30, () => ({ camera: [] }));
    assert.equal(gone[3].users.length, 1, 'still there a quarter of a second later');
    assert.equal(gone[3].users[0].alpha, 1);
    assert.ok(gone[5].users[0].x < gone[0].users[0].x, 'and still moving');
    const fading = gone[9].users[0];
    assert.ok(fading && fading.alpha < 1 && fading.alpha > 0, 'fading once it has been lost for ' + TIME.coast + ' ms');
    assert.equal(gone[16].users.length, 0, 'gone');
    assert.equal(s.tracks['camera:3'], undefined);
});

test('a jump no speed explains is not followed at once', () => {
    const s = warm();
    run(s, T0, 20, () => ({ camera: [car(4, 30, 0)] }));
    const at = T0 + 20 * STEP;
    const blip = run(s, at, 4, i => ({ camera: [car(4, i === 0 ? 62 : 30, 0)] }));   // one wild message
    blip.forEach(f => assert.ok(Math.abs(f.users[0].x - 30) < 1, 'stays near 30: ' + f.users[0].x));
    // the same id far away, and it stays there: another road user. It is shown where it is, after it has been sighted afresh
    const moved = run(s, at + 4 * STEP, 12, () => ({ camera: [car(4, 62, 0)] }));
    assert.ok(Math.abs(moved[1].users[0].x - 30) < 2, 'not followed on the first messages');
    assert.ok(Math.abs(moved[11].users[0].x - 62) < 1, 'then taken as it is');
    assert.ok(!moved.some(f => f.users.some(u => u.x > 35 && u.x < 58)), 'it never slides through the road in between');
});

test('a class holds until a new one has held for a second, and the size settles', () => {
    const s = warm();
    run(s, T0, 20, () => ({ camera: [car(5, 30, 0)] }));
    let at = T0 + 20 * STEP;
    const flicker = run(s, at, 6, i => ({ camera: [car(5, 30, 0, { kind: i % 2 ? 'truck' : 'car', len: i % 2 ? 9 : 4.5 })] }));
    flicker.forEach(f => assert.equal(f.users[0].kind, 'car'));
    assert.ok(Math.abs(flicker[5].users[0].len - 4.5) < 0.6, 'a car stays car-sized: ' + flicker[5].users[0].len);
    at += 6 * STEP;
    const held = run(s, at, 20, () => ({ camera: [car(5, 30, 0, { kind: 'truck', len: 9, wid: 2.5, hgt: 3.4 })] }));
    assert.equal(held[8].users[0].kind, 'car', 'half a second is not enough');
    assert.equal(held[19].users[0].kind, 'truck', 'more than a second is');
    // sizes no vehicle of the class has are held to what the class allows
    const s2 = warm();
    const wide = run(s2, T0, 6, () => ({ camera: [car(6, 30, 0, { len: 14, wid: 3.4, hgt: 0.2 })] }))[5].users[0];
    assert.ok(wide.len <= 6 && wide.wid <= 2.2 && wide.hgt >= 1.1, JSON.stringify([wide.len, wide.wid, wide.hgt]));
});

test('the camera\'s road user and BMW\'s are paired once, and the pair is kept', () => {
    const s = warm();
    const frames = run(s, T0, 20, () => ({ camera: [car(70, 27.5, 0.1, { brake: 1 })], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 29.7, 0.12, { mark: 'FOLLOWING' })] }) }));
    assert.deepEqual(frames[19].users.map(u => u.key), ['camera:70'], 'one road user, the camera\'s');
    assert.equal(frames[19].users[0].mark, 'FOLLOWING', 'with BMW\'s highlight'); assert.equal(frames[19].users[0].brake, 1);
    assert.equal(s.tracks['scene:9'].pair, 'camera:70');
    // BMW's distance is squeezed for a moment (beyond what would make a pair, within what keeps one): no second car appears
    let at = T0 + 20 * STEP;
    const squeezed = run(s, at, 6, () => ({ camera: [car(70, 27.5, 0.1)], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 20.5, 0.3)] }) }));
    squeezed.forEach(f => assert.equal(f.users.length, 1));
    // BMW has one the camera does not: it is drawn as its own, from BMW's data
    at += 6 * STEP;
    const beside = run(s, at, 8, () => ({ camera: [car(70, 27.5, 0.1)], bmw: Object.assign(lanesAt([0, 3.5]), { objects: [sceneCar(9, 29.7, 0.12), sceneCar(11, -3.5, 3.5, { look: 'van', label: 'Van', len: 5.4 })] }) }));
    assert.deepEqual(beside[7].users.map(u => u.key).sort(), ['camera:70', 'scene:11']);
    assert.equal(beside[7].users.filter(u => u.key === 'scene:11')[0].kind, 'van');
    // the camera loses its car: BMW's own takes its place, but only once the camera has had nothing in the own lane for a while
    // (a car the camera drops for a moment must not come back as a second one at BMW's distance)
    at += 8 * STEP;
    const alone = run(s, at, 60, () => ({ camera: [], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 29.7, 0.12)] }) }));
    assert.deepEqual(alone[24].users.map(u => u.key), [], 'not yet after a second and a half');
    assert.deepEqual(alone[59].users.map(u => u.key), ['scene:9']);
});

test('BMW\'s list is not a second set of cars: ahead of the car only the camera\'s list is drawn; what only BMW can see, beside the car, is drawn from BMW\'s', () => {
    // the car ahead pulls away: the camera has it at its true distance, BMW's scene ever nearer (squeezed for its own view)
    const s = warm();
    const frames = run(s, T0, 60, i => ({ camera: [car(70, 20 + i, 0)], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 20 + i * 0.45, 0.1, { mark: 'FOLLOWING' })] }) }));
    frames.slice(4).forEach((f, i) => assert.deepEqual(f.users.map(u => u.key), ['camera:70'], 'one car all the way, frame ' + (i + 4)));
    assert.equal(frames[59].users[0].mark, 'FOLLOWING', 'which keeps BMW\'s highlight');
    assert.ok(s.tracks['camera:70'].x > 70 && s.tracks['scene:9'].x < 48, 'although BMW has it ' + Math.round(s.tracks['camera:70'].x - s.tracks['scene:9'].x) + ' m nearer');
    assert.equal(frames[59].twins, '1 the camera has too, 0 drawn from BMW alone, 0 ahead not drawn');
    // the camera loses the car for good: after a while BMW's own is drawn, where BMW has it
    const lone = run(s, T0 + 60 * STEP, 60, () => ({ camera: [], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 46.55, 0.1)] }) })).pop().users;
    assert.deepEqual(lone.map(u => u.key), ['scene:9']); assert.ok(Math.abs(lone[0].x - 46.55) < 0.5, 'at ' + lone[0].x);
    // BMW carries on a car it has lost, between the car and the one the camera sees: the camera would have seen it, so it is not drawn
    const ghost = run(warm(), T0, 20, () => ({ camera: [car(70, 60, 0)], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 58, 0.1), sceneCar(12, 25, -0.2)] }) })).pop();
    assert.deepEqual(ghost.users.map(u => u.key), ['camera:70']); assert.equal(ghost.twins, '1 the camera has too, 0 drawn from BMW alone, 1 ahead not drawn');
    // As reported from the car on 2026-12-01: a second car right in front of the own car, coming out of it and moving more slowly than
    // the real one. That is BMW's picture of the car ahead, at a distance that fits the camera's by no rule (here a third of it, and
    // nearer than 10 m, where 0.8.0 still drew BMW's). Whatever BMW's distance, it is one car: the camera's.
    const near = run(warm(), T0, 60, i => ({ camera: [car(70, 18 + i * 0.5, 0)], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 6 + i * 0.16, 0.1)] }) }));
    near.forEach((f, i) => assert.deepEqual(f.users.map(u => u.key).filter(k => k !== 'camera:70'), [], 'no second car, frame ' + i));
    assert.deepEqual(near[59].users.map(u => u.key), ['camera:70']);
    // ... and the same beside the own lane: a car ahead in the next lane that BMW has at half the camera's distance
    const split = run(warm(), T0, 40, i => ({ camera: [car(70, 60, 0), car(71, 40 + i * 0.3, 3.5)], bmw: Object.assign(lanesAt([3.5, 0]), { objects: [sceneCar(9, 58, 0.1), sceneCar(14, 20 + i * 0.15, 3.5, { lane: 1 })] }) })).pop();
    assert.deepEqual(split.users.map(u => u.key).sort(), ['camera:70', 'camera:71']);
    // on a bend the same holds: sideways is measured from the road's line, on which BMW's distance puts its car at another place
    const bent = [0, 1].map(slot => ({ slot: slot, y0: slot ? -1.75 : 1.75, a: 0, c: 0.002, k1: 0, end: 80, type: 'DASHED', colour: 'WHITE' }));
    const curve = run(warm(), T0, 30, () => ({ lanes: bent, camera: [car(70, 70, 0.002 * 70 * 70 / 2)], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 40, 0)] }) })).pop();
    assert.deepEqual(curve.users.map(u => u.key), ['camera:70'], '4.9 m to the left at 70 m and 1.6 m at 40 m are the same lane');
    // what only BMW can see is drawn from its list: a van beside the car. A car ahead that only BMW has is not, in whatever lane
    const more = run(warm(), T0, 20, () => ({ camera: [car(70, 60, 0)], bmw: Object.assign(lanesAt([3.5, 0]), { objects: [sceneCar(9, 58, 0.1), sceneCar(11, 4, 3.5, { lane: 1, look: 'van' }), sceneCar(13, 45, 3.6, { lane: 1 })] }) })).pop();
    assert.deepEqual(more.users.map(u => u.key).sort(), ['camera:70', 'scene:11']);
    assert.equal(more.twins, '1 the camera has too, 1 drawn from BMW alone, 1 ahead not drawn');
    // one behind the car in its own lane is drawn too: the camera looks ahead
    const behind = run(warm(), T0, 20, () => ({ camera: [car(70, 60, 0)], bmw: Object.assign(lanesAt([0]), { objects: [sceneCar(9, 58, 0.1), sceneCar(15, -7.5, 0)] }) })).pop();
    assert.deepEqual(behind.users.map(u => u.key).sort(), ['camera:70', 'scene:15']);
    // while the camera's list is silent altogether (its service gone), BMW's list is all there is, and is drawn
    const silent = new Steady();
    run(silent, 1000, 16, () => ({}));
    const only = run(silent, T0, 20, () => ({ bmw: Object.assign(lanesAt([3.5, 0]), { objects: [sceneCar(9, 58, 0.1), sceneCar(13, 45, 3.6, { lane: 1 })] }) })).pop();
    assert.deepEqual(only.users.map(u => u.key).sort(), ['scene:13', 'scene:9']);
    assert.equal(more.users.filter(u => u.key === 'scene:11')[0].tube, 'OBJECT_IN_ANOTHER_LANE', 'BMW\'s word on its lane goes with it');
    // a road user the car itself places in the next lane is not drawn into the own lane, however near the line it drives
    const edge = run(warm(), T0, 20, () => ({ lanes: [0, 1].map(slot => ({ slot: slot, y0: slot ? -1.75 : 1.75, a: 0, c: 0, k1: 0, end: 60, type: 'DASHED', colour: 'WHITE' })),
        camera: [car(1, 30, 1.9, { tube: 'OBJECT_IN_NEXT_LANE_LEFT' }), car(2, 50, -1.9)] })).pop();
    assert.ok(Math.abs(edge.users.filter(u => u.key === 'camera:1')[0].y - 1.9) < 0.05, 'left where the camera has it');
    assert.ok(Math.abs(edge.users.filter(u => u.key === 'camera:2')[0].y) < 1, 'without the car\'s word, one that near the lane is kept inside it');
});

test('what cannot be is left out: two in one place, and one inside the own car', () => {
    const s = warm();
    const frames = run(s, T0, 12, i => ({ camera: [car(1, 30, 0)].concat(i >= 3 ? [car(2, 30.8, 0.3)] : []).concat([car(3, -2, 0.2)]) }));
    assert.deepEqual(frames[11].users.map(u => u.key), ['camera:1'], 'the older one stays; the one in the own car is never drawn');
    // once they are apart again, the second is shown after a moment, not at once
    const apart = run(s, T0 + 12 * STEP, 12, () => ({ camera: [car(1, 30, 0), car(2, 30.8, 3.6)] }));
    assert.equal(apart[1].users.length, 1); assert.equal(apart[11].users.length, 2);
});

test('lanes are matched by where they are, smoothed, and come and go slowly', () => {
    const s = warm();
    const frames = run(s, T0, 30, i => ({ bmw: lanesAt([0 + (i % 2 ? 0.25 : -0.25), 3.5 + (i % 2 ? -0.25 : 0.25)]) }));
    assert.equal(frames[0].road.lanes.length, 2); assert.ok(frames[0].road.lanes[0].alpha < 0.5, 'a new lane fades in');
    const late = frames.slice(15);
    late.forEach(f => { assert.equal(f.road.lanes.length, 2); assert.ok(Math.abs(f.road.lanes[1].y) < 0.1, 'own lane steady: ' + f.road.lanes[1].y); });
    assert.equal(late[0].road.lanes[1].own, true); assert.equal(late[0].road.lanes[0].own, false);
    // the edges: three lines for two lanes, the outer ones solid, the one between them dashed
    assert.deepEqual(late[0].road.edges.map(e => e.type), ['SOLID', 'DASHED', 'SOLID']);
    assert.ok(Math.abs(late[0].road.edges[1].y - 1.75) < 0.15);
    // a lane change: BMW renumbers its lanes and every centre moves over; the picture slides, nothing jumps or blinks
    let at = T0 + 30 * STEP;
    const sliding = run(s, at, 24, i => { const off = Math.min(3.5, i * 0.25); return { bmw: lanesAt([0 + off, 3.5 + off, -3.5 + off].filter(y => Math.abs(y) < 6)) }; });
    for (let i = 1; i < sliding.length; i++) {
        const a = sliding[i - 1].road.lanes.filter(l => l.alpha > 0.5).map(l => l.y), b = sliding[i].road.lanes.filter(l => l.alpha > 0.5).map(l => l.y);
        b.forEach(y => assert.ok(a.some(o => Math.abs(o - y) < 0.4) || a.length < b.length, 'frame ' + i + ': a lane moved ' + y));
    }
    // a lane BMW stops listing stays for a moment, then fades
    at += 24 * STEP;
    const fewer = run(s, at, 20, () => ({ bmw: lanesAt([0]) }));
    assert.ok(fewer[4].road.lanes.length >= 2, 'still there after a quarter of a second');
    assert.equal(fewer[19].road.lanes.length, 1, 'gone after a second');
});

test('what cannot be a lane is not one', () => {
    const lanes = measureLanes({ bmw: { lanes: [{ y: 0, wide: 3.5 }, { y: 0.8, wide: 3.4 }, { y: 3.5, wide: 1.9 }, { y: -3.5, wide: 6.5 }, { y: -3.6, wide: 3.3 }] } }, 3.5);
    assert.deepEqual(lanes.map(l => l.y), [0, -3.6], 'one lying on another, one too narrow and one too wide are left out');
    // without BMW's scene the lanes come from the camera's lines; one line alone still gives the own lane, as wide as it was
    const one = measureLanes({ lanes: [{ slot: 0, y0: 1.8 }], laneWidth: null }, 3.4);
    assert.deepEqual(one.map(l => [Math.round(l.y * 100) / 100, l.wide]), [[0.1, 3.4]]);
    const both = measureLanes({ lanes: [{ slot: 0, y0: 1.7 }, { slot: 1, y0: -1.9 }, { slot: 2, y0: 5.3 }], laneWidth: 3.6,
        beside: { left: { exists: true, kind: 'oncoming' }, right: { exists: false, kind: '' } } }, 3.5);
    assert.deepEqual(both.map(l => l.kind), ['same', 'oncoming']);
});

test('a line takes its look from the camera after a few frames, and BMW\'s warning turns the right one red', () => {
    const s = warm();
    const line = (slot, y, type, colour, more) => Object.assign({ slot: slot, y0: y, type: type, colour: colour, state: '', a: 0, c: 0, k1: 0, end: 60 }, more);
    const frames = run(s, T0, 12, i => ({ bmw: lanesAt([0, 3.5]), lanes: i < 4 ? [] : [line(0, 1.7, 'SOLID', 'WHITE'), line(2, 5.3, 'DOUBLE_LINE_UNCROSSABLE', 'YELLOW')] }));
    assert.equal(frames[3].road.edges[1].type, 'DASHED', 'the usual look while the camera says nothing');
    assert.equal(frames[6].road.edges[1].type, 'DASHED', 'two frames of "solid" do not change it');
    assert.equal(frames[11].road.edges[1].type, 'SOLID', 'five do');
    assert.deepEqual([frames[11].road.edges[0].type, frames[11].road.edges[0].colour], ['DOUBLE_LINE_UNCROSSABLE', 'YELLOW']);
    const warned = run(s, T0 + 12 * STEP, 2, () => ({ bmw: lanesAt([0, 3.5]), lanes: [line(0, 1.7, 'SOLID', 'WHITE')], warned: [{ side: 'left', kind: 'departure', lane: 2, own: true, slot: 0, edge: null }] }))[1];
    assert.deepEqual(warned.road.edges.map(e => e.state), ['', 'departure', '']);
    const far = run(s, T0 + 14 * STEP, 2, () => ({ bmw: lanesAt([0, 3.5]), warned: [{ side: 'left', kind: 'change', lane: 1, own: false, slot: null, edge: 5.25 }] }))[1];
    assert.deepEqual(far.road.edges.map(e => e.state), ['change', '', ''], 'a warning for another lane goes to that lane\'s edge');
});

test('the road bends as the camera\'s lines do, smoothly, and straightens when they are gone', () => {
    const s = warm();
    const line = (slot, y, a, c) => ({ slot: slot, y0: y, type: 'DASHED', colour: 'WHITE', state: '', a: a, c: c, k1: 0, end: 60 });
    const frames = run(s, T0, 30, i => ({ bmw: lanesAt([0]), lanes: [line(0, 1.75, 0.01, i % 2 ? 0.0012 : 0.0008), line(1, -1.75, 0.01, i % 2 ? 0.0012 : 0.0008)] }));
    const last = frames[29].road;
    assert.ok(Math.abs(last.c - 0.001) < 0.0001, 'the two values are averaged: ' + last.c);
    assert.ok(Math.abs(pathAt(last, 40) - (0.01 * 40 + 0.001 * 800)) < 0.12);
    assert.ok(Math.abs(pathAt(last, 100) - (pathAt(last, 60) + 40 * (0.01 + last.c * 60))) < 0.01, 'beyond the lines the road goes on straight');
    const without = run(s, T0 + 30 * STEP, 90, () => ({ bmw: lanesAt([0]) }));
    assert.ok(Math.abs(without[10].road.c - last.c) < 0.0002, 'held for a moment');
    assert.ok(Math.abs(without[89].road.c) < 0.0003, 'then eased out: ' + without[89].road.c);
});

test('a vehicle in a lane stays inside it and points along it, unless it is moving across', () => {
    const s = warm();
    const frames = run(s, T0, 20, i => ({ bmw: lanesAt([0, 3.5]), camera: [car(1, 30, 1.45, { yaw: i % 2 ? 0.06 : -0.05 }), car(2, 20, 2.0, { flash: 'right', yaw: -0.2 })] }));
    const kept = frames[19].users.filter(u => u.key === 'camera:1')[0], crossing = frames[19].users.filter(u => u.key === 'camera:2')[0];
    assert.ok(kept.y + kept.wid / 2 <= 1.75 + 0.01, 'its side stays off the line: ' + kept.y);
    assert.equal(kept.yaw, 0, 'small turns of the heading are not shown');
    assert.ok(Math.abs(crossing.y - 2.0) < 0.1, 'the one that is indicating is drawn where it is, on the line');
    assert.ok(crossing.yaw < -0.05, 'and turned');
    assert.equal(kept.lane, 1); assert.equal(frames[19].road.lanes[kept.lane].own, true);
});

test('traffic outside the known lanes gets road under it: a guess, without lines', () => {
    const s = warm();
    const frames = run(s, T0, 20, () => ({ bmw: lanesAt([0]), camera: [car(1, 40, 8.6, { oncoming: true, yaw: 3.14 }), car(2, 30, 30, { oncoming: true })] }));
    const lanes = frames[19].road.lanes;
    assert.equal(lanes.length, 2, 'one more lane for the nearer car; none for the one 30 m to the side');
    const guess = lanes.filter(l => l.guess)[0];
    assert.ok(guess && guess.kind === 'oncoming' && Math.abs(guess.y - 8.6) < 0.2 && guess.own === false);
    assert.equal(frames[19].road.edges.length, 2, 'no line is invented for it');
    assert.ok(Math.abs(frames[19].users.filter(u => u.key === 'camera:1')[0].y - 8.6) < 0.1, 'and nothing is pulled into it');
});

test('the road type from the navigation sets how much it takes to believe the unlikely', () => {
    const light = { present: true, colour: 0, id: 3 };
    const plain = warm(), fast = warm(), divided = warm();
    const person = () => car(1, 25, -5, { kind: 'pedestrian', len: 0.6, wid: 0.6, hgt: 1.75, state: 'parked' });
    const a = run(plain, T0, 20, i => ({ camera: [person(), car(2, 40, 0, { oncoming: i >= 6 })], light: light }));
    const b = run(fast, T0, 20, i => ({ camera: [person(), car(2, 40, 0, { oncoming: i >= 6 })], light: light, nav: { fast: true, noOncoming: true } }));
    assert.equal(a[4].users.length, 2); assert.equal(b[4].users.filter(u => u.kind === 'pedestrian').length, 0, 'a pedestrian on a motorway needs a second');
    assert.equal(b[19].users.filter(u => u.kind === 'pedestrian').length, 1);
    assert.ok(a[6].light && !b[6].light, 'so does a traffic light'); assert.ok(b[19].light);
    assert.equal(a[16].users.filter(u => u.key === 'camera:2')[0].oncoming, true, 'half a second turns a car round on an ordinary road');
    assert.equal(b[16].users.filter(u => u.key === 'camera:2')[0].oncoming, false, 'not on a carriageway without oncoming traffic');
    const c = run(divided, T0, 36, i => ({ camera: [car(2, 40, 0, { oncoming: i >= 6 })], nav: { noOncoming: true } }));
    assert.equal(c[35].users[0].oncoming, true, 'a second and a half does');
    // the light stays for a moment after its last message, then goes
    const off = run(plain, T0 + 20 * STEP, 12, () => ({ camera: [] }));
    assert.ok(off[3].light); assert.equal(off[11].light, null);
});

test('the road user ahead changes only after the new one has held, and its distance does not flicker', () => {
    const s = warm();
    const two = lead => ({ camera: [car(1, 30, 0), car(2, 18, 0.4)], lead: { id: lead, scene: false } });
    const frames = run(s, T0, 12, () => two(1));
    assert.equal(frames[11].lead.key, 'camera:1'); assert.equal(frames[11].users.filter(u => u.lead).length, 1);
    const cut = run(s, T0 + 12 * STEP, 8, i => two(i === 1 ? 2 : 1));   // one frame names the other car
    cut.forEach(f => assert.equal(f.lead.key, 'camera:1'));
    const taken = run(s, T0 + 20 * STEP, 8, () => two(2));
    assert.equal(taken[2].lead.key, 'camera:1'); assert.equal(taken[7].lead.key, 'camera:2', 'after a third of a second');
    assert.equal(s.whole('d', 27.4), 27); assert.equal(s.whole('d', 27.6), 27, 'not back and forth between 27 and 28');
    assert.equal(s.whole('d', 27.9), 28); assert.equal(s.whole('d', null), null);
});

test('the drive view: a calm road, vehicles as shapes, and only what matters on top', async () => {
    const data = await simulatedDrive(), steady = new Steady(), cv = stubCanvas();
    [4868, 4934].forEach(at => steady.update(scene.build(data.snapshot), at));
    const at = view.draw(cv, { snapshot: data.snapshot, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: data.trail, steady: steady, details: false });
    assert.equal(at.kind, 'scene');
    const shown = texts(cv);
    ['70 ft  braking', 'Harbour Road', 'Mill Lane, 300 ft', '45', 'PARKING SENSORS'].forEach(t => assert.ok(shown.indexOf(t) >= 0, t + ' in ' + JSON.stringify(shown)));
    ['SCENE', 'AHEAD IN YOUR LANE', 'TRAFFIC LIGHT'].forEach(t => assert.ok(shown.indexOf(t) < 0, 'the panel and the small print are on the details view: ' + t));
    assert.ok(!shown.some(t => /lines as sent|BMW scene/.test(t)));
    assert.ok(cv.calls.filter(c => c[0] === 'quad').length > 200, 'road, lines and shaped vehicles');
    for (const t of cv.texts) assert.ok(t.y - t.size * 0.8 >= 30, '"' + t.text + '" would be cut off at the top');
    // the same moment in the details view: every number, drawn as the car sent it
    const details = stubCanvas();
    view.draw(details, { snapshot: data.snapshot, liveOnly: false, page: 0, scroll: 0, now: 5066, trail: data.trail, steady: steady, details: true, frame: '9 ms to make, 15 a second',
        asked: { asked: 2, answered: 1, failed: 1, state: 'answered', note: '1 link, numbers 17 22, 14 shape points' } });
    const all = texts(details);
    ['SCENE', 'AHEAD IN YOUR LANE', 'Car, braking'].forEach(t => assert.ok(all.indexOf(t) >= 0, t));
    assert.ok(all.some(t => /^navigation: urban both directions \| Harbour Road \| next Mill Lane, 300 ft$/.test(t)), JSON.stringify(all.filter(t => /navigation/.test(t))));
    assert.ok(all.some(t => /^map: 3 links ahead, 310800 long, 1 beside \| asked 2,.*14 shape points\)$/.test(t)), JSON.stringify(all.filter(t => /^map/.test(t))));
    assert.deepEqual(scene.navText({ nav: null, map: null, asked: { asked: 2, answered: 1, note: '1 link, numbers 17 22' }, camera: [{ sureSent: 87 }], frame: '' }),
        ['map: no path sent | asked 2, answered 1 (1 link, numbers 17 22)', 'camera certainty of the first road user, as sent: 87']);
    assert.ok(all.some(t => t === 'picture: 9 ms to make, 15 a second'));
    // the own car is whole in the picture, and the road reaches the top of it
    const rear = drive.project(0.6 - 5.26, 0, 0), far = drive.project(100, 0, 0);
    assert.ok(rear[1] > 440 && rear[1] < 512, 'rear of the own car at y ' + rear[1]); assert.ok(far[1] > 60 && far[1] < 140);
    // without data it says so
    const empty = stubCanvas();
    view.draw(empty, { snapshot: [], liveOnly: false, page: 0, scroll: 0, now: 9000, steady: new Steady(), details: false });
    assert.ok(texts(empty).indexOf('Waiting for data from the car') >= 0);
});

test('the navigation\'s road type, road name and next junction are read; a motorway is known as one', async () => {
    const data = await simulatedDrive(), m = scene.build(data.snapshot);
    assert.deepEqual([m.nav.street, m.nav.road, m.nav.next, m.nav.noOncoming, m.nav.fast, m.nav.onRoad, m.nav.guiding], ['URBAN_BOTH_DIRECTIONS', 'Harbour Road', 'Mill Lane, 300 ft', false, false, true, true]);
    assert.deepEqual(m.map, { links: 3, side: 1, length: 310800 });
    assert.equal(m.pieces, null);
    assert.equal(typeof m.stamps.camera, 'number'); assert.equal(m.camera.length, 7, 'the camera\'s own list, without BMW\'s');
    const one = (service, member, value) => [{ name: service, members: [{ name: member, count: 1, age: 10, value: value }] }];
    const street = v => scene.navigation(one('CurrentLinkInfo', 'currentLinkInfo', v));
    assert.deepEqual([street({ value: { valid: true, adasStreetType: 18 } }).fast, street({ valid: true, adasStreetType: 18 }).noOncoming], [true, true], 'a number, wrapped or bare');
    assert.deepEqual([street({ adasStreetType: 'URBAN_BOTH_DIRECTIONS' }).noOncoming, street({ adasStreetType: 'FEDERAL_HIGHWAY_EXIT' }).noOncoming, street({ adasStreetType: 'CITY_MOTORWAY' }).fast], [false, true, true]);
    assert.equal(street({ valid: false, adasStreetType: 'MOTORWAY' }), null, 'a link marked not valid says nothing');
    assert.equal(scene.navigation([]), null);
    // the road pieces of newer cars: counted and shown as sent
    const pieces = scene.build(one('RoadOutputAssistedDrivingView', 'roadSegmentUpdate', { data: { egoVehicleLaneSegmentIndex: 4,
        laneSegments: [{ centerline: [{ x: 1.5, y: 0.25 }, { x: 40, y: 1 }] }, {}], laneBoundaries: [{}, {}, {}] } })).pieces;
    assert.deepEqual(pieces, { pieces: 2, lines: 3, own: 4, points: 2, first: '1.5 / 0.25', last: '40 / 1' });
});

test('the map question: the nine things an app can ask for, each link asked about once, never twice at once, given up when unanswered, and never written to the log', async () => {
    let now = 100000;
    const calls = [], logged = [], answers = [];
    const signals = { async proxy(iface) { return { iface: iface, shutdown() {} }; }, async onAvailable(p, fn) { fn(true); }, async on() {},
        call(p, method, params, ms) { calls.push({ iface: p.iface, method: method, params: params, ms: ms }); return new Promise((ok, fail) => answers.push({ ok: ok, fail: fail })); } };
    const collector = new Collector(signals, services, { info(t) { logged.push(t); }, warn(t) { logged.push(t); } }, { now: () => now });
    const settings = { on: true };
    const ask = new MapAsk(signals, collector, { info() {}, warn() {} }, { now: () => now, enabled: () => settings.on });
    const settle = async () => { await Promise.resolve(); await Promise.resolve(); };
    assert.equal(ask.tick(), false); assert.equal(ask.status().state, 'map service not there');
    await collector.start();
    assert.equal(ask.tick(), false); assert.equal(ask.status().state, 'waiting for the path');
    const link = id => ({ linkDescriptor: { tileDescriptor: { productId: 1, tileId: 99, updateRegionId: 2 }, linkId: id }, nextLinks: [], isPositiveDirection: id % 2 === 1, length: 5000 });
    const path = ids => collector.note('MapData', 'mpp', { mainPathLinks: ids.map(link), sidePathLinks: [] });
    const street = name => [{ direction: 'DIRECTION_BOTH', scope: 'LINK_SCOPE', value: { adasStreetTypeValue: name } }];
    const part = (id, map) => ({ linkDescriptor: link(id).linkDescriptor, range: { start: 0, end: 5000 }, attributeMap: map });
    const about = call => call.params.linkFilter.map(f => f.linkDescriptor.linkId), ways = call => call.params.linkFilter.map(f => f.isPositiveDirection);
    path([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    now += GAP_MS;
    assert.equal(ask.tick(), true);
    // the first four links of the path, each in the direction the car drives it, and all nine numbers
    assert.equal(calls.length, 1); assert.equal(calls[0].method, 'getDataAttributesForLinks'); assert.match(calls[0].iface, /mapdata\.MapData$/);
    assert.deepEqual(about(calls[0]), [1, 2, 3, 4]); assert.deepEqual(ways(calls[0]), [true, false, true, false]); assert.equal(PER_ASK, 4);
    assert.deepEqual(calls[0].params.linkFilter[0], { linkDescriptor: link(1).linkDescriptor, hasRange: false, range: { start: 0, end: 0 }, isPositiveDirection: true });
    assert.deepEqual(calls[0].params.attributeFilter.map(a => a.attributeId), [1, 2, 3, 4, 5, 6, 7, 8, 9]); assert.deepEqual(ROAD, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual([ATTRIBUTE[1], ATTRIBUTE[3], ATTRIBUTE[7]], ['StreetType', 'TravelDirection', 'ShapePoints']);
    assert.ok(!Object.keys(ATTRIBUTE).some(n => /Lane/.test(ATTRIBUTE[n])), 'there is no lane count to ask for');
    now += GAP_MS; assert.equal(ask.tick(), false, 'never a second question while one is open');
    const answer = { linksAttributes: [1, 2, 3, 4].map(id => part(id, { 1: street('URBAN_ONEWAY'), 7: [{ value: { coordinateListValue: [{}, {}, {}] } }] })) };
    answers[0].ok(answer); await settle();
    assert.deepEqual([ask.status().asked, ask.status().answered, ask.status().note, ask.status().links], [1, 1, '4 links, numbers 1 7, 3 shape points', 4]);
    assert.deepEqual(collector.valueOf('MapData', 'getDataAttributesForLinks'), answer, 'the answer is kept and listed like any other value');
    assert.deepEqual(ask.book.numbers, [1, 7], 'the numbers the map has sent are remembered for the Map page');
    // then the next four: eight links of the path at most
    assert.equal(ask.tick(), true);
    assert.deepEqual(about(calls[1]), [5, 6, 7, 8]);
    // an answer whose links are named in a way that fits none of the links asked about is taken in the order asked; so is one that names none
    answers[1].ok({ linksAttributes: [5, 6, 7, 8].map(id => part(id + 100, { 1: street(id === 5 ? 'MOTORWAY' : 'URBAN_ONEWAY') })) }); await settle();
    now += 1000; assert.equal(ask.tick(), false, 'not more often than every few seconds');
    now += GAP_MS; assert.equal(ask.tick(), false, 'everything wanted about this path is known: nothing is asked');
    assert.equal(ask.status().state, 'answered'); assert.equal(ask.status().links, 8);
    const book = ask.book, of = id => book.get(idOf(link(id).linkDescriptor));
    assert.equal(streetOf(of(5).pos.attrs[1][0].value), 'MOTORWAY'); assert.equal(streetOf(of(6).neg.attrs[1][0].value), 'URBAN_ONEWAY');
    assert.equal(of(1).neg, null, 'a link is asked about in the direction it is driven, not the other way'); assert.equal(of(2).pos, null);
    // the car has driven on: only the link that has newly come into the path is asked about
    path([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    now += GAP_MS; assert.equal(ask.tick(), true);
    assert.deepEqual(about(calls[2]), [9]); assert.deepEqual(ways(calls[2]), [true]);
    answers[2].ok({ linksAttributes: [] }); await settle();
    assert.equal(ask.status().note, 'empty');
    now += GAP_MS; assert.equal(ask.tick(), false, 'a link that brought nothing is left alone for a while');
    now += RETRY_MS; assert.equal(ask.tick(), true);
    assert.deepEqual(about(calls[3]), [9]);
    answers[3].ok({ LinkRequestError: 'LINK_ID_INVALID', linksAttributes: [] }); await settle();
    assert.equal(ask.status().note, 'refused: LINK_ID_INVALID');
    now += RETRY_MS; assert.equal(ask.tick(), true);
    // three unanswered questions: a rest; three rests: given up
    for (let round = 0; round < 3; round++) {
        for (let i = 0; i < 3; i++) {
            answers[answers.length - 1].fail(new Error('timeout')); await settle();
            now += GAP_MS;
            if (i < 2) assert.equal(ask.tick(), true, 'round ' + round + ' question ' + i);
        }
        assert.equal(ask.tick(), false, 'resting');
        now += REST_MS;
        if (round < 2) assert.equal(ask.tick(), true);
    }
    assert.equal(ask.tick(), false); assert.equal(ask.status().state, 'given up: no answers');
    assert.ok(calls.every(c => c.method === 'getDataAttributesForLinks'), 'no other method is ever called');
    assert.ok(calls.every(c => c.params.linkFilter.length <= PER_ASK && c.params.attributeFilter.every(a => a.attributeId >= 1 && a.attributeId <= 9)), 'and no number the map service does not know');
    // answers that hold nothing, as on the test car with 0.7.0, are named as that
    const hollow = new MapAsk(signals, collector, { info() {}, warn() {} }, { now: () => now });
    now += GAP_MS; assert.equal(hollow.tick(), true);
    answers[answers.length - 1].ok({ linksAttributes: [2, 3, 4, 5].map(id => part(id, {})) }); await settle();
    assert.deepEqual([hollow.status().answered, hollow.status().links, hollow.status().state], [1, 0, 'answered, with nothing in it']);
    // switched off in the settings: nothing is asked
    const quiet = new MapAsk(signals, collector, { info() {}, warn() {} }, { now: () => now, enabled: () => false });
    assert.equal(quiet.tick(), false); assert.equal(quiet.status().state, 'switched off');
    // where the car is never goes to the log: not as a first value, not by "Log all"
    collector.logAll();
    const text = logged.join('\n');
    assert.match(text, /first MapData\.mpp: \(location data, not logged\)/); assert.match(text, /MapData\.getDataAttributesForLinks x5: \(location data, not logged\)/);
    assert.ok(!/linkId|tileId|coordinateListValue/.test(text), 'no map link or coordinate in the log');
    assert.equal(summary({ LinkRequestError: 'LINK_ID_INVALID', linksAttributes: [] }), 'refused: LINK_ID_INVALID'); assert.equal(summary({}), 'empty');
    collector.stop();
});
