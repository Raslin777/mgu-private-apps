'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('../tools/harness.cjs');
const { READS } = require('../apps/adaptive_check/reads');
const { services } = require('../apps/adaptive_check/listen');
const { PAGES } = require('../apps/adaptive_check/view');

const FES = 'de.bmw.infotainment.drivingexcitement.FES', SPEED = 'de.bmw.infotainment.vehicle.Vehicle2', CDS2 = 'de.bmw.infotainment.vehicle.CDS2';
const float = x => { const b = Buffer.alloc(4); b.writeFloatBE(x, 0); return Array.from(b); };
const ok = (identifier, data) => [0x62, identifier >> 8, identifier & 255].concat(data);
const chassisAnswer = value => { const b = new Array(63).fill(0); b[62] = value; return ok(0xDD3D, b); };
// a car at 90 km/h in Adaptive, sending speed and accelerations, whose units answer the reads
function car(state) {
    return {
        replies: (address, id) => (id === 0xDA2C ? ok(id, [0, state.pedal]) : id === 0xDA1F ? ok(id, [0, state.pedal >= 100 ? 1 : 0]) :
            id === 0xDA28 ? ok(id, [0, 0, 0, 0]) : id === 0xDA2E ? ok(id, [0x08, 0x03]) : id === 0xDD3D ? chassisAnswer(state.chassis) :
            id === 0xDC0A ? ok(id, [3, 232, 0, 0, 3, 232, 0, 0, 2, 88, 0, 0, 2, 88, 0, 0]) : null),
        during: world => {
            world.send(SPEED, 'statusCarSpeed2', { speedVehicleCentreOfGravity: 90 * 64 });
            world.send(CDS2, 'statusLongitudinalAccelerationMassCenter', { longitudinalAccelerationCentreOfGravity: 32500 });
            world.send(CDS2, 'statusLateralAccelerationMassCenter', { lateralAccelerationCentreOfGravity: 32500 });
        }
    };
}

test('the manifest names every service the app listens to, and every button and setting is the app\'s', () => {
    const world = boot();
    const listed = Object.keys(world.spec.signals);
    services(() => {}, {}).forEach(svc => {
        assert.ok(listed.indexOf(svc.iface) >= 0, svc.iface);
        const entry = world.spec.signals[svc.iface];
        assert.equal(entry._instances, svc.instance);
        Object.keys(svc.members).forEach(m => assert.ok(entry[m] || (entry._broadcasts || []).indexOf(m) >= 0, svc.iface + '.' + m));
    });
    const tasu = world.spec.signals['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu'];
    assert.deepEqual(tasu._methods, ['sendTasuRequest']); assert.deepEqual(tasu._broadcasts, ['sendTasuResponse']);
    // nothing in the manifest can write: no field is asked for with a setter
    listed.forEach(iface => Object.keys(world.spec.signals[iface]).filter(k => k[0] !== '_').forEach(k => assert.ok(/^r?s$/.test(world.spec.signals[iface][k]), iface + '.' + k)));
    assert.equal(world.spec.autostart, false);
    assert.equal(world.spec.settings.filter(s => s.key === 'diag')[0].default, 'all');
});

