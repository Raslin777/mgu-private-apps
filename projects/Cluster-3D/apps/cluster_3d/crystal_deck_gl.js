'use strict';

// Crystal Deck shaders. The glass is path traced offline (tools/crystal_deck).
// One picture holds the scene with every gauge dark, and an atlas holds where
// each gauge's light lands. Each gauge is a small shader over its own area.
//
// Keep every shader short and free of loops. The instrument cluster compiles
// them inside its render loop, and its watchdog restarts the cluster and the
// HUD when that loop stalls. The tests hold them to that.
const PLATE =
  `precision highp float;
varying vec2 v_uv;
uniform sampler2D u_plate;
uniform vec4 u_rect;
uniform vec2 u_fit;
vec2 scene() {
  vec2 p = u_rect.xy + v_uv * u_rect.zw;
  return vec2(p.x, (p.y - u_fit.x) / u_fit.y);
}
vec3 plate(vec2 p) {
  vec4 c = texture2D(u_plate, p / vec2(1920.0, 648.0));
  vec2 k = (c.rg - 0.50196) * 0.6;
  float t = c.a - k.y;
  return clamp(vec3(t + k.x, c.a + k.y, t - k.x), 0.0, 1.0);
}
`;

const LIT =
  PLATE +
  `
vec3 light(vec2 p) { return pow(plate(p), vec3(2.2)); }
void show(vec3 lin, vec2 p) {
  float grain = fract(52.9829189 * fract(dot(floor(p), vec2(0.06711056, 0.00583715)))) - 0.5;
  gl_FragColor = vec4(pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2)) + grain / 255.0, 1.0);
}
`;

const ATLAS =
  LIT +
  `
uniform sampler2D u_lights;
vec4 lamp(vec2 p) { return texture2D(u_lights, p / vec2(768.0, 494.0)); }
`;

const DECK_BG =
  PLATE +
  `
void main() {
  vec2 p = scene();
  gl_FragColor = vec4(plate(p) * step(0.0, p.y) * step(p.y, 646.0), 1.0);
}
`;

// Moving lane dashes and the flow along the guided route. The still part of
// both is in the scene picture (route() in tools/crystal_deck/pack.py).
const DECK_ROAD =
  LIT +
  `
uniform vec2 u_road;
uniform float u_cube;
void main() {
  vec2 p = scene();
  vec3 lin = light(p);
  float z = 777.0 / (p.y - 300.0);
  float a = clamp((z - 8.0) / 14.0, 0.0, 1.0);
  float dx = abs((p.x - 960.0) * z / 1400.0 + 0.98 * a * a * (3.0 - 2.0 * a));
  float texel = z / 1400.0;
  float low = 1.0 - smoothstep(542.0, 588.0, p.y);
  float beat = fract(z * 3.2 + u_road.x * 3.2);
  float dash = smoothstep(0.0, 0.06, beat) * (1.0 - smoothstep(0.40, 0.46, beat)) * (1.0 - smoothstep(5.5, 9.0, z));
  float lane = min(abs(dx - 0.061), abs(dx - 0.121));
  lin += vec3(0.17, 0.23, 0.28) * dash * clamp(0.75 - (lane - 0.0013) / texel, 0.0, 1.0) * low;
  float flow = 0.5 + 0.5 * cos(6.28318 * (z * 1.7 + dx * 9.0 + u_road.x * 1.7));
  flow = (flow * flow * flow - 0.32) * (1.0 - smoothstep(7.0, 20.0, z));
  float ribbon = clamp((0.025 - dx) / texel + 0.5, 0.0, 1.0);
  vec2 s = vec2(abs(p.x - 960.0), p.y - 463.0);
  float d = max(s.x * 0.8 - (s.y + 20.0) * 0.6, (s.y - 7.0) * 0.921 - s.x * 0.39);
  float sheen = 1.0 - 0.32 * smoothstep(3.2, 7.0, z);
  lin += vec3(0.0454, 0.1184, 0.1619) * flow * sheen * ribbon * low * clamp(d + 0.5, 0.0, 1.0);
  vec2 w = (p - vec2(960.0, 562.0)) / vec2(46.0, 18.0);
  lin *= 1.0 - 0.45 * u_cube * exp(-dot(w, w) * 1.6);
  show(lin, p);
}
`;

