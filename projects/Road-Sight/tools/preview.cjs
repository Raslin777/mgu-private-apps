'use strict';
// Draws the app's pages with SIMULATED values, using the app kit's own canvas.
// The numbers are invented to show the layout; they are not a recording from a car.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const services = require('../apps/road_sight/services');
const { Collector } = require('../apps/road_sight/collector');
const { draw, pages } = require('../apps/road_sight/view');
const { readLight, lightTrail, build } = require('../apps/road_sight/scene');
const { Steady } = require('../apps/road_sight/steady');
const { MapAsk } = require('../apps/road_sight/mapask');
const { Book, Place, read, pathOf } = require('../apps/road_sight/ahead');

// ---- an invented moment on a three-lane road ----
// A line the way the test car sends one: the angle in degrees, one curve piece, and "invalid" flags
// that mark the second piece and the vertical curvatures as not given.
const line = (y, angle, curve, len) => ({ laneBoundaryInvalidFlags: 254, statusMeasurement: 'ELEMENT_MEASURED', existenceProbability: 0.98,
    verticalCurvatureSegment1: 0, verticalCurvatureChangeSegment1: 0, modelQualifier: 'LANE_BOUNDARY_MODEL_AVAILABLE',
    pointSegment1: { commonPoint2DInvalidFlags: 252, x: 0, y: y }, baseSegment1: { commonClothoidBaseInvalidFlags: 252, angle: angle, curvature: curve },
    parametersSegment1: { commonClothoidParametersInvalidFlags: 252, curvatureChange: 0.000004, validLength: len },
    parametersSegment2: { commonClothoidParametersInvalidFlags: 255, curvatureChange: 0, validLength: 0 }, id: 6, accuracyLevel: 255 });
const besideLane = (sure, kind) => ({ invalid_flags: 252, lane_existence_probability: sure, laneType: kind, lane_type_existence_probability: 0.9 });
// The road model's lanes: a centre line of up to five curve pieces and a width (values invented).
const piece = (angle, curve, len) => ({ invalid_flags: 240, angle: angle, curvature: curve, curvature_change: 0, valid_length: len });
const modelLane = (y, width) => ({ invalidFlags: 0, centerLine: { numSegments: 2, startPoint: { commonPoint2DInvalidFlags: 252, x: 0, y: y },
    segments: [piece(0.23, -0.0009, 30), piece(0.2, -0.0009, 32), piece(0, 0, 0), piece(0, 0, 0), piece(0, 0, 0)],
    segmentsConfidence: new Array(5).fill({ confidence: 90, fusionWeights: [1, 0, 0, 0] }) },
    width: width, widthConfidence: 90, laneEndingType: 0, existenceProbability: 0.97, trackId: 1 });
