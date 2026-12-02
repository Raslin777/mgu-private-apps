'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const EventEmitter = require('node:events');
const app = path.join(__dirname, '..', 'apps', 'road_sight');
const spec = JSON.parse(fs.readFileSync(path.join(app, 'app.json')));
const services = require('../apps/road_sight/services');
const { Collector } = require('../apps/road_sight/collector');
const { flatten, oneLine } = require('../apps/road_sight/flatten');
const view = require('../apps/road_sight/view');
const { stubCanvas } = require('../tools/stub-canvas.cjs');
const quiet = { info() {}, warn() {} };
const texts = cv => cv.texts.map(t => t.text);

function fakeSignals(options) {
    const opts = options || {};
    const handlers = {}, calls = [], closed = [];
    return { handlers, calls, closed,
        async proxy(iface, instance) {
            calls.push(['proxy', iface, instance]);
            if (opts.refuse && opts.refuse.indexOf(iface) >= 0) throw new Error('not permitted');
            return { iface, shutdown() { closed.push(iface); } };
        },
        async onAvailable(p, fn) { fn(opts.offered ? opts.offered.indexOf(p.iface) >= 0 : true); },
        async on(p, name, fn) {
            calls.push(['on', p.iface, name]);
            if (opts.badMember === name) throw new Error('no such event');
            handlers[p.iface + '|' + name] = fn;
        } };
}

test('manifest declares exactly the generated services, read-only', () => {
    assert.deepEqual(Object.keys(spec.signals).sort(), services.map(s => s.iface).sort());
    for (const s of services) {
        const block = spec.signals[s.iface];
        assert.equal(block._instances, s.instance);
        assert.ok(block._optional, s.iface + ' must be optional so the app runs without it');
        assert.deepEqual((block._broadcasts || []).slice().sort(), s.events.slice().sort());
        for (const f of s.fields) assert.equal(block[f], 's', s.iface + '.' + f + ' is subscribe-only');
        // nothing writable may ever be declared, and one method only: the question to the map service
        assert.deepEqual(block._methods, s.name === 'MapData' ? ['getDataAttributesForLinks'] : undefined, s.iface);
        assert.deepEqual(s.methods, s.name === 'MapData' ? ['getDataAttributesForLinks'] : []);
        for (const [key, value] of Object.entries(block)) if (key[0] !== '_') assert.equal(value, 's');
    }
    assert.ok(services.length >= 8);
    for (const s of services) assert.ok(['Lanes', 'Signs', 'Lights', 'Objects', 'Conditions', 'Driving view', 'Navigation'].indexOf(s.group) >= 0, s.group);
    // every service was seen on the test car, except the road pieces of newer cars, the route guidance (not photographed) and the two older lane signals
    assert.deepEqual(services.filter(s => s.evidence === 'N').map(s => s.name), ['RoadOutputAssistedDrivingView', 'Guidance', 'LaneGuiding', 'FeedbackLaneGuiding']);
    assert.deepEqual(['MapData', 'CurrentLinkInfo'].map(n => services.find(s => s.name === n).evidence), ['S', 'S'], 'both showed on the Map page of 0.7.0');
    assert.equal(services.find(s => s.name === 'SichtAbsicht').evidence, 'S');
    // the navigation's values say where the car is: they are marked, and the collector keeps them out of the log
    assert.deepEqual(services.filter(s => s.private).map(s => s.group), ['Navigation', 'Navigation', 'Navigation', 'Navigation', 'Navigation']);
    // of the route guidance service only five fields are asked for, and none of its events
    const guidance = services.find(s => s.name === 'Guidance');
    assert.deepEqual(guidance.fields, ['currentLaneGuiding', 'currentRoad', 'guidanceState', 'isOnGuidableRoad', 'nextIntersection']);
    assert.deepEqual(guidance.events, []);
    // the scene page needs these
    for (const [name, member] of [['LaneBoundaries', 'LaneBoundaries'], ['ObjectRecognitionFrontCamera2', 'ObjectPosition'],
        ['ObjectRecognitionFrontCamera2', 'ObjectRecognition'], ['ObjectRecognitionFrontCamera2', 'ObjectMovement'],
        ['ObjectRecognitionFrontCamera2', 'ObjectSensorSpecificFrontCamera'], ['SignRecognitionFrontCamera', 'TrafficSignRecognitionFrontCamera'],
        ['TrafficLightRecognitionFrontCameraLegacy', 'RecognitionTrafficLightCamera'], ['GapVehicleAhead', 'GapVehicleDrivingAhead'],
        ['Weather', 'RecognitionWeather'], ['SichtAbsicht', 'cyclicSceneUpdate'], ['Lanes', 'LanesDetection'], ['LaneBoundaries', 'LaneChange'],
        ['DAADataServer', 'RoadModel']]) {
        const s = services.find(x => x.name === name);
        assert.ok(s && s.events.concat(s.fields).indexOf(member) >= 0, name + '.' + member);
    }
    assert.deepEqual(spec.screens[0].buttons.map(b => b[0]), ['BTN_SCENE', 'BTN_PREV', 'BTN_NEXT', 'BTN_OVERVIEW', 'BTN_LIVE', 'BTN_MORE', 'BTN_LOG', 'BTN_SETTINGS']);
});

