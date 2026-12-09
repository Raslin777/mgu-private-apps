'use strict';
// The speed-dependent limits the Adaptive rules compare against. Speeds are in metres a second,
// accelerations in m/s2. The numbers were worked out by analysis of the chassis control unit's
// behaviour; no file of the car's software is part of this app.

// Straight-line interpolation between the points of a table, held at the first and last value outside it.
function interp(xs, ys, x) {
    if (!(x > xs[0])) return ys[0];
    const last = xs.length - 1;
    if (x >= xs[last]) return ys[last];
    let i = 1;
    while (x > xs[i]) i++;
    return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
}
const PI = Math.PI;
const SPEED_A = [10, 20, 30, 50, 70];
const SPEED_B = [10, 15, 20, 25, 30, 70];
const ANGLE = [-PI, -0.75 * PI, -0.5 * PI, -0.25 * PI, 0, 0.25 * PI, 0.5 * PI, 0.75 * PI, PI];
const TABLE = {
    brake: [SPEED_A, [5.52, 5.1, 4.72, 3.92, 3.42]],                      // hard braking
    lateralSport: [SPEED_B, [6, 6, 5.89, 5.796, 5.479, 2.35]],            // a sporty bend
    lateralLow: [SPEED_B, [2.496, 2.16, 1.68, 1.44, 1.325, 1.152]],       // a gentle bend
    lateralBend: [SPEED_B, [4.3, 4.0, 3.7, 3.396, 3.079, 1.2]],           // a bend on the map (not used: no source)
    follow: [[8.333, 16.667, 27.778, 55.556], [15, 30, 50, 100]],         // following distance, metres
    pedal: [[10, 30, 50, 70, 100], [0.68, 0.81, 0.912, 0.929, 0.949]],    // a strong pedal
    accelSlow: [ANGLE, [4.9, 4.1, 4.9, 4.6, 3.0, 4.6, 4.9, 4.1, 4.9]],    // total acceleration by direction, low speed
    accelFast: [ANGLE, [1.4625, 1.312, 1.2, 1.6, 0.9675, 1.6, 1.2, 1.312, 1.4625]],   // ... and high speed
    blend: [[10, 15, 20, 30, 40, 70], [1.0, 0.7961, 0.68, 0.57, 0.52, 0.0]],          // share of the low-speed table
    engine: [[5, 10, 20, 30, 35], [356.434, 339.419, 332.613, 339.419, 349.628]],     // engine speed, rad/s
    accelNormal: [[5, 10, 20, 25, 30, 70], [2.981, 2.435, 1.675, 1.295, 1.113, 0.95]] // ordinary acceleration
};
function table(name, x) { return interp(TABLE[name][0], TABLE[name][1], x); }
// The limit for the total acceleration in the direction it points (0 = speeding up, half a turn = braking).
function accelLimit(v, angle) {
    const w = table('blend', v);
    return 1.05 * (w * table('accelSlow', angle) + (1 - w) * table('accelFast', angle));
}
module.exports = { interp, table, accelLimit, TABLE };
