'use strict';
/**
 * shaders_3d.js - Polished OLED-Black GLSL ES 1.00 shaders for Cluster 3D (v0.3.0).
 *
 * Strictly GLSL ES 1.00 for universal BMW iDrive 7 / iDrive 8 cluster-render compatibility.
 * Supports both classic round 3D pods and BMW F90 M5 open-bottom horseshoe 3D pods:
 *  - True #000000 OLED black backdrop with localized RPM shift aura
 *  - Anisotropic liquid-chrome & dark-titanium 3D bezels + emissive crimson pips/wedges
 *  - Watchmaker floating laser needles & classic F90 M5 full-length twin-rail hub needles
 *  - Volumetric 3D ribbed ruby-crimson dial trails + 2-stage Yellow -> Red shift-light flash
 *  - 3 distinct 3D perspective road modes: OEM obsidian bridge, Cyber ribbed, & Track curving molten-red
 *  - Active numeral halo glow on embedded 3D Eurostile dial labels
 *  - Motion-streaked 3D BMW M Drivelogic shift bars
 */

const PREC =
  '#version 100\n' +
  '#ifdef GL_FRAGMENT_PRECISION_HIGH\n' +
  'precision highp float;\n' +
  '#else\n' +
  'precision mediump float;\n' +
  '#endif\n' +
  // pow() is undefined for a negative base, and slower.
  'float sq(float x) { return x * x; }\n';

/* ---------- 1. True OLED Black Backdrop Shader (2D fullscreen quad, z=0) ---------- */
const BACKDROP_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec2 u_panelFit;\n' +
  'uniform vec2 u_size;\n' +
  'uniform vec4 u_accent;\n' +
  'uniform vec4 u_accent2;\n' +
  'uniform vec4 u_bg_base;\n' +
  'uniform float u_rpm_glow;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  vec3 col = u_bg_base.rgb;\n' +
  '  vec2 uv = v_uv + (v_uv - vec2(0.5,1.0)) * u_panelFit;\n' +
  '  vec2 rp = vec2((uv.x - 0.715) * 2.97, uv.y - 0.50);\n' +
  '  float dr = length(rp);\n' +
  '  float ringAura = exp(-sq((dr - 0.42) * 7.5));\n' +
  '  float shiftPulse = max(0.0, u_shift_flash);\n' +
  '  vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : u_accent.rgb;\n' +
  '  col += mix(u_accent.rgb, sCol, step(0.02, shiftPulse)) * ringAura * (u_rpm_glow * 0.16 + shiftPulse * 0.48);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);\n' +
  '}\n';

/* ---------- 2. Liquid-Chrome / Dark-Titanium 3D Bezel & Emblem Shader ---------- */
const LIT_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec3 a_normal;\n' +
  'attribute vec4 a_color;\n' +
  'uniform mat4 u_mvp;\n' +
  'uniform mat4 u_mv;\n' +
  'uniform mat4 u_normal;\n' +
  'varying vec3 v_norm;\n' +
  'varying vec3 v_view;\n' +
  'varying vec3 v_local;\n' +
  'varying vec4 v_col;\n' +
  'void main() {\n' +
  '  vec4 mvPos = u_mv * vec4(a_position, 1.0);\n' +
  '  v_view = -mvPos.xyz;\n' +
  '  v_norm = normalize((u_normal * vec4(a_normal, 0.0)).xyz);\n' +
  '  v_local = a_position;\n' +
  '  v_col = a_color;\n' +
  '  gl_Position = u_mvp * vec4(a_position, 1.0);\n' +
  '}\n';

const LIT_FS =
  PREC +
  'varying vec3 v_norm;\n' +
  'varying vec3 v_view;\n' +
  'varying vec3 v_local;\n' +
  'varying vec4 v_col;\n' +
  'uniform vec4 u_accent;\n' +
  'uniform vec4 u_tint;\n' +
  'uniform float u_metallic;\n' +
  'uniform float u_emissive;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  // Special emissive tag: vertex alpha in (0.78..0.92) marks self-lit crimson pips, redline/cold wedges, or hub glow\n' +
  '  if (v_col.a < 0.94 && v_col.a > 0.72) {\n' +
  '    vec3 emCol = v_col.rgb;\n' +
  '    if (u_shift_flash > 0.02) {\n' +
  '      vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : vec3(1.0, 0.06, 0.07);\n' +
  '      emCol = mix(emCol, sCol * 1.15, u_shift_flash * 0.80);\n' +
  '    }\n' +
  '    gl_FragColor = vec4(clamp(emCol, 0.0, 1.0), 1.0);\n' +
  '    return;\n' +
  '  }\n' +
  '  vec3 N = normalize(v_norm);\n' +
  '  vec3 V = normalize(v_view);\n' +
  '  vec3 L1 = normalize(vec3(-0.22, 0.84, 0.78));\n' +
  '  vec3 L2 = normalize(vec3(0.32, -0.55, 0.62));\n' +
  '  vec3 H1 = normalize(L1 + V);\n' +
  '  vec3 H2 = normalize(L2 + V);\n' +
  '  float diff1 = max(dot(N, L1), 0.0);\n' +
  '  float spec1 = pow(max(dot(N, H1), 0.0), mix(36.0, 128.0, u_metallic));\n' +
  '  float spec2 = pow(max(dot(N, H2), 0.0), 28.0);\n' +
  '  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.2);\n' +
  '  float ang = atan(v_local.y, v_local.x);\n' +
  '  float brush = 0.80 + 0.20 * cos(ang * 2.0 - 0.85);\n' +
  '  vec3 R = reflect(-V, N);\n' +
  '  float glintBand = smoothstep(0.16, 0.34, R.y) * smoothstep(0.60, 0.36, R.y);\n' +
  '  vec3 envCol = vec3(0.018, 0.022, 0.030) + vec3(0.95, 0.98, 1.0) * glintBand * 0.92;\n' +
  '  vec3 tint = u_tint.a > 0.01 ? u_tint.rgb : vec3(1.0);\n' +
  '  vec3 base = v_col.rgb * tint;\n' +
  '  vec3 lit = base * (0.16 + 0.66 * diff1 * brush);\n' +
  '  lit = mix(lit, lit * 0.35 + envCol * base * 1.25, u_metallic * (0.28 + 0.72 * fres));\n' +
  '  lit += vec3(0.97, 0.99, 1.0) * spec1 * mix(0.22, 1.15, u_metallic) * brush;\n' +
  '  lit += u_accent.rgb * spec2 * (0.20 + 0.42 * fres);\n' +
  '  lit += base * u_emissive;\n' +
  '  if (u_shift_flash > 0.02) {\n' +
  '    float rxy = length(v_local.xy);\n' +
  '    float rimMask = smoothstep(0.88, 1.00, rxy) + smoothstep(0.49, 0.46, rxy) * smoothstep(0.43, 0.46, rxy) * 0.72;\n' +
  '    vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : vec3(1.0, 0.06, 0.07);\n' +
  '    lit += sCol * clamp(rimMask, 0.0, 1.0) * u_shift_flash * 0.85;\n' +
  '  }\n' +
  '  gl_FragColor = vec4(clamp(lit, 0.0, 1.0), v_col.a);\n' +
  '}\n';

/* ---------- 3. Precision 3D Needle Shader (in-plane Z rotation in VS) ---------- */
const NEEDLE_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec3 a_normal;\n' +
  'attribute vec4 a_color;\n' +
  'uniform mat4 u_mvp;\n' +
  'uniform mat4 u_mv;\n' +
  'uniform mat4 u_normal;\n' +
  'uniform float u_angle;\n' +
  'varying vec3 v_norm;\n' +
  'varying vec3 v_view;\n' +
  'varying vec4 v_col;\n' +
  'varying float v_rad;\n' +
  'void main() {\n' +
  '  float c = cos(u_angle);\n' +
  '  float s = sin(u_angle);\n' +
  '  vec3 pos = vec3(a_position.x * c - a_position.y * s, a_position.x * s + a_position.y * c, a_position.z);\n' +
  '  vec3 nrm = vec3(a_normal.x * c - a_normal.y * s, a_normal.x * s + a_normal.y * c, a_normal.z);\n' +
  '  vec4 mvPos = u_mv * vec4(pos, 1.0);\n' +
  '  v_view = -mvPos.xyz;\n' +
  '  v_norm = normalize((u_normal * vec4(nrm, 0.0)).xyz);\n' +
  '  v_col = a_color;\n' +
  '  v_rad = a_position.x;\n' +
  '  gl_Position = u_mvp * vec4(pos, 1.0);\n' +
  '}\n';

const NEEDLE_FS =
  PREC +
  'varying vec3 v_norm;\n' +
  'varying vec3 v_view;\n' +
  'varying vec4 v_col;\n' +
  'varying float v_rad;\n' +
  'uniform vec4 u_accent;\n' +
  'uniform vec4 u_needle_col;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  vec3 N = normalize(v_norm);\n' +
  '  vec3 V = normalize(v_view);\n' +
  '  vec3 L1 = normalize(vec3(-0.28, 0.78, 0.86));\n' +
  '  vec3 L2 = normalize(vec3(0.45, -0.35, 0.72));\n' +
  '  vec3 H1 = normalize(L1 + V);\n' +
  '  vec3 H2 = normalize(L2 + V);\n' +
  '  float diff1 = max(dot(N, L1), 0.0);\n' +
  '  float spec1 = pow(max(dot(N, H1), 0.0), 96.0);\n' +
  '  float spec2 = pow(max(dot(N, H2), 0.0), 28.0);\n' +
  '  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.8);\n' +
  '  float isCore = step(0.25, v_col.r - v_col.b);\n' +
  '  vec3 R = reflect(-V, N);\n' +
  '  float env = smoothstep(0.10, 0.35, R.y) * smoothstep(0.75, 0.38, R.y);\n' +
  '  vec3 metalCol = v_col.rgb * (0.24 + 0.68 * diff1) + vec3(0.96, 0.98, 1.0) * (spec1 * 1.20 + env * 0.62);\n' +
  '  metalCol += u_accent.rgb * (spec2 * 0.28 + fres * 0.22);\n' +
  '  vec3 coreBase = u_needle_col.a > 0.01 ? u_needle_col.rgb : vec3(1.0, 0.06, 0.08);\n' +
  '  vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : vec3(1.0, 0.06, 0.08);\n' +
  '  if (u_shift_flash > 0.02) coreBase = mix(coreBase, mix(sCol, vec3(1.0, 0.98, 0.92), 0.55), u_shift_flash);\n' +
  '  float tipHeat = smoothstep(0.68, 0.94, v_rad);\n' +
  '  vec3 coreCol = coreBase * (0.98 + 0.35 * diff1) + vec3(1.0, 0.78, 0.62) * (spec1 * 0.75 + tipHeat * 0.78);\n' +
  '  vec3 col = mix(metalCol, coreCol, isCore);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), v_col.a);\n' +
  '}\n';

