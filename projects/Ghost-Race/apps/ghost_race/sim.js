'use strict';
// Made by tools/sync.cjs from the race repo's tools/stock/sim.mjs. Change it there.
// How a stock car accelerates, worked out from its EPA test data: power, test weight (car and driver) and the drag measured
// on it. A launch limited by grip runs over into a pull limited by power. The numbers in FIT come from fit.mjs, which sets
// them so that the model agrees with published tests as well as it can.
const LB = 0.45359237, LBF = 4.4482216, MPH = 0.44704, G = 9.80665, HP = 745.7;
const MOST = 1.4 * G;         // more than this no street tire takes

/** The road's and the air's pull on the car in newtons at v m/s, from EPA's three coefficients (lbf, mph). */
function drag(car, v) {
  const w = car.etw / 4000, truck = car.etw > 5200;
  const [a, b, c] = car.road || [42 * w, 0.1, truck ? 0.034 : 0.02], mph = v / MPH;
  return Math.max(0, a + b * mph + c * mph * mph) * LBF;
}

/** [[ms, km/h], ...] from a standstill, ten a second, until past the quarter mile and 130 mph, or as far as it goes. */
function simulate(car, fit, seconds = 60) {
  const m = car.etw * LB, load = car.hp / car.etw;
  const p = car.hp * HP * fit.k[car.trans] * (fit.brand[car.brand] || 1) * (car.kind === 'T' ? fit.truck : 1) * (car.kp || 1)
    * (car.gears > 1 && car.trans !== 'EV' && car.trans !== 'CVT' ? 1 + fit.gear * (Math.min(car.gears, 10) - 7) / 7 : 1);
  const grip = Math.min(MOST, (car.kg || 1) * (car.kind === 'T' ? fit.truckGrip : 1) * fit.mu[car.drive === 'R' && car.mid ? 'M' : car.drive] * G * Math.pow(load / 0.08, fit.q[car.trans === 'EV' ? 'EV' : car.drive === 'A' ? 'AWD' : 'ICE']));
  const trace = [[0, 0]], dt = 0.01;
  let v = 0, x = 0, t60 = null;
  for (let i = 1; i <= seconds * 100; i++) {
    const fade = car.trans === 'EV' ? 1 - fit.fade * Math.max(0, v / MPH - 60) / 70 : 1;
    const pull = p * fade / (m * fit.inertia * Math.max(v, 0.5));
    const a = Math.pow(Math.pow(grip, -fit.n) + Math.pow(pull, -fit.n), -1 / fit.n) - drag(car, v) / m;
    if (a < 0.02) break;
    x += v * dt + a * dt * dt / 2; v += a * dt;
    if (i % 10 === 0) trace.push([i * 10, Math.round(v * 36) / 10]);
    if (x > 403.5 && v > 130.5 * MPH && i % 10 === 0) break;
    if (x > 403.5 && i > 4500) break;
  }
  return trace;
}
module.exports = { drag, simulate };
