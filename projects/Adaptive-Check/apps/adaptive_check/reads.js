'use strict';
// The diagnostic reads: values the car does not send to apps by itself, asked for one at a time with
// "read data by identifier" (service 22). Nothing else is ever sent: the link this module is given
// (the app kit's read-only link) refuses every other service before it leaves the head unit.
//
// Not one of these reads has been tried on a car through the head unit. The page "Reads" shows for
// each whether its unit answered, refused or stayed silent, with the bytes that came back.
const UNIT = { gearbox: 0x18, brakes: 0x29, steering: 0x30, camera: 0x5D, suspension: 0x76 };
const UNIT_NAME = { gearbox: 'Gearbox', brakes: 'Brake unit', steering: 'Steering', camera: 'Front camera', suspension: 'Suspension unit' };
const REFUSED = { 0x10: 'general reject', 0x11: 'service not supported', 0x12: 'not supported', 0x13: 'bad length', 0x21: 'busy',
    0x22: 'conditions not correct', 0x31: 'identifier not known', 0x33: 'access denied', 0x7E: 'not in this session', 0x7F: 'not in this session' };
const u16 = (b, i) => (b[i] << 8) | b[i + 1];
const s16 = (b, i) => { const v = u16(b, i); return v > 32767 ? v - 65536 : v; };
const s32 = (b, i) => Buffer.from(b.slice(i, i + 4)).readInt32BE(0);
const f32 = (b, i) => Buffer.from(b.slice(i, i + 4)).readFloatBE(0);
const real = (x, limit) => typeof x === 'number' && isFinite(x) && Math.abs(x) <= limit;
const one = x => (Math.round(x * 10) / 10).toFixed(1);
const GEAR = { 0: 'P', 1: 'R', 2: 'N', 3: '1', 4: '2', 5: '3', 6: '4', 7: '5', 8: '6', 9: '7', 16: '8' };
const STAGE = { 0: 'P', 1: 'R', 2: 'N', 3: 'D', 4: 'S/M gate' };
const LEVER = { 0: 'rest', 1: 'P button', 2: 'R', 3: 'N', 4: 'D', 5: 'M-', 6: 'M+', 7: 'M/S' };
const CHASSIS = { 3: 'Sport', 4: 'Comfort', 5: 'Comfort Plus' };

