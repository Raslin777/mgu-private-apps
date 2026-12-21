'use strict';
process.env.MGU_RENDERD_PROTO = 'upstream';
const mgu = require('./kit/mgu');
const record = require('./kit/record');
const {Controller} = require('./model');
const {attach} = require('./vehicle');
const {draw, hit, snapshot} = require('./view');
const feed = require('./feed');

function now() {
    const t = process.hrtime();
    return t[0]*1000 + Math.floor(t[1]/1e6);
}

mgu.run({
    async start(ctx) {
        const ui = ctx.ui, buttons = ctx.spec.screens[0].buttons;
        let suspended = false, closed = false, watching = false, last = '', bar = '', loop, link;
        const car = attach(ctx,(channel,field,value) => control.update(channel,field,value));
        const focused = () => !closed && !suspended && ui.isVisible('MAIN') && ui.hasFocus('MAIN');
        const control = new Controller({
            now, focused, log:s=>ctx.log.info(s), online:car.online, call:car.call,
            receiverIssue:()=>link ? link.issue() : 'Receiver paused',
            open:(frame,failed,progress)=>link.open(frame,failed,progress),
            clear() {
                record.setImage(41,1,1,Buffer.alloc(4));
                last = '';
                if (loop) loop.kick();
            }
        });
        function sync() {
            if (!focused()) control.finish('');
            // Keep the authenticated connection while the selector is hidden.
            // Camera subscriptions and video remain scoped to the focused view.
            if (closed || suspended) {
                if (link) link.close();
                link=null;
            } else {
                if (!link) link=feed.createLink(now,s=>ctx.log.info('Virtual View: '+s));
                link.tick();
            }
            const need = focused() || control.releasing;
            if (watching === need) return;
            watching = need;
            if (need) car.start();
            else { car.stop(); control.data = {}; }
        }
        function visibility(name) {
            if (name !== 'MAIN') return;
            last = bar = '';
            sync();
            if (loop) loop.kick();
        }
        ui.onVisible(visibility);
        ui.onFocus(visibility);
        ctx.onPanic(on => { suspended = on; visibility('MAIN'); });
        const timer = setInterval(() => {
            if (control.job) control.tick();
            sync();
            if (closed && !control.releasing) clearInterval(timer);
        }, 75);
        ctx.app.on('shutdown', () => {
            closed = true;
            control.stop();
            sync();
        });
        loop = ctx.loop('MAIN', 6, () => {
            if (control.job) control.tick();
            const m = snapshot(control);
            const mode = m.busy ? (control.pic ? 'view' : 'opening')+m.selection : m.blocked ? 'wait' : 'ready';
            if (bar !== mode) {
                bar = mode;
                buttons.forEach(([id,label],i) => {
                    const close = m.busy && i+1===m.selection;
                    ui.text(id,close ? 'Close' : label);
                    ui.enabled(id,close || !!control.pic || (!m.busy && !m.blocked));
                });
            }
            const key = JSON.stringify(m);
            if (last === key) return;
            const cv = ctx.canvas(1600,520);
            draw(cv,m,control.pic,record);
            last = key;
            return ui.image('MAIN_GFX',cv);
        });
        function choose(key) {
            if (!key) return;
            control.press(key);
            loop.kick();
        }
        buttons.forEach(([key]) => ui.onClick(key,() => choose(key)));
        if (ctx.onTap) ctx.onTap((x,y) => choose(hit(x,y,!!control.job)));
        if (ctx.onLayout) ctx.onLayout(() => { last = ''; });
        sync();
    }
});
