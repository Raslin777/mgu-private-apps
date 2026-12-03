'use strict';
// The vehicle models in three dimensions (bodies from 0.9.6) and the three ways their triangles reach a screen.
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

test('every kind of road user has a well-formed model in three levels of detail, finer the larger it is in the picture', () => {
    for (const kind of KINDS) for (const fine of [0, 1, 2]) {
        const m = mesh.modelOf(kind, fine);
        assert.ok(m.tris >= 300 && m.tris <= 4000, kind + ' at ' + fine + ': ' + m.tris + ' triangles');
        assert.equal(m.t.length, m.tris * 3); assert.equal(m.m.length, m.tris); assert.equal(m.q.length, m.tris); assert.equal(m.p.length, m.n * 3);
        assert.equal(m.ao.length, m.n); assert.equal(m.edges.length % 4, 0);
        for (const i of m.t) assert.ok(i < m.n, kind + ': a triangle names a corner that is not there');
        // (a mirror stands out beyond the body's width)
        for (const v of m.p) assert.ok(isFinite(v) && Math.abs(v) <= 1.1, kind + ': a corner outside the model\'s box: ' + v);
        for (let i = 0; i < m.n; i++) assert.ok(isFinite(m.nm[i * 3]) && isFinite(m.nm[i * 3 + 1]) && isFinite(m.nm[i * 3 + 2]) && m.ao[i] > 0 && m.ao[i] <= 1);
        // every triangle is in a layer, every layer in a group of the model, and what a layer floats on is a layer
        for (const q of m.q) assert.ok(q < m.layers.length);
        for (const l of m.layers) assert.ok(l.group < m.parts && l.floats < m.layers.length);
        // an edge names one or two triangles, and which of their sides it is
        for (let e = 0; e < m.edges.length; e += 4) assert.ok(m.edges[e] < m.tris && m.edges[e + 1] < 3 && m.edges[e + 2] < m.tris && m.edges[e + 3] < 3);
        assert.equal(mesh.modelOf(kind, fine), m, 'made once and kept');
    }
    assert.equal(mesh.modelOf('car', true), mesh.modelOf('car', 2)); assert.equal(mesh.modelOf('car', false), mesh.modelOf('car', 1)); assert.equal(mesh.modelOf('car'), mesh.modelOf('car', 1));
    for (const kind of ['car', 'van', 'bus', 'truck']) {
        const n = [0, 1, 2].map(fine => mesh.modelOf(kind, fine).tris);
        assert.ok(n[0] < n[1] && n[1] < n[2], kind + ': ' + n);
        assert.ok(n[0] < 900, kind + ' far off: ' + n[0]);
        // the same on its left as on its right: every corner has one across the middle
        const m = mesh.modelOf(kind, 1), key = (x, y, z) => Math.round(x * 500) + ',' + Math.round(y * 500) + ',' + Math.round(z * 500), all = new Set();
        for (let i = 0; i < m.n; i++) all.add(key(m.p[i * 3], m.p[i * 3 + 1], m.p[i * 3 + 2]));
        for (let i = 0; i < m.n; i++) assert.ok(all.has(key(m.p[i * 3], -m.p[i * 3 + 1], m.p[i * 3 + 2])), kind + ' is lopsided');
        // its lamps: two at the rear, two at the front, each pair across from one another, the rear ones behind the middle
        const lamps = mesh.lampsOf(kind);
        assert.equal(lamps.tail.length, 2); assert.equal(lamps.head.length, 2);
        assert.ok(lamps.tail[0][0] < -0.8 && lamps.head[0][0] > 0.8 && lamps.tail[0][1] > 0.3 && Math.abs(lamps.tail[0][1] + lamps.tail[1][1]) < 1e-9 && lamps.tail[0][2] > 0.1 && lamps.tail[0][2] < 0.75, kind);
    }
    assert.equal(mesh.modelOf('truck', true).parts, 3, 'a lorry is a frame, a box and a cab');
    assert.equal(mesh.modelOf('car', true).parts, 1);
    // a car has a painted body, panes, tyres and rims, all four lamps, dark trim and the inside of its wheel arches
    const made = new Set(mesh.modelOf('car', true).m);
    ['paint', 'glass', 'tyre', 'tailL', 'tailR', 'headL', 'headR', 'rim', 'trim', 'dark', 'bar'].forEach(name => assert.ok(made.has(mesh.MAT[name]), name));
    // its wheel arches are cut out of the body side: over an axle the body's lower edge is well above the sill
    const car = mesh.modelOf('car', 2), tub = car.layers.findIndex(l => l.rank === 2), low = (x, within) => {
        let z = 9;
        for (let k = 0; k < car.tris; k++) if (car.q[k] === tub) for (let e = 0; e < 3; e++) { const i = car.t[k * 3 + e] * 3; if (Math.abs(car.p[i] - x) < within && Math.abs(car.p[i + 1]) > 0.5) z = Math.min(z, car.p[i + 2]); }
        return z;
    };
    assert.ok(low(-0.6, 0.02) > 0.45 && low(0.6, 0.02) > 0.45, 'arches: ' + low(-0.6, 0.02) + ', ' + low(0.6, 0.02)); assert.ok(low(0, 0.1) < 0.15, 'the sill: ' + low(0, 0.1));
});