test('collector subscribes to every member, counts events and keeps the latest value', async () => {
    const signals = fakeSignals();
    let now = 1000;
    const logged = [];
    const collector = new Collector(signals, services, { info(m) { logged.push(m); }, warn() {} }, { now: () => now });
    await collector.start();
    const total = services.reduce((n, s) => n + s.events.length + s.fields.length, 0);
    assert.equal(Object.keys(signals.handlers).length, total);
    assert.equal(signals.calls.filter(c => c[0] === 'proxy').length, services.length);
    const s = services[0], key = s.iface + '|' + s.events[0];
    signals.handlers[key]({ range: 40 }); now += 200; signals.handlers[key]({ range: 41 }); now += 200; signals.handlers[key]({ range: 42 });
    const snap = collector.snapshot()[0];
    const member = snap.members.find(m => m.name === s.events[0]);
    assert.equal(member.count, 3); assert.deepEqual(member.value, { range: 42 }); assert.equal(member.age, 0);
    assert.ok(Math.abs(member.rate - 5) < 0.01, 'two gaps of 200 ms are 5 events a second');
    assert.equal(snap.total, 3); assert.equal(snap.seen, 1); assert.equal(snap.state, 'subscribed');
    assert.equal(logged.filter(m => /first/.test(m)).length, 1, 'the first value is logged once');
    now += 60000;
    assert.equal(collector.snapshot()[0].members.find(m => m.name === s.events[0]).rate, 0, 'rate falls to zero when events stop');
    assert.equal(collector.logAll(), 1);
    collector.stop(); await Promise.resolve();
    assert.equal(signals.closed.length, services.length);
    signals.handlers[key]({ range: 99 });
    assert.equal(collector.snapshot()[0].total, 3, 'nothing is counted after stop');
});

test('a refused service or a missing event does not stop the others', async () => {
    const refused = services[1].iface;
    const bad = services[0].events[0];
    const signals = fakeSignals({ refuse: [refused], badMember: bad, offered: [services[2].iface] });
    const collector = new Collector(signals, services, quiet, { logFirst: () => false });
    await collector.start();
    const snap = collector.snapshot();
    assert.equal(snap[1].state, 'refused'); assert.match(snap[1].error, /not permitted/);
    assert.equal(snap[0].state, services[0].events.length + services[0].fields.length > 1 ? 'partly subscribed' : 'refused');
    assert.match(snap[0].members.find(m => m.name === bad).error, /no such event/);
    assert.equal(snap[2].state, 'subscribed'); assert.equal(snap[2].available, true);
    assert.equal(snap[3].available, false);
    assert.equal(view.status(snap[1])[0], 'refused');
    assert.equal(view.status(snap[2])[0], 'offered, silent');
    assert.equal(view.status(snap[3])[0], 'not offered');
});

