'use strict';
// Themes that are downloads: the store that fetches them, and Grand Touring, which the app draws
// but does not contain. Needs the Cluster-3D-Themes repository beside this one, or its folder in
// CLUSTER_THEMES_REPO. Runs on Node 8 as well.
//   node tests/theme_packs.test.cjs
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const appDir = path.resolve(process.env.CLUSTER_3D_APP || path.join(__dirname, '..', 'apps', 'cluster_3d'));
const tools = path.join(__dirname, '..', 'tools');
const { folder, connect, install } = require('./theme_repo.cjs');
const { Cluster3DEngine } = require(path.join(appDir, 'engine_3d'));
const { ClusterRender } = require(path.join(appDir, 'cluster_render_client'));
const { SignalStore } = require(path.join(appDir, 'signals'));
const { BUNDLED_THEMES, ThemeStore, sanitizeTheme } = require(path.join(appDir, 'themes'));
const packs = require(path.join(appDir, 'theme_packs'));
const gallery = require(path.join(appDir, 'theme_gallery'));
const page = require(path.join(appDir, 'page'));

const ID = 'grand-touring-3d';
let THEME = null; // installed below, before the first test
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const fails = (promise, why) => promise.then(() => assert.fail('should have failed: ' + why), (e) => assert(why.test(e.message), e.message));

function touringRig(options) {
  const theme = THEME;
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  const rig = {theme, cr, signals, now:Date.UTC(2026,11,23,17,42), units:'mph', fit:'protected', strip:'car', page:0};
  rig.engine = new Cluster3DEngine(Object.assign({
    client:cr, signals, themeProvider:()=>theme, enabled:()=>true, live:()=>true, settleMs:0, now:()=>rig.now,
    units:()=>rig.units, panelFit:()=>rig.fit, bottomStrip:()=>rig.strip, bcPageIndex:()=>rig.page,
    log:{info(){},warn(){}}
  }, options));
  cr.emit('ready');
  rig.tick = (ms) => { rig.now += ms || 16; rig.engine.tick(); };
  rig.uniform = (ref, name, part) => cr.layers.get(ref).uniforms[(part||0)+':u_'+name].v.split(' ').map(Number);
  rig.angle = (i) => cr.layers.get(rig.engine.refs.mesh).parts.get(i+1).transform.rz;
  rig.text = (key) => rig.engine.lastText[key].replace(/\u2009/g,' ');
  return rig;
}

test('Grand Touring is a download: not in the app, and only its Online card is new', async () => {
  assert(!BUNDLED_THEMES.some((t) => t.id === ID || t.features.style === 'grand-touring'));
  assert(!fs.readdirSync(appDir).some((f) => /touring.*\.wad|font_jost\.wad/.test(f)));
  assert(!Object.keys(require(path.join(appDir, 'previews/index.json'))).includes(ID));
  const catalog = JSON.parse(fs.readFileSync(path.join(folder, 'catalog.json'), 'utf8'));
  // Apps before 0.19.0 read the first list only. It must hold nothing they cannot draw.
  assert.deepStrictEqual(catalog.themes.map((t) => t.id).sort(), BUNDLED_THEMES.map((t) => t.id).sort());
  assert.deepStrictEqual(catalog.packs.map((t) => t.id), [ID]);
  const s = connect(appDir);
  await s.repos.refreshAll();
  assert.strictEqual(s.repos.remoteThemes().length, BUNDLED_THEMES.length + 1);
  const old = connect(appDir, { version: '0.18.9' });
  await old.repos.refreshAll();
  assert(!old.card(ID) && old.repos.remoteThemes().length === BUNDLED_THEMES.length);
  assert(packs.atLeast('0.19.0', '0.19.0') && packs.atLeast('0.20.0', '0.19.1') && packs.atLeast('1.0.0', '0.19.0') && !packs.atLeast('0.9.9', '0.19.0'));
});

