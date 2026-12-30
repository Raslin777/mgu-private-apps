'use strict';

// Pacific GT: a full-width coast road at real scale. Steering, wheels,
// suspension, hinges, weather, lamps, seasons and readings all come from
// Alpine's own functions, so both themes react to the car identically. This
// file only maps that state onto the new scene and layout. Shared by the
// native renderer and the PC tester.
const Pacific = (function () {
  const Mechanics = typeof module !== 'undefined' ? require('./alpine') : Alpine;

  // Textures are sent once. The cluster samples ETC2 compressed; colour-only
  // pictures take half a byte a pixel. The small sky stays uncompressed, so
  // its gradients have no blocks. All cluster apps share the renderer's 16 MB.
  // If the others leave too little, spare pictures start one mip level down.
  const assets = {
    sky: { file: 'pacific_sky.wad', w: 128, h: 256, sampling: 'bilinear', wrap: 'clamp', format: 'rgba8' },
    hills: { file: 'pacific_hills.wad', w: 1024, h: 528, sampling: 'bilinear', wrap: 'clamp', format: 'etc2rgb' },
    ridge: { file: 'pacific_ridge.wad', w: 1024, h: 176, sampling: 'bilinear', wrap: 'clamp' },
    env: { file: 'pacific_env.wad', w: 2048, h: 512, sampling: 'bilinear', wrap: 'clamp', format: 'etc2rgb' },
    plates: { file: 'pacific_plates.wad', w: 1040, h: 952, sampling: 'bilinear', wrap: 'clamp', format: 'etc2rgb' },
    rocka: { file: 'pacific_rocka.wad', w: 2048, h: 1024, sampling: 'bilinear_mips', wrap: 'clamp', anisotropy: 4, format: 'etc2rgb', spare: true },
    rockb: { file: 'pacific_rockb.wad', w: 1024, h: 512, sampling: 'bilinear_mips', wrap: 'clamp', anisotropy: 4, format: 'etc2rgb' },
    ground: { file: 'pacific_ground.wad', w: 2048, h: 2048, sampling: 'bilinear_mips', wrap: 'repeat', anisotropy: 4, format: 'etc2rgb', spare: true },
    grit: { file: 'pacific_grit.wad', w: 512, h: 512, sampling: 'bilinear_mips', wrap: 'repeat', anisotropy: 2, format: 'etc2rgb' },
    rail: { file: 'pacific_rail.wad', w: 1024, h: 256, sampling: 'bilinear_mips', wrap: 'repeat', anisotropy: 2, format: 'etc2rgb' },
    plants: { file: 'pacific_plants.wad', w: 1024, h: 1024, sampling: 'bilinear_mips', wrap: 'clamp', spare: true },
    ocean: { file: 'pacific_ocean.wad', w: 512, h: 512, sampling: 'bilinear_mips', wrap: 'repeat', format: 'etc2rgb' },
    smoke: { file: 'pacific_smoke.wad', w: 256, h: 256, sampling: 'bilinear_mips', wrap: 'repeat' },
    gauge: { file: 'pacific_gauge.wad', w: 2048, h: 512, sampling: 'bilinear', wrap: 'clamp', format: 'etc2rgb' },
  };
  Object.keys(assets).forEach((key) => { assets[key].format = assets[key].format || 'etc2rgba'; });

  // Near to far for the opaque passes: hidden pixels fail the depth test
  // before they are shaded. Then the blended ones, then the instruments.
  const lit = ['sunc', 'sund', 'amb', 'haze'];
  const world = ['haze', 'lit', 'shade', 'odo', 'road', 'beams'];
  const pose = ['road', 'pose', 'ride', 'doors', 'roofMirrors'];
  const body = pose.concat(lit, ['times', 'tail', 'beams', 'cabin', 'contour', 'paint', 'drawn', 'spin', 'axles', 'plate', 'gloom']);
  const parts = [
    ['mask', 'PACIFIC_FLAT_VS', 'PACIFIC_GAUGE', 'gauge', ['tach']],
    ['car', 'PACIFIC_CAR_VS', 'PACIFIC_CAR', ['env', 'plates'], body],
    ['wheels', 'PACIFIC_CAR_VS', 'PACIFIC_CAR', ['env', 'plates'], body],
    ['cabin', 'PACIFIC_CAR_VS', 'PACIFIC_CAR', ['env', 'plates'], body],
    ['rail', 'PACIFIC_RAIL_VS', 'PACIFIC_RAIL', 'rail', world.concat(['sunc', 'amb'])],
    ['cliff', 'PACIFIC_CLIFF_VS', 'PACIFIC_CLIFF', ['rocka', 'rockb'], world],
    ['ground', 'PACIFIC_GROUND_VS', 'PACIFIC_GROUND', ['ground', 'grit'],
      world.concat(['sund', 'pose', 'tail', 'puddle', 'cabin', 'cast', 'zenith', 'rainTime'])],
    ['plants', 'PACIFIC_PLANT_VS', 'PACIFIC_PLANT', 'plants', world.concat(['drift', 'sund', 'pose', 'cast'])],
    ['glass', 'PACIFIC_GLASS_VS', 'PACIFIC_GLASS', ['env', 'plates'], pose.concat(lit, ['times', 'glazing', 'tail', 'plate', 'gloom'])],
    ['fog', 'PACIFIC_FOG_VS', 'PACIFIC_FOG', 'smoke', ['amb', 'haze', 'odo', 'road', 'fog', 'beams']],
    ['glow', 'PACIFIC_GLOW_VS', 'PACIFIC_GLOW', null, pose.concat(['tail', 'beams'])],
    ['spray', 'PACIFIC_SPRAY_VS', 'PACIFIC_SPRAY', null, ['axles', 'road', 'pose', 'rainTime', 'tail', 'haze', 'amb']],
    ['rain', 'PACIFIC_RAIN_VS', 'PACIFIC_RAIN', null, ['weather', 'rainMotion', 'rainTime', 'beams', 'haze', 'amb']],
    ['gauge', 'PACIFIC_FLAT_VS', 'PACIFIC_GAUGE', 'gauge', ['tach', 'low', 'high', 'red', 'shift', 'needle', 'room']],
    ['panels', 'PACIFIC_FLAT_VS', 'PACIFIC_PANELS', null, ['accent', 'state', 'bars', 'headlampIcon', 'room']],
    ['scope', 'PACIFIC_SCOPE_VS', 'GFORCE_FS', null, ['accent', 'accent2', 'g', 'alpha']],
  ];
  // How a part is drawn. The instruments ignore depth: nothing covers them.
  // The renderer refuses a part that ignores depth yet says how to write it.
  function material(key, list = parts) {
    const at = list.findIndex((p) => p[0] === key);
    const look = { cull: 'none', blend: ['mask', 'car', 'wheels', 'cabin', 'sedan'].indexOf(key) !== -1 ? 'none' : 'alpha' };
    look.depth = at < list.findIndex((p) => p[0] === 'gauge');
    if (look.depth) look.depth_write = at < list.findIndex((p) => p[0] === 'glass' || p[0] === 'glazing');
    return look;
  }
  const bg = ['odo', 'road', 'times', 'haze', 'sunc', 'zenith', 'drift', 'gloom'];
  const bgAssets = ['sky', 'hills', 'ridge', 'ocean'];
  const camera = { fov: 28, near: 0.02, far: 40, cx: 0, cy: 0, cz: 5.06, crx: 0, cry: 0, crz: 0 };

  // Box top-left, size, alignment, secondary scale, ink. The dial numerals
  // are part of the path-traced gauge.
  const layout = {
    mode: [150, 172, 250, 32, 0, 1, 'hi'],
    clock: [160, 230, 130, 31, 0, 0.62],
    ambient: [346, 230, 104, 31, 0],
    fuel: [130, 304, 150, 32, 0, 0.72, 'fuel', 'sub'],
    range: [286, 304, 162, 32, 1, 0.66, 'hi', 'sub'],
    odo: [162, 386, 150, 28, 0, 0.7],
    notice: [130, 432, 320, 26, 0, 0.8, 'accent'],
    speed: [846, 554, 228, 92, 0.5],
    unit: [1046, 604, 76, 23, 0, 1, 'sub'],
    rpm: [642, 596, 200, 31, 0.5, 0.66, 'hi', 'sub'],
    gear: [1146, 583, 124, 50, 0.5, 0.66, 'hi', 'accent'],
    page: [1466, 172, 240, 32, 0, 1, 'hi'],
  };
  for (let i = 0; i < 4; i++) {
    layout['label' + i] = [1496, 216 + 63 * i, 176, 24, 0, 1, 'sub'];
    layout['value' + i] = [1612, 209 + 63 * i, 186, 34, 1, 0.64, 'hi', 'sub'];
    layout['g' + i] = [1462 + 172 * (i % 2), 409 + 31 * Math.floor(i / 2), 168, 26, 0.5, 0.7, 'hi', 'sub'];
  }
  // The dial and both sheets already clear the G12 accessory and bezel, so
  // every Cluster fit setting uses the same coordinates.
  const box = (key, b) => b;

  const clamp = (x, lo, hi) => Math.min(hi === undefined ? 1 : hi, Math.max(lo || 0, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);

  // Linear light measured from the skies that lit the pictures: day, dusk,
  // night, then rain. The sun and moon share one place in the sky, so the
  // baked shadows stay true at any hour.
  const TO_SUN = [-0.486789451, 0.22835087, -0.843144062];
  const SUN = [[2.661, 2.381, 1.534], [2.228, 0.904, 0.2674], [0.191, 0.2165, 0.2801]];
  const SKY = [[0.2956, 0.3357, 0.45], [0.194, 0.2117, 0.3695], [0.01675, 0.04115, 0.1007]];
  const HORIZON = [[0.45, 0.6646, 0.9106], [0.3064, 0.2059, 0.3022], [0.03914, 0.07679, 0.1556]];
  const ZENITH = [[0.1656, 0.2031, 0.3308], [0.08323, 0.1155, 0.2265], [0.007106, 0.02224, 0.06802]];
  // Present light over afternoon light, for sunlit and for shaded texels.
  const LIT = [[1, 1, 1], [0.8098, 0.4262, 0.382], [0.06947, 0.09678, 0.1958]];
  const SHADE = [[1, 1, 1], [0.6997, 0.5808, 0.7522], [0.06027, 0.1163, 0.2194]];
  const CAST = [0.1292, 0.1575, 0.273];
  const ROOM = [[1.04, 1.03, 1], [0.86, 0.68, 0.62], [0.3, 0.35, 0.43]];
  const STORM = { sky: [0.4541, 0.4599, 0.5022], horizon: [0.1853, 0.1867, 0.2092], zenith: [0.3277, 0.338, 0.3834], lit: [0.315, 0.345, 0.42], shade: [0.8, 0.8, 0.8] };
  const DENSITY = [0.105, 0.16, 0.13]; // per kilometre

  // height runs from -1 at midnight to 1 at noon. Two baked skies at most
  // contribute at any time.
  function daylight(light, rain) {
    const height = light[3], from = height >= 0 ? 0 : 2;
    const t = smooth(0.02, 0.98, light[1]);
    const pick = (list) => mix(list[from], list[1], t);
    const wet = 1 - 0.985 * rain;
    let sun = pick(SUN).map((x) => x * wet);
    // Rain clouds keep the brightness of the hour they came in.
    const power = (c) => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
    const level = clamp(power(pick(SKY)) / power(SKY[0]), 0, 1.1);
    const cloud = (c, over) => mix(c, over.map((x) => x * level), rain);
    const room = (c) => { const l = power(c); return mix(c, [l * 0.86, l * 0.95, l * 1.06], 0.88 * rain); };
    // Direct light dips while the sun has set and the moon is not yet up.
    const gap = 1 - 0.94 * Math.exp(-Math.pow((height + 0.13) * 13, 2));
    const dip = height < 0.02 ? gap : 1;
    sun = sun.map((x) => x * dip);
    const shade = pick(SHADE), lit = pick(LIT).map((x, i) => shade[i] * 0.55 + (x - shade[i] * 0.55) * dip);
    return {
      // Cloud hides the blend between two skies, so rain settles on one of
      // them and halves the lookups.
      times: [from, 1, t + ((t > 0.5 ? 1 : 0) - t) * smooth(0.12, 0.55, rain), rain],
      gloom: 1 - rain * (1 - Math.pow(clamp(level), 0.45)),
      sunc: sun,
      sund: TO_SUN,
      amb: cloud(pick(SKY), STORM.sky),
      haze: cloud(pick(HORIZON), STORM.horizon).concat(pick(DENSITY.map((d) => [d]))[0] + 1.6 * rain),
      zenith: cloud(pick(ZENITH), STORM.zenith),
      lit: cloud(lit, STORM.lit),
      shade: cloud(shade, STORM.shade),
      room: room(pick(ROOM)),
      night: smooth(0.02, 0.26, -height),
    };
  }

  const REST = -0.42;
  const names = { fl: 'FRONT LEFT DOOR', fr: 'FRONT RIGHT DOOR', rl: 'REAR LEFT DOOR', rr: 'REAR RIGHT DOOR', trunk: 'TRUNK', hood: 'HOOD' };
  // The coupe has two doors. Rear contacts lift the door on the same side
  // and the message names the one that is really open.
  function notice(panels, reserve) {
    const open = Mechanics.panels.filter((name) => panels && panels[name] === true);
    if (open.length > 1) return open.length + ' PANELS OPEN';
    if (open.length) return names[open[0]] + ' OPEN';
    return reserve ? 'LOW FUEL' : '';
  }

  function frame(theme, car, km, page, clock, cam, fit, garageView) {
    // Alpine's camera argument only shapes its own road, which is unused.
    const base = Mechanics.frame(theme, car, km, page, clock, cam, null);
    const get = (name) => base.uniform('sedan', name);
    const m = theme.materials, f = theme.features;
    const weather = get('weather'), beams = get('beams'), axles = get('axles');
    const rain = weather[0], wet = weather[1];
    const light = daylight(get('light'), rain);
    const orbit = get('orbit'), parked = orbit[0] > 0.5;
    const at = car.effects ? car.effects.at : 0;
    // The road always leans toward the sea in the distance. Steering adds to it.
    const speed = get('drive')[3], bend = base.uniform('road', 'drive')[1];
    const curve = REST + (bend > 0 ? 0.62 : 0.5) * bend;
    const load = car.motion ? car.motion.rear[0] - car.motion.front[0] : 0;
    // The camera falls back under power and closes up under braking.
    // Whole centimetres are under half a pixel and spare constant updates.
    const chase = parked ? 0 : Math.round(100 * (clamp(load * 0.028, -0.3, 0.42) + 0.30 * speed)) / 100;
    const heading = parked ? orbit[1] : bend * 0.06;
    const doors = get('doors'), lids = get('lids');
    const ride = get('ride').map((x, i) => (i < 2 ? x / 115 : x));
    // The pictures of the tail hold while the car is seen from behind with
    // everything shut. Any turn or open panel fades to the live model.
    const windows = car.cabin ? Math.max(car.cabin.travel[0], car.cabin.travel[1]) : 0;
    const mirrors = get('roofMirrors'), moved = Math.max(doors[0], doors[1], doors[2], doors[3], lids[0], lids[1], windows, mirrors[2], mirrors[3]);
    const away = Math.abs(Math.atan2(Math.sin(heading), Math.cos(heading)));
    const plate = Math.round(1000 * (1 - smooth(0.1, 0.24, away)) * (1 - smooth(0, 0.12, moved))) / 1000;
    const lamp = get('lamps'), night = 1 - get('light')[0];
    const running = clamp(Math.max(beams[0], beams[1], beams[2], 0.35, 0.6 * night));
    const tach = get('tach').slice();
    // One sweep of the LEDs as the theme appears, only at a standstill. The
    // digits always show the measured value.
    if (car.sweep > 0) tach[0] = Math.max(tach[0], car.sweep);
    const sport = /SPORT|TRACK/.test(String(car.mode || ''));
    const reserve = base.uniform('bg', 'state')[1] > 0.5;
    // Leave clearance above the instrument rim. Move the contact
    // shadows and spray with the vehicle as the camera eases back.
    const distance = garageView ? 13.45 + (parked ? 1.15 * Math.max(...lids) : 0) : 12.42;
    const u = {
      odo: [car.sceneryMetres || 0],
      road: [curve, wet],
      times: light.times,
      lit: light.lit,
      shade: light.shade,
      cast: light.shade.map((x, i) => x * CAST[i]),
      sunc: light.sunc,
      sund: light.sund,
      amb: light.amb,
      haze: light.haze,
      zenith: light.zenith,
      room: light.room,
      drift: [Math.round((at % 1000000) / 10) / 100, light.night > 0 ? ((at % 10000) / 10000) * 2 * Math.PI : 0, light.night, 0],
      pose: [0.05 + (parked ? 0 : bend * 0.12), distance + chase, Math.sin(heading), Math.cos(heading)],
      // The M6 rear picture contains blue paint. Custom colours must
      // always use the live surface, including straight-ahead driving.
      plate: [car.paint ? 0 : plate],
      gloom: [light.gloom],
      spin: get('spin').map((x) => -x),
      axles: [axles[0], axles[1], axles[2], axles[3]],
      ride: ride,
      doors: [Math.max(doors[0], doors[2]), Math.max(doors[1], doors[3]), lids[0], lids[1]],
      roofMirrors: get('roofMirrors'),
      glazing: car.cabin ? [car.cabin.travel[0], car.cabin.travel[1], 0, 0] : [0, 0, 0, 0],
      cabin: get('cabin'),
      contour: get('contour'),
      paint: !garageView && car.paint
        ? car.paint.slice(0, 3).map(c => .004 + .48*c*c).concat(car.paint[3])
        : (sport && m.paintSport ? m.paintSport : m.paint || [0.009, 0.042, 0.155]).slice(0, 3).concat(1),
      puddle: [Math.max(doors[0], doors[2]) * (0.4 + night), Math.max(doors[1], doors[3]) * (0.4 + night), 0],
      tail: [running, get('drive')[2], lamp[0], lamp[1]],
      beams: beams.slice(0, 3).concat(bend),
      weather: weather,
      rainTime: get('rainTime'),
      rainMotion: [bend, speed],
      // Clear days have none. Marine layer gathers at dusk, at night and in
      // rain. The PC tester can set a density directly.
      fog: [car.fog == null ? clamp((base.uniform('bg', 'fog')[0] - 0.46) * 1.7) : clamp(car.fog), base.uniform('bg', 'fog')[1] / (2 * Math.PI) * 6, rain, 0],
      tach: tach,
      needle: m.needleColor,
      g: base.uniform('scope', 'g'),
    };
    // Wind wraps on the texture period. One turn is six full tiles.
    u.fog[1] = u.fog[1] % 6;
    // With nothing to report the last line carries the trip average.
    const warning = notice(car.panels, reserve);
    const average = [{ text: Mechanics.averageReading(car.avgL, km) }, { text: km ? 'L/100 KM' : 'MPG' }];
    // Range drops its word here. The bar below it makes the meaning plain.
    const text = Object.assign({}, base.text, {
      range: [{ text: base.text.range[1].text.replace(/ (km|mi)$/, '') }, { text: ' ' + (km ? 'km' : 'mi') + ' LEFT', secondary: true }],
      notice: warning ? [{ text: warning }] : [{ text: 'AVG  ', secondary: true }, { text: average.map((p) => p.text).join(' ') }],
    });
    function ink(key, secondary) {
      if (key === 'notice') return warning ? [1, 0.62, 0.16, 1] : secondary ? theme.palette.textSub : theme.palette.textHi;
      if (key === 'mode' || key === 'page') return theme.palette.textHi;
      const slot = layout[key][secondary ? 7 : 6];
      return slot === 'accent' ? get('accent') : base.ink(key, secondary);
    }
    const show = parked || u.doors.some((x) => x > 0.001) ? [1] : [0];
    function uniform(key, name) {
      if (key === 'sedan' || key === 'glazing') {
        if (name === 'orbit') return u.pose;
        if (name === 'times') return u.times;
        if (name === 'light') return get('light').slice(0,3).concat(light.gloom);
        return base.uniform(key, name);
      }
      if (name === 'drawn') return key === 'cabin' ? show : [1];
      // The car's own lamps do not care where the road goes.
      if (name === 'beams' && ['car', 'wheels', 'cabin', 'glow'].indexOf(key) !== -1) return u.beams.slice(0, 3).concat(0);
      if (key === 'mask') return [-1, 0, 0, 0];
      if (u[name] !== undefined) return u[name];
      if (key === 'scope') return base.uniform('scope', name);
      if (['headlampIcon', 'state', 'bars', 'page'].indexOf(name) !== -1) return base.uniform('bg', name);
      return base.uniform('dial', name);
    }
    return { uniform: uniform, transforms: {}, text: text, ink: ink };
  }

  // Zero to one and back over 1.5 s, eased at both ends.
  function sweep(since) {
    if (!(since >= 0 && since < 1500)) return 0;
    const t = since / 1500;
    return smooth(0, 0.46, t) * (1 - smooth(0.54, 1, t));
  }

  const original = { parts, bg, bgAssets, assets, layout, box, frame, material, camera, sweep, daylight, notice,
    background: 'PACIFIC_BG', headings: Mechanics.headings, tracking: Mechanics.tracking };
  // Keep the coast renderer and HUD. Only swap the vehicle passes.
  const garageParts = [];
  parts.forEach((part) => {
    const key = part[0];
    if (key === 'car' || key === 'glass') {
      const body = key === 'car';
      const name = body ? 'sedan' : 'glazing';
      const uniforms = Mechanics.parts.find(p => p[0] === name)[4].map(k => k === 'sun' ? 'times' : k);
      garageParts.push([name, 'PACIFIC_VEHICLE_VS', body ? 'PACIFIC_VEHICLE' : 'ALPINE_GLASS',
        body ? 'env' : null, uniforms]);
    } else if (key !== 'wheels' && key !== 'cabin' && key !== 'glow') garageParts.push(part);
  });
  const garageAssets = Object.assign({}, assets);
  delete garageAssets.plates;
  original.garage = Object.assign({}, original, {
    frame: (theme, car, km, page, clock, cam, fit) => frame(theme, car, km, page, clock, cam, fit, true),
    assets: garageAssets, parts: garageParts, material: key => material(key, garageParts),
  });
  return original;
})();
if (typeof module !== 'undefined') module.exports = Pacific;
