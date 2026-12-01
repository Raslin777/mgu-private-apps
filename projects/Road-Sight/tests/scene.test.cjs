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
    assert.equal(m.objects.length, 8, 'only the filled entries of the 20-entry lists, and the one road user only BMW\'s scene has');
    assert.deepEqual(m.objects.map(o => o.kind), ['car', 'truck', 'car', 'car', 'car', 'pedestrian', 'car', 'van']);
    // sent as 27.5: from the rear axle to its middle. The gap is what is left after the 4.1 m to the car's nose and half its 4.5 m
    assert.ok(Math.abs(m.lead.dist - 21.15) < 0.02 && m.lead.sent === 27.5, 'the nearest road user in the own lane, not the one 80 m away: ' + m.lead.dist);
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
    // bit 0 of the base's flags: no angle. The offset is still good, so the line is drawn straight ahead
    const noAngle = build([make(b => { b.baseSegment1.commonClothoidBaseInvalidFlags = 253; b.baseSegment1.angle = 9; })]);
    assert.deepEqual([noAngle.lanes.length, noAngle.lanes[0].a, noAngle.lanes[0].c, noAngle.lanesRaw[0].deg], [1, 0, 0, null]);
    assert.equal(scene.laneY(noAngle.lanes[0], 40), 1.75);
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
        'ahead as sent: 27.5, long 4.5 | gap 21.14 m | cruise control 21.2 | older signal 28',
        'BMW scene: display, car at y 0.02 in lane 2, speed 13.4, size 5.26 x 1.9',
        'BMW lines: left visible (lane 2), right visible (lane 2)',
        'BMW lanes (id: centre / width): 1: 3.5 / 3.5, 2: 0 / 3.5, 3: -3.5 / 3.5',
        'BMW users, 5 (lane: x / y, speed): truck 1: 40.5 / 3.7, 14.8 | car 3: 14.1 / -3.6, 13.9',
        'lanes beside: 2nd left 0.9 oncoming | left 0.97 same way | right 0.96 same way | 2nd right 0.3', 'further ahead: 2nd left -- | left -- | right -- | 2nd right --']);
    assert.equal(scene.rawText(scene.build((await simulated()).filter(x => x.name !== 'SichtAbsicht')))[3],
        'lanes beside: 2nd left 0.9 oncoming | left 0.97 same way | right 0.96 same way | 2nd right 0.3', 'without the BMW scene the lanes beside are shown as sent too');
    assert.equal(scene.rawText(scene.build(snapshot({ 'DAADataServer|RoadModel': SAMPLES['DAADataServer|RoadModel'] })))[0],
        'road model, own lane: y 0.02, angle 0.23, width 3.5, 62 long', 'without BMW\'s scene its raw input is shown');
    assert.deepEqual(scene.rawText(scene.build([])), []);
    assert.equal(scene.build(snapshot({ 'DAADataServer|RoadModel': { egoLane: 7 } })).model, null);
    scene.drawScene(stubCanvas(), scene.build(snapshot({ 'DAADataServer|RoadModel': { egoLane: { centerLine: 'x', width: 'wide' } } })), 0);
});