const mark = (type, colour) => ({ width: 0.15, typeInfo: { type: type, existenceProbability: 0.9 }, color: colour });
// [x ahead, y left, class, movement, lane, speed, heading, brake, indicator]
const USERS = [
    [27.5, 0.1, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_EGO_LANE', 12.6, 0.01, 'REGULAR_BRAKING', 'NO_FLASHING'],
    [48, 3.7, 'TRUCK_BUS_VAN', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_NEXT_LANE_LEFT', 14.8, 0.02, 'NO_BRAKING', 'NO_FLASHING'],
    [14, -3.6, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_NEXT_LANE_RIGHT', 13.9, 0.0, 'NO_BRAKING', 'FLASHING_LEFT'],
    [62, 7.1, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_ONCOMMING', 'INITIALIZATION_UNKNOWN', 13.3, 3.13, 'NO_BRAKING', 'NO_FLASHING'],
    [36, 10.4, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_ONCOMMING', 'INITIALIZATION_UNKNOWN', 12.1, 3.14, 'NO_BRAKING', 'NO_FLASHING'],
    [22, -9.6, 'PEDESTRIAN', 'STATIONARY_OR_PARKING_OBJECT_UNKNOWN', 'INITIALIZATION_UNKNOWN', 0.1, 0, 'NO_BRAKING', 'NO_FLASHING'],
    [80, 0.4, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_EGO_LANE', 15.2, 0.03, 'NO_BRAKING', 'NO_FLASHING']
];
// In a car park (0.9.8): cars standing in the spaces on both sides of the aisle, one driving ahead along it, and a
// pedestrian between the cars.
const STANDS = 'STATIONARY_OR_PARKING_OBJECT_UNKNOWN', NO_LANE = 'INITIALIZATION_UNKNOWN', A_CAR = 'CAR_WITH_OR_WITHOUT_TRAILER';
const PARKED = [[9, 5.7, 1.57], [11.8, 5.7, 1.57], [17.4, 5.7, 1.57], [23, 5.7, -1.57], [8, -5.7, -1.57], [13.6, -5.7, 1.57], [16.4, -5.7, -1.57], [24.8, -5.7, -1.57]]
    .map(c => [c[0], c[1], A_CAR, STANDS, NO_LANE, 0, c[2], 'NO_BRAKING', 'NO_FLASHING'])
    .concat([[33, 0.2, A_CAR, 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_EGO_LANE', 3.1, 0, 'REGULAR_BRAKING', 'NO_FLASHING'],
        [20.4, 4.1, 'PEDESTRIAN', STANDS, NO_LANE, 0.1, 0, 'NO_BRAKING', 'NO_FLASHING']]);
const pad = (items, blank) => items.concat(new Array(20 - items.length).fill(blank));
const stamp = { nanoseconds: 31250000, seconds: 4821, sync_state: 'KSTDTIMESTAMPSYNCSTATE_INSYNC' };
// The camera's four lists of road users, for a list like USERS. `ids`: the camera's numbers for them, where a list is
// to carry the same numbers as another one (else 70 and on, in the list's order).
function cameraUsers(users, ids) {
    const head = { length: 0, counter: 12, dataID: 7, cRC: 0, timestamp: stamp, eventDataQualifier: 'EVENT_DATA_AVAILABLE', numberOfObjects: users.length };
    return {
        'ObjectRecognitionFrontCamera2|ObjectPosition': Object.assign({}, head, {
            objectPositionInfo: pad(users.map(u => ({ objectPositionInfoInvalidFlags: 0, positionX: u[0], positionY: u[1] })), { objectPositionInfoInvalidFlags: 3, positionX: 0, positionY: 0 }),
            objectDimensionInfo: pad(users.map(u => ({ objectDimensionInfoInvalidFlags: 1, length: 0, width: /TRUCK/.test(u[2]) ? 2.5 : /PEDES/.test(u[2]) ? 0.6 : 1.85, heigth: /TRUCK/.test(u[2]) ? 3.4 : /PEDES/.test(u[2]) ? 1.75 : 1.5 })), { length: 0, width: 0, heigth: 0 }) }),
        'ObjectRecognitionFrontCamera2|ObjectRecognition': Object.assign({}, head, { extendedQualifier: 'NORMAL_OPERATION_MODE',
            objectRecognitionInfo: pad(users.map((u, i) => ({ statusMeasurement: 'ELEMENT_MEASURED', statusMovement: u[3], classificationType: u[2],
                modeLateral: 'OBJECT_FOLLOWS_DRIVING_LANE_NO_CUTTING_IN_OR_OUT', drivingTubeMapping: u[4], objectID: ids ? ids[i] : 70 + i })),
            { statusMeasurement: 'SIGNAL_UNFILLED', statusMovement: 'SIGNAL_UNFILLED', classificationType: 'SIGNAL_UNFILLED', objectID: 255 }) }),
        'ObjectRecognitionFrontCamera2|ObjectMovement': Object.assign({}, head, {
            objectMovementInfo: pad(users.map(u => ({ objectMovementInfoInvalidFlags: 0, speedAbsoluteX: u[5] * Math.cos(u[6]), speedAbsoluteY: u[5] * Math.sin(u[6]),
                accelerationAbsoluteX: 0, accelerationAbsoluteY: 0, yawAngle: u[6], yawSpeed: 0 })), { speedAbsoluteX: 0, speedAbsoluteY: 0, yawAngle: 0, yawSpeed: 0 }) }),
        'ObjectRecognitionFrontCamera2|ObjectSensorSpecificFrontCamera': Object.assign({}, head, {
            objectFrontCameraInfo: pad(users.map(u => ({ statusFlashlight: u[8], statusBrakingLight: u[7], percentageOwnDrivingLane: 0, iTTC: 0 })),
                { statusFlashlight: 'SIGNAL_UNFILLED', statusBrakingLight: 'SIGNAL_UNFILLED' }) }) };
}
// A small road without paint (0.9.3): the road user ahead, one coming the other way, and a pedestrian beside the road.
const QUIET = [
    [27.5, 0.1, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', 'OBJECT_IN_EGO_LANE', 12.6, 0.01, 'NO_BRAKING', 'NO_FLASHING'],
    [58, 3.4, 'CAR_WITH_OR_WITHOUT_TRAILER', 'MOVING_OBJECT_MOVEMENT_DIRECTION_ONCOMMING', 'INITIALIZATION_UNKNOWN', 13.3, 3.13, 'NO_BRAKING', 'NO_FLASHING'],
    [22, -4.8, 'PEDESTRIAN', 'STATIONARY_OR_PARKING_OBJECT_UNKNOWN', 'INITIALIZATION_UNKNOWN', 0.1, 0, 'NO_BRAKING', 'NO_FLASHING']
];
const sign = (type, form, value, x, y, z, right) => ({ timestamp: 4821, value: value, type: type, trafficSignForm: form,
    position: { left: !right, right: right, overhead: false }, firstSupplementalType: 'SIGNAL_UNFILLED', secondSupplementalType: 'SIGNAL_UNFILLED',
    additionalInfo: 'NO_ADDITIONAL_RESTRICTION', variable: false, location: { locationInvalidFlags: 0, x: x, y: y, z: z } });
const noSign = { timestamp: 0, value: 0, type: 'SIGNAL_UNFILLED', trafficSignForm: 'SIGNAL_UNFILLED', position: { left: false, right: false, overhead: false }, location: { x: 0, y: 0, z: 0 } };
const SAMPLES = Object.assign({
    'LaneBoundaries|LaneBoundaries': { length: 1201, counter: 3, dataID: 1, cRC: 0, timestamp: 4821, eventDataQualifier: 'EVENT_DATA_AVAILABLE',
        extendedQualifier: 'NORMAL_OPERATION_MODE',
        laneRecognitionFront: { laneRecognitionInvalidFlags: 254, widthEgoLane: 3.5, routing: 'LANE_ROUTING_REGULAR', visibilityConditions: 'REGULAR_ENVIRONMENT_CONDITIONS' },
        // in the car's order: left and right line of the own lane, then the next line to the left and to the right
        laneBoundaryFront: [line(1.75, 0.23, -0.0009, 62), line(-1.75, 0.23, -0.0009, 60), line(5.3, 0.23, -0.0009, 55), line(-5.25, 0.23, -0.0009, 48)],
        laneBoundaryPropertiesFront: [mark('DASHED', 'WHITE'), mark('DASHED', 'WHITE'), mark('DOUBLE_LINE_UNCROSSABLE', 'YELLOW'), mark('SOLID', 'WHITE')] },
    // the car's verdict on a lane change, and on the lanes beside its own (values invented)
    'LaneBoundaries|LaneChange': { timestamp: 4821, eventDataQualifier: 'EVENT_DATA_AVAILABLE', extendedQualifier: 'NORMAL_OPERATION_MODE',
        laneChangeInfo: { laneChangeInfoStructInvalidFlags: 254, laneChange: 'NO_LANE_CHANGE', existenceProbability: 0.99 } },
    'Lanes|LanesDetection': { timestamp: stamp, eventDataQualifier: 'EVENT_DATA_AVAILABLE', extendedQualifier: 'NORMAL_OPERATION_MODE',
        laneLeft: besideLane(0.97, 'KLANETYPEEGODIRECTIONLANE'), laneLeftNext: besideLane(0.9, 'KLANETYPEONCOMINGDIRECTIONLANE'),
        laneRight: besideLane(0.96, 'KLANETYPEEGODIRECTIONLANE'), laneRightNext: besideLane(0.3, 'KLANETYPEUNKNOWN'),
        laneEgo: besideLane(0.99, 'KLANETYPEEGODIRECTIONLANE') },
    // the own car's size as BMW's scene service gives it (values invented)
    'SichtAbsicht|configuration': { egoVehicleLength: 5.26, egoVehicleWidth: 1.9, extensions: [] },
    // BMW's finished scene for the Assisted Driving View (values invented): three lanes, the car followed, three more
    // the camera has too (nearer than the camera has them, the far ones most: BMW's program squeezes distances for
    // its view), and a van beside the car that the camera cannot see
    'SichtAbsicht|cyclicSceneUpdate': { scene: { sourceTimeStamp: { seconds: 4821, nanoSeconds: 0 }, displayState: 'DISPLAY',
        egoVehicle: { positionY: 0.02, absoluteVelocityX: 13.4, laneId: 2,
            accState: { accState: 'ACTIVE', desiredDistanceSteps: 'TWO_STEPS', desiredDistance: 30, actualDistance: 21.2, followingState: 'FOLLOWING' },
            lsaState: { lsaManeuver: 'NO_MANEUVER', laneMarkingDisplayLeft: 'VISIBLE', laneMarkingLaneIdLeft: 2, laneMarkingDisplayRight: 'VISIBLE', laneMarkingLaneIdRight: 2, lsaDropCounter: 0 },
            hands0ff0ption60State: 'AVAILABLE', lightStatus: { highBeam: false, lowBeam: true, fogLightFront: false, fogLightRear: false, positionLight: true } },
        detectedObjects: [
            { objectId: 70, classification: 'CAR_WITHOUT_TRAILER', laneId: 2, positionX: 26.4, positionY: 0.12, absoluteVelocityX: 12.6, length: 4.5, width: 1.85, height: 1.5, highlighting: 'FOLLOWING' },
            { objectId: 71, classification: 'TRUCK', laneId: 1, positionX: 40.5, positionY: 3.72, absoluteVelocityX: 14.8, length: 9, width: 2.5, height: 3.4, highlighting: 'NONE' },
            { objectId: 72, classification: 'CAR_WITHOUT_TRAILER', laneId: 3, positionX: 14.1, positionY: -3.58, absoluteVelocityX: 13.9, length: 4.5, width: 1.85, height: 1.5, highlighting: 'NONE' },
            { objectId: 73, classification: 'VAN', laneId: 1, positionX: -3.5, positionY: 3.57, absoluteVelocityX: 14.2, length: 5.4, width: 2, height: 2.3, highlighting: 'NONE' },
            { objectId: 74, classification: 'CAR_WITHOUT_TRAILER', laneId: 1, positionX: 55.5, positionY: 2.98, absoluteVelocityX: 15.2, length: 4.5, width: 1.85, height: 1.5, highlighting: 'NONE' }],
        lanes: [{ laneId: 1, available: true, centerY: 3.52, width: 3.5 }, { laneId: 2, available: true, centerY: 0.02, width: 3.5 },
            { laneId: 3, available: true, centerY: -3.48, width: 3.5 }, { laneId: 4, available: false, centerY: 0, width: 0 }],
        extensions: [] } },
    'DAADataServer|RoadModel': { timestamp: stamp, eventDataQualifier: 'EVENT_DATA_AVAILABLE', extendedQualifier: 'NORMAL_OPERATION_MODE',
        leftLane: modelLane(3.5, 3.5), egoLane: modelLane(0.02, 3.5), rightLane: modelLane(-3.5, 3.4) }
}, cameraUsers(USERS), {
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
    // the navigation's word on the road, and the map's path ahead (names and numbers invented)
    'CurrentLinkInfo|currentLinkInfo': { valid: true, link: { tileDescriptor: { productId: 1, tileId: 545554321, updateRegionId: 12 }, linkId: 4711 },
        adasStreetType: 'URBAN_BOTH_DIRECTIONS', functionalRoadClass: 'SECOND_CLASS_ROAD', vssGantryPresence: 'UNKNOWN', gantryId: 0, offset: 183.972, vehicleOrientation: true },
    'Guidance|currentRoad': { elements: [{ text: 'Harbour Road' }] },
    'Guidance|nextIntersection': { intersection: { elements: [{ text: 'Mill Lane' }] }, serviceIcons: [], distance: { distance: '300', unit: 'FEET', rawDistance: 91.4 } },
    'Guidance|guidanceState': 'ACTIVE',
    // the navigation's lane row before an exit on the right (invented): four lanes the car's way, the car in the second
    // from the left, the two on the right to take. How the navigation writes this has not been seen on a car.
    'Guidance|currentLaneGuiding': { rows: [{ lanes: [
        { directionToFollow: 'NONE', otherDirections: ['STRAIGHT_ON'], isHighlighted: false, additionalLaneInfo: 'NONE', directionsToFollow: [] },
        { directionToFollow: 'NONE', otherDirections: ['STRAIGHT_ON'], isHighlighted: false, additionalLaneInfo: 'NONE', directionsToFollow: [] },
        { directionToFollow: 'SLIGHT_RIGHT', otherDirections: ['STRAIGHT_ON'], isHighlighted: true, additionalLaneInfo: 'NONE', directionsToFollow: ['SLIGHT_RIGHT'] },
        { directionToFollow: 'SLIGHT_RIGHT', otherDirections: [], isHighlighted: true, additionalLaneInfo: 'NONE', directionsToFollow: ['SLIGHT_RIGHT'] }],
        laneMarkers: ['DASHED', 'DASHED', 'SOLID'], recommendedCarPositionLaneIndex: 2, bargraphProgress: 40, length: 420, distanceToDestination: 8650 },
        // further along the route: three lanes, the right one of them the exit
        { lanes: [
            { directionToFollow: 'NONE', otherDirections: ['STRAIGHT_ON'], isHighlighted: false, additionalLaneInfo: 'NONE', directionsToFollow: [] },
            { directionToFollow: 'NONE', otherDirections: ['STRAIGHT_ON'], isHighlighted: false, additionalLaneInfo: 'NONE', directionsToFollow: [] },
            { directionToFollow: 'RIGHT', otherDirections: [], isHighlighted: true, additionalLaneInfo: 'NONE', directionsToFollow: ['RIGHT'] }],
            laneMarkers: ['DASHED', 'SOLID'], recommendedCarPositionLaneIndex: 2, bargraphProgress: 0, length: 180, distanceToDestination: 8230 }], carPositionLaneIndex: 1 },
    'Guidance|isOnGuidableRoad': true,
    'MapData|mpp': { mainPathLinks: [4711, 4712, 4719].map((id, i) => ({ linkDescriptor: { tileDescriptor: { productId: 1, tileId: 545554321, updateRegionId: 12 }, linkId: id },
        nextLinks: [], isPositiveDirection: true, length: [18400, 52100, 240300][i] })),
        sidePathLinks: [{ linkDescriptor: { tileDescriptor: { productId: 1, tileId: 545554321, updateRegionId: 12 }, linkId: 4730 }, nextLinks: [], isPositiveDirection: false, length: 9100 }] },
    'ParkDistanceInformation|FrontDistanceNotificationPDC2': { gapBarrierSector1PDCFSLH: 253, gapBarrierSector2PDCFSLH: 253, gapBarrierSector3PDCFSLH: 253,
        gapBarrierSector4PDCFSLH: 253, gapBarrierSector1PDCFSRH: 253, gapBarrierSector2PDCFSRH: 253, gapBarrierSector3PDCFSRH: 253, gapBarrierSector4PDCFSRH: 253 },
    'ParkDistanceInformation|RearDistanceNotificationPDC2': { gapBarrierSector1PDCRSLH: 121, gapBarrierSector2PDCRSLH: 163, gapBarrierSector3PDCRSLH: 253,
        gapBarrierSector4PDCRSLH: 253, gapBarrierSector1PDCRSRH: 253, gapBarrierSector2PDCRSRH: 253, gapBarrierSector3PDCRSRH: 253, gapBarrierSector4PDCRSRH: 253 }
});
// ---- an invented map of the road ahead ----
// What the navigation's map service might answer about the three links of the path above, under
// the nine numbers an app can ask for (ahead.js). The road runs north from an invented point in
// the open sea, bends gently to the right as the camera's lines do, and more sharply 180 to 330 m
// along the path. The third link is a divided road with a traffic light. How the service writes
// each value has not been seen on a car: these forms are a guess.
const MAP_LINKS = { 4711: { from: 0, to: 184, street: 'URBAN_BOTH_DIRECTIONS', limit: 45 }, 4712: { from: 184, to: 705, street: 'URBAN_BOTH_DIRECTIONS', limit: 45, turned: true },
    4719: { from: 705, to: 3108, street: 'URBAN_WITH_DIVIDING', limit: 55, light: true } };
function mapPoint(s) {
    // the place of the path at a distance along it: walked in small steps, turning as the road does
    let x = 0, y = 0, heading = Math.PI / 2;
    for (let d = 0; d < s; d += 1) { heading += (d >= 180 && d < 330 ? -0.004 : d < 180 ? -0.0009 : 0) * 1; x += Math.cos(heading); y += Math.sin(heading); }
    return { coordinatesValid: true, heightValid: false, longitude: 0.01 + x / (111320 * Math.cos(0.01 * Math.PI / 180)), latitude: 0.01 + y / 110540, height: { unit: 'METER', displayLength: 0, rawLengthMeter: 0 } };
}
function mapAnswer(params) {
    const value = (mark, v, scope, at) => ({ scope: scope || 'LINK_SCOPE', direction: mark, range: { start: at || 0, end: at || 0 }, source: 'CORE_MAP', liveLayerProductId: 0, value: v });
    const wanted = params.attributeFilter.map(a => a.attributeId);
    return { linksAttributes: params.linkFilter.map(f => {
        const link = MAP_LINKS[f.linkDescriptor.linkId], all = {}, step = link.to - link.from > 1000 ? 60 : 15, points = [];
        for (let s = link.from; s < link.to; s += step) points.push(mapPoint(s));
        points.push(mapPoint(link.to));
        all[1] = [value('DIRECTION_BOTH', { adasStreetTypeValue: link.street })];
        all[2] = [value('DIRECTION_BOTH', { frcValue: 'SECOND_CLASS_ROAD' })];
        all[3] = [value('DIRECTION_BOTH', { travelDirectionValue: /DIVIDING/.test(link.street) ? 'POSITIVE_DIRECTION' : 'BOTH_DIRECTIONS' })];
        all[4] = [value('DIRECTION_POSITIVE', { intValue: link.limit - 4 })];
        all[5] = [value('DIRECTION_POSITIVE', { intValue: link.limit - 9 })];
        all[6] = [value('DIRECTION_POSITIVE', { intValue: link.limit })];
        all[7] = [value('DIRECTION_BOTH', { coordinateListValue: link.turned ? points.reverse() : points })];
        if (link.light) all[9] = [value('DIRECTION_POSITIVE', { trafficLightValue: { trafficLightType: 'INTERSECTION', trafficLightLocations: ['OVERHEAD'] } }, 'POINT_SCOPE', 31200)];
        const map = {};
        wanted.forEach(id => { if (all[id]) map[id] = all[id]; });
        return { linkDescriptor: f.linkDescriptor, attributeMap: map, range: { start: 0, end: (link.to - link.from) * 100 } };
    }) };
}
const PERIOD = { LaneBoundaries: 60, Lanes: 60, DAADataServer: 100, SichtAbsicht: 100, ObjectRecognitionFrontCamera2: 60, SignRecognitionFrontCamera: 100, TrafficLightRecognitionFrontCameraLegacy: 60,
    GapVehicleAhead: 60, Weather: 200, TrafficSignRecognition: 500, ParkDistanceInformation: 1000, CurrentLinkInfo: 2000, Guidance: 2000, MapData: 2000 };

// A collector that has "driven" for a minute with the samples above (all of them, or only the named services):
// what it holds at the end, and how long each traffic-light colour code lasted. `samples`: other samples than these.
async function simulatedDrive(only, samples) {
    const fed = samples || SAMPLES;
    let now = 0;
    const handlers = {}, quiet = { info() {}, warn() {} }, trail = lightTrail(), book = new Book();
    const signals = { async proxy(iface) { return { iface: iface }; },
        async onAvailable(p, fn) { fn(!!PERIOD[p.iface.split('.').pop()]); },
        async on(p, name, fn) { handlers[p.iface.split('.').pop() + '|' + name] = fn; },
        call(p, method, params) { return Promise.resolve(mapAnswer(params)); } };
    const collector = new Collector(signals, services, quiet, { now: () => now, logFirst: () => false,
        onValue: (service, member, value, at) => { if (member === 'RecognitionTrafficLightCamera') trail.note(readLight(value), at); } });
    await collector.start();
    // the app's own question to the map service, asked once a second as in the app and answered from the invented map
    const ask = new MapAsk(signals, collector, quiet, { now: () => now, book: book });
    for (now = 0; now <= 60000; now += 20) {
        Object.keys(fed).forEach(key => {
            if (only && only.indexOf(key.split('|')[0]) < 0) return;
            if (now % PERIOD[key.split('|')[0]] === 0 && handlers[key]) handlers[key](fed[key]);
        });
        if (now % 1000 === 0 && ask.tick()) { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
    }
    now = 60040;
    // the road ahead at this one moment: the path's first link became the current one five and a half seconds ago,
    // and the car's speed has been counted since (the navigation's offset is not the place: see ahead.js)
    const path = pathOf(collector.valueOf('MapData', 'mpp')), place = new Place();
    place.path([{ linkDescriptor: { tileDescriptor: { productId: 1, tileId: 545554321, updateRegionId: 12 }, linkId: 4700 }, isPositiveDirection: true, length: 9000 }]);
    place.path(path); place.current(collector.valueOf('CurrentLinkInfo', 'currentLinkInfo'));
    for (let t = now - 5500; t <= now; t += 500) place.move(13.4, t);
    const ahead = read(book, place, path, now, { asked: ask.status(), offered: path.length ? true : null, stamp: collector.countOf('MapData', 'mpp') });
    return { snapshot: collector.snapshot(), trail: trail.list(), ahead: ahead, book: book };
}
async function simulated(only) { return (await simulatedDrive(only)).snapshot; }
// A downloaded map for the invented drive (every road invented): the road of the path with its lanes, a stretch
// with arrows before a crossing with traffic lights, a side road and a stop sign. Kept in a folder of its own
// under the system's temporary files, as the app keeps it in its data folder. Returns what the map says along
// the path (for the picture) and the lines of the Map data page. Three lanes each way, as the invented camera sees
// the road. `kind` 'plain': a small road instead, with no lane count on the map and one side road, as most roads
// without paint are mapped. `kind` 'fewer': two lanes each way, where the invented camera is sure of three.
function inventedMap(ahead, kind) {
    const os = require('os');
    const osm = require('../apps/road_sight/osm'), mm = require('../apps/road_sight/mapmatch'), { Maps } = require('../apps/road_sight/maps');
    const o = ahead.origin, k = Math.cos(o[1] * Math.PI / 180), line = ahead.line, s0 = ahead.s || 0;
    const degrees = p => ({ lon: o[0] + p[0] / (mm.EAST * k), lat: o[1] + p[1] / mm.NORTH });
    const at = s => mm.pointAt(line, s), heading = s => mm.headingAt(line, s);
    const along = (from, to) => { const pts = []; for (let d = from; d < to; d += 10) pts.push(at(d)); pts.push(at(to)); return pts; };
    const leave = (s, turn, far) => { const p = at(s), h = heading(s) + turn; return [p, [p[0] + far * Math.cos(h), p[1] + far * Math.sin(h)]]; };
    const across = (s, far) => { const p = at(s), h = heading(s) + Math.PI / 2; return [[p[0] - far * Math.cos(h), p[1] - far * Math.sin(h)], p, [p[0] + far * Math.cos(h), p[1] + far * Math.sin(h)]]; };
    const way = (id, tags, pts) => ({ type: 'way', id: id, geometry: pts.map(degrees), tags: tags });
    const node = (id, tags, s) => Object.assign({ type: 'node', id: id, tags: tags }, degrees(at(s)));
    const end = Math.min(line.len, s0 + 420);
    const all = kind === 'fewer' ? '4' : '6';
    const reply = kind === 'plain' ? { elements: [
        way(1, { highway: 'unclassified' }, along(Math.max(0, s0 - 40), end)),
        way(4, { highway: 'residential' }, leave(s0 + 70, Math.PI / 2, 90))] } : { elements: [
        way(1, { highway: 'secondary', lanes: all }, along(Math.max(0, s0 - 40), s0 + 40)),
        way(2, { highway: 'secondary', 'lanes:forward': '3', 'lanes:backward': '3', 'turn:lanes:forward': 'left|through|through;right' }, along(s0 + 40, s0 + 90)),
        way(3, { highway: 'secondary', lanes: all }, along(s0 + 90, end)),
        way(4, { highway: 'residential' }, leave(s0 + 40, -Math.PI / 2, 90)),
        way(5, { highway: 'tertiary', lanes: '2' }, across(s0 + 90, 110)),
        way(6, { highway: 'residential' }, leave(s0 + 150, -Math.PI / 2, 90)),
        node(10, { highway: 'traffic_signals' }, s0 + 90), node(11, { highway: 'stop' }, s0 + 140)] };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'road-sight-preview-map-'));
    const maps = new Maps({ dir: dir, get: key => ({ mapOnline: false, mapFetch: false, osmDraw: true })[key], uplink: () => 'no uplink' });
    maps._squares(ahead).forEach(key => maps.store.save(key, osm.slim(reply, key, 20424)));
    const seen = maps.look(ahead);
    maps.watch();
    return { osm: seen, status: maps.status(ahead), dir: dir, degrees: degrees, heading: heading(s0), at: at(s0) };
}
// The same invented map with no course of the road from the navigation (0.9.2): the car's own position, as a
// position service would give it, and the road ahead worked out from the map. `made` is inventedMap()'s result.
// Returns the road, what the map says along it, and the rows of the Map data page.
function inventedOwn(made, now) {
    const { Maps } = require('../apps/road_sight/maps');
    const maps = new Maps({ dir: made.dir, get: key => ({ mapOnline: false, mapFetch: false, osmDraw: true })[key], uplink: () => 'no uplink' });
    const here = made.degrees(made.at), pos = { lon: here.lon, lat: here.lat, at: now - 400, heading: made.heading, speed: 13.4 };
    const own = maps.own(pos, now, 13.4);
    const road = Object.assign({ state: 'no path', links: 0, total: null, unit: '', byShape: false, place: null, here: null, stretches: [], sent: [], numbers: [], asked: null, offered: null }, own);
    const seen = maps.look(road);
    maps.watch();
    return { road: road, osm: seen, status: maps.status(road, pos), pos: pos };
}
// What the Map data page says about where the car is, for the previews: the app's own reader (position.js), fed
// invented positions in the forms the head unit's services use, six seconds of driving along the invented road.
// `by` 'navigation': the navigation's own position is there, its satellite fix and the receiver stand by.
// `by` 'receiver': the navigation says nothing; the head unit's receiver is used, the car's network stands by.
function inventedWhere(made, now, by) {
    const { Position } = require('../apps/road_sight/position');
    const there = ['Positioning', 'PositioningCAN', 'GPSData'];
    const where = new Position({ offered: name => there.indexOf(name) >= 0 });
    const h = made.heading, compass = ((90 - h * 180 / Math.PI) % 360 + 360) % 360;
    const raw = v => 2147483648 + Math.round(v * 3600000), left = Math.round(((360 - compass) % 360) / 1.40625) % 256;
    for (let i = 5; i >= 0; i--) {
        const at = now - 400 - i * 1000, d = made.degrees([made.at[0] - i * 13.4 * Math.cos(h), made.at[1] - i * 13.4 * Math.sin(h)]);
        if (by === 'navigation') {
            where.note('Positioning', 'currentLocation', { coordinatesValid: true, longitude: d.lon, latitude: d.lat, heading: compass, status: 'ON_ROAD' }, at);
            where.note('Positioning', 'rawPositionData', { fixType: 'FIX_3D', heading: compass, position: { coordinatesValid: true, longitude: d.lon, latitude: d.lat } }, at);
        }
        where.note('PositioningCAN', 'statusGpsPositionExtension', { statusHeadingGPSMOST: left, speedGPSMOST: 32768 + 1340 }, at);
        where.note('PositioningCAN', 'statusGpsPosition', { statusGPSLongitudeMOST: raw(d.lon), statusGPSLatitudeMOST: raw(d.lat) }, at);
        if (by !== 'navigation') where.note('GPSData', 'GPSPositionCAN', { statusGPSLongitudeCAN: raw(d.lon), statusGPSLatitudeCAN: raw(d.lat) }, at);
    }
    return where.status(now);
}
// A car park of the invented downloaded map (0.9.8), with the car in it: an L-shaped one of some 110 m by 70 m with
// its aisles, and a multi-storey one beside it. Kept as the app keeps it and looked at as the app looks at it.
// Returns what the picture is given (maps.lot), why nothing is drawn where nothing is, and the Map data page's rows.
function inventedLot(now) {
    const os = require('os');
    const osm = require('../apps/road_sight/osm'), mm = require('../apps/road_sight/mapmatch'), { Maps } = require('../apps/road_sight/maps');
    const LAT = 10.02, LON = 20.02, K = Math.cos(LAT * Math.PI / 180), key = osm.keyOf(LAT, LON);
    const at = (east, north) => ({ lat: LAT + north / mm.NORTH, lon: LON + east / (mm.EAST * K) });
    const ring = pts => pts.concat([pts[0]]).map(p => at(p[0], p[1]));
    const way = (id, tags, geometry) => ({ type: 'way', id: id, tags: tags, geometry: geometry });
    const reply = { elements: [
        way(1, { amenity: 'parking', parking: 'surface', access: 'customers', capacity: '240' }, ring([[-14, -34], [96, -34], [96, 12], [70, 12], [70, 36], [-14, 36]])),
        way(2, { amenity: 'parking', parking: 'multi-storey', fee: 'yes' }, ring([[108, -30], [150, -30], [150, 10], [108, 10]])),
        way(3, { highway: 'service', service: 'parking_aisle' }, [at(-10, 0), at(92, 0)]),
        way(4, { highway: 'service', service: 'parking_aisle' }, [at(-10, -22), at(92, -22)]),
        way(5, { highway: 'service', service: 'parking_aisle' }, [at(-10, 24), at(66, 24)]),
        way(6, { highway: 'service', service: 'parking_aisle', oneway: 'yes' }, [at(-10, -22), at(-10, 24)]),
        way(7, { highway: 'service', service: 'parking_aisle' }, [at(60, -22), at(60, 24)])] };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'road-sight-preview-lot-'));
    const maps = new Maps({ dir: dir, get: name => ({ mapOnline: false, mapFetch: false, osmDraw: true })[name], uplink: () => 'no uplink', now: () => now });
    maps.store.save(key, osm.slim({ elements: [] }, key, 20424)); maps.store.saveLots(key, osm.lotSlim(reply, key, 20424));
    // on the middle aisle, 18 m inside the car park and pointing along it
    const pos = Object.assign(at(4, 0), { at: now - 300, heading: 0 }), seen = maps.lot(pos, now, 0);
    maps.watch();
    return { lot: { view: seen, why: maps.lotWhy }, status: maps.status(null, pos), pos: pos, maps: maps, key: key };
}
async function main() {
    const { Canvas } = require(path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas'));
    const drive = await simulatedDrive(), snap = drive.snapshot;
    const dir = path.join(root, 'preview'); fs.mkdirSync(dir, { recursive: true });
    fs.readdirSync(dir).filter(f => /\.png$/.test(f)).forEach(f => fs.unlinkSync(path.join(dir, f)));
    const list = pages(snap, false);
    // `details` false draws the scene's drive view, from a memory that has seen this one moment; `smooth` with the
    // rounded models, as the head unit's own renderer draws them
    const shot = (name, snapshot, page, details, smooth, map, row, more) => {
        const cv = new Canvas(1600, 520), steady = new Steady(), ahead = (snapshot === snap || more) && map !== false ? drive.ahead : null;
        const road = more && more.ahead ? more.ahead : ahead, osm = more && more.osm ? more.osm : null;
        // the memory has seen this moment for a second and a half before the frame that is drawn: the road grows into
        // the distance, and lanes fade in (each of these frames counts as a new message from the car, or the road users
        // would be taken as lost). It is shown the downloaded map as the page shows it (view.js): the map's lanes for
        // this stretch, and the map's lane row where the navigation shows none
        // `more.first`: what the car sent until `more.until`, where a picture is to show what the memory makes of a change
        if (page === 0) for (let at = more && more.from ? more.from : 3482, i = 1; at < 5000; at += 66, i++) {
            const picture = build(more && more.first && at < more.until ? more.first : snapshot, more && more.gap ? { gap: more.gap } : undefined);
            if (row === false && picture.nav) picture.nav.row = null;
            if (osm && osm.row && !(picture.nav && picture.nav.row)) picture.nav = Object.assign({}, picture.nav, { row: osm.row });
            const only = !!(more && more.mapOnly);
            picture.laid = osm && osm.road && (only || !(more && more.mapFirst === false)) ? osm.road : null;
            steady.update(Object.assign(picture, { ahead: road, mapOnly: only, stamps: { camera: -i, scene: -i, lanes: -i } }), at);
        }
        draw(cv, Object.assign({ snapshot: snapshot, liveOnly: false, page: page, scroll: 0, now: 5000, trail: snapshot === snap ? drive.trail : [],
            steady: steady, details: details !== false, smooth: smooth === true, ahead: ahead, asked: ahead ? ahead.asked : null, navLanes: row !== false }, more));
        fs.writeFileSync(path.join(dir, name + '.png'), cv.png());
    };
    const find = name => list.findIndex(p => p.kind === 'service' && p.iface.split('.').pop() === name);
    shot('scene', snap, 0, false, true);
    shot('scene-light', snap, 0, false, false);
    shot('scene-no-map', snap, 0, false, true, false);
    shot('scene-no-row', snap, 0, false, true, true, false);
    shot('details', snap, 0);
    shot('scene-waiting', await simulated([]), 0, false);
    shot('map', snap, list.findIndex(p => p.kind === 'map'));
    shot('overview', snap, list.findIndex(p => p.kind === 'overview'));
    shot('signs', snap, find('SignRecognitionFrontCamera'));
    // with a downloaded map and no route: the map's lanes and arrows as the plate, a side road, the crossing with its
    // lights and a stop sign ahead; and the Map data page
    const made = inventedMap(drive.ahead), noRoute = snap.filter(svc => svc.name !== 'Guidance');
    shot('scene-map-data', noRoute, 0, false, true, true, true, { osm: made.osm });
    const byNav = inventedWhere(made, 5000, 'navigation');
    shot('mapdata', snap, list.findIndex(p => p.kind === 'osm'), true, false, true, true, { mapData: () => made.status, where: () => byNav });
    // the same map with no course of the road from the navigation (0.9.2): the car's own position, and the road ahead
    // worked out from the map; the drive view it gives, and the Map data page
    const own = inventedOwn(made, 5000), byReceiver = inventedWhere(made, 5000, 'receiver');
    shot('scene-own-road', noRoute, 0, false, true, true, true, { ahead: own.road, osm: own.osm });
    shot('mapdata-own', snap, list.findIndex(p => p.kind === 'osm'), true, false, true, true, { ahead: own.road, mapData: () => own.status, where: () => byReceiver });
    // the map first (0.9.3). The small print of the details view says where the road drawn is from; and with a map
    // that has fewer lanes than the camera is sure of, that the camera's lanes are drawn instead
    shot('details-map-road', noRoute, 0, true, true, true, true, { osm: made.osm });
    const fewer = inventedMap(drive.ahead, 'fewer');
    shot('details-camera-sure', noRoute, 0, true, true, true, true, { osm: fewer.osm });
    // a road without paint: the car reports no line and no lane, the map has the road with no lane count, and the
    // road is drawn from the map with the road users the camera sees on it; the same moment with the map first
    // switched off (the picture up to 0.9.2); and its small print
    const quiet = await simulatedDrive(null, Object.assign({}, SAMPLES, cameraUsers(QUIET)));
    const noPaint = quiet.snapshot.filter(svc => ['Guidance', 'LaneBoundaries', 'Lanes', 'DAADataServer', 'SichtAbsicht'].indexOf(svc.name) < 0);
    const small = inventedMap(quiet.ahead, 'plain'), smallOwn = inventedOwn(small, 5000);
    shot('scene-no-paint', noPaint, 0, false, true, true, true, { ahead: smallOwn.road, osm: smallOwn.osm });
    shot('scene-no-paint-off', noPaint, 0, false, true, true, true, { ahead: smallOwn.road, osm: smallOwn.osm, mapFirst: false });
    shot('details-no-paint', noPaint, 0, true, true, true, true, { ahead: smallOwn.road, osm: smallOwn.osm });
    // the map only (0.9.4, a setting): every lane and line from the map, the camera placing the car and the road users;
    // its small print with a map that has fewer lanes than the camera sees (the map stays); and no map for the place
    shot('scene-map-only', noRoute, 0, false, true, true, true, { ahead: own.road, osm: own.osm, mapOnly: true });
    shot('details-map-only', noRoute, 0, true, true, true, true, { osm: fewer.osm, mapOnly: true });
    shot('scene-map-only-none', noRoute, 0, false, true, true, true, { mapOnly: true });
    // road users drawn from memory (0.9.5): two cars the camera reported for a second and a half and then left out of
    // its list. One is in front of the car ahead, which hides it; the other is beside the own car, where the camera
    // does not see. Both are still drawn, see-through, where they probably are; the small print counts them
    const SAME = 'MOVING_OBJECT_MOVEMENT_DIRECTION_SAME_AS_EGOVEHICLE', CAR = 'CAR_WITH_OR_WITHOUT_TRAILER';
    const before = await simulatedDrive(null, Object.assign({}, SAMPLES, cameraUsers(USERS.concat([
        [46, 0.3, CAR, SAME, 'OBJECT_IN_EGO_LANE', 12.6, 0.01, 'NO_BRAKING', 'NO_FLASHING'], [5.2, -3.6, CAR, SAME, 'OBJECT_IN_NEXT_LANE_RIGHT', 13.4, 0, 'NO_BRAKING', 'NO_FLASHING']]))));
    shot('scene-remembered', snap, 0, false, true, true, true, { first: before.snapshot, from: 2690, until: 4340 });
    shot('details-remembered', snap, 0, true, true, true, true, { first: before.snapshot, from: 2690, until: 4340 });
    // the drive view without its distance marks (a setting)
    shot('scene-no-marks', snap, 0, false, true, true, true, { marks: false });
    // 0.9.7. The distances to road users with the camera's number halved (a setting; or what the app measures against
    // the car's own speed, where that comes to two): the drive view, and the small print that says so. And the Map
    // data page while the map for 100 miles round the car is being fetched
    const halved = { k: 2, how: 'measured on this drive', measured: { k: 2.03, n: 31, users: 9, spread: 0.11, sure: true } };
    shot('scene-halved', snap, 0, false, true, true, true, { gap: halved });
    shot('details-halved', snap, 0, true, true, true, true, { gap: halved });
    const wideStatus = Object.assign({}, made.status, { allowed: true, uplink: 'uplink ready', reached: { ok: true, note: '', ms: 420 }, squares: 648, bytes: 23.4 * 1048576, wide: { total: 3419, have: 612, why: '', bytes: 71.2 * 1048576 },
        down: { state: 'working', done: 612, failed: 0, total: 621, left: 9, wire: 71.2 * 1048576, note: '', lastMs: 36300, asking: 9, landing: false } });
    shot('mapdata-wide', snap, list.findIndex(p => p.kind === 'osm'), true, false, true, true, { mapData: () => wideStatus, where: () => byNav });
    // 0.9.8. In a car park of the downloaded map: its ground and its aisles round the car, from the map and the car's
    // own position, with the cars the camera sees; its small print; and the Map data page with the room the map may
    // take used up while the map for 100 miles is fetched: the nearest squares are there, far ones went for them
    const parked = await simulatedDrive(null, Object.assign({}, SAMPLES, cameraUsers(PARKED)));
    const inLot = parked.snapshot.filter(svc => ['ObjectRecognitionFrontCamera2', 'Weather', 'ParkDistanceInformation'].indexOf(svc.name) >= 0), there = inventedLot(5000);
    shot('scene-car-park', inLot, 0, false, true, false, true, { lot: there.lot });
    shot('details-car-park', inLot, 0, true, true, false, true, { lot: there.lot });
    const fullText = 'the room for the map is used up (64 MB)';
    const roomStatus = Object.assign({}, made.status, { allowed: true, uplink: 'uplink ready', reached: { ok: true, note: '', ms: 420 }, squares: 1466, bytes: 63.8 * 1048576, room: 64 * 1048576, allow: 100 * 1048576, removed: 37,
        parks: { on: true, squares: 9, bytes: 141 * 1024, waiting: 0, down: { state: 'idle', done: 9, failed: 0, total: 9, left: 0, wire: 0, note: '', lastMs: 2100, asking: 0, landing: false }, why: '' },
        wide: { total: 3419, have: 1438, why: 'as much as fits is here, the nearest squares: ' + fullText, bytes: 38.6 * 1048576 },
        down: { state: 'stopped', done: 1466, failed: 0, total: 1475, left: 0, wire: 171.4 * 1048576, note: fullText, lastMs: 41200, asking: 0, landing: false } });
    shot('mapdata-room', snap, list.findIndex(p => p.kind === 'osm'), true, false, true, true, { mapData: () => roomStatus, where: () => byNav });
    // the vehicle models close up (0.9.6), larger than the drive view ever shows them. Above: a car from behind with the
    // own car's band of light, the same from the side and behind, and from the front. Below: a van, a lorry, a bus
    const mesh = require('../apps/road_sight/mesh'), sheet = new Canvas(1600, 1000);
    sheet.fillRect(0, 0, 1600, 1000, '#0a0e15');
    [['car', 0, 4.9, 1.9, 1.46, 1, true], ['car', 0.55, 4.9, 1.9, 1.46, 1], ['car', Math.PI - 0.6, 4.9, 1.9, 1.46, 1],
        ['van', 0.55, 5.2, 2, 2, 1.1], ['truck', 0.5, 9.5, 2.5, 3.5, 2.1], ['bus', Math.PI - 0.55, 11, 2.5, 3.1, 2.1]].forEach((v, i) => {
        const back = 10 * v[5], up = 2.9 * v[5], COS = Math.cos(0.24), SIN = Math.sin(0.24), cx = [267, 780, 1345][i % 3], cy = 330 + (i > 2 ? 480 : 0);
        const project = (x, y, z) => { const dx = x + back, dz = (z || 0) - up, depth = dx * COS - dz * SIN; return depth >= 0.5 ? [cx - 1250 * y / depth, cy - 1250 * (dx * SIN + dz * COS) / depth, depth] : null; };
        const o = { x: 0, y: 0, yaw: v[1], len: v[2], wid: v[3], hgt: v[4], brake: 1, flash: '', band: !!v[6] };
        mesh.shadow(sheet, o, project, 0.7);
        mesh.drawModel(sheet, mesh.modelOf(v[0], 2), o, project, [-back, 0, up], mesh.paints([228, 232, 238], [16, 22, 30], o, false), [0, 0, 0, 0]);
    });
    fs.writeFileSync(path.join(dir, 'models.png'), sheet.png());
    console.log('Simulated previews (invented values): ' + dir + ' (' + list.length + ' pages in the app)');
}
if (require.main === module) main().catch(e => { console.error(e); process.exitCode = 1; });
module.exports = { SAMPLES, QUIET, PARKED, cameraUsers, simulated, simulatedDrive, inventedMap, inventedOwn, inventedWhere, inventedLot };
