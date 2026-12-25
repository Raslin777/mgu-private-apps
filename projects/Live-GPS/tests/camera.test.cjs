'use strict';
// How the map is seen: from the ground to the picture and back, and the zoom that goes with the speed.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const app = path.join(__dirname, '..', 'apps', 'live_gps');
const { Camera, STEPS, BEHIND, autoStep } = require(path.join(app, 'camera'));

const FULL = { x: 11, y: 25, w: 1577, h: 545 }, SMALL = { x: 0, y: 38, w: 1600, h: 482 };
const MODES = ['tilt', 'flat', 'north'], RAD = Math.PI / 180;
const car = (e, n, degrees) => ({ at: [e, n], sin: Math.sin(degrees * RAD), cos: Math.cos(degrees * RAD) });
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, what + ': ' + a + ' is not ' + b);
function each(run) {
  MODES.forEach(mode => [FULL, SMALL].forEach(area => STEPS.forEach((k) => {
    run(new Camera().set(mode, k, area), mode, area, k);
  })));
}

test('the car stands at one place of the picture, at its own size, wherever it is and however it is turned', () => {
  each((cam, mode, area) => {
    [[0, 0, 0], [-4210.5, 9120.25, 200], [55, -7, 359]].forEach((p) => {
      cam.place(car(p[0], p[1], p[2]));
      assert.ok(cam.to(p[0], p[1]));
      near(cam.x, area.x + area.w / 2, 1e-6, mode);
      near(cam.y, area.y + area.h * (mode === 'north' ? 0.5 : 0.78), 1e-6, mode);
      near(cam.w, 1, 1e-9, mode);
    });
  });
});

test('what lies ahead is up in the picture, what lies to the right is right; in the third view north is up', () => {
  const cam = new Camera().set('tilt', 0.9, FULL).place(car(100, 100, 90));       // it drives east
  assert.ok(cam.to(200, 100));
  near(cam.x, cam.cx, 1e-6, 'ahead'); assert.ok(cam.y < cam.cy && cam.w < 1);
  assert.ok(cam.to(100, 50));
  assert.ok(cam.x > cam.cx); near(cam.y, cam.cy, 1e-6, 'to the right');
  assert.ok(cam.to(50, 100)); assert.ok(cam.y > cam.cy && cam.w > 1, 'behind the car, nearer to the camera');
  cam.set('flat', 0.9, FULL);
  assert.ok(cam.to(200, 100));
  near(cam.x, cam.cx, 1e-6, 'flat'); near(cam.y, cam.cy - 90, 1e-6, 'flat'); assert.strictEqual(cam.w, 1);
  cam.set('north', 0.9, FULL);
  assert.ok(cam.to(100, 200));
  near(cam.x, cam.cx, 1e-6, 'north'); near(cam.y, cam.cy - 90, 1e-6, 'north');
  assert.ok(cam.to(200, 100));
  near(cam.x, cam.cx + 90, 1e-6, 'east'); near(cam.y, cam.cy, 1e-6, 'east');
});

test('back() finds the place that to() has drawn', () => {
  each((cam, mode, area, k) => {
    cam.place(car(-812, 377, 127));
    for (let x = area.x; x <= area.x + area.w; x += 197) {
      for (let y = area.y; y <= area.y + area.h; y += 68) {
        const at = cam.back(x, y);
        assert.ok(cam.to(at[0], at[1]), mode + ' ' + k + ': ' + x + ', ' + y + ' is no place');
        near(cam.x, x, 1e-6, mode + ' ' + k); near(cam.y, y, 1e-6, mode + ' ' + k);
      }
    }
  });
  const cam = new Camera().set('tilt', 0.9, FULL).place(car(0, 0, 0)), first = cam.back(20, 60);
  assert.notStrictEqual(cam.back(20, 60), first, 'each answer is its own');
});

test('back() stays on the ground above the horizon', () => {
  const cam = new Camera().set('tilt', 0.9, FULL).place(car(0, 0, 0));
  [-100, -1000, -1e6].forEach((y) => {
    const at = cam.back(800, y);
    assert.ok(isFinite(at[0]) && isFinite(at[1]) && at[1] > 0, 'at ' + y);
  });
});

test('straight stays straight, and the size grows evenly down the picture', () => {
  const cam = new Camera().set('tilt', 0.55, FULL).place(car(10, 20, 33)), a = [400, 900], b = [-300, 700], seen = [];
  for (let i = 0; i <= 4; i++) {
    assert.ok(cam.to(a[0] + (b[0] - a[0]) * i / 4, a[1] + (b[1] - a[1]) * i / 4));
    seen.push([cam.x, cam.y, cam.w]);
  }
  const first = seen[0], last = seen[4];
  seen.slice(1, 4).forEach((p) => {
    const part = (p[0] - first[0]) / (last[0] - first[0]);
    near(p[1], first[1] + (last[1] - first[1]) * part, 1e-6, 'the line');
    near(p[2], first[2] + (last[2] - first[2]) * part, 1e-9, 'the size');
  });
});

test('what is behind the camera is not in the picture', () => {
  const cam = new Camera().set('tilt', 2.2, FULL).place(car(0, 0, 0)), edge = (BEHIND - 1) / cam.q;
  assert.ok(cam.to(0, edge + 0.01));
  assert.ok(!cam.to(0, edge - 0.01)); assert.strictEqual(cam.w, 0);
  assert.ok(!cam.to(500, -1e6));
  cam.set('flat', 2.2, FULL);
  assert.ok(cam.to(0, -1e6), 'from straight above there is nothing behind');
});

