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
    assert(mesh.stats.partCount <= 16 && mesh.stats.totalBytes < 512 * 1024, JSON.stringify(mesh.stats));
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
  rig.set({ 'vehicle.drive_mode': 'SPORT' });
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

test('Four BC pages, reported lamps only, and a speed limit that expires', () => {
  const rig = makeRig();
  rig.set(Object.assign({}, DRIVE, { 'engine.coolant.temp': 90, 'chassis.g.lateral': 0.4, 'chassis.g.longitudinal': -0.2, 'chassis.g.peak': 0.8 })); rig.run(60);
  const heads = [];
  for (rig.page = 0; rig.page < 4; rig.page++) { rig.tick(); heads.push(rig.text('page')); assert.strictEqual(rig.effect(rig.engine.refs.glass, 'state')[0], rig.page); }
  assert.deepStrictEqual(heads, ['0:Performance@0', '0:Vitals@0', '0:Trip@0', '0:G-Force@0']);
  rig.page = 3; rig.tick(); assert(/0\.80/.test(rig.text('peak'))); assert.strictEqual(rig.text('value0'), '0:+0.40|1:g@1');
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
  for (const car of cars) for (const km of [false, true]) for (let page = 0; page < 4; page++) {
    const f = Bracket.frame(THEME, Object.assign({ effects: { left: 1, right: 0 }, clockLabel: '12:34 PM' }, car), km, page, '12:34', 0);
    Object.keys(f.text).forEach((key) => f.text[key].forEach((p) => Array.from(p.text).forEach((ch) => assert(ch === ' ' || fm.chars.indexOf(ch) >= 0, key + ' lacks ' + JSON.stringify(ch) + ' in ' + p.text))));
    Object.keys(Bracket.layout).forEach((key) => assert(f.text[key] && f.ink(key, false).length === 4 && f.ink(key, true).length === 4, key));
  }
});

test('Instruments and readouts clear the estimated G12 mask, and the bottom row leaves the car strip alone', () => {
  const visible = (x, y) => y >= 215 * Math.pow(Math.max(0, 1 - Math.min(x, 1920 - x) / 670), 2.65) && !(Math.abs(x - 960) < 222 && y < 192);
  for (const km of [false, true]) {
    const mesh = Bracket.buildMesh(THEME, km, fm);
    ['ribbons', 'figures', 'gauges', 'lamps'].forEach((k) => {
      const p = mesh.parts[k].positions, c = mesh.parts[k].colors;
      for (let i = 0; i < p.length / 3; i++) if (c[i * 4 + 3] > 0.5) {
        const x = 960 + p[i * 3] * 250, y = 323 - p[i * 3 + 1] * 250;
        assert(visible(x, y + (k === 'figures' ? 12 : 0)) && y < 646, k + ' ' + x + ' ' + y);
      }
    });
  }
  Object.keys(Bracket.layout).forEach((key) => {
    const [x, y, w, h] = Bracket.layout[key].box;
    assert([x, y, w, h].every(Number.isInteger) && x >= 0 && x + w <= 1920 && y + h * 0.8 <= 720, key);
    assert(Bracket.layout[key].strip ? y > 646 && !Bracket.shows(key, 646) && Bracket.shows(key, 720) : y + h * 0.8 < 646 && visible(x + w / 2, y + h * 0.22), key);
  });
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
    const memory = assets.reduce((n, a) => n + a.image.length * 2, e.geoBundle.stats.totalBytes);
    assert.strictEqual(memory, e.memoryStats().rendererBytes);
    assert(memory < LIMITS.pixels / 6, 'leaves most of the shared memory to other apps: ' + memory);
    const programs = new Set();
    layers.forEach((l) => {
      if (l.kind === 'effect') programs.add(l.opts.fs);
      l.parts.forEach((p) => { programs.add(p.msg.vs + p.msg.fs); assert(p.geometry && p.transform); });
      assert(l.parts.size <= LIMITS.parts);
      Object.keys(l.uniforms).forEach((k) => assert(l.uniforms[k].v.split(' ').map(Number).every(Number.isFinite), k));
    });
    assert(programs.size <= LIMITS.burst);
    programs.forEach((src) => assert(src.length < LIMITS.shader / 8));
    const mesh = rig.cr.layers.get(e.refs.mesh).opts;
    near(2 * mesh.cz * Math.tan((mesh.fov * Math.PI) / 360) * 250, mesh.h, 0.01, 'one panel pixel per pixel');
  }
  e.stop();
  assert(!/texture2D|for|while/.test(GL.BRACKET_BG.replace(/#[^\n]*/g, '')), 'nothing heavy covers the whole panel');
  Object.keys(GL).forEach((k) => assert(!/undefined|NaN/.test(GL[k]) && !/\b(sin|cos|tan|atan|pow)\s*\(/.test(k === 'BRACKET_TEXT' ? '' : GL[k]), k));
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

let failed = 0;
tests.forEach(([name, fn]) => { try { fn(); console.log('PASS: ' + name); } catch (e) { failed++; console.log('FAIL: ' + name + '\n' + e.stack); } });
console.log(failed ? failed + ' failed' : 'All ' + tests.length + ' passed on Node ' + process.version);
process.exit(failed ? 1 : 0);
