'use strict';
const mgu = require('./kit/mgu');
const SERVICES = require('./services');
const { Collector } = require('./collector');
const { draw, pages } = require('./view');
const { readLight, lightTrail } = require('./scene');
const SCENE_FPS = 8;      // asked of the display for the scene; the lists are redrawn twice a second
const SCENE_MS = 100, LIST_MS = 480;
mgu.run({
    async background(ctx) {
        // The traffic-light colour codes are followed all the time, also while the screen is closed.
        const trail = lightTrail();
        const collector = new Collector(ctx.signals, SERVICES, ctx.log, { logFirst: () => ctx.settings.get('logFirst') !== false,
            onValue: (service, member, value, now) => { if (member === 'RecognitionTrafficLightCamera') trail.note(readLight(value), now); } });
        let stopped = false;
        const stop = () => { if (stopped) return; stopped = true; collector.stop(); };
        ctx.app.on('shutdown', stop); process.once('exit', stop);
        // Subscriptions run in the background so the page opens at once and fills in as services answer.
        collector.start().then(() => {
            const snap = collector.snapshot();
            ctx.log.info('road-sight: ' + snap.filter(s => s.state === 'subscribed' || s.state === 'partly subscribed').length +
                ' of ' + snap.length + ' services subscribed');
        }, e => ctx.log.warn('road-sight start: ' + String(e && e.message || e)));
        return { snapshot: () => collector.snapshot(), logAll: () => collector.logAll(), trail: () => trail.list(), stop: stop };
    },
    async start(ctx) {
        const background = ctx.background;
        if (!background) { ctx.log.warn('Road Sight background failed to initialize'); return; }
        // Page 0 is the scene, page 1 the overview.
        const view = { page: 0, scroll: 0 };
        const liveOnly = () => ctx.settings.get('liveOnly') === true;
        const count = () => pages(background.snapshot(), liveOnly()).length;
        const show = page => () => { view.page = page; view.scroll = 0; };
        const go = step => () => { const n = count(); view.page = ((Math.min(view.page, n - 1) + step) % n + n) % n; view.scroll = 0; };
        ctx.ui.onClick('BTN_SCENE', show(0));
        ctx.ui.onClick('BTN_PREV', go(-1));
        ctx.ui.onClick('BTN_NEXT', go(1));
        ctx.ui.onClick('BTN_OVERVIEW', show(1));
        ctx.ui.onClick('BTN_LIVE', () => { ctx.settings.set('liveOnly', !liveOnly()); view.page = 1; view.scroll = 0; });
        ctx.ui.onClick('BTN_MORE', () => { view.scroll++; });
        ctx.ui.onClick('BTN_LOG', () => { background.logAll(); });
        let shown = '', shownAt = 0;
        ctx.loop('MAIN', SCENE_FPS, () => {
            const now = Date.now(), key = view.page + '/' + view.scroll + '/' + liveOnly();
            // The same page is drawn again only when its turn has come: the scene often, a list rarely.
            if (key === shown && now - shownAt < (view.page === 0 ? SCENE_MS : LIST_MS)) return undefined;
            const cv = ctx.canvas(1600, 520);
            const at = draw(cv, { snapshot: background.snapshot(), liveOnly: liveOnly(), page: view.page, scroll: view.scroll, now: now,
                trail: background.trail ? background.trail() : [] });
            view.page = at.index;
            shown = view.page + '/' + view.scroll + '/' + liveOnly(); shownAt = now;
            return ctx.ui.image('MAIN_GFX', cv);
        });
    }
});