// Four traced ice slabs, grown by a clean cut in between. Above the fourth
// the scale itself lights up, line by line.
const DECK_SPEED =
  ATLAS +
  `
uniform float u_speed;
void main() {
  vec2 p = scene();
  vec3 lin = light(p);
  vec2 q = p - vec2(124.0, 96.0);
  if (q.x > 1.0 && q.y > 1.0 && q.x < 319.0 && q.y < 215.0 && u_speed > 0.004) {
    vec4 states = lamp(q + vec2(0.0, 277.0));
    states = pow(states, vec4(2.2)) * 1.30;
    float here = dot(lin, vec3(0.2126, 0.7152, 0.0722));
    float n = min(floor(u_speed), 4.0);
    float g = n > 3.5 ? 0.0 : u_speed - n;
    float was = n < 0.5 ? here : n < 1.5 ? states.x : n < 2.5 ? states.y : n < 3.5 ? states.z : states.w;
    float next = n < 0.5 ? states.x : n < 1.5 ? states.y : n < 2.5 ? states.z : states.w;
    // Centre, front bottom edge and height of the slab that is growing.
    vec4 slab = n < 0.5 ? vec4(203.5, 275.0, 75.0, 56.5) : n < 1.5 ? vec4(257.5, 261.0, 80.0, 57.5) : n < 2.5 ? vec4(307.0, 246.0, 84.0, 59.0) : vec4(356.0, 231.0, 88.0, 60.0);
    float v = (slab.y + (p.x - slab.x) * 0.062 - p.y) / slab.z;
    float grown = (1.0 - smoothstep(g - 0.012, g + 0.012, v)) * smoothstep(0.0, 0.10, g);
    float lum = mix(was, next, grown);
    float gain = max(lum - here - 0.0025, 0.0) * 1.42;
    float fresh = grown * (1.0 - smoothstep(0.72, 1.0, g)) * step(0.0, v) * clamp((next - was) * 14.0, 0.0, 1.0);
    vec3 ice = mix(vec3(0.640, 1.060, 1.460), vec3(0.880, 1.030, 1.150), smoothstep(0.24, 0.80, lum));
    ice = mix(ice, vec3(0.260, 1.130, 1.560), fresh * 0.75);
    lin += ice * gain * (1.0 + 0.55 * fresh) + min(lum - here + 0.0035, 0.0) * 0.6;
    float on = smoothstep(slab.w + 2.0, slab.w - 1.0, abs(p.x - slab.x)) * step(0.02, g) * step(g, 0.985);
    float far = abs(v - g) * slab.z;
    lin += (vec3(0.272, 0.688, 0.800) * exp(-far * 0.55) + vec3(0.022, 0.135, 0.189) * exp(-far * 0.09)) * on;
  }
  // The nearest scale line. Its neighbours are too far away to add anything.
  float k = clamp(floor((p.x - 393.75) / 57.7), 0.0, 5.0);
  float x = abs(p.x - 422.6 - 57.7 * k - (k > 4.5 ? 1.2 : 0.0));
  float top = 105.0 - 9.3 * k + 0.72 * k * k;
  float foot = 199.0 - 7.2 * k;
  float span = smoothstep(top - 2.0, top + 3.0, p.y) * (1.0 - smoothstep(foot - 6.0, foot + 6.0, p.y));
  float glow = smoothstep(k + 4.7, k + 5.0, u_speed) * span * step(405.0, p.x);
  lin += vec3(0.42, 0.72, 1.00) * glow * (0.85 * exp(-x * x * 0.9) + 0.085 * exp(-x * 0.16));
  show(max(lin, 0.0), p);
}
`;

