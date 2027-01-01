'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const { Hud, W, H } = require('../apps/live_gps/hud');
const { Voice, phrase } = require('../apps/live_gps/voice');
const { NOW } = require('./fake-world.cjs');
const flush = () => new Promise(resolve => setImmediate(resolve));

function rig() {
  const cfg = { hudSpeech:true, hudEnabled:true, hudRows:3, background:true };
  let now = NOW;
  const words = [], c = new EventEmitter();
  Object.assign(c, { targets:'hud:800x480', connect(){this.ready=true; this.emit('ready');},
    close(){}, image(){return 1;}, pixels(){return true;}, drop(){}, set(){} });
  const hud = new Hud(()=>c,(r,n)=>Buffer.alloc(W*H*n*4));
  const client = { opens:0, closes:0, open(){this.opens++;}, close(){this.closes++;},
    ready:()=>true, say:t=>words.push(t) };
  const voice = new Voice(null,client);
  const world = { now:()=>now, setting:k=>cfg[k], hudDisplay:hud, shown:false, here:{}, keys:{get:()=>true},
    carKmh:()=>0, active:()=>world.shown || cfg.background, reportLifetime:()=>300000, at:[0,0], jams:[],
    items:[['hazard','near',60],['accident','road',1609],['police','route',805],['jam','far',170],['closed','back',10]]
      .map(a=>({kind:a[0],on:a[1],metres:a[2],id:a[0]})) };
  function tick(ms, stale) {
    now += ms;
    world.seenAt = world.sortAt = world.alertsAt = world.jamsAt = world.hudPageAt = now;
    world.fixAt = stale ? now - 16000 : now;
    hud.update(world,now);
    voice.update(world,now);
    return flush();
  }
  return { cfg, world, client, words, voice, c, tick };
}

test('voice follows the top three HUD reports in background, speaks new entries only and uses current distance', async () => {
  const {world,words,tick} = rig();
  await tick(1);
  assert.deepStrictEqual(words,['Police reported ahead in half a mile.']);
  await tick(2000);
  assert.strictEqual(words.length,1);
  await tick(4000);
  assert.strictEqual(words[1],'Accident reported ahead in one mile.');
  world.items[0].metres = 91;
  await tick(6000);
  assert.strictEqual(words[2],'Hazard reported in the area, 300 feet away.');
  await tick(6000);
  assert.strictEqual(words.length,3);
  world.items[2].metres = 1900;
  await tick(6000);
  await tick(6000,true);
  await tick(6000);
  assert.strictEqual(words.length,3);
  world.items.splice(0,1);
  await tick(6000);
  assert.strictEqual(words[3],'Traffic reported in the area, 0.1 miles away.');
  world.items[0].id = 'new';
  await tick(6000);
  assert.strictEqual(words.length,5);
});

test('one-row lists, disabled categories, range, hidden area, guides and a suspended renderer', async () => {
  const {cfg,world,words,tick,c} = rig();
  Object.assign(cfg,{hudRows:1,hudPolice:false,hudArea:false,hudRange:1,units:'km'});
  await tick(1);
  assert.strictEqual(words.length,0);
  cfg.hudArea = true;
  world.shown = true;
  world.guideUntil = NOW + 5000;
  await tick(1000);
  assert.strictEqual(words.length,0);
  c.emit('layer',1,'suspended');
  await tick(6000);
  assert.strictEqual(words.length,0);
  c.emit('layer',1,'shown');
  await tick(1000);
  assert.deepStrictEqual(words,['Hazard reported in the area, 60 meters away.']);
  await tick(6000);
  assert.strictEqual(words.length,1);
  cfg.hudPolice = true;
  await tick(6000);
  assert.strictEqual(words[1],'Police reported ahead in 800 meters.');
});

test('no registration without both opt-ins and active live data, and no stale or simulated speech', async () => {
  const {cfg,world,tick,words,client} = rig();
  for (const k of ['hudSpeech','hudEnabled','background']) {
    cfg[k] = false; await tick(1000); cfg[k] = true;
  }
  world.demo = {}; await tick(1000); world.demo = null;
  await tick(1000,true);
  assert.strictEqual(client.opens,0);
  cfg.background = false; world.shown = true;
  await tick(1000);
  world.shown = false; await tick(6000);
  assert.strictEqual(words.length,1);
  assert.strictEqual(client.closes,1);
});

