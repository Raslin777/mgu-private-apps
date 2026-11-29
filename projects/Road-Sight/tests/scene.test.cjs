'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const scene = require('../apps/road_sight/scene');
const view = require('../apps/road_sight/view');
const { SAMPLES, simulated, simulatedDrive } = require('../tools/preview.cjs');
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
    assert.deepEqual([m.light.present, m.light.id, m.light.colour, m.light.status, m.light.quality], [true, 3, 2, 0, 10]);
    assert.deepEqual(m.light.at, [252, 124, 86]);
    assert.deepEqual(m.limit, { cls: 8, unit: 1 });
    assert.deepEqual(m.parking.nearest, { value: 121, end: 'rear', name: 'L1' });
    assert.deepEqual([m.ahead.seen, m.ahead.gap, m.ahead.lamp], [true, 28, 'lights on']);
    assert.equal(m.weather, 'clear');
});

test('a lane line follows its two curve pieces without a jump', () => {
    const lane = copy(SAMPLES['LaneBoundaries|LaneBoundaries']);
    // the test car's own numbers for one line (angle 0.4478), with a far piece added
    lane.laneBoundaryFront[0] = { existenceProbability: 1, modelQualifier: 'LANE_BOUNDARY_MODEL_AVAILABLE', pointSegment1: { x: 0, y: 1.45 },
        baseSegment1: { angle: 0.4478, curvature: -0.0006 }, parametersSegment1: { curvatureChange: 0.00001, validLength: 20.87 },
        parametersSegment2: { curvatureChange: -0.00002, validLength: 30 } };
    const line = scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })).lanes[0];
    assert.equal(scene.laneY(line, 0), 1.45);
    assert.ok(Math.abs(scene.laneY(line, 10) - (1.45 + 0.4478 * Math.PI / 180 * 10 - 0.03 + 0.00001 * 1000 / 6)) < 1e-9, 'offset + heading in degrees + curvature + its change');
    assert.ok(scene.laneY(line, 10) - 1.45 < 0.1, 'the angle is degrees: after 10 m the line has moved centimetres, not metres');
    assert.ok(Math.abs(scene.laneY(line, 20.87 - 1e-6) - scene.laneY(line, 20.87 + 1e-6)) < 1e-5, 'the pieces join');
    const slope = x => (scene.laneY(line, x + 1e-4) - scene.laneY(line, x - 1e-4)) / 2e-4;
    assert.ok(Math.abs(slope(20.8) - slope(20.94)) < 1e-3, 'and keep their direction where they join');
    assert.equal(line.end, 30, 'the far piece ends where its length says, counted from the start of the line');
    assert.ok(line.start < 0, 'drawn from a little behind the car');
    lane.laneBoundaryFront[0].parametersSegment2.validLength = 12;
    assert.equal(scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })).lanes[0].end, 20.87, 'a far piece that ends before the near one adds nothing');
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
    assert.deepEqual(m.lanesOut, [], 'an empty place in the list is not a line that was left out');
    lane.laneBoundaryFront[1].existenceProbability = 1; lane.laneBoundaryFront[1].statusMeasurement = 'SIGNAL_UNFILLED';
    assert.equal(scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })).lanes.length, 0);
});

