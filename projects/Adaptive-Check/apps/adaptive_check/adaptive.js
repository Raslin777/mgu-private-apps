'use strict';
// The Adaptive driving mode, as the chassis control unit decides it: 25 rules looked at 50 times a
// second (20 of them switched on), each voting for Comfort, the soft state or Sport, and a count of
// those votes that picks the state. This module only calculates; it reads nothing and sends nothing.
//
// What the numbers mean and how sure each rule is: README.md, "The rules".
const { table, accelLimit } = require('./tables');

const DT = 0.02;                                  // one cycle
const COMFORT = 0, SOFT = 1, SPORT = 2;           // the three columns votes go to
const STATE = [2, 3, 1];                          // column -> the car's state number
const STATE_NAME = { 1: 'Sport', 2: 'Comfort', 3: 'Comfort Plus' };
const cycles = seconds => Math.round(seconds / DT);
const num = x => typeof x === 'number' && isFinite(x);

// w = the vote for [Comfort, soft, Sport]; needs = the inputs the rule cannot work without.
const RULES = [
    { id: 'c01', name: 'Following a vehicle, 7 s', w: [100, 0, 0], needs: ['speed', 'ahead', 'accelLong', 'road'], note: 'lane code assumed' },
    { id: 'c02', name: 'Wide bend, little side force', w: [0, 0, 0], off: true },
    { id: 'c03', name: 'Sporty bend (side-force peak)', w: [0, 0, 100], needs: ['speed', 'accelLat'] },
    { id: 'c04', name: 'Gentle acceleration peak', w: [40, 0, 0], needs: ['speed', 'accelLong', 'accelLat'] },
    { id: 'c05', name: 'Strong acceleration peak', w: [0, 0, 40], needs: ['speed', 'accelLong', 'accelLat'] },
    { id: 'c06', name: 'Overtaking', w: [0, 0, 100], needs: ['speed', 'ahead', 'accelLong', 'indicator'], note: 'speed of the vehicle ahead from the change of the gap' },
    { id: 'c07', name: 'Strong pedal, then hard pull', w: [0, 0, 40], needs: ['speed', 'pedal', 'accelLong'] },
    { id: 'c08', name: 'Pedal after moving to S', w: [0, 0, 100], needs: ['pedal', 'sportProgram'] },
    { id: 'c09', name: 'Well over the speed limit', w: [-100, 0, 100], needs: ['speed', 'limit', 'pedal'] },
    { id: 'c10', name: 'Smooth driving (jerk low)', w: [0, 0, 0], off: true },
    { id: 'c11', name: 'Abrupt driving (jerk high)', w: [0, 0, 0], off: true },
    { id: 'c12', name: 'Calm for 10 s while in Sport', w: [100, 0, -100], needs: ['speed', 'accelLong', 'accelLat'] },
    { id: 'c13', name: 'Kick-down', w: [-100, 0, 100], needs: ['pedal'] },
    { id: 'c14', name: 'Gentle bend', w: [100, 0, 0], needs: ['speed', 'accelLat', 'yaw'] },
    { id: 'c15', name: 'Coasting, 5 s', w: [100, 0, 0], needs: ['speed', 'accelLong', 'accelLat', 'pedal', 'brake', 'forward'], note: 'road gradient assumed flat' },
    { id: 'c16', name: 'Easy bend ahead on the map', w: [40, 0, -10], needs: ['bend'] },
    { id: 'c17', name: '(unused)', w: [0, 0, 100], off: true },
    { id: 'c18', name: 'Left-right steering', w: [0, 0, 100], needs: ['speed', 'steer'], note: 'taken as 20 degrees each way' },
    { id: 'c19', name: 'Fast bend ahead on the map', w: [-40, 0, 100], needs: ['bend'] },
    { id: 'c20', name: 'Leaving the low-speed zone', w: [100, -100, 0], needs: ['speed', 'road'] },
    { id: 'c21', name: 'Entering the low-speed zone', w: [0, 100, 0], needs: ['speed', 'road'] },
    { id: 'c22', name: 'Hard braking', w: [0, 0, 100], needs: ['speed', 'accelLong'] },
    { id: 'c23', name: 'Cruise control switched on', w: [100, 0, 0], needs: ['cruise'] },
    { id: 'c24', name: 'Low engine speed', w: [40, 0, 0], off: true },
    { id: 'c25', name: 'Half pedal at high revs, hard pull', w: [0, 0, 40], needs: ['speed', 'pedal', 'engine', 'accelLong'] }
];
const NO_FOLLOW = [8, 9, 11, 13, 17, 22];         // street types on which following does not count
const NO_ZONE = [8, 9, 17, 18, 19, 20];           // city motorway and motorway: no low-speed zone, no overtaking rule

