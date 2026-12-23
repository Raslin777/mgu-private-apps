'use strict';

// Crystal Deck: placement, animation and readouts, shared by the native
// renderer and the PC tester. Coordinates are pixels of the 1920 x 646
// scene that tools/crystal_deck path traces.
const CrystalDeck = (function () {
  const SANS = { cap: 42 / 64, mid: 30 / 64 };
  const TYPE = { cap: 90 / 128, mid: 64 / 128 };
  const INK = [0.93, 0.95, 0.97, 1];
  const SOFT = [0.7, 0.745, 0.79, 1];
  const layout = {};
  // anchor x, middle y, cap height, align, box width
  function line(key, x, y, cap, align, w, opts) {
    const o = opts || {};
    const face = o.type ? TYPE : SANS;
    const h = Math.round(cap / face.cap);
    layout[key] = {
      x: Math.round(x - w * align),
      y: Math.round(y - h * face.mid),
      w: w,
      h: h,
      align: align,
      font: o.type ? 'type' : 'sans',
      scale2: o.scale2 || 0.78,
      tracking: o.tracking === undefined ? 0.005 : o.tracking,
      z: o.z || 20,
    };
  }
  line('speed', 443, 157, 71, 0, 210, { type: true, tracking: -0.02 });
  line('unit', 446, 215, 20, 0, 110, { tracking: 0 });
  line('limitWord', 0, 137, 11, 0.5, 64, { tracking: 0.01 });
  line('limit', 0, 164, 22, 0.5, 64, { type: true });
  line('mode', 903, 193, 15, 1, 140, { tracking: 0 });
  line('modeName', 903, 220, 15, 1, 170, { tracking: 0 });
  line('fuel', 82, 447, 25, 0, 130);
  line('range', 28, 535, 25, 0, 150, { scale2: 0.82 });
  line('gate', 509, 526, 31, 0.5, 120, { type: true, tracking: 0 });
  line('gear', 634, 507, 78, 0.5, 120, { type: true });
  line('cardTop', 1304, 487, 14, 0, 226);
  line('cardMain', 1304, 514, 20, 0, 226, { tracking: 0.01 });
  line('cardLow', 1304, 542, 14, 0, 226);
  line('coolant', 1892, 431, 24, 1, 130, { scale2: 0.74 });
  line('outside', 1533, 625, 22, 0.5, 130, { scale2: 0.8 });
  line('clock', 410, 624, 23, 0.5, 170, { scale2: 0.78 });
  line('odo', 852, 604, 22, 0.5, 220, { scale2: 0.8 });
  line('trip', 1028, 604, 22, 0, 200, { scale2: 0.8 });
  line('exitTop', 1024, 359, 11, 0, 90, { z: 5, tracking: 0 });
  line('exitName', 1024, 377, 11, 0, 90, { z: 5, tracking: 0 });
  line('exitDist', 1024, 395, 11, 0, 90, { z: 5, tracking: 0 });
  line('exitTurn', 1131, 376, 27, 0.5, 44, { z: 5, type: true });
  line('roadName', 767, 323, 7, 0, 50, { z: 5, tracking: 0 });
  line('roadDist', 767, 336, 7, 0, 50, { z: 5, tracking: 0 });

  // Scale figures sit above the lit edge of the back glass.
  const speedMarks = [[136, 172], [190, 149], [246.5, 128.6], [304, 109], [361.5, 94], [417.5, 82.7],
    [476.5, 72.5], [534.5, 65.2], [592.5, 58.8], [651.5, 53.6], [707, 50]];
  const revMarks = [[1192, 49], [1259, 51.5], [1329, 57.5], [1398.5, 65.5], [1468, 75], [1540.5, 86.5],
    [1615, 104], [1692, 122], [1772, 147]];
  const icons = [['f', 47, 447, 37], ['t', 1630, 464, 46], ['t', 1630, 538, 46], ['o', 1004, 604, 27]];

  // One mesh per atlas. Colour alpha carries the edge width for that size.
  function labels(sans, type, km) {
    function mesh(items, m, face) {
      const g = { positions: [], texcoords: [], colors: [], indices: [] };
      items.forEach((it) => {
        const h = it.cap / face.cap;
        const chars = String(it.text).split('').map((c) => m.chars.indexOf(c));
        const adv = chars.map((c) => m.adv[c] + 0.02);
        let x = it.x - (adv.reduce((a, b) => a + b, 0) * h) / 2;
        const top = it.y - face.mid * h;
        const half = (m.cellW / m.cellH) * h * 0.5;
        chars.forEach((c, i) => {
          const cx = x + (adv[i] * h) / 2;
          const col = c % m.cols, row = Math.floor(c / m.cols), n = g.positions.length / 3;
          [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach((v) => {
            g.positions.push(cx + v[0] * half - 960, 323 - (top + v[1] * h), 0);
            g.texcoords.push((col + 0.5 + v[0] * 0.5) / m.cols, (row + v[1]) / m.rows);
            g.colors.push(it.rgb[0], it.rgb[1], it.rgb[2], Math.min(0.45, 2 / h));
          });
          g.indices.push(n, n + 2, n + 1, n, n + 3, n + 2);
          x += adv[i] * h;
        });
      });
      return {
        positions: new Float32Array(g.positions),
        texcoords: new Float32Array(g.texcoords),
        colors: new Float32Array(g.colors),
        indices: new Uint16Array(g.indices),
      };
    }
    const grey = [0.72, 0.75, 0.78], red = [1.0, 0.31, 0.24];
    const figures = speedMarks.map((p, i) => ({ text: i * (km ? 30 : 20), x: p[0], y: p[1], cap: 21, rgb: grey }))
      .concat(revMarks.map((p, i) => ({ text: i, x: p[0], y: p[1], cap: i > 6 ? 33 : 27, rgb: i > 6 ? red : grey })));
    const marks = icons.map((p) => ({ text: p[0], x: p[1], y: p[2], cap: p[3] * TYPE.cap, rgb: [0.8, 0.83, 0.86] }));
    const parts = { figures: mesh(figures, sans, SANS), icons: mesh(marks, type, TYPE) };
    const stats = { partCount: 2, totalVertices: 0, totalIndices: 0, totalTriangles: 0, totalBytes: 0 };
    Object.keys(parts).forEach((k) => {
      const p = parts[k];
      stats.totalVertices += p.positions.length / 3;
      stats.totalIndices += p.indices.length;
      stats.totalTriangles += p.indices.length / 3;
      stats.totalBytes += p.positions.byteLength + p.texcoords.byteLength + p.colors.byteLength + p.indices.byteLength;
    });
    return { parts: parts, stats: stats };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function ease(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function toward(from, to, dt, ms) { return from + (to - from) * (1 - Math.exp(-dt / ms)); }

  // Shift cube: turns in from the gate face, holds the new gear, turns
  // through it and leaves. A second shift while it shows picks up mid-turn.
  const SHIFT_MS = 2050;
  const PULSE_MS = 400;
  function turn(ms) {
    const s = ms / 1000;
    const yaw = -0.86 + 1.50 * ease(0, 0.78, s) + 0.10 * clamp((s - 0.6) / 1.0, 0, 1) + 0.80 * ease(1.45, 2.05, s);
    return [yaw, 0.26, 0.90 + 0.10 * ease(0, 0.5, s), ease(0, 0.2, s) * (1 - ease(1.72, 2.05, s))];
  }
  function advance(prev, car, t, dt) {
    const s = prev || { gear: null, from: null, shiftAt: -1e9, load: 0, boot: 0, metres: 0, rev: 0 };
    const gear = car.gear == null ? null : String(car.gear);
    if (gear !== s.gear) {
      if (/^\d+$/.test(gear || '') && /^\d+$/.test(s.gear || '')) {
        const running = t - s.shiftAt;
        s.shiftAt = running >= 0 && running < 1700 ? t - 330 : t;
        s.from = s.gear;
      }
      s.gear = gear;
    }
    if (t < s.shiftAt) s.shiftAt = -1e9;
    // The thermal bars glow from ice to ember while the engine works hard.
    const rpm = car.rpm || 0;
    s.load = toward(s.load, ease(3300, 4100, rpm), dt, 320);
    s.metres = (s.metres + ((car.kmh || 0) / 3.6) * dt / 1000) % 1000;
    return s;
  }

  const REST = [0, 0, 1, 0];
  function part(text, secondary) { return { text: text, secondary: !!secondary }; }
  function whole(v) { return v == null || !isFinite(v) ? '--' : String(Math.round(v)); }
  function modeName(mode) {
    return String(mode || 'COMFORT').toUpperCase().replace(/_PLUS$/, '+').replace(/_/g, ' ').slice(0, 9);
  }
  function card(car, km, page) {
    const c = (v) => (v == null ? '--' : Math.round(v) + '°C');
    const boost = car.boost == null ? '--' : km ? car.boost.toFixed(1) + ' BAR' : (car.boost * 14.5038).toFixed(1) + ' PSI';
    const avg = car.avgL == null || car.avgL <= 0 ? '--' : km ? car.avgL.toFixed(1) + ' L/100' : (235.215 / car.avgL).toFixed(1) + ' MPG';
    if (page === 1) return ['VITALS', 'BOOST ' + boost, 'OIL ' + c(car.oil) + '  WATER ' + c(car.coolant)];
    if (page === 3) {
      const g = (v) => (v == null ? '--' : Math.abs(v).toFixed(2));
      return ['G-FORCE', g(car.gx) + ' LAT  ' + g(car.gy) + ' LON', 'PEAK ' + g(car.peakG) + ' G'];
    }
    if (page === 0 && car.media && car.media.title) {
      return ['TRACK:', String(car.media.title).toUpperCase().slice(0, 18), 'ARTIST: ' + String(car.media.artist || '--').toUpperCase().slice(0, 16)];
    }
    return ['TRIP AVERAGE', avg, 'BOOST ' + boost];
  }

  // Everything one frame needs: uniforms by layer, and text by box.
  function frame(car, km, page, state, t, theme) {
    const speed = car.speed == null ? null : Math.max(0, car.speed);
    const rpm = car.rpm || 0;
    const digits = speed == null ? '--' : String(Math.round(speed));
    const limit = car.limit && car.limit > 0 ? Math.round(car.limit) : 0;
    const plateX = 443 + digits.length * 51.6 + 42;
    const showLimit = limit ? 1 : 0;
    const nav = car.nav || {};
    const near = nav.name || nav.dist ? 1 : 0;
    const road = nav.road ? 1 : 0;
    const mat = theme.materials;
    // 2.5 pulses a second. Saturated red must stay under three.
    const red = rpm >= mat.redlineRpm ? 0.5 + 0.5 * Math.cos((t % PULSE_MS) / PULSE_MS * 6.28318) : 0;
    const low = car.low ? 1 : 0;
    const heat = (c) => (c == null ? 0 : clamp((c - 50) / 107, 0.03, 0.97));
    const over = (c, at) => (c == null ? 0 : ease(at, at + 8, c));
    const level = clamp((car.fuel == null ? 60 : car.fuel) / 100, 0, 1);
    const elapsed = t - state.shiftAt;
    const pose = elapsed >= 0 && elapsed < SHIFT_MS ? turn(elapsed) : REST;
    const manual = /^(M|S|MS)/.test(String(car.prog || '').toUpperCase());
    const gear = car.gear == null ? '-' : String(car.gear).toUpperCase();
    const driving = /^\d+$/.test(gear);
    const lines = card(car, km, page);
    const art = lines[0] === 'TRACK:' ? 1 : 0;
    const dist = (v) => (v == null ? '--' : String(Math.round(km ? v : v * 0.621371)));
    const unit = km ? 'km' : 'mi';
    return {
      // Uniforms of each area in areas.
      lights: {
        road: { road: [(state.metres / 100) % 10, 0], cube: [pose[3]] },
        speed: { speed: [speed == null ? 0 : clamp(speed / (km ? 30 : 20), 0, 10)] },
        revs: { rpm: [clamp(rpm / 1000, 0, 8)], shift: [red] },
        temps: {
          temps: [heat(car.coolant), Math.max(state.load, over(car.coolant, 114)),
            heat(car.oil == null ? null : car.oil - 6), Math.max(state.load, over(car.oil, 128))],
        },
        fuel: { fuel: low ? [0.95, 0.27, 0.035, 1.15] : [0.40, 0.655, 0.92, 0.42 + 0.72 * level] },
      },
      tiles: { emblem: true, chips: true, art: !!art, signRoad: !!road, signExit: !!near, limit: !!showLimit },
      cube: {
        pose: pose,
        turn: [Math.cos(pose[0]), Math.sin(pose[0]), Math.cos(pose[1]), Math.sin(pose[1])],
        gear: state.gear,
      },
      text: {
        speed: [part(digits)],
        unit: [part(km ? 'km/h' : 'MPH')],
        limitWord: [part(showLimit ? 'LIMIT' : '')],
        limit: [part(showLimit ? String(limit) : '')],
        mode: [part(car.demo ? 'DEMO' : 'DRIVE')],
        modeName: [part(modeName(car.mode))],
        fuel: [part((car.fuel == null ? '--' : whole(car.fuel)) + '%')],
        range: [part(car.rangeKm == null ? '--' : dist(car.rangeKm)), part(unit, true)],
        gate: [part(driving && !manual ? 'D' : 'M/S')],
        gear: [part(gear.slice(0, 2))],
        cardTop: [part(lines[0])],
        cardMain: [part(lines[1])],
        cardLow: [part(lines[2])],
        coolant: [part(whole(car.coolant)), part('°C', true)],
        outside: [part(car.extC == null ? '--' : whole(km ? car.extC : car.extC * 1.8 + 32)), part(km ? '°C' : '°F', true)],
        clock: clockParts(car.clockLabel),
        odo: [part(car.odoKm == null ? '--' : dist(car.odoKm)), part(unit, true)],
        trip: [part(tripText(car.tripKm, km)), part(unit, true)],
        exitTop: [part(near ? 'Next Exit:' : '')],
        exitName: [part(near ? String(nav.name || '').slice(0, 13) : '')],
        exitDist: [part(near ? String(nav.dist || '') : '')],
        exitTurn: [part(near ? (nav.turn === 'left' ? '<' : nav.turn === 'straight' ? '^' : '>') : '')],
        roadName: [part(road ? String(nav.road).slice(0, 9) : '')],
        roadDist: [part(road ? String(nav.roadDist || '') : '')],
      },
      limitX: Math.round(plateX) - 50,
      x: { limitWord: plateX - 32, limit: plateX - 32, cardTop: art ? 1304 : 1222, cardMain: art ? 1304 : 1222, cardLow: art ? 1304 : 1222 },
      ink: function (key, second) {
        if (key === 'limitWord' || key === 'limit') return [0.07, 0.085, 0.1, 1];
        if (key === 'gate') return driving ? [0.74, 0.79, 0.84, 1] : [0.42, 0.47, 0.52, 1];
        if (key === 'coolant' && over(car.coolant, 118) > 0.5) return [1, 0.34, 0.2, 1];
        if ((key === 'fuel' || key === 'range') && low) return second ? SOFT : [1, 0.62, 0.2, 1];
        if (key === 'mode' && car.demo) return [1, 0.62, 0.16, 1];
        if (second || key === 'unit' || key === 'cardTop' || key === 'cardLow' || key === 'mode') return SOFT;
        if (/^(exit|road)/.test(key)) return [0.84, 0.91, 0.97, 1];
        return INK;
      },
    };
  }
  function tripText(v, km) {
    if (v == null) return '--';
    const d = km ? v : v * 0.621371;
    return d < 1000 ? d.toFixed(1) : String(Math.round(d));
  }
  function clockParts(label) {
    const m = /^(.*?)\s*(AM|PM)$/.exec(String(label || '--:--'));
    return m ? [part(m[1]), part(m[2], true)] : [part(String(label || '--:--'))];
  }
  // Each gauge lights only its own area: depth, place on the scene, shader.
  const areas = {
    road: { z: 1, x: 876, y: 338, w: 168, h: 266, fs: 'DECK_ROAD' },
    speed: { z: 1, x: 124, y: 60, w: 612, h: 252, fs: 'DECK_SPEED', lights: true },
    revs: { z: 1, x: 1150, y: 40, w: 760, h: 276, fs: 'DECK_REVS', lights: true },
    temps: { z: 1, x: 1560, y: 400, w: 344, h: 232, fs: 'DECK_TEMPS', lights: true },
    fuel: { z: 1, x: 80, y: 440, w: 290, h: 200, fs: 'DECK_FUEL', lights: true },
  };
  // Marks drawn pixel for pixel from the tile atlas, at u, v.
  const tiles = {
    emblem: { z: 2, x: 911, y: 157, w: 98, h: 98, u: 0, v: 0 },
    chips: { z: 2, x: 821, y: 184, w: 30, h: 18, u: 187, v: 44 },
    art: { z: 2, x: 1208, y: 472, w: 85, h: 86, u: 100, v: 0 },
    signRoad: { z: 2, x: 759, y: 309, w: 66, h: 42, u: 187, v: 0 },
    signExit: { z: 2, x: 1013, y: 341, w: 142, h: 70, u: 0, v: 100 },
    limit: { z: 2, x: 538, y: 98, w: 100, h: 109, u: 144, v: 100 },
  };
  const TILES_W = 256, TILES_H = 210;
  function tileRect(t) { return [t.u / TILES_W, t.v / TILES_H, t.w / TILES_W, t.h / TILES_H]; }
  // Codes and centres of the gate word on the cube, in glyph heights.
  function word(text, metrics) {
    const codes = text.split('').map((c) => metrics.chars.indexOf(c)).slice(0, 3);
    const adv = codes.map((c) => metrics.adv[c] + 0.01);
    let x = -adv.reduce((a, b) => a + b, 0) / 2;
    const centres = adv.map((a) => { const c = x + a / 2; x += a; return c; });
    while (codes.length < 4) { codes.push(-1); centres.push(0); }
    return { codes: codes, centres: centres };
  }
  // The bridge badge comes from the app's own emblem atlas (left half),
  // averaged down to its 80 pixels, lit from above and set in a soft shadow.
  function emblem(atlas, source) {
    const at = tiles.emblem, dark = 0.12;
    const curve = (v) => Math.pow(v, 1 / 2.2), light = (v) => Math.pow(v / 255, 2.2);
    for (let y = 0; y < at.h; y++) for (let x = 0; x < at.w; x++) {
      const mx = (at.x + x + 0.5 - 960) / 40, my = (at.y + y + 0.5 - 206) / 40, m = Math.sqrt(mx * mx + my * my);
      const sx = 128 + mx * 114, sy = 128 + my * 114;
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let j = Math.round(sy - 1.4); j < sy + 1.4; j++) for (let i = Math.round(sx - 1.4); i < sx + 1.4; i++) {
        n++;
        if (i < 0 || j < 0 || i > 255 || j > 255) continue;
        const k = (j * 512 + i) * 4, w = source[k + 3];
        r += source[k] * w; g += source[k + 1] * w; b += source[k + 2] * w; a += w;
      }
      const cover = a / n / 255, o = ((at.v + y) * TILES_W + at.u + x) * 4;
      const shade = 0.65 * Math.exp(-Math.max(m - 1, 0) * 9) * (1 - ease(1.04, 1.21, m));
      const keep = curve((1 - shade * (1 - cover)) * (1 - cover)), alpha = 1 - keep;
      const lit = 0.80 + 0.26 * (1 - ease(-0.9, 0.9, my + mx * 0.35));
      [r, g, b].forEach((v, c) => {
        const badge = a ? light(v / a) * lit * cover : 0;
        const want = curve(Math.pow(dark, 2.2) * Math.pow(keep, 2.2) + badge);
        atlas[o + c] = alpha > 0.004 ? clamp((want - dark * keep) / alpha, 0, 1) * 255 : 0;
      });
      atlas[o + 3] = Math.round(alpha * 255);
    }
  }
  // A limit as signed, shown in the driver's units.
  function limitFor(v, km) {
    if (!v || !v.value) return 0;
    if (v.unit === 'mph' && km) return Math.round(v.value * 1.609344 / 5) * 5;
    if (v.unit === 'km/h' && !km) return Math.round(v.value * 0.621371 / 5) * 5;
    return v.value;
  }
  function navFor(v) {
    return v && (v.name || v.dist) ? v : {};
  }
  return {
    layout: layout, labels: labels, emblem: emblem, limitFor: limitFor, navFor: navFor, frame: frame, advance: advance, turn: turn, word: word, areas: areas, tiles: tiles, tileRect: tileRect,
    CUBE: { x: 810, y: 320, w: 300, h: 300 }, PULSE_MS: PULSE_MS, PLATE_W: 1920, PLATE_H: 648, LIGHT_W: 768, LIGHT_H: 494, TILES_W: TILES_W, TILES_H: TILES_H,
  };
})();
if (typeof module !== 'undefined') module.exports = CrystalDeck;