// a surface that takes triangles as the head unit's renderer does, and keeps their corners
function taker() {
    const got = [];
    return { got: got, triangles(count, xy, col) { for (let i = 0; i < count * 3; i++) got.push({ x: xy[i * 2], y: xy[i * 2 + 1], c: col[i] >>> 0 }); } };
}
// every material in a flat colour of its own, so that a corner tells what it is made of
function flat() {
    const names = Object.keys(mesh.MAT), colours = names.map((n, i) => [10 + mesh.MAT[n] * 18, 0, 0]);
    colours.glow = names.map(() => 1);
    return colours;
}
const madeOf = c => Object.keys(mesh.MAT).find(n => 10 + mesh.MAT[n] * 18 === c >>> 24);

test('a model is painted from the back to the front: what stands under the body first, lamps last', () => {
    for (const yaw of [0, 0.5, Math.PI, 2.4]) for (const fine of [1, 2]) {
        const cv = taker();
        mesh.drawModel(cv, mesh.modelOf('car', fine), where(14, 3.5, { yaw: yaw }), drive.project, [-21, 0, 5.4], flat(), [0, 0, 0, 0]);
        const at = name => cv.got.map((q, i) => (madeOf(q.c) === name ? i : -1)).filter(i => i >= 0), first = name => Math.min.apply(null, at(name)), last = name => Math.max.apply(null, at(name));
        assert.ok(last('dark') < first('paint'), 'the inside of an arch before the body');
        assert.ok(last('tyre') < first('paint') && last('rim') < first('paint'), 'the wheels before the body');
        assert.ok(first('glass') > first('paint'), 'the cabin after the body side');
        const lamp = yaw < 1 ? 'tailL' : yaw > 3 ? 'headR' : 'headL';
        assert.ok(first(lamp) > last('glass'), 'a lamp after the cabin: ' + lamp + ' at ' + yaw);
    }
    // a lorry: frame and wheels, then box and cab, whichever of the two is further away first
    const order = yaw => {
        const cv = taker();
        mesh.drawModel(cv, mesh.modelOf('truck', 1), where(30, 3.5, { yaw: yaw, len: 9, wid: 2.5, hgt: 3.4 }), drive.project, [-21, 0, 5.4], flat(), [0, 0, 0, 0]);
        const at = name => cv.got.map((q, i) => (madeOf(q.c) === name ? i : -1)).filter(i => i >= 0);
        return [Math.max.apply(null, at('tyre')), Math.min.apply(null, at('cargo')), Math.max.apply(null, at('cargo')), Math.min.apply(null, at('glass')), Math.max.apply(null, at('glass'))];
    };
    const away = order(0), towards = order(Math.PI);
    assert.ok(away[0] < away[1] && away[0] < away[3] && towards[0] < towards[1] && towards[0] < towards[3], 'the wheels first');
    assert.ok(away[4] < away[1], 'driving away, its cab is behind its box'); assert.ok(towards[2] < towards[3], 'coming towards the viewpoint, its box is behind its cab');
});

