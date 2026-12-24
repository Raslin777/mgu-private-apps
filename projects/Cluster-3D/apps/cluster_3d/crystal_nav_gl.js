'use strict';

// Crystal Deck Nav shaders. From back to front: the map's ground, roads and
// route as ribbons, the car, then the glass over them. The panel blends in
// display values: glass light plus the map times how clear the glass is there
// (tools/crystal_deck_nav/make_glass.js).
//
// The gauges use Crystal Deck's own shaders with one change: where the glass is
// clear they let the map through instead of painting over it.
//
// As in crystal_deck_gl.js, keep every shader short and free of loops.
const Deck = require('./crystal_deck_gl');
const N = require('./crystal_nav');
const f = (v) => { const s = String(Math.round(v * 1e5) / 1e5); return /[.e]/.test(s) ? s : s + '.0'; };
const v3 = (a) => 'vec3(' + a.map(f).join(', ') + ')';

function swap(code, from, to) {
  if (code.split(from).length !== 2) throw new Error('Crystal Deck shader changed: ' + from);
  return code.replace(from, to);
}
const CLEAR = 'uniform sampler2D u_clear;\nfloat clearAt(vec2 p) { return texture2D(u_clear, p / vec2(1920.0, 648.0)).a; }\n';
// Crystal Deck's gauge over the map: same light, premultiplied, open where the glass is.
function open(code) {
  return swap(swap(code, 'void show(vec3 lin, vec2 p) {', CLEAR + 'void show(vec3 lin, vec2 p) {'),
    '+ grain / 255.0, 1.0);', '+ grain / 255.0, 1.0 - clearAt(p));');
}
// The speed picture holds the old valley below the left wing's tip. Leave it out.
const NAV_SPEED = swap(open(Deck.DECK_SPEED), 'q.y < 215.0 &&', 'q.y < 215.0 && p.y < min(306.5, 575.0 - 0.709 * p.x) &&');
const NAV_REVS = open(Deck.DECK_REVS);
const NAV_TEMPS = open(Deck.DECK_TEMPS);
const NAV_FUEL = open(Deck.DECK_FUEL);

const G = N.GROUND;
const NAV_BG =
  `precision highp float;
varying vec2 v_uv;
uniform vec4 u_rect;
uniform vec2 u_fit;
void main() {
  vec2 q = u_rect.xy + v_uv * u_rect.zw;
  vec3 c = mix(${v3(G.far)}, ${v3(G.near)}, smoothstep(${f(G.from)}, ${f(G.to)}, (q.y - u_fit.x) / u_fit.y));
  float grain = fract(52.9829189 * fract(dot(floor(q), vec2(0.06711056, 0.00583715)))) - 0.5;
  gl_FragColor = vec4(c + grain / 255.0, 1.0);
}
`;

// All glass but the gauges' own areas, which draw theirs with the light in it.
const NAV_GLASS =
  Deck.DECK_BG.slice(0, Deck.DECK_BG.indexOf('void main()')) + CLEAR +
  `uniform vec4 u_hole0;
uniform vec4 u_hole1;
uniform vec4 u_hole2;
uniform vec4 u_hole3;
float inside(vec4 r, vec2 q) {
  vec2 a = step(r.xy, q) * step(q, r.xy + r.zw);
  return a.x * a.y;
}
void main() {
  vec2 q = u_rect.xy + v_uv * u_rect.zw;
  vec2 p = scene();
  float on = step(0.0, p.y) * step(p.y, 646.0);
  float keep = 1.0 - min(inside(u_hole0, q) + inside(u_hole1, q) + inside(u_hole2, q) + inside(u_hole3, q), 1.0);
  gl_FragColor = vec4(plate(p) * on, 1.0 - clearAt(p) * on) * keep;
}
`;

