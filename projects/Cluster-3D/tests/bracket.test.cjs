'use strict';
// Chicane Pro: its geometry, scales, states and what it asks of the renderer.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const appDir = path.resolve(__dirname, '../apps/cluster_3d');
const { ClusterRender } = require(path.join(appDir, 'cluster_render_client'));
const { Cluster3DEngine } = require(path.join(appDir, 'engine_3d'));
const { SignalStore } = require(path.join(appDir, 'signals'));
const { BUNDLED_THEMES, sanitizeTheme } = require(path.join(appDir, 'themes'));
const Bracket = require(path.join(appDir, 'bracket'));
const GL = require(path.join(appDir, 'bracket_gl'));
const native = require(path.join(appDir, 'bracket_native'));
const Drive = require(path.join(appDir, 'bracket_drive'));
const { DriveFeed, CAMERA, TPMS, CRUISE, KEEP_MS } = require(path.join(appDir, 'drive_feed'));
const { NavMap } = require(path.join(appDir, 'nav_map'));
const Nav = require(path.join(appDir, 'crystal_nav'));
const fm = require(path.join(appDir, 'font_bracket'));
const ID = 'chicane-pro-3d', THEME = sanitizeTheme(BUNDLED_THEMES.find((t) => t.id === ID));
const tests = [], test = (name, fn) => tests.push([name, fn]);

function makeRig(options) {
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  const rig = { theme: THEME, cr, signals, now: Date.UTC(2026, 11, 23, 17, 42), units: 'mph', fit: 'protected', strip: 'car', page: 0 };
  rig.engine = new Cluster3DEngine(Object.assign({
    client: cr, signals, themeProvider: () => rig.theme, enabled: () => true, live: () => true, settleMs: 0, now: () => rig.now,
    units: () => rig.units, panelFit: () => rig.fit, bottomStrip: () => rig.strip, bcPageIndex: () => rig.page, log: { info() {}, warn() {} },
  }, options));
  cr.emit('ready');
  rig.tick = (ms) => { rig.now += ms || 16; rig.engine.tick(); };
  rig.run = (n) => { for (let i = 0; i < n; i++) rig.tick(); };
  rig.set = (values) => Object.keys(values).forEach((k) => rig.signals.set(k, values[k], rig.now));
  rig.uniform = (key, name) => cr.layers.get(rig.engine.refs.mesh).uniforms[native.partId(key) + ':u_' + name].v.split(' ').map(Number);
  rig.effect = (ref, name) => cr.layers.get(ref).uniforms['0:u_' + name].v.split(' ').map(Number);
  rig.quad = (name) => rig.engine.refs.deck.quads[name];
  rig.opts = (name) => cr.layers.get(rig.quad(name)).opts;
  rig.text = (key) => rig.engine.lastText[key].replace(/\u2009/g, ' ');
  return rig;
}
const near = (a, b, tol, msg) => assert(Math.abs(a - b) <= tol, msg + ': ' + a + ' vs ' + b);
const DRIVE = { 'vehicle.speed': 100 * 1.609344, 'engine.rpm': 3000, 'transmission.gear': '4', 'transmission.program': 'S', 'vehicle.drive_mode': 'COMFORT', 'fuel.level': 50, 'engine.oil.temp': 95 };

test('The bundled theme is the published one and keeps its own style and lettering', () => {
  const repo = path.resolve(__dirname, '../../../../Cluster-3D-Themes');
  assert.strictEqual(THEME.features.style, 'm-bracket');
  assert.strictEqual(THEME.features.font, 'bracket');
  if (fs.existsSync(repo)) assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(repo, 'themes', ID + '.json'), 'utf8')), BUNDLED_THEMES.find((t) => t.id === ID));
});

test('Geometry is finite, indexed in range and inside the renderer limits', () => {
  for (const km of [false, true]) {
    const mesh = Bracket.buildMesh(THEME, km, fm);
    assert(mesh.stats.partCount <= 16 && mesh.stats.totalBytes < 384 * 1024, JSON.stringify(mesh.stats));
    Object.keys(mesh.parts).forEach((k) => {
      const g = mesh.parts[k], n = g.positions.length / 3;
      ['positions', 'normals', 'texcoords', 'colors'].forEach((a) => assert(g[a].every(Number.isFinite), k + ' ' + a));
      assert(g.normals.length === n * 3 && g.texcoords.length === n * 2 && g.colors.length === n * 4 && g.indices.every((i) => i < n), k);
      assert(g.colors.every((c) => c >= 0 && c <= 1), k + ' color');
    });
  }
});

test('The outlined M is part of the theme, can be switched off and stays clear of the scale and the car strip', () => {
  assert.strictEqual(THEME.features.mEmblem, true);
  const plain = Object.assign({}, THEME, { features: Object.assign({}, THEME.features, { mEmblem: false }) });
  const count = (t) => Bracket.buildMesh(t, false, fm).parts.plate.positions.length / 3;
  const added = count(THEME) - count(plain);
  assert.strictEqual(added, 4 * (3 * 4 + 13));
  // Nothing else of the plate stands in its place.
  const p = Bracket.buildMesh(plain, false, fm).parts.plate.positions, box = [168, 606, 250, 640];
  for (let i = 0; i < p.length; i += 3) { const x = 960 + p[i] * 250, y = 323 - p[i + 1] * 250; assert(!(x > box[0] && x < box[2] && y > box[1] && y < box[3]), x + ' ' + y); }
  const rig = makeRig(), e = rig.engine;
  rig.set(DRIVE); rig.run(2); const before = e.geoBundle;
  rig.theme = Object.assign({}, plain, { id: 'plain' }); rig.run(2);
  assert(e.shown && e.geoBundle !== before); e.stop();
});

