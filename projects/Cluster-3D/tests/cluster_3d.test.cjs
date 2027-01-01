'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const appDir = path.resolve(__dirname, '..', 'apps', 'cluster_3d');
const { buildAllGeometries, buildM5Geometries, buildVisionGeometries, buildHyperionGeometries } = require(path.join(appDir, 'mesh_builder'));
const fontM5Metrics = require(path.join(appDir, 'font_m5'));
const { Cluster3DEngine, PALETTES, CAMERAS, BC_PAGES } = require(path.join(appDir, 'engine_3d'));
const { ClusterRender } = require(path.join(appDir, 'cluster_render_client'));
const { SignalStore } = require(path.join(appDir, 'signals'));
const { BcStalkTracker, holdFor } = require(path.join(appDir, 'vehicle'));
const { ThemeStore, sanitizeTheme, BUNDLED_THEMES } = require(path.join(appDir, 'themes'));
const { RepoManager, parseRepo } = require(path.join(appDir, 'repos'));
const page = require(path.join(appDir, 'page'));
const FrameMonitor = require(path.join(appDir, 'performance'));
const os = require('os');
const crypto = require('crypto');
const fontMetrics = require(path.join(appDir, 'font_sans'));

function runTest(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      r.then(() => console.log('PASS:', name), (e) => {
        console.error('FAIL:', name, '\n', e.stack || e);
        process.exitCode = 1;
      });
    } else {
      console.log('PASS:', name);
    }
  } catch (e) {
    console.error('FAIL:', name, '\n', e.stack || e);
    process.exitCode = 1;
  }
}

runTest('All 20 3D part geometries have finite vertices, valid uint16 indices, and stay far below cluster-render limits', () => {
  [200, 300].forEach((speedMax) => {
    const bundle = buildAllGeometries(fontMetrics, { speedMax: speedMax });
    assert.strictEqual(bundle.stats.partCount, 20);
    assert(bundle.stats.totalIndices < 393216, 'Exceeds mesh layer index cap');
    assert(bundle.stats.totalBytes < 1024 * 1024, 'Geometry unexpectedly large: ' + bundle.stats.totalBytes);
    Object.keys(bundle.parts).forEach((k) => {
      const g = bundle.parts[k];
      const v = g.positions.length / 3;
      assert(Number.isInteger(v) && v >= 1 && v <= 65535, k + ' invalid vertex count ' + v);
      assert(g.indices.length >= 3 && g.indices.length % 3 === 0, k + ' indices not whole triangles');
      for (let i = 0; i < g.positions.length; i++) assert(isFinite(g.positions[i]), k + ' non-finite pos');
      if (g.normals) {
        assert.strictEqual(g.normals.length, v * 3);
        for (let i = 0; i < g.normals.length; i++) assert(isFinite(g.normals[i]), k + ' non-finite normal');
      }
      if (g.texcoords) {
        assert.strictEqual(g.texcoords.length, v * 2);
        for (let i = 0; i < g.texcoords.length; i++) assert(isFinite(g.texcoords[i]), k + ' non-finite uv');
      }
      if (g.colors) {
        assert.strictEqual(g.colors.length, v * 4);
      }
      for (let i = 0; i < g.indices.length; i++) {
        assert(g.indices[i] < v, k + ' index out of range');
      }
    });
  });
});

runTest('BC stalk tracker detects rising bits, debounces, and respects single-bit lock', () => {
  let t = 1000;
  const hits = [];
  let filter = 'auto';
  const bc = new BcStalkTracker({
    bitFilter: () => filter,
    now: () => t,
    onPress: (bit, val) => hits.push([bit, val]),
  });
  assert.strictEqual(bc.feed(0x00), false); // baseline
  t += 500;
  assert.strictEqual(bc.feed(0x04), true);  // bit 2 rises
  assert.strictEqual(bc.feed(0x04), false); // held
  t += 50;
  assert.strictEqual(bc.feed(0x00), false); // released
  t += 100;
  assert.strictEqual(bc.feed(0x04), false); // debounced (<260ms)
  t += 300;
  assert.strictEqual(bc.feed(0x00), false);
  t += 300;
  filter = '2';
  assert.strictEqual(bc.feed(0x01), false); // bit 0 ignored when locked to bit 2
  assert.strictEqual(bc.feed(0x05), true);  // bit 2 rises
  assert.deepStrictEqual(hits, [[2, 0x04], [2, 0x05]]);
});

runTest('VehicleCondition holdFor protects KOMBI during off/shutdown/startup transitions', () => {
  assert.strictEqual(holdFor({ condition: 5 }), 'drop');
  assert.strictEqual(holdFor({ condition: 12 }), 'drop');
  assert.strictEqual(holdFor({ condition: 8 }), 'wait');
  assert.strictEqual(holdFor({ conditionKnown: false }), 'wait');
  assert.strictEqual(holdFor({ condition: 10 }), null);
  assert.strictEqual(holdFor({ condition: 5, demo: true }), null);
});

runTest('All dashboards obey the native 16-part cap and keep camera, bindings and live updates on the right mesh', () => {
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  let t = 8000, camera = 'theme', theme = BUNDLED_THEMES.find(b => b.id === 'alpine-gt-3d');
  const e = new Cluster3DEngine({
    client: cr, signals, themeProvider: () => theme, cameraKey: () => camera,
    log: {info(){},warn(){}}, enabled: () => true, live: () => true, settleMs: 0, now: () => t
  });
  const transform = cr.transform.bind(cr);
  cr.transform = (ref, part, xf) => {
    assert(transform(ref, part, xf), theme.id + ' failed transform for part ' + part);
    return true;
  };
  const part = cr.part.bind(cr);
  cr.part = (ref, id, opts) => {
    assert(cr.layers.get(ref).parts.size < 16, theme.id + ' exceeds cluster-render MeshLayer::kMaxParts');
    assert(part(ref, id, opts));
    return true;
  };
  cr.emit('ready');
  try {
    for (theme of BUNDLED_THEMES.filter(t => t.features.style !== 'crystal')) {
      const roadScene = ['alpine-gt','pacific-gt'].includes(theme.features.style);
      // Crystal Deck Nav has a second mesh with a camera of its own: the roads.
      const nav = theme.features.style === 'crystal-deck-nav';
      const deck = theme.features.style === 'crystal-deck' || nav;
      const classic = theme.features.style === 'classic-analog';
      // Chicane Pro has two more, of their own cameras: the map and the road ahead.
      const views = theme.features.style === 'm-bracket';
      const hyperion = theme.features.style === 'bmw-hyperion';
      for (camera of ['theme', 'cockpit', 'theme']) {
        t += 80;
        signals.set('vehicle.speed', camera === 'theme' ? 20 : 116, t);
        signals.set('engine.rpm', camera === 'theme' ? 1900 : 5800, t);
        signals.set('vehicle.drive_mode', camera === 'theme' ? 'COMFORT' : 'SPORT_PLUS', t);
        e.tick();
        const layers = Array.from(cr.layers.values());
        const meshes = layers.filter(l => l.kind === 'mesh');
        const mem = e.memoryStats();
        assert.strictEqual(layers.filter(l => l.kind !== 'asset').length, mem.layers);
        assert.strictEqual(meshes.length, classic ? 0 : views ? 3 : roadScene || (deck && !nav) ? 1 : 2);
        assert.strictEqual(meshes.length, mem.meshLayers);
        const ids = new Set();
        meshes.forEach(l => {
          assert(l.parts.size && l.parts.size <= 16);
          l.parts.forEach((p, id) => {
            assert(!ids.has(id) && p.geometry && p.geometry.readUInt32LE(5) === p.msg.ref);
            ids.add(id);
          });
          Object.values(l.uniforms).forEach(u => assert(l.parts.has(u.part), theme.id + ' misplaced ' + u.name));
          Object.values(l.binds).forEach(b => assert(l.parts.has(b.msg.part) && cr.layers.has(b.asset)));
          for (const key of ['x','y','w','h','fov','cx','cy','cz','crx','cry','crz'].slice(0, views ? 0 : nav ? 4 : 11)) {
            assert.strictEqual(l.opts[key], meshes[0].opts[key], theme.id + ' camera ' + key);
          }
        });
        assert.strictEqual(ids.size, mem.meshParts);
        if (roadScene || deck || classic || views) continue;
        const main = cr.layers.get(e.refs.mesh), extra = cr.layers.get(e.refs.extraMesh);
        if (hyperion) {
          assert(extra.opts.z < main.opts.z && extra.uniforms['31:u_scroll']);
          assert(main.uniforms['28:u_progress']);
          assert.strictEqual(main.parts.size, 14);
          assert.strictEqual(extra.parts.size, 1);
        } else {
          assert(extra.opts.z > main.opts.z && main.uniforms['1:u_scroll']);
          for (let id = 5; id <= 14; id++) assert(extra.parts.has(id));
          assert(extra.uniforms['9:u_angle'] && extra.uniforms['14:u_angle']);
        }
      }
    }
  } finally {
    e.stop();
    assert.strictEqual(cr.layers.size, 0);
  }
});

runTest('Protected and extra fit keep all instrument passes, moving readouts and Alpine dial clear', () => {
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  let theme, profile, strip, t=10000;
  const e = new Cluster3DEngine({
    client:cr, signals, themeProvider:()=>theme, panelFit:()=>profile, bottomStrip:()=>strip,
    enabled:()=>true, live:()=>true, settleMs:0, now:()=>t, log:{info(){},warn(){}}
  });
  const alpine = require(path.join(appDir,'alpine'));
  const spec = require(path.join(appDir,'app.json')).settings.find(s=>s.key==='panelFit');
  assert.strictEqual(spec.default,'protected');
  cr.emit('ready');
  try {
    for (theme of BUNDLED_THEMES.filter(t => t.features.style !== 'crystal')) for (strip of ['car','full']) for ([profile] of spec.options) {
      const h = strip === 'car' ? 646 : 720;
      const top = profile === 'original' ? 0 : profile === 'extra' ? 192 : 164;
      for (const mode of ['ADAPTIVE','SPORT_PLUS']) {
        t+=100;
        signals.set('vehicle.drive_mode', mode, t);
        signals.set('chassis.g.lateral',mode==='ADAPTIVE'?0:1.1,t);
        signals.set('chassis.g.longitudinal',-0.95,t);
        e.tick();
        const layer = ref => cr.layers.get(ref).opts;
        const rect = ref => { const b=layer(ref); return [b.x,b.y,b.w,b.h]; };
        assert.deepStrictEqual(rect(e.refs.backdrop),[0,0,1920,h]);
        if (strip==='car') assert.deepStrictEqual(rect(e.refs.band),[0,646,1920,16]);
        const mesh = cr.layers.get(e.refs.mesh);
        const isAlpine = theme.features.style==='alpine-gt', isPacific = theme.features.style==='pacific-gt';
        const isDeck = theme.features.style.startsWith('crystal-deck');
        const isClassic = theme.features.style==='classic-analog';
        for (const [id,l] of cr.layers) {
          if (l.kind==='asset' || id===e.refs.band || id===e.refs.backdrop) continue;
          const b=l.opts;
          assert(b.x>=0 && b.y>=0 && b.x+b.w<=1920 && b.y+b.h<=h,theme.id+' '+rect(id));
          if (isClassic && b.z === 20 && id!==e.refs.texts.speed.ref && Math.abs(b.x+b.w/2-960)<222) {
            // The whole screen starts under the accessory in every fit.
            assert(b.y >= (h-646)/2+192,theme.id+' '+rect(id));
          } else if (!isAlpine && !isPacific && l.kind === 'effect' && b.z === 20) {
            // Crystal Deck's speed stands in the open wing beside the accessory.
            const beside = isDeck && (b.x + b.w < 733 || b.x > 1187);
            assert(beside || b.y >= top,theme.id+' '+rect(id));
          }
        }
        if (isClassic) {
          assert.strictEqual(e.refs.mesh,0);
          assert.deepStrictEqual(rect(e.refs.halo),[748,182+(h-646)/2,424,428]);
          continue;
        }
        if (isPacific) {
          // Both sheets and the dial already clear the obstruction, so every
          // fit setting keeps the same placement.
          const inset=(h-646)/2;
          assert.deepStrictEqual(rect(e.refs.mesh),[0,inset,1920,646]);
          for (const key of Object.keys(e.refs.texts)) {
            const b=layer(e.refs.texts[key].ref), left=b.x, right=1920-b.x-b.w, edge=Math.min(left,right);
            assert(b.x+b.w<=738 || b.x>=1182 || b.y>=192,'Pacific '+key+' under the accessory');
            assert(b.y-inset>=215*Math.pow(Math.max(0,1-edge/670),2.65),'Pacific '+key+' under the bezel');
          }
          continue;
        }
        if (isAlpine) {
          const pose = name => mesh.parts.get(1+alpine.parts.findIndex(p=>p[0]===name)).transform;
          const dial=pose('dial'), cy=h/2-256*dial.ty, radius=247*dial.sy/.8;
          assert(cy-radius>=top-.01 && cy+radius<h);
          for (const p of ['marks','hand','numbers']) assert.strictEqual(pose(p).ty,dial.ty);
          const textBox = key=>layer(e.refs.texts[key].ref);
          assert(Math.abs(textBox('speed').x+textBox('speed').w/2-960)<=1);
          assert(Math.abs(textBox('speed').y-(cy-80*dial.sy/.8))<=1);
          assert(textBox('mode').x>=(top?260:151) && textBox('mode').y>=(top?124:76));
          assert(textBox('page').y+textBox('page').h<textBox('label0').y);
          assert.deepStrictEqual(rect(e.refs.mesh),[0,(h-646)/2,1920,646]);
        } else if (theme.features.style === 'm-bracket') {
          // One panel pixel per pixel in every fit. The center stays below the accessory.
          assert.deepStrictEqual(rect(e.refs.mesh),[0,0,1920,h]);
          Object.keys(e.refs.texts).forEach(key => {
            const b = layer(e.refs.texts[key].ref);
            if (b.x < 1182 && b.x + b.w > 738) assert(b.y + b.h*.2 >= Math.max(top,192), key);
          });
        } else if (isDeck) {
          const scale = profile === 'extra' ? .953 : 1, y = (h-646)/2 + (profile === 'extra' ? 30 : 0);
          assert.deepStrictEqual(rect(e.refs.mesh),[0,y,1920,Math.round(646*scale)]);
          assert.deepStrictEqual(cr.layers.get(e.refs.backdrop).uniforms['0:u_fit'].v,y+' '+scale);
        } else {
          assert.deepStrictEqual(rect(e.refs.mesh),top ? [0,(h-646)/2,1920,646] : [0,0,1920,h]);
          const box = key => layer(e.refs.texts[key].ref);
          if (top) {
            assert(box('bottomBar').h >= 28);
            assert(box('speedVal').h >= 64);
            if (theme.features.style === 'bmw-hyperion') {
              assert(box('lHdr').x < 240 && box('rHdr').x > 1340);
              assert(box('modeHdr').y + box('modeHdr').h <= box('speedVal').y);
              assert(box('speedVal').y + box('speedVal').h <= box('speedUnit').y);
              assert(mesh.parts.get(27).transform.sx >= 1);
            } else {
              const dials=cr.layers.get(e.refs.extraMesh).parts;
              for (const [id,key] of [[5,'speedVal'],[10,'rpmVal']]) {
                const dial=dials.get(id).transform;
                assert(dial.sx >= .9 && dial.sx === dial.sy);
                const projected=960+mesh.opts.h*dial.tx/(2*(mesh.opts.cz-dial.tz)*Math.tan(mesh.opts.fov*Math.PI/360));
                assert(Math.abs(projected-box(key).x-box(key).w/2)<1,theme.id+' '+key);
                for (let k=id+1;k<id+5;k++) for(const axis of ['tx','ty','sx','sy','ry'])
                  assert.strictEqual(dials.get(k).transform[axis],dial[axis]);
              }
              assert(box('modeHdr').y+box('modeHdr').h<=box('gear').y);
              assert(box('bcLine1').y+box('bcLine1').h<=box('bcLine2').y);
              assert(box('bcLine2').y+box('bcLine2').h<box('bottomBar').y);
            }
          }
          assert.deepStrictEqual(rect(e.refs.mesh),rect(e.refs.extraMesh));
        }
      }
    }
  } finally { e.stop(); }
});

runTest('Fitted gauges and Hyperion ribbon clear the estimated G12 mask at every camera preset', () => {
  const cr=new ClusterRender('cluster_3d'), signals=new SignalStore();
  let theme, profile, camera, now=10000;
  const e=new Cluster3DEngine({client:cr, signals, themeProvider:()=>theme,
    panelFit:()=>profile, cameraKey:()=>camera, now:()=>now,
    enabled:()=>true, live:()=>true, settleMs:0, log:{info(){},warn(){}}});
  cr.emit('ready');
  signals.set('vehicle.drive_mode','SPORT_PLUS');
  signals.set('vehicle.speed',180);
  // Project the real part vertices in the same rotation order as the tester.
  function check(id,name) {
    const layer=cr.layers.get(e._partLayer(id));
    const cam=layer.opts, xf=layer.parts.get(id).transform;
    const pts=e.geoBundle.parts[name].positions;
    const rot=degrees=>{const a=(degrees||0)*Math.PI/180; return [Math.cos(a),Math.sin(a)];};
    const [c,s]=rot(xf.ry), [a,b]=rot(xf.rx), [p,q]=rot(xf.rz);
    const [u,v]=rot(-cam.crx), [d,f]=rot(-cam.cry), [j,k]=rot(-cam.crz);
    const px=cam.h/2/Math.tan(cam.fov*Math.PI/360);
    const top=profile==='extra'?192:164;
    let clearance=Infinity;
    for (let i=0;i<pts.length;i+=3) {
      let x=pts[i]*(xf.sx||1), y=pts[i+1]*(xf.sy||1), z=pts[i+2]*(xf.sz||1);
      [x,y]=[x*p-y*q,x*q+y*p];
      [y,z]=[y*a-z*b,y*b+z*a];
      [x,z]=[x*c+z*s,-x*s+z*c];
      x+=(xf.tx||0)-cam.cx; y+=(xf.ty||0)-cam.cy; z+=(xf.tz||0)-cam.cz;
      [x,y]=[x*j-y*k,x*k+y*j];
      [x,z]=[x*d+z*f,-x*f+z*d];
      [y,z]=[y*u-z*v,y*v+z*u];
      x=960-x*px/z; y=cam.h/2+y*px/z;
      const edge=Math.min(x,1920-x);
      const bezel=215*Math.pow(Math.max(0,1-edge/670),2.65);
      clearance=Math.min(clearance, edge, cam.h-y, y-bezel, Math.abs(x-960)<222 ? y-top : Infinity);
    }
    assert(clearance>=0,[theme.id,profile,camera,name,clearance].join(' '));
  }
  try {
    for(theme of BUNDLED_THEMES.filter(t=>!['alpine-gt','pacific-gt','crystal','crystal-deck','crystal-deck-nav','classic-analog','m-bracket'].includes(t.features.style)))
      for(profile of ['protected','extra']) for(camera of ['theme',...Object.keys(CAMERAS)])
        for(const [gx,gy] of [[0,0],[1.2,-1.2],[-1.2,1.2],[1.2,1.2],[-1.2,-1.2]]) {
          signals.set('chassis.g.lateral',gx); signals.set('chassis.g.longitudinal',gy);
          now+=200; e.tick(); now+=200; e.tick();
          if(theme.features.style==='bmw-hyperion') {
            check(27,'canopyFrame'); check(29,'canopyLabels');
            check(34,'leftWingFrame'); check(36,'rightWingFrame');
          } else {
            check(5,'leftHousing'); check(10,'rightHousing');
            check(8,'leftLabels'); check(13,'rightLabels');
            check(15,'fuelHousing'); check(18,'oilHousing');
            if (theme.features.shiftBar) {
              check(3,'shiftBar');
              if (theme.features.style==='round') check(2,'centerBridge');
            }
            if (theme.features.style==='m5-horseshoe') check(23,'mEmblem');
          }
        }
  } finally { e.stop(); }
});

runTest('Engine hot-swaps palettes, camera presets, and BC pages without dropping/rebuilding layers', () => {
  const cr = new ClusterRender('cluster_3d');
  const store = new SignalStore();
  let t = 5000;
  let pal = 'motorsport';
  let cam = 'cockpit';
  let bcPage = 0;
  const eng = new Cluster3DEngine({
    client: cr,
    log: { info: () => {}, warn: () => {} },
    signals: store,
    enabled: () => true,
    live: () => true,
    paletteKey: () => pal,
    cameraKey: () => cam,
    bcPageIndex: () => bcPage,
    settleMs: 0,
    now: () => t,
  });
  eng.tick();
  const meshRef1 = eng.refs.mesh;
  assert(meshRef1 > 0);

  Object.keys(PALETTES).forEach((p) => {
    pal = p;
    t += 20;
    eng.tick();
    assert.strictEqual(eng.refs.mesh, meshRef1, 'Palette swap must not recreate mesh layer');
  });
  Object.keys(CAMERAS).forEach((c) => {
    cam = c;
    t += 20;
    eng.tick();
    assert.strictEqual(eng.refs.mesh, meshRef1, 'Camera swap must not recreate mesh layer');
  });
  for (let i = 0; i < BC_PAGES.length; i++) {
    bcPage = i;
    t += 40;
    eng.tick();
    t += 40;
    eng.tick();
    assert.strictEqual(eng.refs.mesh, meshRef1, 'BC page swap must not recreate mesh layer');
  }
  eng.stop();
});

runTest('ThemeStore + RepoManager parse community repos, verify SHA-256, and install/remove cleanly', () => {
  assert.strictEqual(parseRepo('alice/bmw-3d-themes'), 'alice/bmw-3d-themes');
  assert.strictEqual(parseRepo('https://github.com/alice/bmw-3d-themes.git'), 'alice/bmw-3d-themes');
  assert.strictEqual(parseRepo('bad/repo/extra'), null);
  assert.strictEqual(parseRepo('../evil'), null);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'c3d-test-'));
  const store = new ThemeStore(tmp, { info: () => {}, warn: () => {} });
  assert.strictEqual(store.list().length, BUNDLED_THEMES.length);

  const customTheme = Object.assign({}, BUNDLED_THEMES[0], { id: 'community-neon-3d', name: 'Community Neon 3D' });
  const rawThemeBuf = Buffer.from(JSON.stringify(customTheme), 'utf8');
  const sha = crypto.createHash('sha256').update(rawThemeBuf).digest('hex');
  const catalogBuf = Buffer.from(JSON.stringify({
    schema: 'cluster3d-catalog-v1',
    name: 'Alice 3D Repo',
    themes: [{ id: 'community-neon-3d', name: 'Community Neon 3D', version: '1.0.0', file: 'themes/neon.json', sha256: sha }],
  }), 'utf8');

  const fakeGet = (url, opts, cb) => {
    if (url.indexOf('alice/bmw-3d-themes') >= 0 && url.endsWith('catalog.json')) return cb(null, catalogBuf);
    if (url.indexOf('alice/bmw-3d-themes') >= 0 && url.endsWith('themes/neon.json')) return cb(null, rawThemeBuf);
    cb(new Error('404'));
  };

  const rm = new RepoManager({ dataDir: tmp, themeStore: store, log: { info: () => {}, warn: () => {} }, get: fakeGet, readLease: () => null });
  assert.strictEqual(rm.defaultRepo, 'Raslin777/Cluster-3D-Themes');
  assert.strictEqual(rm.addRepo('raslin777/cluster-3d-themes').ok, false);
  assert.strictEqual(rm.addRepo('alice/bmw-3d-themes').ok, true);
  assert.strictEqual(rm.addRepo('alice/bmw-3d-themes').ok, false);
  assert.strictEqual(rm.listRepos().length, 2);

  // Sync catalog + install remote theme with SHA-256 verification
  return rm.refreshAll().then(() => {
    const remote = rm.remoteThemes();
    assert.strictEqual(remote.length, 1);
    return rm.installRemote(remote[0]);
  }).then((saved) => {
    assert.strictEqual(saved.id, 'community-neon-3d');
    assert.strictEqual(store.get('community-neon-3d').name, 'Community Neon 3D');
    assert.strictEqual(store.remove('community-neon-3d'), true);
    assert.strictEqual(rm.removeRepo('alice/bmw-3d-themes').ok, true);
    assert.strictEqual(rm.removeRepo(rm.defaultRepo).ok, false);
  });
});

runTest('Frame monitor keeps raw intervals, rolling percentiles, spikes and time-weighted FPS', () => {
  const m = new FrameMonitor();
  m.record(0, 1);
  for (let i = 1; i <= 19; i++) m.record(i * 16, i * 16 + 2);
  m.record(504, 506);
  const p = m.snapshot(507);
  assert.strictEqual(p.fps, 20000 / 504);
  assert.strictEqual(p.mean, 25.2);
  assert.strictEqual(p.work, 2);
  assert.strictEqual(p.p95, 16);
  assert.strictEqual(p.max, 200);
  assert.strictEqual(p.peaks[9], 200);
  for (let i = 1; i <= 120; i++) m.record(504 + i * 20, 507 + i * 20);
  const next = m.snapshot(3000);
  assert.strictEqual(next.fps, 50);
  assert.strictEqual(next.count, 120);
  assert.strictEqual(next.peaks.length, 60);
  assert(next.peaks.every(ms => ms === 20));
  m.record(NaN, 0);
  assert.strictEqual(m.snapshot(3100).count, 0);
});

runTest('Memory sampling is rate-limited and missing readings never show a fake zero', () => {
  let calls = 0;
  const m = new FrameMonitor(() => {
    if (++calls > 1) throw Error('unsupported');
    return { rss: 1234567, heapUsed: 54321 };
  });
  assert.strictEqual(m.snapshot(0).rss, 1234567);
  assert.strictEqual(m.snapshot(999).heap, 54321);
  assert.strictEqual(calls, 1);
  assert.strictEqual(m.snapshot(1000).rss, null);
  assert.strictEqual(m.snapshot(1001).heap, null);
  assert.strictEqual(calls, 2);
});

runTest('Performance is opt-in, measures only shown updates and never adds a cluster layer', () => {
  const spec = require(path.join(appDir, 'app.json'));
  assert.strictEqual(spec.settings.find(s => s.key === 'performanceMonitor').default, 'off');
  const cr = new ClusterRender('cluster_3d');
  let time = 0, reads = 0;
  const engine = new Cluster3DEngine({
    client: cr, signals: new SignalStore(), settleMs: 0, enabled: () => true, live: () => true,
    log: { info() {}, warn() {} }, now: () => time, monotonicMs: () => { reads++; return time; }
  });
  cr.emit('ready');
  engine.tick();
  assert.strictEqual(engine.status().performance, null);
  assert.strictEqual(reads, 0);
  const layers = Array.from(cr.layers.keys());
  engine.setPerformanceMonitor(true);
  engine.tick();
  time += 500;
  engine.tick();
  assert.strictEqual(engine.status().performance.count, 0);
  cr.emit('target', 'panel', 'shown');
  engine.tick();
  time += 200;
  engine.tick();
  assert.strictEqual(engine.status().performance.fps, 5);
  assert.strictEqual(engine.status(false).performance, null);
  cr.emit('target', 'panel', 'hidden');
  assert.strictEqual(engine.status().performance.count, 0);
  time += 15000;
  cr.emit('target', 'panel', 'shown');
  engine.tick();
  time += 20;
  engine.tick();
  assert.strictEqual(engine.status().performance.max, 20);
  cr.emit('disconnected');
  assert.strictEqual(engine.status().performance.count, 0);
  engine.setPerformanceMonitor(false);
  const before = reads;
  engine.tick();
  assert.strictEqual(engine.status().monitoring, false);
  assert.strictEqual(before, reads);
  assert.deepStrictEqual(Array.from(cr.layers.keys()), layers);
  engine.stop();
});

runTest('page.js renders standard tabs, keyboard and optional Performance tab with hit boxes', () => {
  const ops = [];
  const fakeCv = { clear: () => ops.push(1), rrect: () => ops.push(2), text: () => ops.push(3) };
  const baseSt = {
    version: '0.2.0', showing: true, activeThemeId: 'm-motorsport-3d',
    themes: BUNDLED_THEMES, remoteThemes: [], repos: [{ repo: 'Raslin777/Cluster-3D-Themes', official: true, state: 'ok', count: 12 }],
    engine: { connected: true, shown: true, targetShown: true, failed: false, held: false, themeName: 'M Motorsport 3D', camera: 'Theme (15°)', bcPage: '3D ROAD', memory: { layers: 12, maxLayers: 64, meshParts: 20, triangles: 6468, indices: 19404, maxIndicesPerMesh: 393216, geometryBytes: 243000, rendererBytes: 930000, maxRendererBytes: 16777216, budget: { capKb: 5500 } } },
    vehicle: { demo: true, bc: { pressCount: 1, lastPressedBit: 1, lastByte: 0, baseline: 0 }, values: {} },
  };
  [0, 1, 2].forEach((tab) => {
    const r = page.drawPage(fakeCv, Object.assign({}, baseSt, { tab: tab, typing: null }));
    assert(r.hits.length >= 4, 'Tab ' + tab + ' missing interactive hit boxes');
    assert(!r.hits.some(h => h.action === 'tab' && h.payload === page.PERFORMANCE));
  });
  const kb = page.drawPage(fakeCv, Object.assign({}, baseSt, { tab: 2, typing: 'alice/' }));
  assert(kb.hits.length > 35, 'On-screen keyboard missing key hit boxes');
  baseSt.tab = page.PERFORMANCE;
  baseSt.engine.monitoring = true;
  const m = new FrameMonitor(() => ({}));
  const labels = [];
  fakeCv.text = s => labels.push(s);
  baseSt.engine.performance = m.snapshot(0);
  const perf = page.drawPage(fakeCv, baseSt);
  assert(perf.hits.some(h => h.action === 'tab' && h.payload === page.PERFORMANCE));
  assert(labels.includes('APP FPS') && labels.includes('Unavailable'));
  m.record(10, 11);
  m.record(30, 31);
  baseSt.engine.performance = Object.assign({browser:true}, m.snapshot(50));
  page.drawPage(fakeCv, baseSt);
  assert(labels.includes('BROWSER FPS') && labels.includes('50.0'));
  assert(!labels.some(s => /NaN|undefined|Infinity/.test(s)));
});

runTest('All 25 BMW F90 M5 3D horseshoe part geometries are valid and well under cluster-render limits', () => {
  [{ speedMax: 200, hasHub: true, symmetricBars: false },
   { speedMax: 200, hasHub: false, symmetricBars: true },
   { speedMax: 300, hasHub: false, symmetricBars: false }].forEach((cfg) => {
    const bundle = buildM5Geometries(fontM5Metrics, cfg);
    assert.strictEqual(bundle.stats.partCount, 25);
    assert(bundle.stats.totalIndices < 393216, 'M5 exceeds mesh layer index cap');
    assert(bundle.stats.totalBytes < 1024 * 1024, 'M5 geometry unexpectedly large: ' + bundle.stats.totalBytes);
    Object.keys(bundle.parts).forEach((k) => {
      const g = bundle.parts[k];
      const v = g.positions.length / 3;
      assert(Number.isInteger(v) && v >= 1 && v <= 65535, k + ' invalid vertex count ' + v);
      assert(g.indices.length >= 3 && g.indices.length % 3 === 0, k + ' indices not whole triangles');
      for (let i = 0; i < g.positions.length; i++) assert(isFinite(g.positions[i]), k + ' non-finite pos');
      for (let i = 0; i < g.indices.length; i++) assert(g.indices[i] < v, k + ' index out of range');
    });
  });
});