/* ---------- 4. 3D Volumetric Ribbed Trail + 2-Stage Shift-Light Flash Shader ---------- */
const ARC_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec2 a_texcoord;\n' +
  'uniform mat4 u_mvp;\n' +
  'varying vec2 v_uv;\n' +
  'void main() {\n' +
  '  v_uv = a_texcoord;\n' +
  '  gl_Position = u_mvp * vec4(a_position, 1.0);\n' +
  '}\n';

const ARC_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform float u_progress;\n' +
  'uniform float u_red_from;\n' +
  'uniform vec4 u_color_lo;\n' +
  'uniform vec4 u_color_hi;\n' +
  'uniform vec4 u_color_red;\n' +
  'uniform float u_warn_pulse;\n' +
  'uniform float u_shift_mode;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  float s = v_uv.x;\n' +
  '  float r = v_uv.y;\n' +
  '  float edgeSoft = smoothstep(0.0, 0.14, r) * smoothstep(1.0, 0.92, r);\n' +
  '  float ribs = 0.76 + 0.24 * smoothstep(0.18, 0.50, fract(s * 64.0));\n' +
  '  vec4 col = vec4(0.03, 0.035, 0.05, 0.14 * edgeSoft * smoothstep(0.45, 0.88, r));\n' +
  '  if (u_red_from < 0.99 && s >= u_red_from) {\n' +
  '    float redLip = smoothstep(0.80, 0.93, r) * smoothstep(1.0, 0.93, r);\n' +
  '    col = mix(col, vec4(u_color_red.rgb * 0.95, 0.88), redLip);\n' +
  '  }\n' +
  '  // Two-stage RPM shift-light strobe: flashes YELLOW (PREP) then blazing RED (SHIFT)!\n' +
  '  if (u_shift_mode > 0.5 && u_shift_flash > 0.02) {\n' +
  '    vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : vec3(1.0, 0.04, 0.06);\n' +
  '    float flashBody = smoothstep(0.04, 0.88, r) * edgeSoft * ribs;\n' +
  '    float ridgeLaser = exp(-sq((r - 0.88) * 17.0));\n' +
  '    float innerLaser = exp(-sq((r - 0.10) * 20.0)) * 0.70;\n' +
  '    vec3 flashCol = sCol * (0.88 + 0.45 * pow(r, 1.35)) + mix(sCol, vec3(1.0, 0.98, 0.90), 0.58) * (ridgeLaser * 0.92 + innerLaser * 0.45);\n' +
  '    float fa = clamp((flashBody * 0.84 + ridgeLaser * 0.98 + innerLaser * 0.65) * u_shift_flash, 0.0, 1.0);\n' +
  '    gl_FragColor = vec4(clamp(flashCol, 0.0, 1.0), fa);\n' +
  '    return;\n' +
  '  }\n' +
  '  // Volumetric 3D ribbed ruby trail sweeping behind needle with raised glowing laser ridge!\n' +
  '  float arcCoverage = 1.0 - smoothstep(u_progress - 0.004, u_progress + 0.002, s);\n' +
  '  if (arcCoverage > 0.001 && u_progress > 0.002) {\n' +
  '    float distBehind = max(0.0, u_progress - s);\n' +
  '    float cometWake = exp(-distBehind * 5.8);\n' +
  '    float hotLeading = exp(-distBehind * 26.0);\n' +
  '    float normT = clamp(s / max(u_red_from, 0.1), 0.0, 1.0);\n' +
  '    vec3 deepRuby = u_color_lo.rgb * 0.74;\n' +
  '    vec3 brightTrail = mix(u_color_lo.rgb, u_color_hi.rgb, normT);\n' +
  '    if (u_red_from < 0.99 && s >= u_red_from) {\n' +
  '      brightTrail = mix(brightTrail, u_color_red.rgb, smoothstep(u_red_from, min(1.0, u_red_from + 0.06), s));\n' +
  '    }\n' +
  '    vec3 baseCol = mix(deepRuby, brightTrail * 1.15, 0.35 + 0.65 * cometWake);\n' +
  '    float slopeGlow = smoothstep(0.06, 0.86, r) * pow(r, 1.55) * edgeSoft * ribs;\n' +
  '    float ridgeTube = exp(-sq((r - 0.88) * 19.0));\n' +
  '    float innerRim = exp(-sq((r - 0.12) * 22.0)) * 0.42 * (0.35 + 0.65 * cometWake);\n' +
  '    vec3 lit = baseCol * (0.80 + 0.56 * cometWake) + mix(baseCol, vec3(1.0, 0.78, 0.68), 0.55) * (ridgeTube * (0.48 + 0.52 * cometWake) + hotLeading * r * 0.75);\n' +
  '    if (u_warn_pulse > 0.01) lit = mix(lit, vec3(1.0, 0.35, 0.05), u_warn_pulse);\n' +
  '    float alpha = clamp((slopeGlow * (0.48 + 0.44 * cometWake) + ridgeTube * (0.58 + 0.40 * cometWake) + innerRim + hotLeading * 0.38 * r) * arcCoverage, 0.0, 1.0);\n' +
  '    col = vec4(mix(col.rgb, lit, alpha), max(col.a, alpha));\n' +
  '  }\n' +
  '  gl_FragColor = vec4(clamp(col.rgb, 0.0, 1.0), col.a);\n' +
  '}\n';

/* ---------- 5. 3D Perspective Road (3 Distinct Styles + Dynamic Speed Red + Lateral Curvature) ---------- */
const ROAD_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec2 a_texcoord;\n' +
  'uniform mat4 u_mvp;\n' +
  'uniform vec2 u_roadWindow;\n' +
  'uniform float u_curve;\n' +
  'varying float v_roadFade;\n' +
  'varying vec2 v_uv;\n' +
  'void main() {\n' +
  '  v_uv = a_texcoord;\n' +
  '  vec3 p = a_position;\n' +
  '  float dist = a_texcoord.y;\n' +
  '  p.x += u_curve * dist * dist * 0.55;\n' +
  '  gl_Position = u_mvp * vec4(p, 1.0);\n' +
  '  float y = 323.0 * (1.0 - gl_Position.y / gl_Position.w);\n' +
  '  v_roadFade = smoothstep(0.0, 24.0, min(y - u_roadWindow.x, u_roadWindow.y - y));\n' +
  '}\n';

const ROAD_FS =
  PREC +
  'varying float v_roadFade;\n' +
  'varying vec2 v_uv;\n' +
  'uniform float u_scroll;\n' +
  'uniform vec4 u_accent;\n' +
  'uniform vec4 u_accent2;\n' +
  'uniform float u_speed_norm;\n' +
  'uniform float u_road_speed_red;\n' +
  'uniform float u_road_style;\n' +
  'void main() {\n' +
  '  float x = v_uv.x;\n' +
  '  float y = v_uv.y;\n' +
  '  float ax = abs(x);\n' +
  '  float spdHeat = smoothstep(0.05, 0.85, u_speed_norm);\n' +
  '  vec3 coolCol = mix(vec3(0.32, 0.38, 0.48), u_accent2.rgb, 0.45);\n' +
  '  vec3 hotRed  = vec3(1.0, 0.07, 0.08);\n' +
  '  vec3 roadCol = u_road_speed_red > 0.5 ? mix(coolCol, hotRed, spdHeat) : mix(u_accent2.rgb, u_accent.rgb, 0.5 + 0.5 * spdHeat);\n' +
  '  // Style 0: BMW F90 M5 Heritage Glossy Obsidian 3D Bridge + Chrome/Red Rails + Horizon Red Slot Light\n' +
  '  if (u_road_style < 0.5) {\n' +
  '    float nearFade = smoothstep(0.08, 0.24, y);\n' +
  '    float topFade  = smoothstep(0.86, 0.76, y);\n' +
  '    float deckMask = nearFade * topFade;\n' +
  '    // Subtle dark satin metallic bridge surface & outer shoulders\n' +
  '    float insideLane = smoothstep(0.82, 0.72, ax);\n' +
  '    float shoulder = smoothstep(0.99, 0.84, ax) * (1.0 - insideLane);\n' +
  '    vec3 deckCol = vec3(0.032, 0.036, 0.046) * (0.35 + 0.65 * y) * (insideLane * 0.75 + shoulder * 1.15);\n' +
  '    // Iconic chrome outer rail + vivid glowing crimson inner undercut strip\n' +
  '    float chromeRail = smoothstep(0.022, 0.004, abs(ax - 0.79));\n' +
  '    float redStrip   = smoothstep(0.030, 0.006, abs(ax - 0.755));\n' +
  '    float redBloom   = exp(-sq((ax - 0.76) * 14.0));\n' +
  '    // Iconic glowing horizontal crimson horizon slot light directly beneath the center gear\n' +
  '    float horBar = exp(-sq((y - 0.78) * 32.0)) * smoothstep(0.76, 0.15, ax);\n' +
  '    float horGlow = exp(-sq((y - 0.76) * 9.0)) * exp(-x * x * 3.2);\n' +
  '    vec3 c = deckCol;\n' +
  '    c += vec3(0.88, 0.91, 0.96) * chromeRail * 0.92;\n' +
  '    c += mix(vec3(0.95, 0.12, 0.12), hotRed, spdHeat) * (redStrip * (0.85 + 0.35 * spdHeat) + redBloom * (0.28 + 0.45 * spdHeat));\n' +
  '    c += mix(vec3(1.0, 0.18, 0.14), vec3(1.0, 0.06, 0.06), spdHeat) * (horBar * (0.95 + 0.30 * spdHeat) + horGlow * (0.38 + 0.42 * spdHeat));\n' +
  '    // Subtle scrolling speed pulse reflection down center obsidian deck when moving fast\n' +
  '    float speedPulse = smoothstep(0.86, 0.98, fract(y * 7.0 - u_scroll)) * insideLane * spdHeat * 0.16;\n' +
  '    c += hotRed * speedPulse;\n' +
  '    float a = clamp((insideLane * 0.55 + shoulder * 0.65 + chromeRail + redStrip + redBloom * 0.65) * deckMask + (horBar + horGlow * 0.75) * smoothstep(0.96, 0.80, y), 0.0, 1.0);\n' +
  '    gl_FragColor = vec4(clamp(c, 0.0, 1.0), a * v_roadFade);\n' +
  '    return;\n' +
  '  }\n' +
  '  // Styles 1 & 2: Cyber Ribbed Red Highway (1) & Molten Track Curving Highway (2)\n' +
  '  float isTrack = step(1.5, u_road_style);\n' +
  '  float horizonFade = smoothstep(0.98, 0.18, y);\n' +
  '  float nearFade = smoothstep(0.08, 0.24, y);\n' +
  '  float sideMask = smoothstep(0.99, 0.85, ax);\n' +
  '  float mask = horizonFade * nearFade * sideMask;\n' +
  '  float railDist = abs(ax - 0.80);\n' +
  '  float railCore = smoothstep(0.024, 0.004, railDist);\n' +
  '  float railHalo = exp(-railDist * railDist * 260.0);\n' +
  '  // Outer secondary guardrail beam for Track style (Concept C)\n' +
  '  float rail2 = isTrack * smoothstep(0.018, 0.004, abs(ax - 0.86)) * 0.75;\n' +
  '  vec3 col = vec3(0.0);\n' +
  '  float centerGlow = exp(-x * x * 3.0) * smoothstep(0.08, 0.68, y) * smoothstep(0.97, 0.65, y);\n' +
  '  col += roadCol * centerGlow * (0.14 + 0.42 * spdHeat + isTrack * 0.22);\n' +
  '  vec3 railCoreCol = mix(vec3(0.86, 0.88, 0.94), vec3(1.0, 0.72, 0.68), spdHeat * u_road_speed_red);\n' +
  '  col += railCoreCol * (railCore * (0.76 + 0.24 * spdHeat) + rail2);\n' +
  '  col += roadCol * railHalo * (0.45 + 0.95 * spdHeat);\n' +
  '  float zCoord = y * 13.0 - u_scroll;\n' +
  '  float fz = fract(zCoord);\n' +
  '  float dash = smoothstep(0.28, 0.34, fz) * smoothstep(0.80, 0.74, fz);\n' +
  '  float centerLine = smoothstep(0.022, 0.004, ax) * mix(dash, 0.88, isTrack * 0.65);\n' +
  '  float centerBloom = exp(-ax * ax * 180.0) * mix(dash, 0.9, isTrack * 0.5);\n' +
  '  col += mix(vec3(1.0, 0.78, 0.72), roadCol, 0.30) * centerLine * (0.55 + 0.45 * spdHeat);\n' +
  '  col += roadCol * centerBloom * (0.35 + 0.50 * spdHeat);\n' +
  '  // Crisp horizontal cyber speed ribs scrolling toward driver\n' +
  '  float ribFreq = mix(1.0, 1.5, isTrack);\n' +
  '  float rib = smoothstep(0.82, 0.96, fract(zCoord * ribFreq)) * smoothstep(0.79, 0.68, ax);\n' +
  '  col += roadCol * rib * (0.18 + 0.42 * spdHeat + isTrack * 0.20);\n' +
  '  // Subtle molten horizon line for Track style\n' +
  '  float trackHor = isTrack * exp(-sq((y - 0.82) * 16.0)) * exp(-x * x * 1.4);\n' +
  '  col += hotRed * trackHor * (0.45 + 0.40 * spdHeat);\n' +
  '  float alpha = clamp((railCore + rail2 + railHalo * 0.82 + centerLine * 0.92 + centerBloom * 0.65 + rib * 0.72 + centerGlow * 0.62) * mask + trackHor * 0.65, 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), alpha * v_roadFade);\n' +
  '}\n';

