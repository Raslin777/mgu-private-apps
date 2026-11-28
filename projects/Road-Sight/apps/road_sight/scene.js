'use strict';
// The scene page: a picture of what the front camera reports, redrawn from the
// latest values the collector holds. Read-only.
//
// Assumed, not verified on a car: the float values are metres, metres per second
// and radians, x points ahead of the car and y to its left, and the entries of
// the object events line up by list position.
const FRESH_MS = 1500;        // lanes and objects arrive about 17 times a second; older values are not drawn
const SIGN_HOLD_MS = 2500;    // signs are only sent while one is in view
const LAST_SIGN_MS = 120000;  // how long the panel still names the last sign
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
const SIZE = { pedestrian: [0.6, 0.6, 1.75], cyclist: [1.8, 0.6, 1.7], bike: [2.1, 0.8, 1.5], car: [4.5, 1.85, 1.5], truck: [9, 2.5, 3.3], other: [3, 1.6, 1.5] };
const LABEL = { pedestrian: 'Pedestrian', cyclist: 'Cyclist', bike: 'Motorbike', car: 'Car', truck: 'Truck or bus', other: 'Road user' };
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
const FORM = { 0: 'INITIALIZATION_STATUS_UNKNOWN', 2: 'ROUND', 3: 'TRIANGLE', 4: 'RECTANGLE', 5: 'DIAMOND' };
const UNIT = ['INITIALIZATION_STATUS_UNKNOWN', 'KM_H', 'MPH'];
const WEATHER = ['RAIN', 'SNOW', 'FOG', 'GLARE', 'CLEAR'];
const SIGN_TYPE = { 5: 'SPEED_LIMIT', 20: 'STOP_SIGN', 21: 'GIVE_WAY' };
const VISIBILITY = ['REGULAR_ENVIRONMENT_CONDITIONS', 'RAIN_SNOW', 'FOG', 'CAMERA_COVERED'];

function pretty(text) {
    return String(text || '').replace(/^DS_/, '').replace(/_+/g, ' ').trim().toLowerCase();
}

/* ---------- lane lines ---------- */
// A line is two joined curve pieces: offset, heading and curvature at its start, and how fast the curvature changes in each piece.
function boundary(b, props) {
    if (!b || typeof b !== 'object') return null;
    const start = b.pointSegment1 || {}, base = b.baseSegment1 || {}, one = b.parametersSegment1 || {}, two = b.parametersSegment2 || {};
    const y0 = num(start.y);
    if (y0 === null || Math.abs(y0) > 40) return null;
    const quality = name(b.modelQualifier, MODEL);
    if (quality === 'LANE_BOUNDARY_MODEL_NOT_AVAILABLE' || unfilled(b.modelQualifier)) return null;
    const prob = num(b.existenceProbability);
    if (prob !== null && prob < 0.05) return null;
    const length = v => { const n = num(v); return n === null || n < 0 ? 0 : Math.min(n, RANGE); };
    const l1 = length(one.validLength), l2 = Math.min(length(two.validLength), RANGE - l1);
    if (l1 + l2 < 3) return null;
    const x0 = num(start.x) || 0, a = num(base.angle) || 0, c = num(base.curvature) || 0;
    const k1 = num(one.curvatureChange) || 0, k2 = num(two.curvatureChange) || 0;
    if (Math.abs(a) > 0.8 || Math.abs(c) > 0.2) return null;
    const info = props && props.typeInfo || {};
    return { x0: x0, y0: y0, a: a, c: c, k1: k1, k2: k2, l1: l1, start: x0 - BACK, end: x0 + l1 + l2,
        type: name(info.type, LINE_TYPE) || 'UNKNOWN', colour: name(props && props.color, LINE_COLOUR) || 'UNKNOWN',
        prob: prob === null ? 1 : prob };
}
// Sideways position of a line at distance x ahead.
function laneY(b, x) {
    const s = x - b.x0;
    if (s <= b.l1) return b.y0 + b.a * s + b.c * s * s / 2 + b.k1 * s * s * s / 6;
    const l = b.l1, t = s - l;
    const y = b.y0 + b.a * l + b.c * l * l / 2 + b.k1 * l * l * l / 6, heading = b.a + b.c * l + b.k1 * l * l / 2, curve = b.c + b.k1 * l;
    return y + heading * t + curve * t * t / 2 + b.k2 * t * t * t / 6;
}
function lanes(snapshot) {
    const v = fresh(latest(snapshot, 'LaneBoundaries', 'LaneBoundaries'), FRESH_MS, 'laneBoundaryFront');
    if (!v) return { lines: [], width: null, visibility: '', routing: '' };
    const props = list(v.laneBoundaryPropertiesFront), road = v.laneRecognitionFront || {};
    const lines = list(v.laneBoundaryFront).slice(0, 8).map((b, i) => boundary(b, props[i])).filter(Boolean);
    const width = num(road.widthEgoLane);
    return { lines: lines, width: width !== null && width > 1.5 && width < 7 ? width : null,
        visibility: unfilled(road.visibilityConditions) ? '' : name(road.visibilityConditions, VISIBILITY),
        routing: unfilled(road.routing) ? '' : name(road.routing) };
}