test('Pointers stand at the printed figures in both unit systems and never leave the ribbon', () => {
  const marks = { mph: [0, 20, 40, 60, 80, 100, 120, 160, 200], kmh: [0, 40, 80, 120, 160, 200, 240, 280, 320], rpm: [0, 1, 2, 3, 4, 5, 6, 7, 8] };
  Object.keys(marks).forEach((s) => {
    assert.deepStrictEqual(Bracket.scales[s].map((m) => m[0]), marks[s]);
    Bracket.scales[s].forEach(([v, y]) => assert.strictEqual(Bracket.heightOf(s, v), y));
    let last = Infinity;
    for (let v = -5; v < 500; v += 0.5) { const y = Bracket.heightOf(s, v); assert(y <= last && y >= 127 && y <= 612); last = y; }
  });
  // The figures of the mesh carry the same heights.
  for (const km of [false, true]) {
    const g = Bracket.buildMesh(THEME, km, fm).parts.figures, seen = [new Set(), new Set()];
    for (let i = 0; i < g.normals.length; i += 3) if (g.normals[i + 1] === 1) seen[g.normals[i]].add(g.normals[i + 2]);
    [km ? 'kmh' : 'mph', 'rpm'].forEach((s, side) => assert.deepStrictEqual(Array.from(seen[side]), Bracket.scales[s].map((m) => m[1])));
  }
  const rig = makeRig();
  rig.set(DRIVE); rig.run(120);
  near(rig.uniform('ribbons', 'level')[0], 316.5, 0.6, '100 mph'); near(rig.uniform('ribbons', 'level')[1], 435, 0.6, '3,000 rpm');
  assert.deepStrictEqual([rig.text('speed'), rig.text('unit')], ['0:100@1', '0:mph@1']);
  rig.units = 'kmh'; rig.set({ 'vehicle.speed': 120 }); rig.run(120);
  near(rig.uniform('ribbons', 'level')[0], 435, 0.6, '120 km/h');
  assert.deepStrictEqual([rig.text('speed'), rig.text('unit')], ['0:120@1', '0:km/h@1']);
  rig.engine.stop();
});

test('Missing and lost readings show dashes, an empty ribbon and no light', () => {
  const rig = makeRig();
  rig.tick(); rig.tick();
  assert.strictEqual(rig.text('speed'), '0:--@1'); assert.strictEqual(rig.text('gear'), '0:--@0.5');
  assert.deepStrictEqual(rig.uniform('ribbons', 'level'), [9999, 9999]); assert.deepStrictEqual(rig.uniform('gauges', 'level'), [9999, 9999]);
  rig.set(DRIVE); rig.run(90);
  assert(rig.uniform('ribbons', 'level').every((y) => y < 612));
  rig.set({ 'provider.speed.lost': true, 'provider.engine.lost': true, 'provider.gear.lost': true }); rig.tick();
  assert.strictEqual(rig.text('speed'), '0:--@1'); assert.strictEqual(rig.text('gear'), '0:--@0.5');
  assert.deepStrictEqual(rig.uniform('ribbons', 'level'), [9999, 9999]);
  rig.engine.stop();
});

test('Gear, program and drive mode read as in the car, and the demo drive is labeled', () => {
  const rig = makeRig(), wide = (s) => Bracket.wide(s);
  rig.set(DRIVE); rig.run(3);
  assert.strictEqual(rig.text('gear'), '0:' + wide('S') + ' 4@0.5');
  rig.set({ 'transmission.gear': 'P' }); rig.tick();
  assert.strictEqual(rig.text('gear'), '0:' + wide('P') + '@0.5');
  rig.set({ 'vehicle.drive_mode': 'SPORT_PLUS' }); rig.tick(); assert.strictEqual(rig.text('mode'), '0:SPORT+@0.5');
  rig.set({ 'source.demo': true }); rig.tick(); assert.strictEqual(rig.text('mode'), '0:DEMO@0.5');
  rig.engine.stop();
});

test('Shift lights show in Sport only, fill from 4,800 to 6,000 rpm and flash below three times a second', () => {
  const rig = makeRig();
  rig.set(Object.assign({}, DRIVE, { 'engine.rpm': 5500 })); rig.run(3);
  assert.deepStrictEqual(rig.uniform('lamps', 'count').slice(0, 1).concat(rig.uniform('lamps', 'count')[3]), [0, 0]);
  rig.set({ 'vehicle.drive_mode': 'SPORT' }); rig.run(60);
  let last = -1;
  for (const [rpm, want] of [[4000, 0], [4801, 1], [5400, 5], [5999, 8]]) {
    rig.set({ 'engine.rpm': rpm }); rig.tick();
    const [lit, , over, shown] = rig.uniform('lamps', 'count');
    assert.deepStrictEqual([lit, over, shown], [want, 0, 1], rpm + ''); assert(lit > last); last = lit;
  }
  rig.set({ 'engine.rpm': 6400 });
  const history = [];
  for (let i = 0; i < 300; i++) { rig.tick(1000 / 60); history.push(rig.uniform('lamps', 'count')[1]); }
  const rises = history.map((h, i) => (i && h > 0.5 && history[i - 1] <= 0.5 ? 1 : 0));
  assert(rises.some(Boolean));
  for (let i = 0; i + 60 <= rises.length; i++) assert(rises.slice(i, i + 60).reduce((a, b) => a + b, 0) <= 3);
  rig.engine.stop();
});

test('The warning band follows the redline and starts lower while the oil is cold', () => {
  const m = THEME.materials;
  assert.deepStrictEqual(Bracket.warning(m, 90), [Bracket.heightOf('rpm', 5.4), Bracket.heightOf('rpm', 6)]);
  assert.deepStrictEqual(Bracket.warning(m, null), Bracket.warning(m, 90));
  assert.strictEqual(Bracket.warning(m, 20)[1], Bracket.heightOf('rpm', 4.5));
  assert(Bracket.warning(m, 50)[1] > Bracket.warning(m, 60)[1]);
});

test('Fuel and oil gauges match their figures and turn red at reserve and 135 C', () => {
  const rig = makeRig();
  rig.set(Object.assign({}, DRIVE, { 'engine.oil.temp': 98.9 })); rig.run(3);
  near(rig.uniform('gauges', 'level')[0], 516.75, 0.5, 'half a tank'); near(rig.uniform('gauges', 'level')[1], 516.75, 0.5, '210 F');
  assert.deepStrictEqual(rig.uniform('gauges', 'alert'), [0, 0]);
  rig.set({ 'fuel.level': 9, 'engine.oil.temp': 140 }); rig.tick();
  assert.deepStrictEqual(rig.uniform('gauges', 'alert'), [1, 1]);
  assert.deepStrictEqual(rig.uniform('figures', 'alert'), [1, 1]);
  rig.engine.stop();
});

