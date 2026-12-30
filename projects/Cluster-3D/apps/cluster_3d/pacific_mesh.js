'use strict';

const packed = require('./packed');
const { createBuilder, addVert, addQuad, finish, packStats, buildGForceQuad } = require('./mesh_builder');
const { icons, particles } = require('./alpine_mesh');

// Scene geometry is in metres: x right of the lane centre, y above the
// asphalt, z ahead of the camera. The shaders own the projection. Anything
// that moves with the world repeats and wraps with the odometer: the ground
// every 64 m, the rock face every 128 m, posts every 240 m.
const GROUND = 64;
const WALL = 128;
// The tachometer rim, in panel pixels.
const RIM = { x: 960, y: 2530, r: 2100, half: 16.7 };

// Rock face and plants as the offline scene had them, so shapes, pictures
// and shadows belong together.
function scenery() {
  const file = packed('pacific_scene.wad');
  if (file.readUInt32LE(0) !== 0x50435343) throw new Error('pacific_scene.wad is damaged');
  let at = 4;
  const next = () => { at += 2; return file.readInt16LE(at - 2); };
  const faces = [0, 1].map(() => [0, 1, 2, 3].map(() => {
    const cols = next(), rows = next(), points = [];
    for (let i = 0; i < cols * rows; i++) points.push([next() / 256, next() / 256, next() / 128]);
    return { cols: cols, rows: rows, points: points };
  }));
  const sizes = [], cards = [];
  for (let n = next(); n > 0; n--) sizes.push([next() / 4096, next() / 4096, next() / 4096]);
  for (let n = next(); n > 0; n--) cards.push([next(), next() / 1024, next() / 1024, next() / 256, next() / 4096]);
  return { faces: faces, sizes: sizes, cards: cards };
}

// Four copies ahead, each coarser than the one before. Everything but the
// place follows from the column, the step of the picture, the copy and the
// half, so those ride along in the position and the shader takes them apart.
// A row stored twice is where the picture changes its scale.
function cliff(faces) {
  const b = createBuilder(false, false, false);
  faces.forEach((levels, half) => levels.forEach((level, copy) => {
    const first = b.pos.length / 3, at = (i, j) => level.points[j * level.cols + i];
    let step = 2;
    for (let j = 0; j < level.rows; j++) {
      const split = j > 0 && at(0, j)[1] === at(0, j - 1)[1];
      if (split) step--;
      const kind = 64 * (step + 4 * copy + 16 * half);
      for (let i = 0; i < level.cols; i++) {
        const p = at(i, j), v = first + j * level.cols + i;
        addVert(b, p[0] + 32 * i, p[1] + kind, p[2] - GROUND * half + WALL * copy);
        if (i && j && !split) addQuad(b, v - level.cols - 1, v - level.cols, v, v - 1);
      }
    }
  }));
  return finish(b);
}

// Height of the ground across the road: a bank toward the rock, a drop
// toward the sea.
function bank(x) {
  // Under the rock it dips out of sight.
  if (x > 2.05) return -0.02 + 0.1 * Math.pow(Math.max(0, x - 3), 1.5) - 0.4 * Math.min(1, Math.max(0, x - 7.7));
  if (x < -5.55) return -0.02 - 0.55 * Math.pow(Math.max(0, -7.6 - x), 1.35);
  return 0;
}
function ground() {
  const b = createBuilder(false, false, false);
  const cols = [-8.9, -8.55, -8.2, -7.9, -7.6, -6.9, -6.2, -5.62, -5.5, -1.8, 1.95, 2.12, 2.7, 3.1, 3.6, 4.2, 4.8, 5.5, 6.2, 7, 7.9, 8.9];
  const rows = [];
  for (let copy = 0; copy < 8; copy++) {
    const step = copy < 2 ? 4 : 8;
    for (let z = 0; z < GROUND; z += step) rows.push(copy * GROUND + z);
  }
  rows.push(8 * GROUND);
  rows.forEach((z, i) => cols.forEach((x, j) => {
    const v = addVert(b, x, bank(x), z);
    if (i && j) addQuad(b, v - cols.length - 1, v - cols.length, v, v - 1);
  }));
  return finish(b);
}

// Rows sit closer together near the camera, where the perspective is steep.
function stations(count, near, far) {
  const out = [];
  for (let i = 0; i <= count; i++) out.push(near * Math.pow(far / near, i / count));
  return out;
}