test('A refresh fetches the two previews once. INSTALL fetches the rest, applies offline later, and DEL removes it all', async () => {
  const s = connect(appDir);
  await s.repos.refreshAll();
  const card = s.card(ID), wads = () => s.asked.filter((f) => /\.wad$/.test(f)).map((f) => path.basename(f));
  assert.deepStrictEqual(wads(), ['preview_456.wad', 'preview_960.wad']);
  assert(!s.store.list().some((t) => t.id === ID), 'nothing is installed by itself');
  // The card and the large view, drawn by the page.
  const draw = (state) => { const shown = []; const res = page.drawPage({ clear() {}, rrect() {}, text() {}, picture(key, slot) { shown.push([key, slot]); return true; } },
    Object.assign({ version: '0.19.0', tab: 1, themePage: 0, repoPage: 0, repos: [], engine: {}, vehicle: {}, activeThemeId: 'x' }, state)); return { shown, hits: res.hits }; };
  const online = draw({ online: true, themes: s.store.list(), availableThemes: [card] });
  assert(online.shown.length === 1 && online.shown[0][0].indexOf('pack:') === 0);
  assert.strictEqual(online.hits.find((h) => h.action === 'installRemote').payload.id, ID);
  const files = online.shown[0][0].slice(5).split('|');
  assert.strictEqual(gallery.unpack(fs.readFileSync(files[0]), 456, 153).length, 456 * 153 * 4);
  assert.strictEqual(gallery.unpack(fs.readFileSync(files[1]), 960, 323).length, 960 * 323 * 4);
  await s.repos.refreshAll();
  assert.strictEqual(wads().length, 2, 'previews are kept');

  const saved = await s.repos.installRemote(card);
  assert.deepStrictEqual(wads().slice(2), ['touring_mph.wad', 'touring_kmh.wad', 'font_jost.wad']);
  assert(saved.id === ID && saved.features.style === 'grand-touring' && !saved._bundled);
  assert.strictEqual(s.files().length, 5);
  assert(s.files().every((f) => /^[a-f0-9]{64}\.wad$/.test(f)));
  // After a restart, without a connection.
  const later = new ThemeStore(s.dir, s.log), theme = later.get(ID);
  assert(theme.id === ID && packs.read(theme, 'touring_mph').length === 2048 * 768 && packs.read(theme, 'font_jost').length === 967680);
  const local = draw({ online: false, themes: [theme], availableThemes: [] });
  assert(local.shown.length === 1 && local.hits.some((h) => h.action === 'deleteTheme' && h.payload === ID));
  assert.strictEqual(later.remove(ID), true);
  assert.deepStrictEqual([later.get(ID).id, s.files().length], [BUNDLED_THEMES.find((t) => t.id === later.get('none').id).id, 0]);
  // The previews of the online card stay when the repository list is known.
  await s.repos.refreshAll();
  await s.repos.installRemote(s.card(ID));
  s.store.remove(ID);
  assert.strictEqual(s.files().length, 2);
});

