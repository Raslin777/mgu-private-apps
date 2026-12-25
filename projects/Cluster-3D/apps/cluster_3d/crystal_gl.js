'use strict';

// Crystal's fragment shaders. The scene was path traced one light at a time,
// so each layer below is real light transport through the cut stones, metal
// and lacquer. The shader only decides how strong each light is and what
// colour it has, then applies the same tone curve as the renderer.
//
// Everything is GLSL ES 1.00. The layers are registered 1:1 to the panel.

const PREC = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

const COMMON =
  PREC +
  `varying vec2 v_uv;
float sat(float x) { return clamp(x, 0.0, 1.0); }
`;

// Full scale of each layer in scene-linear light, from make_assets.py.
const CRYSTAL_BG =
  COMMON +
  `uniform sampler2D u_base;
uniform sampler2D u_keys_a;
uniform sampler2D u_keys_b;
uniform sampler2D u_stones;
uniform vec2 u_size;    // layer size in pixels
uniform vec4 u_key;     // four moving key lights, left to right
uniform vec4 u_tint;    // colour of the key lights, gain of the fixed light
uniform vec4 u_ring;    // speed, rpm, and the slower afterglow of both, in stones
uniform vec4 u_bars;    // boost, torque, oil, coolant, in stones
uniform vec4 u_more;    // fuel in stones, first red stone, shift flash, shift heat
uniform vec4 u_warn;    // fuel, oil, coolant, fade-in
uniform vec4 u_lo;      // scene-linear colours
uniform vec4 u_hi;
uniform vec4 u_red;
uniform vec4 u_flash;

const vec3 AMBER = vec3(1.0, 0.36, 0.03);

// Colour and strength of stone i when the reading stands at pos. Light that
// falls beside the stones passes a fractional i and a lower edge, which
// spreads the same colours over a few stones without a visible seam.
vec3 stone(float i, float edge, float pos, float glow, float red, vec3 lo, vec3 hi, float heat, float flash) {
  float d = (pos - i - 0.5) * edge + 0.5;
  float lit = sat(d);
  float t = clamp((i + 0.5) / max(pos, 1.0), 0.0, 1.0);
  vec3 c = mix(lo, hi, t * sqrt(t));
  c = mix(c, AMBER, heat * t);
  float s = lit * (1.7 + 2.3 * t * t);
  // The stone under the needle burns white and hands over smoothly.
  float tip = lit * sat(2.0 - d);
  c = mix(c, mix(mix(hi, AMBER, heat), vec3(1.0), 0.70), tip);
  s = mix(s, 6.5, tip);
  // Stones just left behind cool down instead of switching off.
  float after = sat(glow - i) * (1.0 - lit);
  // Unlit stones keep a trace of colour in their depths.
  vec3 e = c * s + lo * (after * 0.75 + 0.016);
  e = mix(e, u_red.rgb * mix(1.9, 7.0, lit), sat((i - red) * 2.0 + 1.0));
  // The shift cue replaces the reading's colour instead of tinting it.
  return mix(e, u_flash.rgb * (1.0 + 3.6 * flash), sat(flash * 2.5));
}

// Khronos PBR Neutral, the tone curve used for the concept renders.
vec3 tone(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < 0.76) return c;
  float p = 1.0 - 0.0576 / (peak - 0.52);
  c *= p / peak;
  return mix(vec3(p), c, 1.0 / (0.15 * (peak - p) + 1.0));
}

void main() {
  vec2 px = v_uv * u_size;
  vec2 uv = vec2(px.x / 1920.0, (px.y + 0.5 * (720.0 - u_size.y)) / 720.0);
  // Panel coordinates: hundredths of a unit, y up from the design center.
  vec2 w = vec2(px.x - 960.0, 0.5 * u_size.y - px.y) * 0.01;

  vec4 b = texture2D(u_base, uv);
  vec3 g = b.rgb * b.a;
  vec3 c = g * g * (1.6 * u_tint.a);

  vec4 ka = texture2D(u_keys_a, uv);
  vec4 kb = texture2D(u_keys_b, uv);
  vec4 k = vec4(ka.a, ka.g, kb.g, kb.a);
  c += u_tint.rgb * (0.8 * dot(k * k, u_key));

  // Body and filament light of the stones.
  vec4 st = texture2D(u_stones, uv);
  vec2 q = st.ag * st.ag * vec2(1.35, 3.2);
  if (q.x + q.y > 0.0004) {
    float ax = abs(w.x);
    float right = step(0.0, w.x);
    // The glow of a dial and of the bars beside it cross-fades between them.
    float bars = smoothstep(6.58, 6.86, ax);
    vec3 sum = vec3(0.0);
    if (bars > 0.0) {
      // Five bars of fifteen stones.
      float x = (ax - 6.892) * 7.335;
      x = right > 0.5 ? x : 15.0 - x;
      float top = step(-0.25, w.y);
      float low = 1.0 - step(-1.5, w.y);
      float v = right > 0.5 ? mix(mix(u_bars.w, u_more.x, low), u_bars.z, top) : mix(u_bars.y, u_bars.x, top);
      float hot = right > 0.5 ? mix(mix(u_warn.z, u_warn.x, low), u_warn.y, top) : 0.0;
      // An alarm takes over the colour completely and pulses in brightness.
      float on = step(0.01, hot);
      vec3 alarm = mix(u_red.rgb, AMBER, low);
      vec3 lo = mix(u_lo.rgb, alarm, on);
      vec3 hi = mix(u_hi.rgb, alarm, on);
      float y = w.y - (top > 0.5 ? 0.3592 : low > 0.5 ? -2.128 : -0.850);
      float inside = step(abs(y), 0.105);
      float s = clamp(x - 0.5, -0.49, 14.49);
      float i = mix(s, floor(s), inside);
      float edge = mix(0.28, 1.0, inside);
      vec3 e = stone(clamp(i, 0.0, 14.0), edge, v, 0.0, 99.0, lo, hi, 0.0, 0.0);
      if (inside > 0.5) e = mix(e, stone(min(i + 1.0, 14.0), edge, v, 0.0, 99.0, lo, hi, 0.0, 0.0), sat((s - i - 0.5) * 12.0 + 0.5));
      sum += bars * mix(1.0, hot, on) * e * (0.72 * q.x + 0.55 * q.y);
    }
    if (bars < 1.0) {
      vec2 d = vec2(w.x - (right * 2.0 - 1.0) * 3.869, w.y + 0.3329);
      float r2 = dot(d, d);
      float flash = u_more.z * right;
      if (r2 < 1.7) {
        sum += mix(mix(u_lo.rgb, u_hi.rgb, 0.12), u_flash.rgb * 3.0, flash) * q.x;
      } else {
        // Degrees clockwise from the first stone. The open side falls to an end.
        float a = mod(225.0 - degrees(atan(d.y, d.x)), 360.0);
        a = a > 315.0 ? 0.0 : min(a, 270.0);
        float s = clamp(a * 0.148148 - 0.5, -0.49, 39.49);
        // Facets belong to one stone. Light spilled on the metal blends.
        float r = sqrt(r2);
        float inside = step(1.93, r) * step(r, 2.64);
        float i = mix(s, floor(s), inside);
        float edge = mix(0.28, 1.0, inside);
        float pos = mix(u_ring.x, u_ring.y, right);
        float glow = mix(u_ring.z, u_ring.w, right);
        float red = mix(99.0, u_more.y, right);
        float heat = u_more.w * right;
        vec3 e = stone(max(i, 0.0), edge, pos, glow, red, u_lo.rgb, u_hi.rgb, heat, flash);
        if (inside > 0.5) e = mix(e, stone(min(i + 1.0, 39.0), edge, pos, glow, red, u_lo.rgb, u_hi.rgb, heat, flash), sat((s - i - 0.5) * 12.0 + 0.5));
        // The LED filament behind each stone is a little whiter than its glow.
        // Warm colours keep theirs, so red never washes out to pink.
        float m = max(e.r, max(e.g, e.b));
        float pale = 0.04 + 0.26 * (1.0 - sat((e.r - e.b) / max(m, 0.001)));
        sum += (1.0 - bars) * (e * (0.55 * q.x) + mix(e, vec3(m), pale) * q.y);
      }
    }
    c += u_warn.w * sum;
  }
  c = tone(c * u_warn.w);
  c = pow(max(c, 0.0), vec3(0.4545));
  // Less than one display step of ordered noise keeps black gradients smooth.
  float n = fract(52.9829189 * fract(dot(floor(px), vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
}
`;