/* ---------- 6. 3D Shift-Light Visor Bar Shader ---------- */
const SHIFT_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec2 a_texcoord;\n' +
  'uniform mat4 u_mvp;\n' +
  'varying vec2 v_uv;\n' +
  'void main() {\n' +
  '  v_uv = a_texcoord;\n' +
  '  gl_Position = u_mvp * vec4(a_position, 1.0);\n' +
  '}\n';

const SHIFT_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform float u_progress;\n' +
  'uniform float u_flash;\n' +
  'uniform float u_alpha;\n' +
  'uniform vec4 u_accent;\n' +
  'void main() {\n' +
  '  if (u_alpha < 0.01) discard;\n' +
  '  float n = 11.0;\n' +
  '  float cell = floor(v_uv.x * n);\n' +
  '  float lx = fract(v_uv.x * n) - 0.5;\n' +
  '  float ly = v_uv.y - 0.5;\n' +
  '  float pill = smoothstep(0.36, 0.24, abs(lx)) * smoothstep(0.38, 0.20, abs(ly));\n' +
  '  float distFromEdge = min(cell, n - 1.0 - cell);\n' +
  '  float rank = (distFromEdge + 0.5) / 6.0;\n' +
  '  bool lit = u_flash > 0.5 ? true : (u_flash < -0.5 ? false : (u_progress >= rank && u_progress > 0.05));\n' +
  '  vec3 ledCol = distFromEdge < 2.0 ? vec3(0.10, 0.92, 0.42) :\n' +
  '                distFromEdge < 4.0 ? vec3(1.00, 0.72, 0.08) : vec3(1.00, 0.12, 0.12);\n' +
  '  vec3 offCol = vec3(0.06, 0.07, 0.10);\n' +
  '  vec3 col = lit ? ledCol : offCol;\n' +
  '  float glow = lit ? exp(-(lx * lx * 11.0 + ly * ly * 8.0)) * 0.65 : 0.0;\n' +
  '  float alpha = clamp((pill * (lit ? 0.98 : 0.30) + glow) * u_alpha, 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(clamp(col + ledCol * glow * 0.5, 0.0, 1.0), alpha);\n' +
  '}\n';

/* ---------- 7. 3D Embedded SDF Dial Numerals Shader (with Active Needle Halo Glow!) ---------- */
const DIAL_TEXT_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec2 a_texcoord;\n' +
  'attribute vec4 a_color;\n' +
  'uniform mat4 u_mvp;\n' +
  'varying vec2 v_uv;\n' +
  'varying vec4 v_col;\n' +
  'varying vec2 v_pos;\n' +
  'void main() {\n' +
  '  v_uv = a_texcoord;\n' +
  '  v_col = a_color;\n' +
  '  v_pos = a_position.xy;\n' +
  '  gl_Position = u_mvp * vec4(a_position, 1.0);\n' +
  '}\n';

const DIAL_TEXT_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'varying vec4 v_col;\n' +
  'varying vec2 v_pos;\n' +
  'uniform sampler2D u_font;\n' +
  'uniform float u_alpha;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'uniform float u_needle_ang;\n' +
  'uniform float u_halo_on;\n' +
  'void main() {\n' +
  '  float s = texture2D(u_font, v_uv).r;\n' +
  '  float a = smoothstep(0.44, 0.56, s);\n' +
  '  // Subtle active numeral backlit halo right where the needle points!\n' +
  '  float nearNeedle = 0.0;\n' +
  '  if (u_halo_on > 0.5) {\n' +
  '    float ang = atan(v_pos.y, v_pos.x);\n' +
  '    float diff = abs(atan(sin(ang - u_needle_ang), cos(ang - u_needle_ang)));\n' +
  '    nearNeedle = exp(-diff * diff * 26.0);\n' +
  '  }\n' +
  '  float haloA = smoothstep(0.20, 0.48, s) * nearNeedle * 0.72;\n' +
  '  float outA = max(a, haloA) * v_col.a * u_alpha;\n' +
  '  if (outA < 0.01) discard;\n' +
  '  vec3 col = v_col.rgb;\n' +
  '  vec3 haloCol = vec3(1.0, 0.42, 0.36);\n' +
  '  col = mix(haloCol, mix(col, vec3(1.0), nearNeedle * 0.55), a);\n' +
  '  vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : vec3(1.0, 0.18, 0.14);\n' +
  '  if (u_shift_flash > 0.02) col = mix(col, mix(sCol, vec3(1.0), 0.35), u_shift_flash * 0.72);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), outA);\n' +
  '}\n';

/* ---------- 8. 3D Holographic G-Force Reticle Shader ---------- */
const GFORCE_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec2 a_texcoord;\n' +
  'uniform mat4 u_mvp;\n' +
  'varying vec2 v_uv;\n' +
  'void main() {\n' +
  '  v_uv = a_texcoord;\n' +
  '  gl_Position = u_mvp * vec4(a_position, 1.0);\n' +
  '}\n';

const GFORCE_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform float u_alpha;\n' +
  'uniform vec2 u_g;\n' +
  'uniform vec4 u_accent;\n' +
  'uniform vec4 u_accent2;\n' +
  'void main() {\n' +
  '  if (u_alpha < 0.01) discard;\n' +
  '  vec2 p = v_uv * 2.0 - 1.0;\n' +
  '  float r = length(p);\n' +
  '  float ring1 = smoothstep(0.028, 0.006, abs(r - 0.88));\n' +
  '  float ring2 = smoothstep(0.020, 0.005, abs(r - 0.46));\n' +
  '  float ring3 = smoothstep(0.016, 0.004, abs(r - 0.16));\n' +
  '  float crossH = smoothstep(0.014, 0.003, abs(p.y)) * step(r, 0.96);\n' +
  '  float crossV = smoothstep(0.014, 0.003, abs(p.x)) * step(r, 0.96);\n' +
  '  float discGlow = exp(-r * r * 3.0) * 0.22;\n' +
  '  vec2 gp = clamp(u_g, vec2(-0.82), vec2(0.82));\n' +
  '  float dBall = length(p - gp);\n' +
  '  float ball = smoothstep(0.11, 0.04, dBall);\n' +
  '  float halo = exp(-dBall * dBall * 20.0);\n' +
  '  vec3 gridCol = mix(u_accent2.rgb, u_accent.rgb, 0.55);\n' +
  '  vec3 col = gridCol * (ring1 * 0.85 + ring2 * 0.50 + ring3 * 0.35 + (crossH + crossV) * 0.32 + discGlow);\n' +
  '  col += mix(u_accent.rgb, vec3(1.0, 0.92, 0.88), ball) * (ball + halo * 0.90);\n' +
  '  float a = clamp((ring1 * 0.92 + ring2 * 0.58 + ring3 * 0.38 + (crossH + crossV) * 0.34 + discGlow + ball + halo * 0.78) * u_alpha, 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), a);\n' +
  '}\n';

