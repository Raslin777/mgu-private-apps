'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Engine, RULES, ruleStatus, STATE_NAME } = require('../apps/adaptive_check/adaptive');
const { interp, table, accelLimit } = require('../apps/adaptive_check/tables');

// runs the engine for some seconds with inputs that may change with time (t in seconds)
function run(engine, seconds, inputs) {
    const n = Math.round(seconds / 0.02);
    for (let k = 0; k < n; k++) engine.step(typeof inputs === 'function' ? inputs(k * 0.02) : inputs);
    return engine;
}
const cruise = { speed: 25, accelLong: 0, accelLat: 0, yaw: 0, steer: 0, pedal: 0.15, engine: 180, brake: false, forward: true };
const having = (base, more) => Object.assign({}, base, more);

test('tables interpolate between their points and hold their ends', () => {
    assert.equal(interp([0, 10], [0, 100], 5), 50);
    assert.equal(interp([0, 10], [0, 100], -3), 0);
    assert.equal(interp([0, 10], [0, 100], 30), 100);
    assert.equal(table('follow', 16.667), 30);
    assert.ok(Math.abs(table('lateralSport', 50) - (5.479 + (2.35 - 5.479) * 0.5)) < 1e-9);
    // speeding up in a straight line at low speed: 3.0 m/s2 x 1.05
    assert.ok(Math.abs(accelLimit(5, 0) - 3.15) < 1e-9);
});

test('twenty rules are switched on and five are off', () => {
    assert.equal(RULES.length, 25);
    assert.deepEqual(RULES.filter(r => r.off).map(r => r.id), ['c02', 'c10', 'c11', 'c17', 'c24']);
    assert.equal(STATE_NAME[1], 'Sport'); assert.equal(STATE_NAME[2], 'Comfort'); assert.equal(STATE_NAME[3], 'Comfort Plus');
});

test('it starts in Comfort and ordinary cruising changes nothing', () => {
    const e = run(new Engine(), 20, cruise);
    assert.equal(e.state, 2);
    assert.deepEqual(e.level, [0, 0, 0]);
    assert.equal(e.recent.length, 0);
});

test('kick-down for a quarter of a second switches to Sport; ten calm seconds switch back', () => {
    const e = run(new Engine(), 2, cruise);
    run(e, 0.2, having(cruise, { pedal: 1 }));
    assert.equal(e.state, 2, 'not yet: the pedal must stay down for 0.25 s');
    run(e, 0.1, having(cruise, { pedal: 1 }));
    assert.equal(e.count.c13, 1);
    assert.equal(e.state, 1);
    assert.equal(e.changes[0].by, 'c13');
    // back to an even pace: once the Sport count has drained a little (1.2 s), 10 calm seconds vote Comfort and empty Sport
    run(e, 9, cruise);
    assert.equal(e.state, 1);
    run(e, 3, cruise);
    assert.equal(e.count.c12, 1);
    assert.equal(e.state, 2);
});

test('a second kick-down within 10 s is not counted again', () => {
    const e = run(new Engine(), 1, cruise);
    run(e, 0.5, having(cruise, { pedal: 1 })); run(e, 1, cruise); run(e, 0.5, having(cruise, { pedal: 1 }));
    assert.equal(e.count.c13, 1);
});

test('a side-force peak above the sport limit votes Sport, and the state waits until the bend is over', () => {
    const e = run(new Engine(), 2, cruise);
    // into a bend: 7 m/s2 sideways for 3 s, then straight again
    run(e, 3, having(cruise, { accelLat: 7, yaw: 16 }));
    assert.equal(e.count.c03, 0, 'still rising or level: no peak yet');
    run(e, 0.2, cruise);
    assert.equal(e.count.c03, 1);
    assert.equal(e.target, 1);
    assert.equal(e.state, 2); assert.equal(e.hold, 'cornering');
    run(e, 2, cruise);
    assert.equal(e.state, 1);
});

test('hard braking votes Sport; gentle braking does not', () => {
    const gentle = run(new Engine(), 2, cruise);
    run(gentle, 3, having(cruise, { accelLong: -3, pedal: 0, brake: true }));
    assert.equal(gentle.count.c22, 0);
    const hard = run(new Engine(), 2, cruise);
    run(hard, 3, having(cruise, { accelLong: -7, pedal: 0, brake: true }));
    assert.equal(hard.count.c22, 1);
    assert.equal(hard.target, 1);
    // with the brake known to be released the same deceleration is not counted
    const coast = run(new Engine(), 2, cruise);
    run(coast, 3, having(cruise, { accelLong: -7, pedal: 0, brake: false }));
    assert.equal(coast.count.c22, 0);
});

test('the low-speed zone: a town street at 45 km/h gives the soft state, leaving it gives Comfort', () => {
    const town = having(cruise, { speed: 12.5, road: 5 });
    const e = run(new Engine(), 3, town);
    assert.equal(e.view.zone, true);
    assert.equal(e.count.c21, 1);
    assert.equal(e.state, 3);
    // inside the zone a Comfort vote counts for the soft state: cruise control switched on
    run(e, 6, town);
    run(e, 0.1, having(town, { cruise: true }));
    assert.equal(e.count.c23, 1);
    assert.equal(e.level[0], 0, 'nothing for Comfort');
    assert.equal(e.level[1], 100);
    // out of town: above 70 km/h the zone ends
    run(e, 6, having(cruise, { speed: 21, road: 12, cruise: true }));
    assert.equal(e.view.zone, false);
    assert.equal(e.count.c20, 1);
    assert.equal(e.state, 2);
});

