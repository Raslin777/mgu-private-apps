'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const src = path.resolve(__dirname,'../apps/virtual_view');
const dir = process.argv[2] ? path.resolve(process.argv[2]) : src;
const {Controller, preferences, menuSlot} = require(path.join(dir,'model'));
const {sources, attach} = require(path.join(dir,'vehicle'));
const spec = require(path.join(src,'app.json'));
const on = {application:'TOPREARVIEW',mode:'AUTOMATIC_CAMERA',perspective:1};
const off = {application:'OFF',mode:0,perspective:0};
const free = n => ({application:1,mode:2,perspective:n});
const flush = () => new Promise(resolve => setImmediate(resolve));
const tests = [];
const test = (name, run) => tests.push({name,run});

function fixture(saved) {
    let time = 0, focus = true;
    const calls = [], offline = {};
    const io = {now:()=>time, focused:()=>focus, log:()=>{}, online:k=>!offline[k],
        prefs:{read:()=>saved || null,write:v=>{saved=v;}},
        async call(ch,name,args,allowed) {
            if (offline[ch] || !allowed()) throw Error(ch);
            calls.push({ch,name,args});
        }};
    const c = new Controller(io);
    const set = (k,v) => c.update({stage:'gear',gear:'gear',speed:'speed',state:'xview',video:'video'}[k] || 'menu',k,v);
    function park() { set('stage',1); set('gear','P'); set('speed',0); }
    park();
    return {c,io,set,calls,park,offline,hide:()=>{focus=false;},advance:n=>{time+=n;},saved:()=>saved};
}
test('all eight slots, wrap and saved favorite are local until requested',()=>{
    const f=fixture(), c=f.c;
    c.press('PREV'); assert.equal(c.target.slot,8); c.press('NEXT');
    for (let n=1;n<=8;n++) {
        assert.equal(menuSlot(n+6),n); assert.equal(menuSlot('FREE_CAMERA_'+n),n);
        assert.equal(c.target.slot,n); c.press('NEXT');
    }
    [6,15,'REAR_CAMERA','FREE_CAMERA_9',true].forEach(x=>assert.strictEqual(menuSlot(x),null));
    c.press('SLOT5'); c.press('SAVE'); c.press('PREV'); c.press('FAV');
    assert.equal(c.target.slot,5); assert.equal(f.saved().slot,5); assert.equal(f.calls.length,0);
});
test('open is one request, followed only by observed BMW states',async()=>{
    const f=fixture(), c=f.c;
    c.press('OPEN'); c.press('OPEN'); await flush();
    assert.equal(f.calls[0].name,'parkmenuRequestedByUser');
    f.set('state',off); c.tick(); assert.equal(f.calls.length,1);
    f.hide(); f.set('state',on); c.tick(); await flush();
    assert.deepStrictEqual(f.calls[1].args,{cameraMode:'FREE_CAMERA'});
    f.set('mode',3); c.tick(); assert.equal(f.calls.length,2);
    f.set('state',free(40)); c.tick(); await flush();
    assert.deepStrictEqual(f.calls[2].args,{cameraSelection:'FREE_CAMERA_1'});
    c.tick(); assert(c.job); assert.equal(f.calls.length,3);
    f.set('video',2); f.set('camera',7); c.tick(); assert(!c.job); assert(/active video/.test(c.message));
});
test('arm waits for a native session, refuses other camera applications and sends once',async()=>{
    for (let i=1;i<=8;i++) {
        const f=fixture(), c=f.c;
        c.press('SLOT'+i); c.press('ARM'); f.hide();
        f.set('state',{application:'DR_ACTIVE',mode:50,perspective:1}); c.tick(); assert.equal(f.calls.length,0);
        f.set('state',free(25)); f.set('mode','FREE_CAMERA'); c.tick(); await flush();
        assert.equal(f.calls[0].args.cameraSelection,'FREE_CAMERA_'+i);
        c.tick(); c.tick(); assert.equal(f.calls.length,1);
        f.set('camera','FREE_CAMERA_'+i); c.tick(); assert(!c.job); assert(/Check BMW video/.test(c.message));
    }
});
test('learn retains the last stable angle without assigning an unobserved direction',()=>{
    const f=fixture(), c=f.c;
    c.press('LEARN'); f.hide(); f.set('state',free(28)); c.tick();
    f.advance(900); c.tick(); f.set('state',free(156)); f.set('mode',3); f.set('camera',10); c.tick();
    f.advance(400); f.park(); f.set('state',free(156)); f.advance(500); c.tick();
    f.set('state',off); assert.deepStrictEqual(c.target,{slot:4,byte:156}); assert(!c.job);
    assert.equal(f.calls.length,0); assert(!f.saved());
});
test('unlabelled XView angle round trip uses the exact observed byte only',async()=>{
    const f=fixture(), c=f.c;
    c.press('LEARN'); f.set('state',free(112)); c.tick(); f.advance(850); c.tick(); f.set('state',off);
    c.press('SAVE'); assert.deepStrictEqual(f.saved(),{slot:null,byte:112});
    c.press('ARM'); f.set('state',on); c.tick(); await flush();
    assert.deepStrictEqual(f.calls[0],{ch:'xview',name:'changePerspective',args:{
        xView3DState:{application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:112}}});
    c.tick(); assert(c.job); f.set('state',free(112)); c.tick(); assert(!c.job);
});
test('an invalid or fleeting angle cannot become a learned view',()=>{
    [free(255),free(1),on].forEach(state=>{
        const f=fixture(); f.c.press('LEARN'); f.set('state',state); f.c.tick();
        f.advance(200); f.set('state',off); assert(!f.c.job); assert.strictEqual(f.c.target.byte,null);
    });
});
test('speed, Park, conflict, missing service, invalid and expired signals fail closed',()=>{
    [['speed',1],['speed',65535],['speed',null],['speed','0'],['gear','NP'],['gear',1],['stage',3],
        ['stage','R'],['gear',4],['gear','D'],['gear',15],['stage',undefined]].forEach(pair=>{
        const f=fixture(); f.set(pair[0],pair[1]); f.c.press('OPEN'); assert(!f.c.job); assert(!f.calls.length);
    });
    const f=fixture(); f.advance(1700); f.c.press('OPEN'); assert(!f.c.job);
    f.park(); f.offline.speed=true; f.c.press('OPEN'); assert(!f.c.job);
    f.offline.speed=false; f.offline.gear=true; f.c.press('OPEN'); assert(!f.c.job);
});
test('interruption cancels a pending selection before the next command',async()=>{
    for (const key of ['stage','speed','cancel','timeout','shutdown','closed','offline']) {
        const f=fixture(), c=f.c;
        c.press('ARM'); f.set('state',on); c.tick(); await flush();
        if (key==='stage') f.set('stage','R');
        if (key==='speed') f.set('speed',12);
        if (key==='cancel') c.press('LEARN');
        if (key==='timeout') f.advance(23000);
        if (key==='shutdown') c.stop();
        if (key==='closed') f.set('state',off);
        if (key==='offline') f.offline.gear=true;
        f.set('state',free(53)); f.set('mode',3); c.tick(); assert(!c.job,key); assert.equal(f.calls.length,1);
    }
});
test('a request with no view times out without a retry or a success message',async()=>{
    const f=fixture(); f.c.press('OPEN'); await flush();
    for(let i=0;i<6;i++){f.advance(1000);f.park();f.c.tick();}
    assert(!f.c.job); assert.equal(f.calls.length,1); assert(/No parking/.test(f.c.message));
    f.offline.launcher=true; f.c.press('OPEN'); await flush(); assert(/unavailable/.test(f.c.message));
});
test('favorite persists locally and corrupt values are rejected',()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vv-check-'));
    try {
        const prefs=preferences(dir); assert.strictEqual(prefs.read(),null);
        const val={slot:7,byte:0}; prefs.write(val); assert.deepStrictEqual(preferences(dir).read(),val);
        assert.throws(()=>prefs.write({slot:8,byte:700}));
        fs.writeFileSync(path.join(dir,'virtual-view.json'),'{"slot":99,"byte":null}');
        assert.throws(()=>prefs.read());
    } finally {fs.unlinkSync(path.join(dir,'virtual-view.json'));fs.rmdirSync(dir);}
});
test('native queue rechecks cancellation and provider state at dispatch',async()=>{
    let work, count=0, stopped=0;
    const car=attach({log:{warn:()=>{}}, signals:{
        watch:async()=>({available:true,proxy:{callMethod:()=>{count++;}},shutdown:()=>{stopped++;}}),
        call:(p,m,a,t)=>new Promise((ok,bad)=>{work=()=>{try{ok(p.callMethod(m,a,t));}catch(e){bad(e);}};})
    }},()=>{});
    car.start(); await flush();
    let good=true, p=car.call('launcher','parkmenuRequestedByUser',{},()=>good);
    good=false;work(); await p.then(()=>assert.fail('unsafe dispatch'),()=>{});
    good=true; p=car.call('menu','hmiSelectCamera',{},()=>good); car.stop();work();
    await p.then(()=>assert.fail('late dispatch'),()=>{});
    assert.equal(count,0);assert.equal(stopped,6);
});
test('app source, requested permissions and package agree',()=>{
    const declared = spec.signals;
    const methods = [];
    const manifest=dir===src ? null : require(path.join(dir,'../manifest.json')).proxies;
    Object.keys(sources).forEach(key=>{
        const s=sources[key],def=declared[s[0]];assert(def);
        Object.keys(s[2]).forEach(field=>assert(def[field].includes('s') && !def[field].includes('w')));
        if (def._methods) methods.push.apply(methods,def._methods);
        if (manifest) {
            const signal=manifest[s[0]]; assert(signal && signal!=='*');
            assert.deepStrictEqual(signal.methods,def._methods);
            for(const f of Object.keys(s[2])) assert.equal(signal.attributes[f],def[f]);
        }
    });
    assert.deepStrictEqual(methods.sort(),['changePerspective','hmiSelectCamera','hmiSelectCameraMode','parkmenuRequestedByUser']);
    if (manifest) {
        const cfg = require(path.join(dir,'kit/app-spec.json'));
        assert.deepStrictEqual(cfg.screens[0].buttons,spec.screens[0].buttons);
        assert(!require(path.join(dir,'../package.json')).mguAppStartType);
    }
});
test('a fast last rotation cannot save an earlier direction',()=>{
    const f=fixture(); f.c.press('LEARN'); f.set('state',free(10)); f.c.tick();
    f.advance(900); f.c.tick(); f.set('state',free(77)); f.c.tick(); f.set('state',off);
    assert.strictEqual(f.c.target.byte,null);
});
test('packaged entry point, native overlay, Stop all and shutdown',async()=>{
    const handlers={}, clicks={}, sub=[], calls=[];
    let impl, overlay, stop, panic, touch, render, visible=true;
    const main=fs.readFileSync(path.join(dir,dir===src?'main.js':'app.js'),'utf8');
    const loader=name=>name==='./kit/mgu' ? {run:i=>{impl=i;}} : name === 'net' ? require('net') : require(path.resolve(dir,name));
    require('vm').runInNewContext(main,{require:loader,process:process,setInterval:setInterval,clearInterval:clearInterval});
    const ctx={spec:spec, app:{on:(name,fn)=>{if(name==='shutdown') stop=fn;}},
        log:{info:()=>{},warn:()=>{}},onPanic:fn=>{panic=fn;},onTap:fn=>{touch=fn;},
        ui:{onClick:(name,fn)=>{clicks[name]=fn;},onVisible:fn=>{overlay=fn;},hasFocus:()=>true,
            isVisible:()=>visible,enabled:()=>{},text:()=>{},image:()=>{}},
        loop:(name,hz,fn)=>{render=fn;return {kick:()=>{}};},
        signals:{watch:async(iface,id,table)=>{
            assert.equal(id,'1');Object.assign(handlers,table);
            const s={available:true,proxy:{callMethod:(name,args)=>{calls.push({name,args});return Promise.resolve();}},
                shutdown:()=>{s.down=true;}};sub.push(s);return s;
        },call:(p,m,a,t)=>p.callMethod(m,a,t)}};
    await impl.start(ctx);await flush();
    try {
        assert.equal(sub.length,6);assert.equal(Object.keys(clicks).length,8);
        if (dir!==src) {
            const Canvas=require(path.join(dir,'kit/canvas')).Canvas;
            ctx.canvas=(w,h)=>new Canvas(w,h);render();
        }
        handlers.statusGearboxDrive({statusActualStageDrive:'P'});
        handlers.statusCarSpeed2(0);clicks.OPEN();assert.equal(calls.length,0);
        handlers.statusCarSpeed2({speedVehicleCentreOfGravity:0});
        touch(463,211);clicks.ARM();visible=false;overlay('MAIN',false);
        handlers.CurrentState(free(22));handlers.selectedCameraMode(3);
        await new Promise(r=>setTimeout(r,230));
        assert.equal(calls.length,1);assert.equal(calls[0].args.cameraSelection,'FREE_CAMERA_3');
        handlers.CurrentState(off);
        await new Promise(r=>setTimeout(r,160));assert(sub.every(s=>s.down));
        visible=true;overlay('MAIN',true);await flush();assert.equal(sub.length,12);
        handlers.statusCarSpeed2({speedVehicleCentreOfGravity:0});handlers.DataPowerTrain2({statusGearSelectionDrive:3});
        clicks.ARM();panic(true);handlers.CurrentState(on);await flush();
        assert(sub.every(s=>s.down));assert.equal(calls.length,1);
        panic(false);await flush();
    } finally {stop();}
    assert(sub.every(s=>s.down));
});
(async()=>{
    for(const t of tests) {await t.run(); console.log('PASS '+t.name);}
    console.log(tests.length+' checks passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