test('kick-down in Adaptive: the rules say Sport, the suspension unit agrees, the pages draw', async () => {
    const state = { pedal: 20, chassis: 4 };
    const world = boot(car(state));
    const bg = await world.start();
    world.send(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 'ADAPTIVE' });
    await world.advance(4000);
    let m = bg.model();
    assert.equal(m.adaptive, true); assert.equal(m.stateName, 'Comfort');
    assert.equal(m.chassis.known, true); assert.equal(m.chassis.name, 'Comfort'); assert.equal(m.chassis.agree, true);
    assert.ok(Math.abs(m.view.speed - 25) < 1e-6);
    assert.equal(m.inputs.filter(i => i.key === 'pedal')[0].state, 'live');
    assert.equal(m.inputs.filter(i => i.key === 'bend')[0].state, 'none');
    assert.equal(m.rules.filter(r => r.id === 'c13')[0].status, 'running');
    assert.equal(m.rules.filter(r => r.id === 'c16')[0].status, 'no source');
    assert.equal(m.rules.filter(r => r.id === 'c18')[0].status, 'waiting', 'steering has a source, but nothing has come from it');
    assert.equal(m.diag.ready, true);
    // foot down: the gearbox answers 100 % and the kick-down switch; the car's suspension unit goes to Sport
    state.pedal = 100; state.chassis = 3;
    await world.advance(4000);
    m = bg.model();
    assert.equal(m.stateName, 'Sport');
    assert.equal(m.recent[0].id, 'c13'); assert.deepEqual(m.recent[0].w, [-100, 0, 100]);
    assert.equal(m.chassis.name, 'Sport'); assert.equal(m.chassis.agree, true);
    assert.ok(m.compared > 6 && m.agreed / m.compared > 0.6, 'the two are compared while in Adaptive');
    assert.ok(world.logs.some(l => /rules say Sport \(after c13 Kick-down\)/.test(l)));
    assert.match(m.dampers, /FL 1000 FR 1000 RL 600 RR 600 mA/);
    // the screen: every page draws, the buttons are the app's, Settings is left to the app kit
    const drawn = [];
    await world.open(() => { const cv = { n: 0 }; ['clear', 'roundRect'].forEach(k => { cv[k] = () => 0; }); cv.text = s => { drawn.push(String(s)); return 0; }; return cv; });
    for (const [id] of world.spec.screens[0].buttons) if (id !== 'BTN_SETTINGS') assert.equal(typeof world.buttons[id], 'function', id);
    assert.equal(world.buttons.BTN_SETTINGS, undefined);
    for (let k = 0; k < PAGES.length; k++) { world.buttons.BTN_NEXT(); world.frame(); }
    world.buttons.BTN_PREV(); world.frame();
    assert.ok(drawn.indexOf('Sport') >= 0 && drawn.some(s => /Kick-down/.test(s)) && drawn.some(s => /Accelerator pedal/.test(s)));
    assert.ok(drawn.every(s => !/undefined|NaN|\[object/.test(s)), drawn.filter(s => /undefined|NaN|\[object/.test(s)).join(' | '));
    // the log button writes every input, read and rule; reset empties the counts
    const before = world.logs.length;
    world.buttons.BTN_LOG();
    assert.ok(world.logs.length - before > 40);
    world.buttons.BTN_RESET();
    assert.equal(bg.model().recent.length, 0); assert.equal(bg.model().compared, 0);
    // asking again tries every read once more
    const asked = world.asked.length;
    world.buttons.BTN_CHECK();
    await world.advance(1500);
    assert.ok(READS.every(r => world.asked.slice(asked).some(a => a.identifier === r.did)));
    // shutdown: timers cleared, services closed, the link told to drop what waits
    world.platform.emit('shutdown');
    assert.ok(world.timers.length === 3 && world.timers.every(t => t.cleared));
    assert.ok(Object.keys(world.subs).every(k => world.subs[k].closed === true) || await Promise.resolve().then(() => Object.keys(world.subs).every(k => world.subs[k].closed)));
    assert.equal(world.link.cancelled, 1);
    const frozen = world.asked.length;
    await world.advance(3000);
    assert.equal(world.asked.length, frozen, 'nothing is asked after shutdown');
});

test('where the suspension unit differs, the app says the car is right', async () => {
    const state = { pedal: 100, chassis: 4 };
    const world = boot(car(state));
    const bg = await world.start();
    world.send(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 10 });
    await world.advance(5000);
    const m = bg.model();
    assert.equal(m.stateName, 'Sport'); assert.equal(m.chassis.name, 'Comfort'); assert.equal(m.chassis.agree, false);
    const drawn = [];
    await world.open(() => { const cv = {}; ['clear', 'roundRect'].forEach(k => { cv[k] = () => 0; }); cv.text = s => { drawn.push(String(s)); return 0; }; return cv; });
    assert.ok(drawn.some(s => /the car is right/.test(s)));
});

test('with the diagnostic reads off nothing is asked and the link is not even opened', async () => {
    const world = boot(Object.assign(car({ pedal: 100, chassis: 3 }), { settings: { diag: 'off' } }));
    const bg = await world.start();
    await world.advance(5000);
    assert.equal(world.asked.length, 0); assert.equal(world.link.started, 0);
    assert.equal(bg.model().diag.mode, 'off');
    assert.equal(bg.model().rules.filter(r => r.id === 'c13')[0].status, 'waiting');
    // switched on later, it starts
    world.settings.set('diag', 'drive');
    await world.advance(3000);
    assert.equal(world.link.started, 1);
    assert.ok(world.asked.length > 0 && world.asked.every(a => a.address === 0x18 || a.address === 0x76));
});

