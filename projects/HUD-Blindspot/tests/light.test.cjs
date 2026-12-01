'use strict';
// The traffic light the camera follows, as the HUD's red or green signal reads it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { LightState, IFACE, EVENT, MAX_AGE_MS, HOLD_MS, COLOURS } = require('../apps/hud_blindspot/light');
const sample = (id, colour) => ({ trafficLightID: id, trafficLightPositionX: 109, trafficLightPositionY: 122, trafficLightPositionZ: 48,
    trafficLightStatus: 0, trafficLightArrow: 1, trafficLightIndicateDirection: 0, trafficLightColor: colour, qualityRecognitionTrafficLight: 6 });
function state() { const clock = { now: 1000 }; return { clock: clock, light: new LightState(() => clock.now) }; }
// Sends the same message every 110 ms (about what the car sends) for `ms`.
function hold(s, message, ms) { for (let t = 0; t <= ms; t += 110) { s.light.update(message); s.clock.now += 110; } s.clock.now -= 110; }

test('the two colour codes matched on the car are read, and nothing else is: 0 red, 2 green', () => {
    assert.equal(IFACE, 'de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy'); assert.equal(EVENT, 'RecognitionTrafficLightCamera');
    assert.deepEqual(COLOURS, { 0: 'red', 2: 'green' });
    const s = state();
    assert.deepEqual([s.light.snapshot().valid, s.light.snapshot().colour, s.light.snapshot().reason], [false, '', 'Signal unavailable']);
    s.light.availability(true);
    assert.equal(s.light.snapshot().reason, 'Waiting for data');
    hold(s, sample(60, 0), 400);
    assert.deepEqual([s.light.snapshot().valid, s.light.snapshot().colour, s.light.snapshot().code, s.light.snapshot().id], [true, 'red', 0, 60]);
    hold(s, sample(60, 2), 400);
    assert.equal(s.light.snapshot().colour, 'green');
    // the event as the head unit may hand it over: under its own name
    const wrapped = state(); hold(wrapped, { RecognitionTrafficLightCamera: sample(4, 2) }, 400);
    assert.equal(wrapped.light.snapshot().colour, 'green');
    // codes that have not been matched show nothing, and say so: yellow is not guessed
    for (const code of [1, 3, 4, 14]) {
        const other = state(); hold(other, sample(60, code), 600);
        assert.deepEqual([other.light.snapshot().valid, other.light.snapshot().colour, other.light.snapshot().reason], [false, '', 'Colour code ' + code + ' not matched']);
    }
});

test('no light: the interface\'s defaults, missing numbers and text are never a colour', () => {
    for (const message of [sample(63, 0), sample(60, 15), sample(63, 15), sample(null, 0), sample(60, null), sample(60, '0'), sample(60, 'RED'), {}, null, undefined, 7]) {
        const s = state(); hold(s, message, 600);
        assert.equal(s.light.snapshot().valid, false, JSON.stringify(message)); assert.equal(s.light.snapshot().colour, '');
    }
    const s = state(); hold(s, sample(63, 15), 400);
    assert.equal(s.light.snapshot().reason, 'No light followed');
});

test('a colour is shown only once it has held, and goes when the messages stop or the service goes', () => {
    const s = state();
    s.light.update(sample(60, 0));
    assert.deepEqual([s.light.snapshot().colour, s.light.snapshot().reason], ['', 'Colour just changed'], 'one message is not enough');
    s.clock.now += HOLD_MS - 1; s.light.update(sample(60, 0)); assert.equal(s.light.snapshot().colour, '');
    s.clock.now += 1; s.light.update(sample(60, 0)); assert.equal(s.light.snapshot().colour, 'red');
    // a flicker to green and back: neither colour is shown until one has held again
    s.clock.now += 110; s.light.update(sample(60, 2)); assert.equal(s.light.snapshot().colour, '');
    s.clock.now += 110; s.light.update(sample(60, 0)); assert.equal(s.light.snapshot().colour, '');
    hold(s, sample(60, 0), 400); assert.equal(s.light.snapshot().colour, 'red');
    // another light of the same colour keeps it; the number is the new light's
    s.clock.now += 110; s.light.update(sample(4, 0)); assert.deepEqual([s.light.snapshot().colour, s.light.snapshot().id], ['red', 4]);
    // the messages stop: the colour goes
    s.clock.now += MAX_AGE_MS; assert.equal(s.light.snapshot().colour, 'red', 'still within its age');
    s.clock.now += 1; assert.deepEqual([s.light.snapshot().colour, s.light.snapshot().reason], ['', 'No recent data']);
    // and one message after a break does not bring it back at once
    s.light.update(sample(4, 0)); assert.equal(s.light.snapshot().colour, '');
    hold(s, sample(4, 0), 400); assert.equal(s.light.snapshot().colour, 'red');
    // the service goes: nothing is kept
    s.light.availability(false);
    assert.deepEqual([s.light.snapshot().colour, s.light.snapshot().reason, s.light.snapshot().code], ['', 'Signal unavailable', null]);
    // a clock that jumps back never shows an old colour
    const back = state(); hold(back, sample(60, 2), 400); back.clock.now -= 5000;
    assert.equal(back.light.snapshot().colour, '');
});
