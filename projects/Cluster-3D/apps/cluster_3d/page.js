'use strict';
/**
 * page.js - iDrive central screen UI for Cluster 3D (1600x520 canvas).
 *
 * Tabs:
 *   0: Cockpit — Live 3D cluster state, memory/layer safety budget, BC stalk monitor
 *   1: Themes  — Browse bundled, installed, and online GitHub repo 3D themes; Apply / Install / Delete
 *   2: Repos   — Manage official + custom community GitHub repos (owner/repo), with on-screen keyboard
 *   3: Performance — Optional timing and memory diagnostics
 *
 * Returns clickable touch/hit rectangles { hits: [{ x, y, w, h, action, payload }] } so BOTH
 * BMW iDrive touch AND the PC Tester reuse the exact same UI interaction logic!
 */

const W = 1600;
const H = 520;
const TABS = ['Cockpit', 'Themes', 'Repos'];
const PERFORMANCE = TABS.length;
const WITH_MONITOR = TABS.concat('Performance');
function tabsFor(monitoring) { return monitoring ? WITH_MONITOR : TABS; }

const C = {
  bg:     '#090C12',
  card:   '#111622',
  cardHi: '#182135',
  border: '#253046',
  text:   '#F2F6FF',
  sub:    '#8B9AB5',
  accent: '#E8282B',
  blue:   '#2F92FF',
  green:  '#22D068',
  amber:  '#F5A623',
};

function hex2(n) {
  if (n === null || n === undefined) return '--';
  return '0x' + ('0' + (n & 0xff).toString(16).toUpperCase()).slice(-2);
}

function fmtKb(bytes) { return Math.round(bytes / 1024) + ' KB'; }
function fmtMb(bytes) { return (bytes / (1024 * 1024)).toFixed(2) + ' MiB'; }

function rgbHex(arr) {
  if (!Array.isArray(arr) || arr.length < 3) return '#E8282B';
  const c = (v) => ('0' + Math.max(0, Math.min(255, Math.round(v * 255))).toString(16)).slice(-2);
  return '#' + c(arr[0]) + c(arr[1]) + c(arr[2]);
}

function bar(cv, x, y, w, h, frac, fill, track) {
  const f = Math.max(0, Math.min(1, frac));
  cv.rrect(x, y, w, h, h / 2, track || '#1B2233');
  if (f > 0.005) cv.rrect(x, y, Math.max(h, Math.round(w * f)), h, h / 2, fill);
}

function btn(cv, hits, x, y, w, h, label, bg, fg, action, payload) {
  cv.rrect(x, y, w, h, 10, bg);
  cv.text(label, x + Math.round(w / 2), y + Math.round(h / 2) + 7, 18, fg || '#FFFFFF', 'center', 'bold');
  hits.push({ x: x, y: y, w: w, h: h, action: action, payload: payload });
}

function drawHeader(cv, st, hits) {
  cv.text('CLUSTER 3D', 36, 44, 32, C.text, 'left', 'bold');
  cv.text('v' + st.version, 240, 42, 18, C.sub, 'left');

  // Interactive tab pills
  tabsFor(st.engine.monitoring).forEach((name, idx) => {
    const x = 350 + idx * 184;
    const sel = st.tab === idx;
    cv.rrect(x, 14, 170, 42, 21, sel ? C.blue : C.card);
    cv.text(name, x + 85, 42, 19, sel ? '#070A10' : C.sub, 'center', 'bold');
    hits.push({ x: x, y: 14, w: 170, h: 42, action: 'tab', payload: idx });
  });

  // Live cluster status pill
  const active = st.showing && st.engine.shown && st.engine.connected;
  const pillCol = st.engine.failed || st.engine.held ? C.accent : active ? C.green : st.showing ? C.amber : '#34415A';
  const pillTxt = st.engine.failed ? 'RENDER ERROR'
    : st.engine.held ? 'FLAP GUARD HOLD'
    : active ? (st.preview ? 'PC PREVIEW' : st.engine.targetShown ? 'LIVE ON CLUSTER' : 'READY / WAITING')
    : st.showing ? 'STARTING...' : 'OFF (SAFE)';
  cv.rrect(W - 300, 14, 264, 42, 21, pillCol);
  cv.text(pillTxt, W - 168, 42, 18, '#080A0F', 'center', 'bold');
  hits.push({ x: W - 300, y: 14, w: 264, h: 42, action: 'toggleShow' });
}