test('lane states: a line turns amber and red as the car nears it, a lane change shows an arrow, side lanes follow the car\'s word', () => {
    const LANES = 'LaneBoundaries|LaneBoundaries', CHANGE = 'LaneBoundaries|LaneChange', BESIDE = 'Lanes|LanesDetection';
    const lane = copy(SAMPLES[LANES]), change = copy(SAMPLES[CHANGE]), beside = copy(SAMPLES[BESIDE]);
    const scenes = values => scene.build(snapshot(values));
    const drawn = m => { const cv = stubCanvas(); scene.drawScene(cv, m, 0); return cv; };
    const lineColours = cv => cv.colours.filter((c, i) => cv.calls[i][0] === 'line');
    const quads = cv => cv.calls.filter(c => c[0] === 'quad').length;
    // the car's body is 0.95 m to each side: 1.75 m away is clear, 1.2 m is near, 0.98 m is on the line
    const states = (left, right) => { lane.laneBoundaryFront[0].pointSegment1.y = left; lane.laneBoundaryFront[1].pointSegment1.y = right; return scenes({ [LANES]: lane }); };
    let m = states(1.75, -1.75);
    assert.deepEqual(m.lanes.map(l => l.state), ['', '', '', '']); assert.ok(Math.abs(m.lanes[0].gap - 0.8) < 1e-9); assert.equal(m.lanes[2].gap, null);
    m = states(1.2, -2.3);
    assert.deepEqual(m.lanes.slice(0, 2).map(l => l.state), ['near', '']);
    let cv = drawn(m);
    assert.ok(lineColours(cv).indexOf('#ffb62a') >= 0, 'the near line is amber'); assert.ok(texts(cv).indexOf('0.3 m to the left line') >= 0, JSON.stringify(texts(cv)));
    m = states(2.52, -0.98);
    assert.deepEqual(m.lanes.slice(0, 2).map(l => l.state), ['', 'on']);
    cv = drawn(m);
    assert.ok(lineColours(cv).indexOf('#ff3b30') >= 0, 'the line under the car is red'); assert.ok(texts(cv).indexOf('On the right line') >= 0);
    m = states(-0.4, -3.9);                                   // the left line is now right of the car's middle: the car is over it
    assert.equal(m.lanes[0].state, 'on');
    lane.laneBoundaryFront[0].pointSegment1.y = 1.0; lane.laneBoundaryFront[0].statusMeasurement = 'ELEMENT_PREDICTED';
    assert.equal(scenes({ [LANES]: lane }).lanes[0].state, '', 'a line the camera only predicts is not held against the driver');
    // a lane change the car reports
    const plain = copy(SAMPLES[LANES]);
    const calm = quads(drawn(scenes({ [LANES]: plain, [CHANGE]: change })));
    change.laneChangeInfo.laneChange = 'DRIVING_LANE_CHANGE_LEFT'; change.laneChangeInfo.existenceProbability = 0.9;
    m = scenes({ [LANES]: plain, [CHANGE]: change });
    assert.deepEqual(m.change, { dir: 'left', kind: 'DRIVING_LANE_CHANGE_LEFT', sure: 0.9, shown: true });
    cv = drawn(m);
    assert.equal(quads(cv) - calm, 2, 'an arrow of two shapes'); assert.ok(texts(cv).indexOf('Lane change to the left') >= 0);
    change.laneChangeInfo.laneChange = 2; change.laneChangeInfo.existenceProbability = 0.2;
    m = scenes({ [LANES]: plain, [CHANGE]: change });
    assert.deepEqual([m.change.dir, m.change.shown], ['right', false], 'not shown when the car is not sure');
    assert.equal(scenes({ [LANES]: plain }).change, null);
    assert.equal(scenes({ 'Lanes|LaneChange': { laneChangeInfo: { laneChange: 'DRIVING_LANE_CHANGE_RIGHT', existenceProbability: 0.8 } } }).change.dir, 'right', 'the other service is read too');
    // lanes beside the own one: only the own lane's two lines are there
    const two = copy(SAMPLES[LANES]);
    two.laneBoundaryFront[2].modelQualifier = 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE'; two.laneBoundaryFront[3].modelQualifier = 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE';
    const alone = quads(drawn(scenes({ [LANES]: two })));     // no word from the car: only the own lane
    beside.laneLeft = { invalid_flags: 252, lane_existence_probability: 0.9, laneType: 'KLANETYPEONCOMINGDIRECTIONLANE', lane_type_existence_probability: 0.9 };
    beside.laneRight = { invalid_flags: 252, lane_existence_probability: 0.1, laneType: 0, lane_type_existence_probability: 0 };
    m = scenes({ [LANES]: two, [BESIDE]: beside });
    assert.deepEqual([m.beside.left, m.beside.right], [{ sure: 0.9, exists: true, kind: 'oncoming' }, { sure: 0.1, exists: false, kind: '' }]);
    assert.deepEqual([m.beside.leftNext, m.beside.rightNext], [{ sure: 0.9, exists: true, kind: 'oncoming' }, { sure: 0.3, exists: false, kind: '' }], 'and the lane beyond each of them');
    assert.deepEqual(m.beside.ahead, { left: { sure: null, exists: false, kind: '' }, right: { sure: null, exists: false, kind: '' }, leftNext: { sure: null, exists: false, kind: '' }, rightNext: { sure: null, exists: false, kind: '' } }, 'what the car says for further ahead is read too');
    cv = drawn(m);
    assert.ok(quads(cv) > alone, 'the lane the car reports on the left is drawn without a far line');
    assert.ok(cv.colours.indexOf('#2a1a1d') >= 0, 'in the tint for oncoming traffic');
    assert.ok(texts(cv).indexOf('Left: oncoming lane, right: no lane') >= 0, JSON.stringify(texts(cv)));
    // the car denies a lane on a side where two lines are seen: no lane surface there
    const four = scenes({ [LANES]: copy(SAMPLES[LANES]) }), denied = scenes({ [LANES]: copy(SAMPLES[LANES]), [BESIDE]: beside });
    assert.ok(quads(drawn(denied)) < quads(drawn(four)) + 30, 'still draws');
    beside.laneLeft.lane_existence_probability = 0;
    assert.ok(quads(drawn(scenes({ [LANES]: copy(SAMPLES[LANES]), [BESIDE]: beside }))) < quads(drawn(four)), 'fewer surfaces when the car sees no lane on either side');
    // a probability flagged as not given counts as no lane, and junk does not break it
    beside.laneLeft = { invalid_flags: 255, lane_existence_probability: 0.99, laneType: 4 };
    assert.equal(scenes({ [BESIDE]: beside }).beside.left.exists, false);
    assert.deepEqual(scenes({ [BESIDE]: { laneEgo: 1, laneLeft: 'x' } }).beside.left, { sure: null, exists: false, kind: '' });
    drawn(scenes({ [LANES]: lane, [CHANGE]: { laneChangeInfo: 7 }, [BESIDE]: { laneEgo: null } }));
});

