'use strict';
// Race nights from the first press to the crown: the app's own pages against the relay's own code.
const test = require('node:test');
const assert = require('node:assert');
const { fakeCar } = require('./fake-car.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const { relay, missing } = require('./relay-stand-in.cjs');
const N = require('../apps/ghost_race/nights');
const FULL = { x: 11, y: 25, w: 1577, h: 545 }, SMALL = { x: 0, y: 38, w: 1600, h: 482 }, HOUR = 3600000;
const pause = ms => new Promise(done => setTimeout(done, ms)), known = [];
// Until every car has the answers it waits for, however busy this computer is.
const waits = c => c.world.nights.busy || Object.keys(c.world.nights.asked).length || c.world.rivalBusy;
const soon = async () => { await pause(2); for (let i = 0; i < 1000 && known.some(waits); i++) await pause(3); await pause(1); };
function look(c, own) {
  const cv = stubCanvas(own), area = own === false ? SMALL : FULL, put = cv.target, at = new Map(); cv.target = (x, y, w, h, run, key, r) => { at.set(key, cv.calls.length); return put(x, y, w, h, run, key, r); };
  c.pages.draw(cv, area, c.t.now);
  // Nothing that is drawn later lies over something to press.
  cv.targets.forEach(t => cv.calls.slice(at.get(t.key)).forEach((q) => { if ((q[0] === 'roundRect' || q[0] === 'fillRect') && q[1] <= t.x + 2 && q[2] <= t.y + 2 && q[1] + q[3] >= t.x + t.w - 2 && q[2] + q[4] >= t.y + t.h - 2) assert.fail(t.key + ' is covered by ' + q); }));
  cv.targets.forEach((t) => { assert.ok(t.x >= area.x - 1 && t.y >= area.y - 1 && t.x + t.w <= area.x + area.w + 1 && t.y + t.h <= area.y + area.h + 9, t.key + ' lies outside: ' + [t.x, t.y, t.w, t.h]); assert.ok(t.w >= 44 && t.h >= 40, t.key + ' is too small to press: ' + t.w + 'x' + t.h); });
  cv.targets.forEach((a, i) => cv.targets.slice(i + 1).forEach((b) => assert.ok(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 2 || Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) < 2, a.key + ' lies on ' + b.key)));
  return cv;
}
const both = (c) => { look(c, false); return look(c, true); };
const keys = c => look(c, true).targets.map(t => t.key);
const has = (c, key) => keys(c).indexOf(key) >= 0;
const press = (c, key) => { const t = look(c, true).targets.filter(q => (key instanceof RegExp ? key.test(q.key) : q.key === key))[0]; assert.ok(t, 'nothing named ' + key + ': ' + keys(c).join(' ')); t.run(); };
const says = (c, re) => { const cv = both(c); assert.ok(cv.texts.some(t => re.test(t.text)), re + ' not in: ' + cv.texts.map(t => t.text).join(' | ')); };
const silent = (c, re) => { const cv = both(c); assert.ok(!cv.texts.some(t => re.test(t.text)), re + ' is in: ' + cv.texts.map(t => t.text).join(' | ')); };
const typed = (c, code) => code.split('').forEach(ch => press(c, 'p:' + ch));
// Some drivers with one relay and one clock; the relay's is five minutes ahead of the cars'.
async function meet(n, more) {
  const t = { now: Date.parse('2026-12-26T23:00:00Z') }, net = await relay(() => t.now + 300000), cars = [];
  for (let i = 0; i < n; i++) {
    const c = fakeCar({ t, get: net.get }), w = c.world; w.store.set('car', { model: 'BMW M' + (i + 2), class: 'stock' });
    await new Promise(done => w.takeName('Driver ' + String.fromCharCode(65 + i), (r) => { assert.ok(r.ok, r.why); done(); }));
    cars.push(c); known.push(c);
  }
  // Lets the page of a car show for a while and the answers come.
  const wait = async (c, ms) => { c.run(ms || 200); both(c); c.run(100); await soon(); c.run(50); };
  // A run of about the quickness, kept by the app, and what the slip shows then.
  const drive = async (c, power) => { if (c.pages.page !== 0) c.pages.open(0); if (c.world.race.state === 'done') c.world.again(); const go = c.launch(power); c.run(1500, () => 0); c.run(20000, s => (s < 18 ? go(s) : 0)); assert.strictEqual(c.world.race.state, 'done', 'the race is over'); await soon(); };
  const count = async (c) => { press(c, 'night'); both(c); press(c, 'yes'); await soon(); c.run(100); await soon(); };
  const make = async (c, set) => { c.pages.open(1); await wait(c); press(c, 'new'); await wait(c); (set || []).forEach(k => press(c, k)); both(c); press(c, 'go'); await soon(); await wait(c); assert.ok(c.world.nights.night, 'the night is there: ' + (c.world.note && c.world.note.text)); return c.world.nights.night.code; };
  const joins = async (c, code) => { c.pages.open(0); c.pages.open(1); c.pages.all[1]._go('home'); await wait(c); press(c, 'code'); typed(c, code); await wait(c); press(c, 'join'); await soon(); await wait(c); assert.strictEqual(c.world.nights.night.in, true, c.world.note && c.world.note.text); };
  return Object.assign({ t, net, cars, wait, drive, count, make, joins }, more);
}