test('every outline has a see-through rim about a pixel wide, painted straight after the triangle it belongs to', () => {
    const cv = taker(), o = where(14, 3.5, { yaw: 0.3 });
    const n = mesh.drawModel(cv, mesh.modelOf('car', 2), o, drive.project, [-21, 0, 5.4], mesh.paints(paint, glass, o, false), [0, 0, 0, 0]);
    assert.equal(cv.got.length, n * 3);
    let rims = 0, wide = 0;
    for (let k = 0; k < n; k++) {
        const tri = cv.got.slice(k * 3, k * 3 + 3), clear = tri.filter(q => (q.c & 255) === 0), solid = tri.filter(q => (q.c & 255) === 255);
        assert.equal(clear.length + solid.length, 3, 'a corner is there or it is not');
        if (!clear.length) continue;
        rims++;
        assert.ok(solid.length >= 1, 'a rim hangs on the body');
        // a rim is two triangles: in each, a clear corner lies the rim's width from the corner of the edge it was pushed
        // out from (the other clear corner of the second triangle lies an edge's length away), and has the edge's colours
        let near = Infinity;
        for (const q of clear) for (const s of solid) near = Math.min(near, Math.sqrt((s.x - q.x) * (s.x - q.x) + (s.y - q.y) * (s.y - q.y)));
        wide = Math.max(wide, near);
        assert.ok(clear.some(q => solid.some(s => (s.c >>> 8) === (q.c >>> 8))), 'the colour of the edge');
    }
    assert.ok(rims > 150 && rims < n / 2, rims + ' of ' + n + ' triangles are rims'); assert.ok(wide > 0.8 && wide < 1.3, 'at most ' + wide + ' px wide');
    // one that is small in the picture has its outline softened, and not the borders of its panes and lamps
    const far = taker(), near = taker(), count = t => t.got.filter(q => (q.c & 255) === 0).length;
    mesh.drawModel(far, mesh.modelOf('car', 0), o, drive.project, [-21, 0, 5.4], mesh.paints(paint, glass, o, false), [0, 0, 0, 0]);
    mesh.drawModel(near, mesh.modelOf('car', 1), o, drive.project, [-21, 0, 5.4], mesh.paints(paint, glass, o, false), [0, 0, 0, 0]);
    assert.ok(count(far) > 60 && count(far) < count(near) / 2, count(far) + ' and ' + count(near));
    // nothing is softened where the model is see-through all over... except that its rims end in nothing all the same
    const ghost = taker();
    mesh.drawModel(ghost, mesh.modelOf('car', 1), o, drive.project, [-21, 0, 5.4], mesh.paints(paint, glass, o, false, true), [0, 0, 0, 0], 0.5);
    assert.ok(ghost.got.every(q => (q.c & 255) === 128 || (q.c & 255) === 0)); assert.equal(count(ghost), count(near));
});

test('a surface is lit by where it faces and by what it mirrors: light above, dark flanks, darker low down', () => {
    // the own car as the drive view shows it, in white, drawn onto pixels
    const { Canvas } = fs.existsSync(path.join(__dirname, '..', '.cache', 'idrive-kit')) ? require('../.cache/idrive-kit/kit/runtime/canvas') : { Canvas: null };
    const cv = taker(), o = where(0, 0, { len: 5, wid: 1.9, hgt: 1.46 }), white = [228, 232, 238];
    mesh.drawModel(cv, mesh.modelOf('car', 2), o, drive.project, [-21, 0, 5.4], mesh.paints(white, glass, o, false), [0, 0, 0, 0]);
    const light = q => ((q.c >>> 24) + ((q.c >>> 16) & 255) + ((q.c >>> 8) & 255)) / 3, all = cv.got.filter(q => (q.c & 255) === 255).map(light);
    assert.ok(Math.max.apply(null, all) > 225, 'something shines'); assert.ok(all.filter(v => v > 60 && v < 250).length > all.length / 3, 'and most of the body is neither dark nor burnt out');
    if (!Canvas) return;
    const px = new Canvas(1600, 520), at = (x, y, z) => { const q = drive.project(x * 2.5, y * 0.95, z * 1.46), i = (Math.round(q[1]) * 1600 + Math.round(q[0])) * 4; return (px.d[i] + px.d[i + 1] + px.d[i + 2]) / 3; };
    mesh.drawModel(px, mesh.modelOf('car', 2), o, drive.project, [-21, 0, 5.4], mesh.paints(white, glass, o, false), [0, 0, 0, 0]);
    const deck = at(-0.86, 0, 0.69), tail = at(-1, 0.3, 0.35), low = at(-1, 0.3, 0.24), pane = at(-0.6, 0, 0.84), roof = at(-0.2, 0, 1), rail = at(-0.2, 0.62, 0.95);
    assert.ok(deck > 170, 'the boot lid faces the sky: ' + deck); assert.ok(tail < deck - 40, 'the tail faces the viewpoint and is less lit: ' + tail);
    assert.ok(low < tail - 15, 'and darker towards the road: ' + low);
    assert.ok(pane < 70, 'the rear window is dark: ' + pane); assert.ok(roof < 90, 'so is the pane in the roof: ' + roof); assert.ok(rail > 150, 'the roof beside it is paint: ' + rail);
});