test('reach() goes to the furthest corner', () => {
  each((cam, mode, area, k) => {
    cam.place(car(7, -3, 77));
    let far = 0;
    for (let i = 0; i < 4; i++) {
      const at = cam.back(i & 1 ? area.x + area.w : area.x, i & 2 ? area.y + area.h : area.y);
      far = Math.max(far, Math.hypot(at[0] - 7, at[1] + 3));
    }
    near(cam.reach(), far, 1e-6, mode + ' ' + k);
    for (let x = area.x; x <= area.x + area.w; x += 157) {
      for (let y = area.y; y <= area.y + area.h; y += 53) {
        const at = cam.back(x, y);
        assert.ok(Math.hypot(at[0] - 7, at[1] + 3) <= cam.reach() + 1e-6);
      }
    }
  });
});

test('nonsense changes nothing', () => {
  const cam = new Camera().set('tilt', 0.9, FULL).place(car(5, 6, 90)), was = JSON.stringify(cam);
  [NaN, 0, -1, undefined, null, '2', Infinity].forEach((k) => {
    cam.set('tilt', k, FULL);
    assert.strictEqual(JSON.stringify(cam), was, 'zoom ' + k);
  });
  [null, undefined, {}, { x: 1, y: 2, w: 0, h: 5 }, { x: NaN, y: 0, w: 5, h: 5 }].forEach((area) => {
    cam.set('tilt', 0.9, area);
    assert.strictEqual(JSON.stringify(cam), was);
  });
  [null, undefined, {}, { at: null }, { at: [NaN, 1] }, { at: [1] }, { at: ['1', 2] }].forEach((c) => {
    cam.place(c);
    assert.strictEqual(JSON.stringify(cam), was);
  });
  cam.set('sideways', 0.9, FULL);
  assert.strictEqual(cam.mode, 'tilt');
  assert.ok(!cam.to(NaN, 5)); assert.ok(!cam.to(5, undefined)); assert.ok(!cam.to(Infinity, 5));
});

test('without a direction the last one stays, and before there is any, north is up', () => {
  const cam = new Camera().set('tilt', 0.9, FULL).place({ at: [0, 0] });
  assert.deepStrictEqual([cam.sin, cam.cos], [0, 1]);
  cam.place(car(0, 0, 90));
  near(cam.sin, 1, 1e-9, 'east');
  [{}, { sin: NaN, cos: 1 }, { sin: 0, cos: 0 }, { sin: null, cos: null }].forEach((d) => {
    cam.place(Object.assign({ at: [3, 3] }, d));
    near(cam.sin, 1, 1e-9, 'still east');
    assert.strictEqual(cam.e, 3);
  });
  cam.place({ at: [0, 0], sin: 5, cos: 0 });
  near(cam.sin, 1, 1e-9, 'a direction of any length');
  cam.set('north', 0.9, FULL);
  assert.deepStrictEqual([cam.sin, cam.cos], [0, 1]);
  cam.set('flat', 0.9, FULL);
  near(cam.sin, 1, 1e-9, 'back again');
});

test('a camera that is not set up yet still answers', () => {
  const cam = new Camera();
  assert.strictEqual(cam.placed, false);
  assert.ok(cam.to(0, 0) && isFinite(cam.x) && isFinite(cam.y) && cam.reach() > 0);
  assert.strictEqual(cam.place(car(1, 2, 3)).placed, true);
});

test('the zoom goes out with the speed, one step at a time, and does not flutter', () => {
  let step = autoStep(0, 0);
  assert.strictEqual(step, 0);
  let changes = 0;
  for (let v = 0; v <= 200; v++) {
    const s = autoStep(v, step);
    assert.ok(s >= step && s <= step + 1);
    if (s !== step) changes++;
    step = s;
  }
  assert.strictEqual(step, STEPS.length - 2); assert.strictEqual(changes, STEPS.length - 2);
  for (let v = 200; v >= 0; v--) { const s = autoStep(v, step); assert.ok(s <= step && s >= step - 1); step = s; }
  assert.strictEqual(step, 0);
  // at every speed a wobble of some km/h changes the step once at most
  for (let v = 0; v <= 160; v++) {
    let at = autoStep(v, 0), flips = 0;
    for (let i = 0; i < 40; i++) { const s = autoStep(v + (i & 1 ? 6 : -6), at); if (s !== at) flips++; at = s; }
    assert.ok(flips <= 1, 'at ' + v + ' km/h: ' + flips);
  }
});

test('the zoom by speed takes anything', () => {
  [undefined, null, NaN, -5, '', 'fast', {}].forEach(v => assert.strictEqual(autoStep(v, 0), 0));
  [undefined, null, NaN, -1, 99, 2.6, 'x'].forEach((before) => {
    const s = autoStep(60, before);
    assert.ok(Number.isInteger(s) && s >= 0 && s < STEPS.length, String(before) + ' gives ' + s);
  });
  assert.strictEqual(autoStep(500, 0), STEPS.length - 2);
  assert.strictEqual(autoStep(0, 5), 0);
});