test('the best run tonight: made, shared, joined with the code, run, counted, won, and the crown', { skip: missing }, async () => {
  const m = await meet(2), [a, b] = m.cars;
  a.pages.open(1); await m.wait(a); says(a, /No race night is open/); says(a, /Nobody yet/); press(a, 'tab:mine'); await m.wait(a); says(a, /no race night yet/); press(a, 'hall'); await m.wait(a); says(a, /No champions yet/); press(a, 'leave');
  const code = await m.make(a, ['type:0', 'when:tonight']); assert.match(code, /^[2-9A-HJKMNP-Z]{6}$/);
  says(a, /Scan it with a phone/); says(a, new RegExp(code.slice(0, 3) + ' ' + code.slice(3))); says(a, /Driver A \(you\)/);
  press(a, 'leave'); says(a, /Your|In this night/); says(a, /Be the first/); assert.ok(has(a, 'race'));
  b.pages.open(1); await m.wait(b); silent(b, /Quarter Mile Night/);           // only who has the code can see it
  press(b, 'code'); typed(b, code.slice(0, 5)); press(b, 'p:<'); typed(b, code.slice(4)); await m.wait(b); says(b, /Found/); says(b, /Hosted by Driver A/);
  press(b, 'join'); await soon(); await m.wait(b); says(b, /Driver B \(you\)/);
  // the first run, against nobody
  press(a, 'race'); assert.strictEqual(a.pages.page, 0); await m.drive(a, 1); says(a, /Count it for Quarter Mile Night/);
  press(a, 'night'); says(a, /Count this run for the night\?/); says(a, /Everybody in it can see it/); press(a, 'no'); assert.ok(has(a, 'night'), 'a no leaves the run as it is'); assert.ok(!m.net.all.some(q => /nights\/run$/.test(q[0])), 'nothing went out');
  await m.count(a); says(a, /counts for Quarter Mile Night/); assert.ok(!has(a, 'night'), 'it counts once');
  // the second against that one
  await m.wait(b, 25000); press(b, 'race'); await soon(); assert.strictEqual(b.pages.page, 0); assert.strictEqual(b.world.rival.title, 'Driver A'); assert.strictEqual(b.world.rival.type, 'night');
  await m.drive(b, 1.1); await m.count(b); b.pages.open(1); await m.wait(b); says(b, /1st/); says(b, /You lead by/);
  a.pages.open(1); await m.wait(a, 25000); says(a, /2nd/); says(a, /To take 1st you need/);
  // a slower one changes nothing
  await m.drive(b, 0.8); await m.count(b); b.pages.open(1); await m.wait(b); says(b, /1st/);
  assert.match(await m.net.page(code), /Driver B/);
  press(a, 'share'); await m.wait(a); press(a, 'end'); assert.ok(a.world.nights.night.state === 'open', 'the first press only asks'); press(a, 'end'); await soon(); await m.wait(a); press(a, 'leave'); says(a, /Champion of/); says(a, /^Driver B$/); says(a, /crown stays beside the name/);
  await m.wait(b, 25000); says(b, /that is you/); press(b, 'all'); says(b, /OVER/); press(b, 'leave'); press(b, 'hall'); await m.wait(b); says(b, /Hall of Champions/); says(b, /Most crowns/);
  // the leaderboard knows, and so does the front page
  const id = Array.from(b.world.nights.crowns)[0]; assert.match(id, /^[0-9a-f]{16}$/); assert.strictEqual(a.world.nights.crowned(id), true);
  a.world.online.board = { v: 1, stock: { sixty: [], eighth: [], quarter: [{ id: 'a'.repeat(32), driver: id, name: 'Driver B', model: 'BMW M3', s: 12.1, entry: 1 }, { id: 'b'.repeat(32), driver: 'f'.repeat(16), name: 'Else', model: 'Supra', s: 12.4, entry: 2 }], roll: [] }, tuned: { sixty: [], eighth: [], quarter: [], roll: [] } }; a.world.stamp++;
  a.pages.open(4); await soon(); const quads = look(a, true).calls.filter(q => q[0] === 'quad').length; assert.strictEqual(quads, 3, 'one crown of three spikes, beside one name'); both(a);
  a.pages.open(1); a.pages.all[1]._go('home'); await m.wait(a); says(a, /^Driver B$/);
});

