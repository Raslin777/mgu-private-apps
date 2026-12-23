'use strict';

// Crystal Deck shaders. The glass is path traced offline (tools/crystal_deck).
// The backdrop stores that scene without any gauge lit. The light atlas
// stores where each gauge's light lands, so the live values light the
// glass, its reflections and its neighbours here.
const PREC = 'precision highp float;\n';

const COMMON =
  PREC +
  `
varying vec2 v_uv;
uniform sampler2D u_base;
uniform sampler2D u_chroma;
const vec2 SCENE = vec2(1920.0, 646.0);
vec3 plate(vec2 p) {
  vec2 q = clamp(p, vec2(0.5), SCENE - 0.5) / SCENE;
  float y = texture2D(u_base, q).r;
  float cy = clamp(q.y * 323.0, 0.5, 322.5) / 646.0;
  float co = (texture2D(u_chroma, vec2(q.x, cy)).r - 0.50196) * 0.6;
  float cg = (texture2D(u_chroma, vec2(q.x, cy + 0.5)).r - 0.50196) * 0.6;
  float t = y - cg;
  return clamp(vec3(t + co, y + cg, t - co), 0.0, 1.0);
}
vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toPanel(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); }
float grain(vec2 p) { return fract(52.9829189 * fract(dot(floor(p), vec2(0.06711056, 0.00583715)))) - 0.5; }
// The highway's centre line, as modelled in tools/crystal_deck/scene_const.py.
float roadX(float z) {
  float a = clamp((z - 8.0) / 14.0, 0.0, 1.0);
  float b = clamp((z - 26.0) / 60.0, 0.0, 1.0);
  return -0.98 * a * a * (3.0 - 2.0 * a) + 5.2 * b * b * (3.0 - 2.0 * b);
}
float box(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float cover(float d) { return clamp(0.5 - d, 0.0, 1.0); }
// Guided route, lane dashes and the position arrow, drawn on the road plane.
vec3 route(vec3 lin, vec2 p, float scroll, float guided) {
  float drop = p.y - 300.0;
  if (drop < 9.0 || p.y > 592.0) return lin;
  float z = 777.0 / drop;
  float dx = (p.x - 960.0) * z / 1400.0 - roadX(z);
  float texel = z / 1400.0;
  if (abs(dx) > 0.2) return lin;
  float low = 1.0 - smoothstep(542.0, 588.0, p.y);
  float far = 1.0 - smoothstep(34.0, 80.0, z);
  float lane = min(abs(abs(dx) - 0.061), abs(abs(dx) - 0.121));
  float dash = smoothstep(0.0, 0.06, fract(z * 3.2 + scroll * 3.2)) * (1.0 - smoothstep(0.40, 0.46, fract(z * 3.2 + scroll * 3.2)));
  dash = mix(dash, 0.42, smoothstep(5.5, 9.0, z));
  lin += vec3(0.17, 0.23, 0.28) * dash * clamp(0.75 - (lane - 0.0013) / texel, 0.0, 1.0) * low * far;
  float w = 0.0250;
  float ribbon = clamp((w - abs(dx)) / texel + 0.5, 0.0, 1.0);
  float core = 1.0 - smoothstep(0.35, 1.0, abs(dx) / w);
  float flow = 0.5 + 0.5 * cos(6.28318 * (z * 1.7 + abs(dx) * 9.0 + scroll * 1.7));
  flow = mix(flow * flow * flow, 0.32, smoothstep(7.0, 20.0, z));
  float sheen = 0.68 + 0.32 * smoothstep(7.0, 3.2, z);
  vec3 blue = mix(vec3(0.035, 0.170, 0.390), vec3(0.150, 0.470, 0.800), core * 0.62 + flow * 0.42) * sheen;
  float rim = smoothstep(0.62, 0.95, abs(dx) / w) * ribbon;
  blue += vec3(0.10, 0.26, 0.40) * rim;
  float on = guided * ribbon * low * (0.35 + 0.65 * far);
  lin = mix(lin, blue, on * 0.94);
  lin += vec3(0.020, 0.075, 0.150) * exp(-max(abs(dx) - w, 0.0) * 46.0) * (1.0 - ribbon) * guided * low * far;
  // Arrow: two folded facets with a lit ridge.
  vec2 a = p - vec2(960.0, 463.0);
  float s = abs(a.x);
  float outer = max(s * 0.80 - (a.y + 19.0) * 0.60, 0.0);
  float d = max(dot(vec2(s, a.y + 20.0), vec2(0.800, -0.600)), dot(vec2(s, a.y - 7.0), vec2(-0.390, 0.921)));
  float arrow = cover(d) * step(0.01, guided);
  vec3 face = a.x < 0.0 ? vec3(0.36, 0.72, 0.98) : vec3(0.13, 0.43, 0.78);
  face += vec3(0.40, 0.36, 0.28) * exp(-s * 0.55) + vec3(0.30, 0.34, 0.32) * exp(-abs(d + 1.6) * 0.9);
  float shade = exp(-max(d - 1.0, 0.0) * 0.16) * 0.55 * step(0.01, guided);
  lin *= 1.0 - shade * (1.0 - arrow) * 0.75;
  return mix(lin, face, arrow);
}
`;

