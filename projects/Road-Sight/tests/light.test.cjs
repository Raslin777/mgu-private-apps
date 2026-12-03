'use strict';
// The light of the drive view and the look of a road user drawn from memory (0.9.5): glows and shade that end in
// nothing, a see-through model without lamps, and a body shade that stays with a road user. Every value is invented.
// From 0.9.6 a model's outline ends in a rim that fades to nothing (tests/mesh.test.cjs), so a corner of a model is
// either as solid as the model or clear.
const test = require('node:test');
const assert = require('node:assert/strict');
const mesh = require('../apps/road_sight/mesh');
const drive = require('../apps/road_sight/drive');
const { Steady } = require('../apps/road_sight/steady');
const { stubCanvas } = require('../tools/stub-canvas.cjs');

// a surface that takes triangles as the head unit's renderer does, and keeps their corners
function taker() {
    const got = [];
    return { got: got, triangles(count, xy, col) { for (let i = 0; i < count * 3; i++) got.push({ x: xy[i * 2], y: xy[i * 2 + 1], c: col[i] >>> 0 }); } };
}
const alpha = c => c & 255, tone = c => c >>> 8;
const EYE = [-drive.CAM.back, 0, drive.CAM.up];

test('a model can be drawn see-through, and one drawn from memory has no lamps', () => {
    const o = { x: 10, y: 0, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, brake: 2, flash: 'left' }, paint = [170, 178, 189], glass = [20, 27, 36];
    const solid = taker(), ghost = taker();
    const n = mesh.drawModel(solid, mesh.modelOf('car', false), o, drive.project, EYE, mesh.paints(paint, glass, o, true), [0, 0, 0, 0]);
    assert.ok(n > 100, n + ' triangles'); assert.ok(solid.got.every(q => alpha(q.c) === 255 || alpha(q.c) === 0)); assert.ok(solid.got.filter(q => alpha(q.c) === 255).length > solid.got.length * 0.6);
    assert.ok(solid.got.some(q => q.c === 0xff3428ff), 'a brake lamp'); assert.ok(solid.got.some(q => q.c === 0xffab1fff), 'a turn signal');
    assert.equal(mesh.drawModel(ghost, mesh.modelOf('car', false), o, drive.project, EYE, mesh.paints(paint, glass, o, true, true), [0, 0, 0, 0], 0.5), n);
    assert.ok(ghost.got.every(q => alpha(q.c) === 128 || alpha(q.c) === 0), 'every corner half see-through, or clear at the outline');
    assert.equal(ghost.got.filter(q => alpha(q.c) === 0).length, solid.got.filter(q => alpha(q.c) === 0).length);
    assert.equal(ghost.got.some(q => tone(q.c) === 0xff3428 || tone(q.c) === 0xffab1f), false, 'no lamp is lit');
    const unlit = mesh.paints(paint, glass, o, true, true);
    [mesh.MAT.tailL, mesh.MAT.tailR, mesh.MAT.headL, mesh.MAT.headR].forEach(m => assert.deepEqual(unlit[m], [170 * 0.62, 178 * 0.62, 189 * 0.62]));
    // a surface is lit from above and by the sky all round: most of the body is neither dark nor burnt out
    const light = q => (q.c >>> 24) + ((q.c >>> 16) & 255) + ((q.c >>> 8) & 255), all = solid.got.map(light);
    assert.ok(Math.max.apply(null, all) > 3 * 150 && all.filter(v => v > 3 * 50 && v < 3 * 250).length > all.length / 2);
});

test('light has no edge: a glow, a ring on the road and the shade under a vehicle end in nothing', () => {
    const s = taker();
    assert.equal(mesh.spot(s, 100, 100, 40, 20, [255, 46, 36], 0.5), 42);
    // strongest in the middle, see-through at the rim, one colour throughout
    assert.equal(Math.max.apply(null, s.got.map(q => alpha(q.c))), 128);
    const rim = s.got.filter(q => Math.abs(Math.pow((q.x - 100) / 40, 2) + Math.pow((q.y - 100) / 20, 2) - 1) < 0.01);
    assert.ok(rim.length >= 28 && rim.every(q => alpha(q.c) === 0), rim.length + ' corners on the rim'); assert.ok(s.got.every(q => tone(q.c) === 0xff2e24));
    // a ring round a vehicle: brightest on the ring, faint inside it, nothing beyond it
    const h = taker(), o = { x: 30, y: 0, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5 };
    assert.equal(mesh.halo(h, o, drive.project, [53, 196, 154], 0.8), 120);
    assert.equal(Math.max.apply(null, h.got.map(q => alpha(q.c))), 204); assert.ok(h.got.some(q => alpha(q.c) === 0)); assert.ok(h.got.every(q => tone(q.c) === 0x35c49a));
    // longer along the road for one whose place is less sure
    const long = taker(), tall = t => Math.max.apply(null, t.got.map(q => q.y)) - Math.min.apply(null, t.got.map(q => q.y));
    mesh.halo(long, o, drive.project, [53, 196, 154], 0.8, 5);
    assert.ok(tall(long) > tall(h) * 1.5, tall(h) + ' -> ' + tall(long));
    // the shade: black, see-through at its rim; nothing at all where a part of it would be behind the viewpoint
    const sh = taker(), none = taker();
    mesh.shadow(sh, o, drive.project, 0.6); mesh.shadow(none, { x: -30, y: 0, yaw: 0, len: 4.5, wid: 1.85 }, drive.project, 0.6);
    assert.ok(sh.got.length === 252 && sh.got.every(q => tone(q.c) === 0) && sh.got.some(q => alpha(q.c) === 0) && sh.got.some(q => alpha(q.c) > 100));
    assert.equal(none.got.length, 0);
    assert.equal(mesh.pack([300, -4, 12.4], 2), 0xff000cff);
});