test('a bracket of four with three drivers and a stock car, until the final is won', { skip: missing }, async () => {
  const m = await meet(3), [a, b, c] = m.cars, code = await m.make(a, ['type:4', 'when:weekend']);
  says(a, /1 of 4, 3 spots go to stock cars/); await m.joins(b, code); await m.joins(c, code); a.pages.open(1); await m.wait(a, 25000); says(a, /3 of 4, one spot goes to a stock car/);
  for (const [x, p] of [[a, 1.2], [b, 1.1], [c, 1]]) { if (x.pages.page !== 0) x.pages.open(0); await m.drive(x, p); await m.count(x); }
  a.pages.open(1); await m.wait(a, 25000); press(a, 'draw'); press(a, 'draw'); await soon(); await m.wait(a); says(a, /SEMIFINALS/); says(a, /stock car/); says(a, /Your turn: 3 runs/);
  press(a, 'mine'); says(a, /Three runs, the best one counts/); says(a, /Beat it and you are through/); press(a, 'race'); assert.strictEqual(a.pages.page, 0); assert.strictEqual(a.world.rival.type, 'stock', 'the seeded first races the stock car');
  // a run from before the draw is not offered
  assert.strictEqual(a.world.nights.wants(a.world.store.data.runs[0]).length, 0);
  await m.drive(a, 1.4); says(a, /Count it for/); await m.count(a);
  // b against c
  b.pages.open(1); await m.wait(b, 25000); press(b, 'mine'); says(b, /No run yet/); press(b, 'race'); assert.strictEqual(b.pages.page, 0); assert.strictEqual(b.world.rival, null, 'nobody to race yet'); await m.drive(b, 1.1); await m.count(b);
  c.pages.open(1); await m.wait(c, 25000); press(c, 'mine'); press(c, 'race'); await soon(); assert.strictEqual(c.world.rival.title, 'Driver B', 'their best run drives beside'); 
  await m.drive(c, 1); await m.count(c); await m.drive(c, 1.02); await m.count(c); c.pages.open(1); await m.wait(c); says(c, /behind by/); says(c, /One run left/);
  await m.drive(c, 0.9); press(c, 'night'); says(c, /Runs left after this/); press(c, 'yes'); await soon(); await m.wait(c); await m.drive(c, 0.9); assert.ok(!has(c, 'night'), 'no runs left');
  // nothing can change any more in this round, so the final begins at once
  c.pages.open(1); await m.wait(c); says(c, /FINAL/); assert.strictEqual(c.world.nights.night.why, 'out'); assert.ok(!has(c, 'mine')); a.pages.open(1); await m.wait(a, 25000); let n = a.world.nights.night;
  assert.strictEqual(n.stage, 2, 'the final: ' + n.state); assert.strictEqual(n.why, ''); says(a, /Final/); await m.drive(a, 1.4); await m.count(a);
  a.pages.open(1); await m.wait(a); m.t.now += a.world.nights.left(a.world.nights.night) + 60000; await m.wait(a, 25000); n = a.world.nights.night; assert.strictEqual(n.state, 'done'); assert.strictEqual(n.champion.name, 'Driver A'); says(a, /How you won it/); says(a, /that is you/);
  press(a, 'all'); says(a, /See the champion/); press(a, 'champion'); press(a, 'again'); says(a, /New night/); assert.strictEqual(a.pages.all[1].form.size, 4);
});

