'use strict';
// Every input of the Adaptive rules: where its value came from, how often, and whether it is still good.
// An input can have several sources; the first one in its list that is still good is used.
//
// A source is "good" while its last value is younger than its hold time. A hold time of 0 means "for
// as long as the service is offered": the car sends such values (the selected mode, the indicator)
// only when they change.
const FOREVER = 0;
const SIGNAL = 5000;      // a value the car keeps sending while it changes
const INPUTS = [
    { key: 'mode', label: 'Selected mode', sources: [['driving-mode service', FOREVER]] },
    { key: 'speed', label: 'Speed', sources: [['speed service', FOREVER], ['suspension unit read', 8000]] },
    { key: 'accelLong', label: 'Acceleration, forward', sources: [['dynamics service', SIGNAL], ['brake unit read', 4000]] },
    { key: 'accelLat', label: 'Acceleration, sideways', sources: [['dynamics service', SIGNAL], ['brake unit read', 4000], ['suspension unit read', 8000]] },
    { key: 'yaw', label: 'Yaw rate', sources: [['dynamics service', SIGNAL], ['brake unit read', 6000]] },
    { key: 'steer', label: 'Steering angle', sources: [['steering service', SIGNAL], ['steering unit read', 4000]] },
    { key: 'engine', label: 'Engine speed', sources: [['engine service', SIGNAL]] },
    { key: 'pedal', label: 'Accelerator pedal', sources: [['gearbox read', 2500]] },
    { key: 'kick', label: 'Kick-down switch', sources: [['gearbox read', 4000]] },
    { key: 'brake', label: 'Brake applied', sources: [['gearbox read', 4000], ['brake unit read', 6000]] },
    { key: 'forward', label: 'Forward gear engaged', sources: [['gear service', FOREVER], ['gearbox read', 10000]] },
    { key: 'sportProgram', label: 'Gearbox in S', sources: [['gearbox program service', FOREVER], ['gearbox read', 10000]] },
    { key: 'indicator', label: 'Turn indicator', sources: [['lights service', FOREVER]] },
    { key: 'cruise', label: 'Cruise control', sources: [['display data service', FOREVER], ['older display data service', FOREVER]] },
    { key: 'ahead', label: 'Vehicle ahead', sources: [['vehicle-ahead service', 3000]] },
    { key: 'limit', label: 'Speed limit', sources: [['camera read', 10000], ['sign service', 30000]] },
    { key: 'road', label: 'Street type', sources: [['navigation service', FOREVER]] },
    { key: 'parked', label: 'Car parked', sources: [['car-state service', FOREVER]] },
    { key: 'chassis', label: 'Chassis setting given', sources: [['suspension unit read', 8000]] },
    { key: 'bend', label: 'Bends ahead on the map', sources: [] },
    { key: 'builtUp', label: 'Built-up area flag', sources: [] }
];
class Inputs {
    constructor(now) {
        this.now = now || Date.now;
        this.items = {};
        INPUTS.forEach(spec => {
            this.items[spec.key] = { key: spec.key, label: spec.label,
                sources: spec.sources.map(s => ({ name: s[0], hold: s[1], value: undefined, at: null, count: 0, offered: null })) };
        });
    }
    _source(key, name) {
        const item = this.items[key];
        return item ? item.sources.filter(s => s.name === name)[0] || null : null;
    }
    // A new value. null is a value too: "the car says there is none" (no vehicle ahead, no limit).
    put(key, name, value, at) {
        const s = this._source(key, name);
        if (!s) return false;
        s.value = value; s.at = at === undefined ? this.now() : at; s.count++;
        return true;
    }
    // Whether a source's service is offered at all (told by the listener).
    offered(key, name, on) { const s = this._source(key, name); if (s) s.offered = on; }
    _good(s, now) {
        if (s.at === null) return false;
        if (s.hold === FOREVER) return s.offered !== false;
        return now - s.at <= s.hold;
    }
    _first(key, now) {
        const item = this.items[key];
        if (!item) return null;
        for (let k = 0; k < item.sources.length; k++) if (this._good(item.sources[k], now)) return item.sources[k];
        return null;
    }
    // The value to use now, or undefined when no source is good.
    value(key, at) { const s = this._first(key, at === undefined ? this.now() : at); return s ? s.value : undefined; }
    // Is the named source good now?
    good(key, name, at) { const s = this._source(key, name); return !!s && this._good(s, at === undefined ? this.now() : at); }
    // 'live' (a good value), 'stale' (it has sources, none is good now) or 'none' (no app can get this input).
    state(key, at) {
        const item = this.items[key];
        if (!item || !item.sources.length) return 'none';
        return this._first(key, at === undefined ? this.now() : at) ? 'live' : 'stale';
    }
    have(at) { const out = {}; Object.keys(this.items).forEach(k => { out[k] = this.state(k, at); }); return out; }
    snapshot(at) {
        const now = at === undefined ? this.now() : at;
        return INPUTS.map(spec => {
            const item = this.items[spec.key], used = this._first(spec.key, now);
            return { key: spec.key, label: spec.label, state: this.state(spec.key, now), source: used ? used.name : '',
                value: used ? used.value : undefined,
                sources: item.sources.map(s => ({ name: s.name, good: this._good(s, now), count: s.count, offered: s.offered,
                    age: s.at === null ? null : now - s.at, value: s.value })) };
        });
    }
}
module.exports = { Inputs, INPUTS, FOREVER };