test('The BC button has six pages, three of its own in Sport, and each view keeps its place', () => {
  const rig = makeRig(), e = rig.engine;
  rig.set(Object.assign({}, DRIVE, { 'engine.coolant.temp': 90, 'chassis.g.lateral': 0.4, 'chassis.g.longitudinal': -0.2, 'chassis.g.peak': 0.8 })); rig.run(60);
  const heads = () => { const out = []; for (rig.page = 0; rig.page < e.bcPages().count; rig.page++) { rig.run(60); out.push(rig.text('page').replace(/^0:|@.*$/g, '')); } return out; };
  assert.deepStrictEqual(heads(), ['Performance', 'Vitals', 'Trip', 'G-Force', 'Map', 'Assisted Driving']);
  rig.page = 4; assert.strictEqual(e.status().bcPage, 'Map');
  rig.page = 3; rig.run(60); assert(/0\.80/.test(rig.text('peak'))); assert.strictEqual(rig.text('value0'), '0:+0.40|1:g@1');
  rig.set({ 'vehicle.drive_mode': 'SPORT' }); rig.run(60);
  assert.deepStrictEqual(heads(), ['Tires: no reading', 'G-Force', 'Engine']);
  assert.deepStrictEqual([e.bcPages().key, rig.effect(rig.quad('widget'), 'state')[2]], ['m', 1]);
  e.stop();
  // The app counts the two apart, and other themes keep their four pages.
  const values = { show: 'on', panelContend: 'on', themeId: ID, units: 'mph' }, signals = new SignalStore();
  const core = require(path.join(appDir, 'core')).makeCore({ settings: { get: (k) => values[k], set(k, v) { values[k] = v; }, onChange() {} }, log: { info() {}, warn() {} }, dataDir: fs.mkdtempSync(path.join(require('os').tmpdir(), 'c3d-bc-')) },
    { client: new ClusterRender('cluster_3d'), startVehicle: () => ({ store: signals, live: () => true, hold: () => false, carUnits: () => null, stop() {} }) });
  const press = (n) => { for (let i = 0; i < n; i++) core.cycleBcPage(); return core.bcPageIndex(); };
  signals.set('vehicle.drive_mode', 'COMFORT', 1); assert.strictEqual(press(4), 4);
  signals.set('vehicle.drive_mode', 'SPORT_PLUS', 2); assert.strictEqual(core.bcPageIndex(), 0); assert.strictEqual(press(5), 2);
  signals.set('vehicle.drive_mode', 'COMFORT', 3); assert.strictEqual(core.bcPageIndex(), 4); assert.strictEqual(press(2), 0);
  values.themeId = 'corsa-red-3d'; assert.strictEqual(press(6), 2);
  core.stop();
});

test('Reported lamps only, and a speed limit that expires', () => {
  const rig = makeRig();
  rig.set(DRIVE); rig.run(60);
  assert.strictEqual(rig.text('beam'), '0:@0.5', 'no lamp without a report');
  rig.set({ 'light.dipped.left': true }); rig.tick(); assert.strictEqual(rig.text('beam'), '0:\ue003@0.5');
  rig.set({ 'light.main': true }); rig.tick(); assert.strictEqual(rig.text('beam'), '0:\ue004@0.5');
  const sign = () => rig.effect(rig.engine.refs.sign, 'kind')[0];
  assert.strictEqual(sign(), 0);
  rig.set({ 'road.limit': { value: 65, unit: 'mph' } }); rig.tick(); assert.strictEqual(sign(), 1);
  rig.units = 'kmh'; rig.run(2); assert.strictEqual(sign(), 2);
  rig.tick(121000); assert.strictEqual(sign(), 0);
  rig.engine.stop();
});

test('Every letter the theme can show exists in its atlas', () => {
  const pixels = zlib.inflateSync(fs.readFileSync(path.join(appDir, 'font_bracket.wad')));
  assert.strictEqual(pixels.length, fm.cols * fm.cellW * fm.rows * fm.cellH);
  assert.strictEqual(fm.chars.length, fm.adv.length);
  const cars = [
    { mode: 'SPORT_PLUS', gear: '8', prog: 'M', speed: 123, rpm: 4567, fuel: 88, oil: 101, coolant: 90, boost: -0.4, torque: 640, gx: -0.5, gy: 0.3, peakG: 1.1, tripKm: 12.3, avgL: 11, litres: 40, extC: -12, odoKm: 98765, rangeKm: 400, limit: 120, dsc: 'TRACTION', highBeam: true },
    { mode: 'ECO_PRO', gear: 'R' }, { mode: 'INDIVIDUAL', gear: 'N', demo: true }, {},
  ];
  for (const car of cars) for (const km of [false, true]) for (const page of [0, 1, 2, 3, 4, 5, 10, 11, 12]) {
    const more = { nav: { street: 'Stra\u00dfe des 17. Juni / \u0141\u00f3d\u017a \u6771\u4eac', credit: true, note: Nav.NOTES[Object.keys(Nav.NOTES)[page % 8]][0], hint: Nav.NOTES[Object.keys(Nav.NOTES)[page % 8]][1], next: { name: 'Exit 50B', dist: '1,2 km', turn: 'left' } },
      drive: { note: 'Waiting for the camera', hint: 'Lanes show while driving' }, cruise: { active: true, speed: 105 }, tires: page % 2 ? Bracket.DEMO_TIRES : null };
    const f = Bracket.frame(THEME, Object.assign({ effects: { left: 1, right: 0 }, clockLabel: '12:34 PM' }, more, car), km, Bracket.Views.at(page > 9, page % 10), '12:34', 0, fm);
    Object.keys(f.text).forEach((key) => f.text[key].forEach((p) => Array.from(p.text).forEach((ch) => assert(ch === ' ' || fm.chars.indexOf(ch) >= 0, key + ' lacks ' + JSON.stringify(ch) + ' in ' + p.text))));
    // The text shader holds 32 letters a line.
    Object.keys(f.text).forEach((key) => assert(f.text[key].reduce((n, p) => n + p.text.length, 0) <= 32, key + ' ' + JSON.stringify(f.text[key])));
    Object.keys(Bracket.layout).forEach((key) => assert(f.text[key] && f.ink(key, false).length === 4 && f.ink(key, true).length === 4, key));
  }
});