test('closest to the own prediction: the time is said first, and a run from before it does not count', { skip: missing }, async () => {
  const m = await meet(2), [a, b] = m.cars, code = await m.make(a, ['type:0', 'rule:near', 'when:tonight']); press(a, 'leave');
  await m.joins(b, code);
  assert.ok(!has(a, 'race') || a.world.nights.night.call !== null); press(a, 'call'); says(a, /My 1\/4 mile will take/); assert.ok(!has(a, 'main'));
  typed(a, '13.505'); assert.strictEqual(a.pages.all[1].said, '13.50'); press(a, 'p:<'); typed(a, '1'); press(a, 'p:<'); press(a, 'p:<'); typed(a, '.'); assert.strictEqual(a.pages.all[1].said, '13.');
  a.speed(60); says(a, /parked/); assert.ok(!keys(a).some(k => /^p:/.test(k))); a.speed(0);
  await m.drive(b, 1); assert.ok(!has(b, 'night'), 'no time was said yet'); const s = b.world.last.result.quarter;
  b.pages.open(1); b.pages.all[1].see(code); await m.wait(b); press(b, 'call'); typed(b, (s - 0.05).toFixed(2)); press(b, 'main'); await soon(); await m.wait(b); says(b, /Your time: /);
  assert.strictEqual(b.world.nights.wants(b.world.last).length, 0, 'not the run from before'); await m.drive(b, 1); says(b, /Count it for/); press(b, 'night'); says(b, /You said/); press(b, 'yes'); await soon(); b.pages.open(1); await m.wait(b); says(b, /1st/); says(b, /\+0\.0\d/); assert.ok(!has(b, 'call'), 'after a run the time stays');
});

test('the host and the group: invited, taken out, the wrong kind of car, more time', { skip: missing }, async () => {
  const m = await meet(3), [a, b, c] = m.cars, idOf = async (x) => { x.world.nights.lists.open = null; const code = await m.make(x, ['type:0', 'when:tonight']); return [code, x.world.nights.night.drivers[0].id]; };
  const [own, id] = await idOf(b); assert.match(id, /^[0-9a-f]{16}$/); b.world.nights.act('end'); await soon();
  const g = a.world.groups.create(); a.world.groups.rename(g.id, 'M & Friends'); a.world.groups.put(g.id, { racer: id, name: 'Driver B' }, true);
  a.pages.open(1); await m.wait(a); press(a, 'new'); await m.wait(a); press(a, 'open:group'); both(a); press(a, 'g:' + g.id); says(a, /M & Friends gets an invitation/); press(a, 'type:8'); press(a, 'go'); await soon(); await m.wait(a); const code = a.world.nights.night.code; assert.strictEqual(a.world.nights.night.group, 'M Friends');
  b.pages.open(0); b.pages.open(1); b.pages.all[1]._go('home'); b.world.nights.lists.open = null; await m.wait(b); says(b, /INVITED/); press(b, 'n:' + code); await m.wait(b); press(b, 'join'); await soon(); await m.wait(b); says(b, /You are in|Leave this night/);
  c.world.store.set('car', { model: 'Golf', class: 'tuned' }); c.pages.open(1); await m.wait(c); silent(c, /INVITED/); press(c, 'code'); typed(c, code); await m.wait(c); says(c, /For stock cars only/); assert.ok(!has(c, 'join')); press(c, 'look'); await m.wait(c); assert.ok(!has(c, 'join'));
  c.world.nights.join(); await soon(); assert.ok(!c.world.nights.night.in); 
  await m.wait(a, 25000); const until = a.world.nights.night.until; press(a, 'day'); await soon(); await m.wait(a); assert.ok(a.world.nights.night.until > until, 'a day more');
  press(a, 'out:' + id); says(a, /Press again to take out/); assert.strictEqual(a.world.nights.night.racers, 2); press(a, 'out:' + id); await soon(); await m.wait(a); assert.strictEqual(a.world.nights.night.racers, 1);
  await m.wait(b, 25000); assert.strictEqual(b.world.nights.night.in, false); press(b, 'join'); await soon(); says(b, /host took you out/);
  // whoever joined can leave, with two presses
  press(a, 'leave'); const other = await m.make(a, ['type:4', 'when:tonight', 'open:all', 'cars:both']); c.pages.open(0); c.pages.open(1); c.pages.all[1]._go('home'); c.world.nights.lists.open = null; await m.wait(c); press(c, 'n:' + other); await m.wait(c); press(c, 'join'); await soon(); await m.wait(c); press(c, 'quit'); assert.ok(c.world.nights.night.in); press(c, 'quit'); await soon(); assert.ok(!c.world.nights.night.in);
});