runTest('All 23 BMW Vision Neue-M 3D geometries and RGBA8 studio textures stay well within 16 MiB limits', () => {
  [200, 300].forEach((speedMax) => {
    const bundle = buildVisionGeometries(fontM5Metrics, { speedMax: speedMax });
    assert.strictEqual(bundle.stats.partCount, 23);
    assert(bundle.stats.totalIndices < 393216, 'Vision exceeds mesh index cap');
    Object.keys(bundle.parts).forEach((k) => {
      const g = bundle.parts[k];
      const v = g.positions.length / 3;
      assert(Number.isInteger(v) && v >= 1 && v <= 65535, k + ' invalid vertex count ' + v);
      assert(g.indices.length >= 3 && g.indices.length % 3 === 0, k + ' indices not whole triangles');
      for (let i = 0; i < g.positions.length; i++) assert(isFinite(g.positions[i]), k + ' non-finite pos');
      for (let i = 0; i < g.indices.length; i++) assert(g.indices[i] < v, k + ' index out of range');
    });
  });
  assert.strictEqual(fs.statSync(path.join(appDir, 'vision_mat.wad')).size, 512 * 512 * 4);
  assert.strictEqual(require(path.join(appDir, 'packed'))('vision_emblem.wad').length, 512 * 256 * 4);
});

runTest('All 15 BMW Monolith Hyperion 3D panoramic geometries (including 3D BMW coupe) are valid', () => {
  const bundle = buildHyperionGeometries(fontM5Metrics);
  assert.strictEqual(bundle.stats.partCount, 15);
  assert(bundle.stats.totalIndices < 393216, 'Hyperion exceeds mesh index cap');
  Object.keys(bundle.parts).forEach((k) => {
    const g = bundle.parts[k];
    const v = g.positions.length / 3;
    assert(Number.isInteger(v) && v >= 1 && v <= 65535, k + ' invalid vertex count ' + v);
    assert(g.indices.length >= 3 && g.indices.length % 3 === 0, k + ' indices not whole triangles');
    for (let i = 0; i < g.positions.length; i++) assert(isFinite(g.positions[i]), k + ' non-finite pos');
    for (let i = 0; i < g.indices.length; i++) assert(g.indices[i] < v, k + ' index out of range');
  });
});

runTest('Hyperion pairs the bars without changing their corners, UVs or independent readings', () => {
  const theme = BUNDLED_THEMES.find(t => t.id === 'bmw-hyperion-3d');
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  let now = 10000;
  const e = new Cluster3DEngine({
    client: cr, signals, themeProvider: () => theme, now: () => now,
    enabled: () => true, live: () => true, settleMs: 0, log: { info(){}, warn(){} }
  });
  const geos = buildHyperionGeometries(fontM5Metrics).parts;
  function checkRows(g, centers, h) {
    assert.deepStrictEqual(Array.from(g.indices), [0,1,2,0,2,3,4,5,6,4,6,7]);
    centers.forEach((y,row) => {
      for (let k=0; k<4; k++) {
        const i=row*4+k, u=+(k===1 || k===2), v=+(k>=2);
        assert.deepStrictEqual(Array.from(g.texcoords.slice(i*2,i*2+2)),[u,v+2*row]);
        const xyz = [u ? .56 : -.56, y + (v ? h : -h), .035];
        xyz.forEach((value,j) => assert(Math.abs(value-g.positions[3*i+j])<1e-6));
      }
    });
  }
  checkRows(geos.powerBars, [0,-.43], .036);
  checkRows(geos.thermalBars, [-.22,-.47], .032);
  try {
    signals.set('engine.boost',1.5,now);
    signals.set('fuel.level',27,now);
    signals.set('engine.oil.temp',105,now);
    signals.set('engine.coolant.temp',95,now);
    for (let i=0; i<25; ++i) { now+=80; e.tick(); }
    const uniforms=cr.layers.get(e.refs.mesh).uniforms;
    const get=key=>uniforms[key].v.split(' ').map(Number);
    assert.deepStrictEqual(get('37:u_bar_kind'),[0,1]);
    assert.deepStrictEqual(get('38:u_bar_kind'),[2,2]);
    assert.deepStrictEqual(get('37:u_progress'),[.8,.27]);
    assert(e.lastText.lLine1.includes('+21.8 PSI'));
    assert.deepStrictEqual(get('38:u_progress'),[.35,.6]);
    signals.set('engine.boost',0,now);
    signals.set('engine.coolant.temp',110,now);
    now+=40; e.tick();
    assert.deepStrictEqual(get('37:u_progress'),[.2,.27]);
    assert.deepStrictEqual(get('38:u_progress'),[.35,.8]);
  } finally { e.stop(); }
});

runTest('Alpine GT has registered geometry, complete BC pages and matching catalog data', () => {
  const scene = require(path.join(appDir, 'alpine'));
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  assert.deepStrictEqual(sanitizeTheme(theme), theme);
  const repo = path.resolve(appDir, '../../../Cluster-3D-Themes');
  if (fs.existsSync(path.join(repo, 'catalog.json'))) {
    const entry = require(path.join(repo, 'catalog.json')).themes.find(t => t.id === theme.id);
    const raw = fs.readFileSync(path.join(repo, entry.file));
    assert.deepStrictEqual(JSON.parse(raw), theme);
    assert.strictEqual(crypto.createHash('sha256').update(raw).digest('hex'), entry.sha256);
  }
  const bundle = require(path.join(appDir, 'alpine_mesh')).buildAlpine(fontMetrics);
  assert.strictEqual(bundle.stats.partCount, scene.parts.length);
  assert(bundle.stats.totalIndices < 393216);
  scene.parts.forEach(part => {
    const g = bundle.parts[part[0]];
    assert(g.positions.length / 3 < 65536);
    assert(g.indices.length % 3 === 0 && g.indices.length > 0);
    assert(g.indices.every(i => i < g.positions.length / 3));
    Object.keys(g).forEach(k => assert(g[k].every(Number.isFinite), part[0] + ' ' + k));
  });
  const car = { speed: 123, rpm: 6600, mode: 'SPORT_PLUS', gear: '4', prog: 'M', fuel: 9,
    oil: 100, rangeKm: 100, gx: .42, gy: -.2, sceneryMetres: 6.4, tripKm: 10 };
  const render = (c, km, n) => scene.frame(theme, c, km, n, '12:24', theme.camera);
  const a = render(car, false, 0);
  assert.strictEqual(a.text.value2[0].text, '212');
  assert.strictEqual(a.text.range[1].text, '62 mi');
  assert.strictEqual(a.text.rpm[0].text, 'SHIFT');
  assert.strictEqual(a.uniform('bg','state')[1], 1);
  assert.strictEqual(render(car, true, 2).text.value0[0].text, '10.0');
  assert.strictEqual(render(car, true, 3).uniform('scope','alpha')[0], 1);
  assert.strictEqual(render({}, false, 0).text.speed[0].text, '--');
  assert.strictEqual(render({}, false, 3).uniform('scope','alpha')[0], 0);
});

runTest('Alpine GT keeps only the centered roundel and M plate on the trunk', () => {
  const mesh = require(path.join(appDir,'alpine_mesh')).buildAlpine(fontMetrics).parts.sedan;
  const roundel = [], plate = [];
  for (let i=0; i<mesh.colors.length; i+=4) {
    const m = mesh.colors[i];
    assert(![57,104].includes(mesh.colors[i+1]), 'rear lettering was retained');
    if ((m !== 11 && m !== 33) || mesh.positions[3*i/4+2] < -.15) continue;
    assert.strictEqual(mesh.colors[i+3],5);
    (m === 11 ? roundel : plate).push(mesh.positions[3*i/4]*256.02416);
  }
  [roundel, plate].forEach((xs, i) => {
    assert(xs.length >= 4 && Math.max(...xs) > (i ? 24 : 3));
    assert(Math.abs(Math.max(...xs)+Math.min(...xs)) < 1);
  });
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  assert(!/\b\d{3}i\b/i.test(theme.description));
});

