'use strict';
// Button Tester: read-only live tester for BMW steering wheel, stalk (BC/FLA), dash 1-8 presets,
// center stack, iDrive controller, KOMBI view, Auto Start/Stop, DSC, and Driving Experience switches.
const mgu = require('./kit/mgu');
const { ButtonTracker } = require('./listen');
const { draw, PAGES } = require('./view');

mgu.run({
    async background(ctx) {
        const log = ctx.log;
        const settings = ctx.settings;
        const tracker = new ButtonTracker(ctx.signals, log, {
            now: () => Date.now(),
            logEveryChange: () => settings.get('logEveryChange') !== 'off'
        });

        let stopped = false;
        function stop() {
            if (stopped) return;
            stopped = true;
            tracker.stop();
        }
        if (ctx.app && ctx.app.on) ctx.app.on('shutdown', stop);

        tracker.start().then(
            () => {
                const m = tracker.model();
                log.info('button-tester: subscribed to ' + m.services.length + ' services (' + m.liveCount + ' live)');
            },
            e => log.warn('button-tester start: ' + String((e && e.message) || e))
        );

        return {
            model: () => tracker.model(),
            clear: () => tracker.clear(),
            logSummary: () => tracker.logSummary(),
            stop: stop,
            tracker: tracker
        };
    },

    async start(ctx) {
        const bg = ctx.background;
        if (!bg) { ctx.log.warn('Button Tester background failed to start'); return; }
        let page = 0;
        ctx.ui.onClick('BTN_NEXT', () => { page = (page + 1) % PAGES.length; });
        ctx.ui.onClick('BTN_PREV', () => { page = (page + PAGES.length - 1) % PAGES.length; });
        ctx.ui.onClick('BTN_CLEAR', () => { bg.clear(); });
        ctx.ui.onClick('BTN_LOG', () => { bg.logSummary(); });

        ctx.loop('MAIN', 4, () => {
            const cv = ctx.canvas(1600, 520);
            draw(cv, bg.model(), page);
            return ctx.ui.image('MAIN_GFX', cv);
        });
    }
});
