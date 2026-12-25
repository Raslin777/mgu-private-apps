'use strict';

// Mounts Crystal on cluster-render and feeds it live BMW readings. The scene
// is a list of 2D layers (crystal.js), so nothing is tessellated per frame:
// a normal tick sends a few short uniform messages and no pixels.
const path = require('path');
const Alpine = require('./alpine');
const Crystal = require('./crystal');
const { cabinInputs } = require('./cabin_signals');
const S = require('./crystal_gl');
const metrics = require('./font_crystal');
const packed = require('./packed');

const PANEL_W = 1920, PANEL_H = 720;
const HOLD_MS = 4000; // the textures take 1 to 3 s at the renderer's upload caps
const TEXTURES = {
  base: ['crystal_base.wad', 'etc2rgba', PANEL_W, PANEL_H, 'nearest'],
  keysA: ['crystal_keys_a.wad', 'etc2rgba', PANEL_W, PANEL_H, 'nearest'],
  keysB: ['crystal_keys_b.wad', 'etc2rgba', PANEL_W, PANEL_H, 'nearest'],
  stones: ['crystal_stones.wad', 'etc2rgba', PANEL_W, PANEL_H, 'nearest'],
  art: [null, 'r8', Crystal.ART[0], Crystal.ART[1], 'nearest'],
  font: ['font_crystal.wad', 'r8', metrics.cols * metrics.cellW, metrics.rows * metrics.cellH, 'bilinear'],
};

function fileFor(name, km) {
  return path.join(__dirname, TEXTURES[name][0] || 'crystal_art_' + (km ? 'kmh' : 'mph') + '.wad');
}

// Compressed layers count once against the renderer's pixel memory and are
// never sent again. R8 layers count twice, like every other atlas here.
function stats() {
  const used = Object.keys(TEXTURES).map((k) => {
    const t = TEXTURES[k];
    return { bytes: t[2] * t[3], count: t[1] === 'r8' ? 2 : 1 };
  });
  return {
    assetBytes: used.reduce((n, t) => n + t.bytes, 0),
    rendererBytes: used.reduce((n, t) => n + t.bytes * t.count, 0),
    layers: Crystal.quads.length + Object.keys(Crystal.layout).length,
  };
}

function build(engine, height, km) {
  const cr = engine.cr, refs = engine.refs, target = engine.target;
  const inset = (height - 646) / 2;
  const fit = engine.mountedFit;
  const crystal = { quads: {}, assets: {}, state: null, boxes: {}, visible: {}, lastMode: '' };
  refs.crystal = crystal;
  Object.keys(TEXTURES).forEach((name) => {
    const t = TEXTURES[name];
    const ref = cr.asset({ target: target, format: t[1], w: t[2], h: t[3], sampling: t[4], wrap: 'clamp' });
    crystal.assets[name] = ref;
    cr.pixels(ref, null, packed(fileFor(name, km)));
  });
  Crystal.quads.forEach((q) => {
    const full = q[3] === 0;
    const box = full ? [0, 0, PANEL_W, height] : Crystal.place(q[0], q[2] || [0, 0, 4, 4], fit);
    const opts = {
      target: target, klass: 'content', z: q[3], fs: S[q[1]],
      x: box[0], y: box[1] + (full ? 0 : inset), w: box[2], h: box[3],
    };
    if (full) {
      opts.exclusive = true;
      opts.blend = 'none';
      opts.contend = engine.panelContend;
    } else if (!q[2]) opts.visible = false;
    const ref = cr.effect(opts);
    crystal.quads[q[0]] = ref;
    crystal.visible[q[0]] = opts.visible !== false;
    Object.keys(q[4]).forEach((name) => cr.bind(ref, 'u_' + name, crystal.assets[q[4][name]]));
    if (['CRYSTAL_BG', 'CRYSTAL_DIAL', 'CRYSTAL_MARKS', 'CRYSTAL_G'].indexOf(q[1]) !== -1) cr.uniform(ref, 'u_size', [box[2], box[3]]);
  });
  // The engine's contend switch, flap guard and refusal names use this ref.
  refs.backdrop = crystal.quads.light;
  Object.keys(Crystal.layout).forEach((key) => {
    const l = Crystal.layout[key], box = Crystal.place(key, l.box, fit);
    const ref = cr.effect({
      target: target, klass: 'content', z: 20, fs: S.CRYSTAL_TEXT, visible: false,
      x: box[0], y: box[1] + inset, w: box[2], h: box[3],
    });
    cr.bind(ref, 'u_font', crystal.assets.font);
    cr.uniform(ref, 'u_size', [box[2], box[3]]);
    cr.uniform(ref, 'u_font_cells', [metrics.cols, metrics.cellW / metrics.cellH, metrics.rows, (2 * metrics.spread * box[3]) / metrics.cellH]);
    cr.uniform(ref, 'u_scale2', [l.scale2, l.line]);
    refs.texts[key] = { ref: ref, w: box[2], h: box[3], scale2: l.scale2, tracking: l.tracking, metrics: metrics, shown: false };
  });
}

