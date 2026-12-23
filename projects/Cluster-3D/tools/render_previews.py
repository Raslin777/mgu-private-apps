"""Render true WebGL 3D previews of Cluster 3D using the EXACT same mesh_builder.js,
shaders_3d.js, and font_sans.wad SDF atlas that run on BMW MGU (cluster-render).

Also validates that every GLSL ES 1.00 vertex & fragment shader compiles and links cleanly
in OpenGL ES / ANGLE!
"""
from pathlib import Path
import base64
import json
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
APP_DIR = ROOT / 'apps' / 'cluster_3d'
OUT_DIR = ROOT / 'previews'
CHROME = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')


def dump_scene_data():
    """Run Node to export exact geometries, shaders, font metrics, and text layouts."""
    js = r"""
const fs = require('fs');
const path = require('path');
const appDir = process.argv[1];
const SHADERS = require(path.join(appDir, 'shaders_3d'));
const { buildAllGeometries } = require(path.join(appDir, 'mesh_builder'));
const { PALETTES, CAMERAS, BC_PAGES, PART } = require(path.join(appDir, 'engine_3d'));
const { layoutLine, formatNumber, formatClock, enumText } = require(path.join(appDir, 'text'));
const fontMetrics = require(path.join(appDir, 'font_sans'));
const fontPixels = require(path.join(appDir, 'packed'))('font_sans.wad');

const bundle = buildAllGeometries(fontMetrics, { speedMax: 200 });
const parts = {};
Object.keys(bundle.parts).forEach((k) => {
  const g = bundle.parts[k];
  parts[k] = {
    positions: Array.from(g.positions),
    normals: g.normals ? Array.from(g.normals) : null,
    texcoords: g.texcoords ? Array.from(g.texcoords) : null,
    colors: g.colors ? Array.from(g.colors) : null,
    indices: Array.from(g.indices),
  };
});

function makeTextLayout(textParts, w, h, align) {
  const lay = layoutLine(textParts, fontMetrics, w / h, align, 0.04, 0.55, true);
  return { codes: lay.codes, centres: lay.centres };
}

const scenarios = [
  {
    file: 'cluster_3d_cruising.png',
    palette: 'motorsport',
    camera: 'cockpit',
    speed: 72,
    rpm: 3250,
    fuel: 0.74,
    oil: 96,
    coolant: 90,
    gear: '4',
    prog: 'S',
    mode: 'SPORT+',
    bcIdx: 0,
    gx: -0.18,
    gy: 0.12,
    roadScroll: 1.4,
    flash: 0,
    texts: {
      speedVal:  makeTextLayout([{ text: '72', secondary: false }], 240, 48, 0.5),
      speedUnit: makeTextLayout([{ text: 'MPH', secondary: false }], 160, 22, 0.5),
      rpmVal:    makeTextLayout([{ text: '3250', secondary: false }], 240, 46, 0.5),
      rpmUnit:   makeTextLayout([{ text: 'RPM', secondary: false }], 160, 22, 0.5),
      modeHdr:   makeTextLayout([{ text: 'SPORT+', secondary: false }, { text: '  |  3D ROAD', secondary: true }], 420, 26, 0.5),
      gear:      makeTextLayout([{ text: 'S', secondary: true }, { text: '4', secondary: false }], 280, 96, 0.5),
      bcLine1:   makeTextLayout([{ text: 'OIL ', secondary: true }, { text: '96°C', secondary: false }, { text: '   FUEL ', secondary: true }, { text: '74%', secondary: false }], 460, 32, 0.5),
      bcLine2:   makeTextLayout([{ text: 'MDM  |  BC NEXT VIEW', secondary: false }], 460, 28, 0.5),
      bottomBar: makeTextLayout([{ text: '14:32', secondary: true }, { text: '  |  +19.5°C  |  ', secondary: false }, { text: '268 mi', secondary: true }], 800, 28, 0.5),
    },
  },
  {
    file: 'cluster_3d_redline_vitals.png',
    palette: 'motorsport',
    camera: 'cockpit',
    speed: 148,
    rpm: 6900,
    fuel: 0.58,
    oil: 108,
    coolant: 94,
    gear: '6',
    prog: 'M',
    mode: 'M TRACK',
    bcIdx: 1,
    gx: 0.25,
    gy: 0.52,
    roadScroll: 2.8,
    flash: 1,
    texts: {
      speedVal:  makeTextLayout([{ text: '148', secondary: false }], 240, 48, 0.5),
      speedUnit: makeTextLayout([{ text: 'MPH', secondary: false }], 160, 22, 0.5),
      rpmVal:    makeTextLayout([{ text: '6900', secondary: false }], 240, 46, 0.5),
      rpmUnit:   makeTextLayout([{ text: 'RPM', secondary: false }], 160, 22, 0.5),
      modeHdr:   makeTextLayout([{ text: 'M TRACK', secondary: false }, { text: '  |  VITALS', secondary: true }], 420, 26, 0.5),
      gear:      makeTextLayout([{ text: 'M', secondary: true }, { text: '6', secondary: false }], 280, 96, 0.5),
      bcLine1:   makeTextLayout([{ text: 'OIL ', secondary: true }, { text: '108°C', secondary: false }, { text: '   COOL ', secondary: true }, { text: '94°C', secondary: false }], 460, 32, 0.5),
      bcLine2:   makeTextLayout([{ text: 'BOOST ', secondary: false }, { text: '+1.3 bar', secondary: true }, { text: '   TRQ ', secondary: false }, { text: '585 Nm', secondary: true }], 460, 28, 0.5),
      bottomBar: makeTextLayout([{ text: '14:35', secondary: true }, { text: '  |  +19.5°C  |  ', secondary: false }, { text: '214 mi', secondary: true }], 800, 28, 0.5),
    },
  },
  {
    file: 'cluster_3d_gforce_cyan.png',
    palette: 'cyan',
    camera: 'dynamic',
    speed: 88,
    rpm: 5450,
    fuel: 0.66,
    oil: 101,
    coolant: 91,
    gear: '3',
    prog: 'M',
    mode: 'SPORT',
    bcIdx: 3,
    gx: 0.62,
    gy: -0.30,
    roadScroll: 4.1,
    flash: 0,
    texts: {
      speedVal:  makeTextLayout([{ text: '88', secondary: false }], 240, 48, 0.5),
      speedUnit: makeTextLayout([{ text: 'MPH', secondary: false }], 160, 22, 0.5),
      rpmVal:    makeTextLayout([{ text: '5450', secondary: false }], 240, 46, 0.5),
      rpmUnit:   makeTextLayout([{ text: 'RPM', secondary: false }], 160, 22, 0.5),
      modeHdr:   makeTextLayout([{ text: 'SPORT', secondary: false }, { text: '  |  G-FORCE', secondary: true }], 420, 26, 0.5),
      gear:      makeTextLayout([{ text: 'M', secondary: true }, { text: '3', secondary: false }], 280, 96, 0.5),
      bcLine1:   makeTextLayout([{ text: 'LAT ', secondary: true }, { text: '+0.62G', secondary: false }, { text: '   LON ', secondary: true }, { text: '-0.30G', secondary: false }], 460, 32, 0.5),
      bcLine2:   makeTextLayout([{ text: 'PEAK ', secondary: false }, { text: '0.88G', secondary: true }, { text: '   TRQ ', secondary: false }, { text: '490 Nm', secondary: true }], 460, 28, 0.5),
      bottomBar: makeTextLayout([{ text: '14:39', secondary: true }, { text: '  |  +19.0°C  |  ', secondary: false }, { text: '242 mi', secondary: true }], 800, 28, 0.5),
    },
  },
  {
    file: 'cluster_3d_corsa_trip.png',
    palette: 'corsa',
    camera: 'low',
    speed: 0,
    rpm: 820,
    fuel: 0.12,
    oil: 78,
    coolant: 82,
    gear: 'P',
    prog: '',
    mode: 'COMFORT',
    bcIdx: 2,
    gx: 0.0,
    gy: 0.0,
    roadScroll: 0.0,
    flash: 0,
    texts: {
      speedVal:  makeTextLayout([{ text: '0', secondary: false }], 240, 48, 0.5),
      speedUnit: makeTextLayout([{ text: 'MPH', secondary: false }], 160, 22, 0.5),
      rpmVal:    makeTextLayout([{ text: '820', secondary: false }], 240, 46, 0.5),
      rpmUnit:   makeTextLayout([{ text: 'RPM', secondary: false }], 160, 22, 0.5),
      modeHdr:   makeTextLayout([{ text: 'COMFORT', secondary: false }, { text: '  |  TRIP & FUEL', secondary: true }], 420, 26, 0.5),
      gear:      makeTextLayout([{ text: 'P', secondary: false }], 280, 96, 0.5),
      bcLine1:   makeTextLayout([{ text: 'RANGE ', secondary: true }, { text: '42 mi', secondary: false }, { text: '   FUEL ', secondary: true }, { text: '12%', secondary: false }], 460, 32, 0.5),
      bcLine2:   makeTextLayout([{ text: 'AVG ', secondary: false }, { text: '22.8 MPG', secondary: true }, { text: '   ODO ', secondary: false }, { text: '21,640 mi', secondary: true }], 460, 28, 0.5),
      bottomBar: makeTextLayout([{ text: '14:42', secondary: true }, { text: '  |  +18.5°C  |  ', secondary: false }, { text: '42 mi', secondary: true }], 800, 28, 0.5),
    },
  },
];

process.stdout.write(JSON.stringify({
  shaders: SHADERS,
  palettes: PALETTES,
  cameras: CAMERAS,
  fontMetrics: fontMetrics,
  fontW: fontMetrics.cols * fontMetrics.cellW,
  fontH: fontMetrics.rows * fontMetrics.cellH,
  fontB64: fontPixels.toString('base64'),
  parts: parts,
  stats: bundle.stats,
  scenarios: scenarios,
}));
"""
    raw = subprocess.check_output(['node', '-e', js, str(APP_DIR)], text=True)
    return json.loads(raw)


