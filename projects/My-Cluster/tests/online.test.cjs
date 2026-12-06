'use strict';
// Themes online: the libraries the app knows, the check of a catalog, a theme fetched and
// installed, several libraries read together. No test here reaches a network: every request is
// answered from memory (tests/fakes.cjs network), and net.js is only asked what it refuses.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { tempDir, removeDir } = require('./helpers.cjs');
const fakes = require('./fakes.cjs');
const sources = require(path.join(fakes.APP, 'sources'));
const store = require(path.join(fakes.APP, 'store'));
const { Online, LIBRARIES_FILE } = require(path.join(fakes.APP, 'online'));
const { ThemeLibrary } = require(path.join(fakes.APP, 'usb_themes'));
const net = require(path.join(fakes.APP, 'net'));
const SHADERS = require(path.join(fakes.APP, 'shaders'));
const index = require(path.join(fakes.APP, 'themes_index'));

const RAW = 'https://raw.githubusercontent.com/';
const LEASE = { dns: ['10.0.0.1'], interface: 'wlan0' };

// The three kinds of source with keys made for the test: the library, one a driver added, idv7lol.com.
function kinds() {
    const lib = fakes.signer();
    const site = fakes.signer();
    return {
        lib: lib, site: site,
        library: Object.assign(sources.librarySource(), { keys: [lib.publicKey] }),
        added: sources.githubSource('someone/their-themes'),
        idv7lol: Object.assign(sources.idv7lolSource(), { keys: [site.publicKey] })
    };
}

// An Online on stand-ins: its own data folder, the stand-in network, parked, with internet.
function setup(t, o) {
    const opts = o || {};
    const dir = tempDir('online');
    t.after(() => removeDir(dir));
    const k = opts.kinds || kinds();
    const web = fakes.network(opts.files || {});
    const lines = [];
    const state = { moving: false, lease: LEASE, on: true, installed: [] };
    const library = new ThemeLibrary({ dataDir: dir, log: fakes.quiet });
    const online = new Online({
        dataDir: dir, library: library, log: fakes.logTo(lines), appVersion: '0.2.34', userAgent: 'My-Cluster/test (from idv7lol 0.2.34)',
        shaders: SHADERS, fonts: index.fonts.length ? index.fonts : ['sans'], get: web.get, lease: () => state.lease, moving: () => state.moving,
        bundled: index.themes.map(th => th.id), enabled: () => state.on, onInstalled: meta => state.installed.push(meta),
        sources: opts.real ? undefined : added => [k.library].concat(added.map(repo => sources.githubSource(repo)), opts.withAdded ? [k.added] : [], [k.idv7lol])
    });
    const settle = () => fakes.until(() => !online.busy && web.open === 0, 'the libraries to be done');
    return { dir: dir, k: k, web: web, lines: lines, state: state, library: library, online: online, settle: settle };
}

test('the sources: the library on GitHub, what a driver added, idv7lol.com, each with its own state', () => {
    const all = sources.allSources(['someone/their-themes']);
    assert.deepEqual(all.map(s => s.id), ['library', 'gh:someone/their-themes', 'idv7lol']);
    const lib = all[0], added = all[1], site = all[2];
    assert.equal(lib.host, 'raw.githubusercontent.com');
    assert.equal(lib.base, RAW + sources.LIBRARY_REPO + '/HEAD/');
    assert.equal(lib.signed, true);
    assert.equal(lib.added, false);
    assert.equal(added.base, RAW + 'someone/their-themes/HEAD/');
    assert.equal(added.signed, false, 'nobody signs a library a driver added');
    assert.equal(added.added, true);
    assert.deepEqual(added.keys, []);
    assert.equal(site.base, 'https://www.idv7lol.com/car/v1/');
    assert.equal(site.host, 'www.idv7lol.com');
    assert.equal(site.signed, true);
    assert.equal(site.keys.length, 2, 'idv7lol\'s own two keys');
    assert.equal(site.stateFile, 'store.json');
    assert.equal(new Set(all.map(s => s.stateFile)).size, 3);
    assert.ok(all.every(s => /^[a-z0-9.-]+\.json$/.test(s.stateFile)), 'a plain file name in the data folder');
    assert.equal(site.phone, 'https://www.idv7lol.com/car/#');
    assert.equal(lib.phone, '');
    // the library itself is not added a second time, in any spelling
    assert.equal(sources.allSources([sources.LIBRARY_REPO.toUpperCase()]).length, 2);
});

