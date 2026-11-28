'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const scene = require('../apps/road_sight/scene');
const view = require('../apps/road_sight/view');
const { SAMPLES, simulated } = require('../tools/preview.cjs');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const texts = cv => cv.texts.map(t => t.text);
// A snapshot holding just the given values: { 'Service|Member': value }, all of one age.
function snapshot(values, age) {
    const byService = {};
    Object.keys(values).forEach(key => {
        const [service, member] = key.split('|');
        (byService[service] = byService[service] || []).push({ name: member, kind: 'event', count: 1, age: age === undefined ? 40 : age, rate: 17, value: values[key] });
    });
    return Object.keys(byService).map(name => ({ name: name, iface: 'x.' + name, group: 'x', id: 1, members: byService[name], total: 1, seen: 1 }));
}
const copy = v => JSON.parse(JSON.stringify(v));

test('the picture is built from lanes, road users, signs and conditions', async () => {
    const m = scene.build(await simulated());
    assert.equal(m.live, true);
    assert.equal(m.lanes.length, 4); assert.equal(m.laneWidth, 3.5); assert.equal(m.visibility, 'REGULAR_ENVIRONMENT_CONDITIONS');
    assert.deepEqual(m.lanes.map(l => l.type), ['DASHED', 'DASHED', 'DOUBLE_LINE_UNCROSSABLE', 'SOLID']);
    assert.equal(m.lanes[2].colour, 'YELLOW');
    assert.equal(m.objects.length, 7, 'only the filled entries of the 20-entry lists');
    assert.deepEqual(m.objects.map(o => o.kind), ['car', 'truck', 'car', 'car', 'car', 'pedestrian', 'car']);
    assert.equal(m.lead.dist, 27.5, 'the nearest road user in the own lane, not the one 80 m away');
    assert.equal(m.lead.brake, 1); assert.equal(m.lead.state, 'moving'); assert.ok(Math.abs(m.lead.speed - 12.6) < 0.01);
    assert.equal(m.objects[2].flash, 'left'); assert.equal(m.objects[3].oncoming, true);
    assert.equal(m.signs.length, 2); assert.equal(m.unit, 'mph');
    assert.equal(scene.signText(m.signs[0]), 'limit 45 mph'); assert.equal(scene.signText(m.signs[1]), 'road works');
    assert.equal(m.signs[0].side, 'right'); assert.equal(m.signs[0].x, 33);
    assert.deepEqual([m.light.present, m.light.colour, m.light.status], [true, 2, 0]);
    assert.deepEqual([m.ahead.seen, m.ahead.gap, m.ahead.lamp], [true, 28, 'lights on']);
    assert.equal(m.weather, 'clear');
});

test('a lane line follows its two curve pieces without a jump', () => {
    const lane = copy(SAMPLES['LaneBoundaries|LaneBoundaries']);
    lane.laneBoundaryFront[0] = { existenceProbability: 1, modelQualifier: 'LANE_BOUNDARY_MODEL_AVAILABLE', pointSegment1: { x: 0, y: 1.45 },
        baseSegment1: { angle: 0.0478, curvature: -0.0006 }, parametersSegment1: { curvatureChange: 0.00001, validLength: 20.87 },
        parametersSegment2: { curvatureChange: -0.00002, validLength: 30 } };
    const line = scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })).lanes[0];
    assert.equal(scene.laneY(line, 0), 1.45);
    assert.ok(Math.abs(scene.laneY(line, 10) - (1.45 + 0.478 - 0.03 + 0.00001 * 1000 / 6)) < 1e-9, 'offset + heading + curvature + its change');
    assert.ok(Math.abs(scene.laneY(line, 20.87 - 1e-6) - scene.laneY(line, 20.87 + 1e-6)) < 1e-5, 'the pieces join');
    const slope = x => (scene.laneY(line, x + 1e-4) - scene.laneY(line, x - 1e-4)) / 2e-4;
    assert.ok(Math.abs(slope(20.8) - slope(20.94)) < 1e-3, 'and keep their direction where they join');
    assert.ok(Math.abs(line.end - 50.87) < 1e-9); assert.ok(line.start < 0, 'drawn from a little behind the car');
});

