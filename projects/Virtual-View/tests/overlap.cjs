// Exercise the actual shipped socket clients and receiver with an idle link
// already held when the screen opens. Only the media source is synthetic.
'use strict';
const assert=require('assert');
const old=process.argv[2]==='baseline';
const feed=require(old?'/previous.js':'/package/javascript/feed');
const clients=[];
const pump=setInterval(()=>clients.forEach(c=>c.tick()),50);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(check,ms) {
    const end=Date.now()+ms;
    while(!check()) {
        if(Date.now()>=end) throw Error('Unexpected receiver state: '+clients.map(c=>c.issue()).join('; '));
        await delay(15);
    }
}
function connect() {
    const c=feed.createLink(Date.now);
    clients.push(c);
    c.tick();
    return c;
}
function frame(c) {
    return new Promise((resolve,reject)=>c.open(resolve,reason=>reject(Error(reason)),()=>{}));
}
async function run() {
    const background=connect();
    await waitFor(()=>!background.issue(),3000);
    const screen=connect();
    if(old) {
        await waitFor(()=>screen.issue()==='Receiver did not answer (ETIMEDOUT)',6000);
        assert(!background.issue());
        console.log('Reproduced 0.5.12 with one standby client:',screen.issue());
        return;
    }
    await waitFor(()=>!screen.issue(),3000);
    const pic=await frame(screen);
    assert(pic.data.length===pic.w*pic.h*4 && pic.seq===1);
    // Another connection can still check in while video is live.
    const other=connect();
    await waitFor(()=>!other.issue(),1000);
    await assert.rejects(frame(other),/Another Virtual View session is streaming/);
    assert(!screen.issue() && !background.issue());
    screen.close();
    await delay(300);
    assert.equal((await frame(background)).seq,1);
    console.log('PASS overlapping standby, live handshake, exclusive stream and handoff');
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{
    clearInterval(pump);
    clients.forEach(c=>c.close());
});