/* ---------- 9. 3D Motion-Streaked BMW M Drivelogic Shift Bars Shader ---------- */
const DRIVELOGIC_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform float u_alpha;\n' +
  'uniform vec4 u_accent;\n' +
  'void main() {\n' +
  '  if (u_alpha < 0.01) discard;\n' +
  '  // v_uv.x = 0 (solid bright inner edge) -> 1 (motion-streaked outer tail)\n' +
  '  // v_uv.y = 0..1 across each bar height\n' +
  '  float edgeY = smoothstep(0.0, 0.14, v_uv.y) * smoothstep(1.0, 0.86, v_uv.y);\n' +
  '  float coreX = smoothstep(0.0, 0.06, v_uv.x) * (1.0 - smoothstep(0.45, 0.98, v_uv.x));\n' +
  '  float highlight = 0.82 + 0.18 * smoothstep(0.35, 0.85, v_uv.y);\n' +
  '  vec3 col = mix(vec3(0.86, 0.90, 0.96), vec3(1.0), highlight);\n' +
  '  float a = clamp(edgeY * coreX * u_alpha, 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(col, a);\n' +
  '}\n';

/* ---------- 10. 2D SDF Text HUD Shader ---------- */
const TEXT_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec2 u_size;\n' +
  'uniform float u_keep;\n' +
  'vec2 uvDrawn() { return vec2(v_uv.x, v_uv.y * (u_keep > 0.0 ? u_keep : 1.0)); }\n' +
  'vec2 px() { return uvDrawn() * u_size; }\n' +
  'vec4 over(vec4 dst, vec4 src) { float a = src.a + dst.a * (1.0 - src.a); return vec4((src.rgb * src.a + dst.rgb * dst.a * (1.0 - src.a)) / max(a, 1e-5), a); }\n' +
  'uniform sampler2D u_font;\n' +
  'uniform vec3 u_font_cells;\n' +
  'float sdfAt(float code, vec2 g) {\n' +
  '  if (abs(g.x) > 0.5 * u_font_cells.y || g.y < 0.0 || g.y > 1.0) return 0.0;\n' +
  '  float row = floor(code / u_font_cells.x);\n' +
  '  float col = code - row * u_font_cells.x;\n' +
  '  vec2 uv = vec2((col + 0.5 + g.x / u_font_cells.y) / u_font_cells.x, (row + g.y) / u_font_cells.z);\n' +
  '  return texture2D(u_font, uv).r;\n' +
  '}\n' +
  'float glyphCov(float s, float h) { float w = 2.0 / max(h, 1.0); return smoothstep(0.5 - w, 0.5 + w, s); }\n' +
  'uniform vec4 u_text[8];\n' +
  'uniform vec4 u_x[8];\n' +
  'uniform vec4 u_color;\n' +
  'uniform vec4 u_color2;\n' +
  'uniform vec4 u_glow;\n' +
  'uniform float u_scale2;\n' +
  'float lane(vec4 v, float l) { return l < 0.5 ? v.x : l < 1.5 ? v.y : l < 2.5 ? v.z : v.w; }\n' +
  'void main() {\n' +
  '  float h = u_size.y;\n' +
  '  vec2 g = px() / h;\n' +
  '  float best = 0.0; float bestSec = 0.0;\n' +
  // layoutLine packs visible glyphs contiguously, then pads with -1.
  // A block with no first glyph also ends the line for every pixel.
  '  for (int i = 0; i < 8; i++) {\n' +
  // The centers rise along the line and no glyph reaches 0.6 from its own, so a
  // pixel only looks at the blocks around it. The picture is the same without this.
  '    if (u_text[i].x < 0.0 || g.x < u_x[i].x - 0.6) break;\n' +
  '    if (u_text[i].w >= 0.0 && g.x > u_x[i].w + 0.6) continue;\n' +
  '    for (int l = 0; l < 4; l++) {\n' +
  '      float code = lane(u_text[i], float(l));\n' +
  '      if (code < 0.0) continue;\n' +
  '      float sec = code >= 1000.0 ? 1.0 : 0.0;\n' +
  '      float c = code - sec * 1000.0;\n' +
  '      float cx = lane(u_x[i], float(l));\n' +
  '      float sc = sec > 0.5 ? u_scale2 : 1.0;\n' +
  '      vec2 q = vec2((g.x - cx) / sc, 1.0 - (1.0 - g.y) / sc);\n' +
  '      if (abs(q.x) > 0.6 || q.y < -0.05 || q.y > 1.05) continue;\n' +
  '      float s = sdfAt(c, q);\n' +
  '      if (s > best) { best = s; bestSec = sec; }\n' +
  '    }\n' +
  '  }\n' +
  '  float a = glyphCov(best, h);\n' +
  '  vec4 c = bestSec > 0.5 ? u_color2 : u_color;\n' +
  '  vec4 col = vec4(c.rgb, c.a * a);\n' +
  '  if (u_glow.w > 0.0) {\n' +
  '    float ga = smoothstep(0.2, 0.5, best) * u_glow.w * (1.0 - a);\n' +
  '    col = over(vec4(u_glow.rgb, ga), col);\n' +
  '  }\n' +
  '  gl_FragColor = col;\n' +
  '}\n';

/* ---------- 11. Bottom strip black notch band ---------- */
const BAND_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec2 u_size;\n' +
  'uniform vec4 u_notch;\n' +
  'void main() {\n' +
  '  vec2 p = v_uv * u_size;\n' +
  '  if (p.x >= u_notch.x && p.x < u_notch.y && p.y > u_notch.z) { gl_FragColor = vec4(0.0); return; }\n' +
  '  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);\n' +
  '}\n';

/* ==========================================================================
 *  BMW VISION NEUE-M 3D MULTI-LAYER & 3-MODE ADAPTIVE SHADERS (ECO / COMFORT / SPORT)
 * ========================================================================== */

/* ---------- 12. Vision Adaptive Atmospheric Cockpit Backdrop (z=0) ---------- */
const VISION_BG_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec2 u_panelFit;\n' +
  'uniform vec2 u_size;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'uniform float u_mode_id;\n' +
  'uniform float u_rpm_glow;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  // Pure #000000 OLED black cockpit base\n' +
  '  vec3 col = vec3(0.0);\n' +
  '  float x = v_uv.x + (v_uv.x - 0.5) * u_panelFit.x;\n' +
  '  float y = v_uv.y + (v_uv.y - 1.0) * u_panelFit.y;\n' +
  '  float cx = abs(x - 0.5) * 2.0;\n' +
  '  // Iconic BMW iDrive 8 / Neue Klasse upper sculpted ambient dash light blade\n' +
  '  float archY = 0.042 + pow(cx, 2.2) * 0.055;\n' +
  '  float topBlade = exp(-sq((y - archY) * 95.0)) * smoothstep(0.96, 0.25, cx);\n' +
  '  float topHalo  = exp(-sq((y - archY) * 16.0)) * smoothstep(0.98, 0.18, cx);\n' +
  '  // In Sport (mode_id >= 1.5), weave subtle BMW M tri-color shimmer into outer ambient brow\n' +
  '  vec3 browCol = u_mode_col.rgb;\n' +
  '  if (u_mode_id > 1.5) {\n' +
  '    vec3 mBlue = vec3(0.14, 0.58, 1.0);\n' +
  '    vec3 mNavy = vec3(0.10, 0.24, 0.82);\n' +
  '    float mBand = smoothstep(0.32, 0.58, cx) * smoothstep(0.86, 0.62, cx);\n' +
  '    browCol = mix(u_mode_col.rgb, mix(mBlue, mNavy, smoothstep(0.42, 0.68, cx)), mBand * 0.68);\n' +
  '  }\n' +
  '  col += mix(browCol, vec3(1.0), 0.35) * topBlade * 0.55;\n' +
  '  col += browCol * topHalo * 0.14;\n' +
  '  // Subtle lower cockpit floor ambient reflection beneath center console\n' +
  '  float botGlow = exp(-sq((y - 0.94) * 12.0)) * exp(-sq((x - 0.5) * 3.4));\n' +
  '  col += u_mode_col2.rgb * botGlow * 0.16;\n' +
  '  // Localized RPM shift-flash aura tightly hugging right tachometer wing\n' +
  '  vec2 rp = vec2((x - 0.715) * 2.97, y - 0.50);\n' +
  '  float dr = length(rp);\n' +
  '  float ringAura = exp(-sq((dr - 0.42) * 7.2));\n' +
  '  float sp = max(0.0, u_shift_flash);\n' +
  '  vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : u_mode_col.rgb;\n' +
  '  col += mix(u_mode_col.rgb, sCol, step(0.02, sp)) * ringAura * (u_rpm_glow * 0.18 + sp * 0.46);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);\n' +
  '}\n';

/* ---------- 13. Vision Volumetric Optical Wing Halo Layer (z=5, behind 3D mesh) ---------- */
const VISION_HALO_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'uniform float u_speed_norm;\n' +
  'uniform float u_rpm_norm;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  float x = v_uv.x;\n' +
  '  float y = v_uv.y;\n' +
  '  // Twin backlit optical glass halos behind left & right BMW sculpted wing pods\n' +
  '  vec2 lp = vec2((x - 0.285) * 2.97, y - 0.50);\n' +
  '  vec2 rp = vec2((x - 0.715) * 2.97, y - 0.50);\n' +
  '  float dl = length(lp);\n' +
  '  float dr = length(rp);\n' +
  '  float haloL = exp(-sq((dl - 0.40) * 6.5)) * (0.14 + 0.18 * u_speed_norm);\n' +
  '  float haloR = exp(-sq((dr - 0.40) * 6.5)) * (0.14 + 0.20 * u_rpm_norm + u_shift_flash * 0.28);\n' +
  '  // Subtle center horizon volumetric mist above highway vanishing point\n' +
  '  float horMist = exp(-sq((x - 0.5) * 5.2)) * exp(-sq((y - 0.58) * 7.0)) * (0.16 + 0.22 * u_speed_norm);\n' +
  '  vec3 rCol = u_shift_flash > 0.02 ? u_shift_col.rgb : u_mode_col.rgb;\n' +
  '  vec3 col = u_mode_col.rgb * haloL + rCol * haloR + mix(u_mode_col2.rgb, u_mode_col.rgb, 0.5) * horMist;\n' +
  '  float a = clamp(haloL + haloR + horMist, 0.0, 0.75);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), a);\n' +
  '}\n';

/* ---------- 14. Vision Curved Sapphire Instrument-Glass Specular Overlay (z=18) ---------- */
// Drawn in the top GLASS_PART of the panel. Further down it rounds to nothing.
const GLASS_PART = 0.25;
const VISION_GLASS_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform float u_part; // of the panel, from its top\n' +
  'void main() {\n' +
  '  float x = v_uv.x;\n' +
  '  float y = v_uv.y * u_part;\n' +
  '  float cx = (x - 0.5) * 2.0;\n' +
  '  // Ultra-refined subtle curved sapphire-glass top reflection arc (physical cockpit feel)\n' +
  '  float curve = 0.08 + cx * cx * 0.06;\n' +
  '  float sheen = exp(-sq((y - curve) * 18.0)) * (1.0 - cx * cx * 0.65) * 0.042;\n' +
  '  // Razor-thin hairline top bezel specular reflection\n' +
  '  float hairline = exp(-sq((y - 0.012) * 140.0)) * smoothstep(0.95, 0.15, abs(cx)) * 0.12;\n' +
  '  vec3 col = mix(vec3(0.90, 0.94, 1.0), u_mode_col.rgb, 0.15);\n' +
  '  float a = clamp(sheen + hairline, 0.0, 0.18);\n' +
  '  gl_FragColor = vec4(col, a);\n' +
  '}\n';