test('Instruments and readouts clear the estimated G12 mask in both views, and the bottom row leaves the car strip alone', () => {
  const visible = (x, y) => y >= 215 * Math.pow(Math.max(0, 1 - Math.min(x, 1920 - x) / 670), 2.65) && !(Math.abs(x - 960) < 222 && y < 192);
  for (const km of [false, true]) for (const sport of [false, true]) {
    const mesh = Bracket.buildMesh(THEME, km, fm), show = [1].concat(Bracket.Views.at(sport, 0).show);
    ['ribbons', 'figures', 'gauges', 'lamps'].forEach((k) => {
      const g = mesh.parts[k], p = g.positions, letters = k === 'figures';
      for (let i = 0; i < p.length / 3; i++) {
        const group = letters ? Math.floor(g.colors[i * 4 + 3] * 8) : g.texcoords[i * 2 + 1];
        // The bold outline runs under the accessory's edge as the frame it is.
        if (show[group] < 0.5 || (!letters && g.colors[i * 4 + 3] < 0.5) || (k === 'ribbons' && g.normals[i * 3 + 1] === 4)) continue;
        const x = 960 + (p[i * 3] + (sport ? p[i * 3 + 2] : 0)) * 250, y = 323 - (p[i * 3 + 1] + (sport && !letters ? g.texcoords[i * 2] : 0)) * 250;
        assert(visible(x, y + (letters ? 12 : 0)) && y < 646 && x > 0 && x < 1920, k + ' ' + sport + ' ' + x + ' ' + y);
      }
    });
    for (let page = 0; page < (sport ? 3 : 6); page++) Object.keys(Bracket.layout).forEach((key) => {
      const place = Bracket.placeOf(key, Bracket.Views.at(sport, page)), [x, y, w, h] = place.box, mid = x + w * (place.align === 1 ? 0.8 : place.align ? 0.5 : 0.2);
      if (place.alpha < 0.01) return;
      assert([x, y, w, h].every(Number.isInteger) && x >= 0 && x + w <= 1920 && y + h * 0.8 <= 720, key);
      assert(Bracket.layout[key].strip ? y > 646 && !Bracket.shows(key, 646) && Bracket.shows(key, 720) : y + h * 0.8 < 646 && visible(mid, y + h * 0.22), key + ' ' + sport);
    });
  }
});