test('all sizes of bracket, all rounds, with nobody, with some and with everybody in it, in both ways of drawing', { skip: missing }, async () => {
  const m = await meet(6), host = m.cars[0], won = [];
  for (const size of [4, 8, 16]) for (const rule of ['quick', 'near']) {
    const code = await m.make(host, ['type:' + size, 'rule:' + rule, 'when:tonight']), all = m.cars.slice(0, size === 4 ? 4 : 6);
    for (const x of all.slice(1)) { x.world.nights.open(code); await soon(); x.world.nights.join(); await soon(); }
    for (let stage = 0; stage < 6; stage++) {
      for (const [i, x] of all.entries()) {
        const N1 = x.world.nights, w = x.world; N1.open(code); await soon(); x.pages.page = 1; x.pages.all[1].see(code); both(x);
        ['share', 'mine', 'call'].forEach((k) => { if (has(x, k)) { press(x, k); both(x); press(x, 'leave'); } }); ['up', 'low', 'end'].forEach((h) => { x.pages.all[1].half = h; both(x); }); x.pages.all[1].half = '';
        if (N1.night.state !== 'open') continue;
        if (rule === 'near' && N1.night.in && !N1.night.locked && N1.night.call === null) { N1.act('predict', { s: 13 }); await soon(); }
        if (N1.night.why === '' && i % 3 !== 2) {
          if (N1.myMatch(N1.night) && has(x, 'mine')) press(x, 'mine');
          const trace = Array.from({ length: 200 }, (_, k) => [k * 100, Math.min(250, x.launch(1 + i / 20)(k / 10))]), run = { id: (size * 1e6 + stage * 1e4 + i * 100 + (rule === 'near' ? 7 : 3)).toString(16).padStart(32, '0'), at: w.wall() + 1000, car: { model: 'BMW M' + i, class: 'stock' }, result: { quarter: 12 }, trace, sent: null };
          m.t.now += 1000; w.store.data.runs.unshift(run); N1.count(run, N1.lists.open ? N1.lists.open.nights.filter(q => q.code === code)[0] || N1.night : N1.night); await soon(); both(x); assert.ok(!w.note || !w.note.bad, w.note && w.note.text); w.note = null; both(x); x.pages.all[1].sub = '';
        }
      }
      const n = host.world.nights.night; if (n.state !== 'open') break; m.t.now += Math.max(0, n.until - (m.t.now + 300000)) + 1000;
    }
    host.world.nights.open(code); await soon(); const n = host.world.nights.night; assert.strictEqual(n.state, 'done', size + ' ' + rule); assert.ok(n.champion); won.push([size, rule, n.champion.name, n.crown]); both(host); host.pages.all[1].sub = 'all'; both(host); host.pages.all[1].sub = 'share'; both(host);
    host.pages.all[1]._go('home');
  }
  press(host, 'hall'); await m.wait(host); says(host, /Most crowns/); assert.strictEqual(host.world.nights.lists.hall.nights.length, won.filter(q => q[3]).length, JSON.stringify(won)); assert.ok(won.filter(q => q[3]).length > 2, JSON.stringify(won));
});

test('no name, no internet, race nights not online yet, and nothing to press while the car races', { skip: missing }, async () => {
  const m = await meet(1), [a] = m.cars, d = fakeCar({ get: m.net.get, t: m.t }); known.push(d);
  d.pages.open(1); await m.wait(d); says(d, /No race night is open/); press(d, 'new'); assert.strictEqual(d.pages.page, 6); says(d, /Choose a name first/); d.world.note = null;
  m.net.state.old = true; const o = fakeCar({ get: m.net.get, t: m.t }); known.push(o); o.pages.open(1); await m.wait(o); says(o, /not online yet/); const asked = m.net.all.length;
  m.net.state.old = false; o.run(5000); both(o); o.run(100); await soon(); assert.strictEqual(m.net.all.length, asked, 'after trouble it waits a minute'); await m.wait(o, 200); for (let i = 0; i < 30; i++) { o.run(2000); both(o); } o.run(100); await soon(); says(o, /No race night is open/);
  m.net.state.off = true; a.pages.open(1); await m.wait(a); says(a, /Race nights are not there now/); press(a, 'code'); typed(a, 'ABCDEF'); await m.wait(a); both(a); m.net.state.off = false;
  press(a, 'p:<'); typed(a, 'G'); await m.wait(a); says(a, /no night with this code/); press(a, 'leave');
  const code = await m.make(a, ['type:0', 'when:tonight']); m.net.state.off = true; await m.drive(a, 1); press(a, 'night'); press(a, 'yes'); await soon(); assert.ok(a.world.note.bad); assert.ok(has(a, 'night'), 'without internet the run can be counted later'); m.net.state.off = false;
  a.pages.open(5); both(a); press(a, 'night'); says(a, /Count this run/); press(a, 'yes'); await soon(); a.world.note = null; both(a); assert.ok(!has(a, 'night')); assert.deepStrictEqual(a.world.store.data.runs[0].counted, [code]);
  // while the car races nothing is asked and nothing can be pressed
  a.pages.open(0); press(a, 'again'); a.run(1500, () => 0); a.run(3000, a.launch(1)); assert.strictEqual(a.world.race.state, 'run'); const now = m.net.all.length; a.world.nights.show('open'); a.world.nights.lists.open.at = -1e9; a.run(1000, () => 100); await soon(); assert.strictEqual(m.net.all.length, now); assert.strictEqual(both(a).targets.length, 0);
  a.pages.open(1); a.pages.all[1].see(code); both(a); if (has(a, 'race')) press(a, 'race'); assert.strictEqual(a.pages.page, 1);
});