/* ---------- 15. Vision PBR-Textured 3D Wing Housing Shader (Carbon / Brushed Platinum / Guilloche!) ---------- */
const VISION_LIT_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec3 a_normal;\n' +
  'attribute vec2 a_texcoord;\n' +
  'attribute vec4 a_color;\n' +
  'uniform mat4 u_mvp;\n' +
  'uniform mat4 u_mv;\n' +
  'uniform mat4 u_normal;\n' +
  'varying vec3 v_norm;\n' +
  'varying vec3 v_view;\n' +
  'varying vec3 v_local;\n' +
  'varying vec2 v_uv;\n' +
  'varying vec4 v_col;\n' +
  'void main() {\n' +
  '  vec4 mvPos = u_mv * vec4(a_position, 1.0);\n' +
  '  v_view = -mvPos.xyz;\n' +
  '  v_norm = normalize((u_normal * vec4(a_normal, 0.0)).xyz);\n' +
  '  v_local = a_position;\n' +
  '  v_uv = a_texcoord;\n' +
  '  v_col = a_color;\n' +
  '  gl_Position = u_mvp * vec4(a_position, 1.0);\n' +
  '}\n';

const VISION_LIT_FS =
  PREC +
  'varying vec3 v_norm;\n' +
  'varying vec3 v_view;\n' +
  'varying vec3 v_local;\n' +
  'varying vec2 v_uv;\n' +
  'varying vec4 v_col;\n' +
  'uniform sampler2D u_mat_tex;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'uniform vec4 u_tint;\n' +
  'uniform float u_metallic;\n' +
  'uniform float u_carbon_mix;\n' +
  'uniform float u_emissive;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  // Vertex alpha 0.62..0.72 = Live Mode-Colored Fiber-Optic BMW Ambient Light Strip inside 3D wing!\n' +
  '  if (v_col.a < 0.72 && v_col.a > 0.56) {\n' +
  '    vec3 fCol = u_mode_col.rgb;\n' +
  '    if (u_shift_flash > 0.02) fCol = mix(fCol, u_shift_col.rgb, u_shift_flash * 0.90);\n' +
  '    gl_FragColor = vec4(clamp(mix(fCol, vec3(1.0), 0.25), 0.0, 1.0), 1.0);\n' +
  '    return;\n' +
  '  }\n' +
  '  // Vertex alpha 0.74..0.92 = Fixed Self-Lit Emissive (icons, redline wedge, cold/hot markers)\n' +
  '  if (v_col.a < 0.94 && v_col.a > 0.73) {\n' +
  '    vec3 emCol = v_col.rgb;\n' +
  '    if (u_shift_flash > 0.02) emCol = mix(emCol, u_shift_col.rgb * 1.15, u_shift_flash * 0.80);\n' +
  '    gl_FragColor = vec4(clamp(emCol, 0.0, 1.0), 1.0);\n' +
  '    return;\n' +
  '  }\n' +
  '  vec3 N = normalize(v_norm);\n' +
  '  vec3 V = normalize(v_view);\n' +
  '  vec3 L1 = normalize(vec3(-0.24, 0.84, 0.76));\n' +
  '  vec3 L2 = normalize(vec3(0.36, -0.52, 0.64));\n' +
  '  vec3 H1 = normalize(L1 + V);\n' +
  '  vec3 H2 = normalize(L2 + V);\n' +
  '  // Sample 512x512 studio PBR material atlas: R=Carbon Twill, G=Brushed Platinum, B=Guilloche, A=MicroRough\n' +
  '  vec2 tileUv = fract(v_local.xy * 2.6 + 0.5);\n' +
  '  vec4 matS = texture2D(u_mat_tex, tileUv);\n' +
  '  vec4 dialS = texture2D(u_mat_tex, clamp(v_local.xy * 0.48 + 0.5, 0.01, 0.99));\n' +
  '  float rxy = length(v_local.xy);\n' +
  '  float isDish = smoothstep(0.95, 0.84, rxy) * smoothstep(0.45, 0.52, rxy);\n' +
  '  float surfGrain = mix(matS.g, matS.r, u_carbon_mix);\n' +
  '  float microTex = mix(0.76 + 0.42 * surfGrain, 0.65 + 0.70 * dialS.b, isDish);\n' +
  '  float diff1 = max(dot(N, L1), 0.0);\n' +
  '  float specPow = mix(42.0, 140.0, u_metallic * (0.65 + 0.35 * matS.a));\n' +
  '  float spec1 = pow(max(dot(N, H1), 0.0), specPow);\n' +
  '  float spec2 = pow(max(dot(N, H2), 0.0), 26.0);\n' +
  '  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);\n' +
  '  vec3 R = reflect(-V, N);\n' +
  '  float glint = smoothstep(0.15, 0.34, R.y) * smoothstep(0.62, 0.36, R.y);\n' +
  '  vec3 envCol = vec3(0.018, 0.022, 0.030) + vec3(0.96, 0.98, 1.0) * glint * (0.78 + 0.35 * surfGrain);\n' +
  '  vec3 tint = u_tint.a > 0.01 ? u_tint.rgb : vec3(1.0);\n' +
  '  vec3 base = v_col.rgb * tint * microTex;\n' +
  '  // Subtle carbon weave specular on Sport bezels vs silky brushed platinum in Comfort/Eco\n' +
  '  vec3 lit = base * (0.16 + 0.68 * diff1);\n' +
  '  lit = mix(lit, lit * 0.34 + envCol * base * 1.32, u_metallic * (0.30 + 0.70 * fres));\n' +
  '  lit += vec3(0.97, 0.99, 1.0) * spec1 * mix(0.24, 1.20, u_metallic) * (0.70 + 0.50 * surfGrain);\n' +
  '  lit += u_mode_col.rgb * (spec2 * (0.24 + 0.50 * fres) + isDish * dialS.b * 0.045);\n' +
  '  lit += base * u_emissive;\n' +
  '  if (u_shift_flash > 0.02) {\n' +
  '    float rimMask = smoothstep(0.88, 1.04, rxy) + smoothstep(0.50, 0.46, rxy) * smoothstep(0.43, 0.46, rxy) * 0.75;\n' +
  '    vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : vec3(1.0, 0.06, 0.07);\n' +
  '    lit += sCol * clamp(rimMask, 0.0, 1.0) * u_shift_flash * 0.88;\n' +
  '  }\n' +
  '  gl_FragColor = vec4(clamp(lit, 0.0, 1.0), v_col.a);\n' +
  '}\n';

/* ---------- 16. Vision Studio Emblem Shader (Cross-fades BMW Roundel <-> BMW ///M Badge!) ---------- */
const VISION_EMBLEM_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform sampler2D u_emblem;\n' +
  'uniform float u_emblem_mix;\n' +
  'uniform float u_alpha;\n' +
  'void main() {\n' +
  '  if (u_alpha < 0.01) discard;\n' +
  '  // Left half of 512x256 atlas (u=0..0.5) = BMW Roundel, Right half (u=0.5..1.0) = BMW ///M\n' +
  '  vec2 uvR = vec2(v_uv.x * 0.5, 1.0 - v_uv.y);\n' +
  '  vec2 uvM = vec2(0.5 + v_uv.x * 0.5, 1.0 - v_uv.y);\n' +
  '  vec4 cR = texture2D(u_emblem, uvR);\n' +
  '  vec4 cM = texture2D(u_emblem, uvM);\n' +
  '  vec4 outC = mix(cR, cM, clamp(u_emblem_mix, 0.0, 1.0));\n' +
  '  outC.a *= u_alpha;\n' +
  '  if (outC.a < 0.01) discard;\n' +
  '  gl_FragColor = outC;\n' +
  '}\n';