test('A changed, cut, swollen, missing or misplaced file installs nothing and leaves nothing behind', async () => {
  const mph = 'packs/' + ID + '/touring_mph.wad', json = 'packs/' + ID + '.json';
  const good = fs.readFileSync(path.join(folder, mph)), bad = Buffer.from(good), text = fs.readFileSync(path.join(folder, json), 'utf8');
  bad[1000] ^= 1;
  const attempt = async (change, why, edit) => {
    const s = connect(appDir);
    await s.repos.refreshAll();
    s.change = change;
    await fails(s.repos.installRemote(Object.assign({}, s.card(ID), edit)), why);
    assert(!s.store.list().some((t) => t.id === ID), String(why));
    assert.strictEqual(s.files().length, 2, 'only the online previews stay: ' + why);
    assert(!s.repos.installing && !s.store.holding);
    s.change = {};
    assert.strictEqual((await s.repos.installRemote(s.card(ID))).id, ID, 'and a second try works');
  };
  await attempt({ [mph]: bad }, /SHA-256 mismatch for touring_mph/);
  await attempt({ [mph]: good.slice(0, 5000) }, /wrong size for touring_mph/);
  await attempt({ [mph]: new Error('connection lost') }, /connection lost/);
  await attempt({ [json]: Buffer.from(text.replace('6000', '6001')) }, /SHA-256 mismatch/);
  // The same with a theme file whose own hash is right.
  const forged = (fn) => { const t = JSON.parse(text); fn(t); const buf = Buffer.from(JSON.stringify(t)); return [{ [json]: buf }, { sha256: sha(buf) }]; };
  const bomb = zlib.deflateSync(Buffer.alloc(200 * 1024 * 1024), { level: 9 });
  const entry = (t, name) => t.assets.find((a) => a.name === name);
  let f = forged((t) => Object.assign(entry(t, 'touring_mph'), { bytes: bomb.length, sha256: sha(bomb) }));
  const before = process.memoryUsage().rss;
  await attempt(Object.assign(f[0], { [mph]: bomb }), /wrong content in touring_mph/, f[1]);
  assert(process.memoryUsage().rss - before < 120 * 1024 * 1024, 'a small file must not fill the memory');
  const short = zlib.deflateSync(Buffer.alloc(100)), junk = Buffer.from('not packed at all');
  f = forged((t) => Object.assign(entry(t, 'touring_mph'), { bytes: short.length, sha256: sha(short) }));
  await attempt(Object.assign(f[0], { [mph]: short }), /wrong content in touring_mph/, f[1]);
  f = forged((t) => Object.assign(entry(t, 'touring_mph'), { bytes: junk.length, sha256: sha(junk) }));
  await attempt(Object.assign(f[0], { [mph]: junk }), /damaged file touring_mph/, f[1]);
  for (const [change, why] of [
    [(t) => { t.assets.pop(); }, /lacks its picture/], [(t) => { delete t.assets; }, /lacks its picture/],
    [(t) => { entry(t, 'font_jost').file = '../../settings.json'; }, /bad picture entry/], [(t) => { entry(t, 'font_jost').file = '/etc/passwd'; }, /bad picture entry/],
    [(t) => { entry(t, 'font_jost').sha256 = '../../../x'; }, /bad picture entry/], [(t) => { entry(t, 'font_jost').bytes = 9e9; }, /bad picture entry/],
  ]) { f = forged(change); await attempt(f[0], why, f[1]); }
});

test('Only one download runs at a time, and a full head unit says so', async () => {
  const s = connect(appDir);
  await s.repos.refreshAll();
  const first = s.repos.installRemote(s.card(ID));
  await fails(s.repos.installRemote(s.card(ID)), /another theme is downloading/);
  assert.strictEqual((await first).id, ID);
  const full = connect(appDir);
  await full.repos.refreshAll();
  const write = fs.writeFileSync;
  fs.writeFileSync = function (file) { if (/pictures/.test(String(file))) { const e = new Error('no space'); e.code = 'ENOSPC'; throw e; } return write.apply(fs, arguments); };
  try { await fails(full.repos.installRemote(full.card(ID)), /no storage left/); } finally { fs.writeFileSync = write; }
  assert(!full.store.list().some((t) => t.id === ID));
});

test('A damaged picture brings the previous theme back once, and a lost one takes the theme off the list', async () => {
  const s = connect(appDir);
  await s.repos.refreshAll();
  const touring = await s.repos.installRemote(s.card(ID));
  const file = packs.place(s.store.pictures, touring.assets.find((a) => a.name === 'touring_mph')), good = fs.readFileSync(file), bad = Buffer.from(good);
  bad[500] ^= 255;
  fs.writeFileSync(file, bad);
  const before = BUNDLED_THEMES.find((t) => t.id === 'alpine-gt-3d'), signals = new SignalStore(), cr = new ClusterRender('cluster_3d');
  let theme = before, now = 1000, restored = 0;
  const e = new Cluster3DEngine({ client: cr, signals, themeProvider: () => theme, enabled: () => true, live: () => true, settleMs: 0, now: () => now,
    onReject: (prior) => { restored++; theme = prior; }, log: { info() {}, warn() {} } });
  try {
    cr.emit('ready');
    const run = (n) => { for (let i = 0; i < n; i++) { now += 50; e.tick(); if (e.refs.mesh) cr._event({ ev: 'layer', ref: e.refs.mesh, state: 'shown' }); } };
    run(5);
    theme = touring;
    run(20);
    assert.strictEqual(restored, 1);
    assert(e.mountedTheme.id === before.id && !e.failed && e.refs.mesh, 'the previous theme is drawn again');
    // Without a theme to go back to it stops, says why and does not try again and again.
    e.previousTheme = null; theme = touring; e.shownMeshes.clear();
    e._dropAll(); let builds = 0; const build = e._buildAll.bind(e); e._buildAll = () => { builds++; build(); };
    run(40);
    assert(e.failed && builds === 1 && /Grand Touring 3D \/ pictures: its picture files are damaged, install the theme again/.test(e.renderError), builds + ' ' + e.renderError);
    assert.strictEqual(cr.layers.size, 0);
    // Installing again puts it right.
    fs.unlinkSync(file);
    assert(!new ThemeStore(s.dir, s.log).list().some((t) => t.id === ID));
    await s.repos.installRemote(s.card(ID));
    e.retryRender();
    run(5);
    assert(!e.failed && e.mountedTheme.id === ID && e.refs.dialAsset);
  } finally { e.stop(); }
});