test('a line that could not be a lane line is left out and named; a predicted one is drawn fainter', () => {
    const lane = copy(SAMPLES['LaneBoundaries|LaneBoundaries']);
    const good = lane.laneBoundaryFront[0], make = change => { const b = copy(good); change(b); return b; };
    lane.laneBoundaryFront = [
        good,
        make(b => { b.pointSegment1.y = -2.9; b.baseSegment1.angle = 31; }),
        make(b => { b.pointSegment1.y = -16; b.baseSegment1.angle = -19; }),
        make(b => { b.existenceProbability = 0.3; }),
        make(b => { b.baseSegment1.curvature = 0.05; }),
        make(b => { b.parametersSegment1.curvatureChange = -0.01; }),
        make(b => { b.pointSegment1.y = 15; }),
        make(b => { b.parametersSegment1.validLength = 2; b.parametersSegment2.validLength = 0.5; })];
    const m = scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane }));
    assert.equal(m.lanes.length, 1); assert.equal(m.lanes[0].y0, 1.75); assert.equal(m.live, true);
    assert.deepEqual(m.lanesOut, ['31 deg off', '19 deg off', 'unsure (30%)', 'too curved', 'too curved', 'too far aside', 'too short']);
    const cv = stubCanvas();
    scene.drawScene(cv, m, 0);
    assert.ok(texts(cv).indexOf('Lane 3.5 m wide, 1 line drawn') >= 0, JSON.stringify(texts(cv)));
    assert.ok(texts(cv).indexOf('Left out: 31 deg off, 19 deg off, unsure (30%) and 4 more') >= 0, JSON.stringify(texts(cv)));
    assert.ok(!texts(cv).some(t => /^visibility/.test(t)), 'the left-out lines take the place of the visibility line');
    // only lines that are left out: the camera is still sending, so the scene is not "waiting"
    lane.laneBoundaryFront = [make(b => { b.baseSegment1.angle = 31; })];
    const none = scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })), bare = stubCanvas();
    scene.drawScene(bare, none, 0);
    assert.deepEqual([none.lanes.length, none.live], [0, true]);
    assert.ok(texts(bare).indexOf('No lane lines drawn') >= 0); assert.ok(texts(bare).indexOf('Left out: 31 deg off') >= 0);
    assert.equal(texts(bare).indexOf('waiting for camera data'), -1);
    // just inside the limits: still a lane line
    lane.laneBoundaryFront = [make(b => { b.baseSegment1.angle = 11.9; b.baseSegment1.curvature = -0.029; b.existenceProbability = 0.5; b.pointSegment1.y = -11.9; })];
    assert.equal(scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })).lanes.length, 1);
    // a far piece with a wild bend is dropped, the near piece stays
    lane.laneBoundaryFront = [make(b => { b.parametersSegment1.validLength = 20; b.parametersSegment2 = { curvatureChange: 0.4, validLength: 60 }; })];
    const near = scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })).lanes[0];
    assert.equal(near.end, 20);
    // carried on from memory: drawn, with a see-through colour
    const colours = status => {
        lane.laneBoundaryFront = [make(b => { b.statusMeasurement = status; })];
        const built = scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })), canvas = stubCanvas();
        scene.drawScene(canvas, built, 0);
        return { predicted: built.lanes[0].predicted, faint: canvas.colours.filter((c, i) => canvas.calls[i][0] === 'line' && /^#e9eff888$/i.test(c)).length };
    };
    assert.deepEqual(colours('ELEMENT_MEASURED'), { predicted: false, faint: 0 });
    assert.equal(colours('ELEMENT_MEASURED_PARTLY_OCCLUDED').predicted, false);
    for (const status of ['ELEMENT_PREDICTED', 'ELEMENT_PREDICTED_PARTLY_OCCLUDED', 4, 5]) {
        const seen = colours(status);
        assert.equal(seen.predicted, true, String(status)); assert.ok(seen.faint > 3, 'faint line pieces for ' + status);
    }
});

