'use strict';

// Crystal Deck on the head unit: uploads the traced plates once, then sends
// only the values that changed.
const CrystalDeck = require('./crystal_deck');
const GL = require('./crystal_deck_gl');
const { TEXT_FS } = require('./shaders_3d');
const typeMetrics = require('./crystal_deck_type');

const file = require('./packed');
// The renderer keeps the compressed scene once and the other textures twice.
const PLATE_BYTES = CrystalDeck.PLATE_W * CrystalDeck.PLATE_H;
const BYTES = CrystalDeck.LIGHT_W * CrystalDeck.LIGHT_H * 4 + CrystalDeck.TILES_W * CrystalDeck.TILES_H * 4 +
  typeMetrics.cols * typeMetrics.cellW * typeMetrics.rows * typeMetrics.cellH;
// The camera names a sign only while it sees it. Road Sight holds the last
// one this long. After that the limit may no longer apply.
const LIMIT_MS = 120000;

function build(engine, bundle, height) {
  const cr = engine.cr, refs = engine.refs, target = engine.target, sans = engine.fontMetrics;
  const fit = engine.layout.deck;
  const deck = refs.deck = { quads: {}, assets: {} };
  function upload(key, format, w, h, pixels) {
    const ref = cr.asset({ target: target, format: format, w: w, h: h, sampling: 'bilinear', wrap: 'clamp' });
    cr.pixels(ref, null, pixels);
    if (key === 'fontAsset') refs[key] = ref;
    else deck.assets[key] = ref;
    return ref;
  }
  const font = upload('fontAsset', 'r8', sans.cols * sans.cellW, sans.rows * sans.cellH, engine.fontPixels);
  const type = upload('deckType', 'r8', typeMetrics.cols * typeMetrics.cellW, typeMetrics.rows * typeMetrics.cellH, file('crystal_deck_type.wad'));
  const plate = upload('deckPlate', 'etc2rgba', CrystalDeck.PLATE_W, CrystalDeck.PLATE_H, file('crystal_deck_plate.wad'));
  const lights = upload('deckLights', 'rgba8', CrystalDeck.LIGHT_W, CrystalDeck.LIGHT_H, file('crystal_deck_lights.wad'));
  const marks = file('crystal_deck_tiles.wad');
  if (engine.visionEmblemPixels) CrystalDeck.emblem(marks, engine.visionEmblemPixels);
  const tiles = upload('deckTiles', 'rgba8', CrystalDeck.TILES_W, CrystalDeck.TILES_H, marks);

  refs.backdrop = cr.effect({
    target: target, klass: 'content', z: 0, x: 0, y: 0, w: 1920, h: height,
    exclusive: true, contend: engine.panelContend, blend: 'none', fs: GL.DECK_BG,
  });
  cr.bind(refs.backdrop, 'u_plate', plate);
  cr.uniform(refs.backdrop, 'u_rect', [0, 0, 1920, height]);
  cr.uniform(refs.backdrop, 'u_fit', [fit.y, fit.scale]);

  Object.keys(CrystalDeck.areas).forEach((key) => {
    const o = CrystalDeck.areas[key], box = fit.box(o);
    const ref = deck.quads[key] = cr.effect({ target: target, klass: 'content', z: o.z, x: box.x, y: box.y, w: box.w, h: box.h, fs: GL[o.fs] });
    cr.bind(ref, 'u_plate', plate);
    if (o.lights) cr.bind(ref, 'u_lights', lights);
    cr.uniform(ref, 'u_rect', [box.x, box.y, box.w, box.h]);
    cr.uniform(ref, 'u_fit', [fit.y, fit.scale]);
  });
  deck.shown = {};
  Object.keys(CrystalDeck.tiles).forEach((key) => {
    const o = CrystalDeck.tiles[key], box = fit.box(o);
    const ref = deck.quads[key] = cr.effect({
      target: target, klass: 'content', z: o.z, x: box.x, y: box.y, w: box.w, h: box.h, visible: false, fs: GL.DECK_TILE,
    });
    cr.bind(ref, 'u_tiles', tiles);
    cr.uniform(ref, 'u_tile', CrystalDeck.tileRect(o));
    deck.shown[key] = false;
  });

  const c = CrystalDeck.CUBE, cube = fit.box(c);
  refs.cube = cr.effect({
    target: target, klass: 'content', z: 8, x: cube.x, y: cube.y, w: cube.w, h: cube.h, visible: false, fs: GL.DECK_CUBE,
  });
  const word = CrystalDeck.word('M/S', typeMetrics);
  cr.bind(refs.cube, 'u_plate', plate);
  cr.bind(refs.cube, 'u_type', type);
  cr.uniform(refs.cube, 'u_size', [c.w, c.h]);
  cr.uniform(refs.cube, 'u_type_cells', [typeMetrics.cols, typeMetrics.cellW / typeMetrics.cellH, typeMetrics.rows]);
  cr.uniform(refs.cube, 'u_word', word.codes);
  cr.uniform(refs.cube, 'u_wordx', word.centres);

  // One world unit is one scene pixel, so the figures stay on the pixel grid.
  refs.mesh = cr.mesh({
    target: target, klass: 'content', z: 12, x: 0, y: fit.y, w: 1920, h: Math.round(646 * fit.scale),
    projection: 'ortho', ortho_h: 646, near: 0.1, far: 50, cx: 0, cy: 0, cz: 5, crx: 0, cry: 0, crz: 0,
  });
  [['figures', font], ['icons', type]].forEach((it, i) => {
    cr.part(refs.mesh, i + 1, { vs: GL.DECK_LABEL_VS, fs: GL.DECK_LABEL_FS, depth: false, cull: 'none', blend: 'alpha' });
    cr.geometry(refs.mesh, i + 1, bundle.parts[it[0]]);
    cr.bind(refs.mesh, 'u_font', it[1], i + 1);
  });

  Object.keys(CrystalDeck.layout).forEach((key) => {
    const o = CrystalDeck.layout[key], box = fit.box(o), m = o.font === 'type' ? typeMetrics : sans;
    const ref = cr.effect({ target: target, klass: 'content', z: o.z, x: box.x, y: box.y, w: box.w, h: box.h, fs: TEXT_FS });
    cr.bind(ref, 'u_font', o.font === 'type' ? type : font);
    cr.uniform(ref, 'u_size', [o.w, o.h]);
    cr.uniform(ref, 'u_keep', [1]);
    cr.uniform(ref, 'u_font_cells', [m.cols, m.cellW / m.cellH, m.rows]);
    cr.uniform(ref, 'u_scale2', [o.scale2]);
    cr.uniform(ref, 'u_glow', [0, 0, 0, 0]);
    refs.texts[key] = { ref: ref, w: o.w, h: o.h, scale2: o.scale2, tracking: o.tracking, metrics: m, x: box.x };
  });
}