test('Grand Touring sends one compressed picture, stays within the pixel memory and leaves nothing behind', () => {
  const T = require(path.join(appDir,'touring')), {TOURING_BG} = require(path.join(appDir,'touring_gl'));
  const etc2 = require(path.join(tools,'etc2_mips.js'));
  const rig = touringRig(), e = rig.engine;
  rig.tick();
  const dial = () => rig.cr.layers.get(e.refs.dialAsset);
  assert.strictEqual(dial().opts.format,'etc2rgba');
  assert(dial().opts.w <= 2048 && dial().opts.h <= 2048);
  const pictures = {};
  for (const unit of ['mph','kmh']) {
    rig.units = unit;
    rig.tick();
    pictures[unit] = Buffer.from(dial().image);
    assert(pictures[unit].equals(require(path.join(appDir,'touring_native')).load(THEME, unit==='kmh').dial));
    const {w,h} = T.texture, rgba = etc2.decode(pictures[unit],w,h,false);
    // Leather is lit in the margin, the displays are dark and carry no print.
    const at = (x,y) => { const i=((Math.round(y)+T.texture.top)*w+Math.round(x)+T.texture.left)*4; return Array.from(rgba.slice(i,i+4)); };
    const [sx,sy,sw,sh] = T.screen, middle = at(sx+sw/2,sy+sh/2);
    assert(middle.slice(0,3).every(c => c < 14) && middle[3] < 6, unit+' display is not dark: '+middle);
    let print = 0;
    for (let i=3;i<rgba.length;i+=4) if (rgba[i]>200) print++;
    assert(print > 6000 && print < 60000, unit+' printed scale coverage '+print);
  }
  assert(!pictures.mph.equals(pictures.kmh));
  const mem = e.memoryStats();
  assert(mem.rendererBytes < 4*1024*1024, 'renderer bytes '+mem.rendererBytes);
  assert.strictEqual(mem.layers, Array.from(rig.cr.layers.values()).filter(l=>l.kind!=='asset').length);
  assert(!/undefined|NaN/.test(TOURING_BG));
  e.stop();
  assert.strictEqual(rig.cr.layers.size,0);
});

test('Grand Touring pointers agree with the printed scales in both unit systems', () => {
  const rig = touringRig(), near = (a,b,msg) => assert(Math.abs(a-b)<.6,msg+': '+a+' vs '+b);
  const run = (values) => {
    Object.keys(values).forEach(k => rig.signals.set(k,values[k],rig.now));
    for (let i=0;i<160;i++) rig.tick(100);
  };
  // The scale starts at 225 degrees and runs clockwise through 270.
  for (const [mph,expected] of [[0,225],[40,157.5],[80,90],[120,22.5],[160,-45]]) {
    run({'vehicle.speed':mph/.621371});
    near(rig.angle(0),expected,mph+' mph');
    assert.strictEqual(rig.text('speed'),'0:'+mph+'@0.5');
  }
  for (const [rpm,expected] of [[0,225],[2000,157.5],[4000,90],[6000,22.5],[8000,-45]]) {
    run({'engine.rpm':rpm});
    near(rig.angle(1),expected,rpm+' rpm');
  }
  for (const [fuel,expected] of [[0,232],[50,180],[100,128]]) { run({'fuel.level':fuel}); near(rig.angle(2),expected,fuel+'% fuel'); }
  for (const [f,expected] of [[160,-52],[210,0],[260,52]]) { run({'engine.coolant.temp':(f-32)/1.8}); near(rig.angle(3),expected,f+' F'); }
  rig.units = 'kmh';
  for (const [kmh,expected] of [[0,225],[140,90],[280,-45]]) { run({'vehicle.speed':kmh}); near(rig.angle(0),expected,kmh+' km/h'); }
  for (const [c,expected] of [[70,-52],[100,0],[130,52]]) { run({'engine.coolant.temp':c}); near(rig.angle(3),expected,c+' C'); }
  // Off the scale rests just past the last mark. Lost readings return to the stop.
  run({'vehicle.speed':400,'engine.rpm':9500});
  assert(rig.angle(0) < -45 && rig.angle(0) > -50 && rig.angle(1) < -45 && rig.angle(1) > -50);
  rig.engine.stop();
});