test('BMW\'s own scene: its lanes, its warnings, its manoeuvre and the road users it shows are used when it is there', () => {
    const SCENE = 'SichtAbsicht|cyclicSceneUpdate', LANES = 'LaneBoundaries|LaneBoundaries';
    const sent = copy(SAMPLES[SCENE]), s = sent.scene, lane = copy(SAMPLES[LANES]);
    const build = extra => scene.build(snapshot(Object.assign({ [SCENE]: sent }, extra || {})));
    const drawn = m => { const cv = stubCanvas(); scene.drawScene(cv, m, 0); return cv; };
    const quads = cv => cv.calls.filter(c => c[0] === 'quad').length;
    let m = build();
    assert.equal(m.live, true, 'the scene alone makes the page live');
    assert.deepEqual([m.bmw.display, m.bmw.egoLane, m.bmw.acc, m.bmw.following, m.bmw.wanted, m.bmw.actual], ['DISPLAY', 2, 'ACTIVE', 'FOLLOWING', 30, 21.2]);
    assert.deepEqual(m.bmw.lanes.map(l => [l.id, Math.round(l.y * 100) / 100, l.wide]), [[1, 3.5, 3.5], [2, 0, 3.5], [3, -3.5, 3.5]], 'only available lanes, measured from the car');
    assert.deepEqual(m.bmw.objects.map(o => [o.id, o.kind, o.lane, o.mark]),
        [[70, 'CAR_WITHOUT_TRAILER', 2, 'FOLLOWING'], [71, 'TRUCK', 1, 'NONE'], [72, 'CAR_WITHOUT_TRAILER', 3, 'NONE'], [73, 'VAN', 1, 'NONE'], [74, 'CAR_WITHOUT_TRAILER', 1, 'NONE']]);
    assert.deepEqual(m.bmw.objects.map(o => o.byLane), [false, false, false, false, false], 'each lies in the lane BMW names for it');
    assert.ok(Math.abs(m.bmw.objects[0].y - 0.1) < 1e-9);
    let cv = drawn(m);
    assert.ok(cv.colours.indexOf('#1d2836') >= 0 && cv.colours.indexOf('#151c26') >= 0, 'own lane and side lanes as surfaces');
    assert.ok(cv.colours.indexOf('#2fbf9baa') >= 0, 'a green mark under the road user the cruise control follows');
    assert.ok(texts(cv).indexOf('Cruise control active, following, set 30, now 21.2') >= 0);
    // numbers in place of names, and a warning on the left line
    s.displayState = 2; s.egoVehicle.lsaState.laneMarkingDisplayLeft = 4; s.egoVehicle.lsaState.laneMarkingDisplayRight = 3; s.detectedObjects[1].highlighting = 2;
    s.detectedObjects[1].classification = 6;
    m = build({ [LANES]: lane });
    assert.deepEqual([m.bmw.display, m.bmw.left, m.bmw.right, m.bmw.objects[1].mark, m.bmw.objects[1].kind], ['DISPLAY_REDUCED', 'VISIBLE_WARNING_LANE_DEPARTURE', 'VISIBLE_WARNING_LANE_CHANGE', 'WARNING', 'TRUCK']);
    assert.deepEqual(m.lanes.slice(0, 2).map(l => l.state), ['departure', 'change'], 'BMW\'s word on the two lines replaces the app\'s own rule');
    cv = drawn(m);
    assert.ok(cv.colours.filter((c, i) => cv.calls[i][0] === 'line' && c === '#ff3b30').length > 6, 'both lines red');
    assert.ok(cv.colours.indexOf('#ff3b30aa') >= 0, 'a red mark under the road user BMW warns about');
    assert.ok(texts(cv).indexOf('Lane departure warning, left line') >= 0, JSON.stringify(texts(cv)));
    // close to a line by the app's own rule, but BMW shows the line as normal: no colour
    s.egoVehicle.lsaState.laneMarkingDisplayLeft = 'VISIBLE'; s.egoVehicle.lsaState.laneMarkingDisplayRight = 'VISIBLE';
    lane.laneBoundaryFront[0].pointSegment1.y = 1.0;
    assert.equal(build({ [LANES]: lane }).lanes[0].state, '');
    // a manoeuvre: an arrow, and words for it
    const calm = quads(drawn(build({ [LANES]: lane })));
    s.egoVehicle.lsaState.lsaManeuver = 'LANE_CHANGE_SEARCH_RIGHT';
    m = build({ [LANES]: lane });
    assert.deepEqual([m.change.dir, m.change.shown, m.bmw.searching], ['right', true, true]);
    cv = drawn(m);
    assert.equal(quads(cv) - calm, 2); assert.ok(texts(cv).indexOf('Looking for a gap to the right') >= 0);
    // the own car's place in BMW's frame is taken off lanes and road users
    s.egoVehicle.positionY = 0.5;
    m = build();
    assert.ok(Math.abs(m.bmw.lanes[1].y + 0.48) < 1e-9 && Math.abs(m.bmw.objects[0].y + 0.38) < 1e-9);
    // without the camera's lines the lanes are straight; with them they bend the same way
    s.egoVehicle.positionY = 0;
    lane.laneBoundaryFront.forEach(b => { b.baseSegment1.curvature = 0.004; });
    assert.notDeepEqual(drawn(build({ [LANES]: lane })).calls.filter(c => c[0] === 'quad')[5], drawn(build()).calls.filter(c => c[0] === 'quad')[5]);
    // old, empty or broken scenes
    assert.equal(scene.build(snapshot({ [SCENE]: sent }, 5000)).bmw, null, 'a scene older than two seconds is not used');
    assert.equal(scene.build(snapshot({ [SCENE]: { scene: { egoVehicle: 3 } } })).bmw, null);
    m = scene.build(snapshot({ [SCENE]: { scene: { egoVehicle: {}, lanes: 'x', detectedObjects: [null, 4, { positionX: 'a' }, { positionX: 5, positionY: 0, length: 0, width: 0 }] } } }));
    assert.deepEqual([m.bmw.lanes.length, m.bmw.objects.length, m.bmw.display, m.live], [0, 0, '', false]);
    drawn(m);
});

