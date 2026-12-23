'use strict';

// Crystal Deck on the head unit: uploads the traced plates once, then sends
// only the values that changed.
const fs = require('fs');
const path = require('path');
const CrystalDeck = require('./crystal_deck');
const GL = require('./crystal_deck_gl');
const { TEXT_FS } = require('./shaders_3d');
const typeMetrics = require('./crystal_deck_type');

const file = (name) => fs.readFileSync(path.join(__dirname, name));
const ASSETS = ['deckBase', 'deckChroma', 'deckLights', 'deckType'];
const BYTES = CrystalDeck.BASE_W * CrystalDeck.BASE_H * 1.5 + CrystalDeck.LIGHT_W * CrystalDeck.LIGHT_H * 4 +
  typeMetrics.cols * typeMetrics.cellW * typeMetrics.rows * typeMetrics.cellH;
// The camera names a sign only while it sees it. Road Sight holds the last
// one this long. After that the limit may no longer apply.
const LIMIT_MS = 120000;
const EMBLEM = { x: 670, y: 380, size: 98 };

function build(engine, bundle, height) {
  const cr = engine.cr, refs = engine.refs, target = engine.target, sans = engine.fontMetrics;
  const fit = engine.layout.deck;
  function upload(key, format, w, h, pixels) {
    const ref = cr.asset({ target: target, format: format, w: w, h: h, sampling: 'bilinear', wrap: 'clamp' });
    cr.pixels(ref, null, pixels);
    refs[key] = ref;
    return ref;
  }
  const font = upload('fontAsset', 'r8', sans.cols * sans.cellW, sans.rows * sans.cellH, engine.fontPixels);
  const type = upload('deckType', 'r8', typeMetrics.cols * typeMetrics.cellW, typeMetrics.rows * typeMetrics.cellH, file('crystal_deck_type.wad'));
  const base = upload('deckBase', 'r8', CrystalDeck.BASE_W, CrystalDeck.BASE_H, file('crystal_deck_base.wad'));
  const chroma = upload('deckChroma', 'r8', CrystalDeck.BASE_W / 2, CrystalDeck.BASE_H, file('crystal_deck_chroma.wad'));
  const atlas = file('crystal_deck_lights.wad');
  if (engine.visionEmblemPixels) CrystalDeck.emblem(atlas, engine.visionEmblemPixels, EMBLEM);
  const lights = upload('deckLights', 'rgba8', CrystalDeck.LIGHT_W, CrystalDeck.LIGHT_H, atlas);

  refs.backdrop = cr.effect({
    target: target, klass: 'content', z: 0, x: 0, y: 0, w: 1920, h: height,
    exclusive: true, contend: engine.panelContend, fs: GL.DECK_BG,
  });
  cr.bind(refs.backdrop, 'u_base', base);
  cr.bind(refs.backdrop, 'u_chroma', chroma);
  cr.bind(refs.backdrop, 'u_lights', lights);
  cr.uniform(refs.backdrop, 'u_size', [1920, height]);
  cr.uniform(refs.backdrop, 'u_fit', [fit.y, fit.scale]);

  const c = CrystalDeck.CUBE, cube = fit.box(c);
  refs.cube = cr.effect({
    target: target, klass: 'content', z: 8, x: cube.x, y: cube.y, w: cube.w, h: cube.h, visible: false, fs: GL.DECK_CUBE,
  });
  const word = CrystalDeck.word('M/S', typeMetrics);
  cr.bind(refs.cube, 'u_base', base);
  cr.bind(refs.cube, 'u_chroma', chroma);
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
  CrystalDeck.backdrop.forEach((name) => engine._setUniform(refs.backdrop, 'u_' + name, f.backdrop[name]));
  const showing = f.cube.pose[3] > 0.002;
  if (showing) {
    engine._setUniform(refs.cube, 'u_pose', f.cube.pose);
    engine._setUniform(refs.cube, 'u_road', f.cube.road);
    engine._setUniform(refs.cube, 'u_faces', [typeMetrics.chars.indexOf(String(f.cube.gear).slice(0, 1)), -1, 0, 0]);
  }
  if (engine.lastSent.cube !== showing) {
    engine.lastSent.cube = showing;
    engine.cr.set(refs.cube, { visible: showing });
  }
  Object.keys(refs.texts).forEach((key) => {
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

module.exports = { build: build, tick: tick, ASSETS: ASSETS, BYTES: BYTES, LIMIT_MS: LIMIT_MS, LAYERS: 3 + Object.keys(CrystalDeck.layout).length };