test('lane lines the camera does not have are left out', () => {
    const lane = copy(SAMPLES['LaneBoundaries|LaneBoundaries']);
    lane.laneBoundaryFront[0].modelQualifier = 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE';
    lane.laneBoundaryFront[1].existenceProbability = 0;
    lane.laneBoundaryFront[2].parametersSegment1.validLength = 0; lane.laneBoundaryFront[2].parametersSegment2.validLength = 0;
    lane.laneBoundaryFront[3].pointSegment1.y = 'far';
    lane.laneRecognitionFront.widthEgoLane = 0;
    const m = scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane }));
    assert.equal(m.lanes.length, 0); assert.equal(m.laneWidth, null); assert.equal(m.live, false);
});

test('a road user is placed by the corner or edge its position refers to', () => {
    const base = name => copy(SAMPLES['ObjectRecognitionFrontCamera2|' + name]);
    const pos = base('ObjectPosition'), rec = base('ObjectRecognition'), mov = base('ObjectMovement');
    pos.objectDimensionInfo[0].length = 4; pos.objectDimensionInfo[0].width = 2;
    const at = (reference, yaw) => {
        rec.objectRecognitionInfo[0].referencePoint = reference; mov.objectMovementInfo[0].yawAngle = yaw;
        return scene.build(snapshot({ 'ObjectRecognitionFrontCamera2|ObjectPosition': pos, 'ObjectRecognitionFrontCamera2|ObjectRecognition': rec,
            'ObjectRecognitionFrontCamera2|ObjectMovement': mov })).objects[0];
    };
    const near = (o, x, y) => assert.ok(Math.abs(o.x - x) < 1e-6 && Math.abs(o.y - y) < 1e-6, o.x + ', ' + o.y);
    near(at('MIDDLE_REAR', 0), 29.5, 0.1);                 // its tail is at 27.5 m, so its middle is 2 m further
    near(at('CORNER_REAR_LEFT', 0), 29.5, -0.9);           // the corner is on its left, so its middle is 1 m to the right
    near(at('MIDDLE_FRONT', Math.PI), 29.5, 0.1);          // oncoming: its nose points at us
    near(at('MIDDLE_SIDE_RIGHT', Math.PI / 2), 26.5, 0.1);        // heading left: its right side is the far side, so its middle is 1 m nearer
    assert.equal(at('SIGNAL_UNFILLED', 0).x, 27.5, 'without a reference the position is taken as the middle');
    assert.equal(at('MIDDLE_REAR', 0).dist, 27.5, 'the distance shown is the one the camera reports');
});

test('numbers in place of names are understood', () => {
    const pos = copy(SAMPLES['ObjectRecognitionFrontCamera2|ObjectPosition']);
    const rec = copy(SAMPLES['ObjectRecognitionFrontCamera2|ObjectRecognition']);
    rec.objectRecognitionInfo[0] = { statusMeasurement: 1, statusMovement: 4, classificationType: 4, drivingTubeMapping: 1, objectID: 9, referencePoint: 1 };
    rec.objectRecognitionInfo[1] = { statusMeasurement: 255, statusMovement: 255, classificationType: 255, objectID: 255 };
    const cam = copy(SAMPLES['ObjectRecognitionFrontCamera2|ObjectSensorSpecificFrontCamera']);
    cam.objectFrontCameraInfo[0] = { statusFlashlight: 4, statusBrakingLight: 3 };
    const lane = copy(SAMPLES['LaneBoundaries|LaneBoundaries']);
    lane.laneBoundaryFront[0].modelQualifier = 0; lane.laneBoundaryPropertiesFront[0] = { typeInfo: { type: 2 }, color: 2 };
    lane.laneRecognitionFront.visibilityConditions = 2;
    const sign = copy(SAMPLES['SignRecognitionFrontCamera|TrafficSignRecognitionFrontCamera']);
    sign.trafficSignRecognition.speedLimitUnit = 1; sign.trafficSign[0].type = 5; sign.trafficSign[0].trafficSignForm = 2;
    sign.trafficSign[0].position = { left: 0, right: 1, overhead: 0 };
    const m = scene.build(snapshot({ 'ObjectRecognitionFrontCamera2|ObjectPosition': pos, 'ObjectRecognitionFrontCamera2|ObjectRecognition': rec,
        'ObjectRecognitionFrontCamera2|ObjectSensorSpecificFrontCamera': cam, 'LaneBoundaries|LaneBoundaries': lane,
        'SignRecognitionFrontCamera|TrafficSignRecognitionFrontCamera': sign, 'Weather|RecognitionWeather': { statusWeatherCamera: 0 } }));
    const first = m.objects[0];
    assert.deepEqual([first.kind, first.oncoming, first.state, first.tube, first.brake, first.flash], ['truck', true, 'moving', 'OBJECT_IN_EGO_LANE', 2, 'both']);
    assert.equal(m.objects.length, 6, 'an entry marked unfilled is skipped');
    assert.deepEqual([m.lanes[0].type, m.lanes[0].colour, m.visibility], ['SOLID', 'YELLOW', 'FOG']);
    assert.deepEqual([scene.signText(m.signs[0]), m.signs[0].form, m.signs[0].side], ['limit 45 km/h', 'ROUND', 'right']);
    assert.equal(m.weather, 'rain');
});

