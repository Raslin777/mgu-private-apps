'use strict';
const test = require('node:test');
const assert = require('node:assert');
const EventEmitter = require('events');
const path = require('path');
const fs = require('fs');
const { make, NOW } = require('./fake-world.cjs');
const { Hud, options, rowsFor, layout, W, H } = require('../apps/live_gps/hud');
const { move } = require('../apps/live_gps/hudpage');

function fixture() {
  const settings = { hudEnabled:true };
  const world = { setting:k=>settings[k], save:(k,v)=>{settings[k]=v;}, keys:{get:()=>true}, reportLifetime:()=>300000,
    now:()=>NOW, here:{}, fixAt:NOW, seenAt:NOW, sortAt:NOW, alertsAt:NOW, jamsAt:NOW, jams:[], at:[0,0],
    active:()=>true, carKmh:()=>0, shown:true, hudPageAt:NOW,
    items:[['police','near',300],['works','road',180],['closed','other',50],['accident','route',110],
      ['hazard','back',10],['jam','far',1200],['camera','far',14000]].map(a=>({kind:a[0],on:a[1],metres:a[2]})) };
  const rows = ()=>rowsFor(world, options(world.setting), NOW);
  return { world, settings, rows };
}

test('HUD puts the route first, labels area reports, obeys filters, range and units', () => {
  const {settings,rows} = fixture();
  const kinds = ()=>rows().map(r=>r.kind);
  assert.deepStrictEqual(kinds(),['accident','works']);
  settings.hudRows = 3;
  assert.deepStrictEqual(rows()[2],{kind:'police',range:'0.2 mi',where:'Area'});
  settings.hudAccidents = false;
  assert.deepStrictEqual(kinds(),['works','police','jam']);
  settings.hudHazards = false;
  settings.hudRange = 1;
  assert.deepStrictEqual(kinds(),['police','jam']);
  settings.units = 'km';
  assert.deepStrictEqual(rows(),[{kind:'police',range:'300 m',where:'Area'}]);
  settings.hudArea = false;
  assert.deepStrictEqual(kinds(),[]);
  Object.assign(settings,{hudArea:true, hudRange:10, units:'mi',hudPolice:false});
  assert.deepStrictEqual(kinds(),['jam']);
  settings.hudTraffic = false;
  assert.deepStrictEqual(kinds(),[]);
});

test('distance to traffic uses the nearest point along a segment and is never called ahead', () => {
  const {world,settings,rows} = fixture();
  world.items = [];
  world.jams = [{pts:[[-800,80],[800,80]],level:3}];
  assert.deepStrictEqual(rows(),[{kind:'jam',range:'250 ft',where:'Area'}]);
  settings.hudTraffic = false;
  assert.deepStrictEqual(rows(),[]);
  settings.hudTraffic = true;
  world.jamsAt -= 900001;
  assert.deepStrictEqual(rows(),[]);
});

test('HUD withholds simulated, expired, unlocated and unauthenticated reports', () => {
  for (const patch of [{demo:{}},{here:null},{fixAt:NOW-16000},{alertsAt:NOW-310000},{keyState:'refused'},{keys:{get:()=>''}}]) {
    const {world,rows} = fixture();
    Object.assign(world,patch);
    assert.deepStrictEqual(rows(),[]);
  }
});

test('HUD positioning persists, clamps all edges, refuses changes while moving, and resets', () => {
  const {world,settings} = fixture();
  const box = ()=>layout('panel:1920x646,hud:800x480',options(world.setting));
  const orig = box();
  for (let i=0;i<30;i++) {move(world,0);move(world,3);}
  assert.strictEqual(box().x,120);
  assert.strictEqual(box().y + box().h,360);
  const saved = Object.assign({},settings);
  world.carKmh = ()=>1;
  move(world,4);
  assert.deepStrictEqual(settings,saved);
  world.carKmh = ()=>0;
  move(world,4);
  assert.deepStrictEqual(box(),orig);
  assert.strictEqual(layout('panel:1920x646',options(world.setting)),null);
});