/* ---------- road users ---------- */
function within(v, low, high, fallback) { const n = num(v); return n !== null && n > low && n < high ? n : fallback; }
function objects(snapshot) {
    const event = (member, key) => fresh(latest(snapshot, OBJECTS, member), FRESH_MS, key) || {};
    const pos = event('ObjectPosition', 'objectPositionInfo');
    const places = list(pos.objectPositionInfo);
    if (!places.length) return [];
    const sizes = list(pos.objectDimensionInfo);
    const kinds = list(event('ObjectRecognition', 'objectRecognitionInfo').objectRecognitionInfo);
    const moves = list(event('ObjectMovement', 'objectMovementInfo').objectMovementInfo);
    const cams = list(event('ObjectSensorSpecificFrontCamera', 'objectFrontCameraInfo').objectFrontCameraInfo);
    let count = num(pos.numberOfObjects);
    count = Math.min(count === null ? places.length : count, places.length, MAX_LIST);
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
        const at = REFERENCE_AT[name(r.referencePoint, REFERENCE)] || [0, 0];
        const cos = Math.cos(yaw), sin = Math.sin(yaw), fx = at[0] * len / 2, fy = at[1] * wid / 2;
        const vx = num(m.speedAbsoluteX), vy = num(m.speedAbsoluteY);
        const flash = name(cam.statusFlashlight, FLASH), brake = name(cam.statusBrakingLight, BRAKE);
        out.push({ id: num(r.objectID), kind: kind, x: px - (fx * cos - fy * sin), y: py - (fx * sin + fy * cos), dist: px, side: py,
            yaw: yaw, len: len, wid: wid, hgt: hgt, tube: name(r.drivingTubeMapping, TUBE),
            state: moving ? 'moving' : /^STOPPED/.test(movement) ? 'stopped' : /^STATIONARY/.test(movement) ? 'parked' : '',
            oncoming: oncoming, crossing: /CROSSING/.test(movement),
            speed: vx === null ? null : Math.sqrt(vx * vx + (vy || 0) * (vy || 0)),
            brake: brake === 'HEAVY_BREAKING' ? 2 : brake === 'REGULAR_BRAKING' ? 1 : 0,
            flash: flash === 'FLASHING_LEFT' ? 'left' : flash === 'FLASHING_RIGHT' ? 'right' : flash === 'HAZARD_FLASHING' ? 'both' : '' });
    }
    return out;
}
// The road user ahead in the car's own lane, nearest first.
function leadOf(items) {
    const ahead = items.filter(o => o.dist > 0);
    let own = ahead.filter(o => o.tube === 'OBJECT_IN_EGO_LANE');
    if (!own.length && !ahead.some(o => /LANE/.test(o.tube))) own = ahead.filter(o => Math.abs(o.side) < 1.3 && !o.oncoming);
    return own.sort((a, b) => a.dist - b.dist)[0] || null;
}

