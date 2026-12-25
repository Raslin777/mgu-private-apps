'use strict';

// Grand Touring: three round instruments photographed from a 3D model.
// Shared by the native renderer and the PC tester. The housing, dials and
// printed scales are baked into one texture per unit system. Pointers,
// displays, telltales and lighting are drawn live over it.
const Touring = (function () {
  const Common = typeof module !== 'undefined' ? require('./alpine') : Alpine;

  // The model is 100 px per unit with its camera 38 units away and 5 up.
  // Every face is parallel to the panel, so a circle at any depth stays a
  // circle. px() gives the design pixel of a point, k() its scale.
  const DISTANCE = 38, RISE = 5, FACE = -0.9;
  const k = (z) => DISTANCE / (DISTANCE - z);
  const px = (x, y, z) => [960 + 100 * x * k(z), 323 - 100 * ((y - RISE) * k(z) + RISE)];
  const at = (x, y) => [(x - 960) / 100, (323 - y) / 100];

  // Baked image: the 1920 x 646 design with a margin on every side, so the
  // full-height and extra-clearance fits still have leather to show.
  const texture = { w: 2048, h: 768, left: 64, top: 61 };

  // Pointer: dial center, height above the face, inner and outer radius,
  // width at the root, sweep. Angles are in degrees, counter-clockwise.
  const RIM = 0.315;
  const hands = [
    { key: 'speedHand', dial: [413, 348], lift: 0.27, r0: 0.198, r1: 2.76 - RIM - 0.1, w: 0.105, from: 225, sweep: -270, hub: 0.36, metal: [0.38, 2.11] },
    { key: 'rpmHand', dial: [960, 394], lift: 0.2, r0: 1.19, r1: 2.29 - RIM - 0.08, w: 0.15, from: 225, sweep: -270, metal: [1.24, 1.7] },
    { key: 'fuelHand', dial: [1507, 348], lift: 0.2, r0: 1.67, r1: 2.76 - RIM - 0.08, w: 0.14, from: 232, sweep: -104, metal: [1.72, 2.16] },
    { key: 'coolantHand', dial: [1507, 348], lift: 0.2, r0: 1.67, r1: 2.76 - RIM - 0.08, w: 0.14, from: -52, sweep: 104, metal: [1.72, 2.16] },
  ].map((h) => {
    const c = at(h.dial[0], h.dial[1]);
    const z = FACE + h.lift + 0.02;
    const s = 100 * k(z);
    const pivot = px(c[0], c[1], z);
    const out = {
      key: h.key, from: h.from, sweep: h.sweep, pivot: pivot,
      // root radius, tip radius, half width at the root and at the tip
      shape: [h.r0 * s, h.r1 * s, (h.w * s) / 2, h.w * s * 0.16],
      hub: [0, 0, 0],
    };
    if (h.hub) {
      // The cap covers the root. It sits higher, so it is offset slightly.
      const cap = px(c[0], c[1], -0.57);
      out.hub = [cap[0] - pivot[0], cap[1] - pivot[1], h.hub * 100 * k(-0.57)];
    }
    // The brushed face mirrors the lit pointer. The image sits as far
    // below the face as the pointer is above it, softened by the grain.
    out.mirror = px(c[0], c[1], FACE - h.lift - 0.02);
    // Center and radii of the bare metal that can show it.
    out.metal = px(c[0], c[1], FACE).concat(h.metal.map((x) => x * 100 * k(FACE)));
    return out;
  });

  const center = px(at(960, 394)[0], at(960, 394)[1], FACE + 0.13);
  const right = px(at(1507, 348)[0], at(1507, 348)[1], FACE + 0.13);
  const left = px(at(413, 348)[0], at(413, 348)[1], FACE + 0.02);
  const lcd = px(at(413, 348)[0], at(413, 348)[1] - 1.53, FACE + 0.0255);
  // Printed scales: center and radius for color and warning zones.
  const dials = { speed: left, rpm: px(at(960, 394)[0], at(960, 394)[1], FACE + 0.07), side: px(at(1507, 348)[0], at(1507, 348)[1], FACE + 0.07) };
  const collar = (1.07 + 0.19) * 100 * k(FACE + 0.1);

  // Text box: center or edge x, middle of the capitals y, line height,
  // width, alignment, tracking, scale of the secondary part, ink.
  const CAP = 0.479;
  const layout = {};
  function line(key, x, y, h, w, align, opts) {
    const o = opts || {};
    layout[key] = {
      box: [x - w * align, y - CAP * h, w, h], align: align,
      tracking: o.tracking || 0, scale: o.scale || 1, ink: o.ink || 'hi', ink2: o.ink2 || 'sub', glow: o.glow || 0,
    };
  }
  const cx = center[0], cy = center[1], rx = right[0], ry = right[1];
  line('left', cx - 39, cy - 75, 30, 34, 0.5, { ink: 'left' });
  line('beam', cx, cy - 75, 33, 38, 0.5, { ink: 'beam' });
  line('right', cx + 39, cy - 75, 30, 34, 0.5, { ink: 'right' });
  line('mode', cx, cy - 50, 21, 168, 0.5, { ink: 'mode', tracking: 0.09 });
  line('speed', cx, cy + 3, 122, 208, 0.5, { glow: 1, tracking: -0.03 });
  line('unit', cx, cy + 51, 22, 90, 0.5, { ink: 'sub' });
  line('gear', cx, cy + 78, 52, 120, 0.5, { ink2: 'accent', tracking: -0.04 });
  line('page', rx, ry - 113, 25, 190, 0.5, { ink: 'warm', tracking: 0.075 });
  const rowY = (i) => ry - 64.5 + 44.2 * i;
  for (let i = 0; i < 4; i++) {
    line('label' + i, rx - 112, rowY(i) + 1.5, 26, 142, 0, { ink: 'warm' });
    line('value' + i, rx + 112, rowY(i), 35, 172, 1, { scale: 0.63 });
    line('g' + i, rx + (i % 2 ? 56 : -56), ry + 56 + 27 * Math.floor(i / 2), 24, 108, 0.5, { scale: 0.8 });
  }
  line('range', rx, ry + 110, 26, 196, 0.5, { scale: 0.8, ink: 'fuel' });
  line('clock', lcd[0], lcd[1] - 12.5, 27, 136, 0.5, { scale: 0.7 });
  line('odo', lcd[0], lcd[1] + 13, 27, 136, 0.5, { scale: 0.7 });
  // Bars, page dots and the G-force reticle share one layer.
  const screen = [Math.round(rx - 152), Math.round(ry - 152), 304, 304];
  const screenOrigin = [rx - screen[0], ry - screen[1]];

  // Extra clearance shrinks the whole picture around the bottom of the
  // center accessory. The baked margin fills the sides.
  function fit(profile, height) {
    const inset = (height - 646) / 2;
    if (profile !== 'extra' || inset >= 192 - 165) return { scale: 1, x: 0, y: inset };
    const scale = 1920 / texture.w;
    return { scale: scale, x: 960 * (1 - scale), y: 192 - 165 * scale };
  }
  const place = (view, x, y) => [view.x + x * view.scale, view.y + y * view.scale];
  function box(view, b) {
    const p = place(view, b[0], b[1]);
    const out = [p[0], p[1], b[2] * view.scale, b[3] * view.scale];
    // Whole pixels keep small type on the panel grid.
    return out.map(Math.round);
  }

  const clamp = (x, lo, hi) => Math.min(hi == null ? 1 : hi, Math.max(lo || 0, x));
  const num = (x, d) => (x == null ? '--' : x.toFixed(d || 0));
  const signed = (x, d) => (x == null ? '--' : (x > 0 ? '+' : '') + num(x, d));
  const ratio = (x, lo, hi) => (x == null ? 0 : clamp((x - lo) / (hi - lo)));
  const distance = (x, km) => (x == null ? null : x * (km ? 1 : 0.621371));
  const temp = (x, km) => (x == null ? null : km ? x : x * 1.8 + 32);
  const pair = (value, unit) => [{ text: String(value) }, { text: unit || '', secondary: true }];
  const heading = (a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
  const words = (s) => String(s).replace(/ /g, '\u2009');
  const speedMax = (km) => (km ? 280 : 160);
  const fuelLow = (car) => !!car.low || (car.fuel != null && car.fuel < 15);

  // Pointer deflection, 0 to 1. A missing reading rests on the lower stop.
  // A little overtravel shows a value past the end of the scale.
  function targets(car, km) {
    const c = temp(car.coolant, km);
    return [
      clamp((car.speed || 0) / speedMax(km), 0, 1.012),
      clamp((car.rpm || 0) / 8000, 0, 1.012),
      ratio(car.fuel, 0, 100),
      km ? ratio(c, 70, 130) : ratio(c, 160, 260),
    ];
  }

  // Fuel and coolant move like damped gauges. Ambient light fades over two
  // seconds so a bridge or tunnel does not make the dials jump.
  function settle(previous, next, dt) {
    if (!previous) return next;
    const ease = (tau) => 1 - Math.exp(-Math.min(1000, Math.max(0, dt)) / tau);
    return {
      fuel: previous.fuel + (next.fuel - previous.fuel) * ease(900),
      coolant: previous.coolant + (next.coolant - previous.coolant) * ease(900),
      day: previous.day + (next.day - previous.day) * ease(700),
    };
  }

  // The car's own day/night status comes first, as on the factory dials.
  // The clock and season decide when the car does not report one.
  function daylight(car, clock) {
    if (car.dayNight != null) return car.dayNight ? 0 : 1;
    return Common.lighting(clock, car)[0];
  }

  // Each pointer has two flat faces along a ridge. The values are a least
  // squares fit to path-traced pointers at nine angles, within 0.6%. n is
  // the direction a face looks in. The light comes from above and left.
  const FACE_LIT = [[0.857, -0.0046, 0.011], [0.825, -0.0069, 0.0135], [0.783, -0.0093, 0.0164]];
  const FACE_NIGHT = [0.84, 0.803, 0.756];
  function facets(angle, day) {
    return [1, -1].map((side) => {
      const n = ((angle + side * 90) * Math.PI) / 180;
      return FACE_LIT.map((c, i) => {
        const lit = c[0] + c[1] * Math.cos(n) + c[2] * Math.sin(n);
        return FACE_NIGHT[i] + (lit - FACE_NIGHT[i]) * day;
      }).concat(1);
    });
  }

  function frame(theme, car, km, page, clock, t) {
    const p = theme.palette, m = theme.materials, f = theme.features;
    const mode = String(car.mode || '--').replace('_PLUS', '+').replace(/_/g, ' ');
    const sport = f.adaptiveModes && /SPORT|TRACK/.test(mode);
    const eco = f.adaptiveModes && /ECO/.test(mode);
    const accent = sport ? [1, 0.3, 0.1, 1] : eco ? [0.36, 0.86, 0.6, 1] : p.accent;
    const sensed = car.rawRpm == null ? car.rpm || 0 : car.rawRpm;
    const red = sensed >= m.redlineRpm;
    const shift = f.shiftBar ? ratio(sensed, m.shiftStartRpm, m.redlineRpm) : 0;
    const flash = f.rpmGaugeShiftFlash && red ? (Math.floor(t / FLASH_MS) % 2 ? 0.3 : 1) : 1;
    const low = fuelLow(car);
    const day = car.settled ? car.settled.day : daylight(car, clock);
    const aim = targets(car, km);
    if (car.settled) {
      aim[2] = car.settled.fuel;
      aim[3] = car.settled.coolant;
    }
    const angles = hands.map((h, i) => h.from + h.sweep * aim[i]);
    const dist = km ? 'km' : 'mi', deg = km ? '°C' : '°F';
    const odo = num(distance(car.odoKm, km));
    const boost = Common.boostReading(car.boost, km);
    const oil = ['Oil temp', num(temp(car.oil, km)), deg, ratio(car.oil, 50, 170)];
    const coolant = ['Coolant', num(temp(car.coolant, km)), deg, ratio(car.coolant, 40, 130)];
    const rows = [
      [['Boost', boost[0], boost[1], ratio(car.boost, -0.5, 2)], ['Torque', num(car.torque), 'Nm', ratio(car.torque, 0, 800)], oil, coolant],
      [oil, coolant, ['Engine', num(car.rpm), 'rpm', ratio(car.rpm, 0, 8000)], ['Stability', car.dsc || '--', '', -1]],
      [
        ['Session', num(distance(car.tripKm, km), 1), dist, -1],
        ['Average', Common.averageReading(car.avgL, km), km ? 'L/100 km' : 'MPG', -1],
        ['Fuel left', num(car.litres == null ? null : car.litres / (km ? 1 : 3.78541), 1), km ? 'L' : 'gal', -1],
        ['Fuel level', num(car.fuel), '%', ratio(car.fuel, 0, 100)],
      ],
      [['', '', '', -1], ['', '', '', -1], ['', '', '', -1], ['', '', '', -1]],
    ][page];
    const fx = car.effects || { left: 0, right: 0 };
    const beam = car.highBeam ? 2 : car.lowLeft || car.lowRight ? 1 : 0;
    const gear = car.gear || '--';
    const prog = /^\d+$/.test(gear) ? car.prog || '' : '';
    const parts = (car.clockLabel || clock).split(' ');
    const total = car.gx == null || car.gy == null ? null : Math.hypot(car.gx, car.gy);
    const g = page === 3
      ? [['LAT ', signed(car.gx, 2)], ['LONG ', signed(car.gy, 2)], ['TOTAL ', num(total, 2)], ['PEAK ', num(car.peakG, 2)]]
      : [];
    const text = {
      left: [{ text: fx.left ? '\ue002' : '\ue001' }],
      right: [{ text: fx.right ? '\ue004' : '\ue003' }],
      beam: [{ text: ['', '\ue005', '\ue006'][beam] }],
      mode: [{ text: words(car.demo ? 'DEMO' : mode) }],
      speed: [{ text: num(car.speed) }],
      unit: [{ text: km ? 'km/h' : 'mph' }],
      gear: prog ? [{ text: prog, secondary: true }, { text: gear }] : [{ text: gear }],
      page: [{ text: words(Common.headings[page]) }],
      range: page === 3 ? [{ text: '' }] : pair(num(distance(car.rangeKm, km)), words(dist + ' range')),
      clock: [
        { text: parts[0] }, { text: parts[1] || '', secondary: true },
        { text: '   ' + num(temp(car.extC, km)) }, { text: deg, secondary: true },
      ],
      odo: pair(odo, dist),
    };
    rows.forEach((row, i) => {
      text['label' + i] = [{ text: words(row[0]) }];
      text['value' + i] = pair(row[1], words(row[2]));
      text['g' + i] = g[i] ? [{ text: g[i][0], secondary: true }, { text: g[i][1] }] : [{ text: '' }];
    });
    const colors = {
      hi: p.textHi, sub: p.textSub, warm: p.accent2, accent: accent,
      left: fx.left ? GREEN : UNLIT, right: fx.right ? GREEN : UNLIT, beam: beam === 2 ? BLUE : GREEN,
      fuel: low ? AMBER : p.textHi, mode: car.demo ? AMBER : p.accent2,
    };
    const pulse = low ? 0.55 + 0.45 * Math.sin(t / 260) : 0;
    return {
      angles: angles,
      day: day,
      text: text,
      ink: (key, secondary) => colors[layout[key][secondary ? 'ink2' : 'ink']],
      // Lit telltales and the speed get a faint bloom, as behind real glass.
      glow: (key) => {
        const lit = key === 'left' ? fx.left : key === 'right' ? fx.right : key === 'beam' ? beam : layout[key].glow;
        return colors[layout[key].ink].slice(0, 3).concat(lit ? (key === 'speed' ? 0.1 : 0.34) : 0);
      },
      background: {
        light: [0.4 + 0.6 * day, 1, shift, flash],
        mains: heading(angles[0]).concat(heading(angles[1])),
        sides: heading(angles[2]).concat(heading(angles[3])),
        // The collar fills upward on both sides. Height of its edge, -1 to 1.
        fill: [shift < 1 ? -Math.cos(Math.PI * shift) : 1.1],
        alert: [pulse, red ? 1 : 0],
      },
      screen: {
        accent: accent,
        bars: rows.map((row) => row[3]),
        state: [page, page === 3 && total != null ? 1 : 0],
        g: [clamp(car.gx || 0, -1.2, 1.2), clamp(car.gy || 0, -1.2, 1.2)],
      },
      facets: angles.map((a) => facets(a, day)),
    };
  }
  // 2.6 flashes a second. Three is the usual limit for photosensitivity.
  const FLASH_MS = 192;
  const GREEN = [0.16, 0.92, 0.44, 1];
  const BLUE = [0.24, 0.52, 1, 1];
  const AMBER = [1, 0.55, 0.08, 1];
  const UNLIT = [0.25, 0.215, 0.165, 1];

  // One quad per pointer, long axis along +x from the pivot, in pixels.
  // The mesh camera maps UNIT pixels to one world unit at z = 0.
  const camera = { fov: 28, cx: 0, cy: 0, cz: 5.06, crx: 0, cry: 0, crz: 0 };
  const UNIT = 646 / (2 * camera.cz * Math.tan((camera.fov * Math.PI) / 360));
  function buildMesh() {
    const parts = {};
    const stats = { partCount: 0, totalVertices: 0, totalTriangles: 0, totalIndices: 0, totalBytes: 0 };
    hands.forEach((h) => {
      const x0 = h.shape[0] - 2, x1 = h.shape[1] + 2, y = h.shape[2] + 2;
      const uv = [x0, -y, x1, -y, x1, y, x0, y];
      const positions = [];
      for (let i = 0; i < 8; i += 2) positions.push(uv[i] / UNIT, uv[i + 1] / UNIT, 0);
      parts[h.key] = {
        positions: new Float32Array(positions), texcoords: new Float32Array(uv),
        indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
      };
      stats.partCount++;
      stats.totalVertices += 4;
      stats.totalTriangles += 2;
      stats.totalIndices += 6;
      stats.totalBytes += 4 * 5 * 4 + 6 * 2;
    });
    return { parts: parts, stats: stats };
  }
  // The mesh rect is always 646 px high, centered on the layer.
  function pose(i, angle, view, inset) {
    const p = place(view, hands[i].pivot[0], hands[i].pivot[1]);
    return {
      tx: (p[0] - 960) / UNIT, ty: (323 - (p[1] - inset)) / UNIT, tz: 0,
      rx: 0, ry: 0, rz: angle, sx: view.scale, sy: view.scale, sz: 1,
    };
  }
  // The hub cap in the pointer's own axes.
  function hub(i, angle) {
    const h = hands[i].hub, a = (angle * Math.PI) / 180, x = h[0], y = -h[1];
    return [x * Math.cos(a) + y * Math.sin(a), y * Math.cos(a) - x * Math.sin(a), h[2]];
  }
  // Values that only change with the fit or the unit system.
  function constants(view, height) {
    const s = 1 / view.scale;
    return {
      view: [-view.x * s, -view.y * s, s, height],
      origin: [texture.left, texture.top, 1 / texture.w, 1 / texture.h],
      rpm: dials.rpm.concat(collar),
      side: dials.side,
    };
  }

  return {
    texture: texture, hands: hands, layout: layout, screen: screen, screenOrigin: screenOrigin, camera: camera,
    fit: fit, box: box, pose: pose, hub: hub, constants: constants, buildMesh: buildMesh,
    targets: targets, settle: settle, daylight: daylight, frame: frame, facets: facets, speedMax: speedMax,
    headings: Common.headings, px: px, at: at,
  };
})();
if (typeof module !== 'undefined') module.exports = Touring;