// every = ms between two reads while the read is wanted. decode(data) gets the bytes after "62 xx xx" and
// returns what they say, or null when they are not what is expected. give(v, put, opts) hands values to the inputs.
const READS = [
    { id: 'pedal', unit: 'gearbox', did: 0xDA2C, label: 'Accelerator pedal', every: 500,
        decode: b => (b.length >= 2 && s16(b, 0) >= 0 && s16(b, 0) <= 100 ? { percent: s16(b, 0) } : null),
        text: v => v.percent + ' %', give: (v, put) => put('pedal', 'gearbox read', v.percent / 100) },
    { id: 'kick', unit: 'gearbox', did: 0xDA1F, label: 'Kick-down switch', every: 1000,
        decode: b => (b.length >= 2 && u16(b, 0) <= 1 ? { on: u16(b, 0) === 1 } : null),
        text: v => (v.on ? 'pressed' : 'off'), give: (v, put) => put('kick', 'gearbox read', v.on) },
    { id: 'brakeSwitch', unit: 'gearbox', did: 0xDA28, label: 'Brake light switch', every: 1000,
        decode: b => (b.length >= 2 && u16(b, 0) <= 1 ? { on: u16(b, 0) === 1 } : null),
        text: v => (v.on ? 'pressed' : 'released'), give: (v, put) => put('brake', 'gearbox read', v.on) },
    { id: 'gear', unit: 'gearbox', did: 0xDA2E, label: 'Gear and drive stage', every: 2500,
        decode: b => (b.length >= 2 && GEAR[b[0]] !== undefined ? { gear: GEAR[b[0]], forward: b[0] >= 3, stage: STAGE[b[1]] || '?', gate: b[1] === 4 } : null),
        text: v => 'gear ' + v.gear + ', stage ' + v.stage,
        give: (v, put) => { put('forward', 'gearbox read', v.forward); put('sportProgram', 'gearbox read', v.gate); } },
    { id: 'lever', unit: 'gearbox', did: 0xDA27, label: 'Selector lever', every: 0,
        decode: b => (b.length >= 1 && LEVER[b[0]] !== undefined ? { lever: LEVER[b[0]] } : null), text: v => v.lever, give: () => {} },
    { id: 'chassis', unit: 'suspension', did: 0xDD3D, label: 'Chassis setting given', every: 2500,
        decode: b => (b.length >= 63 ? { value: b[62] } : null),
        text: v => (CHASSIS[v.value] || 'value') + ' (' + v.value + ')', give: (v, put) => put('chassis', 'suspension unit read', v.value) },
    { id: 'suspension', unit: 'suspension', did: 0xDD3A, label: 'Suspension: side force, speed', every: 2500,
        decode: b => (b.length >= 17 && real(f32(b, 0), 40) && real(f32(b, 4), 400) ? { lat: f32(b, 0), kmh: f32(b, 4), mode: b[16] } : null),
        text: v => one(v.lat) + ' m/s2, ' + Math.round(v.kmh) + ' km/h, mode value ' + v.mode,
        give: (v, put) => { put('accelLat', 'suspension unit read', v.lat); if (v.kmh >= 0) put('speed', 'suspension unit read', v.kmh / 3.6); } },
    { id: 'dampers', unit: 'suspension', did: 0xDC0A, label: 'Damper valve currents', every: 3000,
        decode: b => (b.length >= 16 ? { mA: [0, 2, 4, 6, 8, 10, 12, 14].map(i => u16(b, i)) } : null),
        text: v => 'FL ' + v.mA[0] + ' FR ' + v.mA[2] + ' RL ' + v.mA[4] + ' RR ' + v.mA[6] + ' mA', give: () => {} },
    { id: 'limit', unit: 'camera', did: 0xD3AA, label: 'Speed limit (camera and map)', every: 3000,
        decode: b => (b.length >= 6 ? { camera: b[0] === 1 ? b[1] : 0, map: b[2] === 1 ? b[3] : 0, fused: b[4] === 1 ? b[5] : 0, mapKnown: b[2] !== 3 && b[2] !== 255 } : null),
        text: v => 'map ' + (v.map || '-') + ', camera ' + (v.camera || '-') + ', shown ' + (v.fused || '-'),
        give: (v, put, opts) => { const n = v.map || v.fused; put('limit', 'camera read', n >= 5 && n <= 150 ? n * (opts.limitUnit() === 'kmh' ? 0.27778 : 0.44704) : null); } },
    // asked only while the car does not send the value to apps by itself
    { id: 'yaw', unit: 'brakes', did: 0xDBD9, label: 'Yaw rate', every: 1500, instead: 'yaw',
        decode: b => (b.length >= 4 && real(f32(b, 0), 200) ? { value: f32(b, 0) } : null),
        text: v => one(v.value) + ' deg/s', give: (v, put) => put('yaw', 'brake unit read', v.value) },
    { id: 'lateral', unit: 'brakes', did: 0xDBDA, label: 'Acceleration, sideways', every: 700, instead: 'accelLat',
        decode: b => (b.length >= 4 && real(f32(b, 0), 40) ? { value: f32(b, 0) } : null),
        text: v => one(v.value) + ' m/s2', give: (v, put) => put('accelLat', 'brake unit read', v.value) },
    { id: 'longitudinal', unit: 'brakes', did: 0xDBDB, label: 'Acceleration, forward', every: 700, instead: 'accelLong',
        decode: b => (b.length >= 4 && real(f32(b, 0), 40) ? { value: f32(b, 0) } : null),
        text: v => one(v.value) + ' m/s2', give: (v, put) => put('accelLong', 'brake unit read', v.value) },
    { id: 'pressure', unit: 'brakes', did: 0xDBE5, label: 'Brake pressure', every: 1000, instead: 'brake',
        decode: b => (b.length >= 4 ? { bar: Math.max(s16(b, 0), s16(b, 2)) / 10 } : null),
        text: v => one(v.bar) + ' bar', give: (v, put) => put('brake', 'brake unit read', v.bar > 2) },
    { id: 'steer', unit: 'steering', did: 0xDB57, label: 'Steering (pinion) angle', every: 700, instead: 'steer',
        decode: b => (b.length >= 4 && real(s32(b, 0) / 100, 1440) ? { value: s32(b, 0) / 100 } : null),
        text: v => one(v.value) + ' deg', give: (v, put) => put('steer', 'steering unit read', v.value) }
];
const hexOf = bytes => Array.prototype.slice.call(bytes || [], 0, 28).map(x => (x < 16 ? '0' : '') + x.toString(16).toUpperCase()).join(' ') + (bytes && bytes.length > 28 ? ' ...' : '');
const TIMEOUT_MS = 800, MISSES_TO_REST = 3, UNIT_REST_MS = 45000, REFUSALS_TO_REST = 3, READ_REST_MS = 60000, ERROR_REST_MS = 5000;
const UNIT_QUIET_MS = 3000;       // a unit rests only when it has answered nothing for this long