function drop(engine) {
  const crystal = engine.refs.crystal;
  if (!crystal) return;
  // Layers go before the textures they sample.
  Object.keys(crystal.quads).forEach((k) => engine.cr.drop(crystal.quads[k]));
  Object.keys(crystal.assets).forEach((k) => engine.cr.drop(crystal.assets[k]));
  engine.refs.backdrop = 0;
}

function show(engine, holder, key, ref, on) {
  if (holder[key] === on) return;
  holder[key] = on;
  engine.cr.set(ref, { visible: on });
}

function readCar(engine, theme, t) {
  const s = engine.signals, sm = engine.smooth;
  const read = (key) => {
    const entry = s.get(key);
    return entry && entry.valid !== false ? entry.value : null;
  };
  const recent = (key, maxAge) => {
    const entry = s.get(key);
    return entry && t >= entry.at && t - entry.at <= maxAge ? read(key) : null;
  };
  const panels = {};
  Alpine.panels.forEach((name) => { panels[name] = read('panel.' + name); });
  sm.effects = Alpine.effects(sm.effects, recent('light.indicators', 90000) || 'off', 0, t);
  sm.cabin = Alpine.cabinState(sm.cabin, t, cabinInputs(s), false, theme.materials.ambientSlots);
  const odo = read('vehicle.odometer');
  if (odo != null && (engine.crystalStartKm == null || odo < engine.crystalStartKm)) engine.crystalStartKm = odo;
  const left = read('light.dipped.left'), right = read('light.dipped.right');
  const vehicleLow = read('light.vehicle.low'), main = read('light.main');
  const dipped = left == null && right == null ? (vehicleLow == null ? read('light.switch.low') : vehicleLow) : left || right;
  // The kit keeps its last value when a provider drops out or reports "no
  // value". A held speed must never look live, so those readings go blank.
  const fresh = (name) => read('reading.' + name) !== false;
  const engineOn = fresh('rpm');
  const speed = fresh('speed') ? read('vehicle.speed') : null;
  return {
    panels: panels, effects: sm.effects, cabin: sm.cabin.cabin,
    lowBeam: !!dipped, highBeam: !!(main == null ? read('light.vehicle.high') : main),
    dsc: read('vehicle.dsc'), litres: read('fuel.volume'),
    tripKm: odo == null ? null : odo - engine.crystalStartKm,
    mode: read('vehicle.drive_mode'), gear: read('transmission.gear'), prog: read('transmission.program'),
    kmh: speed, rawRpm: engineOn ? read('engine.rpm') : null, demo: read('source.demo') === true,
    fuel: read('fuel.level'), low: read('fuel.low'), rangeKm: read('vehicle.range'), odoKm: odo,
    avgL: read('fuel.avg_consumption'), extC: read('environment.outside.temp'),
    oil: engineOn ? read('engine.oil.temp') : null, coolant: engineOn ? read('engine.coolant.temp') : null,
    boost: read('engine.boost'), torque: read('engine.torque'),
    gx: read('chassis.g.lateral'), gy: read('chassis.g.longitudinal'), peakG: read('chassis.g.peak'),
  };
}

