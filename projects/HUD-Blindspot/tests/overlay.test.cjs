'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const { Overlay } = require('../apps/hud_blindspot/overlay');
const { icon, lightIcon, layout } = require('../apps/hud_blindspot/artwork');
const log = { info() {}, warn() {} };
class Client extends EventEmitter {
    constructor() { super(); this.ready = false; this.targets = 'map:1088x480,hud:800x480'; this.layers = new Map(); this.calls = []; this.next = 1; }
    connect() { this.calls.push(['connect']); }
    close() { this.closed = true; this.layers.clear(); }
    image(opts) { const ref = this.next++; this.layers.set(ref, opts); this.calls.push(['image', opts]); return ref; }
    pixels(ref, rect, pixels) { assert.equal(pixels.length, 64 * 64 * 4); this.calls.push(['pixels', ref]); }
    set(ref, opts) { Object.assign(this.layers.get(ref), opts); this.calls.push(['set', ref, opts]); }
    drop(ref) { this.layers.delete(ref); this.calls.push(['drop', ref]); }
}
const settings = { enabled: true, size: 'small', opacity: '65', height: '50' };
const warning = (left, right) => ({ valid: true, active: true, left, right });
function fixture() {
    let count = 0; const client = new Client(); const overlay = new Overlay(() => { count++; return client; }, log);
    overlay.update(warning(0, 0), settings, 0); client.ready = true; client.emit('ready');
    return { client, overlay, count: () => count };
}
test('disabled never connects; enabling creates only small transparent HUD overlays without exclusivity or contention', () => {
    let calls = 0; const off = new Overlay(() => { calls++; return new Client(); }, log);
    off.update(warning(1, 1), { enabled: false }, 0); assert.equal(calls, 0);
    const f = fixture(); f.overlay.update(warning(1, 1), settings, 0);
    assert.equal(f.client.layers.size, 2);
    const layers = [...f.client.layers.values()];
    for (const l of layers) {
        assert.equal(l.target, 'hud'); assert.equal(l.klass, 'overlay'); assert.equal(l.exclusive, false);
        assert.equal(l.contend, false); assert.equal(l.prewarm, false); assert.equal(l.opacity, 0.65);
        assert.equal(l.w, 40); assert.equal(l.h, 40); assert.equal(l.visible, true);
    }
    assert.ok(layers[0].x < 200 && layers[1].x > 550);
    f.overlay.update(warning(1, 1), { enabled: false }, 0);
    assert.equal(f.client.layers.size, 0); assert.equal(f.client.closed, true); assert.equal(f.overlay.client, null);
});
test('clear sides keep faint outlines, steady warnings upload nothing and urgent warnings blink filled/outline at 2 Hz', () => {
    const f = fixture(); f.overlay.update(warning(1, 2), settings, 0);
    const before = f.client.calls.length; f.overlay.update(warning(1, 2), settings, 100);
    assert.equal(f.client.calls.length, before);
    f.overlay.update(warning(1, 2), settings, 250);
    assert.equal(f.client.layers.get(f.overlay.layers.left).visible, true);
    assert.equal(f.client.layers.get(f.overlay.layers.right).visible, true);
    assert.equal(f.client.layers.get(f.overlay.layers.right).opacity, 0.65 * 0.22);
    f.overlay.update(warning(0, 2), settings, 500); assert.equal(f.client.layers.size, 2);
    assert.equal(f.client.layers.get(f.overlay.layers.right).opacity, 0.65);
    assert.equal(f.client.layers.get(f.overlay.layers.left).opacity, 0.65 * 0.22);
    f.overlay.update(warning(0, 0), settings, 500); assert.equal(f.client.layers.size, 2);
    assert.ok([...f.client.layers.values()].every(l => l.opacity === 0.65 * 0.22));
});
test('stale data removes fills; unsupported HUD, disconnect and mapping guard clear cached layers', () => {
    const f = fixture(); f.overlay.update(warning(1, 0), settings, 0);
    f.overlay.update({ valid: false, active: false, left: 1, right: 2 }, settings, 0); assert.equal(f.client.layers.size, 2);
    assert.ok([...f.client.layers.values()].every(l => l.opacity === 0.65 * 0.22));
    f.overlay.update(warning(1, 0), settings, 0); f.client.ready = false; f.client.emit('disconnected');
    assert.equal(f.client.layers.size, 0); assert.deepEqual(f.overlay.layers, {});
    f.client.ready = true; f.client.emit('ready');
    f.overlay.update({ valid: false }, settings, 0); assert.equal(f.client.layers.size, 2);
    assert.ok([...f.client.layers.values()].every(l => l.opacity === 0.65 * 0.22));
    f.client.targets = 'map:1088x480'; f.overlay.update(warning(1, 0), settings, 0);
    assert.match(f.overlay.target, /not supported/); assert.equal(f.client.layers.size, 0);
    f.client.targets = 'hud:800x480'; f.overlay.update(warning(1, 0), settings, 0);
    f.client.emit('target', 'hud', 'disabled', '', '', false, true);
    f.overlay.update(warning(1, 0), settings, 0);
    assert.equal(f.client.layers.size, 0); assert.match(f.overlay.target, /guard/);
    assert.ok(!f.client.calls.some(c => /guard.reset/.test(String(c))));
});
test('artwork has fully transparent edges, mirrored geometry and no opaque background', () => {
    const left = icon('left', false), right = icon('right', false); let ink = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const at = (y * 64 + x) * 4, mirrored = (y * 64 + 63 - x) * 4;
        assert.equal(left[at + 3], right[mirrored + 3]);
        if (left[at + 3]) ink++;
        if (!x || !y || x === 63 || y === 63) assert.equal(left[at + 3], 0);
    }
    assert.ok(ink > 300 && ink < 1500);
    const active = icon('left', true);
    assert.ok(active.filter((v, i) => i % 4 === 3 && v > 0).length > ink);
    assert.equal(layout('hud:353x203', {}).size, 24);
    assert.equal(layout('map:800x480', {}), null);
    assert.equal(layout('hud:8000x480', {}), null);
});
const red = { valid: true, colour: 'red' }, green = { valid: true, colour: 'green' };
test('the traffic light is a third layer right beside the left indicator, only while a red or green light is known and its setting is on', () => {
    const f = fixture();
    f.overlay.update(warning(0, 0), settings, 0, null); assert.equal(f.client.layers.size, 2, 'nothing without a light');
    f.overlay.update(warning(0, 0), settings, 0, { valid: false, colour: '' }); assert.equal(f.client.layers.size, 2, 'no outline, no placeholder');
    f.overlay.update(warning(0, 0), settings, 0, { valid: false, colour: 'red' }); assert.equal(f.client.layers.size, 2, 'a colour that is not valid is not shown');
    f.overlay.update(warning(0, 0), settings, 0, red);
    assert.equal(f.client.layers.size, 3);
    let l = f.client.layers.get(f.overlay.layers.light), left = f.client.layers.get(f.overlay.layers.left);
    assert.equal(l.target, 'hud'); assert.equal(l.klass, 'overlay'); assert.equal(l.exclusive, false); assert.equal(l.contend, false); assert.equal(l.prewarm, false);
    assert.equal(l.visible, true); assert.equal(l.opacity, 0.65, 'at the full chosen opacity');
    assert.deepEqual([l.x, l.y, l.w, l.h], [left.x + 40 + 2, left.y, 40, 40], 'the indicator\'s size and height, right beside it, towards the middle');
    assert.ok(l.x + l.w < 400, 'on the left half');
    // nothing is sent again while nothing changes
    const before = f.client.calls.length; f.overlay.update(warning(0, 0), settings, 100, red); assert.equal(f.client.calls.length, before);
    // green: the same layer with the other picture
    f.overlay.update(warning(0, 0), settings, 200, green);
    assert.equal(f.client.layers.size, 3); assert.deepEqual(f.client.calls.slice(-2).map(c => c[0]), ['pixels', 'set']);
    // the light goes, or its colour is not one of the two: hidden
    f.overlay.update(warning(0, 0), settings, 300, { valid: false, colour: '' }); assert.equal(f.client.layers.get(f.overlay.layers.light).visible, false);
    f.overlay.update(warning(0, 0), settings, 400, { valid: true, colour: 'yellow' }); assert.equal(f.client.layers.get(f.overlay.layers.light).visible, false);
    f.overlay.update(warning(0, 0), settings, 500, red); assert.equal(f.client.layers.get(f.overlay.layers.light).visible, true);
    // switched off in the settings: its layer is removed, the indicators stay as they are
    f.overlay.update(warning(1, 0), Object.assign({}, settings, { trafficLight: false }), 600, red);
    assert.equal(f.client.layers.size, 2); assert.equal(f.overlay.layers.light, undefined);
    assert.equal(f.client.layers.get(f.overlay.layers.left).opacity, 0.65);
    f.overlay.update(warning(1, 0), Object.assign({}, settings, { trafficLight: true }), 700, red); assert.equal(f.client.layers.size, 3);
    // it moves with the left indicator
    f.overlay.update(warning(1, 0), Object.assign({}, settings, { positions: { left: { x: 6, y: -4 }, right: { x: 0, y: 0 } } }), 800, red);
    l = f.client.layers.get(f.overlay.layers.light); left = f.client.layers.get(f.overlay.layers.left);
    assert.equal(f.client.layers.size, 3); assert.deepEqual([l.x, l.y], [left.x + 42, left.y]); assert.equal(left.x, 144 + 48);
    // the app disabled: everything goes
    f.overlay.update(warning(1, 0), { enabled: false }, 900, red); assert.equal(f.client.layers.size, 0);
});
test('a refused traffic light layer does not take the blind-spot indicators away', () => {
    const f = fixture(); f.overlay.update(warning(1, 0), settings, 0, red); assert.equal(f.client.layers.size, 3);
    f.client.emit('refused', 'image', f.overlay.layers.light, 'too many layers');
    assert.equal(f.client.layers.size, 2); assert.equal(f.overlay.blocked, false); assert.match(f.overlay.lightRefused, /refused: too many layers/);
    f.overlay.update(warning(1, 0), settings, 100, red);
    assert.equal(f.client.layers.size, 2, 'not asked for again'); assert.equal(f.client.layers.get(f.overlay.layers.left).opacity, 0.65);
    // one of the indicators refused still stops the overlay, as before
    f.client.emit('refused', 'image', f.overlay.layers.left, 'no'); assert.equal(f.client.layers.size, 0); assert.equal(f.overlay.blocked, true);
    // a renderer that hands out no layer for the light
    const g = fixture(), image = g.client.image.bind(g.client); let made = 0;
    g.client.image = opts => (++made > 2 ? 0 : image(opts));
    g.overlay.update(warning(0, 1), settings, 0, green);
    assert.equal(g.client.layers.size, 2); assert.equal(g.overlay.blocked, false); assert.match(g.overlay.lightRefused, /refused/);
});
test('the traffic light artwork: a signal head with the top lamp red or the bottom lamp green, on a transparent square', () => {
    const count = (px, test, from, to) => { let n = 0; for (let y = from; y < to; y++) for (let x = 0; x < 64; x++) { const i = (y * 64 + x) * 4; if (px[i + 3] > 200 && test(px[i], px[i + 1], px[i + 2])) n++; } return n; };
    const isRed = (r, g, b) => r > 200 && g < 120 && b < 120, isGreen = (r, g, b) => g > 180 && r < 120;
    const r = lightIcon('red'), g = lightIcon('green');
    assert.equal(r.length, 64 * 64 * 4); assert.equal(g.length, 64 * 64 * 4);
    for (const px of [r, g]) for (let k = 0; k < 64; k++) for (const i of [k, 63 * 64 + k, k * 64, k * 64 + 63]) assert.equal(px[i * 4 + 3], 0, 'transparent edges');
    assert.ok(count(r, isRed, 0, 24) > 100, 'red lamp at the top: ' + count(r, isRed, 0, 24)); assert.equal(count(r, isRed, 24, 64), 0); assert.equal(count(r, isGreen, 0, 64), 0);
    assert.ok(count(g, isGreen, 40, 64) > 100, 'green lamp at the bottom: ' + count(g, isGreen, 40, 64)); assert.equal(count(g, isGreen, 0, 40), 0); assert.equal(count(g, isRed, 0, 64), 0);
    const ink = px => px.filter((v, i) => i % 4 === 3 && v > 0).length;
    assert.ok(ink(r) > 500 && ink(r) < 1600, 'no filled background: ' + ink(r)); assert.ok(Math.abs(ink(r) - ink(g)) <= 4);
    // its place: beside the left indicator towards the middle; on its other side where the indicator stands at the middle
    assert.deepEqual([layout('hud:800x480', {}).light, layout('hud:800x480', {}).lightY], [186, 220]);
    assert.equal(layout('hud:353x203', {}).light, 21 + 24 + 1);
    const pushed = layout('hud:800x480', { positions: { left: { x: 100, y: 0 } } });
    assert.deepEqual([pushed.left, pushed.light], [356, 314]);
});
module.exports = { Client };