const DECK_BG =
  COMMON +
  `
uniform sampler2D u_lights;
uniform vec2 u_size;
uniform vec2 u_fit;
uniform float u_speed;
uniform float u_rpm;
uniform float u_shift;
uniform vec4 u_temps;
uniform vec4 u_fuel;
uniform vec2 u_road;
uniform vec3 u_plate;
uniform vec2 u_signs;
uniform float u_art;
uniform float u_cube;
const vec2 ATLAS = vec2(768.0, 494.0);
vec4 light(vec2 p) { return texture2D(u_lights, p / ATLAS); }

// The ice-blue slabs: four traced states, grown by a clean cut in between.
vec3 speedSlabs(vec3 lin, vec2 p) {
  vec2 q = p - vec2(124.0, 96.0);
  if (q.x < 1.0 || q.y < 1.0 || q.x > 319.0 || q.y > 215.0 || u_speed <= 0.004) return lin;
  vec4 states = light(q + vec2(0.0, 277.0));
  float n = min(floor(u_speed), 4.0);
  float g = n > 3.5 ? 0.0 : u_speed - n;
  float was = n < 0.5 ? -1.0 : n < 1.5 ? states.x : n < 2.5 ? states.y : n < 3.5 ? states.z : states.w;
  float next = n < 0.5 ? states.x : n < 1.5 ? states.y : n < 2.5 ? states.z : states.w;
  float here = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  was = was < 0.0 ? here : pow(was, 2.2) * 1.30;
  next = pow(next, 2.2) * 1.30;
  // Centre, front bottom edge and height of the slab that is growing.
  vec4 slab = n < 0.5 ? vec4(203.5, 275.0, 75.0, 56.5) : n < 1.5 ? vec4(257.5, 261.0, 80.0, 57.5) : n < 2.5 ? vec4(307.0, 246.0, 84.0, 59.0) : vec4(356.0, 231.0, 88.0, 60.0);
  float bottom = slab.y + (p.x - slab.x) * 0.062;
  float v = (bottom - p.y) / slab.z;
  float grown = (1.0 - smoothstep(g - 0.012, g + 0.012, v)) * smoothstep(0.0, 0.10, g);
  float lum = mix(was, next, grown);
  float gain = max(lum - here - 0.0025, 0.0) * 1.42;
  float fresh = grown * (1.0 - smoothstep(0.72, 1.0, g)) * step(0.0, v) * clamp((next - was) * 14.0, 0.0, 1.0);
  vec3 ice = mix(vec3(0.640, 1.060, 1.460), vec3(0.880, 1.030, 1.150), smoothstep(0.24, 0.80, lum));
  ice = mix(ice, vec3(0.260, 1.130, 1.560), fresh * 0.75);
  lin += ice * gain * (1.0 + 0.55 * fresh) + min(lum - here + 0.0035, 0.0) * 0.6;
  float across = smoothstep(slab.w + 2.0, slab.w - 1.0, abs(p.x - slab.x));
  float cut = exp(-abs(v - g) * slab.z * 0.55) * across * step(0.02, g) * step(g, 0.985);
  lin += vec3(0.34, 0.86, 1.00) * cut * 0.80;
  lin += vec3(0.05, 0.30, 0.42) * exp(-abs(v - g) * slab.z * 0.09) * across * step(0.02, g) * step(g, 0.985) * 0.45;
  return max(lin, 0.0);
}
// Above the fourth slab the scale itself lights up, line by line.
vec3 speedLines(vec3 lin, vec2 p) {
  if (u_speed < 4.6 || p.x < 405.0 || p.x > 735.0 || p.y > 215.0 || p.y < 60.0) return lin;
  float glow = 0.0;
  for (int i = 0; i < 6; i++) {
    float k = float(i);
    float x = 422.6 + 57.7 * k + (k > 4.5 ? 1.2 : 0.0);
    float on = smoothstep(k + 4.7, k + 5.0, u_speed);
    float top = 105.0 - 9.3 * k + 0.72 * k * k;
    float foot = 199.0 - 7.2 * k;
    float span = smoothstep(top - 2.0, top + 3.0, p.y) * (1.0 - smoothstep(foot - 6.0, foot + 6.0, p.y));
    float d = abs(p.x - x);
    glow += on * span * (0.85 * exp(-d * d * 0.9) + 0.085 * exp(-d * 0.16));
  }
  return lin + vec3(0.42, 0.72, 1.00) * glow;
}
// Eight ribbed slabs. R and G hold the light of the even and odd slabs, B
// and A the position in the slab that light came from.
vec3 revSlabs(vec3 lin, vec2 p) {
  vec2 q = p - vec2(1150.0, 40.0);
  if (q.x < 1.0 || q.y < 1.0 || q.x > 759.0 || q.y > 275.0) return lin;
  vec4 s = light(q);
  vec2 e = s.rg * s.rg * 1.60;
  float even = 2.0 * (step(1308.0, p.x) + step(1448.0, p.x) + step(1593.0, p.x));
  float odd = 1.0 + 2.0 * (step(1378.0, p.x) + step(1520.0, p.x) + step(1670.0, p.x));
  // The slab standing in front at this column.
  float ahead = step(1256.0, p.x) + step(1323.0, p.x) + step(1392.0, p.x) + step(1463.0, p.x) + step(1536.0, p.x) + step(1609.0, p.x) + step(1687.0, p.x);
  for (int i = 0; i < 2; i++) {
    float k = i == 0 ? even : odd;
    float amount = i == 0 ? e.x : e.y;
    // Behind the next slab only the far end shows, ahead of it the near end.
    float u = (abs(k - ahead) < 0.5 ? s.b : step(k, ahead)) - (s.a - 0.5) * 0.20;
    // A slab runs on behind its neighbour, so 0.78 of it spans one mark.
    float into = clamp(u_rpm - k, 0.0, 1.0);
    into = into * 0.78 + 0.22 * smoothstep(0.84, 1.0, into);
    float lit = step(k + 0.001, u_rpm);
    float full = step(k + 1.0, u_rpm);
    float rest = k > 6.5 ? 0.34 : k > 5.5 ? 0.33 : k > 4.5 ? 0.10 : 0.0;
    float fill = lit * max(full, smoothstep(-0.10, 0.07, into - u));
    float near = exp(-abs(u - into) * mix(2.7, 9.0, step(into, u)));
    float hot = lit * (1.0 - full) * near;
    // Light gathers toward the front: finished slabs settle to a deep red.
    float ember = fill * mix(0.72, max(0.24, exp(-0.36 * max(u_rpm - k - 1.0, 0.0))), full);
    float idle = 1.0 - max(fill, step(0.01, rest));
    float shade = mix(1.28, 0.66, s.a);
    float lum = amount * max(ember, rest) * shade;
    lin *= mix(vec3(1.0), vec3(0.80, 0.24, 0.30), clamp(amount * max(ember, rest) * 2.2, 0.0, 1.0));
    float edge = max(amount - 0.70, 0.0);
    lin += vec3(1.00, 0.046, 0.080) * lum;
    lin += vec3(0.95, 0.50, 0.56) * edge * max(ember, rest * 0.5) * (1.0 - hot);
    // The last block rests dark at its heart, with ember edges.
    lin += (vec3(-0.18, 0.0, 0.012) * amount + vec3(1.30, 0.13, 0.05) * edge) * step(6.5, k) * (1.0 - fill);
    lin += vec3(0.150, 0.158, 0.185) * amount * (0.45 + amount) * idle;
    lin += amount / (0.72 + 0.62 * amount) * hot * vec3(1.05, 0.055 + 0.40 * hot * hot, 0.006 + 0.10 * hot * hot * hot);
    float front = amount * lit * (1.0 - full) * exp(-pow((u - into + 0.02) * 15.0, 2.0));
    lin += vec3(0.95, 0.70, 0.34) * front;
    lin += vec3(0.70, 0.10, 0.08) * amount * u_shift * 0.55;
  }
  return lin;
}
vec3 thermal(vec3 lin, float e, float u, float f, float hot) {
  float fill = smoothstep(-0.018, 0.018, f - u);
  float lip = exp(-pow((u - f - 0.050) / 0.034, 2.0));
  float a = e * fill;
  vec3 ember = vec3(a * 2.30, a * 0.070 + max(a - 0.20, 0.0) * 1.10, a * 0.010 + max(a - 0.44, 0.0) * 0.9);
  vec3 frost = vec3(a * 0.42, a * 0.86, a * 1.48);
  return lin + mix(frost, ember, hot) + mix(vec3(0.03, 0.10, 0.22), vec3(0.92, 0.030, 0.012), hot) * e * lip;
}
vec3 over(vec3 lin, vec3 c, float a) { return mix(lin, c, a); }
void main() {
  vec2 p = v_uv * u_size;
  p.y = (p.y - u_fit.x) / u_fit.y;
  vec3 lin = toLinear(plate(p));
  lin *= smoothstep(-1.0, 0.5, p.y) * smoothstep(647.0, 645.5, p.y);
  lin = route(lin, p, u_road.x, u_road.y);
  if (p.y > 300.0 && p.y < 420.0) {
    // Route signs: blue glass plates standing in the valley.
    for (int i = 0; i < 2; i++) {
      vec4 r = i == 0 ? vec4(792.0, 330.0, 31.0, 18.5) : vec4(1084.0, 376.0, 69.0, 33.0);
      float a = i == 0 ? u_signs.x : u_signs.y;
      if (a < 0.01) continue;
      float d = box(p - r.xy, r.zw, i == 0 ? 3.0 : 5.0);
      vec3 pane = mix(vec3(0.052, 0.130, 0.245), vec3(0.030, 0.078, 0.150), smoothstep(-r.w, r.w, p.y - r.y));
      pane += vec3(0.030, 0.046, 0.060) * smoothstep(0.25, 0.0, abs(fract((p.x - r.x + p.y - r.y) / (r.z * 2.4) + 0.72) - 0.5));
      lin = over(lin, lin * 0.22 + pane, cover(d) * a * 0.94);
      lin += vec3(0.20, 0.36, 0.52) * cover(abs(d + 1.2) - 0.7) * a * (i == 0 ? 0.55 : 0.85);
    }
  }
  if (p.y < 316.0) {
    lin = speedSlabs(lin, p);
    lin = speedLines(lin, p);
    lin = revSlabs(lin, p);
    // Speed limit plate.
    if (u_plate.z > 0.01) {
      float d = box(p - u_plate.xy, vec2(28.0, 33.0), 6.0);
      vec3 paint = mix(vec3(0.80, 0.83, 0.86), vec3(0.56, 0.60, 0.65), smoothstep(-34.0, 34.0, p.y - u_plate.y));
      float line = cover(abs(d + 3.2) - 0.75);
      lin *= 1.0 - 0.55 * exp(-max(d, 0.0) * 0.22) * (1.0 - cover(d)) * u_plate.z;
      lin = over(lin, mix(paint, vec3(0.060, 0.070, 0.085), line * 0.55), cover(d) * u_plate.z);
    }
    // Mode mark: two slanted chips beside the word.
    vec2 c = p - vec2(836.0, 193.0);
    c.x += (c.y) * 0.42;
    lin = over(lin, vec3(0.045, 0.340, 0.720), cover(box(c + vec2(5.5, 0.0), vec2(4.2, 6.6), 0.6)));
    lin = over(lin, vec3(0.700, 0.040, 0.050), cover(box(c - vec2(5.5, 0.0), vec2(4.2, 6.6), 0.6)));
    // Emblem on the bridge.
    vec2 m = (p - vec2(960.0, 206.0)) / 40.0;
    if (dot(m, m) < 1.25) {
      vec4 b = light(vec2(719.0, 429.0) + m * 43.64);
      lin *= 1.0 - 0.65 * exp(-max(length(m) - 1.0, 0.0) * 9.0) * (1.0 - b.a);
      vec3 badge = toLinear(b.rgb) * (0.80 + 0.26 * smoothstep(0.9, -0.9, m.y + m.x * 0.35));
      lin = over(lin, badge, b.a);
    }
  } else {
    vec2 t = p - vec2(1650.0, 425.0);
    if (t.x > 1.0 && t.y > 1.0 && t.x < 259.0 && t.y < 214.0) {
      vec4 s = light(t + vec2(322.0, 277.0));
      lin = thermal(lin, s.r * s.r * 0.8, s.g, u_temps.x, u_temps.y);
      lin = thermal(lin, s.b * s.b * 0.8, s.a, u_temps.z, u_temps.w);
    }
    // Bloom off the hot ends.
    vec2 b0 = p - vec2(1665.0 + 128.0 * u_temps.x, 474.0), b1 = p - vec2(1665.0 + 128.0 * u_temps.z, 545.0);
    b0.x = max(abs(b0.x) - 34.0, 0.0); b1.x = max(abs(b1.x) - 34.0, 0.0);
    lin += vec3(0.170, 0.012, 0.005) * (u_temps.y * exp(-dot(b0, b0) / 620.0) + u_temps.w * exp(-dot(b1, b1) / 620.0));
    vec2 c = p - vec2(80.0, 440.0);
    if (c.x > 1.0 && c.y > 1.0 && c.x < 289.0 && c.y < 199.0) {
      float e = light(c * 0.5 + vec2(584.0, 277.0)).r;
      lin += u_fuel.rgb * e * e * 0.8 * u_fuel.a;
    }
    vec2 k = p - vec2(1250.5, 515.0);
    float d = box(k, vec2(40.0, 41.0), 1.5);
    if (d < 4.0 && u_art > 0.01) {
      vec3 art = toLinear(light(vec2(585.0, 381.0) + (k + vec2(40.0, 41.0)) / vec2(80.0, 82.0) * 82.0).rgb);
      lin = over(lin, art, cover(d) * u_art);
      lin += vec3(0.16, 0.19, 0.22) * cover(abs(d + 0.6) - 0.5) * u_art;
    }
    // Contact shade under the shift cube.
    vec2 w = (p - vec2(960.0, 566.0)) / vec2(120.0, 26.0);
    lin *= 1.0 - 0.45 * u_cube * exp(-dot(w, w) * 1.6);
  }
  vec3 c = toPanel(lin) + grain(v_uv * u_size) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}
`;

