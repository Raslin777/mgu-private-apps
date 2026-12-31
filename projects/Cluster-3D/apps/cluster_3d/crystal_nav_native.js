'use strict';

// Crystal Deck Nav on the head unit. Uploads the glass once, new roads when the
// car has moved on, and one short message a part and frame for the car's place.
// Gauges, signs and readouts are Crystal Deck's own (crystal_deck_native.js).
const CrystalDeck = require('./crystal_deck');
const deckNative = require('./crystal_deck_native');
const deckGL = require('./crystal_deck_gl');
const GL = require('./crystal_nav_gl');
const Nav = require('./crystal_nav');
const { TEXT_FS } = require('./shaders_3d');
const typeMetrics = require('./crystal_deck_type');
const file = require('./packed');

// The street's name has a plate of its own here, below the car.
const LEFT_OUT = ['signRoad', 'roadName', 'roadDist'];
const kept = (o) => Object.keys(o).filter((key) => LEFT_OUT.indexOf(key) < 0);
const AREAS = { speed: 'NAV_SPEED', revs: 'NAV_REVS', temps: 'NAV_TEMPS', fuel: 'NAV_FUEL' };
const PLATE_BYTES = CrystalDeck.PLATE_W * CrystalDeck.PLATE_H * 2;
// Parts of the road mesh, drawn in this order.
const PARTS = Nav.PARTS.map((key) => [key, 'NAV_STREET_VS', 'NAV_STREET_FS']).concat([['line', 'NAV_ROUTE_VS', 'NAV_ROUTE_FS']]);
const LINE = PARTS.length - 1;
const REST_MS = 60000; // how long the map stays off after an error in it
// The renderer refuses a part's new geometry within a second of its last. A little
// over that, because it counts from when it gets round to each message.
const PACE_MS = 1250;
const SANS = { cap: 42 / 64, mid: 30 / 64 };
const ARROW = 76;
const PILL = 34;