// One dial: engraved scale, needle, hub light and turn signal.
const CRYSTAL_DIAL =
  COMMON +
  `uniform sampler2D u_art;
uniform vec4 u_cell;      // atlas rectangle
uniform vec2 u_size;
uniform vec4 u_centers;   // scale center and needle center in this layer
uniform vec4 u_dial;      // needle angle, first red angle, side, fade-in
uniform vec4 u_light;     // key light direction x and y, turn signal, shift flash
uniform vec4 u_ink;
uniform vec4 u_red;
uniform vec4 u_accent;
uniform vec4 u_needle;

float cover(float d) { return sat(d + 0.5); }

void main() {
  vec2 px = v_uv * u_size;
  vec2 p = vec2(px.x - u_centers.x, u_centers.y - px.y);
  float art = texture2D(u_art, u_cell.xy + v_uv * u_cell.zw).r;

  // Clockwise travel from the start of the scale, for both ends of the hand.
  float a = mod(3.92699 - atan(p.y, p.x), 6.28319);
  float at = mod(3.92699 - u_dial.x, 6.28319);
  float near = exp(-(a - at) * (a - at) * 22.0);
  // Whole numerals change colour at the redline. The scale is open below it.
  float edge = dot(p, p) < 24600.0 ? 0.10 : 0.015;
  float red = step(u_dial.y - edge, a) * step(a, 4.95);
  vec3 ink = mix(u_ink.rgb, u_red.rgb, red);
  ink = mix(ink, u_red.rgb, u_light.w);
  // Numerals brighten as the hand reaches them.
  float ia = art * mix(0.86, 1.0, near);
  vec3 col = ink;
  float alpha = ia;

  // Needle in panel pixels. The root is hidden by the hub.
  vec2 n = vec2(px.x - u_centers.z, u_centers.w - px.y);
  vec2 dir = vec2(cos(u_dial.x), sin(u_dial.x));
  float r = dot(n, dir);
  float s = dot(n, vec2(-dir.y, dir.x));
  float half_w = mix(mix(5.0, 2.7, sat((r - 99.0) / 61.0)), 0.7, sat((r - 160.0) / 25.0));
  float blade = cover(half_w - abs(s)) * cover(r - 99.0) * cover(185.0 - r);
  float reach = smoothstep(80.0, 112.0, r) * (1.0 - smoothstep(180.0, 196.0, r));
  float halo = exp(-s * s * 0.016) * reach;
  // Two polished faces meet in a lit ridge. Each face answers the key light.
  vec2 face = vec2(-dir.y, dir.x) * (s < 0.0 ? -1.0 : 1.0);
  float shade = 0.84 + 0.22 * dot(face, u_light.xy);
  vec3 hand = mix(u_needle.rgb, u_red.rgb, max(red * step(u_dial.y, at), u_light.w));
  vec3 metal = mix(hand * shade, vec3(1.0), 0.80 * cover(0.9 - abs(s)) + 0.12);
  float under = halo * 0.40;
  col = mix(col, hand, under * (1.0 - alpha) / max(under * (1.0 - alpha) + alpha, 0.001));
  alpha = alpha + under * (1.0 - alpha);
  col = mix(col, metal, blade);
  alpha = max(alpha, blade);

  // Turn signal in the open part of the scale.
  if (u_light.z > 0.004) {
    vec2 t = vec2(p.x * u_dial.z, p.y + 138.0) * 0.84;
    float head = max(-t.x, (abs(t.y) - (19.0 - t.x)) * 0.7071);
    float stem = max(abs(t.x + 9.0) - 10.0, abs(t.y) - 7.0);
    float d = min(head, stem);
    float arrow = cover(-d * 1.19);
    float bloom = exp(-length(max(abs(t) - vec2(12.0, 6.0), 0.0)) * 0.11) * 0.36;
    float ta = max(arrow, bloom) * u_light.z;
    vec3 green = mix(vec3(0.02, 0.86, 0.26), vec3(0.56, 1.0, 0.66), arrow * sat(-d * 0.16));
    col = mix(col, green, ta / max(ta + alpha * (1.0 - ta), 0.001));
    alpha = ta + alpha * (1.0 - ta);
  }
  gl_FragColor = vec4(col, alpha * u_dial.w);
}
`;