// Eight ribbed slabs. R and G hold the light of the even and odd slabs, B
// and A the position in the slab that light came from.
const DECK_REVS =
  ATLAS +
  `
uniform float u_rpm;
uniform float u_shift;
vec3 slab(vec3 lin, float k, float ahead, float amount, vec2 at) {
  // Behind the next slab only the far end shows, ahead of it the near end.
  float u = (abs(k - ahead) < 0.5 ? at.x : step(k, ahead)) - (at.y - 0.5) * 0.20;
  // A slab runs on behind its neighbour, so 0.78 of it spans one mark.
  float into = clamp(u_rpm - k, 0.0, 1.0);
  into = into * 0.78 + 0.22 * smoothstep(0.84, 1.0, into);
  float lit = step(k + 0.001, u_rpm);
  float full = step(k + 1.0, u_rpm);
  float rest = k > 6.5 ? 0.34 : k > 5.5 ? 0.33 : k > 4.5 ? 0.10 : 0.0;
  float fill = lit * max(full, smoothstep(-0.10, 0.07, into - u));
  float edge = u - into;
  float hot = lit * (1.0 - full) * exp(-abs(edge) * (edge > 0.0 ? 9.0 : 2.7));
  // Light gathers toward the front: finished slabs settle to a deep red.
  float ember = fill * mix(0.72, max(0.24, exp(-0.36 * max(u_rpm - k - 1.0, 0.0))), full);
  float idle = 1.0 - max(fill, step(0.01, rest));
  float glow = max(ember, rest);
  lin *= mix(vec3(1.0), vec3(0.80, 0.24, 0.30), clamp(amount * glow * 2.2, 0.0, 1.0));
  float rim = max(amount - 0.70, 0.0);
  lin += vec3(1.00, 0.046, 0.080) * amount * glow * mix(1.28, 0.66, at.y);
  lin += vec3(0.95, 0.50, 0.56) * rim * max(ember, rest * 0.5) * (1.0 - hot);
  // The last block rests dark at its heart, with ember edges.
  lin += (vec3(-0.18, 0.0, 0.012) * amount + vec3(1.30, 0.13, 0.05) * rim) * step(6.5, k) * (1.0 - fill);
  lin += vec3(0.150, 0.158, 0.185) * amount * (0.45 + amount) * idle;
  lin += amount / (0.72 + 0.62 * amount) * hot * vec3(1.05, 0.055 + 0.40 * hot * hot, 0.006 + 0.10 * hot * hot * hot);
  float front = (edge + 0.02) * 15.0;
  lin += vec3(0.95, 0.70, 0.34) * amount * lit * (1.0 - full) * exp(-front * front);
  return lin + vec3(0.385, 0.055, 0.044) * amount * u_shift;
}
void main() {
  vec2 p = scene();
  vec3 lin = light(p);
  vec4 s = lamp(p - vec2(1150.0, 40.0));
  vec2 e = s.rg * s.rg * 1.60;
  // The slab standing in front at this column, and its two kinds.
  vec4 a = step(vec4(1256.0, 1323.0, 1392.0, 1463.0), p.xxxx);
  vec3 b = step(vec3(1536.0, 1609.0, 1687.0), p.xxx);
  vec3 even = step(vec3(1308.0, 1448.0, 1593.0), p.xxx);
  vec3 odd = step(vec3(1378.0, 1520.0, 1670.0), p.xxx);
  float ahead = dot(a, vec4(1.0)) + dot(b, vec3(1.0));
  lin = slab(lin, 2.0 * dot(even, vec3(1.0)), ahead, e.x, s.ba);
  lin = slab(lin, 1.0 + 2.0 * dot(odd, vec3(1.0)), ahead, e.y, s.ba);
  show(lin, p);
}
`;