// Pressed W beam on timber posts. color: station, kind, reflector.
function rail() {
  const b = createBuilder(false, true, true);
  const beam = [];
  for (let k = 0; k <= 16; k++) beam.push([0.004 + 0.083 * Math.pow(Math.abs(Math.sin((2 * Math.PI * k) / 16)), 1.25), 0.445 + (0.31 * k) / 16]);
  stations(46, 4.4, 420).forEach((z, i) => beam.forEach((p, j) => {
    const v = addVert(b, -6.75 + p[0], p[1], z, 0, 0, 1, 0, 0, 0, 0, 0, 1);
    if (i && j) addQuad(b, v - beam.length - 1, v - beam.length, v, v - 1);
  }));
  // The two faces of a post that can be seen from the road.
  for (let i = 0; i < 120; i++) {
    const v = b.pos.length / 3, x = -6.975, at = 1 + 2 * i;
    [[x - 0.075, 0.075], [x + 0.075, 0.075], [x + 0.075, -0.075]].forEach(([px, d]) => [-0.14, 0.79].forEach((y) => addVert(b, px, y, -d, 0, 0, 1, 0, 0, at, 1, 0, 1)));
    addQuad(b, v, v + 2, v + 3, v + 1);
    addQuad(b, v + 2, v + 4, v + 5, v + 3);
  }
  for (let i = 0; i < 20; i++) {
    const v = b.pos.length / 3;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, t]) => addVert(b, -6.66 + u * 0.042, 0.6 + t * 0.058, -0.02, 0, 0, 1, u, t, i * 12 + 3, 3, 0, 1));
    addQuad(b, v, v + 1, v + 2, v + 3);
  }
  return finish(b);
}

// Eight groups of scanned plants on camera-facing cards. They are drawn far
// to near, so soft leaf edges blend over the plants behind them.
// color: variant, height above the foot, seed, station.
function plants(scene) {
  const b = createBuilder(false, true, true);
  const jobs = [];
  // Small tufts are a few pixels past 100 m. Every other one ends there.
  for (let copy = 0; copy < 6; copy++) scene.cards.forEach((c, i) => { if (c[4] > 0.6 || copy < 2 || (copy < 4 && i % 2)) jobs.push([copy, i, c]); });
  jobs.sort((p, q) => q[0] * GROUND + q[2][3] - p[0] * GROUND - p[2][3]);
  jobs.forEach(([copy, i, [kind, x, foot, station, size]]) => {
    const [half, top, low] = scene.sizes[kind], v = b.pos.length / 3;
    // Shrubs fill the upper half of the picture upright, low groups the rest.
    const tile = kind < 4 ? [kind / 4, 0, 0.25, 0.5] : [((kind - 4) % 2) / 2, 0.5 + Math.floor((kind - 4) / 2) / 4, 0.5, 0.25];
    [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach(([u, t]) => {
      const up = (t * (top + low) - low) * size;
      addVert(b, x + u * half * size, foot + up, copy * GROUND + station, 0, 0, 1,
        tile[0] + tile[2] * (0.5 + 0.488 * u), tile[1] + tile[3] * (0.988 - 0.976 * t), kind, Math.max(0, up), ((i * 0.618034) % 1), station);
    });
    addQuad(b, v, v + 1, v + 2, v + 3);
  });
  return finish(b);
}

// Sheets of drifting marine layer, spaced through the scene. They also catch
// the headlights. Back to front, so the blend stays correct while they wrap.
function fog() {
  const b = createBuilder(false, true, false);
  for (let i = 2; i >= 0; i--) {
    const v = b.pos.length / 3;
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, t]) => addVert(b, u, t, i, 0, 0, 1, u, t));
    addQuad(b, v, v + 1, v + 2, v + 3);
  }
  return finish(b);
}

// Lamp bloom. Position in the car's frame, then the lamp it follows:
// 0 tail, 1 indicator, 2 headlamp. A sign gives the side.
function glow() {
  const b = createBuilder(false, true, true);
  const lamps = [];
  [-1, 1].forEach((side) => {
    lamps.push([side * 0.62, 0.785, 2.22, 0.6, 0, side], [side * 0.72, 0.785, 2.18, 0.5, 1, side], [side * 0.79, 0.61, -1.98, 0.4, 1, side]);
    lamps.push([side * 0.64, 0.6, -2.1, 1.15, 2, side]);
  });
  lamps.forEach(([x, y, z, size, kind, side]) => {
    const v = b.pos.length / 3;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, t]) => addVert(b, x, y, z, 0, 0, 1, u, t, kind, side, size, 1));
    addQuad(b, v, v + 1, v + 2, v + 3);
  });
  return finish(b);
}