test('BMW\'s road users: one the camera has too is not drawn twice, one it lacks becomes a vehicle of its own', () => {
    const SCENE = 'SichtAbsicht|cyclicSceneUpdate', P = 'ObjectRecognitionFrontCamera2|';
    const sent = copy(SAMPLES[SCENE]), s = sent.scene;
    // (this test has no lane lines, so its road is straight: BMW's far car is put where the camera's is on a straight road)
    Object.assign(s.detectedObjects[4], { laneId: 2, positionY: 0.42 });
    const camera = { [P + 'ObjectPosition']: SAMPLES[P + 'ObjectPosition'], [P + 'ObjectRecognition']: SAMPLES[P + 'ObjectRecognition'], [P + 'ObjectMovement']: SAMPLES[P + 'ObjectMovement'] };
    const build = withCamera => scene.build(snapshot(Object.assign({ [SCENE]: sent }, withCamera ? camera : {})));
    const drawn = m => { const cv = stubCanvas(); scene.drawScene(cv, m, 0); return cv; };
    // with the camera: its seven, and the van beside the car that only BMW's scene has
    let m = build(true);
    assert.equal(m.objects.length, 8);
    const van = m.objects[7];
    assert.deepEqual([van.scene, van.kind, van.label, van.id, van.len, van.wid, van.hgt, van.state, van.tube, van.oncoming], [true, 'van', 'Van', 73, 5.4, 2, 2.3, 'moving', 'OBJECT_IN_ANOTHER_LANE', false]);
    assert.ok(Math.abs(van.speed - 14.2) < 1e-9 && van.x === -3.5 && Math.abs(van.y - 3.55) < 1e-9, 'placed where BMW says, measured from the car');
    assert.deepEqual(m.objects.slice(0, 4).map(o => o.mark), ['FOLLOWING', 'NONE', 'NONE', undefined], 'the camera\'s road users take BMW\'s highlight');
    assert.ok(m.objects.slice(0, 7).every(o => !o.scene)); assert.ok(Math.abs(m.lead.dist - 21.15) < 0.02, 'the lead stays the camera\'s');
    let cv = drawn(m);
    assert.ok(cv.colours.indexOf('#8a7fd6') >= 0, 'in its own colour');
    assert.ok(cv.colours.lastIndexOf('#8a7fd6') > cv.colours.indexOf('#cfd6e2'), 'beside the car: drawn after the car, being nearer to the viewpoint');
    // BMW squeezes distances for its view: the far car the camera has at 82 m stands at 55 m in BMW's list, and is the same one
    assert.equal(m.objects.filter(o => o.scene).length, 1, 'no second car for it');
    // one BMW has in front of a car the camera reports in that lane is not drawn either: the camera would have seen it
    s.detectedObjects.push({ objectId: 80, classification: 'CAR_WITHOUT_TRAILER', laneId: 2, positionX: 18, positionY: 0.1, absoluteVelocityX: 15, length: 4.5, width: 1.85, height: 1.5, highlighting: 'NONE' });
    assert.equal(build(true).objects.length, 8);
    // ... unless it is in the patch right in front of the car that the camera cannot see
    s.detectedObjects[5].positionX = 6.5;
    m = build(true);
    assert.equal(m.objects.length, 9); assert.equal(m.objects[8].x, 6.5);
    cv = drawn(m);
    assert.ok(cv.colours.indexOf('#8a7fd6') < cv.colours.indexOf('#cfd6e2'), 'ahead of the car: drawn before it');
    // BMW names the next lane for a road user but its sideways number is small: read as measured from that lane's middle, not put into the car's own lane
    s.detectedObjects[5] = { objectId: 82, classification: 'CAR_WITHOUT_TRAILER', laneId: 1, positionX: 3, positionY: 0.2, absoluteVelocityX: 15, length: 4.5, width: 1.85, height: 1.5, highlighting: 'NONE' };
    m = build(true);
    const moved = m.bmw.objects[5];
    assert.deepEqual([moved.byLane, moved.sent, Math.round(moved.y * 100) / 100], [true, 0.2, 3.7]);
    assert.ok(Math.abs(m.objects[8].y - 3.7) < 0.2, 'drawn in the lane BMW names');
    assert.match(scene.rawText(build(false)).join(' '), /car 1: 3 \/ 0\.2 \(read from its lane\)/, 'and the small print says so');
    s.detectedObjects.pop(); s.detectedObjects.pop();   // back to the four road users of BMW that the rest of this test counts on
    // without the camera all four are BMW's own, and the one in the car's lane is the lead
    s.detectedObjects[0].positionX = 29.7;
    m = build(false);
    assert.deepEqual(m.objects.map(o => [o.kind, o.label, o.scene]), [['car', 'Car', true], ['truck', 'Truck', true], ['car', 'Car', true], ['van', 'Van', true]]);
    assert.deepEqual([m.lead.id, m.lead.tube, m.lead.dist], [70, 'OBJECT_IN_EGO_LANE', 29.7]);
    cv = drawn(m);
    for (const expected of ['Car, moving', '45 km/h, closing 3 km/h', 'gap 2.2 s', '30 m, 45 km/h', '4 road users tracked'])
        assert.ok(texts(cv).indexOf(expected) >= 0, expected + ' in ' + JSON.stringify(texts(cv)));
    // class, size and direction
    s.detectedObjects = [
        { objectId: 1, classification: 8, laneId: 1, positionX: 30, positionY: 3.5, absoluteVelocityX: 0.2, length: 0, width: 2.5, height: 0, highlighting: 0 },
        { objectId: 2, classification: 'TRUCK_WITH_TRAILER', laneId: 2, positionX: 60, positionY: 0, length: 16, width: 2.5, height: 4 },
        { objectId: 3, classification: 'MOPED', laneId: 3, positionX: 20, positionY: -3.5, absoluteVelocityX: -9, length: 2, width: 0.7, height: 1.4 },
        { objectId: 4, classification: 'SOMETHING_NEW', laneId: 3, positionX: 45, positionY: -3.5, absoluteVelocityX: 3, length: 3, width: 1.5, height: 1 },
        { objectId: 5, classification: 'constructor', laneId: 3, positionX: 70, positionY: -3.5, length: 3, width: 1.5, height: 99 }];
    m = build(false);
    assert.deepEqual(m.objects.map(o => [o.kind, o.label, o.len, o.wid, o.hgt, o.state, o.oncoming]), [['bus', 'Bus', 12, 2.5, 3.1, 'stopped', false],
        ['truck', 'Truck with trailer', 16, 2.5, 4, '', false], ['bike', 'Moped', 2, 0.7, 1.4, 'moving', true], ['other', 'Road user', 3, 1.5, 1, 'moving', false],
        ['other', 'Road user', 3, 1.5, 1.5, '', false]]);
    assert.ok(Math.abs(m.objects[2].yaw - Math.PI) < 1e-9 && m.objects[2].speed === 9, 'a speed against the car\'s direction: oncoming, turned round');
    assert.equal(m.objects[1].speed, null);
    drawn(m);
    // with the camera's lines the added road users follow the bend of the own lane
    const lane = copy(SAMPLES['LaneBoundaries|LaneBoundaries']);
    lane.laneBoundaryFront.forEach(b => { b.baseSegment1.curvature = 0.004; });
    const bent = scene.build(snapshot({ [SCENE]: sent, 'LaneBoundaries|LaneBoundaries': lane })).objects[1];
    assert.ok(bent.y > 5 && bent.yaw > 0.1, 'moved and turned with the lane: ' + bent.y + ', ' + bent.yaw);
});

test('speeds: every moving road user shows its speed; the one ahead is set against the car\'s own speed', () => {
    const SCENE = 'SichtAbsicht|cyclicSceneUpdate', P = 'ObjectRecognitionFrontCamera2|';
    const sent = copy(SAMPLES[SCENE]), ego = sent.scene.egoVehicle, rec = copy(SAMPLES[P + 'ObjectRecognition']), mov = copy(SAMPLES[P + 'ObjectMovement']);
    const shown = extra => {
        const cv = stubCanvas();
        scene.drawScene(cv, scene.build(snapshot(Object.assign({ [SCENE]: sent, [P + 'ObjectPosition']: SAMPLES[P + 'ObjectPosition'], [P + 'ObjectRecognition']: rec, [P + 'ObjectMovement']: mov }, extra || {}))), 0);
        return texts(cv);
    };
    const has = (list, wanted) => wanted.forEach(t => assert.ok(list.indexOf(t) >= 0, t + ' in ' + JSON.stringify(list)));
    // the car at 13.4 m/s, the one ahead at 12.6 m/s with 21 m between them (sent as 27.5, from the rear axle to its middle): closing slowly
    let seen = shown();
    has(seen, ['21 m, 45 km/h', '39 m, 53 km/h', '8 m, 50 km/h', '18 m', '51 km/h', '45 km/h, closing 3 km/h', 'gap 1.6 s']);
    has(shown({ 'SignRecognitionFrontCamera|TrafficSignRecognitionFrontCamera': SAMPLES['SignRecognitionFrontCamera|TrafficSignRecognitionFrontCamera'] }),
        ['69 ft, 28 mph', '28 mph, closing 2 mph'], 'in the units of the signs once one was seen: miles an hour, and feet');
    ego.absoluteVelocityX = 12.6; has(shown(), ['45 km/h, same speed', 'gap 1.7 s']);
    ego.absoluteVelocityX = 11; has(shown(), ['45 km/h, pulling away 6 km/h', 'gap 1.9 s']);
    ego.absoluteVelocityX = 0.5; seen = shown();
    has(seen, ['45 km/h, pulling away 44 km/h']); assert.ok(!seen.some(t => /^gap /.test(t)), 'no time gap while the car hardly moves');
    delete ego.absoluteVelocityX; seen = shown();
    has(seen, ['45 km/h']); assert.ok(!seen.some(t => /closing|pulling|same speed|^gap /.test(t)), 'nothing is compared without the car\'s own speed');
    ego.absoluteVelocityX = 'fast'; assert.ok(!shown().some(t => /closing|pulling|^gap /.test(t)));
    // the one ahead has stopped: no speed of its own, and the car closes at its full speed
    ego.absoluteVelocityX = 13.4;
    rec.objectRecognitionInfo[0].statusMovement = 'STOPPED_OBJECT_MOVEMENT_DIRECTION_WAS_SAME_AS_EGOVEHICLE'; mov.objectMovementInfo[0].speedAbsoluteX = 0; mov.objectMovementInfo[0].speedAbsoluteY = 0;
    seen = shown();
    has(seen, ['21 m', 'Car, stopped', 'closing 48 km/h', 'gap 1.6 s']);
    // a road user the camera gives no speed for takes the speed BMW's scene has for it
    rec.objectRecognitionInfo[0].statusMovement = 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE';
    mov.objectMovementInfo[0] = { yawAngle: 0 };
    has(shown(), ['21 m, 45 km/h']);
    const alone = stubCanvas();
    scene.drawScene(alone, scene.build(snapshot({ [P + 'ObjectPosition']: SAMPLES[P + 'ObjectPosition'], [P + 'ObjectRecognition']: rec, [P + 'ObjectMovement']: mov })), 0);
    has(texts(alone), ['21 m', '39 m, 53 km/h']);
});

