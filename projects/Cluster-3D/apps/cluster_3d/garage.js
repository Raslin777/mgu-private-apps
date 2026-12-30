'use strict';

// Only the selected car is expanded. The baked assets contain two indexed meshes
// with shared pivots, not separate draw calls for each panel.
const unpack = require('./packed');
const vehicles = ['g12', 'g87', 'g80', 'm5', 'm8', 'g30', 'x3', 'x5', 'x6'];
function select(id, pacific) {
  if (pacific && id === 'm6') return id;
  return vehicles.indexOf(id) === -1 ? 'g12' : id;
}

function load(id) {
  const key = select(id);
  const src = unpack('vehicle_' + key + '.wad');
  function check(ok) {
    if (!ok) throw Error('Invalid Alpine GT asset ' + key);
  }
  check(src.length >= 52 && src.toString('ascii', 0, 4) === 'AG02');
  const rig = [];
  for (let i = 0; i < 15; i++) rig.push(src.readInt16LE(4 + 2 * i) / 4);
  const [front, rear, radius, track, width, a, b, , , belt, mirror, hood, tail, trunk, roof] = rig;
  // texcoord.xy is the pivot in the plane of motion. color.z holds the
  // axle height, mirror mount, window sill or license plate center.
  const pivots = [
    [0, 0, 0],
    [-width, a, belt], [width, a, belt], [-width, b, belt], [width, b, belt],
    [tail, trunk, 0], [hood, a, 0],
    [-track, front, radius], [track, front, radius],
    [-track, rear, radius], [track, rear, radius],
    [-width, a, mirror], [width, a, mirror], [roof, -29, 0],
  ];
  const plates = {g12:[49.5,92], g87:[0,95], g80:[0,60], m5:[0,64], m8:[0,71],
    g30:[0,87], x3:[66,119], x5:[0,111], x6:[66,85]};
  let offset = 36;
  function readMesh() {
    check(offset + 8 <= src.length);
    const count = src.readUInt32LE(offset), size = src.readUInt32LE(offset + 4);
    offset += 8;
    check(count > 0 && count < 65536 && size > 0 && size <= 196605 && size % 3 === 0);
    check(offset + count * 12 + size * 2 <= src.length);
    const positions = new Float32Array(3 * count), normals = new Float32Array(3 * count);
    const texcoords = new Float32Array(2 * count), colors = new Float32Array(4 * count);
    const indices = new Uint16Array(size);
    const scale = 1 / 256.02416;
    // Each byte plane is contiguous for deflate. Position deltas wrap
    // at 16 bits and normal deltas at 8 bits, as in the offline packer.
    const point = new Int16Array(3), normal = new Int8Array(3);
    for (let i = 0; i < count; i++) {
      const at = offset + i;
      for (let axis = 0; axis < 3; axis++) {
        const lo = at + axis * count;
        point[axis] += src[lo] | (src[lo + count * 3] << 8);
        normal[axis] += src[lo + count * 6];
        normals[i*3+axis] = normal[axis] / 127;
      }
      const material = src[at + count * 9], motion = src[at + count * 11];
      const pivot = pivots[motion];
      check(pivot && material <= 34);
      const z = point[2] / 32;
      positions[i*3] = point[0] / 32 * scale;
      positions[i*3+1] = point[1] / 32 * scale;
      positions[i*3+2] = (z - 283) * scale;
      texcoords[i*2] = pivot[0];
      texcoords[i*2+1] = pivot[1] - 283;
      colors[i*4] = material;
      colors[i*4+1] = src[at + count * 10];
      colors[i*4+2] = material === 33 ? plates[key][z < 0 ? 0 : 1] : pivot[2];
      colors[i*4+3] = motion;
    }
    offset += count * 12;
    let previous = 0;
    for (let i = 0; i < size; i++) {
      const delta = src[offset+i] | (src[offset+size+i] << 8);
      previous = (previous + delta) & 65535;
      check(previous < count);
      indices[i] = previous;
    }
    offset += size * 2;
    return { positions, normals, texcoords, colors, indices };
  }
  const parts = {sedan: readMesh(), glazing: readMesh()};
  check(offset === src.length);
  return parts;
}
module.exports = { load, select };