test('Grand Touring dims from the car day/night status and lights the shift cue from 4,800 to 6,000 rpm', () => {
  const rig = touringRig(), e = rig.engine;
  const light = () => rig.uniform(e.refs.backdrop,'light'), alert = () => rig.uniform(e.refs.backdrop,'alert');
  const settle = () => { for (let i=0;i<120;i++) rig.tick(100); };
  rig.signals.set('light.night',0,rig.now); settle();
  assert(light()[0] > .99);
  rig.signals.set('light.night',1,rig.now);
  rig.tick(16);
  assert(light()[0] > .9, 'fades instead of jumping');
  settle();
  assert(light()[0] < .42 && light()[1] === 1);
  for (const [rpm,cue,red] of [[4700,0,0],[5400,.5,0],[5990,.99,0],[6100,1,1]]) {
    rig.signals.set('engine.rpm',rpm,rig.now); rig.tick();
    assert(Math.abs(light()[2]-cue) < .02, rpm+' '+light());
    assert.strictEqual(alert()[1],red);
  }
  // The red zone flashes past the redline and stays steady below it.
  const seen = new Set();
  for (let i=0;i<40;i++) { rig.tick(33); seen.add(light()[3]); }
  assert.deepStrictEqual([...seen].sort(),[.3,1]);
  rig.signals.set('engine.rpm',5000,rig.now);
  for (let i=0;i<40;i++) { rig.tick(33); assert.strictEqual(light()[3],1); }
  e.stop();
});

// BMW's kit repeats its last value after a provider drops out. A held speed
// must never look live.
test('Grand Touring blanks held readings when a provider is lost, and labels the demo drive', () => {
  const rig = touringRig(), e = rig.engine;
  const set = (o) => { Object.keys(o).forEach(k => rig.signals.set(k,o[k],rig.now)); for (let i=0;i<160;i++) rig.tick(100); };
  const drive = {'vehicle.speed':96.6,'engine.rpm':6200,'transmission.gear':'4','transmission.program':'S','engine.oil.temp':100,'engine.coolant.temp':95,'engine.torque':300,'vehicle.drive_mode':'SPORT'};
  const alive = () => { assert(rig.text('speed').startsWith('0:60')); assert.strictEqual(rig.text('gear'),'1:S|0:4@0.5'); assert.strictEqual(rig.uniform(e.refs.backdrop,'light')[2],1); };
  set(drive); alive();
  assert.strictEqual(rig.text('mode'),'0:SPORT@0.5');
  for (const gone of [{'provider.speed.lost':true},{'reading.speed':false}]) {
    set(gone);
    assert(rig.text('speed').startsWith('0:--'),JSON.stringify(gone)); assert(Math.abs(rig.angle(0)-225) < .6,'the speed pointer rests at zero');
    assert.strictEqual(rig.text('gear'),'1:S|0:4@0.5');
    set({'provider.speed.lost':false,'reading.speed':true}); alive();
  }
  for (const gone of [{'provider.engine.lost':true},{'reading.rpm':false,'reading.oil':false,'reading.coolant':false}]) {
    set(gone);
    assert(Math.abs(rig.angle(1)-225) < .6,'the rpm pointer rests at zero');
    assert.strictEqual(rig.uniform(e.refs.backdrop,'light')[2],0,'no shift cue from a held engine speed');
    assert(rig.text('value2').startsWith('0:--') && rig.text('value3').startsWith('0:--'));
    set({'provider.engine.lost':false,'reading.rpm':true,'reading.oil':true,'reading.coolant':true}); alive();
  }
  set({'provider.gear.lost':true}); assert(rig.text('gear').startsWith('0:--'));
  set({'provider.gear.lost':false,'reading.torque':false}); assert(rig.text('value1').startsWith('0:--'));
  set({'reading.torque':true,'provider.speed.lost':true,'source.demo':true}); alive();
  assert.strictEqual(rig.text('mode'),'0:DEMO@0.5');
  set({'source.demo':false}); assert(rig.text('speed').startsWith('0:--')); assert.strictEqual(rig.text('mode'),'0:SPORT@0.5');
  e.stop();
});

