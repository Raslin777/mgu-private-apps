'use strict';

const Alpine = require('./alpine');
const { cabinInputs } = require('./cabin_signals');
const packed = require('./packed');
const S = Object.assign({}, require('./shaders_3d'), require('./alpine_gl'), require('./pacific_gl'));

// Alpine and Pacific are both road scenes. They share this adapter, the
// signals and all vehicle dynamics. A scene supplies its parts, layout and
// textures. Without one this draws Alpine.
function build(engine, bundle, height, scene) {
  if (scene && scene !== Alpine) return buildScene(engine, bundle, height, scene);
  const cr = engine.cr,
    refs = engine.refs,
    fm = engine.fontMetrics;
  const target = engine.target;
  const inset = (height - 646) / 2;
  const fit = engine.layout.alpine;
  function upload(key, pixels, w, h, wrap) {
    if (!pixels) return 0;
    const ref = cr.asset({
      target: target,
      format: key === 'fontAsset' ? 'r8' : 'rgba8',
      w: w,
      h: h,
      sampling: 'bilinear',
      wrap: wrap || 'clamp',
    });
    cr.pixels(ref, null, pixels);
    refs[key] = ref;
    return ref;
  }
  const assets = {
    font: upload('fontAsset', engine.fontPixels, fm.cols * fm.cellW, fm.rows * fm.cellH),
    mat_tex: upload('visionMatAsset', engine.visionMatPixels, 512, 512, 'repeat'),
  };
  refs.backdrop = cr.effect({
    target: target,
    klass: 'content',
    z: 0,
    x: 0,
    y: 0,
    w: 1920,
    h: height,
    exclusive: true,
    contend: engine.panelContend,
    blend: 'none',
    fs: S.ALPINE_BG,
  });
  cr.uniform(refs.backdrop, 'u_inset', [inset]);
  cr.uniform(refs.backdrop, 'u_headers', fit.headers);
  cr.uniform(refs.backdrop, 'u_dialOffset', [fit.dy]);
  // The projection is registered to the 2D speed and gear readouts.
  // Camera presets affect the car only, keeping the instruments fixed.
  refs.mesh = cr.mesh({
    target: target,
    klass: 'content',
    z: 10,
    x: 0,
    y: inset,
    w: 1920,
    h: 646,
    projection: 'perspective',
    fov: 28,
    near: 0.1,
    far: 50,
    cx: 0,
    cy: 0,
    cz: 5.06,
    crx: 0,
    cry: 0,
    crz: 0,
  });
  Alpine.parts.forEach((part, i) => {
    const id = i + 1;
    cr.part(refs.mesh, id, {
      vs: S[part[1]],
      fs: S[part[2]],
      depth: true,
      depth_write: part[0] !== 'rain' && part[0] !== 'fog' && part[0] !== 'spray' && part[0] !== 'glazing',
      cull: 'none',
      blend: 'alpha',
    });
    cr.geometry(refs.mesh, id, bundle.parts[part[0]]);
    if (assets[part[3]]) cr.bind(refs.mesh, 'u_' + part[3], assets[part[3]], id);
  });
  buildTexts(engine, Alpine, inset, assets.font, fit.box);
}

function buildTexts(engine, scene, inset, font, place) {
  const cr = engine.cr,
    refs = engine.refs,
    fm = engine.fontMetrics;
  Object.keys(scene.layout).forEach((key) => {
    const box = place(key, scene.layout[key]);
    const ref = cr.effect({
      target: engine.target,
      klass: 'content',
      z: 20,
      x: box[0],
      y: box[1] + inset,
      w: box[2],
      h: box[3],
      fs: S.TEXT_FS,
    });
    cr.bind(ref, 'u_font', font);
    cr.uniform(ref, 'u_size', [box[2], box[3]]);
    cr.uniform(ref, 'u_keep', [1]);
    cr.uniform(ref, 'u_font_cells', [fm.cols, fm.cellW / fm.cellH, fm.rows]);
    cr.uniform(ref, 'u_scale2', [box[5] || 0.72]);
    cr.uniform(ref, 'u_glow', [0, 0, 0, 0]);
    refs.texts[key] = {
      ref: ref,
      w: box[2],
      h: box[3],
      scale2: box[5] || 0.72,
      tracking: scene.tracking(key),
    };
  });
}

