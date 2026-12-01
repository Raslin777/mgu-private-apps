'use strict';
// The traffic light the car's front camera follows, for a small red or green signal on the HUD.
//
// The car sends it as plain numbers (event RecognitionTrafficLightCamera). Two colour codes were
// matched on the test car by its owner, watching the light and the numbers together (2026-11-28,
// in the Road Sight app): 0 is red, 2 is green. Light number 63 or colour 15 mean "no light" (the
// interface's own defaults). Any other code shows nothing: yellow has not been matched, and
// nothing is guessed.
const IFACE = 'de.bmw.environmentalmodel.TrafficLightRecognitionFrontCameraLegacy';
const EVENT = 'RecognitionTrafficLightCamera';
const MAX_AGE_MS = 1500;   // an event: without a new message the light is no longer known
const HOLD_MS = 300;       // a colour is shown once it has been sent this long without a break
const COLOURS = { 0: 'red', 2: 'green' };
function number(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
class LightState {
    constructor(now) {
        this.now = now || Date.now;
        this.available = false; this.sample = null; this.updates = 0; this.run = ''; this.since = 0;
    }
    availability(on) {
        this.available = on === true;
        if (!this.available) { this.sample = null; this.run = ''; this.since = 0; }
    }
    update(raw) {
        const data = raw && (raw[EVENT] || raw), at = this.now();
        const id = number(data && data.trafficLightID), code = number(data && data.trafficLightColor);
        const present = id !== null && id !== 63 && code !== null && code !== 15;
        const colour = present && COLOURS[code] ? COLOURS[code] : '';
        // another colour, or a break in the messages, starts the colour's time afresh
        if (colour !== this.run || !this.sample || at - this.sample.at > MAX_AGE_MS || at < this.sample.at) { this.run = colour; this.since = at; }
        this.available = true; this.updates++;
        this.sample = { at: at, id: id, code: code, present: present, colour: colour };
    }
    snapshot() {
        const s = this.sample, now = this.now(), age = s ? now - s.at : null;
        let reason = '';
        if (!this.available) reason = 'Signal unavailable';
        else if (!s) reason = 'Waiting for data';
        else if (age > MAX_AGE_MS || age < 0) reason = 'No recent data';
        else if (!s.present) reason = 'No light followed';
        else if (!s.colour) reason = 'Colour code ' + s.code + ' not matched';
        else if (now - this.since < HOLD_MS) reason = 'Colour just changed';
        return { available: this.available, valid: !reason, colour: reason ? '' : s.colour, reason: reason,
            code: s ? s.code : null, id: s ? s.id : null, age: age === null ? null : Math.max(0, age), updates: this.updates, sample: s };
    }
}
module.exports = { LightState, IFACE, EVENT, MAX_AGE_MS, HOLD_MS, COLOURS };