runTest('An installed Alpine GT 2.4.0 keeps its materials and shows the current description and preview', () => {
  const {previewKey} = require(path.join(appDir,'theme_gallery'));
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  const old = Object.assign({},theme,{version:'2.4.0',description:'Old model description',
    _source:'Raslin777/Cluster-3D-Themes',_catalogHash:'7460600320c8ac49d075ac4e73b6745f6289867d2e2d8c1f42cdcf5fea8ef554'});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'alpine-metadata-'));
  try {
    fs.mkdirSync(path.join(dir,'themes'));
    fs.writeFileSync(path.join(dir,'themes',old.id+'.json'),JSON.stringify(old));
    const saved = new ThemeStore(dir).get(old.id);
    assert.strictEqual(saved.description,theme.description);
    assert.strictEqual(saved.version,old.version);
    assert.deepStrictEqual(saved.materials,old.materials);
    assert.strictEqual(previewKey(saved,false),theme.id);
    assert.strictEqual(previewKey(Object.assign({},saved,{_source:'unrelated/repo'}),false),null);
    assert.strictEqual(previewKey(Object.assign({},saved,{_catalogHash:'bad'}),false),null);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

runTest('Alpine vehicle selection loads a single complete rig, including wheels, lids and glazing', () => {
  const garage = require(path.join(appDir, 'garage'));
  const setting = require(path.join(appDir, 'app.json')).settings.find(s => s.key === 'alpineVehicle');
  const options = setting.options.map(pair => pair[0]);
  assert.deepStrictEqual(options, ['g12','g87','g80','m5','m8','g30','x3','x5','x6']);
  assert.strictEqual(setting.default, 'g12');
  for (const bad of [undefined, null, '../app', 'constructor', {}]) assert.strictEqual(garage.select(bad), setting.default);
  const theme = BUNDLED_THEMES.find(t=>t.features.style==='alpine-gt');
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  let vehicle;
  const engine = new Cluster3DEngine({client:cr, signals, themeProvider:()=>theme, enabled:()=>true, live:()=>true,
    alpineVehicle:()=>vehicle, settleMs:0, log:{info(){},warn(){}}});
  const other = engine._geoSigFor(BUNDLED_THEMES[0],200);
  const distinct = new Set();
  try {
    cr.emit('ready');
    for (vehicle of options.concat('g12')) {
      engine.tick();
      assert(engine.shown && !engine.failed, vehicle + ' failed to mount');
      assert.strictEqual(engine._geoSigFor(BUNDLED_THEMES[0],200), other);
      const {parts,stats} = engine.geoBundle;
      assert.strictEqual(stats.partCount,15);
      assert(stats.totalIndices <= 340000 && stats.totalBytes < 4.4*1024*1024, vehicle);
      distinct.add(stats.totalIndices);
      const coupe = vehicle === 'g87' || vehicle === 'm8';
      for(const geo of [parts.sedan,parts.glazing]){
        const n=geo.positions.length/3;
        assert(n<65536 && geo.indices.length<196605);
        const motion = new Set(), materials = new Set();
        for(let i=0;i<geo.indices.length;i+=3){
          const v=geo.indices[i], id=geo.colors[4*v+3];
          for(let j=i;j<i+3;j++){
            const index=geo.indices[j];
            assert(index<n && geo.colors[4*index+3]===id);
          }
          motion.add(id); materials.add(geo.colors[4*v]);
        }
        for(const id of [1,2,3,4]) assert.strictEqual(motion.has(id),id<=2 || !coupe,vehicle+' door '+id);
        if(geo===parts.sedan){
          for(const id of [5,6,7,8,9,10,11,12]) assert(motion.has(id),vehicle+' hinge '+id);
          for(const id of [8,9,11,13,14,19,33]) assert(materials.has(id),vehicle+' material '+id);
          for(let i=0;i<n;i++){
            const id=geo.colors[4*i+3];
            if(id<7 || id>10) continue;
            const y=geo.positions[3*i+1]*256.02416-geo.colors[4*i+2];
            const z=geo.positions[3*i+2]*256.02416-geo.texcoords[2*i+1];
            assert(Math.hypot(y,z)<55,vehicle+' wheel includes bodywork');
          }
        } else {
          assert(motion.has(13) && materials.has(34));
          if(vehicle[0]==='x') assert(motion.has(5),vehicle+' tailgate');
        }
      }
    }
    assert.strictEqual(distinct.size,options.length);
  } finally { engine.stop(); }
});

runTest('Alpine shares terrain stations within the mesh budget and wraps only outside the visible pass', () => {
  const {parts, stats} = require(path.join(appDir,'alpine_mesh')).buildAlpine(fontMetrics);
  // Track the environment separately so the vehicle choice cannot hide growth.
  assert.strictEqual(stats.partCount,15);
  const env = Object.assign({}, parts);
  delete env.sedan; delete env.glazing;
  const budget = require(path.join(appDir, 'mesh_builder')).packStats(env);
  assert(budget.totalVertices <= 50000 && budget.totalTriangles <= 53000);
  assert(budget.totalBytes <= 1.8*1024*1024);
  const {positions, texcoords, indices} = parts.mountains;
  const stations = new Map();
  for(let i=0;i<positions.length/3;i++){
    const x=positions[3*i], period=positions[3*i+2];
    const end=texcoords[2*i], offset=texcoords[2*i+1];
    assert(offset<=0 && offset>=-period*.05);
    const station=(end+offset)%period;
    const key=[period,Math.sign(x),station,parts.mountains.colors[i*4+1]].join('/');
    const location=[x,positions[3*i+1]];
    if(stations.has(key)) assert.deepStrictEqual(stations.get(key),location);
    else stations.set(key,location);
    // At the wrap, even the nearest point is beyond both display edges
    // after the maximum steering displacement.
    assert(Math.abs(x)*370/(.008*period)>759-352+164);
  }
  assert.strictEqual(stations.size,4*2*160*9);
  for(let i=0;i<indices.length;i+=3){
    const end=j=>texcoords[indices[i+j]*2];
    assert(end(0)===end(1) && end(1)===end(2),'triangle spanned a wrap boundary');
  }
});

runTest('Alpine GT fog moves at rest, follows the headlamps and leaves the roundel and readouts separate', () => {
  const scene = require(path.join(appDir, 'alpine'));
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  const index = key => scene.parts.findIndex(p => p[0] === key);
  assert(index('forest') < index('fog') && index('fog') < index('sedan'));
  assert(index('sedan') < index('rain') && index('rain') < index('dial'));
  const emblem = scene.parts[index('emblem')];
  assert.strictEqual(emblem[2], 'ALPINE_ROUNDEL');
  assert.strictEqual(emblem[3], null);
  for (const name of ['travel','light','fog','beams']) assert(scene.parts[index('fog')][4].includes(name));
  const render = (t, fog, rain, metres) => scene.frame(theme, {
    effects:scene.effects(null,'off',rain,t), speed:0, rpm:920, sceneryMetres:metres,
    steer:-36, highBeam:true, lowLeft:true, lowRight:true, fog
  },false,0,'21:00',theme.camera);
  const a = render(1000,undefined,0,0), b = render(2500,undefined,0,0);
  assert.notDeepStrictEqual(a.uniform('fog','fog'), b.uniform('fog','fog'));
  assert.deepStrictEqual(a.uniform('fog','travel'), b.uniform('fog','travel'));
  assert.deepStrictEqual(a.text,b.text);
  assert.deepStrictEqual(a.uniform('fog','beams'), a.uniform('road','beams'));
  assert.strictEqual(a.uniform('fog','beams')[2],1);
  assert.strictEqual(render(1000,0,1,0).uniform('fog','fog')[0],0);
  assert.strictEqual(render(1000,2,0,0).uniform('fog','fog')[0],1);
  assert(render(1000,undefined,1,0).uniform('fog','fog')[0] > a.uniform('fog','fog')[0]);
  assert.deepStrictEqual(render(129000,undefined,0,0).uniform('fog','fog'),a.uniform('fog','fog'));
  assert.strictEqual(render(1000,1,0,30).uniform('fog','travel')[0],30);
  assert.strictEqual(a.uniform('emblem','alpha')[0],1);
});

runTest('Alpine GT shift boundary, dial alignment and speed-linked travel', () => {
  const scene = require(path.join(appDir, 'alpine'));
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  const render = (rpm, metres) => scene.frame(theme,
    {speed: 72, rpm: rpm, sceneryMetres: metres}, true, 0, '09:12', theme.camera);
  assert.strictEqual(render(5299, 0).text.rpm[0].text, '5299');
  assert.strictEqual(render(5300, 0).text.rpm[0].text, 'PREP');
  assert.strictEqual(render(5999, 0).text.rpm[0].text, 'PREP');
  const shift = render(6000, 0);
  assert.strictEqual(shift.text.rpm[0].text, 'SHIFT');
  assert.deepStrictEqual(shift.uniform('dial', 'tach'), [.75, .75, 1, 1]);
  assert.strictEqual(shift.transforms.hand.rz, 20);
  ['dial', 'marks', 'hand', 'numbers', 'emblem'].forEach(k => {
    assert.strictEqual(shift.transforms[k].sx, .8);
    assert.strictEqual(shift.transforms[k].sy, .8);
  });
  assert.strictEqual(scene.advance(10, 0, 500), 10);
  assert.strictEqual(scene.advance(10, 20, 500), 20);
  assert.strictEqual(scene.advance(10, 40, 500), 30);
  assert.strictEqual(scene.advance(3838, 20, 100), 0);
  const moving = render(4900, scene.advance(0, 20, 500));
  assert.strictEqual(moving.uniform('mountains', 'travel')[0], 10);
  assert.strictEqual(moving.uniform('forest', 'travel')[0], 10);
  assert.strictEqual(moving.uniform('road', 'drive')[0], 10);
  const wrapped = render(4900, 48);
  assert.strictEqual(wrapped.uniform('road', 'drive')[0], 0);
  assert.strictEqual(wrapped.uniform('mountains', 'travel')[0], 48);
});

runTest('BMW panel events decode both contact wrappers and isolate all six switches', () => {
  class PanelCar {
    constructor(ctx, groups, extra) { this.fields=extra['de.bmw.body.DoorsWindowsRoofMirrors']; }
    onSample() {}
  }
  const vehicle=require(path.join(appDir,'vehicle')).startVehicle({}, {Car:PanelCar});
  const spec=require(path.join(appDir,'app.json')).signals['de.bmw.body.DoorsWindowsRoofMirrors'];
  const switches=[
    ['fl','statusDoorSwitchDRD','FAT_IST'],
    ['fr','statusDoorSwitchPSD','BEIFAHRERTUER_IST'],
    ['rl','statusDoorSwitchDRDR','FATH_IST'],
    ['rr','statusDoorSwitchPSDR','BFTH_IST'],
    ['trunk','statusContactBootLid','HK_IST'],
    ['hood','statusContactBonnet','MOTORHAUBE'],
  ];
  try {
    for (const name of ['CentralLockingSystemAndPanelStatus','CentralLockingSystemAndPanelStatus2']) {
      assert.strictEqual(spec[name],'s');
      const send=vehicle.car.fields[name];
      for(const [key,field,prefix] of switches){
        const read=()=>vehicle.store.get('panel.'+key).value;
        send({[field]:prefix+'_OFFEN'});
        assert.strictEqual(read(),true);
        for(const invalid of [2,3,null,undefined,'SIGNAL_UNGUELTIG','SIGNAL_UNPLAUSIBEL']){
          send({[field]:invalid,statusCentralLockingSystem:0});
          assert.strictEqual(read(),true);
        }
        send({[field]:0});
        assert.strictEqual(read(),false);
        send({[field]:1});
        assert.strictEqual(read(),true);
        send({[field]:prefix+'_GESCHLOSSEN'});
        assert.strictEqual(read(),false);
      }
      send({statusDoorSwitchDRD:1,statusContactBootLid:1});
      send({statusContactBonnet:1});
      assert.deepStrictEqual(switches.map(([key])=>vehicle.store.get('panel.'+key).value),
        [true,false,false,false,true,true]);
    }
  } finally {vehicle.stop();}
});

runTest('Panoramic roof uses notifications only because the ID7 getter ID is zero', () => {
  const {signals} = require(path.join(appDir, 'app.json'));
  const roof = signals['de.bmw.body.doorsandwindows.SunProtectionRoofWindows'];
  assert.strictEqual(roof.statusPositionPanoramicRoof, 's');
});

runTest('Cabin telemetry handles all four regulators, reverse counts, redundant providers and invalid readings', () => {
  class CabinCar {
    constructor(ctx, groups, extra) { this.fields=extra; }
    onSample() {}
  }
  const vehicle=require(path.join(appDir,'vehicle')).startVehicle({}, {Car:CabinCar});
  const {cabinInputs}=require(path.join(appDir,'cabin_signals'));
  const read=()=>cabinInputs(vehicle.store);
  try {
    const fields=vehicle.car.fields;
    const w=fields['de.bmw.body.doorsandwindows.WindowsRoofMaster'];
    const a=fields['de.bmw.infotainment.vehicle.A4A'];
    const roof=fields['de.bmw.body.doorsandwindows.SunProtectionRoofWindows'];
    const b=fields['de.bmw.body.DoorsWindowsRoofMirrors'];
    assert.deepStrictEqual(read().windows,[null,null,null,null]);
    ['DRD','PSD','DRDR','PSDR'].forEach((suffix,i)=>{
      const status='statusPositionWindowRegulator'+suffix, raw='positionWindowRegulator'+suffix;
      const notify=w['statusWindowsRoofMaster'+(i===2?'DVDR':suffix)];
      const fallback=a['statusA4AWindowRegulator'+suffix];
      fallback({[status]:'FENSTER_OFFEN'});
      assert.strictEqual(read().windows[i],1);
      notify({[status]:'FENSTER_GESCHLOSSEN',[raw]:200});
      assert.strictEqual(read().windows[i],0);
      notify({[status]:2,[raw]:0});
      notify({[status]:1,[raw]:150-i*20});
      notify({[status]:3,[raw]:0});
      notify({[status]:1,[raw]:255});
    });
    assert.deepStrictEqual(read().windows,[.25,.35,.45,.55]);
    vehicle.store.invalidate('cabin.regulator.window1');
    assert.strictEqual(read().windows[1],1);
    b.PositionSHD({statusPositionSHD:'SHD_OFFEN'});
    assert.strictEqual(read().slide,1);
    a.statusSunroof2({statusPositionSHD:0,statusPositionSHDTilt:'SHD_MAXIMAL_GEHOBEN'});
    assert.strictEqual(read().tilt,1);
    roof.statusPositionPanoramicRoof({statusPositionSHD:1,positionSHD:72,statusPositionSHDTilt:0});
    assert.deepStrictEqual([read().slide,read().tilt],[.72,0]);
    b.ExteriorMirrors({statusExteriorMirrorDRD:'BEIGEKLAPPT',statusExteriorMirrorFlapsPSD:0});
    b.ExteriorMirrors({statusExteriorMirrorDRD:3,statusExteriorMirrorFlapsPSD:3});
    assert.deepStrictEqual(read().mirrors,[true,false]);
    b.CentralLockingSystemAndPanelStatus({statusCentralLockingSystem:2,statusDoorSwitchDRD:1});
    assert.strictEqual(read().locked,true);
    assert.strictEqual(vehicle.store.get('panel.fl').value,true);
    b.CentralLockingSystemAndPanelStatus2({statusCentralLockingSystem:1});
    assert.strictEqual(read().locked,false);
    vehicle.store.invalidate('cabin.body.locked');
    fields['de.bmw.infotainment.vehicle.Vehicle2'].statusZVStatus({statusCentralLockingSystem:4});
    assert.strictEqual(read().locked,true);
  } finally {vehicle.stop();}
});

runTest('Alpine glass follows its door and roof, partial travel reverses and driving locks leave mirrors out',()=>{
  const scene=require(path.join(appDir,'alpine'));
  const theme=BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d');
  const parts=require(path.join(appDir,'alpine_mesh')).buildAlpine(fontMetrics).parts;
  const ids=new Set();
  for(let i=0;i<parts.glazing.colors.length;i+=4){
    ids.add(parts.glazing.colors[i]+':'+parts.glazing.colors[i+3]);
  }
  assert.deepStrictEqual(Array.from(ids).sort(),['10:0','10:1','10:2','10:3','10:4','34:13']);
  const input={windows:[1,.1,0,.85],slide:1,locked:true};
  const start=scene.cabinState(null,0,{},true);
  const half=scene.cabinState(start,500,input,true);
  const reversed=scene.cabinState(half,700,{},true);
  for(const i of [0,4,6,7]){
    assert(half.travel[i]<1 && reversed.travel[i]>0 && reversed.travel[i]<half.travel[i]);
  }
  const cabin=scene.cabinState(half,4000,input,true);
  const f=scene.frame(theme,{speed:0,gear:'P',cabin},false,0,'21:00',theme.camera);
  assert.strictEqual(f.transforms.glazing,f.transforms.sedan);
  assert.deepStrictEqual(f.uniform('glazing','glazing'),input.windows);
  assert.deepStrictEqual(f.uniform('glazing','roofMirrors'),[1,0,1,1]);
  const driving=scene.cabinState(cabin,5000,input,false);
  assert.deepStrictEqual(driving.travel.slice(6),[0,0]);
  const manual=scene.cabinState(driving,9000,{mirrors:[false,true],tilt:1},true);
  assert.deepStrictEqual(manual.travel,[0,0,0,0,0,1,0,1]);
});

runTest('Ambient hue, split profiles, brightness and explicit off propagate to both cabin zones',()=>{
  const scene=require(path.join(appDir,'alpine'));
  const {addCabinSignals,cabinInputs}=require(path.join(appDir,'cabin_signals'));
  const store=new (require(path.join(appDir,'signals')).SignalStore)(),extra={};
  addCabinSignals(store,extra,{});
  const theme=JSON.parse(JSON.stringify(BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d')));
  const original=theme.materials.ambientSlots[0];
  theme.materials.ambientSlots=['oops','#ff0000/#ffffff'];
  const slots=sanitizeTheme(theme).materials.ambientSlots;
  assert.strictEqual(slots[0],original);
  const read=()=>scene.cabinState(null,0,cabinInputs(store),true,slots);
  const a=extra['de.bmw.body.interiorillumination.AmbientLight'];
  const send=extra['de.bmw.infotainment.misc.ComfortFunctionIuK'].statusAmbientLightInteriorColour;
  a.currentInteriorLightProfile({currentLightProfileId:'COLOUR2'});
  a.brightnessAmbientLight(70);
  a.brightnessAmbientContourLine(40);
  assert.deepStrictEqual(read().cabin,[.7,0,0]);
  assert.deepStrictEqual(read().contour,[.4,.4,.4]);
  send({statusHueInteriorLighting:1200});
  assert.strictEqual(read().cabin[1],.7);
  assert(read().cabin[0]<.08);
  send({statusHueInteriorLighting:4095,statusMenuAmbientePanoramicRoofInteriorLighting:'FARBAUSWAHL_2'});
  assert.deepStrictEqual(read().cabin,[.7,0,0]);
  a.ambientLightActive(false);
  assert.deepStrictEqual(read().contour,[0,0,0]);
  a.ambientLightActive(true);
  send({statusHueInteriorLighting:120,statusMenuAmbientePanoramicRoofInteriorLighting:0});
  assert.deepStrictEqual(read().cabin,[0,0,0]);
  assert.deepStrictEqual(read().contour,[0,0,0]);
});

runTest('Alpine hinges move independently, reverse mid-swing and carry only their own faces', () => {
  const scene=require(path.join(appDir,'alpine'));
  const theme=BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d');
  const geo=require(path.join(appDir,'alpine_mesh')).buildAlpine(fontMetrics).parts.sedan;
  const hinges=new Set();
  for(let i=0;i<geo.indices.length;i+=3){
    const id=j=>geo.colors[4*geo.indices[i+j]+3];
    assert.strictEqual(id(0),id(1));
    assert.strictEqual(id(0),id(2));
    hinges.add(id(0));
  }
  assert.deepStrictEqual(Array.from(hinges).sort((a,b)=>a-b),[0,1,2,3,4,5,6,7,8,9,10,11,12]);
  const pose=(p,t,state)=>scene.bodyState(p,t,0,'P',state);
  const start=pose(null,0,{});
  scene.panels.forEach((name,i)=>{
    const one={[name]:true};
    const opening=pose(start,270,one);
    const closing=pose(opening,360,{});
    assert(opening.travel[i]>closing.travel[i] && closing.travel[i]>0);
    assert.deepStrictEqual(pose(closing,2500,{}).travel,start.travel);
    const body=pose(opening,1900,one);
    const f=scene.frame(theme,{gear:'P',speed:0,body},false,0,'10:25',theme.camera);
    const angles=f.uniform('sedan','doors').concat(f.uniform('sedan','lids'));
    assert.deepStrictEqual(angles,scene.panels.map(k=>k===name?1:0));
  });
});

runTest('Alpine orbit needs an explicit stationary P, loops continuously and exits on movement or a gear change', () => {
  const scene=require(path.join(appDir,'alpine'));
  const theme=BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d');
  const frame=body=>scene.frame(theme,{body,speed:0,gear:'P'},false,0,'12:34',theme.camera);
  const pose=(prev,t,v,g)=>scene.bodyState(prev,t,v,g,{fl:true});
  const start=pose(null,2000,0,'P');
  const orbit=body=>frame(body).uniform('sedan','orbit');
  assert.strictEqual(orbit(start)[0],1);
  assert.strictEqual(orbit(pose(start,8000,0,'P'))[1],Math.PI/2);
  assert.deepStrictEqual(orbit(pose(start,26000,0,'P')),orbit(start));
  for(const [v,g] of [[0,'D'],[0,'1'],[0,'R'],[0,'N'],[0,null],[.01,'P'],[null,'P']]){
    const exit=pose(start,2200,v,g);
    assert.strictEqual(orbit(exit)[0],0);
    assert.strictEqual(frame(exit).uniform('sedan','doors')[0],1);
    assert.deepStrictEqual(orbit(pose(exit,3200,0,'P')),orbit(start));
  }
});

runTest('Native Alpine client applies contact changes without rebuilding and cancels orbit on provider loss', () => {
  class BodyCar {
    constructor(ctx, groups, extra) { this.fields=extra['de.bmw.body.DoorsWindowsRoofMirrors']; }
    onSample(cb) { this.send=cb; }
  }
  const v=require(path.join(appDir,'vehicle')).startVehicle({}, {Car:BodyCar});
  let now=10000;
  const theme=BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d');
  const cr=new ClusterRender('cluster_3d');
  const captured={};
  const send=cr.uniform.bind(cr);
  cr.uniform=(ref,key,values,opts)=>{
    if(['u_orbit','u_doors','u_lids'].includes(key))captured[key]=values;
    send(ref,key,values,opts);
  };
  const engine=new Cluster3DEngine({client:cr,signals:v.store,themeProvider:()=>theme,
    now:()=>now,enabled:()=>true,live:()=>true,settleMs:0,log:{info:()=>{},warn:()=>{}}});
  try {
    v.car.send({speed:0,stage:'P',gear:0},now);
    engine.tick();
    const mesh=engine.refs.mesh;
    assert.strictEqual(captured.u_orbit[0],1);
    v.car.fields.CentralLockingSystemAndPanelStatus2({statusDoorSwitchPSD:1,statusContactBootLid:1});
    v.car.fields.CentralLockingSystemAndPanelStatus({statusDoorSwitchDRDR:1,statusContactBonnet:1});
    now+=420;engine.tick();
    assert(captured.u_doors[1]>0 && captured.u_doors[1]<1);
    now+=1500;engine.tick();
    assert.deepStrictEqual(captured.u_doors,[0,1,1,0]);
    assert.deepStrictEqual(captured.u_lids,[1,1]);
    v.store.set('provider.gear',false,now);
    now+=30;engine.tick();
    assert.strictEqual(captured.u_orbit[0],0);
    v.store.set('provider.gear',true,now);
    v.car.send({speed:0,stage:'D',gear:1},now);
    v.car.fields.CentralLockingSystemAndPanelStatus({statusDoorSwitchPSD:0,statusContactBonnet:0});
    now+=1800;engine.tick();
    assert.deepStrictEqual(captured.u_doors,[0,0,1,0]);
    assert.deepStrictEqual(captured.u_lids,[1,0]);
    assert.strictEqual(captured.u_orbit[0],0);
    assert.strictEqual(engine.refs.mesh,mesh);
  } finally {v.stop();}
});

runTest('Alpine turns keep both axles on the projected lane without exaggerated yaw', () => {
  const scene=require(path.join(appDir,'alpine'));
  const theme=BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d');
  for(const steer of [-600,-110,-60,-20,0,20,60,110,600]){
    const f=scene.frame(theme,{steer,speed:65,gear:'4'},false,0,'12:34',theme.camera);
    const xf=f.transforms.sedan;
    const bend=f.uniform('road','drive')[1];
    const yaw=xf.ry*Math.PI/180,pitch=xf.rx*Math.PI/180;
    assert(Math.abs(xf.ry-25.1)<5);
    for(const z of [106,475]){
      const depth=1+z*Math.cos(yaw)*Math.cos(pitch)/1295.5;
      const screenX=960+(xf.tx*256-z*Math.sin(yaw)*Math.cos(pitch))/depth;
      const dy=64+(134-z*Math.sin(pitch))/depth;
      const t=Math.max(0,1-dy/198);
      const lane=352+bend*(18+t*(76+70*t*t));
      assert(Math.abs(screenX-lane)<1,'axle offset '+(screenX-lane)+' at '+steer);
    }
  }
});

runTest('Alpine wheels roll by distance, wrap continuously and steer independently of spin', () => {
  const {motion} = require(path.join(appDir,'alpine'));
  const flat = motion(null,0,0,0,0,0,'D');
  const quarter = .351 * Math.PI / 2;
  const moving = motion(flat,100,quarter,quarter*10,0,0,'D');
  moving.spin.forEach(x => assert(Math.abs(x-Math.PI/2)<1e-9));
  const parked = motion(moving,200,quarter,0,110,0,'D');
  assert.deepStrictEqual(parked.spin,moving.spin);
  assert(parked.steer[1]>parked.steer[0] && parked.steer[0]>0);
  const left = motion(flat,100,.2,2,-110,0,'D');
  assert(left.steer[0]<left.steer[1] && left.steer[1]<0);
  assert(left.spin[0]<left.spin[1] && left.spin[2]<left.spin[3]);
  assert(left.spin[2]>left.spin[0]);
  const rev = motion(moving,200,2*quarter,quarter*10,0,0,'R');
  rev.spin.forEach(x => assert(Math.abs(x)<1e-9));
  const before = motion(null,0,3839.9,2,0,0,'D');
  const after = motion(before,100,.1,2,0,0,'D');
  assert(Math.abs((after.spin[0]-before.spin[0]+2*Math.PI)%(2*Math.PI)-.2/.351)<1e-9);
});

runTest('Alpine suspension squats, dives and settles consistently across frame rates', () => {
  const {motion} = require(path.join(appDir,'alpine'));
  const rest = motion(null,0,0,0,0,0,'D');
  const launch = motion(rest,200,1,6,0,.7,'D');
  assert(launch.rear[0]<-2 && launch.front[0]>1);
  const braking = motion(launch,600,3,4,0,-.8,'D');
  assert(braking.front[0]<-4 && braking.rear[0]>3);
  const stopped = motion(braking,1600,3,0,0,-.8,'D');
  assert(Math.abs(stopped.front[0])<.1 && Math.abs(stopped.rear[0])<.1);
  let fast = rest;
  for (let i=1;i<=20;i++) fast=motion(fast,10*i,i*.05,6,0,.7,'D');
  for(const end of ['front','rear']) assert(Math.abs(fast[end][0]-launch[end][0])<1e-9);
});

runTest('Alpine spray follows wheel contact, residual water and road speed in both units', () => {
  const scene = require(path.join(appDir,'alpine'));
  const theme = BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d');
  const rain = scene.effects(null,'off',1,0);
  const sheen = scene.effects(rain,'off',0,4200);
  const render = (speed,km,effects) => scene.frame(theme,{speed,effects,steer:70},km,0,'17:00',theme.camera);
  const level = f => f.uniform('spray','axles')[3];
  assert.strictEqual(level(render(0,false,rain)),0);
  assert.strictEqual(level(render(55,false,null)),0);
  const wet = render(35,false,rain);
  assert(level(wet)>level(render(15,false,rain)));
  assert(level(render(35,false,sheen))>0 && level(render(35,false,sheen))<level(wet));
  assert(Math.abs(level(wet)-level(render(35*1.609344,true,rain)))<1e-9);
  assert.strictEqual(wet.transforms.spray,wet.transforms.sedan);
  const bindings = key => scene.parts.find(p=>p[0]===key)[4];
  for(const u of ['spin','ride','axles']) assert(bindings('sedan').includes(u));
  for(const u of ['axles','lamps','rainTime']) assert(bindings('spray').includes(u));
});

runTest('Alpine steering callbacks handle both BMW fields, signed angles and invalid samples', () => {
  class FakeCar {
    constructor(ctx, groups, extra) { this.signals = extra['de.bmw.chassis.SteeringAngle']; }
    onSample() {}
  }
  const vehicle = require(path.join(appDir, 'vehicle')).startVehicle({
    settings:{get:key=>key==='steeringFormat'?'signed':undefined}
  }, {Car: FakeCar});
  const angle = () => vehicle.store.number('chassis.steering.degrees', null);
  try {
    const sig = vehicle.car.signals;
    const source = () => vehicle.store.get('chassis.steering.source');
    sig.actualSteeringAngleDriverNoCRC({actualValueSteeringAngleDriver: 64536});
    assert(Math.abs(angle() - 43.95) < 1e-6);
    assert.strictEqual(source().value,'NoCRC');
    sig.ActualSteeringAngleDriver({actualValueSteeringAngleDriver: 1000});
    assert(Math.abs(angle() + 43.95) < 1e-6);
    sig.actualSteeringAngleDriverNoCRC({actualValueSteeringAngleDriver: 64536});
    assert(Math.abs(angle() + 43.95) < 1e-6, 'late backup reversed the primary');
    assert.strictEqual(source().value,'Primary');
    source().at-=1600;
    sig.actualSteeringAngleDriverNoCRC({actualValueSteeringAngleDriver: -1000});
    assert(Math.abs(angle() - 43.95) < 1e-6);
    assert.strictEqual(source().value,'NoCRC');
    [65535, 32768, null, undefined, '0', NaN].forEach(value => {
      sig.ActualSteeringAngleDriver({actualValueSteeringAngleDriver: value});
      assert(Math.abs(angle() - 43.95) < 1e-6);
    });
  } finally { vehicle.stop(); }
});

runTest('G12 steering stays continuous through every byte rollover in both directions', () => {
  const {steeringDegrees}=require(path.join(appDir,'signals'));
  const spec=require(path.join(appDir,'app.json')).settings.find(s=>s.key==='steeringFormat');
  assert.strictEqual(spec.default,'g12');
  assert.strictEqual(steeringDegrees(0xff7f),0);
  assert(steeringDegrees(0x007f)>0 && steeringDegrees(0x0080)<0);
  for(const bad of [0xffff,-1,0x10000,-32769,0,0x0001,0.5,'128',null,undefined,NaN,Infinity])
    assert.strictEqual(steeringDegrees(bad),null);
  for (const sign of [1,-1]) {
    let last=0;
    for (let steps=1;steps<=20477;steps++) {
      const word=32767-sign*steps;
      const raw=(word>>>8)|((word&255)<<8);
      const angle=steeringDegrees(raw);
      assert(Math.abs(angle-last-sign*.04395)<1e-10,raw.toString(16));
      assert.strictEqual(steeringDegrees((raw<<16)>>16),angle);
      last=angle;
    }
  }
});

runTest('G12 Primary right-turn example reproduces the old false reversals and keeps the new scene on the right', () => {
  const {steeringDegrees}=require(path.join(appDir,'signals'));
  const a=require(path.join(appDir,'alpine'));
  const theme=BUNDLED_THEMES.find(t=>t.features.style==='alpine-gt');
  // Representative words consistent with the rounded readings, not a raw vehicle log.
  const words=[0x0b80,0x1680,0x1a7f,0x367e,0xee7d,0x227d,0x187d,0x107e,0x057e,0xd17d,0x177d,0xf47d];
  assert.deepStrictEqual(words.map(w=>+steeringDegrees(w,'signed').toFixed(1)),
    [-129.4,-253.2,-298.1,-613.1,197,-388,-275.5,-185.6,-61.8,523.3,-264.3,129.5]);
  // Each one-decimal display reading corresponds to several possible
  // input words. Check every candidate at the L/R/L reversal in the clip.
  const counts = new Map([[-613.1,0],[197,0],[-388,0]]);
  for(let word=0;word<65535;word++) {
    const old=steeringDegrees(word,'signed');
    if (old===null) continue;
    const displayed=+old.toFixed(1);
    if (!counts.has(displayed)) continue;
    counts.set(displayed,counts.get(displayed)+1);
    assert(steeringDegrees(word,'g12')>a.centerBand);
  }
  assert.deepStrictEqual(Array.from(counts.values()),[3,2,2]);
  class Car {
    constructor(ctx,groups,extra){this.feed=extra['de.bmw.chassis.SteeringAngle'];}
    onSample(){}
  }
  const v=require(path.join(appDir,'vehicle')).startVehicle({},{Car});
  const key='chassis.steering.degrees';
  try {
    for (const sensitivity of [50,100,150]) {
      let state;
      for(const word of words) {
        v.car.feed.ActualSteeringAngleDriver({actualValueSteeringAngleDriver:word});
        const angle=v.store.number(key);
        assert(angle>=-a.centerBand && angle<34);
        for(let n=0;n<25;n++) {
          state=a.steering(state,angle,16,false,sensitivity);
          assert(state.bend>=0 && state.degrees>=0);
        }
        const frame=a.frame(theme,{speed:20,gear:'1',steering:state},false,0,'13:52',theme.camera);
        assert(frame.uniform('road','drive')[1]>=0);
        assert(frame.uniform('road','beams')[3]>=0);
      }
      assert(state.bend>0);
    }
    const at=v.store.get(key).at;
    v.setSteeringFormat('signed');
    assert.strictEqual(v.store.number(key).toFixed(1),'129.5');
    v.setSteeringFormat('g12');
    assert.strictEqual(v.store.number(key).toFixed(1),'23.0');
    assert.strictEqual(v.store.get(key).at,at);
    v.car.feed.ActualSteeringAngleDriver({actualValueSteeringAngleDriver:65535});
    assert.strictEqual(v.store.get('chassis.steering.raw').value,0xf47d);
    v.car.feed.ActualSteeringAngleDriver({actualValueSteeringAngleDriver:0xff7f});
    assert.strictEqual(v.store.number(key),0);
  } finally {v.stop();}
});

runTest('Alpine sensitivity changes the wheel and road response across all eleven settings', () => {
  const {steering} = require(path.join(appDir,'alpine'));
  const spec = require(path.join(appDir,'app.json')).settings.find(s => s.key === 'alpineSensitivity');
  assert.strictEqual(spec.default, '100');
  assert.strictEqual(spec.options.length, 11);
  for (const angle of [10, 60, 180, 450, 900]) {
    let last = 0;
    for (const [key] of spec.options) {
      const gain = Number(key);
      const result = steering(null, angle, null, false, gain);
      assert(result.bend > last && result.bend < 1);
      last = result.bend;
      assert(Math.abs(result.degrees - angle*gain/100) < 1e-9);
      assert.strictEqual(steering(null,-angle,null,false,gain).bend,-result.bend);
      assert.strictEqual(steering(null,angle,50,true,gain).bend,0);
      assert(Math.abs(steering(result,-angle,16,false,gain).bend - result.bend) <= .0022 * 16 + 1e-10);
    }
    for (const value of [100, undefined, NaN, -1, 500])
      assert.strictEqual(steering(null,angle,null,false,value).bend, Math.atan(angle/150)*(2/Math.PI));
  }
});

runTest('Alpine ramps reversals, ignores near-center noise and keeps the tires and lane synchronized', () => {
  const {steering} = require(path.join(appDir,'alpine'));
  for(const a of [null,undefined,NaN,Infinity,999,-.4,0,.4])
    assert(steering(null,a).bend === 0);
  for (const gain of [50,100,150]) {
    const held=steering(null,300,null,false,gain);
    let p=steering(held,-300,16,false,gain);
    assert(Math.abs(p.bend-held.bend)*164 < 1,'one bad sample moves the horizon a pixel or more');
    let crosses=0;
    for (let i=0; i<180; i++) {
      const dt=[12,15,20,33,100,16][i%6];
      const q=steering(p,-300,dt,false,gain);
      if (p.bend>0 && q.bend<=0) crosses++;
      assert(q.bend<=p.bend && p.bend-q.bend<=.002*Math.min(70,dt)+1e-8);
      assert.strictEqual(Math.sign(q.bend),Math.sign(q.degrees));
      p=q;
    }
    assert.strictEqual(crosses,1);
    assert.strictEqual(p.degrees,-300*gain/100);
  }
  const steps=[50,100,150].map(g=>steering(steering(null,0),540,16,false,g).bend);
  assert(steps[0]<steps[1] && steps[1]<steps[2]);
});

runTest('Alpine holds on quiet BMW feeds, recenters on disconnect, and uses live sensitivity without rebuilding', () => {
  const iface='de.bmw.chassis.SteeringAngle';
  const sub={iface,available:true,shutdown(){}};
  class FakeCar {
    constructor(ctx,groups,extra) {this.subs=[sub];this.feed=extra[iface];}
    onSample(fn){this.sample=fn;}
    data(){return {};}
  }
  let sweep, now=10000, gain=100;
  const oldInterval=global.setInterval;
  let v;
  try {
    global.setInterval=fn=>{sweep=fn;};
    v=require(path.join(appDir,'vehicle')).startVehicle({},{Car:FakeCar});
  } finally {global.setInterval=oldInterval;}
  const theme=BUNDLED_THEMES.find(t=>t.features.style==='alpine-gt');
  const cr=new ClusterRender('cluster_3d');
  const e=new Cluster3DEngine({client:cr,signals:v.store,enabled:()=>true,live:()=>true,
    themeProvider:()=>theme,now:()=>now,settleMs:0,alpineSensitivity:()=>gain,log:{info(){},warn(){}}});
  const tick=()=>{now+=40;v.car.sample({speed:72,gear:4,gLat:now%80?.8:-.8},now);e.tick();};
  const settle=()=>{for(let i=0;i<100;i++) tick();};
  const labels=()=>{
    const text=[];
    page.drawPage({clear(){},rrect(){},text:s=>text.push(s)},{
      version:'test',tab:0,showing:true,engine:e.status(),vehicle:v.status()
    });
    return text.join(' ');
  };
  try {
    sweep();settle();
    assert.strictEqual(e.smooth.steering.bend,0);
    assert(labels().includes('No angle'));
    v.car.feed.ActualSteeringAngleDriver({actualValueSteeringAngleDriver:0xff77});
    const mesh=e.refs.mesh;
    settle();
    const held=e.smooth.steering.bend;
    assert(held>.34 && held<.35);
    assert(labels().includes('Primary  90.0° R  0xFF77') && labels().includes('100%'));
    for(let i=0;i<250;i++) {tick();assert.strictEqual(e.smooth.steering.bend,held);}
    const turn=()=>e.smooth.motion.steer[1];
    const normal=turn();
    gain=50;settle();
    assert(e.smooth.steering.bend<.19 && turn()<normal);
    gain=150;settle();
    assert(e.smooth.steering.bend>.46 && turn()>normal);
    assert(labels().includes('150%'));
    assert.strictEqual(e.refs.mesh,mesh);
    sub.available=false;sweep();
    v.setSteeringFormat('signed');v.setSteeringFormat('g12');
    assert(labels().includes('No angle') && !labels().includes('0xFF77'));
    for(let i=0;i<100;i++) {tick();assert(e.smooth.steering.bend>=0);}
    assert.strictEqual(e.smooth.steering.bend,0);
    sub.available=true;sweep();settle();
    assert.strictEqual(e.smooth.steering.bend,0);
    v.car.feed.actualSteeringAngleDriverNoCRC({actualValueSteeringAngleDriver:0xff87});
    settle();
    assert(labels().includes('NoCRC  90.0° L'));
    assert(e.smooth.steering.bend<0 && turn()<0);
  } finally {e.stop();v.stop();}
});

runTest('Contend updates only the backdrop, survives reconnect and defaults on for all fifteen themes', () => {
  const client = new ClusterRender('cluster_3d');
  const signals = new SignalStore();
  let now = 1000, theme;
  const engine = new Cluster3DEngine({
    client, signals, enabled:()=>true, live:()=>true, themeProvider:()=>theme,
    settleMs:0, now:()=>now, log:{info(){},warn(){}}
  });
  const messages = [];
  client._send = m => { messages.push(m); return true; };
  client.emit('ready');
  try {
    for (theme of BUNDLED_THEMES) {
      now+=50;
      engine.tick();
      assert(engine.shown);
      const ref = engine.refs.backdrop;
      const refs = Array.from(client.layers.keys());
      assert.strictEqual(client.layers.get(ref).opts.contend,true);
      for (const enabled of [false,true]) {
        messages.length = 0;
        engine.setPanelContend(enabled);
        engine.setPanelContend(enabled);
        assert.deepStrictEqual(messages,[{op:'set',ref,contend:Number(enabled)}]);
        messages.length = 0;
        client._replay(false);
        const layers = messages.filter(m=>m.op==='layer');
        assert.strictEqual(layers.filter(m=>m.contend).length,Number(enabled));
        const bg = layers.find(m=>m.ref===ref);
        assert.strictEqual(bg.contend,Number(enabled));
        assert.strictEqual(bg.exclusive,1);
        assert.strictEqual(bg.target,'panel');
        assert.deepStrictEqual(Array.from(client.layers.keys()),refs);
      }
    }
  } finally { engine.stop(); }
});

runTest('M-Track diagnostics keep the loss reason after recovery and never clear the flicker guard', () => {
  const client = new ClusterRender('cluster_3d');
  const signals = new SignalStore();
  let now = 10000;
  const e = new Cluster3DEngine({
    client, signals, enabled:()=>true, live:()=>true, themeProvider:()=>BUNDLED_THEMES[0],
    settleMs:0, now:()=>now, panelContend:false, panelDiagnostics:true, log:{info(){},warn(){}}
  });
  const target = (state,holder,reason) => {
    now+=50;
    client._event({ev:'target',target:'panel',state,holder,reason});
  };
  try {
    client.emit('ready');
    e.tick();
    assert.strictEqual(client.layers.get(e.refs.backdrop).opts.contend,false);
    target('shown','us');
    client.emit('target','map','waiting','stock');
    assert.strictEqual(e.status().panelDiagnostics.losses,0);
    signals.set('vehicle.drive_mode_raw',5,now);
    target('parked','stock','parked behind stock');
    target('waiting','stock');
    signals.set('vehicle.drive_mode_raw',4,now);
    target('shown','us');
    const diag = e.status().panelDiagnostics;
    assert.strictEqual(diag.losses,1);
    assert.strictEqual(diag.mode,'4');
    assert.strictEqual(diag.state,'shown');
    assert.deepStrictEqual(diag.last,{mode:'5',state:'parked',holder:'stock',reason:'parked behind stock'});
    const labels = [];
    page.drawPage({clear(){},rrect(){},text:s=>labels.push(s)},{
      version:'test', tab:0, showing:true, vehicle:{values:{}}, engine:e.status()
    });
    assert(labels.some(s=>s.includes('CONTEND OFF')));
    assert(labels.some(s=>s.includes('4 (Comfort)')));
    assert(labels.some(s=>s.includes('5 (Comfort Plus)') && s.includes('parked behind stock')));
    e.setPanelContend(true);
    assert.strictEqual(e.status().panelDiagnostics.losses,0);
    for(let i=0;i<4;i++) { target('shown','us'); target('waiting','stock'); }
    assert(e.status().held && !e.shown && !client.layers.size);
    e.setPanelContend(false);
    e.setPanelDiagnostics(false);
    e.tick();
    assert(e.status().held && !e.shown && !client.layers.size);
    assert.strictEqual(e.status().panelDiagnostics,null);
  } finally { e.stop(); }
});

runTest('Repeated waiting / none / slot locked releases the panel until a stable mode change', () => {
  for (const contend of [false,true]) {
    const client=new ClusterRender('cluster_3d'), signals=new SignalStore();
    let t=10000;
    const e=new Cluster3DEngine({client,signals,enabled:()=>true,live:()=>true,themeProvider:()=>BUNDLED_THEMES[0],
      panelContend:contend, panelDiagnostics:true, settleMs:100, now:()=>t, log:{info(){},warn(){}}});
    const mode=v=>signals.set('vehicle.drive_mode_raw',v,t);
    const show=()=>client.emit('target','panel','shown','us');
    const lock=()=>client.emit('target','panel','waiting','none','slot locked');
    const tick=ms=>{ t+=ms; e.tick(); };
    try {
      client.emit('ready');
      mode('COMFORT_PLUS'); tick(0); tick(101); show(); lock(); lock();
      assert(e.shown && !e.status().held);
      tick(900); show(); tick(900); mode(5); lock();
      assert.strictEqual(e.status().lockHold,'COMFORT_PLUS');
      assert.strictEqual(e.status().panelDiagnostics.losses,2);
      const labels=[];
      page.drawPage({clear(){},rrect(){},text:s=>labels.push(s)},{
        version:'test',tab:0,showing:true,vehicle:{values:{}},engine:e.status()
      });
      assert(labels.includes('BMW PANEL LOCK') && labels.some(l=>l.includes('slot locked')));
      assert(!e.shown && !client.layers.size);
      e.setPanelContend(!contend); e.setPanelDiagnostics(false);
      client.emit('disconnected'); client.emit('ready'); show(); tick(310000);
      assert(e.status().held && !client.layers.size);
      signals.invalidate('vehicle.drive_mode_raw'); tick(2000);
      mode(4); tick(20); mode(5); tick(150);
      assert(e.status().held && !client.layers.size);
      mode('COMFORT'); tick(0); tick(101); tick(101);
      assert(!e.status().held && e.shown);
      mode('SPORT_DYNAMIC'); show(); lock(); tick(1200); mode(2); show(); lock();
      assert.strictEqual(e.status().lockHold,'SPORT');
      e.releaseHold(); tick(0); tick(101);
      assert(e.shown);
    } finally {e.stop();}
  }
});

runTest('BMW trip 1 normalizes all four consumption units and rejects unfilled data', () => {
  const {averageConsumptionOf} = require(path.join(appDir,'signals'));
  const a = require(path.join(appDir,'alpine'));
  const decode = (code, value) => averageConsumptionOf({
    statusUnitOfMeasurementConsumptionBC:code, consumptionAverage1BC1:value, consumptionAverage2BC2:328
  });
  for (const [code,name,value,litres,mpg] of [
    [1,'VERBRAUCH_IN_L_S_100KM',100,'10.0','23.5'],
    [2,'VERBRAUCH_IN_MPG_UK',300,'9.4','25.0'],
    [3,'VERBRAUCH_IN_MPG_US',241,'9.8','24.1'],
    [4,'VERBRAUCH_IN_KM_S_L',125,'8.0','29.4']
  ]) {
    for (const unit of [code,name]) {
      const normalized = decode(unit,value);
      assert.strictEqual(a.averageReading(normalized,true),litres);
      assert.strictEqual(a.averageReading(normalized,false),mpg);
    }
  }
  for (const value of [null,undefined,'200',0,-1,NaN,Infinity,65535,65536,1.5])
    assert.strictEqual(decode(3,value),null);
  for (const code of [0,7,undefined,'INVALID']) assert.strictEqual(decode(code,200),null);
  assert.strictEqual(a.averageReading(null,false),'--');
  assert.deepStrictEqual(a.boostReading(null,false),['--','PSI']);
  assert.deepStrictEqual(a.boostReading(1,false),['+14.5','PSI']);
  assert.deepStrictEqual(a.boostReading(1,true),['+1.0','bar']);
});

runTest('Standard BC panels use the selected units for boost and average consumption', () => {
  const signals = new SignalStore();
  const theme = BUNDLED_THEMES.find(t => t.id === 'cyber-crimson-3d');
  let now = 10000, page = 1, units = 'mph';
  const e = new Cluster3DEngine({
    client:new ClusterRender('cluster_3d'), signals, themeProvider:()=>theme, now:()=>now,
    units:()=>units, bcPageIndex:()=>page, enabled:()=>true, live:()=>true, settleMs:0,
    log:{ info(){}, warn(){} }
  });
  const check = (index, expected) => {
    page = index;
    for (let i=0;i<4;i++) { now+=200; e.tick(); }
    assert(e.lastText.bcLine2.includes(expected),e.lastText.bcLine2);
  };
  try {
    signals.set('engine.boost',1.2,now);
    signals.set('fuel.avg_consumption',10,now);
    check(1,'+17.4 PSI'); check(2,'23.5 MPG');
    units = 'kmh';
    check(1,'+1.2 bar'); check(2,'10.0 L/100');
  } finally { e.stop(); }
});

runTest('BMW sport display and exterior notifications reach Alpine GT with the local cluster time', () => {
  class Car {
    constructor(ctx, groups, extra) { this.extra = extra; }
    onSample(fn) { this.sample = fn; }
    data() { return {}; }
  }
  const vehicle = require(path.join(appDir,'vehicle')).startVehicle({}, {Car});
  const extra = vehicle.car.extra;
  const boost = extra['de.bmw.infotainment.drivingexcitement.FES'].statusSwitchDriveDynamicSport2;
  const temp = extra['de.bmw.infrastructure.EnvironmentalInformation'].ExteriorTemperature;
  const clock = extra['de.bmw.infotainment.KombiIF'].statusShowTimeDate;
  const client = new ClusterRender('cluster_3d');
  client.connect = () => client.emit('ready');
  const values = {show:'on', themeId:'alpine-gt-3d', onlineRepos:'off', units:'mph'};
  const settings = {get:k=>values[k], onChange(){}, set(k,v){values[k]=v;}};
  let now = Date.UTC(2026,11,20,18,31);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(),'c3d-clock-'));
  const core = require(path.join(appDir,'core')).makeCore({settings,dataDir,log:{info(){},warn(){}}}, {
    client, now:()=>now, settleMs:100, startVehicle:()=>Object.assign(vehicle,{live:()=>true})
  });
  const e = core.engine;
  const tick = () => { now+=150; e.tick(); };
  const original = Date.now;
  try {
    Date.now = () => now;
    assert.strictEqual(e.localClock(now,false).label,'--:--');
    clock({statusDisplayClockTimeDate:1,displayHour:13,displayMinute:31});
    assert.strictEqual(e.utcOffsetMinutes(),-300);
    clock({statusDisplayClockTimeDate:15,displayHour:0,displayMinute:0});
    assert.strictEqual(e.utcOffsetMinutes(),-300);
    vehicle.car.sample({demo:true},now);
    vehicle.car.sample({demo:false},now);
    assert.strictEqual(vehicle.store.number('engine.boost',null),null);
    assert.strictEqual(vehicle.store.number('fuel.avg_consumption',null),null);
    assert.strictEqual(vehicle.store.number('environment.outside.temp',null),null);
    boost({displayBoostPressure:0, displayMaximumValueBoostPressure:116});
    temp({temperatureExterior:92});
    tick(); tick();
    assert.strictEqual(e.lastText.clock,'0:1:31|1:PM@0');
    assert(e.lastText.ambient.includes('43°F'));
    assert(e.lastText.value0.includes('0.0|1:PSI'));
    boost({displayBoostPressure:120});
    values.clockFormat='24h';
    tick();
    assert(e.lastText.value0.includes('+17.4|1:PSI'));
    assert(e.lastText.clock.includes('13:31'));
    assert.strictEqual(e.localClock(now,false).time,'13:31');
    values.timeZone='America/Los_Angeles';
    values.clockFormat='auto';
    tick();
    assert(e.lastText.clock.includes('10:31|1:AM'));
    const average = extra['de.bmw.infotainment.KombiIF'].statusBordcomputerAverage;
    const trip = {statusUnitOfMeasurementSpeedBC:'MPH__MLS',
      statusUnitOfMeasurementConsumptionBC:'VERBRAUCH_IN_MPG_US', consumptionAverage1BC1:187};
    values.units='auto';
    core.cycleBcPage(); core.cycleBcPage();
    average(trip);
    vehicle.car.sample({demo:true},now);
    vehicle.car.sample({demo:false},now);
    tick();
    assert(e.lastText.value1.includes('18.7|1:MPG'));
    average(Object.assign({},trip,{consumptionAverage1BC1:212}));
    tick();
    assert(e.lastText.value1.includes('21.2|1:MPG'));
    values.units='kmh';
    tick(); tick(); // Unit changes remount the gauge.
    assert(e.lastText.value1.includes('11.1|1:L/100 km'));
    average(Object.assign({},trip,{consumptionAverage1BC1:65535}));
    tick();
    assert(e.lastText.value1.includes('--|1:L/100 km'));
    core.cycleBcPage(); core.cycleBcPage();
    tick();
    assert(e.lastText.ambient.includes('6°C'));
    assert(e.lastText.value0.includes('+1.2|1:bar'));
    assert(e.lastText.clock.includes('10:31|1:@'));
    values.clockFormat='12h';
    tick();
    assert(e.lastText.clock.includes('10:31|1:AM'));
    temp({temperatureExterior:0});
    assert.strictEqual(vehicle.store.number('environment.outside.temp'),-40);
    for (const bad of [255,-1,NaN,null,undefined,'92']) {
      boost({displayBoostPressure:bad});
      temp({temperatureExterior:bad});
      tick();
      assert(e.lastText.value0.includes('--|1:bar'));
      assert(e.lastText.ambient.includes('--'));
    }
  } finally { Date.now = original; core.stop(); }
});

runTest('Alpine follows the local winter and summer sun through live clock and settings changes', () => {
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  const client = new ClusterRender('cluster_3d');
  const tz = require(path.join(appDir,'tz'));
  let now, mode = 'north', format = '12h';
  const e = new Cluster3DEngine({
    client, signals: new SignalStore(), themeProvider: () => theme, now: () => now,
    enabled: () => true, live: () => true, settleMs: 0, log: {info(){},warn(){}},
    utcOffsetMinutes: ms => tz.offsetMinutes('America/New_York', ms),
    alpineDaylight: () => mode, clockFormat: () => format
  });
  const render = (month,h,m) => {
    now = Date.UTC(2026,month,21,h,m);
    e.tick();
    const light = e.lastSent[e.refs.backdrop + ':0:u_light'];
    const all = Object.keys(e.lastSent).filter(k => k.endsWith(':u_light'));
    assert(all.length >= 6);
    for (const k of all) assert.deepStrictEqual(e.lastSent[k],light);
    return light;
  };
  try {
    assert.strictEqual(render(5,21,32)[0],1); // 5:32 PM, summer
    assert(render(5,24,36)[1] > .99); // 8:36 PM, already tomorrow in UTC
    assert.strictEqual(render(11,10,0)[0],0);
    assert(render(11,12,24)[1] > .99); // 7:24 AM
    assert.strictEqual(render(11,17,0)[0],1);
    assert(render(11,21,24)[1] > .99); // 4:24 PM
    const winter = render(11,22,32);
    assert(winter[0] < .01 && winter[3] < 0);
    assert(e.lastText.clock.includes('5:32|1:PM'));
    format = '24h';
    assert.deepStrictEqual(render(11,22,32),winter);
    assert(e.lastText.clock.includes('17:32'));
    mode = 'south';
    assert.strictEqual(render(11,22,32)[0],1);
    mode = 'fixed';
    assert.strictEqual(render(11,23,0)[1],1);
    mode = 'north';
    assert.strictEqual(render(11,29,0)[0],0); // local midnight
  } finally { e.stop(); }
});

runTest('Alpine uses BMW day/night while awaiting a clock and hands back to local time', () => {
  class Car {
    constructor(ctx,groups,extra) { this.extra = extra; }
    onSample() {}
    data() { return {}; }
  }
  const v = require(path.join(appDir,'vehicle')).startVehicle({}, {Car});
  const iface = 'de.bmw.infotainment.vehicle.Vehicle';
  assert.strictEqual(require(path.join(appDir,'app.json')).signals[iface].statusDayNightChangeOver, 'rs');
  const signal = v.car.extra[iface].statusDayNightChangeOver;
  const client = new ClusterRender('cluster_3d');
  let now = Date.UTC(2026,11,21,17);
  const e = new Cluster3DEngine({
    client, signals: v.store, now: () => now, utcOffsetMinutes: () => v.store.number('clock.offsetMinutes',null),
    themeProvider: () => BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d'),
    enabled: () => true, live: () => true, settleMs: 0, log: {info(){},warn(){}}
  });
  const day = () => { now += 50; e.tick(); return e.lastSent[e.refs.backdrop + ':0:u_light'][0]; };
  const realNow = Date.now;
  try {
    Date.now = () => now;
    signal({dayNightChangeOver:'NACHT'});
    assert.strictEqual(day(),0); // UTC would give daylight
    signal(0);
    assert.strictEqual(day(),0);
    signal(1);
    assert.strictEqual(day(),1);
    v.store.set('light.vehicle.low',true);
    assert.strictEqual(day(),1);
    signal(3);
    assert.strictEqual(day(),0);
    signal(2);
    v.car.extra['de.bmw.infotainment.KombiIF'].statusShowTimeDate({
      statusDisplayClockTimeDate:1, displayHour:12, displayMinute:0
    });
    assert.strictEqual(day(),1);
    signal('TAG');
    now += 6 * 3600000;
    assert.strictEqual(day(),0);
  } finally { Date.now = realNow; e.stop(); v.stop(); }
});

runTest('Clock choices cover DST, midnight, noon and the widest AM/PM label without changing daylight', () => {
  const tz = require(path.join(appDir,'tz'));
  const winter=Date.UTC(2026,11,20,18,31), summer=Date.UTC(2026,6,20,18,31);
  const zones=require(path.join(appDir,'app.json')).settings.find(s=>s.key==='timeZone').options.slice(1);
  assert.deepStrictEqual(zones.map(([id])=>[tz.offsetMinutes(id,winter),tz.offsetMinutes(id,summer)]),
    [[-300,-240],[-360,-300],[-420,-360],[-480,-420],[0,60],[60,120],[0,0]]);
  const time={statusDisplayClockTimeDate:1,displayHour:20,displayMinute:15};
  assert.strictEqual(tz.carOffsetMinutes(time,Date.UTC(2026,11,21,1,15)),-300);
  for (const bad of [{displayHour:24},{displayMinute:-1},{displayMinute:60},{statusDisplayClockTimeDate:2}])
    assert.strictEqual(tz.carOffsetMinutes(Object.assign({},time,bad),winter),null);
  const e = new Cluster3DEngine({client:new ClusterRender('cluster_3d'),signals:new SignalStore()});
  const a=require(path.join(appDir,'alpine'));
  const theme=BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d');
  const [,,w,h,align,scale]=a.layout.clock;
  for (const hour of [0,12,23]) {
    const c=e.localClock(Date.UTC(2026,0,1,hour,59),false);
    assert.strictEqual(c.label,hour===0?'12:59 AM':hour===12?'12:59 PM':'11:59 PM');
    const frame=a.frame(theme,{clockLabel:c.label},false,0,c.time,theme.camera);
    const layout=require(path.join(appDir,'text')).layoutLine(frame.text.clock,fontMetrics,w/h,align,a.tracking('clock'),scale,true);
    assert(layout.width*h<=w+.01);
    assert.strictEqual(layout.codes.filter(x=>x>=0).length,7);
    assert.deepStrictEqual(frame.uniform('bg','sun'),a.frame(theme,{},false,0,c.time,theme.camera).uniform('bg','sun'));
  }
});

runTest('Every display combination uses FES, releases excluded modes and respects the master switch', () => {
  const {startVehicle} = require(path.join(appDir,'vehicle'));
  class Car {
    constructor(ctx, groups, extra) {
      this.fes = extra['de.bmw.infotainment.drivingexcitement.FES'];
    }
    onSample(fn) { this.sample = fn; }
    data() { return {}; }
  }
  const vehicle = startVehicle({}, {Car});
  const mode = value => vehicle.car.fes.statusFESVehicleDynamicSwitchHMI({actualValueModeDrivingExperience:value});
  const spec = require(path.join(appDir,'app.json')).settings.find(s => s.key === 'showInModes');
  assert.strictEqual(spec.default, 'all');
  const client = new ClusterRender('cluster_3d');
  client.connect = () => client.emit('ready');
  const values = {show:'on',themeId:'alpine-gt-3d',onlineRepos:'off'};
  const listeners = [];
  const settings = {
    get:k => values[k], onChange:fn => listeners.push(fn),
    set(k,v) { values[k] = v; listeners.forEach(fn => fn(k,v)); }
  };
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(),'c3d-modes-'));
  let now = 10000;
  const core = require(path.join(appDir,'core')).makeCore({settings, dataDir, log:{info(){},warn(){}}}, {
    client, now:()=>now, settleMs:100, startVehicle:()=>Object.assign(vehicle,{live:()=>true})
  });
  const e = core.engine;
  function settle() { e.tick(); now+=101; e.tick(); }
  try {
    settle();
    assert(e.shown && core.showing());
    assert.strictEqual(e.panelContend,true);
    settings.set('panelContend','off');
    settings.set('panelDiagnostics','on');
    assert.strictEqual(client.layers.get(e.refs.backdrop).opts.contend,false);
    for (const value of [4,5,'COMFORT_PLUS']) {
      mode(value);
      assert.strictEqual(core.displaySettings().mode,'COMFORT');
      assert.strictEqual(e.status().panelDiagnostics.mode,String(value));
    }
    mode(null);
    assert.strictEqual(e.status().panelDiagnostics.mode,'--');
    settings.set('showInModes','sport');
    e.tick();
    assert(!e.shown && core.showing() && !client.layers.size);
    vehicle.car.sample({demo:true},now);
    assert(!e.enabled());
    const masks = new Set();
    for (const [key] of spec.options) {
      settings.set('showInModes',key);
      const allowed = family => key === 'all' || key.split('+').includes(family);
      let mask = 0;
      for (const [i,group] of ['sport','comfort','eco','adaptive'].entries()) {
        if (allowed(group)) mask |= 1 << i;
        for (const value of [[1,2,3,'SPORT_EXPERT'],[4,5,6,'COMFORT_PLUS'],[7,8,9,'ECO_PRO_INDIVIDUAL'],[10,'ADAPTIVE']][i]) {
          mode(value);
          assert.strictEqual(e.enabled(),allowed(group));
          assert.strictEqual(core.displaySettings().allowed,allowed(group));
        }
      }
      masks.add(mask);
      mode(63);
      assert.strictEqual(e.enabled(),key === 'all');
    }
    assert.strictEqual(masks.size,15);
    settings.set('showInModes','all');
    settings.set('mTrackHandoff','sportPlusComfort');
    for (const value of [5,'5','COMFORT_PLUS','Comfort Plus',1,2,3,'SPORT_EXPERT',null,63]) {
      mode(value); settle();
      assert(!e.shown && !client.layers.size && !core.displaySettings().allowed);
    }
    for (const value of [4,'COMFORT',6,7,10]) {
      mode(value); settle(); assert(e.shown && core.displaySettings().allowed);
    }
    mode('COMFORT_PLUS'); e.tick();
    assert.strictEqual(core.displaySettings().modeLabel,'COMFORT PLUS');
    assert(!client.layers.size && core.showing());
    settings.set('mTrackHandoff','comfortPlus');
    mode(5); settle(); assert(!e.shown);
    mode('SPORT_DYNAMIC'); settle(); assert(e.shown);
    settings.set('mTrackHandoff','auto');
    assert(!masks.has(0));
    settings.set('showInModes','sport+comfort');
    mode('SPORT_DYNAMIC');
    settle();
    assert(e.shown);
    const mesh = e.refs.mesh;
    mode('COMFORT');
    vehicle.store.set('chassis.steering.degrees',40,now);
    now+=100;
    e.tick();
    const before = e.smooth.steering;
    settings.set('alpineSensitivity','70');
    now+=100;
    e.tick();
    assert.deepStrictEqual(e.smooth.steering,require(path.join(appDir,'alpine')).steering(before,40,100,false,70));
    assert.strictEqual(e.refs.mesh,mesh);
    assert.strictEqual(client.layers.get(e.refs.backdrop).opts.contend,false);
    mode('ECO_PRO_EFFICIENT');
    e.tick();
    assert(!e.shown && !client.layers.size && core.showing());
    mode(2);
    settle();
    assert(e.shown);
    mode(0);
    e.tick();
    assert(!e.shown && !client.layers.size);
    core.toggleShow();
    mode('SPORT_INDIVIDUAL');
    settle();
    assert(!core.showing() && !e.shown && !client.layers.size);
  } finally {
    core.stop();
    fs.rmSync(dataDir,{recursive:true,force:true});
  }
});