// Icon and label column. Icons take the accent colour, words the quiet ink.
const CRYSTAL_ART =
  COMMON +
  `uniform sampler2D u_art;
uniform vec4 u_cell;
uniform vec4 u_ink;
uniform vec4 u_accent;
uniform vec4 u_split;   // icon column width, rows that alarm (three)
uniform vec4 u_hot;     // alarm colour
uniform float u_alpha;
void main() {
  float a = texture2D(u_art, u_cell.xy + v_uv * u_cell.zw).r;
  float row = v_uv.y < 0.22 ? u_split.y : v_uv.y < 0.60 ? u_split.z : u_split.w;
  // The clock and odometer icons on the left stay quiet. Fuel alarms in amber.
  float quiet = v_uv.y > 0.60 && u_split.x < 0.0 ? 1.0 : 0.0;
  vec3 hot = v_uv.y > 0.60 ? vec3(1.0, 0.60, 0.12) : u_hot.rgb;
  vec3 c = v_uv.x < abs(u_split.x) && quiet < 0.5 ? (row > 0.01 ? hot * row : u_accent.rgb) : u_ink.rgb;
  gl_FragColor = vec4(c, a * u_alpha);
}
`;

// Page marks and the three M colours beside the drive mode.
const CRYSTAL_MARKS =
  COMMON +
  `uniform vec2 u_size;
uniform vec4 u_ink;
uniform vec4 u_accent;
uniform float u_page;    // -1 draws the stripes
uniform float u_alpha;
float cover(float d) { return sat(d + 0.5); }
void main() {
  vec2 px = v_uv * u_size;
  if (u_page < 0.0) {
    float x = px.x - (u_size.y - px.y) * 0.306 - 1.0;
    vec3 c = mix(vec3(0.36, 0.72, 0.94), vec3(0.11, 0.25, 0.62), cover(x - 7.4));
    c = mix(c, vec3(0.90, 0.13, 0.17), cover(x - 14.8));
    gl_FragColor = vec4(c, cover(x) * cover(22.2 - x) * u_alpha);
    return;
  }
  float x = px.x / 22.0;
  float i = floor(x);
  vec2 d = abs(vec2((x - i - 0.5) * 22.0, px.y - 0.5 * u_size.y)) - vec2(6.6, 0.0);
  float a = cover(1.8 - length(max(d, 0.0)));
  float on = 1.0 - step(0.5, abs(i - u_page));
  gl_FragColor = vec4(mix(u_ink.rgb * 0.62, u_accent.rgb, on), a * step(i, 3.5) * u_alpha);
}
`;

