'use strict';

const Bracket = require('./bracket');
const Common = require('./alpine');
const Nav = require('./crystal_nav');
const Drive = require('./bracket_drive');
const { limitFor } = require('./crystal_deck');
const { NOTES } = require('./drive_feed');
const nav = require('./crystal_nav_native');
const packed = require('./packed');
const S = require('./bracket_gl');

const LIMIT_MS = 120000; // a sign seen longer ago may no longer apply
const SHADERS = { plate: S.BRACKET_PLATE, ribbons: S.BRACKET_RIBBON, figures: S.BRACKET_FIGURE, gauges: S.BRACKET_LAMP, lamps: S.BRACKET_LAMP };
// The map's parts are 3 to 7 (crystal_nav_native.js). The numbers of the other two meshes keep clear of them.
const ROAD = 11;
const partId = (key) => Bracket.partKeys.indexOf(key) + 31;
const textKeys = (height) => Object.keys(Bracket.layout).filter((key) => Bracket.shows(key, height));
const slotId = (key) => Drive.SLOTS.findIndex((s) => s[0] === key) + ROAD + 1;
const ROADS = Nav.PARTS.concat(['line']); // the map's parts, numbered as in crystal_nav_native.js
const LINE = ROADS.length - 1;
const ARROW = 76;
const REST_MS = 60000; // how long the driving view stays off after an error in it
// Ground, map, arrow, road, veil, gauges, two readout graphics, sign, and one layer per line of text.
const layerCount = (height) => 9 + textKeys(height).length;
const area = (box) => ({ x: box[0], y: box[1], w: box[2], h: box[3] });

let models = null, road = null;
function shapes() {
  if (!models) { models = Drive.models(packed('drive_models.wad')); road = Drive.road(); }
  return { models: models, road: road };
}
// Bytes the driving view's geometry takes in the renderer.
function driveBytes() {
  const size = (g) => ['positions', 'normals', 'texcoords', 'colors', 'indices'].reduce((n, a) => n + g[a].byteLength, 0), all = shapes();
  return Drive.SLOTS.reduce((n, s) => n + size(all.models[s[1]]), size(all.road));
}
const PARTS = ROADS.length + Drive.SLOTS.length + 1;