runTest('Alpine steering softens small corrections and limits the rate of sudden reversals', () => {
  const {steering} = require(path.join(appDir,'alpine'));
  assert.strictEqual(steering(null,0).bend,0);
  assert.strictEqual(steering(null,1).bend,0);
  for (const degrees of [1.5,5,20,45,90,180,360,720]) {
    const bend = steering(null,degrees).bend;
    assert(bend > 0 && bend < Math.tanh(degrees/78));
    assert.strictEqual(steering(null,-degrees).bend,-bend);
  }
  assert(steering(null,10).bend < .062);
  const parked = steering(steering(null,260), 260, 50, true);
  assert.strictEqual(parked.bend, 0);
  assert.strictEqual(parked.degrees, 260);
  const pullAway = steering(parked, 260, 16, false);
  assert(pullAway.bend > 0 && pullAway.bend <= .036);
  for (const dt of [10,20,40,100]) {
    let state = steering(null,0);
    for (const target of [90, -420, 0]) {
      for(let ms=0; ms<2000; ms+=dt) {
        const next=steering(state,target,dt);
        assert(Math.abs(next.bend-state.bend) <= .0022*dt+1e-8);
        assert(Math.abs(next.bend-steering(null,target).bend) <= Math.abs(state.bend-steering(null,target).bend));
        state=next;
      }
      assert(Math.abs(state.bend-steering(null,target).bend)<.001);
      assert(Math.abs(state.degrees-target)<.001);
    }
  }
});

runTest('Alpine steering, braking and local light stay consistent across the scene', () => {
  const scene = require(path.join(appDir, 'alpine'));
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  const render = (steer, clock, brake) => scene.frame(theme,
    {speed: 55, gear: '3', steer, gx: .22, gy: -.23, brake}, false, 0, clock, theme.camera);
  const left = render(-90, '06:00'), right = render(90, '18:00'), center = render(0, '12:00');
  assert(left.transforms.sedan.ry > center.transforms.sedan.ry && right.transforms.sedan.ry < center.transforms.sedan.ry);
  assert(left.transforms.sedan.tx < center.transforms.sedan.tx && right.transforms.sedan.tx > center.transforms.sedan.tx);
  assert.strictEqual(center.uniform('road','drive')[1], 0);
  assert.strictEqual(render(null,'00:00').uniform('road','drive')[1], 0);
  const bend = right.uniform('road','drive')[1];
  assert(bend > .34 && bend < .35);
  assert.strictEqual(right.uniform('forest','travel')[1], bend);
  assert.strictEqual(right.uniform('mountains','travel')[1], bend);
  assert.strictEqual(right.uniform('sedan','drive')[2], 1);
  assert.strictEqual(render(0,'00:00',false).uniform('road','drive')[2], 0);
  assert(scene.braking(40,'4',-.06,true) && !scene.braking(40,'4',-.06,false));
  assert(!scene.braking(40,'R',-.22,true) && !scene.braking(0,'D',-.22,true));
  assert.strictEqual(center.uniform('bg','light')[0], 1);
  assert.strictEqual(render(0,'00:00').uniform('bg','light')[0], 0);
  assert.strictEqual(left.uniform('bg','light')[1], 1);
  assert.strictEqual(right.uniform('bg','light')[1], 1);
  ['23:59','00:00','05:30','06:30','12:00','18:15','22:00'].forEach(clock => {
    const frame = render(-8, clock);
    scene.parts.slice(0,5).forEach(([key,vs,fs,tex,bindings]) => {
      assert(bindings.includes('light'));
      assert.deepStrictEqual(frame.uniform(key,'light'),frame.uniform('bg','light'));
    });
  });
});

runTest('Light and Wiper callbacks decode both BMW field variants without using BC stalk bits', () => {
  class FakeCar {
    constructor(ctx, groups, extra) { this.fields = extra; }
    onSample() {}
  }
  const vehicle = require(path.join(appDir,'vehicle')).startVehicle({}, {Car: FakeCar});
  try {
    const spec = require(path.join(appDir, 'app.json'));
    const fields = vehicle.car.fields;
    const light = fields['de.bmw.body.Light'], wiper = fields['de.bmw.body.Wiper'];
    for (const iface of ['de.bmw.body.Light','de.bmw.body.Wiper']) {
      Object.keys(fields[iface]).forEach(k => assert.strictEqual(spec.signals[iface][k], 's'));
    }
    const read = k => vehicle.store.get(k).value;
    light.StatusFunctionsIndicators({activeFunctionIndicateDirection:'TIPPBLINKEN_LINKS'});
    assert.strictEqual(read('light.indicators'), 'left');
    light.StatusFunctionsIndicators2({activeFunctionIndicateDirection:8});
    assert.strictEqual(read('light.indicators'), 'right');
    light.StatusFunctionsIndicators({activeFunctionIndicateDirection:255, controlIndicateDirection:8});
    assert.strictEqual(read('light.indicators'), 'both');
    light.StatusFunctionsIndicators2({controlIndicateDirection:'DAUER_BLINKEN_RECHTS_EIN'});
    light.StatusFunctionsIndicators({activeFunctionIndicateDirection:255,controlIndicateDirection:15});
    assert.strictEqual(read('light.indicators'), 'right');
    light.StatusFunctionsIndicators2({activeFunctionIndicateDirection:'BLINKEN_AUS'});
    assert.strictEqual(read('light.indicators'), 'off');
    assert.strictEqual(vehicle.bc.pressCount,0);
    light.LampExterior({controlFunctionBrakeLight:'ON_BL'});
    assert.strictEqual(read('light.brake'), true);
    light.LampExterior({controlFunctionBrakeLight:1});
    assert.strictEqual(read('light.brake'), false);
    wiper.wiper({positionWiperBlade:'WISCHER_INNERHALB_PARKPOSITION'});
    wiper.wiper({positionWiperBlade:15});
    assert(!vehicle.store.get('wiper.sweep'));
    wiper.wiper({positionWiperBlade:'WISCHER_AUSSERHALB_PARKPOSITION'});
    assert.strictEqual(read('wiper.sweep'), true);
    wiper.rainSensorWiperSpeed({speedWiper:1,intensityRain:255});
    const low = read('wiper.level');
    assert(low>0 && low<1);
    wiper.rainSensorWiperSpeed({speedWiper:3,intensityRain:248});
    assert(read('wiper.level')>low);
    wiper.rainSensorWiperSpeed({speedWiper:0,intensityRain:248});
    wiper.rainSensorWiperSpeed({speedWiper:15});
    assert.strictEqual(read('wiper.level'),0);
  } finally { vehicle.stop(); }
});

runTest('BMW dipped, main and flasher fields drive the native Alpine scene with valid fallback precedence', () => {
  class FakeCar {
    constructor(ctx, groups, fields) { this.fields = fields; }
    onSample() {}
  }
  const v = require(path.join(appDir,'vehicle')).startVehicle({}, { Car: FakeCar });
  try {
    const light = v.car.fields['de.bmw.body.Light'];
    const vehicle = v.car.fields['de.bmw.infotainment.vehicle.Vehicle2'];
    const spec = require(path.join(appDir,'app.json'));
    assert.strictEqual(spec.signals['de.bmw.infotainment.vehicle.Vehicle2'].statusLightStatus, 'rs');
    const theme = BUNDLED_THEMES.find(item => item.id === 'alpine-gt-3d');
    const client = new ClusterRender('cluster_3d');
    let now = Date.UTC(2026, 10, 1, 22);
    const engine = new Cluster3DEngine({
      client, signals: v.store, themeProvider: () => theme, now: () => now,
      enabled: () => true, live: () => true, settleMs: 0, log: { info() {}, warn() {} }
    });
    const send = client.uniform.bind(client);
    let beams, icon;
    client.uniform = (ref, key, values, opts) => {
      if (key === 'u_beams') beams = values.slice(0,3);
      if (key === 'u_headlampIcon') icon = values[0];
      send(ref,key,values,opts);
    };
    const check = (expected, symbol) => {
      now += 50;
      engine.tick();
      assert.deepStrictEqual(beams,expected);
      assert.strictEqual(icon,symbol);
    };
    check([1,1,0],0); // missing telemetry, nighttime scene
    light.LowBeam({statusLowBeam:'FAHRLICHT_AUSSCHALTEN'});
    check([0,0,0],0);
    vehicle.statusLightStatus({statusLightStatusError:1,statusDippedBeam:1,statusMainBeam_headlightFlasher:1});
    check([0,0,0],0);
    vehicle.statusLightStatus({statusLightStatusError:0,statusDippedBeam:'EIN',statusMainBeam_headlightFlasher:'EIN'});
    check([1,1,1],2);
    light.LampExterior2({controlFunctionDippedBeamLeftHand:'OFF_DIPB_L',
      controlFunctionDippedBeamRightHand:'LOW_LEVEL_3_DIPB_R',controlFunctionMainBeam:'OFF_MAB'});
    check([0,1,0],1);
    light.LowBeam({statusLowBeam:1});
    light.LampExterior2({controlFunctionDippedBeamLeftHand:1,controlFunctionDippedBeamRightHand:1,controlFunctionMainBeam:1});
    now += 180000;
    check([0,0,0],0); // explicit OFF survives a long gap between change notifications
    for (const mode of [2,5,6,7,'ON_MAB_MODE_1','ON_MAB_MODE_2','ON_MAB_MODE_3','ON_MAB_MODE_4']) {
      light.LampExterior2({controlFunctionDippedBeamLeftHand:2,controlFunctionDippedBeamRightHand:7,controlFunctionMainBeam:mode});
      check([1,1,1],2);
      light.LampExterior2({controlFunctionDippedBeamRightHand:2,controlFunctionMainBeam:1});
      check([1,1,0],1);
    }
    light.LampExterior2({controlFunctionDippedBeamLeftHand:7,controlFunctionDippedBeamRightHand:7,controlFunctionMainBeam:15});
    check([1,1,1],2);
    vehicle.statusLightStatus({statusLightStatusError:3});
    check([1,1,0],1);
    light.LowBeam({statusLowBeam:3});
    now += 12 * 3600000;
    check([0,0,0],0);
  } finally { v.stop(); }
});

runTest('Alpine beam direction follows the bend on the road, evergreens and rain', () => {
  const scene = require(path.join(appDir,'alpine'));
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  for (const steer of [-72, 0, 72]) {
    const frame = scene.frame(theme, {steer,lowLeft:true,lowRight:false,highBeam:true}, false, 0, '12:00', theme.camera);
    const bend = frame.uniform('road','drive')[1];
    assert.strictEqual(Math.sign(bend),Math.sign(steer));
    for (const name of ['road','forest','rain']) {
      assert(scene.parts.find(p => p[0] === name)[4].includes('beams'));
      assert.deepStrictEqual(frame.uniform(name,'beams'),[1,0,1,bend]);
    }
    assert.deepStrictEqual(frame.uniform('bg','headlampIcon'),[2]);
  }
});

runTest('Alpine lamp edges, reflections, rain onset and gradual drying are consistent at rest', () => {
  const scene = require(path.join(appDir,'alpine'));
  const theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  let fx = scene.effects(null,'off',0,100);
  function tick(turn,level,now,lamps) {
    fx = scene.effects(fx,turn,level,now);
    const frame = scene.frame(theme,{effects:fx,speed:0,brake:true},false,0,'21:45',theme.camera);
    ['sedan','road','spray'].forEach(key => {
      assert.deepStrictEqual(frame.uniform(key,'lamps'),lamps);
    });
    ['sedan','road','rain'].forEach(key => {
      assert.deepStrictEqual(frame.uniform(key,'weather'),[fx.rain,fx.wet]);
    });
    assert.strictEqual(frame.uniform('sedan','drive')[2],1);
    return frame;
  }
  tick('left',1,200,[1,0]);
  assert(fx.rain>fx.wet && fx.wet>0);
  tick('left',1,534,[1,0]);
  tick('left',1,535,[0,0]);
  tick('left',1,840,[1,0]);
  tick('right',1,903,[0,1]);
  tick('both',1,1400,[1,1]);
  tick('both',1,1770,[0,0]);
  tick('off',1,2240,[0,0]);
  tick('off',0,4840,[0,0]);
  assert(fx.rain<.02 && fx.wet>.45);
  const dry = tick('off',0,48000,[0,0]);
  assert.deepStrictEqual(dry.uniform('road','weather'),[0,0]);
  assert.deepStrictEqual(dry.uniform('rain','rainTime'),[0]);
});

runTest('Alpine skips inactive rain, spray and G-force updates and restores the current state when visible', () => {
  const scene = require(path.join(appDir,'alpine'));
  const theme = BUNDLED_THEMES.find(t=>t.id==='alpine-gt-3d');
  const id = key=>scene.parts.findIndex(part=>part[0]===key)+1;
  const client = new ClusterRender('cluster_3d');
  const store = new SignalStore();
  let now = 12000, page = 0;
  const engine = new Cluster3DEngine({
    client, signals:store, themeProvider:()=>theme, now:()=>now,
    enabled:()=>true, live:()=>true, settleMs:0, bcPageIndex:()=>page,
    log:{info(){},warn(){}}
  });
  const tick = (delay, wiper, steer) => {
    now += delay;
    store.set('wiper.level',wiper,now);
    store.set('vehicle.speed',82,now);
    store.set('chassis.steering.degrees',steer,now);
    store.set('chassis.g.lateral',.28,now);
    store.set('chassis.g.longitudinal',.12,now);
    engine.tick();
  };
  try {
    tick(1,0,0);
    const layer=client.layers.get(engine.refs.mesh);
    const value=(key,name)=>layer.uniforms[id(key)+':u_'+name];
    const data=(key,name)=>value(key,name).v.split(' ').map(Number);
    assert.deepStrictEqual(data('spray','axles'),[0,0,0,0]);
    assert.deepStrictEqual(data('rain','weather'),[0,0]);
    assert.deepStrictEqual(data('scope','alpha'),[0]);
    const sky=value('sedan','sun'), dry=value('spray','axles');
    tick(100,0,35);
    assert.strictEqual(value('sedan','sun'),sky);
    assert.strictEqual(value('spray','axles'),dry);
    assert(!value('rain','rainTime') && !value('scope','g'));
    assert(!value('glazing','spin') && !value('glazing','axles'));
    page=3;
    tick(100,1,75);
    assert(data('rain','weather')[0]>0 && data('spray','axles')[3]>0);
    assert(data('rain','rainMotion')[0]>0);
    assert.deepStrictEqual(data('scope','alpha'),[1]);
    assert(data('scope','g')[0]>0);
    assert.deepStrictEqual(data('marks','redline'),[.75]);
    assert.deepStrictEqual(data('icons','page'),[3]);
    page=0;
    tick(50000,0,-45);
    assert.strictEqual(data('rain','weather')[0],0);
    assert.strictEqual(data('spray','axles')[3],0);
    assert.strictEqual(data('scope','alpha')[0],0);
    const oldPose=layer.parts.get(id('spray')).transform.ry;
    tick(100,0,-65);
    assert.strictEqual(layer.parts.get(id('spray')).transform.ry,oldPose);
    tick(100,1,-65);
    assert.strictEqual(layer.parts.get(id('spray')).transform.ry,layer.parts.get(id('sedan')).transform.ry);
    assert(data('rain','rainMotion')[0]<0);
    assert(data('spray','axles')[3]>0);
    assert.strictEqual(layer,client.layers.get(engine.refs.mesh));
  } finally {engine.stop();}
});

runTest('Alpine keeps forest bounds on the whole tree and only pads text after the last glyph', () => {
  const {forest}=require(path.join(appDir,'alpine_mesh')).buildAlpine(fontMetrics).parts;
  for(let i=0;i<forest.positions.length/3;i+=4){
    const minX=Math.min(...[0,1,2,3].map(j=>forest.positions[(i+j)*3]));
    for(let j=0;j<4;j++) assert.strictEqual(forest.colors[(i+j)*4+3],minX);
  }
  const {layoutLine}=require(path.join(appDir,'text'));
  for(const label of ['','123','1 2 3','TRIP & FUEL','1234567890'.repeat(4)]){
    const {codes}=layoutLine([{text:label},{text:' km',secondary:true}],fontMetrics,10,.5,.03,.67,true);
    const pad=codes.indexOf(-1);
    if(pad>=0) assert(codes.slice(pad).every(code=>code===-1));
  }
});

runTest('A refused Alpine switch restores the shown Hyperion once and never locks out other themes', () => {
  const client = new ClusterRender('cluster_3d');
  client.connect = () => client.emit('ready');
  const values = {show:'on',themeId:'bmw-hyperion-3d',onlineRepos:'off'};
  const listeners = [];
  const settings = {
    get: k => values[k], onChange: fn => listeners.push(fn),
    set(k, v) { values[k] = v; listeners.forEach(fn => fn(k,v)); }
  };
  let now = 10000;
  const core = require(path.join(appDir, 'core')).makeCore({
    settings, log:{info(){},warn(){}}, dataDir:fs.mkdtempSync(path.join(os.tmpdir(),'c3d-switch-'))
  }, {
    client, now:()=>now, settleMs:100,
    startVehicle:()=>({store:new SignalStore(), live:()=>true, hold:()=>null, carUnits:()=>null, stop(){}})
  });
  const e = core.engine;
  function settle() { e.tick(); now+=101; e.tick(); }
  try {
    settle();
    const first = e.refs.mesh;
    assert(first && e.refs.texts.lHdr);
    client._event({ev:'layer',ref:first,state:'shown'});
    client._event({ev:'layer',ref:e.refs.extraMesh,state:'shown'});
    core.selectTheme('alpine-gt-3d');
    e.status();
    e.tick();
    assert.strictEqual(client.layers.size,0);
    now+=101;
    e.tick();
    const alpine = e.refs.mesh;
    assert(alpine && e.refs.texts.page);
    client._event({ev:'error',op:'part',ref:first,reason:'late error'});
    assert(!e.failed && e.shown);
    client._event({ev:'error',op:'part',ref:alpine,reason:'effect did not compile'});
    assert.strictEqual(client.layers.size,0);
    assert.strictEqual(values.themeId,'bmw-hyperion-3d');
    settle();
    assert(e.refs.texts.lHdr && !e.failed && e.shown);
    assert(e.status().renderError.includes('effect did not compile'));
    client._event({ev:'error',op:'mesh',ref:alpine,reason:'no such part'});
    assert(!e.failed);
    client._event({ev:'layer',ref:e.refs.backdrop,state:'error',reason:'refused'});
    settle();
    assert(e.failed && !e.shown && !client.layers.size);
    assert.strictEqual(values.themeId,'bmw-hyperion-3d');
    core.selectTheme('bmw-vision-3d');
    settle();
    assert(e.shown && !e.failed && !e.status().renderError);
    client._event({ev:'error',op:'part',ref:e.refs.extraMesh,reason:'rejected secondary layer'});
    assert(e.failed && e.renderError.includes('rejected secondary layer') && !client.layers.size);
    core.toggleShow();
    settle();
    assert(!e.shown && !client.layers.size);
    core.toggleShow();
    settle();
    assert(e.shown && !e.failed && !e.renderError);
  } finally {
    core.stop();
    fs.rmSync(path.dirname(core.themeStore.dir), { recursive:true, force:true });
  }
});

