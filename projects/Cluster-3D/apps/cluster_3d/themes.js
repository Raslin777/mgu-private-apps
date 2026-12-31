'use strict';
/**
 * themes.js - Built-in + installed 3D theme validator & local storage for Cluster 3D.
 *
 * Schema: cluster3d-theme-v1 (pure declarative JSON: palette, 3D camera, materials, features).
 * Includes round, horseshoe, Vision, Hyperion, Alpine GT, Crystal, Crystal Deck, Crystal Deck Nav and Classic Black layouts.
 * Node 8.16.2 compatible.
 */
const fs = require('fs');
const path = require('path');

const packs = require('./theme_packs');
const MAX_THEME_BYTES = 256 * 1024;

function num(v, def, lo, hi) {
  const n = typeof v === 'number' && isFinite(v) ? v : def;
  return n < lo ? lo : n > hi ? hi : n;
}

function rgba(v, def) {
  if (!Array.isArray(v) || v.length < 3) return def.slice();
  return [
    num(v[0], def[0], 0, 1),
    num(v[1], def[1], 0, 1),
    num(v[2], def[2], 0, 1),
    v.length >= 4 ? num(v[3], def[3], 0, 1) : 1.0,
  ];
}

function choice(v, allowed, def) {
  return allowed.indexOf(v) >= 0 ? v : def;
}

const DEFAULT_THEME = {
  schema: 'cluster3d-theme-v1',
  id: 'm5-heritage-3d',
  name: 'M5 Heritage 3D',
  author: 'Cluster-3D',
  version: '1.0.0',
  description: 'Authentic BMW F90 M5 open-bottom 3D liquid-chrome horseshoe dials, Eurostile font, hub needles, 3D ///M badge, Drivelogic bars, Fuel/Oil mini-needles, speed-red bridge, G-force pods & Yellow-to-Red RPM shift flash.',
  palette: {
    accent:  [1.00, 0.08, 0.10, 1.0],
    accent2: [0.22, 0.62, 0.98, 1.0],
    arcLo:   [0.62, 0.06, 0.08, 1.0],
    arcHi:   [1.00, 0.14, 0.12, 1.0],
    arcRed:  [1.00, 0.06, 0.08, 1.0],
    textHi:  [0.98, 0.99, 1.00, 1.0],
    textSub: [0.68, 0.72, 0.80, 1.0],
    bgBase:  [0.000, 0.000, 0.000, 1.0],
  },
  camera: {
    fov: 28, cx: 0, cy: 0.08, cz: 5.26, crx: -2.4, cry: 0, crz: 0,
    podTilt: 14, miniTilt: 22, dynamic: false,
  },
  materials: {
    bezelMetallic: 0.94,
    bezelColor: [0.80, 0.84, 0.90, 1.0],
    bowlColor:  [0.003, 0.004, 0.006, 1.0],
    needleColor: [1.00, 0.10, 0.10, 1.0],
    redlineRpm: 6500,
    maxRpm: 8000,
    shiftStartRpm: 5000,
  },
  features: {
    style: 'm5-horseshoe',
    font: 'm5',
    needleStyle: 'm5-hub',
    drivelogic: 'right',
    road: true,
    roadStyle: 'oem-bridge',
    roadSpeedRed: true,
    podDynamicG: true,
    rpmGaugeShiftFlash: true,
    shiftBar: false,
    miniPods: true,
    miniNeedles: true,
    centerBridge: false,
    mEmblem: true,
    bottomConsole: true,
    gforceAlways: false,
    activeNumeralHalo: true,
  },
};

