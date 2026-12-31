'use strict';

const Bracket = require('./bracket');
const Common = require('./alpine');
const { limitFor } = require('./crystal_deck');
const S = require('./bracket_gl');

const LIMIT_MS = 120000; // a sign seen longer ago may no longer apply
const SHADERS = { plate: S.BRACKET_PLATE, ribbons: S.BRACKET_RIBBON, figures: S.BRACKET_FIGURE, gauges: S.BRACKET_GAUGE, lamps: S.BRACKET_LAMP };
const partId = (key) => Bracket.partKeys.indexOf(key) + 1;
const textKeys = (height) => Object.keys(Bracket.layout).filter((key) => Bracket.shows(key, height));
// Ground, mesh, readout graphics, sign and one layer per line of text.
const layerCount = (height) => 4 + textKeys(height).length;

function build(engine, bundle, height) {
  const cr = engine.cr, refs = engine.refs, fm = engine.fontMetrics, target = engine.target;
  refs.fontAsset = cr.asset({ target: target, format: 'r8', w: fm.cols * fm.cellW, h: fm.rows * fm.cellH, sampling: 'bilinear', wrap: 'clamp' });
  cr.pixels(refs.fontAsset, null, engine.fontPixels);

  refs.backdrop = cr.effect({
    target: target, klass: 'content', z: 0, x: 0, y: 0, w: 1920, h: height,
    exclusive: true, contend: engine.panelContend, blend: 'none', fs: S.BRACKET_BG,
  });
  refs.mesh = cr.mesh(Object.assign({
    target: target, klass: 'content', z: 10, x: 0, y: 0, w: 1920, h: height, projection: 'perspective', near: 0.1, far: 50,
  }, Bracket.camera(height)));
  Bracket.partKeys.forEach((key) => {
    const id = partId(key);
    cr.part(refs.mesh, id, { vs: S.BRACKET_VS, fs: SHADERS[key], depth: false, cull: 'none', blend: 'alpha' });
    cr.geometry(refs.mesh, id, bundle.parts[key]);
    cr.transform(refs.mesh, id, Bracket.pose(height));
  });
  cr.bind(refs.mesh, 'u_font', refs.fontAsset, partId('figures'));

  const area = (box) => ({ x: box[0], y: box[1], w: box[2], h: box[3] });
  refs.glass = cr.effect(Object.assign({ target: target, klass: 'content', z: 15, fs: S.BRACKET_SCREEN }, area(Bracket.screen)));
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
    refs.texts[key] = { ref: ref, w: box[2], h: box[3], scale2: slot.scale, tracking: slot.tracking, tabular: false };
  });
}

function tick(engine, theme, t, km, page, dt) {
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
  const frame = Bracket.frame(theme, car, km, page, clock.time, t);

  ['ribbons', 'figures', 'gauges', 'lamps'].forEach((key) => {
    Object.keys(frame[key]).forEach((name) => engine._setUniform(refs.mesh, 'u_' + name, frame[key][name], partId(key)));
  });
  Object.keys(frame.screen).forEach((name) => engine._setUniform(refs.glass, 'u_' + name, frame.screen[name]));
  engine._setUniform(refs.sign, 'u_kind', frame.sign.kind);
  Object.keys(refs.texts).forEach((key) => {
    const ref = refs.texts[key].ref;
    engine._setUniform(ref, 'u_color', frame.ink(key, false));
    engine._setUniform(ref, 'u_color2', frame.ink(key, true));
    engine._setText(key, frame.text[key], Bracket.layout[key].align);
  });
}

module.exports = { build: build, tick: tick, layerCount: layerCount, partId: partId };