test('the car\'s "invalid" flags decide which numbers of a line are used; the lines keep the car\'s order', async () => {
    const lane = copy(SAMPLES['LaneBoundaries|LaneBoundaries']);
    const good = lane.laneBoundaryFront[0], make = change => { const b = copy(good); change(b); return b; };
    const build = lines => { lane.laneBoundaryFront = lines; return scene.build(snapshot({ 'LaneBoundaries|LaneBoundaries': lane })); };
    // as the car sends it: the second piece is flagged 255, so its numbers count for nothing
    assert.equal(build([make(b => { b.parametersSegment2.validLength = 90; b.parametersSegment2.curvatureChange = 0.001; })]).lanes[0].end, 62);
    assert.equal(build([make(b => { b.parametersSegment2 = { commonClothoidParametersInvalidFlags: 252, curvatureChange: 0, validLength: 90 }; })]).lanes[0].end, 90, 'a second piece that is given is used');
    // bit 1 of the point's flags: the sideways offset is not given, so there is no line
    const noOffset = build([make(b => { b.pointSegment1.commonPoint2DInvalidFlags = 254; })]);
    assert.deepEqual([noOffset.lanes.length, noOffset.lanesOut.length], [0, 0]);
    // bit 0 of the base's flags: no angle
    assert.deepEqual(build([make(b => { b.baseSegment1.commonClothoidBaseInvalidFlags = 253; })]).lanesOut, ['no direction']);
    // bit 1 of the base's flags: no curvature, the line is drawn straight
    const straight = build([make(b => { b.baseSegment1.commonClothoidBaseInvalidFlags = 254; b.baseSegment1.curvature = 0.5; })]).lanes[0];
    assert.equal(straight.c, 0);
    // bit 1 of the first piece's flags: no length, and no second piece either, so there is no line
    assert.equal(build([make(b => { b.parametersSegment1.commonClothoidParametersInvalidFlags = 254; })]).lanes.length, 0);
    // bit 0 of the line's flags: the existence probability is not given and is not held against the line
    assert.equal(build([make(b => { b.laneBoundaryInvalidFlags = 255; b.existenceProbability = 0; })]).lanes.length, 1);
    assert.equal(build([make(b => { b.existenceProbability = 0.3; })]).lanes.length, 0, 'given and low: left out');
    // a lane width that is flagged as not given is not shown
    lane.laneRecognitionFront.laneRecognitionInvalidFlags = 255;
    assert.equal(build([good]).laneWidth, null);
    // the four lines in the car's order, and the numbers as sent for the own lane's two
    const m = scene.build(await simulated());
    assert.deepEqual(m.lanes.map(l => l.slot), [0, 1, 2, 3]);
    assert.deepEqual(m.lanesRaw[0], { slot: 0, y: 1.75, deg: 0.23, len: 62 });
    assert.ok(Math.abs(m.lanes[0].a - 0.23 * Math.PI / 180) < 1e-12, 'degrees turned into radians for the drawing');
    assert.deepEqual(m.model, { y: 0.02, angle: 0.23, width: 3.5, len: 62, pieces: 2, sure: 0.97 });
    assert.deepEqual(scene.rawText(m), ['lines as sent: left 1.75 m, 0.23 deg, 62 m long | right -1.75 m, 0.23 deg, 60 m long',
        'road model, own lane: y 0.02, angle 0.23, width 3.5, 62 long']);
    assert.deepEqual(scene.rawText(scene.build([])), []);
    assert.equal(scene.build(snapshot({ 'DAADataServer|RoadModel': { egoLane: 7 } })).model, null);
    scene.drawScene(stubCanvas(), scene.build(snapshot({ 'DAADataServer|RoadModel': { egoLane: { centerLine: 'x', width: 'wide' } } })), 0);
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
    const cv = stubCanvas(), drive = await simulatedDrive(), whole = scene.build(drive.snapshot);
    whole.trail = drive.trail;
    scene.drawScene(cv, whole, 0);
    const shown = texts(cv);
    for (const expected of ['SCENE', 'live from the front camera', '28 m', '28', 'Car, braking', '28 mph', 'limit 45 mph', 'road works', '45',
        'Light 3: green', 'code 2, status 0, arrow 0, quality 10, at 252 / 124 / 86', 'So far: green 60 s', 'green',
        'PARKING SENSORS', 'rear 121 at L1', 'Older signal: speed-limit class 8, unit code 1 (not decoded)',
        'Lane 3.5 m wide, 4 lines drawn', 'visibility regular, weather clear',
        'lines as sent: left 1.75 m, 0.23 deg, 62 m long | right -1.75 m, 0.23 deg, 60 m long', 'road model, own lane: y 0.02, angle 0.23, width 3.5, 62 long'])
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
    assert.ok(texts(cv).indexOf('Nothing seen') >= 0); assert.ok(texts(cv).indexOf('None seen yet') >= 0); assert.ok(texts(cv).indexOf('No light tracked') >= 0);
    assert.ok(texts(cv).indexOf('Matched on the car: code 0 red, code 2 green') >= 0); assert.ok(texts(cv).indexOf('No lane lines drawn') >= 0);
    assert.ok(!texts(cv).some(t => /parking|speed-limit|^code |^Left out|as sent|road model/i.test(t)), 'nothing is said about what has not been heard from');
    const wrapped = scene.build(snapshot({ 'Weather|RecognitionWeather': { value: { statusWeatherCamera: 'SNOW' } },
        'LaneBoundaries|LaneBoundaries': { payload: SAMPLES['LaneBoundaries|LaneBoundaries'] } }));
    assert.equal(wrapped.weather, 'snow'); assert.equal(wrapped.lanes.length, 4);
});

