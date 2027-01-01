'use strict';
const { options, layout, drawRows, FILTERS, W } = require('./hud');
const { C, text, button, panel } = require('./look');
const { distance } = require('./words');

function move(world, index) {
  const now = world.now(), speed = world.carKmh(now);
  if (speed !== null && speed !== 0) return;
  const cfg = options(world.setting), bound = n => Math.min(100, Math.max(0, n));
  if (index < 2) world.save('hudX', bound(cfg.x + (index ? 5 : -5)));
  else if (index < 4) world.save('hudY', bound(cfg.y + (index === 3 ? 5 : -5)));
  else { world.save('hudX', 100); world.save('hudY', 5); }
  if (speed === 0 && cfg.enabled) world.guideUntil = now + 8000;
}

function drawHud(cv, a, world, now) {
  world.hudPageAt = now;
  const cfg = options(world.setting), speed = world.carKmh(now);
  const moving = speed !== null && speed !== 0;
  const x = a.x + 18, y = a.y + Math.floor((a.h - 454) / 2);
  const w = Math.floor((a.w - 56) * 0.46), right = x + w + 20, rw = a.w - w - 56;
  const col = (w - 52) / 2, mid = right + rw / 2;
  panel(cv, x, y, w, 454);
  panel(cv, right, y, rw, 454);
  text(cv, 'HUD alerts', x + 22, y + 40, 30, C.text, { font: 'bold' });
  const status = cfg.enabled ? (world.hudDisplay && world.hudDisplay.status || 'Starting') : 'Off';
  text(cv, status, x + w - 20, y + 38, 21, cfg.enabled ? C.good : C.dim, { align: 'right', width: w - 220 });
  const toggle = (key, label, on, i, top) => button(cv, x + 20 + i * (col + 12), y + top, col, 52,
    label + (on ? '   ON' : '   OFF'), () => world.save(key, !on), key, { on, size: 23, colour: on ? '#87dcff' : C.dim });
  toggle('hudEnabled', 'HUD list', cfg.enabled, 0, 55);
  toggle('background', 'Start with car', cfg.background, 1, 55);
  const speak = world.setting('hudSpeech') === true, voice = world.voice;
  toggle('hudSpeech', 'Speak alerts', speak, 0, 113);
  const test = speak && cfg.enabled && voice && speed === 0 && !world.demo;
  button(cv, x + 32 + col, y + 113, col, 52, 'Test voice', () => voice.test(world),
    'testVoice', { off: !test, size: 23 });
  const hint = !speak ? 'Start with car keeps alerts active in the background.' :
    voice && voice.status || (!cfg.enabled ? 'Enable HUD list for spoken alerts.' :
      cfg.background ? 'Voice follows the HUD list in the background.' : 'Enable Start with car for background speech.');
  text(cv, hint, x + 22, y + 187, 20, C.dim, { width: w - 44 });
  FILTERS.forEach((k, i) => toggle(k, ['Police', 'Accidents', 'Hazards', 'Traffic'][i], cfg.filters[i], i % 2, 198 + Math.floor(i / 2) * 58));
  toggle('hudArea', 'In the area', cfg.area, 0, 314);
  const ranges = [1, 3, 5, 10];
  button(cv, x + 32 + col, y + 314, col, 52, 'Range   ' + cfg.range + ' ' + cfg.units,
    () => world.save('hudRange', ranges[(ranges.indexOf(cfg.range) + 1) % ranges.length]), 'hudRange');
  text(cv, 'Max alerts', x + 22, y + 412, 24, C.text);
  const bw = (w - 210) / 3;
  [1, 2, 3].forEach(n => button(cv, x + 170 + (bw + 10) * (n - 1), y + 374, bw, 58, String(n),
    () => world.save('hudRows', n), 'rows' + n, { main: cfg.rows === n }));

  text(cv, 'HUD position', right + 22, y + 40, 30, C.text, { font: 'bold' });
  const gap = world.hudDisplay && world.hudDisplay.lastGap;
  text(cv, gap ? 'Last gap  ·  ' + gap + '     /     Sample layout' : 'Sample layout',
    right + rw - 22, y + 38, 21, C.dim, { align: 'right', width: rw - 245 });
  const b = layout('hud:800x480', cfg), k = (rw - 48) / 560;
  const top = y + 66, left = right + 24;
  cv.roundRect(left - 5, top - 8, rw - 38, 220, 16, '#060b11');
  // Display just the usable portion of the glass. The real HUD receives no sample alerts.
  const px = left + (b.x - 120) * k, py = top + (b.y - 120) * (204 - b.h * k) / (240 - b.h);
  const sample = ['police', 'accident', 'hazard', 'jam'].filter((_, i) => cfg.filters[i]).slice(0, cfg.rows);
  text(cv, '0', mid, top + 96, 50, '#34414e', { align: 'center' });
  text(cv, cfg.units === 'mi' ? 'MPH' : 'km/h', mid, top + 126, 19, '#475666', { align: 'center' });
  cv.strokeRoundRect(px, py, W * k, b.h * k, 7, 1.5, '#43769d');
  drawRows(cv, sample.map((kind, i) => ({ kind, range: distance([90, 420, 890][i], cfg.units),
    where: cfg.area && i === sample.length - 1 ? 'Area' : 'Ahead' })), px, py, k);
  const space = (rw - 80) / 5;
  ['Left', 'Right', 'Up', 'Down', 'Reset'].forEach((label, i) => button(cv, right + 20 + i * (space + 10), y + 290, space, 58,
    label, () => move(world, i), 'move' + i, { off: moving, size: 23 }));
  const guide = world.guideUntil > now;
  button(cv, right + 20, y + 365, 242, 62, guide ? 'Hide guide' : 'Locate on HUD', () => {
    if (world.carKmh(world.now()) === 0) world.guideUntil = guide ? 0 : world.now() + 8000;
  }, 'locate', { off: speed !== 0 || !cfg.enabled, size: 23 });
  text(cv, moving ? 'Park to adjust the position.' : speed === null ? 'Waiting for a speed reading.' :
    'The guide appears for 8 seconds.', right + 282, y + 390, 21, C.text, { width: rw - 300 });
  text(cv, 'Keep BMW warnings and speed clear.', right + 282, y + 419, 20, C.dim, { width: rw - 300 });
}
module.exports = { drawHud, move };
