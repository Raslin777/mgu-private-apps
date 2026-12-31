'use strict';
// Perspective meshes use a common camera and shared SDF text layers.
// Alpine's scene bindings are shared with the WebGL tester in alpine.js.
// The native adapters own resource setup and signal conversion.
// Grand Touring draws live pointers and displays over one baked picture.
// Chicane Pro is drawn as flat geometry in panel pixels, without pictures.
const fs = require('fs');
const path = require('path');
const packed = require('./packed');
const FrameMonitor = require('./performance');
const SHADERS = require('./shaders_3d');
const Alpine = require('./alpine');
const Touring = require('./touring');
const Bracket = require('./bracket');
const { Glide } = require('./glide');
const panelLayout = require('./panel_layout');
const { panelMode } = require('./signals');
const alpineNative = require('./alpine_native');
const crystalNative = require('./crystal_native');
const Crystal = require('./crystal');
const touringNative = require('./touring_native');
const bracketNative = require('./bracket_native');
const garage = require('./garage');
const { buildAlpine } = require('./alpine_mesh');
const CrystalDeck = require('./crystal_deck');
const deckNative = require('./crystal_deck_native');
const deckType = require('./crystal_deck_type');
const navNative = require('./crystal_nav_native');
const Classic = require('./classic');
const classicNative = require('./classic_native');
const Pacific = require('./pacific');
const { buildPacific } = require('./pacific_mesh');
const { buildAllGeometries, buildM5Geometries, buildVisionGeometries, buildHyperionGeometries } = require('./mesh_builder');
const { layoutLine, formatNumber, formatClock, enumText } = require('./text');
const checkControl = require('./check_control');
const { DEFAULT_THEME } = require('./themes');

const PANEL_W = 1920;
const PANEL_H = 720;
const STRIP_Y = 646;
const BAND = { h: 16, notchFrom: 1196, notchTo: 1424, notchH: 12 };
const RATE_MS = 1000 / 60;
const TAU_MS = 32;
const CORNER_MS = 14;
const SETTLE_MS = 1200;
// A locked slot can alternate more slowly than the general flap guard.
// Never challenge the lock. Two observed losses in one mode yield the scene.
const LOCK_WINDOW_MS = 10000;
const FLAP_COUNT = 5;
const FLAP_WINDOW_MS = 5000;
const FLAP_HOLD_MS = 300000;
const DEG = Math.PI / 180;

// Full road scenes drawn by alpine_native.js. They share one signal path.
const ROAD_SCENES = {
  'alpine-gt': { scene: Alpine, build: buildAlpine },
  'pacific-gt': { scene: Pacific, build: buildPacific },
};
// Encoded bytes of a scene's textures, with the mip levels they carry.
function sceneAssetBytes(scene, compact) {
  return Object.keys(scene.assets || {}).reduce((sum, key) => {
    const a = scene.assets[key], down = compact && a.spare ? 2 : 1;
    let w = a.w / down, h = a.h / down, bytes = 0;
    do {
      bytes += w * h;
      w /= 2;
      h /= 2;
    } while (/mips|trilinear/.test(a.sampling) && w % 4 === 0 && h % 4 === 0);
    // Uncompressed pixels are kept twice, colour-only blocks take half a byte.
    return sum + bytes * (a.format === 'rgba8' ? 8 : a.format === 'etc2rgb' ? 0.5 : 1);
  }, 0);
}

function monotonicMs() {
  const t = process.hrtime();
  return t[0] * 1000 + t[1] / 1e6;
}

const PALETTES = {
  motorsport: {
    name: 'M Motorsport',
    accent:  [0.95, 0.14, 0.16, 1.0],
    accent2: [0.16, 0.56, 1.00, 1.0],
    arcLo:   [0.24, 0.68, 1.00, 1.0],
    arcHi:   [0.95, 0.97, 1.00, 1.0],
    arcRed:  [1.00, 0.14, 0.14, 1.0],
    textHi:  [0.97, 0.98, 1.00, 1.0],
    textSub: [0.62, 0.70, 0.82, 1.0],
  },
  cyan: {
    name: 'Cyber Cyan',
    accent:  [0.06, 0.88, 0.96, 1.0],
    accent2: [0.18, 0.42, 0.98, 1.0],
    arcLo:   [0.05, 0.78, 0.96, 1.0],
    arcHi:   [0.62, 0.98, 1.00, 1.0],
    arcRed:  [1.00, 0.20, 0.24, 1.0],
    textHi:  [0.94, 0.99, 1.00, 1.0],
    textSub: [0.54, 0.78, 0.88, 1.0],
  },
  corsa: {
    name: 'Corsa Red',
    accent:  [1.00, 0.24, 0.08, 1.0],
    accent2: [1.00, 0.58, 0.08, 1.0],
    arcLo:   [1.00, 0.62, 0.10, 1.0],
    arcHi:   [1.00, 0.26, 0.10, 1.0],
    arcRed:  [1.00, 0.08, 0.08, 1.0],
    textHi:  [1.00, 0.97, 0.94, 1.0],
    textSub: [0.88, 0.68, 0.58, 1.0],
  },
};

const CAMERAS = {
  cockpit: { name: 'Cockpit 3D',   cx: 0, cy: 0.12, cz: 5.20, crx: -3.0, cry: 0, crz: 0, fov: 28, podTilt: 15, miniTilt: 24, dynamic: false },
  dynamic: { name: 'Dynamic 3D',   cx: 0, cy: 0.12, cz: 5.22, crx: -3.2, cry: 0, crz: 0, fov: 28, podTilt: 16, miniTilt: 24, dynamic: true },
  low:     { name: 'Deep 3D',      cx: 0, cy: 0.10, cz: 5.05, crx: -2.6, cry: 0, crz: 0, fov: 29, podTilt: 22, miniTilt: 28, dynamic: false },
  flat:    { name: 'Classic Flat', cx: 0, cy: 0.08, cz: 5.38, crx: -2.0, cry: 0, crz: 0, fov: 27, podTilt: 0,  miniTilt: 6,  dynamic: false },
};

const BC_PAGES = [
  { id: 'road',   label: '3D ROAD' },
  { id: 'vitals', label: 'VITALS' },
  { id: 'trip',   label: 'TRIP & FUEL' },
  { id: 'gforce', label: 'G-FORCE' },
];

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function r3(v) { return Math.round(v * 1000) / 1000; }

function packVec4s(arr) {
  const out = [];
  for (let i = 0; i < 32; i++) out.push(arr[i] !== undefined ? arr[i] : -1);
  return out;
}

function roadStyleCode(name) {
  if (name === 'oem-bridge') return 0.0;
  if (name === 'cyber-curving') return 2.0;
  return 1.0;
}

const VISION_MODES = [
  // 0: ECO PRO — BMW Electric Glacier Blue + Brushed Satin Silver + BMW Roundel
  {
    id: 0, label: 'ECO PRO', rpmSub: 'ECO',
    modeCol:  [0.04, 0.76, 1.00, 1.0],
    modeCol2: [0.40, 0.94, 1.00, 1.0],
    arcLo:    [0.02, 0.42, 0.88, 1.0],
    arcHi:    [0.32, 0.92, 1.00, 1.0],
    arcRed:   [0.96, 0.36, 0.14, 1.0],
    bezelTint:[0.96, 1.00, 1.06, 1.0],
    needleCol:[0.08, 0.84, 1.00, 1.0],
    carbonMix: 0.0, emblemMix: 0.0, podTilt: 13, dynScale: 0.25,
    drivelogicA: 0.0, gforceA: 0.0, shiftFlash: false,
  },
  // 1: COMFORT — Iconic BMW Classic Amber-Gold + Warm Brushed Platinum + BMW Roundel
  {
    id: 1, label: 'COMFORT', rpmSub: 'RPM',
    modeCol:  [1.00, 0.54, 0.12, 1.0],
    modeCol2: [0.92, 0.78, 0.56, 1.0],
    arcLo:    [0.64, 0.26, 0.04, 1.0],
    arcHi:    [1.00, 0.62, 0.16, 1.0],
    arcRed:   [1.00, 0.14, 0.12, 1.0],
    bezelTint:[1.04, 0.98, 0.90, 1.0],
    needleCol:[1.00, 0.50, 0.08, 1.0],
    carbonMix: 0.0, emblemMix: 0.0, podTilt: 16, dynScale: 0.55,
    drivelogicA: 0.0, gforceA: 0.0, shiftFlash: false,
  },
  // 2: SPORT / SPORT+ / M TRACK — Forged Carbon + Blazing M Crimson + BMW ///M Badge + Shift Strobe
  {
    id: 2, label: 'SPORT+', rpmSub: 'RPM',
    modeCol:  [1.00, 0.08, 0.11, 1.0],
    modeCol2: [0.16, 0.58, 1.00, 1.0],
    arcLo:    [0.66, 0.06, 0.09, 1.0],
    arcHi:    [1.00, 0.14, 0.12, 1.0],
    arcRed:   [1.00, 0.04, 0.06, 1.0],
    bezelTint:[0.76, 0.78, 0.84, 1.0],
    needleCol:[1.00, 0.08, 0.10, 1.0],
    carbonMix: 1.0, emblemMix: 1.0, podTilt: 20, dynScale: 1.0,
    drivelogicA: 0.96, gforceA: 0.94, shiftFlash: true,
  },
];

function driveModeIndex(rawMode) {
  const s = String(rawMode || '').toUpperCase();
  if (s.indexOf('ECO') >= 0) return 0;
  if (s.indexOf('SPORT') >= 0 || s.indexOf('TRACK') >= 0 || s === 'M1' || s === 'M2') return 2;
  return 1;
}

// Stable part IDs shared by the two passes of a dashboard.
const PART = {
  ROAD:           1,
  BRIDGE:         2,
  SHIFT_BAR:      3,
  GFORCE:         4,
  LEFT_HOUSING:   5,
  LEFT_ARC:       6,
  LEFT_TICKS:     7,
  LEFT_LABELS:    8,
  LEFT_NEEDLE:    9,
  RIGHT_HOUSING:  10,
  RIGHT_ARC:      11,
  RIGHT_TICKS:    12,
  RIGHT_LABELS:   13,
  RIGHT_NEEDLE:   14,
  FUEL_HOUSING:   15,
  FUEL_ARC:       16,
  FUEL_LABELS:    17,
  OIL_HOUSING:    18,
  OIL_ARC:        19,
  OIL_LABELS:     20,
  FUEL_NEEDLE:    21,
  OIL_NEEDLE:     22,
  M_EMBLEM:       23,
  DRIVELOGIC:     24,
  BOTTOM_CONSOLE: 25,
  EMBLEM_QUAD:    26,
  // Hyperion panoramic 3D cockpit parts (27..38)
  H_CANOPY_FRAME: 27,
  H_CANOPY_RPM:   28,
  H_CANOPY_LBL:   29,
  H_BMW_CAR:      30,
  H_FLOOR:        31,
  H_BRACKETS:     32,
  H_L_GLASS:      33,
  H_L_FRAME:      34,
  H_R_GLASS:      35,
  H_R_FRAME:      36,
  H_POWER_BARS:   37,
  H_THERMAL_BARS: 38,
};

class Cluster3DEngine {
  constructor(opts) {
    this.cr = opts.client;
    this.log = opts.log || console;
    this.target = opts.target || 'panel';
    this.signals = opts.signals;
    this.enabled = opts.enabled || (() => false);
    this.live = opts.live || (() => false);
    this.hold = opts.hold || (() => null);
    this.paletteKey = opts.paletteKey || (() => 'motorsport');
    this.themeProvider = opts.themeProvider || null;
    this.alpineVehicle = () => garage.select(opts.alpineVehicle && opts.alpineVehicle());
    this.pacificVehicle = () => garage.select(opts.pacificVehicle && opts.pacificVehicle(), true);
    this.vehiclePaint = opts.vehiclePaint || (() => null);
    this.alpineSensitivity = opts.alpineSensitivity || (() => 100);
    this.cameraKey = opts.cameraKey || (() => 'theme');
    this.units = opts.units || (() => 'mph');
    this.panelFit = opts.panelFit || (() => 'protected');
    this.bottomStrip = opts.bottomStrip || (() => 'car');
    this.bcPageIndex = opts.bcPageIndex || (() => 0);
    this.driveFeed = opts.driveFeed || null; // Chicane Pro's camera, tires and set speed
    this.utcOffsetMinutes = opts.utcOffsetMinutes || (() => 0);
    this.alpineDaylight = opts.alpineDaylight || (() => 'north');
    this.crystalColor = opts.crystalColor || (() => 'ice');
    this.clockFormat = opts.clockFormat || (() => 'auto');
    this.redline = opts.redline || 7000;
    this.settleMs = opts.settleMs !== undefined ? opts.settleMs : SETTLE_MS;
    this.now = opts.now || (() => Date.now());
    this.monotonicMs = opts.monotonicMs || monotonicMs;
    this.monitor = null;
    this.ccWindow = opts.ccWindow || null;

    // Load the bundled SDF font atlases once (Barlow Sans, F90 M5 Eurostile Extended)
    this.fonts = {
      sans: {
        metrics: require('./font_sans'),
        pixels: packed('font_sans.wad'),
      },
      m5: {
        metrics: require('./font_m5'),
        pixels: packed('font_m5.wad'),
      },
      bracket: {
        metrics: require('./font_bracket'),
        pixels: packed('font_bracket.wad'),
      },
      jost: {
        metrics: require('./font_jost'),
        pixels: null, // comes with the theme
      },
    };
    this.fontMetrics = this.fonts.sans.metrics;
    this.fontPixels = this.fonts.sans.pixels;

    // Load studio-baked RGBA8 GPU textures for BMW Vision Neue-M 3D (lazy/safe if missing)
    const matPath = path.join(__dirname, 'vision_mat.wad');
    const embPath = path.join(__dirname, 'vision_emblem.wad');
    this.visionMatPixels = fs.existsSync(matPath) ? fs.readFileSync(matPath) : null;
    this.visionEmblemPixels = fs.existsSync(embPath) ? packed(embPath) : null;

    // Runtime state
    this.shown = false;
    this.connected = false;
    this.failed = false;
    this.renderError = '';
    this.compactFor = ''; // a scene drawn with lighter textures, for want of memory
    this.mountedTheme = null;
    this.previousTheme = null;
    this.shownMeshes = new Set();
    this.onReject = opts.onReject;
    this.targetShown = false;
    this.panelContend = opts.panelContend !== false;
    this.navMap = opts.navMap || null; // the live map of Crystal Deck Nav
    this.panelState = 'waiting';
    this.panelHolder = '';
    this.setPanelDiagnostics(opts.panelDiagnostics);
    this.wantSince = null;
    this.offAt = [];
    this.heldUntil = 0;
    this.lockHold = null;
    this.lastLock = null;
    this.budget = { capKb: 5500, maxKb: 5500, reason: '' };

    // Built geometry cache (keyed by style + hub + symmetricBars + font + speedMax)
    this.builtGeoSig = '';
    this.builtSpeedMax = 0;
    this.geoBundle = null;
    this.activeFontKey = 'sans';

    // Layer refs
    this.refs = {
      fontAsset: 0,
      visionMatAsset: 0,
      visionEmblemAsset: 0,
      dayAsset: 0,
      litAsset: 0,
      dialAsset: 0,
      backdrop: 0,
      halo: 0,
      glass: 0,
      mesh: 0,
      extraMesh: 0,
      band: 0,
      texts: {},
    };

    // Smoothed live state
    this.smooth = {
      speed: 0,
      rpm: 0,
      fuel: 0.74,
      oil: 0.35,
      gx: 0,
      gy: 0,
      camCry: 0,
      camCrz: 0,
      roadScroll: 0,
      sceneryMetres: 0,
    };
    this.glide = { speed: new Glide(0), rpm: new Glide(0) };
    this.lastTickAt = 0;
    this.lastSent = {};
    this.lastText = {};
    this.lastCameraKey = '';
    this.lastThemeSig = '';
    this.lastPaletteKey = '';
    this.lastBottomStrip = '';
    this.lastCcOpen = false;
    this.tickCount = 0;
    this.timer = null;

    this._wireClient();
  }

  _wireClient() {
    if (!this.cr || !this.cr.on) return;
    this.cr.on('ready', () => {
      this.connected = true;
      this.failed = false;
      this.log.info('Cluster 3D: connected to cluster-render (' + (this.cr.backend || 'id7') + ')');
    });
    this.cr.on('disconnected', () => {
      if (this.panelTest) this.panelTest.cancel('Renderer disconnected');
      this.connected = false;
      this.panelState = 'disconnected';
      this.panelHolder = '';
      this.targetShown = false;
      this.shownMeshes.clear();
      if (this.monitor) this.monitor.reset();
    });
    this.cr.on('target', (target, state, holder, reason, guideDisabled, disabled) => {
      if (target !== this.target) return;
      this.panelLocked = !!disabled || reason === 'slot locked';
      if (this.panelLocked && this.panelTest) this.panelTest.cancel('BMW panel locked');
      this.panelState = state;
      this.panelHolder = holder || '';
      const was = this.targetShown;
      this.targetShown = state === 'shown';
      if (!this.targetShown && this.monitor) this.monitor.reset();
      if (was && !this.targetShown && this.shown) {
        const t = this.now();
        if (this.panelDiagnostics && state !== 'idle' && state !== 'lingering') {
          const d = this.panelDiagnostics;
          d.losses++;
          d.last = { state, holder: this.panelHolder, reason: reason || '', mode: this._rawDriveMode() };
        }
        if (this.panelLocked && state === 'waiting') {
          const mode = panelMode(this.signals);
          const prior = this.lastLock;
          this.lastLock = { mode, at: t };
          if (prior && prior.mode === mode && t >= prior.at && t - prior.at <= LOCK_WINDOW_MS) {
            this.lockHold = { mode, next: null };
            this.wantSince = null;
            this.log.warn('Cluster 3D: repeated panel locks, yielding to BMW');
            this._dropAll();
            return;
          }
        }
        this.offAt.push(t);
        this.offAt = this.offAt.filter((x) => t - x <= FLAP_WINDOW_MS);
        if (this.offAt.length >= FLAP_COUNT) {
          this.heldUntil = t + FLAP_HOLD_MS;
          this.offAt = [];
          this.log.warn('Cluster 3D: flap guard held layout down for 5 min');
          this._dropAll();
        }
      }
    });
    this.cr.on('budget', (capKb, maxKb, reason) => {
      this.budget = { capKb: capKb || 0, maxKb: maxKb || 0, reason: reason || '' };
    });
    this.cr.on('layer', (ref, state, reason) => {
      if (state === 'error') this._reject('layer', ref, reason);
      if (state === 'shown' && ref && this._sceneLayers().includes(ref)) {
        this.shownMeshes.add(ref);
      }
    });
    this.cr.on('refused', (op, ref, reason) => {
      // The live map renews its roads while driving. One refusal there must not
      // take the gauges away with it.
      if (op === 'mesh' && navNative.refused(this, ref, reason)) return;
      if (['layer', 'part', 'mesh', 'asset'].includes(op)) this._reject(op, ref, reason);
      else this.log.warn('Cluster 3D: renderer refused ' + op + ' ref ' + ref + ': ' + reason);
    });
  }