class Client extends EventEmitter {
  constructor(){super(); this.targets='hud:800x480'; this.frames=0; this.drops=0;}
  connect(){ this.ready=true; this.emit('ready'); }
  close(){ this.closed=true; }
  image(o){ this.opts=o; return 1; }
  set(ref,o){this.visible=o.visible;}
  pixels(ref,rects,b){this.frames++; return b.length===this.opts.iw*this.opts.ih*4;}
  drop(){this.drops++;}
}
test('one nonexclusive HUD layer, no duplicate uploads, clears on disconnect, guard, disable and loss of data', () => {
  const {world,settings} = fixture(), c = new Client(), h = new Hud(()=>c, (r,n)=>Buffer.alloc(W*H*n*4));
  const tick = ()=>h.update(world,NOW);
  tick();tick();
  assert.strictEqual(c.frames,1);
  assert.strictEqual(c.opts.target,'hud');
  assert(!c.opts.exclusive && !c.opts.contend && !c.opts.guide_hold && c.visible);
  c.emit('disconnected');
  assert.strictEqual(c.drops,1);
  c.emit('ready');tick();
  assert.strictEqual(c.frames,2);
  world.here=null;tick();
  assert.strictEqual(c.drops,2);
  world.here={};tick();
  c.emit('target','hud','disabled','','',false,true);
  tick();assert.strictEqual(c.drops,3);
  assert(!h.layer);
  settings.hudEnabled=false;tick();
  assert(c.closed);
});

test('the temporary position outline ends on motion or leaving the HUD page', () => {
  const {world} = fixture(), c = new Client(), h = new Hud(()=>c, (r,n)=>Buffer.alloc(W*H*n*4));
  world.items=[];
  move(world,0);h.update(world,NOW);
  assert.strictEqual(h.status,'Position guide');
  world.carKmh=()=>4;h.update(world,NOW);
  assert(!h.layer);
  world.carKmh=()=>0; move(world,1); h.update(world,NOW);
  h.update(world,NOW+1000);
  assert(!h.layer);
});

test('headless startup uses one report budget, works without opening the map and stops when disabled', async () => {
  const f=make({hidden:()=>true,settings:{hudEnabled:true,download:false}});
  try {
    f.useKey();await f.run(5000);
    assert.strictEqual(f.asked.length,0);
    f.settings.background=true;
    await f.run(125000);
    assert.strictEqual(f.waze().length,3);
    assert(f.world.items.some(r=>r.kind==='police'));
    assert(!f.world.shown);
    assert(rowsFor(f.world,options(f.world.setting),f.t.now).length);
    f.settings.background=false;
    await f.run(70000);
    assert.strictEqual(f.waze().length,3);
    assert(!f.world.active());
  } finally {f.world.stop();}
});

test('background respects request limit and uses no data without a saved key', async () => {
  const f=make({hidden:()=>true,settings:{background:true,limit:1}});
  try {
    await f.run(4000);
    assert.strictEqual(f.asked.length,0);
    f.useKey();
    await f.run(130000);
    assert.strictEqual(f.waze().length,1);
  } finally {f.world.stop();}
});

const dir=path.resolve(__dirname,'../.cache/idrive-kit/dist/live_gps/source/javascript');
test('built kit draws the mini list and the locator on transparent RGBA', {skip:!fs.existsSync(path.join(dir,'hud.js'))}, () => {
  const paint=require(path.join(dir,'hud')).pixels;
  for (const guide of [true,false]) {
    const buf=paint(fixture().rows(),2,guide);
    assert.strictEqual(buf.length,W*H*2*4);
    const a=buf.filter((v,i)=>i%4===3);
    assert(a.some(v=>v===255) && a.some(v=>v===0));
  }
});

test('packaged headless startup only opens vehicle services for a saved opt-in and key', {skip:!fs.existsSync(path.join(dir,'app.js'))}, async () => {
  const kit = path.join(dir,'kit/mgu.js'), entry = path.join(dir,'app.js');
  const old = require.cache[kit];
  let impl;
  require.cache[kit] = {id:kit,filename:kit,loaded:true,exports:{run:i=>{impl=i;}}};
  try { require(entry); } finally { if (old) require.cache[kit]=old; else delete require.cache[kit]; delete require.cache[entry]; }
  for (const on of [false,true]) {
    const f=make();
    f.useKey();
    f.world.stop();
    const app=new EventEmitter(), services=[];
    const w=await impl.background({app, dataDir:f.dir, spec:{version:'test'}, log:{info(){},warn(){}},
      settings:{get:k=>k==='background'?on:f.settings[k],set(){}},
      signals:{watch(name){services.push(name);return Promise.resolve({available:true});}}});
    try {
      assert.strictEqual(services.length,on?4:0);
      w.wake();
      w.wake();
      assert.strictEqual(services.length,4);
    } finally {app.emit('shutdown');}
    assert(w.stopped);
  }
});

