'use strict';
/**
 * mesh_builder.js - Precision-machined 3D cockpit geometry builder for Cluster 3D (v0.3.0).
 *
 * Supports TWO complete true-3D geometry kits:
 *  1. buildAllGeometries()  -> Classic round 3D Cyber / Motorsport / Corsa / GT pods
 *  2. buildM5Geometries()   -> BMW F90 M5 Open-Bottom Sculpted 3D Horseshoe pods:
 *       - Sculpted double-arc liquid-chrome / dark-titanium open-bottom horseshoe bezels
 *       - Inner metallic horseshoe arches with tiny 3D raised glowing crimson tick pips
 *       - Optional 3D liquid-chrome center hub collar + recessed crimson reflection (Concept A)
 *       - Classic F90 M5 full-length twin-rail hub needle (Concept A) OR floating watchmaker laser needle (Concepts B & C)
 *       - Progressive yellow-to-crimson M5 redline wedge (6.5 -> 8) + Eurostile dial labels with curved micro-labels
 *       - Outer Fuel & Oil Temp C-arc mini-pods with cold/hot/low wedges, 3D Fuel/Oil icons, and rotating 3D crimson mini-needles
 *       - Sculpted 3D beveled metallic tri-color BMW ///M center emblem
 *       - Motion-streaked 3D BMW M Drivelogic shift bars (right-only or symmetric)
 *       - Curved 3D liquid-chrome bottom console arch
 *
 * Strictly Node 8.16.2 compatible. Zero per-frame allocations.
 */

const DEG = Math.PI / 180;

function createBuilder(wantNormals, wantUvs, wantColors) {
  return {
    pos: [],
    nrm: wantNormals ? [] : null,
    uv: wantUvs ? [] : null,
    col: wantColors ? [] : null,
    idx: [],
  };
}

function addVert(b, x, y, z, nx, ny, nz, u, v, r, g, bl, a) {
  const i = b.pos.length / 3;
  b.pos.push(x, y, z);
  if (b.nrm) b.nrm.push(nx, ny, nz);
  if (b.uv) b.uv.push(u, v);
  if (b.col) b.col.push(r, g, bl, a === undefined ? 1 : a);
  return i;
}

function addTri(b, i0, i1, i2) {
  b.idx.push(i0, i1, i2);
}

function addQuad(b, i0, i1, i2, i3) {
  b.idx.push(i0, i1, i2, i0, i2, i3);
}

function finish(b) {
  const out = {
    positions: new Float32Array(b.pos),
    indices: new Uint16Array(b.idx),
  };
  if (b.nrm) out.normals = new Float32Array(b.nrm);
  if (b.uv) out.texcoords = new Float32Array(b.uv);
  if (b.col) out.colors = new Float32Array(b.col);
  return out;
}

function latheProfile(b, profile, segs, startDeg, endDeg, closed) {
  const span = (endDeg - startDeg) * DEG;
  const cols = closed ? segs : segs + 1;
  const ringCount = profile.length;
  const base = b.pos.length / 3;

  for (let s = 0; s < cols; s++) {
    const t = s / segs;
    const ang = startDeg * DEG + span * t;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let k = 0; k < ringCount; k++) {
      const p = profile[k];
      const len = Math.sqrt(p.nr * p.nr + p.nz * p.nz) || 1;
      const nr = p.nr / len;
      const nz = p.nz / len;
      const c = p.color;
      addVert(
        b,
        p.r * ca,
        p.r * sa,
        p.z,
        nr * ca,
        nr * sa,
        nz,
        t,
        k / Math.max(1, ringCount - 1),
        c[0],
        c[1],
        c[2],
        c[3] === undefined ? 1 : c[3],
      );
    }
  }

  for (let s = 0; s < segs; s++) {
    const sNext = closed ? (s + 1) % segs : s + 1;
    for (let k = 0; k < ringCount - 1; k++) {
      const a = base + s * ringCount + k;
      const c = base + s * ringCount + k + 1;
      const d = base + sNext * ringCount + k + 1;
      const e = base + sNext * ringCount + k;
      if (span < 0) addQuad(b, a, c, d, e);
      else addQuad(b, a, e, d, c);
    }
  }
}

function addBox(b, cx, cy, cz, len, wid, dep, angRad, color) {
  const ca = Math.cos(angRad);
  const sa = Math.sin(angRad);
  const hl = len * 0.5;
  const hw = wid * 0.5;
  const hd = dep * 0.5;
  const xform = (lx, ly, lz) => [
    cx + lx * ca - ly * sa,
    cy + lx * sa + ly * ca,
    cz + lz,
  ];
  const nform = (nx, ny, nz) => [nx * ca - ny * sa, nx * sa + ny * ca, nz];
  const faces = [
    { n: [0, 0, 1],  v: [[-hl, -hw, hd], [hl, -hw, hd], [hl, hw, hd], [-hl, hw, hd]] },
    { n: [0, 1, 0],  v: [[-hl, hw, hd], [hl, hw, hd], [hl, hw, -hd], [-hl, hw, -hd]] },
    { n: [0, -1, 0], v: [[-hl, -hw, -hd], [hl, -hw, -hd], [hl, -hw, hd], [-hl, -hw, hd]] },
    { n: [1, 0, 0],  v: [[hl, -hw, hd], [hl, -hw, -hd], [hl, hw, -hd], [hl, hw, hd]] },
    { n: [-1, 0, 0], v: [[-hl, -hw, -hd], [-hl, -hw, hd], [-hl, hw, hd], [-hl, hw, -hd]] },
  ];
  const r = color[0], g = color[1], bl = color[2], a = color[3] === undefined ? 1 : color[3];
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    const nn = nform(face.n[0], face.n[1], face.n[2]);
    const idx0 = b.pos.length / 3;
    for (let k = 0; k < 4; k++) {
      const p = xform(face.v[k][0], face.v[k][1], face.v[k][2]);
      addVert(b, p[0], p[1], p[2], nn[0], nn[1], nn[2], 0, 0, r, g, bl, a);
    }
    addQuad(b, idx0, idx0 + 1, idx0 + 2, idx0 + 3);
  }
}

function addFlatArcWedge(b, rIn, rOut, z, startDeg, endDeg, segs, color) {
  const span = (endDeg - startDeg) * DEG;
  const base = b.pos.length / 3;
  const r = color[0], g = color[1], bl = color[2], a = color[3] === undefined ? 1 : color[3];
  for (let i = 0; i <= segs; i++) {
    const ang = startDeg * DEG + span * (i / segs);
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    addVert(b, rIn * ca, rIn * sa, z, 0, 0, 1, 0, 0, r, g, bl, a);
    addVert(b, rOut * ca, rOut * sa, z, 0, 0, 1, 0, 1, r, g, bl, a);
  }
  for (let i = 0; i < segs; i++) {
    const a0 = base + i * 2;
    const a1 = a0 + 1;
    const a2 = a0 + 2;
    const a3 = a0 + 3;
    if (span < 0) addQuad(b, a0, a1, a3, a2);
    else addQuad(b, a0, a2, a3, a1);
  }
}

/** Add a clean extruded 3D 2D-polygon prism (4-corner convex quad extruded in Z with beveled front). */
function addPrismQuad(b, p0, p1, p2, p3, zBack, zFront, color) {
  const r = color[0], g = color[1], bl = color[2], a = color[3] === undefined ? 1 : color[3];
  // Front face (+Z)
  const i0 = addVert(b, p0[0], p0[1], zFront, 0, 0, 1, 0, 0, r, g, bl, a);
  const i1 = addVert(b, p1[0], p1[1], zFront, 0, 0, 1, 1, 0, r, g, bl, a);
  const i2 = addVert(b, p2[0], p2[1], zFront, 0, 0, 1, 1, 1, r, g, bl, a);
  const i3 = addVert(b, p3[0], p3[1], zFront, 0, 0, 1, 0, 1, r, g, bl, a);
  addQuad(b, i0, i1, i2, i3);
  // 4 side walls
  const pts = [p0, p1, p2, p3];
  for (let e = 0; e < 4; e++) {
    const A = pts[e];
    const B = pts[(e + 1) % 4];
    const dx = B[0] - A[0];
    const dy = B[1] - A[1];
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = dy / len;
    const ny = -dx / len;
    const s0 = addVert(b, A[0], A[1], zBack,  nx, ny, 0.15, 0, 0, r * 0.72, g * 0.72, bl * 0.72, a);
    const s1 = addVert(b, B[0], B[1], zBack,  nx, ny, 0.15, 1, 0, r * 0.72, g * 0.72, bl * 0.72, a);
    const s2 = addVert(b, B[0], B[1], zFront, nx, ny, 0.15, 1, 1, r, g, bl, a);
    const s3 = addVert(b, A[0], A[1], zFront, nx, ny, 0.15, 0, 1, r, g, bl, a);
    addQuad(b, s0, s1, s2, s3);
  }
}

/* ==========================================================================
 *  ROUND 3D POD GEOMETRIES (Cyber Crimson / M Motorsport / Cyan / Corsa / GT)
 * ========================================================================== */

function buildPodHousing() {
  const b = createBuilder(true, false, true);
  const knifeEdge = [0.76, 0.80, 0.86, 1.0];
  const gunmetal  = [0.24, 0.27, 0.34, 1.0];
  const darkMetal = [0.07, 0.08, 0.11, 1.0];
  const oledBlack = [0.004, 0.005, 0.008, 1.0];
  const innerRim  = [0.42, 0.46, 0.54, 1.0];

  const profile = [
    { r: 1.055, z: -0.14, nr: 0.96,  nz: -0.15, color: darkMetal },
    { r: 1.040, z: 0.02,  nr: 0.85,  nz: 0.52,  color: gunmetal },
    { r: 1.018, z: 0.082, nr: 0.25,  nz: 0.97,  color: knifeEdge },
    { r: 0.996, z: 0.082, nr: -0.25, nz: 0.97,  color: knifeEdge },
    { r: 0.978, z: 0.02,  nr: -0.85, nz: 0.52,  color: gunmetal },
    { r: 0.965, z: -0.12, nr: -0.98, nz: 0.15,  color: darkMetal },
    { r: 0.920, z: -0.16, nr: -0.12, nz: 0.99,  color: oledBlack },
    { r: 0.470, z: -0.18, nr: 0.0,   nz: 1.0,   color: oledBlack },
    { r: 0.456, z: -0.10, nr: 0.72,  nz: 0.69,  color: innerRim },
    { r: 0.444, z: -0.10, nr: -0.72, nz: 0.69,  color: innerRim },
    { r: 0.432, z: -0.19, nr: 0.0,   nz: 1.0,   color: oledBlack },
    { r: 0.005, z: -0.19, nr: 0.0,   nz: 1.0,   color: oledBlack },
  ];
  latheProfile(b, profile, 80, 0, 360, true);
  return finish(b);
}

function buildDialTicks(majorCount, minorPerMajor, redFromNorm) {
  const b = createBuilder(true, false, true);
  const startDeg = 225;
  const sweepDeg = -270;
  const total = majorCount * (minorPerMajor + 1);
  const white  = [0.95, 0.97, 1.0, 1.0];
  const silver = [0.42, 0.47, 0.56, 1.0];
  const red    = [1.0, 0.12, 0.12, 1.0];
  const amber  = [1.0, 0.55, 0.08, 1.0];

  for (let i = 0; i <= total; i++) {
    const t = i / total;
    const ang = (startDeg + sweepDeg * t) * DEG;
    const isMajor = i % (minorPerMajor + 1) === 0;
    const len = isMajor ? 0.095 : 0.044;
    const wid = isMajor ? 0.017 : 0.008;
    const dep = isMajor ? 0.032 : 0.016;
    const rOuter = 0.930;
    const rMid = rOuter - len * 0.5;
    let c = isMajor ? white : silver;
    if (redFromNorm < 1.0 && t >= redFromNorm) {
      c = t < redFromNorm + 0.06 ? amber : red;
    }
    addBox(b, Math.cos(ang) * rMid, Math.sin(ang) * rMid, -0.055, len, wid, dep, ang, c);
  }
  return finish(b);
}

function buildArcRibbon(rInner, rOuter, zInner, zOuter, startDeg, sweepDeg, segs) {
  const b = createBuilder(false, true, false);
  const sCount = segs || 96;
  const rMid1 = rInner + (rOuter - rInner) * 0.62;
  const rMid2 = rInner + (rOuter - rInner) * 0.88;
  const zDeep = zInner - 0.055;
  const zMid  = zOuter - 0.012;
  const zPeak = zOuter + 0.042;

  const rings = [
    { r: rInner, z: zDeep, v: 0.0 },
    { r: rMid1,  z: zMid,  v: 0.62 },
    { r: rMid2,  z: zPeak, v: 0.88 },
    { r: rOuter, z: zOuter + 0.015, v: 1.0 },
  ];
  const R = rings.length;

  for (let i = 0; i <= sCount; i++) {
    const t = i / sCount;
    const ang = (startDeg + sweepDeg * t) * DEG;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let k = 0; k < R; k++) {
      addVert(b, rings[k].r * ca, rings[k].r * sa, rings[k].z, 0, 0, 1, t, rings[k].v, 1, 1, 1, 1);
    }
  }
  for (let i = 0; i < sCount; i++) {
    for (let k = 0; k < R - 1; k++) {
      const a = i * R + k;
      const c = a + 1;
      const e = (i + 1) * R + k;
      const d = e + 1;
      if (sweepDeg < 0) addQuad(b, a, e, d, c);
      else addQuad(b, a, c, d, e);
    }
  }
  return finish(b);
}

