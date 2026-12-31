'use strict';
// Bakes the vehicles of Chicane Pro's driving view from Road Sight's own models
// (projects/Road-Sight, mesh.js and body.js, MIT) into drive_models.wad.
//   node tools/make_drive_models.js
//
// Per corner: position in the model's box (right, up, back), its normal, and a
// color whose alpha names the material: 1 paint, .8 fixed, .6 and .4 the left
// and right tail lamp, .2 a head lamp.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const mesh = require('../../Road-Sight/apps/road_sight/mesh');
const M = mesh.MAT;
const SIZE = { car: [4.8, 1.88, 1.45], van: [5.4, 2, 2.3], truck: [9, 2.5, 3.3], bike: [2.1, 0.8, 1.5], pedestrian: [0.6, 0.6, 1.75] };
const WANT = { ego: ['car', 2], near: ['car', 1], car: ['car', 0], van: ['van', 0], truck: ['truck', 0], bike: ['bike', 0], person: ['pedestrian', 0] };
const LOOK = {
  [M.paint]: [1, 1, 1, 1], [M.bar]: [1, 1, 1, 1], [M.glass]: [0.05, 0.07, 0.1, 0.8], [M.tyre]: [0.03, 0.033, 0.04, 0.8],
  [M.tailL]: [0.5, 0.03, 0.03, 0.6], [M.tailR]: [0.5, 0.03, 0.03, 0.4], [M.headL]: [0.9, 0.93, 1, 0.2], [M.headR]: [0.9, 0.93, 1, 0.2],
  [M.cargo]: [0.40, 0.43, 0.48, 0.8], [M.person]: [0.78, 0.82, 0.88, 0.8], [M.dark]: [0.05, 0.055, 0.065, 0.8], [M.rim]: [0.42, 0.45, 0.5, 0.8], [M.trim]: [0.045, 0.05, 0.06, 0.8],
};
const out = {}, blobs = [];
let at = 0;
const put = (array) => { const b = Buffer.from(array.buffer, array.byteOffset, array.byteLength), o = [at, b.length]; blobs.push(b); at += b.length; return o; };
Object.keys(WANT).forEach((key) => {
  const [kind, fine] = WANT[key], m = mesh.modelOf(kind, fine), [len, wid, hgt] = SIZE[kind];
  const seen = {}, p = [], n = [], c = [], idx = [];
  // A corner shared by two materials is split, so that each keeps its color.
  const corner = (i, mat) => {
    const id = i + ':' + mat;
    if (seen[id] !== undefined) return seen[id];
    const nx = m.nm[i * 3] / len, ny = m.nm[i * 3 + 1] / wid, nz = m.nm[i * 3 + 2] / hgt, l = Math.hypot(nx, ny, nz) || 1;
    p.push(Math.round(-m.p[i * 3 + 1] * 500), Math.round(m.p[i * 3 + 2] * 1000), Math.round(-m.p[i * 3] * 500));
    n.push(Math.round((-ny / l) * 127), Math.round((nz / l) * 127), Math.round((-nx / l) * 127));
    const look = LOOK[mat], ao = look[3] >= 0.8 ? Math.max(0.35, Math.min(1, m.ao[i])) : 1;
    c.push(...look.slice(0, 3).map((v) => Math.round(v * ao * 255)), Math.round(look[3] * 255));
    return (seen[id] = p.length / 3 - 1);
  };
  for (let k = 0; k < m.t.length; k += 3) for (let e = 0; e < 3; e++) idx.push(corner(m.t[k + e], m.m[k / 3]));
  if (p.some((v) => Math.abs(v) > 32767)) throw new Error('out of range ' + key);
  out[key] = { size: SIZE[kind], n: p.length / 3, i: idx.length, p: put(new Int16Array(p)), nm: put(new Int8Array(n)), c: put(new Uint8Array(c)), idx: put(new Uint16Array(idx)) };
});
const head = Buffer.from(JSON.stringify(out)), size = Buffer.alloc(4);
size.writeUInt32LE(head.length, 0);
const file = path.join(__dirname, '../apps/cluster_3d/drive_models.wad'), packed = zlib.deflateSync(Buffer.concat([size, head].concat(blobs)), { level: 9 });
fs.writeFileSync(file, packed);
console.log(Object.keys(out).map((k) => k + ' ' + out[k].n + '/' + out[k].i / 3).join(', '), '->', packed.length, 'bytes');