/* ---------- signs, traffic light, conditions ---------- */
function signs(snapshot) {
    const member = latest(snapshot, 'SignRecognitionFrontCamera', 'TrafficSignRecognitionFrontCamera');
    const v = member && holder(member.value, 'trafficSign');
    if (!v) return { current: [], last: null, lastAge: null, unit: '' };
    const head = v.trafficSignRecognition || {}, entries = list(v.trafficSign);
    const unitName = name(head.speedLimitUnit, UNIT), unit = unitName === 'MPH' ? 'mph' : unitName === 'KM_H' ? 'km/h' : '';
    let count = num(head.numberSigns);
    count = Math.min(count === null ? entries.length : count, entries.length, MAX_LIST);
    const all = [];
    for (let i = 0; i < count; i++) {
        const s = entries[i] || {};
        if (unfilled(s.type) || s.type === 0) continue;
        const where = s.location || {}, side = s.position || {}, x = num(where.x), y = num(where.y), z = num(where.z);
        const placed = x !== null && y !== null && x > 0.5 && x < 200 && Math.abs(y) < 60;
        all.push({ type: name(s.type, SIGN_TYPE), form: name(s.trafficSignForm, FORM), value: num(s.value), unit: unit,
            x: placed ? x : null, y: placed ? y : null, z: z !== null && z > 0.3 && z < 12 ? z : 2.2,
            side: flag(side.overhead) ? 'overhead' : flag(side.left) ? 'left' : flag(side.right) ? 'right' : '' });
    }
    all.sort((a, b) => (a.x === null ? 999 : a.x) - (b.x === null ? 999 : b.x));
    const age = member.age === null || member.age === undefined ? Infinity : member.age;
    return { current: age <= SIGN_HOLD_MS ? all : [], last: all.length && age <= LAST_SIGN_MS ? all[0] : null, lastAge: age, unit: unit };
}
function isLimit(sign) { return /SPEED_LIMIT/.test(sign.type) && !/WITHDRAWAL/.test(sign.type) && sign.value !== null && sign.value > 0; }
function signText(sign) {
    return isLimit(sign) ? 'limit ' + sign.value + (sign.unit ? ' ' + sign.unit : '') : pretty(sign.type) || 'sign';
}
// The legacy traffic-light event carries raw codes only; their meaning has not been worked out.
function light(snapshot) {
    const v = fresh(latest(snapshot, 'TrafficLightRecognitionFrontCameraLegacy', 'RecognitionTrafficLightCamera'), FRESH_MS, 'trafficLightColor');
    if (!v) return null;
    const id = num(v.trafficLightID), colour = num(v.trafficLightColor);
    return { present: id !== null && id !== 63 && colour !== null && colour !== 15, id: id, colour: colour,
        status: num(v.trafficLightStatus), arrow: num(v.trafficLightArrow), quality: num(v.qualityRecognitionTrafficLight) };
}
// The legacy "vehicle ahead" fields: raw numbers without a known unit.
function ahead(snapshot) {
    const g = fresh(latest(snapshot, 'GapVehicleAhead', 'GapVehicleDrivingAhead'), 3000, 'gapVehicleDrivingAhead');
    if (!g) return null;
    const measured = name(g.statusMeasurementVehicleDrivingAhead);
    return { seen: !/^(KEIN|0$|FUNKTION|SIGNAL|13$|14$|15$)/.test(measured) && measured !== '', gap: num(g.gapVehicleDrivingAhead),
        lamp: /LICHT_AN|^1$/.test(name(g.lampStatusVehicleDrivingAhead)) ? 'lights on' : /LICHT_AUS|^0$/.test(name(g.lampStatusVehicleDrivingAhead)) ? 'lights off' : '' };
}
function weather(snapshot) {
    const v = fresh(latest(snapshot, 'Weather', 'RecognitionWeather'), 10000, 'statusWeatherCamera');
    if (!v || v.statusWeatherCamera === 255) return '';
    const status = name(v.statusWeatherCamera, WEATHER);
    return /^[A-Z_]+$/.test(status) && status !== 'UNKNOWN' ? pretty(status) : '';
}
function ageOf(snapshot, service, member) { const m = latest(snapshot, service, member); return m ? m.age : null; }