test('a repository is named as owner/repository, or by its address on github.com, and nothing else', () => {
    assert.equal(sources.parseRepo('someone/their-themes'), 'someone/their-themes');
    assert.equal(sources.parseRepo('  https://github.com/Some-One/Their.Themes.git  '), 'Some-One/Their.Themes');
    assert.equal(sources.parseRepo('github.com/a/b/'), 'a/b');
    for (const bad of ['', 'nothing', 'a/b/c', '/b', 'a/', '-a/b', 'a-/b', 'a--b/c', 'a b/c', 'a/..', 'a/.', 'a/b?x=1', 'a/b#c', 'https://example.com/a/b',
        'a/' + 'x'.repeat(101), 'x'.repeat(40) + '/b', '../../etc/passwd', 'a\\b/c', 'a/b%2f..'])
        assert.equal(sources.parseRepo(bad), null, JSON.stringify(bad));
    assert.equal(sources.parseRepo(undefined), null);
});

test('a signed library: only a catalog its key signed is read', () => {
    const k = kinds();
    const bytes = fakes.themePackage({ id: 'one' });
    const items = [fakes.catalogItem(bytes, { id: 'one', name: 'One' })];
    const good = store.readCatalog(fakes.catalogFile(items, { sign: k.lib.sign, seq: 7 }), k.library);
    assert.equal(good.seq, 7);
    assert.deepEqual(good.themes.map(x => [x.id, x.name, x.size, x.sha256, x.url]), [['one', 'One', bytes.length, fakes.sha256(bytes), k.library.base + 'themes/one.idv7pkg']]);
    assert.equal(good.themes[0].theme.preview.length, 2, 'the sketch the page draws');
    assert.throws(() => store.readCatalog(fakes.catalogFile(items), k.library), /has no signature/);
    assert.throws(() => store.readCatalog(fakes.catalogFile(items, { sign: k.site.sign }), k.library), /not signed by the My Cluster library/);
    assert.throws(() => store.readCatalog(fakes.catalogFile(items, { sign: k.lib.sign }), k.idv7lol), /not signed by idv7lol/);
    // signed, then changed
    const env = JSON.parse(fakes.catalogFile(items, { sign: k.lib.sign }).toString());
    env.body = env.body.replace('"One"', '"Two"');
    assert.throws(() => store.readCatalog(Buffer.from(JSON.stringify(env)), k.library), /not signed/);
    // with no key at all (the library before it is set up) nothing is taken
    assert.throws(() => store.readCatalog(fakes.catalogFile(items, { sign: k.lib.sign }), Object.assign({}, k.library, { keys: [] })), /not signed/);
    assert.throws(() => store.readCatalog(Buffer.from('not json'), k.library), /not JSON/);
    assert.throws(() => store.readCatalog(fakes.catalogFile(items, { sign: k.lib.sign, more: { v: 2 } }), k.library), /unknown catalog format/);
    assert.throws(() => store.readCatalog(fakes.catalogFile(items, { sign: k.lib.sign, seq: -1 }), k.library), /has no number/);
});

