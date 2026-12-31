'use strict';
// What the front camera and BMW's own Assisted Driving scene report: lane lines
// and road users, in metres, x ahead of the car and y to its left.
//
// Taken unchanged from Road Sight 0.9.8 (scene.js), where it has run on a 2020
// G12. Copyright (c) 2026 Raslin777, MIT License. Its notes on what is known
// from the car and what is assumed are kept with it.
const { gapFor } = require('./drive_gauge');
const EGO_NOSE = 0.6;
const FRESH_MS = 1500;        // lanes and objects arrive about 17 times a second; older values are not drawn
const RANGE = 120, BACK = 8, MAX_LIST = 20;
const OBJECTS = 'ObjectRecognitionFrontCamera2';

/* ---------- reading values ---------- */
function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
function flag(v) { return v === true || v === 1 || v === 'true'; }
function list(v) { return Array.isArray(v) ? v : []; }
function unfilled(v) { return v === 255 || v === 'SIGNAL_UNFILLED' || v === undefined || v === null; }
// Enum values arrive as names; a number is looked up in the same order the catalog lists them.
function name(v, table) {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && table && table[v] !== undefined) return table[v];
    return v === undefined || v === null ? '' : String(v);
}
// The object that holds `key`: the value itself or a wrapper one or two levels down.
function holder(v, key, depth) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    if (v[key] !== undefined) return v;
    if ((depth || 0) >= 2) return null;
    const keys = Object.keys(v);
    for (let i = 0; i < keys.length; i++) { const found = holder(v[keys[i]], key, (depth || 0) + 1); if (found) return found; }
    return null;
}
function latest(snapshot, service, member) {
    for (let i = 0; i < snapshot.length; i++) {
        if (snapshot[i].name !== service) continue;
        const members = snapshot[i].members;
        for (let k = 0; k < members.length; k++) if (members[k].name === member) return members[k].count ? members[k] : null;
    }
    return null;
}
function fresh(member, limit, key) {
    if (!member || member.age === null || member.age === undefined || member.age > limit) return null;
    return holder(member.value, key);
}

const OBJECT_TYPE = ['PEDESTRIAN', 'CYCLIST', 'BIKE_MOTORBIKE_MOPED', 'CAR_WITH_OR_WITHOUT_TRAILER', 'TRUCK_BUS_VAN',
    'OTHER_VEHICLE_CUSTOMARY_ROAD_USER_ACCORDING_TO_SCENE_CATALOGUE', 'UNKNOWN'];
const KIND = { PEDESTRIAN: 'pedestrian', CYCLIST: 'cyclist', BIKE_MOTORBIKE_MOPED: 'bike', CAR_WITH_OR_WITHOUT_TRAILER: 'car', TRUCK_BUS_VAN: 'truck' };
//                length, width, height when the camera gives none
const SIZE = { pedestrian: [0.6, 0.6, 1.75], cyclist: [1.8, 0.6, 1.7], bike: [2.1, 0.8, 1.5], car: [4.5, 1.85, 1.5], van: [5.4, 2, 2.3], truck: [9, 2.5, 3.3],
    bus: [12, 2.55, 3.1], other: [3, 1.6, 1.5] };
const LABEL = { pedestrian: 'Pedestrian', cyclist: 'Cyclist', bike: 'Motorbike', car: 'Car', van: 'Van', truck: 'Truck or bus', bus: 'Bus', other: 'Road user' };
const MOVEMENT = { 0: 'STATIONARY_OR_PARKING_OBJECT_UNKNOWN', 1: 'STOPPED_OBJECT_MOVEMENT_DIRECTION_WAS_ONCOMING',
    2: 'STOPPED_OBJECT_MOVEMENT_DIRECTION_WAS_SAME_AS_EGOVEHICLE', 3: 'STOPPED_OBJECT_MOVEMENT_DIRECTION_WAS_CROSSING',
    4: 'MOVING_OBJECT_MOVEMENT_DIRECTION_ONCOMMING', 5: 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE',
    6: 'MOVING_OBJECT_MOVEMENT_DIRECTION_CROSSING', 8: 'STATIONARY_OR_PARKING_OBJECT_ONCOMING',
    9: 'STATIONARY_OR_PARKING_OBJECT_SAME_AS_EGOVEHICLE', 10: 'STATIONARY_OR_PARKING_OBJECT_CROSSING' };
