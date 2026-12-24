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

const gallery = require('./theme_gallery');
const { centerBand } = require('./alpine');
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

function drawHeader(cv, st, hits, nativeHeader) {
  if (!nativeHeader) {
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

  }
  // Full-screen iDrive draws the tabs in its title bar and clips the top
  // of the page. Keep the cluster switch inside the content area.
  const active = st.showing && st.engine.shown && st.engine.connected;
  const pillCol = st.engine.failed || st.engine.held ? C.accent : active ? C.green : st.showing ? C.amber : '#34415A';
  const pillTxt = st.engine.failed ? 'RENDER ERROR'
    : st.showing && st.engine.lockHold ? 'BMW PANEL LOCK'
    : st.showing && st.engine.held ? 'FLAP GUARD HOLD'
    : st.showing && st.displaySettings && !st.displaySettings.allowed ? 'FACTORY CLUSTER'
    : active ? (st.preview ? 'PC PREVIEW' : st.engine.targetShown ? 'LIVE ON CLUSTER' : 'READY / WAITING')
    : st.showing ? 'STARTING...' : 'OFF (SAFE)';
  const y = nativeHeader ? 41 : 14, h = nativeHeader ? 30 : 42;
  cv.rrect(W - 300, y, 264, h, h / 2, pillCol);
  cv.text(pillTxt, W - 168, y + h/2 + 7, 18, '#080A0F', 'center', 'bold');
  hits.push({ x: W - 300, y, w: 264, h, action: 'toggleShow' });
}