function tick(engine, theme, t, km, page) {
  const crystal = engine.refs.crystal, sm = engine.smooth;
  const inset = (engine._layerHeight() - 646) / 2;
  const fit = engine.mountedFit;
  const car = readCar(engine, theme, t);
  car.speed = car.kmh == null ? null : km ? car.kmh : car.kmh * 0.621371;
  // Everything fades in with the picture, so no text floats over BMW's own
  // dials while the textures arrive. The readings never wait past HOLD_MS.
  if (engine.shownMeshes.has(engine.refs.backdrop)) crystal.heldAt = null;
  else {
    if (crystal.heldAt == null) crystal.heldAt = t;
    if (t - crystal.heldAt < HOLD_MS) crystal.state = null;
  }
  crystal.state = Crystal.advance(crystal.state, t, Crystal.inputs(car, km, Crystal.speedMax(km), theme.materials.redlineRpm));
  // The readouts follow the engine's shared smoothing, like every other theme.
  if (car.speed != null) car.speed = sm.speed;
  if (car.rawRpm != null) car.rpm = sm.rpm;
  if (car.rpm == null) car.rpm = null;
  const clock = engine.localClock(t, km);
  car.clockLabel = clock.label;
  car.localDate = clock.localDate;
  car.daylight = engine.alpineDaylight();
  if (!car.localDate) {
    const night = engine.signals.get('light.night');
    car.night = night && night.valid !== false ? night.value : car.lowBeam || null;
  }
  const frame = Crystal.frame(theme, car, km, page, clock.time, crystal.state, engine.crystalColor());

  Crystal.quads.forEach((q) => {
    const name = q[0], ref = crystal.quads[name];
    const on = frame.visible[name] !== false && (name !== 'stripes' || !!crystal.lastMode);
    show(engine, crystal.visible, name, ref, on);
    // Leave hidden instruments alone. They catch up when they return.
    if (!on) return;
    const box = frame.boxes[name];
    if (box) {
      const at = box.join();
      if (crystal.boxes[name] !== at) {
        crystal.boxes[name] = at;
        engine.cr.set(ref, { x: box[0], y: box[1] + inset, w: box[2], h: box[3] });
        engine._setUniform(ref, 'u_size', [box[2], box[3]]);
      }
    }
    q[5].forEach((u) => engine._setUniform(ref, 'u_' + u, frame.quads[name][u]));
  });
  Object.keys(engine.refs.texts).forEach((key) => {
    const slot = engine.refs.texts[key], parts = frame.text[key];
    const on = parts.some((part) => part.text);
    if (on) {
      engine._setUniform(slot.ref, 'u_color', frame.ink(key, false));
      if (parts.length > 1) engine._setUniform(slot.ref, 'u_color2', frame.ink(key, true));
      const line = engine._setText(key, parts, Crystal.layout[key].align);
      // The M stripes stay beside the centered mode name.
      if (key === 'mode' && line) {
        crystal.lastMode = parts[0].text;
        const box = Crystal.place('stripes', Crystal.quads.find((q) => q[0] === 'stripes')[2], fit);
        engine.cr.set(crystal.quads.stripes, { x: Crystal.stripesX(line.centres), y: box[1] + inset });
      }
    }
    show(engine, slot, 'shown', slot.ref, on);
  });
}

module.exports = { build: build, tick: tick, drop: drop, stats: stats, TEXTURES: TEXTURES, fileFor: fileFor };