// Everything the picture needs, as plain values.
function build(snapshot) {
    const road = lanes(snapshot), users = objects(snapshot), seen = signs(snapshot);
    return { lanes: road.lines, laneWidth: road.width, visibility: road.visibility, routing: road.routing,
        objects: users, lead: leadOf(users), signs: seen.current, lastSign: seen.last, lastSignAge: seen.lastAge, unit: seen.unit,
        light: light(snapshot), ahead: ahead(snapshot), weather: weather(snapshot),
        laneAge: ageOf(snapshot, 'LaneBoundaries', 'LaneBoundaries'), objectAge: ageOf(snapshot, OBJECTS, 'ObjectPosition'),
        live: road.lines.length > 0 || users.length > 0 };
}

/* ---------- drawing ---------- */
const VIEW = { x: 0, y: 30, w: 1096, h: 490 };   // the display covers the top 30 px of the canvas
const PANEL = { x: 1108, y: 40, w: 478 };
// The viewpoint: behind and above the car, looking slightly down.
const CAM = { back: 13, up: 4.6, pitch: 0.15, focal: 1050, cx: 548, horizon: 96, near: 3 };
const COS = Math.cos(CAM.pitch), SIN = Math.sin(CAM.pitch), CY = CAM.horizon + CAM.focal * Math.tan(CAM.pitch);
const C = { skyTop: '#060b14', skyLow: '#16263b', ground: '#0a1017', road: '#151c26', own: '#1d2836', white: '#e9eff8', yellow: '#f2c230',
    edge: '#7d8a9a', text: '#edf4ff', dim: '#a6b5c8', faint: '#6f8097', panel: '#090e15', card: '#121e2c', live: '#7fd9c1', warn: '#ffb62a',
    car: '#4f7fd6', lead: '#2fbf9b', oncoming: '#7f8da3', person: '#ffb62a', ego: '#cfd6e2', glass: '#2a3442', brake: '#ff3b30',
    brakeOff: '#6b1f1c', head: '#fff3c4', blink: '#ffa200', red: '#d6362c', sign: '#f4f6f8', ink: '#11161d', pole: '#5c6877', plate: '#060b14d8' };
const LIT = { literal: true };

// A point in metres (ahead, left, up) to canvas pixels; null when it is behind the viewpoint.
function project(x, y, z) {
    const dx = x + CAM.back, dz = (z || 0) - CAM.up, depth = dx * COS - dz * SIN;
    if (!(depth >= CAM.near)) return null;
    return [CAM.cx - CAM.focal * y / depth, CY - CAM.focal * (dx * SIN + dz * COS) / depth, depth];
}
const shades = {};
function shade(hex, k) {
    const key = hex + k;
    if (shades[key]) return shades[key];
    const part = i => { const v = Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))); return (v < 16 ? '0' : '') + v.toString(16); };
    return (shades[key] = '#' + part(1) + part(3) + part(5));
}
// A filled four-corner shape, corners always handed over in the same turning direction.
function quad(cv, p, colour) {
    let area = 0;
    for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4]; if (!a || !b) return; area += a[0] * b[1] - b[0] * a[1]; }
    if (!isFinite(area) || Math.abs(area) < 1) return;
    cv.quad(area < 0 ? [p[3], p[2], p[1], p[0]] : p, colour);
}
function label(cv, text, x, y, size, colour, opts) {
    return cv.text(String(text), x, y, size, colour, opts ? Object.assign({ literal: true }, opts) : LIT);
}
function width(cv, text, size, opts) {
    return typeof cv.textWidth === 'function' ? cv.textWidth(String(text), size, opts ? Object.assign({ literal: true }, opts) : LIT) : String(text).length * size * 0.52;
}
// Shortens a text to a pixel width, keeping its start and its end.
function fit(cv, text, size, max) {
    let s = String(text);
    if (width(cv, s, size) <= max) return s;
    for (let keep = s.length - 3; keep > 4; keep--) {
        const head = Math.ceil(keep * 0.55), cut = s.slice(0, head) + '..' + s.slice(s.length - (keep - head));
        if (width(cv, cut, size) <= max) return cut;
    }
    return s.slice(0, 4) + '..';
}