  // The pages the BC button goes through now. Chicane Pro has two sets: one of
  // its own for Sport, and map and driving view beside the four in every mode.
  bcPages() {
    const style = (((this.themeProvider && this.themeProvider()) || {}).features || {}).style;
    if (style !== 'm-bracket') return { key: 'all', count: BC_PAGES.length };
    const mode = this.signals.get('vehicle.drive_mode');
    return Bracket.pagesOf(Bracket.isSport(mode && mode.valid !== false ? mode.value : ''));
  }

  // The layers that prove a theme reached the panel. Crystal and
  // Classic Black have no mesh. Their baked backdrop is the scene.
  _sceneLayers() {
    const r = this.refs;
    return r.mesh ? [r.mesh, r.extraMesh].filter(Boolean) : r.backdrop ? [r.backdrop] : [];
  }

  _reject(op, ref, reason) {
    // Replies can arrive after a switch. A retired ref cannot fail the new scene.
    if (!this.mountedTheme || this.failed || !ref) return;
    const own = this.refs.crystal || this.refs.deck;
    const name = (own && (Object.keys(own.quads).find(k => own.quads[k] === ref) ||
      Object.keys(own.assets).find(k => own.assets[k] === ref))) ||
      Object.keys(this.refs).find(k => this.refs[k] === ref) ||
      ((this.refs.sceneAssets || []).includes(ref) ? 'scene texture' : '') ||
      Object.keys(this.refs.texts).find(k => this.refs.texts[k].ref === ref);
    if (!name) return;
    const theme = this.mountedTheme;
    // Every cluster app shares the renderer's memory. When the others leave too
    // little for a full scene, draw it once more with lighter textures.
    const road = ROAD_SCENES[(theme.features || {}).style];
    if (road && /memory is full/.test(reason || '') && this.compactFor !== theme.id &&
        Object.keys(road.scene.assets || {}).some(k => road.scene.assets[k].spare)) {
      this.log.warn('Cluster 3D: ' + theme.name + ' uses lighter textures, other apps hold the renderer memory');
      this._dropAll();
      this.compactFor = theme.id;
      this.wantSince = null;
      return;
    }
    this._fail(theme, name + ' (' + op + ')', reason);
  }

  // Gives the scene up, says why, and goes back to the theme before.
  _fail(theme, what, reason) {
    this.renderError = theme.name + ' / ' + what + ': ' +
      String(reason || 'renderer refused the scene').replace(/\s+/g, ' ').slice(0, 180);
    this.log.warn('Cluster 3D: ' + this.renderError);
    this.failed = true;
    this.wantSince = null;
    const prior = this.previousTheme;
    this.previousTheme = null;
    this._dropAll();
    // Only restore an earlier theme whose mesh the renderer actually showed.
    // Consume this option once, so a second rejection cannot ping-pong.
    if (this.onReject && prior && prior.id !== theme.id && this._activeTheme().id === theme.id) {
      this.onReject(prior, theme);
    }
  }

  retryRender() {
    if (this.failed) this.wantSince = null;
    if (this.failed) this.compactFor = '';
    this.failed = false;
    this.renderError = '';
  }

  start() {
    if (this.cr && this.cr.connect) this.cr.connect();
    if (!this.timer) {
      this.lastTickAt = this.now();
      this.nextAt = this.monotonicMs() + RATE_MS;
      this.timer = setTimeout(() => this._beat(), RATE_MS);
    }
  }

  // One update, and the timer for the next. Every update is due a whole number
  // of beats after the first, so rounding to milliseconds does not add up and a
  // late one does not move the rest. Beats missed are left out, not made up for:
  // the display would show only the last of them.
  _beat() {
    const now = this.monotonicMs();
    this.nextAt += RATE_MS * (1 + Math.max(0, Math.round((now - this.nextAt) / RATE_MS)));
    this.timer = setTimeout(() => this._beat(), Math.max(1, Math.round(this.nextAt - now)));
    this._whole(() => this.tick());
  }

  // Sends all of an update in one write, except a new scene (_buildAll). The
  // renderer passes on what it has read, so an update in several writes can
  // reach the display in parts.
  _whole(update) {
    const sock = this.cr && this.cr.sock;
    if (!sock || !sock.cork || !sock.uncork) return update();
    sock.cork();
    this.heldSock = sock;
    try {
      return update();
    } finally {
      this._letGo();
    }
  }

  _letGo() {
    const sock = this.heldSock;
    this.heldSock = null;
    if (sock) sock.uncork();
  }

  stop() {
    this.monitor = null;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this._dropAll();
    if (this.cr && this.cr.close) this.cr.close();
  }

  setPanelContend(enabled) {
    if (enabled === this.panelContend) return;
    this.panelContend = enabled;
    // Only the backdrop contends. set() also updates the reconnect cache.
    // Leave the scene, master switch and flap guard untouched.
    if (this.refs.backdrop) this.cr.set(this.refs.backdrop, { contend: enabled });
    this.setPanelDiagnostics(!!this.panelDiagnostics);
  }

  setPanelDiagnostics(enabled) {
    this.panelDiagnostics = enabled ? { losses: 0, last: null } : null;
  }

  _rawDriveMode() {
    const entry = this.signals.get('vehicle.drive_mode_raw');
    return entry && entry.valid ? String(entry.value) : '--';
  }

  _waitingForMode(t) {
    const hold = this.lockHold;
    if (!hold) return false;
    const mode = panelMode(this.signals);
    // A provider dropout, stale unlock or short intermediate mode cannot
    // restart a lock cycle. With no known original mode, require a manual reset.
    if (!mode || !hold.mode || mode === hold.mode) {
      hold.next = null;
      return true;
    }
    if (hold.next !== mode || t < hold.since) {
      hold.next = mode;
      hold.since = t;
    }
    if (t - hold.since < this.settleMs) return true;
    // The new mode already passed the normal display settling interval.
    const since = hold.since;
    this.releaseHold();
    this.wantSince = since;
    return false;
  }

  releaseHold() {
    this.lastLock = null;
    this.lockHold = null;
    this.heldUntil = 0;
    this.offAt = [];
  }

  _roadVehicle(style) {
    if (style === 'alpine-gt') return this.alpineVehicle();
    if (style === 'pacific-gt') return this.pacificVehicle();
    return '';
  }

  _geoSigFor(theme, speedMax) {
    const f = theme.features || {};
    const style = f.style || 'round';
    // Crystal has no meshes. Its scale art depends on the speed unit alone.
    if (style === 'crystal') return 'crystal:' + speedMax;
    // The colors and the outlined M of Chicane Pro are part of its geometry.
    if (style === 'm-bracket') return 'm-bracket:' + speedMax + ':' + !!f.mEmblem + JSON.stringify(theme.palette);
    const fontKey = this.fonts[f.font] ? f.font : 'sans';
    const hasHub = f.needleStyle === 'm5-hub' ? 1 : 0;
    const sym = f.drivelogic === 'symmetric' ? 1 : 0;
    const gfa = f.gforceAlways ? 1 : 0;
    const fittedCanopy = style === 'bmw-hyperion' && this.panelFit() !== 'original';
    return [style, fontKey, hasHub, sym, gfa, speedMax, fittedCanopy, this._roadVehicle(style)].join(':');
  }

  _ensureGeometries(theme, speedMax) {
    const f = theme.features || {};
    const sig = this._geoSigFor(theme, speedMax);
    if (this.geoBundle && this.builtGeoSig === sig) return this.geoBundle;
    const fontKey = this.fonts[f.font] ? f.font : 'sans';
    const fontObj = this.fonts[fontKey] || this.fonts.sans;
    this.activeFontKey = fontKey;
    this.fontMetrics = fontObj.metrics;
    this.fontPixels = fontObj.pixels;
    if (f.style === 'crystal') {
      this.geoBundle = { parts: {}, stats: { partCount: 0, totalVertices: 0, totalTriangles: 0, totalIndices: 0, totalBytes: 0 } };
    } else if (f.style === 'classic-analog') {
      this.geoBundle = classicNative.EMPTY;
    } else if (ROAD_SCENES[f.style]) {
      const build = ROAD_SCENES[f.style].build;
      const vehicle = this._roadVehicle(f.style);
      this.geoBundle = build(fontObj.metrics, vehicle);
      this.geoBundle.vehicle = vehicle;
      this.geoBundle.scene = f.style === 'pacific-gt' && vehicle !== 'm6' ? Pacific.garage : ROAD_SCENES[f.style].scene;
    } else if (f.style === 'crystal-deck' || f.style === 'crystal-deck-nav') {
      this.geoBundle = CrystalDeck.labels(fontObj.metrics, deckType, speedMax === 300);
    } else if (f.style === 'grand-touring') {
      this.geoBundle = Touring.buildMesh();
    } else if (f.style === 'm-bracket') {
      this.geoBundle = Bracket.buildMesh(theme, speedMax === 300, fontObj.metrics);
    } else if (f.style === 'bmw-hyperion') {
      this.geoBundle = buildHyperionGeometries(fontObj.metrics, this.panelFit() !== 'original');
    } else if (f.style === 'bmw-vision') {
      this.geoBundle = buildVisionGeometries(fontObj.metrics, { speedMax: speedMax });
    } else if (f.style === 'm5-horseshoe') {
      this.geoBundle = buildM5Geometries(fontObj.metrics, {
        speedMax: speedMax,
        hasHub: f.needleStyle === 'm5-hub',
        symmetricBars: f.drivelogic === 'symmetric',
      });
    } else {
      this.geoBundle = buildAllGeometries(fontObj.metrics, { speedMax: speedMax });
    }
    this.builtGeoSig = sig;
    this.builtSpeedMax = speedMax;
    return this.geoBundle;
  }

  /** Memory & layer telemetry for the iDrive Status screen and tests. */
  memoryStats() {
    const theme = this._activeTheme();
    const f = theme.features || {};
    const speedMax = this.units() === 'kmh' ? 300 : 200;
    const g = this._ensureGeometries(theme, speedMax);
    const base = {
      maxLayers: 64, vertices: g.stats.totalVertices, triangles: g.stats.totalTriangles, indices: g.stats.totalIndices,
      maxIndicesPerMesh: 393216, geometryBytes: g.stats.totalBytes, maxRendererBytes: 16 * 1024 * 1024, budget: this.budget,
    };
    if (f.style === 'crystal') {
      const c = crystalNative.stats();
      return Object.assign(base, {
        layers: c.layers + (this.bottomStrip() === 'car' ? 1 : 0), meshLayers: 0, meshParts: 0,
        fontAssetBytes: c.assetBytes, rendererBytes: c.rendererBytes,
      });
    }
    const isClassic = f.style === 'classic-analog';
    const fontBytes = isClassic ? classicNative.fontBytes : f.style === 'grand-touring' ? touringNative.fontBytes : this.fontPixels.length;
    const isVision = f.style === 'bmw-vision';
    const isHyperion = f.style === 'bmw-hyperion';
    const road = ROAD_SCENES[f.style];
    const isAlpine = f.style === 'alpine-gt';
    const compact = !!road && this.compactFor === theme.id;
    const compressed = road ? sceneAssetBytes(g.scene, compact) : 0;
    const isNav = f.style === 'crystal-deck-nav';
    const isDeck = f.style === 'crystal-deck' || isNav;
    const extraAssetBytes = isDeck ? deckNative.BYTES : (isVision || isHyperion || isAlpine)
      ? ((this.visionMatPixels ? this.visionMatPixels.length : 0) + (!isAlpine && this.visionEmblemPixels ? this.visionEmblemPixels.length : 0))
      : 0;
    // The service keeps uncompressed assets twice and compressed ones once.
    const isTouring = f.style === 'grand-touring';
    const isBracket = f.style === 'm-bracket';
    const plateBytes = isTouring ? touringNative.imageBytes : isClassic ? classicNative.plateBytes : isNav ? navNative.PLATE_BYTES : isDeck ? deckNative.PLATE_BYTES : 0;
    // The live roads change as the car moves on. They count like any geometry.
    const roadBytes = ((isNav || isBracket) && this.navMap ? this.navMap.bytes() : 0) + (isBracket ? bracketNative.driveBytes() : 0);
    const rendererBytes = g.stats.totalBytes + roadBytes + (fontBytes + extraAssetBytes) * 2 + plateBytes + compressed;
    const textCount = isTouring ? Object.keys(Touring.layout).length : road ? Object.keys(road.scene.layout).length : isHyperion ? 12 : isVision ? 11 : f.style === 'm5-horseshoe' ? 10 : 9;
    const meshLayers = isClassic ? 0 : road || (isDeck && !isNav) || isTouring ? 1 : isBracket ? 3 : 2;
    const baseEffectLayers = (isVision || isHyperion) ? 3 : isTouring ? 2 : 1;
    const layerCount = (isClassic ? classicNative.layerCount : isBracket ? bracketNative.layerCount(this._layerHeight()) : isNav ? navNative.LAYERS : isDeck ? deckNative.LAYERS : meshLayers + baseEffectLayers + textCount) +
      (this.bottomStrip() === 'car' ? 1 : 0);
    return {
      layers: layerCount,
      maxLayers: 64,
      meshLayers,
      meshParts: g.stats.partCount + (isNav ? navNative.PARTS : isBracket ? bracketNative.PARTS : 0),
      vertices: g.stats.totalVertices,
      triangles: g.stats.totalTriangles,
      indices: g.stats.totalIndices,
      maxIndicesPerMesh: 393216,
      geometryBytes: g.stats.totalBytes + roadBytes,
      fontAssetBytes: fontBytes + extraAssetBytes + plateBytes + compressed,
      rendererBytes: rendererBytes,
      maxRendererBytes: 16 * 1024 * 1024,
      compact: compact,
      budget: this.budget,
    };
  }

  _activeTheme() {
    if (this.themeProvider) {
      const t = this.themeProvider();
      if (t && t.palette && t.camera && t.materials) return t;
    }
    const pal = PALETTES[this.paletteKey()] || PALETTES.motorsport;
    return Object.assign({}, DEFAULT_THEME, {
      id: this.paletteKey(),
      name: pal.name,
      palette: Object.assign({}, DEFAULT_THEME.palette, pal),
    });
  }

  _activeCamera(theme) {
    const ck = this.cameraKey();
    if (ck && ck !== 'theme' && CAMERAS[ck]) return CAMERAS[ck];
    return Object.assign({ name: 'Theme (' + theme.camera.podTilt + '°)' }, theme.camera);
  }

  setPerformanceMonitor(on) {
    if (on && !this.monitor) this.monitor = new FrameMonitor();
    if (!on) this.monitor = null;
  }

  status(includePerformance) {
    const th = this._activeTheme();
    const cam = this._activeCamera(th);
    return {
      connected: this.connected,
      shown: this.shown,
      targetShown: this.targetShown,
      panelContend: this.panelContend,
      panelDiagnostics: this.panelDiagnostics && {
        state: this.panelState, holder: this.panelHolder, mode: this._rawDriveMode(),
        losses: this.panelDiagnostics.losses, last: this.panelDiagnostics.last,
      },
      failed: this.failed,
      renderError: this.renderError,
      held: !!this.lockHold || this.heldUntil > this.now(),
      lockHold: this.lockHold && (this.lockHold.mode || 'unknown mode'),
      themeId: th.id,
      themeName: th.name,
      alpineSensitivity: ROAD_SCENES[th.features.style] ? this.alpineSensitivity() : null,
      nav: (th.features.style === 'crystal-deck-nav' || th.features.style === 'm-bracket') && this.navMap ? this.navMap.status() : null,
      palette: th.name,
      camera: cam.name,
      bcPage: th.features.style === 'crystal' ? Crystal.headings[this.bcPageIndex() % 4]
        : ROAD_SCENES[th.features.style] || th.features.style === 'grand-touring' ? Alpine.headings[this.bcPageIndex() % 4]
        : th.features.style === 'm-bracket' ? this.bcPages().names[this.bcPageIndex() % this.bcPages().count]
        : th.features.style === 'classic-analog' ? Classic.headings[this.bcPageIndex() % 4]
        : BC_PAGES[this.bcPageIndex() % BC_PAGES.length].label,
      memory: this.memoryStats(),
      monitoring: !!this.monitor,
      performance: this.monitor && includePerformance !== false ? this.monitor.snapshot(this.monotonicMs()) : null,
    };
  }

  _layerHeight() {
    return this.bottomStrip() === 'car' ? STRIP_Y : PANEL_H;
  }

  _readoutLayout(feat) {
    const isHub = feat.style === 'm5-horseshoe' && feat.needleStyle === 'm5-hub';
    if (isHub) {
      return {
        speedVal:  { y: 376, w: 240, h: 64 },
        speedUnit: { y: 218, w: 160, h: 24 },
        rpmVal:    { y: 376, w: 240, h: 56 },
        rpmUnit:   { y: 218, w: 160, h: 24 },
      };
    }
    return {
      speedVal:  { y: 266, w: 250, h: 76 },
      speedUnit: { y: 348, w: 160, h: 24 },
      rpmVal:    { y: 272, w: 250, h: 64 },
      rpmUnit:   { y: 348, w: 160, h: 26 },
    };
  }