// The packed car: bodywork, one wheel used four times, glass, and a cabin
// that is only drawn while parked.
// uv = normal, then material + 32 * hinge + 256 * axle or fold, with the baked
// occlusion behind the point. The normal is two 12 bit octahedral coordinates
// in one number, which a float holds exactly.
function octahedral(x, y, z) {
  const sum = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / sum, v = z / sum;
  if (y < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
  return Math.round((u + 1) * 2047) * 4096 + Math.round((v + 1) * 2047);
}
let packedCar = null;
function car() {
  if (packedCar) return packedCar;
  const file = packed('pacific_car.wad');
  if (file.readUInt32LE(0) !== 0x50434152) throw new Error('pacific_car.wad is damaged');
  let at = 36;
  const parts = [0, 1, 2, 3].map((k) => {
    const verts = file.readUInt32LE(4 + k * 8), tris = file.readUInt32LE(8 + k * 8);
    const out = { positions: new Float32Array(verts * 3), texcoords: new Float32Array(verts * 2), indices: new Uint16Array(tris * 3) };
    const normals = new Float32Array(verts * 3);
    for (let i = 0; i < verts; i++, at += 16) {
      for (let j = 0; j < 3; j++) {
        out.positions[i * 3 + j] = file.readInt16LE(at + j * 2) / 8000;
        normals[i * 3 + j] = file.readInt16LE(at + 6 + j * 2);
      }
      out.texcoords[i * 2] = octahedral(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
      out.texcoords[i * 2 + 1] = file[at + 13] + 32 * file[at + 14] + 256 * file[at + 15] + file[at + 12] / 256;
    }
    if (k === 1) out.normals = normals;
    for (let i = 0; i < tris * 3; i++, at += 2) out.indices[i] = file.readUInt16LE(at);
    if (tris % 2) at += 2;
    return out;
  });
  const [body, wheel, glass, cabin] = parts;
  // One wheel is stored. The other three are copies of it. Wheels are a part
  // of their own because a part takes at most 65535 triangles.
  const w = wheel.positions.length / 3;
  const four = (key, size) => {
    const a = new Float32Array(4 * w * size);
    for (let k = 0; k < 4; k++) a.set(wheel[key], k * w * size);
    return a;
  };
  const all = { positions: four('positions', 3), texcoords: four('texcoords', 2), indices: new Uint16Array(4 * wheel.indices.length) };
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < w; i++) {
      const v = k * w + i;
      // The source wheel belongs on the left. Mirror it for the right side.
      if (k % 2) {
        all.positions[v * 3] *= -1;
        all.texcoords[v * 2] = octahedral(-wheel.normals[i * 3], wheel.normals[i * 3 + 1], wheel.normals[i * 3 + 2]);
      }
      all.texcoords[v * 2 + 1] = (all.texcoords[v * 2 + 1] % 256) + 256 * k;
    }
    for (let i = 0; i < wheel.indices.length; i++) all.indices[k * wheel.indices.length + i] = wheel.indices[i] + k * w;
  }
  packedCar = { car: body, wheels: all, glass: glass, cabin: cabin };
  return packedCar;
}

// A curved strip under the rim. uv is the panel pixel, color.x the rev value
// from 0 to 1 across the scale, so the shader needs no inverse tangent.
function rim(outer, base) {
  const b = createBuilder(false, true, true);
  const cols = 72;
  for (let i = 0; i <= cols; i++) {
    const deg = -28 + (56 * i) / cols, a = (deg * Math.PI) / 180;
    const r = RIM.r + outer;
    const x = RIM.x + r * Math.sin(a), y = RIM.y - r * Math.cos(a);
    const value = 0.5 + deg / (2 * RIM.half);
    // Follow the radius to the bottom so the value stays exact down the strip.
    const low = Math.max(base, y + 1), t = (low - RIM.y) / (y - RIM.y);
    const v = addVert(b, x, y, 0, 0, 0, 1, x, y, value, 0, 0, 1);
    addVert(b, RIM.x + (x - RIM.x) * t, low, 0, 0, 0, 1, RIM.x + (x - RIM.x) * t, low, value, 0, 0, 1);
    if (i) addQuad(b, v - 2, v - 1, v + 1, v);
  }
  return finish(b);
}

// Alpine's strokes in panel pixels. color.x marks them: page + 2, or 1 for
// those that stay on every page.
function pictograms(geo) {
  const n = geo.positions.length / 3;
  const out = { positions: new Float32Array(n * 3), texcoords: new Float32Array(n * 2), colors: new Float32Array(n * 4), indices: geo.indices };
  const scale = 323 / Math.tan((14 * Math.PI) / 180) / 5.06;
  for (let i = 0; i < n; i++) {
    const x = 960 + geo.positions[i * 3] * scale, y = 323 - geo.positions[i * 3 + 1] * scale;
    out.positions.set([x, y, 0], i * 3);
    out.texcoords.set([x, y], i * 2);
    out.colors.set([geo.texcoords[i * 2] < 0 ? 1 : geo.texcoords[i * 2] + 2, 0, 0, 1], i * 4);
  }
  return out;
}