function drawGround(cv) {
    cv.gradientRect(VIEW.x, 0, VIEW.w, CAM.horizon, [[0, C.skyTop], [1, C.skyLow]]);
    cv.fillRect(VIEW.x, CAM.horizon, VIEW.w, VIEW.y + VIEW.h - CAM.horizon, C.ground);
    [25, 50, 100].forEach(m => {
        const p = project(m, 0, 0);
        if (!p) return;
        cv.line(VIEW.x + 14, p[1], VIEW.x + 34, p[1], 1.5, C.faint);
        label(cv, m + ' m', VIEW.x + 42, p[1] + 5, 14, C.faint);
    });
}
function step(x) { return Math.max(3, (x + CAM.back) * 0.12); }
function strip(cv, a, b, colour) {
    const from = Math.max(a.start, b.start), to = Math.min(a.end, b.end);
    if (!(to > from)) return;
    let prev = null, x = from;
    for (let guard = 0; guard < 200; guard++) {
        const pa = project(x, laneY(a, x), 0), pb = project(x, laneY(b, x), 0), cur = pa && pb ? [pa, pb] : null;
        if (prev && cur) quad(cv, [prev[0], [cur[0][0], cur[0][1] - 1], [cur[1][0], cur[1][1] - 1], prev[1]], colour);
        prev = cur;
        if (x >= to) break;
        x = Math.min(x + step(x), to);
    }
}
function drawRoad(cv, lines) {
    if (lines.length < 2) return;
    const sorted = lines.slice().sort((a, b) => b.y0 - a.y0);   // left to right
    for (let i = 0; i + 1 < sorted.length; i++) strip(cv, sorted[i], sorted[i + 1], sorted[i].y0 > 0 && sorted[i + 1].y0 <= 0 ? C.own : C.road);
}
function segment(cv, b, x1, x2, shift, colour) {
    const p = project(x1, laneY(b, x1) + shift, 0), q = project(x2, laneY(b, x2) + shift, 0);
    if (!p || !q) return;
    cv.line(p[0], p[1], q[0], q[1], Math.max(1.3, Math.min(6, CAM.focal * 0.16 / ((p[2] + q[2]) / 2))), colour);
}
function drawLine(cv, b) {
    const edge = /EDGE|CURB/.test(b.type);
    let colour = b.colour === 'YELLOW' ? C.yellow : edge ? C.edge : C.white;
    if (b.prob < 0.5) colour += '88';
    const shifts = /DOUBLE|MULTIPLE/.test(b.type) ? [-0.14, 0.14] : [0];
    shifts.forEach(shift => {
        if (b.type === 'DASHED' || b.type === 'DOTTED') {
            const period = b.type === 'DOTTED' ? 4 : 10, on = b.type === 'DOTTED' ? 1.2 : 4;
            for (let d = Math.floor(b.start / period) * period; d < b.end; d += period) {
                const from = Math.max(d, b.start), to = Math.min(d + on, b.end);
                if (to > from) segment(cv, b, from, to, shift, colour);
            }
            return;
        }
        let x = b.start;
        for (let guard = 0; guard < 200 && x < b.end; guard++) { const next = Math.min(x + step(x), b.end); segment(cv, b, x, next, shift, colour); x = next; }
    });
}