// Compressed textures are read when a scene is mounted and sent once. The
// client keeps its own copy for a reconnect, so nothing is cached here.
function buildScene(engine, bundle, height, scene) {
  const cr = engine.cr,
    refs = engine.refs,
    fm = engine.fontMetrics,
    target = engine.target;
  const inset = (height - 646) / 2;
  const names = Object.keys(scene.assets);
  const compact = engine.compactFor === engine.mountedTheme.id;
  const textures = {};
  refs.sceneAssets = [];
  refs.fontAsset = cr.asset({
    target: target, format: 'r8', w: fm.cols * fm.cellW, h: fm.rows * fm.cellH, sampling: 'bilinear', wrap: 'clamp',
  });
  cr.pixels(refs.fontAsset, null, engine.fontPixels);
  names.forEach((name) => {
    const a = scene.assets[name];
    // A picture holds its mip levels one after another, so a lighter one
    // simply starts at the second.
    const down = compact && a.spare ? 2 : 1;
    const pixels = packed(a.file).slice(down > 1 ? a.w * a.h * (a.format === 'etc2rgb' ? 0.5 : 1) : 0);
    const ref = cr.asset({
      target: target, format: a.format, w: a.w / down, h: a.h / down, sampling: a.sampling, wrap: a.wrap, anisotropy: a.anisotropy,
    });
    if (!cr.pixels(ref, null, pixels)) throw new Error('texture does not fit its asset: ' + a.file);
    textures[name] = ref;
    refs.sceneAssets.push(ref);
  });
  refs.backdrop = cr.effect({
    target: target, klass: 'content', z: 0, x: 0, y: 0, w: 1920, h: height,
    exclusive: true, contend: engine.panelContend, blend: 'none', fs: S[scene.background],
  });
  cr.uniform(refs.backdrop, 'u_inset', [inset]);
  scene.bgAssets.forEach((name) => cr.bind(refs.backdrop, 'u_' + name, textures[name]));
  refs.mesh = cr.mesh(Object.assign({
    target: target, klass: 'content', z: 10, x: 0, y: inset, w: 1920, h: 646, projection: 'perspective',
  }, scene.camera));
  scene.parts.forEach((part, i) => {
    const id = i + 1;
    cr.part(refs.mesh, id, Object.assign({ vs: S[part[1]], fs: S[part[2]] }, scene.material(part[0])));
    cr.geometry(refs.mesh, id, bundle.parts[part[0]]);
    [].concat(part[3] || []).forEach((name) => cr.bind(refs.mesh, 'u_' + name, textures[name], id));
  });
  buildTexts(engine, scene, inset, refs.fontAsset, scene.box);
  engine.smooth.mountedAt = null;
}