  // cluster-render MeshLayer::kMaxParts is 16. Depth resets between passes.
  // Keep both complete main dials together in front of the center and side
  // instruments. Hyperion only needs its road behind the rest of the cockpit.
  _buildMeshes(cam, H, hyperion) {
    cam = this.layout.camera(cam);
    const cr = this.cr;
    const opts = {
      target: this.target, klass: 'content', z: 10, x: 0, y: 0, w: PANEL_W, h: H,
      projection: 'perspective', fov: cam.fov, near: 0.1, far: 50.0,
      cx: cam.cx, cy: cam.cy, cz: cam.cz, crx: cam.crx, cry: cam.cry, crz: cam.crz,
    };
    this.refs.mesh = cr.mesh(this.layout.place(opts));
    this.refs.extraMesh = cr.mesh(this.layout.place(Object.assign({}, opts, {z: hyperion ? 9 : 11})));
    return (id, geo, material) => {
      const ref = this._partLayer(id);
      cr.part(ref, id, material);
      cr.geometry(ref, id, geo);
    };
  }

  _partLayer(id) {
    // Alpine has its own part IDs and a single pass.
    const extra = id === PART.H_FLOOR || (id >= PART.LEFT_HOUSING && id <= PART.RIGHT_NEEDLE);
    return extra && this.refs.extraMesh ? this.refs.extraMesh : this.refs.mesh;
  }

  _setMeshCamera(camera) {
    this.cr.set(this.refs.mesh, camera);
    if (this.refs.extraMesh) this.cr.set(this.refs.extraMesh, camera);
  }

  // Full-bleed backdrop, mesh-aligned lighting and native-pixel readouts.
  // Leave the BMW footer mask in panel coordinates.
  _effect(opts) {
    if (opts.fs === SHADERS.BAND_FS || opts.fs === SHADERS.TEXT_FS) return this.cr.effect(opts);
    if (!opts.exclusive) return this.cr.effect(this.layout.place(opts));
    const ref = this.cr.effect(opts);
    this.cr.uniform(ref, 'u_panelFit', this.layout.background);
    return ref;
  }

  // The reflection fades out within the top fifth of the panel. Below a quarter
  // of it the layer would only cost drawing time.
  _glass(height) {
    const box = this.layout.place({ target: this.target, klass: 'content', z: 18, x: 0, y: 0, w: PANEL_W, h: height, fs: SHADERS.VISION_GLASS_FS });
    const h = Math.ceil(box.h * SHADERS.GLASS_PART);
    const ref = this.cr.effect(Object.assign({}, box, { h: h }));
    this.cr.uniform(ref, 'u_part', [h / box.h]);
    return ref;
  }

  _moveText(key, coords) {
    this.cr.set(this.refs.texts[key].ref, this.layout.text(key, coords));
  }