test('the library as it comes with the app: its own key reads the list the library signed, and nothing else passes for it', () => {
    const real = sources.librarySource();
    assert.equal(real.repo, 'Raslin777/Cluster-Github-Themes');
    assert.deepEqual(real.keys, require(path.join(fakes.APP, 'library_keys')));
    assert.equal(real.keys.length, 1);
    real.keys.forEach(pem => assert.match(pem, /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+-----END PUBLIC KEY-----\n$/));
    // the list as the library published it on 2026-12-06, signed on GitHub with the library's key
    const listed = fs.readFileSync(path.join(__dirname, 'fixtures', 'library-catalog-2026-12-06.json'));
    const read = store.readCatalog(listed, real);
    assert.deepEqual(read.themes.map(x => x.id), ['g12-arrowhead-serif', 'g12-chicane']);
    read.themes.forEach(x => assert.equal(x.url, RAW + 'Raslin777/Cluster-Github-Themes/HEAD/themes/' + x.id + '.idv7pkg'));
    // the same list with one letter changed, without its signature, or signed by anybody else
    const env = JSON.parse(listed.toString('utf8'));
    assert.throws(() => store.readCatalog(Buffer.from(JSON.stringify({ sig: env.sig, body: env.body.replace('Chicane', 'Chicana') })), real), /not signed by the My Cluster library/);
    assert.throws(() => store.readCatalog(Buffer.from(JSON.stringify({ body: env.body })), real), /has no signature/);
    const k = kinds();
    const items = [fakes.catalogItem(fakes.themePackage({ id: 'one' }), { id: 'one' })];
    assert.throws(() => store.readCatalog(fakes.catalogFile(items), real), /has no signature/);
    assert.throws(() => store.readCatalog(fakes.catalogFile(items, { sign: k.lib.sign }), real), /not signed by the My Cluster library/);
    assert.throws(() => store.readCatalog(fakes.catalogFile(items, { sign: k.site.sign }), real), /not signed by the My Cluster library/);
    // idv7lol's keys do not pass for the library, nor the library's for idv7lol.com
    assert.throws(() => store.readCatalog(listed, sources.idv7lolSource()), /not signed by idv7lol/);
    // no private key is among the app's files
    for (const file of fs.readdirSync(fakes.APP).filter(f => /\.(js|json)$/.test(f)))
        assert.doesNotMatch(fs.readFileSync(path.join(fakes.APP, file), 'utf8'), /PRIVATE KEY/, file);
});

test('a library a driver added needs no signature, and is read with the same care', () => {
    const k = kinds();
    const bytes = fakes.themePackage({ id: 'theirs' });
    const cat = store.readCatalog(fakes.catalogFile([fakes.catalogItem(bytes, { id: 'theirs' })], { seq: undefined, more: { seq: 'x' } }), k.added);
    assert.equal(cat.themes.length, 1);
    assert.equal(cat.themes[0].url, RAW + 'someone/their-themes/HEAD/themes/theirs.idv7pkg');
    assert.throws(() => store.readCatalog(Buffer.from('{}'), k.added), /has no body/);
});

test('what a catalog names is fetched only from the library itself', () => {
    const k = kinds();
    const bytes = fakes.themePackage({ id: 'x' });
    const item = more => Object.assign(fakes.catalogItem(bytes, { id: 'x' }), more);
    const ok = (raw, src) => store.cleanItem(raw, src);
    // a path: one file of the library's themes folder
    assert.ok(ok(item({}), k.added));
    for (const p of ['../x.idv7pkg', 'themes/../x.idv7pkg', 'themes/a/b.idv7pkg', '/themes/x.idv7pkg', 'themes/x.zip', 'themes/.idv7pkg', 'themes/x.idv7pkg?y', 'https://evil.example/x.idv7pkg', 'themes/..idv7pkg/../x.idv7pkg'])
        assert.equal(ok(item({ path: p }), k.added), null, p);
    // a whole address: on the library's host, and for a repository inside that repository
    const whole = url => { const raw = item({ url: url }); delete raw.path; return raw; };
    assert.ok(ok(whole(RAW + 'someone/their-themes/main/themes/x.idv7pkg'), k.added));
    for (const url of [RAW + 'someone-else/other/main/x.idv7pkg', RAW + 'someone/their-themes/../../other/repo/x.idv7pkg', 'http://raw.githubusercontent.com/someone/their-themes/x.idv7pkg',
        'https://raw.githubusercontent.com:8443/someone/their-themes/x.idv7pkg', 'https://user:pw@raw.githubusercontent.com/someone/their-themes/x.idv7pkg',
        'https://evil.example/someone/their-themes/x.idv7pkg', 'https://raw.githubusercontent.com.evil.example/someone/their-themes/x.idv7pkg', 'file:///etc/passwd', 'nonsense'])
        assert.equal(ok(whole(url), k.added), null, url);
    // idv7lol.com names whole addresses on its own host, and has no paths
    assert.ok(ok(whole('https://www.idv7lol.com/car/v1/themes/x.idv7pkg'), k.idv7lol));
    assert.equal(ok(whole('https://idv7lol.com/car/v1/themes/x.idv7pkg'), k.idv7lol), null, 'another host name');
    assert.equal(ok(item({}), k.idv7lol), null, 'a path means nothing there');
    // and the rest of an entry
    assert.equal(ok(item({ id: 'Bad Id' }), k.added), null);
    assert.equal(ok(item({ sha256: 'abc' }), k.added), null);
    assert.equal(ok(item({ size: 0 }), k.added), null);
    assert.equal(ok(item({ size: store.LIMITS.packageBytes + 1 }), k.added), null);
    const odd = ok(item({ name: 'N'.repeat(200), background: 'url(x)', colors: { accent: 'red', 'ok-1': '#102030', 'Bad Key': '#102030' }, preview: [['r', 0, 0, 10, 10, 0, '#fff'], ['x'], 'text'] }), k.added);
    assert.equal(odd.name.length, 60);
    assert.equal(odd.theme.background, '#000000');
    assert.deepEqual(odd.theme.palettes.store.colors, { 'ok-1': '#102030' });
    assert.deepEqual(odd.theme.preview, []);
});