runTest('Alpine GT renders on native client, swaps with Hyperion after status polls, and retains safety strip', () => {
  const cr = new ClusterRender('cluster_3d');
  const store = new SignalStore();
  let theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  let bc = 0, now = 10000, strip = 'car';
  const engine = new Cluster3DEngine({
    client: cr, signals: store, themeProvider: () => theme, now: () => now,
    enabled: () => true, live: () => true, settleMs: 0, bottomStrip: () => strip,
    bcPageIndex: () => bc, log: { info: () => {}, warn: () => {} }
  });
  const send = cr.uniform.bind(cr);
  cr.uniform = (ref, key, v, opts) => {
    assert(v.every(Number.isFinite), 'invalid uniform ' + key);
    send(ref, key, v, opts);
  };
  engine.tick();
  assert(engine.refs.band);
  assert(!engine.refs.visionEmblemAsset);
  const m = engine.refs.mesh, mem = engine.memoryStats();
  const programs = new Set();
  cr.layers.forEach(l => {
    if (l.kind === 'effect') programs.add(l.opts.fs);
    l.parts.forEach(p => programs.add(p.msg.vs + '\n' + p.msg.fs));
  });
  assert(programs.size <= 16);
  const uniforms = cr.layers.get(m).uniforms;
  for (const [i, key] of ['marks','hand','icons'].entries()) {
    const part = require(path.join(appDir,'alpine')).parts.findIndex(p => p[0] === key) + 1;
    assert.strictEqual(uniforms[part + ':u_pass'].v, String(i));
  }
  assert(mem.layers < 64 && mem.rendererBytes < 16 * 1024 * 1024);
  assert.strictEqual(cr.layers.get(m).parts.size, mem.meshParts);
  cr.layers.get(m).parts.forEach(p => assert(Buffer.isBuffer(p.geometry)));
  store.set('vehicle.speed', 160, now);
  store.set('engine.rpm', 6200, now);
  store.set('fuel.level', 32, now);
  for (bc = 0; bc < 4; bc++) {
    now += 100;
    engine.tick();
    assert.strictEqual(engine.refs.mesh, m);
    assert(engine.lastText.page.includes(engine.status().bcPage));
    assert(!JSON.stringify(engine.lastText).match(/NaN|undefined/));
  }
  assert(engine.smooth.speed > 99 && engine.smooth.speed < 100);
  store.set('chassis.steering.degrees', 55, now);
  store.set('chassis.g.longitudinal', -.25, now);
  now += 100;
  engine.tick();
  assert(engine.smooth.motion.steer[1] > engine.smooth.motion.steer[0]);
  assert(engine.smooth.motion.front[0] < 0 && engine.smooth.motion.rear[0] > 0);
  assert(engine.smooth.steering.degrees > 20 && engine.smooth.steering.degrees < 55);
  const initialBend = engine.smooth.steering.bend;
  assert(initialBend > 0 && initialBend < .15);
  assert(engine.smooth.brake);
  now += 1600;
  store.set('chassis.g.lateral', .6, now);
  engine.tick();
  assert(engine.smooth.steering.degrees > 0 && !engine.smooth.brake);
  assert(engine.smooth.steering.bend >= initialBend, 'lateral G must not reverse a held wheel');
  store.set('vehicle.speed', 80, now);
  now += 100;
  engine.tick();
  store.set('vehicle.speed', 75, now);
  now += 200;
  engine.tick();
  assert(engine.smooth.brake);
  store.set('vehicle.speed', 0, now);
  const parked = engine.smooth.sceneryMetres;
  const spinAtStop = engine.smooth.motion.spin;
  store.set('engine.rpm', 5999, now);
  now += 16;
  engine.tick();
  assert(engine.lastText.rpm.includes('PREP'));
  store.set('engine.rpm', 6000, now);
  now += 16;
  engine.tick();
  assert(engine.lastText.rpm.includes('SHIFT'));
  assert.strictEqual(engine.smooth.sceneryMetres, parked);
  assert.deepStrictEqual(engine.smooth.motion.spin,spinAtStop);
  store.set('wiper.sweep',true,now);
  store.set('light.indicators','left',now);
  store.set('light.brake',true,now);
  now += 100;
  engine.tick();
  assert(engine.smooth.brake && engine.smooth.effects.left && engine.smooth.effects.rain > 0);
  now += 350;
  store.set('light.indicators','left',now);
  store.set('light.brake',false,now);
  engine.tick();
  assert(!engine.smooth.effects.left && !engine.smooth.brake);
  now += 320;
  engine.tick();
  assert(engine.smooth.effects.left && engine.smooth.effects.rain > .3);
  now += 92000;
  engine.tick();
  assert(!engine.smooth.effects.left && !engine.smooth.effects.rain && !engine.smooth.effects.wet);
  strip = 'off';
  engine.tick();
  assert(!engine.refs.band);
  const alpine = theme;
  theme = BUNDLED_THEMES.find(t => t.id === 'bmw-hyperion-3d');
  engine.status();
  engine.tick();
  assert(engine.refs.texts.lHdr);
  theme = alpine;
  engine.status();
  engine.tick();
  assert(engine.refs.texts.page);
  engine.stop();
  assert.strictEqual(cr.layers.size, 0);
});

runTest('BMW paint is saved per model and follows it between independent GT selectors', () => {
  const paint = require(path.join(appDir,'paint'));
  const spec = require(path.join(appDir,'app.json'));
  const setting = k => spec.settings.find(s => s.key === k);
  const models = setting('alpineVehicle').options;
  assert.deepStrictEqual(setting('pacificVehicle').options.slice(0,9), models);
  assert.strictEqual(setting('pacificVehicle').options[9][0], 'm6');
  assert.strictEqual(setting('pacificVehicle').default,'g12');
  const palette = setting('alpinePaint').options;
  assert.deepStrictEqual(setting('pacificPaint').options,palette);
  assert.strictEqual(palette.length,13);
  const data = {alpineVehicle:'g80'}, listeners = [];
  const settings = {get:k=>data[k],set(k,v){data[k]=v;listeners.forEach(fn=>fn(k,v));},onChange:fn=>listeners.push(fn)};
  const read = paint.connect(settings);
  assert.strictEqual(read('g12'),null);
  assert.strictEqual(read('g80'),null);
  settings.set('alpinePaint','C4G');
  settings.set('pacificVehicle','g80');
  assert.strictEqual(data.pacificPaint,'C4G');
  settings.set('pacificPaint','C3G');
  assert.strictEqual(data.alpinePaint,'C3G');
  settings.set('alpineVehicle','m5');
  assert.strictEqual(data.alpinePaint,'original');
  settings.set('alpinePaint','C31');
  assert.strictEqual(data.pacificPaint,'C3G');
  settings.set('pacificVehicle','g12');
  assert.strictEqual(data.pacificPaint,'original');
  settings.set('pacificVehicle','m6');
  settings.set('pacificPaint','X16');
  assert.strictEqual(read('m6'),paint.finish('X16'));
  listeners.length=0;
  const restored = paint.connect(settings);
  assert.deepStrictEqual(restored('m5'),paint.finish('C31'));
  settings.set('alpineVehicle','g80');
  assert.strictEqual(data.alpinePaint,'C3G');
  settings.set('alpinePaint','original');
  assert.strictEqual(restored('g80'),null);
  settings.set('alpinePaint','constructor');
  assert.strictEqual(data.alpinePaint,'original');
  assert.strictEqual(paint.finish('__proto__'),null);
});

runTest('Both GT scenes switch every vehicle and paint live without rebuilding for color', () => {
  const spec = require(path.join(appDir,'app.json')), paint = require(path.join(appDir,'paint'));
  const setting = k => spec.settings.find(s => s.key === k);
  let vehicle, finish, theme, now = 0;
  const cr = new ClusterRender('cluster_3d'), store = new SignalStore();
  const e = new Cluster3DEngine({client:cr, signals:store, themeProvider:()=>theme, now:()=>now,
    enabled:()=>true,live:()=>true,settleMs:0,log:{info(){},warn(){}},
    alpineVehicle:()=>vehicle,pacificVehicle:()=>vehicle,vehiclePaint:id=>{assert.strictEqual(id,vehicle);return finish;}});
  function tick(){now+=50;e.tick();assert(e.shown && !e.failed,vehicle+' '+e.renderError);}
  try {
    cr.emit('ready');
    for(const gt of ['alpine','pacific']){
      theme=BUNDLED_THEMES.find(t=>t.id===gt+'-gt-3d');
      for(const [key] of setting(gt+'Vehicle').options){
        vehicle=key;finish=null;
        tick();
        const ref=e.refs.mesh, layer=cr.layers.get(ref), scene=e.geoBundle.scene;
        assert.strictEqual(e.geoBundle.vehicle,key);
        const original=key==='m6', coast=gt==='pacific';
        const body=scene.parts.findIndex(p=>p[0]===(original?'car':'sedan'))+1;
        const at=name=>layer.uniforms[body+':u_'+name].v.split(' ').map(Number);
        const mem=e.memoryStats();
        assert.strictEqual(mem.meshParts,coast?(original?16:13):15);
        assert(mem.indices<393216 && 16*1024*1024-mem.rendererBytes>4308992,key+' map headroom');
        if(!original)assert.deepStrictEqual(at('paint'),[0,0,0,1]);
        if(coast&&!original) {
          assert(!scene.assets.plates && !scene.parts.some(p=>p[0]==='glow'));
          const geo=e.geoBundle.parts.sedan, alpine=require(path.join(appDir,'garage')).load(key).sedan;
          assert.strictEqual(geo.positions.length,alpine.positions.length);
          for(let i=0;i<geo.positions.length/3;i++){
            const c=geo.colors, j=i*4, v=alpine.colors;
            assert.strictEqual(c[j+1],v[j]*4096+v[j+1]*16+v[j+3]);
            assert.strictEqual(c[j+2],v[j+2]);
            assert.strictEqual(((c[j+3]>>10)-256)/2,alpine.texcoords[i*2]);
            assert.strictEqual(((c[j+3]&1023)-1024)/2,alpine.texcoords[i*2+1]);
            for(let axis=0;axis<3;axis++)
              assert.strictEqual(((c[j]>>(16-8*axis))&255)-127,Math.round(alpine.normals[i*3+axis]*127)||0);
          }
        }
        const colors = new Set();
        for(const [code] of setting(gt+'Paint').options.slice(1)){
          finish=paint.finish(code);
          assert(finish && finish.length===4 && finish.every(x=>x>=0 && x<=1));
          tick();
          assert.strictEqual(e.refs.mesh,ref,'paint rebuilt the scene');
          colors.add(at('paint').join('/'));
          if(original)assert.deepStrictEqual(at('plate'),[0]);
          else assert.deepStrictEqual(at('paint'),finish);
        }
        assert.strictEqual(colors.size,12,key);
      }
    }
  } finally { e.stop(); }
});


runTest('Pacific GT stays inside every renderer limit and its textures match their declared size', () => {
  const Pacific = require(path.join(appDir,'pacific'));
  const { buildPacific } = require(path.join(appDir,'pacific_mesh')), packed = require(path.join(appDir,'packed'));
  const bundle = buildPacific(fontMetrics);
  assert.deepStrictEqual(Object.keys(bundle.parts).sort(), Pacific.parts.map(p => p[0]).sort());
  assert(Pacific.parts.length <= 16 && Object.keys(Pacific.assets).length + 1 <= 16);
  for (const key of Object.keys(bundle.parts)) {
    const g = bundle.parts[key];
    const v = g.positions ? g.positions.length / 3 : null;
    if (v === null) continue;
    assert(v >= 3 && v <= 65535, key);
    // The service refuses a larger part, and the car would be missing.
    assert(g.indices.length <= 196605, key + ' indices ' + g.indices.length);
    for (const a of ['positions','normals','texcoords','colors']) if (g[a]) assert(Array.prototype.every.call(g[a], Number.isFinite), key + ' ' + a);
    assert(g.indices.length % 3 === 0 && Array.prototype.every.call(g.indices, i => i < v), key + ' indices');
  }
  assert(bundle.stats.totalIndices < 393216);
  let pixels = 0;
  for (const name of Object.keys(Pacific.assets)) {
    const a = Pacific.assets[name];
    assert(['etc2rgba','etc2rgb','rgba8'].includes(a.format), name);
    assert(a.w <= 2048 && a.h <= 2048 && a.w % 4 === 0 && a.h % 4 === 0);
    let w = a.w, h = a.h, bytes = 0;
    const perPixel = a.format === 'rgba8' ? 4 : a.format === 'etc2rgb' ? .5 : 1;
    // Mipmaps need sides that are powers of two on every renderer.
    if (/mips/.test(a.sampling)) assert((w & (w - 1)) === 0 && (h & (h - 1)) === 0, name);
    do { bytes += w * h * perPixel; w /= 2; h /= 2; } while (/mips/.test(a.sampling) && w % 4 === 0 && h % 4 === 0);
    assert.strictEqual(packed(a.file).length, bytes, a.file);
    pixels += bytes;
  }
  assert(pixels < 11 * 1024 * 1024, 'pixels ' + pixels);
  // Opaque passes come first, near to far, and only they write depth.
  const order = Pacific.parts.map(p => p[0]);
  assert.deepStrictEqual(order.slice(0,4), ['mask','car','wheels','cabin']);
  order.forEach(key => {
    const look = Pacific.material(key);
    if (['glass','fog','glow','spray','rain'].includes(key)) assert(look.depth && !look.depth_write, key);
    if (['gauge','panels','scope'].includes(key)) assert(!look.depth && !look.depth_write, key);
  });
  // Every declared input exists in its program, so nothing is sent in vain.
  const GL = Object.assign({}, require(path.join(appDir,'shaders_3d')), require(path.join(appDir,'alpine_gl')), require(path.join(appDir,'pacific_gl')));
  const declares = (src, name) => new RegExp('uniform\\s+(?:highp |mediump )?\\w+\\s+u_' + name + '\\b').test(src);
  Pacific.parts.forEach(([key,vs,fsrc,textures,uniforms]) => {
    const src = GL[vs] + GL[fsrc];
    assert(src.length < 65536, key);
    uniforms.concat(textures || []).forEach(name => assert(declares(src,name), key + ' has no u_' + name));
  });
  Pacific.bg.concat(Pacific.bgAssets,'inset').forEach(name => assert(declares(GL[Pacific.background],name), 'backdrop has no u_' + name));
});

runTest('No theme asks for what the renderer refuses', () => {
  // The client sends these unchecked, and one refused part hides a whole scene.
  // tests/renderer_service.cjs asks the real service.
  for (const theme of BUNDLED_THEMES) {
    const cr = new ClusterRender('cluster_3d'), engine = new Cluster3DEngine({client:cr, signals:new SignalStore(), themeProvider:()=>theme,
      now:()=>10000, enabled:()=>true, live:()=>true, settleMs:0, log:{info(){},warn(){}}});
    const given = new Map(), send = cr.geometry.bind(cr);
    cr.geometry = (ref, part, g) => { given.set(ref + ':' + part, g); return send(ref, part, g); };
    engine.tick();
    cr.layers.forEach((l, ref) => l.parts && l.parts.forEach((p, id) => {
      const at = theme.id + ' part ' + id, g = given.get(ref + ':' + id);
      if (p.msg.depth === 0) assert(p.msg.depth_write === undefined && p.msg.depth_func === undefined, at + ' ignores depth but sets how it is written');
      for (const [name, key] of [['a_normal','normals'],['a_texcoord','texcoords'],['a_color','colors']])
        if (new RegExp('attribute\\s+(?:\\w+\\s+)?vec\\d\\s+' + name).test(p.msg.vs)) assert(g[key] && g[key].length, at + ' has no ' + key);
    }));
    engine.stop();
  }
});

runTest('Pacific GT leaves room for a map or a HUD picture and has a lighter version', () => {
  const Pacific = require(path.join(appDir,'pacific'));
  const cr = new ClusterRender('cluster_3d'), warnings = [];
  let theme = BUNDLED_THEMES.find(t => t.id === 'pacific-gt-3d'), now = 10000;
  const engine = new Cluster3DEngine({client:cr, pacificVehicle:()=>'m6', signals:new SignalStore(), themeProvider:()=>theme, now:()=>now,
    enabled:()=>true, live:()=>true, settleMs:0, log:{info(){},warn(m){warnings.push(m);}}});
  const size = name => cr.layers.get(engine.refs.sceneAssets[Object.keys(Pacific.assets).indexOf(name)]).opts;
  engine.tick();
  // What Maps on cluster holds for its 1088x480 map.
  const full = engine.memoryStats();
  assert(!full.compact && 16 * 1024 * 1024 - full.rendererBytes > 4308992, 'left ' + (16 * 1024 * 1024 - full.rendererBytes));
  cr.emit('refused', 'asset', engine.refs.sceneAssets[7], "the service's pixel memory is full");
  assert(!engine.failed && !engine.shown && warnings.length === 1);
  now += 50; engine.tick();
  assert(engine.shown && engine.memoryStats().compact && engine.memoryStats().rendererBytes < 7.6 * 1024 * 1024);
  Object.keys(Pacific.assets).forEach(k => assert.strictEqual(size(k).w, Pacific.assets[k].w / (Pacific.assets[k].spare ? 2 : 1), k));
  // There is nothing lighter still, so a second refusal hands the panel back.
  cr.emit('refused', 'asset', engine.refs.sceneAssets[7], "the service's pixel memory is full");
  assert(engine.failed && /scene texture/.test(engine.renderError));
  theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d'); now += 50; engine.tick(); now += 50; engine.tick();
  theme = BUNDLED_THEMES.find(t => t.id === 'pacific-gt-3d'); now += 50; engine.tick();
  assert(engine.shown && !engine.memoryStats().compact);
  engine.stop();
});

runTest('Pacific GT follows the car through Alpine mechanics on the native client', () => {
  const Pacific = require(path.join(appDir,'pacific'));
  const cr = new ClusterRender('cluster_3d'), store = new SignalStore();
  let theme = BUNDLED_THEMES.find(t => t.id === 'pacific-gt-3d'), now = 10000, bc = 0, strip = 'car';
  const engine = new Cluster3DEngine({client:cr, pacificVehicle:()=>'m6', signals:store, themeProvider:()=>theme, now:()=>now,
    enabled:()=>true, live:()=>true, settleMs:0, bottomStrip:()=>strip, bcPageIndex:()=>bc, log:{info(){},warn(){}}});
  const send = cr.uniform.bind(cr);
  cr.uniform = (ref,key,v,opts) => { assert(v.every(Number.isFinite), 'invalid uniform ' + key); return send(ref,key,v,opts); };
  const at = (part,name) => cr.layers.get(engine.refs.mesh).uniforms[(Pacific.parts.findIndex(p => p[0] === part) + 1) + ':u_' + name].v.split(' ').map(Number);
  const tick = (ms) => { now += ms; engine.tick(); };
  store.set('provider.speed',true,now); store.set('provider.gear',true,now);
  store.set('vehicle.speed',0,now); store.set('transmission.gear','P',now); store.set('engine.rpm',760,now);
  engine.tick();
  const mesh = engine.refs.mesh, mem = engine.memoryStats(), programs = new Set();
  cr.layers.forEach(l => { if (l.kind === 'effect') programs.add(l.opts.fs); l.parts.forEach(p => programs.add(p.msg.vs + '\n' + p.msg.fs)); });
  assert(programs.size <= 16, 'programs ' + programs.size);
  assert(mem.layers < 64 && mem.rendererBytes < 16 * 1024 * 1024 && mem.meshParts === Pacific.parts.length);
  assert.strictEqual(Array.from(cr.layers.values()).filter(l => l.kind === 'asset').length, Object.keys(Pacific.assets).length + 1);
  // The LED sweep belongs to a parked start. It never changes the reading.
  tick(700);
  assert(at('gauge','tach')[0] > .5 && /7[56]\d/.test(engine.lastText.rpm), engine.lastText.rpm);
  tick(1200);
  assert(at('gauge','tach')[0] < .2);
  assert.strictEqual(at('cabin','drawn')[0], 1);
  // Two real doors stand in for four contacts. The text names the contact.
  store.set('panel.rl',true,now);
  for (let i = 0; i < 40; i++) tick(60);
  assert(at('car','doors')[0] > .9 && at('car','doors')[1] === 0);
  assert(engine.lastText.notice.includes('REAR LEFT DOOR OPEN'));
  store.set('panel.rl',false,now); store.set('panel.trunk',true,now);
  for (let i = 0; i < 40; i++) tick(60);
  assert(at('car','doors')[0] === 0 && at('car','doors')[2] > .9 && engine.lastText.notice.includes('TRUNK OPEN'));
  store.set('panel.trunk',false,now);
  for (let i = 0; i < 40; i++) tick(60);
  // On the move the cabin is skipped and the road follows the wheel. The
  // coast leans to the left on its own, so steering is measured against that.
  const rest = at('ground','road')[0];

  store.set('transmission.gear','4',now); store.set('transmission.program','D',now);
  for (const [sign,degrees] of [[1,60],[-1,-60]]) {
    for (let i = 0; i < 80; i++) {
      store.set('vehicle.speed',90,now); store.set('engine.rpm',3000,now); store.set('chassis.steering.degrees',degrees,now);
      tick(50);
    }
    assert(sign * (at('ground','road')[0] - rest) > .05, 'road bend ' + at('ground','road'));
    assert(sign * at('car','pose')[2] > 0);
    ['rail','cliff','plants','car'].forEach(part => assert.deepStrictEqual(at(part,'road'), at('ground','road')));
  }
  assert.strictEqual(at('cabin','drawn')[0], 0);
  // Everything is shut and the tail faces the camera, so the picture holds.
  assert.strictEqual(at('car','plate')[0], 1);
  const metres = at('ground','odo')[0];
  for (let i = 0; i < 10; i++) tick(50);
  assert(at('ground','odo')[0] > metres + 8);
  // Lamps, weather and warnings.
  store.set('light.brake',true,now); store.set('light.indicators','left',now); store.set('light.dipped.left',true,now); store.set('light.dipped.right',true,now);
  tick(60);
  assert(at('car','tail')[1] > .9 && at('car','tail')[2] > .5 && at('car','tail')[3] === 0 && at('ground','beams')[0] > .5);
  for (let i = 0; i < 40; i++) { store.set('wiper.sweep',true,now); store.set('wiper.level',1,now); store.set('vehicle.speed',90,now); tick(250); }
  assert(at('rain','weather')[0] > .5 && at('ground','road')[1] > .5 && Math.abs(at('spray','axles')[3]) > 0);
  store.set('engine.rpm',6200,now); tick(16);
  assert(engine.lastText.rpm.includes('SHIFT') && at('gauge','tach')[3] > .9);
  for (bc = 0; bc < 4; bc++) {
    tick(100);
    assert.strictEqual(engine.refs.mesh, mesh);
    assert(engine.lastText.page.includes(engine.status().bcPage));
    assert(!JSON.stringify(engine.lastText).match(/NaN|undefined/));
  }
  // A change of theme drops every texture, both ways.
  const pacific = theme;
  theme = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d'); engine.tick();
  assert.strictEqual(Array.from(cr.layers.values()).filter(l => l.kind === 'asset').length, 2);
  theme = pacific; strip = 'off'; engine.tick();
  assert.strictEqual(Array.from(cr.layers.values()).filter(l => l.kind === 'asset').length, Object.keys(Pacific.assets).length + 1);
  assert(!engine.refs.band);
  engine.stop();
  assert.strictEqual(cr.layers.size, 0);
});

runTest('Pacific GT light stays continuous through day, dusk, night and rain', () => {
  const Pacific = require(path.join(appDir,'pacific'));
  for (const rain of [0,.5,1]) {
    let last = null;
    for (let h = 1; h >= -1; h -= .005) {
      const l = Pacific.daylight([0, 1 - Math.min(1, Math.abs(h) * 1.6), 0, h], rain);
      const flat = [].concat(l.sunc, l.amb, l.haze, l.zenith, l.room, l.lit, l.shade, l.gloom);
      assert(flat.every(x => Number.isFinite(x) && x >= 0));
      assert(l.times[0] === 0 || l.times[0] === 2);
      assert(Math.abs(Math.hypot(l.sund[0],l.sund[1],l.sund[2]) - 1) < 1e-6);
      if (last) flat.forEach((x,i) => assert(Math.abs(x - last[i]) < .16, 'jump at ' + h.toFixed(3)));
      last = flat;
    }
  }
  const paint = sanitizeTheme(Object.assign({}, BUNDLED_THEMES.find(t => t.id === 'pacific-gt-3d'), {materials:{paint:[2,'x',0]}}));
  assert.deepStrictEqual(paint.materials.paint, [.009,.042,.155]);
});

// What the renderer fills in by itself (cluster-render PROTOCOL.md, Shaders). A
// shader that declares one of them as anything else is refused on the car with
// "effect did not compile". The stand-in display compiles nothing and takes it.
const RESERVED = { u_mvp: 'mat4', u_mv: 'mat4', u_m: 'mat4', u_v: 'mat4', u_p: 'mat4', u_normal: 'mat4' };
function uniformsOf(source) {
  const found = {}, plain = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  plain.replace(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+([^;]+);/g, (all, type, names) => {
    names.split(',').forEach(n => { const m = /^\s*(\w+)\s*(\[[^\]]*\])?/.exec(n); found[m[1]] = { type, array: !!m[2] }; });
  });
  return found;
}
runTest('No theme takes a name the renderer keeps, and every value has the size its shader declares', () => {
  assert.deepStrictEqual(uniformsOf('uniform highp vec2 a, b[3]; // uniform float u_m;\nuniform mat4 u_mvp;'), {a:{type:'vec2',array:false}, b:{type:'vec2',array:true}, u_mvp:{type:'mat4',array:false}});
  const size = { float: 1, vec2: 2, vec3: 3, vec4: 4, mat4: 16 };
  for (const theme of BUNDLED_THEMES) {
    const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
    let t = 1e6, page = 0;
    const values = { get: k => signals.get(k) }, feed = new (require(path.join(appDir,'drive_feed')).DriveFeed)({ values, now: () => t });
    const map = new (require(path.join(appDir,'nav_map')).NavMap)({ values, now: () => t, dataDir: null, mode: () => 'saved' });
    const engine = new Cluster3DEngine({client:cr, signals, themeProvider:()=>theme, navMap:map, driveFeed:feed, bcPageIndex:()=>page,
      enabled:()=>true, live:()=>true, settleMs:0, now:()=>t, log:{info(){},warn(){}}});
    // Every page in both kinds of mode, with the demo drive's readings.
    for (const mode of ['COMFORT','SPORT']) for (page = 0; page < 6; page++) {
      signals.set('source.demo', true, t); signals.set('vehicle.drive_mode', mode, t); signals.set('vehicle.speed', 90, t); signals.set('engine.rpm', 3000, t);
      for (let i = 0; i < 12; i++) { t += 90; engine.tick(); }
    }
    assert(engine.shown && !engine.failed, theme.id);
    cr.layers.forEach(l => {
      const programs = l.kind === 'effect' ? [[0, l.opts.vs || '', l.opts.fs]] : Array.from(l.parts || []).map(p => [p[0], p[1].msg.vs, p[1].msg.fs]);
      programs.forEach(([part, vs, fsrc]) => {
        const a = uniformsOf(vs), b = uniformsOf(fsrc), all = Object.assign({}, a, b);
        Object.keys(all).forEach(name => {
          if (RESERVED[name]) assert.strictEqual(all[name].type, RESERVED[name], theme.id + ' ' + name + ' belongs to the renderer');
          if (a[name] && b[name]) assert.deepStrictEqual(a[name], b[name], theme.id + ' ' + name + ' differs between its two shaders');
        });
        Object.values(l.uniforms).filter(u => (u.part || 0) === part).forEach(u => {
          const d = all[u.name], n = u.v.split(' ').length;
          if (d && !RESERVED[u.name]) assert(d.array ? n % size[d.type] === 0 : n === size[d.type], theme.id + ' sends ' + n + ' numbers for ' + d.type + ' ' + u.name);
        });
      });
    });
    engine.stop();
  }
});

runTest('All themes use valid shader identifiers and link when GLSLANG_VALIDATOR is supplied', () => {
  if (!process.env.GLSLANG_VALIDATOR) console.log('SKIPPED: no shader was compiled. Set GLSLANG_VALIDATOR to a glslang before a release.');
  // Match the renderer's default effect vertex interface. Check only the
  // program pairs actually submitted by the cluster client.
  const quad = '#version 100\nattribute vec2 a_position; uniform mat4 u_mvp; varying vec2 v_uv;\n' +
    'void main(){ v_uv=vec2(a_position.x,1.0-a_position.y); gl_Position=u_mvp*vec4(a_position,0.,1.); }';
  const seen = new Set();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'c3d-shaders-'));
  try {
    for (const theme of BUNDLED_THEMES) {
      const cr = new ClusterRender('cluster_3d');
      const engine = new Cluster3DEngine({client:cr, signals:new SignalStore(), themeProvider:()=>theme,
        enabled:()=>true, live:()=>true, settleMs:0, log:{info(){},warn(){}}});
      const check = (vs,fsrc) => {
        assert(vs && fsrc,theme.id);
        const pair = vs+'\0'+fsrc;
        if (seen.has(pair)) return;
        seen.add(pair);
        assert(!/\b(active|cast|filter|input|output|half|fixed)\b/.test(pair.replace(/\/\/[^\n]*/g,'')),theme.id+' uses a reserved GLSL identifier');
        if (!process.env.GLSLANG_VALIDATOR) return;
        const vert = path.join(tmp,'program.vert'), frag = path.join(tmp,'program.frag');
        fs.writeFileSync(vert,vs);
        fs.writeFileSync(frag,fsrc);
        execFileSync(process.env.GLSLANG_VALIDATOR,['-l',vert,frag]);
      };
      engine.tick();
      cr.layers.forEach(l => {
        if (l.kind === 'effect') check(l.opts.vs || quad, l.opts.fs);
        l.parts.forEach(p => check(p.msg.vs, p.msg.fs));
      });
      engine.stop();
    }
    assert(seen.size > 0);
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
});

