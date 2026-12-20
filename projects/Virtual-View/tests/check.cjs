'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const src = path.resolve(__dirname,'../apps/virtual_view');
const dir = process.argv[2] ? path.resolve(process.argv[2]) : src;
const {Controller} = require(path.join(dir,'model'));
const {sources,attach} = require(path.join(dir,'vehicle'));
const {hit} = require(path.join(dir,'view'));
const spec = require(path.join(src,'app.json'));
const flush = () => new Promise(resolve=>setImmediate(resolve));
const off = {application:'OFF',mode:0,perspective:0};
const on = {application:'TOPREARVIEW',mode:'AUTOMATIC_CAMERA',perspective:1};
const free = perspective => ({application:1,mode:2,perspective});
const app = {visibleContext:123}, park = {visibleContext:20251};
const tests = [];
function test(name, run) { tests.push({name,run}); }

function fixture() {
    const calls = [], offline = {};
    let time = 0;
    const io = {
        online:k=>!offline[k], now:()=>time, focused:()=>true, log:()=>{},
        async call(channel,method,args,allowed) {
            assert(allowed());
            calls.push({channel,method,args});
            return io.reply;
        }
    };
    const c = new Controller(io);
    const set = (k,v) => {
        const channel = Object.keys(sources).find(n=>Object.values(sources[n][2]).some(p=>p[0]===k));
        assert(channel);
        c.update(channel,k,v);
    };
    const sample = (state,context) => {
        set('speed',0); set('stage','P'); set('context',context); set('state',state);
    };
    sample(off,app);
    return {c,io,calls,set,offline,sample,advance:ms=>{time+=ms;}};
}
test('all eight choices use the center screen then a zero-based XView perspective',async()=>{
    for (let n=1;n<=8;n++) {
        const f=fixture(), c=f.c;
        f.offline.assist=true;
        c.press('VIEW'+n); await flush();
        assert.deepStrictEqual(f.calls[0],{channel:'launcher',method:'requestGraphicalContext',
            args:{initiator:'A4A',context:{visibleContext:20251,focusIndex:0,listIndex:0}}});
        c.tick(); assert.equal(f.calls.length,1);
        f.io.focused=()=>false;
        f.set('context',park); c.tick(); assert.equal(f.calls.length,1);
        f.set('state',off); c.tick(); await flush();
        assert.deepStrictEqual(f.calls[1],{channel:'xview',method:'changePerspective',
            args:{xView3DState:{application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:n-1}}});
        f.set('das','VIDEO_ACTIVE'); f.set('context',park); f.set('state',free((n+1)%8));
        c.tick(); assert(c.job);
        f.set('state',free(n-1)); f.set('video',1); c.tick(); assert(c.job);
        f.set('video',2); c.tick(); assert(!c.job);assert(c.message.includes('video active'));
        assert.equal(f.calls.length,2);
    }
});
test('BMW activation can take over without a second launch',async()=>{
    const f=fixture();
    f.c.press('VIEW5'); await flush();
    assert.deepStrictEqual(f.calls[0],{channel:'assist',method:'assistSelectCameraMode',
        args:{cameraMode:'FREE_CAMERA',activationPointReached:false}});
    f.sample({application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:4},park);
    f.set('video',2); f.c.tick();
    assert(!f.c.job);assert.equal(f.calls.length,1);
});
test('silent menu falls back once and times out without claiming a picture',async()=>{
    const f=fixture(); f.c.press('VIEW1'); await flush();
    for(let i=0;i<11;i++) {
        f.advance(1000); f.sample(off,app); f.c.tick();await flush();
    }
    assert.deepStrictEqual(f.calls.map(x=>x.channel),['assist','launcher']);
    assert(!f.c.job);assert(/unavailable/.test(f.c.message));
});
test('changing an active view does not close or relaunch it',async()=>{
    const f=fixture(); f.sample(free(7),park); f.c.press('VIEW2'); f.c.press('VIEW3');
    f.set('state',free(7));f.c.tick();await flush();
    assert.equal(f.calls.length,1);assert.equal(f.calls[0].args.xView3DState.perspective,1);
    f.set('state',free(1)); f.set('context',park); f.c.tick();assert(f.c.job);
    for(let i=0;i<5;i++) { f.advance(1000);f.sample(free(1),park);f.c.tick(); }
    assert(/unconfirmed/.test(f.c.message));assert.equal(f.calls.length,1);
});
test('a driver changing an already matched angle keeps control',()=>{
    const f=fixture();
    f.sample(free(4),park); f.c.press('VIEW5');
    f.set('state',free(4)); f.c.tick(); assert(f.c.job);
    f.set('state',free(3)); f.c.tick(); assert(!f.c.job); assert(!f.calls.length);
});
test('manual parking button works if both launch providers are missing',async()=>{
    const f=fixture();f.offline.launcher=f.offline.assist=true;
    f.c.press('VIEW8');assert(/button/.test(f.c.message));
    f.io.focused=()=>false; f.sample(on,park);f.c.tick();await flush();
    assert.equal(f.calls[0].args.xView3DState.perspective,7);
    f.set('context',app);assert(!f.c.job);
    f.sample(on,park);f.c.tick();assert.equal(f.calls.length,1);
});
test('iDrive refusal, cancellation, closure and other camera owners stop work',async()=>{
    const f=fixture(); f.io.reply={errorCode:'NOT_ALLOWED'}; f.offline.assist=true;
    f.c.press('VIEW3');await flush();assert(!f.c.job);assert(/declined/.test(f.c.message));
    f.c.press('VIEW1');f.c.press('CANCEL');await flush(); assert(/cancelled/.test(f.c.message));
    f.sample(on,park);f.c.press('VIEW4');f.set('state',off);assert(!f.c.job);
    for (const s of [{application:'DR_ACTIVE'}, {application:60}, {application:1,mode:8}, null]) {
        f.set('state',s);f.c.press('VIEW2');assert(!f.c.job);
    }
    assert.equal(f.calls.length,2);
});
test('park, speed, camera, display and freshness gates apply throughout',()=>{
    for (const [k,v] of [['gear',4],['stage','D'],['gear',1],['speed',1],['speed',65535],
        ['speed',null],['degraded','CAMERA_DEGRADED'],['context',{}]]) {
        const f=fixture(); f.set(k,v);f.c.press('VIEW1');assert(!f.c.job);assert(!f.calls.length);
        const g=fixture();g.c.press('VIEW7');g.set(k,v);assert(!g.c.job);
    }
    const f=fixture(); f.io.focused=()=>false; f.c.press('VIEW2');assert(!f.c.job);
    f.io.focused=()=>true; f.set('gear',3);f.set('stage',1);f.c.press('VIEW3');assert(f.c.job);
    f.advance(1601); f.set('speed',0);assert(!f.c.job);
    f.sample(on,park);f.offline.gear=true; f.c.press('VIEW3');assert(!f.c.job);
});
test('the native call queue cannot dispatch after movement, closing or shutdown',async()=>{
    for(const cancel of ['move','close','timeout','shutdown']) {
        let run, count=0;
        const f=fixture();
        const car=attach({log:{warn:()=>{}},signals:{
            watch:async()=>({available:true,proxy:{callMethod(){count++;}},shutdown(){}}),
            call:(p,m,a,t)=>new Promise((ok,bad)=>{run=()=>{try{ok(p.callMethod(m,a,t));}catch(e){bad(e);}};})
        }},()=>{});
        car.start();await flush();f.io.call=car.call;f.sample(on,park);
        f.c.press('VIEW2');f.set('state',on);f.c.tick();
        if(cancel==='move') f.set('speed',23);
        if(cancel==='close') f.set('context',app);
        if(cancel==='timeout') f.advance(12000);
        if(cancel==='shutdown') car.stop();
        run();await flush();assert.equal(count,0);car.stop();
    }
});
test('manifest uses the correct instances and only the three specified calls',()=>{
    const manifest = dir===src ? null : require(path.join(dir,'../manifest.json')).proxies;
    const methods=[];
    for(const [iface,,fields,instance] of Object.values(sources)) {
        const def=spec.signals[iface];
        assert.equal(def._instances||'1',instance||'1');
        methods.push(...(def._methods||[]));
        for(const k of Object.keys(fields)) assert(['rs','s'].includes(def[k]));
        if(manifest) {
            const m=manifest[iface];
            assert.equal(m.instances,instance||'1');assert.deepStrictEqual(m.methods,def._methods);
            for(const k of Object.keys(fields)) assert.equal(m.attributes[k],def[k]);
        }
    }
    assert.deepStrictEqual(methods.sort(),['assistSelectCameraMode','changePerspective','requestGraphicalContext']);
    if(manifest) {
        assert.deepStrictEqual(require(path.join(dir,'../package.json')).requires,{});
        assert.deepStrictEqual(require(path.join(dir,'kit/app-spec.json')).screens[0].buttons,spec.screens[0].buttons);
    }
});
test('touch targets, controller buttons, hidden overlay, Stop all and shutdown',async()=>{
    for(let i=0;i<8;i++) assert.equal(hit(500+i%4*262,120+Math.floor(i/4)*148,false),'VIEW'+(i+1));
    assert.equal(hit(740,120,false),null);assert.equal(hit(1350,430,true),'CANCEL');
    const handlers={},clicks={},calls=[],subs=[];
    let impl,visible=true,overlay,stop,panic,touch,render,timer;
    const main=fs.readFileSync(path.join(dir,dir===src?'main.js':'app.js'),'utf8');
    const loader=n=>n==='./kit/mgu'?{run:i=>{impl=i;}}:require(path.resolve(dir,n));
    require('vm').runInNewContext(main,{require:loader,process,setInterval:fn=>{timer=fn;},clearInterval:()=>{}});
    const ctx={spec,app:{on:(n,fn)=>{if(n==='shutdown')stop=fn;}},log:{info(){},warn(){}},
        onPanic:fn=>{panic=fn;},onTap:fn=>{touch=fn;},
        ui:{onClick:(n,fn)=>{clicks[n]=fn;},onVisible:fn=>{overlay=fn;},hasFocus:()=>visible,
            isVisible:()=>visible,enabled(){},text(){},image(){}},
        loop:(n,hz,fn)=>{render=fn;return {kick(){}};},
        signals:{watch:async(iface,id,table)=>{
            assert.equal(id,spec.signals[iface]._instances||'1');Object.assign(handlers,table);
            const s={available:true,proxy:{callMethod:(name,args)=>{calls.push({name,args});}},
                shutdown:()=>{s.down=true;}};subs.push(s);return s;
        },call:(p,m,a,t)=>p.callMethod(m,a,t)}};
    await impl.start(ctx);await flush();
    assert.equal(subs.length,8);assert.equal(Object.keys(clicks).length,8);
    if(dir!==src) {
        const {Canvas}=require(path.join(dir,'kit/canvas'));
        ctx.canvas=(w,h)=>new Canvas(w,h);render();
    }
    function ready(){
        handlers.statusCarSpeed2({speedVehicleCentreOfGravity:0});
        handlers.DataPowerTrain2({statusGearSelectionDrive:3});
        handlers.currentGraphicalContext(app);handlers.CurrentState(on);
    }
    clicks.VIEW1(); assert(!calls.length);
    ready();if(ctx.canvas)render();touch(775,280);await flush();
    assert.equal(calls[0].name,'requestGraphicalContext');
    if(ctx.canvas)render();visible=false;overlay('MAIN',false);
    handlers.currentGraphicalContext(park);handlers.CurrentState(on);timer();await flush();
    assert.equal(calls[1].args.xView3DState.perspective,5);
    handlers.CurrentState(free(5));handlers.currentGraphicalContext(park);handlers.dasVideoState(2);timer();
    assert(subs.every(s=>s.down));
    visible=true;overlay('MAIN',true);await flush();ready();if(ctx.canvas)render();
    clicks.VIEW8();await flush();assert.equal(calls.length,3);panic(true);timer();
    assert(subs.every(s=>s.down));panic(false);await flush();stop();assert(subs.every(s=>s.down));
});
(async()=>{
    for(const t of tests) {await t.run();console.log('PASS '+t.name);}
})().catch(e=>{console.error(e);process.exitCode=1;});