test('Grand Touring shows all four BC pages, reported lamps only and dashes for missing readings', () => {
  const rig = touringRig(), e = rig.engine;
  rig.tick();
  for (rig.page=0;rig.page<4;rig.page++) {
    rig.tick();
    assert(!/NaN|undefined|null|Infinity/.test(Object.values(e.lastText).join('|')));
    assert.strictEqual(rig.text('page'),'0:'+e.status().bcPage+'@0.5');
    assert.deepStrictEqual(rig.uniform(e.refs.glass,'state'),[rig.page,0]);
  }
  rig.page = 0; rig.tick();
  assert(rig.text('speed').startsWith('0:--') && rig.text('gear').startsWith('0:--') && rig.text('value0').startsWith('0:--'));
  assert.strictEqual(rig.text('beam'),'0:@0.5');
  const set = (o) => { Object.keys(o).forEach(k => rig.signals.set(k,o[k],rig.now)); rig.tick(); };
  set({'light.dipped.left':true});
  assert.strictEqual(rig.text('beam'),'0:\ue005@0.5');
  set({'light.main':true});
  assert.strictEqual(rig.text('beam'),'0:\ue006@0.5');
  set({'light.indicators':'left'}); rig.tick(20);
  assert(rig.text('left').includes('\ue002') && rig.text('right').includes('\ue003'));
  set({'transmission.gear':'4','transmission.program':'S','engine.boost':.8,'chassis.g.lateral':.4,'chassis.g.longitudinal':-.2});
  assert.strictEqual(rig.text('gear'),'1:S|0:4@0.5');
  assert(rig.text('value0').startsWith('0:+11.6|1:PSI'));
  set({'transmission.gear':'P'});
  assert.strictEqual(rig.text('gear'),'0:P@0.5');
  rig.page = 3; rig.tick();
  assert.deepStrictEqual(rig.uniform(e.refs.glass,'state'),[3,1]);
  assert(rig.text('label0') === '0:@0' && rig.text('g0').startsWith('1:LAT'));
  e.stop();
});

