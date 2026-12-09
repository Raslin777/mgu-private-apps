'use strict';
// Draws the four pages as PNG pictures from a made-up drive, with the app kit's own canvas (run the build
// first: it fetches the kit). The pictures are simulated; nothing in them was measured on a car.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { Canvas } = require(path.join(root, '.cache', 'idrive-kit', 'kit', 'runtime', 'canvas'));
const { boot } = require('./harness.cjs');
const { draw, PAGES } = require('../apps/adaptive_check/view');
const float = x => { const b = Buffer.alloc(4); b.writeFloatBE(x, 0); return Array.from(b); };
const ok = (id, data) => [0x62, id >> 8, id & 255].concat(data);
const car = { pedal: 22, chassis: 4, lat: 0.3, long: 0.2 };
const scaled = x => Math.round((x + 65) / 0.002);
(async () => {
    const world = boot({
        replies: (address, id) => (id === 0xDA2C ? ok(id, [0, car.pedal]) : id === 0xDA1F ? ok(id, [0, car.pedal >= 100 ? 1 : 0]) : id === 0xDA28 ? ok(id, [0, 0, 0, 0]) :
            id === 0xDA2E ? ok(id, [0x07, 0x03]) : id === 0xDA27 ? ok(id, [0x04, 0x00]) :
            id === 0xDD3D ? ok(id, new Array(62).fill(0).concat([car.chassis])) :
            id === 0xDD3A ? ok(id, float(car.lat).concat(float(88), float(0.01), float(0), [10, 0, 0, 0, 0])) :
            id === 0xDC0A ? ok(id, car.chassis === 3 ? [4, 76, 0, 0, 4, 80, 0, 0, 3, 132, 0, 0, 3, 134, 0, 0] : [2, 188, 0, 0, 2, 190, 0, 0, 2, 88, 0, 0, 2, 90, 0, 0]) :
            id === 0xD3AA ? ok(id, [1, 55, 1, 55, 1, 55, 90]) : id === 0xDBD9 ? ok(id, float(1.2).concat([0, 1])) : id === 0xDB57 ? ok(id, [0, 0, 0x01, 0x90]) : null),
        during: w => {
            w.send('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', { speedVehicleCentreOfGravity: 88 * 64 });
            w.send('de.bmw.infotainment.vehicle.CDS2', 'statusLongitudinalAccelerationMassCenter', { longitudinalAccelerationCentreOfGravity: scaled(car.long) });
            w.send('de.bmw.infotainment.vehicle.CDS2', 'statusLateralAccelerationMassCenter', { lateralAccelerationCentreOfGravity: scaled(car.lat) });
            w.send('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 1900 * 4 });
            w.send('de.bmw.dass.GapVehicleAhead', 'GapVehicleDrivingAhead', { gapVehicleDrivingAhead: 46, statusMeasurementVehicleDrivingAhead: 1 });
        }
    });
    const bg = await world.start();
    world.send('de.bmw.infotainment.drivingexcitement.FES', 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 'ADAPTIVE' });
    world.send('de.bmw.infrastructure.VehicleCondition', 'VehicleCondition', { statusConditionVehicle: 'FAHREN' });
    world.send('de.bmw.infrastructure.VehicleInformation', 'DataPowerTrain2', { statusGearSelectionDrive: '_5' });
    world.send('de.bmw.infotainment.misc.MDrive', 'dataDisplayGearbox', { displayProgramGearbox: 'DUNKELSCHALTUNG' });
    world.send('de.bmw.body.Light', 'StatusFunctionsIndicators', { activeFunctionIndicateDirection: 'BLINKEN_AUS' });
    world.send('de.bmw.infotainment.displaydata.DisplayDataServer2', 'functionalLibraryData', { ldmSetSpeed: { ldmSetSpeedColour: 'OFF' } });
    world.send('de.bmw.infotainment.navigation.currentlinkinfo.CurrentLinkInfo', 'currentLinkInfo', { valid: true, adasStreetType: 'HIGHWAY' });
    await world.advance(9000);
    car.pedal = 100; car.chassis = 3; car.long = 3.1;            // foot down
    await world.advance(2500);
    car.pedal = 35; car.long = 0.6;
    await world.advance(1500);
    const dir = path.join(root, 'preview'); fs.mkdirSync(dir, { recursive: true });
    const model = bg.model();
    PAGES.forEach((name, page) => {
        const cv = new Canvas(1600, 520);
        draw(cv, model, page);
        fs.writeFileSync(path.join(dir, (page + 1) + '-' + name.toLowerCase() + '.png'), cv.png());
    });
    world.platform.emit('shutdown');
    console.log('Simulated previews: ' + dir);
})().catch(error => { console.error(error); process.exitCode = 1; });
