'use strict';
// How the app says things: the four races, times, and what a rival is.
const RACES = { sixty: '0-60 mph', eighth: '1/8 mile', quarter: '1/4 mile', roll: '60-130 mph' };
const ORDER = ['sixty', 'eighth', 'quarter', 'roll'];
const GEARS = { A: 'automatic', D: 'dual clutch', CVT: 'CVT', EV: 'one speed', M: 'manual' };
const DRIVES = { F: 'FWD', R: 'RWD', A: 'AWD' };
const number = v => typeof v === 'number' && isFinite(v);
const sec = s => (number(s) ? s.toFixed(2) : '-');
// Ahead is +, behind is -; hundredths, and no sign on a tie.
const gap = s => (!number(s) ? '-' : Math.abs(s) < 0.005 ? '0.00' : (s > 0 ? '+' : '-') + Math.abs(s).toFixed(2));
const many = n => String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+$)/g, ',');
function ago(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ago' : Math.floor(m / 1440) + (m < 2880 ? ' day ago' : ' days ago');
}
const about = car => [car.years, car.hp + ' hp', (car.gears > 1 && car.gearbox !== 'CVT' ? car.gears + '-speed ' : '') + GEARS[car.gearbox], DRIVES[car.drive], car.power].join('  ·  ');
module.exports = { RACES, ORDER, GEARS, DRIVES, number, sec, gap, many, ago, about };
