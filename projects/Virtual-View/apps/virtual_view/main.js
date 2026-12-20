'use strict';
// Pixel uploads use the app kit's upstream renderer protocol.
process.env.MGU_RENDERD_PROTO = 'upstream';
const {Preview} = require('./feed');
const {drawPicture} = require('./picture');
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
        const car = attach(ctx, (channel, field, value) => {
            if (preview.hasWork() && control.block()) preview.clear('Vehicle data interrupted');
            control.update(channel, field, value);
            if (preview.hasWork() && (control.block() || field === 'state')) preview.tick();
        });
        const control = new Controller({
            prefs: preferences(ctx.dataDir), now:now, log: s => ctx.log.info(s),
            focused: () => !suspended && ui.isVisible('MAIN') && ui.hasFocus('MAIN'),
            online:car.online, call:car.call
        });
        const preview = new Preview(control);
        function sync() {
            const need = !closed && !suspended && (ui.isVisible('MAIN') || control.job || preview.hasWork());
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
            if (on) { preview.back(); control.finish('Stop all. No pending request.'); }
            last = '';
            sync();
        });
        const buttons = ctx.spec.screens[0].buttons;
        buttons.forEach(b => ui.onClick(b[0], () => {
            if (preview.page || b[0]==='CAM') preview.press(b[0]);
            else control.press(b[0]);
            loop.kick();
        }));
        if (ctx.onTap) ctx.onTap((x,y) => {
            if (preview.page) return;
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
            if (preview.hasWork()) preview.tick();
            if (!control.job && !ui.isVisible('MAIN')) sync();
        }, 100);
        ctx.app.on('shutdown', () => {
            closed = true;
            clearInterval(timer);
            preview.back();
            control.stop();
            sync();
        });
        const cameraBar = {CAM:'Back', OPEN:'Open', PREV:'Manual', NEXT:'Test photo', ARM:'Clear'};
        const loop = ctx.loop('MAIN', 4, () => {
            const busy = !!control.job;
            const layout = preview.page ? 'camera' : busy ? 'busy' : 'main';
            if (labels !== layout) {
                labels = layout;
                buttons.forEach(b => {
                    const key=b[0], title=preview.page ? cameraBar[key] : busy && key==='LEARN' ? 'Cancel' : b[1];
                    ui.text(key,title || '-');
                    ui.enabled(key,preview.page ? !!title : (!busy || key==='LEARN'));
                    if(ui.visible) ui.visible(key,!!title);
                });
            }
            const model = preview.page ? preview.state() : snapshot(control);
            const key = layout + JSON.stringify(model,(k,v)=>k==='pic' ? !!v : v);
            if (key === last) return;
            last = key;
            const cv = ctx.canvas(1600,520);
            if (preview.page) drawPicture(cv,model,require('./kit/record'));
            else draw(cv,model);
            return ui.image('MAIN_GFX',cv);
        });
        if (ctx.onLayout) ctx.onLayout(() => { last = ''; });
        sync();
    }
});