function build(engine, bundle, height) {
  const cr = engine.cr, refs = engine.refs, target = engine.target, sans = engine.fontMetrics;
  const fit = engine.layout.deck;
  const deck = refs.deck = { quads: {}, assets: {}, shown: {} };
  if (engine.navMap) engine.navMap.use(true);
  function upload(key, format, w, h, pixels) {
    const ref = cr.asset({ target: target, format: format, w: w, h: h, sampling: 'bilinear', wrap: 'clamp' });
    cr.pixels(ref, null, pixels);
    if (key === 'fontAsset') refs[key] = ref;
    else deck.assets[key] = ref;
    return ref;
  }
  const font = upload('fontAsset', 'r8', sans.cols * sans.cellW, sans.rows * sans.cellH, engine.fontPixels);
  const type = upload('deckType', 'r8', typeMetrics.cols * typeMetrics.cellW, typeMetrics.rows * typeMetrics.cellH, file('crystal_deck_type.wad'));
  const plate = upload('navGlass', 'etc2rgba', CrystalDeck.PLATE_W, CrystalDeck.PLATE_H, file('crystal_nav_glass.wad'));
  const clear = upload('navClear', 'etc2rgba', CrystalDeck.PLATE_W, CrystalDeck.PLATE_H, file('crystal_nav_clear.wad'));
  const lights = upload('deckLights', 'rgba8', CrystalDeck.LIGHT_W, CrystalDeck.LIGHT_H, file('crystal_deck_lights.wad'));
  const marks = file('crystal_deck_tiles.wad');
  if (engine.visionEmblemPixels) CrystalDeck.emblem(marks, engine.visionEmblemPixels);
  const tiles = upload('deckTiles', 'rgba8', CrystalDeck.TILES_W, CrystalDeck.TILES_H, marks);

  refs.backdrop = cr.effect({
    target: target, klass: 'content', z: 0, x: 0, y: 0, w: 1920, h: height,
    exclusive: true, contend: engine.panelContend, blend: 'none', fs: GL.NAV_BG,
  });
  cr.uniform(refs.backdrop, 'u_rect', [0, 0, 1920, height]);
  cr.uniform(refs.backdrop, 'u_fit', [fit.y, fit.scale]);

  // The camera is in the vertex shader. This one only turns its result into the panel's.
  const roads = deck.quads.roads = cr.mesh({
    target: target, klass: 'content', z: 1, x: 0, y: fit.y, w: 1920, h: Math.round(646 * fit.scale),
    projection: 'perspective', fov: Nav.FOV, near: 0.05, far: 100, cx: 0, cy: 0, cz: 0, crx: 0, cry: 0, crz: 0,
  });
  PARTS.forEach((it, i) => {
    cr.part(roads, i + 3, { vs: GL[it[1]], fs: GL[it[2]], depth: false, cull: 'none', blend: 'alpha' });
    cr.geometry(roads, i + 3, Nav.EMPTY);
  });
  deck.roads = deck.line = -1;
  // The stand-ins above count as each part's first geometry.
  const now = engine.now();
  deck.sent = PARTS.map(() => ({ at: now, shape: Nav.EMPTY }));
  deck.want = PARTS.map(() => null);

  deck.quads.car = cr.effect({
    target: target, klass: 'content', z: 2, x: 960 - ARROW / 2, y: Math.round(fit.y + Nav.CAR_Y * fit.scale) - ARROW / 2, w: ARROW, h: ARROW,
    visible: false, blend: 'premultiplied', fs: GL.NAV_ARROW,
  });
  cr.uniform(deck.quads.car, 'u_size', [ARROW, ARROW]);

  // Glass over the map. The gauges' areas are left out of it: they bring their own.
  const glass = deck.quads.glass = cr.effect({
    target: target, klass: 'content', z: 3, x: 0, y: 0, w: 1920, h: height, blend: 'premultiplied', fs: GL.NAV_GLASS,
  });
  cr.bind(glass, 'u_plate', plate);
  cr.bind(glass, 'u_clear', clear);
  cr.uniform(glass, 'u_rect', [0, 0, 1920, height]);
  cr.uniform(glass, 'u_fit', [fit.y, fit.scale]);
  Object.keys(AREAS).forEach((key, i) => {
    const o = CrystalDeck.areas[key], box = fit.box(o), rect = [box.x, box.y, box.w, box.h];
    cr.uniform(glass, 'u_hole' + i, rect);
    const ref = deck.quads[key] = cr.effect({ target: target, klass: 'content', z: 3, x: box.x, y: box.y, w: box.w, h: box.h, blend: 'premultiplied', fs: GL[AREAS[key]] });
    cr.bind(ref, 'u_plate', plate);
    cr.bind(ref, 'u_clear', clear);
    cr.bind(ref, 'u_lights', lights);
    cr.uniform(ref, 'u_rect', rect);
    cr.uniform(ref, 'u_fit', [fit.y, fit.scale]);
  });
  kept(CrystalDeck.tiles).forEach((key) => {
    const o = CrystalDeck.tiles[key], box = fit.box(o);
    const ref = deck.quads[key] = cr.effect({
      target: target, klass: 'content', z: 4, x: box.x, y: box.y, w: box.w, h: box.h, visible: false, fs: deckGL.DECK_TILE,
    });
    cr.bind(ref, 'u_tiles', tiles);
    cr.uniform(ref, 'u_tile', CrystalDeck.tileRect(o));
    deck.shown[key] = false;
  });
  const street = Nav.layout.street;
  deck.quads.pill = cr.effect({
    target: target, klass: 'content', z: 4, x: 960 - 200, y: Math.round(fit.y + street.y * fit.scale) - PILL / 2, w: 400, h: PILL, visible: false, fs: GL.NAV_PILL,
  });
  cr.uniform(deck.quads.pill, 'u_size', [400, PILL]);

  refs.mesh = cr.mesh({
    target: target, klass: 'content', z: 12, x: 0, y: fit.y, w: 1920, h: Math.round(646 * fit.scale),
    projection: 'ortho', ortho_h: 646, near: 0.1, far: 50, cx: 0, cy: 0, cz: 5, crx: 0, cry: 0, crz: 0,
  });
  [['figures', font], ['icons', type]].forEach((it, i) => {
    cr.part(refs.mesh, i + 1, { vs: deckGL.DECK_LABEL_VS, fs: deckGL.DECK_LABEL_FS, depth: false, cull: 'none', blend: 'alpha' });
    cr.geometry(refs.mesh, i + 1, bundle.parts[it[0]]);
    cr.bind(refs.mesh, 'u_font', it[1], i + 1);
  });

  function text(key, o, box, m, asset) {
    const ref = cr.effect({ target: target, klass: 'content', z: o.z, x: box.x, y: box.y, w: box.w, h: box.h, fs: TEXT_FS });
    cr.bind(ref, 'u_font', asset);
    cr.uniform(ref, 'u_size', [o.w, o.h]);
    cr.uniform(ref, 'u_keep', [1]);
    cr.uniform(ref, 'u_font_cells', [m.cols, m.cellW / m.cellH, m.rows]);
    cr.uniform(ref, 'u_scale2', [o.scale2]);
    cr.uniform(ref, 'u_glow', [0, 0, 0, 0]);
    return { ref: ref, w: o.w, h: o.h, scale2: o.scale2, tracking: o.tracking, metrics: m, x: box.x };
  }
  kept(CrystalDeck.layout).forEach((key) => {
    const o = CrystalDeck.layout[key];
    refs.texts[key] = text(key, o, fit.box(o), o.font === 'type' ? typeMetrics : sans, o.font === 'type' ? type : font);
  });
  // The map's own words. Kept apart from the readouts, which Crystal Deck fills.
  deck.words = {};
  Object.keys(Nav.layout).forEach((key) => {
    const o = box(key);
    deck.words[key] = refs.texts['nav_' + key] = text(key, o, fit.box(o), sans, font);
    cr.uniform(deck.words[key].ref, 'u_color', key === 'credit' ? [0.55, 0.62, 0.69, 0.8] : key === 'hint' ? [0.7, 0.745, 0.79, 1] : [0.93, 0.95, 0.97, 1]);
  });
}