test('the car\'s own length and width come from BMW\'s scene service and set the drawing and the distance to a line', () => {
    const KEY = 'SichtAbsicht|configuration', LANES = 'LaneBoundaries|LaneBoundaries', lane = copy(SAMPLES[LANES]);
    lane.laneBoundaryFront[0].pointSegment1.y = 1.35;
    const build = (config, age) => scene.build(snapshot(config === undefined ? { [LANES]: lane } : { [LANES]: lane, [KEY]: config }, age));
    const egoLid = m => { const cv = stubCanvas(); scene.drawScene(cv, m, 0); return cv.calls[cv.colours.indexOf('#cfd6e2')]; };
    let m = build();
    assert.deepEqual(m.car, { len: 5, wid: 1.9, sent: null }); assert.equal(m.lanes[0].state, '', '0.4 m from the side of a 1.9 m wide car');
    const before = egoLid(m);
    m = build({ egoVehicleLength: 5.26, egoVehicleWidth: 2.2, extensions: [] });
    assert.deepEqual(m.car, { len: 5.26, wid: 2.2, sent: [5.26, 2.2] });
    assert.equal(m.lanes[0].state, 'near', '0.25 m from the side of a 2.2 m wide car'); assert.ok(Math.abs(m.lanes[0].gap - 0.25) < 1e-9);
    const after = egoLid(m);
    assert.ok(after[1] < before[1] - 5, 'the car is drawn wider: ' + after[1] + ' against ' + before[1]);
    const nose = scene.project(0.6, 1.1, 0.85);
    assert.ok([1, 3, 5, 7].some(i => Math.abs(after[i] - nose[0]) < 1e-6 && Math.abs(after[i + 1] - nose[1]) < 1e-6), 'and its nose stays where it was: ' + JSON.stringify(after));
    // a field: it keeps its value until it changes, however old; the lane lines of course do not
    assert.deepEqual(scene.build(snapshot({ [KEY]: { egoVehicleLength: 5.26, egoVehicleWidth: 2.2 } }, 30 * 60 * 1000)).car.sent, [5.26, 2.2]);
    // values no car has are not used, but are still shown as sent
    m = scene.build(snapshot({ [KEY]: { egoVehicleLength: 40, egoVehicleWidth: 0.3 }, 'SichtAbsicht|cyclicSceneUpdate': SAMPLES['SichtAbsicht|cyclicSceneUpdate'] }));
    assert.deepEqual(m.car, { len: 5, wid: 1.9, sent: [40, 0.3] });
    assert.equal(scene.rawText(m)[0], 'BMW scene: display, car at y 0.02 in lane 2, speed 13.4, size 40 x 0.3');
    assert.deepEqual(build({ egoVehicleWidth: 2 }).car, { len: 5, wid: 2, sent: [null, 2] });
    for (const junk of ['x', 7, null, [], { egoVehicleLength: 'long' }]) assert.deepEqual([build(junk).car.len, build(junk).car.wid], [5, 1.9]);
});

test('a line warning from BMW\'s scene goes to the lane it names', () => {
    const SCENE = 'SichtAbsicht|cyclicSceneUpdate', LANES = 'LaneBoundaries|LaneBoundaries';
    const sent = copy(SAMPLES[SCENE]), lsa = sent.scene.egoVehicle.lsaState, lane = copy(SAMPLES[LANES]);
    const build = lines => scene.build(snapshot(lines ? { [SCENE]: sent, [LANES]: lines } : { [SCENE]: sent }));
    const drawn = m => { const cv = stubCanvas(); scene.drawScene(cv, m, 0); return cv; };
    const red = cv => cv.colours.filter((c, i) => cv.calls[i][0] === 'line' && c === '#ff3b30').length;
    const note = cv => texts(cv).filter(t => /warning/.test(t))[0];
    // the car's lane is 2; the lane change warning is for the left edge of lane 1, the departure warning for the right edge of lane 3
    lsa.laneMarkingDisplayLeft = 'VISIBLE_WARNING_LANE_CHANGE'; lsa.laneMarkingLaneIdLeft = 1;
    lsa.laneMarkingDisplayRight = 'VISIBLE_WARNING_LANE_DEPARTURE'; lsa.laneMarkingLaneIdRight = 3;
    let m = build(lane);
    assert.deepEqual(m.lanes.map(l => l.state), ['', '', 'change', 'departure'], 'the outer lines, not the two of the car\'s lane');
    assert.deepEqual(m.warned.map(w => [w.side, w.kind, w.lane, w.own, w.slot, w.edge]), [['right', 'departure', 3, false, 3, null], ['left', 'change', 1, false, 2, null]]);
    let cv = drawn(m);
    assert.equal(note(cv), 'Lane departure warning, next right line of lane 3', 'the departure warning is named first');
    assert.equal(scene.rawText(m)[2], 'BMW lines: left visible warning lane change (lane 1), right visible warning lane departure (lane 3)');
    // the camera has no line at that edge: the edge of BMW's lane is drawn instead
    const two = copy(lane);
    two.laneBoundaryFront[2].modelQualifier = 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE'; two.laneBoundaryFront[3].modelQualifier = 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE';
    lsa.laneMarkingDisplayRight = 'VISIBLE';
    m = build(two);
    assert.deepEqual(m.lanes.map(l => l.state), ['', '']);
    assert.deepEqual([m.warned.length, m.warned[0].slot, Math.round(m.warned[0].edge * 100) / 100], [1, null, 5.25], 'the left edge of the lane 3.5 m to the left');
    cv = drawn(m);
    assert.ok(red(cv) > 5, 'a red line along it'); assert.equal(note(cv), 'Lane change warning, left line of lane 1');
    lsa.laneMarkingDisplayLeft = 'VISIBLE';
    assert.equal(red(drawn(build(two))), 0);
    // the car's own lane, named or not: the camera's left and right line, as before
    lsa.laneMarkingDisplayLeft = 4; lsa.laneMarkingLaneIdLeft = 2;
    assert.deepEqual(build(lane).lanes.map(l => l.state), ['departure', '', '', '']);
    delete lsa.laneMarkingLaneIdLeft;
    m = build(lane);
    assert.deepEqual(m.lanes.map(l => l.state), ['departure', '', '', '']); assert.equal(note(drawn(m)), 'Lane departure warning, left line');
    // ... and without the camera's lines the warning is still drawn and named
    lsa.laneMarkingLaneIdLeft = 2;
    m = build();
    assert.deepEqual([m.warned[0].own, m.warned[0].slot, Math.round(m.warned[0].edge * 100) / 100], [true, null, 1.75]);
    cv = drawn(m);
    assert.ok(red(cv) > 5); assert.equal(note(cv), 'Lane departure warning, left line');
    // a lane BMW names but does not list: nothing to draw, but it is said
    lsa.laneMarkingLaneIdLeft = 9;
    m = build(lane);
    assert.deepEqual(m.lanes.map(l => l.state), ['', '', '', '']); assert.equal(m.warned[0].edge, null);
    cv = drawn(m);
    assert.equal(red(cv), 0); assert.equal(note(cv), 'Lane departure warning, left line of lane 9');
    lsa.laneMarkingLaneIdLeft = 'two'; assert.deepEqual(build(lane).lanes.map(l => l.state), ['departure', '', '', ''], 'a lane id that is no number counts as none');
});

