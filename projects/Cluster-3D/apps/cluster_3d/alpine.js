'use strict';

// Shared by the native renderer and PC tester. Each binding names the same
// geometry, shader pair, optional atlas and uniforms in both renderers.
const Alpine = (function () {
  const parts = [
    [
      'mountains',
      'ALPINE_RANGE_VS',
      'ALPINE_MOUNTAINS',
      null,
      ['accent', 'sun', 'light', 'travel', 'weather'],
    ],
    [
      'road',
      'ARC_VS',
      'ALPINE_ROAD',
      null,
      ['accent', 'drive', 'sun', 'light', 'weather', 'lamps', 'rainTime', 'beams', 'orbit', 'doors', 'cabin'],
    ],
    [
      'forest',
      'ALPINE_FOREST_VS',
      'ALPINE_FOREST',
      null,
      ['travel', 'accent', 'sun', 'light', 'weather', 'beams', 'parked'],
    ],
    ['fog', 'ALPINE_FOG_VS', 'ALPINE_FOG', null, ['fog', 'sun', 'light', 'beams', 'travel']],
    [
      'sedan',
      'ALPINE_CAR_VS',
      'ALPINE_CAR',
      null,
      [
        'paint',
        'drive',
        'sun',
        'light',
        'weather',
        'lamps',
        'spin',
        'axles',
        'ride',
        'roofMirrors',
        'cabin',
        'contour',
        'doors',
        'lids',
        'orbit',
        'beams',
      ],
    ],
    [
      'glazing',
      'ALPINE_CAR_VS',
      'ALPINE_GLASS',
      null,
      [
        // Rear glass follows the tailgate on the SUVs.
        'lids',
        'glazing',
        'roofMirrors',
        'cabin',
        'contour',
        'doors',
        'ride',
        'orbit',
        'light',
        'weather',
      ],
    ],
    ['spray', 'ALPINE_SPRAY_VS', 'ALPINE_SPRAY', null, ['axles', 'rainTime', 'brake', 'lamps', 'light']],
    ['rain', 'ALPINE_RAIN_VS', 'ALPINE_RAIN', null, ['rainMotion', 'weather', 'rainTime', 'beams', 'light']],
    [
      'dial',
      'DIAL_TEXT_VS',
      'ALPINE_DIAL',
      'mat_tex',
      ['accent', 'tach', 'metal', 'bowl', 'low', 'high', 'red', 'shift'],
    ],
    ['marks', 'DIAL_TEXT_VS', 'ALPINE_INSTRUMENT', null, ['pass', 'redline', 'red']],
    ['numbers', 'DIAL_TEXT_VS', 'DIAL_TEXT_FS', 'font', ['alpha', 'halo_on', 'needle_ang']],
    ['hand', 'DIAL_TEXT_VS', 'ALPINE_INSTRUMENT', null, ['pass', 'needle']],
    ['emblem', 'ALPINE_QUAD_VS', 'ALPINE_ROUNDEL', null, ['alpha']],
    ['icons', 'DIAL_TEXT_VS', 'ALPINE_INSTRUMENT', null, ['pass', 'accent', 'page']],
    ['scope', 'ALPINE_QUAD_VS', 'GFORCE_FS', null, ['accent', 'accent2', 'g', 'alpha']],
  ];
  const bg = ['bg', 'accent', 'sun', 'light', 'state', 'bars', 'radius', 'weather', 'headlampIcon', 'fog'];

  // All scenery shares one odometer. Its period is an exact multiple of
  // every ridge strip, marker spacing and asphalt texture repeat.
  function advance(metres, mps, dtMs) {
    return (metres + Math.max(0, mps) * dtMs * 0.001) % 3840;
  }

  // Exact damped spring step for a constant load between telemetry samples.
  // The front and rear have different natural frequencies and rebound rates.
  function spring(prev, load, dt, decay, frequency) {
    if (!prev) return [load, 0];
    const delta = prev[0] - load;
    const c = Math.cos(frequency * dt),
      s = Math.sin(frequency * dt) / frequency;
    const e = Math.exp(-decay * dt);
    const v = prev[1] + decay * delta;
    return [
      load + e * (delta * c + v * s),
      e * (prev[1] * c - (decay * v + frequency * frequency * delta) * s),
    ];
  }

  // One signed control for the entire scene. A bounded screen-space rate
  // keeps the far end of the lane steady even after a missed render tick.
  // Invert the same projection to turn the wheels, so they cross center
  // at the same time as the car, headlights and road.
  const centerBand = 1.25;
  function steering(previous, angle, dtMs, parked, sensitivity) {
    const gain = sensitivity >= 50 && sensitivity <= 150 ? sensitivity / 100 : 1;
    const wheel = Number.isFinite(angle) && Math.abs(angle) <= 900 ? angle : 0;
    // Fade out near-center noise without a step at the deadband boundary.
    const effective = wheel * clamp((Math.abs(wheel) - centerBand) / 1.5) * gain;
    const target = Math.atan(effective / 150) * (2 / Math.PI);
    if (dtMs == null) return { degrees: effective, bend: parked ? 0 : target, turn: target, rate: 0 };
    const dt = Math.max(0, Math.min(100, dtMs));
    const travelMs = Math.min(70, dt);
    const last = previous ? previous.turn : 0;
    const delta = target - last;
    // Ramp up on a reversal. A single contradictory packet should only
    // nudge the lane. The rate cap also responds to sensitivity.
    const cap = 0.00165 * (0.6 + 0.4 * gain);
    const prior = previous && previous.rate * delta > 0 ? Math.abs(previous.rate) : 0;
    const limit = Math.min(cap, prior + cap * travelMs / 95);
    const step = Math.min(Math.abs(delta) * (1 - Math.exp(-dt / 112)), limit * travelMs);
    const turn = dt && Math.abs(delta) < 0.00004 ? target : last + Math.sign(delta) * step;
    const degrees = turn === target ? effective : 150 * Math.tan(turn * Math.PI / 2);
    // Park keeps wheel travel visible, but the lane starts straight when
    // leaving the orbit view, even at full steering lock.
    const bend = previous ? previous.bend : 0;
    const travel = cap * travelMs;
    return {
      degrees, turn, rate: dt ? (turn - last) / dt : 0,
      bend: parked ? 0 : bend + Math.max(-travel, Math.min(travel, turn - bend)),
    };
  }

  // Wheel order is rear left/right, front left/right. Integrate the actual
  // path of each hub so changing lock at rest never changes wheel phase.
  function motion(prev, t, metres, mps, angle, g, gear) {
    const dt = prev ? Math.max(0, Math.min(2, (t - prev.at) / 1000)) : 0;
    const steering = Math.max(-0.55, Math.min(0.55, (angle * Math.PI) / (180 * 14)));
    const tangent = Math.tan(steering);
    const halfTrack = (tangent * 94) / 369;
    const left = 1 + halfTrack,
      right = 1 - halfTrack;
    const distance = prev ? metres - prev.metres + (metres < prev.metres ? 3840 : 0) : metres;
    const turn = (distance / 0.351) * (gear === 'R' ? -1 : 1);
    const paths = [left, right, Math.hypot(left, tangent), Math.hypot(right, tangent)];
    const spin = paths.map((path, i) => ((prev ? prev.spin[i] : 0) + turn * path) % (2 * Math.PI));
    const load = Math.max(-1, Math.min(1, g || 0)) * clamp(mps / 0.85);
    return {
      at: t,
      metres: metres,
      spin: spin,
      mps: mps,
      steer: [Math.atan(tangent / left), Math.atan(tangent / right)],
      front: spring(prev && prev.front, load * (load < 0 ? 6.4 : 4.6), dt, 5.3, 6.9),
      rear: spring(prev && prev.rear, -load * (load > 0 ? 6.2 : 4.9), dt, 5.9, 7.6),
      roll: spring(prev && prev.roll, Math.tanh(angle / 55) * 0.024 * clamp(mps / 9), dt, 6, 6.6),
    };
  }
  const panels = ['fl', 'fr', 'rl', 'rr', 'trunk', 'hood'];
  function bodyState(prev, t, speed, gear, contacts) {
    const dt = prev ? Math.max(0, t - prev.at) : 0;
    const parked = gear === 'P' && speed === 0;
    const start = parked && prev && prev.parked && t >= prev.at ? prev.start : t;
    const travel = panels.map((name, i) => {
      const open = contacts && contacts[name] === true;
      if (!prev) return open ? 1 : 0;
      const duration = i < 4 ? 690 : i === 4 ? 1480 : 1160;
      return clamp(prev.travel[i] + (dt / duration) * (open ? 1 : -1.24));
    });
    return { at: t, start: start, parked: parked, travel: travel };
  }

  function cabinState(prev, t, input, parked, slots) {
    const dt = prev ? Math.max(0, t - prev.at) : 0;
    const values = (input.windows || []).slice(0, 4);
    while (values.length < 4) values.push(0);
    values.push(input.slide, input.tilt);
    const locked = parked && input.locked;
    for (let i = 0; i < 2; i++) values.push(locked || (input.mirrors && input.mirrors[i]) ? 1 : 0);
    const travel = values.map((x, i) => {
      const target = clamp(x || 0);
      if (!prev) return target;
      const old = prev.travel[i];
      const step = dt / (i < 4 ? 1820 : i === 4 ? 2470 : i === 5 ? 890 : 750);
      return old + Math.max(-step, Math.min(step, target - old));
    });
    // The selected profile can carry two distinct ambient light colors.
    const presets = slots || [];
    const slot = presets[input.slot - 1] || '#2d94ff';
    const pair = slot.split('/');
    const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255);
    let main = rgb(pair[0]),
      upper = rgb(pair[1] || pair[0]);
    if (Number.isFinite(input.hue)) {
      const sector = input.hue / 60;
      main = [5, 3, 1].map((n) => {
        const k = (n + sector) % 6;
        return 1 - 0.94 * clamp(Math.min(k, 4 - k));
      });
      if (!pair[1]) upper = main;
    }
    const intensity = input.slot === 0 ? 0 : input.brightness == null ? 0.82 : clamp(input.brightness);
    const contourIntensity =
      input.slot === 0 ? 0 : input.contourBrightness == null ? intensity : clamp(input.contourBrightness);
    const blend = prev ? 1 - Math.exp(-dt / 165) : 1;
    const light = (target, key) =>
      target.map((v, i) => {
        const from = prev ? prev[key][i] : 0;
        const to = v * (key === 'contour' ? contourIntensity : intensity);
        const next = from + (to - from) * blend;
        return Math.abs(next - to) < 0.001 ? to : next;
      });
    return { at: t, travel: travel, cabin: light(main, 'cabin'), contour: light(upper, 'contour') };
  }

  // Project the axle centers onto the same lane curve as pathX in the
  // road shader. The off-axis camera needs a changing neutral yaw as the
  // lane moves. Solve for the rear offset and heading using two passes.
  function roadPose(bend, cam) {
    let x = -608 + 18 * bend;
    let yaw = Math.atan(-x / 1295.5);
    const pitch = ((-0.65 + cam.crx * 0.45) * Math.PI) / 180;
    for (let i = 0; i < 2; i++) {
      const axle = (z) => {
        const d = 1 + (z * Math.cos(yaw) * Math.cos(pitch)) / 1295.5;
        const dy = 64 + (134 - z * Math.sin(pitch)) / d;
        const t = clamp(1 - dy / 198);
        return (-608 + bend * (18 + t * (76 + 70 * t * t))) * d;
      };
      const rear = axle(106),
        front = axle(475);
      const slope = (rear - front) / 369;
      yaw = Math.asin(slope / Math.cos(pitch));
      x = rear + 106 * slope;
    }
    return {
      tx: x / 256,
      ty: -134 / 256,
      tz: 0,
      ry: (yaw * 180) / Math.PI,
      rx: (pitch * 180) / Math.PI,
      rz: 0,
    };
  }

  // Box top-left, dimensions, horizontal alignment, secondary scale, ink.
  const layout = {
    mode: [151, 76, 305, 33, 0, 1, 'hi'],
    clock: [133, 544, 120, 36, 0, 0.66],
    ambient: [298, 546, 112, 33, 0],
    odo: [444, 547, 181, 31, 0],
    speed: [832, 243, 256, 122, 0.5],
    unit: [885, 356, 150, 26, 0.5, 1, 'sub'],
    gear: [882, 383, 156, 52, 0.5, 0.65, 'hi', 'accent'],
    rpm: [855, 461, 210, 31, 0.5, 0.67, 'hi', 'sub'],
    page: [1358, 76, 355, 34, 0, 1, 'hi'],
    fuel: [1359, 541, 215, 35, 0, 0.7, 'fuel', 'sub'],
    range: [1574, 541, 247, 35, 1, 0.7, 'hi', 'sub'],
  };
  for (let i = 0; i < 4; i++) {
    layout['label' + i] = [1398, 159 + i * 87, 192, 27, 0, 1, 'sub'];
    layout['value' + i] = [1568, 147 + i * 87, 253, 41, 1, 0.67, 'hi', 'sub'];
    layout['g' + i] = [1340 + 248 * (i % 2), 396 + 49 * Math.floor(i / 2), 250, 32, 0.5, 0.67, 'hi', 'sub'];
  }
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const num = (x, d) => (x == null ? '--' : x.toFixed(d || 0));
  const signed = (x, d) => (x == null ? '--' : (x > 0 ? '+' : '') + num(x, d));
  // Pressure bars use the original gauge reading. Convert only the text.
  function boostReading(bar, km) {
    return [signed(bar == null || km ? bar : bar * 14.5037738, 1), km ? 'bar' : 'PSI'];
  }
  function averageReading(litresPer100, km) {
    return litresPer100 > 0 ? num(km ? litresPer100 : 235.215 / litresPer100, 1) : '--';
  }
  const ratio = (x, lo, hi) => (x == null ? 0 : hi <= lo ? (x >= hi ? 1 : 0) : clamp((x - lo) / (hi - lo)));
  const distance = (x, km) => (x == null ? null : x * (km ? 1 : 0.621371));
  const temp = (x, km) => (x == null ? null : km ? x : x * 1.8 + 32);
  const first = (value, unit) => [{ text: String(value) }, { text: unit || '', secondary: true }];
  const last = (label, value) =>
    !label ? first(value) : [{ text: label, secondary: true }, { text: String(value) }];
  const headings = ['PERFORMANCE', 'VITALS', 'TRIP & FUEL', 'G-FORCE'];

  // Local civil time, independent of the display's AM/PM label. The native
  // and PC clocks both pass local calendar fields in a UTC-based Date.
  function lighting(clock, car) {
    const d = car.localDate;
    let hour = d ? d.getUTCHours() + d.getUTCMinutes() / 60
      : Number(clock.slice(0, 2)) + Number(clock.slice(3, 5)) / 60;
    let dawn = 6, duration = 12;
    if (d && car.daylight !== 'fixed') {
      // Approximate mid-latitude seasons without requesting GPS. The arc
      // gets longer and its midpoint later in summer. Use calendar days
      // so midnight and the year boundary join without a visible jump.
      const y = d.getUTCFullYear();
      const date = Date.UTC(y, d.getUTCMonth(), d.getUTCDate());
      const year = Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1);
      const season = Math.cos(2 * Math.PI * (date - Date.UTC(y, 5, 21)) / year)
        * (car.daylight === 'south' ? -1 : 1);
      duration = 12.2 + 3.2 * season;
      dawn = 12.4 + 0.5 * season - duration / 2;
    } else if (d === null) {
      // Waiting for a valid BMW clock. Never interpret the MGU's UTC as
      // local time. With no vehicle indication either, show neutral dusk.
      hour = car.night == null ? 18 : car.night ? 0 : 12;
    }
    const elapsed = (hour - dawn + 24) % 24;
    const phase = Math.PI * (elapsed < duration ? elapsed / duration
      : 1 + (elapsed - duration) / (24 - duration));
    const height = Math.sin(phase);
    const blend = ratio(height, -0.26, 0.32);
    const day = blend * blend * (3 - 2 * blend);
    const twilight = Math.exp(-Math.pow(height * 4.6, 2));
    return [day, twilight, -Math.cos(phase), height];
  }

  function braking(speed, gear, g, wasOn) {
    return speed > 1 && gear !== 'R' && gear !== 'P' && g < (wasOn ? -0.04 : -0.08);
  }

  // A status update is a direction, not a lamp edge. Repeated notifications
  // must not retrigger the first flash. The PC mirrors signals.flashLit.
  const flashLit = typeof module !== 'undefined' ? require('./signals').flashLit : (ms) => ms % 640 < 335;
  function effects(previous, turn, level, t) {
    const dt = previous ? Math.max(0, t - previous.at) : 0;
    const start = !previous || previous.turn !== turn || t < previous.at ? t : previous.start;
    const lit = flashLit(t - start);
    const approach = (from, target, rise, fall) => {
      if (!previous) return target;
      const next = target + (from - target) * Math.exp(-dt / (target > from ? rise : fall));
      return Math.abs(next - target) < 0.002 ? target : next;
    };
    // Asphalt retains a sheen after a shower. Rain keeps falling at a stop.
    const rain = approach(previous && previous.rain, level, 310, 620);
    const wet = approach(previous && previous.wet, Math.sqrt(level), 970, 5600);
    return {
      at: t,
      start: start,
      turn: turn,
      rain: rain,
      wet: wet,
      left: lit && (turn === 'left' || turn === 'both') ? 1 : 0,
      right: lit && (turn === 'right' || turn === 'both') ? 1 : 0,
    };
  }

  function frame(theme, car, km, page, clock, cam, fit) {
    const dialScale = 0.8 * (fit ? fit.scale : 1);
    const dialOffset = fit ? -fit.dy / 256 : 0;
    const p = theme.palette,
      m = theme.materials,
      f = theme.features;
    const mode = String(car.mode || '--')
      .replace('_PLUS', '+')
      .replace(/_/g, ' ');
    const sport = f.adaptiveModes && /SPORT|TRACK/.test(mode);
    const eco = f.adaptiveModes && /ECO/.test(mode);
    const accent = sport ? [1, 0.36, 0.17, 1] : eco ? [0.17, 0.96, 0.76, 1] : p.accent;
    // Fixed dial engravings are in thousands of revolutions per minute.
    const scaleRpm = 8000;
    const rpm = car.rpm || 0,
      frac = clamp(rpm / scaleRpm);
    const sensed = car.rawRpm == null ? rpm : car.rawRpm;
    const red = sensed >= m.redlineRpm,
      prep = sensed >= m.redlineRpm - 700;
    const warn = f.rpmGaugeShiftFlash && prep;
    const fuel = ratio(car.fuel, 0, 100),
      reserve = car.low || (car.fuel != null && car.fuel < 15);
    const dist = km ? 'km' : 'mi',
      deg = km ? '°C' : '°F';
    const rng = num(distance(car.rangeKm, km)),
      odo = num(distance(car.odoKm, km));
    const oil = ['Oil temperature', num(temp(car.oil, km)), deg, ratio(car.oil, 50, 170)];
    const coolant = ['Coolant', num(temp(car.coolant, km)), deg, ratio(car.coolant, 40, 130)];
    const pressure = boostReading(car.boost, km);
    let rows = [
      ['Boost', pressure[0], pressure[1], ratio(car.boost, -0.5, 2)],
      ['Torque', num(car.torque), 'Nm', ratio(car.torque, 0, 800)],
      oil,
      coolant,
    ];
    if (page === 1)
      rows = [
        oil,
        coolant,
        ['Engine speed', num(car.rpm), 'rpm', frac],
        ['Stability control', car.dsc || '--', '', -1],
      ];
    if (page === 2) {
      rows = [
        ['Session', num(distance(car.tripKm, km), 1), dist, -1],
        ['Average', averageReading(car.avgL, km), km ? 'L/100 km' : 'MPG', -1],
        [
          'Fuel left',
          num(car.litres == null ? null : car.litres / (km ? 1 : 3.78541), 1),
          km ? 'L' : 'gal',
          -1,
        ],
        ['Odometer', odo, dist, -1],
      ];
    }
    const gx = car.gx || 0,
      gy = car.gy || 0;
    const shift = red ? p.arcRed : [1, 0.72, 0.09, 1];
    const metres = car.sceneryMetres || 0;
    const light = lighting(clock, car);
    const day = light[0],
      dusk = light[1];
    const sun = [0.35 + 0.63 * day, 0.58 + 0.35 * day, 1].map(
      (channel, i) => channel + ([1, 0.46, 0.18][i] - channel) * dusk
    );
    const turn = car.steering || steering(null, car.steer);
    const body = car.body || bodyState(null, 0, car.speed, car.gear, car.panels);
    const bend = body.parked ? 0 : turn.bend;
    const cabin = car.cabin || cabinState(null, 0, {}, body.parked, m.ambientSlots);
    const hinges = body.travel.map((x) => x * x * (3 - 2 * x));
    const azimuth =
      car.azimuth == null
        ? (((body.at - body.start) % 24000) * Math.PI) / 12000
        : (car.azimuth * Math.PI) / 180;
    const orbit = body.parked
      ? [1, azimuth, (0.81 + 0.105 * Math.pow(Math.cos(azimuth), 4)) *
          (1 - 0.17 * Math.max(hinges[4], hinges[5])), 0.296]
      : [0, 0, 1, 0];
    const brake = car.brake == null ? braking(car.speed, car.gear, gy, false) : car.brake;
    const fx = car.effects || effects(null, 'off', 0, 0);
    const chassis =
      car.motion ||
      motion(null, fx.at, metres, (car.speed || 0) * (km ? 1 / 3.6 : 0.44704), turn.degrees, gy, car.gear);
    const velocity = clamp(chassis.mps / 71.5264);
    const spray = fx.wet * clamp((chassis.mps - 0.6) / 24);
    // Steering drives the optics independently from the road projection.
    // Only a missing reading uses the original dusk-to-dawn low beam.
    const low = (status) => (status == null ? 1 - day : status ? 1 : 0);
    // This is ambient scenery. Density follows light and rain, with a PC
    // override. Wind advances with time even while the vehicle is parked.
    const density =
      car.fog == null ? clamp(0.42 + 0.19 * (1 - day) + 0.2 * dusk + 0.28 * fx.rain) : clamp(car.fog);
    const wind = ((fx.at % 128000) * Math.PI) / 64000;
    const speedFraction = clamp((car.speed || 0) / (km ? 257.49504 : 160));
    const redline = clamp(m.redlineRpm / scaleRpm);
    const u = {
      // Keep the small passes independent of unrelated odometer, tach
      // and orbit changes. The native renderer caches each uniform.
      parked: [orbit[0]],
      paint: car.paint || [0, 0, 0, 1],
      page: [page],
      redline: [redline],
      brake: [brake ? 1 : 0],
      rainMotion: [bend, speedFraction],
      glazing: cabin.travel.slice(0, 4),
      roofMirrors: cabin.travel.slice(4).map((x, i) => (i < 2 ? x : x * x * (3 - 2 * x))),
      cabin: cabin.cabin,
      contour: cabin.contour,
      doors: hinges.slice(0, 4),
      lids: hinges.slice(4),
      orbit: orbit,
      spin: chassis.spin,
      axles: [chassis.steer[0], chassis.steer[1], velocity, car.gear === 'R' ? -spray : spray],
      ride: f.podDynamicG ? [chassis.rear[0], chassis.front[0], chassis.roll[0]] : [0, 0, 0],
      fog: [density, wind],
      // Never show a lamp telltale for illumination inferred from the clock.
      headlampIcon: [car.highBeam ? 2 : car.lowLeft || car.lowRight ? 1 : 0],
      beams: [low(car.lowLeft), low(car.lowRight), car.highBeam ? 1 : 0, bend],
      lamps: [fx.left, fx.right],
      weather: [fx.rain, fx.wet],
      rainTime: [fx.rain || fx.wet ? (fx.at % 16000) / 1000 : 0],
      radius: [302 * dialScale],
      travel: [metres, bend],
      bg: p.bgBase,
      accent: accent,
      accent2: p.accent2,
      sun: sun.concat(bend),
      light: light,
      state: [fuel, reserve ? 1 : 0, page, warn ? 1 : 0],
      bars: rows.map((row) => row[3]),
      drive: [metres % 48, bend, brake ? 1 : 0, speedFraction],
      tach: [frac, redline, f.shiftBar ? ratio(sensed, m.shiftStartRpm, m.redlineRpm) : 0, warn ? 1 : 0],
      metal: m.bezelColor.map((c, i) => (i === 3 ? 1 : c * m.bezelMetallic)),
      bowl: m.bowlColor,
      low: sport ? [0.92, 0.06, 0.035, 1] : eco ? [0.02, 0.45, 0.38, 1] : p.arcLo,
      high: sport ? [1, 0.68, 0.29, 1] : eco ? [0.6, 1, 0.87, 1] : p.arcHi,
      red: p.arcRed,
      shift: shift,
      alpha: [1],
      halo_on: [f.activeNumeralHalo ? 1 : 0],
      needle_ang: [((230 - 280 * frac) * Math.PI) / 180],
      needle: m.needleColor,
      g: [gx, gy],
    };
    const face = { sx: dialScale, sy: dialScale, sz: 1, ty: dialOffset };
    const transforms = {
      sedan: body.parked ? { tx: 0, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0 } : roadPose(bend, cam),
      dial: face,
      marks: face,
      numbers: face,
      hand: Object.assign({ rz: 230 - 280 * frac }, face),
      emblem: Object.assign({}, face, { ty: dialOffset + (123 * dialScale) / 256 }),
      scope: { tx: 630 / 256, ty: 71 / 256 },
    };
    transforms.glazing = transforms.sedan;
    transforms.spray = transforms.sedan;
    const gear = car.gear || '--';
    const clockParts = (car.clockLabel || clock).split(' ');
    const text = {
      mode: first(mode),
      clock: first(clockParts[0], clockParts[1]),
      ambient: first(car.extC == null ? '--' : num(temp(car.extC, km)) + deg),
      odo: first(odo, dist),
      speed: first(num(car.speed)),
      unit: first(km ? 'KM/H' : 'MPH'),
      gear: last(/^\d+$/.test(gear) ? car.prog || '' : '', gear),
      rpm: warn ? first(red ? 'SHIFT' : 'PREP') : first(num(car.rpm), 'RPM'),
      page: first(headings[page]),
      fuel: last('FUEL  ', num(car.fuel) + '%'),
      range: last('RANGE  ', rng + ' ' + dist),
    };
    const gValues = [
      ['LAT', signed(car.gx, 2)],
      ['LONG', signed(car.gy, 2)],
      ['TOTAL', car.gx == null || car.gy == null ? '--' : num(Math.hypot(gx, gy), 2)],
      ['PEAK', num(car.peakG, 2)],
    ];
    rows.forEach((row, i) => {
      text['label' + i] = first(page === 3 ? '' : row[0]);
      text['value' + i] = page === 3 ? first('') : first(row[1], row[2]);
      text['g' + i] = page === 3 ? last(gValues[i][0] + '  ', gValues[i][1] + 'g') : first('');
    });
    const colors = {
      hi: p.textHi,
      sub: p.textSub,
      accent: accent,
      fuel: reserve ? [1, 0.52, 0.09, 1] : p.textHi,
    };
    function ink(key, secondary) {
      if (key === 'rpm' && warn) return shift;
      return colors[layout[key][secondary ? 7 : 6] || (secondary ? 'sub' : 'hi')];
    }
    // The fourth sun component is the road bend. Only the valley
    // backdrop, peaks and forest sample it. Avoid resending daylight
    // colors elsewhere for every tiny movement of the steering wheel.
    const sky = sun.concat(0);
    const lampLevels = [u.beams[0], u.beams[1], u.beams[2], 0];
    function uniform(key, name) {
      if (name === 'pass') return [key === 'marks' ? 0 : key === 'hand' ? 1 : 2];
      if (name === 'sun' && (key === 'road' || key === 'sedan' || key === 'fog')) return sky;
      if (name === 'beams' && key === 'sedan') return lampLevels;
      if (
        name === 'alpha' &&
        ((key === 'scope' && (page !== 3 || car.gx == null || car.gy == null)) ||
          (key === 'emblem' && !f.mEmblem))
      )
        return [0];
      return u[name];
    }
    return { uniform: uniform, transforms: transforms, text: text, ink: ink };
  }
  function tracking(key) {
    return key === 'speed' ? 0 : key === 'gear' ? -0.04 : 0.04;
  }
  return {
    // Reading helpers shared with the Classic Black dashboard.
    tools: { ratio: ratio, num: num, signed: signed, temp: temp, distance: distance, first: first },
    lighting: lighting,
    boostReading: boostReading,
    averageReading: averageReading,
    advance: advance,
    centerBand: centerBand,
    steering: steering,
    motion: motion,
    panels: panels,
    bodyState: bodyState,
    cabinState: cabinState,
    braking: braking,
    effects: effects,
    lighting: lighting,
    headings: headings,
    tracking: tracking,
    parts: parts,
    bg: bg,
    layout: layout,
    frame: frame,
  };
})();
if (typeof module !== 'undefined') module.exports = Alpine;