const DECK_TEMPS =
  ATLAS +
  `
uniform vec4 u_temps;
vec3 bar(float e, float u, vec2 now) {
  float a = e * smoothstep(-0.018, 0.018, now.x - u);
  float lip = (u - now.x - 0.050) / 0.034;
  vec3 ember = vec3(a * 2.30, a * 0.070 + max(a - 0.20, 0.0) * 1.10, a * 0.010 + max(a - 0.44, 0.0) * 0.9);
  return mix(vec3(0.42, 0.86, 1.48) * a, ember, now.y) + mix(vec3(0.03, 0.10, 0.22), vec3(0.92, 0.030, 0.012), now.y) * e * exp(-lip * lip);
}
void main() {
  vec2 p = scene();
  vec3 lin = light(p);
  vec2 t = p - vec2(1650.0, 425.0);
  if (t.x > 1.0 && t.y > 1.0 && t.x < 259.0 && t.y < 214.0) {
    vec4 s = lamp(t + vec2(322.0, 277.0));
    lin += bar(s.r * s.r * 0.8, s.g, u_temps.xy) + bar(s.b * s.b * 0.8, s.a, u_temps.zw);
  }
  // Bloom off the hot ends.
  vec4 b = p.xyxy - vec4(1665.0 + 128.0 * u_temps.x, 474.0, 1665.0 + 128.0 * u_temps.z, 545.0);
  b.xz = max(abs(b.xz) - 34.0, 0.0);
  lin += vec3(0.170, 0.012, 0.005) * (u_temps.y * exp(-dot(b.xy, b.xy) / 620.0) + u_temps.w * exp(-dot(b.zw, b.zw) / 620.0));
  show(lin, p);
}
`;

const DECK_FUEL =
  ATLAS +
  `
uniform vec4 u_fuel;
void main() {
  vec2 p = scene();
  float e = lamp((p - vec2(80.0, 440.0)) * 0.5 + vec2(584.0, 277.0)).r;
  show(light(p) + u_fuel.rgb * e * e * 0.8 * u_fuel.a, p);
}
`;

// Marks that keep their shape: badge, signs, limit plate, cover art.
const DECK_TILE =
  `precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tiles;
uniform vec4 u_tile;
void main() {
  gl_FragColor = texture2D(u_tiles, u_tile.xy + v_uv * u_tile.zw);
}
`;

