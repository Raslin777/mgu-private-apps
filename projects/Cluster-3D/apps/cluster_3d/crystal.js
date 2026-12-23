'use strict';

// Crystal's instrument logic and layout, shared by the native renderer and
// the PC tester. quads lists every layer once: its shader, pixels, textures
// and uniforms. Both renderers loop over it, so they cannot drift apart.
const Crystal = (function () {
  const shared = typeof module !== 'undefined' ? require('./alpine') : Alpine;
  const STONES = 40; // per dial, over the full scale
  const BAR = 15; // per side bar
  const DEG = Math.PI / 180;
  const FACE = 376;

  const clamp = (x, lo, hi) => Math.min(hi == null ? 1 : hi, Math.max(lo || 0, x));
  const num = (x, d) => (x == null || !isFinite(x) ? '--' : x.toFixed(d || 0));
  const signed = (x, d) => (x == null ? '--' : (x >= 0 ? '+' : '-') + Math.abs(x).toFixed(d));
  const ratio = (x, lo, hi) => (x == null ? 0 : clamp((x - lo) / (hi - lo)));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // Theme colours are display values. The light shader works in linear light.
  const linear = (c) => c.slice(0, 3).map((v) => Math.pow(clamp(v), 2.2)).concat(1);

  // The bake camera sits 17 units back and 0.9 up. Text and hands use the same
  // projection, so they stand at their real depth inside the dials.
  function project(x, y, z) {
    const k = 17 / (17 - z);
    return [960 + 100 * x * k, 323 - 100 * ((y - 0.9) * k + 0.9)];
  }

  const PANEL = -0.364, HUB = -0.35;
  // World position, capital height in pixels, alignment, box width, inks,
  // size of the second style, and whether both styles share their middle.
  const lines = {
    speed: [-3.86, -0.22, HUB, 55, 0.5, 236],
    unit: [-3.86, -0.75, HUB, 14, 0.5, 130, 'unit'],
    rpm: [3.86, -0.22, HUB, 39, 0.5, 220],
    rpmUnit: [3.86, -0.75, HUB, 14, 0.5, 150, 'rpm'],
    mode: [0, 1.25, PANEL, 17, 0.5, 250],
    gear: [0, 0.42, PANEL, 82, 0.5, 206, 'hi', 'accent', 0.47, true],
    title: [0, -0.53, PANEL, 11.5, 0.5, 188, 'title'],
    trip: [0, -1.77, PANEL, 17, 0.5, 216, 'hi', 'sub', 0.76],
    value0: [-6.98, 0.71, PANEL, 21, 1, 160, 'hi', 'sub', 0.56],
    value1: [-6.98, -0.52, PANEL, 21, 1, 160, 'hi', 'sub', 0.56],
    value2: [9.12, 0.71, PANEL, 21, 1, 150, 'oil', 'sub', 0.56],
    value3: [9.12, -0.52, PANEL, 21, 1, 120, 'coolant', 'sub', 0.56],
    clock: [-8.8, -1.72, PANEL, 18, 0, 128, 'hi', 'hi', 0.72],
    ambient: [-6.98, -1.72, PANEL, 18, 1, 84],
    odo: [-8.8, -2.2, PANEL, 18, 0, 184, 'hi', 'hi', 1],
    fuel: [7.32, -1.72, PANEL, 18, 0, 84, 'fuel'],
    range: [9.12, -1.72, PANEL, 18, 1, 130, 'hi', 'hi', 1],
  };
  for (let i = 0; i < 4; i++) {
    lines['key' + i] = [-0.9, -0.96 - 0.32 * i, PANEL, 11.5, 0, 104, 'sub'];
    lines['info' + i] = [0.9, -0.96 - 0.32 * i, PANEL, 16, 1, 104, 'hi', 'sub', 0.68];
    lines['g' + i] = [i % 2 ? 0.66 : -0.66, -1.79 - 0.28 * Math.floor(i / 2), PANEL, 13, 0.5, 126, 'hi', 'sub', 0.86];
  }

  // Convert once to integer pixel boxes. A glyph cell is 88 units high with
  // 54-unit capitals standing on line 66 (see font_crystal.js).
  const layout = {};
  Object.keys(lines).forEach((key) => {
    const l = lines[key];
    const at = project(l[0], l[1], l[2]);
    const h = Math.round((l[3] * 88) / 54);
    layout[key] = {
      box: [Math.round(at[0] - l[5] * l[4]), Math.round(at[1] - (h * 39) / 88), l[5], h],
      align: l[4],
      ink: l[6] || 'hi',
      ink2: l[7] || 'sub',
      scale2: l[8] || 1,
      line: l[9] ? 39 / 88 : 66 / 88,
      tracking: key === 'speed' || key === 'rpm' || key === 'gear' ? -0.012 : 0.008,
    };
  });

  const ART = [1056, 376];
  const cell = (x, y, w, h) => [x / ART[0], y / ART[1], w / ART[0], h / ART[1]];
  const dialBox = [392, 165, FACE, FACE];
  // [name, shader, box, z, textures, uniforms]
  const quads = [
    ['light', 'CRYSTAL_BG', null, 0,
      { base: 'base', keys_a: 'keysA', keys_b: 'keysB', stones: 'stones' },
      ['key', 'tint', 'ring', 'bars', 'more', 'warn', 'lo', 'hi', 'red', 'flash']],
    ['speedDial', 'CRYSTAL_DIAL', dialBox, 10, { art: 'art' },
      ['cell', 'centers', 'dial', 'light', 'ink', 'red', 'accent', 'needle']],
    ['rpmDial', 'CRYSTAL_DIAL', [1920 - 392 - FACE - 1, 165, FACE, FACE], 10, { art: 'art' },
      ['cell', 'centers', 'dial', 'light', 'ink', 'red', 'accent', 'needle']],
    ['leftLabels', 'CRYSTAL_ART', [60, 232, 150, 320], 10, { art: 'art' }, ['cell', 'ink', 'accent', 'split', 'hot', 'alpha']],
    ['rightLabels', 'CRYSTAL_ART', [1637, 232, 150, 320], 10, { art: 'art' }, ['cell', 'ink', 'accent', 'split', 'hot', 'alpha']],
    ['lamp', 'CRYSTAL_ART', [936, 530, 48, 40], 10, { art: 'art' }, ['cell', 'ink', 'accent', 'split', 'hot', 'alpha']],
    ['stripes', 'CRYSTAL_MARKS', [0, 190, 32, 19], 10, {}, ['ink', 'accent', 'page', 'alpha']],
    ['pages', 'CRYSTAL_MARKS', [916, 344, 88, 8], 10, {}, ['ink', 'accent', 'page', 'alpha']],
    ['scope', 'CRYSTAL_G', null, 10, {}, ['g', 'scope', 'ink', 'accent']],
  ];
  const cells = {
    speedDial: cell(0, 0, FACE, FACE),
    rpmDial: cell(FACE, 0, FACE, FACE),
    leftLabels: cell(752, 0, 150, 320),
    rightLabels: cell(904, 0, 150, 320),
    lamp: cell(752, 328, 48, 40),
    lampHigh: cell(808, 328, 48, 40),
  };
  // Pixel centers of the scales and hands inside their layers.
  const centers = {};
  [['speedDial', -1], ['rpmDial', 1]].forEach((d) => {
    const box = quads.find((q) => q[0] === d[0])[2];
    const scale = project(3.86 * d[1], -0.33, -0.3), hand = project(3.86 * d[1], -0.33, -0.2);
    centers[d[0]] = [scale[0] - box[0], scale[1] - box[1], hand[0] - box[0], hand[1] - box[1]];
  });

  const headings = ['PERFORMANCE', 'VITALS', 'TRIP & FUEL', 'G-FORCE'];

  // Critically damped spring, exact for any frame time. It has no overshoot
  // and a continuous speed, so 10 Hz bus data still moves like a real hand.
  function spring(s, target, omega, dt) {
    if (!s) return [target, 0];
    const d = s[0] - target;
    const k = (s[1] + omega * d) * dt;
    const e = Math.exp(-omega * dt);
    const x = target + (d + k) * e;
    const v = (s[1] - omega * k) * e;
    return Math.abs(x - target) < 1e-4 && Math.abs(v) < 1e-3 ? [target, 0] : [x, v];
  }
  const smoother = (x) => { x = clamp(x); return x * x * x * (x * (6 * x - 15) + 10); };

  // Both hands sweep once when the cluster appears at a standstill, like the
  // factory instruments. Any movement hands the scale straight back.
  function sweep(ms) {
    return ms < 820 ? smoother(ms / 820) : 1 - smoother((ms - 940) / 1000);
  }

  function advance(prev, t, input) {
    const dt = prev ? clamp((t - prev.at) / 1000, 0, 0.1) : 0;
    const start = prev && t >= prev.at ? prev.start : t;
    const age = t - start;
    const max = input.speedMax || 160;
    const speed = clamp((input.speed || 0) / max) * STONES;
    const rpm = clamp((input.rpm || 0) / 8000) * STONES;
    const still = input.speed != null && input.speed < 0.5;
    let greet = prev ? prev.greet : still ? 1 : 0;
    if (greet && !still) greet *= Math.exp(-dt / 0.07);
    if (age > 1960 || greet < 0.004) greet = 0;
    // The shift cue is a large, bright area in front of the driver. It stays
    // within three flashes a second (WCAG 2.3.1, photosensitivity): however the
    // revs move, a pulse runs to its end and the next waits 350 ms or more.
    // Stages also need 150 rpm of slack to clear. The words change at once.
    const red = input.redline || 6000, was = prev ? prev.stage : 0, revs = input.rpm || 0;
    const stage = revs >= red - (was === 2 ? 150 : 0) ? 2 : revs >= red - 700 - (was ? 150 : 0) ? 1 : 0;
    let pulse = prev ? prev.pulse : 0, pulseAt = prev && t >= prev.at ? prev.pulseAt : -1e6;
    const since = t - pulseAt;
    if (stage && (since >= (stage === 2 ? 400 : 500) || (stage > pulse && since >= 350))) { pulse = stage; pulseAt = t; }
    else if (stage > pulse && since < 200) pulse = stage; // amber turns red within the same pulse
    const s = {
      at: t, start: start, greet: greet, stage: stage, pulse: pulse, pulseAt: pulseAt,
      lit: clamp(1 - (t - pulseAt - 220) / 50),
      speed: spring(prev && prev.speed, speed, 15, dt),
      rpm: spring(prev && prev.rpm, rpm, 24, dt),
      fade: smoother(age / 520),
    };
    const show = greet ? sweep(age) * greet * STONES : 0;
    s.pos = [Math.max(s.speed[0], show), Math.max(s.rpm[0], show)];
    s.glow = s.pos.map((x, i) => {
      const old = prev ? prev.glow[i] : x;
      return old > x ? x + (old - x) * Math.exp(-dt / 0.32) : x;
    });
    // Cornering slides the studio lights across the metal and the stones.
    const pan = greet ? Math.sin(clamp(age / 1900) * 2 * Math.PI) * greet : clamp((input.gx || 0) / 0.85, -1.15, 1.15);
    s.pan = spring(prev && prev.pan, pan, 7, dt);
    s.lift = spring(prev && prev.lift, clamp((input.gy || 0) / 0.9, -1), 7, dt);
    s.gx = spring(prev && prev.gx, clamp(input.gx || 0, -1), 14, dt);
    s.gy = spring(prev && prev.gy, clamp(input.gy || 0, -1), 14, dt);
    s.hx = spring(prev && prev.hx, s.gx[0], 5, dt);
    s.hy = spring(prev && prev.hy, s.gy[0], 5, dt);
    const bars = input.bars.map((x) => clamp(x) * BAR);
    s.bars = bars.map((x, i) => spring(prev && prev.bars[i], x, i < 2 ? 13 : 5, dt));
    // Highest readings since the theme started.
    const old = prev ? prev.peaks : {};
    s.peaks = {};
    ['boost', 'torque', 'rpm'].forEach((k) => {
      const x = input.peaks[k];
      s.peaks[k] = x == null ? old[k] : old[k] == null ? x : Math.max(old[k], x);
    });
    s.moving = greet > 0 || age < 700;
    return s;
  }

  // Where each light stands: -1 far left to 1 far right.
  function keyLights(pan, lift) {
    return [-1, -0.33, 0.33, 1].map((at, i) => {
      const d = (at - pan * 1.1) / 0.72;
      return ((i % 3 ? 0 : 0.46) + 1.15 * Math.exp(-d * d)) * (1 + 0.16 * lift);
    });
  }

  function palette(theme, car, source) {
    const p = theme.palette;
    const ice = { lo: linear(p.arcLo), hi: linear(p.arcHi), accent: p.accent };
    const from = (c) => {
      // Keep the hue at full strength. Brightness only dims the glow.
      const top = Math.max(c[0], c[1], c[2], 0.001);
      const pure = c.slice(0, 3).map((v) => v / top);
      const l = linear(pure);
      return {
        lo: l.slice(0, 3).map((v) => Math.pow(v, 1.35)).concat(1),
        hi: mix(l, [1, 1, 1, 1], 0.34),
        accent: mix(pure, [1, 1, 1], 0.12).concat(1),
      };
    };
    if (source === 'mode') {
      const mode = String(car.mode || '');
      if (/SPORT|TRACK/.test(mode)) return from([1, 0.33, 0.07]);
      if (/ECO/.test(mode)) return from([0.1, 1, 0.66]);
    }
    if (source === 'cabin' && car.cabin && Math.max.apply(null, car.cabin) > 0.02) return from(car.cabin);
    return ice;
  }

  const DOORS = [['hood', 'HOOD OPEN'], ['trunk', 'TRUNK OPEN'], ['doors', 'DOOR OPEN']];
  function notice(panels) {
    if (!panels) return '';
    const open = {
      hood: panels.hood === true,
      trunk: panels.trunk === true,
      doors: ['fl', 'fr', 'rl', 'rr'].some((k) => panels[k] === true),
    };
    const found = DOORS.filter((d) => open[d[0]]);
    return !found.length ? '' : found.length > 1 && open.doors ? 'DOORS OPEN' : found[0][1];
  }

  function frame(theme, car, km, page, clock, state, source) {
    const p = theme.palette, m = theme.materials, f = theme.features;
    const deg = km ? '°C' : '°F', dist = km ? 'km' : 'mi';
    const temp = (x) => (x == null ? null : km ? x : x * 1.8 + 32);
    const far = (x) => (x == null ? null : x * (km ? 1 : 0.621371));
    const ink = palette(theme, car, source);
    const sensed = car.rawRpm == null ? car.rpm || 0 : car.rawRpm;
    const redline = m.redlineRpm;
    const shift = f.rpmGaugeShiftFlash ? state.stage : 0;
    const red = state.pulse === 2;
    const flash = f.rpmGaugeShiftFlash ? Math.max(state.lit * (red ? 1 : 0.7), shift ? 0.08 : 0) : 0;
    const heat = f.shiftBar ? ratio(sensed, m.shiftStartRpm, redline) * 0.9 : 0;
    const signal = red ? linear(p.arcRed) : [1, 0.42, 0.03, 1];
    const signalInk = shift === 2 ? p.arcRed : [1, 0.68, 0.16, 1];
    const low = car.low || (car.fuel != null && car.fuel < 15);
    const pulse = 0.78 + 0.22 * Math.sin(state.at / 260);
    const warn = [low ? pulse : 0, car.oil > 128 ? pulse : 0, car.coolant > 115 ? pulse : 0];
    // The room lights follow the clock: neutral by day, warm at dusk, dim at night.
    const sky = shared.lighting(clock, car);
    const day = sky[0], dusk = sky[1];
    const room = 0.86 + 0.26 * day;
    const tint = mix(mix([0.76, 0.86, 1], [1, 0.98, 0.95], day), [1, 0.78, 0.6], dusk * 0.4).map((v) => v * room);
    const angle = (i) => (225 - (270 * state.pos[i]) / STONES) * DEG;
    const fx = car.effects || { left: 0, right: 0 };
    const pan = state.pan[0], lift = state.lift[0];
    const key = [clamp(pan, -1) * 0.8, 0.6 + 0.4 * (1 - Math.abs(clamp(pan, -1)))];
    const hasG = car.gx != null && car.gy != null;
    const total = hasG ? Math.hypot(car.gx, car.gy) : null;
    const big = page === 3;
    const radius = big ? 46 : 41;
    const at = project(0, big ? -1.2 : -1.09, PANEL);
    const span = radius * 2 + 22;
    const amber = [1, 0.6, 0.12, 1];
    const alpha = [state.fade];

    const u = {
      light: {
        key: keyLights(pan, lift),
        tint: tint.concat(0.82 + 0.3 * day + 0.06 * dusk),
        ring: state.pos.concat(state.glow),
        bars: state.bars.slice(0, 4).map((b) => b[0]),
        more: [state.bars[4][0], (redline / 8000) * STONES, flash, heat],
        warn: warn.concat(state.fade),
        lo: ink.lo, hi: ink.hi, red: linear(p.arcRed), flash: signal,
      },
      leftLabels: { cell: cells.leftLabels, ink: p.textSub, accent: ink.accent, split: [-0.255, 0, 0, 0], hot: amber, alpha: alpha },
      rightLabels: { cell: cells.rightLabels, ink: p.textSub, accent: ink.accent, split: [0.255, warn[1], warn[2], warn[0]], hot: p.arcRed, alpha: alpha },
      lamp: {
        cell: car.highBeam ? cells.lampHigh : cells.lamp, ink: car.highBeam ? [0.2, 0.52, 1, 1] : [0.1, 0.92, 0.36, 1],
        accent: p.textSub, split: [0, 0, 0, 0], hot: amber, alpha: alpha,
      },
      stripes: { ink: p.textSub, accent: ink.accent, page: [-1], alpha: alpha },
      pages: { ink: p.textSub, accent: ink.accent, page: [page], alpha: alpha },
      scope: {
        g: [state.gx[0], state.gy[0], state.hx[0], state.hy[0]],
        scope: [radius, clamp(car.peakG || 0), hasG ? 1 : 0, state.fade],
        ink: p.textSub, accent: ink.accent,
      },
    };
    const hand = m.needleColor;
    [['speedDial', 0, -1], ['rpmDial', 1, 1]].forEach((d) => {
      u[d[0]] = {
        cell: cells[d[0]], centers: centers[d[0]],
        dial: [angle(d[1]), d[1] ? (redline / 8000) * 270 * DEG : 9, d[2], state.fade],
        light: [key[0], key[1], d[1] ? fx.right : fx.left, d[1] && red ? flash : 0],
        ink: p.textHi, red: p.arcRed, accent: ink.accent, needle: hand,
      };
    });

    const boost = shared.boostReading(car.boost, km);
    const mode = String(car.mode || '--').replace('_PLUS', '+').replace(/_/g, ' ');
    const gear = car.gear || '--';
    const program = /^\d+$/.test(gear) ? car.prog || '' : '';
    const clockParts = (car.clockLabel || clock).split(' ');
    const say = (a, b) => [{ text: String(a) }].concat(b ? [{ text: b, secondary: true }] : []);
    const alert = notice(car.panels);
    const text = {
      speed: say(num(car.speed)),
      unit: say(car.speed == null ? 'NO DATA' : km ? 'KM/H' : 'MPH'),
      rpm: say(num(car.rpm)),
      rpmUnit: say(shift === 2 ? 'SHIFT' : shift ? 'PREP' : car.rpm == null ? 'NO DATA' : car.rpm < 120 ? 'READY' : 'RPM'),
      mode: say(mode),
      gear: program ? [{ text: program, secondary: true }, { text: gear }] : say(gear),
      title: say(alert || (car.demo ? 'DEMO' : page ? headings[page] : '')),
      trip: page ? say('') : [{ text: 'TRIP ', secondary: true }, { text: num(far(car.tripKm), 1) + ' ' + dist }],
      value0: say(boost[0].replace('+', ''), boost[1]),
      value1: say(num(car.torque), 'NM'),
      value2: say(num(temp(car.oil)), deg),
      value3: say(num(temp(car.coolant)), deg),
      clock: say(clockParts[0], clockParts[1]),
      ambient: say(car.extC == null ? '--' : num(temp(car.extC)) + deg),
      odo: say(num(far(car.odoKm)) + ' ' + dist),
      fuel: say(num(car.fuel) + '%'),
      range: say(num(far(car.rangeKm)) + ' ' + dist),
    };
    const peaks = state.peaks;
    const top = shared.boostReading(peaks.boost, km);
    const rows = page === 1 ? [
      ['STABILITY', car.dsc || '--'],
      ['PEAK BOOST', top[0].replace('+', ''), top[1]],
      ['PEAK TORQUE', num(peaks.torque), 'NM'],
      ['PEAK RPM', num(peaks.rpm)],
    ] : page === 2 ? [
      ['TRIP', num(far(car.tripKm), 1), dist],
      ['AVERAGE', shared.averageReading(car.avgL, km), km ? 'L/100' : 'MPG'],
      ['FUEL LEFT', num(car.litres == null ? null : car.litres / (km ? 1 : 3.78541), 1), km ? 'L' : 'GAL'],
    ] : [];
    const g = big ? [['LAT ', signed(car.gx, 2)], ['LONG ', signed(car.gy, 2)], ['TOTAL ', num(total, 2)], ['PEAK ', num(car.peakG, 2)]] : [];
    for (let i = 0; i < 4; i++) {
      text['key' + i] = say(rows[i] ? rows[i][0] : '');
      text['info' + i] = rows[i] ? say(rows[i][1], rows[i][2]) : say('');
      text['g' + i] = g[i] ? [{ text: g[i][0], secondary: true }, { text: g[i][1] }] : say('');
    }
    const inks = {
      hi: p.textHi, sub: p.textSub, accent: ink.accent,
      unit: car.speed == null ? amber : p.textSub,
      rpm: shift ? signalInk : car.rpm == null ? amber : p.textSub,
      title: alert || car.demo ? amber : p.textSub,
      fuel: low ? amber : p.textHi,
      oil: warn[1] ? p.arcRed : p.textHi,
      coolant: warn[2] ? p.arcRed : p.textHi,
    };
    return {
      quads: u,
      text: text,
      ink: (key, second) => {
        const c = inks[second ? layout[key].ink2 : layout[key].ink];
        return [c[0], c[1], c[2], (c[3] == null ? 1 : c[3]) * state.fade];
      },
      // Layers that move or rest. Everything else stays where it was mounted.
      boxes: { scope: [Math.round(at[0] - span / 2), Math.round(at[1] - span / 2), span, span] },
      visible: { scope: page === 0 || big, lamp: !!(car.highBeam || car.lowBeam) },
    };
  }

  // The stripes sit just left of the centered mode name.
  function stripesX(centres) {
    const box = layout.mode.box;
    let left = Infinity;
    for (let i = 0; i < centres.length; i++) if (centres[i] > -50) left = Math.min(left, centres[i]);
    return Math.round(box[0] + (left - 0.3) * box[3] - 36);
  }

  // The accessory above the panel hides a little more with Extra clearance.
  function place(key, box, fit) {
    const drop = fit === 'extra' && (key === 'mode' || key === 'stripes') ? 16 : 0;
    return [box[0], box[1] + drop, box[2], box[3]];
  }

  function inputs(car, km, unitMax, redline) {
    return {
      redline: redline,
      speed: car.speed, speedMax: unitMax, rpm: car.rawRpm == null ? car.rpm : car.rawRpm, gx: car.gx, gy: car.gy,
      bars: [ratio(car.boost, -0.5, 2), ratio(car.torque, 0, 800), ratio(car.oil, 50, 170), ratio(car.coolant, 40, 130), ratio(car.fuel, 0, 100)],
      peaks: { boost: car.boost, torque: car.torque, rpm: car.rawRpm == null ? car.rpm : car.rawRpm },
    };
  }

  return {
    STONES: STONES, BAR: BAR, ART: ART, FACE: FACE,
    speedMax: (km) => (km ? 260 : 160),
    project: project, layout: layout, quads: quads, cells: cells, headings: headings,
    spring: spring, sweep: sweep, advance: advance, keyLights: keyLights, palette: palette,
    notice: notice, inputs: inputs, frame: frame, stripesX: stripesX, place: place,
  };
})();
if (typeof module !== 'undefined') module.exports = Crystal;