class Poller {
    // link: { read(address, identifier, timeoutMs) -> Promise<bytes | null> }. opts: now(), mode() -> 'all' | 'drive' | 'off',
    // put(key, source, value), missing(key) -> true while the car's own signal for it is not arriving, limitUnit().
    constructor(link, opts) {
        this.link = link; this.opts = opts; this.now = opts.now || Date.now;
        this.busy = false; this.stopped = false; this.error = ''; this.errorUntil = 0;
        this.sent = 0;
        this.reads = READS.map(spec => ({ spec: spec, due: 0, restUntil: 0, check: true, sent: 0, answered: 0, refused: 0, silent: 0, odd: 0,
            refusedRow: 0, silentRow: 0, code: null, raw: '', value: null, at: null }));
        this.units = {}; Object.keys(UNIT).forEach(u => { this.units[u] = { misses: 0, restUntil: 0, answered: 0, lastAnswer: null }; });
    }
    // Ask every read once more, whether it is wanted or not, and wake the units that were resting.
    check() {
        this.reads.forEach(r => { r.check = true; r.restUntil = 0; r.refusedRow = 0; r.silentRow = 0; });
        Object.keys(this.units).forEach(u => { this.units[u].restUntil = 0; this.units[u].misses = 0; });
    }
    _allowed(r, mode) { return mode === 'all' || (mode === 'drive' && (r.spec.unit === 'gearbox' || r.spec.unit === 'suspension')); }
    _wanted(r) {
        if (!r.spec.every) return false;
        if (!r.spec.instead) return true;
        // the brake pressure stands in for the brake light switch, the others for a signal the car should send itself
        return this.opts.missing(r.spec.instead);
    }
    _next(now, mode) {
        let best = null;
        for (let k = 0; k < this.reads.length; k++) {
            const r = this.reads[k];
            if (!this._allowed(r, mode) || now < r.restUntil) continue;
            // a check asks every read once, so that each gets its own verdict, also of a unit that is resting
            if (!r.check && (now < this.units[r.spec.unit].restUntil || !(this._wanted(r) && now >= r.due))) continue;
            if (!best || r.due < best.due) best = r;
        }
        return best;
    }
    // Called every few milliseconds: sends at most one read, and none while one is still open.
    tick() {
        if (this.stopped || this.busy) return false;
        const now = this.now(), mode = this.opts.mode();
        if (mode === 'off' || now < this.errorUntil) return false;
        const r = this._next(now, mode);
        if (!r) return false;
        const unit = this.units[r.spec.unit];
        this.busy = true; r.sent++; this.sent++; r.check = false; r.due = now + (r.spec.every || 0);
        let asked;
        try { asked = this.link.read(UNIT[r.spec.unit], r.spec.did, TIMEOUT_MS); } catch (e) { asked = Promise.reject(e); }
        Promise.resolve(asked).then(reply => {
            if (this.stopped) return;
            const at = this.now();
            if (reply === undefined) return;                       // dropped before it was sent
            if (!reply) {
                r.silent++; r.raw = '';
                // a read that stays silent rests by itself; the whole unit rests only when nothing of it answers
                if (++r.silentRow >= MISSES_TO_REST) { r.silentRow = MISSES_TO_REST - 1; r.restUntil = at + READ_REST_MS; }
                if (++unit.misses >= MISSES_TO_REST && (unit.lastAnswer === null || at - unit.lastAnswer > UNIT_QUIET_MS)) {
                    unit.misses = MISSES_TO_REST - 1; unit.restUntil = at + UNIT_REST_MS;
                }
                return;
            }
            const bytes = Array.prototype.slice.call(reply);
            unit.misses = 0; unit.answered++; unit.lastAnswer = at; r.silentRow = 0; r.raw = hexOf(bytes); this.error = '';
            if (bytes[0] === 0x7F) {
                r.refused++; r.code = bytes[2];
                if (++r.refusedRow >= REFUSALS_TO_REST) { r.refusedRow = REFUSALS_TO_REST - 1; r.restUntil = at + READ_REST_MS; }
                return;
            }
            r.refusedRow = 0;
            const value = bytes[0] === 0x62 && ((bytes[1] << 8) | bytes[2]) === r.spec.did ? r.spec.decode(bytes.slice(3)) : null;
            if (!value) { r.odd++; return; }
            r.answered++; r.value = value; r.at = at; r.code = null;
            try { r.spec.give(value, this.opts.put, this.opts); } catch (e) { /* a value that cannot be used is still shown */ }
        }, error => {
            if (this.stopped) return;
            this.error = String(error && error.message || error).slice(0, 90);
            this.errorUntil = this.now() + ERROR_REST_MS;
        }).then(() => { this.busy = false; });
        return true;
    }
    snapshot() {
        const now = this.now();
        return this.reads.map(r => {
            const unit = this.units[r.spec.unit];
            const verdict = r.answered ? 'answered' : r.refused ? 'refused: ' + (REFUSED[r.code] || 'code ' + r.code) :
                r.odd ? 'answered, not understood' : r.silent ? 'no answer' : r.sent ? 'asked' : 'not asked yet';
            return { id: r.spec.id, label: r.spec.label, unit: UNIT_NAME[r.spec.unit], address: UNIT[r.spec.unit], did: r.spec.did,
                verdict: verdict, text: r.value ? r.spec.text(r.value) : '', value: r.value, raw: r.raw, age: r.at === null ? null : now - r.at,
                sent: r.sent, answered: r.answered, refused: r.refused, silent: r.silent, odd: r.odd,
                resting: now < r.restUntil || now < unit.restUntil, fallback: !!r.spec.instead, once: !r.spec.every };
        });
    }
    stop() { this.stopped = true; }
}
module.exports = { Poller, READS, UNIT, UNIT_NAME, CHASSIS, hexOf, TIMEOUT_MS, UNIT_REST_MS, READ_REST_MS };