/* ---------- 17. Vision Sculpted Top Ambient Light-Blade / 11-LED M Shift Visor ---------- */
const VISION_VISOR_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform float u_mode_id;\n' +
  'uniform float u_progress;\n' +
  'uniform float u_flash;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'void main() {\n' +
  '  float x = v_uv.x;\n' +
  '  float y = v_uv.y;\n' +
  '  float cy = abs(y - 0.5) * 2.0;\n' +
  '  float edgeX = smoothstep(0.0, 0.06, x) * smoothstep(1.0, 0.94, x);\n' +
  '  // Eco Pro (0) & Comfort (1): Continuous luxury fiber-optic crystal light blade!\n' +
  '  if (u_mode_id < 1.5) {\n' +
  '    float core = exp(-cy * cy * 18.0);\n' +
  '    float halo = exp(-cy * cy * 3.2);\n' +
  '    float cx = abs(x - 0.5) * 2.0;\n' +
  '    vec3 c = mix(u_mode_col.rgb, u_mode_col2.rgb, cx * 0.65);\n' +
  '    vec3 col = mix(c, vec3(1.0), core * 0.65) * (core + halo * 0.45);\n' +
  '    float a = clamp((core * 0.96 + halo * 0.48) * edgeX, 0.0, 1.0);\n' +
  '    gl_FragColor = vec4(clamp(col, 0.0, 1.0), a);\n' +
  '    return;\n' +
  '  }\n' +
  '  // Sport / Sport+ / M Track (2): BMW M Tri-Color end-blades + 11-segment progressive crystal shift bar!\n' +
  '  float n = 13.0;\n' +
  '  float cell = floor(x * n);\n' +
  '  float lx = fract(x * n) - 0.5;\n' +
  '  float ly = y - 0.5;\n' +
  '  float pill = smoothstep(0.38, 0.24, abs(lx)) * smoothstep(0.40, 0.18, abs(ly));\n' +
  '  // Leftmost & rightmost cells glow permanent BMW M Sky Blue + Royal Navy accents!\n' +
  '  if (cell < 1.0 || cell > 11.5) {\n' +
  '    vec3 mAccent = cell < 1.0 ? vec3(0.16, 0.62, 1.0) : vec3(0.95, 0.10, 0.14);\n' +
  '    float g = exp(-(lx * lx * 10.0 + ly * ly * 8.0)) * 0.7;\n' +
  '    gl_FragColor = vec4(clamp(mAccent + mAccent * g * 0.4, 0.0, 1.0), clamp(pill * 0.95 + g * 0.45, 0.0, 1.0));\n' +
  '    return;\n' +
  '  }\n' +
  '  float innerIdx = cell - 1.0;\n' +
  '  float distFromEdge = min(innerIdx, 10.0 - innerIdx);\n' +
  '  float rank = (distFromEdge + 0.5) / 6.0;\n' +
  '  bool lit = u_flash > 0.5 ? true : (u_flash < -0.5 ? false : (u_progress >= rank && u_progress > 0.05));\n' +
  '  vec3 ledCol = distFromEdge < 2.0 ? vec3(0.12, 0.90, 0.46) :\n' +
  '                distFromEdge < 4.0 ? vec3(1.00, 0.76, 0.04) : vec3(1.00, 0.08, 0.10);\n' +
  '  vec3 col = lit ? ledCol : vec3(0.08, 0.09, 0.12);\n' +
  '  float glow = lit ? exp(-(lx * lx * 12.0 + ly * ly * 8.0)) * 0.68 : 0.0;\n' +
  '  float alpha = clamp(pill * (lit ? 0.98 : 0.34) + glow, 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(clamp(col + ledCol * glow * 0.5, 0.0, 1.0), alpha);\n' +
  '}\n';

/* ---------- 18. Vision Curved Vertical Segmented 3D Side-Blade Shader (Fuel / Oil Temp) ---------- */
const VISION_SIDEBAR_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform float u_progress;\n' +
  'uniform float u_is_oil;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform float u_warn_pulse;\n' +
  'void main() {\n' +
  '  // v_uv.x = 0 (bottom) .. 1 (top), v_uv.y = 0..1 across blade width\n' +
  '  float s = v_uv.x;\n' +
  '  float w = abs(v_uv.y - 0.5) * 2.0;\n' +
  '  float segs = 12.0;\n' +
  '  float fSeg = fract(s * segs);\n' +
  '  float cellMask = smoothstep(0.06, 0.14, fSeg) * smoothstep(0.94, 0.86, fSeg) * smoothstep(0.98, 0.72, w);\n' +
  '  float lit = 1.0 - smoothstep(u_progress - 0.02, u_progress + 0.02, s);\n' +
  '  vec3 offCol = vec3(0.06, 0.07, 0.10);\n' +
  '  vec3 onCol;\n' +
  '  if (u_is_oil > 0.5) {\n' +
  '    // Oil Temp: Ice Blue (cold bottom) -> Satin Platinum (normal mid) -> Blazing Crimson (hot top)\n' +
  '    vec3 coldC = vec3(0.14, 0.66, 1.0);\n' +
  '    vec3 midC  = mix(vec3(0.88, 0.92, 0.98), u_mode_col.rgb, 0.35);\n' +
  '    vec3 hotC  = vec3(1.0, 0.10, 0.12);\n' +
  '    onCol = s < 0.25 ? mix(coldC, midC, s / 0.25) : s > 0.76 ? mix(midC, hotC, (s - 0.76) / 0.24) : midC;\n' +
  '  } else {\n' +
  '    // Fuel: Low reserve amber-crimson (bottom 2 cells) -> Mode-colored liquid energy!\n' +
  '    onCol = s < 0.18 ? vec3(1.0, 0.18, 0.12) : mix(u_mode_col.rgb, vec3(0.96, 0.98, 1.0), s * 0.35);\n' +
  '  }\n' +
  '  if (u_warn_pulse > 0.01) onCol = mix(onCol, vec3(1.0, 0.20, 0.06), u_warn_pulse);\n' +
  '  vec3 col = mix(offCol, onCol * (0.95 + 0.30 * (1.0 - w)), lit);\n' +
  '  float glow = lit * exp(-w * w * 4.5) * 0.32;\n' +
  '  float a = clamp(cellMask * mix(0.28, 0.98, lit) + glow, 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(clamp(col + onCol * glow * 0.45, 0.0, 1.0), a);\n' +
  '}\n';

/* ---------- 19. Vision 3-Mode Adaptive Perspective Highway / Bridge Shader ---------- */
const VISION_ROAD_FS =
  PREC +
  'varying float v_roadFade;\n' +
  'varying vec2 v_uv;\n' +
  'uniform float u_scroll;\n' +
  'uniform float u_mode_id;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'uniform float u_speed_norm;\n' +
  'void main() {\n' +
  '  float x = v_uv.x;\n' +
  '  float y = v_uv.y;\n' +
  '  float ax = abs(x);\n' +
  '  float spdHeat = smoothstep(0.05, 0.85, u_speed_norm);\n' +
  '  float nearFade = smoothstep(0.08, 0.24, y);\n' +
  '  float horFade  = smoothstep(0.98, 0.22, y);\n' +
  '  float sideMask = smoothstep(0.99, 0.84, ax);\n' +
  '  float mask = nearFade * horFade * sideMask;\n' +
  '  float zCoord = y * 12.0 - u_scroll;\n' +
  '  // MODE 0: ECO PRO — BMW Electric Glacier-Blue Flowing EfficientDynamics Energy Highway\n' +
  '  if (u_mode_id < 0.5) {\n' +
  '    float rail = smoothstep(0.024, 0.004, abs(ax - 0.78));\n' +
  '    float railGlow = exp(-sq((ax - 0.78) * 14.0));\n' +
  '    // Smooth undulating sine energy waves gliding forward cleanly\n' +
  '    float wave = exp(-sq((fract(zCoord * 0.45) - 0.5) * 10.0)) * smoothstep(0.78, 0.12, ax);\n' +
  '    float centerMist = exp(-x * x * 3.5) * smoothstep(0.15, 0.75, y);\n' +
  '    vec3 blue1 = vec3(0.04, 0.74, 1.0);\n' +
  '    vec3 cyan2 = vec3(0.45, 0.94, 1.0);\n' +
  '    vec3 col = mix(blue1, vec3(0.90, 0.98, 1.0), rail) * (rail * 0.95 + railGlow * 0.55);\n' +
  '    col += cyan2 * wave * (0.28 + 0.35 * spdHeat);\n' +
  '    col += blue1 * centerMist * 0.22;\n' +
  '    float a = clamp((rail + railGlow * 0.72 + wave * 0.58 + centerMist * 0.42) * mask, 0.0, 1.0);\n' +
  '    gl_FragColor = vec4(clamp(col, 0.0, 1.0), a * v_roadFade);\n' +
  '    return;\n' +
  '  }\n' +
  '  // MODE 1: COMFORT — BMW 7-Series Executive Autobahn Twilight Satin Bridge (Platinum + Warm Amber)\n' +
  '  if (u_mode_id < 1.5) {\n' +
  '    float inside = smoothstep(0.82, 0.72, ax);\n' +
  '    float chromeRail = smoothstep(0.020, 0.004, abs(ax - 0.79));\n' +
  '    float amberStrip = smoothstep(0.028, 0.006, abs(ax - 0.755));\n' +
  '    float amberHalo  = exp(-sq((ax - 0.76) * 14.0));\n' +
  '    float horBar = exp(-sq((y - 0.78) * 32.0)) * smoothstep(0.75, 0.12, ax);\n' +
  '    float horGlow = exp(-sq((y - 0.76) * 9.0)) * exp(-x * x * 3.0);\n' +
  '    float dash = smoothstep(0.32, 0.38, fract(zCoord * 0.6)) * smoothstep(0.76, 0.70, fract(zCoord * 0.6));\n' +
  '    float midLine = smoothstep(0.015, 0.004, ax) * dash * 0.45;\n' +
  '    vec3 amber = vec3(1.0, 0.54, 0.12);\n' +
  '    vec3 plat  = vec3(0.90, 0.89, 0.86);\n' +
  '    vec3 col = vec3(0.032, 0.030, 0.036) * inside * (0.4 + 0.6 * y);\n' +
  '    col += plat * (chromeRail * 0.92 + midLine);\n' +
  '    col += amber * (amberStrip * 0.90 + amberHalo * 0.44 + horBar * 0.95 + horGlow * 0.42);\n' +
  '    float a = clamp((inside * 0.50 + chromeRail + amberStrip + amberHalo * 0.60 + midLine) * mask + (horBar + horGlow * 0.70) * smoothstep(0.96, 0.80, y), 0.0, 1.0);\n' +
  '    gl_FragColor = vec4(clamp(col, 0.0, 1.0), a * v_roadFade);\n' +
  '    return;\n' +
  '  }\n' +
  '  // MODE 2: SPORT / SPORT+ / M TRACK — Molten BMW M Performance Track Highway (Crimson + Speed Ribs!)\n' +
  '  float rail1 = smoothstep(0.024, 0.004, abs(ax - 0.79));\n' +
  '  float rail2 = smoothstep(0.016, 0.004, abs(ax - 0.85)) * 0.72;\n' +
  '  float railHalo = exp(-sq((ax - 0.80) * 14.0));\n' +
  '  float fz = fract(zCoord * 1.15);\n' +
  '  float dash = smoothstep(0.24, 0.30, fz) * smoothstep(0.84, 0.78, fz);\n' +
  '  float centerLine = smoothstep(0.022, 0.004, ax) * mix(dash, 0.92, 0.55);\n' +
  '  float centerBloom = exp(-ax * ax * 160.0);\n' +
  '  float rib = smoothstep(0.82, 0.96, fract(zCoord * 1.4)) * smoothstep(0.78, 0.66, ax);\n' +
  '  float trackHor = exp(-sq((y - 0.82) * 16.0)) * exp(-x * x * 1.5);\n' +
  '  vec3 hotRed = vec3(1.0, 0.07, 0.09);\n' +
  '  vec3 col = mix(vec3(0.92, 0.92, 0.96), vec3(1.0, 0.72, 0.68), spdHeat) * (rail1 * 0.92 + rail2);\n' +
  '  col += hotRed * (railHalo * (0.55 + 0.85 * spdHeat) + rib * (0.28 + 0.52 * spdHeat) + centerBloom * 0.48 + trackHor * 0.72);\n' +
  '  col += mix(vec3(1.0, 0.82, 0.76), hotRed, 0.28) * centerLine * 0.92;\n' +
  '  float a = clamp((rail1 + rail2 + railHalo * 0.82 + centerLine * 0.92 + centerBloom * 0.60 + rib * 0.78) * mask + trackHor * 0.68, 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), a * v_roadFade);\n' +
  '}\n';

/* ==========================================================================
 *  BMW MONOLITH HYPERION 3D — COMPLETELY NEW PANORAMIC FIGHTER-JET / HYPERCAR SHADERS
 *  (Zero round dials! Panoramic overhead 3D RPM canopy + true-3D banking BMW coupe
 *   + 26-deg canted holographic fighter-jet telemetry wings + 3-mode ECO/COMFORT/SPORT!)
 * ========================================================================== */

/* ---------- 20. Hyperion Deep Cockpit Space & Light-Tunnel Backdrop (z=0) ---------- */
const HYPERION_BG_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec2 u_panelFit;\n' +
  'uniform vec2 u_size;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'uniform float u_mode_id;\n' +
  'uniform float u_speed_norm;\n' +
  'uniform float u_rpm_glow;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  // Pure #000000 OLED black cockpit base\n' +
  '  vec3 col = vec3(0.0);\n' +
  '  float x = v_uv.x + (v_uv.x - 0.5) * u_panelFit.x;\n' +
  '  float y = v_uv.y + (v_uv.y - 1.0) * u_panelFit.y;\n' +
  '  float cx = (x - 0.5) * 2.0;\n' +
  '  float acx = abs(cx);\n' +
  '  // Subtle radial cockpit light-tunnel beams radiating from behind center speed core\n' +
  '  vec2 d = vec2(cx * 1.45, (y - 0.54) * 1.1);\n' +
  '  float rad = length(d);\n' +
  '  float ang = atan(d.y, d.x);\n' +
  '  float rays = pow(0.5 + 0.5 * cos(ang * 12.0), 6.0) * smoothstep(0.18, 0.72, rad) * smoothstep(1.35, 0.55, rad);\n' +
  '  col += u_mode_col.rgb * rays * (0.045 + 0.055 * u_speed_norm);\n' +
  '  // Panoramic overhead canopy ambient aura following top hyper-arc\n' +
  '  float arcY = 0.095 + acx * acx * 0.14;\n' +
  '  float canopyAura = exp(-sq((y - arcY) * 10.5)) * smoothstep(0.98, 0.18, acx);\n' +
  '  vec3 topCol = u_mode_col.rgb;\n' +
  '  if (u_mode_id > 1.5) {\n' +
  '    vec3 mBlue = vec3(0.14, 0.58, 1.0);\n' +
  '    topCol = mix(u_mode_col.rgb, mBlue, smoothstep(0.55, 0.92, acx) * 0.55);\n' +
  '  }\n' +
  '  float sp = max(0.0, u_shift_flash);\n' +
  '  vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : u_mode_col.rgb;\n' +
  '  col += mix(topCol, sCol, step(0.02, sp)) * canopyAura * (0.14 + 0.18 * u_rpm_glow + sp * 0.55);\n' +
  '  // Subtle lower stage horizon glow behind the 3D BMW car silhouette\n' +
  '  float stageGlow = exp(-sq(cx * 2.4)) * exp(-sq((y - 0.70) * 5.2));\n' +
  '  col += mix(u_mode_col2.rgb, u_mode_col.rgb, 0.55) * stageGlow * (0.16 + 0.18 * u_speed_norm);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);\n' +
  '}\n';

/* ---------- 21. Hyperion Volumetric Optical Bloom Layer (z=5) ---------- */
const HYPERION_HALO_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'uniform float u_rpm_norm;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  float x = v_uv.x;\n' +
  '  float y = v_uv.y;\n' +
  '  float cx = (x - 0.5) * 2.0;\n' +
  '  float acx = abs(cx);\n' +
  '  // Soft optical bloom behind left & right canted 3D HUD glass wings\n' +
  '  float wingL = exp(-sq((x - 0.17) * 5.6)) * exp(-sq((y - 0.56) * 4.2));\n' +
  '  float wingR = exp(-sq((x - 0.83) * 5.6)) * exp(-sq((y - 0.56) * 4.2));\n' +
  '  // Active trailing bloom along panoramic overhead RPM canopy up to current RPM!\n' +
  '  float arcY = 0.12 + acx * acx * 0.15;\n' +
  '  float filled = 1.0 - smoothstep(u_rpm_norm - 0.04, u_rpm_norm + 0.03, clamp((x - 0.08) / 0.84, 0.0, 1.0));\n' +
  '  float rpmBloom = exp(-sq((y - arcY) * 14.0)) * smoothstep(0.94, 0.78, acx) * (filled * 0.24 + u_shift_flash * 0.36);\n' +
  '  vec3 rCol = u_shift_flash > 0.02 ? u_shift_col.rgb : u_mode_col.rgb;\n' +
  '  vec3 col = u_mode_col2.rgb * (wingL + wingR) * 0.16 + rCol * rpmBloom;\n' +
  '  float a = clamp((wingL + wingR) * 0.18 + rpmBloom, 0.0, 0.70);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), a);\n' +
  '}\n';

/* ---------- 22. Hyperion Panoramic 48-Blade 3D Overhead RPM Turbine Shader ---------- */
const HYPERION_RPM_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform float u_progress;\n' +
  'uniform float u_red_from;\n' +
  'uniform float u_mode_id;\n' +
  'uniform vec4 u_color_lo;\n' +
  'uniform vec4 u_color_hi;\n' +
  'uniform vec4 u_color_red;\n' +
  'uniform float u_shift_flash;\n' +
  'uniform vec4 u_shift_col;\n' +
  'void main() {\n' +
  '  // v_uv.x = 0..1 across full panoramic width, v_uv.y = 0 (bottom edge) .. 1 (top edge)\n' +
  '  float s = v_uv.x;\n' +
  '  float r = v_uv.y;\n' +
  '  float blades = 48.0;\n' +
  '  float fb = fract(s * blades);\n' +
  '  // Angled futuristic turbine blade cells\n' +
  '  float slant = fract(s * blades - r * 0.35);\n' +
  '  float cell = smoothstep(0.10, 0.20, slant) * smoothstep(0.92, 0.80, slant);\n' +
  '  float edgeY = smoothstep(0.0, 0.14, r) * smoothstep(1.0, 0.86, r);\n' +
  '  // Unfilled crystalline dark titanium cells\n' +
  '  vec4 col = vec4(0.06, 0.075, 0.10, cell * edgeY * 0.32);\n' +
  '  // Permanent redline blade zone on far right (6.5 -> 8)\n' +
  '  if (s >= u_red_from) {\n' +
  '    float topRim = smoothstep(0.68, 0.92, r) * edgeY;\n' +
  '    col = mix(col, vec4(u_color_red.rgb, 0.92), topRim * (0.45 + 0.55 * cell));\n' +
  '  }\n' +
  '  // Full-panoramic 2-stage shift-light strobe (Yellow PREP -> Blazing Red SHIFT!)\n' +
  '  if (u_shift_flash > 0.02) {\n' +
  '    vec3 sCol = u_shift_col.a > 0.01 ? u_shift_col.rgb : vec3(1.0, 0.04, 0.06);\n' +
  '    float ridge = exp(-sq((r - 0.78) * 10.0));\n' +
  '    vec3 fc = sCol * (0.90 + 0.40 * r) + vec3(1.0, 0.96, 0.88) * ridge * 0.55;\n' +
  '    float fa = clamp((cell * edgeY * 0.95 + ridge * 0.85) * u_shift_flash, 0.0, 1.0);\n' +
  '    gl_FragColor = vec4(clamp(fc, 0.0, 1.0), fa);\n' +
  '    return;\n' +
  '  }\n' +
  '  float arcCoverage = 1.0 - smoothstep(u_progress - 0.006, u_progress + 0.004, s);\n' +
  '  if (arcCoverage > 0.001 && u_progress > 0.002) {\n' +
  '    float distBehind = max(0.0, u_progress - s);\n' +
  '    float comet = exp(-distBehind * 5.2);\n' +
  '    float leadHot = exp(-distBehind * 30.0);\n' +
  '    vec3 baseC;\n' +
  '    if (u_mode_id > 1.5) {\n' +
  '      // Sport M-Motorsport tri-color gradient: M Sky Blue -> M Royal -> Blazing Crimson!\n' +
  '      vec3 mBlue = vec3(0.12, 0.62, 1.0);\n' +
  '      vec3 mCrim = vec3(1.00, 0.10, 0.12);\n' +
  '      baseC = s < 0.28 ? mix(mBlue, vec3(0.30, 0.36, 0.96), s / 0.28) : mix(vec3(0.82, 0.10, 0.24), mCrim, clamp((s - 0.28) / 0.45, 0.0, 1.0));\n' +
  '    } else {\n' +
  '      baseC = mix(u_color_lo.rgb, u_color_hi.rgb, clamp(s / max(u_red_from, 0.1), 0.0, 1.0));\n' +
  '    }\n' +
  '    if (s >= u_red_from) baseC = mix(baseC, u_color_red.rgb, smoothstep(u_red_from, min(1.0, u_red_from + 0.06), s));\n' +
  '    float ridge = exp(-sq((r - 0.78) * 11.0));\n' +
  '    vec3 lit = baseC * (0.85 + 0.48 * comet) + vec3(1.0, 0.94, 0.90) * (ridge * (0.30 + 0.48 * comet) + leadHot * 0.85);\n' +
  '    float a = clamp((cell * edgeY * (0.78 + 0.22 * comet) + ridge * 0.55 + leadHot * 0.45) * arcCoverage, 0.0, 1.0);\n' +
  '    col = vec4(mix(col.rgb, lit, a), max(col.a, a));\n' +
  '  }\n' +
  '  gl_FragColor = vec4(clamp(col.rgb, 0.0, 1.0), col.a);\n' +
  '}\n';

/* ---------- 23. True-3D Sculpted BMW Performance Coupé Dark Obsidian-Metal + Edge-Hologram Shader ---------- */
const HYPERION_CAR_FS =
  PREC +
  'varying vec3 v_norm;\n' +
  'varying vec3 v_view;\n' +
  'varying vec3 v_local;\n' +
  'varying vec4 v_col;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'uniform float u_mode_id;\n' +
  'uniform float u_speed_norm;\n' +
  'uniform float u_scroll;\n' +
  'void main() {\n' +
  '  // Vertex alpha 0.65 = Mode-colored glowing BMW Twin-Kidney Grille, Rocker Blades & Wheel Rim Accents\n' +
  '  if (v_col.a < 0.72 && v_col.a > 0.56) {\n' +
  '    vec3 g = mix(u_mode_col.rgb, vec3(1.0), 0.30);\n' +
  '    gl_FragColor = vec4(clamp(g, 0.0, 1.0), 1.0);\n' +
  '    return;\n' +
  '  }\n' +
  '  // Vertex alpha 0.85 = Self-lit iconic BMW L-shaped crimson LED taillights & laser headlights\n' +
  '  if (v_col.a < 0.94 && v_col.a > 0.74) {\n' +
  '    gl_FragColor = vec4(clamp(v_col.rgb * 1.15, 0.0, 1.0), 1.0);\n' +
  '    return;\n' +
  '  }\n' +
  '  vec3 N = normalize(v_norm);\n' +
  '  vec3 V = normalize(v_view);\n' +
  '  // Ensure front-facing normal even on two-sided surfaces\n' +
  '  if (dot(N, V) < 0.0) N = -N;\n' +
  '  vec3 L1 = normalize(vec3(-0.26, 0.92, 0.52));\n' +
  '  vec3 H1 = normalize(L1 + V);\n' +
  '  float diff = max(dot(N, L1), 0.0);\n' +
  '  float spec = pow(max(dot(N, H1), 0.0), 96.0);\n' +
  '  float ndv = clamp(dot(N, V), 0.0, 1.0);\n' +
  '  float fres = pow(1.0 - ndv, 3.2);\n' +
  '  vec3 R = reflect(-V, N);\n' +
  '  float studioBand = smoothstep(0.22, 0.38, R.y) * smoothstep(0.62, 0.40, R.y);\n' +
  '  // Sleek dark obsidian-gunmetal luxury paint with crisp overhead studio highlight + tight holographic edge fire!\n' +
  '  float scan = exp(-sq((fract(v_local.z * 1.2 + u_scroll * 0.30) - 0.5) * 20.0));\n' +
  '  vec3 paintBase = u_mode_id < 0.5 ? vec3(0.030, 0.055, 0.088) : u_mode_id < 1.5 ? vec3(0.075, 0.068, 0.062) : vec3(0.042, 0.040, 0.050);\n' +
  '  vec3 lit = v_col.rgb * paintBase * (0.28 + 1.45 * diff);\n' +
  '  lit += vec3(0.94, 0.97, 1.0) * (spec * 1.25 + studioBand * 0.42 * v_col.r);\n' +
  '  lit += u_mode_col.rgb * (fres * (1.15 + 0.35 * u_speed_norm) + scan * 0.16);\n' +
  '  lit += u_mode_col2.rgb * pow(1.0 - ndv, 5.0) * 0.45;\n' +
  '  gl_FragColor = vec4(clamp(lit, 0.0, 1.0), 0.98);\n' +
  '}\n';

/* ---------- 24. Hyperion 3D Holographic Telemetry Stage Floor (Under the 3D BMW Car!) ---------- */
const HYPERION_FLOOR_FS =
  PREC +
  'varying float v_roadFade;\n' +
  'varying vec2 v_uv;\n' +
  'uniform float u_scroll;\n' +
  'uniform float u_mode_id;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'uniform float u_speed_norm;\n' +
  'uniform vec2 u_g;\n' +
  'void main() {\n' +
  '  // v_uv.x = -1..+1 across stage, v_uv.y = 0 (near) .. 1 (far)\n' +
  '  float x = v_uv.x;\n' +
  '  float y = v_uv.y;\n' +
  '  float ax = abs(x);\n' +
  '  float mask = smoothstep(0.22, 0.36, y) * smoothstep(1.0, 0.24, y) * smoothstep(1.0, 0.72, ax);\n' +
  '  // Crisp scrolling perspective telemetry grid + lane laser rails\n' +
  '  float zc = y * 10.0 - u_scroll * 1.25;\n' +
  '  float gridZ = smoothstep(0.90, 0.99, fract(zc));\n' +
  '  float gridX = smoothstep(0.93, 0.99, fract(abs(x * 5.0)));\n' +
  '  float rail  = smoothstep(0.025, 0.005, abs(ax - 0.76));\n' +
  '  float railGlow = exp(-sq((ax - 0.76) * 14.0));\n' +
  '  // Dynamic G-force traction/airflow aura directly beneath the 3D BMW coupe (centered at x=0, y=0.38)\n' +
  '  vec2 carP = vec2(x * 1.35 - u_g.x * 0.22, (y - 0.38) * 2.2 + u_g.y * 0.18);\n' +
  '  float dCar = length(carP);\n' +
  '  float ring1 = exp(-sq((dCar - 0.42) * 16.0));\n' +
  '  float ring2 = exp(-sq((dCar - 0.66) * 14.0)) * 0.65;\n' +
  '  float underGlow = exp(-dCar * dCar * 4.5) * (0.35 + 0.35 * u_speed_norm);\n' +
  '  // Aerodynamic speed streamlines sweeping past the car\n' +
  '  float stream = smoothstep(0.018, 0.004, abs(ax - 0.38)) * smoothstep(0.25, 0.75, fract(zc * 0.5)) * (0.25 + 0.60 * u_speed_norm);\n' +
  '  vec3 c1 = u_mode_col.rgb;\n' +
  '  vec3 c2 = u_mode_col2.rgb;\n' +
  '  vec3 col = c2 * (gridZ * 0.28 + gridX * 0.14) + mix(c1, vec3(1.0), 0.35) * (rail * 0.90 + stream * 0.75);\n' +
  '  col += c1 * (railGlow * 0.45 + ring1 * 0.95 + ring2 * 0.55 + underGlow * 0.70);\n' +
  '  float a = clamp((gridZ * 0.38 + gridX * 0.22 + rail + railGlow * 0.55 + stream * 0.70 + ring1 * 0.85 + ring2 * 0.50 + underGlow * 0.58) * mask, 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), a * v_roadFade);\n' +
  '}\n';

/* ---------- 25. Hyperion Canted 3D Fighter-Jet Chamfered Octagon Glass HUD Panel Shader ---------- */
const HYPERION_PANEL_FS =
  PREC +
  'varying vec2 v_uv;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'void main() {\n' +
  '  // 45-degree chamfered futuristic fighter-jet HUD octagon mask!\n' +
  '  vec2 p = abs(v_uv - 0.5) * 2.0;\n' +
  '  float chamfer = (p.x + p.y) - 1.78;\n' +
  '  float box = max(p.x, p.y) - 0.98;\n' +
  '  float d = max(box, chamfer * 0.72);\n' +
  '  if (d > 0.01) discard;\n' +
  '  float border = smoothstep(-0.045, -0.005, d);\n' +
  '  float innerLine = smoothstep(0.014, 0.003, abs(d + 0.075)) * 0.35;\n' +
  '  float scan = 0.92 + 0.08 * sin(v_uv.y * 120.0);\n' +
  '  float diagGlow = exp(-sq((v_uv.x + v_uv.y - 1.12) * 3.8)) * 0.14;\n' +
  '  vec3 glass = vec3(0.012, 0.016, 0.024) * scan + u_mode_col2.rgb * diagGlow;\n' +
  '  vec3 edgeCol = mix(u_mode_col.rgb, vec3(0.92, 0.96, 1.0), 0.32);\n' +
  '  vec3 col = mix(glass, edgeCol, clamp(border * 0.88 + innerLine, 0.0, 1.0));\n' +
  '  float a = clamp((0.68 + border * 0.30) * smoothstep(0.01, -0.01, d), 0.0, 0.96);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), a);\n' +
  '}\n';

/* ---------- 26. Hyperion 3D Segmented Telemetry Bar Shader (Boost, Fuel, Oil, Coolant) ---------- */
const HYPERION_BAR_VS =
  PREC +
  'attribute vec3 a_position;\n' +
  'attribute vec2 a_texcoord;\n' +
  'uniform mat4 u_mvp;\n' +
  'uniform vec2 u_progress;\n' +
  'uniform vec2 u_bar_kind;\n' +
  'varying vec4 v_bar;\n' +
  'void main() {\n' +
  '  float row = step(1.5, a_texcoord.y);\n' +
  '  vec2 meter = mix(vec2(u_progress.x, u_bar_kind.x), vec2(u_progress.y, u_bar_kind.y), row);\n' +
  '  v_bar = vec4(a_texcoord.x, a_texcoord.y - 2.0 * row, meter);\n' +
  '  gl_Position = u_mvp * vec4(a_position, 1.0);\n' +
  '}\n';

const HYPERION_BAR_FS =
  PREC +
  'varying vec4 v_bar;\n' +
  'uniform vec4 u_mode_col;\n' +
  'uniform vec4 u_mode_col2;\n' +
  'void main() {\n' +
  '  float s = v_bar.x;\n' +
  '  float h = abs(v_bar.y - 0.5) * 2.0;\n' +
  '  float segs = 16.0;\n' +
  '  float fs = fract(s * segs);\n' +
  '  float cell = smoothstep(0.08, 0.18, fs) * smoothstep(0.92, 0.82, fs) * smoothstep(0.98, 0.65, h);\n' +
  '  float lit = 1.0 - smoothstep(v_bar.z - 0.02, v_bar.z + 0.02, s);\n' +
  '  vec3 onCol = mix(u_mode_col2.rgb, u_mode_col.rgb, s);\n' +
  '  // bar_kind: 0=Boost/Power, 1=Fuel (low red), 2=Thermal Oil/Coolant (blue->white->red)\n' +
  '  if (v_bar.w > 0.5 && v_bar.w < 1.5 && s < 0.18) onCol = vec3(1.0, 0.16, 0.12);\n' +
  '  if (v_bar.w > 1.5) {\n' +
  '    onCol = s < 0.25 ? vec3(0.16, 0.68, 1.0) : s > 0.76 ? vec3(1.0, 0.12, 0.12) : mix(vec3(0.86, 0.92, 1.0), u_mode_col.rgb, 0.40);\n' +
  '  }\n' +
  '  vec3 col = mix(vec3(0.06, 0.075, 0.10), onCol * (1.0 + 0.25 * (1.0 - h)), lit);\n' +
  '  float a = clamp(cell * mix(0.32, 0.98, lit), 0.0, 1.0);\n' +
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), a);\n' +
  '}\n';

module.exports = {
  BACKDROP_FS,
  LIT_VS,
  LIT_FS,
  NEEDLE_VS,
  NEEDLE_FS,
  ARC_VS,
  ARC_FS,
  ROAD_VS,
  ROAD_FS,
  SHIFT_VS,
  SHIFT_FS,
  DIAL_TEXT_VS,
  DIAL_TEXT_FS,
  GFORCE_VS,
  GFORCE_FS,
  DRIVELOGIC_FS,
  TEXT_FS,
  BAND_FS,
  VISION_BG_FS,
  VISION_HALO_FS,
  VISION_GLASS_FS,
  GLASS_PART,
  VISION_LIT_VS,
  VISION_LIT_FS,
  VISION_EMBLEM_FS,
  VISION_VISOR_FS,
  VISION_SIDEBAR_FS,
  VISION_ROAD_FS,
  HYPERION_BG_FS,
  HYPERION_HALO_FS,
  HYPERION_RPM_FS,
  HYPERION_CAR_FS,
  HYPERION_FLOOR_FS,
  HYPERION_PANEL_FS,
  HYPERION_BAR_VS, HYPERION_BAR_FS,
};
