'use strict';

const packs = require('./theme_packs');
const Touring = require('./touring');
const Common = require('./alpine');
const S = require('./touring_gl');

// The pictures come with the theme, not with the app. Only the figures differ
// between the units, so the km/h file holds the difference from the mph
// picture. That saves 0.5 MB of download.
function load(theme, km) {
  const dial = packs.read(theme, 'touring_mph');
  if (km) packs.read(theme, 'touring_kmh').forEach((change, i) => { if (change) dial[i] ^= change; });
  return { dial: dial, font: packs.read(theme, 'font_jost') };
}
// ETC2 with alpha, one byte a pixel. An uncompressed picture would take
// 12 MB of the 16 MB all cluster apps share. This takes 1.5 MB.
const imageBytes = Touring.texture.w * Touring.texture.h;
const fontBytes = packs.STYLES['grand-touring'].font_jost;

function build(engine, bundle, height, files) {
  const cr = engine.cr, refs = engine.refs, fm = engine.fontMetrics, target = engine.target;
  const km = engine.units() === 'kmh';
  const view = Touring.fit(engine.mountedFit, height);
  const inset = (height - 646) / 2;
  const fixed = Touring.constants(view, height);
  engine.touringView = view;

  refs.fontAsset = cr.asset({ target: target, format: 'r8', w: fm.cols * fm.cellW, h: fm.rows * fm.cellH, sampling: 'bilinear', wrap: 'clamp' });
  cr.pixels(refs.fontAsset, null, files.font);
  refs.dialAsset = cr.asset({ target: target, format: 'etc2rgba', w: Touring.texture.w, h: Touring.texture.h, sampling: 'bilinear', wrap: 'clamp' });
  cr.pixels(refs.dialAsset, null, files.dial);

  refs.backdrop = cr.effect({
    target: target, klass: 'content', z: 0, x: 0, y: 0, w: 1920, h: height,
    exclusive: true, contend: engine.panelContend, blend: 'none', fs: S.TOURING_BG,
  });
  cr.bind(refs.backdrop, 'u_dial', refs.dialAsset);
  cr.uniform(refs.backdrop, 'u_view', fixed.view);

  refs.mesh = cr.mesh(Object.assign({
    target: target, klass: 'content', z: 10, x: 0, y: inset, w: 1920, h: 646,
    projection: 'perspective', near: 0.1, far: 50,
  }, Touring.camera));
  Touring.hands.forEach((hand, i) => {
    const id = i + 1;
    cr.part(refs.mesh, id, { vs: S.TOURING_HAND_VS, fs: S.TOURING_HAND, depth: false, cull: 'none', blend: 'alpha' });
    cr.geometry(refs.mesh, id, bundle.parts[hand.key]);
    cr.uniform(refs.mesh, 'u_shape', hand.shape, { part: id });
    cr.uniform(refs.mesh, 'u_scale', [view.scale], { part: id });
  });

  const area = Touring.box(view, Touring.screen);
  refs.glass = cr.effect({ target: target, klass: 'content', z: 15, x: area[0], y: area[1], w: area[2], h: area[3], fs: S.TOURING_SCREEN });
  cr.uniform(refs.glass, 'u_scale', [view.scale]);

  Object.keys(Touring.layout).forEach((key) => {
    const slot = Touring.layout[key];
    const box = Touring.box(view, slot.box);
    const ref = cr.effect({ target: target, klass: 'content', z: 20, x: box[0], y: box[1], w: box[2], h: box[3], fs: S.TOURING_TEXT });
    cr.bind(ref, 'u_font', refs.fontAsset);
    cr.uniform(ref, 'u_size', [box[2], box[3]]);
    cr.uniform(ref, 'u_keep', [1]);
    cr.uniform(ref, 'u_font_cells', [fm.cols, fm.cellW / fm.cellH, fm.rows]);
    cr.uniform(ref, 'u_scale2', [slot.scale]);
    refs.texts[key] = { ref: ref, w: box[2], h: box[3], scale2: slot.scale, tracking: slot.tracking };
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
  // The kit repeats its last speed, gear and engine readings while a provider
  // is gone. A held reading must never look live, so those show dashes. The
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
  // Only reported lamps light the telltale, never an assumption.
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
    dayNight: read('light.night'),
    clockLabel: clock.label,
    localDate: clock.localDate,
    daylight: engine.alpineDaylight(),
  };
  const aim = Touring.targets(car, km);
  sm.touring = Touring.settle(sm.touring, { fuel: aim[2], coolant: aim[3], day: Touring.daylight(car, clock.time) }, dt);
  car.settled = sm.touring;
  const frame = Touring.frame(theme, car, km, page, clock.time, t);
  const view = engine.touringView, inset = (engine._layerHeight() - 646) / 2;

  Object.keys(frame.background).forEach((name) => engine._setUniform(refs.backdrop, 'u_' + name, frame.background[name]));
  engine._setUniform(refs.backdrop, 'u_red', theme.palette.arcRed);
  Object.keys(frame.screen).forEach((name) => engine._setUniform(refs.glass, 'u_' + name, frame.screen[name]));
  Touring.hands.forEach((hand, i) => {
    const id = i + 1, xf = Touring.pose(i, frame.angles[i], view, inset);
    const signature = xf.rz.toFixed(2);
    if (engine.lastSent[hand.key] !== signature) {
      engine.lastSent[hand.key] = signature;
      engine.cr.transform(refs.mesh, id, xf);
    }
    engine._setUniform(refs.mesh, 'u_hub', Touring.hub(i, frame.angles[i]), id);
    engine._setUniform(refs.mesh, 'u_upper', frame.facets[i][0], id);
    engine._setUniform(refs.mesh, 'u_lower', frame.facets[i][1], id);
  });
  Object.keys(refs.texts).forEach((key) => {
    const ref = refs.texts[key].ref;
    engine._setUniform(ref, 'u_color', frame.ink(key, false));
    engine._setUniform(ref, 'u_color2', frame.ink(key, true));
    engine._setUniform(ref, 'u_glow', frame.glow(key));
    engine._setText(key, frame.text[key], Touring.layout[key].align);
  });
}

module.exports = { build: build, tick: tick, imageBytes: imageBytes, fontBytes: fontBytes, load: load };