test('nothing is asked while online themes are off, the car moves or there is no internet', async t => {
    const s = setup(t);
    s.state.on = false;
    assert.equal(s.online.look(true), false);
    s.state.on = true;
    s.state.moving = true;
    assert.equal(s.online.look(true), false);
    assert.match(s.online.blocked(), /only while the car is parked/);
    s.state.moving = false;
    s.state.lease = null;
    assert.equal(s.online.look(true), false);
    assert.match(s.online.blocked(), /No internet/);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(s.web.asked, []);
});

test('every library is asked for its catalog, one request at a time, each only on its own host', async t => {
    const k = kinds();
    const a = fakes.themePackage({ id: 'from-library', name: 'From the library' });
    const b = fakes.themePackage({ id: 'from-theirs', name: 'From theirs' });
    const c = fakes.themePackage({ id: 'from-site', name: 'From the site' });
    const files = {};
    files[k.library.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(a, { id: 'from-library', name: 'From the library' })], { sign: k.lib.sign });
    files[k.added.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(b, { id: 'from-theirs', name: 'From theirs' })]);
    files[k.idv7lol.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(c, { id: 'from-site', name: 'From the site', url: 'https://www.idv7lol.com/car/v1/t/from-site.idv7pkg' })], { sign: k.site.sign });
    const s = setup(t, { kinds: k, files: files, withAdded: true });
    assert.equal(s.online.look(true), true);
    assert.equal(s.online.busy, true);
    await s.settle();
    assert.equal(s.web.most, 1, 'never two requests at once');
    assert.deepEqual(s.web.asked.map(r => r.url), [k.library.base + 'catalog.json', k.added.base + 'catalog.json', k.idv7lol.base + 'catalog.json',
        k.idv7lol.base + 'inbox/' + JSON.parse(fs.readFileSync(path.join(s.dir, 'store.json'), 'utf8')).code]);
    assert.deepEqual(s.web.asked.map(r => r.hosts), [['raw.githubusercontent.com'], ['raw.githubusercontent.com'], ['www.idv7lol.com'], ['www.idv7lol.com']]);
    assert.ok(s.web.asked.every(r => r.maxBytes > 0 && r.maxBytes <= store.LIMITS.catalogBytes));
    assert.ok(s.web.asked.every(r => r.userAgent === 'My-Cluster/test (from idv7lol 0.2.34)'), 'it says what it is: not idv7lol\'s own app');
    assert.ok(s.web.asked.every(r => r.dns[0] === '10.0.0.1'), 'names are looked up through the uplink');
    assert.ok(s.web.asked.every(r => !/[?&]/.test(r.url)), 'nothing about the car goes along');
    // the themes on offer, in the order of the libraries
    assert.deepEqual(s.online.entries().map(e => [e.source.id, e.item.name, e.status]), [
        ['library', 'From the library', ''], ['gh:someone/their-themes', 'From theirs', ''], ['idv7lol', 'From the site', '']]);
    assert.deepEqual(s.online.summary().map(x => [x.name, x.added, x.signed, x.loaded, x.count, x.error]), [
        ['My Cluster library', false, true, true, 1, ''], ['someone/their-themes', true, false, true, 1, ''], ['idv7lol.com', false, true, true, 1, '']]);
    // asked again at once, nothing goes out: the catalogs are fresh
    s.web.asked.length = 0;
    assert.equal(s.online.look(false), false);
    assert.deepEqual(s.web.asked, []);
});

