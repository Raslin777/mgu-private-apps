'use strict';
// What the app listens to: the values the car sends to the head unit by itself. Subscriptions only;
// nothing is asked of the car here. Each value is scaled and handed to the inputs.
//
// On the test car the selected mode, the speed, the engine speed, the car's state (parked or driving),
// the vehicle-ahead distance and the speed-limit class have been seen arriving; the others are in the
// head unit's list of forwarded signals but have not been seen yet. The page "Inputs" shows which arrive.
const MODE = { INITIALISIERUNG: 0, SPORT_DYNAMIC: 1, SPORT_EXPERT: 2, SPORT_INDIVIDUAL: 3, COMFORT: 4, COMFORT_PLUS: 5, COMFORT_INDIVIDUAL: 6,
    ECO_PRO_EFFICIENT: 7, ECO_PRO_PLUS: 8, ECO_PRO_INDIVIDUAL: 9, ADAPTIVE: 10 };
const MODE_NAME = { 1: 'Sport', 2: 'Sport Plus', 3: 'Sport Individual', 4: 'Comfort', 5: 'Comfort Plus', 6: 'Comfort Individual',
    7: 'Eco Pro', 8: 'Eco Pro Plus', 9: 'Eco Pro Individual', 10: 'Adaptive' };
const ADAPTIVE = 10;
const PROGRAM = { DUNKELSCHALTUNG: 0, S_MINUS_PROGRAMM: 1, M_MINUS_PROGRAMM: 2, L_MINUS_PROGRAMM: 3, C_MINUS_PROGRAMM: 4, B_PROGRAMM: 5, SIGNAL_UNGUELTIG: 7 };
const SELECTION = { INITIALISIERUNG: 0, N: 1, R: 2, P: 3, NP: 4, _1: 5, _2: 6, _3: 7, _4: 8, _5: 9, _6: 10, _7: 11, _8: 12, _9: 13, SIGNAL_UNGUELTIG: 15 };
const CONDITION = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5, PRUEFEN_ANALYSE_DIAGNOSE: 7,
    FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12, SIGNAL_UNBEFUELLT: 15 };
const INDICATE = { BLINKEN_AUS: 0, DAUERBLINKEN_LINKS: 7, DAUERBLINKEN_RECHTS: 8, TIPPBLINKEN_LINKS: 9, TIPPBLINKEN_RECHTS: 10,
    FAS_RICHTUNGSBLINKEN_LOWPRIO_LINKS: 18, FAS_RICHTUNGSBLINKEN_LOWPRIO_RECHTS: 19, FAS_RICHTUNGSBLINKEN_MIDPRIO_LINKS: 20,
    FAS_RICHTUNGSBLINKEN_MIDPRIO_RECHTS: 21, FAS_RICHTUNGSBLINKEN_HIGHPRIO_LINKS: 22, FAS_RICHTUNGSBLINKEN_HIGHPRIO_RECHTS: 23 };
const LEFT = [7, 9, 18, 20, 22], RIGHT = [8, 10, 19, 21, 23];
const STREET = { RAIL: 1, TRAFFIC_CALMED_ZONE_BOTH_DIRECTIONS: 2, TRAFFIC_CALMED_ZONE_ONEWAY: 3, RESIDENTAL_AREA_BOTH_DIRECTIONS: 4,
    RESIDENTAL_AREA_ONEWAY: 5, URBAN_BOTH_DIRECTIONS: 6, URBAN_ONEWAY: 7, URBAN_WITH_DIVIDING: 8, CITY_MOTORWAY: 9, CITY_MOTORWAY_WITH_DIVIDING: 10,
    HIGHWAY: 11, HIGHWAY_WITH_DIVIDING: 12, FEDERAL_HIGHWAY: 13, FEDERAL_HIGHWAY_WITH_DIVIDING: 14, FEDERAL_HIGHWAY_ENTRY: 15,
    FEDERAL_HIGHWAY_EXIT: 16, FEDERAL_HIGHWAY_ENTRY_AND_EXIT: 17, MOTORWAY: 18, MOTORWAY_ENTRY: 19, MOTORWAY_EXIT: 20,
    MOTORWAY_ENTRY_AND_EXIT: 21, FERRY: 22, RACE_COURSE: 23 };
// the street type as the rules count it (one less than the navigation's number)
const ROAD_NAME = { 0: 'track', 1: 'traffic-calmed', 2: 'traffic-calmed', 3: 'residential', 4: 'residential', 5: 'urban', 6: 'urban', 7: 'urban, divided',
    8: 'city motorway', 9: 'city motorway', 10: 'country road', 11: 'country road, divided', 12: 'highway', 13: 'highway, divided',
    14: 'highway entry', 15: 'highway exit', 16: 'highway entry/exit', 17: 'motorway', 18: 'motorway entry', 19: 'motorway exit',
    20: 'motorway entry/exit', 21: 'ferry', 22: 'race track' };