  _buildAll() {
    const cr = this.cr;
    if (!cr) return;
    // A new scene goes out piece by piece. In one write all of its shaders would
    // reach the display together, to be compiled in a single pass.
    this._letGo();
    this._dropAll();

    const H = this._layerHeight();
    this.mountedFit = this.panelFit();
    const speedMax = this.units() === 'kmh' ? 300 : 200;
    const theme = this._activeTheme();
    this.mountedTheme = theme;
    // Another theme starts with full textures, and so does this one after a pause.
    if (this.compactFor !== theme.id) this.compactFor = '';
    this.layout = panelLayout(this.mountedFit, H, theme.features);
    const pal = theme.palette;
    const mat = theme.materials;
    const feat = theme.features || {};
    const isM5 = feat.style === 'm5-horseshoe';
    const isVision = feat.style === 'bmw-vision';
    const isHyperion = feat.style === 'bmw-hyperion';
    const cam = this._activeCamera(theme);
    const bundle = this._ensureGeometries(theme, speedMax);
    // Status polling can populate the geometry cache before the renderer
    // has swapped layers. Track what is actually mounted separately.
    this.mountedGeoSig = this.builtGeoSig;
    if (ROAD_SCENES[feat.style] || feat.style === 'crystal' || feat.style === 'crystal-deck' || feat.style === 'crystal-deck-nav' || feat.style === 'classic-analog' || feat.style === 'grand-touring' || feat.style === 'm-bracket') {
      if (feat.style === 'crystal') crystalNative.build(this, H, this.units() === 'kmh');
      else if (feat.style === 'crystal-deck') deckNative.build(this, bundle, H);
      else if (feat.style === 'crystal-deck-nav') navNative.build(this, bundle, H);
      else if (feat.style === 'classic-analog') classicNative.build(this, H);
      else if (feat.style === 'm-bracket') bracketNative.build(this, bundle, H);
      else if (feat.style === 'grand-touring') {
        let files = null;
        try { files = touringNative.load(theme, this.units() === 'kmh'); } catch (e) {
          // Counts as tried, so it waits for another choice instead of trying again and again.
          this.lastThemeSig = theme.id + '@' + theme.version;
          this._fail(theme, 'pictures', (e && e.message) || e);
          return;
        }
        touringNative.build(this, bundle, H, files);
      }
      else alpineNative.build(this, bundle, H, bundle.scene);
      if (this.bottomStrip() === 'car') {
        const band = this._effect({ target: this.target, klass: 'content', z: 30, x: 0, y: STRIP_Y, w: PANEL_W, h: BAND.h, fs: SHADERS.BAND_FS });
        cr.uniform(band, 'u_size', [PANEL_W, BAND.h]);
        cr.uniform(band, 'u_notch', [BAND.notchFrom, BAND.notchTo, BAND.notchH, 0]);
        this.refs.band = band;
      }
      this.shown = true;
      this.lastCameraKey = this.cameraKey();
      this.lastThemeSig = theme.id + '@' + theme.version;
      this.lastPaletteKey = this.paletteKey();
      this.lastBottomStrip = this.bottomStrip();
      return;
    }
    if (isHyperion) {
      this._buildHyperion(theme, cam, bundle, H);
      return;
    }
    const parts = bundle.parts;
    const bezelTint = [
      mat.bezelColor[0] / 0.84,
      mat.bezelColor[1] / 0.88,
      mat.bezelColor[2] / 0.94,
      1.0,
    ];

    // 1. Active r8 SDF font atlas asset (font_m5.wad Eurostile OR font_sans.wad Barlow, 344 KB)
    const fw = this.fontMetrics.cols * this.fontMetrics.cellW;
    const fh = this.fontMetrics.rows * this.fontMetrics.cellH;
    const fontAsset = cr.asset({
      target: this.target,
      format: 'r8',
      w: fw,
      h: fh,
      sampling: 'bilinear',
      wrap: 'clamp',
    });
    cr.pixels(fontAsset, null, this.fontPixels);
    this.refs.fontAsset = fontAsset;

    // 1b. Optional Studio RGBA8 GPU Texture Assets for BMW Vision Neue-M 3D!
    let visionMatAsset = 0;
    let visionEmblemAsset = 0;
    if (isVision && this.visionMatPixels && this.visionEmblemPixels) {
      visionMatAsset = cr.asset({ target: this.target, format: 'rgba8', w: 512, h: 512, sampling: 'bilinear', wrap: 'repeat' });
      cr.pixels(visionMatAsset, null, this.visionMatPixels);
      this.refs.visionMatAsset = visionMatAsset;

      visionEmblemAsset = cr.asset({ target: this.target, format: 'rgba8', w: 512, h: 256, sampling: 'bilinear', wrap: 'clamp' });
      cr.pixels(visionEmblemAsset, null, this.visionEmblemPixels);
      this.refs.visionEmblemAsset = visionEmblemAsset;
    }

    // 2. Fullscreen pure OLED-black backdrop effect layer (Layer 1, z=0)
    const vm0 = VISION_MODES[1]; // default Comfort until first signal tick
    const bg = this._effect({
      target: this.target,
      klass: 'content',
      z: 0,
      x: 0,
      y: 0,
      w: PANEL_W,
      h: H,
      exclusive: true,
      contend: this.panelContend,
      blend: 'none',
      fs: isVision ? SHADERS.VISION_BG_FS : SHADERS.BACKDROP_FS,
    });
    cr.uniform(bg, 'u_size', [PANEL_W, H]);
    if (isVision) {
      cr.uniform(bg, 'u_mode_col', vm0.modeCol);
      cr.uniform(bg, 'u_mode_col2', vm0.modeCol2);
      cr.uniform(bg, 'u_mode_id', [1]);
    } else {
      cr.uniform(bg, 'u_accent', pal.accent);
      cr.uniform(bg, 'u_accent2', pal.accent2);
      cr.uniform(bg, 'u_bg_base', pal.bgBase || [0, 0, 0, 1]);
    }
    cr.uniform(bg, 'u_rpm_glow', [0]);
    cr.uniform(bg, 'u_shift_flash', [0]);
    cr.uniform(bg, 'u_shift_col', [1, 0.78, 0.02, 1]);
    this.refs.backdrop = bg;

    // 2b. BMW Vision Multi-Layer Optical Wing Halo (z=5) & Curved Sapphire Glass Specular Overlay (z=18)
    if (isVision) {
      const halo = this._effect({ target: this.target, klass: 'content', z: 5, x: 0, y: 0, w: PANEL_W, h: H, fs: SHADERS.VISION_HALO_FS });
      cr.uniform(halo, 'u_mode_col', vm0.modeCol);
      cr.uniform(halo, 'u_mode_col2', vm0.modeCol2);
      cr.uniform(halo, 'u_speed_norm', [0]);
      cr.uniform(halo, 'u_rpm_norm', [0]);
      cr.uniform(halo, 'u_shift_flash', [0]);
      cr.uniform(halo, 'u_shift_col', [1, 0.78, 0.02, 1]);
      this.refs.halo = halo;

      const glass = this._glass(H);
      cr.uniform(glass, 'u_mode_col', vm0.modeCol);
      this.refs.glass = glass;
    }

    const addPart = this._buildMeshes(cam, H, false);
    const mesh = this.refs.mesh;

    // Center 3D road deck
    addPart(PART.ROAD, parts.roadDeck, { vs: SHADERS.ROAD_VS, fs: isVision ? SHADERS.VISION_ROAD_FS : SHADERS.ROAD_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.ROAD, this.layout.pose('road', { tx: 0, ty: (isM5 || isVision) ? -0.36 : -0.34, tz: -0.45 }));
    cr.uniform(mesh, 'u_scroll', [0], { part: PART.ROAD });
    cr.uniform(mesh, 'u_curve', [0], { part: PART.ROAD });
    cr.uniform(mesh, 'u_roadWindow', this.layout.roadWindow, { part: PART.ROAD });
    cr.uniform(mesh, 'u_speed_norm', [0], { part: PART.ROAD });
    if (isVision) {
      cr.uniform(mesh, 'u_mode_id', [1], { part: PART.ROAD });
      cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.ROAD });
      cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: PART.ROAD });
    } else {
      cr.uniform(mesh, 'u_road_speed_red', [feat.roadSpeedRed ? 1 : 0], { part: PART.ROAD });
      cr.uniform(mesh, 'u_road_style', [roadStyleCode(feat.roadStyle)], { part: PART.ROAD });
      cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.ROAD });
      cr.uniform(mesh, 'u_accent2', pal.accent2, { part: PART.ROAD });
    }

    // Optional top visor hood + 11-LED shift visor / Vision Ambient Light-Blade
    addPart(PART.BRIDGE, parts.centerBridge, { vs: SHADERS.LIT_VS, fs: SHADERS.LIT_FS, depth: true, cull: 'back', blend: 'alpha' });
    cr.transform(mesh, PART.BRIDGE, this.layout.pose('shift', { sx: (!isVision && feat.shiftBar) ? 1 : 0, sy: (!isVision && feat.shiftBar) ? 1 : 0, sz: (!isVision && feat.shiftBar) ? 1 : 0 }));
    cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.BRIDGE });
    cr.uniform(mesh, 'u_tint', bezelTint, { part: PART.BRIDGE });
    cr.uniform(mesh, 'u_metallic', [mat.bezelMetallic], { part: PART.BRIDGE });
    cr.uniform(mesh, 'u_emissive', [0.02], { part: PART.BRIDGE });
    cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.BRIDGE });
    cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.BRIDGE });

    addPart(PART.SHIFT_BAR, parts.shiftBar, { vs: SHADERS.SHIFT_VS, fs: isVision ? SHADERS.VISION_VISOR_FS : SHADERS.SHIFT_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    if (this.layout.top) cr.transform(mesh, PART.SHIFT_BAR, this.layout.pose('shift', {}));
    cr.uniform(mesh, 'u_progress', [0], { part: PART.SHIFT_BAR });
    cr.uniform(mesh, 'u_flash', [0], { part: PART.SHIFT_BAR });
    if (isVision) {
      cr.uniform(mesh, 'u_mode_id', [1], { part: PART.SHIFT_BAR });
      cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.SHIFT_BAR });
      cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: PART.SHIFT_BAR });
    } else {
      cr.uniform(mesh, 'u_alpha', [feat.shiftBar ? 1 : 0], { part: PART.SHIFT_BAR });
      cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.SHIFT_BAR });
    }

    // 3D Holographic G-Force reticle
    addPart(PART.GFORCE, parts.gforceDisc, { vs: SHADERS.GFORCE_VS, fs: SHADERS.GFORCE_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    const gfXf = (feat.gforceAlways || isVision)
      ? { tx: 0, ty: 0.34, tz: 0.12, rx: -32, sx: 1.24, sy: 0.74, sz: 1.0 }
      : { tx: 0, ty: -0.20, tz: 0.12, rx: -16 };
    cr.transform(mesh, PART.GFORCE, this.layout.pose('target', gfXf));
    cr.uniform(mesh, 'u_alpha', [feat.gforceAlways ? 0.94 : 0], { part: PART.GFORCE });
    cr.uniform(mesh, 'u_g', [0, 0], { part: PART.GFORCE });
    cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.GFORCE });
    cr.uniform(mesh, 'u_accent2', pal.accent2, { part: PART.GFORCE });

    // BMW Vision Floating Studio Emblem Quad (Roundel <-> ///M!)
    if (isVision && parts.emblemQuad && visionEmblemAsset) {
      addPart(PART.EMBLEM_QUAD, parts.emblemQuad, { vs: SHADERS.ARC_VS, fs: SHADERS.VISION_EMBLEM_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
      cr.transform(mesh, PART.EMBLEM_QUAD, this.layout.pose('badge', { tx: 0, ty: 0.62, tz: 0.14 }));
      cr.bind(mesh, 'u_emblem', visionEmblemAsset, PART.EMBLEM_QUAD);
      cr.uniform(mesh, 'u_emblem_mix', [0], { part: PART.EMBLEM_QUAD });
      cr.uniform(mesh, 'u_alpha', [1.0], { part: PART.EMBLEM_QUAD });
    }

    // Optional M5 / Vision Center 3D Parts: ///M Emblem, Drivelogic Shift Bars, & Curved Bottom Console
    if (isM5 && parts.mEmblem) {
      addPart(PART.M_EMBLEM, parts.mEmblem, { vs: SHADERS.LIT_VS, fs: SHADERS.LIT_FS, depth: true, cull: 'back', blend: 'alpha' });
      cr.transform(mesh, PART.M_EMBLEM, this.layout.pose('badge', { tx: 0, ty: feat.gforceAlways ? 0.66 : 0.60, tz: 0.12, sx: feat.mEmblem ? 1 : 0, sy: feat.mEmblem ? 1 : 0, sz: feat.mEmblem ? 1 : 0 }));
      cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.M_EMBLEM });
      cr.uniform(mesh, 'u_tint', [1, 1, 1, 1], { part: PART.M_EMBLEM });
      cr.uniform(mesh, 'u_metallic', [0.94], { part: PART.M_EMBLEM });
      cr.uniform(mesh, 'u_emissive', [0.16], { part: PART.M_EMBLEM });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.M_EMBLEM });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.M_EMBLEM });
    }
    if ((isM5 || isVision) && parts.drivelogic) {
      addPart(PART.DRIVELOGIC, parts.drivelogic, { vs: SHADERS.ARC_VS, fs: SHADERS.DRIVELOGIC_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
      cr.transform(mesh, PART.DRIVELOGIC, this.layout.pose('logic', { tx: 0, ty: (feat.gforceAlways || isVision) ? -0.02 : 0.06, tz: 0.12 }));
      cr.uniform(mesh, 'u_alpha', [(!isVision && feat.drivelogic !== 'none') ? 0.96 : 0], { part: PART.DRIVELOGIC });
      cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.DRIVELOGIC });
    }
    if ((isM5 || isVision) && parts.bottomConsole) {
      const conVs = isVision ? SHADERS.VISION_LIT_VS : SHADERS.LIT_VS;
      const conFs = isVision ? SHADERS.VISION_LIT_FS : SHADERS.LIT_FS;
      addPart(PART.BOTTOM_CONSOLE, parts.bottomConsole, { vs: conVs, fs: conFs, depth: true, cull: 'none', blend: 'alpha' });
      cr.transform(mesh, PART.BOTTOM_CONSOLE, this.layout.pose('console', { tx: 0, ty: -0.02, tz: 0.14, sx: feat.bottomConsole ? 1 : 0, sy: feat.bottomConsole ? 1 : 0, sz: feat.bottomConsole ? 1 : 0 }));
      if (isVision && visionMatAsset) {
        cr.bind(mesh, 'u_mat_tex', visionMatAsset, PART.BOTTOM_CONSOLE);
        cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.BOTTOM_CONSOLE });
        cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: PART.BOTTOM_CONSOLE });
        cr.uniform(mesh, 'u_carbon_mix', [0], { part: PART.BOTTOM_CONSOLE });
      } else {
        cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.BOTTOM_CONSOLE });
      }
      cr.uniform(mesh, 'u_tint', bezelTint, { part: PART.BOTTOM_CONSOLE });
      cr.uniform(mesh, 'u_metallic', [0.92], { part: PART.BOTTOM_CONSOLE });
      cr.uniform(mesh, 'u_emissive', [0.06], { part: PART.BOTTOM_CONSOLE });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.BOTTOM_CONSOLE });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.BOTTOM_CONSOLE });
    }

    // Helper for Left & Right Main 3D Pods
    const podX = this.layout.podX;
    const setupMainPod = (isRight, tx, ry, hId, aId, tId, lId, nId, redFrom) => {
      const mesh = this._partLayer(hId);
      const xform = this.layout.pose('dial', { tx: tx, ty: -0.02, tz: 0.0, ry: ry });
      const gH = isRight ? parts.rightHousing : parts.leftHousing;
      const gA = isRight ? parts.rightArc : parts.leftArc;
      const gT = isRight ? parts.rightTicks : parts.leftTicks;
      const gL = isRight ? parts.rightLabels : parts.leftLabels;
      const gN = isRight ? parts.rightNeedle : parts.leftNeedle;

      const litVs = isVision ? SHADERS.VISION_LIT_VS : SHADERS.LIT_VS;
      const litFs = isVision ? SHADERS.VISION_LIT_FS : SHADERS.LIT_FS;
      addPart(hId, gH, { vs: litVs, fs: litFs, depth: true, cull: 'back', blend: 'alpha' });
      cr.transform(mesh, hId, xform);
      if (isVision && visionMatAsset) {
        cr.bind(mesh, 'u_mat_tex', visionMatAsset, hId);
        cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: hId });
        cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: hId });
        cr.uniform(mesh, 'u_carbon_mix', [0], { part: hId });
      } else {
        cr.uniform(mesh, 'u_accent', pal.accent, { part: hId });
      }
      cr.uniform(mesh, 'u_tint', bezelTint, { part: hId });
      cr.uniform(mesh, 'u_metallic', [mat.bezelMetallic], { part: hId });
      cr.uniform(mesh, 'u_emissive', [0.01], { part: hId });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: hId });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: hId });

      addPart(aId, gA, { vs: SHADERS.ARC_VS, fs: SHADERS.ARC_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
      cr.transform(mesh, aId, xform);
      cr.uniform(mesh, 'u_progress', [0], { part: aId });
      cr.uniform(mesh, 'u_red_from', [redFrom], { part: aId });
      cr.uniform(mesh, 'u_color_lo', pal.arcLo, { part: aId });
      cr.uniform(mesh, 'u_color_hi', pal.arcHi, { part: aId });
      cr.uniform(mesh, 'u_color_red', pal.arcRed, { part: aId });
      cr.uniform(mesh, 'u_warn_pulse', [0], { part: aId });
      cr.uniform(mesh, 'u_shift_mode', [isRight && feat.rpmGaugeShiftFlash ? 1 : 0], { part: aId });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: aId });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: aId });

      addPart(tId, gT, { vs: litVs, fs: litFs, depth: true, cull: 'back', blend: 'alpha' });
      cr.transform(mesh, tId, xform);
      if (isVision && visionMatAsset) {
        cr.bind(mesh, 'u_mat_tex', visionMatAsset, tId);
        cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: tId });
        cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: tId });
        cr.uniform(mesh, 'u_carbon_mix', [0], { part: tId });
      } else {
        cr.uniform(mesh, 'u_accent', pal.accent, { part: tId });
      }
      cr.uniform(mesh, 'u_tint', [1, 1, 1, 1], { part: tId });
      cr.uniform(mesh, 'u_metallic', [0.55], { part: tId });
      cr.uniform(mesh, 'u_emissive', [0.38], { part: tId });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: tId });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: tId });

      addPart(lId, gL, { vs: SHADERS.DIAL_TEXT_VS, fs: SHADERS.DIAL_TEXT_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
      cr.transform(mesh, lId, xform);
      cr.bind(mesh, 'u_font', fontAsset, lId);
      cr.uniform(mesh, 'u_alpha', [1.0], { part: lId });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: lId });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: lId });
      const initAng = isVision ? (isRight ? 186 : 234) : (isM5 ? (isRight ? 180 : 228) : 225);
      cr.uniform(mesh, 'u_needle_ang', [initAng * DEG], { part: lId });
      cr.uniform(mesh, 'u_halo_on', [feat.activeNumeralHalo ? 1 : 0], { part: lId });

      addPart(nId, gN, { vs: SHADERS.NEEDLE_VS, fs: SHADERS.NEEDLE_FS, depth: true, cull: 'back', blend: 'alpha' });
      cr.transform(mesh, nId, xform);
      cr.uniform(mesh, 'u_angle', [initAng * DEG], { part: nId });
      cr.uniform(mesh, 'u_accent', pal.accent, { part: nId });
      cr.uniform(mesh, 'u_needle_col', mat.needleColor, { part: nId });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: nId });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: nId });
    };

    setupMainPod(false, -podX,  cam.podTilt, PART.LEFT_HOUSING,  PART.LEFT_ARC,  PART.LEFT_TICKS,  PART.LEFT_LABELS,  PART.LEFT_NEEDLE,  2.0);
    setupMainPod(true,   podX, -cam.podTilt, PART.RIGHT_HOUSING, PART.RIGHT_ARC, PART.RIGHT_TICKS, PART.RIGHT_LABELS, PART.RIGHT_NEEDLE, 6.5 / 8.0);

    // Outer 3D Mini-Pods / Vision Architectural Side-Blades: Fuel (left) & Oil Temp (right)
    const miniX = (isM5 || isVision) ? 2.84 : 2.90;
    const sideLitVs = isVision ? SHADERS.VISION_LIT_VS : SHADERS.LIT_VS;
    const sideLitFs = isVision ? SHADERS.VISION_LIT_FS : SHADERS.LIT_FS;
    const fuelXf = this.layout.pose('mini', { tx: -miniX, ty: -0.44, tz: 0.06, ry: cam.miniTilt });
    addPart(PART.FUEL_HOUSING, parts.fuelHousing, { vs: sideLitVs, fs: sideLitFs, depth: true, cull: 'back', blend: 'alpha' });
    cr.transform(mesh, PART.FUEL_HOUSING, fuelXf);
    if (isVision && visionMatAsset) {
      cr.bind(mesh, 'u_mat_tex', visionMatAsset, PART.FUEL_HOUSING);
      cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.FUEL_HOUSING });
      cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: PART.FUEL_HOUSING });
      cr.uniform(mesh, 'u_carbon_mix', [0], { part: PART.FUEL_HOUSING });
    } else {
      cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.FUEL_HOUSING });
    }
    cr.uniform(mesh, 'u_tint', bezelTint, { part: PART.FUEL_HOUSING });
    cr.uniform(mesh, 'u_metallic', [mat.bezelMetallic], { part: PART.FUEL_HOUSING });
    cr.uniform(mesh, 'u_emissive', [0.02], { part: PART.FUEL_HOUSING });
    cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.FUEL_HOUSING });
    cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.FUEL_HOUSING });

    addPart(PART.FUEL_ARC, parts.fuelArc, { vs: SHADERS.ARC_VS, fs: isVision ? SHADERS.VISION_SIDEBAR_FS : SHADERS.ARC_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.FUEL_ARC, fuelXf);
    cr.uniform(mesh, 'u_progress', [0.74], { part: PART.FUEL_ARC });
    cr.uniform(mesh, 'u_warn_pulse', [0], { part: PART.FUEL_ARC });
    if (isVision) {
      cr.uniform(mesh, 'u_is_oil', [0], { part: PART.FUEL_ARC });
      cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.FUEL_ARC });
    } else {
      cr.uniform(mesh, 'u_red_from', [2.0], { part: PART.FUEL_ARC });
      cr.uniform(mesh, 'u_color_lo', isM5 ? [0.65, 0.08, 0.08, 1.0] : [0.96, 0.52, 0.12, 1.0], { part: PART.FUEL_ARC });
      cr.uniform(mesh, 'u_color_hi', isM5 ? [1.0, 0.16, 0.14, 1.0] : pal.arcHi, { part: PART.FUEL_ARC });
      cr.uniform(mesh, 'u_color_red', pal.arcRed, { part: PART.FUEL_ARC });
      cr.uniform(mesh, 'u_shift_mode', [0], { part: PART.FUEL_ARC });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.FUEL_ARC });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.FUEL_ARC });
    }

    addPart(PART.FUEL_LABELS, parts.fuelLabels, { vs: SHADERS.DIAL_TEXT_VS, fs: SHADERS.DIAL_TEXT_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.FUEL_LABELS, fuelXf);
    cr.bind(mesh, 'u_font', fontAsset, PART.FUEL_LABELS);
    cr.uniform(mesh, 'u_alpha', [1.0], { part: PART.FUEL_LABELS });
    cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.FUEL_LABELS });
    cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.FUEL_LABELS });
    cr.uniform(mesh, 'u_needle_ang', [0], { part: PART.FUEL_LABELS });
    cr.uniform(mesh, 'u_halo_on', [0], { part: PART.FUEL_LABELS });

    if (parts.fuelNeedle) {
      addPart(PART.FUEL_NEEDLE, parts.fuelNeedle, { vs: SHADERS.NEEDLE_VS, fs: SHADERS.NEEDLE_FS, depth: true, cull: 'back', blend: 'alpha' });
      cr.transform(mesh, PART.FUEL_NEEDLE, fuelXf);
      cr.uniform(mesh, 'u_angle', [(242 - 116 * 0.74) * DEG], { part: PART.FUEL_NEEDLE });
      cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.FUEL_NEEDLE });
      cr.uniform(mesh, 'u_needle_col', mat.needleColor, { part: PART.FUEL_NEEDLE });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.FUEL_NEEDLE });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.FUEL_NEEDLE });
    }

    const oilXf = this.layout.pose('mini', { tx: miniX, ty: -0.44, tz: 0.06, ry: -cam.miniTilt });
    addPart(PART.OIL_HOUSING, parts.oilHousing, { vs: sideLitVs, fs: sideLitFs, depth: true, cull: 'back', blend: 'alpha' });
    cr.transform(mesh, PART.OIL_HOUSING, oilXf);
    if (isVision && visionMatAsset) {
      cr.bind(mesh, 'u_mat_tex', visionMatAsset, PART.OIL_HOUSING);
      cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.OIL_HOUSING });
      cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: PART.OIL_HOUSING });
      cr.uniform(mesh, 'u_carbon_mix', [0], { part: PART.OIL_HOUSING });
    } else {
      cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.OIL_HOUSING });
    }
    cr.uniform(mesh, 'u_tint', bezelTint, { part: PART.OIL_HOUSING });
    cr.uniform(mesh, 'u_metallic', [mat.bezelMetallic], { part: PART.OIL_HOUSING });
    cr.uniform(mesh, 'u_emissive', [0.02], { part: PART.OIL_HOUSING });
    cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.OIL_HOUSING });
    cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.OIL_HOUSING });

    addPart(PART.OIL_ARC, parts.oilArc, { vs: SHADERS.ARC_VS, fs: isVision ? SHADERS.VISION_SIDEBAR_FS : SHADERS.ARC_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.OIL_ARC, oilXf);
    cr.uniform(mesh, 'u_progress', [0.35], { part: PART.OIL_ARC });
    cr.uniform(mesh, 'u_warn_pulse', [0], { part: PART.OIL_ARC });
    if (isVision) {
      cr.uniform(mesh, 'u_is_oil', [1], { part: PART.OIL_ARC });
      cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.OIL_ARC });
    } else {
      cr.uniform(mesh, 'u_red_from', [0.76], { part: PART.OIL_ARC });
      cr.uniform(mesh, 'u_color_lo', [0.22, 0.72, 1.0, 1.0], { part: PART.OIL_ARC });
      cr.uniform(mesh, 'u_color_hi', isM5 ? [1.0, 0.16, 0.14, 1.0] : [0.95, 0.96, 1.0, 1.0], { part: PART.OIL_ARC });
      cr.uniform(mesh, 'u_color_red', [1.0, 0.16, 0.14, 1.0], { part: PART.OIL_ARC });
      cr.uniform(mesh, 'u_shift_mode', [0], { part: PART.OIL_ARC });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.OIL_ARC });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.OIL_ARC });
    }

    addPart(PART.OIL_LABELS, parts.oilLabels, { vs: SHADERS.DIAL_TEXT_VS, fs: SHADERS.DIAL_TEXT_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.OIL_LABELS, oilXf);
    cr.bind(mesh, 'u_font', fontAsset, PART.OIL_LABELS);
    cr.uniform(mesh, 'u_alpha', [1.0], { part: PART.OIL_LABELS });
    cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.OIL_LABELS });
    cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.OIL_LABELS });
    cr.uniform(mesh, 'u_needle_ang', [0], { part: PART.OIL_LABELS });
    cr.uniform(mesh, 'u_halo_on', [0], { part: PART.OIL_LABELS });

    if (parts.oilNeedle) {
      addPart(PART.OIL_NEEDLE, parts.oilNeedle, { vs: SHADERS.NEEDLE_VS, fs: SHADERS.NEEDLE_FS, depth: true, cull: 'back', blend: 'alpha' });
      cr.transform(mesh, PART.OIL_NEEDLE, oilXf);
      cr.uniform(mesh, 'u_angle', [(-62 + 116 * 0.35) * DEG], { part: PART.OIL_NEEDLE });
      cr.uniform(mesh, 'u_accent', pal.accent, { part: PART.OIL_NEEDLE });
      cr.uniform(mesh, 'u_needle_col', mat.needleColor, { part: PART.OIL_NEEDLE });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.OIL_NEEDLE });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.OIL_NEEDLE });
    }

    // 4. Crisp 2D SDF Text HUD Layers (9-10 compact layers at z=20 sharing fontAsset!)
    const cells = [
      this.fontMetrics.cols,
      this.fontMetrics.cellW / this.fontMetrics.cellH,
      this.fontMetrics.rows,
    ];
    const makeText = (key, x, y, w, h, color, color2, glow, scale2) => {
      ({ x, y, w, h } = this.layout.text(key, { x, y, w, h }));
      const ref = this._effect({
        target: this.target,
        klass: 'content',
        z: 20,
        x: x,
        y: y,
        w: w,
        h: h,
        fs: SHADERS.TEXT_FS,
      });
      cr.bind(ref, 'u_font', fontAsset);
      cr.uniform(ref, 'u_size', [w, h]);
      cr.uniform(ref, 'u_keep', [1]);
      cr.uniform(ref, 'u_font_cells', cells);
      cr.uniform(ref, 'u_color', color || pal.textHi);
      cr.uniform(ref, 'u_color2', color2 || pal.textSub);
      cr.uniform(ref, 'u_glow', glow || [0, 0, 0, 0]);
      const sc2 = scale2 || 0.48;
      cr.uniform(ref, 'u_scale2', [sc2]);
      this.refs.texts[key] = { ref: ref, w: w, h: h, scale2: sc2 };
    };

    const pxScale = this.layout.height / (2 * cam.cz * Math.tan(cam.fov * 0.5 * DEG));
    const lxPx = Math.round(960 - podX * pxScale);
    const rxPx = Math.round(960 + podX * pxScale);
    const rl = this._readoutLayout(feat);

    makeText('speedVal',  lxPx - Math.round(rl.speedVal.w / 2),  rl.speedVal.y,  rl.speedVal.w,  rl.speedVal.h,  pal.textHi, pal.textSub, [pal.accent[0], pal.accent[1], pal.accent[2], 0.30], 0.42);
    makeText('speedUnit', lxPx - Math.round(rl.speedUnit.w / 2), rl.speedUnit.y, rl.speedUnit.w, rl.speedUnit.h, pal.textSub, pal.textSub, [0, 0, 0, 0], 1.0);
    makeText('rpmVal',    rxPx - Math.round(rl.rpmVal.w / 2),    rl.rpmVal.y,    rl.rpmVal.w,    rl.rpmVal.h,    pal.textHi, pal.textSub, [pal.accent[0], pal.accent[1], pal.accent[2], 0.30], 0.42);
    makeText('rpmUnit',   rxPx - Math.round(rl.rpmUnit.w / 2),   rl.rpmUnit.y,   rl.rpmUnit.w,   rl.rpmUnit.h,   pal.textSub, pal.textSub, [0, 0, 0, 0], 1.0);

    const gearX = isM5 && feat.drivelogic === 'right' ? 798 : 820;
    const gearY = isVision ? 260 : (isM5 ? (feat.gforceAlways ? 260 : 236) : 134);
    const gearH = (isM5 || isVision) ? 82 : 96;
    makeText('modeHdr',   750, isVision ? 182 : (isM5 ? 54 : 88), 420, 24, pal.accent2, pal.textSub, [0, 0, 0, 0], 0.85);
    makeText('gear',      gearX, gearY, 280, gearH, pal.textHi, pal.textHi, [pal.accent[0], pal.accent[1], pal.accent[2], 0.42], (isM5 || isVision) ? 0.82 : 0.44);
    makeText('bcLine1',   730, isVision ? 412 : 476, 460, 30, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.72);
    makeText('bcLine2',   730, isVision ? 448 : 512, 460, 26, pal.textSub, pal.accent, [0, 0, 0, 0], 0.80);

    const botY = H >= 700 ? 664 : ((isM5 || isVision) ? 584 : 604);
    makeText('bottomBar', 560, botY, 800, 28, pal.textSub, pal.textHi, [0, 0, 0, 0], 0.96);

    if (isM5 || isVision) {
      makeText('fuelRange', isVision ? 116 : 132, isVision ? 548 : 496, 146, 22, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.78);
    }
    if (isVision) {
      makeText('oilTempVal', 1658, 548, 146, 22, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.78);
    }

    // 5. Optional bottom-strip safety black band (exact same STRIP_Y = 646 notch as My Cluster)
    if (this.bottomStrip() === 'car') {
      const band = this._effect({
        target: this.target,
        klass: 'content',
        z: 30,
        x: 0,
        y: STRIP_Y,
        w: PANEL_W,
        h: BAND.h,
        fs: SHADERS.BAND_FS,
      });
      cr.uniform(band, 'u_size', [PANEL_W, BAND.h]);
      cr.uniform(band, 'u_notch', [BAND.notchFrom, BAND.notchTo, BAND.notchH, 0]);
      this.refs.band = band;
    }

    this.shown = true;
    this.lastSent = {};
    this.lastText = {};
    this.lastCameraKey = this.cameraKey();
    this.lastThemeSig = theme.id + '@' + theme.version;
    this.lastPaletteKey = this.paletteKey();
    this.lastBottomStrip = this.bottomStrip();
    this.log.info('Cluster 3D: built ' + this.memoryStats().layers + ' layers, ' +
      bundle.stats.partCount + ' 3D parts (' + bundle.stats.totalTriangles + ' tris, ' +
      Math.round(bundle.stats.totalBytes / 1024) + ' KB geometry, font=' + this.activeFontKey + ')');
  }

  _buildHyperion(theme, cam, bundle, H) {
    const cr = this.cr;
    const parts = bundle.parts;
    const pal = theme.palette;
    const vm0 = VISION_MODES[2];

    // 1. Font + Studio PBR Material & Emblem RGBA8 assets
    const fw = this.fontMetrics.cols * this.fontMetrics.cellW;
    const fh = this.fontMetrics.rows * this.fontMetrics.cellH;
    const fontAsset = cr.asset({ target: this.target, format: 'r8', w: fw, h: fh, sampling: 'bilinear', wrap: 'clamp' });
    cr.pixels(fontAsset, null, this.fontPixels);
    this.refs.fontAsset = fontAsset;

    let matAsset = 0, embAsset = 0;
    if (this.visionMatPixels && this.visionEmblemPixels) {
      matAsset = cr.asset({ target: this.target, format: 'rgba8', w: 512, h: 512, sampling: 'bilinear', wrap: 'repeat' });
      cr.pixels(matAsset, null, this.visionMatPixels);
      this.refs.visionMatAsset = matAsset;
      embAsset = cr.asset({ target: this.target, format: 'rgba8', w: 512, h: 256, sampling: 'bilinear', wrap: 'clamp' });
      cr.pixels(embAsset, null, this.visionEmblemPixels);
      this.refs.visionEmblemAsset = embAsset;
    }

    // 2. Multi-Layer Optical Stack: Cockpit Tunnel Backdrop (z=0), Volumetric Bloom (z=5), Glass Reflection (z=18)
    const bg = this._effect({ target: this.target, klass: 'content', z: 0, x: 0, y: 0, w: PANEL_W, h: H, exclusive: true, contend: this.panelContend, blend: 'none', fs: SHADERS.HYPERION_BG_FS });
    cr.uniform(bg, 'u_size', [PANEL_W, H]);
    cr.uniform(bg, 'u_mode_col', vm0.modeCol);
    cr.uniform(bg, 'u_mode_col2', vm0.modeCol2);
    cr.uniform(bg, 'u_mode_id', [2]);
    cr.uniform(bg, 'u_speed_norm', [0]);
    cr.uniform(bg, 'u_rpm_glow', [0]);
    cr.uniform(bg, 'u_shift_flash', [0]);
    cr.uniform(bg, 'u_shift_col', [1, 0.78, 0.02, 1]);
    this.refs.backdrop = bg;

    const halo = this._effect({ target: this.target, klass: 'content', z: 5, x: 0, y: 0, w: PANEL_W, h: H, fs: SHADERS.HYPERION_HALO_FS });
    cr.uniform(halo, 'u_mode_col', vm0.modeCol);
    cr.uniform(halo, 'u_mode_col2', vm0.modeCol2);
    cr.uniform(halo, 'u_rpm_norm', [0]);
    cr.uniform(halo, 'u_shift_flash', [0]);
    cr.uniform(halo, 'u_shift_col', [1, 0.78, 0.02, 1]);
    this.refs.halo = halo;

    const glass = this._glass(H);
    cr.uniform(glass, 'u_mode_col', vm0.modeCol);
    this.refs.glass = glass;

    const addPart = this._buildMeshes(cam, H, true);
    const mesh = this.refs.mesh;
    const bindPbr = (id, xf, cull) => {
      cr.transform(mesh, id, xf);
      if (matAsset) cr.bind(mesh, 'u_mat_tex', matAsset, id);
      cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: id });
      cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: id });
      cr.uniform(mesh, 'u_tint', vm0.bezelTint, { part: id });
      cr.uniform(mesh, 'u_metallic', [0.94], { part: id });
      cr.uniform(mesh, 'u_carbon_mix', [1], { part: id });
      cr.uniform(mesh, 'u_emissive', [0.04], { part: id });
      cr.uniform(mesh, 'u_shift_flash', [0], { part: id });
      cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: id });
    };

    const lWingXf = this.layout.pose('wing', { tx: -2.24, ty: -0.22, tz: 0.22, ry: 26 });
    const rWingXf = this.layout.pose('wing', { tx:  2.24, ty: -0.22, tz: 0.22, ry: -26 });

    addPart(PART.H_CANOPY_FRAME, parts.canopyFrame, { vs: SHADERS.VISION_LIT_VS, fs: SHADERS.VISION_LIT_FS, depth: true, cull: 'none', blend: 'alpha' });
    bindPbr(PART.H_CANOPY_FRAME, this.layout.pose('canopy', { tx: 0, ty: 0.02, tz: 0.0 }));

    addPart(PART.H_CANOPY_RPM, parts.canopyRpm, { vs: SHADERS.ARC_VS, fs: SHADERS.HYPERION_RPM_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.H_CANOPY_RPM, this.layout.pose('canopy', { tx: 0, ty: 0.02, tz: 0.0 }));
    cr.uniform(mesh, 'u_progress', [0], { part: PART.H_CANOPY_RPM });
    cr.uniform(mesh, 'u_red_from', [6.5 / 8.0], { part: PART.H_CANOPY_RPM });
    cr.uniform(mesh, 'u_mode_id', [2], { part: PART.H_CANOPY_RPM });
    cr.uniform(mesh, 'u_color_lo', vm0.arcLo, { part: PART.H_CANOPY_RPM });
    cr.uniform(mesh, 'u_color_hi', vm0.arcHi, { part: PART.H_CANOPY_RPM });
    cr.uniform(mesh, 'u_color_red', vm0.arcRed, { part: PART.H_CANOPY_RPM });
    cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.H_CANOPY_RPM });
    cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.H_CANOPY_RPM });

    addPart(PART.H_CANOPY_LBL, parts.canopyLabels, { vs: SHADERS.DIAL_TEXT_VS, fs: SHADERS.DIAL_TEXT_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.H_CANOPY_LBL, this.layout.pose('canopy', { tx: 0, ty: 0.02, tz: 0.0 }));
    cr.bind(mesh, 'u_font', fontAsset, PART.H_CANOPY_LBL);
    cr.uniform(mesh, 'u_alpha', [1.0], { part: PART.H_CANOPY_LBL });
    cr.uniform(mesh, 'u_shift_flash', [0], { part: PART.H_CANOPY_LBL });
    cr.uniform(mesh, 'u_shift_col', [1, 0.78, 0.02, 1], { part: PART.H_CANOPY_LBL });
    cr.uniform(mesh, 'u_needle_ang', [0], { part: PART.H_CANOPY_LBL });
    cr.uniform(mesh, 'u_halo_on', [0], { part: PART.H_CANOPY_LBL });

    const floor = this._partLayer(PART.H_FLOOR);
    addPart(PART.H_FLOOR, parts.stageFloor, { vs: SHADERS.ROAD_VS, fs: SHADERS.HYPERION_FLOOR_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(floor, PART.H_FLOOR, this.layout.pose('floor', { tx: 0, ty: -0.52, tz: -0.35 }));
    cr.uniform(floor, 'u_scroll', [0], { part: PART.H_FLOOR });
    cr.uniform(floor, 'u_curve', [0], { part: PART.H_FLOOR });
    cr.uniform(floor, 'u_roadWindow', this.layout.roadWindow, { part: PART.H_FLOOR });
    cr.uniform(floor, 'u_mode_id', [2], { part: PART.H_FLOOR });
    cr.uniform(floor, 'u_mode_col', vm0.modeCol, { part: PART.H_FLOOR });
    cr.uniform(floor, 'u_mode_col2', vm0.modeCol2, { part: PART.H_FLOOR });
    cr.uniform(floor, 'u_speed_norm', [0], { part: PART.H_FLOOR });
    cr.uniform(floor, 'u_g', [0, 0], { part: PART.H_FLOOR });

    addPart(PART.H_BMW_CAR, parts.bmwCar, { vs: SHADERS.LIT_VS, fs: SHADERS.HYPERION_CAR_FS, depth: true, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.H_BMW_CAR, this.layout.pose('car', { tx: 0, ty: -0.58, tz: 0.62, rx: 12, ry: 26, rz: 0, sx: 0.86, sy: 0.86, sz: 0.86 }));
    cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.H_BMW_CAR });
    cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: PART.H_BMW_CAR });
    cr.uniform(mesh, 'u_mode_id', [2], { part: PART.H_BMW_CAR });
    cr.uniform(mesh, 'u_speed_norm', [0], { part: PART.H_BMW_CAR });
    cr.uniform(mesh, 'u_scroll', [0], { part: PART.H_BMW_CAR });

    addPart(PART.H_BRACKETS, parts.centerBrackets, { vs: SHADERS.VISION_LIT_VS, fs: SHADERS.VISION_LIT_FS, depth: true, cull: 'back', blend: 'alpha' });
    bindPbr(PART.H_BRACKETS, this.layout.pose('brackets', { tx: 0, ty: 0.08, tz: 0.14 }));

    addPart(PART.H_L_GLASS, parts.leftWingGlass, { vs: SHADERS.ARC_VS, fs: SHADERS.HYPERION_PANEL_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.H_L_GLASS, lWingXf);
    cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.H_L_GLASS });
    cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: PART.H_L_GLASS });

    addPart(PART.H_L_FRAME, parts.leftWingFrame, { vs: SHADERS.VISION_LIT_VS, fs: SHADERS.VISION_LIT_FS, depth: true, cull: 'back', blend: 'alpha' });
    bindPbr(PART.H_L_FRAME, lWingXf);

    addPart(PART.H_R_GLASS, parts.rightWingGlass, { vs: SHADERS.ARC_VS, fs: SHADERS.HYPERION_PANEL_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.H_R_GLASS, rWingXf);
    cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: PART.H_R_GLASS });
    cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: PART.H_R_GLASS });

    addPart(PART.H_R_FRAME, parts.rightWingFrame, { vs: SHADERS.VISION_LIT_VS, fs: SHADERS.VISION_LIT_FS, depth: true, cull: 'back', blend: 'alpha' });
    bindPbr(PART.H_R_FRAME, rWingXf);

    const addBarPair = (id, geo, wingXf, kinds) => {
      addPart(id, geo, { vs: SHADERS.HYPERION_BAR_VS, fs: SHADERS.HYPERION_BAR_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
      cr.transform(mesh, id, wingXf);
      cr.uniform(mesh, 'u_progress', [0.5, 0.5], { part: id });
      cr.uniform(mesh, 'u_bar_kind', kinds, { part: id });
      cr.uniform(mesh, 'u_mode_col', vm0.modeCol, { part: id });
      cr.uniform(mesh, 'u_mode_col2', vm0.modeCol2, { part: id });
    };
    addBarPair(PART.H_POWER_BARS, parts.powerBars, lWingXf, [0, 1]);
    addBarPair(PART.H_THERMAL_BARS, parts.thermalBars, rWingXf, [2, 2]);

    addPart(PART.GFORCE, parts.gforceDisc, { vs: SHADERS.GFORCE_VS, fs: SHADERS.GFORCE_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
    cr.transform(mesh, PART.GFORCE, this.layout.pose('target', { tx: rWingXf.tx, ty: rWingXf.ty + 0.16, tz: rWingXf.tz + 0.04, ry: rWingXf.ry }));
    cr.uniform(mesh, 'u_alpha', [0.95], { part: PART.GFORCE });
    cr.uniform(mesh, 'u_g', [0, 0], { part: PART.GFORCE });
    cr.uniform(mesh, 'u_accent', vm0.modeCol, { part: PART.GFORCE });
    cr.uniform(mesh, 'u_accent2', vm0.modeCol2, { part: PART.GFORCE });

    if (embAsset) {
      addPart(PART.EMBLEM_QUAD, parts.emblemQuad, { vs: SHADERS.ARC_VS, fs: SHADERS.VISION_EMBLEM_FS, depth: true, depth_write: false, cull: 'none', blend: 'alpha' });
      cr.transform(mesh, PART.EMBLEM_QUAD, this.layout.pose('badge', { tx: 0, ty: 0.48, tz: 0.16 }));
      cr.bind(mesh, 'u_emblem', embAsset, PART.EMBLEM_QUAD);
      cr.uniform(mesh, 'u_emblem_mix', [1], { part: PART.EMBLEM_QUAD });
      cr.uniform(mesh, 'u_alpha', [1.0], { part: PART.EMBLEM_QUAD });
    }

    addPart(PART.BOTTOM_CONSOLE, parts.bottomConsole, { vs: SHADERS.VISION_LIT_VS, fs: SHADERS.VISION_LIT_FS, depth: true, cull: 'none', blend: 'alpha' });
    bindPbr(PART.BOTTOM_CONSOLE, this.layout.pose('console', { tx: 0, ty: -0.02, tz: 0.14 }));

    // 4. 12 Crisp 2D SDF Typography Layers (Center Hero Monolith + Left/Right Wing HUDs + Bottom Bar)
    const cells = [this.fontMetrics.cols, this.fontMetrics.cellW / this.fontMetrics.cellH, this.fontMetrics.rows];
    const makeText = (key, x, y, w, h, color, color2, glow, scale2) => {
      ({ x, y, w, h } = this.layout.text(key, { x, y, w, h }));
      const ref = this._effect({ target: this.target, klass: 'content', z: 20, x: x, y: y, w: w, h: h, fs: SHADERS.TEXT_FS });
      cr.bind(ref, 'u_font', fontAsset);
      cr.uniform(ref, 'u_size', [w, h]);
      cr.uniform(ref, 'u_keep', [1]);
      cr.uniform(ref, 'u_font_cells', cells);
      cr.uniform(ref, 'u_color', color || pal.textHi);
      cr.uniform(ref, 'u_color2', color2 || pal.textSub);
      cr.uniform(ref, 'u_glow', glow || [0, 0, 0, 0]);
      const sc2 = scale2 || 0.72;
      cr.uniform(ref, 'u_scale2', [sc2]);
      this.refs.texts[key] = { ref: ref, w: w, h: h, scale2: sc2 };
    };

    makeText('speedVal',  780, 250, 360, 88, pal.textHi, pal.textSub, [vm0.modeCol[0], vm0.modeCol[1], vm0.modeCol[2], 0.42], 0.45);
    makeText('speedUnit', 720, 344, 480, 26, pal.textHi, vm0.modeCol, [0, 0, 0, 0], 0.92);
    makeText('modeHdr',   750, 224, 420, 20, vm0.modeCol, pal.textSub, [0, 0, 0, 0], 0.85);
    makeText('gear',      850, 386, 220, 30, vm0.modeCol, pal.textSub, [0, 0, 0, 0], 0.85);

    // Left Wing HUD Readouts (cleanly spaced above each 3D segmented bar!)
    makeText('lHdr',   205, 256, 340, 20, vm0.modeCol, pal.textSub, [0, 0, 0, 0], 0.85);
    makeText('lLine1', 205, 304, 340, 22, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.78);
    makeText('lLine2', 205, 378, 340, 22, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.78);
    makeText('lLine3', 205, 416, 340, 22, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.78);

    // Right Wing HUD Readouts (cleanly spaced above G-scope & each thermal bar!)
    makeText('rHdr',   1375, 244, 340, 20, vm0.modeCol, pal.textSub, [0, 0, 0, 0], 0.85);
    makeText('rLine1', 1375, 368, 340, 22, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.78);
    makeText('rLine2', 1375, 434, 340, 22, pal.textHi, pal.textSub, [0, 0, 0, 0], 0.78);
    makeText('bottomBar', 560, H >= 700 ? 664 : 584, 800, 28, pal.textSub, pal.textHi, [0, 0, 0, 0], 0.96);

    if (this.bottomStrip() === 'car') {
      const band = this._effect({ target: this.target, klass: 'content', z: 30, x: 0, y: STRIP_Y, w: PANEL_W, h: BAND.h, fs: SHADERS.BAND_FS });
      cr.uniform(band, 'u_size', [PANEL_W, BAND.h]);
      cr.uniform(band, 'u_notch', [BAND.notchFrom, BAND.notchTo, BAND.notchH, 0]);
      this.refs.band = band;
    }

    this.shown = true;
    this.lastSent = {};
    this.lastText = {};
    this.lastCameraKey = this.cameraKey();
    this.lastThemeSig = theme.id + '@' + theme.version;
    this.lastPaletteKey = this.paletteKey();
    this.lastBottomStrip = this.bottomStrip();
    this.log.info('Cluster 3D Hyperion: built ' + this.memoryStats().layers + ' layers, ' + bundle.stats.partCount + ' 3D parts');
  }

  localClock(ms, km) {
    const offset = this.utcOffsetMinutes(ms);
    const valid = Number.isFinite(offset);
    const d = new Date(ms + (valid ? offset : 0) * 60000);
    const preference = this.clockFormat();
    const twelve = preference === '12h' || (preference !== '24h' && !km);
    // Lighting always needs the unambiguous 24-hour time, even with AM/PM text.
    const time = formatClock(d.getUTCHours(), d.getUTCMinutes(), 0, { format: '24h' });
    const label = !valid ? '--:--' : twelve
      ? formatClock(d.getUTCHours(), d.getUTCMinutes(), 0, { format: '12h', showSuffix: true })
      : time;
    return { time, label, localDate: valid ? d : null };
  }

  _tickHyperion(theme, cam, t, isKmh, bcIdx) {
    const m = this.refs.mesh;
    const s = this.signals;
    const modeEntry = s.get('vehicle.drive_mode');
    const modeStr = modeEntry && modeEntry.value ? enumText(modeEntry.value) : 'SPORT+';
    const vModeIdx = driveModeIndex(modeEntry && modeEntry.value);
    const vm = VISION_MODES[vModeIdx];
    const mat = theme.materials || {};
    const maxRpm = mat.maxRpm || 8000;
    const redlineRpm = mat.redlineRpm || 6500;
    const speedNorm = clamp(this.smooth.speed / (isKmh ? 260 : 160), 0, 1);
    const rpmFrac = clamp(this.smooth.rpm / maxRpm, 0, 1);
    const fuelFrac = clamp(this.smooth.fuel, 0, 1);
    const oilC = s.number('engine.oil.temp', null);
    const coolC = s.number('engine.coolant.temp', null);
    const oilFrac = oilC !== null ? clamp((oilC - 70) / 100, 0, 1) : 0.35;
    const coolFrac = coolC !== null ? clamp((coolC - 50) / 75, 0, 1) : 0.52;
    const boostVal = s.number('engine.boost', null);
    const boostFrac = boostVal === null ? 0 : clamp((boostVal + 0.5) / 2.5, 0, 1);

    const inRedShift = this.smooth.rpm >= redlineRpm;
    const inYellowShift = !inRedShift && this.smooth.rpm >= redlineRpm - 700;
    const shiftPulse = inRedShift ? ((Math.floor(t / 105) % 2) === 0 ? 1.0 : 0.14)
      : inYellowShift ? ((Math.floor(t / 170) % 2) === 0 ? 0.92 : 0.10) : 0.0;
    const shiftCol = inRedShift ? [1.0, 0.04, 0.05, 1.0] : [1.0, 0.80, 0.02, 1.0];
    const rpmShiftVal = vm.shiftFlash ? shiftPulse : 0;
    const rpmGlow = clamp((this.smooth.rpm - 4500) / 3500, 0, 1);

    this._setUniform(this.refs.backdrop, 'u_mode_col', vm.modeCol);
    this._setUniform(this.refs.backdrop, 'u_mode_col2', vm.modeCol2);
    this._setUniform(this.refs.backdrop, 'u_mode_id', [vm.id]);
    this._setUniform(this.refs.backdrop, 'u_speed_norm', [speedNorm]);
    this._setUniform(this.refs.backdrop, 'u_rpm_glow', [rpmGlow]);
    this._setUniform(this.refs.backdrop, 'u_shift_flash', [rpmShiftVal]);
    this._setUniform(this.refs.backdrop, 'u_shift_col', shiftCol);

    if (this.refs.halo) {
      this._setUniform(this.refs.halo, 'u_mode_col', vm.modeCol);
      this._setUniform(this.refs.halo, 'u_mode_col2', vm.modeCol2);
      this._setUniform(this.refs.halo, 'u_rpm_norm', [rpmFrac]);
      this._setUniform(this.refs.halo, 'u_shift_flash', [rpmShiftVal]);
      this._setUniform(this.refs.halo, 'u_shift_col', shiftCol);
    }
    if (this.refs.glass) this._setUniform(this.refs.glass, 'u_mode_col', vm.modeCol);

    this._setUniform(m, 'u_progress', [rpmFrac], PART.H_CANOPY_RPM);
    this._setUniform(m, 'u_mode_id', [vm.id], PART.H_CANOPY_RPM);
    this._setUniform(m, 'u_color_lo', vm.arcLo, PART.H_CANOPY_RPM);
    this._setUniform(m, 'u_color_hi', vm.arcHi, PART.H_CANOPY_RPM);
    this._setUniform(m, 'u_color_red', vm.arcRed, PART.H_CANOPY_RPM);
    this._setUniform(m, 'u_shift_flash', [rpmShiftVal], PART.H_CANOPY_RPM);
    this._setUniform(m, 'u_shift_col', shiftCol, PART.H_CANOPY_RPM);
    this._setUniform(m, 'u_shift_flash', [rpmShiftVal], PART.H_CANOPY_LBL);
    this._setUniform(m, 'u_shift_col', shiftCol, PART.H_CANOPY_LBL);

    // Animate TRUE-3D BMW Coupé physically pitching, banking & yawing with live Lat/Long G!
    const gx = clamp(this.smooth.gx, -1.2, 1.2);
    const gy = clamp(this.smooth.gy, -1.2, 1.2);
    const carSig = r3(gx) + ',' + r3(gy);
    if (this.lastSent.hCar !== carSig) {
      this.lastSent.hCar = carSig;
      this.cr.transform(m, PART.H_BMW_CAR, this.layout.pose('car', {
        tx: r3(gx * 0.14), ty: r3(-0.58 - gy * 0.03), tz: r3(0.62 - gy * 0.08),
        rx: r3(12 - gy * 8.0), ry: r3(26 - gx * 16.0), rz: r3(-gx * 10.0),
        sx: 0.86, sy: 0.86, sz: 0.86,
      }));
    }
    this._setUniform(m, 'u_mode_col', vm.modeCol, PART.H_BMW_CAR);
    this._setUniform(m, 'u_mode_col2', vm.modeCol2, PART.H_BMW_CAR);
    this._setUniform(m, 'u_mode_id', [vm.id], PART.H_BMW_CAR);
    this._setUniform(m, 'u_speed_norm', [speedNorm], PART.H_BMW_CAR);
    this._setUniform(m, 'u_scroll', [this.smooth.roadScroll], PART.H_BMW_CAR);

    this._setUniform(m, 'u_scroll', [this.smooth.roadScroll], PART.H_FLOOR);
    this._setUniform(m, 'u_curve', [clamp(gx * 1.35, -1.6, 1.6)], PART.H_FLOOR);
    this._setUniform(m, 'u_mode_id', [vm.id], PART.H_FLOOR);
    this._setUniform(m, 'u_mode_col', vm.modeCol, PART.H_FLOOR);
    this._setUniform(m, 'u_mode_col2', vm.modeCol2, PART.H_FLOOR);
    this._setUniform(m, 'u_speed_norm', [speedNorm], PART.H_FLOOR);
    this._setUniform(m, 'u_g', [clamp(gx, -1, 1), clamp(gy, -1, 1)], PART.H_FLOOR);

    [PART.H_CANOPY_FRAME, PART.H_BRACKETS, PART.H_L_FRAME, PART.H_R_FRAME, PART.BOTTOM_CONSOLE].forEach((p) => {
      this._setUniform(m, 'u_mode_col', vm.modeCol, p);
      this._setUniform(m, 'u_mode_col2', vm.modeCol2, p);
      this._setUniform(m, 'u_carbon_mix', [vm.carbonMix], p);
      this._setUniform(m, 'u_tint', vm.bezelTint, p);
      if (p === PART.H_CANOPY_FRAME) {
        this._setUniform(m, 'u_shift_flash', [rpmShiftVal], p);
        this._setUniform(m, 'u_shift_col', shiftCol, p);
      }
    });
    [PART.H_L_GLASS, PART.H_R_GLASS, PART.H_POWER_BARS, PART.H_THERMAL_BARS].forEach((p) => {
      this._setUniform(m, 'u_mode_col', vm.modeCol, p);
      this._setUniform(m, 'u_mode_col2', vm.modeCol2, p);
    });
    this._setUniform(m, 'u_progress', [boostFrac, fuelFrac], PART.H_POWER_BARS);
    this._setUniform(m, 'u_progress', [oilFrac, coolFrac], PART.H_THERMAL_BARS);
    this._setUniform(m, 'u_g', [clamp(gx, -1, 1), clamp(gy, -1, 1)], PART.GFORCE);
    this._setUniform(m, 'u_accent', vm.modeCol, PART.GFORCE);
    this._setUniform(m, 'u_accent2', vm.modeCol2, PART.GFORCE);
    if (this.refs.visionEmblemAsset) this._setUniform(m, 'u_emblem_mix', [vm.emblemMix], PART.EMBLEM_QUAD);

    this.tickCount++;
    if (this.tickCount % 2 === 0) {
      const spd = Math.round(this.smooth.speed);
      const rpm = Math.round(this.smooth.rpm);
      const gearEntry = s.get('transmission.gear');
      const gearStr = gearEntry && gearEntry.value ? String(gearEntry.value) : 'P';
      const progEntry = s.get('transmission.program');
      const progStr = progEntry && progEntry.value && /^[1-8]$/.test(gearStr) ? String(progEntry.value) : '';
      const torq = s.number('engine.torque', null);
      const rangeKm = s.number('vehicle.range', null);
      const odoKm = s.number('vehicle.odometer', null);
      const extC = s.number('environment.outside.temp', null);
      const distU = isKmh ? ' km' : ' mi';
      const rngVal = rangeKm !== null ? Math.round(isKmh ? rangeKm : rangeKm * 0.621371) : 320;
      const tripVal = odoKm !== null ? ((isKmh ? odoKm : odoKm * 0.621371) % 100).toFixed(1) : '0.1';
      const extStr = extC !== null ? (isKmh ? formatNumber(extC, '+0.0') + '°C' : Math.round(extC * 1.8 + 32) + '°F') : (isKmh ? '--°C' : '--°F');
      const oilDisp = oilC !== null ? (isKmh ? Math.round(oilC) + '°C' : Math.round(oilC * 1.8 + 32) + '°F') : '--';
      const coolDisp = coolC !== null ? (isKmh ? Math.round(coolC) + '°C' : Math.round(coolC * 1.8 + 32) + '°F') : '--';

      this._setText('speedVal', [{ text: String(spd), secondary: false }], 0.5);
      const shiftTag = (rpmShiftVal > 0.5 && inRedShift) ? 'SHIFT' : (rpmShiftVal > 0.5 && inYellowShift) ? 'PREP' : (rpm + ' RPM');
      this._setText('speedUnit', [
        { text: (progStr + gearStr) + '   ', secondary: true },
        { text: (isKmh ? 'KM/H' : 'MPH') + '   ', secondary: false },
        { text: shiftTag, secondary: true },
      ], 0.5);
      this._setText('modeHdr', [{ text: modeStr, secondary: false }], 0.5);
      this._setText('gear', [{ text: '', secondary: false }], 0.5);

      this._setText('lHdr', [{ text: 'PROPULSION', secondary: false }], 0.5);
      this._setText('lLine1', [{ text: 'BOOST ', secondary: true }, { text: Alpine.boostReading(boostVal, isKmh).join(' '), secondary: false }], 0.5);
      this._setText('lLine2', [{ text: 'TORQUE ', secondary: true }, { text: (torq !== null ? Math.round(torq) : 420) + ' Nm', secondary: false }], 0.5);
      this._setText('lLine3', [{ text: 'FUEL ', secondary: true }, { text: Math.round(fuelFrac * 100) + '% · ' + rngVal + distU, secondary: false }], 0.5);

      this._setText('rHdr', [{ text: 'DYNAMICS', secondary: false }], 0.5);
      this._setText('rLine1', [{ text: 'OIL ', secondary: true }, { text: oilDisp, secondary: false }], 0.5);
      this._setText('rLine2', [{ text: 'COOL ', secondary: true }, { text: coolDisp, secondary: false }], 0.5);

      const clockStr = this.localClock(t, isKmh).label;
      this._setText('bottomBar', [
        { text: clockStr + '   ', secondary: true },
        { text: 'TRIP ', secondary: false },
        { text: tripVal + distU + '   ', secondary: true },
        { text: extStr, secondary: true },
      ], 0.5);

      this._setUniform(this.refs.texts.modeHdr.ref, 'u_color', vm.modeCol);
      this._setUniform(this.refs.texts.speedUnit.ref, 'u_color2', rpmShiftVal > 0.5 ? shiftCol : vm.modeCol);
      this._setUniform(this.refs.texts.lHdr.ref, 'u_color', vm.modeCol);
      this._setUniform(this.refs.texts.rHdr.ref, 'u_color', vm.modeCol);
    }
  }

  _dropAll() {
    if (this.panelTest) this.panelTest.cancel('Scene released');
    this.mountedTheme = null;
    this.shownMeshes.clear();
    const cr = this.cr;
    if (cr) {
      if (this.lastCcOpen) {
        cr.cutout(this.target, null, checkControl.CUTOUT_ID);
        this.lastCcOpen = false;
      }
      Object.keys(this.refs.texts).forEach((k) => {
        if (this.refs.texts[k] && this.refs.texts[k].ref) cr.drop(this.refs.texts[k].ref);
      });
      if (this.refs.band) cr.drop(this.refs.band);
      crystalNative.drop(this);
      if (this.refs.sign) cr.drop(this.refs.sign);
      if (this.refs.glass) cr.drop(this.refs.glass);
      if (this.refs.extraMesh) cr.drop(this.refs.extraMesh);
      if (this.refs.mesh) cr.drop(this.refs.mesh);
      if (this.refs.halo) cr.drop(this.refs.halo);
      if (this.refs.backdrop) cr.drop(this.refs.backdrop);
      if (this.refs.dayAsset) cr.drop(this.refs.dayAsset);
      if (this.refs.litAsset) cr.drop(this.refs.litAsset);
      if (this.refs.visionEmblemAsset) cr.drop(this.refs.visionEmblemAsset);
      if (this.refs.visionMatAsset) cr.drop(this.refs.visionMatAsset);
      if (this.refs.cube) cr.drop(this.refs.cube);
      deckNative.drop(this);
      navNative.drop(this);
      if (this.driveFeed) this.driveFeed.rest();
      if (this.refs.sceneAssets) this.refs.sceneAssets.forEach((ref) => cr.drop(ref));
      if (this.refs.dialAsset) cr.drop(this.refs.dialAsset);
      if (this.refs.fontAsset) cr.drop(this.refs.fontAsset);
    }
    this.refs = { fontAsset: 0, visionMatAsset: 0, visionEmblemAsset: 0, dayAsset: 0, litAsset: 0, dialAsset: 0, backdrop: 0, halo: 0, glass: 0, mesh: 0, extraMesh: 0, band: 0, crystal: null, deck: null, texts: {} };
    this.shown = false;
    this.lastSent = {};
    this.lastText = {};
  }

  _setUniform(ref, name, vals, part) {
    if (part && ref === this.refs.mesh) ref = this._partLayer(part);
    const key = ref + ':' + (part || 0) + ':' + name;
    // Compare at wire precision before allocating. Most material and
    // text uniforms stay constant for thousands of consecutive frames.
    const prev = this.lastSent[key];
    if (prev && prev.length === vals.length) {
      let i = 0;
      while (i < vals.length && prev[i] === r3(vals[i])) i++;
      if (i === vals.length) return;
    }
    const rounded = vals.map(r3);
    this.lastSent[key] = rounded;
    this.cr.uniform(ref, name, rounded, part ? { part: part } : undefined);
  }

  _setText(key, parts, align) {
    const slot = this.refs.texts[key];
    if (!slot) return;
    const sig = parts.map((p) => (p.secondary ? '1:' : '0:') + p.text).join('|') + '@' + align;
    if (this.lastText[key] === sig) return;
    this.lastText[key] = sig;
    const boxW = slot.w / slot.h;
    const lay = layoutLine(parts, slot.metrics || this.fontMetrics, boxW, align, slot.tracking === undefined ? 0.04 : slot.tracking, slot.scale2 || 0.55, slot.tabular !== false);
    this.cr.uniform(slot.ref, 'u_text', packVec4s(lay.codes), { type: 'vec4' });
    this.cr.uniform(slot.ref, 'u_x', packVec4s(lay.centres), { type: 'vec4' });
    return lay;
  }

  _applyTheme(theme) {
    if (ROAD_SCENES[theme.features.style] || ['bmw-hyperion', 'crystal', 'crystal-deck', 'crystal-deck-nav', 'classic-analog', 'grand-touring', 'm-bracket'].indexOf(theme.features.style) !== -1) return;
    const cr = this.cr;
    if (!this.shown || !this.refs.mesh) return;
    const m = this.refs.mesh;
    const pal = theme.palette;
    const mat = theme.materials;
    const bezelTint = [
      mat.bezelColor[0] / 0.84,
      mat.bezelColor[1] / 0.88,
      mat.bezelColor[2] / 0.94,
      1.0,
    ];
    const feat = theme.features || {};
    cr.uniform(this.refs.backdrop, 'u_accent', pal.accent);
    cr.uniform(this.refs.backdrop, 'u_accent2', pal.accent2);
    cr.uniform(this.refs.backdrop, 'u_bg_base', pal.bgBase || [0, 0, 0, 1]);
    cr.uniform(m, 'u_road_speed_red', [feat.roadSpeedRed ? 1 : 0], { part: PART.ROAD });
    cr.uniform(m, 'u_road_style', [roadStyleCode(feat.roadStyle)], { part: PART.ROAD });
    cr.uniform(m, 'u_alpha', [feat.shiftBar ? 1 : 0], { part: PART.SHIFT_BAR });
    cr.transform(m, PART.BRIDGE, this.layout.pose('shift', { sx: feat.shiftBar ? 1 : 0, sy: feat.shiftBar ? 1 : 0, sz: feat.shiftBar ? 1 : 0 }));
    cr.uniform(this._partLayer(PART.RIGHT_ARC), 'u_shift_mode', [feat.rpmGaugeShiftFlash ? 1 : 0], { part: PART.RIGHT_ARC });
    [PART.ROAD, PART.BRIDGE, PART.SHIFT_BAR, PART.GFORCE, PART.LEFT_HOUSING, PART.LEFT_TICKS, PART.LEFT_NEEDLE,
      PART.RIGHT_HOUSING, PART.RIGHT_TICKS, PART.RIGHT_NEEDLE, PART.FUEL_HOUSING, PART.OIL_HOUSING].forEach((p) => {
      cr.uniform(this._partLayer(p), 'u_accent', pal.accent, { part: p });
    });
    [PART.BRIDGE, PART.LEFT_HOUSING, PART.RIGHT_HOUSING, PART.FUEL_HOUSING, PART.OIL_HOUSING].forEach((p) => {
      cr.uniform(this._partLayer(p), 'u_tint', bezelTint, { part: p });
      cr.uniform(this._partLayer(p), 'u_metallic', [mat.bezelMetallic], { part: p });
    });
    [PART.LEFT_NEEDLE, PART.RIGHT_NEEDLE].forEach((p) => {
      cr.uniform(this._partLayer(p), 'u_needle_col', mat.needleColor, { part: p });
    });
    [PART.ROAD, PART.GFORCE].forEach((p) => cr.uniform(this._partLayer(p), 'u_accent2', pal.accent2, { part: p }));
    [PART.LEFT_ARC, PART.RIGHT_ARC].forEach((p) => {
      cr.uniform(this._partLayer(p), 'u_color_lo', pal.arcLo, { part: p });
      cr.uniform(this._partLayer(p), 'u_color_hi', pal.arcHi, { part: p });
      cr.uniform(this._partLayer(p), 'u_color_red', pal.arcRed, { part: p });
    });
    cr.uniform(m, 'u_color_hi', pal.arcHi, { part: PART.FUEL_ARC });
    cr.uniform(this.refs.texts.modeHdr.ref, 'u_color', pal.accent2);
    cr.uniform(this.refs.texts.gear.ref, 'u_color2', feat.style === 'm5-horseshoe' ? pal.textHi : pal.accent);
    cr.uniform(this.refs.texts.gear.ref, 'u_glow', [pal.accent[0], pal.accent[1], pal.accent[2], 0.48]);
    cr.uniform(this.refs.texts.speedVal.ref, 'u_color', pal.textHi);
    cr.uniform(this.refs.texts.rpmVal.ref, 'u_color', pal.textHi);
  }

  _applyCamera(cam) {
    // The road scenes, Grand Touring and Chicane Pro keep one camera and Crystal Deck is traced from one fixed
    // eye. Presets must not tilt their parts.
    const fixed = this.geoBundle && this.geoBundle.parts;
    if (fixed && (fixed.dial || fixed.gauge || fixed.figures || fixed.speedHand)) return;
    if (!this.shown || !this.refs.mesh) return;
    cam = this.layout.camera(cam);
    delete this.lastSent.dynPod;
    delete this.lastSent.dynCam;
    const hasMiniNeedles = !!(this.geoBundle && this.geoBundle.parts && this.geoBundle.parts.fuelNeedle);
    this._setMeshCamera({
      fov: cam.fov,
      cx: cam.cx,
      cy: cam.cy,
      cz: cam.cz,
      crx: cam.crx,
      cry: cam.cry,
      crz: cam.crz,
    });
    if (this.mountedTheme.features.style === 'bmw-hyperion') return;
    [PART.LEFT_HOUSING, PART.LEFT_ARC, PART.LEFT_TICKS, PART.LEFT_LABELS, PART.LEFT_NEEDLE].forEach((p) => {
      this.cr.transform(this._partLayer(p), p, { ry: cam.podTilt });
    });
    [PART.RIGHT_HOUSING, PART.RIGHT_ARC, PART.RIGHT_TICKS, PART.RIGHT_LABELS, PART.RIGHT_NEEDLE].forEach((p) => {
      this.cr.transform(this._partLayer(p), p, { ry: -cam.podTilt });
    });
    const fuelParts = hasMiniNeedles ? [PART.FUEL_HOUSING, PART.FUEL_ARC, PART.FUEL_LABELS, PART.FUEL_NEEDLE] : [PART.FUEL_HOUSING, PART.FUEL_ARC, PART.FUEL_LABELS];
    const oilParts  = hasMiniNeedles ? [PART.OIL_HOUSING, PART.OIL_ARC, PART.OIL_LABELS, PART.OIL_NEEDLE] : [PART.OIL_HOUSING, PART.OIL_ARC, PART.OIL_LABELS];
    fuelParts.forEach((p) => { this.cr.transform(this._partLayer(p), p, { ry: cam.miniTilt }); });
    oilParts.forEach((p) => { this.cr.transform(this._partLayer(p), p, { ry: -cam.miniTilt }); });
  }

  tick() {
    if (this.panelTest && this.panelTest.active) this.panelTest.tick();
    if (!this.monitor) return this._tick();
    const start = this.monotonicMs();
    this._tick();
    // A timer still fires with the panel hidden. Never count those callbacks
    // or use the animation's clamped delta as a measured frame interval.
    if (this.shown && this.targetShown && this.connected && !this.failed) {
      this.monitor.record(start, this.monotonicMs());
    } else {
      this.monitor.reset();
    }
  }

  _tick() {
    const t = this.now();
    const dt = Math.max(1, Math.min(100, t - this.lastTickAt));
    this.lastTickAt = t;

    const holdState = this.hold();
    if (this.failed) {
      const selected = this._activeTheme();
      if (selected.id + '@' + selected.version !== this.lastThemeSig) this.failed = false;
    }
    const want = !this._waitingForMode(t) && this.enabled() && this.live() && !this.failed && this.heldUntil <= t && holdState !== 'drop';

    if (!want) {
      this.wantSince = null;
      if (this.shown) this._dropAll();
      this.compactFor = '';
      return;
    }
    if (!this.shown) {
      if (holdState === 'wait') return;
      if (this.wantSince === null) this.wantSince = t;
      if (t - this.wantSince < this.settleMs) return;
      this._buildAll();
      if (this.failed) return;
    }

    // Rebuild if bottomStrip, speed unit, OR structural geometry signature (round vs M5 hub/floating/font) changed
    const theme = this._activeTheme();
    const speedMax = this.units() === 'kmh' ? 300 : 200;
    const wantGeoSig = this._geoSigFor(theme, speedMax);
    if (this.mountedFit !== this.panelFit() || this.lastBottomStrip !== this.bottomStrip() || this.mountedGeoSig !== wantGeoSig) {
      const scene = this._sceneLayers();
      if (scene.length && scene.every((ref) => this.shownMeshes.has(ref))) {
        this.previousTheme = this.mountedTheme;
      }
      if (this.connected && this.settleMs > 0) {
        // Release the old mesh and textures before uploading another full scene.
        this._dropAll();
        this.wantSince = t;
        return;
      }
      this._buildAll();
      if (this.failed) return;
    }

    // Hot-swap colors/materials/camera live with zero rebuild when geometry matches!
    const cam = this._activeCamera(theme);
    const feat = theme.features || {};
    const isM5 = feat.style === 'm5-horseshoe';
    const isVision = feat.style === 'bmw-vision';
    const isHyperion = feat.style === 'bmw-hyperion';
    const themeSig = theme.id + '@' + theme.version;
    const cKey = this.cameraKey();
    if (themeSig !== this.lastThemeSig || this.paletteKey() !== this.lastPaletteKey) {
      this.mountedTheme = theme;
      this.lastThemeSig = themeSig;
      this.lastPaletteKey = this.paletteKey();
      this._applyTheme(theme);
      if (cKey === 'theme') this._applyCamera(cam);
    }
    if (cKey !== this.lastCameraKey) {
      this.lastCameraKey = cKey;
      this._applyCamera(cam);
    }

    // Check Control pop-up cut-out
    if (this.ccWindow) {
      const ccOpen = this.ccWindow.tick(t);
      if (ccOpen !== this.lastCcOpen) {
        this.lastCcOpen = ccOpen;
        this.cr.cutout(this.target, ccOpen ? checkControl.WINDOW : null, checkControl.CUTOUT_ID);
      }
    }

    // Read live vehicle signals & smooth needles/arcs at 60 Hz
    const s = this.signals;
    const isKmh = this.units() === 'kmh';
    const rawSpeedKmh = s.number('vehicle.speed', null);
    const targetSpeed = rawSpeedKmh !== null ? (isKmh ? rawSpeedKmh : rawSpeedKmh * 0.621371) : 0;
    const targetRpm = s.number('engine.rpm') || 0;
    const targetFuel = s.number('fuel.level', 74) / 100;
    const oilC = s.number('engine.oil.temp', null);
    const targetOil = oilC !== null ? clamp((oilC - 70) / 100, 0, 1) : 0.35;
    const targetGx = clamp(s.number('chassis.g.lateral') || 0, -1.2, 1.2);
    const targetGy = clamp(s.number('chassis.g.longitudinal') || 0, -1.2, 1.2);

    const alpha = 1 - Math.exp(-dt / TAU_MS);
    // The car sends these two 10 to 20 times a second. Move evenly between the
    // readings, then take only the corners off.
    const soft = 1 - Math.exp(-dt / CORNER_MS);
    this.smooth.speed += (this.glide.speed.step(targetSpeed, dt) - this.smooth.speed) * soft;
    this.smooth.rpm += (this.glide.rpm.step(targetRpm, dt) - this.smooth.rpm) * soft;
    this.smooth.fuel += (targetFuel - this.smooth.fuel) * alpha;
    this.smooth.oil += (targetOil - this.smooth.oil) * alpha;
    this.smooth.gx += (targetGx - this.smooth.gx) * alpha;
    this.smooth.gy += (targetGy - this.smooth.gy) * alpha;

    const speedNorm = clamp(this.smooth.speed / (isKmh ? 260 : 160), 0, 1);
    const mps = (rawSpeedKmh || 0) / 3.6;
    this.smooth.roadScroll = (this.smooth.roadScroll + (mps * dt) / 3800) % 1000;

    if (feat.style === 'classic-analog') {
      const page = ((this.bcPageIndex() % BC_PAGES.length) + BC_PAGES.length) % BC_PAGES.length;
      classicNative.tick(this, theme, t, isKmh, page);
      return;
    }
    if (feat.style === 'grand-touring') {
      const page = ((this.bcPageIndex() % BC_PAGES.length) + BC_PAGES.length) % BC_PAGES.length;
      touringNative.tick(this, theme, t, isKmh, page, dt);
      return;
    }
    if (feat.style === 'm-bracket') {
      bracketNative.tick(this, theme, t, isKmh, this.bcPageIndex(), dt);
      return;
    }
    if (ROAD_SCENES[feat.style]) {
      this.smooth.sceneryMetres = Alpine.advance(this.smooth.sceneryMetres, mps, dt);
      const page = ((this.bcPageIndex() % BC_PAGES.length) + BC_PAGES.length) % BC_PAGES.length;
      alpineNative.tick(this, theme, cam, t, isKmh, page, dt, this.geoBundle.scene);
      return;
    }
    if (feat.style === 'crystal') {
      crystalNative.tick(this, theme, t, isKmh, ((this.bcPageIndex() % 4) + 4) % 4);
      return;
    }
    if (feat.style === 'crystal-deck' || feat.style === 'crystal-deck-nav') {
      const page = ((this.bcPageIndex() % BC_PAGES.length) + BC_PAGES.length) % BC_PAGES.length;
      (feat.style === 'crystal-deck' ? deckNative : navNative).tick(this, theme, t, isKmh, page, dt);
      return;
    }
    if (isHyperion) {
      const bcIdxH = ((this.bcPageIndex() % BC_PAGES.length) + BC_PAGES.length) % BC_PAGES.length;
      this._tickHyperion(theme, cam, t, isKmh, bcIdxH);
      return;
    }

    // Dynamic 3D pod motion & live 3-Mode Drive Transformation (ECO PRO / COMFORT / SPORT!)
    const m = this.refs.mesh;
    const podX = this.layout.podX;
    const modeEntryLive = s.get('vehicle.drive_mode');
    const vModeIdx = driveModeIndex(modeEntryLive && modeEntryLive.value);
    const vm = VISION_MODES[vModeIdx];
    const dynScale = isVision ? vm.dynScale : 1.0;
    const activePodTilt = isVision && this.cameraKey() === 'theme' ? vm.podTilt : cam.podTilt;

    // Recenter static dials too when changing from a moving camera.
    const movingPods = feat.podDynamicG || cam.dynamic || isVision;
    if (movingPods || !this.lastSent.dynPod) {
      const gx = movingPods ? clamp(this.smooth.gx, -1.2, 1.2) * dynScale * this.layout.motion : 0;
      const gy = movingPods ? clamp(this.smooth.gy, -1.2, 1.2) * dynScale * this.layout.motion : 0;
      const dx = gx * 0.14;
      const dy = -gy * 0.07;
      const dz = -gy * 0.18;
      const tiltExtra = gx * 4.5;
      const pitchDeg = -gy * 5.0;
      const sigPod = r3(dx) + ',' + r3(dy) + ',' + r3(dz) + ',' + r3(tiltExtra) + ',' + r3(pitchDeg) + ',' + r3(activePodTilt);
      if (this.lastSent.dynPod !== sigPod) {
        this.lastSent.dynPod = sigPod;
        const lXf = this.layout.pose('dial', { tx: r3(-podX + dx), ty: r3(-0.02 + dy), tz: r3(dz), rx: r3(pitchDeg), ry: r3(activePodTilt + tiltExtra) });
        const rXf = this.layout.pose('dial', { tx: r3(podX + dx),  ty: r3(-0.02 + dy), tz: r3(dz), rx: r3(pitchDeg), ry: r3(-activePodTilt + tiltExtra) });
        [PART.LEFT_HOUSING, PART.LEFT_ARC, PART.LEFT_TICKS, PART.LEFT_LABELS, PART.LEFT_NEEDLE].forEach((p) => {
          this.cr.transform(this._partLayer(p), p, lXf);
        });
        [PART.RIGHT_HOUSING, PART.RIGHT_ARC, PART.RIGHT_TICKS, PART.RIGHT_LABELS, PART.RIGHT_NEEDLE].forEach((p) => {
          this.cr.transform(this._partLayer(p), p, rXf);
        });
        const pxScale = this.layout.height / (2 * (cam.cz - dz) * Math.tan(cam.fov * 0.5 * DEG));
        const lxPx = Math.round(960 + (-podX + dx) * pxScale);
        const rxPx = Math.round(960 + (podX + dx) * pxScale);
        const cyOff = Math.round(-dy * pxScale);
        const rl = this._readoutLayout(feat);
        this._moveText('speedVal', { x: lxPx - Math.round(rl.speedVal.w / 2),  y: rl.speedVal.y + cyOff });
        this._moveText('speedUnit', { x: lxPx - Math.round(rl.speedUnit.w / 2), y: rl.speedUnit.y + cyOff });
        this._moveText('rpmVal', { x: rxPx - Math.round(rl.rpmVal.w / 2),    y: rl.rpmVal.y + cyOff });
        this._moveText('rpmUnit', { x: rxPx - Math.round(rl.rpmUnit.w / 2),   y: rl.rpmUnit.y + cyOff });
      }
      if (cam.dynamic && !feat.podDynamicG && !isVision) {
        const targetCry = clamp(-gx * 1.4, -1.6, 1.6);
        const targetCrz = clamp(gx * 0.8, -1.0, 1.0);
        this.smooth.camCry += (targetCry - this.smooth.camCry) * alpha;
        this.smooth.camCrz += (targetCrz - this.smooth.camCrz) * alpha;
        const sigCam = r3(this.smooth.camCry) + ',' + r3(this.smooth.camCrz);
        if (this.lastSent.dynCam !== sigCam) {
          this.lastSent.dynCam = sigCam;
          this._setMeshCamera({ cry: r3(this.smooth.camCry), crz: r3(this.smooth.camCrz), cz: r3(cam.cz - speedNorm * 0.12) });
        }
      }
    }

    const mat = theme.materials || {};
    const maxRpm = mat.maxRpm || 8000;
    const redlineRpm = mat.redlineRpm || this.redline;
    const shiftStartRpm = mat.shiftStartRpm || 4800;
    const speedFrac = clamp(this.smooth.speed / speedMax, 0, 1);
    const rpmFrac = clamp(this.smooth.rpm / maxRpm, 0, 1);
    const speedAng = (isVision ? (234 - 240 * speedFrac) : isM5 ? (228 - 228 * speedFrac) : (225 - 270 * speedFrac)) * DEG;
    const rpmAng   = (isVision ? (186 - 240 * rpmFrac)   : isM5 ? (180 - 228 * rpmFrac)   : (225 - 270 * rpmFrac)) * DEG;

    this._setUniform(m, 'u_angle', [speedAng], PART.LEFT_NEEDLE);
    this._setUniform(m, 'u_progress', [speedFrac], PART.LEFT_ARC);
    this._setUniform(m, 'u_needle_ang', [speedAng], PART.LEFT_LABELS);

    this._setUniform(m, 'u_angle', [rpmAng], PART.RIGHT_NEEDLE);
    this._setUniform(m, 'u_progress', [rpmFrac], PART.RIGHT_ARC);
    this._setUniform(m, 'u_needle_ang', [rpmAng], PART.RIGHT_LABELS);

    const fuelFrac = clamp(this.smooth.fuel, 0, 1);
    const oilFrac = clamp(this.smooth.oil, 0, 1);
    this._setUniform(m, 'u_progress', [fuelFrac], PART.FUEL_ARC);
    const lowFuelPulse = this.smooth.fuel < 0.15 ? 0.5 + 0.5 * Math.sin(t / 240) : 0;
    this._setUniform(m, 'u_warn_pulse', [lowFuelPulse], PART.FUEL_ARC);

    this._setUniform(m, 'u_progress', [oilFrac], PART.OIL_ARC);
    const hotOilPulse = oilC !== null && oilC > 128 ? 0.5 + 0.5 * Math.sin(t / 200) : 0;
    this._setUniform(m, 'u_warn_pulse', [hotOilPulse], PART.OIL_ARC);

    if (this.geoBundle && this.geoBundle.parts && this.geoBundle.parts.fuelNeedle) {
      this._setUniform(m, 'u_angle', [(242 - 116 * fuelFrac) * DEG], PART.FUEL_NEEDLE);
      this._setUniform(m, 'u_angle', [(-62 + 116 * oilFrac) * DEG], PART.OIL_NEEDLE);
    }

    const curveGain = (isVision && vModeIdx === 2) || feat.roadStyle === 'cyber-curving' ? 1.50 : 0.70;
    this._setUniform(m, 'u_scroll', [this.smooth.roadScroll], PART.ROAD);
    this._setUniform(m, 'u_curve', [clamp(this.smooth.gx * curveGain * (isVision ? vm.dynScale : 1.0), -1.8, 1.8)], PART.ROAD);
    this._setUniform(m, 'u_speed_norm', [speedNorm], PART.ROAD);

    // Two-stage RPM shift-light strobe (in Vision, active in Sport/Sport+/M Track!)
    const allowShiftFlash = isVision ? vm.shiftFlash : !!feat.rpmGaugeShiftFlash;
    const shiftProg = clamp((this.smooth.rpm - shiftStartRpm) / Math.max(800, redlineRpm - shiftStartRpm), 0, 1);
    const inRedShift = this.smooth.rpm >= redlineRpm;
    const inYellowShift = !inRedShift && this.smooth.rpm >= redlineRpm - 700;
    const shiftPulse = inRedShift
      ? ((Math.floor(t / 105) % 2) === 0 ? 1.0 : 0.14)
      : inYellowShift
        ? ((Math.floor(t / 170) % 2) === 0 ? 0.92 : 0.10)
        : 0.0;
    const shiftColor = inRedShift ? [1.0, 0.04, 0.05, 1.0] : [1.0, 0.80, 0.02, 1.0];
    const shiftFlashBar = inRedShift ? ((Math.floor(t / 105) % 2) === 0 ? 1 : -1) : 0;
    this._setUniform(m, 'u_progress', [shiftProg], PART.SHIFT_BAR);
    this._setUniform(m, 'u_flash', [shiftFlashBar], PART.SHIFT_BAR);

    const rpmShiftVal = allowShiftFlash ? shiftPulse : 0;
    [PART.RIGHT_ARC, PART.RIGHT_HOUSING, PART.RIGHT_LABELS, PART.RIGHT_NEEDLE].forEach((p) => {
      this._setUniform(m, 'u_shift_flash', [rpmShiftVal], p);
      this._setUniform(m, 'u_shift_col', shiftColor, p);
    });

    const rpmGlow = clamp((this.smooth.rpm - shiftStartRpm) / Math.max(1000, maxRpm - shiftStartRpm), 0, 1);
    this._setUniform(this.refs.backdrop, 'u_rpm_glow', [rpmGlow]);
    this._setUniform(this.refs.backdrop, 'u_shift_flash', [rpmShiftVal]);
    this._setUniform(this.refs.backdrop, 'u_shift_col', shiftColor);

    // Push live 3-Mode Adaptive Uniforms for BMW Vision Neue-M 3D!
    if (isVision) {
      this._setUniform(this.refs.backdrop, 'u_mode_col', vm.modeCol);
      this._setUniform(this.refs.backdrop, 'u_mode_col2', vm.modeCol2);
      this._setUniform(this.refs.backdrop, 'u_mode_id', [vm.id]);
      if (this.refs.halo) {
        this._setUniform(this.refs.halo, 'u_mode_col', vm.modeCol);
        this._setUniform(this.refs.halo, 'u_mode_col2', vm.modeCol2);
        this._setUniform(this.refs.halo, 'u_speed_norm', [speedNorm]);
        this._setUniform(this.refs.halo, 'u_rpm_norm', [rpmFrac]);
        this._setUniform(this.refs.halo, 'u_shift_flash', [rpmShiftVal]);
        this._setUniform(this.refs.halo, 'u_shift_col', shiftColor);
      }
      if (this.refs.glass) this._setUniform(this.refs.glass, 'u_mode_col', vm.modeCol);
      this._setUniform(m, 'u_mode_id', [vm.id], PART.ROAD);
      this._setUniform(m, 'u_mode_col', vm.modeCol, PART.ROAD);
      this._setUniform(m, 'u_mode_col2', vm.modeCol2, PART.ROAD);
      this._setUniform(m, 'u_mode_id', [vm.id], PART.SHIFT_BAR);
      this._setUniform(m, 'u_mode_col', vm.modeCol, PART.SHIFT_BAR);
      this._setUniform(m, 'u_mode_col2', vm.modeCol2, PART.SHIFT_BAR);
      if (this.refs.visionEmblemAsset) this._setUniform(m, 'u_emblem_mix', [vm.emblemMix], PART.EMBLEM_QUAD);
      this._setUniform(m, 'u_alpha', [vm.drivelogicA], PART.DRIVELOGIC);
      this._setUniform(m, 'u_mode_col', vm.modeCol, PART.FUEL_ARC);
      this._setUniform(m, 'u_mode_col', vm.modeCol, PART.OIL_ARC);
      [PART.LEFT_HOUSING, PART.RIGHT_HOUSING, PART.LEFT_TICKS, PART.RIGHT_TICKS, PART.FUEL_HOUSING, PART.OIL_HOUSING, PART.BOTTOM_CONSOLE].forEach((p) => {
        this._setUniform(m, 'u_mode_col', vm.modeCol, p);
        this._setUniform(m, 'u_mode_col2', vm.modeCol2, p);
        this._setUniform(m, 'u_carbon_mix', [vm.carbonMix], p);
        if (p !== PART.LEFT_TICKS && p !== PART.RIGHT_TICKS) this._setUniform(m, 'u_tint', vm.bezelTint, p);
      });
      [PART.LEFT_ARC, PART.RIGHT_ARC].forEach((p) => {
        this._setUniform(m, 'u_color_lo', vm.arcLo, p);
        this._setUniform(m, 'u_color_hi', vm.arcHi, p);
        this._setUniform(m, 'u_color_red', vm.arcRed, p);
      });
      [PART.LEFT_NEEDLE, PART.RIGHT_NEEDLE].forEach((p) => {
        this._setUniform(m, 'u_accent', vm.modeCol, p);
        this._setUniform(m, 'u_needle_col', vm.needleCol, p);
      });
      this._setUniform(m, 'u_accent', vm.modeCol, PART.GFORCE);
      this._setUniform(m, 'u_accent2', vm.modeCol2, PART.GFORCE);
      this._moveText('gear', { x: vModeIdx === 2 ? 798 : 820 });
    }

    const bcIdx = ((this.bcPageIndex() % BC_PAGES.length) + BC_PAGES.length) % BC_PAGES.length;
    const showG = (isVision ? (vModeIdx === 2 || bcIdx === 3) : (!!feat.gforceAlways || bcIdx === 3));
    this._setUniform(m, 'u_alpha', [showG ? 0.94 : 0.0], PART.GFORCE);
    if (showG) {
      this._setUniform(m, 'u_g', [clamp(this.smooth.gx, -1, 1), clamp(this.smooth.gy, -1, 1)], PART.GFORCE);
    }

    this.tickCount++;
    if (this.tickCount % 2 === 0) {
      this._setUniform(m, 'u_roadWindow', this.layout.roadFor(bcIdx, vModeIdx), PART.ROAD);
      this._updateTexts(t, isKmh, bcIdx);
    }
  }

  _updateTexts(now, isKmh, bcIdx) {
    const s = this.signals;
    const theme = this._activeTheme();
    const pal = theme.palette;
    const feat = theme.features || {};
    const isM5 = feat.style === 'm5-horseshoe';
    const isVision = feat.style === 'bmw-vision';
    const isHub = isM5 && feat.needleStyle === 'm5-hub';
    const modeEntry = s.get('vehicle.drive_mode');
    const modeStr = modeEntry && modeEntry.value ? enumText(modeEntry.value) : 'COMFORT';
    const vModeIdx = driveModeIndex(modeEntry && modeEntry.value);
    const vm = VISION_MODES[vModeIdx];
    const spd = Math.round(this.smooth.speed);
    const rpm = Math.round(this.smooth.rpm);

    this._setText('speedVal', [{ text: String(spd), secondary: false }], 0.5);
    this._setText('speedUnit', [{ text: isHub ? (isKmh ? 'km/h' : 'mph') : (isKmh ? 'KM/H' : 'MPH'), secondary: false }], 0.5);

    const redlineRpm = (theme.materials && theme.materials.redlineRpm) || this.redline;
    const allowShift = isVision ? vm.shiftFlash : !!feat.rpmGaugeShiftFlash;
    const inRed = allowShift && this.smooth.rpm >= redlineRpm;
    const inYel = allowShift && !inRed && this.smooth.rpm >= redlineRpm - 700;
    const redFlashOn = inRed && ((Math.floor(now / 105) % 2) === 0);
    const yelFlashOn = inYel && ((Math.floor(now / 170) % 2) === 0);
    this._setText('rpmVal', [{ text: rpm > 120 ? String(rpm) : 'READY', secondary: false }], 0.5);
    const rpmSubTxt = redFlashOn ? 'SHIFT' : yelFlashOn ? 'PREP' : (rpm > 120 ? (isVision ? vm.rpmSub : (isHub ? 'rpm' : 'RPM')) : 'READY');
    this._setText('rpmUnit', [{ text: rpmSubTxt, secondary: false }], 0.5);
    const rpmUnitCol = redFlashOn ? [1.0, 0.16, 0.16, 1.0] : yelFlashOn ? [1.0, 0.82, 0.08, 1.0] : (isVision ? vm.modeCol : pal.textSub);
    this._setUniform(this.refs.texts.rpmUnit.ref, 'u_color', rpmUnitCol);

    // Gear + Drive Mode / BC Page header
    const gearEntry = s.get('transmission.gear');
    const gearStr = gearEntry && gearEntry.value ? String(gearEntry.value) : 'P';
    const progEntry = s.get('transmission.program');
    const progStr = progEntry && progEntry.value && /^[1-8]$/.test(gearStr) ? String(progEntry.value) : '';
    const showProg = isM5 && feat.drivelogic === 'symmetric' ? '' : progStr;
    this._setText('gear', showProg ? [{ text: showProg, secondary: true }, { text: gearStr, secondary: false }] : [{ text: gearStr, secondary: false }], 0.5);

    const pageInfo = BC_PAGES[bcIdx];
    if (isVision) {
      this._setUniform(this.refs.texts.modeHdr.ref, 'u_color', vm.modeCol);
      this._setUniform(this.refs.texts.gear.ref, 'u_glow', [vm.modeCol[0], vm.modeCol[1], vm.modeCol[2], 0.45]);
      this._setUniform(this.refs.texts.speedVal.ref, 'u_glow', [vm.modeCol[0], vm.modeCol[1], vm.modeCol[2], 0.30]);
      this._setUniform(this.refs.texts.rpmVal.ref, 'u_glow', [vm.modeCol[0], vm.modeCol[1], vm.modeCol[2], 0.30]);
      const hideMode = vModeIdx === 2 && !this.layout.top;
      this._setText('modeHdr', bcIdx === 0
        ? [{ text: hideMode ? '' : modeStr, secondary: false }]
        : [{ text: modeStr, secondary: false }, { text: '  |  ' + pageInfo.label, secondary: true }], 0.5);
    } else if (isM5 && bcIdx === 0) {
      this._setText('modeHdr', [{ text: this.layout.top ? modeStr : '', secondary: false }], 0.5);
    } else {
      this._setText('modeHdr', [
        { text: modeStr, secondary: false },
        { text: '  |  ' + pageInfo.label, secondary: true },
      ], 0.5);
    }

    const oilC = s.number('engine.oil.temp', null);
    const coolC = s.number('engine.coolant.temp', null);
    const boost = s.number('engine.boost', null);
    const torq = s.number('engine.torque', null);
    const fuelPct = s.number('fuel.level', null);
    const rangeKm = s.number('vehicle.range', null);
    const odoKm = s.number('vehicle.odometer', null);
    const avgL = s.number('fuel.avg_consumption', null);
    const gx = s.number('chassis.g.lateral') || 0;
    const gy = s.number('chassis.g.longitudinal') || 0;
    const gPeak = s.number('chassis.g.peak') || 0;

    if (bcIdx === 0) {
      if (isVision) {
        if (vModeIdx === 0) {
          const effStr = Alpine.averageReading(avgL, isKmh) + (isKmh ? ' L/100' : ' MPG');
          this._setText('bcLine1', [{ text: 'BONUS ', secondary: true }, { text: '+18' + (isKmh ? ' km' : ' mi'), secondary: false }], 0.5);
          this._setText('bcLine2', [{ text: 'EFFICIENCY ', secondary: false }, { text: effStr, secondary: true }], 0.5);
        } else {
          this._setText('bcLine1', [{ text: '', secondary: false }], 0.5);
          this._setText('bcLine2', [{ text: '', secondary: false }], 0.5);
        }
      } else if (isM5) {
        // Keep the M5 center road & obsidian bridge clean and unobstructed on Page 0!
        this._setText('bcLine1', [{ text: '', secondary: false }], 0.5);
        this._setText('bcLine2', [{ text: '', secondary: false }], 0.5);
      } else {
        const dsc = s.get('vehicle.dsc');
        const dscTxt = dsc && dsc.value ? enumText(dsc.value) : 'DSC ON';
        this._setText('bcLine1', [
          { text: 'OIL ', secondary: true },
          { text: oilC !== null ? Math.round(oilC) + '°C' : '--', secondary: false },
          { text: '   FUEL ', secondary: true },
          { text: fuelPct !== null ? Math.round(fuelPct) + '%' : '--', secondary: false },
        ], 0.5);
        this._setText('bcLine2', [{ text: dscTxt + '  |  BC NEXT VIEW', secondary: false }], 0.5);
      }
    } else if (bcIdx === 1) {
      const oilStr = oilC !== null ? (isKmh ? Math.round(oilC) + '°C' : Math.round(oilC * 1.8 + 32) + '°F') : '--';
      const coolStr = coolC !== null ? (isKmh ? Math.round(coolC) + '°C' : Math.round(coolC * 1.8 + 32) + '°F') : '--';
      this._setText('bcLine1', [
        { text: 'OIL ', secondary: true },
        { text: oilStr, secondary: false },
        { text: '   COOL ', secondary: true },
        { text: coolStr, secondary: false },
      ], 0.5);
      this._setText('bcLine2', [
        { text: 'BOOST ', secondary: false },
        { text: Alpine.boostReading(boost, isKmh).join(' '), secondary: true },
        { text: '   TRQ ', secondary: false },
        { text: torq !== null ? Math.round(torq) + ' Nm' : '--', secondary: true },
      ], 0.5);
    } else if (bcIdx === 2) {
      const rngVal = rangeKm !== null ? Math.round(isKmh ? rangeKm : rangeKm * 0.621371) : null;
      const odoVal = odoKm !== null ? Math.round(isKmh ? odoKm : odoKm * 0.621371) : null;
      const distU = isKmh ? ' km' : ' mi';
      const effStr = Alpine.averageReading(avgL, isKmh) + (isKmh ? ' L/100' : ' MPG');
      this._setText('bcLine1', [
        { text: 'RANGE ', secondary: true },
        { text: rngVal !== null ? rngVal + distU : '--', secondary: false },
        { text: '   FUEL ', secondary: true },
        { text: fuelPct !== null ? Math.round(fuelPct) + '%' : '--', secondary: false },
      ], 0.5);
      this._setText('bcLine2', [
        { text: 'AVG ', secondary: false },
        { text: effStr, secondary: true },
        { text: '   ODO ', secondary: false },
        { text: odoVal !== null ? formatNumber(odoVal, '0,000') + distU : '--', secondary: true },
      ], 0.5);
    } else {
      this._setText('bcLine1', [
        { text: 'LAT ', secondary: true },
        { text: formatNumber(gx, '+0.00') + 'G', secondary: false },
        { text: '   LON ', secondary: true },
        { text: formatNumber(gy, '+0.00') + 'G', secondary: false },
      ], 0.5);
      this._setText('bcLine2', [
        { text: 'PEAK ', secondary: false },
        { text: formatNumber(gPeak, '0.00') + 'G', secondary: true },
        { text: '   TRQ ', secondary: false },
        { text: torq !== null ? Math.round(torq) + ' Nm' : '--', secondary: true },
      ], 0.5);
    }

    // Bottom cockpit status bar + M5 Fuel pod live range
    const clockStr = this.localClock(now, isKmh).label;
    const extC = s.number('environment.outside.temp', null);
    const extStr = extC !== null
      ? (isKmh ? formatNumber(extC, '+0.0') + '°C' : Math.round(extC * 1.8 + 32) + '°F')
      : (isKmh ? '--°C' : '--°F');
    const rangeVal = rangeKm !== null ? Math.round(isKmh ? rangeKm : rangeKm * 0.621371) : null;
    const distU = isKmh ? ' km' : ' mi';

    if (isM5 || isVision) {
      const tripVal = odoKm !== null ? ((isKmh ? odoKm : odoKm * 0.621371) % 100).toFixed(1) : '0.1';
      this._setText('bottomBar', [
        { text: clockStr + '   ', secondary: true },
        { text: 'TRIP ', secondary: false },
        { text: tripVal + distU + '   ', secondary: true },
        { text: extStr, secondary: true },
      ], 0.5);
      if (this.refs.texts.fuelRange) {
        this._setText('fuelRange', [
          { text: rangeVal !== null ? String(rangeVal) : '--', secondary: false },
          { text: distU, secondary: true },
        ], 0.5);
      }
      if (this.refs.texts.oilTempVal) {
        const oilDisp = oilC !== null ? (isKmh ? Math.round(oilC) + '°C' : Math.round(oilC * 1.8 + 32) + '°F') : '--';
        this._setText('oilTempVal', [{ text: oilDisp, secondary: false }], 0.5);
      }
    } else {
      const rangeStr = rangeVal !== null ? rangeVal + distU : '--';
      this._setText('bottomBar', [
        { text: clockStr, secondary: true },
        { text: '  |  ' + extStr + '  |  ', secondary: false },
        { text: rangeStr, secondary: true },
      ], 0.5);
    }
  }
}

module.exports = {
  Cluster3DEngine,
  PALETTES,
  CAMERAS,
  BC_PAGES,
  VISION_MODES,
  driveModeIndex,
  PART,
  STRIP_Y,
  PANEL_W,
  PANEL_H,
};
