'use strict';
// The whole app, from its start file on, inside the kit's own display: full screen with the head unit's renderer (a
// stand-in that takes the pictures and sends fingers and the controller), and drawn by the app itself without one.
const test = require('node:test');
const assert = require('node:assert');
const { headUnit, HERE, sleep, msg } = require('./fake-head-unit.cjs');

const skip = !HERE && 'the app kit is not here (tools/build.py fetches it)';
const troubles = unit => unit.log.lines.filter(l => /^(warn|error)/.test(l) && !/renderd: (connection|write|read)/.test(l));

test('starts on the key page, takes a key by finger, and goes round its pages', { skip }, async () => {
  const hu = await headUnit();
  try {
    assert.ok(hu.display.own(), 'the kit runs the screen');
    assert.strictEqual(hu.display.tabInfo.sel, 3);
    assert.strictEqual(hu.display.buttons().length, 0, 'no bar under the page');
    // the page reaches down to the screen's edge, and the visible part is what main.js takes it for
    const p = hu.seen.place, top = (80 - p.oy) / p.scale, bottom = (720 - p.oy) / p.scale, left = (84 - p.ox) / p.scale;
    const keys = hu.display.pageTargets;
    keys.forEach((k) => assert.ok(k.y >= top && k.y + k.h <= bottom && k.x >= left && k.x + k.w <= (1920 - p.ox) / p.scale, k.key));
    assert.ok(Math.max(...keys.map(k => k.y + k.h)) > bottom - 60, 'the keys use the room down to the edge');
    for (const name of ['k0.0', 'k1.0', 'k2.0', 'capitals', 'k1.1', 'k0.8', 'k1.2', 'k3.1', 'k0.4']) await hu.press(name);
    assert.strictEqual(hu.world.keys.get(), '');
    await hu.press('main');
    assert.ok(await hu.until(() => hu.world.keys.get() !== ''), 'saved');
    assert.strictEqual(hu.world.keys.get().length, 8);
    assert.ok(!hu.log.lines.some(l => l.indexOf(hu.world.keys.get()) >= 0), 'the key is not in the log');
    for (const i of [0, 1, 2, 3, 0]) { await hu.tab(i); assert.strictEqual(hu.display.tabInfo.sel, i); }
    await hu.tab(4);
    assert.strictEqual(hu.display.tabInfo.tabs[4], 'HUD');
    assert.strictEqual(hu.ctx.settings.get('hudSpeech'), false);
    await hu.press('hudSpeech');
    assert.strictEqual(hu.ctx.settings.get('hudSpeech'), true);
    await hu.press('hudSpeech');
    await hu.press('hudPolice');
    assert.strictEqual(hu.ctx.settings.get('hudPolice'), false);
    await hu.tab(5);
    assert.ok(hu.display.sheet && hu.display.sheet.settings, 'the kit\'s settings');
    await hu.tab(0);
    assert.ok(!hu.display.sheet);
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});

test('the simulated drive: map, alerts, controller', { skip }, async () => {
  const hu = await headUnit({ settings: { simulate: true } });
  try {
    await hu.tab(0);
    await sleep(2500);
    const from = hu.seen.frames;
    hu.spent.length = 0;
    await sleep(3000);
    const each = hu.spent.filter(v => v > 0.3).sort((a, b) => a - b), middle = each[each.length >> 1];
    assert.ok(hu.seen.frames - from > 60, 'pictures in 3 s: ' + (hu.seen.frames - from));
    assert.ok(hu.seen.most < 900000, 'the largest picture: ' + hu.seen.most + ' bytes');
    assert.ok(middle < 12, 'a picture takes ' + middle.toFixed(1) + ' ms on this PC');
    assert.deepStrictEqual(hu.display.tabInfo.badges.map(b => b.text), ['SIMULATED']);
    // the controller: from the tabs onto the page, round it, and a press
    await hu.turn(1);
    for (let i = 0; i < 9; i++) await hu.turn(1);
    assert.ok(/^tgt:/.test(hu.display.focusKey || ''), 'the controller is on the page: ' + hu.display.focusKey);
    await hu.click();
    await hu.push('N'); await hu.push('S');
    await hu.tab(1);
    await sleep(300);
    assert.ok(hu.display.pageTargets.length > 2, 'the list');
    const list = () => hu.display.pageTargets.map(t => t.key + ' ' + t.y).join(), before = list();
    await hu.drag(700, 420, 160);
    await sleep(200);
    assert.notStrictEqual(list(), before, 'a finger moves the list');
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});

test('while the renderer takes no pictures none are made: they would fill the app\'s memory', { skip }, async () => {
  const hu = await headUnit({ settings: { simulate: true } });
  try {
    await hu.tab(0);
    await sleep(500);
    let made = 0;
    const image = hu.ctx.ui.image, during = async (ms) => { const from = made; await sleep(ms); return made - from; };
    hu.ctx.ui.image = (...a) => { made++; return image(...a); };
    assert.ok(await during(700) > 5);
    const wire = hu.display.gpu.sock;
    hu.seen.sock.pause();
    await sleep(50);
    wire.write(msg(99, Buffer.alloc(5 << 20)));            // (as if that many pictures were waiting)
    await sleep(50);
    assert.ok(wire.bufferSize > 4 << 20, wire.bufferSize + ' bytes wait');
    assert.strictEqual(await during(700), 0);
    hu.world.zoomBy(1);
    assert.strictEqual(await during(300), 0, 'nor for a press');
    hu.seen.sock.resume();
    assert.ok(await hu.until(() => wire.bufferSize < 1 << 20), 'the renderer goes on');
    assert.ok(await during(700) > 5, 'and so does the app');
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});

test('without the renderer the app draws its picture itself', { skip }, async () => {
  const hu = await headUnit({ software: true, settings: { simulate: true } });
  try {
    await sleep(3500);
    assert.strictEqual(hu.display.own(), false);
    assert.ok(hu.soft.images > 3, hu.soft.images + ' pictures');
    assert.strictEqual(hu.names.BTN_ONE, 'Zoom in');
    for (let i = 0; i < 4; i++) {
      for (const b of ['BTN_ONE', 'BTN_TWO', 'BTN_THREE', 'BTN_FOUR', 'BTN_FIVE']) { hu.ctx.ui.comp(b).emit('action', {}); await sleep(30); }
      hu.ctx.ui.comp('BTN_PAGE').emit('action', {});
      await sleep(500);
    }
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});

test('the controller keeps a place when what it was on goes away', { skip }, async () => {
  const hu = await headUnit({ settings: { simulate: true } });
  const keys = () => (hu.display.pageTargets || []).map(t => 'tgt:' + t.key), on = () => String(hu.display.focusKey);
  const seek = async (what) => { for (let i = 0; i < 40 && !what.test(on()); i++) await hu.turn(1); assert.ok(what.test(on()), 'not reached: ' + what + ', it is on ' + on()); };
  try {
    assert.ok(await hu.until(() => keys().indexOf('tgt:stop') >= 0), 'the simulated drive has a trip');
    await seek(/^tgt:stop$/);
    await hu.click();
    assert.ok(await hu.until(() => keys().indexOf('tgt:stop') < 0), 'the trip is over');
    await sleep(100);
    assert.ok(keys().indexOf(on()) >= 0, 'the controller is on ' + on());
    await hu.push('W');
    assert.ok(hu.ctx.ui.isVisible('MAIN'), 'a push to the left closed the app');
    // a row of the list opens the map: another page, so the controller waits on its tab
    await hu.tab(1);
    await sleep(200);
    await seek(/^tgt:alert:/);
    await hu.click();
    assert.ok(await hu.until(() => on() === 'tab:0'), 'the controller is on ' + on());
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});

test('off the screen the app draws and asks for nothing', { skip }, async () => {
  const hu = await headUnit({ settings: { simulate: true } });
  try {
    await hu.tab(0);
    hu.setVisible('MAIN', false);
    await sleep(700);
    const n = hu.seen.frames;
    await sleep(1200);
    assert.ok(hu.seen.frames - n <= 1, hu.seen.frames - n + ' pictures while hidden');
    hu.setVisible('MAIN', true);
    assert.ok(await hu.until(() => hu.seen.frames > n + 5), 'and it comes back');
  } finally { await hu.end(); }
});
