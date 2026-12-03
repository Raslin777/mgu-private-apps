'use strict';
// DME Backup: reads the engine control unit's readable flash into a file on
// the head unit, and serves a temporary page to a phone on the car's Wi-Fi to
// download that file and to compare it with a stock file.
//
// Read only. The app sends memory reads to the engine control unit and
// nothing else (memread.js is the only module that talks to the car). The
// read is started and stopped on the car screen only, never from the phone.
const mgu = require('./kit/mgu');
const layout = require('./layout');
const MemoryReader = require('./memread').MemoryReader;
const Store = require('./store').Store;
const Backup = require('./backup').Backup;
const Comparer = require('./compare').Comparer;
const PhoneLink = require('./link').PhoneLink;
const draw = require('./view').draw;

const PAUSE_MS = { normal: 30, gentle: 250 };      // between two reads, so other apps' requests get through the relay
const DELETE_LABEL = 'Delete backup';
const CONFIRM_MS = 10000;

mgu.run({
    async start(ctx) {
        const reader = new MemoryReader(ctx.signals, ctx.log);
        const store = new Store(ctx.dataDir);
        // The car's speed, read only: the backup runs while the car stands still.
        let parked = { moving: () => false };
        try { parked = require('./kit/parked').watch(ctx, ctx.log); } catch (e) { ctx.log.warn('speed is not available: ' + e); }
        const backup = new Backup({
            reader: reader, store: store, log: ctx.log,
            moving: () => parked.moving(),
            gapMs: () => { const ms = PAUSE_MS[ctx.settings.get('pace')]; return ms === undefined ? PAUSE_MS.normal : ms; },
            startBlock: () => Number(ctx.settings.get('block')) || 0
        });
        let comparison = null, notice = '', confirmUntil = 0;

        const link = new PhoneLink({
            handlers: {
                state: () => Object.assign(backup.snapshot(), { comparison: comparison }),
                compare() {
                    const image = store.image();
                    if (!image || !backup.state.done) throw new Error('Nothing has been read yet, so there is nothing to compare with');
                    return new Comparer({ image: image, done: backup.state.done, complete: backup.state.complete, sha256: backup.state.sha256 });
                },
                compared(result) { comparison = result; },
                download() {
                    const file = backup.state.complete ? store.finished() : null;
                    return file ? { path: file, size: layout.IMAGE_SIZE, name: 'dme-backup-' + String(backup.state.sha256).slice(0, 8) + '.bin' } : null;
                }
            }
        });

        // The buttons say what a press does now. They are only sent to the screen when one changes.
        let shown = '';
        const labels = () => {
            const want = {
                BTN_START: backup.state.done && !backup.state.complete ? 'Carry on' : 'Start',
                BTN_PHONE: link.running ? 'Phone page off' : 'Phone page',
                BTN_DELETE: Date.now() < confirmUntil ? 'Press again to delete' : DELETE_LABEL
            };
            const key = JSON.stringify(want);
            if (key === shown) return Promise.resolve();
            shown = key;
            return Promise.all(Object.keys(want).map(id => ctx.ui.text(id, want[id]))).catch(() => {});
        };
        backup.onChange = () => { labels(); };
        link.onChange = () => { labels(); };
        const action = fn => async () => {
            try { await fn(); } catch (e) { notice = String(e && e.message || e); }
            return labels();
        };

        ctx.ui.onClick('BTN_START', action(() => {
            confirmUntil = 0;
            notice = '';
            if (!backup.start() && backup.state.complete) notice = 'The backup is complete. To read the control unit again, delete the backup first.';
        }));
        ctx.ui.onClick('BTN_STOP', action(() => { confirmUntil = 0; backup.stop(); }));
        // On: show the pairing code. Already on: switch the page off and forget the linked phone.
        ctx.ui.onClick('BTN_PHONE', action(async () => {
            confirmUntil = 0;
            notice = '';
            if (link.running) link.stop(); else await link.start();
        }));
        // Deleting takes two presses within ten seconds, and a stopped read.
        ctx.ui.onClick('BTN_DELETE', action(() => {
            if (backup.running) { confirmUntil = 0; notice = 'Stop the read before deleting the backup.'; return; }
            if (!backup.state.done) { confirmUntil = 0; notice = 'There is no backup on the head unit.'; return; }
            if (Date.now() >= confirmUntil) { confirmUntil = Date.now() + CONFIRM_MS; notice = 'Press Delete again within ten seconds to delete the backup from the head unit.'; return; }
            confirmUntil = 0;
            backup.remove();
            comparison = null;
            notice = 'The backup was deleted from the head unit.';
        }));

        let ended = false;
        const end = () => {
            if (ended) return;
            ended = true;
            backup.halt();
            link.stop();
            reader.stop();
        };
        ctx.app.on('shutdown', end);
        process.once('exit', end);

        await reader.start();
        await labels();
        ctx.loop('MAIN', 2, () => {
            if (confirmUntil && Date.now() >= confirmUntil) { confirmUntil = 0; notice = ''; labels(); }
            const cv = ctx.canvas(1600, 520);
            draw(cv, { backup: backup.snapshot(), link: link.info(), comparison: comparison, notice: notice });
            return ctx.ui.image('MAIN_GFX', cv);
        });
    }
});