test('typing a code is locked while the car moves; a name for the night is typed', { skip: missing }, async () => {
  const m = await meet(1), [a] = m.cars; a.pages.open(1); await m.wait(a); press(a, 'code'); a.speed(50); says(a, /parked/); assert.ok(!keys(a).some(k => /^p:/.test(k))); a.settings.passenger = true; assert.ok(has(a, 'p:A')); a.settings.passenger = false; a.speed(0); press(a, 'leave');
  press(a, 'new'); await m.wait(a); press(a, 'name'); a.speed(50); says(a, /parked/); a.speed(0); both(a); const page = a.pages.all[1]; page.board._set('Ab'); page.board._set('Track Night 2'); press(a, 'main'); assert.strictEqual(page.form.name, 'Track Night 2'); says(a, /Track Night 2/);
  press(a, 'when:day'); says(a, /Which day\?/); press(a, 'day:3'); assert.strictEqual(page.form.when, 'day'); says(a, /10 AM to 11 PM/); press(a, 'go'); await soon(); await m.wait(a); says(a, /Track Night 2/); assert.strictEqual(a.world.nights.night.state, 'soon'); says(a, /Starts /); press(a, 'leave'); await m.wait(a); says(a, /Tue|SOON|YOU ARE IN/);
});

test('an answer that is not a night is not drawn', () => {
  const side = { id: 'a'.repeat(16), name: 'A', model: 'M3', s: 12, call: null, left: 3, runs: [12] }, good = () => ({ code: 'ABCDEF', name: 'N', course: 'quarter', size: 4, rule: 'quick', cars: 'both', host: 'H', state: 'open', why: '', now: 1, until: 2, stage: 1, stages: 3, racers: 2, spots: 0, champion: null, says: { starts: 'Now', ends: 'Sun', plan: ['a', 'b', 'c'] }, matches: [[{ sides: [side, null], open: true }, { sides: [side, side], open: false }]] });
  assert.strictEqual(N.goodNight(good()), true);
  [n => { n.matches = null; }, n => { n.matches[0].pop(); }, n => { n.matches[0][0].sides.pop(); }, n => { n.matches[0][1].sides[0] = { name: 5 }; }, n => { n.course = 'x'; }, n => { n.until = 'soon'; }, n => { n.name = null; }, n => { n.says = 'x'; }, n => { n.size = 5; }, n => { n.stage = 0; }].forEach((f, i) => { const n = good(); f(n); assert.ok(!N.goodNight(n), 'bad one ' + i); });
  assert.ok(!N.goodNight(null)); assert.ok(!N.goodList({})); assert.ok(!N.goodList(null)); assert.strictEqual(N.cleanNight('ab1o-c dEfgh'), 'ABCDEF'); assert.strictEqual(N.plain('  M & Friends!! '), 'M Friends'); assert.strictEqual(N.plain('日本'), '');
  assert.deepStrictEqual([1, 2, 3, 4, 11, 12, 21, 22, 100].map(N.nth), ['1st', '2nd', '3rd', '4th', '11th', '12th', '21st', '22nd', '100th']); assert.deepStrictEqual([10000, 90000, 3600000, 5400000, 36e6 * 2, 3 * 864e5].map(N.howLong), ['less than a minute', '2 min', '1 h', '1 h 30 min', '20 h', '3 days']);
});