for (const mode of ['narrower query','silent primary GPS']) {
  test('background HUD stays up through alternating refreshes with a ' + mode, async () => {
    const { HOME, beside } = require('./fake-world.cjs');
    const p = beside(HOME,4600,0), c = new Client(), h = new Hud(()=>c,(r,n)=>Buffer.alloc(W*H*n*4));
    let queries = 0, omitted = 0, quiet = false;
    const f = make({hidden:()=>true, lost:()=>quiet,
      settings:{hudEnabled:true,background:true,download:false,hudHazards:false,hudTraffic:false},
      answer:e=>{
        if (!/alerts$/.test(e.path)) return [];
        const list = [];
        if (+e.q.get('top_right').split(',')[0] >= p[1])
          list.push({alert_id:'p',type:'POLICE',latitude:p[1],longitude:p[0]});
        else omitted++;
        if (mode === 'narrower query' && queries++ % 2 === 0)
          for (let i=0;i<199;i++) list.push({alert_id:'h'+i,type:'HAZARD',latitude:HOME[1],longitude:HOME[0]+0.01});
        return list;
      }});
    const w = f.world, tick = w.tick.bind(w);
    w.tick = ()=>{
      if (quiet) w.position.note('Positioning','rawPositionData',{fixType:3,position:{longitude:HOME[0],latitude:HOME[1]}},f.t.now);
      tick();
      h.update(w,f.t.now);
    };
    try {
      f.useKey();
      await f.run(60000);
      assert(h.layer);
      quiet = mode === 'silent primary GPS';
      await f.run(70000);
      assert.strictEqual(f.waze().length,3);
      assert.strictEqual(omitted,quiet ? 0 : 1);
      assert.strictEqual(c.drops,0);
      quiet = false;
      await f.run(120000);
      assert.strictEqual(c.drops,0);
      assert.strictEqual(w.alerts.filter(a=>a.id==='p').length,1);
    } finally {w.stop();}
  });
}

test('partial coverage preserves reports once, without extending age or overriding removals', () => {
  const { HOME, beside } = require('./fake-world.cjs');
  const f=make(), w=f.world, full={north:51,south:49,east:21,west:19};
  const seed = ()=>{
    w._alerts([{id:'p',kind:'police',place:HOME}],full);
    w._jams([{id:'j',level:3,pts:[HOME,beside(HOME,100,0)]}],full);
  };
  const empty = box=>{ w._alerts([],box); w._jams([],box); };
  const counts = n=>assert.deepStrictEqual([w.alerts.length,w.jams.length],[n,n]);
  try {
    w._settle(HOME);
    seed(); empty(null); counts(1); empty(null); counts(0);
    seed(); empty(full); counts(0);
    seed(); empty(Object.assign({},full,{south:50.5})); counts(1);
    w._sort(f.t.now + w.reportLifetime() + 1); counts(0);
  } finally {w.stop();}
});

test('HUD retains the last interruption after GPS or renderer recovery until disabled', () => {
  const {world,settings} = fixture(), c = new Client(), h = new Hud(()=>c,(r,n)=>Buffer.alloc(W*H*n*4));
  const tick = ()=>h.update(world,NOW);
  tick();
  world.fixAt -= 16000; world.sortAt++; tick();
  assert(!h.layer);
  world.fixAt = NOW; world.sortAt++; tick();
  assert(h.layer);
  assert.strictEqual(h.lastGap,'Waiting for GPS');
  for (const state of ['shown','suspended','shown']) c.emit('layer',h.layer,state);
  tick();
  assert.strictEqual(h.lastGap,'Renderer suspended');
  settings.hudEnabled=false; tick();
  assert(!h.lastGap);
});