// A box on the road: centre x, y, heading, length, width, from height z0 up to z1.
function corners(o, z0, z1) {
    const cos = Math.cos(o.yaw), sin = Math.sin(o.yaw), hl = o.len / 2, hw = o.wid / 2;
    const at = (lx, ly, z) => project(o.x + lx * cos - ly * sin, o.y + lx * sin + ly * cos, z);
    const foot = [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]];   // front left, front right, rear right, rear left
    const low = foot.map(f => at(f[0], f[1], z0)), high = foot.map(f => at(f[0], f[1], z1));
    return low.concat(high).every(Boolean) ? { low: low, high: high, at: at } : null;
}
function drawBox(cv, o, z0, z1, colour, lid) {
    const k = corners(o, z0, z1);
    if (!k) return null;
    const sides = [0, 1, 2, 3].map(i => { const j = (i + 1) % 4; return { i: i, depth: k.low[i][2] + k.low[j][2], pts: [k.low[i], k.low[j], k.high[j], k.high[i]] }; });
    sides.sort((a, b) => b.depth - a.depth).forEach(s => quad(cv, s.pts, shade(colour, s.i % 2 ? 0.55 : 0.75)));
    quad(cv, k.high, lid || colour);
    return k;
}
// A lamp on the front (+1) or rear (-1) face: u runs from the object's right (0) to its left (1), v from the ground up.
function lamp(cv, o, face, u0, u1, v0, v1, colour) {
    const hl = face * o.len / 2 * 1.01, cos = Math.cos(o.yaw), sin = Math.sin(o.yaw);
    const at = (u, v) => { const ly = (u - 0.5) * o.wid; return project(o.x + hl * cos - ly * sin, o.y + hl * sin + ly * cos, v * o.hgt); };
    quad(cv, [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], colour);
}
// Whether the front (+1) or rear (-1) face is turned towards the viewpoint.
function faces(o, face) {
    const fx = o.x + face * o.len / 2 * Math.cos(o.yaw), fy = o.y + face * o.len / 2 * Math.sin(o.yaw);
    return face * (Math.cos(o.yaw) * (-CAM.back - fx) + Math.sin(o.yaw) * (0 - fy)) > 0;
}
function drawLamps(cv, o, now) {
    if (o.kind === 'pedestrian' || o.kind === 'cyclist') return;
    const blink = Math.floor(now / 350) % 2 === 0;
    [-1, 1].forEach(face => {
        if (!faces(o, face)) return;
        const colour = face < 0 ? (o.brake ? C.brake : C.brakeOff) : C.head;
        lamp(cv, o, face, 0.06, 0.3, 0.5, 0.7, colour); lamp(cv, o, face, 0.7, 0.94, 0.5, 0.7, colour);
        if (face < 0 && o.brake === 2) lamp(cv, o, face, 0.36, 0.64, 0.8, 0.9, C.brake);
        if (blink && (o.flash === 'right' || o.flash === 'both')) lamp(cv, o, face, 0, 0.16, 0.46, 0.74, C.blink);
        if (blink && (o.flash === 'left' || o.flash === 'both')) lamp(cv, o, face, 0.84, 1, 0.46, 0.74, C.blink);
    });
}
function drawUser(cv, o, lead, now, tags) {
    const person = o.kind === 'pedestrian' || o.kind === 'cyclist';
    const k = drawBox(cv, o, 0, o.hgt, person ? C.person : lead ? C.lead : o.oncoming ? C.oncoming : C.car);
    if (!k) return;
    drawLamps(cv, o, now);
    const top = project(o.x, o.y, o.hgt + 0.5), wide = Math.abs(k.low[2][0] - k.low[3][0]) + Math.abs(k.low[0][0] - k.low[1][0]);
    if (top && (lead || wide > 26) && top[0] > VIEW.x + 30 && top[0] < VIEW.x + VIEW.w - 30 && top[1] > VIEW.y + 44)
        tags.push({ text: Math.round(o.dist) + ' m', x: top[0], y: top[1], lead: lead });
}
// Distance labels, each on a dark plate so it reads over lines and other cars; the nearest is drawn last.
function drawTags(cv, tags) {
    tags.forEach(t => {
        const size = t.lead ? 20 : 15, w = width(cv, t.text, size) + 14;
        cv.roundRect(t.x - w / 2, t.y - size - 2, w, size + 9, 6, C.plate);
        label(cv, t.text, t.x, t.y, size, t.lead ? C.live : C.text, { align: 'center' });
    });
}
function drawEgo(cv) {
    const body = { x: -1.9, y: 0, yaw: 0, len: 5, wid: 1.9, hgt: 0.85 };
    drawBox(cv, body, 0.15, 0.85, C.ego);
    drawBox(cv, { x: -2.2, y: 0, yaw: 0, len: 2.4, wid: 1.62 }, 0.85, 1.42, C.glass, shade(C.ego, 0.88));
    lamp(cv, body, -1, 0.05, 0.3, 0.55, 0.85, C.brakeOff); lamp(cv, body, -1, 0.7, 0.95, 0.55, 0.85, C.brakeOff);
}