test('old values are not drawn; the last sign stays named for a while', () => {
    const fresh = scene.build(snapshot(SAMPLES, 40));
    assert.equal(fresh.live, true); assert.equal(fresh.signs.length, 2);
    const late = scene.build(snapshot(SAMPLES, scene.SIGN_HOLD_MS + 500));
    assert.equal(late.live, false, 'lanes and road users older than ' + scene.FRESH_MS + ' ms are dropped');
    assert.deepEqual([late.lanes.length, late.objects.length, late.lead, late.light, late.signs.length], [0, 0, null, null, 0]);
    assert.equal(scene.signText(late.lastSign), 'limit 45 mph');
    assert.equal(scene.build(snapshot(SAMPLES, 10 * 60 * 1000)).lastSign, null);
    assert.equal(scene.build([]).live, false, 'no services at all');
});

test('the lead is the nearest in the own lane; without lane marks it is the one straight ahead', () => {
    const pos = copy(SAMPLES['ObjectRecognitionFrontCamera2|ObjectPosition']), rec = copy(SAMPLES['ObjectRecognitionFrontCamera2|ObjectRecognition']);
    const build = () => scene.build(snapshot({ 'ObjectRecognitionFrontCamera2|ObjectPosition': pos, 'ObjectRecognitionFrontCamera2|ObjectRecognition': rec }));
    assert.equal(build().lead.dist, 27.5);
    rec.objectRecognitionInfo.forEach(r => { r.drivingTubeMapping = 'INITIALIZATION_UNKNOWN'; });
    assert.equal(build().lead.dist, 27.5, 'falls back to what is within 1.3 m of straight ahead and not oncoming');
    pos.objectPositionInfo[0].positionY = 3; pos.objectPositionInfo[6].positionY = 2.5;
    assert.equal(build().lead, null);
});