// A solid glass cube. One pass finds the face in front, bends the view once
// at the way in and once at the way out, and reads the scene there.
const DECK_CUBE =
  PLATE +
  `
uniform sampler2D u_type;
uniform vec3 u_type_cells;
uniform vec2 u_size;
uniform vec4 u_pose;
uniform vec4 u_turn;
uniform float u_digit;
uniform vec4 u_word;
uniform vec4 u_wordx;
const float HALF = 78.0;
float bevel(vec3 q, out vec3 lean) {
  vec3 a = abs(q);
  float m = max(a.x, max(a.y, a.z));
  vec3 rest = a * (1.0 - step(m, a));
  float second = max(rest.x, max(rest.y, rest.z));
  lean = sign(q) * step(second, a);
  return 1.0 - second;
}
void main() {
  // Yaw, then a slight look down onto the top face.
  float ca = u_turn.x, sa = u_turn.y, cb = u_turn.z, sb = u_turn.w;
  mat3 pose = mat3(ca, sb * sa, -cb * sa, 0.0, cb, sb, sa, -sb * ca, cb * ca);
  vec2 at = (v_uv - 0.5) * u_size / (u_pose.z * HALF);
  vec3 rd = normalize(vec3(at, 11.0));
  vec3 o = vec3(0.0, 0.0, -11.0) * pose;
  vec3 d = rd * pose;
  vec3 inv = 1.0 / (d + vec3(1e-5));
  vec3 n0 = -o * inv - abs(inv);
  vec3 f0 = -o * inv + abs(inv);
  float tn = max(n0.x, max(n0.y, n0.z));
  float tf = min(f0.x, min(f0.y, f0.z));
  // The view through the block shortens to nothing at its outline. Over the
  // rate it shortens per pixel, that is the distance to the outline.
  vec3 pair = (step(vec3(tn), n0) - step(f0, vec3(tf))) * inv;
  vec2 rate = vec2(dot(pair, vec3(pose[0].x, pose[1].x, pose[2].x)), dot(pair, vec3(pose[0].y, pose[1].y, pose[2].y)));
  float cover = clamp(0.5 + (tf - tn) * HALF * u_pose.z / max(length(rate), 0.001), 0.0, 1.0);
  vec3 n = -sign(d) * step(vec3(tn), n0);
  vec3 q = o + d * tn;
  vec3 lean;
  float edge = bevel(q, lean);
  vec3 nn = normalize(mix(n, normalize(lean), 0.85 - 0.85 * smoothstep(0.0, 0.052, edge)));
  vec3 vn = pose * nn;
  // Studio reflection on the outside, y down and z away from the eye.
  vec3 r = reflect(rd, vn);
  float f = 1.0 - clamp(-dot(rd, vn), 0.0, 1.0);
  float fres = 0.035 + 0.965 * f * f * f * f * f;
  vec3 col = mix(vec3(0.022, 0.030, 0.038), vec3(0.150, 0.180, 0.210), smoothstep(-0.35, 0.55, -r.y));
  col += vec3(0.62, 0.69, 0.76) * smoothstep(0.42, 0.92, -r.y) + vec3(0.32, 0.37, 0.42) * smoothstep(0.50, 0.95, abs(r.x));
  col += vec3(0.42, 0.47, 0.52) * smoothstep(0.62, 0.90, -r.z) * smoothstep(0.55, 0.05, abs(r.y + 0.18));
  col *= fres * 1.15;
  // Through the block to its far side.
  vec3 dir = refract(d, nn, 0.92593);
  vec3 iv = 1.0 / (dir + vec3(1e-5));
  vec3 ff = -q * iv + abs(iv);
  float t = min(ff.x, min(ff.y, ff.z));
  vec3 m = -sign(dir) * step(ff, vec3(t));
  vec3 pos = q + dir * t;
  float spark = bevel(pos, lean);
  vec3 mm = normalize(mix(m, -normalize(lean), 0.8 - 0.8 * smoothstep(0.0, 0.052, spark)));
  vec3 outd = refract(dir, mm, 1.08);
  // Light trapped inside the block shows as plain glass.
  float free = step(0.01, dot(outd, outd));
  outd = pose * outd;
  vec3 back = pose * pos;
  vec2 px = vec2(960.0, 470.0) + (back.xy + outd.xy / max(outd.z, 0.10) * (1.65 - back.z)) * 67.826;
  vec3 seen = plate(clamp(px, vec2(0.5), vec2(1919.5, 645.5)));
  vec3 through = mix(vec3(0.075, 0.088, 0.102), pow(seen, vec3(2.2)) * 1.12 + vec3(0.010, 0.013, 0.016), free * smoothstep(0.10, 0.34, outd.z)) * 0.94;
  through += vec3(0.285, 0.332, 0.380) * (1.0 - smoothstep(0.006, 0.034, spark));
  // Faces seen at a slant pack more of the block into one pixel.
  float facing = max(abs((pose * n).z), 0.2);
  float pixel = 0.0128 / (facing * u_pose.z);
  // Body of the block: clear in the middle of each side, milky toward the
  // outer edges and the foot, and a frosted lid that catches the light.
  float lid = step(0.5, -n.y);
  float foot = smoothstep(-0.3, 1.0, q.y);
  float side = smoothstep(0.10, 1.05, abs(abs(n.x) > 0.5 ? q.z : q.x));
  vec3 milk = mix(vec3(0.120, 0.138, 0.156), vec3(0.270, 0.298, 0.322), side * 0.75 + foot * 0.25);
  float veil = 0.48 + 0.36 * side * side + 0.10 * foot - 0.06 * facing;
  // The base seen through the sides: a sheet of trapped light.
  float sheet = step(0.5, -m.y) * (1.0 - lid);
  milk = mix(milk, vec3(0.640, 0.679, 0.708) + 0.055 * (abs(pos.x) + abs(pos.z) - 1.0), sheet);
  milk = mix(milk, mix(vec3(0.255, 0.290, 0.318), vec3(0.500, 0.540, 0.570), smoothstep(-1.2, 1.2, q.x - q.z)), lid);
  veil = mix(mix(veil, 0.80, sheet), 0.74, lid);
  col += mix(through, milk, clamp(veil, 0.0, 0.92)) * (1.0 - fres);
  col += vec3(0.50, 0.57, 0.64) * clamp((0.020 - edge) / pixel + 0.5, 0.0, 1.0) * min(0.040 / pixel, 1.0) * (0.62 + 0.55 * smoothstep(0.2, 1.0, abs((pose * q).y)));
  // Printed figures: the new gear on the right face, the gate word on the others.
  vec2 g = n.x > 0.5 ? vec2(q.z - 0.06, q.y) / 1.52 : (vec2(n.x < -0.5 ? -q.z : q.x, q.y) + vec2(0.27, 0.25)) / 0.62;
  vec2 c = vec2(u_digit, 0.0);
  if (n.x < 0.5) c = g.x < 0.5 * (u_wordx.x + u_wordx.y) ? vec2(u_word.x, u_wordx.x) : g.x < 0.5 * (u_wordx.y + u_wordx.z) ? vec2(u_word.y, u_wordx.y) : vec2(u_word.z, u_wordx.z);
  g = vec2(g.x - c.y, g.y + 0.5);
  float row = floor(c.x / u_type_cells.x);
  vec2 cell = vec2((c.x - row * u_type_cells.x + 0.5 + g.x / u_type_cells.y) / u_type_cells.x, (row + g.y) / u_type_cells.z);
  float ink = smoothstep(0.5 - 0.034 / facing, 0.5 + 0.034 / facing, texture2D(u_type, cell).r) * step(abs(g.x), 0.5 * u_type_cells.y) * step(abs(g.y - 0.5), 0.5) * (1.0 - lid) * step(0.0, c.x);
  vec3 paint = vec3(0.86, 0.89, 0.92) * (0.72 + 0.28 * facing) * mix(1.0, 0.86, smoothstep(-0.6, 0.6, q.y));
  col = mix(col, paint, ink * 0.965);
  gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), cover * u_pose.w);
}
`;

// Scale figures and icons: one draw call per atlas, positioned in pixels.
const DECK_LABEL_VS =
  `precision highp float;
attribute vec3 a_position;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
varying vec2 v_uv;
varying vec4 v_col;
void main() {
  v_uv = a_texcoord;
  v_col = a_color;
  gl_Position = u_mvp * vec4(a_position, 1.0);
}
`;
const DECK_LABEL_FS =
  `precision highp float;
varying vec2 v_uv;
varying vec4 v_col;
uniform sampler2D u_font;
void main() {
  float s = texture2D(u_font, v_uv).r;
  // v_col.a is this glyph's edge width, set from its size on the panel.
  gl_FragColor = vec4(v_col.rgb, smoothstep(0.5 - v_col.a, 0.5 + v_col.a, s));
}
`;

module.exports = { DECK_BG, DECK_ROAD, DECK_SPEED, DECK_REVS, DECK_TEMPS, DECK_FUEL, DECK_TILE, DECK_CUBE, DECK_LABEL_VS, DECK_LABEL_FS };
