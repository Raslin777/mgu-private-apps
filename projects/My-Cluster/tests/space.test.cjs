'use strict';
// How much room there is (0.2.6): the head unit's free space (df) and My Cluster's own quota
// (quota), read from the head unit's commands; here their answers are made up, nothing is run.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { tempDir, removeDir } = require('./helpers.cjs');
const fakes = require('./fakes.cjs');
const { Space, parseDf, parseQuota, bytes } = require(path.join(fakes.APP, 'space'));
const { makeCore } = require(path.join(fakes.APP, 'core'));

const DF_BUSYBOX = 'Filesystem           1024-blocks    Used Available Capacity Mounted on\n/dev/mmcblk0p20        7935392   6210116   1315212  83% /var/opt\n';
const DF_WRAPPED = 'Filesystem     1K-blocks    Used Available Use% Mounted on\n/dev/mapper/very-long-volume-name-for-var-opt\n                 7935392 6210116   1315212  83% /var/opt\n';
const QUOTA = 'Disk quotas for user oap_1007 (uid 1007): \n     Filesystem  blocks   quota   limit   grace   files   quota   limit   grace\n/dev/mmcblk0p20   45120   51200   51200              83       0       0        \n';
const QUOTA_OVER = 'Disk quotas for user oap_1007 (uid 1007): \n     Filesystem  blocks   quota   limit   grace   files   quota   limit   grace\n/dev/mmcblk0p20   51200*  51200   51200   6days      90       0       0        \n';

test('df\'s answer, from busybox and from coreutils with a long device name', () => {
    assert.deepEqual(parseDf(DF_BUSYBOX), { total: 7935392 * 1024, used: 6210116 * 1024, free: 1315212 * 1024, mount: '/var/opt', device: '/dev/mmcblk0p20' });
    assert.equal(parseDf(DF_WRAPPED).free, 1315212 * 1024);
    assert.equal(parseDf(DF_WRAPPED).device, '/dev/mapper/very-long-volume-name-for-var-opt');
    assert.equal(parseDf('Filesystem 512-blocks Used Available Capacity Mounted on\n/dev/x 2000 1000 1000 50% /\n').free, 512000);
    assert.equal(parseDf(''), null);
    assert.equal(parseDf('df: /nowhere: No such file or directory\n'), null);
});

test('quota\'s answer for the app\'s own user', () => {
    assert.deepEqual(parseQuota(QUOTA, '/dev/mmcblk0p20'), { used: 45120 * 1024, limit: 51200 * 1024 });
    assert.deepEqual(parseQuota(QUOTA_OVER), { used: 51200 * 1024, limit: 51200 * 1024 }, 'over its limit: a star');
    assert.deepEqual(parseQuota('Disk quotas for user oap_1007 (uid 1007): none\n'), { used: null, limit: 0 });
    const wrapped = 'Disk quotas for user oap_1007 (uid 1007):\n     Filesystem  blocks   quota   limit   grace   files   quota   limit   grace\n/dev/mapper/very-long-name\n                  1000    0  20480      5   0   0\n';
    assert.deepEqual(parseQuota(wrapped), { used: 1000 * 1024, limit: 20480 * 1024 });
    // two filesystems: the data folder's
    const two = QUOTA + '/dev/other   10   0   0   1   0   0\n';
    assert.deepEqual(parseQuota(two, '/dev/other'), { used: 10240, limit: 0 });
    assert.equal(parseQuota('quota: Cannot open quotafile\n'), null);
    assert.equal(parseQuota(''), null);
});

test('sizes in words', () => {
    assert.equal(bytes(812 * 1024), '812 KB');
    assert.equal(bytes(23.44 * 1048576), '23.4 MB');
    assert.equal(bytes(1.25 * 1073741824), '1.3 GB');
    assert.equal(bytes(null), '?');
});

// Waits up to `ms` of real time (the app asks again 2 s after a change).
function waitFor(fn, what, ms) {
    return new Promise((resolve, reject) => {
        const from = Date.now();
        const look = () => (fn() ? resolve() : Date.now() - from > ms ? reject(new Error('never happened: ' + what)) : setTimeout(look, 20));
        look();
    });
}

function answers(map) {
    const asked = [];
    const run = (cmd, args, cb) => {
        asked.push(cmd + ' ' + args.join(' '));
        const a = map[cmd + ' ' + args.join(' ')] || map[cmd];
        if (!a) { const e = new Error('spawn ' + cmd + ' ENOENT'); e.code = 'ENOENT'; return setImmediate(() => cb(e, '')); }
        return setImmediate(() => cb(a.err || null, a.out || ''));
    };
    return { run, asked };
}

function data(t) {
    const dir = tempDir('space');
    t.after(() => removeDir(dir));
    fs.mkdirSync(path.join(dir, 'themes', 'one'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'themes', 'one', 'pictures.wad'), Buffer.alloc(300 * 1024));
    fs.writeFileSync(path.join(dir, 'settings.json'), Buffer.alloc(1024));
    return dir;
}