// A sign face of half-size r centred on (x, y).
function signIcon(cv, x, y, r, sign) {
    const type = sign.type, form = sign.form, limit = isLimit(sign);
    const up = k => [[x - 1, y - r * k], [x + 1, y - r * k], [x + r * k, y + r * 0.8 * k], [x - r * k, y + r * 0.8 * k]];
    const down = k => [[x - r * k, y - r * 0.8 * k], [x + r * k, y - r * 0.8 * k], [x + 1, y + r * k], [x - 1, y + r * k]];
    const diamond = k => [[x, y - r * k], [x + r * k, y], [x, y + r * k], [x - r * k, y]];
    let mark = '!', ink = C.ink;
    if (type === 'STOP_SIGN') { cv.circle(x, y, r, C.red); mark = r >= 15 ? 'STOP' : ''; ink = C.sign; }
    else if (/GIVE_WAY/.test(type)) { quad(cv, down(1), C.red); quad(cv, down(0.6), C.sign); mark = ''; }
    else if (form === 'DIAMOND') { quad(cv, diamond(1), C.ink); quad(cv, diamond(0.86), C.yellow); }
    else if (form === 'TRIANGLE') { quad(cv, up(1), C.red); quad(cv, up(0.62), C.sign); }
    else if (form === 'RECTANGLE') { cv.roundRect(x - r * 0.8, y - r, r * 1.6, r * 2, r * 0.15, C.ink); cv.roundRect(x - r * 0.8 + 2, y - r + 2, r * 1.6 - 4, r * 2 - 4, r * 0.12, C.sign); mark = ''; }
    else if (form === 'ROUND') { cv.circle(x, y, r, /WITHDRAWAL|END_OF/.test(type) ? C.edge : C.red); cv.circle(x, y, r * 0.74, C.sign); mark = ''; }
    else { cv.roundRect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7, r * 0.2, C.edge); mark = '?'; }
    if (limit) mark = String(sign.value);
    if (mark && r >= 9) {
        const size = mark.length > 3 ? r * 0.55 : mark.length > 2 ? r * 0.72 : r * 0.95;
        label(cv, mark, x, y + size * 0.36, size, limit ? C.ink : ink, { align: 'center', font: 'bold' });
    }
}
function drawSign(cv, sign) {
    const foot = project(sign.x, sign.y, 0), top = project(sign.x, sign.y, sign.z);
    if (!foot || !top) return;
    const r = Math.max(10, Math.min(36, CAM.focal * 0.8 / top[2]));
    cv.line(foot[0], foot[1], top[0], top[1], Math.max(1.5, r * 0.14), C.pole);
    signIcon(cv, top[0], top[1], r, sign);
}

