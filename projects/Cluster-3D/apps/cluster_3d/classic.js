'use strict';

// Classic Black. Two analog dials and a center screen, shared by the native
// renderer and the PC tester. The dial plates are baked images. Positions
// here follow the same camera, so live parts land on the baked ones.
const Classic = (function (Alpine) {
  const { ratio, num, signed, temp, distance, first } = Alpine.tools;

  // The camera sits 34 units from the dial plane, 100 panel pixels each.
  // Raised parts move away from the panel center by this factor.
  const lift = (z) => 34 / (34 - z);
  const at = (x, y, z) => [960 + 100 * lift(z) * x, 323 - 100 * lift(z) * y];

  // Needles: center, tip length and hub radius in design pixels.
  const DIAL = 5.3;
  const pivots = {
    speed: at(-DIAL, -0.15, 0.22), tach: at(DIAL, -0.15, 0.22),
    fuel: at(-DIAL, -1.57, 0.135), oil: at(DIAL, -1.57, 0.135),
  };
  const angle = (f, start, sweep) => ((start - sweep * Math.min(1, Math.max(0, f))) * Math.PI) / 180;
  const pointer = (f, start, sweep) => [Math.cos(angle(f, start, sweep)), -Math.sin(angle(f, start, sweep))];
  const speedMax = (km) => (km ? 280 : 180);
  const oilRange = (km) => (km ? [50, 150] : [(120 - 32) / 1.8, (300 - 32) / 1.8]);

  // The screen art was drawn in the same units, centered on the display.
  const SCREEN = [748, 182, 424, 428];
  const LEFT = -1.9, RIGHT = 1.9, TOP = 2.12;
  const screenAt = (x, y) => at(x, y - 0.72, 0.2);
  const layout = {};
  // Caps are 0.6 of the text box. Horizontal anchor is x at the given align.
  function box(key, x, y, cap, align, width, ink, extra) {
    const h = Math.round((cap * 100 * lift(0.2)) / 0.6);
    const p = screenAt(x, y), w = Math.round(width * 100);
    layout[key] = [Math.round(p[0] - w * align), Math.round(p[1] - h / 2), w, h, align,
      (extra && extra.scale) || 1, ink, (extra && extra.ink2) || 'sub', (extra && extra.weight) || 0.5, (extra && extra.track) || 0];
  }
  const LIGHT = 0.525;
  box('mode', 0, TOP - 0.3, 0.135, 0.5, 2.0, 'mode', { track: 0.12 });
  box('ambient', RIGHT - 0.36, TOP - 0.3, 0.12, 1, 0.75, 'soft', { weight: LIGHT });
  box('speed', -0.16, TOP - 1.02, 0.7, 0.5, 1.95, 'hi', { track: -0.01 });
  box('unit', 0, TOP - 1.305, 0.13, 0, 0.6, 'sub', { weight: LIGHT });
  box('gear', RIGHT, TOP - 0.85, 0.3, 1, 0.95, 'accent');
  box('cue', RIGHT, TOP - 1.305, 0.095, 1, 0.7, 'cue', { weight: LIGHT });
  box('page', LEFT, TOP - 1.8, 0.115, 0, 2.7, 'page');
  for (let i = 0; i < 4; i++) {
    const y = TOP - 2.13 - i * 0.4;
    box('label' + i, LEFT + 0.3, y, 0.108, 0, 1.9, 'soft', { weight: LIGHT });
    box('g' + i, 0.05, y, 0.108, 0, 0.9, 'soft', { weight: LIGHT });
    box('value' + i, RIGHT - 0.48, y, 0.15, 1, 1.15, 'hi');
    box('dim' + i, RIGHT - 0.4, y - 0.031, 0.088, 0, 0.5, 'sub', { weight: LIGHT });
  }
  box('clock', LEFT, -TOP + 0.41, 0.115, 0, 1.4, 'hi');
  box('range', RIGHT, -TOP + 0.41, 0.115, 1, 1.9, 'hi', { scale: 0.8 });
  box('odo', 0, -TOP + 0.185, 0.095, 0.5, 2.2, 'sub', { track: 0.05, weight: LIGHT });

  // The unit follows the speed. Three widths cover every reading, so the
  // native layer moves only when the digit count changes.
  function unitBox(speed) {
    const digits = Math.max(1, num(speed).length);
    const out = layout.unit.slice();
    out[0] = Math.round(screenAt(-0.16, 0)[0] + digits * 28 + 11);
    return out;
  }

  const icons = {
    boost: 'car-turbocharger', torque: 'engine', oil: 'oil-temperature', coolant: 'coolant-temperature',
    rpm: 'speedometer', dsc: 'car-esp', trip: 'map-marker-distance', average: 'gauge', fuel: 'gas-station', odo: 'road-variant',
  };
  const headings = ['Performance', 'Vitals', 'Trip & Fuel', 'G-Force'];
  const doors = [['fl', 'Driver door'], ['fr', 'Passenger door'], ['rl', 'Rear door'], ['rr', 'Rear door']];
  function openText(panels) {
    const isOpen = (key) => !!panels && panels[key] === true;
    const wide = doors.filter((d) => isOpen(d[0]));
    const names = wide.length > 1 ? [wide.length + ' doors'] : wide.map((d) => d[1]);
    if (isOpen('hood')) names.push('hood');
    if (isOpen('trunk')) names.push('trunk');
    if (!names.length) return '';
    const text = names.join(', ') + ' open';
    return text[0].toUpperCase() + text.slice(1);
  }

  // Sensor noise around zero must not flicker between 0.00 and -0.00.
  const settle = (g) => (g == null ? null : Math.round(g * 100) / 100 || 0);

  // Bars turn red here. The oil gauge's printed red zone starts at 278 F.
  const HOT_OIL = 135, HOT_COOLANT = 115;

  function frame(theme, car, km, page, clock) {
    const p = theme.palette, m = theme.materials, f = theme.features;
    const mode = String(car.mode || '--').replace('_PLUS', '+').replace(/_/g, ' ');
    const sport = f.adaptiveModes && /SPORT|TRACK/.test(mode);
    const eco = f.adaptiveModes && /ECO/.test(mode);
    const accent = sport ? p.accent2 : eco ? [0.2, 0.86, 0.62, 1] : p.accent;

    const sensed = car.rawRpm == null ? car.rpm || 0 : car.rawRpm;
    const red = sensed >= m.redlineRpm, prep = sensed >= m.redlineRpm - 700;
    const warn = f.rpmGaugeShiftFlash && prep;
    const reserve = car.low || (car.fuel != null && car.fuel < 15);
    const hotOil = car.oil != null && car.oil >= HOT_OIL;
    const hotCoolant = car.coolant != null && car.coolant >= HOT_COOLANT;

    const dist = km ? 'km' : 'mi', deg = km ? '°C' : '°F';
    const boost = Alpine.boostReading(car.boost, km);
    const oil = [icons.oil, 'Oil', num(temp(car.oil, km)), deg, ratio(car.oil, 50, 170), hotOil];
    const coolant = [icons.coolant, 'Coolant', num(temp(car.coolant, km)), deg, ratio(car.coolant, 40, 130), hotCoolant];
    const pages = [
      () => [
        [icons.boost, 'Boost', boost[0].replace('+', ''), boost[1].toLowerCase(), ratio(car.boost, -0.5, 2)],
        [icons.torque, 'Torque', num(car.torque == null || km ? car.torque : car.torque * 0.737562), km ? 'Nm' : 'lb-ft',
          ratio(car.torque, 0, 800)],
        oil,
        coolant,
      ],
      () => [oil, coolant,
        [icons.rpm, 'Engine speed', num(car.rpm), 'rpm', ratio(car.rpm, 0, 8000)],
        [icons.dsc, 'Stability control', car.dsc || '--', '', -1]],
      () => [
        [icons.trip, 'Session', num(distance(car.tripKm, km), 1), dist, -1],
        [icons.average, 'Average', Alpine.averageReading(car.avgL, km), km ? 'l/100' : 'mpg', -1],
        [icons.fuel, 'Fuel left', num(car.litres == null ? null : car.litres / (km ? 1 : 3.78541), 1), km ? 'L' : 'gal', -1],
        [icons.odo, 'Odometer', num(distance(car.odoKm, km)), dist, -1],
      ],
      () => [
        ['', 'Lateral', signed(settle(car.gx), 2), 'g', -1],
        ['', 'Accel', signed(settle(car.gy), 2), 'g', -1],
        ['', 'Total', car.gx == null || car.gy == null ? '--' : num(Math.hypot(car.gx, car.gy), 2), 'g', -1],
        ['', 'Peak', num(car.peakG, 2), 'g', -1],
      ],
    ];
    const rows = pages[page]();

    // Room light on the metal and leather. The print stays backlit, so the
    // dials read at night exactly as they do at noon.
    const light = Alpine.lighting(clock, car);
    const day = light[0], dusk = light[1] * (1 - 0.55 * day);
    const room = [0, 1, 2].map((i) => {
      const night = [0.16, 0.18, 0.24][i];
      return night + (1 - night) * day + dusk * [0.2, 0.07, -0.02][i];
    });
    // Cabin color spills onto the fascia after dark, if the car reports one.
    const cabin = car.cabin && car.hasCabinColor ? car.cabin.cabin : [0, 0, 0];
    const halo = cabin.map((c) => c * (1 - day));

    const fx = car.effects || { left: 0, right: 0 };
    const range = oilRange(km), oilShown = temp(car.oilNeedle == null ? car.oil : car.oilNeedle, km), oilLo = temp(range[0], km), oilHi = temp(range[1], km);
    const lamps = f.shiftBar ? ratio(sensed, m.shiftStartRpm, m.redlineRpm) : 0;
    const parked = car.rpm == null;
    const u = {
      room: room.concat(1),
      halo: halo,
      dials: pointer(car.speed == null ? 0 : car.speed / speedMax(km), 214, 248)
        .concat(pointer(parked ? 0 : car.rpm / 8000, 214, 248)),
      minis: pointer(ratio(car.fuelNeedle == null ? car.fuel : car.fuelNeedle, 0, 100), 205, 230)
        .concat(pointer(oilShown == null ? 0 : ratio(oilShown, oilLo, oilHi), 205, 230)),
      needle: m.needleColor,
      // Lamps lit, then whether all eight show red. The strobe needs a clock.
      shift: warn && red ? [car.strobe === false ? 0 : 8, 1] : [lamps > 0 ? Math.min(8, Math.floor(lamps * 8) + 1) : 0, 0],
      alert: [reserve ? 1 : 0, hotOil ? 1 : 0],
      accent: accent,
      bars: rows.map((r) => r[4]),
      hot: rows.map((r) => (r[5] ? 1 : 0)),
      icons: rows.map((r) => (r[0] ? Classic.iconCodes[r[0]] : -1)),
      page: [page],
      // Only reported lamps light a telltale. Light inferred from the clock does not.
      lamp: [car.highBeam ? 2 : car.lowLeft || car.lowRight ? 1 : 0],
      turn: [fx.left, fx.right],
      g: [car.gx || 0, car.gy || 0, car.peakG || 0, car.gx == null || car.gy == null ? 0 : 1],
    };

    const gear = car.gear || '--';
    const open = openText(car.panels);
    const text = {
      // These dials could pass for the car's own, so simulated data says so.
      mode: first(car.demo ? 'DEMO' : mode),
      ambient: first(car.extC == null ? '--' : num(temp(car.extC, km)) + deg),
      speed: first(num(car.speed)),
      unit: first(km ? 'km/h' : 'mph'),
      gear: first((/^\d+$/.test(gear) ? car.prog || '' : '') + gear),
      cue: first(warn ? (red ? 'SHIFT' : 'PREP') : 'gear'),
      page: first(open || headings[page]),
      clock: first(car.clockLabel || clock),
      range: [{ text: 'range ', secondary: true }, { text: num(distance(car.rangeKm, km)) + ' ' + dist }],
      odo: first(num(distance(car.odoKm, km)) + ' ' + dist),
    };
    rows.forEach((r, i) => {
      text['label' + i] = first(page === 3 ? '' : r[1]);
      text['g' + i] = first(page === 3 ? r[1] : '');
      text['value' + i] = first(r[2]);
      text['dim' + i] = first(r[3]);
    });
    const amber = [1, 0.7, 0.13, 1];
    const colors = {
      hi: p.textHi,
      soft: [0.77, 0.79, 0.81, 1],
      sub: p.textSub,
      accent: accent,
      mode: car.demo ? amber : p.textHi,
      page: open ? amber : p.textHi,
      cue: !warn ? p.textSub : red ? p.arcRed : amber,
    };
    return {
      uniform: (name) => u[name],
      text: text,
      box: (key) => (key === 'unit' ? unitBox(car.speed) : layout[key]),
      ink: (key, secondary) => colors[layout[key][secondary ? 7 : 6]],
    };
  }

  const Classic = {
    headings, layout, frame, pivots, speedMax, screen: SCREEN,
    // Uniforms of the two full effects, in the order both renderers send them.
    plate: ['room', 'halo', 'dials', 'minis', 'needle', 'shift', 'alert'],
    display: ['accent', 'bars', 'hot', 'icons', 'page', 'lamp', 'turn', 'g'],
    iconCodes: {},
    // The car's eleven iDrive ambient presets and one spare, as in Alpine GT.
    ambientSlots: ['#ff9546', '#ff9546/#eaf4ff', '#ff4612', '#ff4612/#eaf4ff', '#eff6ff', '#166aff', '#166aff/#eaf4ff',
      '#15ed8c', '#15ed8c/#eaf4ff', '#b355ff', '#b355ff/#eaf4ff', '#26d9ff'],
    tracking: (key) => layout[key][9],
  };
  return Classic;
})(typeof module !== 'undefined' ? require('./alpine') : Alpine);
if (typeof module !== 'undefined') {
  Classic.iconCodes = require('./font_classic').icons;
  module.exports = Classic;
}