test('flatten names every value, summarises lists and prints bytes as hex', () => {
    const rows = flatten({ timestamp: { seconds: 5, nanoseconds: 7 }, type: 'SPEED_LIMIT', quality: 0.123456,
        signs: [{ id: 1, value: 50 }, { id: 0, value: 0 }, { id: 0, value: 0 }], raw: Buffer.from([0, 255, 16]) });
    const map = new Map(rows);
    assert.equal(map.get('timestamp.seconds'), '5'); assert.equal(map.get('type'), 'SPEED_LIMIT');
    assert.equal(map.get('quality'), '0.1235'); assert.equal(map.get('signs'), 'list of 3, 1 filled');
    assert.equal(map.get('signs[0].value'), '50'); assert.equal(map.get('raw'), '00ff10');
    assert.deepEqual(flatten(7), [['value', '7']]);
    assert.ok(flatten(new Array(2000).fill({ a: 1 })).length <= 400);
    const circular = {}; circular.self = circular;
    assert.equal(typeof oneLine(circular, 50), 'string');
    assert.ok(oneLine({ a: 'x'.repeat(500) }, 80).length <= 83);
    assert.equal(oneLine({ a: Buffer.from([1, 255]) }, 80), '{"a":"hex:01ff"}');
});

test('pages: scene first, then the map\'s road ahead, the overview, one page per service; live-only filters; long values split into parts', async () => {
    const signals = fakeSignals();
    const collector = new Collector(signals, services, quiet, { logFirst: () => false });
    await collector.start();
    const s = services.find(x => x.name === 'DAADataServer');
    const big = {}; for (let i = 0; i < 120; i++) big['field' + i] = i;
    signals.handlers[s.iface + '|' + s.events[0]](big);
    const snap = collector.snapshot();
    const all = view.pages(snap, false), live = view.pages(snap, true);
    assert.deepEqual(all.slice(0, 4).map(p => p.kind), ['scene', 'map', 'osm', 'overview']);
    const overview = all.filter(p => p.kind === 'overview').length;
    assert.equal(all.length, 3 + overview + services.length); assert.equal(live.length, 3 + overview + 1);
    const cv = stubCanvas();
    const kinds = [];
    for (let page = 0; page < all.length; page++) kinds.push(view.draw(cv, { snapshot: snap, liveOnly: false, page, scroll: 0, now: 0 }).kind);
    assert.deepEqual(kinds.slice(0, 4), ['scene', 'map', 'osm', 'overview']);
    assert.ok(texts(cv).indexOf('Waiting for the navigation\'s map service.') >= 0, 'the Map page without anything from the map says so');
    for (const svc of services) assert.ok(texts(cv).some(t => t === svc.name.slice(0, 40) || t === svc.name.slice(0, 44)), svc.name);
    const part = stubCanvas();
    const at = view.draw(part, { snapshot: snap, liveOnly: true, page: 99, scroll: 1, now: 0 });
    assert.equal(at.index, live.length - 1, 'an out-of-range page is clamped');
    assert.ok(texts(part).some(t => /part 2\//.test(t)), 'More lines moves to the next part');
    assert.ok(texts(part).some(t => t === 'field40' || t === 'field45'));
});

test('nothing is drawn under the strip the display covers, and long values keep their end', async () => {
    const signals = fakeSignals();
    const collector = new Collector(signals, services, quiet, { logFirst: () => false });
    await collector.start();
    const s = services.find(x => x.name === 'GapVehicleAhead');
    signals.handlers[s.iface + '|DataFrontVehicleExtended']({ frontVehicleExtendedObjectID: 79,
        frontVehicleExtendedStatusMove: 'STOPPED_OBJECT_MOVEMENT_DIRECTION_WAS_SAME_AS_EGOVEHICLE', frontVehicleExtendedWidth: 17 });
    const snap = collector.snapshot();
    const list = view.pages(snap, false);
    for (let page = 0; page < list.length; page++) {
        const cv = stubCanvas();
        view.draw(cv, { snapshot: snap, liveOnly: false, page, scroll: 0, now: 0 });
        for (const t of cv.texts) {
            assert.ok(t.y - t.size * 0.8 >= 30, 'page ' + page + ': "' + t.text + '" would be cut off at the top');
            assert.ok(t.y <= 516, 'page ' + page + ': "' + t.text + '" is below the canvas');
        }
    }
    const cv = stubCanvas();
    view.draw(cv, { snapshot: snap, liveOnly: false, page: list.findIndex(p => p.iface === s.iface), scroll: 0, now: 0 });
    const shown = texts(cv).find(t => /^STOPPED/.test(t));
    assert.ok(shown, 'the long value is on the page');
    assert.match(shown, /EGOVEHICLE$/, 'its end, which tells the values apart, is still there: ' + shown);
});

test('main: background collects without a screen; buttons page, filter and log; shutdown closes everything', async () => {
    let implementation;
    const signals = fakeSignals();
    const fakeProcess = new EventEmitter();
    let clock = 5000;
    const FakeDate = { now: () => clock }, timers = [], cleared = [];
    vm.runInNewContext(fs.readFileSync(path.join(app, 'main.js'), 'utf8'), {
        require(name) {
            if (name === './kit/mgu') return { run(config) { implementation = config; } };
            return require(path.join(app, name));
        }, process: fakeProcess, Date: FakeDate, Promise, Math, Object, String, JSON,
        setInterval(fn, ms) { timers.push({ fn, ms }); return timers.length; }, clearInterval(id) { cleared.push(id); }
    });
    const settings = { values: Object.fromEntries(spec.settings.map(s => [s.key, s.default])),
        get(k) { return this.values[k]; }, set(k, v) { this.values[k] = v; } };
    const platform = new EventEmitter(), logged = [];
    const log = { info(m) { logged.push(m); }, warn(m) { logged.push(m); } };
    const bg = await implementation.background({ app: platform, settings, log, signals });
    await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
    for (let i = 0; i < 200 && Object.keys(signals.handlers).length < services.reduce((n, s) => n + s.events.length + s.fields.length, 0); i++) await new Promise(resolve => setImmediate(resolve));
    assert.equal(bg.snapshot().length, services.length);
    const s = services[0];
    signals.handlers[s.iface + '|' + s.events[0]]({ a: 1 });
    const lights = services.find(x => x.name === 'TrafficLightRecognitionFrontCameraLegacy');
    assert.deepEqual(bg.trail(), []);
    signals.handlers[lights.iface + '|RecognitionTrafficLightCamera']({ trafficLightID: 3, trafficLightColor: 2 });
    assert.deepEqual(bg.trail().map(r => r.code), [2], 'traffic-light colour codes are followed before the screen is opened');
    const buttons = {}, frames = []; let frame, asked;
    await implementation.start({ background: bg, settings, log,
        ui: { onClick(id, fn) { buttons[id] = fn; }, image(name, cv) { frames.push(cv); } },
        canvas() { return stubCanvas(); }, loop(state, fps, fn) { frame = fn; asked = fps; fn(); } });
    const title = () => texts(frames[frames.length - 1]);
    // every button is the app's, but Settings: the app kit opens the settings screen itself, and the app must not take that press
    for (const [id] of spec.screens[0].buttons) if (id !== 'BTN_SETTINGS') assert.equal(typeof buttons[id], 'function', id);
    assert.equal(buttons.BTN_SETTINGS, undefined, 'the Settings button is left to the app kit');
    assert.ok(asked >= 5, 'the scene is asked to refresh several times a second');
    // the app opens on the scene's drive view; "Scene" pressed there changes to the details view and back
    assert.equal(frames.length, 1); assert.ok(title().indexOf('Waiting for data from the car') >= 0, 'the app opens on the drive view');
    assert.ok(title().indexOf('SCENE') < 0);
    frame(); assert.equal(frames.length, 1, 'a frame asked for too soon is not drawn');
    clock += 30; frame(); assert.equal(frames.length, 1, 'nor one after 30 ms');
    clock += 40; frame(); assert.equal(frames.length, 2, 'the scene is redrawn about 15 times a second');
    // Who draws is read off the loop's pace. Called at the display's rate (the head unit's renderer), the app asks for
    // the rounded models and redraws twice as often; called slowly again, it goes back to the light ones.
    const quads = () => frames[frames.length - 1].calls.filter(c => c[0] === 'quad').length, light = quads();
    clock += 10; frame(); assert.equal(frames.length, 3, 'the fourth quick call in a row changes the models at once');
    assert.ok(quads() > light + 300, 'the own car as a rounded model: ' + quads() + ' against ' + light);
    clock += 20; frame(); assert.equal(frames.length, 3); clock += 15; frame(); assert.equal(frames.length, 4, 'about 30 times a second');
    for (let i = 0; i < 3; i++) { clock += 150; frame(); }
    assert.equal(quads(), light, 'three slow calls: the light models again');
    buttons.BTN_SCENE(); frame(); assert.equal(settings.get('details'), true);
    assert.ok(title().indexOf('SCENE') >= 0, 'Scene, pressed on the scene, shows the details view');
    assert.ok(title().some(t => /^So far: green /.test(t)), 'which shows the colours seen so far');
    buttons.BTN_SCENE(); frame(); assert.equal(settings.get('details'), false); assert.ok(title().indexOf('SCENE') < 0, 'and back');
    buttons.BTN_SCENE(); frame();
    // Next from the scene: the map's road ahead. The map service is there in this test but has sent nothing.
    buttons.BTN_NEXT(); frame(); assert.ok(title().indexOf('MAP') >= 0, 'Next goes to the Map page');
    assert.ok(title().indexOf('The map service is there but has sent no path yet.') >= 0, JSON.stringify(title()));
    assert.deepEqual([bg.road(clock).state, bg.road(clock).offered, bg.road(clock).here], ['no path', true, null]);
    // Next again: the downloaded map. Nothing is on the head unit, and map downloads are off until the owner allows them.
    buttons.BTN_NEXT(); frame(); assert.ok(title().indexOf('MAP DATA') >= 0, 'Next goes to the Map data page');
    assert.ok(title().indexOf('No map on the head unit yet.') >= 0, JSON.stringify(title()));
    assert.ok(title().some(t => /^map downloads are switched off in the settings/.test(t)));
    // on this page two buttons have a job of their own: "More lines" asks for the map (refused: not allowed), "Live only" removes it
    const live = settings.get('liveOnly');
    buttons.BTN_MORE(); clock += 500; frame(); assert.ok(title().some(t => /^Map downloads are switched off\. Turn on/.test(t)), JSON.stringify(title()));
    buttons.BTN_LIVE(); clock += 500; frame(); assert.equal(settings.get('liveOnly'), live, 'the filter is not touched from this page');
    assert.ok(title().indexOf('Press again to remove the downloaded map from the head unit.') >= 0); assert.ok(title().indexOf('MAP DATA') >= 0, 'and the page stays');
    const before = frames.length;
    buttons.BTN_NEXT(); frame(); assert.ok(title().indexOf('ROAD SIGHT') >= 0, 'and on to the overview');
    clock += 150; frame(); assert.equal(frames.length, before + 1, 'a list page is not redrawn that often');
    clock += 400; frame(); assert.equal(frames.length, before + 2);
    // the overview takes as many pages as the services need; the first service's page comes after them
    const overviews = view.pages(bg.snapshot(), false).filter(p => p.kind === 'overview').length;
    for (let i = 0; i < overviews; i++) buttons.BTN_NEXT();
    frame(); assert.ok(title().indexOf(services[0].name) >= 0);
    buttons.BTN_MORE(); frame();
    for (let i = 0; i <= overviews + 2; i++) buttons.BTN_PREV();   // back over the overview, the Map data page and the Map page
    frame(); assert.ok(title().indexOf('SCENE') >= 0);
    buttons.BTN_PREV(); frame(); assert.ok(title().indexOf(services[services.length - 1].name.slice(0, 44)) >= 0, 'Previous wraps to the last page');
    buttons.BTN_LIVE(); assert.equal(settings.get('liveOnly'), true); frame(); assert.ok(title().indexOf('ROAD SIGHT') >= 0);
    buttons.BTN_SCENE(); frame(); assert.ok(title().indexOf('SCENE') >= 0, 'Scene from another page opens the scene in the view it was left in');
    assert.equal(settings.get('details'), true);
    buttons.BTN_OVERVIEW(); frame(); assert.ok(title().indexOf('ROAD SIGHT') >= 0);
    buttons.BTN_LOG(); assert.ok(logged.some(m => /snapshot: 2 members with data/.test(m)));
    // the map question: asked once a second from the background, never without a path from the map service
    assert.equal(timers.length, 1); assert.equal(timers[0].ms, 1000);
    timers[0].fn(); assert.equal(bg.asked().asked, 0); assert.equal(bg.asked().state, 'waiting for the path');
    assert.equal(settings.get('mapRoad'), true, 'drawing from the map is on unless switched off');
    assert.equal(settings.get('navLanes'), true, 'so is drawing the navigation\'s lane row');
    settings.set('mapAsk', false); timers[0].fn(); assert.equal(bg.asked().state, 'switched off');
    platform.emit('shutdown'); await Promise.resolve();
    assert.equal(signals.closed.length, services.length);
    assert.deepEqual(cleared, [1], 'the timer of the map question is stopped too');
});

test('the settings can be opened: the screen lists the button the app kit opens them from', () => {
    // Up to 0.9.0 the app had settings and a settings screen in its package, and no way to it: the kit opens that
    // screen from a button named BTN_SETTINGS (in its own apps the last one), and the app did not list it.
    const shown = spec.settings.filter(s => !s.hidden);
    assert.ok(shown.length >= 9, 'the app has settings to show');
    for (const key of ['mapOnline', 'mapFetch', 'osmDraw', 'mapAsk', 'navLanes']) assert.ok(shown.some(s => s.key === key && s.type === 'bool' && s.label), key);
    const ids = spec.screens[0].buttons.map(b => b[0]);
    assert.equal(ids[ids.length - 1], 'BTN_SETTINGS', 'last, as in the kit\'s own apps');
    assert.equal(spec.screens[0].buttons[ids.length - 1][1], 'Settings');
    assert.equal(ids.filter(id => id === 'BTN_SETTINGS').length, 1);
    assert.equal(new Set(ids).size, ids.length, 'no button twice');
    // the kit's own word on it, where the kit is at hand: its display says the app has settings (then Settings is a
    // tab in the header where the kit runs the screen, and a button in the bar where the head unit does)
    const kit = path.join(__dirname, '..', '.cache', 'idrive-kit', 'kit', 'runtime', 'display.js');
    if (fs.existsSync(kit)) {
        const Display = require(kit).Display;
        assert.equal(Display.prototype.hasSettings.call({ screen: spec.screens[0] }), true);
        const without = { buttons: spec.screens[0].buttons.filter(b => b[0] !== 'BTN_SETTINGS') };
        assert.equal(Display.prototype.hasSettings.call({ screen: without }), false, 'and without the button it says there are none: the fault of 0.9.0');
    }
});
