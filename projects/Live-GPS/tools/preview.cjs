'use strict';
// Pictures of the whole pages, drawn on the PC with the app kit's own canvas: preview/*.png. The map and the alerts
// are the simulated drive's; the pages for typing use the made-up world of the tests. The row of tabs above the page
// is the kit's and is not in these pictures (tools/try.cjs shows all of it).
const path = require('path');
const root = path.join(__dirname, '..'), app = path.join(root, 'apps', 'live_gps');
const { shot, Recorder, FULL, SMALL } = require('./shot.cjs');
const { Pages, TABS } = require(path.join(app, 'pages'));
const { make } = require(path.join(root, 'tests', 'fake-world.cjs'));
const { keysFor } = require(path.join(root, 'tests', 'typing.cjs'));

const out = path.join(root, 'preview'), only = process.argv.slice(2);
const blank = (pages, area) => (now) => { const cv = new Recorder(1600, 520); cv.own = area === FULL; pages.draw(cv, area, now, 250, true); };
function picture(name, w, pages, area, soft) {
  if (only.length && !only.some(o => name.indexOf(o) >= 0)) return;
  const t0 = process.hrtime();
  let took = 0;
  const r = shot(path.join(out, name + '.png'), area || FULL, (cv) => { pages.draw(cv, area || FULL, w.t.now, 33, !soft); const d = process.hrtime(t0); took = d[0] * 1e3 + d[1] / 1e6; });
  console.log(name + ': ' + Math.round(r.words().length * 4 / 1024) + ' KB of drawing commands, ' + took.toFixed(1) + ' ms');
}
const press = (pages, now, key) => {
  const cv = new Recorder(1600, 520);
  cv.own = true;
  pages.draw(cv, FULL, now, 33, true);
  const t = cv.targets.filter(q => q.key === key)[0];
  if (!t) throw new Error('nothing named ' + key + ': ' + cv.targets.map(q => q.key).join(' '));
  t.run();
};
const type = (pages, now, kind, text) => keysFor(kind, text).forEach(k => press(pages, now, k));

(async () => {
  // the simulated drive
  const d = make({ settings: { simulate: true } }), pages = new Pages(d.world), go = async (s, area) => d.run(s * 1000, blank(pages, area || FULL));
  await go(6);
  picture('map-1-freeway', d, pages);
  await go(50);
  picture('map-2-freeway-later', d, pages);
  pages.open(1); await go(0.5); picture('alerts-1', d, pages);
  pages.open(2); await go(0.5); picture('goto-1-on-the-way', d, pages);
  pages.open(0);
  const to = (part) => { d.world.demo.s = d.world.demo.line.length * part; d.world.zoom.auto = true; };
  to(0.36); await go(8); picture('map-3-accident-ahead', d, pages);
  to(0.72); await go(10); picture('map-4-downtown', d, pages);
  d.world.choose('demo8'); await go(0.5); picture('map-5-one-chosen', d, pages); d.world.choose(null);
  // one picked in the list: further off than the map shows by itself, and one that lies behind the car
  const far = d.world.items.slice().sort((a, b) => b.metres - a.metres), side = o => { const a = d.world.alerts.filter(q => q.id === o.id)[0], c = d.world.car; return (a.at2[0] - c.at[0]) * c.sin + (a.at2[1] - c.at[1]) * c.cos; };
  const ahead = far.filter(o => side(o) > 900)[0], back = far.filter(o => side(o) < -300)[0];
  if (ahead) { d.world.choose(ahead.id); await go(3); picture('map-11-picked-far-off', d, pages); }
  if (back) { d.world.choose(back.id); await go(3); picture('map-12-picked-behind', d, pages); }
  d.world.choose(null); await go(2);
  d.settings.view = 'flat'; await go(3); picture('map-6-from-above', d, pages);
  d.settings.view = 'north'; await go(3); picture('map-7-north-up', d, pages);
  d.settings.view = 'tilt'; d.settings.units = 'km'; await go(3); picture('map-8-small-area', d, pages, SMALL);
  picture('map-9-drawn-by-the-app', d, pages, SMALL, true);
  d.world.endTrip(); to(0.86); await go(8); picture('map-10-no-route', d, pages);

  // the pages for typing, and the map before anything is known
  let lost = true, offline = false;
  const k = make({ lost: () => lost, offline: () => offline }), p = new Pages(k.world), wait = s => k.run(s * 1000, blank(p, FULL));
  await wait(1);
  picture('start-1-no-position', k, p);
  p.open(3); await wait(0.5); picture('key-1-empty', k, p);
  type(p, k.t.now, 'key', 'ak_ExampleOnly012');
  picture('key-2-typing', k, p);
  press(p, k.t.now, 'main');
  picture('key-3-trying', k, p);
  lost = false;
  await wait(3); picture('key-4-works', k, p);
  p.open(2); await wait(0.5); picture('goto-2-empty', k, p);
  type(p, k.t.now, 'place', 'library'); picture('goto-3-typed', k, p);
  press(p, k.t.now, 'main'); await wait(2); picture('goto-4-found', k, p);
  k.car.kmh = 60; await wait(4); picture('goto-5-driving', k, p); p.open(3); await wait(0.5); picture('key-5-driving', k, p);
  p.open(0); await wait(5); picture('start-2-invented-town', k, p);
  offline = true; await wait(20); picture('start-3-offline', k, p);
  console.log(TABS.length + ' pages, pictures in ' + out);
})().catch((e) => { console.error(e); process.exit(1); });