// G-force instrument with a glass marker, its recent path and the peak ring.
const CRYSTAL_G =
  COMMON +
  `uniform vec2 u_size;
uniform vec4 u_g;       // current and trailing position, -1 to 1
uniform vec4 u_scope;   // outer radius in pixels, peak 0 to 1, valid, alpha
uniform vec4 u_ink;
uniform vec4 u_accent;
float cover(float d) { return sat(d + 0.5); }
void main() {
  vec2 p = vec2(v_uv.x - 0.5, 0.5 - v_uv.y) * u_size;
  float r = length(p), R = u_scope.x;
  float ring = cover(0.75 - abs(r - R)) * 0.95 + cover(0.55 - abs(r - R * 0.5)) * 0.55;
  float cross_ = max(cover(0.5 - abs(p.x)), cover(0.5 - abs(p.y))) * step(r, R) * 0.34;
  // Four short graduations sit outside the rim.
  float notch = max(cover(1.0 - abs(p.x)), cover(1.0 - abs(p.y))) * step(R + 2.0, r) * step(r, R + 6.0);
  vec3 col = u_ink.rgb;
  float a = max(max(ring, cross_), notch * 0.8);
  float glow = sat(1.0 - r / R);
  a = max(a, glow * 0.05);
  float peak = cover(0.7 - abs(r - R * u_scope.y)) * step(0.04, u_scope.y) * u_scope.z;
  col = mix(col, u_accent.rgb, peak);
  a = max(a, peak * 0.75);
  // A short streak from where the marker was.
  vec2 g = u_g.xy * R, h = u_g.zw * R;
  vec2 v = g - h;
  float t = sat(dot(p - h, v) / max(dot(v, v), 0.01));
  float trail = exp(-length(p - h - v * t) * 0.42) * t * 0.55 * u_scope.z;
  float d = length(p - g);
  float ball = cover(R * 0.115 - d) * u_scope.z;
  float halo = exp(-d * d / (R * R * 0.045)) * 0.55 * u_scope.z;
  float light = max(trail, halo);
  col = mix(col, u_accent.rgb, sat(light / max(a, light + 0.001)));
  a = max(a, light);
  float shine = sat(1.0 - length(p - g - vec2(-0.03, 0.04) * R) / (R * 0.085));
  col = mix(col, mix(u_accent.rgb, vec3(1.0), 0.25 + 0.75 * shine), ball);
  a = max(a, ball);
  gl_FragColor = vec4(col, a * u_scope.w);
}
`;

