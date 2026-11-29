'use strict';
const mgu = require('./kit/mgu');
const SERVICES = require('./services');
const { Collector } = require('./collector');
const { draw, pages } = require('./view');
const { readLight, lightTrail } = require('./scene');
const { Steady } = require('./steady');
const { MapAsk } = require('./mapask');
// Where the head unit's own renderer shows the page, the loop is called at the display's rate: the scene
// is then redrawn about 30 times a second, with rounded, smoothly shaded models (mesh.js), which only that
// renderer can draw well. Elsewhere the loop is asked for 8 calls a second and the app draws the light
// models itself. Who draws is read off how often the loop is called. The lists are redrawn twice a second.
const SCENE_FPS = 8;
const SCENE_MS = 62, SMOOTH_MS = 31, LIST_MS = 480, ASK_MS = 1000;
const QUICK_MS = 50, SLOW_MS = 100;   // calls closer together than this: the renderer; further apart: the app itself
mgu.run({
    async background(ctx) {
        // The traffic-light colour codes are followed all the time, also while the screen is closed.
        const trail = lightTrail();
        const collector = new Collector(ctx.signals, SERVICES, ctx.log, { logFirst: () => ctx.settings.get('logFirst') !== false,
            onValue: (service, member, value, now) => { if (member === 'RecognitionTrafficLightCamera') trail.note(readLight(value), now); } });
        // The one question the app asks: the map's attributes of the links ahead (mapask.js). Off by a setting.
        const ask = new MapAsk(ctx.signals, collector, ctx.log, { enabled: () => ctx.settings.get('mapAsk') !== false });
        const asking = setInterval(() => { try { ask.tick(); } catch (e) { ctx.log.warn('road-sight map: ' + String(e && e.message || e)); } }, ASK_MS);
        let stopped = false;
        const stop = () => { if (stopped) return; stopped = true; clearInterval(asking); ask.stop(); collector.stop(); };
        ctx.app.on('shutdown', stop); process.once('exit', stop);
        // Subscriptions run in the background so the page opens at once and fills in as services answer.
        collector.start().then(() => {
            const snap = collector.snapshot();
            ctx.log.info('road-sight: ' + snap.filter(s => s.state === 'subscribed' || s.state === 'partly subscribed').length +
                ' of ' + snap.length + ' services subscribed');
        }, e => ctx.log.warn('road-sight start: ' + String(e && e.message || e)));
        return { snapshot: () => collector.snapshot(), logAll: () => collector.logAll(), trail: () => trail.list(), asked: () => ask.status(), stop: stop };
    },
    async start(ctx) {
        const background = ctx.background;
        if (!background) { ctx.log.warn('Road Sight background failed to initialize'); return; }
        // Page 0 is the scene, page 1 the overview. The scene has two views: the drive view, drawn from
        // what the memory between frames holds, and the details view with every number as sent.
        const view = { page: 0, scroll: 0 };
        const steady = new Steady();
        const details = () => ctx.settings.get('details') === true;
        const liveOnly = () => ctx.settings.get('liveOnly') === true;
        const count = () => pages(background.snapshot(), liveOnly()).length;
        const show = page => () => { view.page = page; view.scroll = 0; };
        const go = step => () => { const n = count(); view.page = ((Math.min(view.page, n - 1) + step) % n + n) % n; view.scroll = 0; };
        // "Scene" opens the scene; pressed there, it changes between the two views.
        ctx.ui.onClick('BTN_SCENE', () => { if (view.page === 0) ctx.settings.set('details', !details()); view.page = 0; view.scroll = 0; });
        ctx.ui.onClick('BTN_PREV', go(-1));
        ctx.ui.onClick('BTN_NEXT', go(1));
        ctx.ui.onClick('BTN_OVERVIEW', show(1));
        ctx.ui.onClick('BTN_LIVE', () => { ctx.settings.set('liveOnly', !liveOnly()); view.page = 1; view.scroll = 0; });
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
                asked: background.asked ? background.asked() : null, frame: frame });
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
