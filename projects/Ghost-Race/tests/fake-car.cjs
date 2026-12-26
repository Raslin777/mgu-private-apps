'use strict';
// The app's state with a clock and a car that the test drives, and no internet unless the test brings one.
const path = require('path');
const { folder } = require('./temp.cjs');
const app = path.join(__dirname, '..', 'apps', 'ghost_race');
const { World } = require(path.join(app, 'world'));
const { Online } = require(path.join(app, 'online'));
const { Pages } = require(path.join(app, 'pages'));

function fakeCar(opts) {
  const o = opts || {}, t = o.t || { now: 1.8e12 }, settings = Object.assign({}, o.settings), dataDir = o.dataDir || folder('race'), subs = [];
  const online = new Online({ dataDir, version: '0.2.0', now: () => t.now, get: o.get || (() => { throw new Error('no internet here'); }), readLease: () => (o.get ? { dns: ['1.1.1.1'] } : null) });
  const log = { lines: [], warn(s) { this.lines.push(s); }, info() {} };
  const world = new World({ dataDir, appDir: app, version: '0.2.0', now: () => t.now, wall: () => t.now, random: o.random || (() => 0.5), get: k => settings[k], online, log, unit: o.unit,
    signals: { watch: (i, n, h) => { subs.push(h); return Promise.resolve({ shutdown() {} }); } } });
  if (o.safe !== false) world.store.data.safe = true;
  world.open();
  const pages = new Pages(world);
  const speed = kmh => subs.forEach(h => h.statusCarSpeed2({ speedVehicleCentreOfGravity: Math.round(kmh / 0.015625) }));
  // Lets time pass: the car sends its speed ten times a second while f(seconds) says one, and only when it changes.
  let sent = null;
  const run = (ms, f, show) => {
    for (let i = 0; i < ms; i += 50) {
      t.now += 50;
      if (show !== false && world.store.data.safe && pages.page === 0) world.arm(t.now);
      if (f && i % 100 === 0) { const v = f(i / 1000); if (v !== null && v !== sent) { sent = v; speed(v); } }
      world.tick();
    }
  };
  // A car: seconds after it starts, km/h. power: how quick; 1 does 0-60 in about 4.6 s.
  const launch = power => s => Math.max(0, 285 * (1 - Math.exp(-s * power / 11.6)));
  return { world, pages, t, settings, speed, run, launch, dataDir, log, online };
}
module.exports = { fakeCar };