test('hands-off driving is shown as a steering wheel: grey, white or green', () => {
    const SCENE = 'SichtAbsicht|cyclicSceneUpdate', sent = copy(SAMPLES[SCENE]), ego = sent.scene.egoVehicle;
    const drawn = () => { const cv = stubCanvas(); scene.drawScene(cv, scene.build(snapshot({ [SCENE]: sent })), 0); return cv; };
    const wheel = cv => cv.colours.filter((c, i) => cv.calls[i][0] === 'circle' && cv.calls[i][1] === 43 && cv.calls[i][2] === 99);
    const words = cv => { const all = texts(cv), at = all.indexOf('Hands-off'); return at < 0 ? null : all[at + 1]; };
    for (const state of [['NOT_AVAILABLE', 'not available', '#39424f'], ['AVAILABLE', 'available', '#edf4ff'], ['ACTIVE', 'active', '#2fbf9b'], [0, 'not available', '#39424f'], [2, 'active', '#2fbf9b']]) {
        ego.hands0ff0ption60State = state[0];
        const cv = drawn();
        assert.equal(scene.build(snapshot({ [SCENE]: sent })).bmw.hands, typeof state[0] === 'number' ? ['NOT_AVAILABLE', 'AVAILABLE', 'ACTIVE'][state[0]] : state[0]);
        assert.equal(words(cv), state[1]); assert.deepEqual(wheel(cv), [state[2], '#060b14', state[2]], 'rim, opening and hub for ' + state[0]);
    }
    // the name spelled with letters is read too
    delete ego.hands0ff0ption60State; ego.handsOffOption60State = 'ACTIVE';
    assert.equal(words(drawn()), 'active');
    // not sent, or not one of the three states: no plate
    for (const junk of [undefined, 7, 'MAYBE', null, {}, []]) {
        ego.handsOffOption60State = junk;
        const cv = drawn();
        assert.equal(words(cv), null, String(junk)); assert.deepEqual(wheel(cv), []);
    }
    const none = stubCanvas();
    scene.drawScene(none, scene.build([]), 0);
    assert.equal(words(none), null, 'and none without BMW\'s scene');
});

