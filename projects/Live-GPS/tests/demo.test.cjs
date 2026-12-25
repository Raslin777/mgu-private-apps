'use strict';
// The simulated drive: it runs without asking anybody for anything, reaches its end and starts over.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { Demo } = require(path.join(app, 'demo'));
const geo = require(path.join(app, 'geo'));
const { make, KEY } = require('./fake-world.cjs');

test('the car drives the whole way at a believable speed, turns with the road and starts over', () => {
  let now = 1000, last = null, metres = 0, turned = 0, fastest = 0;
  const demo = new Demo(now);
  assert.ok(demo.ways.length > 2000 && demo.line.length > 5000);
  while (!demo.again && now < 3600000) {
    now += 250;
    const p = demo.step(now), place = [p.lon, p.lat];
    if (last) {
      const d = geo.apart(last.place, place);
      if (!demo.again) {
        assert.ok(d < 12, 'a jump of ' + d + ' m');
        metres += d;
        if (d > 1) {
          const way = Math.atan2((place[1] - last.place[1]) * geo.NORTH, (place[0] - last.place[0]) * geo.EAST * Math.cos(place[1] * Math.PI / 180));
          if (Math.cos(way - p.heading) < 0.3) turned++;
        }
      }
    }
    fastest = Math.max(fastest, demo.kmh);
    last = { place };
  }
  assert.ok(demo.again, 'it starts over');
  assert.ok(Math.abs(metres - demo.line.length) < 40, metres + ' m of ' + demo.line.length);
  assert.ok(fastest > 60 && fastest < 100, 'fastest ' + fastest);
  assert.ok(turned < 12, turned + ' positions do not head along the road');
  assert.ok(now > 240000 && now < 1500000, 'the drive takes ' + now / 1000 + ' s');
});

test('in the app: roads, reports, route and traffic without one request, and an end', async () => {
  const w = make({ settings: { simulate: true } });
  w.useKey();
  await w.run(30000);
  const hud = w.world.hud(w.t.now);
  assert.strictEqual(w.asked.length, 0);
  assert.strictEqual(hud.demo, true);
  assert.strictEqual(hud.trip.state, 'on');
  assert.ok(hud.next && hud.next.metres > 0 && hud.next.on === 'route', JSON.stringify(hud.next));
  assert.ok(hud.street && (hud.street.name || hud.street.ref));
  assert.ok(w.last.scene.roads.length > 50 && w.last.scene.jams.length === 5);
  // there are some for the other side of the road too, and they are drawn as such
  assert.ok(w.world.items.some(i => i.on === 'other' && i.metres > 0) && w.last.scene.alerts.some(a => a.other) && w.last.scene.alerts.some(a => !a.other));
  // a search or another place gets an answer: not during the simulated drive
  w.world.search('library');
  await w.run(1000);
  assert.strictEqual(w.world.look.state, 'failed');
  assert.match(w.world.look.text, /simulated/i);
  w.world.go({ name: 'Library', address: '', place: [-87.63, 41.88] });
  await w.run(1000);
  assert.strictEqual(w.world.hud(w.t.now).trip.state, 'failed');
  w.world.endTrip();
  assert.strictEqual(w.asked.length, 0);
  // at the end the route starts over with the car
  w.world.demo.s = w.world.demo.line.length - 30;
  await w.run(20000);
  assert.strictEqual(w.world.hud(w.t.now).trip.state, 'on');
  assert.ok(w.world.demo.s < 1000);
  // only the key can be tried, and that says nothing of where the car is
  w.world.testKey();
  await w.run(2000);
  assert.strictEqual(w.asked.length, 1);
  assert.strictEqual(w.world.keyState, 'works');
  assert.strictEqual(w.asked[0].headers['x-api-key'], KEY);
  assert.ok(w.world.alerts.every(a => /^demo/.test(a.id)), 'its answer is not on the invented map');
  assert.ok(!/50\.0/.test(w.asked[0].url), 'the car\'s place is not in it');
});

test('switched off, the real map comes back; switched on, nothing of it stays', async () => {
  const w = make();
  w.useKey();
  await w.run(40000);
  assert.strictEqual(w.world.items.length, 3);
  const before = w.asked.length;
  w.settings.simulate = true;
  await w.run(40000);
  assert.strictEqual(w.asked.length, before);
  assert.ok(w.world.items.every(i => /^demo/.test(i.id)));
  w.settings.simulate = false;
  await w.run(1000);
  assert.strictEqual(w.world.trip, null);
  assert.strictEqual(w.world.demo, null);
  await w.run(90000);
  assert.ok(w.world.items.some(i => i.id === 'a1'));
  assert.ok(w.world.items.every(i => !/^demo/.test(i.id)));
});

test('when the real car drives off, typing is locked and the simulated drive ends', async () => {
  const w = make({ settings: { simulate: true } });
  w.useKey();
  await w.run(10000);
  assert.ok(w.world.demo.kmh > 30, 'the simulated car drives');
  assert.strictEqual(w.world.keyInfo(w.t.now).typing, true, 'the real one does not');
  // one wrong speed changes nothing for good
  w.car.kmh = 50;
  await w.run(2000);
  assert.strictEqual(w.world.keyInfo(w.t.now).typing, false);
  assert.strictEqual(w.world.goInfo(w.t.now).typing, false);
  w.car.kmh = 0;
  await w.run(6000);
  assert.strictEqual(w.settings.simulate, true);
  assert.strictEqual(w.world.keyInfo(w.t.now).typing, true);
  w.car.kmh = 50;
  await w.run(8000);
  assert.strictEqual(w.settings.simulate, false);
  assert.strictEqual(w.world.demo, null);
  assert.strictEqual(w.world.hud(w.t.now).demo, false);
  await w.run(90000);
  assert.ok(w.world.items.length && w.world.items.every(i => !/^demo/.test(i.id)), 'the real reports are there');
  assert.strictEqual(Math.round(w.world.hud(w.t.now).kmh), 50);
});
