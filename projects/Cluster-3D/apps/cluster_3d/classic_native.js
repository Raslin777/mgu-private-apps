'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const Alpine = require('./alpine');
const Classic = require('./classic');
const metrics = require('./font_classic');
const { cabinInputs } = require('./cabin_signals');
const S = require('./classic_gl');

const PLATE_W = 1920, PLATE_H = 720;
const EMPTY = { parts: {}, stats: { partCount: 0, totalVertices: 0, totalTriangles: 0, totalIndices: 0, totalBytes: 0 } };
const fontBytes = metrics.cols * metrics.cellW * metrics.rows * metrics.cellH;
// Compressed textures count once in the renderer's memory, the font twice.
const plateBytes = PLATE_W * PLATE_H;
const layerCount = 2 + Object.keys(Classic.layout).length;

function load(name) {
  return zlib.inflateSync(fs.readFileSync(path.join(__dirname, name + '.wad')));
}

function build(engine, height) {
  const cr = engine.cr, refs = engine.refs, target = engine.target;
  const inset = (height - 646) / 2;
  const unit = engine.units() === 'kmh' ? 'kmh' : 'mph';
  const plate = (key, name) => {
    const ref = cr.asset({ target: target, format: 'etc2rgb', w: PLATE_W, h: PLATE_H, sampling: 'bilinear', wrap: 'clamp' });
    cr.pixels(ref, null, load('classic_' + unit + '_' + name));
    refs[key] = ref;
    return ref;
  };
  const font = cr.asset({
    target: target, format: 'r8', w: metrics.cols * metrics.cellW, h: metrics.rows * metrics.cellH, sampling: 'bilinear', wrap: 'clamp',
  });
  cr.pixels(font, null, load('font_classic'));
  refs.fontAsset = font;
  const cells = [metrics.cols, metrics.cellW / metrics.cellH, metrics.rows];

  refs.backdrop = cr.effect({
    target: target, klass: 'content', z: 0, x: 0, y: 0, w: 1920, h: height,
    exclusive: true, contend: engine.panelContend, blend: 'none', fs: S.CLASSIC_PLATE,
  });
  cr.bind(refs.backdrop, 'u_day_tex', plate('dayAsset', 'day'));
  cr.bind(refs.backdrop, 'u_lit_tex', plate('litAsset', 'lit'));
  cr.uniform(refs.backdrop, 'u_inset', [inset]);

  const area = Classic.screen;
  refs.halo = cr.effect({
    target: target, klass: 'content', z: 10, x: area[0], y: area[1] + inset, w: area[2], h: area[3], fs: S.CLASSIC_DISPLAY,
  });
  cr.bind(refs.halo, 'u_font', font);
  cr.uniform(refs.halo, 'u_font_cells', cells);

  Object.keys(Classic.layout).forEach((key) => {
    const box = Classic.layout[key];
    const ref = cr.effect({
      target: target, klass: 'content', z: 20, x: box[0], y: box[1] + inset, w: box[2], h: box[3], fs: S.CLASSIC_TEXT,
    });
    cr.bind(ref, 'u_font', font);
    cr.uniform(ref, 'u_size', [box[2], box[3]]);
    cr.uniform(ref, 'u_keep', [1]);
    cr.uniform(ref, 'u_font_cells', cells);
    cr.uniform(ref, 'u_scale2', [box[5]]);
    cr.uniform(ref, 'u_weight', [box[8]]);
    cr.uniform(ref, 'u_glow', [0, 0, 0, 0]);
    refs.texts[key] = { ref: ref, w: box[2], h: box[3], scale2: box[5], tracking: Classic.tracking(key), x: box[0] };
  });
}