function tick(engine, theme, cam, t, km, page, dt, scene) {
  scene = scene || Alpine;
  const s = engine.signals,
    sm = engine.smooth,
    refs = engine.refs;
  function read(key) {
    const entry = s.get(key);
    return entry && entry.valid !== false ? entry.value : null;
  }
  function recent(key, maxAge) {
    const entry = s.get(key);
    return entry && t >= entry.at && t - entry.at <= maxAge ? read(key) : null;
  }
  const contacts = {};
  Alpine.panels.forEach((name) => {
    contacts[name] = read('panel.' + name);
  });
  const canOrbit = read('provider.speed') !== false && read('provider.gear') !== false;
  sm.body = Alpine.bodyState(
    sm.body,
    t,
    canOrbit ? read('vehicle.speed') : null,
    read('transmission.gear'),
    contacts
  );
  // A held wheel need not generate another notification. Provider loss
  // invalidates the reading in vehicle.js and we ease back to center.
  const angle = read('chassis.steering.degrees');
  sm.steering = Alpine.steering(sm.steering, angle, dt, sm.body.parked, engine.alpineSensitivity());

  // Sample speed over a short window as a fallback for missing or frozen G.
  const speed = recent('vehicle.speed', 500);
  const longitudinal = recent('chassis.g.longitudinal', 500);
  if (longitudinal !== sm.lastLong) {
    sm.lastLong = longitudinal;
    sm.lastLongAt = t;
  }
  if (speed == null || sm.lastKmh == null || t - sm.lastSpeedAt > 500 || t < sm.lastSpeedAt) {
    sm.speedG = 0;
    sm.lastSpeedAt = t;
    sm.lastKmh = speed;
  } else if (t - sm.lastSpeedAt >= 180) {
    sm.speedG = (speed - sm.lastKmh) / (0.0036 * 9.80665 * (t - sm.lastSpeedAt));
    sm.lastSpeedAt = t;
    sm.lastKmh = speed;
  }
  const g = longitudinal == null || t - sm.lastLongAt > 750 ? sm.speedG : sm.gy;
  const brakeLamp = recent('light.brake', 1500);
  sm.brake = brakeLamp == null ? Alpine.braking(speed, read('transmission.gear'), g, sm.brake) : brakeLamp;
  // A parked blade is normal between sweeps. Bridge intermittent wipes,
  // then let the road dry if neither source reports further activity.
  const sweep = recent('wiper.sweep', 3200);
  // A level can stay unchanged for the whole drive. Keep its intensity
  // while new sweeps arrive, even on providers that send only changes.
  const level = sweep ? read('wiper.level') || 0.44 : recent('wiper.level', 6000) || 0;
  const turn = recent('light.indicators', 90000) || 'off';
  sm.effects = Alpine.effects(sm.effects, turn, level, t);
  sm.motion = Alpine.motion(
    sm.motion,
    t,
    sm.sceneryMetres,
    (read('vehicle.speed') || 0) / 3.6,
    sm.steering.degrees,
    g,
    read('transmission.gear')
  );
  const odo = read('vehicle.odometer');
  if (odo != null && (engine.alpineStartKm == null || odo < engine.alpineStartKm)) engine.alpineStartKm = odo;
  // These fields may arrive only on changes. Keep explicit OFF readings
  // until the provider disconnects. The automatic switch is a last resort.
  const left = read('light.dipped.left');
  const right = read('light.dipped.right');
  const main = read('light.main');
  const vehicleLow = read('light.vehicle.low');
  const low = vehicleLow == null ? read('light.switch.low') : vehicleLow;
  sm.cabin = Alpine.cabinState(sm.cabin, t, cabinInputs(s), sm.body.parked, theme.materials.ambientSlots);
  const car = {
    paint: engine.vehiclePaint(engine.geoBundle.vehicle),
    cabin: sm.cabin,
    body: sm.body,
    lowLeft: left != null ? left : right != null ? right : low,
    lowRight: right != null ? right : left != null ? left : low,
    highBeam: main == null ? read('light.vehicle.high') : main,
    effects: sm.effects,
    motion: sm.motion,
    steering: sm.steering,
    brake: sm.brake,
    dsc: read('vehicle.dsc'),
    litres: read('fuel.volume'),
    tripKm: odo == null ? null : odo - engine.alpineStartKm,
    mode: read('vehicle.drive_mode'),
    gear: read('transmission.gear'),
    prog: read('transmission.program'),
    speed: read('vehicle.speed') == null ? null : sm.speed,
    rpm: read('engine.rpm') == null ? null : sm.rpm,
    fuel: read('fuel.level'),
    low: read('fuel.low'),
    rangeKm: read('vehicle.range'),
    odoKm: read('vehicle.odometer'),
    avgL: read('fuel.avg_consumption'),
    extC: read('environment.outside.temp'),
    oil: read('engine.oil.temp'),
    coolant: read('engine.coolant.temp'),
    boost: read('engine.boost'),
    torque: read('engine.torque'),
    gx: read('chassis.g.lateral') == null ? null : sm.gx,
    gy: read('chassis.g.longitudinal') == null ? null : sm.gy,
    peakG: read('chassis.g.peak'),
    rawRpm: read('engine.rpm'),
    sceneryMetres: sm.sceneryMetres,
  };
  const clock = engine.localClock(t, km);
  car.clockLabel = clock.label;
  car.localDate = clock.localDate;
  car.daylight = engine.alpineDaylight();
  if (!car.localDate) {
    const night = read('light.night');
    car.night = night == null ? car.lowLeft : night;
  }
  if (scene.sweep) {
    if (sm.mountedAt == null || t < sm.mountedAt) sm.mountedAt = t;
    car.sweep = sm.body.parked ? scene.sweep(t - sm.mountedAt) : 0;
    car.panels = contacts;
  }
  const frame = scene.frame(theme, car, km, page, clock.time, cam, engine.layout.alpine);
  scene.bg.forEach((name) => engine._setUniform(refs.backdrop, 'u_' + name, frame.uniform('bg', name)));
  // Several passes use the same pose. Avoid formatting identical
  // rotations and translations once for every attached mesh part.
  let lastPose, poseSignature;
  scene.parts.forEach((part, i) => {
    const key = part[0],
      id = i + 1;
    const send = (name, value) => engine._setUniform(refs.mesh, 'u_' + name, value, id);
    // Always send the controlling uniform when a pass turns off. Leave
    // the other inputs cached until that pass actually draws again.
    if (key === 'spray' && frame.uniform(key, 'axles')[3] === 0) {
      send('axles', [0, 0, 0, 0]);
      return;
    }
    if (key === 'rain' && frame.uniform(key, 'weather')[0] === 0) {
      send('weather', [0, 0]);
      return;
    }
    if (key === 'cabin' && !frame.uniform(key, 'drawn')[0]) {
      send('drawn', [0]);
      return;
    }
    if (key === 'scope' && !frame.uniform(key, 'alpha')[0]) {
      send('alpha', [0]);
      return;
    }
    const xf = frame.transforms[key];
    if (xf) {
      if (xf !== lastPose) {
        lastPose = xf;
        poseSignature = Object.keys(xf)
          .map((k) => xf[k].toFixed(3))
          .join(',');
      }
      if (engine.lastSent[key] !== poseSignature) {
        engine.lastSent[key] = poseSignature;
        engine.cr.transform(refs.mesh, id, xf);
      }
    }
    part[4].forEach((name) => send(name, frame.uniform(key, name)));
  });
  Object.keys(refs.texts).forEach((key) => {
    const ref = refs.texts[key].ref;
    engine._setUniform(ref, 'u_color', frame.ink(key, false));
    engine._setUniform(ref, 'u_color2', frame.ink(key, true));
    engine._setText(key, frame.text[key], scene.layout[key][4]);
  });
}

module.exports = { build: build, tick: tick };
