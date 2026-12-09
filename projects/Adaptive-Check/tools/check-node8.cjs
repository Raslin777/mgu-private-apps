'use strict';
// The head unit runs Node 8.16.2. This compiles every module of the app under a real Node 8 and runs
// the app once against a made-up car. Put a Node 8.16.2 binary at .cache/node8.exe (it is never
// published); a sibling project's copy is used when this project has none.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
if (!/^v8\./.test(process.version)) {
    const here = path.join(__dirname, '..', '.cache', 'node8.exe');
    const sibling = path.join(__dirname, '..', '..', 'HUD-Blindspot', '.cache', 'node8.exe');
    const exe = fs.existsSync(here) ? here : sibling;
    if (!fs.existsSync(exe)) { console.error('No Node 8 binary: put Node 8.16.2 at .cache/node8.exe'); process.exit(1); }
    const result = require('child_process').spawnSync(exe, [__filename], { stdio: 'inherit' });
    if (result.error) console.error(result.error.message);
    process.exit(result.error ? 1 : result.status);
}
const app = path.join(__dirname, '..', 'apps', 'adaptive_check');
const files = fs.readdirSync(app).filter(f => /\.js$/.test(f));
files.forEach(file => new vm.Script('(function(require,module,exports){' + fs.readFileSync(path.join(app, file), 'utf8') + '\n})', { filename: file }));

const { Engine, RULES } = require(path.join(app, 'adaptive'));
const { READS } = require(path.join(app, 'reads'));
const { PAGES } = require(path.join(app, 'view'));
// the rule engine alone: cruising, then kick-down
const engine = new Engine();
const cruise = { speed: 25, accelLong: 0, accelLat: 0, yaw: 0, steer: 0, pedal: 0.2, engine: 200, ahead: null, indicator: 0,
    sportProgram: false, cruise: false, forward: true, brake: false, limit: null, road: 12, parked: false };
for (let k = 0; k < 100; k++) engine.step(cruise);
assert.strictEqual(engine.state, 2);
for (let k = 0; k < 100; k++) engine.step(Object.assign({}, cruise, { pedal: 1 }));
assert.strictEqual(engine.state, 1);
assert.strictEqual(RULES.length, 25);
assert.strictEqual(READS.filter(r => r.id === 'pedal')[0].decode([0, 45]).percent, 45);

// the whole app against a made-up car
const { boot } = require('./harness.cjs');
const float = x => { const b = Buffer.alloc(4); b.writeFloatBE(x, 0); return Array.prototype.slice.call(b); };
const ok = (id, data) => [0x62, id >> 8, id & 255].concat(data);
const state = { pedal: 20, chassis: 4 };
const chassis = () => { const b = []; for (let k = 0; k < 63; k++) b.push(0); b[62] = state.chassis; return ok(0xDD3D, b); };
async function run() {
    const world = boot({
        replies: (address, id) => (id === 0xDA2C ? ok(id, [0, state.pedal]) : id === 0xDA1F ? ok(id, [0, state.pedal >= 100 ? 1 : 0]) :
            id === 0xDD3D ? chassis() : id === 0xDBDA ? ok(id, float(0.4).concat([0, 1])) : id === 0xDBDB ? ok(id, float(0.1).concat([0, 1])) : null),
        during: w => w.send('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', { speedVehicleCentreOfGravity: 90 * 64 })
    });
    const bg = await world.start();
    world.send('de.bmw.infotainment.drivingexcitement.FES', 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 'ADAPTIVE' });
    await world.advance(3000);
    assert.strictEqual(bg.model().stateName, 'Comfort');
    state.pedal = 100; state.chassis = 3;
    await world.advance(3000);
    const m = bg.model();
    assert.strictEqual(m.stateName, 'Sport'); assert.strictEqual(m.chassis.agree, true); assert.strictEqual(m.adaptive, true);
    const drawn = [];
    await world.open(() => { const cv = {}; ['clear', 'roundRect'].forEach(k => { cv[k] = () => 0; }); cv.text = s => { drawn.push(String(s)); return 0; }; return cv; });
    for (let k = 0; k < PAGES.length; k++) { world.buttons.BTN_NEXT(); world.frame(); }
    assert.ok(drawn.length > 150 && drawn.every(s => !/undefined|NaN/.test(s)));
    world.buttons.BTN_LOG();
    world.platform.emit('shutdown');
    assert.ok(world.timers.every(t => t.cleared));
    console.log('Node ' + process.version + ': ' + files.length + ' app modules compile; the rules, the listener, the diagnostic reader and all ' + PAGES.length + ' pages run');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