test('parking sensors: sectors left to right, no age limit, drawn only while something is near', () => {
    const front = copy(SAMPLES['ParkDistanceInformation|FrontDistanceNotificationPDC2']), rear = copy(SAMPLES['ParkDistanceInformation|RearDistanceNotificationPDC2']);
    const build = age => scene.build(snapshot({ 'ParkDistanceInformation|FrontDistanceNotificationPDC2': front, 'ParkDistanceInformation|RearDistanceNotificationPDC2': rear }, age));
    let p = build(40).parking;
    assert.deepEqual(p.rear.map(c => c.name), ['L1', 'L2', 'L3', 'L4', 'R4', 'R3', 'R2', 'R1']);
    assert.deepEqual(p.rear.map(c => c.value), [121, 163, null, null, null, null, null, null], '253 is taken as nothing in range');
    assert.deepEqual(p.front.map(c => c.value), new Array(8).fill(null));
    assert.deepEqual(p.nearest, { value: 121, end: 'rear', name: 'L1' });
    assert.deepEqual(build(30 * 60 * 1000).parking.nearest, p.nearest, 'a field keeps its value until it changes, however old');
    front.gapBarrierSector4PDCFSRH = 45; front.gapBarrierSector1PDCFSRH = 250;
    p = build(40).parking;
    assert.deepEqual(p.nearest, { value: 45, end: 'front', name: 'R4' });
    assert.equal(p.front[4].value, 45, 'the right half runs from the middle outwards'); assert.equal(p.front[7].value, null);
    const cv = stubCanvas();
    scene.drawScene(cv, build(40), 0);
    for (const expected of ['PARKING SENSORS', 'front 45 at R4', 'rear 121 at L1']) assert.ok(texts(cv).indexOf(expected) >= 0, expected);
    const quads = canvas => canvas.calls.filter(c => c[0] === 'quad').length, empty = stubCanvas();
    scene.drawScene(empty, scene.build([]), 0);
    assert.equal(quads(cv) - quads(empty), 16, 'eight sectors at each bumper');
    // nothing near: one quiet line instead of the drawing
    Object.keys(rear).forEach(k => { rear[k] = 253; }); Object.keys(front).forEach(k => { front[k] = 255; });
    const quiet = stubCanvas();
    scene.drawScene(quiet, build(40), 0);
    assert.ok(texts(quiet).indexOf('parking sensors: nothing near') >= 0); assert.equal(texts(quiet).indexOf('PARKING SENSORS'), -1);
    // only one bumper heard from, and only one of its values
    const one = scene.build(snapshot({ 'ParkDistanceInformation|RearDistanceNotificationPDC2': { gapBarrierSector1PDCRSLH: 30 } }));
    assert.equal(one.parking.front, null); assert.deepEqual(one.parking.nearest, { value: 30, end: 'rear', name: 'L1' });
    scene.drawScene(stubCanvas(), one, 0);
    assert.equal(scene.build([]).parking, null);
});