const BUNDLED_THEMES = [
  {
    "schema": "cluster3d-theme-v1",
    "id": "chicane-pro-3d",
    "name": "Chicane Pro 3D",
    "author": "Cluster-3D",
    "version": "1.0.0",
    "description": "Two open hexagons, blue for speed and red for revs, after BMW's curved display. Live map and assisted driving view on the BC button, and an M view with shift lights and tires in Sport. Use Cluster 3D 0.22.0 or later.",
    "palette": {"accent": [0.075, 0.46, 0.9, 1], "accent2": [0.86, 0.055, 0.095, 1], "arcLo": [0.07, 0.4, 0.76, 1], "arcHi": [0.13, 0.8, 1, 1], "arcRed": [1, 0.11, 0.14, 1], "textHi": [1, 1, 1, 1], "textSub": [0.56, 0.64, 0.73, 1], "bgBase": [0, 0, 0, 1]},
    "camera": {"fov": 28, "cx": 0, "cy": 0, "cz": 5.06, "crx": 0, "cry": 0, "crz": 0, "podTilt": 0, "miniTilt": 0, "dynamic": false},
    "materials": {"bezelMetallic": 1, "bezelColor": [0.8, 0.82, 0.86, 1], "bowlColor": [0, 0, 0, 1], "needleColor": [1, 1, 1, 1], "redlineRpm": 6000, "maxRpm": 8000, "shiftStartRpm": 4800},
    "features": {"style": "m-bracket", "font": "bracket", "needleStyle": "floating-laser", "drivelogic": "none", "road": false, "roadStyle": "oem-bridge", "roadSpeedRed": false, "podDynamicG": false, "rpmGaugeShiftFlash": true, "shiftBar": true, "miniPods": true, "miniNeedles": false, "centerBridge": false, "mEmblem": true, "bottomConsole": false, "gforceAlways": false, "activeNumeralHalo": true, "adaptiveModes": true}
  },
  {
    "schema": "cluster3d-theme-v1",
    "id": "pacific-gt-3d",
    "name": "Pacific GT 3D",
    "author": "Cluster-3D",
    "version": "1.0.0",
    "description": "A path-traced coast road across the whole panel with a blue BMW M6, in afternoon, sunset, moonlight, rain and fog. Doors, trunk and hood open in Park. The rev counter arcs along the bottom. Shares Alpine GT's mechanics. Use Cluster 3D 0.17.0 or later.",
    "palette": {"accent": [1, 0.62, 0.27, 1], "accent2": [0.32, 0.72, 0.86, 1], "arcLo": [1, 0.5, 0.16, 1], "arcHi": [1, 0.86, 0.6, 1], "arcRed": [1, 0.1, 0.09, 1], "textHi": [0.98, 0.985, 1, 1], "textSub": [0.68, 0.73, 0.79, 1], "bgBase": [0.006, 0.008, 0.012, 1]},
    "camera": {"fov": 28, "cx": 0, "cy": 0, "cz": 5.06, "crx": 0, "cry": 0, "crz": 0, "podTilt": 0, "miniTilt": 0, "dynamic": false},
    "materials": {"bezelMetallic": 0.94, "bezelColor": [0.86, 0.88, 0.92, 1], "bowlColor": [0.012, 0.014, 0.018, 1], "needleColor": [1, 0.55, 0.2, 1], "redlineRpm": 6000, "maxRpm": 8000, "shiftStartRpm": 4800, "ambientSlots": ["#ff9546", "#ff9546/#eaf4ff", "#ff4612", "#ff4612/#eaf4ff", "#eff6ff", "#166aff", "#166aff/#eaf4ff", "#15ed8c", "#15ed8c/#eaf4ff", "#b355ff", "#b355ff/#eaf4ff", "#26d9ff"], "paint": [0.009, 0.042, 0.155]},
    "features": {"style": "pacific-gt", "font": "sans", "needleStyle": "floating-laser", "drivelogic": "none", "road": true, "roadStyle": "cyber-curving", "roadSpeedRed": false, "podDynamicG": true, "rpmGaugeShiftFlash": true, "shiftBar": true, "miniPods": false, "miniNeedles": false, "centerBridge": false, "mEmblem": false, "bottomConsole": true, "gforceAlways": false, "activeNumeralHalo": true, "adaptiveModes": true}
  },
  {
    "schema": "cluster3d-theme-v1",
    "id": "crystal-3d",
    "name": "Crystal 3D",
    "author": "Cluster-3D",
    "version": "1.0.0",
    "description": "Eighty cut-crystal stones light up with speed and RPM on path-traced metal and lacquer. Four BC views, live reflections and a 6,000 rpm shift cue. Use Cluster 3D 0.14.1 or later.",
    "palette": {"accent": [0.35, 0.74, 1, 1], "accent2": [1, 0.6, 0.12, 1], "arcLo": [0.11, 0.58, 1, 1], "arcHi": [0.58, 0.89, 1, 1], "arcRed": [1, 0.13, 0.12, 1], "textHi": [0.95, 0.98, 1, 1], "textSub": [0.63, 0.68, 0.74, 1], "bgBase": [0, 0, 0, 1]},
    "camera": {"fov": 28, "cx": 0, "cy": 0, "cz": 5.06, "crx": 0, "cry": 0, "crz": 0, "podTilt": 0, "miniTilt": 0, "dynamic": false},
    "materials": {"bezelMetallic": 0.92, "bezelColor": [0.8, 0.86, 0.94, 1], "bowlColor": [0.004, 0.005, 0.007, 1], "needleColor": [0.8, 0.93, 1, 1], "redlineRpm": 6000, "maxRpm": 8000, "shiftStartRpm": 4800, "ambientSlots": ["#ff9546", "#ff9546/#eaf4ff", "#ff4612", "#ff4612/#eaf4ff", "#eff6ff", "#166aff", "#166aff/#eaf4ff", "#15ed8c", "#15ed8c/#eaf4ff", "#b355ff", "#b355ff/#eaf4ff", "#26d9ff"]},
    "features": {"style": "crystal", "font": "sans", "needleStyle": "floating-laser", "drivelogic": "none", "road": false, "roadStyle": "cyber-curving", "roadSpeedRed": false, "podDynamicG": true, "rpmGaugeShiftFlash": true, "shiftBar": true, "miniPods": false, "miniNeedles": false, "centerBridge": false, "mEmblem": false, "bottomConsole": false, "gforceAlways": false, "activeNumeralHalo": true, "adaptiveModes": false}
  },
  {
    "schema": "cluster3d-theme-v1",
    "id": "alpine-gt-3d",
    "name": "Alpine GT 3D",
    "author": "Cluster-3D",
    "version": "2.4.1",
    "description": "Graphite sedan with an M plate and ambient lighting. Explore an alpine pass in rain and fog. Four BC views and a 6,000 rpm shift cue. Use Cluster 3D 0.13.8 or later.",
    "palette": {"accent": [0.3, 0.83, 1, 1], "accent2": [1, 0.5, 0.21, 1], "arcLo": [0.04, 0.4, 0.96, 1], "arcHi": [0.64, 0.96, 1, 1], "arcRed": [1, 0.12, 0.16, 1], "textHi": [0.98, 0.99, 1, 1], "textSub": [0.65, 0.74, 0.82, 1], "bgBase": [0.006, 0.012, 0.025, 1]},
    "camera": {"fov": 28, "cx": 0, "cy": 0, "cz": 5.06, "crx": 0, "cry": 0, "crz": 0, "podTilt": 0, "miniTilt": 0, "dynamic": false},
    "materials": {"bezelMetallic": 0.92, "bezelColor": [0.78, 0.86, 0.96, 1], "bowlColor": [0.014, 0.024, 0.04, 1], "needleColor": [1, 0.22, 0.05, 1], "redlineRpm": 6000, "maxRpm": 8000, "shiftStartRpm": 4800, "ambientSlots": ["#ff9546", "#ff9546/#eaf4ff", "#ff4612", "#ff4612/#eaf4ff", "#eff6ff", "#166aff", "#166aff/#eaf4ff", "#15ed8c", "#15ed8c/#eaf4ff", "#b355ff", "#b355ff/#eaf4ff", "#26d9ff"]},
    "features": {"style": "alpine-gt", "font": "sans", "needleStyle": "floating-laser", "drivelogic": "none", "road": true, "roadStyle": "cyber-curving", "roadSpeedRed": false, "podDynamicG": true, "rpmGaugeShiftFlash": true, "shiftBar": true, "miniPods": false, "miniNeedles": false, "centerBridge": false, "mEmblem": true, "bottomConsole": true, "gforceAlways": false, "activeNumeralHalo": true, "adaptiveModes": true}
  },
  {
    "schema": "cluster3d-theme-v1",
    "id": "crystal-deck-3d",
    "name": "Crystal Deck 3D",
    "author": "Raslin777",
    "version": "1.0.0",
    "description": "Path-traced glass decks over a night valley. Ice-blue speed slabs, eight ribbed rev blocks lit from within, a refracting shift cube and live route signs. Use Cluster 3D 0.15.0 or later.",
    "palette": {"accent": [0.42, 0.72, 1, 1], "accent2": [1, 0.42, 0.1, 1], "arcLo": [0.62, 0.03, 0.05, 1], "arcHi": [1, 0.5, 0.05, 1], "arcRed": [1, 0.1, 0.08, 1], "textHi": [0.93, 0.95, 0.97, 1], "textSub": [0.7, 0.745, 0.79, 1], "bgBase": [0.002, 0.004, 0.007, 1]},
    "camera": {"fov": 28, "cx": 0, "cy": 0, "cz": 5.06, "crx": 0, "cry": 0, "crz": 0, "podTilt": 0, "miniTilt": 0, "dynamic": false},
    "materials": {"bezelMetallic": 0.9, "bezelColor": [0.8, 0.88, 0.96, 1], "bowlColor": [0.01, 0.016, 0.024, 1], "needleColor": [1, 0.42, 0.06, 1], "redlineRpm": 6500, "maxRpm": 8000, "shiftStartRpm": 5500},
    "features": {"style": "crystal-deck", "font": "sans", "needleStyle": "floating-laser", "drivelogic": "none", "road": true, "roadStyle": "cyber-curving", "roadSpeedRed": false, "podDynamicG": false, "rpmGaugeShiftFlash": true, "shiftBar": false, "miniPods": false, "miniNeedles": false, "centerBridge": false, "mEmblem": true, "bottomConsole": true, "gforceAlways": false, "activeNumeralHalo": false, "adaptiveModes": false}
  },
  {
    "schema": "cluster3d-theme-v1",
    "id": "crystal-deck-nav",
    "name": "Crystal Deck Nav",
    "author": "Raslin777",
    "version": "1.0.0",
    "description": "Crystal Deck's glass over a live map. Real roads round the car, BMW's route ahead in blue, the street you are on and the next exit. Use Cluster 3D 0.18.0 or later.",
    "palette": {"accent": [0.42, 0.72, 1, 1], "accent2": [1, 0.42, 0.1, 1], "arcLo": [0.62, 0.03, 0.05, 1], "arcHi": [1, 0.5, 0.05, 1], "arcRed": [1, 0.1, 0.08, 1], "textHi": [0.93, 0.95, 0.97, 1], "textSub": [0.7, 0.745, 0.79, 1], "bgBase": [0.002, 0.004, 0.007, 1]},
    "camera": {"fov": 28, "cx": 0, "cy": 0, "cz": 5.06, "crx": 0, "cry": 0, "crz": 0, "podTilt": 0, "miniTilt": 0, "dynamic": false},
    "materials": {"bezelMetallic": 0.9, "bezelColor": [0.8, 0.88, 0.96, 1], "bowlColor": [0.01, 0.016, 0.024, 1], "needleColor": [1, 0.42, 0.06, 1], "redlineRpm": 6500, "maxRpm": 8000, "shiftStartRpm": 5500},
    "features": {"style": "crystal-deck-nav", "font": "sans", "needleStyle": "floating-laser", "drivelogic": "none", "road": true, "roadStyle": "cyber-curving", "roadSpeedRed": false, "podDynamicG": false, "rpmGaugeShiftFlash": true, "shiftBar": false, "miniPods": false, "miniNeedles": false, "centerBridge": false, "mEmblem": true, "bottomConsole": true, "gforceAlways": false, "activeNumeralHalo": false, "adaptiveModes": false}
  },
  {
    "schema": "cluster3d-theme-v1",
    "id": "classic-black-3d",
    "name": "Classic Black 3D",
    "author": "Cluster-3D",
    "version": "1.0.0",
    "description": "Photorealistic analog cluster. Satin chrome speedometer and tachometer, inset fuel and oil gauges, center screen with four BC views and eight shift lights. Use Cluster 3D 0.16.0 or later.",
    "palette": {"accent": [1, 0.541, 0.169, 1], "accent2": [1, 0.24, 0.16, 1], "arcLo": [0.91, 0.925, 0.94, 1], "arcHi": [1, 1, 1, 1], "arcRed": [1, 0.2, 0.13, 1], "textHi": [0.98, 0.985, 0.99, 1], "textSub": [0.57, 0.59, 0.62, 1], "bgBase": [0, 0, 0, 1]},
    "camera": {"fov": 28, "cx": 0, "cy": 0, "cz": 5.06, "crx": 0, "cry": 0, "crz": 0, "podTilt": 0, "miniTilt": 0, "dynamic": false},
    "materials": {"bezelMetallic": 1, "bezelColor": [0.79, 0.8, 0.82, 1], "bowlColor": [0.074, 0.074, 0.082, 1], "needleColor": [0.98, 0.2, 0.15, 1], "redlineRpm": 6000, "maxRpm": 8000, "shiftStartRpm": 4800},
    "features": {"style": "classic-analog", "font": "sans", "needleStyle": "floating-laser", "drivelogic": "none", "road": false, "roadStyle": "cyber-ribbed", "roadSpeedRed": false, "podDynamicG": false, "rpmGaugeShiftFlash": true, "shiftBar": true, "miniPods": true, "miniNeedles": true, "centerBridge": false, "mEmblem": false, "bottomConsole": false, "gforceAlways": false, "activeNumeralHalo": false, "adaptiveModes": true}
  },
  {
    schema: 'cluster3d-theme-v1',
    id: 'bmw-hyperion-3d',
    name: 'BMW Monolith Hyperion 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'Radical zero-dial futuristic 3D BMW hypercar/fighter-jet cockpit: full-width panoramic 3D 48-blade turbine RPM canopy, center hero speed monolith, live G-banking 3D sculpted BMW coupe hologram, 26-deg canted glass HUD telemetry wings, transforming live across ECO PRO, COMFORT, and SPORT+.',
    palette: {
      accent:  [1.00, 0.08, 0.11, 1.0],
      accent2: [0.16, 0.58, 1.00, 1.0],
      arcLo:   [0.12, 0.58, 1.00, 1.0],
      arcHi:   [1.00, 0.14, 0.12, 1.0],
      arcRed:  [1.00, 0.04, 0.06, 1.0],
      textHi:  [0.98, 0.99, 1.00, 1.0],
      textSub: [0.74, 0.78, 0.86, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 28, cx: 0, cy: 0.08, cz: 5.20, crx: -2.0, cry: 0, crz: 0,
      podTilt: 26, miniTilt: 26, dynamic: false,
    },
    materials: {
      bezelMetallic: 0.94,
      bezelColor: [0.84, 0.88, 0.94, 1.0],
      bowlColor:  [0.004, 0.005, 0.008, 1.0],
      needleColor: [1.00, 0.10, 0.12, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4800,
    },
    features: {
      style: 'bmw-hyperion',
      font: 'm5',
      needleStyle: 'floating-laser',
      drivelogic: 'none',
      road: true,
      roadStyle: 'cyber-curving',
      roadSpeedRed: true,
      podDynamicG: true,
      rpmGaugeShiftFlash: true,
      shiftBar: false,
      miniPods: false,
      miniNeedles: false,
      centerBridge: false,
      mEmblem: true,
      bottomConsole: true,
      gforceAlways: true,
      activeNumeralHalo: false,
      adaptiveModes: true,
    },
  },
  {
    schema: 'cluster3d-theme-v1',
    id: 'bmw-vision-3d',
    name: 'BMW Vision Neue-M 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'Flagship multi-layer 3D BMW Twin-Wing cockpit with 512x512 PBR carbon/brushed-platinum textures, studio BMW Roundel & ///M emblems, sapphire glass & optical bloom layers, transforming live across ECO PRO, COMFORT, and SPORT/M TRACK.',
    palette: {
      accent:  [1.00, 0.54, 0.12, 1.0],
      accent2: [0.90, 0.76, 0.54, 1.0],
      arcLo:   [0.66, 0.28, 0.05, 1.0],
      arcHi:   [1.00, 0.62, 0.16, 1.0],
      arcRed:  [1.00, 0.12, 0.12, 1.0],
      textHi:  [0.98, 0.99, 1.00, 1.0],
      textSub: [0.74, 0.78, 0.86, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 28, cx: 0, cy: 0.08, cz: 5.24, crx: -2.6, cry: 0, crz: 0,
      podTilt: 16, miniTilt: 24, dynamic: false,
    },
    materials: {
      bezelMetallic: 0.94,
      bezelColor: [0.84, 0.86, 0.92, 1.0],
      bowlColor:  [0.004, 0.005, 0.008, 1.0],
      needleColor: [1.00, 0.52, 0.10, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4800,
    },
    features: {
      style: 'bmw-vision',
      font: 'm5',
      needleStyle: 'floating-laser',
      drivelogic: 'right',
      road: true,
      roadStyle: 'cyber-curving',
      roadSpeedRed: true,
      podDynamicG: true,
      rpmGaugeShiftFlash: true,
      shiftBar: true,
      miniPods: true,
      miniNeedles: false,
      centerBridge: false,
      mEmblem: true,
      bottomConsole: true,
      gforceAlways: false,
      activeNumeralHalo: true,
      adaptiveModes: true,
    },
  },
  DEFAULT_THEME,
  {
    schema: 'cluster3d-theme-v1',
    id: 'm5-cyber-motorsport-3d',
    name: 'M5 Cyber Motorsport 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'Deeper 19-degree smoked-titanium M5 3D horseshoe dials, hollow OLED inner arches with floating watchmaker laser needles, symmetric Drivelogic bars, cyber speed-ribbed highway, and Yellow PREP -> Red SHIFT RPM flash.',
    palette: {
      accent:  [1.00, 0.09, 0.12, 1.0],
      accent2: [0.76, 0.14, 0.18, 1.0],
      arcLo:   [0.64, 0.07, 0.10, 1.0],
      arcHi:   [1.00, 0.16, 0.14, 1.0],
      arcRed:  [1.00, 0.05, 0.07, 1.0],
      textHi:  [0.98, 0.99, 1.00, 1.0],
      textSub: [0.72, 0.75, 0.82, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 28, cx: 0, cy: 0.08, cz: 5.20, crx: -2.8, cry: 0, crz: 0,
      podTilt: 19, miniTilt: 26, dynamic: false,
    },
    materials: {
      bezelMetallic: 0.90,
      bezelColor: [0.64, 0.66, 0.72, 1.0],
      bowlColor:  [0.003, 0.004, 0.006, 1.0],
      needleColor: [1.00, 0.10, 0.12, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4800,
    },
    features: {
      style: 'm5-horseshoe',
      font: 'm5',
      needleStyle: 'floating-laser',
      drivelogic: 'symmetric',
      road: true,
      roadStyle: 'cyber-ribbed',
      roadSpeedRed: true,
      podDynamicG: true,
      rpmGaugeShiftFlash: true,
      shiftBar: false,
      miniPods: true,
      miniNeedles: true,
      centerBridge: false,
      mEmblem: true,
      bottomConsole: true,
      gforceAlways: false,
      activeNumeralHalo: true,
    },
  },
  {
    schema: 'cluster3d-theme-v1',
    id: 'm5-track-redline-3d',
    name: 'M5 Track Redline 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'Track-focused M5 3D horseshoe cockpit with always-on holographic 3D G-Force reticle above gear, curving molten-red speed highway, live Lat/Long G-shifting pods, and blazing Yellow -> Red RPM shift strobe.',
    palette: {
      accent:  [1.00, 0.06, 0.08, 1.0],
      accent2: [0.92, 0.16, 0.18, 1.0],
      arcLo:   [0.68, 0.06, 0.09, 1.0],
      arcHi:   [1.00, 0.12, 0.12, 1.0],
      arcRed:  [1.00, 0.04, 0.06, 1.0],
      textHi:  [0.99, 0.98, 0.99, 1.0],
      textSub: [0.76, 0.70, 0.74, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 28, cx: 0, cy: 0.08, cz: 5.20, crx: -2.8, cry: 0, crz: 0,
      podTilt: 17, miniTilt: 24, dynamic: false,
    },
    materials: {
      bezelMetallic: 0.92,
      bezelColor: [0.70, 0.72, 0.78, 1.0],
      bowlColor:  [0.003, 0.003, 0.005, 1.0],
      needleColor: [1.00, 0.08, 0.10, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4800,
    },
    features: {
      style: 'm5-horseshoe',
      font: 'm5',
      needleStyle: 'floating-laser',
      drivelogic: 'right',
      road: true,
      roadStyle: 'cyber-curving',
      roadSpeedRed: true,
      podDynamicG: true,
      rpmGaugeShiftFlash: true,
      shiftBar: false,
      miniPods: true,
      miniNeedles: true,
      centerBridge: false,
      mEmblem: true,
      bottomConsole: true,
      gforceAlways: true,
      activeNumeralHalo: true,
    },
  },
  {
    schema: 'cluster3d-theme-v1',
    id: 'cyber-crimson-3d',
    name: 'Cyber Crimson 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'OLED-black Cyber crimson cockpit: speed-red road, G-reactive MPH/RPM pods, RPM gauge shift flash.',
    palette: {
      accent:  [1.00, 0.09, 0.12, 1.0],
      accent2: [0.78, 0.12, 0.18, 1.0],
      arcLo:   [0.65, 0.08, 0.14, 1.0],
      arcHi:   [1.00, 0.16, 0.14, 1.0],
      arcRed:  [1.00, 0.06, 0.08, 1.0],
      textHi:  [0.98, 0.96, 0.97, 1.0],
      textSub: [0.76, 0.56, 0.60, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 28, cx: 0, cy: 0.12, cz: 5.20, crx: -3.2, cry: 0, crz: 0,
      podTilt: 17, miniTilt: 24, dynamic: true,
    },
    materials: {
      bezelMetallic: 0.90,
      bezelColor: [0.52, 0.50, 0.55, 1.0],
      bowlColor:  [0.004, 0.004, 0.006, 1.0],
      needleColor: [1.00, 0.10, 0.12, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4800,
    },
    features: {
      style: 'round', font: 'sans', needleStyle: 'floating-laser', drivelogic: 'none',
      road: true, roadStyle: 'cyber-ribbed', roadSpeedRed: true, podDynamicG: true, rpmGaugeShiftFlash: true,
      shiftBar: false, miniPods: true, miniNeedles: false, centerBridge: false,
      mEmblem: false, bottomConsole: false, gforceAlways: false, activeNumeralHalo: false,
    },
  },
  {
    schema: 'cluster3d-theme-v1',
    id: 'm-motorsport-3d',
    name: 'M Motorsport 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'OLED-black machined titanium 3D pods, crimson needles, 11-LED shift visor, obsidian highway.',
    palette: {
      accent:  [0.95, 0.14, 0.16, 1.0],
      accent2: [0.16, 0.56, 1.00, 1.0],
      arcLo:   [0.20, 0.62, 1.00, 1.0],
      arcHi:   [0.94, 0.97, 1.00, 1.0],
      arcRed:  [1.00, 0.12, 0.12, 1.0],
      textHi:  [0.97, 0.98, 1.00, 1.0],
      textSub: [0.62, 0.70, 0.82, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 28, cx: 0, cy: 0.12, cz: 5.20, crx: -3.2, cry: 0, crz: 0,
      podTilt: 15, miniTilt: 24, dynamic: false,
    },
    materials: {
      bezelMetallic: 0.88,
      bezelColor: [0.62, 0.66, 0.74, 1.0],
      bowlColor:  [0.004, 0.005, 0.008, 1.0],
      needleColor: [0.98, 0.14, 0.12, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4600,
    },
    features: {
      style: 'round', font: 'sans', needleStyle: 'floating-laser', drivelogic: 'none',
      road: true, roadStyle: 'cyber-ribbed', roadSpeedRed: false, podDynamicG: false, rpmGaugeShiftFlash: false,
      shiftBar: true, miniPods: true, miniNeedles: false, centerBridge: true,
      mEmblem: false, bottomConsole: false, gforceAlways: false, activeNumeralHalo: false,
    },
  },
  {
    schema: 'cluster3d-theme-v1',
    id: 'cyber-cyan-3d',
    name: 'Cyber Cyan 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'OLED-black holographic cyan cockpit with live G-force dynamic pod & camera motion.',
    palette: {
      accent:  [0.06, 0.88, 0.96, 1.0],
      accent2: [0.18, 0.42, 0.98, 1.0],
      arcLo:   [0.05, 0.78, 0.96, 1.0],
      arcHi:   [0.62, 0.98, 1.00, 1.0],
      arcRed:  [1.00, 0.18, 0.22, 1.0],
      textHi:  [0.94, 0.99, 1.00, 1.0],
      textSub: [0.54, 0.78, 0.88, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 28, cx: 0, cy: 0.12, cz: 5.20, crx: -3.2, cry: 0, crz: 0,
      podTilt: 16, miniTilt: 24, dynamic: true,
    },
    materials: {
      bezelMetallic: 0.92,
      bezelColor: [0.54, 0.64, 0.72, 1.0],
      bowlColor:  [0.004, 0.006, 0.010, 1.0],
      needleColor: [0.10, 0.92, 1.00, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4600,
    },
    features: {
      style: 'round', font: 'sans', needleStyle: 'floating-laser', drivelogic: 'none',
      road: true, roadStyle: 'cyber-ribbed', roadSpeedRed: false, podDynamicG: true, rpmGaugeShiftFlash: true,
      shiftBar: false, miniPods: true, miniNeedles: false, centerBridge: false,
      mEmblem: false, bottomConsole: false, gforceAlways: false, activeNumeralHalo: false,
    },
  },
  {
    schema: 'cluster3d-theme-v1',
    id: 'corsa-red-3d',
    name: 'Corsa Red 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'OLED-black deep 22-degree tilted track pods with smoked bezels and amber-to-red sweep.',
    palette: {
      accent:  [1.00, 0.24, 0.08, 1.0],
      accent2: [1.00, 0.58, 0.08, 1.0],
      arcLo:   [1.00, 0.62, 0.10, 1.0],
      arcHi:   [1.00, 0.26, 0.10, 1.0],
      arcRed:  [1.00, 0.08, 0.08, 1.0],
      textHi:  [1.00, 0.97, 0.94, 1.0],
      textSub: [0.88, 0.68, 0.58, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 29, cx: 0, cy: 0.10, cz: 5.08, crx: -2.6, cry: 0, crz: 0,
      podTilt: 22, miniTilt: 28, dynamic: false,
    },
    materials: {
      bezelMetallic: 0.78,
      bezelColor: [0.48, 0.44, 0.46, 1.0],
      bowlColor:  [0.005, 0.004, 0.004, 1.0],
      needleColor: [1.00, 0.22, 0.06, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4800,
    },
    features: {
      style: 'round', font: 'sans', needleStyle: 'floating-laser', drivelogic: 'none',
      road: true, roadStyle: 'cyber-ribbed', roadSpeedRed: true, podDynamicG: false, rpmGaugeShiftFlash: true,
      shiftBar: true, miniPods: true, miniNeedles: false, centerBridge: true,
      mEmblem: false, bottomConsole: false, gforceAlways: false, activeNumeralHalo: false,
    },
  },
  {
    schema: 'cluster3d-theme-v1',
    id: 'gt-emerald-3d',
    name: 'GT Emerald 3D',
    author: 'Cluster-3D',
    version: '1.0.0',
    description: 'OLED-black champagne-titanium 3D pods, racing emerald telemetry, golden needle accents.',
    palette: {
      accent:  [0.12, 0.88, 0.52, 1.0],
      accent2: [0.92, 0.74, 0.28, 1.0],
      arcLo:   [0.08, 0.76, 0.46, 1.0],
      arcHi:   [0.92, 0.84, 0.48, 1.0],
      arcRed:  [1.00, 0.18, 0.16, 1.0],
      textHi:  [0.96, 0.99, 0.96, 1.0],
      textSub: [0.62, 0.78, 0.70, 1.0],
      bgBase:  [0.000, 0.000, 0.000, 1.0],
    },
    camera: {
      fov: 28, cx: 0, cy: 0.12, cz: 5.22, crx: -3.2, cry: 0, crz: 0,
      podTilt: 14, miniTilt: 22, dynamic: false,
    },
    materials: {
      bezelMetallic: 0.86,
      bezelColor: [0.64, 0.62, 0.56, 1.0],
      bowlColor:  [0.004, 0.006, 0.005, 1.0],
      needleColor: [0.96, 0.76, 0.22, 1.0],
      redlineRpm: 6500,
      maxRpm: 8000,
      shiftStartRpm: 4800,
    },
    features: {
      style: 'round', font: 'sans', needleStyle: 'floating-laser', drivelogic: 'none',
      road: true, roadStyle: 'cyber-ribbed', roadSpeedRed: false, podDynamicG: false, rpmGaugeShiftFlash: false,
      shiftBar: true, miniPods: true, miniNeedles: false, centerBridge: true,
      mEmblem: false, bottomConsole: false, gforceAlways: false, activeNumeralHalo: false,
    },
  },
];

// Linear RGB car paint, with an optional second colour for the Sport modes.
function paintColors(m) {
  const clean = (v) => Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every(Number.isFinite)
    ? v.slice(0, 3).map((x) => Math.min(1, Math.max(0, x))) : null;
  const out = { paint: clean(m.paint) || [0.009, 0.042, 0.155] };
  const sport = clean(m.paintSport);
  if (sport) out.paintSport = sport;
  return out;
}

function sanitizeTheme(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('theme must be a JSON object');
  if (raw.schema !== 'cluster3d-theme-v1') throw new Error('unsupported schema: ' + raw.schema);
  const id = String(raw.id || '').trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(id)) throw new Error('invalid theme id: ' + id);
  const name = String(raw.name || id).trim().slice(0, 48);
  const author = String(raw.author || 'Community').trim().slice(0, 40);
  const version = String(raw.version || '1.0.0').trim().slice(0, 20);
  // Older official downloads keep their saved materials and version. The
  // app supplies the current bodywork, so use its description for those too.
  const legacyAlpine = id === 'alpine-gt-3d' && author === 'Cluster-3D' && version === '2.4.0';
  const description = legacyAlpine ? BUNDLED_THEMES.find(t => t.id === id).description
    : String(raw.description || '').trim().slice(0, 240);

  const p = raw.palette || {};
  const dp = DEFAULT_THEME.palette;
  const c = raw.camera || {};
  const dc = DEFAULT_THEME.camera;
  const m = raw.materials || {};
  const dm = DEFAULT_THEME.materials;
  const f = raw.features || {};
  const style = choice(f.style, ['round', 'm5-horseshoe', 'bmw-vision', 'bmw-hyperion', 'alpine-gt', 'pacific-gt', 'crystal', 'crystal-deck', 'crystal-deck-nav', 'classic-analog', 'grand-touring', 'm-bracket'], 'round');
  // A picture theme without its pictures cannot be drawn. Refuse it here.
  const pack = packs.known(style) ? { assets: packs.clean(raw.assets, style) } : {};
  const isM5 = style === 'm5-horseshoe';
  const isRoad = style === 'alpine-gt' || style === 'pacific-gt';
  const isVision = style === 'bmw-vision' || style === 'bmw-hyperion' || isRoad || style === 'crystal-deck' || style === 'crystal-deck-nav';
  // These read the cabin lighting and bring a font of their own.
  const lit = isRoad || style === 'crystal';

  return Object.assign({
    schema: 'cluster3d-theme-v1',
    id: id,
    name: name,
    author: author,
    version: version,
    description: description,
    palette: {
      accent:  rgba(p.accent, dp.accent),
      accent2: rgba(p.accent2, dp.accent2),
      arcLo:   rgba(p.arcLo, dp.arcLo),
      arcHi:   rgba(p.arcHi, dp.arcHi),
      arcRed:  rgba(p.arcRed, dp.arcRed),
      textHi:  rgba(p.textHi, dp.textHi),
      textSub: rgba(p.textSub, dp.textSub),
      bgBase:  rgba(p.bgBase, [0, 0, 0, 1]),
    },
    camera: {
      fov:      num(c.fov, dc.fov, 18, 45),
      cx:       num(c.cx, dc.cx, -1.5, 1.5),
      cy:       num(c.cy, dc.cy, -0.5, 0.8),
      cz:       num(c.cz, dc.cz, 3.8, 7.0),
      crx:      num(c.crx, dc.crx, -15, 10),
      cry:      num(c.cry, dc.cry, -10, 10),
      crz:      num(c.crz, dc.crz, -10, 10),
      podTilt:  num(c.podTilt, dc.podTilt, 0, 32),
      miniTilt: num(c.miniTilt, dc.miniTilt, 0, 38),
      dynamic:  !!c.dynamic,
    },
    materials: Object.assign({
      bezelMetallic: num(m.bezelMetallic, dm.bezelMetallic, 0, 1),
      bezelColor:    rgba(m.bezelColor, dm.bezelColor),
      bowlColor:     rgba(m.bowlColor, dm.bowlColor),
      needleColor:   rgba(m.needleColor, dm.needleColor),
      redlineRpm:    num(m.redlineRpm, dm.redlineRpm, 4500, 9000),
      maxRpm:        num(m.maxRpm, dm.maxRpm, 6000, 10000),
      shiftStartRpm: num(m.shiftStartRpm, dm.shiftStartRpm, 3000, 8500),
    }, lit ? {
      ambientSlots: BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d').materials.ambientSlots.map((fallback, i) => {
        const value = Array.isArray(m.ambientSlots) && m.ambientSlots[i];
        return typeof value === 'string' && /^#[a-f\d]{6}(\/#[a-f\d]{6})?$/i.test(value) ? value : fallback;
      }),
    } : {}, style === 'pacific-gt' ? paintColors(m) : {}),
    features: {
      style:              style,
      font:               lit || style === 'crystal-deck' || style === 'crystal-deck-nav' || style === 'classic-analog' ? 'sans' : style === 'grand-touring' ? 'jost' : style === 'm-bracket' ? 'bracket' : choice(f.font, ['sans', 'm5'], (isM5 || isVision) ? 'm5' : 'sans'),
      needleStyle:        choice(f.needleStyle, ['floating-laser', 'm5-hub'], 'floating-laser'),
      drivelogic:         choice(f.drivelogic, ['none', 'right', 'symmetric'], (isM5 || isVision) ? 'right' : 'none'),
      road:               f.road !== false,
      roadStyle:          choice(f.roadStyle, ['oem-bridge', 'cyber-ribbed', 'cyber-curving'], 'cyber-ribbed'),
      roadSpeedRed:       !!f.roadSpeedRed,
      podDynamicG:        !!f.podDynamicG,
      rpmGaugeShiftFlash: !!f.rpmGaugeShiftFlash,
      shiftBar:           f.shiftBar !== false,
      miniPods:           f.miniPods !== false,
      miniNeedles:        f.miniNeedles !== undefined ? !!f.miniNeedles : isM5,
      centerBridge:       f.centerBridge !== false,
      mEmblem:            f.mEmblem !== undefined ? !!f.mEmblem : (isM5 || isVision),
      bottomConsole:      f.bottomConsole !== undefined ? !!f.bottomConsole : (isM5 || isVision),
      gforceAlways:       !!f.gforceAlways,
      activeNumeralHalo:  f.activeNumeralHalo !== undefined ? !!f.activeNumeralHalo : (isM5 || isVision),
      adaptiveModes:      f.adaptiveModes !== undefined ? !!f.adaptiveModes : isVision,
    },
  }, pack);
}

class ThemeStore {
  constructor(dataDir, log) {
    this.dir = path.join(dataDir || process.cwd(), 'themes');
    this.log = log || console;
    this.pictures = path.join(this.dir, 'pictures');
    this.keep = [];        // pictures of the online list
    this.holding = false;  // a download is running
    this.installed = new Map();
    this._loadInstalled();
  }

  _ensureDir() {
    if (!fs.existsSync(this.dir)) fs.mkdirSync(this.dir);
  }

  _loadInstalled() {
    this.installed.clear();
    if (!fs.existsSync(this.dir)) return;
    let files = [];
    try { files = fs.readdirSync(this.dir); } catch (e) { return; }
    files.forEach((f) => {
      if (!f.endsWith('.json')) return;
      try {
        const raw = fs.readFileSync(path.join(this.dir, f), 'utf8');
        const parsed = JSON.parse(raw);
        const theme = sanitizeTheme(parsed);
        if (theme.assets) {
          if (!theme.assets.every((a) => packs.has(this.pictures, a))) throw new Error('pictures missing, install it again');
          theme._files = this.pictures;
        }
        theme._source = parsed._source || 'installed';
        theme._catalogHash = parsed._catalogHash;
        theme._bundled = false;
        this.installed.set(theme.id, theme);
      } catch (e) {
        this.log.warn('Cluster 3D theme load skipped ' + f + ': ' + String(e && e.message || e));
      }
    });
  }

  list() {
    const out = [];
    const seen = {};
    this.installed.forEach((t) => {
      seen[t.id] = true;
      out.push(t);
    });
    BUNDLED_THEMES.forEach((t) => {
      if (!seen[t.id]) out.push(Object.assign({}, t, { _bundled: true, _source: 'bundled' }));
    });
    return out;
  }

  get(id) {
    if (this.installed.has(id)) return this.installed.get(id);
    const found = BUNDLED_THEMES.find((t) => t.id === id);
    if (found) return Object.assign({}, found, { _bundled: true, _source: 'bundled' });
    return Object.assign({}, DEFAULT_THEME, { _bundled: true, _source: 'bundled' });
  }

  install(rawJson, sourceLabel, catalogHash) {
    const clean = sanitizeTheme(rawJson);
    if (clean.assets && !clean.assets.every((a) => packs.has(this.pictures, a))) throw new Error('pictures missing');
    const toSave = Object.assign({}, clean, { _source: sourceLabel || 'repo' });
    if (catalogHash) toSave._catalogHash = catalogHash;
    const text = JSON.stringify(toSave, null, 2);
    if (Buffer.byteLength(text, 'utf8') > MAX_THEME_BYTES) throw new Error('theme file too large');
    this._ensureDir();
    const target = path.join(this.dir, clean.id + '.json');
    fs.writeFileSync(target + '.tmp', text, 'utf8');
    fs.renameSync(target + '.tmp', target);
    toSave._bundled = false;
    if (clean.assets) toSave._files = this.pictures;
    this.installed.set(clean.id, toSave);
    return toSave;
  }

  remove(id) {
    if (!this.installed.has(id)) return false;
    const target = path.join(this.dir, id + '.json');
    try { fs.unlinkSync(target); } catch (e) { /* already gone */ }
    this.installed.delete(id);
    this.prune();
    return true;
  }

  savePicture(item, buf) {
    this._ensureDir();
    if (!fs.existsSync(this.pictures)) fs.mkdirSync(this.pictures);
    const target = packs.place(this.pictures, item);
    try {
      fs.writeFileSync(target + '.tmp', buf);
      fs.renameSync(target + '.tmp', target);
    } catch (e) {
      try { fs.unlinkSync(target + '.tmp'); } catch (_e) { /* never written */ }
      if (e && (e.code === 'ENOSPC' || e.code === 'EDQUOT' || e.errno === -122)) throw new Error('no storage left, delete a downloaded theme');
      throw e;
    }
  }

  // Removes pictures that no installed theme and no online card uses.
  prune() {
    if (this.holding) return;
    const used = {};
    this.installed.forEach((t) => (t.assets || []).forEach((a) => { used[a.sha256 + '.wad'] = true; }));
    this.keep.forEach((a) => { used[a.sha256 + '.wad'] = true; });
    let files = [];
    try { files = fs.readdirSync(this.pictures); } catch (e) { return; }
    files.filter((f) => !used[f]).forEach((f) => {
      try { fs.unlinkSync(path.join(this.pictures, f)); } catch (e) { /* next time */ }
    });
  }
}

module.exports = {
  DEFAULT_THEME,
  BUNDLED_THEMES,
  MAX_THEME_BYTES,
  sanitizeTheme,
  ThemeStore,
};