runTest('Release starts with the packaged Car and draws Cockpit and Themes without live providers', () => {
  const spec = require(path.join(appDir, 'app.json'));
  const tgz = path.resolve(__dirname, '..', 'dist', 'cluster_3d@' + spec.version + '.tgz');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c3d-boot-'));
  try {
    execFileSync('tar', ['-xzf', tgz, '-C', root]);
    const sdk = path.join(root, 'node_modules', 'oap-sdk');
    fs.mkdirSync(sdk, { recursive: true });
    fs.copyFileSync(path.join(__dirname, 'boot-sdk.cjs'), path.join(sdk, 'index.js'));
    fs.mkdirSync(path.join(root, 'rhmiData', 'resources'), { recursive: true });
    fs.copyFileSync(path.join(root, 'package/rhmiData/application.json'), path.join(root, 'rhmiData/application.json'));
    const data = path.join(root, 'data');
    fs.mkdirSync(data);
    fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ onlineRepos: 'off' }));
    const out = execFileSync(process.env.CLUSTER_TEST_NODE || process.execPath, [path.join(root, 'package')], {
      cwd: data, timeout: 10000, encoding: 'utf8', env: { ...process.env, MGU_RENDERER: 'software' },
    });
    assert(out.includes('Cockpit and Themes displayed'));
    assert(!/ERROR|FATAL/.test(fs.readFileSync(path.join(data, 'cluster_3d.log'), 'utf8')));
    const nav = execFileSync(process.env.CLUSTER_TEST_NODE || process.execPath,
      [path.join(__dirname, 'gallery-navigation.cjs'),path.join(root, 'package/javascript')],
      {cwd:data, timeout:10000, encoding:'utf8', env:{...process.env, MGU_RENDERER:'software'}});
    assert(nav.includes('Gallery navigation passed'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

runTest('Current SDK-free package includes all seventeen themes, meshes, shaders and font assets', () => {
  const spec = require(path.join(appDir, 'app.json'));
  const tgz = path.resolve(__dirname, '..', 'dist', 'cluster_3d@' + spec.version + '.tgz');
  assert(fs.existsSync(tgz), 'Missing built package: ' + tgz);
  const listing = execFileSync('tar', ['-tzf', tgz], { encoding: 'utf8' });
  const pkg = JSON.parse(execFileSync('tar', ['-xOzf', tgz, 'package/package.json'], { encoding: 'utf8' }));
  const manifest = JSON.parse(execFileSync('tar', ['-xOzf', tgz, 'package/manifest.json'], {encoding:'utf8'}));
  assert.strictEqual(manifest.proxies['de.bmw.infotainment.KombiIF'].attributes.statusShowTimeDate,'rs');
  assert.strictEqual(pkg.mguInternet, true);
  assert.strictEqual(pkg.mguAppStartType, 'autostart');
  assert.strictEqual(pkg.license, spec.license);
  assert.strictEqual(pkg.version, spec.version);
  assert.deepStrictEqual(pkg.mguHmi, ['ID7']);
  assert.strictEqual(spec.settings.find(s => s.key === 'onlineRepos').default, 'on');
  assert.strictEqual(spec.settings.find(s => s.key === 'show').default, 'off');
  assert(listing.indexOf('package/javascript/app.js') >= 0, 'Missing app.js in package');
  assert(listing.indexOf('package/javascript/engine_3d.js') >= 0, 'Missing engine_3d.js in package');
  assert(listing.indexOf('package/javascript/mesh_builder.js') >= 0, 'Missing mesh_builder.js in package');
  assert(listing.indexOf('package/javascript/repos.js') >= 0, 'Missing repos.js in package');
  assert(listing.indexOf('package/javascript/themes.js') >= 0, 'Missing themes.js in package');
  assert(listing.indexOf('package/javascript/net.js') >= 0, 'Missing net.js in package');
  assert(listing.indexOf('package/javascript/font_sans.wad') >= 0, 'Missing font_sans.wad in package');
  assert(listing.indexOf('package/javascript/font_m5.wad') >= 0, 'Missing font_m5.wad in package');
  assert(listing.indexOf('package/javascript/font_m5.js') >= 0, 'Missing font_m5.js in package');
  assert(listing.indexOf('package/javascript/vision_mat.wad') >= 0, 'Missing vision_mat.wad in package');
  assert(listing.indexOf('package/javascript/vision_emblem.wad') >= 0, 'Missing vision_emblem.wad in package');
  for (const name of ['plate','tiles','lights','type']) assert(listing.indexOf('package/javascript/crystal_deck_' + name + '.wad') >= 0, 'Missing crystal_deck_' + name);
  assert.strictEqual(manifest.proxies['de.bmw.infotainment.navigation.guiding.Guidance'].attributes.nextIntersection,'s');
  // Crystal Deck Nav listens for the position and asks the map one question. It can set nothing.
  const nav = require(path.join(appDir,'nav_map'));
  nav.SERVICES.concat([['MapData', nav.MAP_DATA, 'Main_Instance', ['mpp']]]).forEach(([, iface, instance, fields]) => {
    assert.strictEqual(spec.signals[iface]._instances, instance);
    fields.forEach(f => assert.strictEqual(manifest.proxies[iface].attributes[f],'s', iface + '.' + f));
  });
  assert.deepStrictEqual(spec.signals[nav.MAP_DATA]._methods, ['getDataAttributesForLinks']);
  assert.strictEqual(spec.settings.find(s => s.key === 'navMap').default, 'saved');
  // Chicane Pro only listens to the camera, the tires and the set speed.
  const feed = require(path.join(appDir,'drive_feed'));
  feed.CAMERA.concat([['', feed.TPMS, '1', ['statusTyrePressure', 'statusTargetTyrePressure', 'statusTyreTemperature']]], feed.CRUISE.map(c => ['', c[0], '1', ['functionalLibraryData']])).forEach(([, iface, instance, members]) => {
    const declared = spec.signals[iface], sent = declared._broadcasts || [];
    assert.strictEqual(String(declared._instances || '1'), instance, iface);
    members.forEach(m => assert(sent.indexOf(m) >= 0 || declared[m], iface + '.' + m));
    assert(!declared._methods, iface + ' is only read');
    assert(manifest.proxies[iface], iface);
  });
  for (const name of ['drive_models','font_bracket']) assert(listing.indexOf('package/javascript/' + name + '.wad') >= 0, 'Missing ' + name);
  // Grand Touring's pictures and lettering are a download.
  assert(!/touring[^\n]*\.wad|font_jost\.wad|grand-touring/.test(listing));
  assert(listing.indexOf('oap-sdk') < 0, 'BMW SDK must NEVER be bundled!');
  const ids = BUNDLED_THEMES.map((t) => t.id);
  assert.strictEqual(ids.length, 17);
  assert.deepStrictEqual(spec.settings.find(s => s.key === 'themeId').options.map(o => o[0]).sort(), ids.slice().sort());
  ['crystal_base','crystal_keys_a','crystal_keys_b','crystal_stones','crystal_art_mph','crystal_art_kmh','font_crystal','crystal_deck_plate','crystal_deck_tiles','crystal_deck_lights','crystal_deck_type','crystal_nav_glass','crystal_nav_clear','crystal_nav_demo','font_classic','font_bracket','classic_mph_day','classic_mph_lit','classic_kmh_day','classic_kmh_lit'].forEach(name => {
    assert.deepStrictEqual(execFileSync('tar', ['-xOzf', tgz, 'package/javascript/' + name + '.wad'], {maxBuffer: 1 << 24}), fs.readFileSync(path.join(appDir, name + '.wad')));
  });
  for (const [key] of spec.settings.find(s => s.key === 'alpineVehicle').options) {
    const file = 'vehicle_' + key + '.wad';
    assert(execFileSync('tar', ['-xOzf',tgz,'package/javascript/' + file],{maxBuffer:1<<24})
      .equals(fs.readFileSync(path.join(appDir,file))), file);
  }
  ['performance','core','tz','page','cabin_signals','crystal','crystal_gl','crystal_native','font_crystal','alpine','garage','garage_gl','paint','alpine_mesh','alpine_gl','alpine_native','packed','pacific','pacific_mesh','pacific_gl','panel_layout','crystal_deck','crystal_deck_gl','crystal_deck_native','crystal_deck_type','crystal_nav','crystal_nav_gl','crystal_nav_native','nav_map','nav_osm','nav_store','nav_fetch','nav_route','nav_position','net','road_signals','classic','classic_gl','classic_native','font_classic','engine_3d','shaders_3d','themes','vehicle','signals','theme_packs','touring','touring_gl','touring_native','font_jost','glide','text_gl','bracket','bracket_gl','bracket_native','font_bracket'].forEach(name => {
    const file = name + '.js';
    assert(listing.includes('package/javascript/' + file));
    assert.deepStrictEqual(execFileSync('tar', ['-xOzf',tgz,'package/javascript/' + file]),fs.readFileSync(path.join(appDir,file)));
  });
  // Check the actual packaged request. Leave at least twice the size of the
  // installed files and a full Nav cache for upgrades and downloaded assets.
  const installed = execFileSync('tar', ['-tvzf',tgz]).toString().split('\n').reduce((sum, line) => {
    if (!line.startsWith('-')) return sum;
    const fields = line.trim().split(/\s+/);
    // GNU tar prints owner/group together. Windows bsdtar prints a link
    // count followed by owner and group in separate columns.
    return sum + Number(fields[fields[1].includes('/') ? 2 : 4]);
  }, 0);
  const quota = JSON.parse(execFileSync('tar', ['-xOzf',tgz,'package/package.json'])).oapAppSettings.maxDiskUsage;
  assert.strictEqual(quota, spec.maxDiskUsage);
  assert.strictEqual(quota, 100 * 1024 * 1024);
  const navCache = 20 * 1024 * 1024;
  assert(installed > 5e6 && 2 * (installed + navCache) <= quota, 'installed ' + installed);
  const packaged = JSON.parse(execFileSync('tar', ['-xOzf',tgz,'package/javascript/kit/app-spec.json']));
  const vehicle = s => s.settings.find(row => row.key === 'alpineVehicle');
  assert.deepStrictEqual(vehicle(packaged).options, vehicle(spec).options);
  assert.strictEqual(vehicle(packaged).default, 'g12');
  for(const key of ['alpinePaint','pacificPaint','pacificVehicle']) {
    const entry = s => s.settings.find(row => row.key === key);
    assert.deepStrictEqual(entry(packaged).options,entry(spec).options);
    assert.strictEqual(entry(packaged).default,entry(spec).default);
  }
  const wads = Object.values(require(path.join(appDir,'pacific')).assets).map(a => a.file).concat('pacific_car.wad','pacific_scene.wad');
  assert.strictEqual(wads.length, 16);
  wads.forEach(file => {
    assert(execFileSync('tar', ['-xOzf',tgz,'package/javascript/' + file],{maxBuffer:1<<24}).equals(fs.readFileSync(path.join(appDir,file))), file);
  });
  for (const file of ['NOTICE.md'])
    assert(execFileSync('tar', ['-xOzf',tgz,'package/' + file]).equals(fs.readFileSync(path.join(__dirname,'..',file))), file);
  assert(ids.indexOf('pacific-gt-3d') >= 0, 'Missing pacific-gt-3d');
  assert(ids.indexOf('bmw-hyperion-3d') >= 0, 'Missing bmw-hyperion-3d');
  assert(ids.indexOf('bmw-vision-3d') >= 0, 'Missing bmw-vision-3d');
  assert(ids.indexOf('m5-heritage-3d') >= 0, 'Missing m5-heritage-3d');
  assert(ids.indexOf('m5-cyber-motorsport-3d') >= 0, 'Missing m5-cyber-motorsport-3d');
  assert(ids.indexOf('m5-track-redline-3d') >= 0, 'Missing m5-track-redline-3d');
});

runTest('Previewing all seventeen online themes preserves selection and requires explicit install', () => {
  const index = require(path.join(appDir,'previews/index.json'));
  const repo = 'Raslin777/Cluster-3D-Themes';
  const remoteThemes = BUNDLED_THEMES.map(t => Object.assign({repo}, t, index[t.id]));
  const st = {version:'test', tab:1, online:true, engine:{}, activeThemeId:'bmw-hyperion-3d',
    themes:BUNDLED_THEMES.map(t => Object.assign({_bundled:true}, t)), remoteThemes};
  const images = [];
  const cv = {clear(){},rrect(){},text(){},picture(key, slot){images.push([key,slot]);return true;}};
  const seen = [];
  for (let i = 0; i < 6; i++) {
    st.themePage = i;
    const hits = page.drawPage(cv, st).hits;
    const cards = hits.filter(h => h.action === 'previewTheme' && h.w === 456);
    assert.strictEqual(cards.length, i < 5 ? 3 : 2);
    assert.strictEqual(hits.some(h => h.action === 'themePageNext'), i < 5);
    cards.forEach(card => {
      st.expanded = card.payload;
      const detail = page.drawPage(cv,st).hits;
      const install = detail.find(h => h.action === 'installRemote');
      assert(install && install.payload.repo === repo);
      assert.deepStrictEqual(images[images.length - 1], [install.payload.id,3]);
      assert(detail.some(h => h.action === 'previewTheme' && h.payload === null));
      assert(!detail.some(h => h.action === 'applyTheme'));
      seen.push(install.payload.id);
      st.expanded = null;
    });
  }
  assert.deepStrictEqual(seen.sort(), Object.keys(index).sort());
  assert.strictEqual(st.activeThemeId, 'bmw-hyperion-3d');
});

runTest('Crystal Deck keeps every scale figure clear of the estimated G12 bezel and accessory', () => {
  const CrystalDeck = require(path.join(appDir,'crystal_deck'));
  const layout = require(path.join(appDir,'panel_layout'));
  for (const km of [false,true]) {
    const {figures} = CrystalDeck.labels(require(path.join(appDir,'font_sans')),require(path.join(appDir,'crystal_deck_type')),km).parts;
    assert(figures.positions.length/12 > 25);
    for (const profile of ['protected','extra']) {
      const fit = layout(profile,646,{style:'crystal-deck'}).deck;
      for (let i=0;i<figures.positions.length;i+=12) {
        const xs=[0,3,6,9].map(k=>960+figures.positions[i+k]), ys=[1,4,7,10].map(k=>323-figures.positions[i+k]);
        // A glyph cell has side bearings and head room. Test the ink box.
        const w=Math.max(...xs)-Math.min(...xs), h=Math.max(...ys)-Math.min(...ys), cx=(Math.max(...xs)+Math.min(...xs))/2;
        const left=cx-w*.24, right=cx+w*.24, top=fit.y+(Math.min(...ys)+h*.14)*fit.scale;
        const edge=Math.min(left,1920-right), bezel=215*Math.pow(Math.max(0,1-edge/670),2.65);
        assert(top>=bezel,[profile,km,cx,top,bezel].join(' '));
        assert(right<738 || left>1182,[profile,km,left,right].join(' '));
      }
    }
  }
});

runTest('Crystal Deck lights the slabs from live values and shows the shift cube only while a gear changes', () => {
  const theme=BUNDLED_THEMES.find(t=>t.features.style==='crystal-deck');
  const cr=new ClusterRender('cluster_3d'), signals=new SignalStore(); let now=50000;
  const e=new Cluster3DEngine({client:cr,signals,themeProvider:()=>theme,now:()=>now,enabled:()=>true,live:()=>true,settleMs:0,log:{info(){},warn(){}}});
  const AREA={speed:'speed',rpm:'revs',shift:'revs',temps:'temps',fuel:'fuel',road:'road'};
  const bg=name=>cr.layers.get(e.refs.deck.quads[AREA[name]]).uniforms['0:u_'+name].v.split(' ').map(Number);
  const run=ms=>{for(let i=0;i<ms;i+=16){now+=16;e.tick();}};
  cr.emit('ready');
  try {
    signals.set('vehicle.speed',60*1.609344); signals.set('engine.rpm',4600); signals.set('transmission.gear','4');
    signals.set('transmission.program','S'); signals.set('engine.coolant.temp',102); signals.set('vehicle.odometer',20000);
    run(1500);
    assert(Math.abs(bg('speed')[0]-3)<.02 && Math.abs(bg('rpm')[0]-4.6)<.02);
    assert(bg('temps')[1]>.9,'thermal bars glow under load');
    const cube=()=>cr.layers.get(e.refs.cube).opts.visible;
    assert.strictEqual(Boolean(cube()),false);
    signals.set('transmission.gear','5'); run(400);
    assert.strictEqual(Boolean(cube()),true);
    const type=require(path.join(appDir,'crystal_deck_type'));
    assert.strictEqual(Number(cr.layers.get(e.refs.cube).uniforms['0:u_digit'].v),type.chars.indexOf('5'));
    run(2400); assert.strictEqual(Boolean(cube()),false);
    signals.set('transmission.gear','P'); run(300); assert.strictEqual(Boolean(cube()),false,'selector moves are not shifts');
    // Signs follow the car and stay off without it.
    const tile=key=>cr.layers.get(e.refs.deck.quads[key]).opts;
    const up=key=>Boolean(tile(key).visible);
    assert.deepStrictEqual(['signRoad','signExit','limit','emblem','chips'].map(up),[false,false,false,true,true]);
    signals.set('road.limit',{value:65,unit:'mph'},now); signals.set('navigation.next',{name:'Exit 12',dist:'1.2 mi',turn:'right',road:'Route 9'}); run(32);
    assert.deepStrictEqual(['signRoad','signExit','limit'].map(up),[true,true,true]);
    assert(e.lastText.exitName.includes('Exit 12') && e.lastText.limit.includes('65'));
    signals.set('vehicle.speed',118*1.609344); run(400);
    assert(up('limit') && tile('limit').x+78<728,'the limit stays up beside three digits, inside the wing');
    // A sign seen two minutes ago may no longer apply.
    const native=require(path.join(appDir,'crystal_deck_native'));
    signals.set('road.limit',{value:65,unit:'mph'},now); now+=native.LIMIT_MS-100; e.tick(); assert(up('limit'));
    now+=200; e.tick(); assert(!up('limit'),'an old limit goes');
    // A lost provider must blank its readouts. The kit repeats the last value.
    signals.set('provider.speed.lost',true,now); signals.set('provider.engine.lost',true,now); run(48);
    assert(e.lastText.speed.includes('--') && bg('speed')[0]===0 && bg('rpm')[0]===0 && bg('temps')[0]===0 && bg('temps')[2]===0 && e.lastText.coolant.includes('--'));
    signals.set('provider.speed.lost',false,now); signals.set('provider.engine.lost',false,now); run(400);
    assert(e.lastText.speed.includes('118'));
    // A sample the car marks invalid blanks the same way.
    signals.set('reading.speed',false,now); run(48); assert(e.lastText.speed.includes('--') && bg('speed')[0]===0);
    signals.set('reading.speed',true,now); run(400);
    signals.set('source.demo',true,now); run(32); assert(e.lastText.mode.includes('DEMO')); signals.set('source.demo',false,now); run(32); assert(e.lastText.mode.includes('DRIVE'));
    // Red pulses stay below three a second, the photosensitive limit.
    signals.set('engine.rpm',7200); run(400); let peaks=0,last=0,rising=false;
    for(let i=0;i<625;i++){now+=16;e.tick();const v=bg('shift')[0];if(rising&&v<last)peaks++;rising=v>last||(rising&&v===last);last=v;}
    assert(peaks>=20&&peaks<30,'redline pulses in 10 s: '+peaks);
    signals.set('engine.rpm',3000);
    const mem=e.memoryStats(); assert(mem.rendererBytes<8*1024*1024 && mem.layers<64,JSON.stringify(mem));
  } finally { e.stop(); assert.strictEqual(cr.layers.size,0); }
});

runTest('A provider that drops out blanks its Crystal Deck readouts, and one never seen does not', () => {
  const names={speed:'de.bmw.infotainment.vehicle.Vehicle2',engine:'de.bmw.infotainment.vehicle.CDS',gear:'de.bmw.infrastructure.VehicleInformation'};
  const subs=Object.keys(names).map(k=>({iface:names[k],available:false,shutdown(){}}));
  class FakeCar { constructor(){this.subs=subs;} onSample(fn){this.sample=fn;} data(){return {};} }
  let sweep,v,now=60000; const oldInterval=global.setInterval;
  try { global.setInterval=fn=>{sweep=fn;}; v=require(path.join(appDir,'vehicle')).startVehicle({},{Car:FakeCar}); } finally {global.setInterval=oldInterval;}
  const theme=BUNDLED_THEMES.find(t=>t.features.style==='crystal-deck'), cr=new ClusterRender('cluster_3d');
  const e=new Cluster3DEngine({client:cr,signals:v.store,themeProvider:()=>theme,now:()=>now,enabled:()=>true,live:()=>true,settleMs:0,log:{info(){},warn(){}}});
  // The kit keeps handing out its last sample while a provider is gone.
  const run=()=>{for(let i=0;i<40;i++){now+=16;v.car.sample({speed:100,rpm:3000,gear:4,coolant:95,oil:100},now);e.tick();}};
  const AREA={speed:'speed',rpm:'revs',shift:'revs',temps:'temps',fuel:'fuel',road:'road'};
  const bg=name=>cr.layers.get(e.refs.deck.quads[AREA[name]]).uniforms['0:u_'+name].v.split(' ').map(Number);
  try {
    cr.emit('ready'); sweep(); run();
    assert(bg('speed')[0]>0,'a provider that never answered is not a dropout');
    subs.forEach(s=>{s.available=true;}); sweep(); run(); assert(bg('speed')[0]>0 && bg('rpm')[0]>2);
    subs.forEach(s=>{s.available=false;}); sweep(); run();
    assert(e.lastText.speed.includes('--') && bg('speed')[0]===0 && bg('rpm')[0]===0 && e.lastText.coolant.includes('--'));
    // Back again: dashes stay until a fresh sample arrives, then the reading returns.
    subs.forEach(s=>{s.available=true;}); sweep(); run(); assert(e.lastText.speed.includes('--'));
    v.store.set('reading.speed',true,now); v.store.set('reading.rpm',true,now); run(); run(); assert(bg('speed')[0]>0 && !e.lastText.speed.includes('--'));
  } finally { e.stop(); if(v.stop) v.stop(); }
});

// Texture reads and operations of a shader with every loop unrolled and every
// function written out where it is called, as a compiler for the cluster may do.
function shaderCost(source) {
  let rest = source.replace(/\/\/[^\n]*/g, '');
  const block = (text, from) => { let depth = 1, i = from; while (depth) { const c = text[i++]; depth += c === '{' ? 1 : c === '}' ? -1 : 0; } return i; };
  const unroll = (text) => {
    for (let m; (m = /\bfor\s*\(\s*int\s+(\w+)\s*=\s*0\s*;\s*\1\s*<\s*(\d+)\s*;\s*\1\+\+\s*\)\s*\{/.exec(text));) {
      const from = m.index + m[0].length, to = block(text, from);
      text = text.slice(0, m.index) + unroll(text.slice(from, to - 1)).repeat(Number(m[2])) + text.slice(to);
    }
    return text;
  };
  const fns = {};
  for (let m; (m = /\b(?:void|float|vec[234]|mat[234]|bool|int)\s+(\w+)\s*\(([^)]*)\)\s*\{/.exec(rest));) {
    const from = m.index + m[0].length, to = block(rest, from);
    fns[m[1]] = (fns[m[1]] || '') + unroll(rest.slice(from, to - 1));
    rest = rest.slice(0, m.index) + rest.slice(to);
  }
  Object.keys(fns).forEach((f) => assert(!/\b(for|while|do)\b/.test(fns[f]), 'a loop of unknown length in ' + f));
  const cost = (name, what) => (fns[name].match(what) || []).length + Object.keys(fns).filter((f) => f !== name)
    .reduce((sum, f) => { const n = (fns[name].match(new RegExp('\\b' + f + '\\s*\\(', 'g')) || []).length; return n ? sum + n * cost(f, what) : sum; }, 0);
  return { reads: cost('main', /texture2D\s*\(/g),
    ops: cost('main', /[-+*\/](?!=)|\b(?:pow|exp|smoothstep|mix|clamp|normalize|refract|reflect|dot|max|min|step|fract|cos|sin|sqrt|length)\s*\(/g) };
}

// The instrument cluster compiles each shader inside its render loop. Its
// watchdog restarts the cluster and the HUD when that takes 1.2 seconds. The
// first Crystal Deck did so: its cube traced 4 samples through 5 bounces, 6,383
// instructions once unrolled. Counted in source, so this runs without a GPU.
runTest('Crystal Deck shaders stay short and free of loops, and few enough to load at once', () => {
  const GL=require(path.join(appDir,'crystal_deck_gl')), CrystalDeck=require(path.join(appDir,'crystal_deck'));
  const frags=Object.keys(GL).filter(k=>k!=='DECK_LABEL_VS');
  for (const key of frags) {
    const code=GL[key].replace(/\/\/[^\n]*/g,'');
    assert(!/\b(for|while|do)\b/.test(code),key+' has a loop');
    const { reads, ops } = shaderCost(code);
    if (process.env.SHOW_COST) console.log(key,reads,ops);
    assert(reads<=2,key+' reads '+reads+' textures'); assert(ops<=330,key+' has about '+ops+' operations');
  }
  // The renderer passes on 16 new shaders at once. The text and strip shaders come on top.
  assert(frags.length+2<=16);
  const drawn=Object.keys(CrystalDeck.areas).map(k=>CrystalDeck.areas[k]);
  assert(drawn.reduce((sum,a)=>sum+a.w*a.h,0)<1920*646*.5,'the gauge shaders cover less than half of the panel');
  for (const a of drawn.concat(Object.keys(CrystalDeck.tiles).map(k=>CrystalDeck.tiles[k]))) assert(a.x>=0&&a.y>=0&&a.x+a.w<=1920&&a.y+a.h<=646);
});

runTest('Road sign decoders accept Road Sight payload shapes and reject everything else', () => {
  const road=require(path.join(appDir,'road_signals'));
  const sign=(type,value,x)=>({type,value,location:{x,y:2,z:2}});
  assert.deepStrictEqual(road.limitOf({trafficSignRecognition:{speedLimitUnit:2,numberSigns:3},trafficSign:[sign(20,0,12),sign(5,55,60),sign('SPEED_LIMIT',65,24)]}),{value:65,unit:'mph'});
  assert.deepStrictEqual(road.limitOf({value:{trafficSignRecognition:{speedLimitUnit:'KM_H',numberSigns:1},trafficSign:[sign(5,100,9)]}}),{value:100,unit:'km/h'});
  for (const v of [null,5,{},{trafficSign:[]},{trafficSignRecognition:{speedLimitUnit:0},trafficSign:[sign(5,65,9)]},{trafficSignRecognition:{speedLimitUnit:2},trafficSign:[sign(5,0,9)]}]) assert.strictEqual(road.limitOf(v),null);
  assert.deepStrictEqual(road.junctionOf({intersection:{elements:[{text:'Exit'},{icon:4},{text:'12'}]},distance:{distance:'1.2',unit:3}}),{name:'Exit 12',dist:'1.2 mi'});
  assert(road.limitEnds({trafficSign:[{type:'SPEED_LIMIT_WITHDRAWAL'}]}) && !road.limitEnds({trafficSign:[sign(5,65,9)]}) && !road.limitEnds(null));
  assert.strictEqual(road.junctionOf({}),null);
  assert.strictEqual(road.turnOf({rows:[{lanes:[{directionToFollow:1},{directionToFollow:5}]}]}),'right');
  assert.strictEqual(road.turnOf({rows:[{lanes:[{directionToFollow:'SLIGHT_LEFT'}]}]}),'left');
  assert.strictEqual(road.turnOf({rows:[]}),null);
  assert(road.guidingOf('ACTIVE') && road.guidingOf({value:2}) && !road.guidingOf(1) && !road.guidingOf(null));
});

runTest('Unknown, stale and unrelated repo cards never reuse an official image by name', () => {
  const {previewKey} = require(path.join(appDir,'theme_gallery'));
  const index = require(path.join(appDir,'previews/index.json'));
  const id = 'cyber-cyan-3d';
  const t = Object.assign({id,repo:'Raslin777/Cluster-3D-Themes'},index[id]);
  assert.strictEqual(previewKey(t,true), id);
  assert.strictEqual(previewKey(Object.assign({},t,{_bundled:true}),false), index[id].builtin);
  for (const change of [{id:'unknown'}, {repo:'test/other'}, {version:'9.0.0'}, {sha256:'bad'}, {previewSha256:'bad'}]) {
    assert.strictEqual(previewKey(Object.assign({},t,change),true), null);
  }
});

runTest('Release includes one copy of each compressed preview and matches the published images', () => {
  const {unpack} = require(path.join(appDir,'theme_gallery'));
  const spec = require(path.join(appDir,'app.json'));
  const index = require(path.join(appDir,'previews/index.json'));
  const repo = path.resolve(appDir, '../../../Cluster-3D-Themes');
  const packageFile = path.resolve(appDir, '../../dist/cluster_3d@' + spec.version + '.tgz');
  const files = execFileSync('tar',['-tzf',packageFile],{encoding:'utf8'}).split(/\r?\n/);
  assert(!files.includes('package/javascript/previews.pack'));
  const keys = new Set(Object.keys(index));
  assert.strictEqual(keys.size,17);
  for (const id of Object.keys(index)) {
    keys.add(index[id].builtin);
    const file = path.join(repo,'previews',id+'.png');
    if (fs.existsSync(file)) assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),index[id].previewSha256);
  }
  for (const key of keys) for (const [w,h] of [[456,153],[960,323]]) {
    const name = key+'-'+w+'.wad';
    assert(files.includes('package/javascript/previews/'+name));
    const data = unpack(fs.readFileSync(path.join(appDir,'previews',name)),w,h);
    assert.strictEqual(data.length,w*h*4);
  }
});

runTest('Panel test requires confirmed Park and zero from both connected providers, refusing demos and stale samples', () => {
  const {parkInputs} = require(path.join(appDir,'panel_test'));
  const speed = 'de.bmw.infotainment.vehicle.Vehicle2', gear = 'de.bmw.infrastructure.VehicleInformation';
  const handlers = {};
  const guard = parkInputs({signals:{watch(iface,_,h){handlers[iface]=h;}}});
  const data = {speed:0,stage:'P',gear:0};
  const car = {data:()=>data,subs:[{iface:speed,available:true},{iface:gear,available:true}]};
  guard.ctx.signals.watch(speed,1,{statusCarSpeed2(){}});
  guard.ctx.signals.watch(gear,1,{DataPowerTrain2(){},statusGearboxDrive(){}});
  const vel = n=>handlers[speed].statusCarSpeed2({speedVehicleCentreOfGravity:n});
  const pos = n=>handlers[gear].DataPowerTrain2({statusGearSelectionDrive:n});
  assert(!guard.parked(car));
  vel(0); pos(3);
  assert(guard.parked(car));
  for (const raw of [1,2,4,5,'NP',null]) {pos(raw); assert(!guard.parked(car));}
  handlers[gear].statusGearboxDrive({statusActualStageDrive:1});
  assert(guard.parked(car));
  for (const raw of [1,65535,null]) {vel(raw); assert(!guard.parked(car));}
  vel(0); data.demo=true; assert(!guard.parked(car)); data.demo=false;
  car.subs[1].available=false; assert(!guard.parked(car));
  car.subs[1].available=true; assert(!guard.parked(car));
  pos('P'); assert(guard.parked(car));
  guard.available({iface:speed,available:false}); assert(!guard.parked(car));
});

runTest('Panel takeover is opt-in, session-only, guarded and never replayed to a stock renderer', () => {
  const client = new ClusterRender('cluster_3d');
  client.connect = () => {};
  const values = {show:'on',panelTakeOverStock:'on',onlineRepos:'off'};
  const listeners = [], sent=[];
  const settings = {get:k=>values[k],onChange:f=>listeners.push(f),
    set(k,v){values[k]=v;listeners.forEach(f=>f(k,v));}};
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'panel-test-'));
  let t=10000, parked=true;
  const vehicle={store:new SignalStore(), carUnits:()=>null, parkedForTest:()=>parked,live:()=>true,hold:()=>null,stop(){}};
  const core=require(path.join(appDir,'core')).makeCore({settings,dataDir,log:{info(){},warn(){}}},
    {client,now:()=>t,startVehicle:()=>vehicle,settleMs:0});
  const e=core.engine, key='panelTakeOverStock', arm=()=>settings.set(key,'on');
  const target=(state,holder,reason)=>client.emit('target','panel',state,holder,reason);
  const hello=n=>client._event({ev:'hello',backend:'id7',panel_test_once:n});
  client.sock={write(){return true;},destroy(){}};
  client.connected=true;
  client._send=m=>{if(m.op==='panel_test_once')sent.push(m);};
  try {
    assert.strictEqual(settings.get(key),'off');
    hello(0); e.tick(); target('parked','stock'); arm();
    assert.strictEqual(settings.get(key),'off');
    assert(core.displaySettings().panelTest.includes('add-on'));
    hello(1); settings.set('panelContend','off'); arm(); assert.strictEqual(settings.get(key),'off');
    settings.set('panelContend','on');
    e.ccWindow.open=true; arm(); assert.strictEqual(settings.get(key),'off'); e.ccWindow.open=false;
    target('waiting','stock'); arm(); assert(e.panelTest.active);
    parked=false; e.tick(); parked=true; assert(!e.panelTest.active);
    arm(); target('waiting','stock','slot locked'); assert(!e.panelTest.active);
    target('parked','foreign'); arm(); t+=30001; e.tick(); assert(!e.panelTest.active);
    arm(); client.emit('disconnected'); assert.strictEqual(settings.get(key),'off');
    hello(1); target('parked','stock'); e.tick(); assert.strictEqual(sent.length,0);
    target('shown','us'); arm(); assert(e.panelTest.active);
    target('parked','stock'); e.tick();
    assert.strictEqual(sent.length,1); assert.strictEqual(sent[0].ref,e.refs.backdrop);
    assert(sent[0].sent_ms>0); assert.strictEqual(settings.get(key),'off');
    client._event({ev:'panel_test_once',result:'One request sent'});
    assert.strictEqual(core.displaySettings().panelTest,'One request sent');
    arm(); assert(!e.panelTest.active);
    t+=35000; e.tick(); client._replay(false);
    assert.strictEqual(sent.length,1);
    hello(0); arm(); assert.strictEqual(sent.length,1);
    assert.strictEqual(settings.get(key),'off');
  } finally {core.stop();fs.rmSync(dataDir,{recursive:true,force:true});}
});

// ---------------------------------------------------------------- Crystal 3D
const Crystal = require(path.join(appDir, 'crystal'));
const crystalNative = require(path.join(appDir, 'crystal_native'));
const crystalTheme = BUNDLED_THEMES.find(t => t.id === 'crystal-3d');
function crystalRig(opts) {
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  const rig = { cr, signals, t: 5000, units: 'mph', page: 0, color: 'ice', theme: crystalTheme, sent: [], pixels: 0 };
  ['uniform', 'set', 'bind', 'transform'].forEach(op => {
    const real = cr[op].bind(cr);
    cr[op] = (...args) => { rig.sent.push([op].concat(args)); return real(...args); };
  });
  const pixels = cr.pixels.bind(cr);
  cr.pixels = (...args) => { rig.pixels++; return pixels(...args); };
  rig.e = new Cluster3DEngine(Object.assign({
    client: cr, signals, themeProvider: () => rig.theme, units: () => rig.units, bcPageIndex: () => rig.page,
    crystalColor: () => rig.color, enabled: () => true, live: () => true, settleMs: 0, now: () => rig.t,
    utcOffsetMinutes: () => 0, log: {info(){}, warn(){}}
  }, opts));
  rig.run = (frames) => {
    for (let i = 0; i < frames; i++) {
      rig.t += 1000 / 60; rig.e.tick();
      const light = rig.e.refs.crystal && rig.e.refs.backdrop;
      if (light && !rig.slow && !rig.e.shownMeshes.has(light)) cr.emit('layer', light, 'shown', '');
    }
  };
  rig.uniform = (layer, name) => {
    const ref = rig.e.refs.crystal.quads[layer];
    return cr.layers.get(ref).uniforms[name] || cr.layers.get(ref).uniforms['0:' + name];
  };
  rig.last = (layer, name) => {
    const ref = rig.e.refs.crystal.quads[layer];
    const hit = rig.sent.filter(s => s[0] === 'uniform' && s[1] === ref && s[2] === name).pop();
    return hit && hit[3];
  };
  cr.emit('ready');
  return rig;
}
const crystalCar = { speed: 64, rpm: 3760, prog: 'S', gear: '4', gx: 0.2, gy: 0.1, mode: 'SPORT', boost: 0.8, torque: 334,
  oil: 96, coolant: 90, fuel: 74, rangeKm: 431, odoKm: 34826, tripKm: 12, avgL: 10.4, litres: 50.3, extC: 19.5, dsc: 'ON', peakG: 0.5 };
function crystalFrame(car, km, page, source, frames) {
  const reading = Object.assign({}, crystalCar, car);
  const input = Crystal.inputs(reading, km, Crystal.speedMax(km));
  let s = Crystal.advance(null, 0, Object.assign({}, input, { speed: 1 }));
  for (let i = 1; i <= (frames || 400); i++) s = Crystal.advance(s, i * 1000 / 60, input);
  return Object.assign(Crystal.frame(crystalTheme, reading, !!km, page || 0, '12:00', s, source || 'ice'), { state: s });
}

runTest('Crystal mounts compressed light once, stays within renderer memory and releases every layer', () => {
  const rig = crystalRig();
  try {
    rig.run(3);
    const layers = Array.from(rig.cr.layers.values());
    const assets = layers.filter(l => l.kind === 'asset');
    assert.strictEqual(layers.filter(l => l.kind === 'mesh').length, 0);
    assert(layers.length - assets.length <= 64 && assets.length <= 16);
    assert.strictEqual(rig.pixels, Object.keys(crystalNative.TEXTURES).length);
    assert.strictEqual(assets.filter(l => l.opts.format === 'etc2rgba' && l.opts.w === 1920 && l.opts.h === 720).length, 4);
    // Compressed textures count once in the service, R8 atlases twice.
    const used = assets.reduce((n, l) => n + l.opts.w * l.opts.h * (l.opts.format === 'r8' ? 2 : 1), 0);
    const mem = rig.e.memoryStats();
    assert.strictEqual(mem.rendererBytes, used);
    assert(used < 9 * 1024 * 1024, 'Leaves room for other cluster apps: ' + used);
    rig.run(600);
    assert.strictEqual(rig.pixels, assets.length, 'No pixels after mounting');
    Object.keys(crystalNative.TEXTURES).forEach(k => [false, true].forEach(km => {
      const t = crystalNative.TEXTURES[k];
      assert.strictEqual(require(path.join(appDir,'packed'))(crystalNative.fileFor(k, km)).length, t[2] * t[3], k);
    }));
  } finally { rig.e.stop(); }
  assert.strictEqual(rig.cr.layers.size, 0);
});

runTest('Crystal drives sixty frames a second with a few short messages and none at rest', () => {
  const rig = crystalRig();
  try {
    const feed = (i) => {
      rig.signals.set('vehicle.speed', 90 + 40 * Math.sin(i / 90), rig.t);
      rig.signals.set('engine.rpm', 3200 + 1500 * Math.sin(i / 40), rig.t);
      rig.signals.set('chassis.g.lateral', 0.5 * Math.sin(i / 70), rig.t);
      rig.signals.set('chassis.g.longitudinal', 0.2, rig.t);
    };
    for (let i = 0; i < 240; i++) { feed(i); rig.run(1); }
    rig.sent.length = 0;
    for (let i = 240; i < 540; i++) { feed(i); rig.run(1); }
    const perFrame = rig.sent.length / 300;
    const bytes = rig.sent.reduce((n, s) => n + JSON.stringify(s.slice(1)).length, 0) / 300;
    assert(perFrame < 16, 'Messages per frame: ' + perFrame);
    assert(bytes < 1400, 'Bytes per frame: ' + bytes);
    // Hold every reading. The springs settle and the socket goes quiet.
    rig.run(400);
    rig.sent.length = 0;
    rig.run(120);
    assert.strictEqual(rig.sent.length, 0);
  } finally { rig.e.stop(); }
});

runTest('Crystal lights the right stones and points both hands at the same reading', () => {
  for (const [car, km, speed, rpm] of [[{}, false, 16, 18.8], [{speed: 130, rpm: 6000}, true, 20, 30], [{speed: 0, rpm: 0}, false, 0, 0],
    [{speed: 400, rpm: 9000}, true, 40, 40], [{speed: null, rpm: null}, false, 0, 0]]) {
    const f = crystalFrame(car, km);
    const ring = f.quads.light.ring;
    assert(Math.abs(ring[0] - speed) < 0.01 && Math.abs(ring[1] - rpm) < 0.01, JSON.stringify([car, ring]));
    [['speedDial', speed], ['rpmDial', rpm]].forEach(([k, stones]) => {
      const degrees = f.quads[k].dial[0] * 180 / Math.PI;
      assert(Math.abs(degrees - (225 - 270 * stones / 40)) < 0.1, k + ' ' + degrees);
    });
  }
  assert.strictEqual(crystalFrame({}).quads.light.more[1], 30, 'First red stone at 6,000 rpm');
  assert.strictEqual(crystalFrame({speed: null}).text.speed[0].text, '--');
  const bars = crystalFrame({}).quads.light.bars.concat(crystalFrame({}).quads.light.more[0]);
  [7.8, 334 / 800 * 15, 5.75, 50 / 90 * 15, 11.1].forEach((x, i) => assert(Math.abs(bars[i] - x) < 0.02, i + ' ' + bars[i]));
});

runTest('Crystal hands follow slow bus data smoothly and identically at any frame rate', () => {
  const run = (fps) => {
    let s = Crystal.spring(null, 0, 24, 0), worst = 0, before = 0;
    for (let i = 1; i <= fps; i++) {
      s = Crystal.spring(s, 20, 24, 1 / fps);
      assert(s[0] <= 20.0001, 'Overshoot');
      worst = Math.max(worst, s[0] - before);
      before = s[0];
    }
    return [s[0], worst * fps];
  };
  const at = (fps, ms) => { let s = [0, 0]; for (let i = 0; i < ms * fps / 1000; i++) s = Crystal.spring(s, 20, 24, 1 / fps); return s[0]; };
  assert(Math.abs(at(60, 100) - at(20, 100)) < 1e-9);
  assert(Math.abs(at(60, 200) - at(30, 200)) < 1e-9);
  assert(run(60)[0] === 20);
  // A 10 Hz staircase must not show up as ten jerks a second.
  let s = [0, 0], last = 0, change = 0, lastStep = 0;
  for (let i = 0; i < 120; i++) {
    s = Crystal.spring(s, Math.floor(i / 6) * 1.2, 24, 1 / 60);
    const step = s[0] - last;
    if (i > 30) change = Math.max(change, Math.abs(step - lastStep));
    lastStep = step; last = s[0];
  }
  assert(change < 0.12, 'Step change per frame ' + change);
});

runTest('Crystal sweeps its hands only at a standstill and hands back at once when the car moves', () => {
  const play = (speedAt) => {
    let s = null; const out = [];
    for (let i = 0; i < 180; i++) {
      const t = i * 1000 / 60;
      s = Crystal.advance(s, t, Crystal.inputs(Object.assign({}, crystalCar, { speed: speedAt(t), rpm: 800 }), false, 160));
      out.push(s.pos.slice());
    }
    return out;
  };
  const still = play(() => 0);
  assert(Math.max(...still.map(p => p[0])) > 39.9 && Math.max(...still.map(p => p[1])) > 39.9);
  assert.deepStrictEqual(still[179][0], 0);
  assert(Math.abs(still[179][1] - 4) < 0.01);
  play(() => 30).forEach(p => assert(p[0] < 7.6 && p[1] < 4.01, 'No sweep while driving'));
  play(() => null).forEach(p => assert(p[0] === 0, 'No sweep without a speed reading'));
  const away = play(t => t < 500 ? 0 : 5);
  assert(away[60][0] < 1.5, 'Released within half a second: ' + away[60][0]);
});

runTest('Crystal shows all four BC views, both units, warnings and open doors', () => {
  const words = (f) => Object.keys(f.text).map(k => f.text[k].map(p => p.text).join('')).filter(Boolean);
  const has = (f, ...list) => list.forEach(w => assert(words(f).includes(w), w + ' missing in ' + words(f).join(' | ')));
  has(crystalFrame({}), '64', 'MPH', '3760', 'RPM', 'SPORT', 'S4', '11.6PSI', '334NM', '205°F', '194°F', '74%', '268 mi', '21640 mi', '67°F', 'TRIP 7.5 mi');
  has(crystalFrame({speed: 103}, true), '103', 'KM/H', '0.8bar', '96°C', '90°C', '431 km', '34826 km', '20°C', 'TRIP 12.0 km');
  has(crystalFrame({}, false, 1), 'VITALS', 'STABILITY', 'ON', 'PEAK BOOST', 'PEAK TORQUE', 'PEAK RPM');
  has(crystalFrame({}, false, 2), 'TRIP & FUEL', 'AVERAGE', '22.6MPG', 'FUEL LEFT', '13.3GAL');
  has(crystalFrame({}, true, 2), '10.4L/100', '50.3L');
  has(crystalFrame({}, false, 3), 'G-FORCE', 'LAT +0.20', 'LONG +0.10', 'TOTAL 0.22', 'PEAK 0.50');
  has(crystalFrame({rpm: 80}), 'READY');
  has(crystalFrame({rpm: 5400}), 'PREP');
  has(crystalFrame({rpm: 6000}), 'SHIFT');
  has(crystalFrame({panels: {fl: true}}), 'DOOR OPEN');
  has(crystalFrame({panels: {trunk: true}}), 'TRUNK OPEN');
  assert.strictEqual(Crystal.notice({fl: false, hood: null}), '');
  assert(crystalFrame({fuel: 9}).quads.light.warn[0] > 0.4 && crystalFrame({}).quads.light.warn[0] === 0);
  assert(crystalFrame({oil: 135}).quads.light.warn[1] > 0.4 && crystalFrame({coolant: 121}).quads.light.warn[2] > 0.4);
  assert.strictEqual(crystalFrame({}).visible.lamp, false);
  assert.strictEqual(crystalFrame({lowBeam: true}).visible.lamp, true);
  const missing = crystalFrame({gear: null, mode: null, boost: null, torque: null, oil: null, coolant: null, fuel: null,
    rangeKm: null, odoKm: null, tripKm: null, extC: null, gx: null, gy: null, peakG: null, dsc: null, avgL: null, litres: null}, false, 3);
  assert(!/NaN|undefined|null/.test(words(missing).join(' ')), words(missing).join(' '));
});

runTest('Crystal colors stay ice blue by default and can follow the drive mode or cabin', () => {
  const hue = (f) => f.quads.light.lo;
  const ice = hue(crystalFrame({}));
  assert(ice[2] > ice[1] && ice[1] > ice[0]);
  assert.deepStrictEqual(hue(crystalFrame({mode: 'ECO_PRO'})), ice);
  const sport = hue(crystalFrame({mode: 'SPORT_PLUS'}, false, 0, 'mode')), eco = hue(crystalFrame({mode: 'ECO_PRO'}, false, 0, 'mode'));
  assert(sport[0] > sport[2] * 5 && eco[1] > eco[0] * 5);
  assert.deepStrictEqual(hue(crystalFrame({mode: 'COMFORT'}, false, 0, 'mode')), ice);
  const violet = hue(crystalFrame({cabin: [0.35, 0.16, 0.5]}, false, 0, 'cabin'));
  assert(violet[2] === 1 && violet[0] > violet[1]);
  assert.deepStrictEqual(hue(crystalFrame({cabin: [0, 0, 0]}, false, 0, 'cabin')), ice, 'Lights off falls back to ice');
  // Dimming the cabin must not shift the hue.
  const dim = hue(crystalFrame({cabin: [0.07, 0.032, 0.1]}, false, 0, 'cabin'));
  dim.forEach((v, i) => assert(Math.abs(v - violet[i]) < 1e-6));
});

runTest('Crystal light slides toward the loaded side and warms at dusk', () => {
  const keys = (gx) => crystalFrame({gx}).quads.light.key;
  const [rest, right, left] = [keys(0), keys(0.8), keys(-0.8)];
  assert(Math.abs(rest[0] - rest[3]) < 1e-6 && Math.abs(rest[1] - rest[2]) < 1e-6);
  assert(right[3] > rest[3] * 1.8 && right[0] < rest[0] && left[0] > rest[0] * 1.8);
  const at = (hour) => {
    const car = Object.assign({}, crystalCar, { localDate: new Date(Date.UTC(2026, 11, 23, hour)) });
    const s = Crystal.advance(null, 0, Crystal.inputs(car, false, 160));
    return Crystal.frame(crystalTheme, car, false, 0, '00:00', s, 'ice').quads.light.tint;
  };
  assert(at(12)[3] > at(1)[3] * 1.2, 'Brighter by day');
  assert(at(16)[0] / at(16)[2] > at(1)[0] / at(1)[2] * 1.15, 'Warmer near sunset');
});

runTest('Crystal keeps every readout and instrument clear of the G12 accessory, corners and footer', () => {
  const mask = (x) => { const edge = Math.min(x, 1920 - x); return 215 * Math.pow(Math.max(0, 1 - edge / 670), 2.65); };
  for (const [fit, top] of [['protected', 164], ['extra', 192]]) {
    const boxes = {};
    Object.keys(Crystal.layout).forEach(k => {
      const l = Crystal.layout[k], b = Crystal.place(k, l.box, fit);
      // Measure capitals, not the empty margin of the glyph cell.
      boxes[k] = [b[0], b[1] + b[3] * 12 / 88, b[2], b[3] * 54 / 88];
    });
    Crystal.quads.filter(q => q[2] && q[3]).forEach(q => { boxes[q[0]] = Crystal.place(q[0], q[2], fit); });
    [0, 3].forEach(p => { boxes['scope' + p] = crystalFrame({}, false, p).boxes.scope; });
    boxes.stripes[0] = 880;
    Object.keys(boxes).forEach(k => {
      const [x, y, w, h] = boxes[k];
      assert(x >= 40 && x + w <= 1880 && y + h <= 634, k + ' ' + boxes[k]);
      if (x + w > 735 && x < 1185 && !/Dial/.test(k)) assert(y >= top, fit + ' ' + k + ' ' + boxes[k]);
      if (!/Dial|Labels/.test(k)) assert(y > Math.max(mask(x), mask(x + w)), fit + ' ' + k + ' ' + boxes[k]);
    });
  }
  // Text of one view never collides with text of the same view.
  for (let page = 0; page < 4; page++) {
    const f = crystalFrame({}, false, page);
    const shown = Object.keys(f.text).filter(k => f.text[k].some(p => p.text)).map(k => {
      const l = Crystal.layout[k];
      const { layoutLine } = require(path.join(appDir, 'text'));
      const m = require(path.join(appDir, 'font_crystal'));
      const width = layoutLine(f.text[k], m, l.box[2] / l.box[3], l.align, l.tracking, l.scale2, true).width * l.box[3];
      assert(width <= l.box[2] + 0.5, k + ' is wider than its box');
      return [k, l.box[0] + (l.box[2] - width) * l.align, l.box[1] + l.box[3] * 12 / 88, width, l.box[3] * 54 / 88];
    });
    shown.forEach((a, i) => shown.slice(i + 1).forEach(b => assert(
      a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1] || a[2] + a[4] <= b[2] || b[2] + b[4] <= a[2],
      'Page ' + page + ': ' + a[0] + ' overlaps ' + b[0])));
  }
});