test('a library that cannot be read says why and does not hold up the others', async t => {
    const k = kinds();
    const c = fakes.themePackage({ id: 'from-site' });
    const files = {};
    files[k.added.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(c, { id: 'x' })], { sign: k.site.sign });   // (signed by somebody: not looked at)
    files[k.idv7lol.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(c, { id: 'from-site', url: 'https://www.idv7lol.com/car/v1/t/a.idv7pkg' })]);   // not signed
    const s = setup(t, { kinds: k, files: files, withAdded: true });
    s.online.look(true);
    await s.settle();
    const sum = s.online.summary();
    assert.match(sum[0].error, /The catalog did not load: HTTP 404/);
    assert.equal(sum[1].error, '');
    assert.equal(sum[1].count, 1);
    assert.match(sum[2].error, /The catalog was refused: the catalog has no signature/);
    assert.equal(sum[2].loaded, false);
    assert.match(s.online.firstError(), /^My Cluster library: The catalog did not load/);
    assert.deepEqual(s.online.entries().map(e => e.source.id), ['gh:someone/their-themes']);
    assert.ok(s.lines.some(l => /^warn online: idv7lol\.com: The catalog was refused/.test(l)), s.lines.join('\n'));
});

test('a signed catalog older than the last one seen is refused, also after a restart', async t => {
    const k = kinds();
    const bytes = fakes.themePackage({ id: 'one' });
    const files = {};
    const url = k.library.base + 'catalog.json';
    files[url] = fakes.catalogFile([fakes.catalogItem(bytes, { id: 'one' })], { sign: k.lib.sign, seq: 20 });
    const s = setup(t, { kinds: k, files: files });
    s.online.look(true);
    await s.settle();
    assert.equal(s.online.summary()[0].count, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, 'store-library.json'), 'utf8')).seq, 20);
    files[url] = fakes.catalogFile([], { sign: k.lib.sign, seq: 19 });
    const again = new Online(Object.assign({}, s.online.opts));
    again.look(true);
    await fakes.until(() => !again.busy, 'the second look');
    assert.match(again.summary()[0].error, /older than the last one seen/);
});

test('a theme is fetched, checked against the catalog and as a package, saved, and off the list of offers', async t => {
    const k = kinds();
    const bytes = fakes.themePackage({ id: 'wanted', name: 'Wanted' });
    const files = {};
    files[k.library.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(bytes, { id: 'wanted', name: 'Wanted' })], { sign: k.lib.sign });
    files[k.library.base + 'themes/wanted.idv7pkg'] = bytes;
    const s = setup(t, { kinds: k, files: files });
    s.online.look(true);
    await s.settle();
    const entry = s.online.entries()[0];
    assert.equal(entry.key, 'library/wanted');
    const got = await new Promise(resolve => s.online.install(entry, (err, meta) => resolve({ err: err, meta: meta })));
    assert.equal(got.err, null);
    assert.equal(got.meta.key, 'usb:wanted');
    assert.equal(s.online.note, 'Installed Wanted.');
    const meta = JSON.parse(fs.readFileSync(path.join(s.dir, 'themes', 'wanted', 'meta.json'), 'utf8'));
    assert.equal(meta.source, 'library');
    assert.equal(meta.hash, fakes.sha256(bytes));
    assert.deepEqual(s.state.installed.map(m => m.key), ['usb:wanted']);
    assert.deepEqual(s.online.entries(), [], 'in the car: no longer on offer');
    const asked = s.web.asked[s.web.asked.length - 1];
    assert.equal(asked.url, k.library.base + 'themes/wanted.idv7pkg');
    assert.equal(asked.maxBytes, bytes.length, 'not a byte more than the catalog says');
});