function drawCockpitTab(cv, st) {
  // Card 1: Active 3D Cockpit Controls (left)
  cv.rrect(36, 78, 490, 268, 16, C.card);
  cv.text('3D COCKPIT STATE', 60, 114, 18, C.blue, 'left', 'bold');

  const display = st.displaySettings;
  const filtered = st.showing && display && !display.allowed;
  const output = st.showing && st.engine.lockHold ? 'BMW (repeated locks)'
    : filtered ? (display.handoff || (display.mode ? 'Factory (mode filter)' : 'Waiting for drive mode'))
    : st.showing ? 'ON (panel 1920x720)' : 'OFF (safe default)';
  const rows1 = [
    ['Cluster Output', output],
    ['Active 3D Theme', st.engine.themeName || st.engine.palette],
    st.engine.nav ? ['Live Map', st.engine.nav.text] : ['3D Camera', st.engine.camera],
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

  cv.text(mem.meshLayers === 0 ? 'Layers Used (light + HUD)' : 'Layers Used (' + (mem.meshLayers || 1) + ' mesh + HUD)', 576, 152, 17, C.sub, 'left');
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
    ['Gear / Mode',      valStr('transmission.gear', 'P') + '  |  ' + (display ? display.modeLabel || display.mode || '--' : valStr('vehicle.drive_mode', '--'))],
    ['Oil / Coolant',    Math.round(valNum('engine.oil.temp', 0)) + '°C  |  ' + Math.round(valNum('engine.coolant.temp', 0)) + '°C'],
  ];
  // Show the measured input even in Park or while BMW owns the panel.
  // The road is straight during the orbit, so its bend cannot verify a feed.
  if (st.engine.alpineSensitivity != null) {
    const entry = vals['chassis.steering.degrees'];
    const angle = entry && entry.valid !== false ? valNum('chassis.steering.degrees',null) : null;
    const source = valStr('chassis.steering.source','Wheel');
    const reading = angle == null ? 'No angle' : source + '  ' + Math.abs(angle).toFixed(1) +
      '\u00b0' + (Math.abs(angle) <= centerBand ? '' : angle < 0 ? ' L' : ' R');
    const raw = vals['chassis.steering.raw'];
    const hex = raw && raw.valid ? '  0x' + ('0000' + raw.value.toString(16).toUpperCase()).slice(-4) : '';
    rows3.push(['Steering', reading + hex + '  |  ' + st.engine.alpineSensitivity + '%']);
  }
  rows3.forEach((r, i) => {
    const y = rows3.length > 5 ? 151 + i * 34 : 156 + i * 36;
    cv.text(r[0], 1106, y, 18, C.sub, 'left');
    cv.text(r[1], 1540, y, 19, C.text, 'right', 'bold');
  });

  // Bottom quick-help strip
  cv.rrect(36, 370, W - 72, 120, 16, C.card);
  if (st.engine.renderError) {
    cv.text(st.engine.failed ? 'RENDER ERROR' : 'THEME SWITCH', 60, 406, 18, C.amber, 'left', 'bold');
    cv.text(st.engine.renderError.slice(0, 125), 60, 438, 18, C.text, 'left');
    cv.text(st.engine.failed ? 'While parked, choose another theme or switch cluster output off and back on to retry.' :
      'Selected ' + st.engine.themeName + '. You can choose another theme while parked.', 60, 468, 18, C.sub, 'left');
    return;
  }
  const diag = st.engine.panelDiagnostics;
  const test = display && display.panelTest;
  if (st.showing && st.engine.lockHold) {
    cv.text('CLUSTER 3D PAUSED     |     BMW PANEL LOCK', 60, 406, 17, C.amber, 'left', 'bold');
    cv.text('Repeated locks in ' + st.engine.lockHold + '. Cluster 3D released the panel.' +
      (diag && diag.last ? '   Panel losses   ' + diag.losses + '   |   Last loss   ' + (diag.last.reason || diag.last.state).slice(0,32) : ''), 60, 438, 18, C.text, 'left');
    cv.text('Return to standard Comfort. If still paused, switch output off and on while parked.', 60, 468, 18, C.sub, 'left');
    return;
  }
  if (test) cv.text('TAKEOVER TEST    ' + test, W - 60, 406, 17, C.amber, 'right', 'bold');
  if (diag) {
    const labels = ['', 'Sport', 'Sport Plus', 'Sport Individual', 'Comfort', 'Comfort Plus',
      'Comfort Individual', 'Eco Pro', 'Eco Pro Plus', 'Eco Pro Individual', 'Adaptive'];
    const mode = raw => /^[1-9]$|^10$/.test(raw) ? raw + ' (' + labels[raw] + ')' : raw.slice(0, 26);
    const detail = event => [event.state, event.holder, event.reason].filter(Boolean).join(' / ');
    const last = diag.last;
    cv.text('M-TRACK DIAGNOSTICS     |     CONTEND ' + (st.engine.panelContend ? 'ON' : 'OFF'), 60, 406, 17, C.blue, 'left', 'bold');
    cv.text('BMW mode   ' + mode(diag.mode) + '      |      Panel   ' + detail(diag).slice(0, 36) +
      '      |      Panel losses   ' + diag.losses, 60, 438, 18, C.text, 'left');
    cv.text(last ? 'Last loss   ' + mode(last.mode) + '      |      ' + detail(last).slice(0, 85)
      : 'No panel losses reported. Changing Contend starts a new count.', 60, 468, 18, C.sub, 'left');
    return;
  }
  if (display) {
    const steering = st.activeThemeId === 'alpine-gt-3d' || st.activeThemeId === 'pacific-gt-3d' ? '     |     Road steering  ' + display.sensitivity + '%' : '';
    cv.text(st.engine.panelContend === false ? 'DISPLAY SETTINGS     |     CONTEND OFF' : 'DISPLAY SETTINGS', 60, 406, 17, C.blue, 'left', 'bold');
    cv.text('Show in drive modes     ' + display.label + steering, 60, 438, 18, C.text, 'left');
    cv.text(test ? 'Park only. Use M-Track diagnostics to see the panel holder. If flicker starts, turn cluster output off.' :
      filtered ? 'Factory cluster active. Cluster 3D will return automatically in a selected drive mode.'
      : 'Adjust these options in Settings while parked. Turn My Cluster OFF before turning Cluster 3D ON.', 60, 468, 18, C.sub, 'left');
    return;
  }
  cv.text('ARCHITECTURE & SAFETY', 60, 406, 17, C.blue, 'left', 'bold');
  cv.text('The active theme uses ' + (mem.meshLayers === 0 ? 'baked light with no meshes'
    : mem.meshParts + ' parts in ' + (mem.meshLayers || 1) + ' mesh pass' + (mem.meshLayers > 1 ? 'es' : '')) + ', ' + mem.layers + ' layers and ' + fmtMb(mem.rendererBytes) + ' of renderer memory' + (mem.compact ? ', with lighter textures beside other cluster apps.' : '.'), 60, 438, 18, C.text, 'left');
  cv.text('Use the Themes & Repos tabs to install community 3D themes from GitHub. Turn My Cluster OFF before turning Cluster 3D ON.', 60, 468, 18, C.sub, 'left');
}