test('busy readout never speaks expired queued reports or reports filtered out during registration', async () => {
  const {voice,client,cfg,tick,words,world} = rig();
  client.ready = ()=>false;
  await tick(1000);
  await tick(26000);
  client.ready = ()=>true;
  await tick(2000);
  assert.strictEqual(words.length,0);
  let resume;
  world.items[2].id = 'new';
  client.ready = ()=>new Promise(resolve=>{resume=resolve;});
  await tick(2000);
  cfg.hudPolice = false;
  resume(true); await flush();
  assert.strictEqual(words.length,0);
  cfg.hudPolice = true;
  await tick(2000);
  cfg.hudSpeech = false; await tick(2000);
  resume(true); await flush();
  assert.strictEqual(words.length,0);
  assert.strictEqual(voice.pending.size,0);
  assert.strictEqual(client.closes,1);
});

test('traffic line IDs stay stable while distances change and area language never says ahead', async () => {
  const {world,tick,words} = rig();
  world.items = [];
  world.jams = [{id:'a',level:3,pts:[[-800,80],[800,80]]}];
  await tick(1000);
  world.at = [0,30];
  await tick(7000);
  assert.deepStrictEqual(words,['Heavy traffic reported in the area, 250 feet away.']);
  assert.strictEqual(phrase({kind:'jam',heavy:true,metres:1000,ahead:true},'km'),'Heavy traffic reported ahead in one kilometer.');
  assert.strictEqual(phrase({kind:'hazard',metres:0,ahead:true},'mi'),'Hazard reported just ahead.');
});

test('parked voice check requires an open HUD page and cancels on motion', async () => {
  const {voice,client,world,words,tick} = rig();
  world.items = [];
  await tick(1); voice.test(world); await tick(1);
  assert.strictEqual(client.opens,0);
  world.shown = true; voice.test(world);
  world.carKmh = ()=>20; await tick(2);
  assert.strictEqual(client.opens,0);
  world.carKmh = ()=>0; voice.test(world); await tick(1);
  assert.deepStrictEqual(words,['Live GPS voice alerts are on.']);
  assert.strictEqual(voice.status,'Test sent to BMW');
});

const root = path.resolve(__dirname,'../.cache/idrive-kit/dist/live_gps/source');
test('packaged BMW adapter registers its own UUID, uses the assigned instance, checks status, and releases it',
  {skip:!fs.existsSync(path.join(root,'javascript/voice.js'))}, async () => {
    const { Readout } = require(path.join(root,'javascript/voice.js'));
    const uuid = require(path.join(root,'rhmiData/application.json')).application.uuid;
    const proxies = require(path.join(root,'manifest.json')).proxies;
    const calls = [], names = [];
    let code = 0, status = 'BUSY';
    const api = {
      proxy(iface,name) {
        const spec = proxies[iface];
        assert(spec.instances === name || spec.instances === '*');
        names.push(name);
        return { spec, getValue(k){ assert.strictEqual(spec.attributes[k],'r'); return status; } };
      },
      call(p,method,args) {
        assert(p.spec.methods.indexOf(method)>=0);
        calls.push(method);
        if (method === 'startReadout') {
          assert.strictEqual(args.readoutObject.text,'Test.');
          assert.strictEqual(args.readoutObject.textLanguage,3);
          assert.strictEqual(args.readoutObject.offboard,false);
        } else assert.strictEqual(args.uuid,uuid);
        return {ReadoutFeedbackCode:code,instanceName:'Readout2Inst12'};
      }
    };
    const r = new Readout(api);
    await r.open(); await r.open();
    assert.strictEqual(await r.ready(),false);
    status = 2; assert(await r.ready());
    await r.say('Test.');
    await r.close();
    assert.deepStrictEqual(names,['ReadoutServiceHMI','Readout2Inst12']);
    assert.deepStrictEqual(calls,['registerReadoutClient','startReadout','unregisterReadoutClient']);
    code = 'NOT_ALLOWED';
    let refusal;
    try { await r.open(); } catch(e) { refusal=e; }
    assert(refusal && /NOT_ALLOWED/.test(refusal.message));
    await r.close();
    assert.strictEqual(calls.length,4);
});