test('a file that is not the one the catalog names, or not a theme this app can draw, is not installed', async t => {
    const k = kinds();
    const good = fakes.themePackage({ id: 'good' });
    const other = fakes.themePackage({ id: 'other-theme' });
    const newer = fakes.themePackage({ id: 'newer', minAppVersion: '9.0.0' });
    const junk = Buffer.from('not a package, but of the size and hash the catalog says');
    const files = {};
    files[k.added.base + 'catalog.json'] = fakes.catalogFile([
        fakes.catalogItem(good, { id: 'swapped' }), fakes.catalogItem(other, { id: 'renamed' }), fakes.catalogItem(newer, { id: 'newer' }),
        fakes.catalogItem(junk, { id: 'junk' }), fakes.catalogItem(good, { id: 'missing' })]);
    files[k.added.base + 'themes/swapped.idv7pkg'] = Buffer.concat([good.slice(0, good.length - 1), Buffer.from([good[good.length - 1] ^ 1])]);
    files[k.added.base + 'themes/renamed.idv7pkg'] = other;
    files[k.added.base + 'themes/newer.idv7pkg'] = newer;
    files[k.added.base + 'themes/junk.idv7pkg'] = junk;
    const s = setup(t, { kinds: k, files: files, withAdded: true });
    s.online.look(true);
    await s.settle();
    const install = id => new Promise(resolve => {
        const entry = s.online.entries().filter(e => e.item.id === id)[0];
        s.online.install(entry, err => resolve({ err: err, said: entry.store.error }));
    });
    assert.match((await install('swapped')).said, /was not installed: it is not the file the catalog names/);
    assert.match((await install('renamed')).said, /was not installed: it is another theme/);
    assert.match((await install('newer')).said, /was not installed: .*needs idv7lol 9\.0\.0 or newer/);
    assert.match((await install('junk')).said, /was not installed: not a theme package/);
    assert.match((await install('missing')).said, /was not installed: HTTP 404/);
    assert.equal(s.library.list().length, 0);
    assert.deepEqual(s.state.installed, []);
    assert.equal(s.online.entries().length, 5, 'all still on offer');
});

test('a car that moves off ends a download; switching online themes off ends it too', async t => {
    const k = kinds();
    const bytes = fakes.themePackage({ id: 'slow' });
    const files = {};
    files[k.added.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(bytes, { id: 'slow' })]);
    files[k.added.base + 'themes/slow.idv7pkg'] = bytes;
    const s = setup(t, { kinds: k, files: files, withAdded: true });
    s.online.look(true);
    await s.settle();
    for (const stop of [() => { s.state.moving = true; s.online.tick(); }, () => s.online.cancel()]) {
        s.state.moving = false;
        s.web.hold = [];
        const entry = s.online.entries()[0];
        const done = new Promise(resolve => s.online.install(entry, err => resolve(err)));
        assert.equal(s.online.busy, true);
        assert.equal(s.online.progressOf(entry), 0);
        stop();
        const err = await done;
        assert.ok(err, 'not installed');
        s.web.hold = null;
        assert.equal(s.library.list().length, 0);
    }
    assert.equal(s.web.aborted, 2);
    // and while it moves nothing new starts
    s.state.moving = true;
    const refused = await new Promise(resolve => s.online.install(s.online.entries()[0], err => resolve(err)));
    assert.match(refused.message, /only while the car is parked/);
});