const TUBE = ['INITIALIZATION_UNKNOWN', 'OBJECT_IN_EGO_LANE', 'OBJECT_IN_NEXT_LANE_LEFT', 'OBJECT_IN_NEXT_BUT_ONE_LANE_LEFT',
    'OBJECT_IN_NEXT_LANE_RIGHT', 'OBJECT_IN_NEXT_BUT_ONE_LANE_RIGHT'];
const REFERENCE = ['CORNER_FRONT_LEFT', 'MIDDLE_FRONT', 'CORNER_FRONT_RIGHT', 'MIDDLE_SIDE_RIGHT', 'CORNER_REAR_RIGHT', 'MIDDLE_REAR',
    'CORNER_REAR_LEFT', 'MIDDLE_SIDE_LEFT'];
// where the reported point sits on the object: [towards its front, towards its left], each -1..1
const REFERENCE_AT = { CORNER_FRONT_LEFT: [1, 1], MIDDLE_FRONT: [1, 0], CORNER_FRONT_RIGHT: [1, -1], MIDDLE_SIDE_RIGHT: [0, -1],
    CORNER_REAR_RIGHT: [-1, -1], MIDDLE_REAR: [-1, 0], CORNER_REAR_LEFT: [-1, 1], MIDDLE_SIDE_LEFT: [0, 1] };
const FLASH = ['INITIALIZATION_STATUS_UNKNOWN', 'NO_FLASHING', 'FLASHING_LEFT', 'FLASHING_RIGHT', 'HAZARD_FLASHING'];
const BRAKE = ['INITIALIZATION_STATUS_UNKNOWN', 'NO_BRAKING', 'REGULAR_BRAKING', 'HEAVY_BREAKING'];
const LINE_TYPE = ['UNKNOWN', 'DASHED', 'SOLID', 'DOTTED', 'ROAD_EDGE', 'DOUBLE_LINE_CROSSABLE', 'DOUBLE_LINE_UNCROSSABLE',
    'MULTIPLE_LINES_CROSSABLE', 'MULTIPLE_LINES_UNCROSSABLE', 'CURB', 'SNOW_EDGE', 'STRUCTURED'];