// A solid glass cube, traced per pixel: refraction, total internal
// reflection and the real scene behind it. The figures sit on its faces.
const DECK_CUBE =
  COMMON +
  `
uniform sampler2D u_type;
uniform vec3 u_type_cells;
uniform vec2 u_size;
uniform vec4 u_pose;
uniform vec4 u_faces;
uniform vec4 u_word;
uniform vec4 u_wordx;
uniform vec2 u_road;
const float HALF = 78.0;
const vec2 CENTER = vec2(960.0, 470.0);
const float EYE = 11.0;
const float IOR = 1.08;
float glyph(float code, vec2 g) {
  if (code < 0.0 || abs(g.x) > 0.5 * u_type_cells.y || g.y < 0.0 || g.y > 1.0) return 0.0;
  float row = floor(code / u_type_cells.x);
  float col = code - row * u_type_cells.x;
  float s = texture2D(u_type, vec2((col + 0.5 + g.x / u_type_cells.y) / u_type_cells.x, (row + g.y) / u_type_cells.z)).r;
  return smoothstep(0.468, 0.532, s);
}
float figure(float code, vec2 f) { return glyph(code, vec2(f.x - 0.06, f.y) / 1.52 + vec2(0.0, 0.50)); }
float word(vec2 f) {
  vec2 g = (f + vec2(0.27, 0.25)) / 0.62 + vec2(0.0, 0.50);
  return max(max(glyph(u_word.x, g - vec2(u_wordx.x, 0.0)), glyph(u_word.y, g - vec2(u_wordx.y, 0.0))), glyph(u_word.z, g - vec2(u_wordx.z, 0.0)));
}
mat3 pose;
// Studio around the cube, in view space (y down, z away from the eye).
vec3 studio(vec3 d) {
  float up = -d.y;
  vec3 c = mix(vec3(0.022, 0.030, 0.038), vec3(0.150, 0.180, 0.210), smoothstep(-0.35, 0.55, up));
  c += vec3(0.62, 0.69, 0.76) * smoothstep(0.42, 0.92, up);
  c += vec3(0.32, 0.37, 0.42) * smoothstep(0.50, 0.95, abs(d.x)) * smoothstep(-0.7, 0.4, up);
  c += vec3(0.42, 0.47, 0.52) * smoothstep(0.62, 0.90, -d.z) * smoothstep(0.55, 0.05, abs(up - 0.18));
  return c;
}
vec3 behind(vec3 q, vec3 d, float guided) {
  float ahead = smoothstep(0.10, 0.34, d.z);
  vec3 c = studio(d);
  if (ahead > 0.0) {
    vec2 hit = q.xy + d.xy / max(d.z, 0.10) * (1.65 - q.z);
    float persp = EYE / (EYE + 1.65);
    vec2 px = CENTER + hit * HALF * persp;
    vec3 bg = toLinear(plate(px));
    bg = route(bg, px, u_road.x, u_road.y * guided);
    c = mix(c, bg * 1.12 + vec3(0.010, 0.013, 0.016), ahead);
  }
  return c;
}
float bevel(vec3 q, out vec3 lean) {
  vec3 a = abs(q);
  vec3 s = sign(q);
  // Two largest components are the faces that meet at the nearest edge.
  float m = max(a.x, max(a.y, a.z));
  vec3 rest = a * (1.0 - step(m, a));
  float second = max(rest.x, max(rest.y, rest.z));
  lean = s * (step(second, a));
  return 1.0 - second;
}
vec4 trace(vec2 at) {
  vec3 ro = vec3(0.0, 0.0, -EYE);
  vec3 rd = normalize(vec3(at / HALF, EYE));
  vec3 o = ro * pose;
  vec3 d = rd * pose;
  vec3 inv = 1.0 / (d + vec3(1e-5));
  vec3 n0 = -o * inv - abs(inv);
  vec3 f0 = -o * inv + abs(inv);
  float tn = max(n0.x, max(n0.y, n0.z));
  float tf = min(f0.x, min(f0.y, f0.z));
  if (tn > tf) return vec4(0.0);
  vec3 n = -sign(d) * step(vec3(tn), n0);
  vec3 q = o + d * tn;
  vec3 lean;
  float edge = bevel(q, lean);
  float soft = 1.0 - smoothstep(0.0, 0.052, edge);
  vec3 nn = normalize(mix(n, normalize(lean), soft * 0.85));
  vec3 vn = pose * nn;
  vec3 r = reflect(rd, vn);
  float cosi = clamp(-dot(rd, vn), 0.0, 1.0);
  float fres = 0.035 + 0.965 * pow(1.0 - cosi, 5.0);
  vec3 col = studio(r) * fres * 1.15;
  float keep = 1.0 - fres;
  vec3 dir = refract(d, nn, 1.0 / IOR);
  vec3 pos = q - n * 0.001;
  vec3 through = vec3(0.0);
  float left = 1.0;
  float base = 0.0;
  for (int i = 0; i < 5; i++) {
    vec3 iv = 1.0 / (dir + vec3(1e-5));
    vec3 ff = -pos * iv + abs(iv);
    float t = min(ff.x, min(ff.y, ff.z));
    vec3 m = -sign(dir) * step(ff, vec3(t));
    pos += dir * t;
    if (i == 0) base = step(0.5, -m.y);
    vec3 ln;
    float e = bevel(pos, ln);
    vec3 mm = normalize(mix(m, -normalize(ln), (1.0 - smoothstep(0.0, 0.052, e)) * 0.8));
    float spark = 1.0 - smoothstep(0.006, 0.034, e);
    through += left * vec3(0.30, 0.35, 0.40) * spark * 0.95;
    vec3 outd = refract(dir, mm, IOR);
    if (dot(outd, outd) > 0.01) {
      through += left * 0.94 * behind(pose * pos, normalize(pose * outd), i == 0 && abs(m.y) < 0.5 ? 1.0 : 0.0);
      left = 0.0;
      break;
    }
    dir = reflect(dir, m);
    pos += m * 0.001;
    left *= 0.95;
  }
  through += left * vec3(0.20, 0.24, 0.28);
  // Body of the block: clear in the middle of each side, milky toward the
  // outer edges and the foot, and a frosted lid that catches the light.
  float lid = step(0.5, -n.y);
  vec2 face = abs(n.x) > 0.5 ? vec2(q.z, q.y) : vec2(q.x, q.y);
  float side = smoothstep(0.10, 1.05, abs(face.x));
  float foot = smoothstep(-0.3, 1.0, face.y);
  float turnaway = 1.0 - abs((pose * n).z);
  vec3 milk = mix(vec3(0.120, 0.138, 0.156), vec3(0.270, 0.298, 0.322), side * 0.75 + foot * 0.25);
  float veil = 0.42 + 0.36 * side * side + 0.10 * foot + 0.06 * turnaway;
  // The base seen through the sides: a sheet of trapped light.
  float sheet = base * (1.0 - lid);
  vec3 glow = mix(vec3(0.340, 0.370, 0.395), vec3(0.720, 0.760, 0.790), smoothstep(-0.7, 0.9, abs(pos.x) + abs(pos.z) - 0.6));
  milk = mix(milk, glow, sheet);
  veil = mix(veil, 0.80, sheet);
  veil = mix(veil, 0.74, lid);
  milk = mix(milk, mix(vec3(0.255, 0.290, 0.318), vec3(0.500, 0.540, 0.570), smoothstep(-1.2, 1.2, q.x - q.z)), lid);
  through = mix(through, milk, clamp(veil, 0.0, 0.92));
  col += through * keep;
  float line = 1.0 - smoothstep(0.010, 0.030, edge);
  col += vec3(0.50, 0.57, 0.64) * line * (0.62 + 0.55 * smoothstep(0.2, 1.0, abs((pose * q).y)));
  // Printed figures, front faces only.
  float ink = 0.0;
  if (n.z < -0.5) ink = word(vec2(q.x, q.y));
  else if (n.x > 0.5) ink = figure(u_faces.x, vec2(q.z, q.y));
  else if (n.x < -0.5) ink = u_faces.z > 0.5 ? figure(u_faces.y, vec2(-q.z, q.y)) : word(vec2(-q.z, q.y));
  vec3 paint = vec3(0.86, 0.89, 0.92) * (0.72 + 0.28 * abs(dot(n, vec3(0.0, 0.0, 1.0) * pose))) * mix(1.0, 0.86, smoothstep(-0.6, 0.6, q.y));
  col = mix(col, paint, ink * 0.965);
  return vec4(col, 1.0);
}
void main() {
  vec2 p = (v_uv - 0.5) * u_size;
  float a = u_pose.x, b = u_pose.y;
  float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
  // Yaw, then a slight look down onto the top face.
  mat3 yaw = mat3(ca, 0.0, -sa, 0.0, 1.0, 0.0, sa, 0.0, ca);
  mat3 tip = mat3(1.0, 0.0, 0.0, 0.0, cb, sb, 0.0, -sb, cb);
  pose = tip * yaw;
  vec4 sum = vec4(0.0);
  float w = 0.0;
  float bound = length(p) / (HALF * u_pose.z);
  if (bound > 1.80 || u_pose.w < 0.004) discard;
  for (int i = 0; i < 4; i++) {
    vec2 j = i == 0 ? vec2(-0.125, -0.375) : i == 1 ? vec2(0.375, -0.125) : i == 2 ? vec2(-0.375, 0.125) : vec2(0.125, 0.375);
    sum += trace((p + j) / u_pose.z);
  }
  if (sum.a < 0.5) discard;
  vec3 c = toPanel(sum.rgb / sum.a);
  gl_FragColor = vec4(c + grain(v_uv * u_size) / 255.0, sum.a * 0.25 * u_pose.w);
}
`;

// Scale figures and icons: one draw call per atlas, positioned in pixels.
const DECK_LABEL_VS =
  PREC +
  `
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
  PREC +
  `
varying vec2 v_uv;
varying vec4 v_col;
uniform sampler2D u_font;
void main() {
  float s = texture2D(u_font, v_uv).r;
  // v_col.a is this glyph's edge width, set from its size on the panel.
  gl_FragColor = vec4(v_col.rgb, smoothstep(0.5 - v_col.a, 0.5 + v_col.a, s));
}
`;

module.exports = { DECK_BG, DECK_CUBE, DECK_LABEL_VS, DECK_LABEL_FS };