function drawThemesTab(cv, st, hits) {
  const local = st.themes || [];
  const remote = st.availableThemes || (st.remoteThemes || []).filter(r => !local.some(t => !t._bundled && t.id === r.id));
  const online = !!st.online;
  const items = online ? remote : local;
  const pages = Math.max(1, Math.ceil(items.length / 3));
  const page = Math.max(0, Math.min(pages - 1, st.themePage || 0));
  const idOf = t => (t.repo || t._source || '') + '/' + t.id;
  const source = t => t._bundled ? 'Built-in' : (online ? t.repo : t._source || 'Installed');
  const color = online ? C.amber : C.blue;
  const cut = (s, n) => s.length > n ? s.slice(0, n - 3) + '...' : s;
  const keyOf = t => gallery.previewKey(t, online, st.preview);
  const drawImage = (t, slot, x, y, w, h) => {
    cv.rrect(x, y, w, h, 8, '#060911');
    const key = keyOf(t);
    if (key && cv.picture && cv.picture(key, slot, x, y, w, h)) {
      if (slot !== 3) hits.push({ x, y, w, h, action:'previewTheme', payload:idOf(t) });
      return true;
    }
    cv.text('Preview unavailable', x + w / 2, y + h / 2 + 6, 19, C.sub, 'center');
    return false;
  };
  const action = (t, x, y, width) => {
    if (!online && t.id === st.activeThemeId) {
      cv.rrect(x, y, width, 44, 10, '#123829');
      cv.text('ACTIVE', x + width / 2, y + 29, 18, C.green, 'center', 'bold');
    } else {
      btn(cv, hits, x, y, width, 44, online ? 'INSTALL' : 'APPLY', color, '#060C14',
          online ? 'installRemote' : 'applyTheme', online ? t : t.id);
    }
  };
  const selected = st.expanded && items.find(t => idOf(t) === st.expanded);
  if (selected) {
    const t = selected;
    cv.rrect(36, 82, 992, 360, 16, C.card);
    drawImage(t, 3, 52, 100, 960, 323);
    cv.rrect(1046, 82, 518, 360, 16, C.card);
    cv.text((online ? 'ONLINE' : t._bundled ? 'BUILT-IN' : 'INSTALLED') + '    /    v' + t.version,
      1074, 123, 17, color, 'left', 'bold');
    cv.text(cut(t.name || t.id, 30), 1074, 169, 27, C.text, 'left', 'bold');
    const lines = [];
    (t.description || '').split(/\s+/).forEach(word => {
      const last = lines.length - 1;
      if (last < 0 || lines[last].length + word.length >= 46) lines.push(word);
      else lines[last] += ' ' + word;
    });
    lines.slice(0,4).forEach((s,i) => cv.text(cut(s,46),1074,207+i*26,18,C.sub,'left'));
    cv.text(cut(source(t),45),1074,342,18,C.sub,'left');
    action(t,1074,374,462);
    btn(cv,hits,36,458,210,44,'Back to themes',C.cardHi,C.text,'previewTheme',null);
    cv.text(cut(st.note && /failed|Stop the car/.test(st.note) ? st.note : 'Preview only. Your cluster is unchanged.',96),1564,488,18,C.sub,'right');
    return;
  }

  btn(cv,hits,36,76,180,40,'In car  ·  ' + local.length,online ? C.card : C.cardHi,online ? C.sub : C.blue,'themeGroup',false);
  btn(cv,hits,226,76,180,40,'Online  ·  ' + remote.length,online ? C.cardHi : C.card,online ? C.amber : C.sub,'themeGroup',true);
  cv.text(cut(st.engine.renderError || st.note || 'Swipe to browse  ·  Select an image to preview',88),1564,103,18,st.engine.renderError ? C.amber : C.sub,'right');

  if (!items.length) {
    cv.text('No online themes available',800,258,30,C.text,'center','bold');
    cv.text('Refresh the catalog while parked or check the Repos tab.',800,302,21,C.sub,'center');
  }
  items.slice(page*3,page*3+3).forEach((t,i) => {
    const x = 36 + i * 518;
    cv.rrect(x,132,492,307,16,C.card);
    const hasImage = drawImage(t,i,x+18,148,456,153);
    cv.text(cut(t.name || t.id,32),x+18,334,23,C.text,'left','bold');
    cv.text('v' + t.version,x+474,333,16,C.sub,'right');
    cv.text(cut(source(t),48),x+18,362,17,online ? C.amber : C.sub,'left');
    if (hasImage) btn(cv,hits,x+18,379,148,44,'Preview',C.cardHi,C.text,'previewTheme',idOf(t));
    if (!online && !t._bundled) btn(cv,hits,x+178,379,92,44,'DEL','#3A1D24','#FF7B85','deleteTheme',t.id);
    action(t,x+286,379,188);
  });
  if (page > 0) btn(cv,hits,36,458,156,44,'< Prev Page',C.cardHi,C.text,'themePagePrev');
  cv.text((page+1) + '  /  ' + pages,250,487,19,C.sub,'center','bold');
  if (page+1 < pages) btn(cv,hits,308,458,156,44,'Next Page >',C.cardHi,C.text,'themePageNext');
  btn(cv,hits,1340,458,224,44,'Refresh Repos',C.cardHi,C.blue,'refreshRepos');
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

  const pages = Math.max(1, Math.ceil(repos.length / 5));
  const page = Math.max(0, Math.min(pages - 1, st.repoPage || 0));
  repos.slice(page * 5, page * 5 + 5).forEach((r, i) => {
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
  if (pages > 1) {
    if (page) btn(cv,hits,1000,464,180,42,'Previous',C.cardHi,C.text,'repoPage',-1);
    cv.text((page+1)+' / '+pages,1260,492,19,C.sub,'center');
    if (page+1 < pages) btn(cv,hits,1340,464,224,42,'Next',C.cardHi,C.text,'repoPage',1);
  } else cv.text('Enter a GitHub repository as owner/repo', 560, H - 28, 17, C.sub, 'left');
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
    picture: (key, slot, x, y, w, h) => gallery.picture(surface, key, slot, x, y, w, h),
    rrect: (x, y, w, h, r, color) => surface.roundRect(x, y, w, h, r, color),
    text: (s, x, y, size, color, align, weight) => surface.text(s, x, y, size, color, {
      align: align, literal: true, font: size >= 50 ? 'num' : weight === 'bold' ? 'bold' : 'label'
    }),
  } : surface;
  cv.clear(C.bg);
  const hits = [];
  if (surface.chrome) surface.chrome.tabs = { tabs: tabsFor(st.engine.monitoring), sel: st.tab, badges: [] };
  drawHeader(cv, st, hits, !!surface.chrome);
  if (st.tab === 1) drawThemesTab(cv, st, hits);
  else if (st.tab === 2) drawReposTab(cv, st, hits);
  else if (st.tab === PERFORMANCE && st.engine.monitoring && st.engine.performance) drawPerformance(cv, st);
  else drawCockpitTab(cv, st);
  return { hits: hits };
}

module.exports = { drawPage, TABS, PERFORMANCE, tabsFor, W, H };
