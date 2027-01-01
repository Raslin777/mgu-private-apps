'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const src = path.resolve(__dirname,'../apps/virtual_view');
const dir = process.argv[2] ? path.resolve(process.argv[2]) : src;
const {Controller} = require(path.join(dir,'model'));
const {sources,attach} = require(path.join(dir,'vehicle'));
const {hit,snapshot} = require(path.join(dir,'view'));
const spec = require(path.join(src,'app.json'));
const flush = () => new Promise(resolve=>setImmediate(resolve));
const off = {application:'OFF',mode:0,perspective:0};
const free = perspective => ({application:1,mode:2,perspective});
const tests = [];
function test(name, run) { tests.push({name,run}); }

function fixture(stage='D') {
    const calls=[];
    let time=0;
    const io={
        now:()=>time,focused:()=>true,online:()=>true,log(){},clear(){},
        open(frame,fail) {
            io.frame=frame;io.fail=fail;
            return {close(){io.closed=true;}};
        },
        async call(channel,method,args,allow) {
            assert.equal(channel,'camera');
            assert(allow());calls.push([method,args]);
            if(method==='clientAttach') return io.pending || {cookie:37};
        }
    };
    const c=new Controller(io);
    const set=(key,v)=>c.update('camera',key,v);
    set('stage',stage);set('speed',0);set('status','CAMERA_INACTIVE');set('state',off);
    return {c,io,calls,set,advance:ms=>{time+=ms;}};
}
const image=()=>({seq:1,w:1,h:1,data:Buffer.from([31,99,234,255])});
async function start(f,i) {
    const {c,io,calls,set,advance}=f;
    c.press('VIEW'+(i+1));await flush();
    assert.deepStrictEqual(calls,[['clientAttach',{type:'CLIENT_INDIRECT'}],
        ['changeState',{cookie:37,desiredState:{application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:i}}]]);
    set('status',1);set('state',free(i));assert(!io.frame);
    set('status','CAMERA_READY');assert(!io.frame);
    advance(310);c.tick();assert(!io.frame);
    set('state',free(i));assert(io.frame);
    io.frame(image());assert(c.pic);
}
test('eight presets, in-app switching and release in P, N and D',async()=>{
    for(let i=0;i<8;i++) {
        const f=fixture(['P','N','D'][i%3]);
        const {c,io,calls,set,advance}=f;
        await start(f,i);
        const old=c.pic, next=(i+1)%8;
        c.press('VIEW'+(next+1));await flush();
        assert(!c.pic && old.data.every(x=>!x));io.frame(image());assert(!c.pic);
        assert.equal(calls[2][1].cookie,37);assert.equal(calls[2][1].desiredState.perspective,next);
        set('state',free(254));io.frame(image());assert(c.job && !c.pic);
        set('state',free(next));set('speed',0);advance(400);io.frame(image());assert(!c.pic);
        set('state',free(next));io.frame(image());assert(!c.pic);
        io.frame(image());assert(c.pic);
        c.press('VIEW'+(next+1));await flush();
        assert(io.closed && !c.job && !c.pic);
        assert.deepStrictEqual(calls.slice(3),[['clientDetach',{cookie:37}]]);
        assert.equal(hit(1030+i%4*142,144+Math.floor(i/4)*100,true),'VIEW'+(i+1));
    }
});
test('View 02 waits for startup and the exact angle even with reports before the method reply',async()=>{
    const f=fixture('P'), {c,set,io,advance,calls}=f;
    let reply;
    const call=io.call;
    io.call=async(...args)=>{
        const result=await call(...args);
        if(args[1]==='changeState') return new Promise(r=>{reply=r;});
        return result;
    };
    set('status',2);c.press('VIEW2');await flush();
    set('status',1);
    set('state',{application:'SIGNAL_UNFILLED',mode:'SIGNAL_UNFILLED',perspective:255});
    set('state',{application:'TOPREARVIEW',mode:'AUTOMATIC_CAMERA',perspective:0});
    assert(c.job && !io.frame);
    reply();await flush();
    set('status',2);
    for(const p of [253,0,254,12,1,253,1]) {
        advance(150);set('speed',0);set('state',free(p));
        assert(c.job && !io.frame && !c.pic);
    }
    advance(299);set('state',free(1));assert(!io.frame);
    advance(51);set('state',free(1));assert(io.frame);io.frame(image());assert(c.pic);
    assert.equal(calls[1][1].desiredState.perspective,1);
    assert.deepStrictEqual(calls.map(a=>a[0]),['clientAttach','changeState']);
    c.press('CANCEL');await flush();assert(!snapshot(c).lastResponse);
});
test('wrong angles and startup modes never open a feed or extend the deadline',async()=>{
    for(const bad of [free(7),free(253),free(255),{application:1,mode:0,perspective:0},
        {application:1,mode:'FIXED_CAMERA',perspective:1},{application:1,mode:3,perspective:0}]) {
        const {c,set,io,advance,calls}=fixture();
        c.press('VIEW1');await flush();
        set('status',2);set('state',free(0));
        for(let i=0;i<25;i++){
            advance(400);set('state',bad);set('speed',0);set('stage','D');set('status',2);
            assert(!io.frame && !c.pic);
        }
        await flush();assert(!c.job);
        assert.equal(c.message,'Selected 3D angle not confirmed');
        assert.deepStrictEqual(calls.map(a=>a[0]),['clientAttach','changeState','clientDetach']);
        set('state',off);set('status',0);
        const snap=snapshot(c);
        assert.equal(snap.camera,'Camera idle');
        assert.equal(snap.lastResponse,'ICAM2 1 / '+(bad.mode==='FIXED_CAMERA'?1:bad.mode)+' / '+bad.perspective+'   Ready');
        c.press('VIEW2');assert(!snapshot(c).lastResponse);c.stop();await flush();
    }
});
test('intermediate states never replace live 3D or survive an interrupted selection',async()=>{
    for(const state of [free(253),free(0),{application:1,mode:0,perspective:1}]) {
        const f=fixture();await start(f,1);
        f.set('state',state);
        assert(f.io.closed && !f.c.pic && !f.c.job);
    }
    for(const stop of [f=>f.c.press('CANCEL'),f=>f.set('stage','R'),f=>f.set('status',3),
        f=>f.set('state',{application:52,mode:50,perspective:7}),f=>f.advance(701)]) {
        const f=fixture();f.c.press('VIEW2');await flush();
        f.set('status',2);f.set('state',free(253));assert(f.c.job);
        stop(f);f.c.tick();await flush();
        assert(!f.c.job && !f.io.frame && !f.c.pic);
        assert.equal(f.calls[2][0],'clientDetach');
    }
});
test('unexpected camera, gesture, recorder and grid cancel immediately',async()=>{
    for(const bad of [free(99),free(9),{application:1,mode:8,perspective:0},
        {application:1,mode:50,perspective:0},{application:2,mode:5,perspective:0},
        {application:51,mode:50,perspective:7},{application:3,mode:11,perspective:0}]) {
        const f=fixture();f.c.press('VIEW1');await flush();
        f.set('status',2);f.set('state',free(0));f.advance(400);f.set('state',bad);
        assert(!f.c.job && !f.io.frame && !f.c.pic);
        assert.equal(f.calls[2][0],'clientDetach');
    }
});
test('camera flight invalidates first match, continued flight ends a live view',async()=>{
    const f=fixture();f.c.press('VIEW2');await flush();
    f.set('status',2);f.set('state',free(1));f.advance(350);f.set('state',free(254));
    f.set('state',free(1));assert(!f.io.frame);f.set('speed',80);f.advance(350);f.set('state',free(1));
    f.io.frame(image());assert(f.c.pic);
    f.set('state',free(254));assert(!f.c.job && !f.c.pic && f.io.closed);
});
test('Drive has no speed cutoff, changes angles and honors camera withdrawal',async()=>{
    for (const speed of [1,64,319,320,640,2240,3200,6400,8320,12800,65533]) {
        const f=fixture('D');
        f.set('speed',speed);
        await start(f,3);
        f.set('speed',0);f.set('gear','_1');f.set('speed',250);f.set('gear','_2');
        assert(f.c.pic && f.c.job);
        f.c.press('VIEW7');await flush();
        f.set('state',free(6));f.advance(350);f.set('speed',speed);f.set('state',free(6));
        f.io.frame(image());f.io.frame(image());assert(f.c.pic);
        f.set('speed',6400);assert(f.c.pic && f.c.job);
        f.set('status','CAMERA_INHIBITED');assert(!f.c.pic && !f.c.job && f.io.closed);
        f.set('speed',20);await flush();assert(!f.c.job);
        assert.deepStrictEqual(f.calls.map(x=>x[0]),['clientAttach','changeState','changeState','clientDetach']);
    }
});
test('one continuous hour, switch after 30 minutes, close once and clear the last image',async()=>{
    const f=fixture(), {c,io,calls,set,advance}=f;
    await start(f,1);
    const session=c.job, feed=c.job.feed;
    assert(!Object.prototype.hasOwnProperty.call(snapshot(c),'seconds'));
    let target=1;
    for(let t=0;t<3600000;t+=200) {
        advance(200);
        set('speed',t%20000 ? 3200 : 0);
        set('stage','D');set('status',2);
        if(t===1800000) {
            target=7;
            c.press('VIEW8');await flush();
            assert(!c.pic);
        }
        set('state',free(target));
        io.frame(image());c.tick();
        assert.strictEqual(c.job,session);
        assert.strictEqual(c.job.feed,feed);
        if(t<1800000 || t>=1800600) assert(c.pic);
    }
    const last=c.pic;
    assert.equal(c.selection,8);
    c.press('CANCEL');await flush();c.stop();
    assert(io.closed && !c.job && !c.pic && last.data.every(x=>!x));
    assert.deepStrictEqual(calls.map(x=>x[0]),['clientAttach','changeState','changeState','clientDetach']);
});
test('non-Drive movement, invalid readings, and stale speed cannot show a frame',async()=>{
    for(const gear of ['P','N','R']) {
        const f=fixture(gear);f.set('speed',1);f.c.press('VIEW2');assert(!f.calls.length);
    }
    for(const speed of [65534,65535,-1,NaN,0.5,'10',null,undefined]) {
        const f=fixture('D');f.set('speed',speed);f.c.press('VIEW2');assert(!f.calls.length);
    }
    const f=fixture();await start(f,1);
    f.set('speed',120);f.advance(701);f.io.frame(image());
    assert(!f.c.job && !f.c.pic && f.io.closed);
});
test('invalid speed while attaching releases late cookie without a view request',async()=>{
    const f=fixture();let resolve;
    f.io.pending=new Promise(r=>{resolve=r;});
    f.set('speed',128);f.c.press('VIEW1');f.set('speed',65535);resolve(15);await flush();
    assert.deepStrictEqual(f.calls.slice(1),[['clientDetach',{cookie:15}]]);
    assert(!f.c.releasing && !f.c.job && !f.io.frame);
});
test('ready service and recorder standby can request 3D without displaying the standby feed',async()=>{
    for (const [state,status] of [
        [off,2],
        [{application:'DR_STANDBY',mode:'MODE_MOSAIK',perspective:7},'CAMERA_READY'],
        [{application:50,mode:50,perspective:7},0],
        [{application:{name:'DR_STANDBY',value:50},mode:{value:'50'},perspective:'7'},{name:'CAMERA_READY',value:2}]
    ]) {
        const f=fixture('P'),{c,set,io,advance,calls}=f;
        set('state',state);set('status',status);
        assert.equal(c.block(),'');
        assert.equal(snapshot(c).camera,state===off?'Camera idle':'Drive Recorder on standby');
        c.press('VIEW8');await flush();
        assert.deepStrictEqual(calls,[['clientAttach',{type:'CLIENT_INDIRECT'}],
            ['changeState',{cookie:37,desiredState:{application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:7}}]]);
        set('status',1);advance(350);set('state',state);set('status',{value:2});
        assert(c.job && !io.frame && !c.pic);
        const target={application:{name:'TOPREARVIEW'},mode:{name:'FREE_CAMERA',value:2},perspective:'7'};
        set('state',target);advance(310);assert(!io.frame);
        set('state',target);assert(io.frame);io.frame(image());assert(c.pic);
        set('state',{application:50,mode:50,perspective:7});await flush();
        assert(!c.job && !c.pic && io.closed);
        assert.deepStrictEqual(calls.slice(2),[['clientDetach',{cookie:37}]]);
    }
});
test('active, invalid and inhibited states stay blocked and have specific messages',()=>{
    const reasons=new Set();
    for (const app of [1,2,3,20,51,52,60,255,99]) {
        const {set,c,calls}=fixture();
        set('status',2);set('state',{application:app,mode:50,perspective:7});
        assert(snapshot(c).camera.includes('ICAM2 '+app+' / 50 / 7'));
        assert(c.block());reasons.add(c.block());c.press('VIEW3');assert(!calls.length);
    }
    assert.equal(reasons.size,9);
    for(const [state,status] of [
        [off,1],[off,4],[off,{name:'CAMERA_READY',value:3}],
        [{application:50,mode:50,perspective:7},'CAMERA_INHIBITED'],
        [{application:50,mode:2,perspective:7},2],[{application:50,mode:50,perspective:255},2],
        [{application:{name:'OFF',value:52}},0],[{application:''},0],[{},0]
    ]) {
        const {set,c,calls}=fixture();
        set('state',state);set('status',status);
        assert(c.block());c.press('VIEW3');assert(!calls.length);
    }
});
test('standby never counts as 3D and a competing recorder cancels pending requests',async()=>{
    for(const phase of ['attach','opening','timeout']) {
        const {c,set,advance,calls,io}=fixture();
        let done;
        if(phase==='attach') io.pending=new Promise(r=>{done=r;});
        const standby={application:50,mode:50,perspective:7};
        set('state',standby);set('status',2);c.press('VIEW8');await flush();
        if(phase==='timeout') {
            for(let i=0;i<21;i++) {
                advance(500);set('speed',0);set('stage','D');set('state',standby);set('status',2);
            }
            assert.equal(c.message,'Camera did not respond');
        } else set('state',{application:'DR_ACTIVE',mode:50,perspective:7});
        if(done) done(37);
        await flush();
        assert(!c.job && !c.pic && !io.frame);
        assert.deepStrictEqual(calls.map(x=>x[0]),phase==='attach'?['clientAttach','clientDetach']:
            ['clientAttach','changeState','clientDetach']);
    }
});
test('busy, inhibited, bad selector, stale and missing data block entry',()=>{
    for(const [k,v] of [['state',free(1)],['state',{application:'DR_STANDBY'}],['status',3],
        ['status',1],['speed',undefined],['gear',2],['stage','R'],['stage',null],['stage',99],['speed',null]]) {
        const f=fixture();f.set(k,v);f.c.press('VIEW1');assert(!f.calls.length);
    }
    const f=fixture();f.advance(1601);f.c.press('VIEW1');assert(!f.calls.length);
});
test('loss of video, camera priority, focus or vehicle eligibility closes exactly once',async()=>{
    for(const end of [
        f=>f.set('speed',null),f=>f.set('stage','P'),f=>f.set('gear','R'),
        f=>f.set('state',free(3)),f=>f.set('state',off),f=>f.set('status',3),
        f=>f.io.fail('Camera lost'),f=>f.advance(901),f=>{f.io.focused=()=>false;},
        f=>{f.io.online=()=>false;},f=>f.c.stop()
    ]) {
        const f=fixture();await start(f,2);end(f);f.c.tick();f.io.frame(image());f.c.stop();await flush();
        assert(f.io.closed && !f.c.pic && !f.c.job && !f.c.releasing);
        assert.deepStrictEqual(f.calls.slice(2),[['clientDetach',{cookie:37}]]);
    }
});
test('late attach only releases, expired selection cannot change camera',async()=>{
    let resolve;
    const f=fixture();f.io.pending=new Promise(r=>{resolve=r;});
    f.c.press('VIEW1');f.c.stop();resolve(42);await flush();
    assert.deepStrictEqual(f.calls.slice(1),[['clientDetach',{cookie:42}]]);
    assert(!f.c.releasing);
    const g=fixture();
    g.c.press('VIEW7');await flush();g.advance(1700);g.set('status',2);
    assert(!g.c.job && !g.io.frame);
});
test('recheck eligibility inside the native queue',async()=>{
    let run;
    const f=fixture(), calls=[];
    const car=attach({log:{warn(){}},signals:{
        watch:async()=>({available:true,proxy:{callMethod(m){calls.push(m);return 11;}},shutdown(){}}),
        call:(p,m,a,t)=>new Promise((ok,bad)=>{run=()=>{try{ok(p.callMethod(m,a,t));}catch(e){bad(e);}};})
    }},()=>{});
    car.start();await flush();f.io.call=car.call;f.c.press('VIEW2');run();await flush();
    const change=run;f.set('speed',65535);change();await flush();run();await flush();
    assert.deepStrictEqual(calls,['clientAttach','clientDetach']);car.stop();
});
test('socket errors, fragmented startup progress, receiver faults and frames stay distinct',()=>{
    const {Reader,socketFailure}=require(path.join(dir,'feed'));
    for(const code of ['ENOENT','EACCES','ECONNREFUSED','ECONNRESET','EPIPE','EOF'])
        assert(socketFailure(code,'Receiver startup').includes(code));
    const progress=[],frames=[],reader=new Reader(pic=>frames.push(pic),stage=>progress.push(stage));
    const header=seq=>{const b=Buffer.alloc(12);b.writeUInt32BE(0x56563501,0);b.writeUInt32BE(seq,8);return b;};
    const data=Buffer.concat([100,101,102,103].map(header).concat(Buffer.from('5656350100010001000000011f63eaff','hex')));
    for(let i=0;i<data.length;i+=7)reader.push(data.slice(i,i+7));
    assert.deepStrictEqual(progress,['Starting decoder','Joining camera stream','Waiting for camera packets','Decoding first picture']);
    assert.deepStrictEqual(frames,[image()]);
    assert.throws(()=>reader.push(header(10)),/cannot read app registration/);
    assert.throws(()=>new Reader(()=>{}).push(header(12)),/subscription failed/);
    assert.throws(()=>new Reader(()=>{}).push(header(13)),/no complete picture/);
    assert.throws(()=>new Reader(()=>{}).push(header(14)),/Incomplete camera packets/);
    assert.throws(()=>new Reader(()=>{}).push(header(15)),/independent picture/);
    assert.throws(()=>new Reader(()=>{}).push(header(16)),/stream headers/);
    assert.throws(()=>new Reader(()=>{}).push(header(17)),/Another Virtual View session/);
});
test('decoder note, reused picture buffers and a request right after each picture',()=>{
    const {Reader}=require(path.join(dir,'feed'));
    const head=(w,h,seq)=>{const b=Buffer.alloc(12);b.writeUInt32BE(0x56563501,0);b.writeUInt16BE(w,4);b.writeUInt16BE(h,6);b.writeUInt32BE(seq>>>0,8);return b;};
    const list=[],reader=new Reader(p=>list.push(p),()=>{});
    const why=(step,status)=>((step<<8|status)*0x100000);
    for(const [step,status] of [[9,2],[7,17],[15,255]]) reader.push(Buffer.concat([head(2,1,why(step,status)+7),Buffer.alloc(8)]));
    assert.deepStrictEqual(list.map(p=>p.note),['Intel: damaged picture 2','Intel: decode 17','Intel: unknown 255']);
    assert(list.every(p=>p.seq===7));list.length=0;
    for(let i=1;i<=6;i++) reader.push(Buffer.concat([head(2,1,i),Buffer.alloc(8,i)]));
    assert.deepStrictEqual(list.map(p=>p.seq),[1,2,3,4,5,6]);
    assert.equal(new Set(list.map(p=>p.data)).size,3);
    for(let i=1;i<6;i++) assert.notStrictEqual(list[i].data,list[i-1].data);
    socketsTest(({link,sockets,tick,hello})=>{
        tick(0);
        const s=sockets[0];s.emit('connect');s.emit('data',hello);
        const got=[],errors=[];link.open(p=>got.push(p),e=>errors.push(e),()=>{});
        for(const v of [100,101,102,103,105]) s.emit('data',head(0,0,v));
        const later=[],original=global.setTimeout;
        global.setTimeout=(run,ms)=>{later.push([run,ms]);return original(()=>{},0);};
        try {s.emit('data',Buffer.concat([head(2,1,why(9,2)+1),Buffer.alloc(8,1)]));} finally {global.setTimeout=original;}
        assert.equal(got[0].decoder,'OpenH264');assert.equal(got[0].note,'Intel: damaged picture 2');
        assert.equal(later.length,1);assert.equal(later[0][1],0);
        later[0][0]();assert.deepStrictEqual(s.writes,['H','V','N']);
        // The picture number starts again after about ten hours.
        const push=seq=>{s.emit('data',Buffer.concat([head(2,1,seq),Buffer.alloc(8,1)]));};
        global.setTimeout=run=>{run();return original(()=>{},0);};
        try {for(const seq of [0x7ffff,0xffffe,0xfffff,1,2]) push(seq);} finally {global.setTimeout=original;}
        assert.equal(got.length,6);assert(!s.dead && !errors.length);
        push(2);assert(s.dead);assert.equal(got.length,6);assert.deepStrictEqual(errors,['Camera stream interrupted']);
    });
});
function socketsTest(run) {
    const net=require('net'), {EventEmitter}=require('events'), feed=require(path.join(dir,'feed'));
    const original=net.createConnection, stat=fs.lstatSync, sockets=[];
    let time=0;
    const link=feed.createLink(()=>time);
    try {
        net.createConnection=path=>{
            const s=new EventEmitter();
            s.path=path;s.writes=[];
            s.destroy=()=>{s.dead=true;s.emit('close');};
            s.write=b=>s.writes.push(b);
            sockets.push(s);
            return s;
        };
        fs.lstatSync=()=>({isSocket:()=>true,isDirectory:()=>true,uid:0,mode:0o750});
        const tick=ms=>{time+=ms;link.tick();};
        const hello=Buffer.from('56563501000000000000006a','hex');
        run({link,sockets,tick,hello});
    } finally {
        link.close();
        net.createConnection=original;fs.lstatSync=stat;
    }
}
test('standby survives missing sockets, stalls and repeated failures past the old deadline',()=>socketsTest(({link,sockets,tick,hello})=>{
    tick(0);
    sockets[0].emit('error',{code:'ENOENT'});
    assert.deepStrictEqual(sockets.map(s=>s.path),['/dev/shm/virtual-view-feed/ctl.sock','/run/virtual-view-feed/ctl.sock']);
    sockets[1].emit('error',{code:'ENOENT'});
    assert(link.issue().includes('ENOENT'));
    tick(2999);assert.equal(sockets.length,2);
    tick(1);tick(1200);assert(sockets[2].dead && link.issue().includes('ETIMEDOUT'));
    sockets[2].emit('connect');assert.deepStrictEqual(sockets[2].writes,[]);
    tick(1800);
    for(let n=3;n<15;n++) {
        sockets[n].emit('error',{code:'ECONNREFUSED'});
        assert(link.issue().includes('ECONNREFUSED'));tick(3000);
    }
    const s=sockets[15];s.emit('connect');assert.deepStrictEqual(s.writes,['H']);
    s.emit('data',hello.slice(0,6));assert(link.issue());
    s.emit('data',hello.slice(6));assert(!link.issue());
    tick(10000);assert.deepStrictEqual(s.writes,['H','H']);
    tick(4500);assert(s.dead && link.issue().includes('heartbeat timeout (ETIMEDOUT)'));
    tick(3000);assert.equal(sockets.length,17);
    link.close();sockets[16].emit('connect');tick(99999);
    assert(sockets.every(s=>s.dead));assert.equal(sockets.length,17);
}));
test('idle hello never requests video, sessions reuse standby and disconnect never replays V',()=>socketsTest(({link,sockets,tick,hello})=>{
    tick(0);
    const f=fixture();
    f.io.receiverIssue=link.issue;
    f.c.press('VIEW1');assert(!f.c.job && !f.calls.length);
    const a=sockets[0];a.emit('connect');a.emit('data',hello);
    assert(snapshot(f.c).receiverReady);
    for(let i=0;i<8;i++){tick(10000);a.emit('data',hello);}
    assert(a.writes.every(x=>x==='H'));
    let error='';
    const session=link.open(assert.fail,err=>{error=err;},()=>{});
    assert.equal(a.writes.pop(),'V');assert.equal(sockets.length,1);
    a.emit('error',{code:'ECONNRESET'});assert(error.includes('ECONNRESET'));
    tick(3000);
    const b=sockets[1];b.emit('connect');b.emit('data',hello);
    session.close();a.emit('close');assert(!b.dead);
    tick(10000);assert.deepStrictEqual(b.writes,['H','H']);
    const second=link.open(assert.fail,assert.fail,()=>{});
    b.emit('data',hello);second.close();assert(b.dead);
    tick(0);const c=sockets[2];c.emit('connect');assert.deepStrictEqual(c.writes,['H']);
    tick(4500);assert(c.dead && link.issue().includes('handshake timeout (ETIMEDOUT)'));
}));
test('View 02 preserves the confirmed camera report and the receiver failure separately',async()=>{
    const {c,io,set,advance,calls}=fixture('P');
    let step,end;
    io.open=(frame,fail,progress)=>{step=progress;end=fail;return {close(){io.closed=true;}};};
    c.press('VIEW2');await flush();set('status',2);set('state',free(1));advance(350);set('state',free(1));
    step('Receiver startup');assert.equal(c.message,'Receiver startup');
    end('Receiver startup failed (ECONNRESET)');await flush();
    set('state',off);set('status',0);
    assert.equal(c.lastResponse,'ICAM2 1 / 2 / 1   Ready');
    assert(c.message.includes('ECONNRESET') && io.closed && !c.pic);
    assert.deepStrictEqual(calls.map(a=>a[0]),['clientAttach','changeState','clientDetach']);
});
test('bounded frame reader and both app kit rendering paths',()=>{
    const {Reader}=require(path.join(dir,'feed'));
    const bytes=Buffer.from('5656350100010001000000011f63eaff','hex');
    const list=[], reader=new Reader(f=>list.push(f));
    for(const b of bytes) reader.push(Buffer.from([b]));
    assert.deepStrictEqual(list,[image()]);
    assert.throws(()=>reader.push(Buffer.alloc(12)),/version/);
    bytes.writeUInt16BE(9999,4);assert.throws(()=>new Reader(()=>{}).push(bytes),/size/);
    if(dir===src) return;
    const record=require(path.join(dir,'kit/record')), {Canvas}=require(path.join(dir,'kit/canvas'));
    const {draw}=require(path.join(dir,'view')), r=new record.Recorder(1600,520);
    const m={busy:true,selection:2};
    const cv=new Canvas(1600,520), direct=new Canvas(1600,520);
    draw(r,m,{...image(),decoder:'Intel hardware'},record);record.play(r.words(),cv);
    draw(direct,m,{...image(),decoder:'OpenH264'},record);
    assert(r.images.has(41));
    for(const canvas of [cv,direct]) {
        const start=4*(250*1600+472);
        assert.deepStrictEqual(Array.from(canvas.d.slice(start,start+4)),[31,99,234,255]);
    }
});
test('manifest uses the correct instances and only three camera calls',()=>{
    assert.equal(spec.autostart,true);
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
    assert.deepStrictEqual(methods.sort(),['changeState','clientAttach','clientDetach']);
    if(manifest) {
        assert.equal(require(path.join(dir,'../package.json')).mguAppStartType,'autostart');
        assert.deepStrictEqual(require(path.join(dir,'../package.json')).requires,{'virtual-view-feed':spec.version});
        assert.deepStrictEqual(require(path.join(dir,'kit/app-spec.json')).screens[0].buttons,spec.screens[0].buttons);
    }
});
test('selector, touch targets, controller buttons, hidden overlay, Stop all and shutdown',async()=>{
    for(let i=0;i<8;i++) assert.equal(hit(500+i%4*262,120+Math.floor(i/4)*148,false),'VIEW'+(i+1));
    assert.equal(hit(740,120,false),null);assert.equal(hit(1350,430,true),'CANCEL');
    const handlers={},clicks={},calls=[],subs=[];
    let impl,visible=true,overlay,touch,render,timer,backgroundTimer;
    const shutdown=[],panics=[];
    const stop=()=>shutdown.forEach(fn=>fn()),panic=on=>panics.forEach(fn=>fn(on));
    const main=fs.readFileSync(path.join(dir,dir===src?'main.js':'app.js'),'utf8');
    const links=[];
    const mockFeed={createLink:()=>{
        const link={ticks:0,tick(){assert(!this.down);this.ticks++;},issue:()=>'',close(){this.down=true;}};
        links.push(link);return link;
    }};
    const loader=n=>n==='./feed'?mockFeed:n==='./kit/record' && dir===src?{setImage(){}}:n==='./kit/mgu'?{run:i=>{impl=i;}}:require(path.resolve(dir,n));
    const clock={env:{},hrtime:()=>[0,0]};
    require('vm').runInNewContext(main,{require:loader,process:clock,Buffer,
        setInterval:(fn,ms)=>{if(ms===250) backgroundTimer=fn;else timer=fn;return fn;},
        clearInterval:fn=>{if(fn===backgroundTimer) backgroundTimer=null;}});
    const ctx={spec,app:{on:(n,fn)=>{if(n==='shutdown')shutdown.push(fn);}},log:{info(){},warn(){}},
        onPanic:fn=>{panics.push(fn);},onTap:fn=>{touch=fn;},
        ui:{onClick:(n,fn)=>{clicks[n]=fn;},onFocus:()=>{},onVisible:fn=>{overlay=fn;},hasFocus:()=>visible,
            isVisible:()=>visible,enabled(){},text(){},image(){}},
        loop:(n,hz,fn)=>{render=fn;return {kick(){}};},
        signals:{watch:async(iface,id,table)=>{
            assert.equal(id,spec.signals[iface]._instances||'1');Object.assign(handlers,table);
            const s={available:true,proxy:{callMethod:(name,args)=>{calls.push({name,args});return {cookie:7};}},
                shutdown:()=>{s.down=true;}};subs.push(s);return s;
        },call:(p,m,a,t)=>p.callMethod(m,a,t)}};
    ctx.background=impl.background({app:ctx.app,log:ctx.log,onPanic:ctx.onPanic});
    assert.equal(links[0].ticks,1);assert(!subs.length && !calls.length);
    await impl.start(ctx);await flush();
    assert.equal(subs.length,3);assert.equal(Object.keys(clicks).length,8);
    assert.equal(links[0].ticks,1);assert(!calls.length);
    // ctx.canvas returns a Recorder even when the head unit uses software playback.
    // Run the packaged app through both Display.canvas and Display.present.
    let screen;
    if(dir!==src) {
        const {Display}=require(path.join(dir,'kit/display'));
        const display=new Display({onVisible(){}},ctx.log,spec,{onChange(){},get:()=> 'software'});
        ctx.canvas=(w,h)=>display.canvas(w,h);
        ctx.ui.image=(name,r)=>display.present(name,r,(id,cv)=>{
            assert.equal(id,'MAIN_GFX');
            screen=cv;
        });
    }
    function checkPicker() {
        if(!ctx.canvas) return;
        screen=null;
        render();
        assert(screen && screen.w===1600 && screen.h===520);
        for(let i=0;i<8;i++) {
            const p=4*((150+Math.floor(i/4)*148)*1600+610+i%4*262);
            assert.deepStrictEqual(Array.from(screen.d.slice(p,p+4)),[26,51,75,255]);
        }
    }
    checkPicker();
    function ready(){
        handlers.statusCarSpeed2({speedVehicleCentreOfGravity:6400});
        handlers.DataPowerTrain2({statusGearSelectionDrive:12});
        handlers.currentState({application:'DR_STANDBY',mode:'MODE_MOSAIK',perspective:7});
        handlers.cameraProxyState('CAMERA_READY');
    }
    clicks.VIEW1(); assert(!calls.length);
    ready();checkPicker();touch(775,280);await flush();
    assert.equal(calls[1].args.desiredState.perspective,5);
    if(ctx.canvas) {const picker=screen;render();assert.notStrictEqual(screen,picker);}
    visible=false;overlay('MAIN',false);
    await flush();timer();assert.equal(calls[2].name,'clientDetach');
    assert(subs.every(s=>s.down));
    const ticks=links[0].ticks;backgroundTimer();assert.equal(links[0].ticks,ticks+1);
    assert(!links[0].down);assert.equal(links.length,1);
    visible=true;overlay('MAIN',true);await flush();ready();if(ctx.canvas)render();
    clicks.VIEW8();await flush();assert.equal(calls.length,5);panic(true);await flush();timer();
    assert(subs.every(s=>s.down));assert(links[0].down);panic(false);await flush();ready();assert.equal(links.length,2);
    clicks.VIEW1();await flush();stop();await flush();timer();
    assert(links[1].down);assert.equal(links.length,2);assert(!backgroundTimer);
    assert.equal(calls[8].name,'clientDetach');assert(subs.every(s=>s.down));
});
(async()=>{
    for(const t of tests) {await t.run();console.log('PASS '+t.name);}
})().catch(e=>{console.error(e);process.exitCode=1;});