runTest('Native Crystal updates pages, units, lamps, doors and turn signals and rests hidden layers', () => {
  const rig = crystalRig();
  const set = (k, v) => rig.signals.set(k, v, rig.t);
  try {
    set('vehicle.speed', 103); set('engine.rpm', 3760); set('vehicle.drive_mode', 'SPORT'); set('transmission.gear', '4');
    set('transmission.program', 'S'); set('chassis.g.lateral', 0); set('chassis.g.longitudinal', 0); set('fuel.level', 74);
    rig.run(200);
    const c = rig.e.refs.crystal, layer = (name) => rig.cr.layers.get(c.quads[name]).opts;
    const shown = (key) => rig.cr.layers.get(rig.e.refs.texts[key].ref).opts.visible !== false;
    assert(shown('trip') && !shown('title') && !shown('key0') && layer('scope').visible !== false);
    assert.strictEqual(layer('lamp').visible, false);
    assert(layer('stripes').x > 860 && layer('stripes').x < 940);
    rig.page = 1; rig.run(2);
    assert(!shown('trip') && shown('title') && shown('key0') && shown('info3') && layer('scope').visible === false);
    rig.sent.length = 0;
    set('chassis.g.lateral', 0.7); rig.run(20);
    assert(!rig.sent.some(s => s[1] === c.quads.scope), 'A hidden scope receives nothing');
    rig.page = 3; rig.run(20);
    assert(rig.sent.some(s => s[1] === c.quads.scope && s[2] === 'u_g'));
    assert(shown('g0') && layer('scope').w > 100);
    set('light.dipped.left', true); set('light.indicators', 'left'); set('panel.fl', true); rig.run(4);
    assert(layer('lamp').visible !== false);
    assert.strictEqual(rig.last('speedDial', 'u_light')[2], 1);
    assert.strictEqual(rig.last('rpmDial', 'u_light')[2], 0);
    const before = rig.pixels;
    rig.units = 'kmh'; rig.run(3);
    assert.strictEqual(rig.pixels, before * 2, 'A unit change remounts with its own scale');
    assert.strictEqual(rig.cr.layers.size, Object.keys(crystalNative.TEXTURES).length + rig.e.memoryStats().layers);
  } finally { rig.e.stop(); }
});

runTest('Crystal shift pulse stays within three flashes a second however the hand moves', () => {
  const revs = {
    prep: () => 5500, shift: () => 6300,
    hover: (t) => 6000 + 60 * Math.sin(t / 40), hoverLow: (t) => 5300 + 70 * Math.sin(t / 55),
    limiter: (t) => 6050 + 240 * Math.sin(t / 70), pull: (t) => 3000 + (t % 1400) * 2.6,
    jitter: (t) => 5650 + 420 * Math.sin(t / 97) * Math.sin(t / 13),
    square: (t) => (t % 90 < 45 ? 6400 : 3000), slowSquare: (t) => (t % 340 < 170 ? 6400 : 5000), steps: (t) => [3000, 5500, 6400][Math.floor(t / 110) % 3],
  };
  const found = {};
  Object.keys(revs).forEach((name) => {
    let s = null, high = 0, low = 1, rising = true;
    const flashes = [];
    for (let t = 0; t <= 20000; t += 1000 / 60) {
      const car = Object.assign({}, crystalCar, { rpm: revs[name](t), rawRpm: revs[name](t) });
      s = Crystal.advance(s, t, Crystal.inputs(car, false, 160, 6000));
      const v = Crystal.frame(crystalTheme, car, false, 0, '12:00', s, 'ice').quads.light.more[2];
      // One flash is a rise and a fall of at least a tenth of full brightness.
      if (rising) { high = Math.max(high, v); if (v < high - 0.1) { flashes.push(t); rising = false; low = v; } }
      else { low = Math.min(low, v); if (v > low + 0.1) { rising = true; high = v; } }
    }
    found[name] = 0;
    flashes.forEach((t, i) => { found[name] = Math.max(found[name], flashes.filter((x, j) => j >= i && x < t + 1000).length); });
  });
  Object.keys(found).forEach((name) => assert(found[name] <= 3, JSON.stringify(found)));
  assert(found.shift >= 2 && found.prep >= 2, 'The cue must still pulse');
});

runTest('A lost or invalid speed or RPM feed never leaves the last reading on Crystal', () => {
  const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS';
  const watched = {}, timers = [], realInterval = global.setInterval;
  class FeedCar {
    constructor(ctx, groups, extra) {
      this.live = {}; this.lastCar = Date.now();
      this.subs = [{ iface: V2, available: true, shutdown() {} }, { iface: CDS, available: true, shutdown() {} }];
      // Like the kit: a value that means "none" is dropped and the old one kept.
      const put = (k, v) => { if (v !== null) this.live[k] = v; if (this.fn) this.fn(this.live, Date.now()); };
      ctx.signals.watch(V2, '1', Object.assign({}, extra[V2], { statusCarSpeed2: v => put('speed', v.speedVehicleCentreOfGravity === 65535 ? null : v.speedVehicleCentreOfGravity / 64) }));
      ctx.signals.watch(CDS, '1', Object.assign({}, extra[CDS], { statusEngineSpeed2: v => put('rpm', v.actualValueRPMEngineCrankshaft === 65535 ? null : v.actualValueRPMEngineCrankshaft / 4) }));
    }
    onSample(fn) { this.fn = fn; }
    data() { return this.live; }
  }
  global.setInterval = (fn) => { timers.push(fn); return 0; };
  let vehicle;
  try { vehicle = require(path.join(appDir, 'vehicle')).startVehicle({ signals: { watch(i, n, h) { watched[i] = h; } } }, { Car: FeedCar }); }
  finally { global.setInterval = realInterval; }
  const speed = v => watched[V2].statusCarSpeed2({ speedVehicleCentreOfGravity: v });
  const rpm = v => watched[CDS].statusEngineSpeed2({ actualValueRPMEngineCrankshaft: v });
  const second = () => timers.forEach(fn => fn());
  const rig = crystalRig({ signals: vehicle.store });
  const shows = (key) => String(rig.e.lastText[key]);
  try {
    speed(100 * 64); rpm(3000 * 4); second(); rig.run(120);
    assert(/62/.test(shows('speed')) && /MPH/.test(shows('unit')), shows('speed') + shows('unit'));
    // "No value" from the car, with other samples still arriving.
    speed(65535); rpm(3100 * 4); rig.run(90);
    assert(/--/.test(shows('speed')) && /NO DATA/.test(shows('unit')), shows('speed') + shows('unit'));
    assert(!/NO DATA/.test(shows('rpmUnit')));
    assert(rig.last('light', 'u_ring')[0] < 0.1, 'The hand returns to zero');
    speed(90 * 64); rig.run(90);
    assert(/5[56]/.test(shows('speed')) && /MPH/.test(shows('unit')), shows('speed'));
    // The whole provider goes away.
    vehicle.car.subs.forEach(s => { s.available = false; }); second(); rig.run(60);
    ['speed', 'rpm', 'value2', 'value3'].forEach(k => assert(/--/.test(shows(k)), k + ' ' + shows(k)));
    assert(/NO DATA/.test(shows('unit')) && /NO DATA/.test(shows('rpmUnit')));
    vehicle.car.subs.forEach(s => { s.available = true; }); second(); rig.run(5);
    assert(/--/.test(shows('speed')), 'Waits for a new sample');
    speed(80 * 64); rpm(2000 * 4); rig.run(120);
    assert(/49|50/.test(shows('speed')) && /MPH/.test(shows('unit')), shows('speed'));
  } finally { rig.e.stop(); vehicle.stop(); }
});

runTest('Crystal stays dark until its picture arrives but never holds the readings back for long', () => {
  const rig = crystalRig();
  const alpha = () => rig.last('light', 'u_warn')[3];
  try {
    rig.slow = true;
    rig.signals.set('vehicle.speed', 0, rig.t); rig.signals.set('engine.rpm', 800, rig.t);
    rig.run(120);
    assert.strictEqual(alpha(), 0, 'No text over the factory dials');
    rig.cr.emit('layer', rig.e.refs.backdrop, 'shown', '');
    rig.run(45);
    assert(alpha() > 0.99 && rig.last('light', 'u_ring')[0] > 20, 'Fades in and sweeps once the picture is there');
    // A renderer restart sends the textures again.
    rig.cr.emit('disconnected'); rig.cr.emit('ready'); rig.run(30);
    assert.strictEqual(alpha(), 0);
    rig.run(300);
    assert(alpha() > 0.99, 'Readings return even if the renderer never confirms the picture');
  } finally { rig.e.stop(); }
});

runTest('Crystal labels simulated driving on the cluster itself', () => {
  const rig = crystalRig();
  try {
    rig.signals.set('vehicle.speed', 80, rig.t); rig.signals.set('source.demo', true, rig.t); rig.run(5);
    assert(/DEMO/.test(String(rig.e.lastText.title)), String(rig.e.lastText.title));
    const title = rig.e.refs.texts.title;
    rig.signals.set('source.demo', false, rig.t); rig.run(5);
    assert.strictEqual(title.shown, false);
  } finally { rig.e.stop(); }
});

runTest('A refused Crystal texture names itself and restores the theme that was showing', () => {
  let restored = null;
  const alpine = BUNDLED_THEMES.find(t => t.id === 'alpine-gt-3d');
  const rig = crystalRig({ onReject: (prior) => { restored = prior.id; rig.theme = prior; } });
  rig.theme = alpine;
  try {
    rig.run(2);
    rig.cr.emit('layer', rig.e.refs.mesh, 'shown', '');
    rig.theme = crystalTheme;
    rig.run(2);
    const ref = rig.e.refs.crystal.assets.stones;
    rig.cr.emit('refused', 'asset', ref, 'format must be rgba8 or r8');
    assert(/Crystal 3D \/ stones/.test(rig.e.renderError), rig.e.renderError);
    assert.strictEqual(restored, 'alpine-gt-3d');
    assert.strictEqual(rig.cr.layers.size, 0);
    rig.run(3);
    assert.strictEqual(rig.e.mountedTheme.id, 'alpine-gt-3d');
  } finally { rig.e.stop(); }
});

runTest('PC tester decodes the exact compressed layers sent to the car', () => {
  const web = require(path.resolve(appDir, '../../tools/crystal_web'));
  ['base', 'keysA', 'keysB', 'stones'].forEach(k => {
    const data = require(path.join(appDir,'packed'))(crystalNative.fileFor(k, false));
    const rgba = web.decode(data, 1920, 720);
    assert.strictEqual(rgba.length, 1920 * 720 * 4);
    let min = 255, max = 0;
    for (let i = 3; i < rgba.length; i += 4) { min = Math.min(min, rgba[i]); max = Math.max(max, rgba[i]); }
    assert(min < 12 && max > 200, k + ' range ' + min + '-' + max);
  });
  const html = fs.readFileSync(path.resolve(appDir, '../../tools/simulator.html'), 'utf8');
  assert(html.includes('CrystalWeb.create(gl, ASSETS.shaders') && html.includes('Crystal.frame(theme, reading'));
});