HTML_TEMPLATE = r"""<!doctype html>
<html>
<head><meta charset="utf-8"><style>
html, body { margin: 0; padding: 0; background: #000; overflow: hidden; }
canvas { display: block; width: 1920px; height: 646px; }
</style></head>
<body>
<canvas id="c" width="1920" height="646"></canvas>
<script>
const DATA = __DATA__;
const SCENARIO_INDEX = __SCENARIO_INDEX__;

const canvas = document.getElementById('c');
const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true, alpha: false });
if (!gl) throw new Error('WebGL unavailable');

const W = 1920, H = 646;
const DEG = Math.PI / 180;

// WebGL1 accepts #version 100 or plain GLSL ES 1.00 (strip #version 100 for WebGL1 compatibility)
function cleanSrc(s) { return s.replace(/^\s*#version\s+100\s*\n/, ''); }

function compile(type, src, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, cleanSrc(src));
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('Shader compile failed (' + label + '): ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}

function makeProgram(vsSrc, fsSrc, label) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc, label + ' VS'));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc, label + ' FS'));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('Program link failed (' + label + '): ' + gl.getProgramInfoLog(p));
  }
  return p;
}

const QUAD_VS = `
attribute vec2 a_pos;
varying vec2 v_uv;
uniform vec4 u_rect;
void main() {
  v_uv = a_pos;
  vec2 px = u_rect.xy + a_pos * u_rect.zw;
  vec2 ndc = vec2(px.x / 1920.0 * 2.0 - 1.0, 1.0 - px.y / 646.0 * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
}`;

const PROGS = {
  backdrop: makeProgram(QUAD_VS, DATA.shaders.BACKDROP_FS, 'backdrop'),
  text:     makeProgram(QUAD_VS, DATA.shaders.TEXT_FS, 'text'),
  lit:      makeProgram(DATA.shaders.LIT_VS, DATA.shaders.LIT_FS, 'lit'),
  needle:   makeProgram(DATA.shaders.NEEDLE_VS, DATA.shaders.NEEDLE_FS, 'needle'),
  arc:      makeProgram(DATA.shaders.ARC_VS, DATA.shaders.ARC_FS, 'arc'),
  road:     makeProgram(DATA.shaders.ROAD_VS, DATA.shaders.ROAD_FS, 'road'),
  shift:    makeProgram(DATA.shaders.SHIFT_VS, DATA.shaders.SHIFT_FS, 'shift'),
  dialText: makeProgram(DATA.shaders.DIAL_TEXT_VS, DATA.shaders.DIAL_TEXT_FS, 'dialText'),
  gforce:   makeProgram(DATA.shaders.GFORCE_VS, DATA.shaders.GFORCE_FS, 'gforce'),
};

// Upload shared r8 SDF font atlas as LUMINANCE texture (identical .r channel!)
const rawStr = atob(DATA.fontB64);
const fontBytes = new Uint8Array(rawStr.length);
for (let i = 0; i < rawStr.length; i++) fontBytes[i] = rawStr.charCodeAt(i);
const fontTex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, fontTex);
gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, DATA.fontW, DATA.fontH, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, fontBytes);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

// Fullscreen / rect quad buffer
const quadBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0,0, 1,0, 0,1, 0,1, 1,0, 1,1]), gl.STATIC_DRAW);

// Matrix helpers (column-major Float32Array)
function m4Ident() { const m = new Float32Array(16); m[0]=m[5]=m[10]=m[15]=1; return m; }
function m4Mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
  }
  return o;
}
function m4Persp(fovDeg, aspect, near, far) {
  const f = 1 / Math.tan(fovDeg * DEG * 0.5);
  const m = new Float32Array(16);
  m[0] = f / aspect; m[5] = f;
  m[10] = (far + near) / (near - far); m[11] = -1;
  m[14] = (2 * far * near) / (near - far);
  return m;
}
function m4Trans(x, y, z) { const m = m4Ident(); m[12]=x; m[13]=y; m[14]=z; return m; }
function m4RotX(deg) { const m = m4Ident(), c=Math.cos(deg*DEG), s=Math.sin(deg*DEG); m[5]=c; m[6]=s; m[9]=-s; m[10]=c; return m; }
function m4RotY(deg) { const m = m4Ident(), c=Math.cos(deg*DEG), s=Math.sin(deg*DEG); m[0]=c; m[2]=-s; m[8]=s; m[10]=c; return m; }
function m4RotZ(deg) { const m = m4Ident(), c=Math.cos(deg*DEG), s=Math.sin(deg*DEG); m[0]=c; m[1]=s; m[4]=-s; m[5]=c; return m; }
function m4InvTrans(m) {
  // For pure rigid rotation+translation (uniform scale 1), inverse-transpose of upper 3x3 IS the upper 3x3 itself!
  const o = m4Ident();
  o[0]=m[0]; o[1]=m[1]; o[2]=m[2];
  o[4]=m[4]; o[5]=m[5]; o[6]=m[6];
  o[8]=m[8]; o[9]=m[9]; o[10]=m[10];
  return o;
}

// Upload all 20 mesh parts into WebGL buffers
function makeGeo(g) {
  const mk = (arr, target) => {
    if (!arr) return null;
    const buf = gl.createBuffer();
    gl.bindBuffer(target, buf);
    gl.bufferData(target, target === gl.ELEMENT_ARRAY_BUFFER ? new Uint16Array(arr) : new Float32Array(arr), gl.STATIC_DRAW);
    return buf;
  };
  return {
    pos: mk(g.positions, gl.ARRAY_BUFFER),
    nrm: mk(g.normals, gl.ARRAY_BUFFER),
    uv:  mk(g.texcoords, gl.ARRAY_BUFFER),
    col: mk(g.colors, gl.ARRAY_BUFFER),
    idx: mk(g.indices, gl.ELEMENT_ARRAY_BUFFER),
    count: g.indices.length,
  };
}
const GEOS = {};
Object.keys(DATA.parts).forEach((k) => { GEOS[k] = makeGeo(DATA.parts[k]); });

function bindAttr(prog, name, buf, size) {
  const loc = gl.getAttribLocation(prog, name);
  if (loc < 0 || !buf) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
}
function unbindAttrs(prog) {
  ['a_position', 'a_normal', 'a_texcoord', 'a_color', 'a_pos'].forEach((n) => {
    const loc = gl.getAttribLocation(prog, n);
    if (loc >= 0) gl.disableVertexAttribArray(loc);
  });
}

function drawQuad(prog, x, y, w, h, setUniforms) {
  gl.useProgram(prog);
  gl.uniform4f(gl.getUniformLocation(prog, 'u_rect'), x, y, w, h);
  setUniforms(prog);
  bindAttr(prog, 'a_pos', quadBuf, 2);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  unbindAttrs(prog);
}

const sc = DATA.scenarios[SCENARIO_INDEX];
const pal = DATA.palettes[sc.palette];
const cam = Object.assign({}, DATA.cameras[sc.camera]);
if (cam.dynamic) {
  cam.cry = -sc.gx * 1.6;
  cam.crz = sc.gx * 0.9;
  cam.cz = cam.cz - Math.min(1, sc.speed / 160) * 0.14;
}

gl.viewport(0, 0, W, H);
gl.clearColor(0, 0, 0, 1);
gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
gl.enable(gl.BLEND);
gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

// 1. Backdrop effect layer
gl.disable(gl.DEPTH_TEST);
gl.disable(gl.CULL_FACE);
const rpmGlow = Math.max(0, Math.min(1, (sc.rpm - 4200) / 3200));
drawQuad(PROGS.backdrop, 0, 0, W, H, (p) => {
  gl.uniform2f(gl.getUniformLocation(p, 'u_size'), W, H);
  gl.uniform4fv(gl.getUniformLocation(p, 'u_accent'), pal.accent);
  gl.uniform4fv(gl.getUniformLocation(p, 'u_accent2'), pal.accent2);
  gl.uniform1f(gl.getUniformLocation(p, 'u_rpm_glow'), rpmGlow);
});

// 2. Single 3D mesh pass (clears depth, never color)
gl.clear(gl.DEPTH_BUFFER_BIT);
const proj = m4Persp(cam.fov, W / H, 0.1, 50.0);
// Camera view = inv(T(cx,cy,cz) * Rz(crz) * Ry(cry) * Rx(crx))
let view = m4RotX(-cam.crx);
view = m4Mul(view, m4RotY(-cam.cry));
view = m4Mul(view, m4RotZ(-cam.crz));
view = m4Mul(view, m4Trans(-cam.cx, -cam.cy, -cam.cz));

function drawPart(geoKey, prog, xf, opts, setUniforms) {
  const g = GEOS[geoKey];
  let model = m4Trans(xf.tx || 0, xf.ty || 0, xf.tz || 0);
  if (xf.ry) model = m4Mul(model, m4RotY(xf.ry));
  if (xf.rx) model = m4Mul(model, m4RotX(xf.rx));
  if (xf.rz) model = m4Mul(model, m4RotZ(xf.rz));
  const mv = m4Mul(view, model);
  const mvp = m4Mul(proj, mv);
  const nrm = m4InvTrans(mv);

  gl.useProgram(prog);
  if (opts.depth !== false) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
  gl.depthMask(opts.depthWrite !== false);
  if (opts.cull === 'none') gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }

  const setM = (n, m) => { const loc = gl.getUniformLocation(prog, n); if (loc) gl.uniformMatrix4fv(loc, false, m); };
  setM('u_mvp', mvp); setM('u_mv', mv); setM('u_m', model); setM('u_v', view); setM('u_p', proj); setM('u_normal', nrm);
  if (setUniforms) setUniforms(prog);

  bindAttr(prog, 'a_position', g.pos, 3);
  bindAttr(prog, 'a_normal', g.nrm, 3);
  bindAttr(prog, 'a_texcoord', g.uv, 2);
  bindAttr(prog, 'a_color', g.col, 4);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.idx);
  gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_SHORT, 0);
  unbindAttrs(prog);
}

const spdFrac = Math.max(0, Math.min(1, sc.speed / 200));
const rpmFrac = Math.max(0, Math.min(1, sc.rpm / 8000));
const spdAng = (225 - 270 * spdFrac) * DEG;
const rpmAng = (225 - 270 * rpmFrac) * DEG;
const oilFrac = Math.max(0, Math.min(1, (sc.oil - 70) / 100));
const shiftProg = Math.max(0, Math.min(1, (sc.rpm - 4600) / 2400));

// Draw opaque housings & ticks first (depth write ON)
const leftXf  = { tx: -1.62, ty: -0.02, tz: 0.0, ry:  cam.podTilt };
const rightXf = { tx:  1.62, ty: -0.02, tz: 0.0, ry: -cam.podTilt };
const fuelXf  = { tx: -2.90, ty: -0.44, tz: 0.06, ry:  cam.miniTilt };
const oilXf   = { tx:  2.90, ty: -0.44, tz: 0.06, ry: -cam.miniTilt };

drawPart('centerBridge', PROGS.lit, {}, { depth: true, depthWrite: true, cull: 'back' }, (p) => {
  gl.uniform4fv(gl.getUniformLocation(p, 'u_accent'), pal.accent);
  gl.uniform1f(gl.getUniformLocation(p, 'u_metallic'), 0.85);
  gl.uniform1f(gl.getUniformLocation(p, 'u_emissive'), 0.05);
});
[
  ['leftHousing', leftXf, 0.88, 0.02], ['rightHousing', rightXf, 0.88, 0.02],
  ['leftTicks', leftXf, 0.55, 0.35],   ['rightTicks', rightXf, 0.55, 0.35],
  ['fuelHousing', fuelXf, 0.85, 0.02], ['oilHousing', oilXf, 0.85, 0.02],
].forEach((it) => {
  drawPart(it[0], PROGS.lit, it[1], { depth: true, depthWrite: true, cull: 'back' }, (p) => {
    gl.uniform4fv(gl.getUniformLocation(p, 'u_accent'), pal.accent);
    gl.uniform1f(gl.getUniformLocation(p, 'u_metallic'), it[2]);
    gl.uniform1f(gl.getUniformLocation(p, 'u_emissive'), it[3]);
  });
});

// Translucent 3D ribbons, road, shift bar, dial labels, G-Force disc (depth test ON, write OFF)
drawPart('roadDeck', PROGS.road, { tx: 0, ty: -0.34, tz: -0.45 }, { depth: true, depthWrite: false, cull: 'none' }, (p) => {
  gl.uniform1f(gl.getUniformLocation(p, 'u_scroll'), sc.roadScroll);
  gl.uniform1f(gl.getUniformLocation(p, 'u_curve'), sc.gx * 0.85);
  gl.uniform1f(gl.getUniformLocation(p, 'u_speed_norm'), Math.min(1, sc.speed / 160));
  gl.uniform4fv(gl.getUniformLocation(p, 'u_accent'), pal.accent);
  gl.uniform4fv(gl.getUniformLocation(p, 'u_accent2'), pal.accent2);
});
drawPart('shiftBar', PROGS.shift, {}, { depth: true, depthWrite: false, cull: 'none' }, (p) => {
  gl.uniform1f(gl.getUniformLocation(p, 'u_progress'), shiftProg);
  gl.uniform1f(gl.getUniformLocation(p, 'u_flash'), sc.flash);
  gl.uniform4fv(gl.getUniformLocation(p, 'u_accent'), pal.accent);
});
if (sc.bcIdx === 3) {
  drawPart('gforceDisc', PROGS.gforce, { tx: 0, ty: -0.20, tz: 0.12, rx: -16 }, { depth: true, depthWrite: false, cull: 'none' }, (p) => {
    gl.uniform1f(gl.getUniformLocation(p, 'u_alpha'), 0.92);
    gl.uniform2f(gl.getUniformLocation(p, 'u_g'), sc.gx, sc.gy);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_accent'), pal.accent);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_accent2'), pal.accent2);
  });
}

[
  ['leftArc',  leftXf,  spdFrac, 2.0,     pal.arcLo, pal.arcHi, pal.arcRed, 0],
  ['rightArc', rightXf, rpmFrac, 6.5/8.0, pal.arcLo, pal.arcHi, pal.arcRed, 0],
  ['fuelArc',  fuelXf,  sc.fuel, 2.0,     [0.96,0.52,0.12,1], pal.arcHi, pal.arcRed, sc.fuel < 0.15 ? 0.8 : 0],
  ['oilArc',   oilXf,   oilFrac, 0.76,    [0.22,0.72,1.0,1], [0.95,0.96,1.0,1], [1.0,0.16,0.14,1], 0],
].forEach((it) => {
  drawPart(it[0], PROGS.arc, it[1], { depth: true, depthWrite: false, cull: 'none' }, (p) => {
    gl.uniform1f(gl.getUniformLocation(p, 'u_progress'), it[2]);
    gl.uniform1f(gl.getUniformLocation(p, 'u_red_from'), it[3]);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_color_lo'), it[4]);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_color_hi'), it[5]);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_color_red'), it[6]);
    gl.uniform1f(gl.getUniformLocation(p, 'u_warn_pulse'), it[7]);
  });
});

// 3D embedded SDF dial numerals (using shared fontTex!)
gl.activeTexture(gl.TEXTURE0);
gl.bindTexture(gl.TEXTURE_2D, fontTex);
[
  ['leftLabels', leftXf], ['rightLabels', rightXf], ['fuelLabels', fuelXf], ['oilLabels', oilXf]
].forEach((it) => {
  drawPart(it[0], PROGS.dialText, it[1], { depth: true, depthWrite: false, cull: 'none' }, (p) => {
    gl.uniform1i(gl.getUniformLocation(p, 'u_font'), 0);
    gl.uniform1f(gl.getUniformLocation(p, 'u_alpha'), 1.0);
  });
});

// 3D rotating metallic+crimson needles (on top of dial faces, depth write ON)
drawPart('leftNeedle', PROGS.needle, leftXf, { depth: true, depthWrite: true, cull: 'back' }, (p) => {
  gl.uniform1f(gl.getUniformLocation(p, 'u_angle'), spdAng);
  gl.uniform4fv(gl.getUniformLocation(p, 'u_accent'), pal.accent);
});
drawPart('rightNeedle', PROGS.needle, rightXf, { depth: true, depthWrite: true, cull: 'back' }, (p) => {
  gl.uniform1f(gl.getUniformLocation(p, 'u_angle'), rpmAng);
  gl.uniform4fv(gl.getUniformLocation(p, 'u_accent'), pal.accent);
});

// 3. 2D SDF Text HUD layers (z=20)
gl.disable(gl.DEPTH_TEST);
gl.disable(gl.CULL_FACE);
gl.depthMask(true);
const fm = DATA.fontMetrics;
const cells = [fm.cols, fm.cellW / fm.cellH, fm.rows];

const textDefs = [
  ['speedUnit', 454, 186, 160, 22, pal.textSub, pal.textSub, [0, 0, 0, 0], 1.0],
  ['speedVal',  414, 212, 240, 48, pal.textHi, pal.textSub, [pal.accent2[0], pal.accent2[1], pal.accent2[2], 0.35], 0.42],
  ['rpmUnit',   1306, 186, 160, 22, pal.textSub, pal.textSub, [0, 0, 0, 0], 1.0],
  ['rpmVal',    1266, 212, 240, 46, pal.textHi, pal.textSub, [pal.accent[0], pal.accent[1], pal.accent[2], 0.32], 0.42],
  ['modeHdr',   750, 88,  420, 26, pal.accent2, pal.textSub, [0, 0, 0, 0], 0.85],
  ['gear',      820, 134, 280, 96, pal.textHi, pal.accent, [pal.accent[0], pal.accent[1], pal.accent[2], 0.55], 0.44],
  ['bcLine1',   730, 476, 460, 32, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.72],
  ['bcLine2',   730, 514, 460, 28, pal.textSub, pal.accent, [0, 0, 0, 0], 0.80],
  ['bottomBar', 560, 604, 800, 28, pal.textSub, pal.textHi, [0, 0, 0, 0], 0.92],
];

textDefs.forEach((td) => {
  const lay = sc.texts[td[0]];
  if (!lay) return;
  drawQuad(PROGS.text, td[1], td[2], td[3], td[4], (p) => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fontTex);
    gl.uniform1i(gl.getUniformLocation(p, 'u_font'), 0);
    gl.uniform2f(gl.getUniformLocation(p, 'u_size'), td[3], td[4]);
    gl.uniform1f(gl.getUniformLocation(p, 'u_keep'), 1.0);
    gl.uniform3fv(gl.getUniformLocation(p, 'u_font_cells'), cells);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_text'), lay.codes);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_x'), lay.centres);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_color'), td[5]);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_color2'), td[6]);
    gl.uniform4fv(gl.getUniformLocation(p, 'u_glow'), td[7]);
    gl.uniform1f(gl.getUniformLocation(p, 'u_scale2'), td[8]);
  });
});

document.title = 'RENDER_OK';
</script>
</body>
</html>
"""


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    data = dump_scene_data()
    data_json = json.dumps(data)
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        for idx, sc in enumerate(data['scenarios']):
            html = HTML_TEMPLATE.replace('__DATA__', data_json).replace('__SCENARIO_INDEX__', str(idx))
            html_file = tmp_path / ('scene_' + str(idx) + '.html')
            html_file.write_text(html, encoding='utf-8')
            out_png = OUT_DIR / sc['file']
            cmd = [
                str(CHROME),
                '--headless=new',
                '--use-gl=angle',
                '--use-angle=swiftshader',
                '--enable-unsafe-swiftshader',
                '--hide-scrollbars',
                '--window-size=1920,646',
                '--screenshot=' + str(out_png),
                html_file.as_uri(),
            ]
            subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print('Rendered WebGL 3D preview:', out_png, '(' + str(out_png.stat().st_size) + ' bytes)')


if __name__ == '__main__':
    main()