test('traffic light: the codes are shown as sent, and how long each lasted is remembered', () => {
    const KEY = 'TrafficLightRecognitionFrontCameraLegacy|RecognitionTrafficLightCamera';
    const value = (id, colour) => ({ trafficLightID: id, trafficLightPositionX: 252, trafficLightPositionY: 124, trafficLightPositionZ: 86, trafficLightStatus: 0,
        trafficLightArrow: 0, trafficLightIndicateDirection: 0, trafficLightColor: colour, qualityRecognitionTrafficLight: 10 });
    assert.equal(scene.readLight(value(3, 2)).present, true);
    assert.equal(scene.readLight(value(63, 15)).present, false, 'the catalog defaults mean no light');
    assert.equal(scene.readLight(value(3, 15)).present, false); assert.equal(scene.readLight('x'), null);
    const trail = scene.lightTrail();
    let t = 0;
    const feed = (colour, seconds, id) => { for (const end = t + seconds * 1000; t < end; t += 60) trail.note(scene.readLight(value(id === undefined ? 3 : id, colour)), t); };
    feed(15, 5, 63);            // no light yet
    assert.deepEqual(trail.list(), []);
    feed(3, 20); feed(2, 4); feed(1, 30);
    const seconds = () => trail.list().map(r => [r.code, Math.round(r.ms / 1000)]);
    assert.deepEqual(seconds(), [[3, 20], [2, 4], [1, 30]]);
    assert.equal(scene.trailText(trail.list()), 'code 3 for 20 s > green 4 s > code 1 for 30 s', 'a matched code is named, the others stay codes');
    t += 10000;                 // the event stops for ten seconds, then the same code comes again
    feed(1, 5);
    assert.deepEqual(seconds(), [[3, 20], [2, 4], [1, 30], [null, 10], [1, 5]]);
    assert.equal(scene.trailText(trail.list()), 'green 4 s > code 1 for 30 s > none 10 s > code 1 for 5 s', 'the last four');
    assert.equal(scene.trailText([{ code: 2, ms: 6000 }, { code: 0, ms: 22000 }]), 'green 6 s > red 22 s', 'as seen on the car');
    feed(15, 3, 63);            // the defaults again: the light is gone, and the time after it is not listed
    assert.equal(trail.list().length, 5);
    trail.note(null, t);        // a value that could not be read counts as no light
    for (let i = 0; i < 40; i++) feed(i % 2 ? 1 : 3, 1);
    assert.ok(trail.list().length <= 8, 'the record stays short');
    assert.equal(scene.trailText([null, { code: 'a', ms: NaN }, 'x']), ''); assert.equal(scene.trailText('x'), '');
    // on the page
    const tracked = scene.build(snapshot({ [KEY]: value(3, 2) }));
    tracked.trail = [{ code: 3, ms: 20000 }, { code: 2, ms: 4000 }];
    const cv = stubCanvas();
    scene.drawScene(cv, tracked, 0);
    for (const expected of ['Light 3: green', 'code 2, status 0, arrow 0, quality 10, at 252 / 124 / 86', 'So far: code 3 for 20 s > green 4 s', 'green'])
        assert.ok(texts(cv).indexOf(expected) >= 0, expected + ' in ' + JSON.stringify(texts(cv)));
    const gone = scene.build(snapshot({ [KEY]: value(63, 15) }));
    gone.trail = tracked.trail;
    const off = stubCanvas();
    scene.drawScene(off, gone, 0);
    for (const expected of ['No light tracked', 'So far: code 3 for 20 s > green 4 s', 'Matched on the car: code 0 red, code 2 green'])
        assert.ok(texts(off).indexOf(expected) >= 0, expected);
    assert.ok(!texts(off).some(t => /^code |^green$|^red$/.test(t)), 'no signal in the picture without a light');
    // codes 0 and 2 were matched on the car; a lamp is lit for those and for no other code
    const lamps = colour => {
        const canvas = stubCanvas();
        scene.drawScene(canvas, scene.build(snapshot({ [KEY]: value(3, colour) })), 0);
        const lit = canvas.colours.filter((c, i) => canvas.calls[i][0] === 'circle');
        assert.equal(lit.length, 6, 'three lamps in the picture and three on the card');
        return { red: lit.filter(c => c === '#ff3b30').length, yellow: lit.filter(c => c === '#ffa200').length,
            green: lit.filter(c => c === '#2fbf9b').length, texts: texts(canvas) };
    };
    const red = lamps(0), green = lamps(2), one = lamps(1), three = lamps(3);
    assert.deepEqual([red.red, red.yellow, red.green], [2, 0, 0]); assert.ok(red.texts.indexOf('Light 3: red') >= 0); assert.ok(red.texts.indexOf('red') >= 0);
    assert.deepEqual([green.red, green.yellow, green.green], [0, 0, 2]);
    for (const dark of [one, three]) assert.deepEqual([dark.red, dark.yellow, dark.green], [0, 0, 0], 'a code that is not matched lights nothing');
    assert.ok(one.texts.indexOf('Light 3: colour not matched') >= 0); assert.ok(one.texts.indexOf('code 1') >= 0);
    assert.ok(three.texts.some(t => /^code 3, status 0/.test(t)));
});

test('the older sign signal shows its speed-limit class as a raw code', () => {
    const tsr = copy(SAMPLES['TrafficSignRecognition|TrafficSignRecognition']);
    const line = v => {
        const cv = stubCanvas();
        scene.drawScene(cv, scene.build(snapshot({ 'TrafficSignRecognition|TrafficSignRecognition': v })), 0);
        return texts(cv).find(t => /speed-limit class/.test(t));
    };
    assert.equal(line(tsr), 'Older signal: speed-limit class 8, unit code 1 (not decoded)');
    tsr.presentClassLimitSpeed = 255;
    assert.equal(line(tsr), undefined, 'the default value means there is none');
});

test('a text that does not fit keeps its start and its end', () => {
    const cv = stubCanvas();
    assert.equal(scene.fit(cv, 'short', 15, 300), 'short');
    const cut = scene.fit(cv, 'STOPPED_OBJECT_MOVEMENT_DIRECTION_WAS_ONCOMING', 15, 200);
    assert.ok(cv.textWidth(cut, 15) <= 200); assert.match(cut, /^STOPPED_.*\.\..*ONCOMING$/);
    assert.equal(typeof view.draw, 'function');
});
