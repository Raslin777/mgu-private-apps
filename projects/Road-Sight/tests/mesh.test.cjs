'use strict';
// The rounded models and the three ways their triangles reach a screen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mesh = require('../apps/road_sight/mesh');
const drive = require('../apps/road_sight/drive');
const scene = require('../apps/road_sight/scene');
const view = require('../apps/road_sight/view');
const { Steady } = require('../apps/road_sight/steady');
const { simulatedDrive } = require('../tools/preview.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const KINDS = ['car', 'van', 'bus', 'truck', 'bike', 'cyclist', 'pedestrian'];
const paint = [170, 177, 188], glass = [26, 34, 44];
const where = (x, y, more) => Object.assign({ x: x, y: y, yaw: 0, len: 4.6, wid: 1.85, hgt: 1.45, brake: 0, flash: '' }, more);

test('every kind of road user has a closed, well-formed model, finer when it is large in the picture', () => {
    for (const kind of KINDS) for (const fine of [false, true]) {
        const m = mesh.modelOf(kind, fine);
        assert.ok(m.tris >= 300 && m.tris <= 1600, kind + ': ' + m.tris + ' triangles');
        assert.equal(m.t.length, m.tris * 3); assert.equal(m.m.length, m.tris); assert.equal(m.q.length, m.tris); assert.equal(m.p.length, m.n * 3);
        for (const i of m.t) assert.ok(i < m.n, kind + ': a triangle names a corner that is not there');
        for (const v of m.p) assert.ok(isFinite(v) && Math.abs(v) <= 1.06, kind + ': a corner outside the model\'s box: ' + v);
        for (let i = 0; i < m.n; i++) assert.ok(isFinite(m.nm[i * 3]) && isFinite(m.nm[i * 3 + 1]) && isFinite(m.nm[i * 3 + 2]));
        for (const q of m.q) assert.ok(q < m.parts);
        assert.equal(mesh.modelOf(kind, fine), m, 'made once and kept');
    }
    assert.ok(mesh.modelOf('car', true).tris > mesh.modelOf('car', false).tris);
    assert.equal(mesh.modelOf('truck', true).parts, 3, 'a lorry is a frame, a box and a cab');
    // a car has paint, glass, tyres and all four lamps
    const made = new Set(mesh.modelOf('car', true).m);
    ['paint', 'glass', 'tyre', 'tailL', 'tailR', 'headL', 'headR', 'rim'].forEach(name => assert.ok(made.has(mesh.MAT[name]), name));
});

test('a model seen from behind shows its rear: tail lamps, not head lamps; turned round, the other way', () => {
    const lamps = yaw => {
        const cv = stubCanvas(), red = [255, 52, 40], white = [255, 244, 214];
        const drawn = mesh.drawModel(cv, mesh.modelOf('car', true), where(20, 0, { yaw: yaw, brake: 1 }), drive.project, [-21, 0, 5.4], mesh.paints(paint, glass, { brake: 1, flash: '' }, false), [0, 0, 0, 0]);
        assert.ok(drawn > 300 && drawn < mesh.modelOf('car', true).tris, 'the far side is left out: ' + drawn);
        const has = c => cv.colours.some(h => Math.abs(parseInt(h.slice(1, 3), 16) - c[0]) < 3 && Math.abs(parseInt(h.slice(3, 5), 16) - c[1]) < 3 && Math.abs(parseInt(h.slice(5, 7), 16) - c[2]) < 3);
        return [has(red), has(white)];
    };
    assert.deepEqual(lamps(0), [true, false]);
    assert.deepEqual(lamps(Math.PI), [false, true]);
    // an indicator takes its side's lamp while it is lit
    const cv = stubCanvas();
    mesh.drawModel(cv, mesh.modelOf('car', false), where(20, 0), drive.project, [-21, 0, 5.4], mesh.paints(paint, glass, { brake: 0, flash: 'left' }, true), [0, 0, 0, 0]);
    assert.ok(cv.colours.some(h => /^#ffab1f/.test(h)), 'amber');
    // one behind the viewpoint is left out whole
    assert.equal(mesh.drawModel(stubCanvas(), mesh.modelOf('car', false), where(-40, 0), drive.project, [-21, 0, 5.4], mesh.paints(paint, glass, {}, false), [0, 0, 0, 0]), 0);
});

test('triangles go to the head unit\'s renderer as its triangle command, one colour for each corner', () => {
    // a stand-in for the app kit's recording surface: the same members the kit's Recorder has
    const words = new ArrayBuffer(4096), rec = { u: new Uint32Array(words), f: new Float32Array(words), n: 3, grown: 0, _grow(k) { this.grown += k; } };
    const xy = new Float32Array([10, 20, 30, 20, 20, 40, 1, 2, 3, 4, 5, 6]), col = new Uint32Array([0xff0000ff, 0x00ff00ff, 0x0000ff80, 0x11223344, 0x55667788, 0x99aabbcc]);
    mesh.triangles(rec, 2, xy, col);
    assert.equal(rec.grown, 20); assert.equal(rec.n, 3 + 20);
    assert.equal(rec.u[3], mesh.OP_TRIS); assert.equal(rec.u[4], 2);
    assert.deepEqual([rec.f[5], rec.f[6], rec.u[7], rec.f[8], rec.f[9], rec.u[10]], [10, 20, 0xff0000ff, 30, 20, 0x00ff00ff]);
    assert.deepEqual([rec.f[20], rec.f[21], rec.u[22]], [5, 6, 0x99aabbcc]);
    mesh.triangles(rec, 0, xy, col); assert.equal(rec.n, 23, 'nothing for no triangles');
    // the command's number is the kit's own, where the kit is at hand
    const kit = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime', 'record.js');
    if (fs.existsSync(kit)) {
        const record = require(kit), real = new record.Recorder(64, 64);
        assert.equal(record.OP.TRIS, mesh.OP_TRIS);
        real.clear('#000000'); const before = real.words().length;
        mesh.triangles(real, 2, xy, col);
        assert.equal(real.words().length, before + 20, 'the kit\'s recorder takes them');
        record.play(real.words(), new (require(path.join(path.dirname(kit), 'canvas.js')).Canvas)(64, 64));   // and plays them back without error
    }
});

test('on a pixel canvas the three corner colours are blended across the triangle; elsewhere each triangle is one flat colour', () => {
    const cv = { w: 40, h: 40, d: new Uint8Array(40 * 40 * 4) };
    for (let i = 0; i < cv.d.length; i += 4) { cv.d[i] = 10; cv.d[i + 1] = 10; cv.d[i + 2] = 10; cv.d[i + 3] = 255; }
    mesh.triangles(cv, 1, new Float32Array([2, 2, 38, 2, 2, 38]), new Uint32Array([0xff0000ff, 0x00ff00ff, 0x0000ffff]));
    const at = (x, y) => Array.from(cv.d.slice((y * 40 + x) * 4, (y * 40 + x) * 4 + 3));
    assert.ok(at(3, 3)[0] > 220 && at(3, 3)[1] < 30, 'red at the first corner'); assert.ok(at(35, 3)[1] > 200, 'green at the second'); assert.ok(at(3, 35)[2] > 200, 'blue at the third');
    const mid = at(14, 14);
    assert.ok(mid[0] > 60 && mid[1] > 60 && mid[2] > 60 && mid[0] < 130, 'a blend in the middle: ' + mid);
    assert.deepEqual(at(36, 36), [10, 10, 10], 'nothing outside the triangle');
    // half-clear corners let the background through
    mesh.triangles(cv, 1, new Float32Array([20, 30, 38, 30, 38, 39]), new Uint32Array([0xffffff80, 0xffffff80, 0xffffff80]));
    assert.ok(Math.abs(at(34, 33)[0] - 133) < 4);
    const stub = stubCanvas();
    mesh.triangles(stub, 1, new Float32Array([2, 2, 38, 2, 2, 38]), new Uint32Array([0xff0000ff, 0x00ff00ff, 0x0000ffff]));
    assert.deepEqual(stub.calls, [['quad', 2, 2, 38, 2, 2, 38, 2, 38]]); assert.equal(stub.colours[0], '#555555ff');
});

test('the drive view with rounded models: the same road and texts, many small triangles, a soft shadow under each vehicle', async () => {
    const data = await simulatedDrive(), steady = new Steady(), smooth = stubCanvas(), light = stubCanvas();
    [4868, 4934].forEach(at => steady.update(scene.build(data.snapshot), at));
    view.draw(light, { snapshot: data.snapshot, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: data.trail, steady: steady, details: false, smooth: false });
    view.draw(smooth, { snapshot: data.snapshot, liveOnly: false, page: 0, scroll: 0, now: 5066, trail: data.trail, steady: steady, details: false, smooth: true });
    const texts = cv => cv.texts.map(t => t.text).sort();
    assert.deepEqual(texts(smooth), texts(light), 'nothing but the vehicles changes');
    const quads = cv => cv.calls.filter(c => c[0] === 'quad').length;
    assert.ok(quads(light) < 600, 'light models: ' + quads(light)); assert.ok(quads(smooth) > 3000, 'rounded models: ' + quads(smooth));
    // a shadow's rim is clear: triangles whose mean colour is a third of the dark middle
    assert.ok(smooth.colours.some(c => /^#000000[2-4][0-9a-f]$/.test(c)), 'soft shadows');
    // drawn straight onto pixels it gives a picture too (what the previews do)
    const { Canvas } = fs.existsSync(path.join(__dirname, '..', '.cache', 'idrive-kit')) ? require('../.cache/idrive-kit/kit/runtime/canvas') : { Canvas: null };
    if (Canvas) {
        const cv = new Canvas(1600, 520);
        drive.drawDrive(cv, scene.build(data.snapshot), Object.assign(steady.update(scene.build(data.snapshot), 5132), { whole: () => 28 }), 5132, true);
        const px = (x, z) => { const q = drive.project(x, 0, z); return cv.d[(Math.round(q[1]) * 1600 + Math.round(q[0])) * 4]; };
        assert.ok(px(-2.45, 1.46) > 150, 'the own car\'s roof is light: ' + px(-2.45, 1.46));
        assert.ok(px(-3.55, 1.1) < 110, 'its rear window is dark: ' + px(-3.55, 1.1));
    }
});