function join(a, b) {
  const n = a.positions.length / 3, out = {};
  ['positions', 'texcoords', 'colors'].forEach((key) => {
    out[key] = new Float32Array(a[key].length + b[key].length);
    out[key].set(a[key]);
    out[key].set(b[key], a[key].length);
  });
  out.indices = new Uint16Array(a.indices.length + b.indices.length);
  out.indices.set(a.indices);
  b.indices.forEach((i, k) => { out.indices[a.indices.length + k] = i + n; });
  return out;
}

function sheets(boxes) {
  const b = createBuilder(false, true, true);
  boxes.forEach(([x, y, w, h]) => {
    const v = b.pos.length / 3;
    [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].forEach((p) => addVert(b, p[0], p[1], 0, 0, 0, 1, p[0], p[1], 0, 0, 0, 1));
    addQuad(b, v, v + 1, v + 2, v + 3);
  });
  return finish(b);
}

// Alpine's drops with each corner's sign and the drop's own numbers in one
// pair: density, then tint, spray side and axle.
function drops(spray) {
  const g = particles(spray), n = g.positions.length / 3, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const [group, density, tint] = g.colors.subarray(i * 4, i * 4 + 3);
    uv[i * 2] = g.texcoords[i * 2] * (1 + density);
    uv[i * 2 + 1] = g.texcoords[i * 2 + 1] * (1 + tint + (group < 0 ? 2 : 0) + (Math.abs(group) > 1.5 ? 4 : 0));
  }
  return { positions: g.positions, texcoords: uv, indices: g.indices };
}

// Pacific shares its renderer pool with the map. Store the original
// signed-byte normals and half-unit hinge coordinates exactly in four
// float attributes. No additional texture, triangles or per-frame uploads.
function packVehicle(g) {
  const colors = g.colors;
  for (let i = 0; i < colors.length / 4; i++) {
    const byte = j => Math.round(g.normals[i*3+j]*127) + 127;
    const material = colors[i*4], detail = colors[i*4+1], motion = colors[i*4+3];
    const x = 2*g.texcoords[i*2]+256, z = 2*g.texcoords[i*2+1]+1024;
    if (!Number.isInteger(x) || !Number.isInteger(z) || x<0 || x>=1024 || z<0 || z>=1024)
      throw Error('Pacific hinge is outside the packed range');
    colors[i*4] = byte(0)*65536 + byte(1)*256 + byte(2);
    colors[i*4+1] = material*4096 + detail*16 + motion;
    colors[i*4+3] = x*1024 + z;
  }
  return {positions:g.positions, colors:colors, indices:g.indices};
}

function buildPacific(font, vehicle) {
  const custom = vehicle && vehicle !== 'm6';
  const body = custom ? require('./garage').load(vehicle) : car(), scene = scenery();
  const row = (i) => 226 + 63 * i;
  const parts = {
    mask: rim(-6, 700),
    car: body.car,
    wheels: body.wheels,
    cabin: body.cabin,
    rail: rail(),
    ground: ground(),
    cliff: cliff(scene.faces),
    plants: plants(scene),
    glass: body.glass,
    fog: fog(),
    glow: glow(),
    spray: drops(true),
    rain: drops(false),
    gauge: rim(26, 700),
    panels: join(sheets([[96, 142, 384, 350], [1440, 142, 384, 350]]), pictograms(icons([
      ['boost', 'torque', 'oil', 'temp'],
      ['oil', 'temp', 'rpm', 'dsc'],
      ['road', 'drop', 'fuel', 'rpm'],
    ].map((list, page) => list.map((kind, i) => [1476, row(i) + 1, page, kind])).reduce((a, c) => a.concat(c), [
      [138, 245, -1, 'clock'], [324, 245, -1, 'temp'], [138, 400, -1, 'road'],
    ])))),
    scope: buildGForceQuad(86 / 256),
  };
  if (custom) {
    // The garage has integrated wheels, cabin and lamps. The M6 glow
    // billboards and plates are aligned only to the original coupe.
    delete parts.car; delete parts.wheels; delete parts.cabin; delete parts.glass; delete parts.glow;
    parts.sedan = packVehicle(body.sedan);
    parts.glazing = packVehicle(body.glazing);
  }
  return { parts: parts, stats: packStats(parts) };
}

module.exports = { buildPacific, RIM };