test('weather: the kind, the range of sight and the strength are shown on a plate and over the road', () => {
    const KEY = 'Weather|RecognitionWeather';
    const with_ = value => scene.build(snapshot({ [KEY]: value }));
    const drawn = (m, now) => { const cv = stubCanvas(); scene.drawScene(cv, m, now || 0); return cv; };
    const count = (cv, what) => cv.calls.filter(c => c[0] === what).length;
    // as the test car sent it
    let m = with_({ rangeOfSightCamera: 'UNKNOWN', statusWeatherCamera: 'CLEAR', statusWeatherIntensityCamera: 0 });
    assert.deepEqual(m.sky, { kind: 'clear', sight: '', reach: null, strength: 0 }); assert.equal(m.weather, 'clear');
    const clear = drawn(m);
    assert.ok(texts(clear).indexOf('Clear') >= 0); assert.ok(!texts(clear).some(t => /^sight|strength/.test(t)));
    // rain with a strength and a range of sight, as names and as numbers
    m = with_({ rangeOfSightCamera: 'SIGHT_50_TO_100', statusWeatherCamera: 'RAIN', statusWeatherIntensityCamera: 3 });
    assert.deepEqual(m.sky, { kind: 'rain', sight: 'sight 50 to 100 m', reach: 100, strength: 3 });
    assert.deepEqual(with_({ rangeOfSightCamera: 2, statusWeatherCamera: 0, statusWeatherIntensityCamera: 3 }).sky, m.sky);
    const rain = drawn(m);
    for (const expected of ['Rain, strength 3', 'sight 50 to 100 m']) assert.ok(texts(rain).indexOf(expected) >= 0, expected);
    assert.equal(count(rain, 'line') - count(clear, 'line'), 28 + 3 * 8 + 3 - 8, 'a streak per drop, three on the symbol, and no sun rays');
    assert.ok(rain.colours.indexOf('#9fb0c488') >= 0, 'haze beyond the range of sight');
    assert.notDeepEqual(drawn(m, 300).calls.filter(c => c[0] === 'line'), rain.calls.filter(c => c[0] === 'line'), 'the rain falls');
    // snow, fog and glare
    const snow = drawn(with_({ rangeOfSightCamera: 255, statusWeatherCamera: 'SNOW', statusWeatherIntensityCamera: 0 }));
    assert.ok(count(snow, 'circle') >= 28 + 3 + 3, 'flakes, and a cloud with three more'); assert.ok(texts(snow).indexOf('Snow') >= 0);
    const fog = drawn(with_({ rangeOfSightCamera: 'SIGHT_1_TO_50', statusWeatherCamera: 'FOG', statusWeatherIntensityCamera: 1 }));
    assert.ok(texts(fog).indexOf('Fog, strength 1') >= 0 && texts(fog).indexOf('sight under 50 m') >= 0);
    assert.ok(fog.colours.filter(c => /^#9fb0c4/.test(c)).length >= 6, 'bands of haze');
    assert.ok(drawn(with_({ statusWeatherCamera: 'FOG' })).colours.indexOf('#9fb0c488') >= 0, 'fog without a range still gets haze');
    assert.ok(drawn(with_({ statusWeatherCamera: 3, statusWeatherIntensityCamera: 2 })).colours.indexOf('#fff3c466') >= 0, 'glare brightens the horizon');
    // only the range is known; nothing is known; old or broken values
    m = with_({ rangeOfSightCamera: 'SIGHT_GREATER_THAN_300', statusWeatherCamera: 255, statusWeatherIntensityCamera: 255 });
    assert.deepEqual(m.sky, { kind: '', sight: 'sight over 300 m', reach: null, strength: null });
    assert.ok(texts(drawn(m)).indexOf('Weather not known') >= 0);
    assert.equal(with_({ rangeOfSightCamera: 255, statusWeatherCamera: 255, statusWeatherIntensityCamera: 0 }).sky, null);
    assert.equal(scene.build(snapshot({ [KEY]: { statusWeatherCamera: 'RAIN' } }, 60000)).sky, null, 'weather older than ten seconds is not shown');
    assert.equal(with_({ statusWeatherCamera: { a: 1 }, rangeOfSightCamera: [] }).sky, null);
    assert.ok(!texts(drawn(scene.build([]))).some(t => /Clear|Rain|Weather not known/.test(t)));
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
    // The list counts from the rear axle; the picture from 0.6 m behind the car's nose, 3.5 m further on (4.1 m from axle to nose).
    near(at('MIDDLE_REAR', 0), 26, 0.1);                   // its tail is sent as 27.5, so its middle is 2 m further: 29.5, less 3.5
    near(at('CORNER_REAR_LEFT', 0), 26, -0.9);             // the corner is on its left, so its middle is 1 m to the right
    near(at('MIDDLE_FRONT', Math.PI), 26, 0.1);            // oncoming: its nose points at us
    near(at('MIDDLE_SIDE_RIGHT', Math.PI / 2), 23, 0.1);          // heading left: its right side is the far side, so its middle is 1 m nearer
    assert.equal(at('SIGNAL_UNFILLED', 0).x, 24, 'without a reference the position is taken as the middle (as on the test car, whose list names none)');
    // the distance shown is the gap: from the car's nose to the nearest part of the road user
    assert.ok(Math.abs(at('MIDDLE_REAR', 0).dist - 23.4) < 1e-6, 'its tail at 27.5 from the axle is 23.4 m from the nose');
    assert.ok(Math.abs(at('SIGNAL_UNFILLED', 0).dist - 21.4) < 1e-6, 'its middle at 27.5: half its 4 m less');
    assert.ok(Math.abs(at('MIDDLE_SIDE_RIGHT', Math.PI / 2).dist - 21.4) < 1e-6, 'sideways on, half its 2 m width counts');
    assert.equal(at('MIDDLE_REAR', 0).sent, 27.5, 'the number as sent is kept for the small print');
    // the older form of the list names the reference point in the position entry itself
    rec.objectRecognitionInfo[0].referencePoint = undefined; mov.objectMovementInfo[0].yawAngle = 0; pos.objectPositionInfo[0].referencePoint = 'MIDDLE_REAR';
    near(scene.build(snapshot({ 'ObjectRecognitionFrontCamera2|ObjectPosition': pos, 'ObjectRecognitionFrontCamera2|ObjectRecognition': rec,
        'ObjectRecognitionFrontCamera2|ObjectMovement': mov })).objects[0], 26, 0.1);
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
    assert.ok(Math.abs(build().lead.dist - 21.15) < 1e-6);
    rec.objectRecognitionInfo.forEach(r => { r.drivingTubeMapping = 'INITIALIZATION_UNKNOWN'; });
    assert.ok(Math.abs(build().lead.dist - 21.15) < 1e-6, 'falls back to what is within 1.3 m of straight ahead and not oncoming');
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
    for (const expected of ['SCENE', 'live from the front camera', '69 ft, 28 mph', '129 ft, 33 mph', '58 ft', '32 mph', '69', 'ft', 'Car, braking', '28 mph, closing 2 mph', 'gap 1.6 s',
        'Hands-off', 'available', 'limit 45 mph', 'road works', '45',
        'Light 3: green', 'code 2, status 0, arrow 0, quality 10, at 252 / 124 / 86', 'So far: green 60 s', 'green',
        'PARKING SENSORS', 'rear 121 at L1', 'Older signal: speed-limit class 8, unit code 1 (not decoded)',
        'Lane 3.5 m wide, 4 lines drawn', 'Left: lane, right: lane',
        'lines as sent: left 1.75 m, 0.23 deg, 62 m long | right -1.75 m, 0.23 deg, 60 m long',
        'BMW scene: display, car at y 0.02 in lane 2, speed 13.4, size 5.26 x 1.9', 'BMW lines: left visible (lane 2), right visible (lane 2)',
        'BMW lanes (id: centre / width): 1: 3.5 / 3.5, 2: 0 / 3.5, 3: -3.5 / 3.5',
        'BMW users, 5 (lane: x / y, speed): truck 1: 40.5 / 3.7, 14.8 | car 3: 14.1 / -3.6, 13.9', 'lanes beside: 2nd left 0.9 oncoming | left 0.97 same way | right 0.96 same way | 2nd right 0.3', 'Cruise control active, following, set 30, now 21.2',
        'ahead as sent: 27.5, long 4.5 | gap 21.14 m | cruise control 21.2 | older signal 28'])
        assert.ok(shown.indexOf(expected) >= 0, expected + ' in ' + JSON.stringify(shown));
    assert.ok(shown.some(t => /^8 road users tracked, data \d+ ms old$/.test(t)));
    const plain = stubCanvas(), noScene = scene.build(drive.snapshot.filter(s => s.name !== 'SichtAbsicht'));
    scene.drawScene(plain, noScene, 0);
    assert.ok(texts(plain).some(t => /Older signal: value 28, lights on/.test(t)), 'without BMW\'s scene the older signal is shown');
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

test('the navigation\'s lane row: its lanes from left to right, the arrows, the lanes to take and the car\'s lane', async () => {
    const ROW = 'Guidance|currentLaneGuiding';
    const row = value => scene.laneRow(snapshot({ [ROW]: value }));
    let r = row(copy(SAMPLES[ROW]));
    assert.deepEqual(r.lanes.map(l => [l.take, l.other, l.on]), [[[], ['STRAIGHT_ON'], false], [[], ['STRAIGHT_ON'], false], [['SLIGHT_RIGHT'], ['STRAIGHT_ON'], true], [['SLIGHT_RIGHT'], [], true]]);
    assert.deepEqual([r.car, r.best, r.moreLeft, r.moreRight, r.markers], [1, 2, false, false, ['DASHED', 'DASHED', 'SOLID']]);
    assert.equal(scene.rowText(r), 'S | [S] | sR+S* | sR*', 'in letters: the car\'s lane in brackets, a star on each lane to take');
    // numbers in place of names, one direction in place of a list, and the value wrapped
    r = row({ value: { rows: [{ lanes: [{ directionToFollow: 2, otherDirections: 1, isHighlighted: 1, additionalLaneInfo: 3 }, { directionToFollow: 0, otherDirections: [1, 5], isHighlighted: false, additionalLaneInfo: 0 }], laneMarkers: [2] }], carPositionLaneIndex: 0 } });
    assert.deepEqual(r.lanes, [{ take: ['LEFT'], other: ['STRAIGHT_ON'], on: true, info: 'HOV' }, { take: [], other: ['STRAIGHT_ON', 'RIGHT'], on: false, info: 'NONE' }]);
    assert.equal(scene.rowText(r), '[L+S* hov] | S+R');
    // an entry marked "ellipsis" is not a lane: it stands for more lanes on that side, and the car's place is counted without it
    const lane = info => ({ directionToFollow: 'STRAIGHT_ON', otherDirections: [], isHighlighted: false, additionalLaneInfo: info || 'NONE', directionsToFollow: ['STRAIGHT_ON'] });
    r = row({ rows: [{ lanes: [lane('ELLIPSIS'), lane(), lane(), lane()], laneMarkers: [] }], carPositionLaneIndex: 2 });
    assert.deepEqual([r.lanes.length, r.moreLeft, r.moreRight, r.car, r.sentCar], [3, true, false, 1, 2]); assert.equal(scene.rowText(r), '... S | [S] | S');
    // a place outside the row is no place: the row is still there, the car's lane is not known
    r = row({ rows: [{ lanes: [lane(), lane()], laneMarkers: [] }], carPositionLaneIndex: 255 });
    assert.deepEqual([r.car, r.sentCar, r.lanes.length], [null, 255, 2]); assert.equal(scene.rowText(r), 'S | S');
    // no row while the navigation shows none
    assert.equal(row({ rows: [], carPositionLaneIndex: 0 }), null); assert.equal(row({ rows: [{ lanes: [] }] }), null); assert.equal(scene.laneRow(snapshot({})), null);
    // in the picture's data, and in the small print with what the drive view made of it
    const m = scene.build(await simulated());
    assert.equal(m.nav.row.lanes.length, 4); assert.equal(m.nav.guiding, true);
    const print = scene.navText(Object.assign(m, { guided: { used: true, added: 1, car: 1, how: 'as the navigation says', why: '' } }));
    assert.ok(print.indexOf('navigation lanes: S | [S] | sR+S* | sR* (car 1, best 2 as sent)') >= 0, JSON.stringify(print));
    assert.ok(print.indexOf('lane row drawn: +1 lane your way, car in lane 2 of 4 from the left, as the navigation says') >= 0, JSON.stringify(print));
    assert.ok(scene.navText(Object.assign(m, { guided: { used: false, why: 'the row does not fit the lanes the car reports' } })).indexOf('lane row not drawn: the row does not fit the lanes the car reports') >= 0);
    // the rows further along the route (the cluster stacks them above the first): kept in order, with the stretch each holds for as sent
    r = row(copy(SAMPLES[ROW]));
    assert.equal(r.next.length, 1); assert.deepEqual(r.next[0].lanes.map(l => [l.take, l.other, l.on]), [[[], ['STRAIGHT_ON'], false], [[], ['STRAIGHT_ON'], false], [['RIGHT'], [], true]]);
    assert.deepEqual([r.len, r.toGo, r.next[0].len, r.next[0].toGo, r.next[0].markers], [420, 8650, 180, 8230, ['DASHED', 'SOLID']]);
    assert.equal(r.next[0].car, undefined, 'the car\'s lane is a place in the first row only');
    assert.ok(print.indexOf('then: -/S | -/S | R* (length 180, 8230 to go; this row 420, 8650)') >= 0, JSON.stringify(print.filter(t => /^then/.test(t))));
    // as on the test car on 2026-12-01: two lanes straight on, and after them three with a right-turn lane that is not the route's
    r = row({ rows: [{ lanes: [lane(), Object.assign(lane(), { isHighlighted: true })], laneMarkers: ['DASHED'] },
        { lanes: [lane(), lane(), { directionToFollow: 'NONE', otherDirections: ['RIGHT'], isHighlighted: false, additionalLaneInfo: 'NONE', directionsToFollow: [] }], laneMarkers: ['DASHED', 'SOLID'] }], carPositionLaneIndex: 1 });
    assert.equal(scene.rowText(r), 'S | [S*]'); assert.deepEqual(r.next.map(n => n.lanes.length), [3]); assert.deepEqual(r.next[0].lanes[2], { take: [], other: ['RIGHT'], on: false, info: 'NONE' });
    // the two older lane signals are shown as sent when they arrive, and used for nothing
    const old = scene.build(snapshot({ 'LaneGuiding|laneGuiding': { currentGuidingHighlightedLanes: 12, currentGuidingBestLanes: 8, currentLane: 3, nextGuidingHighlightedLanes: 0, laneShift: 0, statusLaneGuiding: 'LANEGUIDINGOKACTIVE' },
        'FeedbackLaneGuiding|correctionDataLaneGuiding': { currentNumberOfLanes: 5, currentLane: 3, nextNumberOfLanes: 4, useXPadData: 'DATA_VALID' } }));
    assert.deepEqual(old.nav.laneSignals, ['lane signal to the cluster: car in lane 3, shown 1100, best 1000, shift 0, laneguidingokactive', 'lane word from the car: 5 lanes, car in lane 3, next 4 lanes, data valid']);
    assert.equal(old.nav.row, null);
});
