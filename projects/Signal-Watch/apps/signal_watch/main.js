'use strict';

const mgu = require('./kit/mgu');
const { readStatus, Watch } = require('./watch');
const { draw, drawRules } = require('./view');
const { Rules } = require('./oui');

mgu.run({
    async start(ctx) {
        const watch = new Watch();
        const rules = new Rules(ctx.dataDir);
        const ui = ctx.ui;
        const keys = ['NEXT','PREV','WATCH','PAUSE','OUIS'];
        let lastLabels = [];
        let due = 0, lastDraw = 0, generation = 0;
        function config() {
            const threshold = ctx.settings.get('threshold');
            const interval = Number(ctx.settings.get('refresh'));
            return {
                prefixes: rules.list,
                interval: [3, 5, 10, 15, 30].indexOf(interval) >= 0 ? interval : 5,
                threshold: threshold === 'off' ? null : Number(threshold) || -65,
                mask: ctx.settings.get('privacy') === 'hide'
            };
        }

        function selectedPrefix() {
            const row = watch.selection();
            return row && (!row.name || ctx.settings.get('watchBy') !== 'name') ? row.prefix : null;
        }
        const loop = ctx.loop('MAIN', 3, async () => {
            const now = Date.now();
            if (rules.page) {
                if (lastDraw) return;
                const cv = ctx.canvas(1600,520);
                drawRules(cv, rules, press);
                lastDraw = now;
                return ui.image('MAIN_GFX',cv);
            }
            if (now < lastDraw || due > now + 30000) due = 0;
            if (!watch.paused && now >= due) {
                const token = generation;
                const result = await readStatus();
                if (generation !== token || !ui.isVisible('MAIN')) return;
                watch.update(result, now);
                updateLabels();
                due = now + config().interval * 1000;
            } else if (lastDraw && now >= lastDraw && (watch.paused || now - lastDraw < 1000)) return;
            const cv = ctx.canvas(1600, 520);
            draw(cv, watch.model(now, config()), id => {
                const row = watch.rows.find(r => watch.history.get(r.key).id === id);
                if (row) { watch.selected = row.key; updateLabels(); invalidate(); }
            });
            lastDraw = now;
            return ui.image('MAIN_GFX', cv);
        });
        function invalidate() {
            lastDraw = 0;
            loop.kick();
        }
        function refresh() {
            generation++;
            due = 0;
            invalidate();
        }
        function press(key) {
            if (rules.page || key === 'OUIS') {
                if (!rules.page) {
                    const row = watch.selection();
                    rules.open(row && row.prefix ? [row] : [],config().mask);
                } else rules.press(key);
                refresh();
            } else if (key === 'PAUSE') { watch.paused = !watch.paused; refresh(); }
            else if (key === 'WATCH' && selectedPrefix()) {
                const prefix = selectedPrefix();
                rules.open([watch.selection()],config().mask);
                if (rules.list.indexOf(prefix) >= 0) {
                    rules.remove = prefix;
                    rules.page = 'confirm';
                } else {
                    rules.add(prefix);
                    if (rules.list.indexOf(prefix) >= 0) rules.page = '';
                }
                refresh();
            }
            else if (key === 'WATCH') { watch.toggle(); invalidate(); }
            else { watch.move(key === 'NEXT' ? 1 : -1); invalidate(); }
            updateLabels();
        }
        function updateLabels() {
            const prefix = selectedPrefix();
            const action = prefix ? (rules.list.indexOf(prefix) >= 0 ? 'Remove OUI' : 'Watch OUI') :
                watch.watched ? 'Clear name' : watch.selection() ? 'Watch name' : '';
            const labels = {
                list: ['Next','Previous','Select','', 'Dashboard'],
                edit: ['Next digit','Previous','Save','Digit +','Cancel'],
                confirm: ['','','Remove','','Cancel']
            }[rules.page] || ['Next','Previous',action,watch.paused ? 'Resume' : 'Pause','OUI list'];
            keys.forEach((id,i) => {
                if (labels[i] === lastLabels[i]) return;
                if (ui.text) ui.text(id,labels[i] || '-');
                if (ui.enabled) ui.enabled(id,!!labels[i]);
            });
            lastLabels = labels;
        }
        keys.forEach(id => ui.onClick(id, () => press(id)));
        ui.onVisible(name => { if (name === 'MAIN') refresh(); });
        ctx.settings.onChange(() => { rules.masked = config().mask; updateLabels(); refresh(); });
        if (ctx.onLayout) ctx.onLayout(invalidate);
    }
});
