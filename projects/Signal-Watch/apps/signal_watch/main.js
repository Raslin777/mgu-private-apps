'use strict';

const mgu = require('./kit/mgu');
const { readStatus, Watch } = require('./watch');
const { draw, drawRules, drawFilters } = require('./view');
const { Filters } = require('./filters');
const { Rules } = require('./oui');
const { HotspotScans } = require('./scan');

mgu.run({
    async start(ctx) {
        const filters = new Filters(ctx.dataDir);
        const watch = new Watch(filters);
        const rules = new Rules(ctx.dataDir);
        const ui = ctx.ui;
        const scans = new HotspotScans();
        let refreshable = false;
        function syncScans() {
            scans.setActive(refreshable && !watch.paused && !watch.suspended && !watch.issue &&
                !filters.page && !rules.page && ui.isVisible('MAIN') && !ui.isVisible('SETTINGS') &&
                ctx.settings.get('hotspotScan') !== 'off');
        }
        const keys = ['NEXT','PREV','WATCH','PAUSE','OUIS','FILTERS'];
        let lastLabels = [];
        let lastReport = '', reportedAt = 0;
        function report(model, now) {
            if (!ctx.log || !ctx.log.info) return;
            // Log aggregate state only. A successful poll does not imply a scan.
            const summary = 'Wi-Fi ' + model.mode + ' poll=' + model.interval + 's feed=' + model.feed +
                ' scan=' + (model.scanState || 'off') + ' rows=' + (model.rows.length-model.recent) + ' hidden=' + model.hidden +
                ' old=' + model.rows.filter(r=>r.stale).length + ' recent=' + model.recent;
            if (summary !== lastReport || now < reportedAt || now-reportedAt >= 60000) {
                ctx.log.info(summary + ' sameListSeconds=' + model.listSeconds);
                lastReport = summary;
                reportedAt = now;
            }
        }
        let due = 0, lastDraw = 0, generation = 0, redrawFirst = false;
        function config() {
            const threshold = ctx.settings.get('threshold');
            const interval = Number(ctx.settings.get('refresh'));
            const privacy = ctx.settings.get('privacy');
            return {
                prefixes: rules.list,
                interval: [3, 5, 10, 15, 30].indexOf(interval) >= 0 ? interval : 5,
                threshold: threshold === 'off' ? null : Number(threshold) || -65,
                maskNames: privacy === 'hide' || privacy === 'names',
                maskAddresses: privacy === 'hide' || privacy === 'addresses'
            };
        }

        function selectedPrefix() {
            const row = watch.selection();
            return row && (!row.name || ctx.settings.get('watchBy') !== 'name') ? row.prefix : null;
        }
        const loop = ctx.loop('MAIN', 3, async () => {
            const now = Date.now();
            if (filters.page) {
                if (lastDraw) return;
                const cv = ctx.canvas(1600,520);
                drawFilters(cv,filters,config(),press);
                lastDraw = now;
                return ui.image('MAIN_GFX',cv);
            }
            if (rules.page) {
                if (lastDraw) return;
                const cv = ctx.canvas(1600,520);
                drawRules(cv, rules, press);
                lastDraw = now;
                return ui.image('MAIN_GFX',cv);
            }
            if (now < lastDraw || due > now + 30000) due = 0;
            if (redrawFirst && watch.rows.length) {
                redrawFirst = false;
            } else if (!watch.paused && now >= due) {
                redrawFirst = false;
                const token = generation;
                const result = await readStatus();
                if (generation !== token || !ui.isVisible('MAIN')) return;
                watch.update(result, Date.now());
                refreshable = !!result.refreshable;
                syncScans();
                updateLabels();
                due = Date.now() + config().interval * 1000;
            } else if (lastDraw && now >= lastDraw && (watch.paused || now - lastDraw < 1000)) return;
            const cv = ctx.canvas(1600, 520);
            const model = watch.model(Date.now(), config());
            model.scanState = scans.state;
            model.cacheOnly = ctx.settings.get('hotspotScan') === 'off';
            report(model, Date.now());
            draw(cv, model, id => {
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
            if (filters.page || key === 'FILTERS') {
                if (rules.page) return;
                if (!filters.page) filters.open(watch.selection());
                else if (filters.press(key)) watch.applyFilters();
                generation++;
                redrawFirst = true;
                invalidate();
            } else if (rules.page || key === 'OUIS') {
                if (!rules.page) {
                    const row = watch.selection();
                    rules.open(row && row.prefix ? [row] : [],config().maskAddresses);
                } else rules.press(key);
                refresh();
            } else if (key === 'PAUSE') { watch.paused = !watch.paused; refresh(); }
            else if (key === 'WATCH' && selectedPrefix()) {
                const prefix = selectedPrefix();
                rules.open([watch.selection()],config().maskAddresses);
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
            syncScans();
            updateLabels();
        }
        function updateLabels() {
            const prefix = selectedPrefix();
            const action = prefix ? (rules.list.indexOf(prefix) >= 0 ? 'Remove OUI' : 'Watch OUI') :
                watch.watched ? 'Clear name' : watch.selection() ? 'Watch name' : '';
            const count = filters.page ? filters.options.length + filters.list.length : 0;
            const labels = filters.page ? [count>1?'Next':'',count>1?'Previous':'',
                count && !filters.error ? (filters.index<filters.options.length?'Hide':'Restore') : '',
                '','','Dashboard'] : {
                list: ['Next','Previous','Select','', 'Dashboard'],
                edit: ['Next digit','Previous','Save','Digit +','Cancel'],
                confirm: ['','','Remove','','Cancel']
            }[rules.page] || ['Next','Previous',action,watch.paused ? 'Resume' : 'Pause','OUI list',
                filters.list.length ? 'Hide / show ('+filters.list.length+')' : 'Hide / show'];
            keys.forEach((id,i) => {
                if (labels[i] === lastLabels[i]) return;
                if (ui.text) ui.text(id,labels[i] || '-');
                if (ui.enabled) ui.enabled(id,!!labels[i]);
            });
            lastLabels = labels;
        }
        keys.forEach(id => ui.onClick(id, () => press(id)));
        function redrawSettings() {
            // Apply preferences to the displayed snapshot, even during a slow feed
            // read. A settings event is not a new network snapshot.
            generation++;
            redrawFirst = true;
            rules.masked = config().maskAddresses;
            updateLabels();
            invalidate();
        }
        ui.onVisible((name,visible) => {
            if ((name === 'MAIN' && !visible) || (name === 'SETTINGS' && visible)) {
                generation++;
                refreshable = false;
                scans.setActive(false);
            }
            if ((name === 'MAIN' && visible) || (name === 'SETTINGS' && !visible)) {
                due = 0;
                redrawSettings();
            }
        });
        if (ui.onFocus) ui.onFocus((name,focused) => {
            if (name === 'MAIN' && focused) redrawSettings();
        });
        ctx.settings.onChange(key => {
            if (key === 'refresh') due = Math.min(due, Date.now()+config().interval*1000);
            if (key === 'hotspotScan') syncScans();
            redrawSettings();
        });
        if (ctx.onLayout) ctx.onLayout(invalidate);
    }
});