test('what is in the car decides what is on offer: the same file once, another version as an update, another theme of the same id told apart', async t => {
    const k = kinds();
    const v1 = fakes.themePackage({ id: 'shared', name: 'Shared' });
    const v2 = fakes.themePackage({ id: 'shared', name: 'Shared v2' });
    const builtIn = fakes.themePackage({ id: index.themes[0].id });
    const files = {};
    files[k.library.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(v1, { id: 'shared', name: 'Shared' }), fakes.catalogItem(builtIn, { id: index.themes[0].id })], { sign: k.lib.sign });
    files[k.library.base + 'themes/shared.idv7pkg'] = v1;
    files[k.added.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(v1, { id: 'shared', name: 'Shared' }), fakes.catalogItem(v2, { id: 'shared', name: 'Shared v2', path: 'themes/shared-2.idv7pkg' })]);
    const s = setup(t, { kinds: k, files: files, withAdded: true });
    s.online.look(true);
    await s.settle();
    // (a catalog lists an id once: the added library's second entry of the same id is dropped)
    assert.deepEqual(s.online.entries().map(e => [e.source.id, e.item.name, e.status]), [['library', 'Shared', '']],
        'the same file from two libraries is offered once, and a theme that comes with the app not at all');
    // what is not offered because the car has it is told: the Libraries tab counts it, the Themes tab names the library
    assert.deepEqual(s.online.summary().map(x => [x.id, x.count, x.inCar]), [['library', 2, 1], ['gh:someone/their-themes', 1, 0], ['idv7lol', 0, 0]]);
    assert.deepEqual(s.online.alsoIn(index.themes[0].id), ['My Cluster library']);
    assert.deepEqual(s.online.alsoIn(index.themes[1].id), [], 'a theme no library lists');
    assert.deepEqual(s.online.alsoIn(''), []);
    await new Promise(resolve => s.online.install(s.online.entries()[0], resolve));
    assert.deepEqual(s.online.entries(), []);
    const installed = s.library.list().find(x => x.id === 'shared');
    assert.deepEqual(s.online.alsoIn(installed.key), ['My Cluster library', 'someone/their-themes'], 'both list the very file that was installed');
    assert.deepEqual(s.online.summary().map(x => [x.id, x.count, x.inCar]), [['library', 2, 2], ['gh:someone/their-themes', 1, 1], ['idv7lol', 0, 0]]);
    // the library now lists another version: an update. The added library lists a different file of that id: another theme.
    files[k.library.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(v2, { id: 'shared', name: 'Shared v2' })], { sign: k.lib.sign, seq: 2 });
    files[k.added.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(builtIn, { id: 'shared', name: 'Not the same' })]);
    s.online.stores.forEach(st => { st.loadedAt = 0; });
    s.online.look(true);
    await s.settle();
    assert.deepEqual(s.online.entries().map(e => [e.source.id, e.item.name, e.status]), [['library', 'Shared v2', 'update'], ['gh:someone/their-themes', 'Not the same', 'other']]);
});

test('a driver adds a library by name and takes it off again; the list is kept, the themes stay', async t => {
    const s = setup(t);
    assert.deepEqual(s.online.summary().map(x => x.id), ['library', 'idv7lol']);
    assert.match(s.online.add('not a repository'), /Type it as owner\/repository/);
    assert.match(s.online.add(sources.LIBRARY_REPO), /in the list already/);
    assert.equal(s.online.add('https://github.com/Someone/Their-Themes'), '');
    assert.match(s.online.add('someone/their-themes'), /in the list already/, 'in any spelling');
    assert.deepEqual(s.online.summary().map(x => [x.id, x.name, x.added, x.signed]), [
        ['library', 'My Cluster library', false, true], ['gh:someone/their-themes', 'Someone/Their-Themes', true, false], ['idv7lol', 'idv7lol.com', false, true]]);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.dir, LIBRARIES_FILE), 'utf8')), { v: 1, libraries: ['Someone/Their-Themes'] });
    // a theme from it
    const bytes = fakes.themePackage({ id: 'theirs', name: 'Theirs' });
    const base = RAW + 'Someone/Their-Themes/HEAD/';
    s.web.files[base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(bytes, { id: 'theirs', name: 'Theirs' })]);
    s.web.files[base + 'themes/theirs.idv7pkg'] = bytes;
    s.online.look(true);
    await s.settle();
    const entry = s.online.entries().filter(e => e.item.id === 'theirs')[0];
    assert.equal(entry.source.added, true);
    await new Promise(resolve => s.online.install(entry, resolve));
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, 'themes', 'theirs', 'meta.json'), 'utf8')).source, 'gh:someone/their-themes');
    // started again, the list is as it was left
    const again = new Online(Object.assign({}, s.online.opts));
    assert.deepEqual(again.summary().map(x => x.id), ['library', 'gh:someone/their-themes', 'idv7lol']);
    // no more than the page has room for
    for (let i = 1; i < sources.MAX_ADDED; i++) assert.equal(s.online.add('owner' + i + '/repo'), '');
    assert.match(s.online.add('one/too-many'), /No more than 5 added libraries/);
    // off the list: the library goes, its theme stays in the car
    assert.match(s.online.remove('library'), /Only a library you added/);
    assert.match(s.online.remove('idv7lol'), /Only a library you added/);
    assert.equal(s.online.remove('gh:someone/their-themes'), '');
    assert.equal(s.online.summary().some(x => x.id === 'gh:someone/their-themes'), false);
    assert.deepEqual(s.library.list().map(x => x.key), ['usb:theirs']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, LIBRARIES_FILE), 'utf8')).libraries.length, sources.MAX_ADDED - 1);
});

