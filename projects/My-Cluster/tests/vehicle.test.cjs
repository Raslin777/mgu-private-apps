'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const { tempDir, removeDir } = require('./helpers.cjs');
const fakes = require('./fakes.cjs');

// The kit sits beside the app only in a built package. Here its three modules that vehicle.js
// loads are stand-ins from tests/stubs/kit.
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent) {
    if (/^\.\/kit\//.test(request) && parent && parent.filename && path.dirname(parent.filename) === fakes.APP)
        return resolve.call(this, path.join(__dirname, 'stubs', 'kit', request.slice(6)), parent);
    return resolve.apply(this, arguments);
};
const { startVehicle } = require(path.join(fakes.APP, 'vehicle'));
const { ReadOnlyDiag } = require('./stubs/kit/readonly-diag.js');
const { DidReader } = require('./stubs/kit/dids.js');

function start(t, overrides) {
    const dir = tempDir('vehicle');
    t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1700000000000 });
    ReadOnlyDiag.opened = 0;
    DidReader.asked.length = 0;
    const settings = fakes.settings(overrides);
    const vehicle = startVehicle({ settings: settings, log: fakes.quiet, spec: { config: {} }, dataDir: dir, signals: {} }, { redline: 7000 });
    t.after(() => removeDir(dir));
    return { vehicle: vehicle, settings: settings };
}

test('by default the engine unit is never asked: no diagnostic link is opened', async t => {
    const s = start(t);
    assert.equal(s.settings.get('engineUnit'), 'off');
    // a running engine, for a minute: upstream would ask for boost five times a second and for fuel every ten
    t.mock.timers.tick(60000);
    await Promise.resolve();
    assert.equal(ReadOnlyDiag.opened, 0);
    assert.deepEqual(DidReader.asked, []);
    assert.equal(s.vehicle.live(), true);
});

test('with the setting on it is asked, read only, for fuel and boost', async t => {
    const s = start(t, { engineUnit: 'on' });
    for (let i = 0; i < 40; i++) { t.mock.timers.tick(50); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
    assert.equal(ReadOnlyDiag.opened, 1);
    assert.ok(DidReader.asked.includes('fuel'), DidReader.asked.join(','));
    assert.ok(DidReader.asked.includes('boost') || DidReader.asked.includes('baro'), DidReader.asked.join(','));
});

test('switching the setting off again stops the asking', async t => {
    const s = start(t, { engineUnit: 'on' });
    for (let i = 0; i < 40; i++) { t.mock.timers.tick(50); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
    s.settings.set('engineUnit', 'off');
    for (let i = 0; i < 8; i++) await Promise.resolve();
    const before = DidReader.asked.length;
    assert.ok(before > 0);
    for (let i = 0; i < 400; i++) { t.mock.timers.tick(50); await Promise.resolve(); await Promise.resolve(); }
    assert.equal(DidReader.asked.length, before);
});

test('the driving mode the car names reaches the store', t => {
    const s = start(t);
    const Car = require('./stubs/kit/car.js');
    const fes = Car.last.extra['de.bmw.infotainment.drivingexcitement.FES'];
    assert.equal(s.vehicle.store.get('drive.mode'), undefined);
    fes.statusFESVehicleDynamicSwitchHMI({ actualValueModeDrivingExperience: 'SPORT_DYNAMIC' });
    assert.equal(s.vehicle.store.get('drive.mode').value, 'SPORT');
    fes.statusFESVehicleDynamicSwitchHMI({ actualValueModeDrivingExperience: 'COMFORT' });
    assert.equal(s.vehicle.store.get('drive.mode').value, 'COMFORT');
});
