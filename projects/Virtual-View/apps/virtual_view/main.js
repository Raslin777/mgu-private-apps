'use strict';
const mgu = require('./kit/mgu');
const {Controller, preferences} = require('./model');
const {draw, snapshot} = require('./view');
const {attach} = require('./vehicle');

function now() {
    const t = process.hrtime();
    return t[0] * 1000 + Math.floor(t[1] / 1e6);
}

mgu.run({
    async start(ctx) {
        const ui = ctx.ui;
        let suspended = false, closed = false, last = '', labels = null, watching = false;
        const car = attach(ctx, (channel, field, value) => control.update(channel, field, value));
        const control = new Controller({
            prefs: preferences(ctx.dataDir), now:now, log: s => ctx.log.info(s),
            focused: () => !suspended && ui.isVisible('MAIN') && ui.hasFocus('MAIN'),
            online:car.online, call:car.call
        });
        function sync() {
            const need = !closed && !suspended && (ui.isVisible('MAIN') || control.job);
            if (watching === !!need) return;
            watching = !!need;
            if (need) car.start();
            else { car.stop(); control.data = {}; }
        }
        ui.onVisible((name, on) => {
            if (name !== 'MAIN') return;
            if (on) { last = ''; labels = null; }
            sync();
        });
        ctx.onPanic(on => {
            suspended = on;
            if (on) control.finish('Stop all. No pending request.');
            last = '';
            sync();
        });
        const buttons = ctx.spec.screens[0].buttons;
        buttons.forEach(b => ui.onClick(b[0], () => { control.press(b[0]); loop.kick(); }));
        if (ctx.onTap) ctx.onTap((x,y) => {
            const i = Math.floor((x-46)/190);
            if (i>=0 && i<8 && x-46-i*190<174 && y>=186 && y<284) {
                control.press('SLOT' + (i+1));
                loop.kick();
            }
        });
        // The BMW parking overlay hides our canvas. Keep just the bounded
        // operation running until completion, cancellation or timeout.
        const timer = setInterval(() => {
            if (control.job) control.tick();
            if (!control.job && !ui.isVisible('MAIN')) sync();
        }, 100);
        ctx.app.on('shutdown', () => {
            closed = true;
            clearInterval(timer);
            control.stop();
            sync();
        });
        const loop = ctx.loop('MAIN', 3, () => {
            const model = snapshot(control);
            const busy = !!control.job;
            if (labels !== busy) {
                labels = busy;
                ui.text('LEARN', busy ? 'Cancel' : 'Learn');
                buttons.forEach(b => ui.enabled(b[0], !busy || b[0] === 'LEARN'));
            }
            const key = JSON.stringify(model);
            if (key === last) return;
            last = key;
            const cv = ctx.canvas(1600,520);
            draw(cv,model);
            return ui.image('MAIN_GFX',cv);
        });
        if (ctx.onLayout) ctx.onLayout(() => { last = ''; });
        sync();
    }
});