test('a list of libraries that was tampered with is read with the same rules', t => {
    const dir = tempDir('online-list');
    t.after(() => removeDir(dir));
    fs.writeFileSync(path.join(dir, LIBRARIES_FILE), JSON.stringify({ v: 1, libraries: ['good/one', '../../evil', 'good/one', 'GOOD/ONE', 7, 'https://evil.example/a/b', 'a/b', 'c/d', 'e/f', 'g/h', 'i/j', 'k/l'] }));
    const online = new Online({ dataDir: dir, library: new ThemeLibrary({ dataDir: dir, log: fakes.quiet }), log: fakes.quiet, get: fakes.network().get, lease: () => LEASE, moving: () => false, enabled: () => true });
    assert.deepEqual(online.added, ['good/one', 'a/b', 'c/d', 'e/f', 'g/h']);
    assert.ok(online.stores.every(s => s.host === 'raw.githubusercontent.com' || s.host === 'www.idv7lol.com'));
});

test('what a phone sent through idv7lol.com is installed by itself, from the signed catalog only', async t => {
    const k = kinds();
    const sent = fakes.themePackage({ id: 'sent', name: 'Sent' });
    const files = {};
    files[k.idv7lol.base + 'catalog.json'] = fakes.catalogFile([fakes.catalogItem(sent, { id: 'sent', name: 'Sent', url: k.idv7lol.base + 't/sent.idv7pkg' })], { sign: k.site.sign });
    files[k.idv7lol.base + 't/sent.idv7pkg'] = sent;
    const s = setup(t, { kinds: k, files: files });
    const phone = s.online.phoneUrl();
    assert.match(phone, /^https:\/\/www\.idv7lol\.com\/car\/#[a-z2-7]{20}$/);
    assert.equal(s.online.phoneUrl(), phone, 'the same code every time');
    const code = phone.split('#')[1];
    files[k.idv7lol.base + 'inbox/' + code] = Buffer.from(JSON.stringify({ v: 1, themes: ['sent', 'not-in-the-catalog', '../x'] }));
    s.online.look(true);
    await s.settle();
    assert.deepEqual(s.library.list().map(x => [x.key, x.source]), [['usb:sent', 'idv7lol']]);
    assert.equal(s.online.note, 'From your phone: Sent.');
    assert.ok(!s.web.asked.some(r => /not-in-the-catalog|\.\./.test(r.url)));
});

test('the app\'s own request refuses, before any connection, what is not https, not on the list or has no size limit', async () => {
    const ask = (url, opts) => new Promise(resolve => net.get(url, opts, (err, buf) => resolve({ err: err, buf: buf })));
    const never = () => { throw new Error('a connection was opened'); };
    assert.match((await ask('http://raw.githubusercontent.com/a/b/HEAD/catalog.json', { hosts: ['raw.githubusercontent.com'], maxBytes: 10, connect: never })).err.message, /only https/);
    assert.match((await ask('https://user:pw@raw.githubusercontent.com/a', { hosts: ['raw.githubusercontent.com'], maxBytes: 10, connect: never })).err.message, /only https/);
    assert.match((await ask('https://example.com/a', { hosts: ['raw.githubusercontent.com'], maxBytes: 10, connect: never })).err.message, /not a store address: example\.com/);
    assert.match((await ask('https://raw.githubusercontent.com/a', { hosts: ['raw.githubusercontent.com'], connect: never })).err.message, /no size limit/);
    assert.match((await ask('nonsense', { hosts: [], maxBytes: 10, connect: never })).err.message, /bad address/);
    // no lease in the data folder: no internet
    const dir = tempDir('lease');
    assert.equal(net.readLease(dir), null);
    fs.writeFileSync(path.join(dir, 'uplink.json'), JSON.stringify({ interface: 'wlan0', ip: '10.0.0.5', dns: ['10.0.0.1', 'not an address'], updated: 1 }));
    assert.deepEqual(net.readLease(dir), { dns: ['10.0.0.1'], interface: 'wlan0' });
    removeDir(dir);
});