function tick(engine, theme, t, km, page) {
  const s = engine.signals, sm = engine.smooth, refs = engine.refs;
  function read(key) {
    const entry = s.get(key);
    return entry && entry.valid !== false ? entry.value : null;
  }
  // Show dashes and rest the needle instead of holding a reading the car no
  // longer confirms. The demo drive supplies its own values and is labeled.
  const demo = read('source.demo') === true;
  const current = (name, value) => (demo || read('reading.' + name) !== false ? value : null);
  const panels = {};
  Alpine.panels.forEach((name) => { panels[name] = read('panel.' + name); });

  // The small needles settle more slowly than the speed and revs.
  const dt = sm.classicAt == null ? 0 : Math.max(0, Math.min(250, t - sm.classicAt));
  sm.classicAt = t;
  const ease = (key, value) => {
    if (value == null) { sm[key] = null; return null; }
    sm[key] = sm[key] == null ? value : sm[key] + (value - sm[key]) * (1 - Math.exp(-dt / 900));
    return sm[key];
  };
  const turn = s.get('light.indicators');
  const fresh = turn && turn.valid !== false && t >= turn.at && t - turn.at <= 90000;
  sm.effects = Alpine.effects(sm.effects, fresh ? turn.value : 'off', 0, t);

  const odo = read('vehicle.odometer');
  // The trip starts over from the real odometer when the demo drive ends.
  if (sm.demo && !demo) engine.alpineStartKm = null;
  sm.demo = demo;
  if (odo != null && (engine.alpineStartKm == null || odo < engine.alpineStartKm)) engine.alpineStartKm = odo;
  const left = read('light.dipped.left'), right = read('light.dipped.right'), main = read('light.main');
  const vehicleLow = read('light.vehicle.low');
  const low = vehicleLow == null ? read('light.switch.low') : vehicleLow;
  const input = cabinInputs(s);
  sm.cabin = Alpine.cabinState(sm.cabin, t, input, false, Classic.ambientSlots);

  const clock = engine.localClock(t, km);
  const fuel = read('fuel.level'), oil = current('oil', read('engine.oil.temp'));
  const rawRpm = current('rpm', read('engine.rpm'));
  const night = read('light.night');
  const car = {
    demo: demo,
    panels: panels,
    cabin: sm.cabin,
    hasCabinColor: input.hue != null || input.slot != null,
    effects: sm.effects,
    lowLeft: left != null ? left : right != null ? right : low,
    lowRight: right != null ? right : left != null ? left : low,
    highBeam: main == null ? read('light.vehicle.high') : main,
    dsc: read('vehicle.dsc'),
    litres: read('fuel.volume'),
    tripKm: odo == null ? null : odo - engine.alpineStartKm,
    mode: read('vehicle.drive_mode'),
    gear: current('gear', read('transmission.gear')),
    prog: read('transmission.program'),
    speed: current('speed', read('vehicle.speed')) == null ? null : sm.speed,
    rpm: rawRpm == null ? null : sm.rpm,
    rawRpm: rawRpm,
    fuel: fuel,
    low: read('fuel.low'),
    rangeKm: read('vehicle.range'),
    odoKm: odo,
    avgL: read('fuel.avg_consumption'),
    extC: read('environment.outside.temp'),
    oil: oil,
    coolant: current('coolant', read('engine.coolant.temp')),
    boost: read('engine.boost'),
    torque: current('torque', read('engine.torque')),
    gx: read('chassis.g.lateral') == null ? null : sm.gx,
    gy: read('chassis.g.longitudinal') == null ? null : sm.gy,
    peakG: read('chassis.g.peak'),
    // 2.5 flashes a second. Three is the photosensitive limit.
    strobe: Math.floor(t / 200) % 2 === 0,
    clockLabel: clock.label,
    localDate: clock.localDate,
    daylight: engine.alpineDaylight(),
    fuelNeedle: ease('classicFuel', fuel),
    oilNeedle: ease('classicOil', oil),
  };
  if (!car.localDate) car.night = night == null ? car.lowLeft : night;

  const frame = Classic.frame(theme, car, km, page, clock.time);
  Classic.plate.forEach((name) => engine._setUniform(refs.backdrop, 'u_' + name, frame.uniform(name)));
  Classic.display.forEach((name) => engine._setUniform(refs.halo, 'u_' + name, frame.uniform(name)));
  Object.keys(refs.texts).forEach((key) => {
    const slot = refs.texts[key], x = frame.box(key)[0];
    if (slot.x !== x) {
      slot.x = x;
      engine.cr.set(slot.ref, { x: x });
    }
    engine._setUniform(slot.ref, 'u_color', frame.ink(key, false));
    engine._setUniform(slot.ref, 'u_color2', frame.ink(key, true));
    engine._setText(key, frame.text[key], Classic.layout[key][4]);
  });
}

module.exports = { build, tick, EMPTY, fontBytes, plateBytes, layerCount };