function drawCockpitTab(cv, st) {
  // Card 1: Active 3D Cockpit Controls (left)
  cv.rrect(36, 78, 490, 268, 16, C.card);
  cv.text('3D COCKPIT STATE', 60, 114, 18, C.blue, 'left', 'bold');

  const rows1 = [
    ['Cluster Output', st.showing ? 'ON (panel 1920x720)' : 'OFF (safe default)'],
    ['Active 3D Theme', st.engine.themeName || st.engine.palette],
    ['3D Camera',      st.engine.camera],
    ['BC Page', st.engine.bcPage],
    ['Car Source',     st.vehicle.demo ? 'Demo Drive' : 'Live BMW SOME/IP'],
  ];
  rows1.forEach((r, i) => {
    const y = 156 + i * 36;
    cv.text(r[0], 60, y, 18, C.sub, 'left');
    cv.text(r[1], 502, y, 19, C.text, 'right', 'bold');
  });

  // Card 2: Memory & Layer Safety Budget (middle)
  const mem = st.engine.memory;
  cv.rrect(552, 78, 504, 268, 16, C.card);
  cv.text('MEMORY & LAYER BUDGET', 576, 114, 18, C.green, 'left', 'bold');

  cv.text('Layers Used (1 single 3D mesh + HUD)', 576, 152, 17, C.sub, 'left');
  cv.text(mem.layers + ' / ' + mem.maxLayers, 1032, 152, 18, C.text, 'right', 'bold');
  bar(cv, 576, 164, 456, 10, mem.layers / mem.maxLayers, C.green);

  cv.text('Estimated mesh + assets', 576, 206, 17, C.sub, 'left');
  cv.text(fmtMb(mem.rendererBytes) + ' / 16.00 MiB', 1032, 206, 18, C.text, 'right', 'bold');
  bar(cv, 576, 218, 456, 10, mem.rendererBytes / mem.maxRendererBytes, C.blue);

  cv.text('3D Scene Complexity (' + mem.meshParts + ' parts)', 576, 260, 17, C.sub, 'left');
  cv.text(mem.triangles + ' tris (' + fmtKb(mem.geometryBytes) + ')', 1032, 260, 18, C.text, 'right', 'bold');
  bar(cv, 576, 272, 456, 10, mem.indices / mem.maxIndicesPerMesh, C.amber);

  cv.text('Upload cap   ' + (mem.budget.capKb ? mem.budget.capKb + ' KB/s' : 'Unavailable'), 576, 322, 16, C.sub, 'left');

  // Card 3: BC Stalk Button & Live Signals (right)
  const bc = st.vehicle.bc || {};
  cv.rrect(1082, 78, 482, 268, 16, C.card);
  cv.text('BC STALK BUTTON & TELEMETRY', 1106, 114, 18, C.accent, 'left', 'bold');

  const vals = st.vehicle.values || {};
  const valNum = (k, def) => (vals[k] && typeof vals[k].value === 'number' ? vals[k].value : def);
  const valStr = (k, def) => (vals[k] && vals[k].value !== undefined ? String(vals[k].value) : def);

  const rows3 = [
    ['BC Presses Seen', String(bc.pressCount || 0) + (bc.lastPressedBit >= 0 ? ' (bit ' + bc.lastPressedBit + ')' : '')],
    ['Stalk Byte (raw)', hex2(bc.lastByte) + '  base ' + hex2(bc.baseline)],
    ['Speed / RPM',      Math.round(valNum('vehicle.speed', 0)) + ' km/h  |  ' + Math.round(valNum('engine.rpm', 0)) + ' rpm'],
    ['Gear / Mode',      valStr('transmission.gear', 'P') + '  |  ' + valStr('vehicle.drive_mode', 'COMFORT')],
    ['Oil / Coolant',    Math.round(valNum('engine.oil.temp', 0)) + '°C  |  ' + Math.round(valNum('engine.coolant.temp', 0)) + '°C'],
  ];
  rows3.forEach((r, i) => {
    const y = 156 + i * 36;
    cv.text(r[0], 1106, y, 18, C.sub, 'left');
    cv.text(r[1], 1540, y, 19, C.text, 'right', 'bold');
  });

  // Bottom quick-help strip
  cv.rrect(36, 370, W - 72, 120, 16, C.card);
  cv.text('ARCHITECTURE & SAFETY', 60, 406, 17, C.blue, 'left', 'bold');
  cv.text('The active theme uses ' + mem.meshParts + ' parts in one 3D mesh, ' + mem.layers + ' layers and ' + fmtMb(mem.rendererBytes) + ' of renderer memory.', 60, 438, 18, C.text, 'left');
  cv.text('Use the Themes & Repos tabs to install community 3D themes from GitHub. Turn My Cluster OFF before turning Cluster 3D ON.', 60, 468, 18, C.sub, 'left');
}