test('the drive view: a road user drawn from memory is see-through with a ring and no shadow or lamps; a road user keeps its shade', () => {
    const car = (id, x, y, more) => Object.assign({ id: id, kind: 'car', x: x, y: y, dist: x, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, tube: '', state: 'moving',
        oncoming: false, crossing: false, speed: 12, brake: 0, flash: '', sure: null }, more);
    const steady = new Steady();
    let n = 0;
    const feed = (from, frames, make) => {
        let out = null;
        for (let i = 0; i < frames; i++) {
            n++;
            out = steady.update(Object.assign({ lanes: [], camera: [], bmw: null, warned: [], lead: null, light: null, nav: null, beside: null, laneWidth: null }, make(i),
                { stamps: { camera: n, scene: n, lanes: n } }), from + i * 66);
        }
        return out;
    };
    feed(1000, 16, () => ({}));
    // a braking car in the next lane, passed: reported down to 5 m ahead, then left out of the camera's list
    const seen = feed(2056, 84, i => ({ camera: [car(5, 30 - i * 0.3, 3.5, { brake: 1 })] })), kept = feed(2056 + 84 * 66, 15, () => ({ camera: [] }));
    assert.equal(seen.users[0].held, 0); assert.ok(kept.users[0].held > 0 && kept.users[0].tag === seen.users[0].tag && kept.users[0].sure < 1);
    const surface = () => { const cv = stubCanvas(); cv.tris = []; cv.triangles = (count, xy, col) => { for (let i = 0; i < count * 3; i++) cv.tris.push(col[i] >>> 0); }; return cv; };
    const picture = { live: true, unit: 'mph', signs: [], car: { len: 5, wid: 1.9 } };
    const draw = (view, smooth) => { const cv = surface(); drive.drawDrive(cv, picture, Object.assign({}, view, { things: [], marks: false }), 5000, smooth); return cv; };
    const count = (cv, rgb) => cv.tris.filter(c => tone(c) === rgb).length;
    // with the renderer
    const a = draw(seen, true), b = draw(kept, true);
    assert.ok(count(a, 0) > count(b, 0) + 200, 'the reported one has a shade under it, the remembered one has none');
    assert.ok(count(a, 0xff2e24) > count(b, 0xff2e24), 'brake lamps glow on the reported one only');
    assert.equal(count(a, 0x86a5d2), 0); assert.ok(count(b, 0x86a5d2) >= 360, 'the remembered one stands in a faint ring');
    const cover = Math.round((0.34 + 0.3 * kept.users[0].sure) * 255);
    assert.ok(cover > 87 && cover < 163); assert.ok(b.tris.filter(c => alpha(c) === cover).length > 300, 'and is see-through');
    assert.equal(a.tris.filter(c => alpha(c) === cover && tone(c) !== 0).length < 30, true);
    // the road's far end stands in a glow, the picture is darker at its edges, and the car's own lane is lit: with the renderer only
    assert.ok(count(a, 0x4c7cc2) > 0 && count(a, 0x020409) === 18);
    // without it: the same road user fainter and without its shadow, in the shade its tag gives it
    const c = draw(seen, false), d = draw(kept, false), shade = drive.SHADES[seen.users[0].tag % drive.SHADES.length];
    assert.equal(c.tris.length + d.tris.length, 0, 'no triangle without the renderer');
    assert.equal(c.colours.filter(x => x === drive.P.shadow).length, 2); assert.equal(d.colours.filter(x => x === drive.P.shadow).length, 1);
    assert.ok(c.colours.indexOf(shade) >= 0, 'its own shade: ' + shade); assert.equal(d.colours.indexOf(shade), -1);
    assert.equal(new Set(drive.SHADES).size, drive.SHADES.length); assert.ok(drive.SHADES.length >= 5);
});