function tick(engine, theme, t, km, page, dt) {
  const s = engine.signals, sm = engine.smooth, refs = engine.refs;
  function read(key) {
    const entry = s.get(key);
    return entry && entry.valid !== false ? entry.value : null;
  }
  function recent(key, maxAge) {
    const entry = s.get(key);
    return entry && t >= entry.at && t - entry.at <= maxAge ? read(key) : null;
  }
  // The kit repeats its last speed, gear and revs while a provider is gone.
  // Never leave a frozen reading on the panel.
  // A sample marked invalid counts too. 'reading' carries that per value.
  const lost = (name, value) => read('provider.' + name + '.lost') === true || (value && read('reading.' + value) === false);
  const odo = read('vehicle.odometer');
  if (odo != null && (engine.deckStartKm == null || odo < engine.deckStartKm)) engine.deckStartKm = odo;
  const kmh = lost('speed', 'speed') ? null : read('vehicle.speed');
  const has = (key, v) => (read(key) == null ? null : v);
  const car = {
    demo: read('source.demo') === true,
    kmh: kmh, speed: kmh == null ? null : sm.speed, rpm: lost('engine', 'rpm') ? 0 : has('engine.rpm', sm.rpm) || 0,
    gear: lost('gear') ? null : read('transmission.gear'), prog: read('transmission.program'), mode: read('vehicle.drive_mode'),
    fuel: read('fuel.level'), low: read('fuel.low'), rangeKm: read('vehicle.range'), odoKm: odo,
    tripKm: odo == null ? null : odo - engine.deckStartKm, avgL: read('fuel.avg_consumption'),
    extC: read('environment.outside.temp'), oil: lost('engine') ? null : read('engine.oil.temp'), coolant: lost('engine') ? null : read('engine.coolant.temp'),
    boost: read('engine.boost'), gx: has('chassis.g.lateral', sm.gx), gy: has('chassis.g.longitudinal', sm.gy),
    peakG: read('chassis.g.peak'), clockLabel: engine.localClock(t, km).label,
    limit: CrystalDeck.limitFor(recent('road.limit', LIMIT_MS), km), nav: CrystalDeck.navFor(read('navigation.next')), media: read('media.track'),
  };
  sm.deck = CrystalDeck.advance(sm.deck, car, t, dt);
  const f = CrystalDeck.frame(car, km, page, sm.deck, t, theme);
  const deck = refs.deck;
  // Crystal Deck Nav leaves out the painted road, the shift cube and the road's sign.
  Object.keys(f.lights).filter((key) => deck.quads[key]).forEach((key) => {
    Object.keys(f.lights[key]).forEach((name) => engine._setUniform(deck.quads[key], 'u_' + name, f.lights[key][name]));
  });
  Object.keys(f.tiles).forEach((key) => {
    if (deck.shown[key] === f.tiles[key] || !deck.quads[key]) return;
    deck.shown[key] = f.tiles[key];
    engine.cr.set(deck.quads[key], { visible: f.tiles[key] });
  });
  if (deck.limitX !== f.limitX) {
    deck.limitX = f.limitX;
    engine.cr.set(deck.quads.limit, { x: f.limitX });
  }
  const showing = f.cube.pose[3] > 0.002;
  if (showing && refs.cube) {
    engine._setUniform(refs.cube, 'u_pose', f.cube.pose);
    engine._setUniform(refs.cube, 'u_turn', f.cube.turn);
    engine._setUniform(refs.cube, 'u_digit', [typeMetrics.chars.indexOf(String(f.cube.gear).slice(0, 1))]);
  }
  if (refs.cube && engine.lastSent.cube !== showing) {
    engine.lastSent.cube = showing;
    engine.cr.set(refs.cube, { visible: showing });
  }
  Object.keys(CrystalDeck.layout).filter((key) => refs.texts[key]).forEach((key) => {
    const slot = refs.texts[key];
    engine._setUniform(slot.ref, 'u_color', f.ink(key, false));
    engine._setUniform(slot.ref, 'u_color2', f.ink(key, true));
    engine._setText(key, f.text[key], CrystalDeck.layout[key].align);
    const x = f.x[key] === undefined ? slot.x : Math.round(f.x[key]);
    if (x !== slot.x) {
      slot.x = x;
      engine.cr.set(slot.ref, { x: x });
    }
  });
}

function drop(engine) {
  const deck = engine.refs.deck;
  if (!deck) return;
  Object.keys(deck.quads).forEach((k) => engine.cr.drop(deck.quads[k]));
  Object.keys(deck.assets).forEach((k) => engine.cr.drop(deck.assets[k]));
}

const LAYERS = 3 + ['areas', 'tiles', 'layout'].reduce((sum, k) => sum + Object.keys(CrystalDeck[k]).length, 0);
module.exports = { build: build, tick: tick, drop: drop, BYTES: BYTES, PLATE_BYTES: PLATE_BYTES, LIMIT_MS: LIMIT_MS, LAYERS: LAYERS };
