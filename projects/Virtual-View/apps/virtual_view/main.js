'use strict';
const mgu = require('./kit/mgu');
const {Controller} = require('./model');
const {attach} = require('./vehicle');
const {draw, hit, snapshot} = require('./view');

function now() {
    const t = process.hrtime();
    return t[0] * 1000 + Math.floor(t[1] / 1e6);
}

mgu.run({
    async start(ctx) {
        const ui = ctx.ui, buttons = ctx.spec.screens[0].buttons;
        let suspended = false, closed = false, watching = false, last = '', bar = '';
        const car = attach(ctx, (channel, field, value) => control.update(channel, field, value));
        const control = new Controller({
            now, log:s => ctx.log.info(s), online:car.online, call:car.call,
            focused:() => !suspended && ui.isVisible('MAIN') && ui.hasFocus('MAIN')
        });
        function sync() {
            // The parking overlay hides MAIN. Keep subscriptions only for
            // the single bounded request that handed off to BMW.
            const need = !closed && !suspended && (ui.isVisible('MAIN') || !!control.job);
            if (watching === need) return;
            watching = need;
            if (need) car.start();
            else { car.stop(); control.data = {}; }
        }
        ui.onVisible((name, on) => {
            if (name !== 'MAIN') return;
            if (on) { last = ''; bar = ''; }
            sync();
        });
        ctx.onPanic(on => {
            suspended = on;
            if (on) control.finish('Request cancelled.');
            last = '';
            sync();
        });
        const timer = setInterval(() => {
            if (control.job) control.tick();
            sync();
        }, 100);
        ctx.app.on('shutdown', () => {
            closed = true;
            clearInterval(timer);
            control.stop();
            sync();
        });
        const loop = ctx.loop('MAIN', 4, () => {
            const model = snapshot(control);
            const mode = model.busy ? 'cancel' : model.blocked ? 'wait' : 'ready';
            if (bar !== mode) {
                bar = mode;
                buttons.forEach(([id,label],i) => {
                    ui.text(id,model.busy && !i ? 'Cancel' : label);
                    ui.enabled(id,model.busy ? !i : !model.blocked);
                });
            }
            const key = JSON.stringify(model);
            if (last === key) return;
            const cv = ctx.canvas(1600,520);
            draw(cv,model);
            last = key;
            return ui.image('MAIN_GFX',cv);
        });
        function choose(key) {
            if (!key) return;
            control.press(key);
            loop.kick();
        }
        buttons.forEach(([key],i) => ui.onClick(key, () => {
            if (bar === 'cancel') { if (!i && control.job) choose('CANCEL'); }
            else choose(key);
        }));
        if (ctx.onTap) ctx.onTap((x,y) => choose(hit(x,y,!!control.job)));
        if (ctx.onLayout) ctx.onLayout(() => { last = ''; });
        sync();
    }
});