test('It stays inside the published cluster-render limits in every fit, unit and height', () => {
  const LIMITS = { layers: 64, parts: 16, uniforms: 32, values: 4096, shader: 65536, burst: 16, pixels: 16 << 20 };
  const rig = makeRig(), e = rig.engine;
  for (const units of ['mph', 'kmh']) for (const fit of ['protected', 'extra', 'original']) for (const strip of ['car', 'layout']) {
    Object.assign(rig, { units, fit, strip }); rig.tick(); rig.tick();
    assert(e.shown && !e.failed, e.renderError);
    const all = Array.from(rig.cr.layers.values()), layers = all.filter((l) => l.kind !== 'asset'), assets = all.filter((l) => l.kind === 'asset');
    assert(layers.length <= LIMITS.layers);
    assert.strictEqual(e.memoryStats().layers, layers.length, 'the Status page counts what is there');
    const memory = assets.reduce((n, a) => n + a.image.length * 2, e.geoBundle.stats.totalBytes) + native.driveBytes();
    assert.strictEqual(memory, e.memoryStats().rendererBytes);
    assert(memory < LIMITS.pixels / 5, 'leaves most of the shared memory to other apps: ' + memory);
    const programs = new Set();
    layers.forEach((l) => {
      if (l.kind === 'effect') programs.add(l.opts.fs);
      l.parts.forEach((p) => { programs.add(p.msg.vs + p.msg.fs); assert(p.geometry); });
      assert(l.parts.size <= LIMITS.parts);
      Object.keys(l.uniforms).forEach((k) => assert(l.uniforms[k].v.split(' ').map(Number).every(Number.isFinite), k));
    });
    assert(programs.size <= LIMITS.burst);
    programs.forEach((src) => assert(src.length < LIMITS.shader / 8));
    const mesh = rig.cr.layers.get(e.refs.mesh).opts;
    near(2 * mesh.cz * Math.tan((mesh.fov * Math.PI) / 360) * 250, mesh.h, 0.01, 'one panel pixel per pixel');
  }
  e.stop();
  assert(!/texture2D|\bfor\b|while/.test(GL.BRACKET_BG.replace(/#[^\n]*/g, '')), 'nothing heavy covers the whole panel');
  Object.keys(GL).forEach((k) => assert(!/undefined|NaN/.test(GL[k]) && !/\b(sin|cos|tan|atan|pow)\s*\(/.test(k === 'BRACKET_TEXT' || k === 'BRACKET_ROUTE_FS' ? '' : GL[k]), k));
});

test('Other themes swap in and out, colors reach the mesh, and nothing is left behind', () => {
  const rig = makeRig(), e = rig.engine, plain = BUNDLED_THEMES.find((t) => t.id === 'corsa-red-3d');
  rig.set(DRIVE); rig.run(3);
  rig.theme = plain; rig.run(3); assert(e.shown && !e.failed && !e.refs.texts.page);
  rig.theme = THEME; rig.run(3); assert(e.shown && e.refs.texts.page && e.fontMetrics === fm);
  const before = e.geoBundle;
  rig.theme = Object.assign({}, THEME, { id: 'mine', palette: Object.assign({}, THEME.palette, { accent: [0, 1, 0, 1] }) }); rig.run(3);
  assert(e.geoBundle !== before && e.shown);
  e.stop(); assert.strictEqual(rig.cr.layers.size, 0);
});

test('Views change without a jump, one page is gone before the next comes, and any order of presses ends at rest', () => {
  const at = (v) => [v.m, v.fade, v.map, v.drive, v.scene, v.normal, v.only].concat(v.show);
  const v = new Bracket.Views();
  let last = v.step(16, false, 0), seed = 7, sport = false, page = 0;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 20000; i++) {
    if (random() < 0.02) sport = !sport;
    if (random() < 0.03) page = Math.floor(random() * 7);
    const now = v.step(16, sport, page);
    at(now).forEach((x, k) => { assert(x >= 0 && x <= 1 && Math.abs(x - at(last)[k]) < 0.27, i + ' ' + k + ' ' + x + ' ' + at(last)[k]); });
    assert(now.map === 0 || now.drive === 0, 'one picture at a time');
    if (now.page !== last.page) assert(now.fade < 0.02, 'the old page has gone');
    assert(!(now.normal > 0 && now.only > 0), 'nothing of both views at once');
    last = now;
  }
  [[true, 1, 'm1'], [false, 4, 'n4'], [false, 5, 'n5'], [false, 6, 'n0'], [true, 5, 'm2']].forEach(([s, n, want]) => {
    let now; for (let i = 0; i < 100; i++) now = v.step(16, s, n);
    const rest = Bracket.Views.at(s, n);
    assert.strictEqual(now.page, want); at(now).forEach((x, k) => near(x, at(rest)[k], 1e-9, want + ' ' + k));
  });
  // A stalled or odd clock moves nothing out of range.
  [NaN, -50, 0, undefined, 1e9].forEach((d) => at(v.step(d, false, 0)).forEach((x) => assert(x >= 0 && x <= 1)));
  let n = 0; const m = new Bracket.Views(); m.step(16, false, 0);
  while (m.step(16, true, 0).fade < 1 || n < 5) n++;
  assert(n * 16 > 500 && n * 16 < 1000, 'the M view takes most of a second: ' + n * 16);
});

test('In Sport the outlines straighten, the readouts travel and grow, and nothing is left half way', () => {
  const rig = makeRig(), e = rig.engine, box = (key) => { const o = rig.cr.layers.get(e.refs.texts[key].ref).opts; return [o.x, o.y, o.w, o.h]; };
  rig.set(DRIVE); rig.run(60);
  assert.deepStrictEqual(box('gear'), Bracket.layout.gear.box);
  rig.set({ 'vehicle.drive_mode': 'SPORT' });
  const seen = [];
  for (let i = 0; i < 80; i++) { const was = box('gear'); rig.tick(); const b = box('gear'); assert(Math.hypot(b[0] - was[0], b[1] - was[1]) < 60); seen.push(rig.uniform('ribbons', 'morph')[0]); }
  assert(seen[0] < 0.02 && seen[79] === 1 && seen.every((x, i) => !i || x >= seen[i - 1]));
  assert.deepStrictEqual(box('gear'), Bracket.layout.gear.m.map(Math.round));
  Bracket.partKeys.forEach((key) => assert.deepStrictEqual([rig.uniform(key, 'morph')[0], rig.uniform(key, 'show')], [1, [0, 1, 0, 0]], key));
  // Both outlines are straight there: each lies on one line at 60 degrees.
  const g = e.geoBundle.parts.ribbons;
  [0, 1].forEach((side) => {
    const x = [];
    for (let i = 0; i < g.normals.length / 3; i++) if (g.normals[i * 3] === side && g.normals[i * 3 + 1] === 1) {
      const px = 960 + (g.positions[i * 3] + g.positions[i * 3 + 2]) * 250, py = 323 - (g.positions[i * 3 + 1] + g.texcoords[i * 2]) * 250;
      x.push(px + py * Math.tan(Math.PI / 6));
    }
    assert(x.length > 100 && Math.max(...x) - Math.min(...x) < 4, 'side ' + side + ' ' + (Math.max(...x) - Math.min(...x)));
  });
  e.stop();
});

test('Tires read in the car\'s units, warn when low, and never show an old number', () => {
  const signals = { subs: {}, watch(iface, inst, handlers, log, opts) { this.subs[iface] = { handlers, opts, closed: false }; const s = this.subs[iface]; return Promise.resolve({ available: true, shutdown() { s.closed = true; return Promise.resolve(); } }); } };
  let now = 5e6; const feed = new DriveFeed({ signals, now: () => now });
  feed.open(); feed.open();
  return new Promise((resolve) => setImmediate(resolve)).then(() => {
    assert.deepStrictEqual(Object.keys(signals.subs).sort(), [TPMS, 'de.bmw.infotainment.vehicle.Vehicle'].concat(CRUISE.map((c) => c[0])).sort(), 'no camera for the tires');
    const send = signals.subs[TPMS].handlers, all = (prefix, v) => ({ [prefix + 'FLH']: v[0], [prefix + 'FRH']: v[1], [prefix + 'RLH']: v[2], [prefix + 'RRH']: v[3] });
    assert.strictEqual(feed.tires.value(), null);
    send.statusTyrePressure(all('actualValuePressureTyre', [2450, 2460, 2700, 65535]));
    send.statusTargetTyrePressure(all('targetPressureTyre', [2400, 2400, 3400, 2700]));
    send.statusTyreTemperature(all('actualValueTemperatureTyre', [77, 76, 65535, 74]));
    const v = feed.tires.value();
    near(v.p.FL, 2.45, 1e-9, 'kPa'); near(v.t.FL, 37, 1e-9, 'C'); assert.strictEqual(v.p.RR, null); assert.strictEqual(v.t.RL, null);
    signals.subs['de.bmw.infotainment.vehicle.Vehicle'].handlers.statusNewCurrentUnitsStatusExt({ unitOfMeasurementAirPressure: 'PSI', unitOfMeasurementTemperature: 2 });
    send.statusTyrePressure(all('actualValuePressureTyre', [360, 0, null, 'x'])); send.statusTyreTemperature(all('actualValueTemperatureTyre', [139, 0, 0, 0]));
    near(feed.tires.value().p.FL * 14.5038, 36, 1e-6, 'psi'); near(feed.tires.value().t.FL, 37.222, 0.01, 'F');
    const rig = makeRig({ driveFeed: feed });
    rig.now = now; rig.set(Object.assign({}, DRIVE, { 'vehicle.drive_mode': 'SPORT' })); rig.run(80); now = rig.now;
    assert.strictEqual(rig.text('value0'), '0:36|1:@1'); assert.strictEqual(rig.text('label0'), '0:99\u00b0F@1'); assert.strictEqual(rig.text('value3'), '0:--|1:@0');
    const tone = rig.effect(rig.quad('widget'), 'tone'); assert.deepStrictEqual(tone, [0, 0, 2, -1], 'rear left is at 79 percent');
    assert(rig.engine.refs.texts.value2 && rig.effect(rig.engine.refs.texts.value2.ref, 'color')[1] < 0.3, 'and reads red');
    now += 11 * 60 * 1000; assert.strictEqual(feed.tires.value(), null);
    // Set speed: only from a source that is there.
    const cruise = signals.subs[CRUISE[0][0]].handlers.functionalLibraryData;
    assert.strictEqual(feed.cruise(), null);
    cruise({ ldmSetSpeed: { ldmSetSpeedColour: 'ACTIVE_GREEN', ldmSetSpeedValue: 65 } }); assert.deepStrictEqual(feed.cruise(), { active: true, speed: 65 });
    cruise({ ldmSetSpeed: { ldmSetSpeedColour: 0, ldmSetSpeedValue: 65 } }); assert.strictEqual(feed.cruise(), null);
    signals.subs[CRUISE[1][0]].handlers.functionalLibraryData({ ldmSymColor: 'LDM_STANDBY', cruiseCtrlSpeedHUD: 70 }); assert.deepStrictEqual(feed.cruise(), { active: false, speed: 70 });
    feed.stop(); rig.engine.stop();
    return flush();
  }).then(() => assert(Object.keys(signals.subs).every((k) => signals.subs[k].closed)));
});

const flush = () => new Promise((resolve) => setImmediate(resolve));
// The camera as Road Sight has recorded its messages.
function camera(now) {
  const out = { subs: {}, opened: 0 };
  out.signals = { watch(iface, inst, handlers) {
    if (CAMERA.some((c) => c[1] === iface)) out.opened++;
    const s = out.subs[iface] = { handlers, inst, closed: false };
    return Promise.resolve({ available: true, shutdown() { s.closed = true; return Promise.resolve(); } });
  } };
  const iface = {}; CAMERA.forEach((c) => { iface[c[0]] = c[1]; });
  out.send = (name, member, value) => out.subs[iface[name]].handlers[member](value);
  out.closed = () => CAMERA.every((c) => out.subs[c[1]] && out.subs[c[1]].closed);
  return out;
}
const lane = (y, type, angle, curvature) => ({ boundary: { existenceProbability: 1, laneBoundaryInvalidFlags: 254, modelQualifier: 'LANE_BOUNDARY_MODEL_AVAILABLE', statusMeasurement: 'ELEMENT_MEASURED',
  pointSegment1: { x: 0, y, commonPoint2DInvalidFlags: 252 }, baseSegment1: { angle: angle || 0, curvature: curvature || 0, commonClothoidBaseInvalidFlags: 252 },
  parametersSegment1: { curvatureChange: 0, validLength: 60, commonClothoidParametersInvalidFlags: 252 }, parametersSegment2: { commonClothoidParametersInvalidFlags: 255 } }, props: { typeInfo: { type } , color: 'WHITE' } });
const road = (list) => ({ laneBoundaryFront: list.map((l) => l.boundary), laneBoundaryPropertiesFront: list.map((l) => l.props), laneRecognitionFront: { widthEgoLane: 3.6, laneRecognitionInvalidFlags: 254 } });
const STRAIGHT = road([lane(1.9, 'DASHED'), lane(-1.7, 'SOLID'), lane(5.5, 'SOLID'), lane(-5.3, 'ROAD_EDGE')]);
const scene = (objects, ego) => ({ displayState: 'DISPLAY', lanes: [{ laneId: 1, available: true, centerY: 0, width: 3.6 }], detectedObjects: objects || [], egoVehicle: Object.assign({ laneId: 1, positionY: 0,
  lsaState: { laneMarkingDisplayLeft: 'VISIBLE', laneMarkingDisplayRight: 'VISIBLE' }, accState: { accState: 'ACTIVE', followingState: 'FOLLOWING' } }, ego) });
const carAt = (id, x, y, more) => Object.assign({ objectId: id, classification: 'CAR_WITHOUT_TRAILER', laneId: 1, positionX: x, positionY: y, length: 4.6, width: 1.85, height: 1.45, absoluteVelocityX: 25, highlighting: 'NONE' }, more);

test('The driving view shows the lanes and road users the car sends, each on its own side', () => {
  let now = 1e6; const cam = camera(), feed = new DriveFeed({ signals: cam.signals, values: new SignalStore(), now: () => now });
  assert.deepStrictEqual([feed.look(now, 16, 90).seen, cam.opened], [null, 0]);
  return flush().then(() => {
    assert.strictEqual(cam.opened, 3);
    now += 100; assert.strictEqual(feed.look(now, 16, 90).note, 'camera');
    cam.send('LaneBoundaries', 'LaneBoundaries', STRAIGHT);
    cam.send('SichtAbsicht', 'cyclicSceneUpdate', scene([carAt(7, 30, 0.2, { highlighting: 'FOLLOWING' }), carAt(8, 14, 3.6, { laneId: 2, classification: 'TRUCK', length: 11, width: 2.5, height: 3.6 })]));
    now += 60; const { seen, note } = feed.look(now, 16, 90);
    assert.strictEqual(note, '');
    const by = {}; seen.lines.forEach((l) => { by[l.slot] = l; });
    // Left to right: the car counts to the left, the picture to the right.
    assert.deepStrictEqual([0, 1, 2, 3].map((i) => [by[i].off, by[i].kind]), [[-5.5, 2], [-1.9, 1], [1.7, 2], [5.3, 2]]);
    const [lead, truck] = [seen.users.find((u) => u.id === 'b7'), seen.users.find((u) => u.id === 'b8')];
    assert.deepStrictEqual([lead.kind, lead.mark, truck.kind, truck.mark], ['car', 'lead', 'truck', '']);
    near(lead.x, -0.2, 1e-9, 'lead'); near(truck.x, -3.6, 1e-9, 'a truck to the left is drawn to the left');
    assert(seen.lead.on && !seen.lead.warn); near(seen.lead.s, 30 - 2.3, 1e-9, 'the gap ends at its bumper');
    // A left bend in the car's terms (positive) goes left in the picture.
    cam.send('LaneBoundaries', 'LaneBoundaries', road([lane(1.9, 'DASHED', 2, 0.004), lane(-1.7, 'SOLID', 2, 0.004)]));
    now += 60; const bend = feed.look(now, 16, 90).seen.lines[0].bend; assert(bend[0] < 0 && bend[1] < 0);
    // Warnings, a lane the car touches, and what is too old.
    cam.send('SichtAbsicht', 'cyclicSceneUpdate', scene([carAt(7, 12, 0, { highlighting: 'WARNING' })], { lsaState: { laneMarkingDisplayLeft: 'VISIBLE_WARNING_LANE_DEPARTURE', laneMarkingDisplayRight: 'VISIBLE' } }));
    now += 60; const w = feed.look(now, 16, 90).seen; assert.strictEqual(w.lines.find((l) => l.slot === 1).tone, 2); assert(w.lead.warn && w.users[0].mark === 'warn');
    now += 4000; assert.deepStrictEqual([feed.look(now, 16, 90).seen, feed.look(now, 16, 90).note], [null, 'clear']);
    now += 9000; assert.strictEqual(feed.look(now, 16, 90).note, 'camera');
    // Nonsense from the car is not drawn and does not throw.
    [null, 5, {}, { laneBoundaryFront: 'x' }, { laneBoundaryFront: [null, 3, {}] }].forEach((v) => cam.send('LaneBoundaries', 'LaneBoundaries', v));
    [null, {}, { egoVehicle: null }, { egoVehicle: {}, detectedObjects: [null, {}, { positionX: NaN }] }].forEach((v) => { cam.send('SichtAbsicht', 'cyclicSceneUpdate', v); now += 60; feed.look(now, 16, 90); });
    feed.tick(); return flush();
  }).then(() => { assert(!cam.closed()); now += KEEP_MS + 1; feed.tick(); return flush(); }).then(() => {
    assert(cam.closed(), 'closed a while after the view has gone');
    feed.look(now, 16, 90); return flush();
  }).then(() => { assert.strictEqual(cam.opened, 6, 'and opened again'); feed.stop(); return flush(); }).then(() => assert(cam.closed()));
});

test('Road users glide, keep their slot, fade in and out, and the nearest win when it is crowded', () => {
  const r = new Drive.Road(), user = (id, s, x, kind) => ({ id, kind: kind || 'car', x: x || 0, s, turn: 0, len: 4.6, wid: 1.85, hgt: 1.45 });
  const step = (users, n) => { for (let i = 0; i < (n || 1); i++) r.step({ lines: [], users }, 16, 90); return r.frame(1); };
  let f = step([user('a', 30)]); assert.strictEqual(f.slots.car0.at[1], Drive.squeeze(30)); assert(f.slots.car0.paint[3] < 0.2);
  f = step([user('a', 30)], 80); near(f.slots.car0.paint[3], 1, 0.01, 'shown');
  const before = f.slots.car0.at[1]; f = step([user('a', 40)]); assert(f.slots.car0.at[1] > before && f.slots.car0.at[1] < Drive.squeeze(32));
  f = step([], 10); assert(f.slots.car0.paint[3] > 0.2 && f.slots.car0.paint[3] < 0.8); f = step([], 120); assert.strictEqual(f.slots.car0.paint[3], 0); assert.deepStrictEqual(r.users, {});
  const crowd = []; for (let i = 0; i < 12; i++) crowd.push(user('n' + i, 90 - i * 7, i % 3 - 1));
  step(crowd, 5); const kept = Object.keys(r.users).map((id) => r.users[id].s).sort((a, b) => a - b);
  assert.strictEqual(kept.length, 5); assert(kept[0] < 20, 'the nearest is there'); assert.strictEqual(new Set(Object.keys(r.users).map((id) => r.users[id].slot)).size, 5);
  // Lanes: a line that comes back starts in its place, a lost one fades, the width holds.
  const lines = [{ slot: 1, off: -1.8, kind: 1, bend: [0, 0, 0] }, { slot: 2, off: 1.8, kind: 2, bend: [0, 0, 0] }], q = new Drive.Road();
  for (let i = 0; i < 150; i++) q.step({ lines, users: [] }, 16, 90);
  let g = q.frame(1).road; near(g.off[1], -1.8, 0.01, 'left'); near(g.line[2], 1, 0.01, 'right'); assert(g.area[1] > 0.99 && g.area[0] < 0.01);
  for (let i = 0; i < 150; i++) q.step({ lines: [lines[0]], users: [] }, 16, 90);
  g = q.frame(1).road; near(g.off[2], 1.8, 0.02, 'one line is enough for the lane'); assert(g.line[2] < 0.01 && g.area[1] > 0.99);
  for (let i = 0; i < 300; i++) q.step(null, 16, NaN); assert(q.frame(1).road.area.every((a) => a < 0.01) && q.frame(1).road.off.every(Number.isFinite));
  // Everything the demo drive shows stays finite and inside its slots.
  const d = new Drive.Road(); let most = 0;
  for (let t = 0; t < 120000; t += 40) { d.step(Drive.demo(t), 40, 100); const o = d.frame(1); Object.keys(o.slots).forEach((k) => Object.keys(o.slots[k]).forEach((n) => assert(o.slots[k][n].every(Number.isFinite)))); most = Math.max(most, Object.keys(d.users).length); }
  assert(most >= 5);
});

test('The models stand on the road, face ahead and are complete', () => {
  const models = Drive.models(require(path.join(appDir, 'packed'))('drive_models.wad'));
  Drive.SLOTS.forEach(([, key]) => {
    const g = models[key], n = g.positions.length / 3;
    assert(n < 65536 && g.normals.length === n * 3 && g.texcoords.length === n * 2 && g.colors.length === n * 4 && g.indices.every((i) => i < n), key);
    let low = 1, high = 0; for (let i = 0; i < n; i++) { low = Math.min(low, g.positions[i * 3 + 1]); high = Math.max(high, g.positions[i * 3 + 1]); }
    near(low, 0, 0.02, key); near(high, 1, 0.03, key);
  });
  // Tail lamps at the back (+z), left one at the left (-x).
  const g = models.near, mean = [[0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < g.positions.length / 3; i++) { const a = g.colors[i * 4 + 3], k = Math.abs(a - 0.6) < 0.05 ? 0 : Math.abs(a - 0.4) < 0.05 ? 1 : -1; if (k >= 0) { mean[k][0] += g.positions[i * 3]; mean[k][1] += g.positions[i * 3 + 2]; mean[k][2]++; } }
  assert(mean[0][2] && mean[1][2] && mean[0][0] / mean[0][2] < -0.2 && mean[1][0] / mean[1][2] > 0.2 && mean[0][1] / mean[0][2] > 0.35);
  // Straight ahead is up the picture, right is right.
  const e = Drive.eye(1), a = Drive.project(0, 0, 0, e), b = Drive.project(0, 0, 40, e), c = Drive.project(3, 0, 10, e); assert(b[1] < a[1] && c[0] > 0);
});

test('Map and road appear only on their pages, keep the renderer\'s pace, and leave nothing running behind', () => {
  const s = {}; let rig;
  const make = () => {
    const values = new SignalStore(); rig = null;
    const map = new NavMap({ values: { get: (k) => rig && rig.signals.get(k) }, now: () => rig.now, dataDir: null, mode: () => 'saved' });
    const feed = new DriveFeed({ values: { get: (k) => rig && rig.signals.get(k) }, now: () => rig.now, signals: null });
    rig = makeRig({ navMap: map, driveFeed: feed }); void values; return { map, feed };
  };
  const { map } = make(), e = rig.engine, last = {}; let sent = 0;
  const geometry = rig.cr.geometry.bind(rig.cr);
  rig.cr.geometry = (ref, part, g) => { const key = ref + ':' + part; assert(!(rig.now - last[key] < 1000), 'one geometry a second for part ' + part); last[key] = rig.now; sent++; return geometry(ref, part, g); };
  rig.set(Object.assign({}, DRIVE, { 'source.demo': true })); rig.run(60);
  const shown = () => ['roads', 'car', 'drive', 'veil'].map((k) => rig.opts(k).visible !== false);
  assert.deepStrictEqual(shown(), [false, false, false, false]); assert(map.used, 'the position is ready before the map is');
  const quiet = sent; rig.run(200); assert.strictEqual(sent, quiet, 'no roads while they do not show');
  rig.page = 4; rig.run(300); assert.deepStrictEqual(shown(), [true, true, false, true]); assert(sent > quiet);
  assert.strictEqual(rig.text('street'), '0:Kennedy Expressway@0.5'); assert.strictEqual(rig.text('credit'), '0:(c) OpenStreetMap@0.5');
  assert(rig.effect(rig.quad('veil'), 'look')[1] > 60, 'a plate behind the street');
  assert.deepStrictEqual(rig.effect(e.refs.backdrop, 'look'), [1, 0]);
  rig.page = 5; rig.run(100); assert.deepStrictEqual(shown(), [false, false, true, true]); assert.strictEqual(rig.text('cruiseSet'), '0:65|1:mph@0');
  // The renderer turning the roads down costs the map, not the gauges.
  rig.page = 4; rig.run(60); rig.cr.emit('refused', 'mesh', rig.quad('roads'), 'out of memory');
  rig.run(60); assert(e.shown && !e.failed); assert.strictEqual(rig.text('note'), '0:The map has a problem@0.5'); assert.deepStrictEqual(shown(), [false, false, false, true]);
  rig.set({ 'vehicle.drive_mode': 'SPORT' }); rig.run(80); assert.deepStrictEqual(shown(), [false, false, false, false]);
  assert.strictEqual(e.memoryStats().rendererBytes, Array.from(rig.cr.layers.values()).filter((l) => l.kind === 'asset').reduce((n, a) => n + a.image.length * 2, 0) + e.geoBundle.stats.totalBytes + native.driveBytes() + map.bytes());
  rig.theme = BUNDLED_THEMES.find((t) => t.id === 'corsa-red-3d'); rig.run(3); assert(!map.used); e.stop(); assert.strictEqual(rig.cr.layers.size, 0); void s;
});

test('Without a map, a camera or either feed the pages say so, and an error in the road rests only the road', () => {
  let rig = makeRig(); rig.set(DRIVE); rig.page = 4; rig.run(60);
  assert.strictEqual(rig.text('note'), '0:Live map is off@0.5'); rig.page = 5; rig.run(60); assert(/No camera data/.test(rig.text('note'))); rig.engine.stop();
  const warned = [], feed = { tires: { value: () => null }, cruise: () => null, open() {}, tick() {}, rest() { warned.push('rest'); }, look() { throw new TypeError('bad'); } };
  rig = makeRig({ driveFeed: feed, log: { info() {}, warn: (m) => warned.push(m) } }); rig.set(DRIVE); rig.page = 5; rig.run(200);
  assert(rig.engine.shown && !rig.engine.failed && /problem/.test(rig.text('note'))); assert.strictEqual(warned.filter((m) => /TypeError/.test(m)).length, 1, 'once, not with every picture');
  feed.look = () => ({ seen: null, note: 'camera', own: null }); rig.tick(61000); rig.run(5); assert(/Waiting for the camera/.test(rig.text('note')));
  rig.engine.stop();
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) { try { await fn(); console.log('PASS: ' + name); } catch (e) { failed++; console.log('FAIL: ' + name + '\n' + e.stack); } }
  console.log(failed ? failed + ' failed' : 'All ' + tests.length + ' passed on Node ' + process.version);
  process.exit(failed ? 1 : 0);
})();