// y moves a share of the way to x each cycle.
function lowpass(tau) { const k = 1 / (tau * 50 + 1); let y = 0; return x => (y += k * (x - y)); }
// y follows x only once x has moved further than half the width away from it.
function backlash(width) { const h = width / 2; let y = 0; return x => { if (x > y + h) y = x - h; else if (x < y - h) y = x + h; return y; }; }
// true for one cycle when a value that was rising has just started to fall.
function peak() {
    let before = 0, wasLower = false, rising = false;
    return x => {
        const lower = x < before;
        if (x > before) rising = true;
        const pulse = lower && !wasLower && rising;
        if (pulse) rising = false;
        wasLower = lower; before = x;
        return pulse;
    };
}
// true for one cycle when a condition becomes true.
function edge() { let before = false; return x => { const now = !!x, rise = now && !before; before = now; return rise; }; }

class Engine {
    constructor() { this.reset(); }
    reset() {
        this.cycle = 0;
        this.level = [0, 0, 0];                   // the vote count of each column, 0 to 100
        this.idle = [0, 0, 0];                    // cycles since a column last got a vote
        this.state = 2; this.target = 2; this.hold = '';
        this.count = {}; RULES.forEach(r => { this.count[r.id] = 0; });
        this.recent = [];                         // the rules that fired last: { id, cycle }
        this.changes = [];                        // the state changes: { state, cycle, by }
        this.view = {};
        this.f = { ax: lowpass(0.3), axBack: backlash(0.2), ay: lowpass(0.3), latPeak: peak(), curve: lowpass(1.0),
            totalBack: backlash(0.7), totalPeak: peak(), rpm: lowpass(0.5), rpmBack: backlash(0.55),
            yaw: lowpass(0.1), yawBack: backlash(0.005), pedal: lowpass(0.3), pedalBack: backlash(0.05) };
        this.e = {}; ['c01', 'c06', 'c08', 'c09', 'c14', 'c15', 'c18', 'c22', 'c23', 'hard', 'sport'].forEach(k => { this.e[k] = edge(); });
        this.s = { zone: false, zoneBefore: false, a: false, b: false, fast: false, heading: 0, yawSign: true, yawStill: true, headingSign: true,
            n01: 0, n07: 0, n08: 0, n09: 0, n12: 0, n13: 0, r13: 0, n15: 0, n25: 0, l14: false, flat14: true,
            big18: false, side18: true, n18: 0, count18: 0, sole: -1, freeze: 0, lastRule: '' };
    }
    // One cycle (20 ms). i = the inputs as they stand; a missing or null one counts as not valid.
    step(i) {
        const s = this.s, f = this.f, e = this.e;
        this.cycle++;
        // ---- the signals the rules look at
        const vOk = num(i.speed) && i.speed >= 0 && i.speed <= 98;
        const v = vOk ? i.speed : 20;
        const moving = vOk ? v > 7 : true;                        // faster than 25 km/h
        const axOk = num(i.accelLong) && Math.abs(i.accelLong) <= 65;
        const ayOk = num(i.accelLat) && Math.abs(i.accelLat) <= 65;
        const ax = f.axBack(f.ax(axOk ? i.accelLong : 0));
        const ay = f.ay(ayOk ? i.accelLat : 0);
        const lat = Math.abs(ay) + 0.25;
        const latPeak = f.latPeak(lat);
        const curve = f.curve(v > 1 ? Math.abs(ay) / (v * v) : 0);   // 1 / radius of the bend being driven
        const total = f.totalBack(Math.sqrt(ax * ax + ay * ay));
        const totalPeak = f.totalPeak(total);
        const angle = Math.atan2(ay, ax);
        const limit = accelLimit(v, angle), low = limit - 1, high = limit + 1;
        const rpmOk = num(i.engine) && i.engine >= 0 && i.engine <= 1256.63;
        const rpm = f.rpmBack(f.rpm(rpmOk ? i.engine : 0));
        const yawOk = num(i.yaw) && Math.abs(i.yaw) <= 164;
        const yaw = f.yawBack(f.yaw(yawOk ? i.yaw : 0));
        // how far the car has turned in the bend it is in; starts again when the turning direction changes or ends
        const yawSign = yaw >= 0, yawStill = Math.abs(yaw) <= 0.01;
        if (yawSign !== s.yawSign || yawStill !== s.yawStill) s.heading = 0; else s.heading += yaw * DT;
        s.yawSign = yawSign; s.yawStill = yawStill;
        const headingSign = s.heading >= 0, turned = headingSign !== s.headingSign;
        s.headingSign = headingSign;
        const pedalOk = num(i.pedal);
        const pedalRaw = pedalOk ? Math.max(0, Math.min(1, i.pedal)) : 0;
        const pedal = f.pedalBack(f.pedal(pedalRaw));
        const hard = Math.max(0, Math.min(500, ax)) > table('accelNormal', v) + 0.5;   // pulling harder than ordinary for this speed
        const hardEdge = e.hard(hard);
        const steerOk = num(i.steer) && Math.abs(i.steer) <= 1441;
        const steer = steerOk ? i.steer * Math.PI / 180 : 0;
        const lead = i.ahead && num(i.ahead.distance) ? i.ahead : null;
        const indicator = i.indicator === 1 || i.indicator === 2;
        const sport = i.sportProgram === true;
        const road = num(i.road) ? i.road : null;
        const roadAllowed = road === null || NO_ZONE.indexOf(road) < 0;
        const sportLevel = this.level[SPORT] / 100;

        // ---- the low-speed zone: at or below 60 km/h in a built-up area or on a town street; left above 70 km/h
        const a = i.builtUp === true, b = road !== null && road > 0 && road < 10;
        const fast = vOk && v >= 19.444;
        const mapKnown = road !== null || i.builtUp === true || i.builtUp === false;
        if (mapKnown) {
            if (s.zone) { if ((s.a && !a) || (s.b && !b && !a) || (fast && !s.fast)) s.zone = false; }
            else if (v <= 16.667 && moving && vOk && roadAllowed && (a || b)) s.zone = true;
            s.a = a; s.b = b;
        }
        if (!vOk) s.zone = false;
        s.fast = fast;
        const zone = s.zone, zoneIn = zone && !s.zoneBefore, zoneOut = !zone && s.zoneBefore;
        s.zoneBefore = zone;

        // ---- the rules
        const fire = {};
        const followLimit = table('follow', v);
        const c01 = moving && vOk && lead && axOk && road !== null && lead.distance > 3 && lead.distance <= followLimit &&
            !(ax > 1.0) && !indicator && NO_FOLLOW.indexOf(road) < 0 && !sport && sportLevel < 0.9;
        s.n01 = c01 ? s.n01 + 1 : 0;
        fire.c01 = e.c01(s.n01 >= cycles(7)) && !zone;

        fire.c03 = !zone && vOk && ayOk && latPeak && lat > table('lateralSport', v) * 1.05;
        fire.c04 = totalPeak && moving && vOk && axOk && ayOk && (total + 0.35) < low;
        fire.c05 = !zone && totalPeak && moving && vOk && axOk && ayOk && (total + 0.35) > high;

        const leadSpeed = lead && num(lead.speed) ? lead.speed : null;
        const closing = leadSpeed === null ? 0 : v - leadSpeed;
        const c06 = lead && leadSpeed !== null && lead.distance > 3 && lead.distance <= followLimit && indicator && vOk && v > 16.667 &&
            leadSpeed > 16.667 && axOk && ax > 1.0 && roadAllowed &&
            ((closing > 1.0) || (Math.abs(closing) <= 1.0 && ax - (num(lead.accel) ? lead.accel : 0) > 1.5));
        fire.c06 = e.c06(c06) && !zone;

        if (vOk && pedalOk && pedal > table('pedal', v) * 1.05) s.n07 = cycles(3); else if (s.n07 > 0) s.n07--;
        fire.c07 = hardEdge && s.n07 > 0;

        if (e.sport(sport)) s.n08 = cycles(7); else if (s.n08 > 0) s.n08--;
        fire.c08 = e.c08(pedalOk && pedalRaw > 0.3 && sport && s.n08 > 0);

        const lim = num(i.limit) ? i.limit : null;
        s.n09 = vOk && lim !== null && lim > 23.611 && v > lim * 1.25 && pedalOk && pedal > 0.3 ? s.n09 + 1 : 0;
        fire.c09 = e.c09(s.n09 >= cycles(3)) && !zone;

        const calm = this.state === 1 && sportLevel <= 0.9 && vOk && axOk && ayOk && moving &&
            total <= (Math.abs(angle) <= Math.PI / 4 ? 0.5 : 1.2) + 0.7;
        s.n12 = calm ? s.n12 + 1 : 0;
        fire.c12 = s.n12 >= cycles(10);
        if (fire.c12) s.n12 = 0;

        s.n13 = pedalOk && pedalRaw >= (v >= 25 || sport ? 1.0 : 0.9999) ? s.n13 + 1 : 0;
        if (s.r13 > 0) s.r13--;
        fire.c13 = s.n13 >= cycles(0.25) && s.r13 === 0;
        if (fire.c13) s.r13 = cycles(10);

        const flat = Math.abs(s.heading) <= 0.01, lowLat = lat < table('lateralLow', v), inBend = curve > 0.003333;   // tighter than 300 m
        if (s.l14 && (flat !== s.flat14 || turned || !lowLat)) s.l14 = false;
        if (latPeak && inBend && moving && lowLat) { s.l14 = true; s.flat14 = flat; }
        fire.c14 = e.c14(vOk && ayOk && yawOk && lowLat && s.l14 && inBend && moving && Math.abs(s.heading) > 0.2 && sportLevel < 0.9);

        const coasting = vOk && axOk && ayOk && pedalOk && pedalRaw <= 0.001 && i.brake === false && i.forward === true && moving &&
            sportLevel <= 0.9 && (total + 0.35) < low;
        s.n15 = coasting ? s.n15 + 1 : 0;
        fire.c15 = e.c15(s.n15 >= cycles(5));

        if (steerOk && Math.abs(steer) > 0.349) s.big18 = true;
        const side = steer >= 0;
        if (steerOk && side !== s.side18) {
            if (s.big18) s.count18 = Math.min(10, s.count18 + 1);
            s.big18 = false; s.n18 = 0; s.side18 = side;
        } else if (++s.n18 > cycles(2)) { s.count18 = 0; s.n18 = cycles(2); }
        fire.c18 = e.c18(s.count18 > 4) && moving && vOk && steerOk;

        fire.c20 = zoneOut;
        fire.c21 = zoneIn && roadAllowed && vOk;
        // a brake signal that is not there is taken as "braking": nothing else slows a car this hard
        fire.c22 = e.c22(vOk && axOk && moving && ax <= -0.1 && Math.abs(ax) > (table('brake', v) - 0.1) * 1.05 && i.brake !== false);
        fire.c23 = e.c23(i.cruise === true);

        if (vOk && rpmOk && pedalOk && v > 7 && pedal >= 0.5 && rpm > (50 + table('engine', v)) * 1.05) s.n25 = cycles(3); else if (s.n25 > 0) s.n25--;
        fire.c25 = hardEdge && s.n25 > 0;

        // ---- counting the votes
        const sum = [0, 0, 0];
        let leaving = 0;                          // the Comfort vote for leaving the zone is counted as Comfort even inside it
        for (let k = 0; k < RULES.length; k++) {
            const r = RULES[k];
            if (r.off || !fire[r.id]) continue;
            this.count[r.id]++; s.lastRule = r.id;
            this.recent.unshift({ id: r.id, cycle: this.cycle });
            if (this.recent.length > 12) this.recent.pop();
            if (r.id === 'c20') { if (sportLevel < 0.85) leaving += r.w[COMFORT]; }
            else sum[COMFORT] += r.w[COMFORT];
            sum[SOFT] += r.w[SOFT]; sum[SPORT] += r.w[SPORT];
        }
        if (zone) { sum[SOFT] += sum[COMFORT]; sum[COMFORT] = 0; }   // in the zone a Comfort vote goes to the soft state
        sum[COMFORT] += leaving;
        if (i.parked === true) { this.level = [0, 0, 0]; this.target = 2; s.sole = -1; }
        else {
            for (let c = 0; c < 3; c++) {
                if (sum[c] < 0) this.level[c] = 0;                   // a vote against empties the count at once
                else if (sum[c] > 0) this.level[c] = Math.min(100, this.level[c] + Math.min(sum[c], 100));
                if (sum[c] > 0) this.idle[c] = 0;
                else if (++this.idle[c] > cycles(1)) this.level[c] = Math.max(0, this.level[c] - 1);   // after a second without votes it drains
            }
            const top = Math.max(this.level[0], this.level[1], this.level[2]);
            const full = [0, 1, 2].filter(c => this.level[c] >= 100 && this.level[c] >= top);
            const sole = full.length === 1 ? full[0] : -1;
            if (sole >= 0 && sole !== s.sole) { this.target = STATE[sole]; this.targetBy = s.lastRule; }
            s.sole = sole;
        }
        // ---- the state that is sent out: held for 5 s after a change, and while the car is cornering
        const cornering = vOk && ayOk && lat > 0.367 * table('lateralSport', v);
        if (s.freeze > 0) s.freeze--;
        this.hold = i.parked === true ? 'parked' : s.freeze > 0 ? 'just changed' : cornering ? 'cornering' : '';
        if (i.parked === true) this.state = 2;
        else if (!this.hold && this.state !== this.target) {
            this.state = this.target; s.freeze = cycles(5);
            this.changes.unshift({ state: this.state, cycle: this.cycle, by: this.targetBy || '' });
            if (this.changes.length > 8) this.changes.pop();
        }
        this.view = { speed: vOk ? v : null, long: ax, lat: lat, total: total, low: low, high: high, sportLat: table('lateralSport', v) * 1.05,
            pedal: pedalOk ? pedal : null, pedalStrong: table('pedal', v) * 1.05, hard: hard, zone: zone, curve: curve, engine: rpmOk ? rpm : null };
        return this.state;
    }
}
// For each rule: 'off' (switched off in the car), 'no source' (an input no app can get), 'waiting' (an input
// that is not arriving just now) or 'running'. have = { input: 'live' | 'stale' | 'none' }.
function ruleStatus(have) {
    const out = {};
    RULES.forEach(r => {
        if (r.off) { out[r.id] = { status: 'off', missing: [] }; return; }
        const none = r.needs.filter(n => have[n] === 'none' || have[n] === undefined), stale = r.needs.filter(n => have[n] === 'stale');
        out[r.id] = { status: none.length ? 'no source' : stale.length ? 'waiting' : 'running', missing: none.concat(stale) };
    });
    return out;
}
module.exports = { Engine, RULES, ruleStatus, STATE_NAME, DT, COMFORT, SOFT, SPORT };