test('models are built simpler when a picture takes too long to make, and finer again only with care', async () => {
    const s = drive.pacing();
    assert.deepEqual([s.less, s.hold], [0, drive.PACE.hold]);
    drive.pace(s, 12, 3000); assert.equal(s.less, 0, 'time to spare');
    drive.pace(s, 30, 6000); assert.equal(s.less, 1, 'too slow: one step simpler');
    drive.pace(s, 5, 9000); assert.equal(s.less, 1, 'not finer again at once');
    drive.pace(s, 15, 6000 + drive.PACE.hold); assert.equal(s.less, 1, 'nor while there is little to spare');
    drive.pace(s, 5, 6000 + drive.PACE.hold); assert.equal(s.less, 0, 'finer after a minute with time to spare');
    drive.pace(s, 30, 70000); assert.deepEqual([s.less, s.hold], [1, drive.PACE.hold * 2], 'that was too much: the next try waits twice as long');
    drive.pace(s, 5, 70000 + drive.PACE.hold); assert.equal(s.less, 1);
    drive.pace(s, 40, 80000); drive.pace(s, 40, 83000); drive.pace(s, 40, 86000); assert.equal(s.less, 2, 'two steps at most');
    for (let i = 0; i < 12; i++) { s.raised = true; drive.pace(s, 40, 0); s.less = 1; }
    assert.equal(s.hold, drive.PACE.most);
    // the drive view takes the step: fewer triangles for the same picture
    const data = await simulatedDrive(), steady = new Steady(), built = scene.build(data.snapshot);
    [4868, 4934, 5000].forEach(at => steady.update(scene.build(data.snapshot), at));
    const seen = steady.update(built, 5066);
    const count = less => {
        const cv = stubCanvas(); let n = 0;
        cv.triangles = c => { n += c; };
        drive.drawDrive(cv, built, Object.assign({}, seen, { whole: () => 28, things: [], less: less }), 5066, true);
        return n;
    };
    const n = [count(0), count(1), count(2)];
    // (the second step saves less than the first: by then most models are the simplest there is)
    assert.ok(n[0] > n[1] * 1.2 && n[1] > n[2] * 1.05, 'triangles: ' + n);
});

test('a model seen from behind shows its rear: tail lamps, not head lamps; turned round, the other way', () => {
    const lamps = yaw => {
        const cv = stubCanvas(), red = [255, 52, 40], white = [255, 244, 214];
        const drawn = mesh.drawModel(cv, mesh.modelOf('car', true), where(20, 0, { yaw: yaw, brake: 1 }), drive.project, [-21, 0, 5.4], mesh.paints(paint, glass, { brake: 1, flash: '' }, false), [0, 0, 0, 0]);
        assert.ok(drawn > 800 && drawn < mesh.modelOf('car', true).tris, 'the far side is left out: ' + drawn);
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
        // the own car: 5 m long, its nose 0.6 m ahead of the zero point
        const px = (x, z) => { const q = drive.project(drive.EGO_NOSE - 2.5 + x * 2.5, 0, z * 1.46); return cv.d[(Math.round(q[1]) * 1600 + Math.round(q[0])) * 4]; };
        assert.ok(px(-0.86, 0.69) > 150, 'the own car\'s boot lid is light: ' + px(-0.86, 0.69));
        assert.ok(px(-0.6, 0.84) < 110, 'its rear window is dark: ' + px(-0.6, 0.84));
    }
});
