'use strict';
const assert=require('assert');
const feed=require('/package/javascript/feed');
const mode=process.argv[2];
const errors={'wrong-user':/rejected the app identity/,'missing-registration':/registration missing/,
    'missing-socket':/folder missing .*ENOENT/,'missing-file':/folder present, socket missing .*ENOENT/,
    'denied':/access denied .*EACCES/,'wrong-owner':/ownership unconfirmed/,
    'intel-side':/3D video mode unconfirmed/};
const stages=[];
let success=false,count=0;
const timer=setTimeout(()=>{throw Error('No receiver result');},8500);
let poll,tries=0;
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
    poll=setInterval(()=>client.tick(),75);
}
const client=feed.open(pic=>{
    assert(!errors[mode]);
    const intel=mode.startsWith('intel') || (mode==='switch' && !count);
    const expected=intel?'Intel hardware':'OpenH264';
    assert.equal(pic.decoder,expected);
    if(!count && mode==='late') assert.equal(stages.shift(),'Waiting for receiver');
    if(!count && mode==='stall') {
        clearInterval(poll);
        assert.equal(tries,3);
        assert.deepStrictEqual(stages.splice(0,2),['Waiting for receiver','Waiting for receiver']);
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
    client.close();
    clearTimeout(timer);
    success=true;
},err=>{
    clearInterval(poll);
    clearTimeout(timer);
    assert(errors[mode] && errors[mode].test(err),err);
    if(mode.startsWith('missing-') && mode!=='missing-registration')
        assert.deepStrictEqual(stages,['Waiting for receiver','Waiting for receiver']);
    if(mode==='denied' || mode==='wrong-owner') assert.deepStrictEqual(stages,[]);
    success=true;
},stage=>stages.push(stage));
process.on('exit',()=>{if(!success)process.exitCode=1;});