function build(engine, bundle, height) {
  const cr = engine.cr, refs = engine.refs, fm = engine.fontMetrics, target = engine.target;
  refs.fontAsset = cr.asset({ target: target, format: 'r8', w: fm.cols * fm.cellW, h: fm.rows * fm.cellH, sampling: 'bilinear', wrap: 'clamp' });
  cr.pixels(refs.fontAsset, null, engine.fontPixels);
  // The map's layers go by the name Crystal Deck Nav has for them, so that its
  // feed, its faults and its clean-up work here as they do there.
  const deck = refs.deck = { quads: {}, assets: {}, shown: { roads: false, car: false, drive: false, veil: false } };
  if (engine.navMap) engine.navMap.use(true);
  if (engine.driveFeed) engine.driveFeed.open();
  engine.smooth.views = null;

  refs.backdrop = cr.effect({
    target: target, klass: 'content', z: 0, x: 0, y: 0, w: 1920, h: height,
    exclusive: true, contend: engine.panelContend, blend: 'none', fs: S.BRACKET_BG,
  });
  cr.uniform(refs.backdrop, 'u_tall', [height]);

  const stage = Bracket.stage;
  deck.quads.roads = cr.mesh(Object.assign({
    target: target, klass: 'content', z: 1, visible: false, projection: 'perspective', fov: (2 * Math.atan(stage[3] / 2 / Nav.FOCAL) * 180) / Math.PI,
    near: 0.05, far: 100, cx: 0, cy: 0, cz: 0, crx: 0, cry: 0, crz: 0,
  }, area(stage)));
  ROADS.forEach((key, i) => {
    const line = i === LINE;
    cr.part(deck.quads.roads, i + 3, { vs: line ? S.BRACKET_ROUTE_VS : S.BRACKET_STREET_VS, fs: line ? S.BRACKET_ROUTE_FS : S.BRACKET_STREET_FS, depth: false, cull: 'none', blend: 'alpha' });
    cr.geometry(deck.quads.roads, i + 3, Nav.EMPTY);
  });
  deck.roads = deck.line = -1;
  const now = engine.now();
  deck.sent = ROADS.map(() => ({ at: now, shape: Nav.EMPTY }));
  deck.want = ROADS.map(() => null);
  deck.quads.car = cr.effect({
    target: target, klass: 'content', z: 2, x: 960 - ARROW / 2, y: Nav.CAR_Y - ARROW / 2, w: ARROW, h: ARROW, visible: false, blend: 'premultiplied', fs: S.BRACKET_ARROW,
  });
  cr.uniform(deck.quads.car, 'u_size', [ARROW, ARROW]);

  const all = shapes();
  const drive = deck.quads.drive = cr.mesh(Object.assign({
    target: target, klass: 'content', z: 2, visible: false, projection: 'perspective', fov: Drive.fov(stage[3]), near: 0.1, far: 100, cx: 0, cy: 0, cz: 0, crx: 0, cry: 0, crz: 0,
  }, area(stage)));
  cr.part(drive, ROAD, { vs: S.BRACKET_ROAD_VS, fs: S.BRACKET_ROAD, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
  cr.geometry(drive, ROAD, all.road);
  Drive.SLOTS.forEach(([key, model]) => {
    cr.part(drive, slotId(key), { vs: S.BRACKET_CAR_VS, fs: S.BRACKET_CAR, depth: true, cull: 'none', blend: 'alpha' });
    cr.geometry(drive, slotId(key), all.models[model]);
  });
  deck.quads.veil = cr.effect(Object.assign({ target: target, klass: 'content', z: 3, visible: false, blend: 'premultiplied', fs: S.BRACKET_VEIL }, area(stage)));

  refs.mesh = cr.mesh(Object.assign({
    target: target, klass: 'content', z: 10, x: 0, y: 0, w: 1920, h: height, projection: 'perspective', near: 0.1, far: 50,
  }, Bracket.camera(height)));
  Bracket.partKeys.forEach((key) => {
    const id = partId(key);
    cr.part(refs.mesh, id, { vs: key === 'figures' ? S.BRACKET_LETTER_VS : S.BRACKET_VS, fs: SHADERS[key], depth: false, cull: 'none', blend: 'alpha' });
    cr.geometry(refs.mesh, id, bundle.parts[key]);
    cr.transform(refs.mesh, id, Bracket.pose(height));
  });
  cr.bind(refs.mesh, 'u_font', refs.fontAsset, partId('figures'));

  refs.glass = cr.effect(Object.assign({ target: target, klass: 'content', z: 15, fs: S.BRACKET_SCREEN }, area(Bracket.screen)));
  deck.quads.widget = cr.effect(Object.assign({ target: target, klass: 'content', z: 15, fs: S.BRACKET_WIDGET }, area(Bracket.widget)));
  refs.sign = cr.effect(Object.assign({ target: target, klass: 'content', z: 16, fs: S.BRACKET_SIGN }, area(Bracket.sign)));
  textKeys(height).forEach((key) => {
    const slot = Bracket.layout[key], box = slot.box;
    const ref = cr.effect(Object.assign({ target: target, klass: 'content', z: 20, fs: S.BRACKET_TEXT }, area(box)));
    cr.bind(ref, 'u_font', refs.fontAsset);
    cr.uniform(ref, 'u_size', [box[2], box[3]]);
    cr.uniform(ref, 'u_keep', [1]);
    cr.uniform(ref, 'u_font_cells', [fm.cols, fm.cellW / fm.cellH, fm.rows]);
    cr.uniform(ref, 'u_scale2', [slot.scale]);
    cr.uniform(ref, 'u_glow', [0, 0, 0, 0]);
    refs.texts[key] = { ref: ref, w: box[2], h: box[3], scale2: slot.scale, tracking: slot.tracking, tabular: false, box: box };
  });
}

// Moves a layer only when its place in whole pixels has changed.
function move(engine, holder, name, ref, box) {
  const old = holder[name];
  if (old && old[0] === box[0] && old[1] === box[1] && old[2] === box[2] && old[3] === box[3]) return false;
  holder[name] = box;
  engine.cr.set(ref, area(box));
  return true;
}

// The live map while it shows, or fades.
function map(engine, t, dt, kmh, view) {
  const deck = engine.refs.deck, roads = deck.quads.roads;
  const on = view.map * view.normal > 0.003;
  if (!on) {
    nav.visible(engine, 'roads', false);
    nav.visible(engine, 'car', false);
    return null;
  }
  const m = nav.frameOf(engine, t, dt, kmh);
  if (m.roads && m.roads.version !== deck.roads) {
    deck.roads = m.roads.version;
    Nav.PARTS.forEach((key, i) => { deck.want[i] = m.roads.parts[key]; });
  }
  if (m.line && m.line.version !== deck.line) {
    deck.line = m.line.version;
    deck.want[LINE] = m.line.part;
  }
  nav.send(engine, t);
  if (m.car) {
    // The map opens from a little higher up.
    const height = m.height * (1 + 0.5 * (1 - view.map)), look = Nav.view(height), minor = 1 - 0.55 * Nav.ease(430, 640, height);
    ROADS.forEach((key, i) => {
      engine._setUniform(roads, 'u_car', m.car, i + 3);
      engine._setUniform(roads, 'u_view', look, i + 3);
      engine._setUniform(roads, 'u_look', [i === LINE ? 20 : 1, minor], i + 3);
    });
    engine.smooth.navFlow = ((engine.smooth.navFlow || 0) + (((kmh || 0) / 3.6) * 1.4 * 0.0349 * dt) / 1000) % 6.28319;
    engine._setUniform(roads, 'u_flow', [engine.smooth.navFlow], LINE + 3);
    engine._setUniform(deck.quads.car, 'u_on', [view.map * view.normal]);
  }
  nav.visible(engine, 'roads', !!m.car);
  nav.visible(engine, 'car', !!m.car);
  const note = Nav.NOTES[m.note] || ['', ''];
  return { street: m.car ? m.street : '', credit: !!m.car && !m.note, note: note[0], hint: note[1] };
}

// The road ahead while it shows, or fades. An error in it takes only itself away.
function drive(engine, t, dt, kmh, view, car) {
  const deck = engine.refs.deck, mesh = deck.quads.drive, feed = engine.driveFeed, sm = engine.smooth;
  const show = view.drive * view.normal;
  if (feed) feed.tick();
  if (show <= 0.003) { nav.visible(engine, 'drive', false); sm.road = null; return null; }
  if (!feed) { nav.visible(engine, 'drive', false); return { note: NOTES.off[0], hint: NOTES.off[1] }; }
  if (sm.driveRest && t >= sm.driveRest && t < sm.driveRest + REST_MS) { nav.visible(engine, 'drive', false); return { note: 'The driving view has a problem', hint: 'It starts again by itself' }; }
  try {
    const r = feed.look(t, dt, kmh);
    if (!sm.road) sm.road = new Drive.Road();
    sm.road.step(r.seen, dt, kmh);
    const f = sm.road.frame(view.drive, Object.assign({ brake: car.brake, left: car.effects.left > 0.5, right: car.effects.right > 0.5 }, r.own));
    const put = (part, values) => Object.keys(values).forEach((name) => engine._setUniform(mesh, 'u_' + name, values[name], part));
    put(ROAD, f.road);
    Object.keys(f.slots).forEach((key) => put(slotId(key), f.slots[key]));
    nav.visible(engine, 'drive', true);
    const note = NOTES[r.note] || ['', ''];
    return { note: note[0], hint: note[1] };
  } catch (e) {
    sm.driveRest = t; sm.road = null;
    engine.log.warn('Cluster 3D: the driving view rests after an error (' + String((e && e.name) || 'Error').replace(/[^A-Za-z]/g, '').slice(0, 24) + ')');
    try { feed.rest(); } catch (again) { /* it opens afresh anyway */ }
    nav.visible(engine, 'drive', false);
    return { note: 'The driving view has a problem', hint: 'It starts again by itself' };
  }
}

// index: how often the BC button has moved on within the pages of this view.
function tick(engine, theme, t, km, index, dt) {
  const s = engine.signals, sm = engine.smooth, refs = engine.refs;
  const read = (key) => {
    const entry = s.get(key);
    return entry && entry.valid !== false ? entry.value : null;
  };
  const recent = (key, maxAge) => {
    const entry = s.get(key);
    return entry && t >= entry.at && t - entry.at <= maxAge ? read(key) : null;
  };
  // The kit repeats its last reading while a provider is gone. A held one
  // must never look live, so it shows dashes and the ribbon goes dark. The
  // demo drive supplies its own values and is labeled.
  const demo = read('source.demo') === true;
  const lost = (provider, name) => read('provider.' + provider + '.lost') === true || read('reading.' + name) === false;
  const live = (provider, name, key) => (demo || !lost(provider, name) ? read(key) : null);
  const speed = live('speed', 'speed', 'vehicle.speed'), rpm = live('engine', 'rpm', 'engine.rpm');
  sm.effects = Common.effects(sm.effects, recent('light.indicators', 90000) || 'off', 0, t);
  const odo = read('vehicle.odometer');
  // The trip starts over from the real odometer when the demo drive ends.
  if (sm.demo && !demo) engine.alpineStartKm = null;
  sm.demo = demo;
  if (odo != null && (engine.alpineStartKm == null || odo < engine.alpineStartKm)) engine.alpineStartKm = odo;
  // Only reported lamps light a telltale, never an assumption.
  const left = read('light.dipped.left'), right = read('light.dipped.right'), main = read('light.main');
  const vehicleLow = read('light.vehicle.low');
  const low = vehicleLow == null ? read('light.switch.low') : vehicleLow;
  const clock = engine.localClock(t, km);
  const car = {
    demo: demo,
    effects: sm.effects,
    lowLeft: left != null ? left : right != null ? right : low,
    lowRight: right != null ? right : left != null ? left : low,
    highBeam: main == null ? read('light.vehicle.high') : main,
    dsc: read('vehicle.dsc'),
    litres: read('fuel.volume'),
    tripKm: odo == null ? null : odo - engine.alpineStartKm,
    mode: read('vehicle.drive_mode'),
    gear: live('gear', 'gear', 'transmission.gear'),
    prog: read('transmission.program'),
    brake: read('light.brake') === true,
    speed: speed == null ? null : sm.speed,
    rpm: rpm == null ? null : sm.rpm,
    rawRpm: rpm,
    fuel: read('fuel.level'),
    low: read('fuel.low'),
    rangeKm: read('vehicle.range'),
    odoKm: odo,
    avgL: read('fuel.avg_consumption'),
    extC: read('environment.outside.temp'),
    oil: live('engine', 'oil', 'engine.oil.temp'),
    coolant: live('engine', 'coolant', 'engine.coolant.temp'),
    boost: read('engine.boost'),
    torque: demo || read('reading.torque') !== false ? read('engine.torque') : null,
    gx: read('chassis.g.lateral') == null ? null : sm.gx,
    gy: read('chassis.g.longitudinal') == null ? null : sm.gy,
    peakG: read('chassis.g.peak'),
    limit: limitFor(recent('road.limit', LIMIT_MS), km),
    clockLabel: clock.label,
  };
  sm.bracket = Bracket.settle(sm.bracket, { fuel: car.fuel, oil: car.oil }, dt);
  car.settled = sm.bracket;
  if (!sm.views) sm.views = new Bracket.Views();
  const view = sm.views.step(dt, Bracket.isSport(car.mode), index);
  const feed = engine.driveFeed, kmh = typeof speed === 'number' && isFinite(speed) ? speed : null;
  car.tires = demo ? DEMO_TIRES : feed ? feed.tires.value() : null;
  car.cruise = demo ? { active: true, speed: km ? 105 : 65 } : feed ? feed.cruise() : null;
  car.nav = Object.assign({}, map(engine, t, dt, kmh, view), { next: read('navigation.next') });
  car.drive = drive(engine, t, dt, kmh, view, car);
  const frame = Bracket.frame(theme, car, km, view, clock.time, t, engine.fontMetrics);

  const deck = refs.deck;
  engine._setUniform(refs.backdrop, 'u_look', frame.stage.look);
  nav.visible(engine, 'veil', view.picture * view.normal > 0.003);
  Bracket.partKeys.forEach((key) => {
    Object.keys(frame[key]).forEach((name) => engine._setUniform(refs.mesh, 'u_' + name, frame[key][name], partId(key)));
  });
  Object.keys(frame.screen).forEach((name) => engine._setUniform(refs.glass, 'u_' + name, frame.screen[name]));
  Object.keys(frame.widget).forEach((name) => engine._setUniform(deck.quads.widget, 'u_' + name, frame.widget[name]));
  engine._setUniform(refs.sign, 'u_kind', frame.sign.kind);
  move(engine, deck, 'signBox', refs.sign, frame.signAt);
  Object.keys(refs.texts).forEach((key) => {
    const ref = refs.texts[key].ref;
    engine._setUniform(ref, 'u_color', frame.ink(key, false));
    engine._setUniform(ref, 'u_color2', frame.ink(key, true));
    const place = frame.place(key), slot = refs.texts[key];
    if (move(engine, slot, 'box', ref, place.box)) engine._setUniform(ref, 'u_size', place.box.slice(2));
    const lay = engine._setText(key, frame.text[key], place.align);
    if (key === 'street' && lay) slot.half = Bracket.plateHalf(lay, slot);
  });
  engine._setUniform(deck.quads.veil, 'u_look', [view.picture * view.normal, view.map > 0.02 ? refs.texts.street.half || 0 : 0]);
}

const DEMO_TIRES = Bracket.DEMO_TIRES;

module.exports = { build: build, tick: tick, layerCount: layerCount, partId: partId, slotId: slotId, driveBytes: driveBytes, PARTS: PARTS };