function box(key) {
  const o = Nav.layout[key], h = Math.round(o.cap / SANS.cap);
  return { x: Math.round(o.x - o.w / 2), y: Math.round(o.y - h * SANS.mid), w: o.w, h: h, z: 6, scale2: 0.8, tracking: key === 'street' ? 0.01 : 0.03 };
}

function visible(engine, key, on) {
  const deck = engine.refs.deck;
  if (deck.shown[key] === on) return;
  deck.shown[key] = on;
  engine.cr.set(deck.quads[key], { visible: on });
}

// The gauges matter more than the map. An error in the map takes only the map
// away, for a minute, and is logged by its kind: its text could name a square.
function frameOf(engine, t, dt, kmh) {
  const none = (note) => ({ car: null, height: Nav.heightFor(0), note: note, roads: null, line: null, street: '' });
  const map = engine.navMap, deck = engine.refs.deck;
  if (!map) return none('off');
  if (deck.rest && t >= deck.rest.from && t < deck.rest.until) return none('fault');
  try { return map.frame(t, dt, kmh); } catch (e) {
    rest(engine, t, 'an error (' + String((e && e.name) || 'Error').replace(/[^A-Za-z]/g, '').slice(0, 24) + ')');
    return none('fault');
  }
}

function rest(engine, t, why) {
  const deck = engine.refs.deck;
  deck.rest = { from: t, until: t + REST_MS };
  deck.want = PARTS.map(() => null);
  engine.log.warn('Cluster 3D: the live map rests after ' + why);
  try { engine.navMap.reset(); } catch (again) { /* the next try starts afresh anyway */ }
}

// One part a picture: packing all of them at once would hold the gauges up.
// The clock can be set back while driving, so only the distance in time counts.
function send(engine, t) {
  const deck = engine.refs.deck;
  for (let i = 0; i < PARTS.length; i++) {
    const last = deck.sent[i], shape = deck.want[i];
    if (!shape) continue;
    if (shape === last.shape) { deck.want[i] = null; continue; }
    if (Math.abs(t - last.at) < PACE_MS) continue;
    deck.want[i] = null;
    deck.sent[i] = { at: t, shape: shape };
    engine.cr.geometry(deck.quads.roads, i + 3, shape);
    return;
  }
}