test('a car that offers nothing: the app still starts, shows what is missing and asks nothing of a dead link', async () => {
    const world = boot({ noLink: true, offered: false, refuse: ['de.bmw.body.Light'] });
    const bg = await world.start();
    await world.advance(3000);
    const m = bg.model();
    assert.equal(m.stateName, 'Comfort'); assert.equal(m.mode, undefined); assert.equal(m.diag.ready, false);
    assert.match(m.diag.error, /no diagnostic link/);
    assert.equal(world.asked.length, 0);
    assert.ok(m.services.some(s => /no SOME\/IP config/.test(s.error)));
    assert.ok(m.rules.filter(r => r.status === 'running').length === 0);
    const drawn = [];
    await world.open(() => { const cv = {}; ['clear', 'roundRect'].forEach(k => { cv[k] = () => 0; }); cv.text = s => { drawn.push(String(s)); return 0; }; return cv; });
    for (let k = 0; k < PAGES.length; k++) { world.buttons.BTN_NEXT(); world.frame(); }
    assert.ok(drawn.every(s => !/undefined|NaN|\[object/.test(s)), drawn.filter(s => /undefined|NaN|\[object/.test(s)).join(' | '));
});

test('the listener scales what the car sends', () => {
    const got = {};
    const list = services((key, source, value) => { got[key] = value; }, { now: () => 0, limitUnit: () => 'mph', gapScale: () => 1, speed: () => 20 });
    const member = (name, m) => list.filter(s => s.members[m])[0].members[m];
    member('', 'statusCarSpeed2')({ speedVehicleCentreOfGravity: 6400 }); assert.ok(Math.abs(got.speed - 100 / 3.6) < 1e-9);
    member('', 'statusCarSpeed2')({ speedVehicleCentreOfGravity: 65535 }); assert.ok(Math.abs(got.speed - 100 / 3.6) < 1e-9, 'the "no value" number is not a speed');
    member('', 'statusLateralAccelerationMassCenter')({ lateralAccelerationCentreOfGravity: 33500 }); assert.ok(Math.abs(got.accelLat - 2) < 1e-9);
    member('', 'statusYawVelocityVehicle')({ yawVelocityVehicle: 34768 }); assert.ok(Math.abs(got.yaw - 10) < 1e-9);
    member('', 'statusSteeringAngleDriver')({ actualValueSteeringAngleDriver: 32767 }); assert.ok(Math.abs(got.steer) < 0.05);
    member('', 'statusEngineSpeed2')({ actualValueRPMEngineCrankshaft: 12000 }); assert.ok(Math.abs(got.engine - 3000 * 0.10471976) < 1e-6);
    member('', 'dataDisplayGearbox')({ displayProgramGearbox: 'S_MINUS_PROGRAMM' }); assert.equal(got.sportProgram, true);
    member('', 'dataDisplayGearbox')({ displayProgramGearbox: 2 }); assert.equal(got.sportProgram, false);
    member('', 'DataPowerTrain2')({ statusGearSelectionDrive: '_4' }); assert.equal(got.forward, true);
    member('', 'DataPowerTrain2')({ statusGearSelectionDrive: 'P' }); assert.equal(got.forward, false);
    member('', 'VehicleCondition')({ statusConditionVehicle: 'FAHREN' }); assert.equal(got.parked, false);
    member('', 'VehicleCondition')({ statusConditionVehicle: 2 }); assert.equal(got.parked, true);
    member('', 'StatusFunctionsIndicators')({ activeFunctionIndicateDirection: 'TIPPBLINKEN_RECHTS' }); assert.equal(got.indicator, 2);
    member('', 'StatusFunctionsIndicators')({ activeFunctionIndicateDirection: 6 }); assert.equal(got.indicator, 0, 'hazard lights are not an indicator');
    list.filter(s => s.name === 'display data service')[0].members.functionalLibraryData({ ldmSetSpeed: { ldmSetSpeedColour: 'ACTIVE_GREEN' } }); assert.equal(got.cruise, true);
    member('', 'TrafficSignRecognition')({ presentClassLimitSpeed: 9 }); assert.ok(Math.abs(got.limit - 45 * 0.44704) < 1e-9);
    member('', 'currentLinkInfo')({ valid: true, adasStreetType: 'URBAN_BOTH_DIRECTIONS', link: { linkId: 123 } }); assert.equal(got.road, 5);
    member('', 'currentLinkInfo')({ valid: true, adasStreetType: 18 }); assert.equal(got.road, 17);
    member('', 'GapVehicleDrivingAhead')({ gapVehicleDrivingAhead: 40, statusMeasurementVehicleDrivingAhead: 1 });
    assert.equal(got.ahead.distance, 40); assert.equal(got.ahead.speed, 20);
    member('', 'GapVehicleDrivingAhead')({ gapVehicleDrivingAhead: 255, statusMeasurementVehicleDrivingAhead: 15 }); assert.equal(got.ahead, null);
    member('', 'statusFESVehicleDynamicSwitchHMI')({ actualValueModeDrivingExperience: 'COMFORT_PLUS' }); assert.equal(got.mode, 5);
});