// A road's vertex sits on its centre line. Its width is set here, on the
// screen: as wide as the road really is, but never thinner than a line.
const NAV_ROAD_VS =
  `precision highp float;
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
uniform vec4 u_car;
uniform vec4 u_view;
uniform vec2 u_look;
varying vec2 v_px;
varying vec4 v_col;
varying float v_far;
vec3 eye(vec2 g) {
  vec2 d = g - u_car.xy;
  float ahead = d.x * u_car.z + d.y * u_car.w + u_view.w;
  return vec3(d.x * u_car.w - d.y * u_car.z, ahead * u_view.z - u_view.x * u_view.y, max(ahead * u_view.y + u_view.x * u_view.z, ${f(20)}));
}
void main() {
  vec3 c = eye(a_position.xy);
  vec3 e = eye(a_position.xy + a_normal.xy * a_position.z);
  vec3 t = eye(a_position.xy + vec2(-a_normal.y, a_normal.x) * 4.0);
  vec2 at = c.xy / c.z * ${f(N.FOCAL)};
  vec2 way = t.xy / t.z * ${f(N.FOCAL)} - at;
  vec2 across = vec2(way.y, -way.x) / max(length(way), 0.0001);
  float wide = max(abs(dot(e.xy / e.z * ${f(N.FOCAL)} - at, across)), a_normal.z * length(a_normal.xy));
  float reach = wide + u_look.x;
  at += across * a_texcoord.x * reach;
  v_px = vec2(a_texcoord.x * reach, wide);
  v_far = a_texcoord.y;
  float depth = c.z / u_view.x;
  v_col = vec4(a_color.rgb, mix(u_look.y, 1.0, step(0.75, a_color.a)) * exp(-depth * LOOK));
  gl_Position = u_mvp * vec4(at * c.z / ${f(N.FOCAL * 200)}, -c.z / 200.0, 1.0);
}
`;
// Streets carry their own fade in the second texture coordinate. The route's
// holds the metres along it, and it fades like a freeway.
const NAV_STREET_VS = swap(NAV_ROAD_VS, 'LOOK', 'a_texcoord.y');
const NAV_ROUTE_VS = swap(NAV_ROAD_VS, 'LOOK', '0.03');

const NAV_STREET_FS =
  `precision highp float;
varying vec2 v_px;
varying vec4 v_col;
void main() {
  gl_FragColor = vec4(v_col.rgb, v_col.a * clamp(v_px.y + 0.5 - abs(v_px.x), 0.0, 1.0) * min(1.0, v_px.y + 0.35));
}
`;

// The guided way: Crystal Deck's blue ribbon with its light, and a slow flow.
const NAV_ROUTE_FS =
  `precision highp float;
varying vec2 v_px;
varying vec4 v_col;
varying float v_far;
uniform float u_flow;
void main() {
  float d = abs(v_px.x) - v_px.y;
  float body = clamp(0.5 - d, 0.0, 1.0);
  float core = 1.0 - smoothstep(0.30, 0.95, abs(v_px.x) / max(v_px.y, 0.5));
  float flow = 0.5 + 0.5 * cos(v_far * 0.0349 - u_flow);
  vec3 c = mix(vec3(0.235, 0.570, 0.870), vec3(0.560, 0.810, 1.000), core * (0.72 + 0.28 * flow * flow));
  float glow = 0.60 * exp(-max(d, 0.0) * 0.19) * (1.0 - smoothstep(12.0, 19.0, d));
  gl_FragColor = vec4(mix(vec3(0.200, 0.520, 0.900), c, body), max(body * 0.97, glow) * v_col.a);
}
`;

// The car: Crystal Deck's arrow, from tools/crystal_deck/pack.py.
const NAV_ARROW =
  `precision highp float;
varying vec2 v_uv;
uniform vec2 u_size;
void main() {
  vec2 q = (v_uv - 0.5) * u_size;
  float s = abs(q.x);
  float d = max(s * 0.8 - (q.y + 20.0) * 0.6, (q.y - 7.0) * 0.921 - s * 0.39);
  float on = clamp(0.5 - d, 0.0, 1.0);
  vec3 c = mix(vec3(0.630, 0.862, 0.990), vec3(0.396, 0.682, 0.893), step(0.0, q.x));
  c += vec3(0.22, 0.17, 0.10) * (exp(-s * 0.55) + exp(-abs(d + 1.6) * 0.9));
  float shade = 0.55 * exp(-max(d, 0.0) * 0.16) * (1.0 - smoothstep(14.0, 24.0, d));
  gl_FragColor = vec4(min(c, 1.0) * on, max(on, shade));
}
`;

// A dark plate behind the street's name.
const NAV_PILL =
  `precision mediump float;
varying vec2 v_uv;
uniform vec2 u_size;
uniform float u_half;
void main() {
  vec2 q = abs((v_uv - 0.5) * u_size) - vec2(u_half - 13.0, 0.0);
  float d = length(vec2(max(q.x, 0.0), q.y)) - 13.0;
  float line = clamp(1.2 - abs(d + 0.6), 0.0, 1.0);
  gl_FragColor = vec4(mix(vec3(0.030, 0.045, 0.060), vec3(0.42, 0.52, 0.60), line * 0.55), clamp(0.5 - d, 0.0, 1.0) * 0.84);
}
`;

module.exports = { NAV_BG, NAV_GLASS, NAV_SPEED, NAV_REVS, NAV_TEMPS, NAV_FUEL, NAV_STREET_VS, NAV_STREET_FS, NAV_ROUTE_VS, NAV_ROUTE_FS, NAV_ARROW, NAV_PILL };
