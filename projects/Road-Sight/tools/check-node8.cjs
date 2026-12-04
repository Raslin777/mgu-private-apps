'use strict';
// Runs the app's modules under the head unit's Node version (8.16.x) with a fake signal source.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
if (!/^v8\./.test(process.version)) {
    const candidates = [path.join(__dirname, '..', '.cache', 'node8.exe'),
        path.join(__dirname, '..', '..', 'HUD-Blindspot', '.cache', 'node8.exe')];
    const exe = candidates.filter(p => fs.existsSync(p))[0];
    if (!exe) { console.error('No Node 8 binary found (looked in .cache and ../HUD-Blindspot/.cache)'); process.exit(1); }
    const result = require('child_process').spawnSync(exe, [__filename], { stdio: 'inherit' });
    if (result.error) console.error(result.error.message);
    process.exit(result.error ? 1 : result.status);
}
const app = path.join(__dirname, '..', 'apps', 'road_sight');
for (const file of fs.readdirSync(app).filter(f => /\.js$/.test(f)))
    new vm.Script('(function(require,module,exports){' + fs.readFileSync(path.join(app, file), 'utf8') + '\n})', { filename: file });
const services = require(path.join(app, 'services'));
const { Collector } = require(path.join(app, 'collector'));
const { flatten, oneLine } = require(path.join(app, 'flatten'));
const view = require(path.join(app, 'view'));
const scene = require(path.join(app, 'scene'));
const { Steady } = require(path.join(app, 'steady'));
const { MapAsk } = require(path.join(app, 'mapask'));
const { stubCanvas } = require('./stub-canvas.cjs');
const { simulatedDrive } = require('./preview.cjs');
async function run() {
    const handlers = {}, log = { info() {}, warn() {} };
    const signals = { async proxy(iface) { return { iface: iface, shutdown() {} }; },
        async onAvailable(p, fn) { fn(true); },
        async on(p, name, fn) { handlers[p.iface + '|' + name] = fn; } };
    const collector = new Collector(signals, services, log);
    await collector.start();
    const total = services.reduce((n, s) => n + s.events.length + s.fields.length, 0);
    assert.strictEqual(Object.keys(handlers).length, total);
    const first = services[0];
    handlers[first.iface + '|' + first.events[0]]({ range: 40, coefficients: [1, 2, 3, 4], raw: Buffer.from([1, 2, 255]) });
    const snap = collector.snapshot();
    assert.strictEqual(snap[0].total, 1);
    assert.ok(flatten(snap[0].members.filter(m => m.count)[0].value).length >= 3);
    assert.ok(oneLine({ a: Buffer.from([1]) }, 100).indexOf('hex:01') > 0);
    const cv = stubCanvas();
    const list = view.pages(snap, false);
    for (let page = 0; page < list.length; page++) view.draw(cv, { snapshot: snap, liveOnly: false, page: page, scroll: 0, now: 0 });
    assert.ok(cv.texts.some(t => t.text.indexOf('ROAD SIGHT') === 0));
    assert.ok(cv.texts.some(t => t.text === 'waiting for camera data'));
    collector.stop();
    // the scene with a simulated road
    const drive = await simulatedDrive(), road = drive.snapshot, model = scene.build(road), picture = stubCanvas();
    assert.strictEqual(model.lanes.length, 4); assert.strictEqual(model.objects.length, 8); assert.ok(Math.abs(model.lead.dist - 21.15) < 0.02 && model.lead.sent === 27.5);
    assert.strictEqual(model.parking.nearest.value, 121); assert.strictEqual(model.light.colour, 2); assert.strictEqual(model.limit.cls, 8);
    assert.strictEqual(scene.trailText(drive.trail), 'green 60 s');
    view.draw(picture, { snapshot: road, liveOnly: false, page: 0, scroll: 0, now: 0, trail: drive.trail });
    assert.ok(picture.texts.some(t => t.text === 'Car, braking'));
    ['PARKING SENSORS', 'rear 121 at L1', 'Light 3: green', 'So far: green 60 s', 'Lane 3.5 m wide, 4 lines drawn']
        .forEach(expected => assert.ok(picture.texts.some(t => t.text === expected), expected));
    assert.ok(picture.calls.filter(c => c[0] === 'quad').length > 60);
    // the drive view, from a memory that has seen three frames
    const steady = new Steady(), calm = stubCanvas();
    [4868, 4934].forEach(at => steady.update(scene.build(road), at));
    view.draw(calm, { snapshot: road, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: drive.trail, steady: steady, details: false });
    ['70 ft  braking', 'Harbour Road', '45'].forEach(expected => assert.ok(calm.texts.some(t => t.text === expected), expected));
    assert.ok(calm.calls.filter(c => c[0] === 'quad').length > 200);
    // the same with the rounded models, as asked for where the head unit's renderer draws
    const round = stubCanvas();
    view.draw(round, { snapshot: road, liveOnly: false, page: 0, scroll: 0, now: 5066, trail: drive.trail, steady: steady, details: false, smooth: true });
    assert.ok(round.calls.filter(c => c[0] === 'quad').length > 3000);
    // the map question finds no path in an empty collector and asks nothing
    const ask = new MapAsk({ call() { throw new Error('must not be called'); } }, new Collector(signals, services, log), log);
    assert.strictEqual(ask.tick(), false);
    // the road ahead from the (invented) map: read, drawn into the drive view after the memory has checked it, and listed on the Map page
    assert.strictEqual(drive.ahead.state, 'answered'); assert.strictEqual(drive.ahead.here.street, 'URBAN_BOTH_DIRECTIONS'); assert.strictEqual(drive.ahead.here.oneway, false);
    const mapped = new Steady(), far = stubCanvas(), page = stubCanvas();
    for (let at = 3482, i = 1; at < 5000; at += 66, i++) mapped.update(Object.assign(scene.build(road), { ahead: drive.ahead, stamps: { camera: -i, scene: -i, lanes: -i } }), at);
    view.draw(far, { snapshot: road, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: drive.trail, steady: mapped, details: false, ahead: drive.ahead });
    assert.ok(far.calls.filter(c => c[0] === 'quad').length > calm.calls.filter(c => c[0] === 'quad').length);
    view.draw(page, { snapshot: road, liveOnly: false, page: 1, scroll: 0, now: 5000, ahead: drive.ahead });
    ['MAP', 'The map answers.', '7 ShapePoints', '14 points (marked both)'].forEach(expected => assert.ok(page.texts.some(t => t.text === expected), expected));
    // the downloaded map (invented): slimmed, kept, laid onto the path, drawn into the drive view and listed on the Map data page
    const made = require(path.join(__dirname, 'preview.cjs')).inventedMap(drive.ahead);
    assert.strictEqual(made.osm.row.lanes.length, 3); assert.strictEqual(made.osm.row.next.length, 1); assert.strictEqual(made.osm.row.source, 'map');
    assert.deepStrictEqual(made.osm.things.map(t => t.kind).sort(), ['light', 'road', 'road', 'road', 'road', 'stop']);
    const withMap = stubCanvas(), mapPage = stubCanvas(), noRoute = road.filter(svc => svc.name !== 'Guidance');
    view.draw(withMap, { snapshot: noRoute, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: drive.trail, steady: new Steady(), details: false, ahead: drive.ahead, osm: made.osm });
    assert.ok(withMap.calls.filter(c => c[0] === 'circle').length >= 5, 'the lamps of the lights and the stop sign');
    view.draw(mapPage, { snapshot: road, liveOnly: false, page: 2, scroll: 0, now: 5000, ahead: drive.ahead, mapData: () => made.status });
    ['MAP DATA', 'The map is in use.'].forEach(expected => assert.ok(mapPage.texts.some(t => t.text === expected), expected));
    // 0.9.2: the car's own position read in every form the head unit's services use, the road ahead worked out from the map
    // where the navigation sends no course, and the Map data page saying which source is in use
    const preview = require(path.join(__dirname, 'preview.cjs')), position = require(path.join(app, 'position'));
    assert.deepStrictEqual(position.FORMATS.can.read({ statusGPSLongitudeCAN: 2219483648, statusGPSLatitudeCAN: 2183483648 }).at, [20, 10]);
    assert.strictEqual(position.FORMATS.own.side({ statusHeadingGPSMOST: 64, speedGPSMOST: 32868 }).compass, 270);
    assert.strictEqual(position.FORMATS.nav.read({ coordinatesValid: true, longitude: 20, latitude: 10, heading: 91.5, status: 4 }).offMap, true);
    assert.strictEqual(position.nmea({ nmeaString: '$GPGGA,1,1001.2000,N,02001.2000,E,1*00' }), 'its text fails its checksum');
    const own = preview.inventedOwn(made, 5000), byReceiver = preview.inventedWhere(made, 5000, 'receiver'), byNav = preview.inventedWhere(made, 5000, 'navigation');
    assert.strictEqual(own.road.own, true); assert.ok(own.road.line && own.road.line.len > 300, 'the road ahead from the map');
    assert.deepStrictEqual([byReceiver.known, byReceiver.source, byReceiver.heading], [true, 'the head unit\'s own satellite receiver', 'as that source sends it']);
    assert.deepStrictEqual([byNav.known, byNav.source], [true, 'the navigation\'s own position']);
    const ownPage = stubCanvas(), ownView = stubCanvas();
    view.draw(ownPage, { snapshot: road, liveOnly: false, page: 2, scroll: 0, now: 5000, ahead: own.road, mapData: () => own.status, where: () => byReceiver });
    ['The map is in use.', 'Where the car is', 'Its sources'].forEach(expected => assert.ok(ownPage.texts.some(t => t.text === expected), expected));
    assert.ok(ownPage.texts.some(t => /^worked out from this map and the car's position/.test(t.text)) && !ownPage.texts.some(t => /\d{1,3}\.\d{4,}/.test(t.text)), 'the page says where the road is from, and no place');
    view.draw(ownView, { snapshot: noRoute, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: drive.trail, steady: new Steady(), details: false, ahead: own.road, osm: own.osm });
    assert.ok(ownView.calls.filter(c => c[0] === 'quad').length > 200);
    // 0.9.3: the map first. The downloaded map's lanes are the road drawn: three each way here, the car's own side
    // where the camera measures it, and the small print says so
    assert.deepStrictEqual([made.osm.road.n, made.osm.road.against, made.osm.road.guess], [3, 3, false]);
    const firstMemory = new Steady(), firstView = stubCanvas(), kindsOf = memory => memory.lanes.map(l => l.kind + (l.map ? '*' : '')).sort().join(' ');
    view.draw(firstView, { snapshot: noRoute, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: drive.trail, steady: firstMemory, details: true, ahead: drive.ahead, osm: made.osm });
    assert.strictEqual(kindsOf(firstMemory), 'oncoming oncoming* oncoming* same same same');
    ['road from the map: 3 lanes your way, 3 against', 'car in lane 2 of 3 from the left, by the road\'s end on the left'].forEach(expected => assert.ok(firstView.texts.some(t => t.text === expected), expected));
    // a road without paint: the car reports no line and no lane, the map has the road with no lane count. The road is
    // drawn from the map, one lane each way; with the map first switched off nothing of the road is drawn, as up to 0.9.2
    const quiet = await preview.simulatedDrive(null, Object.assign({}, preview.SAMPLES, preview.cameraUsers(preview.QUIET)));
    const noPaint = quiet.snapshot.filter(svc => ['Guidance', 'LaneBoundaries', 'Lanes', 'DAADataServer', 'SichtAbsicht'].indexOf(svc.name) < 0);
    const bare = preview.inventedOwn(preview.inventedMap(quiet.ahead, 'plain'), 5000), bareMemory = new Steady(), offMemory = new Steady(), bareView = stubCanvas(), offView = stubCanvas();
    assert.deepStrictEqual([bare.osm.road.n, bare.osm.road.against, bare.osm.road.guess, bare.osm.row], [1, 1, true, null]);
    view.draw(bareView, { snapshot: noPaint, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: [], steady: bareMemory, details: false, ahead: bare.road, osm: bare.osm });
    view.draw(offView, { snapshot: noPaint, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: [], steady: offMemory, details: false, ahead: bare.road, osm: bare.osm, mapFirst: false });
    assert.strictEqual(kindsOf(bareMemory), 'oncoming* same*'); assert.strictEqual(kindsOf(offMemory), '');
    assert.ok(bareView.calls.filter(c => c[0] === 'quad').length > offView.calls.filter(c => c[0] === 'quad').length + 20, 'the road from the map');
    // 0.9.4: the map only (a setting). Every lane is the map's, also the ones the camera measures; the small print says
    // so; where the map has no road for the place no road is drawn and the drive view says why. And the distance marks
    const onlyMemory = new Steady(), onlyView = stubCanvas(), noneMemory = new Steady(), noneView = stubCanvas(), plain = stubCanvas();
    view.draw(onlyView, { snapshot: noRoute, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: drive.trail, steady: onlyMemory, details: true, ahead: own.road, osm: made.osm, mapOnly: true, mapFirst: false, osmDraw: false });
    assert.strictEqual(kindsOf(onlyMemory), 'oncoming* oncoming* oncoming* same* same* same*');
    assert.ok(onlyMemory.lanes.every(l => l.wide === 3.5), 'the usual width, not the camera\'s');
    assert.ok(onlyView.texts.some(t => t.text === 'map only (a setting): 3 lanes your way, 3 against'), 'the small print of the map only');
    view.draw(noneView, { snapshot: noRoute, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: drive.trail, steady: noneMemory, details: false, mapOnly: true });
    assert.strictEqual(kindsOf(noneMemory), ''); assert.ok(noneView.texts.some(t => t.text === 'Map only: the downloaded map has no road for this place'));
    const marksOf = c => c.texts.filter(t => /^\d+ ft$/.test(t.text)).map(t => t.text);
    assert.deepStrictEqual(marksOf(calm).slice(0, 2), ['50 ft', '100 ft']);
    view.draw(plain, { snapshot: road, liveOnly: false, page: 0, scroll: 0, now: 5132, trail: drive.trail, steady: steady, details: false, marks: false });
    assert.deepStrictEqual(marksOf(plain), []);
    // 0.9.5: a road user the camera stops reporting is remembered where the camera cannot see it, drawn see-through
    // with its light, and is the same one when the camera reports a car there again under another number
    const keeper = new Steady(), lone = (x, id) => ({ id: id, kind: 'car', x: x, y: 3.5, dist: x, yaw: 0, len: 4.5, wid: 1.85, hgt: 1.5, tube: '', state: 'moving',
        oncoming: false, crossing: false, speed: 12, brake: 0, flash: '', sure: null });
    let stampNo = 0;
    const feed = (from, frames, make) => {
        let out = null;
        for (let i = 0; i < frames; i++) {
            stampNo++;
            out = keeper.update({ lanes: [], camera: make(i), bmw: null, warned: [], lead: null, light: null, nav: null, beside: null, laneWidth: null,
                stamps: { camera: stampNo, scene: stampNo, lanes: stampNo } }, from + i * 66);
        }
        return out;
    };
    feed(1000, 16, () => []); feed(2056, 84, i => [lone(30 - i * 0.3, 5)]);
    const kept = feed(2056 + 84 * 66, 15, () => []);
    assert.ok(kept.users.length === 1 && kept.users[0].held > 0 && kept.users[0].why === 'view' && kept.users[0].sure < 1, 'remembered beside the car');
    assert.ok(/^remembered: 1 \(0 behind another, 1 out of view, 0 not seen\) \| found again: 0 of 1, camera view \d+ deg each side$/.test(kept.kept), kept.kept);
    const ghostView = stubCanvas(), plainView = stubCanvas(), moment = { live: true, unit: 'mph', signs: [], car: { len: 5, wid: 1.9 } };
    require(path.join(app, 'drive')).drawDrive(ghostView, moment, Object.assign({}, kept, { things: [], marks: false }), 5000, true);
    require(path.join(app, 'drive')).drawDrive(plainView, moment, Object.assign({}, kept, { things: [], marks: false }), 5000, false);
    assert.ok(ghostView.calls.filter(c => c[0] === 'quad').length > plainView.calls.filter(c => c[0] === 'quad').length + 300, 'drawn with its light');
    const again = feed(2056 + 99 * 66, 2, () => [lone(kept.users[0].x - 0.3, 9)]);
    assert.ok(again.users.length === 1 && again.users[0].held === 0 && again.users[0].found === 1 && again.users[0].tag === kept.users[0].tag && again.users[0].key === 'camera:9',
        'found again as the same one');
    // 0.9.8: a car park of the (invented) downloaded map: made slim, kept beside its square's roads, laid out round the
    // car and drawn; and the map's room: a nearer square takes the place of the furthest one
    const there = preview.inventedLot(5000), lotOnly = stubCanvas(), lotView = stubCanvas(), lotPage = stubCanvas();
    assert.deepStrictEqual([there.lot.view.on, there.lot.view.inside.spaces, there.lot.view.near.lots, there.lot.view.near.aisles, there.lot.why], [true, 240, 2, 5, '']);
    require(path.join(app, 'drive')).drawLot(lotOnly, there.lot.view);
    assert.ok(lotOnly.calls.length > 60 && lotOnly.calls.every(c => c[0] === 'quad'), 'ground, aisles and edges as four-cornered shapes');
    view.draw(lotView, { snapshot: noPaint, liveOnly: false, page: 0, scroll: 0, now: 5000, trail: [], steady: new Steady(), details: false, lot: there.lot });
    assert.ok(lotView.texts.some(t => t.text === 'Car park, 240 spaces, for customers (from the map)'));
    view.draw(lotPage, { snapshot: road, liveOnly: false, page: 2, scroll: 0, now: 5000, mapData: () => there.status });
    assert.ok(lotPage.texts.some(t => /^1 square, \d+ KB of the 64 MB the map may take {3}\| {3}car parks for 1 square \(\d+ KB\)/.test(t.text)), 'the room and the car parks on the Map data page');
    const { Store, DECLARED } = require(path.join(app, 'mapstore')), osmOf = require(path.join(app, 'osm'));
    let cap = Infinity;
    const small = new Store(fs.mkdtempSync(path.join(require('os').tmpdir(), 'road-sight-node8-')), { most: () => cap }), blank = k => osmOf.slim({ elements: [] }, k, 20424);
    small.centre = '200_400'; ['200_400', '200_402', '205_400'].forEach(k => assert.strictEqual(small.save(k, blank(k)), ''));
    cap = small.size() + 10;
    assert.strictEqual(small.save('201_400', blank('201_400')), ''); assert.strictEqual(small.save('209_400', blank('209_400')), 'the room for the map is used up (0 MB)');
    assert.deepStrictEqual([small.has('205_400'), small.has('201_400'), small.count(), small.removed], [false, true, 3, 1]);
    assert.strictEqual(require(path.join(app, 'app.json')).maxDiskUsage, DECLARED);
    console.log('Node ' + process.version + ': all modules compile; ' + services.length + ' services, ' + total +
        ' subscriptions, ' + list.length + ' pages drawn, details view drawn with ' + picture.calls.length + ' shapes, drive view with ' + calm.calls.length + ', with rounded models ' + round.calls.length +
        ', with the map\'s road ' + far.calls.length + ', with the downloaded map ' + withMap.calls.length + ', with the road worked out from it ' + ownView.calls.length +
        ', a road without paint from the map ' + bareView.calls.length + ' (map first off: ' + offView.calls.length + '), the map only ' + onlyView.calls.length +
        ' (no map for the place: ' + noneView.calls.length + '), ' + marksOf(calm).length + ' distance marks, one road user remembered and found again (' +
        ghostView.calls.length + ' shapes with its light), a car park from the map ' + lotOnly.calls.length + ' shapes (the drive view in it ' + lotView.calls.length +
        '), the map\'s room kept by removing the furthest square');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