// The renderer turned down geometry of the map. True if this was the map's and is
// dealt with here: the gauges stay on the panel either way.
function refused(engine, ref, reason) {
  const deck = engine.refs.deck;
  if (!deck || !deck.sent || deck.quads.roads !== ref) return false;
  const t = engine.now();
  if (/once a second/.test(reason || '')) {
    // A busy renderer took two messages closer together than they were sent. It
    // does not say which part it was, so all of them go once more.
    deck.sent = deck.sent.map((last, i) => {
      if (!deck.want[i]) deck.want[i] = last.shape;
      return { at: t, shape: null };
    });
    return true;
  }
  if (!deck.rest || t < deck.rest.from || t >= deck.rest.until) rest(engine, t, 'the renderer refused its roads: ' + String(reason || 'no reason given').replace(/\s+/g, ' ').slice(0, 120));
  deck.sent = deck.sent.map((last) => ({ at: last.at, shape: null }));
  return true;
}

function tick(engine, theme, t, km, page, dt) {
  deckNative.tick(engine, theme, t, km, page, dt);
  const deck = engine.refs.deck, roads = deck.quads.roads;
  const speed = engine.signals.get('vehicle.speed');
  const kmh = speed && speed.valid !== false && typeof speed.value === 'number' && isFinite(speed.value) ? speed.value : null;
  const m = frameOf(engine, t, dt, kmh);
  if (m.roads && m.roads.version !== deck.roads) {
    deck.roads = m.roads.version;
    Nav.PARTS.forEach((key, i) => { deck.want[i] = m.roads.parts[key]; });
  }
  if (m.line && m.line.version !== deck.line) {
    deck.line = m.line.version;
    deck.want[LINE] = m.line.part;
  }
  send(engine, t);
  if (m.car) {
    const look = Nav.view(m.height), minor = 1 - 0.55 * Nav.ease(430, 640, m.height);
    PARTS.forEach((it, i) => {
      engine._setUniform(roads, 'u_car', m.car, i + 3);
      engine._setUniform(roads, 'u_view', look, i + 3);
      engine._setUniform(roads, 'u_look', [i === LINE ? 20 : 1, minor], i + 3);
    });
    engine.smooth.navFlow = ((engine.smooth.navFlow || 0) + (kmh || 0) / 3.6 * 1.4 * 0.0349 * dt / 1000) % 6.28319;
    engine._setUniform(roads, 'u_flow', [engine.smooth.navFlow], LINE + 3);
  }
  visible(engine, 'roads', !!m.car);
  visible(engine, 'car', !!m.car);
  const note = Nav.NOTES[m.note] || ['', ''];
  const street = m.car && typeof m.street === 'string' ? m.street.slice(0, 28) : '';
  const lay = engine._setText('nav_street', [{ text: street, secondary: false }], 0.5);
  if (lay) {
    // The plate follows the length of the name.
    const seen = Array.from(lay.centres).filter((v, i) => lay.codes[i] >= 0), slot = deck.words.street;
    engine._setUniform(deck.quads.pill, 'u_half', [seen.length ? Math.min(196, (seen[seen.length - 1] - seen[0]) * slot.h / 2 + 24) : 0]);
  }
  visible(engine, 'pill', !!street);
  engine._setText('nav_note', [{ text: note[0], secondary: false }], 0.5);
  engine._setText('nav_hint', [{ text: note[1], secondary: false }], 0.5);
  engine._setText('nav_credit', [{ text: m.car && !m.note ? '(c) OpenStreetMap' : '', secondary: false }], 0.5);
}

function drop(engine) {
  if (engine.navMap) engine.navMap.use(false);
}

const LAYERS = 1 + 1 + 1 + 1 + Object.keys(AREAS).length + kept(CrystalDeck.tiles).length + 1 + 1 + kept(CrystalDeck.layout).length + Object.keys(Nav.layout).length;
// Chicane Pro's map uses the same feed, pacing and way of failing (bracket_native.js).
module.exports = { frameOf: frameOf, send: send, visible: visible, rest: rest, build: build, tick: tick, drop: drop, refused: refused, PACE_MS: PACE_MS, BYTES: deckNative.BYTES, PLATE_BYTES: PLATE_BYTES, LAYERS: LAYERS, PARTS: PARTS.length, AREAS: AREAS, box: box, kept: kept };