test('a motorway never starts the zone, and a street type that is not known leaves it as it is', () => {
    const e = run(new Engine(), 3, having(cruise, { speed: 12.5, road: 17 }));
    assert.equal(e.view.zone, false);
    const held = run(new Engine(), 3, having(cruise, { speed: 12.5, road: 5 }));
    run(held, 3, having(cruise, { speed: 12.5 }));
    assert.equal(held.view.zone, true);
});

test('pedal after moving the selector to S votes Sport, but only within 7 s', () => {
    const e = run(new Engine(), 2, cruise);
    run(e, 1, having(cruise, { sportProgram: true }));
    run(e, 0.2, having(cruise, { sportProgram: true, pedal: 0.5 }));
    assert.equal(e.count.c08, 1);
    const late = run(new Engine(), 2, cruise);
    run(late, 8, having(cruise, { sportProgram: true }));
    run(late, 0.5, having(cruise, { sportProgram: true, pedal: 0.5 }));
    assert.equal(late.count.c08, 0);
});

test('following a vehicle for 7 s votes Comfort; with the indicator on it does not', () => {
    const follow = having(cruise, { road: 10, ahead: { distance: 30, speed: 25 } });
    const e = run(new Engine(), 6.9, follow);
    assert.equal(e.count.c01, 0);
    run(e, 0.3, follow);
    assert.equal(e.count.c01, 1);
    assert.equal(e.level[0], 100);
    const signalling = run(new Engine(), 9, having(follow, { indicator: 1 }));
    assert.equal(signalling.count.c01, 0);
    // without the street type the rule does not run
    assert.equal(run(new Engine(), 9, having(follow, { road: undefined })).count.c01, 0);
});

test('overtaking: closing on a vehicle above 60 km/h, indicator on, accelerating', () => {
    const e = run(new Engine(), 2, having(cruise, { road: 10, ahead: { distance: 40, speed: 22 } }));
    run(e, 2, having(cruise, { road: 10, ahead: { distance: 35, speed: 22 }, indicator: 1, accelLong: 2.5, pedal: 0.5 }));
    assert.equal(e.count.c06, 1);
});

test('more than 25 % over a limit above 85 km/h with pedal, for 3 s', () => {
    const over = having(cruise, { speed: 35, limit: 26.8, pedal: 0.5 });
    const e = run(new Engine(), 2.9, over);
    assert.equal(e.count.c09, 0);
    run(e, 1.5, over);
    assert.equal(e.count.c09, 1);
    // a 50 km/h limit is below the rule's floor
    assert.equal(run(new Engine(), 6, having(cruise, { speed: 25, limit: 13.9, pedal: 0.5 })).count.c09, 0);
});

test('coasting for 5 s in gear with pedal and brake released votes Comfort', () => {
    const coast = having(cruise, { pedal: 0, accelLong: -0.3 });
    const e = run(new Engine(), 6, coast);
    assert.equal(e.count.c15, 1);
    assert.equal(run(new Engine(), 6, having(coast, { brake: undefined })).count.c15, 0, 'the brake must be known to be off');
    assert.equal(run(new Engine(), 6, having(coast, { forward: false })).count.c15, 0);
});

test('left-right steering of 20 degrees and more, five times within 2 s of each other, votes Sport', () => {
    const e = run(new Engine(), 1, cruise);
    run(e, 6, t => having(cruise, { steer: 30 * (Math.floor(t / 0.8) % 2 ? -1 : 1) }));
    assert.equal(e.count.c18, 1);
    const small = run(new Engine(), 1, cruise);
    run(small, 6, t => having(cruise, { steer: 5 * (Math.floor(t / 0.8) % 2 ? -1 : 1) }));
    assert.equal(small.count.c18, 0);
});

test('a strong pedal followed by a hard pull within 3 s votes Sport (one such vote does not fill the count)', () => {
    const e = run(new Engine(), 2, cruise);
    run(e, 1, having(cruise, { pedal: 0.95 }));
    run(e, 1, having(cruise, { pedal: 0.95, accelLong: 3 }));
    assert.equal(e.count.c07, 1);
    assert.equal(e.level[2] > 0 && e.level[2] <= 40, true);
    assert.equal(e.state, 2);
});

test('parked: everything is emptied and the state is Comfort', () => {
    const e = run(new Engine(), 1, cruise);
    run(e, 0.5, having(cruise, { pedal: 1 }));
    assert.equal(e.state, 1);
    run(e, 0.1, having(cruise, { parked: true }));
    assert.equal(e.state, 2); assert.deepEqual(e.level, [0, 0, 0]); assert.equal(e.hold, 'parked');
});

test('nothing fires when no input is there at all', () => {
    const e = run(new Engine(), 30, {});
    assert.equal(e.recent.length, 0); assert.equal(e.state, 2);
});

test('rule status says what each rule is waiting for', () => {
    const st = ruleStatus({ speed: 'live', accelLong: 'live', accelLat: 'live', pedal: 'stale', road: 'stale', bend: 'none' });
    assert.equal(st.c03.status, 'running');
    assert.equal(st.c13.status, 'waiting'); assert.deepEqual(st.c13.missing, ['pedal']);
    assert.equal(st.c16.status, 'no source'); assert.equal(st.c19.status, 'no source');
    assert.equal(st.c10.status, 'off');
});