runTest('Classic Black gauges, units, warnings and BC pages follow the car', () => {
  const Classic = require(path.join(appDir,'classic'));
  const theme = BUNDLED_THEMES.find(x => x.id === 'classic-black-3d');
  assert.deepStrictEqual(sanitizeTheme(theme), theme);
  const deg = ([x,y]) => (Math.atan2(-y,x)*180/Math.PI+360)%360;
  const near = (a,b) => assert(Math.abs(((a-b+540)%360)-180) < 0.01, a + ' != ' + b);
  const car = {speed:90, rpm:4000, rawRpm:4000, fuel:50, oil:98.8889, coolant:90, boost:0.8, torque:334, mode:'COMFORT',
    gear:'4', prog:'S', rangeKm:432, odoKm:34826, extC:18.3, gx:-0.28, gy:0.12, peakG:0.42, litres:50, tripKm:12, avgL:10, dsc:'ON', panels:{}};
  const at = (change, km, page) => Classic.frame(theme, Object.assign({}, car, change), !!km, page || 0, '12:00');
  const words = (f,key) => f.text[key].map(p => p.text).join('');

  // Half scale is straight up on every dial, in both unit systems.
  let f = at({});
  near(deg(f.uniform('dials').slice(0,2)), 90);
  near(deg(f.uniform('dials').slice(2)), 90);
  near(deg(f.uniform('minis').slice(0,2)), 90);
  near(deg(f.uniform('minis').slice(2)), 90);
  near(deg(at({speed:140},true).uniform('dials').slice(0,2)), 90);
  near(deg(at({oil:100},true).uniform('minis').slice(2)), 90);
  // Needles rest on their stops for missing, negative and excessive readings.
  near(deg(at({speed:null}).uniform('dials').slice(0,2)), 214);
  near(deg(at({rpm:null}).uniform('dials').slice(2)), 214);
  near(deg(at({speed:400}).uniform('dials').slice(0,2)), 326);
  near(deg(at({oil:null}).uniform('minis').slice(2)), 205);

  assert.strictEqual(words(f,'value0'),'11.6'); assert.strictEqual(words(f,'dim0'),'psi');
  assert.strictEqual(words(f,'value1'),'246'); assert.strictEqual(words(f,'dim1'),'lb-ft');
  assert.strictEqual(words(f,'value2'),'210'); assert.strictEqual(words(f,'odo'),'21640 mi');
  assert.strictEqual(words(f,'gear'),'S4');
  const metric = at({},true);
  assert.strictEqual(words(metric,'value0'),'0.8'); assert.strictEqual(words(metric,'value1'),'334');
  assert.strictEqual(words(metric,'dim1'),'Nm'); assert.strictEqual(words(metric,'unit'),'km/h');

  // Shift lamps fill from 4,800 rpm, then all eight strobe red at 6,000.
  assert.deepStrictEqual(at({rawRpm:4799}).uniform('shift'),[0,0]);
  assert.strictEqual(at({rawRpm:4850}).uniform('shift')[0],1);
  assert.strictEqual(at({rawRpm:5900}).uniform('shift')[0],8);
  assert.strictEqual(words(at({rawRpm:5400}),'cue'),'PREP');
  assert.strictEqual(words(at({rawRpm:6100}),'cue'),'SHIFT');
  assert.deepStrictEqual(at({rawRpm:6100,strobe:true}).uniform('shift'),[8,1]);
  assert.deepStrictEqual(at({rawRpm:6100,strobe:false}).uniform('shift'),[0,1]);

  assert.deepStrictEqual(f.uniform('alert'),[0,0]);
  assert.deepStrictEqual(at({fuel:9,oil:140}).uniform('alert'),[1,1]);
  assert.strictEqual(words(at({panels:{fl:true}}),'page'),'Driver door open');
  assert.strictEqual(words(at({panels:{fl:true,rr:true}}),'page'),'2 doors open');
  assert.strictEqual(words(at({panels:{fl:true,trunk:true}}),'page'),'Driver door, trunk open');
  assert.strictEqual(words(at({panels:{hood:true}}),'page'),'Hood open');
  assert.strictEqual(words(at({panels:{fl:true,fr:true,rl:true,rr:true,hood:true,trunk:true}}),'page'),'4 doors, hood, trunk open');
  assert.strictEqual(words(at({panels:{hood:null,trunk:false}}),'page'),'Performance');

  assert.strictEqual(words(at({gx:-0.003,gy:0.004},false,3),'value0'),'0.00');
  assert.strictEqual(words(at({gx:-0.28},false,3),'value0'),'-0.28');

  // A telltale needs a reported lamp. Night alone must not show one.
  const late = new Date(Date.UTC(2026,11,23,22));
  assert.deepStrictEqual(at({localDate:late}).uniform('lamp'),[0]);
  assert.deepStrictEqual(at({lowLeft:true}).uniform('lamp'),[1]);
  assert.deepStrictEqual(at({lowLeft:true,highBeam:true}).uniform('lamp'),[2]);
  const night = at({localDate:late}).uniform('room'), noon = at({localDate:new Date(Date.UTC(2026,5,21,13))}).uniform('room');
  assert(night[0] < 0.3 && noon[0] > 0.98 && night[3] === 1 && noon[3] === 1);
  // Cabin color appears only when the car reports one, and only after dark.
  const cabin = {cabin:[1,0.4,0.1]};
  assert.deepStrictEqual(at({cabin,localDate:late}).uniform('halo'),[0,0,0]);
  assert(at({cabin,hasCabinColor:true,localDate:late}).uniform('halo')[0] > 0.9);

  const {layoutLine} = require(path.join(appDir,'text'));
  const metrics = require(path.join(appDir,'font_classic'));
  const inked = (key,parts) => {
    const [,,w,h,align,scale,,,,track] = Classic.layout[key];
    const lay = layoutLine(parts,metrics,w/h,align,track,scale,true);
    const used = lay.centres.filter(x => x > -99);
    assert.strictEqual(used.length, parts.reduce((n,p) => n + Array.from(String(p.text)).length, 0), key + ' has a missing glyph');
    used.forEach(x => assert(x > 0 && x < w/h, key + ' overflows: ' + parts.map(p => p.text).join('')));
  };
  for (const km of [false,true]) for (let page=0; page<4; page++) {
    for (const change of [{}, {speed:289,rpm:7999,rawRpm:7999,odoKm:999999,rangeKm:1609,mode:'SPORT_INDIVIDUAL',gear:'10',extC:-28,torque:1000,boost:-0.6,tripKm:9999,panels:{fr:true,hood:true,trunk:true}},
      {speed:null,rpm:null,rawRpm:null,fuel:null,oil:null,coolant:null,boost:null,torque:null,gx:null,gy:null,mode:null,gear:null,extC:null,rangeKm:null,odoKm:null}]) {
      const s = at(change,km,page);
      Object.keys(Classic.layout).forEach(key => inked(key,s.text[key]));
      Classic.plate.concat(Classic.display).forEach(name => s.uniform(name).forEach(v => assert(Number.isFinite(v),name)));
      assert.strictEqual(s.uniform('icons').every(v => Number.isInteger(v)),true);
    }
  }
});

runTest('Classic Black shows dashes for lost or invalid readings and labels simulated data', () => {
  const now = Date.now;
  let t = 50000, tick, car;
  Date.now = () => t;
  const every = global.setInterval;
  const V = 'de.bmw.infotainment.vehicle.', INFO = 'de.bmw.infrastructure.VehicleInformation', FES = 'de.bmw.infotainment.drivingexcitement.FES';
  const handlers = {};
  // Mirrors the kit: invalid raw values are ignored and the old value stays.
  class KitCar {
    constructor(ctx, groups, extra) {
      car = this;
      this.live = {}; this.subs = [];
      const put = (key, v) => { if (v != null) this.live[key] = v; this.send(Object.assign({demo:!!this.demo}, this.live), t); };
      const add = (iface, map) => {
        const all = Object.assign({}, map, extra[iface]);
        handlers[iface] = all;
        ctx.signals.watch(iface, '1', all);
        this.subs.push({iface, available:true, shutdown(){}});
      };
      add(V+'Vehicle2', {statusCarSpeed2: v => put('speed', v.speedVehicleCentreOfGravity === 65535 ? null : v.speedVehicleCentreOfGravity / 64)});
      add(V+'CDS', {statusEngineSpeed2: v => put('rpm', v.actualValueRPMEngineCrankshaft === 65535 ? null : v.actualValueRPMEngineCrankshaft / 4),
        statusEngineTemperature: v => { put('coolant', v.temperatureEngineDrive === 255 ? null : v.temperatureEngineDrive - 48); put('oil', v.temperatureEngineOilDrive === 255 ? null : v.temperatureEngineOilDrive - 48); }});
      add(INFO, {statusGearboxDrive: v => put('gear', v.statusActualGearDrive - 2)});
      add(FES, {statusActualValueTorque2: v => put('torque', v.actualValueTorqueCrankshaft / 2 - 1023.5)});
    }
    data() { return Object.assign({demo:!!this.demo}, this.live); }
    onSample(fn, reset) { this.send = fn; this.reset = reset; }
  }
  global.setInterval = fn => { tick = fn; return {}; };
  let vehicle, e;
  try {
    vehicle = require(path.join(appDir,'vehicle')).startVehicle({signals:{watch(){}}}, {Car:KitCar});
    global.setInterval = every;
    const cr = new ClusterRender('cluster_3d');
    const theme = BUNDLED_THEMES.find(x => x.id === 'classic-black-3d');
    e = new Cluster3DEngine({client:cr,signals:vehicle.store,themeProvider:()=>theme,enabled:()=>true,live:()=>true,settleMs:0,now:()=>t,log:{info(){},warn(){}}});
    cr.emit('ready');
    const drive = () => {
      handlers[V+'Vehicle2'].statusCarSpeed2({speedVehicleCentreOfGravity:6400});
      handlers[V+'CDS'].statusEngineSpeed2({actualValueRPMEngineCrankshaft:12000});
      handlers[V+'CDS'].statusEngineTemperature({temperatureEngineDrive:138,temperatureEngineOilDrive:148});
      handlers[INFO].statusGearboxDrive({statusActualGearDrive:6});
      handlers[FES].statusActualValueTorque2({actualValueTorqueCrankshaft:2647});
    };
    const settle = () => { for (let i=0;i<30;i++) { t+=40; e.tick(); } };
    const shows = key => e.lastText[key].split('@')[0].replace(/^0:|\|.*$/g,'');
    const needle = i => { const l = [...cr.layers.values()].find(x => Object.keys(x.uniforms).some(k => /:u_dials$/.test(k))); const u = String(l.uniforms[Object.keys(l.uniforms).find(k => /:u_dials$/.test(k))].v).split(/[ ,]/).map(Number); return Math.round((Math.atan2(-u[i*2+1],u[i*2])*180/Math.PI+360)%360); };
    drive(); settle();
    assert.strictEqual(shows('speed'),'62'); assert.strictEqual(shows('gear'),'4');
    assert.strictEqual(shows('value2'),'212'); assert.strictEqual(shows('value3'),'194');
    assert.notStrictEqual(needle(0),214);

    // "No value" from a provider that is still connected.
    handlers[V+'Vehicle2'].statusCarSpeed2({speedVehicleCentreOfGravity:65535});
    handlers[V+'CDS'].statusEngineSpeed2({actualValueRPMEngineCrankshaft:65535});
    settle();
    assert.strictEqual(shows('speed'),'--'); assert.strictEqual(needle(0),214); assert.strictEqual(needle(1),214);
    drive(); settle(); assert.strictEqual(shows('speed'),'62');

    // A lost provider, while other readings keep arriving with the old speed.
    car.subs.forEach(s => { s.available = false; }); tick();
    car.send(car.data(), t); settle();
    for (const key of ['speed','gear','value1','value2','value3']) assert.strictEqual(shows(key),'--',key);
    assert.strictEqual(needle(0),214); assert.strictEqual(needle(1),214);
    // Reconnecting is not enough. The first new reading brings it back.
    car.subs.forEach(s => { s.available = true; }); tick(); car.send(car.data(), t); settle();
    assert.strictEqual(shows('speed'),'--');
    drive(); settle(); assert.strictEqual(shows('speed'),'62'); assert.strictEqual(shows('gear'),'4');

    assert.notStrictEqual(shows('mode'),'DEMO');
    car.demo = true; car.send({demo:true,speed:100,rpm:3000,gear:4,oil:100,coolant:90,torque:300}, t); settle();
    assert.strictEqual(shows('mode'),'DEMO'); assert.strictEqual(shows('speed'),'62');
    assert.strictEqual(vehicle.store.number('fuel.level',null),74);
    // The demo ends in a parked car that sends nothing new.
    car.demo = false; car.live = {}; car.reset(); settle();
    assert.notStrictEqual(shows('mode'),'DEMO');
    for (const key of ['speed','gear','value1','value2','value3']) assert.strictEqual(shows(key),'--',key);
    assert.strictEqual(needle(0),214); assert.strictEqual(needle(1),214);
    assert.strictEqual(vehicle.store.number('fuel.level',null),null);
    // The trip counts from the real odometer, not the simulated one.
    vehicle.store.set('vehicle.odometer',90000,t); settle(); assert.strictEqual(e.alpineStartKm,90000);
  } finally {
    global.setInterval = every;
    if (e) e.stop();
    if (vehicle && vehicle.stop) vehicle.stop();
    Date.now = now;
  }
});

runTest('Classic Black uploads the plates for the selected units and stays inside renderer memory', () => {
  const zlib = require('zlib');
  const theme = BUNDLED_THEMES.find(x => x.id === 'classic-black-3d');
  const plate = name => zlib.inflateSync(fs.readFileSync(path.join(appDir,name+'.wad')));
  for (const name of ['mph_day','mph_lit','kmh_day','kmh_lit']) assert.strictEqual(plate('classic_'+name).length,1920*720/2);
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  let units='mph', t=9000, bc=0;
  const sent = [];
  const pixels = cr.pixels.bind(cr);
  cr.pixels = (ref,rects,data) => { sent.push(data); const ok = pixels(ref,rects,data); assert(ok !== false); return ok; };
  const e = new Cluster3DEngine({client:cr,signals,themeProvider:()=>theme,units:()=>units,bcPageIndex:()=>bc,
    enabled:()=>true,live:()=>true,settleMs:0,now:()=>t,log:{info(){},warn(){}}});
  cr.emit('ready');
  signals.set('vehicle.speed',100,t); signals.set('engine.rpm',3000,t); signals.set('fuel.level',60,t);
  try {
    e.tick();
    assert(sent.some(d => d.equals(plate('classic_mph_day'))) && sent.some(d => d.equals(plate('classic_mph_lit'))));
    const mem = e.memoryStats();
    assert(mem.rendererBytes < 4*1024*1024 && mem.layers < 40, JSON.stringify(mem));
    const refs = Array.from(cr.layers.keys());
    for (bc=0; bc<4; bc++) { t+=100; e.tick(); assert(e.lastText.page.includes(e.status().bcPage)); }
    assert.deepStrictEqual(Array.from(cr.layers.keys()),refs,'BC pages must not rebuild the scene');
    // The unit label moves only when the speed changes its digit count.
    const x = () => cr.layers.get(e.refs.texts.unit.ref).opts.x;
    const two = x();
    signals.set('vehicle.speed',200,t);
    for (let i=0;i<40;i++) { t+=50; e.tick(); }
    assert(x() > two);
    sent.length=0; units='kmh'; t+=50; e.tick();
    assert(sent.some(d => d.equals(plate('classic_kmh_day'))));
    // A plate the renderer refuses must release the scene, like a bad mesh.
    cr.emit('refused','asset',e.refs.dayAsset,'refused its texture');
    assert(e.failed && /dayAsset/.test(e.renderError) && cr.layers.size === 0);
  } finally { e.stop(); }
});

runTest('The PC tester decodes every ETC2 block mode like the panel', () => {
  const Etc2 = require(path.resolve(__dirname,'../tools/etc2'));
  const hex = s => Uint8Array.from(Buffer.from(s,'hex'));
  const rgb = (out,x,y) => Array.from(out.slice((y*4+x)*4,(y*4+x)*4+3));
  // Flat individual block: base 0x88 with the smallest modifier.
  let out = Etc2.decode(hex('8888880000000000'),4,4);
  assert.deepStrictEqual(rgb(out,0,0),[138,138,138]);
  assert.deepStrictEqual(rgb(out,3,3),[138,138,138]);
  out = Etc2.decode(hex('888888000000ffff'),4,4);
  assert.deepStrictEqual(rgb(out,2,1),[144,144,144]);
  out = Etc2.decode(hex('88888800ffff0000'),4,4);
  assert.deepStrictEqual(rgb(out,1,2),[134,134,134]);
});

// The car sends speed 10 times a second and engine speed 10 to 20 times. Drives the engine at 60 updates
// a second with such readings and returns what the needles show.
function needles(drive, seconds, hz) {
  let now = 1e6, next = 0, seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore(), start = now, out = [];
  const theme = BUNDLED_THEMES.find(x => x.id === 'classic-black-3d');
  const e = new Cluster3DEngine({ client: cr, signals, themeProvider: () => theme, enabled: () => true, live: () => true, settleMs: 0, now: () => now, units: () => 'kmh', log: { info() {}, warn() {} } });
  cr.emit('ready');
  for (let i = 0; i < seconds * 60; i++) {
    now += 1000 / 60;
    const t = (now - start) / 1000, car = drive(t);
    if (now >= next) {
      signals.set('vehicle.speed', car.speed, now); signals.set('engine.rpm', car.rpm, now);
      next = now + 1000 / hz * (0.85 + 0.3 * random());
    }
    e.tick();
    out.push({ t, car, speed: e.smooth.speed, rpm: e.smooth.rpm, text: e.lastText.speed });
  }
  e.stop();
  return out;
}

runTest('Needles move evenly between the readings of the car and keep up with it', () => {
  for (const hz of [10, 15, 20]) {
    const run = needles(t => ({ speed: 30 + t * 9, rpm: 1500 + t * 700 }), 6, hz).filter(x => x.t > 1.5);
    for (const [key, rate] of [['speed', 9], ['rpm', 700]]) {
      const steps = run.slice(1).map((x, i) => x[key] - run[i][key]), mean = steps.reduce((a, b) => a + b) / steps.length;
      const uneven = Math.sqrt(steps.reduce((a, d) => a + (d - mean) * (d - mean), 0) / steps.length) / mean;
      const still = steps.filter(d => d < mean * 0.35).length / steps.length;
      const late = run.map(x => (x.car[key] - x[key]) / rate * 1000).sort((a, b) => a - b)[run.length >> 1];
      assert(uneven < 0.5, `${key} at ${hz} readings a second: uneven by ${uneven}`);
      assert(still < 0.08, `${key} at ${hz} readings a second: ${still} of the frames hardly move`);
      assert(late < 100, `${key} at ${hz} readings a second: ${late} ms late`);
    }
  }
});

runTest('A needle settles on the reading, never far past it and never below zero', () => {
  const stop = needles(t => ({ speed: Math.max(0, 40 - t * 25), rpm: 3000 }), 4, 10);
  stop.forEach(x => { assert(x.speed >= 0, 'below zero: ' + x.speed); assert(!/:-\d/.test(x.text), x.text); });
  assert(stop[stop.length - 1].speed < 0.01);
  // A hard climb that ends at once, as when a gear is changed.
  const pull = needles(t => ({ speed: 50, rpm: Math.min(6000, 2000 + t * 3000) }), 3, 10);
  assert(Math.max(...pull.map(x => x.rpm)) < 6000 + 0.6 * 3000 * 0.115 + 1);
  assert(Math.abs(pull[pull.length - 1].rpm - 6000) < 1);
  pull.slice(30).forEach(x => assert(Math.abs(x.speed - 50) < 0.01));
});

runTest('A clock set back while driving does not move the needles', () => {
  const { Glide } = require(path.join(appDir, 'glide'));
  let now = 5e6, rpm = 1000;
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  const e = new Cluster3DEngine({ client: cr, signals, themeProvider: () => BUNDLED_THEMES[0], enabled: () => true, live: () => true, settleMs: 0, now: () => now, log: { info() {}, warn() {} } });
  cr.emit('ready');
  for (let i = 0; i < 120; i++) { now += 17; if (i % 6 === 0) signals.set('engine.rpm', rpm += 100, now); e.tick(); }
  const last = rpm;
  for (let i = 0; i < 30; i++) { now += 17; e.tick(); }
  assert(Math.abs(e.smooth.rpm - last) < 2);
  now -= 3600000;
  for (let i = 0; i < 30; i++) { now += 17; e.tick(); assert(Math.abs(e.smooth.rpm - last) < 2, String(e.smooth.rpm)); }
  e.stop();
  assert.strictEqual(new Glide(0).step(88, 16), 88, 'the first reading shows at once');
});

runTest('Updates keep a steady 60 a second and each goes out in one write', () => {
  const realTimeout = global.setTimeout, realClear = global.clearTimeout;
  let clock = 1000, timer = null, work = 0, writes = 0, held = 0, ticks = 0;
  const log = [];
  global.setTimeout = (fn, ms) => (timer = { fn, at: clock + ms });
  global.clearTimeout = t => { if (t === timer) timer = null; };
  const cr = new ClusterRender('cluster_3d');
  cr.connect = () => {}; cr.close = () => {};
  const e = new Cluster3DEngine({ client: cr, signals: new SignalStore(), themeProvider: () => BUNDLED_THEMES[0], enabled: () => false, live: () => false, monotonicMs: () => clock, log: { info() {}, warn() {} } });
  // Counts what reaches the renderer: a write alone, or all writes held back together.
  let waiting = 0;
  cr.sock = { write() { if (held) waiting++; else writes++; return true; }, cork() { held++; }, uncork() { if (!--held && waiting) { writes++; waiting = 0; } } };
  e.tick = () => { ticks++; for (let i = 0; i < 34; i++) cr.sock.write('x'); clock += work; };
  const fire = late => { const t = timer; clock = Math.max(clock, t.at) + (late || 0); log.push(clock); t.fn(); };
  try {
    e.start();
    for (let i = 0; i < 600; i++) { work = i % 7; fire(i % 3); }
    const second = (log[599] - log[0]) / 599;
    assert(Math.abs(second - 1000 / 60) < 0.02, 'an update every ' + second + ' ms');
    assert.strictEqual(ticks, 600); assert.strictEqual(writes, 600); assert.strictEqual(held, 0);

    // A stall is not made up for with a burst.
    const before = clock; fire(400); work = 0;
    for (let i = 0; i < 6; i++) fire();
    assert(clock - before >= 400 + 5 * 15, 'a burst after a stall');

    // A failing update still sends what it had and does not end the beat.
    e.tick = () => { cr.sock.write('x'); throw new Error('one bad update'); };
    assert.throws(() => fire(), /one bad update/); assert.strictEqual(held, 0); assert(timer);
    // Stopping inside an update ends it.
    e.tick = () => e.stop(); fire(); assert.strictEqual(timer, null); assert.strictEqual(e.timer, null);
    // A client without a connection still gets its update.
    cr.sock = null; let ran = 0; e.tick = () => { ran++; }; e.start(); fire(); assert.strictEqual(ran, 1); e.stop();
  } finally { e.stop(); global.setTimeout = realTimeout; global.clearTimeout = realClear; }
});

runTest('Backgrounds that cover everything are not blended, and glow shaders never raise a negative number', () => {
  for (const theme of BUNDLED_THEMES) {
    const cr = new ClusterRender('cluster_3d');
    const e = new Cluster3DEngine({ client: cr, signals: new SignalStore(), themeProvider: () => theme, enabled: () => true, live: () => true, settleMs: 0, log: { info() {}, warn() {} } });
    cr.emit('ready'); e.tick();
    const back = cr.layers.get(e.refs.backdrop);
    assert.strictEqual(back.opts.blend, 'none', theme.id);
    const ends = back.opts.fs.match(/gl_FragColor\s*=[^;]*;/g);
    assert(ends && ends.every(x => /,\s*1\.0?\s*\);$/.test(x)), theme.id + ' has a background that is not opaque');
    e.stop();
  }
  for (const file of ['shaders_3d', 'alpine_gl', 'pacific_gl', 'classic_gl', 'touring_gl', 'bracket_gl', 'crystal_gl', 'crystal_deck_gl', 'crystal_nav_gl']) {
    const gl = require(path.join(appDir, file));
    Object.keys(gl).filter(k => typeof gl[k] === 'string').forEach(k => assert(!/,\s*2\.0?\s*\)/.test((gl[k].match(/\bpow\([^;]*?,\s*2\.0?\s*\)/g) || []).join('')), k));
  }
});

runTest('The glass reflection is cut only where it rounds to nothing', () => {
  const { GLASS_PART, VISION_GLASS_FS } = require(path.join(appDir, 'shaders_3d'));
  for (const n of ['0.08 + cx * cx * 0.06', '(y - curve) * 18.0', '(1.0 - cx * cx * 0.65) * 0.042', '(y - 0.012) * 140.0', '* 0.12;', 'v_uv.y * u_part']) assert(VISION_GLASS_FS.includes(n), n);
  for (let cx = -1; cx <= 1; cx += 0.01) {
    for (let y = GLASS_PART; y <= 1; y += 0.002) {
      const alpha = Math.exp(-Math.pow((y - 0.08 - cx * cx * 0.06) * 18, 2)) * (1 - cx * cx * 0.65) * 0.042 + Math.exp(-Math.pow((y - 0.012) * 140, 2)) * 0.12;
      assert(alpha * 255 < 0.1, `${cx} ${y}: ${alpha * 255} of a step`);
    }
  }
});

// Every program a theme sends to the cluster: { name: source of its fragment shader }.
function programsOf(theme) {
  const cr = new ClusterRender('cluster_3d'), signals = new SignalStore();
  const e = new Cluster3DEngine({ client: cr, signals, navMap: new (require(path.join(appDir, 'nav_map')).NavMap)({ values: signals, dataDir: null }), themeProvider: () => theme, enabled: () => true, live: () => true, settleMs: 0, log: { info() {}, warn() {} } });
  const out = new Set();
  try {
    cr.emit('ready'); e.tick();
    cr.layers.forEach((l) => { if (l.opts.fs) out.add(l.opts.fs); l.parts.forEach((p) => { if (p.msg.fs) out.add(p.msg.fs); }); });
  } finally { e.stop(); }
  return out;
}

// 0.19.1 restarted the cluster in many themes. Its text shader looped over 32
// letters, left the loop per pixel and read the letter picture inside it.
runTest('No theme sends the cluster a shader that is costly to compile', () => {
  const texts = { TEXT_FS: require(path.join(appDir, 'shaders_3d')).TEXT_FS, CRYSTAL_TEXT: require(path.join(appDir, 'crystal_gl')).CRYSTAL_TEXT,
    CLASSIC_TEXT: require(path.join(appDir, 'classic_gl')).CLASSIC_TEXT, TOURING_TEXT: require(path.join(appDir, 'touring_gl')).TOURING_TEXT,
    BRACKET_TEXT: require(path.join(appDir, 'bracket_gl')).BRACKET_TEXT };
  for (const key of Object.keys(texts)) {
    assert(!/\b(for|while|do|break|continue|discard)\b/.test(texts[key].replace(/\/\/[^\n]*/g, '')), key + ' has a loop');
    const { reads, ops } = shaderCost(texts[key]);
    if (process.env.SHOW_COST) console.log(key, reads, ops);
    assert.strictEqual(reads, 2, key); assert(ops <= 330, key + ' has about ' + ops + ' operations');
  }
  // The counter sees through loops: this is the shape of the shader that did it.
  assert.strictEqual(shaderCost('float at(float c) { return texture2D(u_font, vec2(c)).r; }\nvoid main() { for (int i = 0; i < 8; i++) { if (x) break; for (int l = 0; l < 4; l++) { s = at(c); } } }').reads, 32);
  for (const theme of BUNDLED_THEMES) {
    const all = Array.from(programsOf(theme), shaderCost);
    const reads = Math.max(...all.map((c) => c.reads)), ops = Math.max(...all.map((c) => c.ops)), sum = all.reduce((n, c) => n + c.ops, 0);
    if (process.env.SHOW_COST) console.log(theme.id, all.length, reads, ops, sum);
    assert(all.length >= 4, theme.id); assert(reads <= 12, theme.id + ' reads ' + reads + ' textures in one shader');
    // Keep the Alpine vehicle shader within its historical compile budget.
    assert(ops <= (theme.id === 'alpine-gt-3d' ? 1200 : 450), theme.id + ' has a shader of about ' + ops + ' operations');
  }
});

runTest('The letter before a pixel and the one after are all that can show there', () => {
  const { layoutLine } = require(path.join(appDir, 'text')), packed = require(path.join(appDir, 'packed'));
  for (const font of ['font_sans', 'font_m5', 'font_classic', 'font_bracket']) {
    const m = require(path.join(appDir, font)), pixels = packed(font + '.wad'), W = m.cols * m.cellW, aspect = m.cellW / m.cellH;
    assert.strictEqual(pixels.length, W * m.rows * m.cellH);
    const field = (code, x, y) => {
      if (Math.abs(x) > Math.min(0.6, aspect / 2) || y < 0 || y >= 1) return 0;
      const col = code % m.cols, row = Math.floor(code / m.cols);
      return pixels[(row * m.cellH + Math.floor(y * m.cellH)) * W + col * m.cellW + Math.min(m.cellW - 1, Math.floor((x / aspect + 0.5) * m.cellW))] / 255;
    };
    for (const [big, small] of [['iiii||..', '11 1,1'], ['88:88   ', '-40\u00b0F 1888 mi'], ['WWWMMM 01234', 'WWWMMM 01234'], ['WiWl1.1', 'WiWl']]) for (const scale of [0.4, 0.6, 1]) {
      const lay = layoutLine([{ text: big, secondary: false }, { text: small, secondary: true }], m, 14, 0, 0, scale, true);
      const letters = lay.centres.map((cx, i) => ({ cx, code: lay.codes[i] % 1000, sc: lay.codes[i] >= 1000 ? scale : 1 })).filter((l, i) => lay.codes[i] >= 0);
      for (let x = 0; x < lay.width; x += 0.03) {
        const after = letters.findIndex((l) => l.cx > x), at = after < 0 ? letters.length : after;
        for (let y = 0.05; y < 1; y += 0.1) {
          const value = letters.map((l) => field(l.code, (x - l.cx) / l.sc, 1 - (1 - y) / l.sc));
          const all = Math.max(...value), two = Math.max(value[at - 1] || 0, value[at] || 0);
          // An edge starts at 0.5 less the blur of a small line.
          if (all !== two) assert(all < 0.44, `${font} ${big}|${small} ${x}: ${all} but ${two}`);
        }
      }
    }
  }
});

runTest('A new scene goes out piece by piece, the updates after it in one write each', () => {
  for (const theme of [BUNDLED_THEMES[0], BUNDLED_THEMES.find((t) => t.id === 'm-motorsport-3d')]) {
    const cr = new ClusterRender('cluster_3d'), signals = new SignalStore(); let held = 0, waiting = 0, writes = 0, now = 1.75e12;
    cr.connect = () => {}; cr.close = () => {};
    const e = new Cluster3DEngine({ client: cr, signals, themeProvider: () => theme, enabled: () => true, live: () => true, settleMs: 0, now: () => now, log: { info() {}, warn() {} } });
    cr.emit('ready'); cr.connected = true;
    cr.sock = { write() { if (held) waiting++; else writes++; return true; }, cork() { held++; }, uncork() { assert(held-- > 0); if (!held && waiting) { writes++; waiting = 0; } }, end() {}, destroy() {} };
    try {
      e._whole(() => e.tick());
      assert(e.shown, theme.id); assert(writes > 20, theme.id + ' sent its scene in ' + writes + ' writes'); assert.strictEqual(held, 0); assert.strictEqual(waiting, 0);
      for (let i = 0; i < 20; i++) { signals.set('vehicle.speed', 10 + i * 3, now); signals.set('engine.rpm', 1000 + i * 150, now); now += 17; writes = 0; e._whole(() => e.tick()); assert(writes <= 1, writes + ' writes'); assert.strictEqual(held, 0); }
    } finally { cr.sock = null; e.stop(); }
  }
});

runTest('Letters are packed with rising centers, as the text shaders need them', () => {
  const { layoutLine } = require(path.join(appDir, 'text'));
  for (const font of ['font_sans', 'font_m5', 'font_classic', 'font_crystal', 'font_jost', 'crystal_deck_type']) {
    const m = require(path.join(appDir, font)), metrics = m.metrics || m;
    if (!metrics.adv) continue;
    assert(metrics.cellW / metrics.cellH / 2 <= 0.6, font);
    for (const text of ['iiii||..11 1,1', '88:88   |  -40°F  |  1888 mi', 'WWWMMM 0123456789 WWWMMM 0123456789']) for (const tracking of [0, 0.01, 0.04]) for (const align of [0, 0.5, 1]) for (const wide of [3, 9, 28]) {
      const lay = layoutLine([{ text: text.slice(0, 9), secondary: false }, { text: text.slice(9), secondary: true }], metrics, wide, align, tracking, 0.6, true);
      const seen = Array.from(lay.centres).filter((v, i) => lay.codes[i] >= 0);
      seen.slice(1).forEach((v, i) => assert(v > seen[i], `${font}: ${text}`));
      assert(lay.codes.slice(0, seen.length).every(c => c >= 0), 'glyphs are not packed');
    }
  }
});