const LINE_COLOUR = ['UNKNOWN', 'WHITE', 'YELLOW', 'BLUE', 'GREEN', 'RED'];
const MODEL = ['LANE_BOUNDARY_MODEL_AVAILABLE', 'LANE_BOUNDARY_MODEL_AVAILABLE_REDUCED', 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE'];
const STATUS = ['ELEMENT_MEASURED_FIRST_TIME_ELEMENT_NEW', 'ELEMENT_MEASURED_FIRST_TIME_ELEMENT_NEW_PARTLY_OCCLUDED', 'ELEMENT_MEASURED',
    'ELEMENT_MEASURED_PARTLY_OCCLUDED', 'ELEMENT_PREDICTED', 'ELEMENT_PREDICTED_PARTLY_OCCLUDED'];
// ... and of a road user in the camera's list, which has a shorter table of its own (the interface catalog; no value of it has been seen on a car)
const OBJECT_STATUS = ['ELEMENT_MEASURED_FIRST_TIME_ELEMENT_NEW', 'ELEMENT_MEASURED', 'ELEMENT_PREDICTED'];
const FORM = { 0: 'INITIALIZATION_STATUS_UNKNOWN', 2: 'ROUND', 3: 'TRIANGLE', 4: 'RECTANGLE', 5: 'DIAMOND' };
const UNIT = ['INITIALIZATION_STATUS_UNKNOWN', 'KM_H', 'MPH'];
const WEATHER = ['RAIN', 'SNOW', 'FOG', 'GLARE', 'CLEAR'];
const SIGN_TYPE = { 5: 'SPEED_LIMIT', 20: 'STOP_SIGN', 21: 'GIVE_WAY' };
const VISIBILITY = ['REGULAR_ENVIRONMENT_CONDITIONS', 'RAIN_SNOW', 'FOG', 'CAMERA_COVERED'];

function pretty(text) {
    return String(text || '').replace(/^DS_/, '').replace(/_+/g, ' ').trim().toLowerCase();
}

/* ---------- lane lines ---------- */
// The car sends four lines in a fixed order. The head unit's own positioning service reads them
// as the left and right line of the car's lane, then the next line to the left and to the right
// (LaneBoundariesImpl::onLaneBoundariesEvent in libnavsens_mgu.so, firmware 21-11).
const SLOT = ['left', 'right', 'next left', 'next right'];
// A line's angle arrives in DEGREES. On the test car a certain, measured line on a straight road
// came with angle 0.4478: as radians that would be 26 degrees across the lane. Versions up to
// 0.4.1 took it as radians, which threw the lines across the picture (0.4.0) and then left most
// of them out (0.4.1). No program in the head unit uses the angle, so this rests on the car's
// values, not on BMW's code.
const DEG = Math.PI / 180;
// Each part of a line carries "invalid" flags: bit n set means the part's n-th number is not
// given, and the unused bits are set as well. Read off the test car: 252 for a point, a base and
// a first piece that were all given, 255 for a second piece that was not, and 254 for the line
// itself (existence probability given, the two vertical curvatures not).
function invalid(flags, bit) { return typeof flags === 'number' && isFinite(flags) && ((flags >> bit) & 1) === 1; }
function given(value, flags, bit) { return invalid(flags, bit) ? null : num(value); }
// The state of a line of the own lane, shown by its colour the way the instrument cluster tints
// its two lane "rails". The rule is this app's own: the distance from the car's side to the line.
// The car's width is the one BMW's scene service gives; without it, the test car's body (ownCar).
const CAR = { len: 5, wid: 1.9 };   // metres, used until the car says otherwise
// Where the camera's list of road users counts from. The number it sends is not the gap to the road
// user. Read off three photos that show the app's number and the vehicle itself through the
// windscreen (2026-11-28 and 2026-12-01): 11 was sent with about 4 m between the bumpers, 14 with
// about 6 m, and a car crossing some 30 m off was sent as 30, which rules out feet. That fits
// metres counted from the middle of the own car's rear axle (BMW's usual zero point) to the middle
// of the road user: on the test car 4.1 m from the axle to the nose, plus half the other vehicle.
// Good to about a metre and a half; no number of the list itself has been photographed.
// The owner has since reported, three times, road users at about half the distance shown. From 0.9.7 the app
// measures what the number counts in against the car's own speed (gauge.js); this reading is what is drawn while
// that measurement says metres, or says nothing yet.
const AXLE = { nose: 4.1, share: 0.78 };   // rear axle to the nose: on the test car (G12), and as a share of a length the car sends
const NEAR_LINE = 0.3;   // the car's side closer than this to the line: amber
const ON_LINE = 0.05;    // closer than this, or over it: red
// What a line must keep to before it is drawn as a lane line: one the car drives along is within
// a few degrees of its direction and bends gently.
const LINE = {
    sure: 0.5,       // the camera's own existence probability, 0 to 1
    angle: 12,       // degrees off the car's direction
    curve: 0.03,     // 1/m, a bend of 33 m radius
    change: 0.002,   // 1/m2, how fast the bend may tighten
    aside: 12,       // metres to the side at the car
    short: 3         // metres of line the camera vouches for
};
// A line is two joined curve pieces: offset, heading and curvature at its start, and how fast the
// curvature changes in each piece. Returns the line, { out: why } for one the camera reports but
// that is not drawn, or null for an empty place in the list. Both carry `raw`, the numbers as sent.
// `half` is half the car's width.
function boundary(b, props, slot, half) {
    if (!b || typeof b !== 'object') return null;
    const start = b.pointSegment1 || {}, base = b.baseSegment1 || {}, one = b.parametersSegment1 || {}, two = b.parametersSegment2 || {};
    const y0 = given(start.y, start.commonPoint2DInvalidFlags, 1);
    if (y0 === null) return null;
    const quality = name(b.modelQualifier, MODEL);
    if (quality === 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE' || unfilled(b.modelQualifier)) return null;
    if (b.statusMeasurement === 255 || b.statusMeasurement === 'SIGNAL_UNFILLED') return null;
    const prob = given(b.existenceProbability, b.laneBoundaryInvalidFlags, 0);
    if (prob !== null && prob < 0.05) return null;
    const length = n => (n === null || n < 0 ? 0 : Math.min(n, RANGE));
    const fb = base.commonClothoidBaseInvalidFlags, f1 = one.commonClothoidParametersInvalidFlags, f2 = two.commonClothoidParametersInvalidFlags;
    const x0 = given(start.x, start.commonPoint2DInvalidFlags, 0) || 0, deg = given(base.angle, fb, 0), c = given(base.curvature, fb, 1) || 0;
    const k1 = given(one.curvatureChange, f1, 0) || 0, k2 = given(two.curvatureChange, f2, 0) || 0;
    // The far piece is only used when it is given and its bend is believable. Whether its length
    // is its own or is counted from the start of the line is not known; it is taken as counted
    // from the start, the reading that never draws further than the camera vouches for. The test
    // car sent no far piece in the one message that was read.
    const l1 = length(given(one.validLength, f1, 1)), reach = Math.max(l1, Math.abs(k2) > LINE.change ? 0 : length(given(two.validLength, f2, 1)));
    if (reach <= 0) return null;
    const raw = { slot: slot, y: y0, deg: deg, len: reach };
    const out = why => ({ out: why, raw: raw });
    if (reach < LINE.short) return out('too short');
    if (prob !== null && prob < LINE.sure) return out('unsure (' + Math.round(prob * 100) + '%)');
    if (deg !== null && Math.abs(deg) > LINE.angle) return out(Math.round(Math.abs(deg)) + ' deg off');
    if (Math.abs(y0) > LINE.aside) return out('too far aside');
    if (Math.abs(c) > LINE.curve || Math.abs(k1) > LINE.change) return out('too curved');
    const info = props && props.typeInfo || {};
    // the camera is carrying the line on from memory instead of seeing it
    const predicted = /PREDICTED/.test(name(b.statusMeasurement, STATUS));
    // How far the car's side is from a line of its own lane; below zero the car is over the line.
    const gap = slot === 0 ? y0 - half : slot === 1 ? -y0 - half : null;
    // The sideways offset is the number BMW's own software relies on, so a line without an angle
    // is still drawn, straight ahead.
    return { x0: x0, y0: y0, a: (deg || 0) * DEG, c: deg === null ? 0 : c, k1: deg === null ? 0 : k1, k2: deg === null ? 0 : k2, l1: l1,
        start: x0 - BACK, end: x0 + reach, slot: slot, raw: raw, predicted: predicted,
        type: name(info.type, LINE_TYPE) || 'UNKNOWN', colour: name(props && props.color, LINE_COLOUR) || 'UNKNOWN',
        gap: gap, state: gap === null || predicted ? '' : gap < ON_LINE ? 'on' : gap < NEAR_LINE ? 'near' : '' };
}
// Sideways position of a line at distance x ahead.
function laneY(b, x) {
    const s = x - b.x0;
    if (s <= b.l1) return b.y0 + b.a * s + b.c * s * s / 2 + b.k1 * s * s * s / 6;
    const l = b.l1, t = s - l;
    const y = b.y0 + b.a * l + b.c * l * l / 2 + b.k1 * l * l * l / 6, heading = b.a + b.c * l + b.k1 * l * l / 2, curve = b.c + b.k1 * l;
    return y + heading * t + curve * t * t / 2 + b.k2 * t * t * t / 6;
}
function lanes(snapshot, half) {
    const v = fresh(latest(snapshot, 'LaneBoundaries', 'LaneBoundaries'), FRESH_MS, 'laneBoundaryFront');
    if (!v) return { lines: [], out: [], raw: [], width: null, visibility: '', routing: '' };
    const props = list(v.laneBoundaryPropertiesFront), road = v.laneRecognitionFront || {};
    const read = list(v.laneBoundaryFront).slice(0, 8).map((b, i) => boundary(b, props[i], i, half)).filter(Boolean);
    const lines = read.filter(l => !l.out), width = given(road.widthEgoLane, road.laneRecognitionInvalidFlags, 0);
    return { lines: lines, out: read.filter(l => l.out).map(l => l.out), raw: read.map(l => l.raw),
        width: width !== null && width > 1.5 && width < 7 ? width : null,
        visibility: unfilled(road.visibilityConditions) ? '' : name(road.visibilityConditions, VISIBILITY),
        routing: unfilled(road.routing) ? '' : name(road.routing) };
}
// The head unit runs a program, SAbController ("Sicht/Absicht"), that takes the assistance
// computer's raw data, filters it and sends out a finished scene for the Assisted Driving View:
// which lanes there are (centre and width), the road users it chose to show (class, lane,
// position, size, highlight), how each line of the own lane is to be shown (including the lane
// departure and lane change warnings), a lane-change manoeuvre and the cruise control's state.
// This reads that scene. It reaches an app: with 0.5.1 on the test car its road users and the
// hands-off plate showed (the owner's report, 2026-11-29). No value of it has been photographed,
// so its units and zero point are still taken as assumed (metres, x ahead, y left, lanes and
// road users in one frame in which the own car sits at egoVehicle.positionY).
const DISPLAY = ['DO_NOT_DISPLAY', 'DISPLAY', 'DISPLAY_REDUCED'];
const MARKING = ['NOT_VISIBLE', 'VISIBLE', 'VISIBLE_REDUCED', 'VISIBLE_WARNING_LANE_CHANGE', 'VISIBLE_WARNING_LANE_DEPARTURE'];
const MANEUVER = ['NO_MANEUVER', 'LANE_CHANGE_LEFT', 'LANE_CHANGE_RIGHT', 'LANE_CHANGE_SEARCH_LEFT', 'LANE_CHANGE_SEARCH_RIGHT'];
const ACC_STATE = ['OFF', 'ACTIVE', 'OVERRULED', 'TAKE_OVER_REQUEST', 'STANDBY'];
const FOLLOW = ['NOT_FOLLOWING', 'FOLLOWING', 'REQUEST_START_DRIVING', 'OVERRULED', 'TAKE_OVER_REQUEST'];
const HIGHLIGHT = ['NONE', 'FOLLOWING', 'WARNING'];
const SCENE_CLASS = { 0: 'MOTORBIKE', 1: 'MOPED', 2: 'CYCLIST', 3: 'CAR_WITHOUT_TRAILER', 4: 'CAR_WITH_TRAILER', 5: 'VAN', 6: 'TRUCK', 7: 'TRUCK_WITH_TRAILER', 8: 'BUS', 255: 'UNKNOWN' };
const HANDS_OFF = ['NOT_AVAILABLE', 'AVAILABLE', 'ACTIVE'];
// What BMW's class of a road user is drawn as, and what it is called.
const SCENE_LOOK = { MOTORBIKE: ['bike', 'Motorbike'], MOPED: ['bike', 'Moped'], CYCLIST: ['cyclist', 'Cyclist'], CAR_WITHOUT_TRAILER: ['car', 'Car'],
    CAR_WITH_TRAILER: ['car', 'Car with trailer'], VAN: ['van', 'Van'], TRUCK: ['truck', 'Truck'], TRUCK_WITH_TRAILER: ['truck', 'Truck with trailer'], BUS: ['bus', 'Bus'] };
function lookOf(kind) { return Object.prototype.hasOwnProperty.call(SCENE_LOOK, kind) ? SCENE_LOOK[kind] : ['other', 'Road user']; }
const SCENE_MS = 2000;
function bmwScene(snapshot) {
    const v = fresh(latest(snapshot, 'SichtAbsicht', 'cyclicSceneUpdate'), SCENE_MS, 'egoVehicle');
    if (!v || !v.egoVehicle || typeof v.egoVehicle !== 'object') return null;
    const ego = v.egoVehicle, lsa = ego.lsaState && typeof ego.lsaState === 'object' ? ego.lsaState : {};
    const acc = ego.accState && typeof ego.accState === 'object' ? ego.accState : {}, egoY = num(ego.positionY) || 0;
    const lanes = list(v.lanes).map(l => (l && typeof l === 'object' ? { id: num(l.laneId), on: flag(l.available), y: num(l.centerY), wide: num(l.width) } : null))
        .filter(l => l && l.on && l.y !== null && l.wide !== null && l.wide > 1.5 && l.wide < 7 && Math.abs(l.y) < 30).slice(0, 8)
        .map(l => ({ id: l.id, y: l.y - egoY, wide: l.wide }));
    // speed: along the road, over the ground (the name says "absolute"), taken as metres per second
    const objects = list(v.detectedObjects).map(o => (o && typeof o === 'object' ? { id: num(o.objectId), kind: name(o.classification, SCENE_CLASS), lane: num(o.laneId),
        x: num(o.positionX), y: num(o.positionY), len: within(o.length, 0.2, 30, 0), wid: within(o.width, 0.2, 5, 0), hgt: within(o.height, 0.3, 5, 0),
        speed: within(o.absoluteVelocityX, -100, 100, null), mark: name(o.highlighting, HIGHLIGHT) } : null))
        .filter(o => o && o.x !== null && o.y !== null && o.x > -BACK && o.x < 200 && Math.abs(o.y) < 40 && (o.len > 0 || o.wid > 0)).slice(0, MAX_LIST)
        .map(o => {
            // Sideways, BMW's number is taken as measured in the same frame as its lanes. BMW also names the
            // lane each road user is in. Where the two contradict each other (the number puts it well outside
            // the lane BMW names) and the number fits as a distance from that lane's middle, it is read that
            // way: a road user BMW has in the next lane is then not drawn in the car's own.
            const lane = o.lane === null ? null : lanes.filter(l => l.id === o.lane)[0] || null, reach = lane ? lane.wide / 2 + 0.8 : 0;
            const byLane = !!lane && Math.abs(o.y - egoY - lane.y) > reach && Math.abs(o.y) <= reach;
            return Object.assign(o, { sent: o.y, y: byLane ? lane.y + o.y : o.y - egoY, byLane: byLane, look: lookOf(o.kind)[0], label: lookOf(o.kind)[1] });
        });
    const manoeuvre = name(lsa.lsaManeuver, MANEUVER), following = name(acc.followingState, FOLLOW);
    // the catalog spells this member with zeros in place of two of its letters
    const hands = name(ego.hands0ff0ption60State !== undefined ? ego.hands0ff0ption60State : ego.handsOffOption60State, HANDS_OFF);
    return { display: name(v.displayState, DISPLAY), egoY: egoY, egoLane: num(ego.laneId), speed: within(ego.absoluteVelocityX, -100, 100, null),
        lanes: lanes, objects: objects,
        left: name(lsa.laneMarkingDisplayLeft, MARKING), right: name(lsa.laneMarkingDisplayRight, MARKING),
        leftLane: num(lsa.laneMarkingLaneIdLeft), rightLane: num(lsa.laneMarkingLaneIdRight),
        change: /LEFT/.test(manoeuvre) ? 'left' : /RIGHT/.test(manoeuvre) ? 'right' : '', searching: /SEARCH/.test(manoeuvre),
        hands: HANDS_OFF.indexOf(hands) >= 0 ? hands : '',
        acc: name(acc.accState, ACC_STATE), following: following, wanted: num(acc.desiredDistance), actual: num(acc.actualDistance) };
}
// The own car's length and width, as BMW's scene service gives them for its own view. A field:
// sent on subscribing and when it changes, so it is used whatever its age. Not seen on a car, and
// whether the width counts the mirrors is not known. Without it the test car's body is used.
function ownCar(snapshot) {
    const m = latest(snapshot, 'SichtAbsicht', 'configuration');
    const v = m && (holder(m.value, 'egoVehicleLength') || holder(m.value, 'egoVehicleWidth'));
    if (!v) return { len: CAR.len, wid: CAR.wid, sent: null };
    return { len: within(v.egoVehicleLength, 3, 7, CAR.len), wid: within(v.egoVehicleWidth, 1.4, 2.6, CAR.wid), sent: [num(v.egoVehicleLength), num(v.egoVehicleWidth)] };
}
// BMW's scene lists the road users its Assisted Driving View shows, each with the lane it is in.
// One the camera's own list has too stays the camera's box, which knows brake lights and
// indicators; it takes BMW's highlight and, where the camera gives no speed, BMW's. One the camera
// does not have is added as a vehicle of its own, so that traffic in the lanes beside the car is
// drawn. Assumed, not confirmed: BMW's position is the middle of the road user, in metres, on a
// road drawn straight (the bend of the own lane is added back).
//
// BMW's scene is a picture for its own view, not a measurement: its program has settings that
// squeeze distances so that far road users fit the view, and that carry a lost road user on by
// prediction. Drawn beside the camera's list as it is, the same vehicle then stands twice: once
// where the camera sees it and once nearer, in the same lane, moving at another pace. So:
// - A road user of BMW's is the camera's one when it is in the same lane (within TWIN.across
//   sideways, both measured from the road's line) and stands where BMW's squeezing could have
//   put it: no more than TWIN.along beyond the camera's, and nearer by no more than TWIN.along
//   plus, beyond the first TWIN.near metres, what squeezing down to TWIN.squeeze would make.
//   Where several fit, the best fit is taken first.
// - In the car's own lane, beyond the patch right in front of the car that the camera cannot
//   see (TWIN.near), nothing of BMW's is put in front of a road user the camera reports there:
//   the camera would have seen it. Beside the own lane a road user only BMW has stays drawn.
const TWIN = { across: 1.6, along: 6, squeeze: 0.3, near: 10, own: 1.75 };
// BMW's word on the lane of one of its road users, in the camera's terms: the car's own lane, another one, or not said.
function tubeOf(o, bmw) { return o.lane === null || bmw.egoLane === null ? '' : o.lane === bmw.egoLane ? 'OBJECT_IN_EGO_LANE' : 'OBJECT_IN_ANOTHER_LANE'; }
function mergeUsers(users, bmw, curve) {
    if (!bmw) return users;
    const out = users.slice(), flat = u => u.y - curve(u.x), options = [], got = {}, used = {};
    bmw.objects.forEach((o, j) => users.forEach((u, i) => {
        const dy = Math.abs(flat(u) - o.y);
        if (dy <= TWIN.across && o.x <= u.x + TWIN.along && u.x <= o.x + TWIN.along + Math.max(0, o.x - TWIN.near) * (1 / TWIN.squeeze - 1)) options.push({ o: j, u: i, d: Math.abs(u.x - o.x) + dy });
    }));
    options.sort((p, q) => p.d - q.d);
    options.forEach(c => { if (got[c.o] === undefined && !used[c.u]) { got[c.o] = c.u; used[c.u] = true; } });
    bmw.objects.forEach((o, j) => {
        const y = o.y + curve(o.x);
        if (got[j] !== undefined) {
            const twin = users[got[j]];
            twin.mark = o.mark;
            if (twin.speed === null && o.speed !== null) twin.speed = Math.abs(o.speed);
            return;
        }
        if (o.x > TWIN.near && Math.abs(o.y) < TWIN.own && users.some(u => u.x > o.x && Math.abs(flat(u)) < TWIN.own && Math.abs(flat(u) - o.y) <= TWIN.across)) return;
        const look = lookOf(o.kind), size = SIZE[look[0]], back = o.speed !== null && o.speed < -2;
        out.push({ id: o.id, kind: look[0], label: look[1], x: o.x, y: y, dist: o.x, side: y, yaw: (back ? Math.PI : 0) + Math.atan(curve(o.x + 1) - curve(o.x)),
            len: o.len || size[0], wid: o.wid || size[1], hgt: o.hgt || size[2], tube: tubeOf(o, bmw),
            state: o.speed === null ? '' : Math.abs(o.speed) > 0.5 ? 'moving' : 'stopped', oncoming: back, crossing: false,
            speed: o.speed === null ? null : Math.abs(o.speed), brake: 0, flash: '', mark: o.mark, scene: true });
    });
    return out;
}
function within(v, low, high, fallback) { const n = num(v); return n !== null && n > low && n < high ? n : fallback; }
// `scale` (from 0.9.7): what the camera's number along the road is divided by, where the app has measured that it
// does not count in metres, or the owner has set it (gauge.js). 1 or nothing: the reading above, unchanged.
function objects(snapshot, car, scale) {
    const k = typeof scale === 'number' && isFinite(scale) && scale > 0 ? scale : 1;
    const event = (member, key) => fresh(latest(snapshot, OBJECTS, member), FRESH_MS, key) || {};
    const pos = event('ObjectPosition', 'objectPositionInfo');
    const places = list(pos.objectPositionInfo);
    if (!places.length) return [];
    const sizes = list(pos.objectDimensionInfo);
    const kinds = list(event('ObjectRecognition', 'objectRecognitionInfo').objectRecognitionInfo);
    const moves = list(event('ObjectMovement', 'objectMovementInfo').objectMovementInfo);
    const cams = list(event('ObjectSensorSpecificFrontCamera', 'objectFrontCameraInfo').objectFrontCameraInfo);
    // How sure the camera is that the road user exists: a whole number, taken as per cent (255 for not given).
    // Not seen on a car; the first one is shown as sent in the small print.
    const probs = list(event('ObjectProbability', 'objectProbabilityInfo').objectProbabilityInfo);
    let count = num(pos.numberOfObjects);
    count = Math.min(count === null ? places.length : count, places.length, MAX_LIST);
    // the list counts from the rear axle; this app from EGO_NOSE behind the car's nose
    const shift = (car && car.sent ? AXLE.share * car.len : AXLE.nose) - EGO_NOSE;
    const out = [];
    for (let i = 0; i < count; i++) {
        const p = places[i] || {}, px = num(p.positionX), py = num(p.positionY);
        if (px === null || py === null || (px === 0 && py === 0) || Math.abs(px) > 250 || Math.abs(py) > 60) continue;
        const r = kinds[i] || {}, m = moves[i] || {}, d = sizes[i] || {}, cam = cams[i] || {};
        if (r.statusMeasurement === 255 || r.statusMeasurement === 'SIGNAL_UNFILLED') continue;
        const kind = KIND[name(r.classificationType, OBJECT_TYPE)] || 'other', dflt = SIZE[kind];
        const movement = name(r.statusMovement, MOVEMENT);
        const oncoming = /ONCOM/.test(movement), moving = /^MOVING/.test(movement);
        const len = within(d.length, 0.3, 30, dflt[0]), wid = within(d.width, 0.2, 4, dflt[1]), hgt = within(d.heigth, 0.3, 5, dflt[2]);
        const yaw = within(m.yawAngle, -7, 7, oncoming ? Math.PI : 0);
        // the point of the road user its position refers to: a member of the position entry in the older form of this list, which the
        // test car does not send (its form has none: the position is then taken as the road user's middle)
        const at = REFERENCE_AT[name(p.referencePoint !== undefined ? p.referencePoint : r.referencePoint, REFERENCE)] || [0, 0];
        const cos = Math.cos(yaw), sin = Math.sin(yaw), fx = at[0] * len / 2, fy = at[1] * wid / 2;
        const vx = num(m.speedAbsoluteX), vy = num(m.speedAbsoluteY);
        const flash = name(cam.statusFlashlight, FLASH), brake = name(cam.statusBrakingLight, BRAKE);
        const sent = num((probs[i] || {}).existenceProbability), sure = sent === null || sent === 255 || sent < 0 ? null : sent > 1 ? Math.min(sent, 100) / 100 : sent;
        // its middle in this app's frame, and the gap: from the car's nose to the nearest part of it
        const reach = (Math.abs(cos) * len + Math.abs(sin) * wid) / 2;
        let x = px - (fx * cos - fy * sin) - shift, dist = x - EGO_NOSE - reach;
        // with another scale the number is taken as counted to the road user's nearest face (gauge.js, ANCHOR); ahead of
        // the car it is never drawn into the car's own nose
        if (k !== 1) { dist = gapFor(px, k); if (px > 0) dist = Math.max(0.3, dist); x = EGO_NOSE + dist + reach; }
        out.push({ id: num(r.objectID), kind: kind, x: x, y: py - (fx * sin + fy * cos), dist: dist, sent: px, side: py,
            yaw: yaw, len: len, wid: wid, hgt: hgt, tube: name(r.drivingTubeMapping, TUBE),
            state: moving ? 'moving' : /^STOPPED/.test(movement) ? 'stopped' : /^STATIONARY/.test(movement) ? 'parked' : '',
            oncoming: oncoming, crossing: /CROSSING/.test(movement),
            speed: vx === null ? null : Math.sqrt(vx * vx + (vy || 0) * (vy || 0)),
            brake: brake === 'HEAVY_BREAKING' ? 2 : brake === 'REGULAR_BRAKING' ? 1 : 0,
            flash: flash === 'FLASHING_LEFT' ? 'left' : flash === 'FLASHING_RIGHT' ? 'right' : flash === 'HAZARD_FLASHING' ? 'both' : '',
            sure: sure, sureSent: sent,
            // the camera's own word that it did not measure this road user in this message, and carries it on by itself
            predicted: /PREDICTED/.test(String(name(r.statusMeasurement, OBJECT_STATUS))) });
    }
    return out;
}
// The road user ahead in the car's own lane, nearest first.
function leadOf(items) {
    const ahead = items.filter(o => o.x > EGO_NOSE);
    let own = ahead.filter(o => o.tube === 'OBJECT_IN_EGO_LANE');
    if (!own.length && !ahead.some(o => /LANE/.test(o.tube))) own = ahead.filter(o => Math.abs(o.side) < 1.3 && !o.oncoming);
    return own.sort((a, b) => a.dist - b.dist)[0] || null;
}

// How the own lane bends, from the camera's two lines of it: the sideways shift at a distance
// ahead, carried on in the same direction beyond where the lines end. Zero without those lines.
function bend(lines) {
    const own = lines.filter(l => l.slot < 2);
    if (!own.length) return () => 0;
    const shift = (l, x) => {
        const at = Math.min(Math.max(x, l.start), l.end), slope = laneY(l, l.end) - laneY(l, l.end - 1);
        return laneY(l, at) - l.y0 + (x > l.end ? slope * (x - l.end) : 0);
    };
    return x => own.reduce((sum, l) => sum + shift(l, x), 0) / own.length;
}
module.exports = { boundary, laneY, lanes, bmwScene, ownCar, objects, mergeUsers, leadOf, bend, SIZE, OBJECTS, EGO_NOSE, FRESH_MS };
