'use strict';
const mgu = require('./kit/mgu');
const SERVICES = require('./services');
const { Collector } = require('./collector');
const { draw, pages } = require('./view');
const { readLight, lightTrail } = require('./scene');
const { Steady } = require('./steady');
const { MapAsk } = require('./mapask');
const { Book, Place, read, pathOf, speedOf } = require('./ahead');
// Where the head unit's own renderer shows the page, the loop is called at the display's rate: the scene
// is then redrawn about 30 times a second, with rounded, smoothly shaded models (mesh.js), which only that
// renderer can draw well. Elsewhere the loop is asked for 8 calls a second and the app draws the light
// models itself. Who draws is read off how often the loop is called. The lists are redrawn twice a second.
const SCENE_FPS = 8;
const SCENE_MS = 62, SMOOTH_MS = 31, LIST_MS = 480, ASK_MS = 1000;
const QUICK_MS = 50, SLOW_MS = 100;   // calls closer together than this: the renderer; further apart: the app itself
mgu.run({
    async background(ctx) {
        // The traffic-light colour codes are followed all the time, also while the screen is closed. So is the
        // car's place on the road the map expects it to take: every new path and every speed message is noted.
        const trail = lightTrail(), book = new Book(), place = new Place();
        const collector = new Collector(ctx.signals, SERVICES, ctx.log, { logFirst: () => ctx.settings.get('logFirst') !== false,
            onValue: (service, member, value, now) => {
                if (member === 'RecognitionTrafficLightCamera') trail.note(readLight(value), now);
                else if (member === 'cyclicSceneUpdate') place.move(speedOf(value), now);
                else if (service === 'MapData' && member === 'mpp') place.path(pathOf(value));
                else if (member === 'currentLinkInfo') place.current(value);
            } });
        // The one question the app asks: the map's attributes of the links ahead (mapask.js). Off by a setting.
        const ask = new MapAsk(ctx.signals, collector, ctx.log, { enabled: () => ctx.settings.get('mapAsk') !== false, book: book });
        let noted = false, failed = false;
        const asking = setInterval(() => {
            // a lane count marked for both directions is read as "each way" once the map has shown that it
            // answers per direction; that is kept in the settings (once), where the owner can also set it
            if (book.proven && !noted) {
                noted = true;
                try { if (ctx.settings.get('mapEachWay') !== true) ctx.settings.set('mapEachWay', true); } catch (e) { ctx.log.warn('road-sight map setting: ' + String(e && e.message || e)); }
            }
            try { book.eachWay = book.proven || ctx.settings.get('mapEachWay') === true; ask.tick(); } catch (e) { ctx.log.warn('road-sight map: ' + String(e && e.message || e)); }
        }, ASK_MS);
        let stopped = false;
        const stop = () => { if (stopped) return; stopped = true; clearInterval(asking); ask.stop(); collector.stop(); };
        ctx.app.on('shutdown', stop); process.once('exit', stop);
        // Subscriptions run in the background so the page opens at once and fills in as services answer.
        collector.start().then(() => {
            const snap = collector.snapshot();
            ctx.log.info('road-sight: ' + snap.filter(s => s.state === 'subscribed' || s.state === 'partly subscribed').length +
                ' of ' + snap.length + ' services subscribed');
        }, e => ctx.log.warn('road-sight start: ' + String(e && e.message || e)));
        // The road ahead as the map has it, for the picture and the Map page (ahead.js).
        // An answer in a form this app does not expect must not stop the picture: the road is then left out, and the log says why once.
        const road = now => {
            try {
                return read(book, place, pathOf(collector.valueOf('MapData', 'mpp')), now,
                    { asked: ask.status(), offered: collector.offered('MapData'), stamp: collector.countOf('MapData', 'mpp') });
            } catch (e) {
                if (!failed) { failed = true; ctx.log.warn('road-sight map road: ' + String(e && e.message || e)); }
                return null;
            }
        };
        return { snapshot: () => collector.snapshot(), logAll: () => collector.logAll(), trail: () => trail.list(), asked: () => ask.status(), road: road, stop: stop };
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
        ctx.ui.onClick('BTN_LIVE', () => { ctx.settings.set('liveOnly', !liveOnly()); view.page = overview(); view.scroll = 0; });
        ctx.ui.onClick('BTN_MORE', () => { view.scroll++; });
        ctx.ui.onClick('BTN_LOG', () => { background.logAll(); });
        let shown = '', shownAt = 0, frames = 0, spent = 0, since = Date.now(), frame = '';
        let called = 0, quick = 0, slow = 0, renderer = false;
        ctx.loop('MAIN', SCENE_FPS, () => {
            const now = Date.now(), gap = now - called;
            called = now;
            if (gap < QUICK_MS) { slow = 0; if (++quick >= 4) renderer = true; } else if (gap > SLOW_MS) { quick = 0; if (++slow >= 3) renderer = false; }
            const key = view.page + '/' + view.scroll + '/' + liveOnly() + '/' + details() + '/' + renderer;
            // The same page is drawn again only when its turn has come: the scene often, a list rarely.
            if (key === shown && now - shownAt < (view.page === 0 ? (renderer ? SMOOTH_MS : SCENE_MS) : LIST_MS)) return undefined;
            const cv = ctx.canvas(1600, 520);
            const at = draw(cv, { snapshot: background.snapshot(), liveOnly: liveOnly(), page: view.page, scroll: view.scroll, now: now,
                trail: background.trail ? background.trail() : [], steady: steady, details: details(), smooth: renderer,
                asked: background.asked ? background.asked() : null, frame: frame,
                // the map's road ahead; drawing from it and asking for it can each be switched off
                ahead: background.road ? background.road(now) : null, mapRoad: ctx.settings.get('mapRoad') !== false, mapAsk: ctx.settings.get('mapAsk') !== false });
            view.page = at.index;
            shown = view.page + '/' + view.scroll + '/' + liveOnly() + '/' + details() + '/' + renderer; shownAt = now;
            // how long a picture takes to make and how many there are a second, for the details view's small print
            frames++; spent += Date.now() - now;
            if (now - since >= 3000) {
                frame = Math.round(spent / frames) + ' ms to make, ' + Math.round(frames * 1000 / (now - since)) + ' a second, drawn by ' + (renderer ? 'the head unit\'s renderer' : 'the app');
                frames = 0; spent = 0; since = now;
            }
            return ctx.ui.image('MAIN_GFX', cv);
        });
    }
});