test('what the Status page and Settings say when both commands answer', async t => {
    const dir = data(t);
    const lines = [];
    const a = answers({ df: { out: DF_BUSYBOX }, quota: { out: QUOTA } });
    const space = new Space({ dataDir: dir, themesDir: path.join(dir, 'themes'), log: fakes.logTo(lines), run: a.run });
    assert.match(space.line(), /^Head unit: asking… {2}·  My Cluster: asking…/);
    await new Promise(r => space.refresh(true, r));
    assert.deepEqual(a.asked, ['df -Pk ' + dir, 'quota -v -w']);
    assert.equal(space.line(), 'Head unit: 1.3 GB free of 7.6 GB  ·  My Cluster: 44.1 MB used of 50.0 MB allowed, 5.9 MB left  ·  data folder 301 KB, themes 300 KB');
    assert.equal(space.short(), 'My Cluster 5.9 MB left of 50.0 MB · head unit 1.3 GB free');
    assert.equal(space.room(), (51200 - 45120) * 1024, 'the smaller: the quota\'s rest');
    assert.deepEqual(lines, ['info space: ' + space.line()]);
    // asked again at most every 30 s, unless forced
    await new Promise(r => space.refresh(false, r));
    assert.equal(a.asked.length, 2);
});

test('a head unit without quota, or without either command: what is known is said, the rest plainly not', async t => {
    const dir = data(t);
    const lines = [];
    const a = answers({ df: { out: DF_BUSYBOX } });
    const space = new Space({ dataDir: dir, themesDir: path.join(dir, 'themes'), log: fakes.logTo(lines), run: a.run });
    await new Promise(r => space.refresh(true, r));
    assert.deepEqual(a.asked, ['df -Pk ' + dir, 'quota -v -w'], 'no quota command: not asked twice');
    assert.equal(space.line(), 'Head unit: 1.3 GB free of 7.6 GB  ·  My Cluster: its limit is not shown on this head unit  ·  data folder 301 KB, themes 300 KB');
    assert.equal(space.short(), 'My Cluster uses 301 KB · head unit 1.3 GB free');
    assert.equal(space.room(), 1315212 * 1024);
    assert.ok(lines.includes('info space: quota: ENOENT'));

    const none = new Space({ dataDir: dir, themesDir: path.join(dir, 'themes'), log: fakes.quiet, run: answers({}).run });
    await new Promise(r => none.refresh(true, r));
    assert.equal(none.line(), 'Head unit: free space not shown on this head unit  ·  My Cluster: its limit is not shown on this head unit  ·  data folder 301 KB, themes 300 KB');
    assert.equal(none.short(), 'My Cluster uses 301 KB');
    assert.equal(none.room(), null);
});

test('an older quota that does not know -w is asked without it; no limit set is said so', async t => {
    const dir = data(t);
    const usage = Object.assign(new Error('Command failed: quota -v -w'), { code: 1 });
    const a = answers({ df: { out: DF_BUSYBOX }, 'quota -v -w': { err: usage, out: '' }, 'quota -v': { out: 'Disk quotas for user oap_1007 (uid 1007): none\n' } });
    const space = new Space({ dataDir: dir, themesDir: path.join(dir, 'themes'), log: fakes.quiet, run: a.run });
    await new Promise(r => space.refresh(true, r));
    assert.deepEqual(a.asked.slice(1), ['quota -v -w', 'quota -v']);
    assert.match(space.line(), /My Cluster: no limit set/);
    // over its limit, quota says so with exit code 1: its numbers still count
    const over = new Space({ dataDir: dir, themesDir: path.join(dir, 'themes'), log: fakes.quiet, run: answers({ df: { out: DF_BUSYBOX }, quota: { out: QUOTA_OVER, err: Object.assign(new Error('exit 1'), { code: 1 }) } }).run });
    await new Promise(r => over.refresh(true, r));
    assert.match(over.line(), /My Cluster: 50\.0 MB used of 50\.0 MB allowed, 0 KB left/);
    assert.equal(over.room(), 0);
});

test('the app asks a little after the start, again after a theme came or went, and the page hears it', async t => {
    const dir = tempDir('space-core');
    const lines = [];
    const a = answers({ df: { out: DF_BUSYBOX }, quota: { out: QUOTA } });
    const core = makeCore(
        { settings: fakes.settings(), log: fakes.logTo(lines), spec: { version: '0.2.6' }, dataDir: dir, signals: {} },
        { startVehicle: () => fakes.vehicle(), client: fakes.client(), carOffset: () => null, get: () => { throw new Error('a test reached for the network'); },
            lease: () => null, settleMs: 0, now: () => 1000000, pageOptions: { port: 0, addresses: () => ['127.0.0.1'] }, spaceRun: a.run, spaceAfterMs: 0, packAfterMs: 3600000 }
    );
    t.after(() => { core.stop(); removeDir(dir); });
    const heard = [];
    core.onChange(what => heard.push(what));
    await waitFor(() => heard.includes('space'), 'the first answer', 2000);
    assert.match(core.space.line(), /^Head unit: 1\.3 GB free of 7\.6 GB {2}·  My Cluster: 44\.1 MB used of 50\.0 MB allowed/);
    assert.ok(lines.some(l => /^info space: Head unit: 1\.3 GB free/.test(l)));
    // a theme sent: counted at once, asked again in a moment
    const sent = fakes.themePackage({ id: 'sent-one' });
    const receiver = core.themePage.handlers.receive('t.idv7pkg', sent.length);
    heard.length = 0;
    receiver.write(sent);
    await receiver.end();
    assert.ok(heard.includes('themes'));
    assert.ok(core.space.themes > 0, 'counted at once');
    await waitFor(() => heard.includes('space'), 'the answer after the theme came', 5000);
    assert.equal(a.asked.filter(x => x === 'quota -v -w').length, 2);
});