function drawThemesTab(cv, st, hits) {
  const local = st.themes || [];
  const remote = (st.remoteThemes || []).filter((rt) => !local.some((lt) => lt.id === rt.id && !lt._bundled));
  const items = local.map((t) => ({ kind: 'local', theme: t }))
    .concat(remote.map((r) => ({ kind: 'remote', entry: r })));
  const activeId = st.activeThemeId || 'm-motorsport-3d';

  cv.text('INSTALLED & REPO 3D THEMES (' + items.length + ')', 36, 102, 18, C.blue, 'left', 'bold');
  if (st.note) cv.text(st.note, W - 36, 102, 17, C.amber, 'right');

  const cols = 3;
  const cardW = 492;
  const cardH = 164;
  const gapX = 26;
  const gapY = 20;
  const page = st.themePage || 0;
  const start = page * 6;
  const slice = items.slice(start, start + 6);

  slice.forEach((it, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = 36 + col * (cardW + gapX);
    const y = 122 + row * (cardH + gapY);

    if (it.kind === 'local') {
      const t = it.theme;
      const isActive = t.id === activeId;
      cv.rrect(x, y, cardW, cardH, 14, isActive ? C.cardHi : C.card);
      // Color swatch bar on left
      cv.rrect(x + 14, y + 16, 10, cardH - 32, 5, rgbHex(t.palette.accent));
      cv.rrect(x + 28, y + 16, 6, cardH - 32, 3, rgbHex(t.palette.accent2));
      cv.text(t.name, x + 48, y + 40, 22, C.text, 'left', 'bold');
      cv.text((t._bundled ? 'Built-in' : 'Repo: ' + (t._source || 'installed')) + '  |  v' + t.version, x + 48, y + 66, 15, C.sub, 'left');
      cv.text((t.description || '').slice(0, 52), x + 48, y + 94, 15, C.sub, 'left');
      cv.text(t.features && t.features.style === 'alpine-gt' ? 'Adaptive 3D  |  G-force' : 'Tilt ' + t.camera.podTilt + '°  |  ' + (t.camera.dynamic ? 'Dynamic 3D' : 'Fixed 3D'), x + 48, y + 118, 15, C.blue, 'left');

      if (isActive) {
        cv.rrect(x + cardW - 146, y + 114, 130, 36, 10, C.green);
        cv.text('ACTIVE', x + cardW - 81, y + 139, 17, '#080A0F', 'center', 'bold');
      } else {
        btn(cv, hits, x + cardW - 146, y + 114, 130, 36, 'APPLY', C.blue, '#080A0F', 'applyTheme', t.id);
      }
      if (!t._bundled) {
        btn(cv, hits, x + cardW - 252, y + 114, 96, 36, 'DEL', '#3A1D24', '#FF7B85', 'deleteTheme', t.id);
      }
    } else {
      const r = it.entry;
      cv.rrect(x, y, cardW, cardH, 14, C.card);
      cv.rrect(x + 14, y + 16, 10, cardH - 32, 5, C.amber);
      cv.text(r.name || r.id, x + 38, y + 40, 22, C.text, 'left', 'bold');
      cv.text('Online: ' + r.repo + '  |  v' + (r.version || '1.0'), x + 38, y + 66, 15, C.amber, 'left');
      cv.text((r.description || '').slice(0, 54), x + 38, y + 94, 15, C.sub, 'left');
      btn(cv, hits, x + cardW - 156, y + 114, 140, 36, 'INSTALL', C.amber, '#080A0F', 'installRemote', r);
    }
  });

  if (items.length > 6) {
    btn(cv, hits, 36, H - 46, 140, 36, '< Prev Page', C.card, C.text, 'themePagePrev');
    btn(cv, hits, 190, H - 46, 140, 36, 'Next Page >', C.card, C.text, 'themePageNext');
  }
  btn(cv, hits, W - 260, H - 46, 224, 36, 'Refresh Repos', C.cardHi, C.blue, 'refreshRepos');
}