test('Grand Touring stays inside the published cluster-render limits and keeps its full-screen pass light', () => {
  // PROTOCOL.md, compositor.h and README.md "Shader pacing" (0.8.19 to 0.11.0).
  const LIMITS = {layers:64, assets:16, parts:16, uniforms:32, values:4096, shader:65536, burst:16, message:1920*720*4+64, pixels:16<<20};
  const rig = touringRig(), e = rig.engine;
  for (const unit of ['mph','kmh']) for (const fit of ['protected','extra','original']) for (const strip of ['car','full']) {
    Object.assign(rig,{units:unit,fit,strip});
    rig.tick(); rig.tick();
    const all = Array.from(rig.cr.layers.values()), layers = all.filter(l => l.kind !== 'asset'), assets = all.filter(l => l.kind === 'asset');
    assert(layers.length <= LIMITS.layers && assets.length <= LIMITS.assets);
    let memory = e.geoBundle.stats.totalBytes;
    assets.forEach(a => {
      assert(a.opts.w <= 2048 && a.opts.h <= 2048 && a.image.length + 64 <= LIMITS.message);
      memory += a.image.length * (a.compressed ? 1 : 2);
    });
    assert(memory < LIMITS.pixels / 4, 'leaves three quarters of the shared memory to other apps: ' + memory);
    const programs = new Set();
    layers.forEach(l => {
      if (l.kind === 'effect') programs.add(l.opts.fs);
      l.parts.forEach(p => programs.add(p.msg.vs+p.msg.fs));
      assert(l.parts.size <= LIMITS.parts);
      const perPart = {};
      Object.keys(l.uniforms).forEach(k => {
        const u = l.uniforms[k], at = perPart[k.split(':')[0]] = perPart[k.split(':')[0]] || [0,0];
        const v = u.v.split(' ').map(Number);
        assert(v.every(Number.isFinite), k + ' ' + u.v);
        at[0]++; at[1] += v.length;
      });
      Object.values(perPart).forEach(([names,values]) => assert(names <= LIMITS.uniforms && values <= LIMITS.values));
    });
    assert(programs.size <= LIMITS.burst, 'all shaders reach the display in one burst');
    programs.forEach(src => assert(src.length < LIMITS.shader / 8));
  }
  // One heavy full-screen shader can trip the KOMBI watchdog. Keep this one
  // to a single texture read with no loop and no trigonometry.
  const {TOURING_BG} = require(path.join(appDir,'touring_gl')), code = TOURING_BG.replace(/\/\/[^\n]*/g,'');
  assert.strictEqual(code.match(/texture2D\(/g).length,1);
  assert(!/\b(for|while|sin|cos|tan|atan|asin|acos|pow)\s*\(/.test(code));
  e.stop();
});

test('Grand Touring never flashes more than three times a second', () => {
  const rig = touringRig(), e = rig.engine;
  rig.signals.set('engine.rpm',7200,rig.now);
  rig.signals.set('fuel.level',4,rig.now);
  const history = [];
  for (let i=0;i<600;i++) { rig.tick(1000/60); history.push([rig.uniform(e.refs.backdrop,'light')[3],rig.uniform(e.refs.backdrop,'alert')[0]]); }
  // Count rising edges in every one-second window.
  for (const [channel,threshold] of [[0,.65],[1,.5]]) {
    const rises = history.map((h,i) => i && h[channel] > threshold && history[i-1][channel] <= threshold ? 1 : 0);
    assert(rises.some(Boolean));
    for (let i=0;i+60<=rises.length;i++) assert(rises.slice(i,i+60).reduce((a,b)=>a+b,0) <= 3);
  }
  e.stop();
});

test('Grand Touring drops lost readings, yields to BMW warnings and restores the previous theme when refused', () => {
  const rig = touringRig({ccWindow:{tick:()=>rig.warning}}), e = rig.engine;
  rig.warning = false;
  ['vehicle.speed','engine.rpm'].forEach((k,i) => rig.signals.set(k,[120,3000][i],rig.now));
  for (let i=0;i<60;i++) rig.tick();
  assert(rig.angle(0) < 110 && rig.text('speed') === '0:75@0.5');
  // A frozen speed is worse than none.
  rig.signals.invalidate('vehicle.speed'); rig.signals.invalidate('engine.rpm'); rig.tick();
  assert(rig.angle(0) === 225 && rig.angle(1) === 225 && rig.text('speed') === '0:--@0.5');
  rig.warning = true; rig.tick();
  const cut = Array.from(rig.cr.cutouts.values())[0];
  assert.deepStrictEqual([cut.x,cut.y,cut.w,cut.h],[740,570,580,150]);
  rig.warning = false; rig.tick();
  assert.strictEqual(rig.cr.cutouts.size,0);
  e.stop();

  // The renderer turns the compressed picture down.
  let theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d'), restored = null, now = 1000;
  const cr = new ClusterRender('cluster_3d');
  const swap = new Cluster3DEngine({client:cr, signals:new SignalStore(), themeProvider:()=>theme, enabled:()=>true, live:()=>true,
    settleMs:0, now:()=>now+=16, log:{info(){},warn(){}}, onReject:prior => { restored = prior.id; theme = prior; }});
  cr.emit('ready');
  swap.tick();
  cr._event({ev:'layer',ref:swap.refs.mesh,state:'shown'});
  theme = THEME;
  swap.tick(); swap.tick();
  assert(swap.refs.dialAsset);
  cr._event({ev:'layer',ref:swap.refs.backdrop,state:'error',reason:'asset 2: the renderer refused its 2048x768 etc2rgba texture'});
  assert.strictEqual(restored,'alpine-gt-3d');
  assert(swap.renderError.includes('Grand Touring 3D') && swap.renderError.includes('etc2rgba'));
  swap.tick(); swap.tick();
  assert(swap.shown && !swap.failed && swap.refs.texts.page && !swap.refs.dialAsset);
  swap.stop();
});

test('The app only reads vehicle data and never shows Grand Touring on its own', () => {
  const spec = require(path.join(appDir,'app.json'));
  Object.keys(spec.signals).forEach(service => Object.keys(spec.signals[service]).forEach(name => {
    if (name[0] !== '_') assert(/^r?s$/.test(spec.signals[service][name]), service+'.'+name+' is not read or subscribe only');
  }));
  const setting = key => spec.settings.find(s => s.key === key).default;
  assert.strictEqual(setting('show'),'off');
  assert.notStrictEqual(setting('themeId'),'grand-touring-3d');
  assert.strictEqual(setting('bottomStrip'),'car');
});

test('Grand Touring instruments and readouts clear the estimated G12 mask in every fit', () => {
  const T = require(path.join(appDir,'touring'));
  // Dial rims in design pixels: center and outer radius.
  const rims = [[413,348,276],[960,394,229],[1507,348,276]];
  for (const height of [646,720]) for (const profile of ['protected','extra','original']) {
    const view = T.fit(profile,height), top = profile === 'extra' ? 192 : 164;
    for (const [x,y,r] of rims) for (let a=0;a<360;a+=3) {
      const px = view.x+(x+r*Math.cos(a*Math.PI/180))*view.scale, py = view.y+(y+r*Math.sin(a*Math.PI/180))*view.scale;
      const bezel = 215*Math.pow(Math.max(0,1-Math.min(px,1920-px)/670),2.65);
      assert(py >= bezel && py < height, profile+' rim leaves the visible area');
      if (Math.abs(px-960) < 222) assert(py >= top-.5, profile+' '+height+' rim under the accessory '+py);
    }
    // The baked margin always covers the whole panel.
    const c = T.constants(view,height).view, t = T.texture;
    const corner = (x,y) => [x*c[2]+c[0]+t.left,y*c[2]+c[1]+t.top];
    const [x0,y0] = corner(0,0), [x1,y1] = corner(1920,height);
    assert(x0 >= 0 && y0 >= 0 && x1 <= t.w && y1 <= t.h, [profile,height,x0,y0,x1,y1].join(' '));
  }
});

// The tester has two decoders. Check them against each other on the pictures
// themselves, so a block type that one of them does not know cannot pass.
test('Both ETC2 decoders agree on every block of the Grand Touring and Classic Black pictures', () => {
  const Etc2 = require(path.join(tools,'etc2')), ETC2 = require(path.join(tools,'etc2_mips'));
  const packed = require(path.join(appDir,'packed')), Touring = require(path.join(appDir,'touring_native')), {w,h} = require(path.join(appDir,'touring')).texture;
  const same = (a,b,name) => { for (let i=0;i<a.length;i++) if (i%4<3 && a[i]!==b[i]) assert.fail(name+' differs at '+i+': '+a[i]+' vs '+b[i]); };
  const kinds = new Set();
  for (const km of [false,true]) {
    const picture = Touring.load(THEME,km).dial, color = Buffer.alloc(picture.length/2);
    for (let i=0;i<picture.length;i+=16) {
      picture.copy(color,i/2,i+8,i+16);
      const spill = [8,9,10].findIndex(k => { const q=picture[i+k], s=(q>>3)+((q&7)>3?(q&7)-8:q&7); return s<0||s>31; });
      kinds.add(picture[i+11]&2 ? ['T','H','planar'][spill]||'differential' : 'individual');
    }
    same(Etc2.decode(color,w,h),ETC2.decode(picture,w,h,false),'touring');
  }
  assert.deepStrictEqual([...kinds].sort(),['H','T','differential','individual','planar']);
  const day = packed('classic_mph_day.wad');
  same(Etc2.decode(day,1920,720),ETC2.decode(day,1920,720,true),'classic');
});

(async () => {
  if (!folder) { console.log('NOT RUN: put Raslin777/Cluster-3D-Themes beside this repository'); process.exit(1); }
  let failed = 0;
  THEME = await install(appDir, ID);
  for (const [name, fn] of tests) {
    try { await fn(); console.log('PASS: ' + name); } catch (e) { failed++; console.log('FAIL: ' + name + '\n' + (e && e.stack || e)); }
  }
  console.log(failed ? failed + ' FAILED' : 'All ' + tests.length + ' passed on Node ' + process.version);
  process.exit(failed ? 1 : 0);
})();
