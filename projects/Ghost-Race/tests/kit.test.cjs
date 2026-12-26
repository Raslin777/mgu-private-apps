'use strict';
// The whole app from its start file on, inside the kit's own display: full screen with the head unit's renderer (a stand-in
// that takes the pictures and sends fingers and the controller), and drawn by the app itself without one.
const test = require('node:test');
const assert = require('node:assert');
const { headUnit, HERE, sleep } = require('./fake-head-unit.cjs');
const skip = !HERE && 'the app kit is not here (tools/build.py fetches it)';
const troubles = unit => unit.log.lines.filter(l => /^(warn|error)/.test(l) && !/renderd: (connection|write|read)/.test(l));

test('a first start by finger: the notice, the driver page, all pages, the settings', { skip }, async () => {
  const hu = await headUnit();
  try {
    assert.ok(hu.display.own(), 'the kit runs the screen');
    assert.strictEqual(hu.display.tabInfo.sel, 0);
    await sleep(200); await hu.press('safe');
    assert.ok(await hu.until(() => hu.display.tabInfo.sel === 6), 'on to the driver page');
    const p = hu.seen.place, bottom = (720 - p.oy) / p.scale;
    await sleep(200);
    hu.display.pageTargets.forEach(k => assert.ok(k.y >= (80 - p.oy) / p.scale && k.y + k.h <= bottom + 1, k.key + ' is on the screen'));
    for (const name of ['k1.0', 'k1.1', 'k0.0']) await hu.press(name);
    await hu.press('main'); await sleep(300);        // no internet here: it says so
    assert.strictEqual(hu.world.store.data.name, null);
    for (const i of [0, 1, 2, 3, 4, 5, 6, 0]) { await hu.tab(i); assert.strictEqual(hu.display.tabInfo.sel, i); await sleep(150); }
    await hu.tab(7); assert.ok(hu.display.sheet && hu.display.sheet.settings, 'the kit\'s settings'); await hu.tab(0);
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});

test('the head unit is asked for its serial number once, after the notice', { skip }, async () => {
  const hu = await headUnit({ serial: '4711008152' });
  try {
    await sleep(300); assert.strictEqual(hu.asked.length, 0);
    await hu.press('safe'); assert.ok(await hu.until(() => /^[0-9a-f]{64}$/.test(hu.world.unit)), 'the number is there');
    await sleep(400); assert.deepStrictEqual(hu.asked, [[0x63, 0x22, 0xF1, 0x8C]]); assert.ok(!hu.log.lines.join().includes('4711008152') && !hu.log.lines.join().includes(hu.world.unit));
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});

test('a simulated race: pictures keep coming, small and quick; the list scrolls; the controller works', { skip }, async () => {
  const hu = await headUnit({ settings: { simulate: true } });
  try {
    await sleep(200); await hu.press('safe'); await hu.tab(2); await sleep(300);
    const list = () => hu.display.pageTargets.map(t => t.key + ' ' + t.y).join(), before = list();
    await hu.drag(700, 450, 160); await sleep(300); assert.notStrictEqual(list(), before, 'a finger scrolls the list');
    const car = hu.display.pageTargets.filter(t => /^r:s\d+$/.test(t.key) && t.h > 60)[0]; await hu.press(car.key);
    assert.ok(await hu.until(() => hu.display.tabInfo.sel === 0 && hu.world.rival), 'the car is the rival');
    hu.world.setCourse('roll');
    assert.ok(await hu.until(() => hu.world.race.state === 'run', 8000), 'it races');
    const from = hu.seen.frames; hu.spent.length = 0; await sleep(2000);
    const each = hu.spent.filter(v => v > 0.3).sort((a, b) => a - b), middle = each[each.length >> 1];
    assert.ok(hu.seen.frames - from > 40, 'pictures in 2 s: ' + (hu.seen.frames - from));
    assert.ok(hu.seen.most < 200000, 'the largest picture: ' + hu.seen.most); assert.ok(middle < 12, middle + ' ms a picture');
    assert.deepStrictEqual(hu.display.tabInfo.badges.map(b => b.text), ['SIMULATED']);
    await hu.tab(1); await hu.turn(1); assert.ok(await hu.until(() => hu.display.pageTargets.some(t => t.key === 'new')), 'the race nights show'); await hu.tab(4); await hu.turn(1); for (let i = 0; i < 6; i++) await hu.turn(1); assert.ok(/^tgt:/.test(hu.display.focusKey || ''), 'the controller is on the page: ' + hu.display.focusKey);
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});

test('without the renderer: the app draws, the bar\'s buttons steer', { skip }, async () => {
  const hu = await headUnit({ software: true });
  try {
    assert.ok(await hu.until(() => hu.soft.images > 1, 5000), 'pictures');
    const click = async (id) => { hu.ctx.ui.comp(id).emit('action'); await sleep(300); };
    await click('BTN_FIVE'); assert.strictEqual(hu.world.store.data.safe, true);
    await click('BTN_PAGE'); await click('BTN_TWO'); await click('BTN_FOUR');
    assert.deepStrictEqual(troubles(hu), []);
  } finally { await hu.end(); }
});