const KB_ROWS = [
  '1234567890-/',
  'qwertyuiop._',
  'asdfghjkl',
  'zxcvbnm',
];

function drawReposTab(cv, st, hits) {
  const repos = st.repos || [];
  if (st.typing !== null && st.typing !== undefined) {
    cv.rrect(36, 78, W - 72, 422, 16, C.card);
    cv.text('ADD GITHUB THEME REPOSITORY (owner/repo)', 60, 114, 20, C.blue, 'left', 'bold');
    cv.rrect(60, 130, W - 120, 48, 10, '#0B101A');
    cv.text((st.typing || '') + '_', 78, 162, 24, C.text, 'left', 'bold');

    KB_ROWS.forEach((row, rIdx) => {
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        const kx = 60 + c * 92;
        const ky = 196 + rIdx * 58;
        btn(cv, hits, kx, ky, 82, 48, ch, C.cardHi, C.text, 'kbChar', ch);
      }
    });
    btn(cv, hits, 1180, 196, 170, 48, 'BACKSPACE', '#3A2328', '#FF99A0', 'kbBack');
    btn(cv, hits, 1365, 196, 165, 48, 'CLEAR', '#262F42', C.sub, 'kbClear');
    btn(cv, hits, 1180, 260, 350, 54, 'ADD REPOSITORY', C.green, '#080A0F', 'kbSubmit');
    btn(cv, hits, 1180, 330, 350, 48, 'CANCEL', '#262F42', C.text, 'kbCancel');
    if (st.note) cv.text(st.note, 60, 468, 18, C.amber, 'left');
    return;
  }

  cv.text('CONNECTED 3D THEME REPOSITORIES (' + repos.length + ')', 36, 102, 18, C.blue, 'left', 'bold');
  if (st.note) cv.text(st.note, W - 36, 102, 17, C.amber, 'right');

  repos.slice(0, 5).forEach((r, i) => {
    const y = 122 + i * 64;
    cv.rrect(36, y, W - 72, 54, 12, C.card);
    cv.text(r.repo, 58, y + 34, 21, C.text, 'left', 'bold');
    const tag = r.official ? 'OFFICIAL' : 'COMMUNITY';
    cv.rrect(520, y + 12, 130, 30, 15, r.official ? '#1B365D' : '#2E2A1A');
    cv.text(tag, 585, y + 33, 14, r.official ? C.blue : C.amber, 'center', 'bold');

    const stCol = r.state === 'ok' ? C.green : r.state === 'error' ? C.accent : C.sub;
    const stTxt = r.state === 'ok' ? (r.count + ' themes synced')
      : r.state === 'loading' ? 'fetching...'
      : r.state === 'error' ? ('err: ' + r.error.slice(0, 34))
      : 'not fetched yet';
    cv.text(stTxt, 680, y + 34, 17, stCol, 'left');

    if (!r.official) {
      btn(cv, hits, W - 178, y + 9, 124, 36, 'REMOVE', '#3A1D24', '#FF7B85', 'removeRepo', r.repo);
    }
  });

  btn(cv, hits, 36, H - 56, 260, 42, '+ Add GitHub Repo', C.green, '#080A0F', 'startAddRepo');
  btn(cv, hits, 314, H - 56, 220, 42, 'Refresh All Now', C.blue, '#080A0F', 'refreshRepos');
  cv.text('Format: owner/repo (reads raw.githubusercontent.com/<owner>/<repo>/HEAD/catalog.json)', 560, H - 28, 17, C.sub, 'left');
}

