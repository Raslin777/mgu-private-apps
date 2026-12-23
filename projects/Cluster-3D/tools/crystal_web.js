'use strict';

// WebGL 1 host for Crystal. The PC tester uses it to draw the exact layers,
// shaders and compressed textures that the car receives. Desktop browsers
// rarely accept ETC2, so the blocks are decoded here first.
const CrystalWeb = (function () {
  const EAC = [[-3,-6,-9,-15,2,5,8,14],[-3,-7,-10,-13,2,6,9,12],[-2,-5,-8,-13,1,4,7,12],[-2,-4,-6,-13,1,3,5,12],
    [-3,-6,-8,-12,2,5,7,11],[-3,-7,-9,-11,2,6,8,10],[-4,-7,-8,-11,3,6,7,10],[-3,-5,-8,-11,2,4,7,10],
    [-2,-6,-8,-10,1,5,7,9],[-2,-5,-8,-10,1,4,7,9],[-2,-4,-8,-10,1,3,7,9],[-2,-5,-7,-10,1,4,6,9],
    [-3,-4,-7,-10,2,3,6,9],[-1,-2,-3,-10,0,1,2,9],[-4,-6,-8,-9,3,5,7,8],[-3,-5,-7,-9,2,4,6,8]];
  const ETC = [[2,8],[5,17],[9,29],[13,42],[18,60],[24,80],[33,106],[47,183]];

  function decode(src, w, h) {
    const out = new Uint8ClampedArray(w * h * 4);
    const c = new Int32Array(6), o = new Int32Array(9);
    for (let y = 0, p = 0; y < h; y += 4) for (let x = 0; x < w; x += 4, p += 16) {
      const base = src[p], mul = src[p + 1] >> 4, table = EAC[src[p + 1] & 15];
      const b0 = src[p + 8], b1 = src[p + 9], b2 = src[p + 10], b3 = src[p + 11];
      const b4 = src[p + 12], b5 = src[p + 13], b6 = src[p + 14], b7 = src[p + 15];
      const diff = b3 & 2, flip = b3 & 1;
      let planar = false;
      for (let k = 0; k < 3; k++) {
        const v = src[p + 8 + k];
        if (!diff) { c[k] = (v >> 4) * 17; c[3 + k] = (v & 15) * 17; continue; }
        let d = v & 7; if (d > 3) d -= 8;
        let q = (v >> 3) + d;
        if (q < 0 || q > 31) {
          if (k < 2) throw new Error('Unexpected ETC2 mode');
          planar = true; q &= 31;
        }
        const a = v >> 3;
        c[k] = (a << 3) | (a >> 2); c[3 + k] = (q << 3) | (q >> 2);
      }
      if (planar) {
        const six = v => (v << 2) | (v >> 4), seven = v => (v << 1) | (v >> 6);
        o[0] = six(b0 >> 1 & 63); o[1] = seven((b0 & 1) << 6 | (b1 >> 1 & 63)); o[2] = six((b1 & 1) << 5 | (b2 >> 3 & 3) << 3 | (b2 & 3) << 1 | b3 >> 7);
        o[3] = six((b3 >> 2 & 31) << 1 | (b3 & 1)); o[4] = seven(b4 >> 1); o[5] = six((b4 & 1) << 5 | b5 >> 3);
        o[6] = six((b5 & 7) << 3 | b6 >> 5); o[7] = seven((b6 & 31) << 2 | b7 >> 6); o[8] = six(b7 & 63);
      }
      const msb = b4 << 8 | b5, lsb = b6 << 8 | b7;
      // 48 alpha bits, three per pixel, first pixel on top.
      const hi = src[p + 2] << 16 | src[p + 3] << 8 | src[p + 4], lo = src[p + 5] << 16 | src[p + 6] << 8 | src[p + 7];
      for (let i = 0; i < 16; i++) {
        const px = i >> 2, py = i & 3, at = ((y + py) * w + x + px) * 4;
        if (planar) for (let k = 0; k < 3; k++) out[at + k] = (px * (o[3 + k] - o[k]) + py * (o[6 + k] - o[k]) + 4 * o[k] + 2) >> 2;
        else {
          const s = (flip ? py : px) > 1 ? 1 : 0, t = ETC[b3 >> (s ? 2 : 5) & 7];
          const m = t[lsb >> i & 1] * (msb >> i & 1 ? -1 : 1);
          for (let k = 0; k < 3; k++) out[at + k] = c[s * 3 + k] + m;
        }
        out[at + 3] = base + table[(i < 8 ? hi >> (21 - 3 * i) : lo >> (45 - 3 * i)) & 7] * mul;
      }
    }
    return new Uint8Array(out.buffer);
  }

  const VS = `attribute vec2 a_pos; varying vec2 v_uv; uniform vec4 u_rect; uniform vec2 u_panel;
    void main() { v_uv = a_pos; vec2 px = u_rect.xy + a_pos * u_rect.zw;
    gl_Position = vec4(px.x / u_panel.x * 2.0 - 1.0, 1.0 - px.y / u_panel.y * 2.0, 0.0, 1.0); }`;

  // assets: base, keysA, keysB, stones (ETC2), artMph, artKmh, font (R8), metrics
  function create(gl, shaders, assets, layoutLine, W, H) {
    const compile = (type, text) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, text.replace(/^\s*#version\s+100\s*\n/, ''));
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const programs = {};
    Object.keys(shaders).filter(k => k.indexOf('CRYSTAL_') === 0).forEach(k => {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, shaders[k]));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      programs[k] = { p: p, at: {}, pos: gl.getAttribLocation(p, 'a_pos') };
    });
    const texture = (data, w, h, format, filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, format, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    const m = assets.metrics, tex = {};
    ['base', 'keysA', 'keysB', 'stones'].forEach(k => { tex[k] = texture(decode(assets[k], 1920, 720), 1920, 720, gl.RGBA, gl.NEAREST); });
    tex.mph = texture(assets.artMph, Crystal.ART[0], Crystal.ART[1], gl.LUMINANCE, gl.NEAREST);
    tex.kmh = texture(assets.artKmh, Crystal.ART[0], Crystal.ART[1], gl.LUMINANCE, gl.NEAREST);
    tex.font = texture(assets.font, m.cols * m.cellW, m.rows * m.cellH, gl.LUMINANCE, gl.LINEAR);
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);

    function where(prog, name) {
      if (!(name in prog.at)) prog.at[name] = gl.getUniformLocation(prog.p, name);
      return prog.at[name];
    }
    function draw(key, box, textures, uniforms) {
      const prog = programs[key];
      gl.useProgram(prog.p);
      gl.uniform4f(where(prog, 'u_rect'), box[0], box[1], box[2], box[3]);
      gl.uniform2f(where(prog, 'u_panel'), W, H);
      gl.uniform2f(where(prog, 'u_size'), box[2], box[3]);
      Object.keys(textures).forEach((name, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, textures[name]);
        gl.uniform1i(where(prog, 'u_' + name), i);
      });
      Object.keys(uniforms).forEach(name => {
        const v = uniforms[name], loc = where(prog, 'u_' + name);
        if (loc) gl[v.length > 4 ? 'uniform4fv' : 'uniform' + v.length + 'fv'](loc, v);
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(prog.pos);
      gl.vertexAttribPointer(prog.pos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disableVertexAttribArray(prog.pos);
    }

    return function (frame, km, fit) {
      const inset = Math.round((H - 646) / 2);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      const lay = {};
      Object.keys(Crystal.layout).forEach(key => {
        const l = Crystal.layout[key], parts = frame.text[key];
        if (parts.some(part => part.text)) lay[key] = layoutLine(parts, m, l.box[2] / l.box[3], l.align, l.tracking, l.scale2, true);
      });
      Crystal.quads.forEach(q => {
        if (frame.visible[q[0]] === false) return;
        let box = q[2] || frame.boxes[q[0]] || [0, 0, W, H];
        if (q[0] === 'stripes') box = [Crystal.stripesX(lay.mode.centres)].concat(box.slice(1));
        box = Crystal.place(q[0], box, fit);
        if (q[3]) box[1] += inset;
        const textures = {}, uniforms = {};
        Object.keys(q[4]).forEach(name => { textures[name] = q[4][name] === 'art' ? tex[km ? 'kmh' : 'mph'] : tex[q[4][name]]; });
        q[5].forEach(name => { uniforms[name] = frame.quads[q[0]][name]; });
        draw(q[1], box, textures, uniforms);
      });
      Object.keys(lay).forEach(key => {
        const l = Crystal.layout[key], box = Crystal.place(key, l.box, fit);
        box[1] += inset;
        draw('CRYSTAL_TEXT', box, { font: tex.font }, {
          font_cells: [m.cols, m.cellW / m.cellH, m.rows, (2 * m.spread * box[3]) / m.cellH],
          text: lay[key].codes, x: lay[key].centres, scale2: [l.scale2, l.line],
          color: frame.ink(key, false), color2: frame.ink(key, true),
        });
      });
    };
  }
  return { create: create, decode: decode };
})();
if (typeof module !== 'undefined') module.exports = CrystalWeb;
