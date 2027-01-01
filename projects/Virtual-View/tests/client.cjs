'use strict';
const assert=require('assert');
const feed=require('/package/javascript/feed');
const mode=process.argv[2];
const errors={'wrong-user':/rejected the app identity/,'missing-registration':/registration missing/,
    'untrusted-registration':/cannot read app registration/,
    'missing-socket':/folder missing .*ENOENT/,'missing-file':/folder present, socket missing .*ENOENT/,
    'denied':/access denied .*EACCES/,'wrong-owner':/ownership unconfirmed/,
    'intel-side':/3D video mode unconfirmed/};
const stages=[];
let success=false,count=0;
const timer=setTimeout(()=>{throw Error('No receiver result');},mode==='standby'?19000:9500);
let tries=0,client,standbyStart=0;
if(mode==='stall') {
    // Simulate the 0.5.10 failure: refused, then a silent connection.
    // Suppress startup timers so only the normal 75 ms poll can recover.
    const net=require('net'), connect=net.createConnection;
    const schedule=global.setTimeout;
    global.setTimeout=()=>undefined;
    net.createConnection=path=>{
        tries++;
        if(tries===3) {
            global.setTimeout=schedule;
            net.createConnection=connect;
            return connect(path);
        }
        const s=new net.Socket();
        if(tries===1) process.nextTick(()=>s.emit('error',{code:'ECONNREFUSED'}));
        return s;
    };

}
const status=[];
const link=feed.createLink(Date.now,s=>status.push(s));
function done() {
    clearInterval(poll);
    clearTimeout(timer);
    link.close();
    success=true;
}
function fail(err) {
    assert(errors[mode] && errors[mode].test(err),err);
    if(mode!=='intel-side') assert.deepStrictEqual(stages,[]);
    done();
}
function frame(pic) {
    assert(!errors[mode]);
    const intel=mode.startsWith('intel') || (mode==='switch' && !count);
    const expected=intel?'Intel hardware':'OpenH264';
    assert.equal(pic.decoder,expected);
    const reasons={switch:/^Intel: decode \d+$/,'fail-init':/^Intel: session 3$/,'fail-sync':/^Intel: timeout 1$/,
        'fail-pool':/^Intel: setup \d+$/,'fail-vpp':/^Intel: scaling 17$/,'fail-bad':/^Intel: damaged picture 2$/,
        'fail-old':/^Intel: no picture 0$/,'fail-empty':/^Intel: no picture 10$/,'fail-busy':/^Intel: decode 2$/};
    if(expected==='Intel hardware') assert.equal(pic.note,undefined);
    else if(reasons[mode]) assert(reasons[mode].test(pic.note),pic.note);
    if(!count && mode==='late') assert(status.some(s=>s.includes('ENOENT')));
    if(!count && mode==='stall') {
        assert.equal(tries,3);
        assert(status[0].includes('ECONNREFUSED') && status[1].includes('ETIMEDOUT'));
    }
    if(!count) assert.deepStrictEqual(stages,['Receiver startup','Starting decoder','Joining camera stream',
        'Waiting for camera packets','Decoding first picture',expected,'Receiving video']);
    else assert.equal(stages[stages.length-1],'OpenH264');
    const rtp=mode.endsWith('rtp');
    assert.equal(pic.w,rtp?960:682);assert.equal(pic.h,rtp?360:512);
    assert.equal(pic.data.length,pic.w*pic.h*4);
    assert.equal(pic.data[3],255);
    const red=Buffer.from([255,0,0,255]);
    assert.equal(pic.data.subarray(0,4).equals(red) && pic.data.subarray(-4).equals(red),intel);
    assert.equal(pic.seq,++count);
    if(mode==='switch' && count===1)return;
    if(mode==='standby') assert(require('fs').existsSync('/dev/shm/video-started'));
    client.close();
    if(mode!=='standby') done();
}
function tick() {
    link.tick();
    const problem=link.issue();
    if(problem) {
        if(errors[mode] && mode!=='intel-side' && problem!=='Connecting to receiver') fail(problem);
        return;
    }
    if(client) {
        if(mode==='standby' && count===1) {
            assert.equal(status.filter(v=>v==='Receiver ready').length,2);
            done();
        }
        return;
    }
    if(mode==='standby') {
        if(!standbyStart) standbyStart=Date.now();
        // Hold across one heartbeat. No repeated connects or media subscriptions.
        if(Date.now()-standbyStart<11000) return;
        assert.deepStrictEqual(status,['Receiver ready']);
        assert(!require('fs').existsSync('/dev/shm/video-started'));
    }
    client=link.open(frame,fail,stage=>stages.push(stage));
}
const poll=setInterval(tick,75);
tick();
process.on('exit',()=>{if(!success)process.exitCode=1;});
