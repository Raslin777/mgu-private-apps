'use strict';
const assert=require('assert');
const feed=require('/package/javascript/feed');
const mode=process.argv[2];
const errors={'wrong-user':/rejected the app identity/,'missing-registration':/registration missing/,
    'missing-socket':/ENOENT/};
const stages=[];
let success=false;
const timer=setTimeout(()=>{throw Error('No receiver result');},8500);
const client=feed.open(pic=>{
    client.close();
    clearTimeout(timer);
    assert(mode==='ok' || mode==='rtp');
    assert.deepStrictEqual(stages,['Receiver startup','Starting decoder','Joining camera stream',
        'Waiting for camera packets','Decoding first picture','Receiving video']);
    assert.equal(pic.w,mode==='rtp'?960:682);assert.equal(pic.h,mode==='rtp'?360:512);
    assert.equal(pic.data.length,pic.w*pic.h*4);
    assert.equal(pic.data[3],255);
    success=true;
},err=>{
    clearTimeout(timer);
    assert(errors[mode] && errors[mode].test(err),err);
    success=true;
},stage=>stages.push(stage));
process.on('exit',()=>{if(!success)process.exitCode=1;});