function card(cv, y, h, title) {
    cv.roundRect(PANEL.x, y, PANEL.w, h, 10, C.card);
    label(cv, title, PANEL.x + 16, y + 26, 15, C.faint);
}
function speedText(metresPerSecond, unit) {
    if (metresPerSecond === null) return '';
    return unit === 'mph' ? Math.round(metresPerSecond * 2.23694) + ' mph' : Math.round(metresPerSecond * 3.6) + ' km/h';
}
function ageText(ms) {
    if (ms === null || ms === undefined || !isFinite(ms)) return '';
    return ms < 1000 ? Math.round(ms) + ' ms' : ms < 60000 ? Math.round(ms / 1000) + ' s' : Math.round(ms / 60000) + ' min';
}
function drawPanel(cv, m) {
    cv.fillRect(VIEW.x + VIEW.w, 0, 1600 - VIEW.w - VIEW.x, 520, C.panel);
    const x = PANEL.x + 16, max = PANEL.w - 32, lead = m.lead;
    card(cv, 40, 118, 'AHEAD IN YOUR LANE');
    if (lead) {
        const big = String(Math.round(lead.dist)), w = width(cv, big, 54, { font: 'num' });
        label(cv, big, x, 126, 54, C.text, { font: 'num' });
        label(cv, 'm', x + w + 8, 126, 22, C.dim);
        const state = lead.brake === 2 ? 'braking hard' : lead.brake ? 'braking' : lead.state;
        label(cv, fit(cv, LABEL[lead.kind] + (state ? ', ' + state : ''), 20, max - 190), x + 190, 100, 20, lead.brake ? C.warn : C.text);
        const detail = [lead.state === 'moving' ? speedText(lead.speed, m.unit) : '', lead.flash ? 'indicator ' + (lead.flash === 'both' ? 'hazard' : lead.flash) : ''].filter(Boolean).join(', ');
        if (detail) label(cv, fit(cv, detail, 16, max - 190), x + 190, 124, 16, C.dim);
    } else label(cv, 'Nothing seen', x, 106, 24, C.dim);
    if (m.ahead && m.ahead.seen)
        label(cv, fit(cv, 'Older signal: value ' + (m.ahead.gap === null ? '--' : m.ahead.gap) + (m.ahead.lamp ? ', ' + m.ahead.lamp : '') + ' (unit not known)', 14, max), x, 148, 14, C.faint);

    card(cv, 166, 112, 'SIGNS');
    if (m.signs.length) m.signs.slice(0, 3).forEach((s, i) => {
        const sx = x + 30 + i * 150;
        signIcon(cv, sx, 226, 22, s);
        label(cv, fit(cv, signText(s), 14, 144), sx - 26, 268, 14, C.dim);
    });
    else if (m.lastSign) {
        signIcon(cv, x + 30, 232, 22, m.lastSign);
        label(cv, fit(cv, 'Last: ' + signText(m.lastSign), 20, max - 70), x + 70, 226, 20, C.dim);
        label(cv, ageText(m.lastSignAge) + ' ago' + (m.lastSign.side ? ', on the ' + m.lastSign.side : ''), x + 70, 250, 15, C.faint);
    } else label(cv, 'None seen yet', x, 232, 22, C.dim);

    card(cv, 286, 84, 'TRAFFIC LIGHT');
    cv.roundRect(x, 320, 22, 44, 5, C.ink);
    [330, 342, 354].forEach(cy => cv.circle(x + 11, cy, 4.5, C.pole));
    const tl = m.light;
    label(cv, !tl ? 'No data' : !tl.present ? 'None reported' : 'colour code ' + tl.colour + ', status ' + (tl.status === null ? '--' : tl.status), x + 40, 338, 19, tl && tl.present ? C.text : C.dim);
    label(cv, 'raw codes, not matched to colours yet', x + 40, 360, 14, C.faint);

    card(cv, 378, 114, 'ROAD');
    label(cv, m.lanes.length ? (m.laneWidth ? 'Lane ' + m.laneWidth.toFixed(1) + ' m wide, ' : '') + m.lanes.length + (m.lanes.length === 1 ? ' line' : ' lines') + ' seen' : 'No lane lines seen',
        x, 428, 19, m.lanes.length ? C.text : C.dim);
    const sight = [m.visibility ? 'visibility ' + pretty(m.visibility).replace(' environment conditions', '') : '', m.weather ? 'weather ' + m.weather : ''].filter(Boolean).join(', ');
    label(cv, fit(cv, sight || 'no visibility data', 16, max), x, 452, 16, C.dim);
    const age = Math.max(m.laneAge === null ? -1 : m.laneAge, m.objectAge === null ? -1 : m.objectAge);
    label(cv, fit(cv, m.objects.length + (m.objects.length === 1 ? ' road user' : ' road users') + ' tracked' + (age >= 0 ? ', data ' + ageText(age) + ' old' : ''), 16, max), x, 476, 16, C.dim);
}

function drawScene(cv, m, now) {
    drawGround(cv);
    drawRoad(cv, m.lanes);
    m.lanes.forEach(b => drawLine(cv, b));
    const things = m.signs.filter(s => s.x !== null).map(s => ({ depth: s.x, sign: s }))
        .concat(m.objects.map(o => ({ depth: o.x, user: o })));
    const tags = [];
    things.sort((a, b) => b.depth - a.depth).forEach(t => {
        if (t.sign) drawSign(cv, t.sign);
        else if (t.user.x > -BACK) drawUser(cv, t.user, t.user === m.lead, now || 0, tags);
    });
    drawEgo(cv);
    drawTags(cv, tags);
    drawPanel(cv, m);
    label(cv, 'SCENE', 24, 62, 24, C.text, { font: 'bold' });
    label(cv, m.live ? 'live from the front camera' : 'waiting for camera data', 124, 62, 17, m.live ? C.live : C.warn);
    if (!m.live) label(cv, 'No lane or object data in the last ' + FRESH_MS / 1000 + ' s', CAM.cx, 250, 20, C.dim, { align: 'center' });
}

module.exports = { build, drawScene, project, laneY, fit, pretty, signText, FRESH_MS, SIGN_HOLD_MS };