test('drawing: every shape has real coordinates, nearer things are lower and larger, left is left', async () => {
    const far = scene.project(100, 0, 0), near = scene.project(10, 0, 0), left = scene.project(10, 3, 0), up = scene.project(10, 0, 2);
    assert.ok(far[1] < near[1], 'further away is higher on the screen');
    assert.ok(left[0] < near[0], 'y to the left is left on the screen');
    assert.ok(up[1] < near[1], 'higher is higher');
    assert.equal(scene.project(-500, 0, 0), null, 'behind the viewpoint');
    const cv = stubCanvas();
    scene.drawScene(cv, scene.build(await simulated()), 0);
    const shown = texts(cv);
    for (const expected of ['SCENE', 'live from the front camera', '28 m', '28', 'Car, braking', '28 mph', 'limit 45 mph', 'road works', '45',
        'colour code 2, status 0', 'Lane 3.5 m wide, 4 lines seen', 'visibility regular, weather clear'])
        assert.ok(shown.indexOf(expected) >= 0, expected + ' in ' + JSON.stringify(shown));
    assert.ok(shown.some(t => /^7 road users tracked, data \d+ ms old$/.test(t)));
    assert.ok(shown.some(t => /Older signal: value 28, lights on/.test(t)));
    assert.ok(cv.calls.filter(c => c[0] === 'quad').length > 60, 'road, boxes and lamps');
    assert.ok(cv.calls.filter(c => c[0] === 'line').length > 20, 'lane lines');
    // indicators blink: the lamp is there in one phase and gone in the other
    const on = stubCanvas(), off = stubCanvas(), m = scene.build(await simulated());
    scene.drawScene(on, m, 0); scene.drawScene(off, m, 350);
    assert.equal(on.calls.filter(c => c[0] === 'quad').length - off.calls.filter(c => c[0] === 'quad').length, 1);
});

test('drawing survives values of the wrong kind', () => {
    const junk = [null, undefined, 7, 'text', NaN, Infinity, -1e30, [], {}, [null, 3, 'x'], { a: { b: { c: 1 } } }, true];
    const members = Object.keys(SAMPLES);
    for (const bad of junk) {
        // every member replaced by the junk value
        const whole = {}; members.forEach(k => { whole[k] = bad; });
        scene.drawScene(stubCanvas(), scene.build(snapshot(whole)), 0);
        // and the junk put into every leaf of the real shapes
        const twisted = {};
        members.forEach(k => { twisted[k] = JSON.parse(JSON.stringify(SAMPLES[k]), (key, v) => (v !== null && typeof v === 'object' ? v : bad === undefined ? null : bad)); });
        scene.drawScene(stubCanvas(), scene.build(snapshot(twisted)), 0);
    }
    // extreme but numeric geometry
    const lane = copy(SAMPLES['LaneBoundaries|LaneBoundaries']);
    lane.laneBoundaryFront.forEach((b, i) => { b.baseSegment1.curvature = i ? 0.19 : -0.19; b.parametersSegment1.curvatureChange = 5; b.parametersSegment1.validLength = 1e9; });
    const pos = copy(SAMPLES['ObjectRecognitionFrontCamera2|ObjectPosition']);
    pos.numberOfObjects = 999; pos.objectPositionInfo.forEach((p, i) => { p.positionX = i * 13 - 20; p.positionY = i * 6 - 59; });
    pos.objectDimensionInfo.forEach(d => { d.length = 29; d.width = 3.9; d.heigth = 4.9; });
    scene.drawScene(stubCanvas(), scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane, 'ObjectRecognitionFrontCamera2|ObjectPosition': pos })), 0);
});

test('a waiting scene says so, and a wrapped value is still found', () => {
    const cv = stubCanvas();
    scene.drawScene(cv, scene.build([]), 0);
    assert.ok(texts(cv).indexOf('waiting for camera data') >= 0);
    assert.ok(texts(cv).indexOf('Nothing seen') >= 0); assert.ok(texts(cv).indexOf('None seen yet') >= 0); assert.ok(texts(cv).indexOf('No data') >= 0);
    const wrapped = scene.build(snapshot({ 'Weather|RecognitionWeather': { value: { statusWeatherCamera: 'SNOW' } },
        'LaneBoundaries|LaneBoundaries': { payload: SAMPLES['LaneBoundaries|LaneBoundaries'] } }));
    assert.equal(wrapped.weather, 'snow'); assert.equal(wrapped.lanes.length, 4);
});

test('a text that does not fit keeps its start and its end', () => {
    const cv = stubCanvas();
    assert.equal(scene.fit(cv, 'short', 15, 300), 'short');
    const cut = scene.fit(cv, 'STOPPED_OBJECT_MOVEMENT_DIRECTION_WAS_ONCOMING', 15, 200);
    assert.ok(cv.textWidth(cut, 15) <= 200); assert.match(cut, /^STOPPED_.*\.\..*ONCOMING$/);
    assert.equal(typeof view.draw, 'function');
});