// The binding hands an enumeration over as its name or as its number.
function code(x, names) {
    if (typeof x === 'number') return x;
    if (typeof x === 'string') { if (names[x] !== undefined) return names[x]; const n = Number(x); return isFinite(n) && x !== '' ? n : undefined; }
    return undefined;
}
const raw16 = x => (typeof x === 'number' && x >= 0 && x < 65535 ? x : undefined);

// One entry per service: member -> what to do with a value. put(key, source, value).
function services(put, opts) {
    const gap = { at: 0, distance: null, rate: 0 };
    return [
        { name: 'driving-mode service', iface: 'de.bmw.infotainment.drivingexcitement.FES', instance: '1', keys: ['mode'], members: {
            statusFESVehicleDynamicSwitchHMI: v => { const m = code(v && v.actualValueModeDrivingExperience, MODE); if (m !== undefined && m < 61) put('mode', 'driving-mode service', m); } } },
        { name: 'speed service', iface: 'de.bmw.infotainment.vehicle.Vehicle2', instance: '1', keys: ['speed'], members: {
            statusCarSpeed2: v => { const r = raw16(v && v.speedVehicleCentreOfGravity); if (r !== undefined) put('speed', 'speed service', r * 0.015625 / 3.6); } } },
        { name: 'dynamics service', iface: 'de.bmw.infotainment.vehicle.CDS2', instance: '1', keys: ['accelLong', 'accelLat', 'yaw'], members: {
            statusLongitudinalAccelerationMassCenter: v => { const r = raw16(v && v.longitudinalAccelerationCentreOfGravity); if (r !== undefined) put('accelLong', 'dynamics service', r * 0.002 - 65); },
            statusLateralAccelerationMassCenter: v => { const r = raw16(v && v.lateralAccelerationCentreOfGravity); if (r !== undefined) put('accelLat', 'dynamics service', r * 0.002 - 65); },
            // scale taken from the usual form of this signal (0.005 degrees a second a step, zero at 32768): not confirmed on a car
            statusYawVelocityVehicle: v => { const r = raw16(v && v.yawVelocityVehicle); if (r !== undefined) put('yaw', 'dynamics service', r * 0.005 - 163.84); } } },
        { name: 'steering service', iface: 'de.bmw.infotainment.drivingexcitement.XView', instance: '1', keys: ['steer'], members: {
            // scale taken from the usual form of this signal (0.04395 degrees a step): not confirmed on a car
            statusSteeringAngleDriver: v => { const r = raw16(v && v.actualValueSteeringAngleDriver); if (r !== undefined) put('steer', 'steering service', r * 0.04395 - 1440.11); } } },
        { name: 'engine service', iface: 'de.bmw.infotainment.vehicle.CDS', instance: '1', keys: ['engine'], members: {
            statusEngineSpeed2: v => { const r = raw16(v && v.actualValueRPMEngineCrankshaft); if (r !== undefined) put('engine', 'engine service', r * 0.25 * 0.10471976); } } },
        { name: 'gearbox program service', iface: 'de.bmw.infotainment.misc.MDrive', instance: '1', keys: ['sportProgram'], members: {
            dataDisplayGearbox: v => { const p = code(v && v.displayProgramGearbox, PROGRAM); if (p !== undefined && p !== 7) put('sportProgram', 'gearbox program service', p === 1); } } },
        { name: 'gear service', iface: 'de.bmw.infrastructure.VehicleInformation', instance: '1', keys: ['forward'], members: {
            DataPowerTrain2: v => { const g = code(v && v.statusGearSelectionDrive, SELECTION); if (g !== undefined && g !== 0 && g !== 15) put('forward', 'gear service', g > 4); } } },
        { name: 'car-state service', iface: 'de.bmw.infrastructure.VehicleCondition', instance: '1', keys: ['parked'], members: {
            VehicleCondition: v => { const c = code(v && v.statusConditionVehicle, CONDITION); if (c !== undefined && c !== 15) put('parked', 'car-state service', c >= 1 && c <= 3); } } },
        { name: 'lights service', iface: 'de.bmw.body.Light', instance: '1', keys: ['indicator'], members: {
            StatusFunctionsIndicators: v => { const n = code(v && v.activeFunctionIndicateDirection, INDICATE); if (n !== undefined && n < 253) put('indicator', 'lights service', LEFT.indexOf(n) >= 0 ? 1 : RIGHT.indexOf(n) >= 0 ? 2 : 0); } } },
        { name: 'display data service', iface: 'de.bmw.infotainment.displaydata.DisplayDataServer2', instance: '1', keys: ['cruise'], members: {
            functionalLibraryData: v => { const c = code(v && v.ldmSetSpeed && v.ldmSetSpeed.ldmSetSpeedColour, { OFF: 0, ACTIVE_GREEN: 1, INACTIVE_GREY: 2 }); if (c !== undefined && c <= 2) put('cruise', 'display data service', c === 1); } } },
        { name: 'older display data service', iface: 'de.bmw.infotainment.displaydataserver.DisplayDataServer', instance: '1', keys: ['cruise'], members: {
            functionalLibraryData: v => { const c = code(v && v.ldmSymColor, { LDM_OFF: 0, LDM_ACTIVE: 1, LDM_UEBERTRETEN: 2, LDM_STANDBY: 3, LDM_CRITICAL: 4, LDM_BRAKE_ONLY: 5 }); if (c !== undefined && c <= 5) put('cruise', 'older display data service', c === 1 || c === 2); } } },
        { name: 'vehicle-ahead service', iface: 'de.bmw.dass.GapVehicleAhead', instance: '1', keys: ['ahead'], members: {
            GapVehicleDrivingAhead: v => {
                const now = opts.now(), n = v && v.gapVehicleDrivingAhead, measured = String(v && v.statusMeasurementVehicleDrivingAhead);
                const seen = typeof n === 'number' && n < 250 && !/^(KEIN|0$|FUNKTION|SIGNAL|13$|14$|15$|undefined$)/.test(measured);
                if (!seen) { gap.distance = null; gap.rate = 0; put('ahead', 'vehicle-ahead service', null); return; }
                // The service gives a distance only. The other vehicle's speed is the car's own plus how fast the gap changes.
                const distance = n * opts.gapScale(), dt = (now - gap.at) / 1000;
                if (gap.distance !== null && dt > 0.005 && dt < 1) gap.rate += Math.min(1, dt) * ((distance - gap.distance) / dt - gap.rate);
                else if (gap.distance === null || dt >= 1) gap.rate = 0;
                if (dt > 0.005 || gap.distance === null) { gap.distance = distance; gap.at = now; }
                const own = opts.speed();
                put('ahead', 'vehicle-ahead service', { distance: distance, speed: typeof own === 'number' ? Math.max(0, own + gap.rate) : undefined, raw: n });
            } } },
        { name: 'sign service', iface: 'de.bmw.dass.TrafficSignRecognition', instance: '1', keys: ['limit'], events: true, members: {
            // the class counted in steps of 5 in the unit shown (class 9 was seen with a 45 mph limit, once): an assumption
            TrafficSignRecognition: v => { const c = v && v.presentClassLimitSpeed; if (typeof c === 'number' && c < 250) put('limit', 'sign service', c >= 1 && c <= 40 ? c * 5 * (opts.limitUnit() === 'kmh' ? 0.27778 : 0.44704) : null); } } },
        { name: 'navigation service', iface: 'de.bmw.infotainment.navigation.currentlinkinfo.CurrentLinkInfo', instance: 'Main_Instance', keys: ['road'], members: {
            // only the street type is taken; the link's number says where the car is and is not kept, shown or logged
            currentLinkInfo: v => { const t = code(v && v.adasStreetType, STREET); if (v && v.valid !== false && v.valid !== 0 && t !== undefined && t >= 1 && t <= 23) put('road', 'navigation service', t - 1); } } }
    ];
}
class Listener {
    constructor(signals, inputs, log, opts) {
        this.signals = signals; this.inputs = inputs; this.log = log; this.stopped = false; this.subs = [];
        this.list = services((key, source, value) => { if (!this.stopped) inputs.put(key, source, value); }, opts);
    }
    async start() {
        // one service after another: a service that cannot be opened must not stop the rest
        for (let k = 0; k < this.list.length && !this.stopped; k++) {
            const svc = this.list[k];
            let sub = null;
            try { sub = await this.signals.watch(svc.iface, svc.instance, svc.members, this.log); }
            catch (e) { sub = { error: String(e && e.message || e), available: false }; }
            if (this.stopped) { if (sub && sub.shutdown) Promise.resolve(sub.shutdown()).catch(() => {}); return; }
            this.subs.push({ svc: svc, sub: sub });
            if (sub && sub.error) this.log.warn('adaptive-check ' + svc.name + ': ' + String(sub.error).slice(0, 120));
        }
    }
    // Tells the inputs which services are offered now; called about once a second.
    refresh() {
        this.subs.forEach(x => x.svc.keys.forEach(key => this.inputs.offered(key, x.svc.name, x.sub.error ? false : x.sub.available === true)));
    }
    status() { return this.subs.map(x => ({ name: x.svc.name, offered: x.sub.available === true, error: x.sub.error ? String(x.sub.error).slice(0, 80) : '' })); }
    stop() {
        this.stopped = true;
        const subs = this.subs; this.subs = [];
        subs.forEach(x => { if (x.sub && x.sub.shutdown) Promise.resolve().then(() => x.sub.shutdown()).catch(() => {}); });
    }
}
module.exports = { Listener, services, code, MODE_NAME, ROAD_NAME, ADAPTIVE };
