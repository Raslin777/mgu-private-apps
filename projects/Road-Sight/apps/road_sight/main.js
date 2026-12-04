'use strict';
const mgu = require('./kit/mgu');
const SERVICES = require('./services');
const { Collector } = require('./collector');
const { draw, pages } = require('./view');
const { pace, pacing } = require('./drive');
const { readLight, lightTrail } = require('./scene');
const { Steady } = require('./steady');
const { MapAsk } = require('./mapask');
const { Book, Place, read, pathOf, speedOf } = require('./ahead');
const { Maps } = require('./maps');
const { Position } = require('./position');
const { scaleFor, keepable } = require('./gauge');
// Where the head unit's own renderer shows the page, the loop is called at the display's rate: the scene
// is then redrawn about 30 times a second, with rounded, smoothly shaded models (mesh.js), which only that
// renderer can draw well. Elsewhere the loop is asked for 8 calls a second and the app draws the light
// models itself. Who draws is read off how often the loop is called. The lists are redrawn twice a second.
const SCENE_FPS = 8;
const SCENE_MS = 62, SMOOTH_MS = 31, LIST_MS = 480, ASK_MS = 1000;
const QUICK_MS = 50, SLOW_MS = 100;   // calls closer together than this: the renderer; further apart: the app itself
// The models of the drive view (0.9.6) cost time to make. Nobody has measured how much on a car, so the app does, and
// has them built simpler when a picture takes too long (drive.pace).
mgu.run({
    async background(ctx) {
        // The traffic-light colour codes are followed all the time, also while the screen is closed. So is the
        // car's place on the road the map expects it to take: every new path and every speed message is noted.
        const trail = lightTrail(), book = new Book(), place = new Place();
        // The car's own position, from the head unit's position services (position.js): for the downloaded map, where the
        // navigation's map sends no road ahead. Read only while its setting is on; never shown, never logged.
        const ownPlace = () => ctx.settings.get('ownPlace') !== false;
        let collector = null;
        const where = new Position({ offered: name => (collector ? collector.offered(name) : null) });
        collector = new Collector(ctx.signals, SERVICES, ctx.log, { logFirst: () => ctx.settings.get('logFirst') !== false,
            onValue: (service, member, value, now) => {
                if (member === 'RecognitionTrafficLightCamera') trail.note(readLight(value), now);
                else if (member === 'cyclicSceneUpdate') place.move(speedOf(value), now);
                else if (service === 'MapData' && member === 'mpp') place.path(pathOf(value));
                else if (member === 'currentLinkInfo') place.current(value);
                else if (where.reads(service, member) && ownPlace()) where.note(service, member, value, now);
            } });
        // The one question the app asks: the map's attributes of the links ahead (mapask.js). Off by a setting.
        const ask = new MapAsk(ctx.signals, collector, ctx.log, { enabled: () => ctx.settings.get('mapAsk') !== false, book: book });
        // The downloaded map (maps.js): roads from OpenStreetMap, for lanes, arrows, side roads, traffic lights and stop
        // signs. Nothing is fetched unless the owner allows map downloads in the settings.
        const maps = new Maps({ dir: ctx.dataDir, get: key => ctx.settings.get(key), log: ctx.log, version: ctx.spec && ctx.spec.version });
        let failed = false, mapFailed = false;
        const careful = (what, fallback) => { try { return what(); } catch (e) { if (!mapFailed) { mapFailed = true; ctx.log.warn('road-sight map data: ' + String(e && e.message || e)); } return fallback; } };
        // where the car is, by its own position; and its speed, from BMW's scene or else from how the position moves
        const spot = now => (ownPlace() ? careful(() => where.best(now), null) : null);
        const pace = (now, pos) => (place.speed !== null && now - place.speedAt <= 3000 ? Math.max(0, place.speed) / place.scale : pos ? pos.speed : null);
        const asking = setInterval(() => {
            const now = Date.now();
            try { ask.tick(); } catch (e) { ctx.log.warn('road-sight map: ' + String(e && e.message || e)); }
            careful(() => maps.tick(road(now), spot(now)), null);
        }, ASK_MS);
        let stopped = false;
        const stop = () => { if (stopped) return; stopped = true; clearInterval(asking); ask.stop(); collector.stop(); maps.stop(); };
        ctx.app.on('shutdown', stop); process.once('exit', stop);
        // Subscriptions run in the background so the page opens at once and fills in as services answer.
        collector.start().then(() => {
            const snap = collector.snapshot();
            ctx.log.info('road-sight: ' + snap.filter(s => s.state === 'subscribed' || s.state === 'partly subscribed').length +
                ' of ' + snap.length + ' services subscribed');
        }, e => ctx.log.warn('road-sight start: ' + String(e && e.message || e)));
        // The road ahead as the map has it, for the picture and the Map page (ahead.js).
        // An answer in a form this app does not expect must not stop the picture: the road is then left out, and the log says why once.
        // Where the navigation's map sends no course of the road, the road ahead is worked out from the downloaded map and
        // the car's own position (maps.own), and takes that course's place.
        const road = now => {
            let r = null;
            try {
                r = read(book, place, pathOf(collector.valueOf('MapData', 'mpp')), now,
                    { asked: ask.status(), offered: collector.offered('MapData'), stamp: collector.countOf('MapData', 'mpp') });
            } catch (e) {
                if (!failed) { failed = true; ctx.log.warn('road-sight map road: ' + String(e && e.message || e)); }
            }
            // With the map only (a setting), the downloaded map's own road comes first, and the navigation's course only where
            // the downloaded map has none for the car's place (it then still says which road of the map the car is on).
            const only = ctx.settings.get('mapOnly') === true;
            if (r && r.line && !only) return r;
            const pos = spot(now), own = careful(() => maps.own(pos, now, pace(now, pos)), null);
            return own ? Object.assign(r || { state: 'no path', links: 0, total: null, unit: '', byShape: false, place: null, here: null, stretches: [], sent: [], numbers: [], asked: null, offered: null }, own) : r;
        };
        return { snapshot: () => collector.snapshot(), logAll: () => collector.logAll(), trail: () => trail.list(), asked: () => ask.status(), road: road, stop: stop,
            // the downloaded map: what it says along a road; what the Map data page shows; and that page's two buttons
            osm: r => careful(() => maps.look(r), null), mapStatus: r => careful(() => { maps.watch(); return maps.status(r, spot(Date.now())); }, null),
            mapPress: r => careful(() => maps.press(r, spot(Date.now())), null), mapRemove: () => careful(() => maps.remove(), null),
            // the car parks round the car, for the picture: turned into the car's frame, so that no place is in them
            lot: now => careful(() => { const pos = spot(now), seen = maps.lot(pos, now, pace(now, pos)); return { view: seen, why: maps.lotWhy }; }, null),
            // which source says where the car is, for the Map data page: never the place itself. Null while that is switched off.
            where: () => (ownPlace() ? careful(() => where.status(Date.now()), null) : null) };
    },
    async start(ctx) {
        const background = ctx.background;
        if (!background) { ctx.log.warn('Road Sight background failed to initialize'); return; }
        // Page 0 is the scene, page 1 the map's road ahead, then the overview. The scene has two views: the
        // drive view, drawn from what the memory between frames holds, and the details view with every number as sent.
        const view = { page: 0, scroll: 0 };
        const steady = new Steady();
        const details = () => ctx.settings.get('details') === true;
        const liveOnly = () => ctx.settings.get('liveOnly') === true;
        const list = () => pages(background.snapshot(), liveOnly());
        const count = () => list().length;
        const overview = () => Math.max(0, list().findIndex(p => p.kind === 'overview'));
        const go = step => () => { const n = count(); view.page = ((Math.min(view.page, n - 1) + step) % n + n) % n; view.scroll = 0; };
        // "Scene" opens the scene; pressed there, it changes between the two views.
        ctx.ui.onClick('BTN_SCENE', () => { if (view.page === 0) ctx.settings.set('details', !details()); view.page = 0; view.scroll = 0; });
        ctx.ui.onClick('BTN_PREV', go(-1));
        ctx.ui.onClick('BTN_NEXT', go(1));
        ctx.ui.onClick('BTN_OVERVIEW', () => { view.page = overview(); view.scroll = 0; });
        // On the Map data page two buttons have a job of their own, and are named for it there (view.buttonNames): "More
        // rows" becomes "Get map" (or "Stop" while a download runs), "Live only" becomes "Remove map". The page says so.
        const kind = () => { const l = list(); return (l[Math.min(view.page, l.length - 1)] || {}).kind; };
        ctx.ui.onClick('BTN_LIVE', () => {
            if (kind() === 'osm') { if (background.mapRemove) background.mapRemove(); return; }
            ctx.settings.set('liveOnly', !liveOnly()); view.page = overview(); view.scroll = 0;
        });
        ctx.ui.onClick('BTN_MORE', () => {
            if (kind() === 'osm') { if (background.mapPress) background.mapPress(background.road(Date.now())); return; }
            view.scroll++;
        });
        ctx.ui.onClick('BTN_LOG', () => { background.logAll(); });
        let shown = '', shownAt = 0, frames = 0, spent = 0, since = Date.now(), frame = '';
        // the names the two buttons carry now (app.json's to begin with); a name is sent to the bar only when it changes
        const named = { BTN_MORE: 'More rows', BTN_LIVE: 'Live only' };
        const rename = names => {
            if (!names || !ctx.ui.text) return;
            ['BTN_MORE', 'BTN_LIVE'].forEach(id => {
                if (!names[id] || names[id] === named[id]) return;
                named[id] = names[id];
                try { Promise.resolve(ctx.ui.text(id, names[id])).catch(() => {}); } catch (e) { /* the bar keeps its old name */ }
            });
        };
        let called = 0, quick = 0, slow = 0, renderer = false;
        const detail = pacing();
        ctx.loop('MAIN', SCENE_FPS, () => {
            const now = Date.now(), gap = now - called;
            called = now;
            if (gap < QUICK_MS) { slow = 0; if (++quick >= 4) renderer = true; } else if (gap > SLOW_MS) { quick = 0; if (++slow >= 3) renderer = false; }
            const key = view.page + '/' + view.scroll + '/' + liveOnly() + '/' + details() + '/' + renderer;
            // The same page is drawn again only when its turn has come: the scene often, a list rarely.
            if (key === shown && now - shownAt < (view.page === 0 ? (renderer ? SMOOTH_MS : SCENE_MS) : LIST_MS)) return undefined;
            const cv = ctx.canvas(1600, 520);
            const ahead = background.road ? background.road(now) : null;
            const at = draw(cv, { snapshot: background.snapshot(), liveOnly: liveOnly(), page: view.page, scroll: view.scroll, now: now,
                trail: background.trail ? background.trail() : [], steady: steady, details: details(), smooth: renderer, less: detail.less,
                asked: background.asked ? background.asked() : null, frame: frame,
                // the scale of the camera's distances: measured against the car's speed on this drive or an earlier one, or set by the owner
                gap: scaleFor(ctx.settings.get('gapScale') || 'auto', steady.gauge.value(), ctx.settings.get('gapMeasured')),
                // the map's road ahead; drawing from it and asking for it can each be switched off
                ahead: ahead, mapRoad: ctx.settings.get('mapRoad') !== false, mapAsk: ctx.settings.get('mapAsk') !== false,
                // the downloaded map: what it says along the road ahead, whether the picture is drawn from it, and the Map data page's lines
                osm: background.osm && ahead ? background.osm(ahead) : null, osmDraw: ctx.settings.get('osmDraw') !== false,
                // ... and whether its lanes are the road drawn, the camera overriding them only when it is sure (0.9.3), or only add to the camera's
                mapFirst: ctx.settings.get('mapFirst') !== false,
                // ... or the only road drawn, the camera saying no more than which lane the car is in and where the road users are (0.9.4)
                mapOnly: ctx.settings.get('mapOnly') === true,
                // distance marks on the road ahead, in the car's lane
                marks: ctx.settings.get('marks') !== false,
                // the car park the car is in, from the downloaded map
                lot: background.lot ? background.lot(now) : null,
                mapData: () => (background.mapStatus ? background.mapStatus(ahead) : null), where: () => (background.where ? background.where() : null),
                // the lanes and arrows of the navigation's lane row, which shows while route guidance runs
                navLanes: ctx.settings.get('navLanes') !== false });
            view.page = at.index; rename(at.names);
            shown = view.page + '/' + view.scroll + '/' + liveOnly() + '/' + details() + '/' + renderer; shownAt = now;
            // how long a picture takes to make and how many there are a second, for the details view's small print
            frames++; spent += Date.now() - now;
            if (now - since >= 3000) {
                if (renderer && view.page === 0 && !details()) pace(detail, spent / frames, now);
                frame = Math.round(spent / frames) + ' ms to make, ' + Math.round(frames * 1000 / (now - since)) + ' a second, drawn by ' + (renderer ? 'the head unit\'s renderer' : 'the app')
                    + (detail.less ? ', models ' + detail.less + (detail.less === 1 ? ' step' : ' steps') + ' simpler' : '');
                frames = 0; spent = 0; since = now;
                // a scale the app has become sure of is kept for the next drive, which then starts with it
                const keep = keepable(steady.gauge.value(), ctx.settings.get('gapMeasured'));
                if (keep !== null) ctx.settings.set('gapMeasured', keep);
            }
            return ctx.ui.image('MAIN_GFX', cv);
        });
    }
});