/** Watchmaker-Grade 3D Floating Twin-Rail Needle (Round pods + Concepts B & C). */
function buildNeedle() {
  const b = createBuilder(true, false, true);
  const chromeHi   = [0.78, 0.84, 0.96, 1.0];
  const chromeDark = [0.22, 0.26, 0.36, 1.0];
  const coreRed    = [1.00, 0.10, 0.08, 1.0];
  const tipHot     = [1.00, 0.28, 0.10, 1.0];

  function facet(p0, p1, p2, col) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const i0 = addVert(b, p0[0], p0[1], p0[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    const i1 = addVert(b, p1[0], p1[1], p1[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    const i2 = addVert(b, p2[0], p2[1], p2[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    addTri(b, i0, i1, i2);
  }
  function quad3(p0, p1, p2, p3, col) { facet(p0, p1, p2, col); facet(p0, p2, p3, col); }

  const shoeSegs = 8;
  const shoeArc = 14 * DEG;
  const zShoeLo = 0.010, zShoeHi = 0.056;
  for (let i = 0; i < shoeSegs; i++) {
    const a0 = -shoeArc * 0.5 + (shoeArc * i) / shoeSegs;
    const a1 = -shoeArc * 0.5 + (shoeArc * (i + 1)) / shoeSegs;
    const taper0 = 1.0 - Math.pow(Math.abs((i / shoeSegs) * 2 - 1), 1.6) * 0.55;
    const taper1 = 1.0 - Math.pow(Math.abs(((i + 1) / shoeSegs) * 2 - 1), 1.6) * 0.55;
    const rIn = 0.440;
    const rOut0 = 0.462 + 0.052 * taper0;
    const rOut1 = 0.462 + 0.052 * taper1;
    const zTop0 = zShoeLo + (zShoeHi - zShoeLo) * taper0;
    const zTop1 = zShoeLo + (zShoeHi - zShoeLo) * taper1;

    const pIn0  = [rIn * Math.cos(a0), rIn * Math.sin(a0), zShoeLo + 0.012];
    const pIn1  = [rIn * Math.cos(a1), rIn * Math.sin(a1), zShoeLo + 0.012];
    const pMid0 = [(rIn + 0.022) * Math.cos(a0), (rIn + 0.022) * Math.sin(a0), zTop0];
    const pMid1 = [(rIn + 0.022) * Math.cos(a1), (rIn + 0.022) * Math.sin(a1), zTop1];
    const pOut0 = [rOut0 * Math.cos(a0), rOut0 * Math.sin(a0), zShoeLo + 0.018];
    const pOut1 = [rOut1 * Math.cos(a1), rOut1 * Math.sin(a1), zShoeLo + 0.018];

    quad3(pIn0, pMid0, pMid1, pIn1, chromeDark);
    quad3(pMid0, pOut0, pOut1, pMid1, chromeHi);
  }

  const zRailBase = 0.014;
  const railStations = [
    { x: 0.475, yIn: 0.011, yMid: 0.024, yOut: 0.032, zTop: 0.064, zOut: 0.020 },
    { x: 0.640, yIn: 0.007, yMid: 0.015, yOut: 0.020, zTop: 0.054, zOut: 0.018 },
    { x: 0.810, yIn: 0.003, yMid: 0.007, yOut: 0.010, zTop: 0.040, zOut: 0.016 },
  ];
  for (let side = -1; side <= 1; side += 2) {
    for (let s = 0; s < railStations.length - 1; s++) {
      const a = railStations[s], c = railStations[s + 1];
      const aIn  = [a.x, side * a.yIn,  a.zTop - 0.010];
      const aMid = [a.x, side * a.yMid, a.zTop];
      const aOut = [a.x, side * a.yOut, a.zOut];
      const cIn  = [c.x, side * c.yIn,  c.zTop - 0.010];
      const cMid = [c.x, side * c.yMid, c.zTop];
      const cOut = [c.x, side * c.yOut, c.zOut];
      if (side > 0) {
        quad3(aIn, cIn, cMid, aMid, chromeHi);
        quad3(aMid, cMid, cOut, aOut, chromeDark);
      } else {
        quad3(aIn, aMid, cMid, cIn, chromeHi);
        quad3(aMid, aOut, cOut, cMid, chromeDark);
      }
    }
    const last = railStations[railStations.length - 1];
    const pIn  = [last.x, side * last.yIn,  last.zTop - 0.010];
    const pMid = [last.x, side * last.yMid, last.zTop];
    const pOut = [last.x, side * last.yOut, last.zOut];
    const pEnd = [0.870,  side * 0.002, 0.024];
    if (side > 0) {
      facet(pIn, pEnd, pMid, chromeHi);
      facet(pMid, pEnd, pOut, chromeDark);
    } else {
      facet(pIn, pMid, pEnd, chromeHi);
      facet(pMid, pOut, pEnd, chromeDark);
    }
  }

  const coreStations = [
    { x: 0.465, hw: 0.011, zEdge: 0.048, zRidge: 0.072, col: coreRed },
    { x: 0.640, hw: 0.008, zEdge: 0.042, zRidge: 0.064, col: coreRed },
    { x: 0.815, hw: 0.005, zEdge: 0.032, zRidge: 0.048, col: tipHot },
  ];
  for (let s = 0; s < coreStations.length - 1; s++) {
    const a = coreStations[s], c = coreStations[s + 1];
    const aTop = [a.x,  a.hw, a.zEdge], aBot = [a.x, -a.hw, a.zEdge], aR = [a.x, 0, a.zRidge];
    const cTop = [c.x,  c.hw, c.zEdge], cBot = [c.x, -c.hw, c.zEdge], cR = [c.x, 0, c.zRidge];
    quad3(aR, cR, cTop, aTop, a.col);
    quad3(aR, aBot, cBot, cR, a.col);
  }
  const lc = coreStations[coreStations.length - 1];
  const tipPt = [0.940, 0.0, 0.026];
  facet([lc.x, 0, lc.zRidge], tipPt, [lc.x, lc.hw, lc.zEdge], tipHot);
  facet([lc.x, 0, lc.zRidge], [lc.x, -lc.hw, lc.zEdge], tipPt, tipHot);

  quad3([0.48, -0.020, zRailBase], [0.88, -0.005, zRailBase], [0.88, 0.005, zRailBase], [0.48, 0.020, zRailBase], [0.95, 0.04, 0.05, 0.65]);
  return finish(b);
}

function buildMiniPodHousing(startDeg, endDeg) {
  const b = createBuilder(true, false, true);
  const knifeEdge = [0.72, 0.76, 0.84, 1.0];
  const gunmetal  = [0.22, 0.25, 0.32, 1.0];
  const oledBlack = [0.005, 0.006, 0.010, 1.0];

  const profile = [
    { r: 0.600, z: -0.06, nr: 0.92,  nz: 0.15, color: gunmetal },
    { r: 0.585, z: 0.048, nr: 0.30,  nz: 0.95, color: knifeEdge },
    { r: 0.568, z: 0.048, nr: -0.30, nz: 0.95, color: knifeEdge },
    { r: 0.555, z: -0.05, nr: -0.88, nz: 0.45, color: gunmetal },
    { r: 0.360, z: -0.08, nr: 0.0,   nz: 1.0,  color: oledBlack },
  ];
  latheProfile(b, profile, 36, startDeg, endDeg, false);
  return finish(b);
}

function buildRoadDeck() {
  const b = createBuilder(false, true, false);
  const rows = 28;
  const cols = 12;
  const nearZ = 1.65;
  const farZ = -7.6;
  const nearY = -0.58;
  const farY = 0.08;
  const halfW = 1.04;

  for (let r = 0; r <= rows; r++) {
    const ty = r / rows;
    const z = nearZ + (farZ - nearZ) * ty;
    const y = nearY + (farY - nearY) * ty;
    for (let c = 0; c <= cols; c++) {
      const tx = (c / cols) * 2 - 1;
      addVert(b, tx * halfW, y, z, 0, 1, 0, tx, ty, 1, 1, 1, 1);
    }
  }
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i0 = r * stride + c;
      const i1 = i0 + 1;
      const i2 = i0 + stride + 1;
      const i3 = i0 + stride;
      addQuad(b, i0, i1, i2, i3);
    }
  }
  return finish(b);
}

function buildCenterBridge() {
  const b = createBuilder(true, false, true);
  const dark = [0.05, 0.06, 0.09, 1.0];
  for (let i = 0; i < 20; i++) {
    const tm = -1 + (2 * (i + 0.5)) / 20;
    const x = tm * 0.74;
    const y = 1.03 - (tm * tm) * 0.065;
    const z = 0.02 + (tm * tm) * 0.09;
    addBox(b, x, y, z, 0.082, 0.018, 0.08, -tm * 0.12, dark);
  }
  return finish(b);
}

function buildShiftBar() {
  const b = createBuilder(false, true, false);
  const segs = 24;
  const halfW = 0.72;
  const halfH = 0.036;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const s = t * 2 - 1;
    const x = s * halfW;
    const yc = 0.96 - s * s * 0.065;
    const z = 0.08 + s * s * 0.09;
    addVert(b, x, yc - halfH, z, 0, 0, 1, t, 0, 1, 1, 1, 1);
    addVert(b, x, yc + halfH, z, 0, 0, 1, t, 1, 1, 1, 1, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    addQuad(b, a, a + 2, a + 3, a + 1);
  }
  return finish(b);
}

/**
 * 3D Embedded SDF Dial Numerals & Micro-Labels (supports optional tangent rotation rotDeg!).
 */
function buildDialLabels(labels, fontMetrics) {
  const b = createBuilder(false, true, true);
  const cols = fontMetrics.cols || 32;
  const rows = fontMetrics.rows || 3;
  const chars = fontMetrics.chars;
  const advTable = fontMetrics.adv;
  const aspect = (fontMetrics.cellW || 56) / (fontMetrics.cellH || 64);

  for (let li = 0; li < labels.length; li++) {
    const item = labels[li];
    const str = String(item.text);
    const ang = item.angleDeg * DEG;
    const cx = item.x !== undefined ? item.x : Math.cos(ang) * item.radius;
    const cy = item.y !== undefined ? item.y : Math.sin(ang) * item.radius;
    const z = item.z !== undefined ? item.z : -0.030;
    const h = item.height || 0.140;
    const col = item.color || [0.94, 0.96, 1.0, 1.0];
    const rot = (item.rotDeg || 0) * DEG;
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);

    const codes = [];
    let totalW = 0;
    for (let k = 0; k < str.length; k++) {
      let code = chars.indexOf(str[k]);
      if (code < 0 && str[k] !== str[k].toUpperCase()) code = chars.indexOf(str[k].toUpperCase());
      const a = code >= 0 ? (advTable[code] || 0.45) : 0.30;
      codes.push({ code: code, adv: a * h });
      totalW += a * h;
    }

    let pen = -totalW * 0.5;
    const yTop = h * 0.5;
    const yBot = -h * 0.5;

    for (let k = 0; k < codes.length; k++) {
      const g = codes[k];
      const gx = pen + g.adv * 0.5;
      pen += g.adv;
      if (g.code < 0) continue;

      const quadW = h * aspect * 0.94;
      const lx0 = gx - quadW * 0.5;
      const lx1 = gx + quadW * 0.5;

      const row = Math.floor(g.code / cols);
      const colIdx = g.code - row * cols;
      const u0 = (colIdx + 0.04) / cols;
      const u1 = (colIdx + 0.96) / cols;
      const vTop = (row + 0.02) / rows;
      const vBot = (row + 0.98) / rows;

      const tx = (lx, ly) => cx + lx * cr - ly * sr;
      const ty = (lx, ly) => cy + lx * sr + ly * cr;

      const idx0 = addVert(b, tx(lx0, yBot), ty(lx0, yBot), z, 0, 0, 1, u0, vBot, col[0], col[1], col[2], col[3]);
      const idx1 = addVert(b, tx(lx1, yBot), ty(lx1, yBot), z, 0, 0, 1, u1, vBot, col[0], col[1], col[2], col[3]);
      const idx2 = addVert(b, tx(lx1, yTop), ty(lx1, yTop), z, 0, 0, 1, u1, vTop, col[0], col[1], col[2], col[3]);
      const idx3 = addVert(b, tx(lx0, yTop), ty(lx0, yTop), z, 0, 0, 1, u0, vTop, col[0], col[1], col[2], col[3]);
      addQuad(b, idx0, idx1, idx2, idx3);
    }
  }
  return finish(b);
}

function buildGForceQuad(halfSize) {
  const b = createBuilder(false, true, false);
  const s = halfSize || 0.28;
  const i0 = addVert(b, -s, -s, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1);
  const i1 = addVert(b,  s, -s, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1);
  const i2 = addVert(b,  s,  s, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1);
  const i3 = addVert(b, -s,  s, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1);
  addQuad(b, i0, i1, i2, i3);
  return finish(b);
}

/* ==========================================================================
 *  BMW F90 M5 SCULPTED 3D HORSESHOE GEOMETRIES (Concepts A, B, and C!)
 * ========================================================================== */

/**
 * Open-bottom sculpted BMW F90 M5 3D Horseshoe Pod Housing:
 *  - Sculpted double-arc outer liquid-chrome eyebrow bezel (236->22 Left, 158->-56 Right)
 *  - Crisp inner tick-track chrome ring + deep #000000 OLED dial dish
 *  - Sculpted metallic inner horseshoe arch (r = 0.452..0.486) with 9 tiny 3D glowing crimson tick pips
 *  - Optional sculpted 3D liquid-chrome center hub collar + glowing crimson inner reflection (Concept A!)
 */
function buildM5PodHousing(isRight, hasHub) {
  const b = createBuilder(true, false, true);
  const brightChrome = [0.84, 0.88, 0.94, 1.0];
  const satinSilver  = [0.54, 0.58, 0.66, 1.0];
  const gunmetal     = [0.22, 0.25, 0.32, 1.0];
  const darkBevel    = [0.07, 0.08, 0.11, 1.0];
  const oledBlack    = [0.003, 0.004, 0.006, 1.0];
  const crimsonPip   = [1.00, 0.12, 0.14, 0.85]; // alpha 0.85 = self-lit emissive in LIT_FS!

  const dialStart = isRight ? 180 : 228;
  const dialEnd   = isRight ? -48 : 0;
  // Outer thick sculpted liquid-chrome eyebrow bezel (open at bottom & tapered gracefully at inner-mid!)
  const browStart = isRight ? 156 : 235;
  const browEnd   = isRight ? -55 : 24;

  // 1) Outer sculpted heavy liquid-chrome horseshoe eyebrow (r = 0.985..1.062)
  const browProfile = [
    { r: 1.065, z: -0.14, nr: 0.96,  nz: -0.15, color: darkBevel },
    { r: 1.050, z: 0.03,  nr: 0.82,  nz: 0.56,  color: satinSilver },
    { r: 1.028, z: 0.095, nr: 0.22,  nz: 0.98,  color: brightChrome },
    { r: 1.005, z: 0.095, nr: -0.22, nz: 0.98,  color: brightChrome },
    { r: 0.988, z: 0.02,  nr: -0.84, nz: 0.52,  color: gunmetal },
    { r: 0.976, z: -0.10, nr: -0.96, nz: 0.12,  color: darkBevel },
  ];
  latheProfile(b, browProfile, 64, browStart, browEnd, false);

  // Clean angled chrome end caps at both horseshoe eyebrow tips
  [browStart, browEnd].forEach((deg) => {
    const a = deg * DEG;
    addBox(b, Math.cos(a) * 1.018, Math.sin(a) * 1.018, 0.01, 0.082, 0.022, 0.14, a, satinSilver);
  });

  // 2) Full-sweep crisp inner tick-track chrome ring + deep #000000 OLED dial dish (230->-2 or 182->-50)
  const ringStart = dialStart + 2;
  const ringEnd   = dialEnd - 2;
  const trackProfile = [
    { r: 0.974, z: -0.06, nr: 0.88,  nz: 0.45, color: gunmetal },
    { r: 0.962, z: 0.042, nr: 0.25,  nz: 0.97, color: brightChrome },
    { r: 0.946, z: 0.042, nr: -0.25, nz: 0.97, color: brightChrome },
    { r: 0.934, z: -0.06, nr: -0.85, nz: 0.50, color: gunmetal },
    { r: 0.910, z: -0.15, nr: -0.10, nz: 0.99, color: oledBlack },
    { r: 0.490, z: -0.16, nr: 0.0,   nz: 1.0,  color: oledBlack },
  ];
  latheProfile(b, trackProfile, 68, ringStart, ringEnd, false);

  // 3) Sculpted metallic inner horseshoe arch (r = 0.448..0.488, framing center digital readout!)
  const innerProfile = [
    { r: 0.490, z: -0.12, nr: 0.88,  nz: 0.44, color: gunmetal },
    { r: 0.478, z: -0.01, nr: 0.25,  nz: 0.97, color: brightChrome },
    { r: 0.464, z: -0.01, nr: -0.25, nz: 0.97, color: satinSilver },
    { r: 0.450, z: -0.12, nr: -0.88, nz: 0.44, color: gunmetal },
  ];
  latheProfile(b, innerProfile, 56, dialStart, dialEnd, false);

  // 4) 9 iconic BMW F90 M5 tiny 3D raised glowing crimson-red pips along the inner horseshoe arch!
  const pipCount = 8;
  for (let i = 0; i <= pipCount; i++) {
    const t = i / pipCount;
    const ang = (dialStart + (dialEnd - dialStart) * t) * DEG;
    const isEnd = i === 0 || i === pipCount;
    const len = isEnd ? 0.044 : 0.036;
    const wid = isEnd ? 0.014 : 0.011;
    addBox(b, Math.cos(ang) * 0.470, Math.sin(ang) * 0.470, 0.008, len, wid, 0.022, ang, crimsonPip);
  }

  // 5) Optional sculpted 3D liquid-chrome center hub collar + recessed crimson reflection (Concept A!)
  if (hasHub) {
    const hubProfile = [
      { r: 0.168, z: -0.06, nr: 0.90,  nz: 0.42, color: gunmetal },
      { r: 0.156, z: 0.048, nr: 0.28,  nz: 0.96, color: brightChrome },
      { r: 0.140, z: 0.048, nr: -0.28, nz: 0.96, color: brightChrome },
      { r: 0.128, z: -0.04, nr: -0.88, nz: 0.46, color: gunmetal },
      { r: 0.004, z: -0.05, nr: 0.0,   nz: 1.0,  color: oledBlack },
    ];
    latheProfile(b, hubProfile, 40, 0, 360, true);
    // Iconic glowing crimson inner crescent inside hub collar
    addFlatArcWedge(b, 0.105, 0.130, -0.015, -110, 55, 22, [0.95, 0.14, 0.12, 0.85]);
  }

  return finish(b);
}

/**
 * BMW F90 M5 Dial Ticks + Progressive Yellow->Orange->Crimson Redline Wedge (Right Tach).
 */
function buildM5DialTicks(isRight, majorCount, minorPerMajor) {
  const b = createBuilder(true, false, true);
  const startDeg = isRight ? 180 : 228;
  const sweepDeg = -228;
  const total = majorCount * (minorPerMajor + 1);
  const white  = [0.96, 0.98, 1.0, 1.0];
  const silver = [0.46, 0.50, 0.58, 1.0];
  const yellow = [1.00, 0.80, 0.06, 0.85];
  const orange = [1.00, 0.44, 0.04, 0.85];
  const red    = [1.00, 0.10, 0.12, 0.85];

  for (let i = 0; i <= total; i++) {
    const t = i / total;
    const ang = (startDeg + sweepDeg * t) * DEG;
    const isMajor = i % (minorPerMajor + 1) === 0;
    const len = isMajor ? 0.088 : 0.042;
    const wid = isMajor ? 0.016 : 0.0075;
    const dep = isMajor ? 0.030 : 0.015;
    const rOuter = 0.935;
    const rMid = rOuter - len * 0.5;
    let c = isMajor ? white : silver;
    if (isRight && t >= 6.4 / 8.0) {
      c = t < 7.05 / 8.0 ? yellow : red;
    }
    addBox(b, Math.cos(ang) * rMid, Math.sin(ang) * rMid, -0.035, len, wid, dep, ang, c);
  }

  // Iconic BMW F90 M5 progressive yellow-to-crimson redline wedge (6.5 -> 8.0) on Right Tach!
  if (isRight) {
    // 3 crisp amber-yellow pre-redline segmented bars (6.45 -> 7.05)
    for (let k = 0; k < 3; k++) {
      const t0 = (6.45 + k * 0.20) / 8.0;
      const t1 = (6.60 + k * 0.20) / 8.0;
      addFlatArcWedge(b, 0.878, 0.938, -0.008, startDeg + sweepDeg * t0, startDeg + sweepDeg * t1, 4, k < 2 ? yellow : orange);
    }
    // Smooth glowing orange-to-crimson solid redline tail (7.05 -> 8.00)
    addFlatArcWedge(b, 0.878, 0.938, -0.008, startDeg + sweepDeg * (7.06 / 8.0), startDeg + sweepDeg * (7.30 / 8.0), 6, orange);
    addFlatArcWedge(b, 0.878, 0.938, -0.008, startDeg + sweepDeg * (7.30 / 8.0), startDeg + sweepDeg * 1.0, 14, red);
  }
  return finish(b);
}

/**
 * Classic BMW F90 M5 Full-Length Twin-Rail Brushed-Chrome + Ruby-Tip 3D Needle (Concept A).
 * Runs from counterweight (-0.24) over the center hub collar out to razor ruby tip (+0.935).
 */
function buildM5HubNeedle() {
  const b = createBuilder(true, false, true);
  const chromeHi   = [0.84, 0.90, 0.98, 1.0];
  const chromeDark = [0.24, 0.28, 0.38, 1.0];
  const coreRed    = [1.00, 0.10, 0.08, 1.0];
  const tipHot     = [1.00, 0.26, 0.10, 1.0];

  function facet(p0, p1, p2, col) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const i0 = addVert(b, p0[0], p0[1], p0[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    const i1 = addVert(b, p1[0], p1[1], p1[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    const i2 = addVert(b, p2[0], p2[1], p2[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    addTri(b, i0, i1, i2);
  }
  function quad3(p0, p1, p2, p3, col) { facet(p0, p1, p2, col); facet(p0, p2, p3, col); }

  // 1) Twin beveled liquid-chrome skeleton rails from counterweight (-0.24) -> tip (0.86)
  const stations = [
    { x: -0.24, yIn: 0.002, yMid: 0.008, yOut: 0.013, zTop: 0.068, zOut: 0.048 },
    { x: -0.02, yIn: 0.012, yMid: 0.024, yOut: 0.032, zTop: 0.082, zOut: 0.056 },
    { x:  0.18, yIn: 0.011, yMid: 0.021, yOut: 0.028, zTop: 0.078, zOut: 0.052 },
    { x:  0.50, yIn: 0.008, yMid: 0.015, yOut: 0.021, zTop: 0.068, zOut: 0.042 },
    { x:  0.80, yIn: 0.003, yMid: 0.007, yOut: 0.010, zTop: 0.054, zOut: 0.034 },
  ];
  for (let side = -1; side <= 1; side += 2) {
    for (let s = 0; s < stations.length - 1; s++) {
      const a = stations[s], c = stations[s + 1];
      const aIn  = [a.x, side * a.yIn,  a.zTop - 0.008];
      const aMid = [a.x, side * a.yMid, a.zTop];
      const aOut = [a.x, side * a.yOut, a.zOut];
      const cIn  = [c.x, side * c.yIn,  c.zTop - 0.008];
      const cMid = [c.x, side * c.yMid, c.zTop];
      const cOut = [c.x, side * c.yOut, c.zOut];
      if (side > 0) {
        quad3(aIn, cIn, cMid, aMid, chromeHi);
        quad3(aMid, cMid, cOut, aOut, chromeDark);
      } else {
        quad3(aIn, aMid, cMid, cIn, chromeHi);
        quad3(aMid, aOut, cOut, cMid, chromeDark);
      }
    }
    const last = stations[stations.length - 1];
    const pEnd = [0.87, side * 0.002, 0.040];
    if (side > 0) {
      facet([last.x, side * last.yIn, last.zTop - 0.008], pEnd, [last.x, side * last.yMid, last.zTop], chromeHi);
      facet([last.x, side * last.yMid, last.zTop], pEnd, [last.x, side * last.yOut, last.zOut], chromeDark);
    } else {
      facet([last.x, side * last.yIn, last.zTop - 0.008], [last.x, side * last.yMid, last.zTop], pEnd, chromeHi);
      facet([last.x, side * last.yMid, last.zTop], [last.x, side * last.yOut, last.zOut], pEnd, chromeDark);
    }
  }

  // 2) Glowing crimson optical-fiber spine + blazing translucent ruby tip (x = 0.08..0.942)
  const coreStations = [
    { x: 0.08, hw: 0.010, zEdge: 0.068, zRidge: 0.086, col: coreRed },
    { x: 0.48, hw: 0.008, zEdge: 0.060, zRidge: 0.078, col: coreRed },
    { x: 0.80, hw: 0.005, zEdge: 0.048, zRidge: 0.064, col: tipHot },
  ];
  for (let s = 0; s < coreStations.length - 1; s++) {
    const a = coreStations[s], c = coreStations[s + 1];
    quad3([a.x, 0, a.zRidge], [c.x, 0, c.zRidge], [c.x, c.hw, c.zEdge], [a.x, a.hw, a.zEdge], a.col);
    quad3([a.x, 0, a.zRidge], [a.x, -a.hw, a.zEdge], [c.x, -c.hw, c.zEdge], [c.x, 0, c.zRidge], a.col);
  }
  const lc = coreStations[coreStations.length - 1];
  const tipPt = [0.942, 0.0, 0.042];
  facet([lc.x, 0, lc.zRidge], tipPt, [lc.x, lc.hw, lc.zEdge], tipHot);
  facet([lc.x, 0, lc.zRidge], [lc.x, -lc.hw, lc.zEdge], tipPt, tipHot);

  return finish(b);
}

/**
 * Sculpted BMW F90 M5 Outer C-Arc Mini-Pod Housing (Fuel left, Oil Temp right):
 *  - Double-arc liquid-chrome outer C-bezel curving cleanly underneath
 *  - Crisp radial tick marks
 *  - Permanent colored reserve/cold/hot wedges (red low fuel; blue cold + red hot oil)
 *  - Crisp 3D vector Fuel Pump icon (left) or Oil Can / Thermometer icon (right)
 */
function buildM5MiniPodHousing(isOil) {
  const b = createBuilder(true, false, true);
  const brightChrome = [0.82, 0.86, 0.94, 1.0];
  const satinSilver  = [0.48, 0.52, 0.60, 1.0];
  const gunmetal     = [0.20, 0.24, 0.30, 1.0];
  const oledBlack    = [0.004, 0.005, 0.008, 1.0];
  const whiteTick    = [0.92, 0.95, 1.0, 1.0];
  const redEmissive  = [1.00, 0.14, 0.12, 0.85];
  const blueEmissive = [0.16, 0.62, 1.00, 0.85];

  // Outer sculpted chrome C-bezel wrapping around the outer edge and tucking cleanly underneath
  const cStart = isOil ? -92 : 114;
  const cEnd   = isOil ? 66  : 272;
  const outerProfile = [
    { r: 0.612, z: -0.06, nr: 0.90,  nz: 0.20, color: gunmetal },
    { r: 0.596, z: 0.052, nr: 0.28,  nz: 0.96, color: brightChrome },
    { r: 0.578, z: 0.052, nr: -0.28, nz: 0.96, color: brightChrome },
    { r: 0.564, z: -0.05, nr: -0.88, nz: 0.45, color: gunmetal },
    { r: 0.340, z: -0.09, nr: 0.0,   nz: 1.0,  color: oledBlack },
  ];
  latheProfile(b, outerProfile, 44, cStart, cEnd, false);

  // Subtle inner track chrome line
  const trStart = isOil ? -66 : 122;
  const trEnd   = isOil ? 58  : 246;
  const innerLine = [
    { r: 0.534, z: -0.02, nr: 0.40,  nz: 0.92, color: satinSilver },
    { r: 0.522, z: -0.02, nr: -0.40, nz: 0.92, color: satinSilver },
  ];
  latheProfile(b, innerLine, 32, trStart, trEnd, false);

  // Radial tick marks along mini-pod (5 ticks: 0, 1/4, 1/2, 3/4, 1)
  const tickStart = isOil ? -62 : 242;
  const tickSweep = isOil ? 116 : -116;
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const ang = (tickStart + tickSweep * t) * DEG;
    const isMaj = i % 2 === 0;
    const len = isMaj ? 0.072 : 0.042;
    const wid = isMaj ? 0.015 : 0.009;
    addBox(b, Math.cos(ang) * (0.520 - len * 0.5), Math.sin(ang) * (0.520 - len * 0.5), -0.012, len, wid, 0.018, ang, whiteTick);
  }

  // Colored permanent reserve/cold/hot wedges + crisp self-lit 3D vector Fuel Pump / Oil Can icons!
  const iconBright = [0.84, 0.88, 0.95, 0.85];
  const iconMid    = [0.62, 0.66, 0.74, 0.85];
  if (!isOil) {
    // Low fuel crimson wedge at bottom (242 -> 216)
    addFlatArcWedge(b, 0.465, 0.522, -0.014, 242, 216, 8, redEmissive);
    // 3D Vector Fuel Pump Icon positioned cleanly above top tip
    const ix = -0.08, iy = 0.58;
    addBox(b, ix, iy, 0.015, 0.068, 0.086, 0.020, 0, iconBright);             // pump body
    addBox(b, ix, iy + 0.020, 0.028, 0.044, 0.026, 0.010, 0, oledBlack);      // display window
    addBox(b, ix, iy - 0.046, 0.015, 0.084, 0.014, 0.022, 0, iconBright);     // pump base
    addBox(b, ix + 0.046, iy - 0.004, 0.015, 0.014, 0.056, 0.016, 0, iconMid); // nozzle hose
    addBox(b, ix + 0.040, iy + 0.022, 0.015, 0.024, 0.012, 0.016, 0.4, iconMid); // nozzle tip
  } else {
    // Ice-blue cold oil wedge at bottom (-62 -> -38) & crimson-red hot oil wedge at top (+32 -> +54)
    addFlatArcWedge(b, 0.465, 0.522, -0.014, -62, -38, 8, blueEmissive);
    addFlatArcWedge(b, 0.465, 0.522, -0.014, 32, 54, 8, redEmissive);
    // 3D Vector Oil Temp Thermometer + Oil Wave Icon positioned cleanly above top tip
    const ix = 0.08, iy = 0.58;
    addBox(b, ix, iy + 0.012, 0.015, 0.016, 0.072, 0.018, 0, iconBright);     // thermometer stem
    addBox(b, ix, iy - 0.024, 0.015, 0.032, 0.028, 0.020, 0, iconBright);     // thermometer bulb
    addBox(b, ix + 0.020, iy + 0.030, 0.015, 0.020, 0.009, 0.016, 0, iconMid); // scale tick 1
    addBox(b, ix + 0.020, iy + 0.012, 0.015, 0.020, 0.009, 0.016, 0, iconMid); // scale tick 2
    addBox(b, ix, iy - 0.048, 0.015, 0.090, 0.012, 0.016, 0, iconMid);        // oil wave base
  }
  return finish(b);
}

/** Sleek Glowing Crimson 3D Mini-Needle for Fuel & Oil Temp mini-pods! */
function buildMiniPodNeedle() {
  const b = createBuilder(true, false, true);
  const chromeHi = [0.80, 0.86, 0.96, 1.0];
  const coreRed  = [1.00, 0.12, 0.10, 1.0];
  const tipHot   = [1.00, 0.28, 0.12, 1.0];

  function facet(p0, p1, p2, col) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const i0 = addVert(b, p0[0], p0[1], p0[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    const i1 = addVert(b, p1[0], p1[1], p1[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    const i2 = addVert(b, p2[0], p2[1], p2[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    addTri(b, i0, i1, i2);
  }
  function quad3(p0, p1, p2, p3, col) { facet(p0, p1, p2, col); facet(p0, p2, p3, col); }

  // Sleek metallic collar + glowing red blade (x = 0.08 .. 0.525)
  quad3([0.08, -0.015, 0.025], [0.22, -0.012, 0.025], [0.22, 0.012, 0.025], [0.08, 0.015, 0.025], chromeHi);
  quad3([0.14, 0, 0.044], [0.42, 0, 0.036], [0.42, 0.010, 0.024], [0.14, 0.014, 0.028], coreRed);
  quad3([0.14, 0, 0.044], [0.14, -0.014, 0.028], [0.42, -0.010, 0.024], [0.42, 0, 0.036], coreRed);
  facet([0.42, 0, 0.036], [0.530, 0, 0.020], [0.42, 0.010, 0.024], tipHot);
  facet([0.42, 0, 0.036], [0.42, -0.010, 0.024], [0.530, 0, 0.020], tipHot);
  return finish(b);
}

/**
 * Sculpted 3D Beveled Metallic Tri-Color BMW ///M Center Emblem!
 * Authentic 3 angled Motorsport stripes (#3094F0, #16368C, #E81422) + brushed-chrome 3D 'M'.
 */
function buildMEmblem3D() {
  const b = createBuilder(true, false, true);
  const skyBlue = [0.20, 0.64, 0.98, 0.85];
  const navy    = [0.12, 0.26, 0.72, 0.85];
  const mRed    = [0.96, 0.10, 0.14, 0.85];
  const chrome  = [0.88, 0.91, 0.96, 1.0];

  const h = 0.135;
  const y0 = -h * 0.5;
  const y1 =  h * 0.5;
  const skew = 0.062;
  const wStripe = 0.048;
  const gap = 0.003;
  const zB = -0.014;
  const zF = 0.022;

  // 3 slanted Motorsport tri-color stripes
  const xStart = -0.235;
  const cols = [skyBlue, navy, mRed];
  for (let i = 0; i < 3; i++) {
    const bx = xStart + i * (wStripe + gap);
    addPrismQuad(
      b,
      [bx, y0],
      [bx + wStripe, y0],
      [bx + wStripe + skew, y1],
      [bx + skew, y1],
      zB, zF, cols[i],
    );
  }

  // Sculpted 3D brushed-chrome iconic wide BMW 'M' right next to the crimson stripe!
  // Uses exact counter-clockwise quads with clean wide V-notch so it unmistakably reads '///M'!
  const mx = xStart + 3 * (wStripe + gap) + 0.004;
  // 1) Left slanted stem of M
  addPrismQuad(b, [mx, y0], [mx + 0.056, y0], [mx + 0.056 + skew, y1], [mx + skew, y1], zB, zF + 0.004, chrome);
  // 2) Top-left to bottom-center descending bar of M
  addPrismQuad(b, [mx + 0.088, y0], [mx + 0.142, y0], [mx + 0.098 + skew, y1], [mx + 0.048 + skew, y1], zB, zF + 0.004, chrome);
  // 3) Bottom-center to top-right ascending bar of M
  addPrismQuad(b, [mx + 0.092, y0], [mx + 0.148, y0], [mx + 0.228 + skew, y1], [mx + 0.172 + skew, y1], zB, zF + 0.004, chrome);
  // 4) Right vertical/slanted stem of M
  addPrismQuad(b, [mx + 0.194, y0], [mx + 0.252, y0], [mx + 0.236 + skew, y1], [mx + 0.178 + skew, y1], zB, zF + 0.004, chrome);

  return finish(b);
}

/**
 * 3D Motion-Streaked BMW M Drivelogic Shift Bars (3 stacked slanted horizontal bars).
 * symmetric = false -> right-side only (Concepts A & C: "S4 ===" / "6 ===")
 * symmetric = true  -> mirrored left + right (Concept B: "=== 5 ===")
 */
function buildDrivelogicBars(symmetric) {
  const b = createBuilder(false, true, false);
  const ys = [0.062, 0.0, -0.062];
  const hh = 0.019;
  const skew = 0.016;
  const xNear = 0.20;
  const xFar  = 0.39;
  const z = 0.04;

  for (let i = 0; i < ys.length; i++) {
    const yc = ys[i];
    // Right-side motion-streaked bar (u=0 solid bright inner edge -> u=1 feathered outer tail)
    const i0 = addVert(b, xNear,        yc - hh, z, 0, 0, 1, 0, 0, 1, 1, 1, 1);
    const i1 = addVert(b, xFar,         yc - hh, z, 0, 0, 1, 1, 0, 1, 1, 1, 1);
    const i2 = addVert(b, xFar - skew,  yc + hh, z, 0, 0, 1, 1, 1, 1, 1, 1, 1);
    const i3 = addVert(b, xNear + skew, yc + hh, z, 0, 0, 1, 0, 1, 1, 1, 1, 1);
    addQuad(b, i0, i1, i2, i3);

    if (symmetric) {
      // Mirrored left-side motion-streaked bar (u=0 solid bright inner edge -> u=1 feathered outer left tail)
      const j0 = addVert(b, -xFar,         yc - hh, z, 0, 0, 1, 1, 0, 1, 1, 1, 1);
      const j1 = addVert(b, -xNear,        yc - hh, z, 0, 0, 1, 0, 0, 1, 1, 1, 1);
      const j2 = addVert(b, -xNear - skew, yc + hh, z, 0, 0, 1, 0, 1, 1, 1, 1, 1);
      const j3 = addVert(b, -xFar + skew,  yc + hh, z, 0, 0, 1, 1, 1, 1, 1, 1, 1);
      addQuad(b, j0, j1, j2, j3);
    }
  }
  return finish(b);
}

/**
 * Curved 3D Liquid-Chrome Bottom Console Arch + pitch-black OLED lower apron
 * so the 3D perspective road cleanly tucks BEHIND the console framing "18:12  TRIP 0.1 mi  64°F".
 */
function buildBottomConsoleArc() {
  const b = createBuilder(true, false, true);
  const brightChrome = [0.88, 0.92, 0.98, 1.0];
  const darkMetal    = [0.10, 0.12, 0.16, 1.0];
  const oledBlack    = [0.00, 0.00, 0.00, 1.0];

  const segs = 36;
  const xSpan = 1.18;
  const base = b.pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const s = t * 2 - 1;
    const x = s * xSpan;
    const shoulder = Math.max(0, Math.abs(s) - 0.56) / 0.44;
    const y = -0.82 - shoulder * shoulder * 0.18;
    const z = 0.14 - shoulder * 0.04;
    const fade = 1.0 - Math.pow(Math.max(0, Math.abs(s) - 0.80) / 0.20, 1.5);
    const colHi = [brightChrome[0] * fade, brightChrome[1] * fade, brightChrome[2] * fade, 1.0];
    const colLo = [darkMetal[0] * fade, darkMetal[1] * fade, darkMetal[2] * fade, 1.0];
    addVert(b, x, y + 0.012, z + 0.018, 0, 0.65, 0.76, t, 0, colHi[0], colHi[1], colHi[2], 1);
    addVert(b, x, y,         z + 0.022, 0, 0.15, 0.99, t, 0.3, colHi[0], colHi[1], colHi[2], 1);
    addVert(b, x, y - 0.020, z + 0.012, 0, -0.70, 0.71, t, 0.6, colLo[0], colLo[1], colLo[2], 1);
    // Pitch-black OLED skirt masking the 3D road cleanly below the bottom console ridge!
    addVert(b, x, -1.35,     z + 0.012, 0, 0.0,  1.0,  t, 1.0, oledBlack[0], oledBlack[1], oledBlack[2], 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = base + i * 4;
    const c = base + (i + 1) * 4;
    addQuad(b, a, a + 1, c + 1, c);
    addQuad(b, a + 1, a + 2, c + 2, c + 1);
    addQuad(b, a + 2, a + 3, c + 3, c + 2);
  }
  return finish(b);
}

/* ==========================================================================
 *  BUNDLE BUILDERS (Round & BMW F90 M5 Horseshoe)
 * ========================================================================== */

function packStats(geos) {
  let totalVertices = 0;
  let totalIndices = 0;
  let totalBytes = 0;
  Object.keys(geos).forEach((k) => {
    const g = geos[k];
    if (!g) return;
    totalVertices += g.positions.length / 3;
    totalIndices += g.indices.length;
    totalBytes += g.positions.byteLength + g.indices.byteLength +
      (g.normals ? g.normals.byteLength : 0) +
      (g.texcoords ? g.texcoords.byteLength : 0) +
      (g.colors ? g.colors.byteLength : 0) + 22;
  });
  return {
    partCount: Object.keys(geos).length,
    totalVertices: totalVertices,
    totalIndices: totalIndices,
    totalTriangles: totalIndices / 3,
    totalBytes: totalBytes,
  };
}

function buildAllGeometries(fontMetrics, opts) {
  const o = opts || {};
  const speedMax = o.speedMax || 200;
  const speedStep = speedMax === 300 ? 30 : 20;
  const speedMajor = Math.round(speedMax / speedStep);

  const speedLabels = [];
  for (let i = 0; i <= speedMajor; i++) {
    const t = i / speedMajor;
    const val = i * speedStep;
    speedLabels.push({
      text: String(val),
      angleDeg: 225 - 270 * t,
      radius: 0.705,
      height: val >= 100 ? 0.122 : 0.135,
      color: [0.92, 0.95, 1.0, 1.0],
      z: -0.025,
    });
  }

  const rpmLabels = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const isRed = i >= 7;
    rpmLabels.push({
      text: String(i),
      angleDeg: 225 - 270 * t,
      radius: 0.705,
      height: 0.162,
      color: isRed ? [1.0, 0.18, 0.16, 1.0] : [0.92, 0.95, 1.0, 1.0],
      z: -0.025,
    });
  }

  const fuelLabels = [
    { text: '0',   angleDeg: 238, radius: 0.38, height: 0.095, color: [1.0, 0.30, 0.20, 1.0], z: -0.02 },
    { text: '1/2', angleDeg: 185, radius: 0.36, height: 0.090, color: [0.85, 0.90, 0.98, 1.0], z: -0.02 },
    { text: '1',   angleDeg: 132, radius: 0.38, height: 0.095, color: [0.92, 0.95, 1.0, 1.0], z: -0.02 },
  ];

  const oilLabels = [
    { text: '70',  angleDeg: -58, radius: 0.37, height: 0.090, color: [0.42, 0.76, 1.0, 1.0], z: -0.02 },
    { text: '120', angleDeg: -5,  radius: 0.36, height: 0.090, color: [0.90, 0.94, 1.0, 1.0], z: -0.02 },
    { text: '170', angleDeg: 48,  radius: 0.37, height: 0.090, color: [1.0, 0.20, 0.16, 1.0], z: -0.02 },
  ];

  const geos = {
    leftHousing:  buildPodHousing(),
    leftTicks:    buildDialTicks(speedMajor, 1, 2.0),
    leftArc:      buildArcRibbon(0.49, 0.94, -0.105, -0.065, 225, -270, 80),
    leftLabels:   buildDialLabels(speedLabels, fontMetrics),
    leftNeedle:   buildNeedle(),

    rightHousing: buildPodHousing(),
    rightTicks:   buildDialTicks(8, 3, 6.5 / 8.0),
    rightArc:     buildArcRibbon(0.49, 0.94, -0.105, -0.065, 225, -270, 80),
    rightLabels:  buildDialLabels(rpmLabels, fontMetrics),
    rightNeedle:  buildNeedle(),

    fuelHousing:  buildMiniPodHousing(122, 248),
    fuelArc:      buildArcRibbon(0.44, 0.545, -0.045, -0.025, 242, -114, 36),
    fuelLabels:   buildDialLabels(fuelLabels, fontMetrics),

    oilHousing:   buildMiniPodHousing(-68, 58),
    oilArc:       buildArcRibbon(0.44, 0.545, -0.045, -0.025, -62, 114, 36),
    oilLabels:    buildDialLabels(oilLabels, fontMetrics),

    roadDeck:     buildRoadDeck(),
    centerBridge: buildCenterBridge(),
    shiftBar:     buildShiftBar(),
    gforceDisc:   buildGForceQuad(0.28),
  };

  return { parts: geos, stats: packStats(geos) };
}

/**
 * Complete BMW F90 M5 3D Horseshoe Geometry Kit (Powers Concepts A, B, and C!).
 * opts: { speedMax: 200|300, hasHub: bool, symmetricBars: bool }
 */
function buildM5Geometries(fontMetrics, opts) {
  const o = opts || {};
  const speedMax = o.speedMax || 200;
  const isKmh = speedMax === 300;
  const speedStep = isKmh ? 30 : 20;
  const speedMajor = Math.round(speedMax / speedStep);
  const hasHub = !!o.hasHub;
  const symmetricBars = !!o.symmetricBars;

  // Left Speedometer Eurostile Numerals (228 -> 0 deg) + tangent micro-label 'mph' / 'km/h'
  const speedLabels = [];
  for (let i = 0; i <= speedMajor; i++) {
    const t = i / speedMajor;
    const val = i * speedStep;
    speedLabels.push({
      text: String(val),
      angleDeg: 228 - 228 * t,
      radius: val >= 100 ? 0.720 : 0.735,
      height: val >= 100 ? 0.098 : 0.112,
      color: [0.95, 0.97, 1.0, 1.0],
      z: -0.015,
    });
  }
  speedLabels.push({
    text: isKmh ? 'km/h' : 'mph',
    angleDeg: 14,
    radius: 1.035,
    height: 0.056,
    rotDeg: -76,
    color: [0.68, 0.72, 0.78, 1.0],
    z: 0.01,
  });

  // Right Tachometer Eurostile Numerals (READY at 180, 1..8 -> -48 deg) + tangent '1/min x 1000'
  const rpmLabels = [
    {
      text: 'READY',
      angleDeg: 180,
      radius: 0.725,
      height: 0.062,
      color: [0.92, 0.95, 1.0, 1.0],
      z: -0.015,
    },
  ];
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    rpmLabels.push({
      text: String(i),
      angleDeg: 180 - 228 * t,
      radius: 0.735,
      height: 0.145,
      color: [0.96, 0.98, 1.0, 1.0],
      z: -0.015,
    });
  }
  rpmLabels.push({
    text: '1/min x 1000',
    angleDeg: 162,
    radius: 1.045,
    height: 0.052,
    rotDeg: 72,
    color: [0.68, 0.72, 0.78, 1.0],
    z: 0.01,
  });

  const fuelLabels = [
    { text: '0',   angleDeg: 238, radius: 0.36, height: 0.088, color: [1.0, 0.24, 0.18, 1.0], z: 0.005 },
    { text: '1/2', angleDeg: 184, radius: 0.34, height: 0.082, color: [0.90, 0.94, 1.0, 1.0], z: 0.005 },
    { text: '1',   angleDeg: 130, radius: 0.36, height: 0.088, color: [0.94, 0.97, 1.0, 1.0], z: 0.005 },
  ];

  const oilLabels = isKmh ? [
    { text: '70',  angleDeg: -56, radius: 0.34, height: 0.080, color: [0.76, 0.86, 0.98, 1.0], z: 0.005 },
    { text: '120', angleDeg: -4,  radius: 0.33, height: 0.080, color: [0.94, 0.96, 1.0, 1.0], z: 0.005 },
    { text: '170', angleDeg: 48,  radius: 0.34, height: 0.080, color: [1.0, 0.24, 0.18, 1.0], z: 0.005 },
    { text: '°C',  x: -0.22, y: -0.44, angleDeg: 0, radius: 0, height: 0.072, color: [0.78, 0.82, 0.90, 1.0], z: 0.005 },
  ] : [
    { text: '160', angleDeg: -56, radius: 0.33, height: 0.076, color: [0.80, 0.88, 0.98, 1.0], z: 0.005 },
    { text: '250', angleDeg: -4,  radius: 0.32, height: 0.076, color: [0.94, 0.96, 1.0, 1.0], z: 0.005 },
    { text: '340', angleDeg: 48,  radius: 0.33, height: 0.076, color: [1.0, 0.24, 0.18, 1.0], z: 0.005 },
    { text: '°F',  x: -0.22, y: -0.44, angleDeg: 0, radius: 0, height: 0.072, color: [0.78, 0.82, 0.90, 1.0], z: 0.005 },
  ];

  const mainNeedleGeo = hasHub ? buildM5HubNeedle() : buildNeedle();
  const miniNeedleGeo = buildMiniPodNeedle();

  const geos = {
    leftHousing:   buildM5PodHousing(false, hasHub),
    leftTicks:     buildM5DialTicks(false, speedMajor, 1),
    leftArc:       buildArcRibbon(0.488, 0.938, -0.090, -0.052, 228, -228, 84),
    leftLabels:    buildDialLabels(speedLabels, fontMetrics),
    leftNeedle:    mainNeedleGeo,

    rightHousing:  buildM5PodHousing(true, hasHub),
    rightTicks:    buildM5DialTicks(true, 8, 3),
    rightArc:      buildArcRibbon(0.488, 0.938, -0.090, -0.052, 180, -228, 84),
    rightLabels:   buildDialLabels(rpmLabels, fontMetrics),
    rightNeedle:   mainNeedleGeo,

    fuelHousing:   buildM5MiniPodHousing(false),
    fuelArc:       buildArcRibbon(0.44, 0.525, -0.042, -0.024, 242, -116, 36),
    fuelLabels:    buildDialLabels(fuelLabels, fontMetrics),
    fuelNeedle:    miniNeedleGeo,

    oilHousing:    buildM5MiniPodHousing(true),
    oilArc:        buildArcRibbon(0.44, 0.525, -0.042, -0.024, -62, 116, 36),
    oilLabels:     buildDialLabels(oilLabels, fontMetrics),
    oilNeedle:     miniNeedleGeo,

    roadDeck:      buildRoadDeck(),
    centerBridge:  buildCenterBridge(),
    shiftBar:      buildShiftBar(),
    gforceDisc:    buildGForceQuad(0.28),
    mEmblem:       buildMEmblem3D(),
    drivelogic:    buildDrivelogicBars(symmetricBars),
    bottomConsole: buildBottomConsoleArc(),
  };

  return { parts: geos, stats: packStats(geos) };
}

/* ==========================================================================
 *  BMW VISION NEUE-M 3D SCULPTED ARCHITECTURAL TWIN-WING GEOMETRIES
 *  (Adaptive 3-Mode: ECO PRO / COMFORT / SPORT+ with PBR Texture UVs!)
 * ========================================================================== */

/**
 * Custom contoured lathe where outer wing radius flares cleanly into BMW's iconic
 * angled top-outer "Hofmeister-kink" shoulder crest & swept boomerang silhouette!
 */
function latheContoured(b, profile, segs, startDeg, endDeg, radiusModFn) {
  const span = (endDeg - startDeg) * DEG;
  const cols = segs + 1;
  const ringCount = profile.length;
  const base = b.pos.length / 3;

  for (let s = 0; s < cols; s++) {
    const t = s / segs;
    const deg = startDeg + (endDeg - startDeg) * t;
    const ang = deg * DEG;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const mod = radiusModFn ? radiusModFn(deg, t) : 1.0;
    for (let k = 0; k < ringCount; k++) {
      const p = profile[k];
      const len = Math.sqrt(p.nr * p.nr + p.nz * p.nz) || 1;
      const nr = p.nr / len;
      const nz = p.nz / len;
      const c = p.color;
      const rEff = p.modWeight ? p.r * (1.0 + (mod - 1.0) * p.modWeight) : p.r;
      addVert(
        b,
        rEff * ca,
        rEff * sa,
        p.z,
        nr * ca,
        nr * sa,
        nz,
        t,
        k / Math.max(1, ringCount - 1),
        c[0],
        c[1],
        c[2],
        c[3] === undefined ? 1 : c[3],
      );
    }
  }

  for (let s = 0; s < segs; s++) {
    const sNext = s + 1;
    for (let k = 0; k < ringCount - 1; k++) {
      const a = base + s * ringCount + k;
      const c = base + s * ringCount + k + 1;
      const d = base + sNext * ringCount + k + 1;
      const e = base + sNext * ringCount + k;
      if (span < 0) addQuad(b, a, c, d, e);
      else addQuad(b, a, e, d, c);
    }
  }
}

/**
 * BMW Vision Neue-M 3D Sculpted Twin-Wing Architectural Housing:
 *  - Sculpted angular BMW boomerang outer wing blade (textured with carbon/brushed platinum!)
 *  - Recessed live mode-colored fiber-optic BMW ambient light channel (alpha 0.65)
 *  - Recessed watchmaker guilloche sapphire dial bed
 *  - Floating inner sculpted architectural arc blade with live mode-colored corner pips
 */
function buildVisionWingHousing(isRight) {
  const b = createBuilder(true, true, true);
  const platinum   = [0.86, 0.89, 0.94, 1.0];
  const satinMetal = [0.54, 0.58, 0.66, 1.0];
  const gunmetal   = [0.22, 0.25, 0.32, 1.0];
  const darkMetal  = [0.06, 0.07, 0.10, 1.0];
  const dialBed    = [0.055, 0.060, 0.072, 1.0]; // catches guilloche micro-grooves cleanly!
  const modeFiber  = [1.0, 1.0, 1.0, 0.65];       // alpha 0.65 -> live mode color in VISION_LIT_FS!

  const dialStart = isRight ? 186 : 234;
  const dialEnd   = isRight ? -54 : -6;
  const wingStart = isRight ? 162 : 242;
  const wingEnd   = isRight ? -62 : 18;

  // BMW Hofmeister-kink angular top-outer shoulder flare + sleek inner taper!
  const peakDeg = isRight ? 48 : 132;
  const lowerFlareDeg = isRight ? -36 : 216;
  const wingMod = (deg) => {
    const d1 = (deg - peakDeg) * DEG;
    const d2 = (deg - lowerFlareDeg) * DEG;
    const shoulder = 0.095 * Math.exp(-Math.pow(Math.sin(d1 * 0.5) * 3.8, 2.0));
    const lowerFin = 0.045 * Math.exp(-Math.pow(Math.sin(d2 * 0.5) * 4.5, 2.0));
    return 1.0 + shoulder + lowerFin;
  };

  // 1) Outer Sculpted Chamfered BMW Architectural Wing Blade (flared outer silhouette!)
  const wingProfile = [
    { r: 1.075, z: -0.16, nr: 0.96,  nz: -0.18, color: darkMetal,  modWeight: 1.0 },
    { r: 1.058, z: 0.035, nr: 0.80,  nz: 0.60,  color: satinMetal, modWeight: 1.0 },
    { r: 1.032, z: 0.115, nr: 0.20,  nz: 0.98,  color: platinum,   modWeight: 1.0 },
    { r: 1.004, z: 0.112, nr: -0.22, nz: 0.97,  color: platinum,   modWeight: 0.85 },
    { r: 0.986, z: 0.042, nr: -0.82, nz: 0.56,  color: gunmetal,   modWeight: 0.55 },
    // Recessed Live Mode-Colored BMW Fiber-Optic Ambient Light Channel!
    { r: 0.976, z: 0.024, nr: 0.0,   nz: 1.0,   color: modeFiber,  modWeight: 0.25 },
    { r: 0.964, z: 0.024, nr: 0.0,   nz: 1.0,   color: modeFiber,  modWeight: 0.15 },
    { r: 0.955, z: -0.06, nr: -0.88, nz: 0.45,  color: darkMetal,  modWeight: 0.0 },
  ];
  latheContoured(b, wingProfile, 72, wingStart, wingEnd, wingMod);

  // Sculpted angled end-blade caps on both architectural wing tips
  [wingStart, wingEnd].forEach((deg) => {
    const a = deg * DEG;
    const rCap = 1.02 * wingMod(deg);
    addBox(b, Math.cos(a) * rCap, Math.sin(a) * rCap, 0.015, 0.095, 0.024, 0.16, a, satinMetal);
  });

  // 2) Full-sweep precision inner track rim + recessed guilloche sapphire dial bed
  const trackProfile = [
    { r: 0.956, z: 0.038, nr: 0.28,  nz: 0.96, color: platinum,  modWeight: 0.0 },
    { r: 0.942, z: 0.038, nr: -0.28, nz: 0.96, color: satinMetal, modWeight: 0.0 },
    { r: 0.928, z: -0.07, nr: -0.85, nz: 0.52, color: gunmetal,  modWeight: 0.0 },
    { r: 0.895, z: -0.15, nr: -0.12, nz: 0.99, color: dialBed,   modWeight: 0.0 },
    { r: 0.488, z: -0.16, nr: 0.0,   nz: 1.0,  color: dialBed,   modWeight: 0.0 },
  ];
  latheContoured(b, trackProfile, 72, dialStart + 2, dialEnd - 2, null);

  // 3) Floating Inner Sculpted Architectural Arc Blade (framing giant center Speed/RPM!)
  const innerProfile = [
    { r: 0.488, z: -0.11, nr: 0.88,  nz: 0.46, color: gunmetal,  modWeight: 0.0 },
    { r: 0.474, z: 0.008, nr: 0.24,  nz: 0.97, color: platinum,  modWeight: 0.0 },
    { r: 0.460, z: 0.008, nr: -0.24, nz: 0.97, color: satinMetal, modWeight: 0.0 },
    { r: 0.448, z: -0.11, nr: -0.88, nz: 0.46, color: darkMetal, modWeight: 0.0 },
  ];
  latheContoured(b, innerProfile, 56, dialStart, dialEnd, null);

  // 4) 9 Live Mode-Colored Glowing Architectural Accent Pips along inner arc blade!
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const ang = (dialStart + (dialEnd - dialStart) * t) * DEG;
    const isEnd = i === 0 || i === 8;
    addBox(b, Math.cos(ang) * 0.468, Math.sin(ang) * 0.468, 0.018, isEnd ? 0.048 : 0.036, isEnd ? 0.015 : 0.011, 0.024, ang, modeFiber);
  }

  return finish(b);
}

/**
 * BMW Vision Sculpted Architectural Radial Blade Ticks (with UVs for VISION_LIT_VS).
 */
function buildVisionTicks(isRight, majorCount, minorPerMajor) {
  const b = createBuilder(true, true, true);
  const startDeg = isRight ? 186 : 234;
  const sweepDeg = -240;
  const total = majorCount * (minorPerMajor + 1);
  const white  = [0.96, 0.98, 1.0, 1.0];
  const silver = [0.46, 0.50, 0.58, 1.0];
  const yellow = [1.00, 0.80, 0.06, 0.85];
  const orange = [1.00, 0.44, 0.04, 0.85];
  const red    = [1.00, 0.10, 0.12, 0.85];

  for (let i = 0; i <= total; i++) {
    const t = i / total;
    const ang = (startDeg + sweepDeg * t) * DEG;
    const isMajor = i % (minorPerMajor + 1) === 0;
    const len = isMajor ? 0.092 : 0.044;
    const wid = isMajor ? 0.016 : 0.008;
    const dep = isMajor ? 0.032 : 0.016;
    const rMid = 0.930 - len * 0.5;
    let c = isMajor ? white : silver;
    if (isRight && t >= 6.4 / 8.0) c = t < 7.05 / 8.0 ? yellow : red;
    addBox(b, Math.cos(ang) * rMid, Math.sin(ang) * rMid, -0.032, len, wid, dep, ang, c);
  }
  if (isRight) {
    for (let k = 0; k < 3; k++) {
      const t0 = (6.45 + k * 0.20) / 8.0;
      const t1 = (6.60 + k * 0.20) / 8.0;
      addFlatArcWedge(b, 0.878, 0.932, -0.008, startDeg + sweepDeg * t0, startDeg + sweepDeg * t1, 4, k < 2 ? yellow : orange);
    }
    addFlatArcWedge(b, 0.878, 0.932, -0.008, startDeg + sweepDeg * (7.06 / 8.0), startDeg + sweepDeg * (7.30 / 8.0), 6, orange);
    addFlatArcWedge(b, 0.878, 0.932, -0.008, startDeg + sweepDeg * (7.30 / 8.0), startDeg + sweepDeg * 1.0, 14, red);
  }
  return finish(b);
}

/**
 * Outer Left (Fuel) & Right (Oil Temp) Curved Vertical Architectural Side-Blade Brackets
 * (with UVs for VISION_LIT_VS + mode-colored fiber-optic edge + bright self-lit 3D icons!).
 */
function buildVisionSidePod(isOil) {
  const b = createBuilder(true, true, true);
  const platinum   = [0.84, 0.88, 0.94, 1.0];
  const satinMetal = [0.46, 0.50, 0.58, 1.0];
  const gunmetal   = [0.18, 0.22, 0.28, 1.0];
  const oledBlack  = [0.004, 0.005, 0.008, 1.0];
  const modeFiber  = [1.0, 1.0, 1.0, 0.65];
  const iconBright = [0.88, 0.92, 0.98, 0.85];
  const iconMid    = [0.64, 0.70, 0.78, 0.85];

  const cStart = isOil ? -60 : 126;
  const cEnd   = isOil ? 54  : 240;
  const profile = [
    { r: 0.625, z: -0.06, nr: 0.92,  nz: 0.18, color: gunmetal,   modWeight: 0 },
    { r: 0.606, z: 0.056, nr: 0.25,  nz: 0.97, color: platinum,   modWeight: 0 },
    { r: 0.588, z: 0.056, nr: -0.25, nz: 0.97, color: satinMetal, modWeight: 0 },
    { r: 0.576, z: 0.015, nr: 0.0,   nz: 1.0,  color: modeFiber,  modWeight: 0 },
    { r: 0.566, z: 0.015, nr: 0.0,   nz: 1.0,  color: modeFiber,  modWeight: 0 },
    { r: 0.556, z: -0.05, nr: -0.88, nz: 0.45, color: gunmetal,   modWeight: 0 },
    { r: 0.410, z: -0.07, nr: 0.0,   nz: 1.0,  color: oledBlack,  modWeight: 0 },
  ];
  latheContoured(b, profile, 36, cStart, cEnd, null);

  // Clean sculpted end caps
  [cStart, cEnd].forEach((deg) => {
    const a = deg * DEG;
    addBox(b, Math.cos(a) * 0.535, Math.sin(a) * 0.535, 0.005, 0.17, 0.022, 0.09, a, satinMetal);
  });

  if (!isOil) {
    // 3D Vector Fuel Pump Icon cleanly above left side-blade
    const ix = -0.18, iy = 0.58;
    addBox(b, ix, iy, 0.018, 0.068, 0.088, 0.020, 0, iconBright);
    addBox(b, ix, iy + 0.020, 0.030, 0.044, 0.026, 0.010, 0, oledBlack);
    addBox(b, ix, iy - 0.048, 0.018, 0.086, 0.014, 0.022, 0, iconBright);
    addBox(b, ix + 0.046, iy - 0.004, 0.018, 0.014, 0.058, 0.016, 0, iconMid);
    addBox(b, ix + 0.040, iy + 0.022, 0.018, 0.024, 0.012, 0.016, 0.4, iconMid);
  } else {
    // 3D Vector Oil Temp Thermometer Icon cleanly above right side-blade
    const ix = 0.18, iy = 0.58;
    addBox(b, ix, iy + 0.012, 0.018, 0.016, 0.074, 0.018, 0, iconBright);
    addBox(b, ix, iy - 0.024, 0.018, 0.034, 0.028, 0.020, 0, iconBright);
    addBox(b, ix + 0.020, iy + 0.030, 0.018, 0.022, 0.009, 0.016, 0, iconMid);
    addBox(b, ix + 0.020, iy + 0.012, 0.018, 0.022, 0.009, 0.016, 0, iconMid);
    addBox(b, ix, iy - 0.048, 0.018, 0.092, 0.012, 0.016, 0, iconMid);
  }
  return finish(b);
}

/** Curved 3D Upper Ambient Light-Blade / M Shift Visor bridging both BMW wings. */
function buildVisionTopBlade() {
  const b = createBuilder(false, true, false);
  const segs = 28;
  const halfW = 0.82;
  const halfH = 0.038;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const s = t * 2 - 1;
    const x = s * halfW;
    const yc = 0.88 - s * s * 0.085;
    const z = 0.10 + s * s * 0.08;
    addVert(b, x, yc - halfH, z, 0, 0, 1, t, 0, 1, 1, 1, 1);
    addVert(b, x, yc + halfH, z, 0, 0, 1, t, 1, 1, 1, 1, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    addQuad(b, a, a + 2, a + 3, a + 1);
  }
  return finish(b);
}

/** Sculpted Vision Bottom Architectural Console with mode-colored ambient edge + road skirt. */
function buildVisionBottomConsole() {
  const b = createBuilder(true, true, true);
  const platinum   = [0.88, 0.91, 0.96, 1.0];
  const modeFiber  = [1.0, 1.0, 1.0, 0.65];
  const darkMetal  = [0.09, 0.11, 0.15, 1.0];
  const oledBlack  = [0.00, 0.00, 0.00, 1.0];

  const segs = 36;
  const xSpan = 1.24;
  const base = b.pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const s = t * 2 - 1;
    const x = s * xSpan;
    const shoulder = Math.max(0, Math.abs(s) - 0.54) / 0.46;
    const y = -0.82 - shoulder * shoulder * 0.18;
    const z = 0.14 - shoulder * 0.04;
    const fade = 1.0 - Math.pow(Math.max(0, Math.abs(s) - 0.80) / 0.20, 1.5);
    addVert(b, x, y + 0.016, z + 0.020, 0, 0.5, 0.86, t, 0.0, platinum[0] * fade, platinum[1] * fade, platinum[2] * fade, 1);
    addVert(b, x, y + 0.003, z + 0.024, 0, 0.0, 1.00, t, 0.2, modeFiber[0], modeFiber[1], modeFiber[2], fade > 0.25 ? 0.65 : 1.0);
    addVert(b, x, y - 0.010, z + 0.020, 0, -0.5, 0.86, t, 0.4, darkMetal[0] * fade, darkMetal[1] * fade, darkMetal[2] * fade, 1);
    // Pure #000000 emissive OLED mask skirt (alpha 0.85 -> pure rgb(0,0,0) with zero specular box!)
    addVert(b, x, y - 0.026, z + 0.014, 0, 0.0, 1.00, t, 0.5, 0, 0, 0, 0.85);
    addVert(b, x, -1.35,     z + 0.014, 0, 0.0, 1.00, t, 1.0, 0, 0, 0, 0.85);
  }
  for (let i = 0; i < segs; i++) {
    const a = base + i * 5;
    const c = base + (i + 1) * 5;
    addQuad(b, a, a + 1, c + 1, c);
    addQuad(b, a + 1, a + 2, c + 2, c + 1);
    addQuad(b, a + 2, a + 3, c + 3, c + 2);
    addQuad(b, a + 3, a + 4, c + 4, c + 3);
  }
  return finish(b);
}

/**
 * Complete BMW Vision Neue-M 3D Geometry Kit (Adaptive 3-Mode Luxury Architectural Cockpit).
 */
function buildVisionGeometries(fontMetrics, opts) {
  const o = opts || {};
  const speedMax = o.speedMax || 200;
  const isKmh = speedMax === 300;
  const speedStep = isKmh ? 30 : 20;
  const speedMajor = Math.round(speedMax / speedStep);

  const speedLabels = [];
  for (let i = 0; i <= speedMajor; i++) {
    const t = i / speedMajor;
    const val = i * speedStep;
    speedLabels.push({
      text: String(val),
      angleDeg: 234 - 240 * t,
      radius: val >= 100 ? 0.715 : 0.730,
      height: val >= 100 ? 0.098 : 0.112,
      color: [0.95, 0.97, 1.0, 1.0],
      z: -0.015,
    });
  }
  speedLabels.push({
    text: isKmh ? 'km/h' : 'mph',
    angleDeg: 8,
    radius: 1.035,
    height: 0.054,
    rotDeg: -82,
    color: [0.72, 0.76, 0.84, 1.0],
    z: 0.015,
  });

  const rpmLabels = [
    { text: 'READY', angleDeg: 186, radius: 0.720, height: 0.060, color: [0.92, 0.95, 1.0, 1.0], z: -0.015 },
  ];
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    rpmLabels.push({
      text: String(i),
      angleDeg: 186 - 240 * t,
      radius: 0.730,
      height: 0.145,
      color: [0.96, 0.98, 1.0, 1.0],
      z: -0.015,
    });
  }
  rpmLabels.push({
    text: '1/min x 1000',
    angleDeg: 168,
    radius: 1.045,
    height: 0.050,
    rotDeg: 78,
    color: [0.72, 0.76, 0.84, 1.0],
    z: 0.015,
  });

  const fuelLabels = [
    { text: 'E', angleDeg: 236, radius: 0.34, height: 0.090, color: [1.0, 0.28, 0.20, 1.0], z: 0.01 },
    { text: 'F', angleDeg: 130, radius: 0.34, height: 0.090, color: [0.94, 0.97, 1.0, 1.0], z: 0.01 },
  ];
  const oilLabels = isKmh ? [
    { text: '70',  angleDeg: -54, radius: 0.32, height: 0.078, color: [0.42, 0.78, 1.0, 1.0], z: 0.01 },
    { text: '170', angleDeg: 48,  radius: 0.32, height: 0.078, color: [1.0, 0.24, 0.18, 1.0], z: 0.01 },
  ] : [
    { text: '160', angleDeg: -54, radius: 0.31, height: 0.076, color: [0.42, 0.78, 1.0, 1.0], z: 0.01 },
    { text: '340', angleDeg: 48,  radius: 0.31, height: 0.076, color: [1.0, 0.24, 0.18, 1.0], z: 0.01 },
  ];

  const mainNeedleGeo = buildNeedle();

  const geos = {
    leftHousing:   buildVisionWingHousing(false),
    leftTicks:     buildVisionTicks(false, speedMajor, 1),
    leftArc:       buildArcRibbon(0.486, 0.935, -0.090, -0.050, 234, -240, 88),
    leftLabels:    buildDialLabels(speedLabels, fontMetrics),
    leftNeedle:    mainNeedleGeo,

    rightHousing:  buildVisionWingHousing(true),
    rightTicks:    buildVisionTicks(true, 8, 3),
    rightArc:      buildArcRibbon(0.486, 0.935, -0.090, -0.050, 186, -240, 88),
    rightLabels:   buildDialLabels(rpmLabels, fontMetrics),
    rightNeedle:   mainNeedleGeo,

    fuelHousing:   buildVisionSidePod(false),
    fuelArc:       buildArcRibbon(0.455, 0.545, -0.025, 0.005, 234, -102, 36),
    fuelLabels:    buildDialLabels(fuelLabels, fontMetrics),

    oilHousing:    buildVisionSidePod(true),
    oilArc:        buildArcRibbon(0.455, 0.545, -0.025, 0.005, -54, 102, 36),
    oilLabels:     buildDialLabels(oilLabels, fontMetrics),

    roadDeck:      buildRoadDeck(),
    centerBridge:  buildCenterBridge(),
    shiftBar:      buildVisionTopBlade(),
    gforceDisc:    buildGForceQuad(0.28),
    emblemQuad:    buildGForceQuad(0.22),
    drivelogic:    buildDrivelogicBars(false),
    bottomConsole: buildVisionBottomConsole(),
  };

  return { parts: geos, stats: packStats(geos) };
}

/* ==========================================================================
 *  BMW MONOLITH HYPERION 3D — COMPLETELY NEW PANORAMIC HYPERCAR / FIGHTER-JET MESHES
 *  (Zero round dials! Wrap-around panoramic overhead 3D turbine RPM canopy,
 *   true-3D sculpted BMW M-Coupe hologram, & 26-deg canted fighter-jet HUD wings!)
 * ========================================================================== */

function hyperionCanopyPt(t, fitted) {
  // t = 0..1 across full panoramic cockpit width (-2.56 .. +2.56), lifted cleanly above canted HUD wings!
  const s = t * 2 - 1;
  const x = s * 2.56;
  // Carry the rail, blades and numerals around the center accessory
  // together. Leave the middle flat, then sweep above the side displays.
  const u = Math.min(1, Math.max(0, (Math.abs(s) - 0.30) / 0.54));
  const y = fitted ? 0.93 + 0.33 * u * u * (3 - 2 * u) - 0.07 * s * s
    : 0.93 - s * s * 0.19;
  const z = -0.06 + s * s * 0.36;
  const h = 0.080 + t * 0.088;
  return { x: x, y: y, z: z, h: h, s: s };
}

/** Wrap-around panoramic 3D sculpted carbon/platinum overhead RPM canopy frame. */
function buildHyperionCanopyFrame(fitted) {
  const b = createBuilder(true, true, true);
  const platinum  = [0.86, 0.90, 0.96, 1.0];
  const satin     = [0.46, 0.50, 0.58, 1.0];
  const gunmetal  = [0.16, 0.19, 0.25, 1.0];
  const modeFiber = [1.0, 1.0, 1.0, 0.65];

  const segs = 48;
  const ring = [
    { dy:  0.072, dz: -0.05, ny:  0.85, nz: 0.52, col: gunmetal },
    { dy:  0.044, dz:  0.045, ny: 0.35, nz: 0.94, col: platinum },
    { dy:  0.022, dz:  0.048, ny: 0.00, nz: 1.00, col: modeFiber }, // top ambient fiber line!
    { dy:  0.012, dz:  0.048, ny: 0.00, nz: 1.00, col: modeFiber },
    { dy:  0.002, dz:  0.020, ny: -0.60, nz: 0.80, col: satin },
  ];
  const R = ring.length;
  const base = b.pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = hyperionCanopyPt(t, fitted);
    const yTop = c.y + c.h * 0.55;
    for (let k = 0; k < R; k++) {
      const p = ring[k];
      addVert(b, c.x, yTop + p.dy, c.z + p.dz, 0, p.ny, p.nz, t, k / (R - 1), p.col[0], p.col[1], p.col[2], p.col[3]);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < R - 1; k++) {
      const a = base + i * R + k;
      const e = base + (i + 1) * R + k;
      addQuad(b, a, a + 1, e + 1, e);
    }
  }

  // Sleek lower metallic underline rail beneath the turbine blades
  const base2 = b.pos.length / 3;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = hyperionCanopyPt(t, fitted);
    const yBot = c.y - c.h * 0.55;
    addVert(b, c.x, yBot + 0.004, c.z + 0.028, 0,  0.4, 0.92, t, 0, satin[0], satin[1], satin[2], 1);
    addVert(b, c.x, yBot - 0.016, c.z + 0.036, 0, -0.3, 0.95, t, 0.5, platinum[0], platinum[1], platinum[2], 1);
    addVert(b, c.x, yBot - 0.036, c.z - 0.020, 0, -0.8, 0.60, t, 1, gunmetal[0], gunmetal[1], gunmetal[2], 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = base2 + i * 3;
    const e = base2 + (i + 1) * 3;
    addQuad(b, a, a + 1, e + 1, e);
    addQuad(b, a + 1, a + 2, e + 2, e + 1);
  }
  return finish(b);
}

/** Panoramic 3D sweeping 48-blade RPM turbine ribbon inside overhead canopy. */
function buildHyperionRpmRibbon(fitted) {
  const b = createBuilder(false, true, false);
  const segs = 64;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = hyperionCanopyPt(t, fitted);
    const hh = c.h * 0.50;
    addVert(b, c.x, c.y - hh, c.z + 0.018, 0, 0, 1, t, 0, 1, 1, 1, 1);
    addVert(b, c.x, c.y + hh, c.z + 0.032, 0, 0, 1, t, 1, 1, 1, 1, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    addQuad(b, a, a + 2, a + 3, a + 1);
  }
  return finish(b);
}

/** Embedded 3D Eurostile RPM numerals 0..8 curving directly under the panoramic overhead canopy. */
function buildHyperionRpmLabels(fontMetrics, fitted) {
  const labels = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const c = hyperionCanopyPt(t, fitted);
    const isRed = i >= 7;
    labels.push({
      text: String(i),
      x: c.x,
      y: c.y - c.h * 0.55 - 0.11,
      z: c.z + 0.04,
      angleDeg: 0,
      radius: 0,
      height: 0.115,
      color: isRed ? [1.0, 0.18, 0.16, 1.0] : [0.92, 0.96, 1.0, 1.0],
    });
  }
  return buildDialLabels(labels, fontMetrics);
}

/**
 * TRUE-3D SCULPTED BMW M-COUPÉ / GT PERFORMANCE CAR MESH!
 * Centered at origin (length z: -0.62 front .. +0.62 rear, width x: -0.30..+0.30, height y: 0..0.34).
 * Includes:
 *  - Multi-station aerodynamic fastback fuselage (splitter, power-dome hood, windshield, cabin, M haunches, diffuser)
 *  - Iconic BMW Twin-Kidney Front Grille (alpha 0.65 -> live mode color!) + twin laser headlights
 *  - Iconic BMW L-Shaped Crimson LED Laser Taillights (alpha 0.85 -> self-lit crimson!)
 *  - Glowing mode-colored rocker sill light blades + 4 recessed sculpted wheels with luminous rim rings!
 */
function buildHyperionBmwCar() {
  const b = createBuilder(true, false, true);
  const bodyHi    = [0.95, 0.97, 1.00, 1.0];
  const glassTint = [0.22, 0.28, 0.36, 1.0];
  const darkWheel = [0.12, 0.14, 0.18, 1.0];
  const modeGlow  = [1.0, 1.0, 1.0, 0.65];    // live mode color (kidney grille, sills, wheel rims!)
  const tailRed   = [1.0, 0.08, 0.10, 0.85];  // iconic BMW L-shaped crimson LED taillights!
  const headWhite = [0.95, 0.98, 1.0, 0.85];  // laser angel-eye headlights!

  function facet(p0, p1, p2, col) {
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const i0 = addVert(b, p0[0], p0[1], p0[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    const i1 = addVert(b, p1[0], p1[1], p1[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    const i2 = addVert(b, p2[0], p2[1], p2[2], nx, ny, nz, 0, 0, col[0], col[1], col[2], col[3]);
    addTri(b, i0, i1, i2);
  }
  function quad3(p0, p1, p2, p3, col) { facet(p0, p1, p2, col); facet(p0, p2, p3, col); }

  // Longitudinal cross-sections from FRONT (z = -0.62) to REAR (z = +0.62)
  // Each station: { z, wLow, yLow, wBelt, yBelt, wRoof, yRoof, isGlass }
  const stations = [
    { z: -0.62, wLow: 0.24, yLow: 0.055, wBelt: 0.22, yBelt: 0.135, wRoof: 0.16, yRoof: 0.145, g: false }, // front nose/splitter
    { z: -0.44, wLow: 0.29, yLow: 0.055, wBelt: 0.28, yBelt: 0.185, wRoof: 0.20, yRoof: 0.195, g: false }, // front wheel arch + power dome
    { z: -0.22, wLow: 0.28, yLow: 0.055, wBelt: 0.27, yBelt: 0.205, wRoof: 0.21, yRoof: 0.215, g: false }, // base of windshield
    { z: -0.02, wLow: 0.28, yLow: 0.055, wBelt: 0.27, yBelt: 0.215, wRoof: 0.19, yRoof: 0.335, g: true  }, // A-pillar -> roof peak
    { z:  0.22, wLow: 0.29, yLow: 0.055, wBelt: 0.28, yBelt: 0.225, wRoof: 0.18, yRoof: 0.330, g: true  }, // fastback roofline
    { z:  0.46, wLow: 0.31, yLow: 0.060, wBelt: 0.30, yBelt: 0.235, wRoof: 0.22, yRoof: 0.248, g: false }, // muscular M rear haunches!
    { z:  0.60, wLow: 0.26, yLow: 0.075, wBelt: 0.26, yBelt: 0.225, wRoof: 0.21, yRoof: 0.238, g: false }, // rear trunk / ducktail lip
  ];

  for (let s = 0; s < stations.length - 1; s++) {
    const a = stations[s];
    const c = stations[s + 1];
    const upperCol = (a.g || c.g) ? glassTint : bodyHi;
    // Top roof / hood / rear decklid surface
    quad3([-a.wRoof, a.yRoof, a.z], [ a.wRoof, a.yRoof, a.z], [ c.wRoof, c.yRoof, c.z], [-c.wRoof, c.yRoof, c.z], upperCol);
    // Left & Right upper cabin/shoulder flanks
    quad3([-a.wBelt, a.yBelt, a.z], [-a.wRoof, a.yRoof, a.z], [-c.wRoof, c.yRoof, c.z], [-c.wBelt, c.yBelt, c.z], upperCol);
    quad3([ a.wRoof, a.yRoof, a.z], [ a.wBelt, a.yBelt, a.z], [ c.wBelt, c.yBelt, c.z], [ c.wRoof, c.yRoof, c.z], upperCol);
    // Left & Right lower muscular doors/fenders
    quad3([-a.wLow, a.yLow, a.z], [-a.wBelt, a.yBelt, a.z], [-c.wBelt, c.yBelt, c.z], [-c.wLow, c.yLow, c.z], bodyHi);
    quad3([ a.wBelt, a.yBelt, a.z], [ a.wLow, a.yLow, a.z], [ c.wLow, c.yLow, c.z], [ c.wBelt, c.yBelt, c.z], bodyHi);
  }
  // Front fascia cap & Rear fascia cap
  const f = stations[0];
  quad3([-f.wLow, f.yLow, f.z], [ f.wLow, f.yLow, f.z], [ f.wBelt, f.yBelt, f.z], [-f.wBelt, f.yBelt, f.z], bodyHi);
  const r = stations[stations.length - 1];
  quad3([ r.wLow, r.yLow, r.z], [-r.wLow, r.yLow, r.z], [-r.wBelt, r.yBelt, r.z], [ r.wBelt, r.yBelt, r.z], bodyHi);

  // Iconic BMW Twin-Kidney Front Grille (mode-colored glowing frame!) + Laser Headlights
  addBox(b, -0.052, 0.115, -0.628, 0.085, 0.068, 0.016, 0, modeGlow);
  addBox(b,  0.052, 0.115, -0.628, 0.085, 0.068, 0.016, 0, modeGlow);
  addBox(b, -0.175, 0.145, -0.624, 0.085, 0.022, 0.016, 0.15, headWhite);
  addBox(b,  0.175, 0.145, -0.624, 0.085, 0.022, 0.016, -0.15, headWhite);

  // Iconic BMW L-Shaped Crimson LED Laser Taillights + Carbon M Rear Lip Spoiler + Quad Diffuser!
  addBox(b, -0.175, 0.198, 0.610, 0.125, 0.020, 0.018, 0, tailRed);
  addBox(b, -0.228, 0.214, 0.610, 0.024, 0.038, 0.018, 0, tailRed);
  addBox(b,  0.175, 0.198, 0.610, 0.125, 0.020, 0.018, 0, tailRed);
  addBox(b,  0.228, 0.214, 0.610, 0.024, 0.038, 0.018, 0, tailRed);
  // Subtle full-width red laser rear light bar accent
  addBox(b,  0.0,   0.198, 0.608, 0.22,  0.008, 0.012, 0, [0.95, 0.10, 0.12, 0.85]);
  // Rear M ducktail lip & glowing mode-colored rocker side blades
  addBox(b,  0.0,   0.244, 0.595, 0.43,  0.014, 0.042, 0, bodyHi);
  addBox(b, -0.292, 0.065, 0.02,  0.014, 0.016, 0.68,  0, modeGlow);
  addBox(b,  0.292, 0.065, 0.02,  0.014, 0.016, 0.68,  0, modeGlow);

  // 4 Sculpted 3D Wheels with Luminous Mode-Colored Rim Accents!
  const wheelPos = [
    [-0.275, 0.088, -0.39], [ 0.275, 0.088, -0.39],
    [-0.290, 0.092,  0.39], [ 0.290, 0.092,  0.39],
  ];
  wheelPos.forEach((wp) => {
    const segs = 14;
    const rad = 0.088;
    const radIn = 0.056;
    const sign = wp[0] < 0 ? -1 : 1;
    const wx = wp[0] + sign * 0.015;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const y0 = wp[1] + Math.sin(a0) * rad,   z0 = wp[2] + Math.cos(a0) * rad;
      const y1 = wp[1] + Math.sin(a1) * rad,   z1 = wp[2] + Math.cos(a1) * rad;
      const yi0 = wp[1] + Math.sin(a0) * radIn, zi0 = wp[2] + Math.cos(a0) * radIn;
      const yi1 = wp[1] + Math.sin(a1) * radIn, zi1 = wp[2] + Math.cos(a1) * radIn;
      if (sign > 0) {
        quad3([wx, y0, z0], [wx, y1, z1], [wx, yi1, zi1], [wx, yi0, zi0], darkWheel);
        facet([wx + 0.004, wp[1], wp[2]], [wx + 0.004, yi0, zi0], [wx + 0.004, yi1, zi1], modeGlow);
      } else {
        quad3([wx, y1, z1], [wx, y0, z0], [wx, yi0, zi0], [wx, yi1, zi1], darkWheel);
        facet([wx - 0.004, wp[1], wp[2]], [wx - 0.004, yi1, zi1], [wx - 0.004, yi0, zi0], modeGlow);
      }
    }
  });

  return finish(b);
}

/** Center 3D HUD Monolith Fighter-Jet Brackets flanking giant dead-center Speed & Gear. */
function buildHyperionCenterBrackets() {
  const b = createBuilder(true, true, true);
  const plat = [0.88, 0.92, 0.98, 1.0];
  const fiber = [1.0, 1.0, 1.0, 0.65];
  [-1, 1].forEach((s) => {
    addBox(b, s * 0.58,  0.10, 0.06, 0.022, 0.22, 0.026, s * -0.34, plat);
    addBox(b, s * 0.58, -0.08, 0.06, 0.022, 0.22, 0.026, s *  0.34, plat);
    addBox(b, s * 0.54,  0.01, 0.07, 0.011, 0.26, 0.016, 0, fiber);
  });
  return finish(b);
}

/** Canted 26-deg 3D Fighter-Jet Glass HUD Wing Panel (glass quad + chamfered PBR frame!). */
function buildHyperionWingGlass(halfW, halfH) {
  const b = createBuilder(false, true, false);
  const w = halfW || 0.78;
  const h = halfH || 0.56;
  const i0 = addVert(b, -w, -h, 0, 0, 0, 1, 0, 0, 1, 1, 1, 1);
  const i1 = addVert(b,  w, -h, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1);
  const i2 = addVert(b,  w,  h, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1);
  const i3 = addVert(b, -w,  h, 0, 0, 0, 1, 0, 1, 1, 1, 1, 1);
  addQuad(b, i0, i1, i2, i3);
  return finish(b);
}

function buildHyperionWingFrame(halfW, halfH) {
  const b = createBuilder(true, true, true);
  const w = halfW || 0.76;
  const h = halfH || 0.54;
  const plat = [0.86, 0.90, 0.96, 1.0];
  const fiber = [1.0, 1.0, 1.0, 0.65];
  // Sleek chamfered 45-degree fighter-jet HUD wing accents (matches octagon glass!)
  const ch = 0.16;
  addBox(b, 0,  h + 0.014, 0.02, (w - ch * 0.85) * 2.0, 0.022, 0.042, 0, plat);
  addBox(b, 0, -h - 0.014, 0.02, (w - ch * 0.85) * 2.0, 0.022, 0.042, 0, plat);
  addBox(b, -w - 0.014, 0, 0.02, 0.022, (h - ch * 0.85) * 2.0, 0.040, 0, plat);
  addBox(b,  w + 0.014, 0, 0.02, 0.022, (h - ch * 0.85) * 2.0, 0.040, 0, plat);
  // 4 angled 45-degree corner chamfer blades!
  const diagLen = ch * 1.48;
  addBox(b, -w + ch * 0.42,  h - ch * 0.42, 0.025, diagLen, 0.022, 0.044,  Math.PI * 0.25, plat);
  addBox(b,  w - ch * 0.42,  h - ch * 0.42, 0.025, diagLen, 0.022, 0.044, -Math.PI * 0.25, plat);
  addBox(b, -w + ch * 0.42, -h + ch * 0.42, 0.025, diagLen, 0.022, 0.044, -Math.PI * 0.25, plat);
  addBox(b,  w - ch * 0.42, -h + ch * 0.42, 0.025, diagLen, 0.022, 0.044,  Math.PI * 0.25, plat);
  // Illuminated mode-colored outer top & bottom HUD laser accent lines
  addBox(b, 0,  h + 0.032, 0.036, w * 1.15, 0.010, 0.014, 0, fiber);
  addBox(b, 0, -h - 0.032, 0.036, w * 1.15, 0.010, 0.014, 0, fiber);
  return finish(b);
}

// Both meters on a wing share a pose. Keep separate quads and encode
// the second row in UV.y = 2..3 so the vertex shader can select its reading.
function buildHyperionBarPair(upperY, lowerY, h) {
  const b = createBuilder(false, true, false);
  const w = 0.56;
  [upperY, lowerY].forEach((y, row) => {
    const v = row * 2;
    const i = addVert(b, -w, y-h, 0.035, 0, 0, 1, 0, v);
    addVert(b,  w, y-h, 0.035, 0, 0, 1, 1, v);
    addVert(b,  w, y+h, 0.035, 0, 0, 1, 1, v+1);
    addVert(b, -w, y+h, 0.035, 0, 0, 1, 0, v+1);
    addQuad(b, i, i+1, i+2, i+3);
  });
  return finish(b);
}

/**
 * Complete BMW Monolith Hyperion 3D Geometry Kit (Zero round dials!).
 */
function buildHyperionGeometries(fontMetrics, fitted) {
  const geos = {
    canopyFrame:    buildHyperionCanopyFrame(fitted),
    canopyRpm:      buildHyperionRpmRibbon(fitted),
    canopyLabels:   buildHyperionRpmLabels(fontMetrics, fitted),
    bmwCar:         buildHyperionBmwCar(),
    stageFloor:     buildRoadDeck(),
    centerBrackets: buildHyperionCenterBrackets(),
    leftWingGlass:  buildHyperionWingGlass(0.76, 0.54),
    leftWingFrame:  buildHyperionWingFrame(0.76, 0.54),
    rightWingGlass: buildHyperionWingGlass(0.76, 0.54),
    rightWingFrame: buildHyperionWingFrame(0.76, 0.54),
    powerBars:      buildHyperionBarPair(0, -0.43, 0.036),
    thermalBars:    buildHyperionBarPair(-0.22, -0.47, 0.032),
    gforceDisc:     buildGForceQuad(0.155),
    emblemQuad:     buildGForceQuad(0.16),
    bottomConsole:  buildVisionBottomConsole(),
  };
  return { parts: geos, stats: packStats(geos) };
}

module.exports = {
  createBuilder, addVert, addQuad, finish, packStats,
  buildPodHousing,
  buildDialTicks,
  buildArcRibbon,
  buildNeedle,
  buildMiniPodHousing,
  buildRoadDeck,
  buildCenterBridge,
  buildShiftBar,
  buildDialLabels,
  buildGForceQuad,
  buildM5PodHousing,
  buildM5DialTicks,
  buildM5HubNeedle,
  buildM5MiniPodHousing,
  buildMiniPodNeedle,
  buildMEmblem3D,
  buildDrivelogicBars,
  buildBottomConsoleArc,
  buildVisionWingHousing,
  buildVisionTicks,
  buildVisionSidePod,
  buildVisionTopBlade,
  buildVisionBottomConsole,
  buildHyperionCanopyFrame,
  buildHyperionRpmRibbon,
  buildHyperionBmwCar,
  buildHyperionGeometries,
  buildAllGeometries,
  buildM5Geometries,
  buildVisionGeometries,
};
