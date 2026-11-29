'use strict';
// Draws the app's pages with SIMULATED values, using the app kit's own canvas.
// The numbers are invented to show the layout; they are not a recording from a car.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const services = require('../apps/road_sight/services');
const { Collector } = require('../apps/road_sight/collector');
const { draw, pages } = require('../apps/road_sight/view');
const { readLight, lightTrail } = require('../apps/road_sight/scene');

// ---- an invented moment on a three-lane road ----
const line = (y, angle, curve, len) => ({ laneBoundaryInvalidFlags: 0, statusMeasurement: 'ELEMENT_MEASURED', existenceProbability: 0.98,
    modelQualifier: 'LANE_BOUNDARY_MODEL_AVAILABLE', pointSegment1: { x: 0, y: y }, baseSegment1: { angle: angle, curvature: curve },
    parametersSegment1: { curvatureChange: 0.000004, validLength: 21 }, parametersSegment2: { curvatureChange: 0.000002, validLength: len }, id: 1, accuracyLevel: 2 });
const mark = (type, colour) => ({ width: 0.15, typeInfo: { type: type, existenceProbability: 0.9 }, color: colour });
// [x ahead, y left, class, movement, lane, speed, heading, brake, indicator]
const USERS = [
    [27.5, 0.1, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_EGO_LANE', 12.6, 0.01, 'REGULAR_BRAKING', 'NO_FLASHING'],
    [48, 3.7, 'TRUCK_BUS_VAN', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_NEXT_LANE_LEFT', 14.8, 0.02, 'NO_BRAKING', 'NO_FLASHING'],
    [14, -3.6, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_NEXT_LANE_RIGHT', 13.9, 0.0, 'NO_BRAKING', 'FLASHING_LEFT'],
    [62, 8.4, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_ONCOMMING', 'INITIALIZATION_UNKNOWN', 13.3, 3.13, 'NO_BRAKING', 'NO_FLASHING'],
    [36, 9.1, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_ONCOMMING', 'INITIALIZATION_UNKNOWN', 12.1, 3.14, 'NO_BRAKING', 'NO_FLASHING'],
    [22, -7.2, 'PEDESTRIAN', 'STATIONARY_OR_PARKING_OBJECT_UNKNOWN', 'INITIALIZATION_UNKNOWN', 0.1, 0, 'NO_BRAKING', 'NO_FLASHING'],
    [80, 0.4, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_EGO_LANE', 15.2, 0.03, 'NO_BRAKING', 'NO_FLASHING']
];
const pad = (items, blank) => items.concat(new Array(20 - items.length).fill(blank));
const stamp = { nanoseconds: 31250000, seconds: 4821, sync_state: 'KSTDTIMESTAMPSYNCSTATE_INSYNC' };
const head = { length: 0, counter: 12, dataID: 7, cRC: 0, timestamp: stamp, eventDataQualifier: 'EVENT_DATA_AVAILABLE', numberOfObjects: USERS.length };
const sign = (type, form, value, x, y, z, right) => ({ timestamp: 4821, value: value, type: type, trafficSignForm: form,
    position: { left: !right, right: right, overhead: false }, firstSupplementalType: 'SIGNAL_UNFILLED', secondSupplementalType: 'SIGNAL_UNFILLED',
    additionalInfo: 'NO_ADDITIONAL_RESTRICTION', variable: false, location: { locationInvalidFlags: 0, x: x, y: y, z: z } });
const noSign = { timestamp: 0, value: 0, type: 'SIGNAL_UNFILLED', trafficSignForm: 'SIGNAL_UNFILLED', position: { left: false, right: false, overhead: false }, location: { x: 0, y: 0, z: 0 } };
const SAMPLES = {
    'LaneBoundaries|LaneBoundaries': { length: 1201, counter: 3, dataID: 1, cRC: 0, timestamp: 4821, eventDataQualifier: 'EVENT_DATA_AVAILABLE',
        extendedQualifier: 'NORMAL_OPERATION_MODE',
        laneRecognitionFront: { laneRecognitionInvalidFlags: 0, widthEgoLane: 3.5, routing: 'LANE_ROUTING_REGULAR', visibilityConditions: 'REGULAR_ENVIRONMENT_CONDITIONS' },
        laneBoundaryFront: [line(1.75, 0.004, -0.0009, 62), line(-1.75, 0.004, -0.0009, 60), line(5.3, 0.004, -0.0009, 55), line(-5.25, 0.004, -0.0009, 48)],
        laneBoundaryPropertiesFront: [mark('DASHED', 'WHITE'), mark('DASHED', 'WHITE'), mark('DOUBLE_LINE_UNCROSSABLE', 'YELLOW'), mark('SOLID', 'WHITE')] },
    'ObjectRecognitionFrontCamera2|ObjectPosition': Object.assign({}, head, {
        objectPositionInfo: pad(USERS.map(u => ({ objectPositionInfoInvalidFlags: 0, positionX: u[0], positionY: u[1] })), { objectPositionInfoInvalidFlags: 3, positionX: 0, positionY: 0 }),
        objectDimensionInfo: pad(USERS.map(u => ({ objectDimensionInfoInvalidFlags: 1, length: 0, width: /TRUCK/.test(u[2]) ? 2.5 : /PEDES/.test(u[2]) ? 0.6 : 1.85, heigth: /TRUCK/.test(u[2]) ? 3.4 : /PEDES/.test(u[2]) ? 1.75 : 1.5 })), { length: 0, width: 0, heigth: 0 }) }),
    'ObjectRecognitionFrontCamera2|ObjectRecognition': Object.assign({}, head, { extendedQualifier: 'NORMAL_OPERATION_MODE',
        objectRecognitionInfo: pad(USERS.map((u, i) => ({ statusMeasurement: 'ELEMENT_MEASURED', statusMovement: u[3], classificationType: u[2],
            modeLateral: 'OBJECT_FOLLOWS_DRIVING_LANE_NO_CUTTING_IN_OR_OUT', drivingTubeMapping: u[4], objectID: 70 + i, referencePoint: u[6] > 1 ? 'MIDDLE_FRONT' : 'MIDDLE_REAR' })),
        { statusMeasurement: 'SIGNAL_UNFILLED', statusMovement: 'SIGNAL_UNFILLED', classificationType: 'SIGNAL_UNFILLED', objectID: 255 }) }),
    'ObjectRecognitionFrontCamera2|ObjectMovement': Object.assign({}, head, {
        objectMovementInfo: pad(USERS.map(u => ({ objectMovementInfoInvalidFlags: 0, speedAbsoluteX: u[5] * Math.cos(u[6]), speedAbsoluteY: u[5] * Math.sin(u[6]),
            accelerationAbsoluteX: 0, accelerationAbsoluteY: 0, yawAngle: u[6], yawSpeed: 0 })), { speedAbsoluteX: 0, speedAbsoluteY: 0, yawAngle: 0, yawSpeed: 0 }) }),
    'ObjectRecognitionFrontCamera2|ObjectSensorSpecificFrontCamera': Object.assign({}, head, {
        objectFrontCameraInfo: pad(USERS.map(u => ({ statusFlashlight: u[8], statusBrakingLight: u[7], percentageOwnDrivingLane: 0, iTTC: 0 })),
            { statusFlashlight: 'SIGNAL_UNFILLED', statusBrakingLight: 'SIGNAL_UNFILLED' }) }),
    'SignRecognitionFrontCamera|TrafficSignRecognitionFrontCamera': { timestamp: 4821, eventDataQualifier: 'EVENT_DATA_AVAILABLE', extendedQualifier: 'NORMAL_OPERATION_MODE',
        trafficSignRecognition: { version: 98, visibilityCondition: 'REGULAR_ENVIRONMENT_CONDITIONS', numberSigns: 2, speedLimitUnit: 'MPH' },
        trafficSign: pad([sign('SPEED_LIMIT', 'RECTANGLE', 45, 33, -8.2, 2.6, true), sign('DS_ROAD_WORKS', 'DIAMOND', 0, 54, -8.6, 2.9, true)], noSign) },
    'TrafficLightRecognitionFrontCameraLegacy|RecognitionTrafficLightCamera': { trafficLightID: 3, trafficLightPositionX: 252, trafficLightPositionY: 124,
        trafficLightPositionZ: 86, trafficLightStatus: 0, trafficLightArrow: 0, trafficLightIndicateDirection: 0, trafficLightColor: 2, qualityRecognitionTrafficLight: 10 },
    'GapVehicleAhead|GapVehicleDrivingAhead': { qualifierFunctionVehicleDrivingAhead: 'FUNKTION_VERFUEGBAR', statusMeasurementVehicleDrivingAhead: 'ELEMENT__GEMESSEN',
        gapVehicleDrivingAhead: 28, vehicleTypeVehicleDrivingAhead: 'ZWEISPURIGES_FAHRZEUG', lampStatusVehicleDrivingAhead: 'LICHT_AN' },
    'GapVehicleAhead|DataFrontVehicle': { frontVehicleObjectID: 70, frontVehicleSpeedX: 1500, frontVehicleSpeedY: 1500, frontVehicleGapX: 56, frontVehicleGapY: 1503,
        qualifierEventDataFunctionFrontVehicle: 'EVENT_DATA_AVAILABLE', qualifierExtendedFunctionFrontVehicle: 'NORMAL_OPERATION_MODE' },
    'Weather|RecognitionWeather': { rangeOfSightCamera: 'UNKNOWN', statusWeatherCamera: 'CLEAR', statusWeatherIntensityCamera: 0 },
    'TrafficSignRecognition|TrafficSignRecognition': { presentWithdrawalLimitSpeed: 1, recognitionNoPassing: 0, nextWithdrawalLimitSpeed: 0,
        presentClassLimitSpeed: 8, nextClassLimitSpeed: 254, countryCodingTrafficSign: 2, displayTextMessage: 0, unitOfMeasurementSpeedLimit: 1,
        displayTextMessageNpi: 0, statusDataMatchingCameraADAS: 1, statusStreetTyp: 1, evaluationStreetTyp: 0, displaySupplementalSign: 0,
        triggerPresentClassLimitSpeed: 0, displaySpeedNPIDistance: 253, controlSLIWarning: 0 },
    'ParkDistanceInformation|FrontDistanceNotificationPDC2': { gapBarrierSector1PDCFSLH: 253, gapBarrierSector2PDCFSLH: 253, gapBarrierSector3PDCFSLH: 253,
        gapBarrierSector4PDCFSLH: 253, gapBarrierSector1PDCFSRH: 253, gapBarrierSector2PDCFSRH: 253, gapBarrierSector3PDCFSRH: 253, gapBarrierSector4PDCFSRH: 253 },
    'ParkDistanceInformation|RearDistanceNotificationPDC2': { gapBarrierSector1PDCRSLH: 121, gapBarrierSector2PDCRSLH: 163, gapBarrierSector3PDCRSLH: 253,
        gapBarrierSector4PDCRSLH: 253, gapBarrierSector1PDCRSRH: 253, gapBarrierSector2PDCRSRH: 253, gapBarrierSector3PDCRSRH: 253, gapBarrierSector4PDCRSRH: 253 }
};
const PERIOD = { LaneBoundaries: 60, ObjectRecognitionFrontCamera2: 60, SignRecognitionFrontCamera: 100, TrafficLightRecognitionFrontCameraLegacy: 60,
    GapVehicleAhead: 60, Weather: 200, TrafficSignRecognition: 500, ParkDistanceInformation: 1000 };

// A collector that has "driven" for a minute with the samples above (all of them, or only the named services):
// what it holds at the end, and how long each traffic-light colour code lasted.
async function simulatedDrive(only) {
    let now = 0;
    const handlers = {}, quiet = { info() {}, warn() {} }, trail = lightTrail();
    const signals = { async proxy(iface) { return { iface: iface }; },
        async onAvailable(p, fn) { fn(!!PERIOD[p.iface.split('.').pop()]); },
        async on(p, name, fn) { handlers[p.iface.split('.').pop() + '|' + name] = fn; } };
    const collector = new Collector(signals, services, quiet, { now: () => now, logFirst: () => false,
        onValue: (service, member, value, at) => { if (member === 'RecognitionTrafficLightCamera') trail.note(readLight(value), at); } });
    await collector.start();
    for (now = 0; now <= 60000; now += 20) Object.keys(SAMPLES).forEach(key => {
        if (only && only.indexOf(key.split('|')[0]) < 0) return;
        if (now % PERIOD[key.split('|')[0]] === 0 && handlers[key]) handlers[key](SAMPLES[key]);
    });
    now = 60040;
    return { snapshot: collector.snapshot(), trail: trail.list() };
}
async function simulated(only) { return (await simulatedDrive(only)).snapshot; }
async function main() {
    const { Canvas } = require(path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas'));
    const drive = await simulatedDrive(), snap = drive.snapshot;
    const dir = path.join(root, 'preview'); fs.mkdirSync(dir, { recursive: true });
    fs.readdirSync(dir).filter(f => /\.png$/.test(f)).forEach(f => fs.unlinkSync(path.join(dir, f)));
    const list = pages(snap, false);
    const shot = (name, snapshot, page) => {
        const cv = new Canvas(1600, 520);
        draw(cv, { snapshot: snapshot, liveOnly: false, page: page, scroll: 0, now: 0, trail: snapshot === snap ? drive.trail : [] });
        fs.writeFileSync(path.join(dir, name + '.png'), cv.png());
    };
    const find = name => list.findIndex(p => p.kind === 'service' && p.iface.split('.').pop() === name);
    shot('scene', snap, 0);
    shot('scene-waiting', await simulated([]), 0);
    shot('overview', snap, 1);
    shot('signs', snap, find('SignRecognitionFrontCamera'));
    console.log('Simulated previews (invented values): ' + dir + ' (' + list.length + ' pages in the app)');
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = { SAMPLES, simulated, simulatedDrive };