// Distance-field text with an exact one-pixel edge and a shared baseline.
const CRYSTAL_TEXT =
  COMMON +
  `uniform sampler2D u_font;
uniform vec2 u_size;
uniform vec4 u_font_cells;  // columns, cell aspect, rows, edge pixels per unit of distance
uniform vec4 u_text[8];
uniform vec4 u_x[8];
uniform vec4 u_color;
uniform vec4 u_color2;
uniform vec2 u_scale2;      // size of the second style, line both styles share
float lane(vec4 v, int l) { return l == 0 ? v.x : l == 1 ? v.y : l == 2 ? v.z : v.w; }
void main() {
  vec2 g = vec2(v_uv.x * u_size.x / u_size.y, v_uv.y);
  float best = 0.0, second = 0.0;
  for (int i = 0; i < 8; i++) {
    // Only the blocks around the pixel: the centers rise and no glyph reaches 0.6 from its own.
    if (u_text[i].x < 0.0 || g.x < u_x[i].x - 0.6) break;
    if (u_text[i].w >= 0.0 && g.x > u_x[i].w + 0.6) continue;
    for (int l = 0; l < 4; l++) {
      float code = lane(u_text[i], l);
      if (code < 0.0) continue;
      float sec = step(1000.0, code);
      code -= sec * 1000.0;
      float sc = mix(1.0, u_scale2.x, sec);
      vec2 q = vec2((g.x - lane(u_x[i], l)) / (sc * u_font_cells.y) + 0.5, u_scale2.y + (g.y - u_scale2.y) / sc);
      if (q.x <= 0.0 || q.x >= 1.0 || q.y <= 0.0 || q.y >= 1.0) continue;
      float row = floor((code + 0.5) / u_font_cells.x);
      vec2 cell = vec2(code - row * u_font_cells.x, row);
      float d = texture2D(u_font, (cell + q) / u_font_cells.xz).r - 0.5;
      float cov = sat(d * u_font_cells.w * sc + 0.5);
      if (cov > best) { best = cov; second = sec; }
    }
  }
  vec4 c = mix(u_color, u_color2, second);
  gl_FragColor = vec4(c.rgb, c.a * best);
}
`;

module.exports = {
  CRYSTAL_BG: CRYSTAL_BG,
  CRYSTAL_DIAL: CRYSTAL_DIAL,
  CRYSTAL_ART: CRYSTAL_ART,
  CRYSTAL_MARKS: CRYSTAL_MARKS,
  CRYSTAL_G: CRYSTAL_G,
  CRYSTAL_TEXT: CRYSTAL_TEXT,
};