function drawPerformance(cv, st) {
  const p = st.engine.performance;
  const mem = st.engine.memory;
  const number = v => Number.isFinite(v) ? v.toFixed(1) : '--';
  const mib = v => Number.isFinite(v) ? (v / 1048576).toFixed(1) : '--';
  const live = st.showing && st.engine.shown && st.engine.connected && st.engine.targetShown && !st.engine.failed;
  const value = (label, v, x) => {
    cv.text(label, x, 116, 18, C.sub, 'left', 'bold');
    cv.text(number(v), x, 188, 62, C.text, 'left', 'bold');
  };
  cv.rrect(36, 78, 996, 140, 16, C.card);
  value(p.browser ? 'BROWSER FPS' : 'APP FPS', p.fps, 64);
  value('MEAN INTERVAL  /  ms', p.mean, 380);
  value('MEAN JS WORK  /  ms', p.work, 708);

  cv.rrect(36, 234, 996, 220, 16, C.card);
  cv.text('FRAME INTERVALS', 64, 271, 18, C.blue, 'left', 'bold');
  cv.text('P95   ' + number(p.p95) + ' ms', 732, 271, 20, C.text, 'right', 'bold');
  cv.text('Peak   ' + number(p.max) + ' ms', 1004, 271, 20, C.text, 'right', 'bold');
  if (p.count) {
    const guide = 1000 / 60;
    const scale = 92 / Math.max(guide * 2, p.max);
    const y = 402 - Math.round(guide * scale);
    cv.rrect(64, y, 866, 2, 1, '#445777');
    cv.text('16.7 ms', 1004, y + 6, 17, C.sub, 'right');
    p.peaks.forEach((ms, i) => {
      const h = Math.max(2, Math.round(ms * scale));
      cv.rrect(64 + (60 - p.peaks.length + i) * 14.5, 402 - h, 10, h, 2, ms > guide * 1.5 ? C.amber : C.blue);
    });
    cv.text('Last ' + p.count + ' intervals   /   Peak per pair', 64, 434, 17, C.sub, 'left');
    cv.text('Amber above 25 ms', 1004, 434, 17, C.amber, 'right');
  } else {
    cv.text(live ? 'Measuring frame intervals...' : 'Timing resumes when the cluster is visible.', 534, 366, 23, C.sub, 'center');
  }

  cv.rrect(1048, 78, 516, 376, 16, C.card);
  cv.text(p.browser ? 'BROWSER MEMORY  /  MiB' : 'APP MEMORY  /  MiB', 1076, 116, 18, C.green, 'left', 'bold');
  cv.text(mib(p.browser ? p.heap : p.rss), 1076, 188, 62, C.text, 'left', 'bold');
  cv.text(p.browser ? 'JS heap in use' : 'Resident memory (RSS)', 1076, 221, 20, C.sub, 'left');
  cv.text(p.browser ? 'Process RSS' : 'JS heap in use', 1076, 268, 19, C.sub, 'left');
  cv.text(p.browser || !Number.isFinite(p.heap) ? 'Unavailable' : mib(p.heap) + ' MiB', 1536, 268, 21, C.text, 'right', 'bold');
  cv.rrect(1076, 294, 460, 2, 1, C.border);
  cv.text('MESH + ASSETS  /  ESTIMATE', 1076, 336, 18, C.blue, 'left', 'bold');
  cv.text(fmtMb(mem.rendererBytes) + ' / ' + fmtMb(mem.maxRendererBytes), 1076, 384, 28, C.text, 'left', 'bold');
  bar(cv, 1076, 409, 460, 10, mem.rendererBytes / mem.maxRendererBytes, C.blue);
  cv.text(p.browser ? 'PC preview only. Timing measures browser animation callbacks.' :
    'App FPS measures scene updates. The cluster does not report displayed FPS or GPU time.',
    40, 493, 19, C.sub, 'left');
}

// The MGU kit's recorder and software canvas use roundRect and text options.
// The PC tester records the simpler positional calls used by the page layout.
function drawPage(surface, st) {
  const cv = surface.roundRect ? {
    clear: color => surface.clear(color),
    rrect: (x, y, w, h, r, color) => surface.roundRect(x, y, w, h, r, color),
    text: (s, x, y, size, color, align, weight) => surface.text(s, x, y, size, color, {
      align: align, literal: true, font: size >= 50 ? 'num' : weight === 'bold' ? 'bold' : 'label'
    }),
  } : surface;
  cv.clear(C.bg);
  const hits = [];
  drawHeader(cv, st, hits);
  if (st.tab === 1) drawThemesTab(cv, st, hits);
  else if (st.tab === 2) drawReposTab(cv, st, hits);
  else if (st.tab === PERFORMANCE && st.engine.monitoring && st.engine.performance) drawPerformance(cv, st);
  else drawCockpitTab(cv, st);
  return { hits: hits };
}

module.exports = { drawPage, TABS, PERFORMANCE, tabsFor, W, H };
