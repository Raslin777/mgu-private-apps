// Actual H.264 decoding, byte-stream framing, app drawing and kit image replay.
// No generated stand-in for the photo. Tests use the test build's inherited fd.
'use strict';
const fs=require('fs'), assert=require('assert'), path=require('path');
const {spawn}=require('child_process');
const root=path.resolve(__dirname,'..'),run=path.join(root,'.cache');
const dir=path.resolve(process.argv[2] || path.join(root,'apps/virtual_view'));
const kit=process.argv[3] ? path.resolve(process.argv[3]) : path.join(dir,'kit');
const {Preview,Reader}=require(path.join(dir,'feed'));
const {Controller}=require(path.join(dir,'model'));
const {drawPicture}=require(path.join(dir,'picture'));
const {Recorder,play}=require(path.join(kit,'record'));
const {Canvas}=require(path.join(kit,'canvas'));
const rec=require(path.join(kit,'record'));
const pause=t=>new Promise(r=>setTimeout(r,t));
function liveState(n){return {application:'TOPREARVIEW',mode:'FREE_CAMERA',perspective:n};}
let now=0;
const messages=[];
function session(connect) {
    const c=new Controller({now:()=>now,online:()=>true,focused:()=>true,log:x=>messages.push(x),prefs:{read:()=>null}});
    c.update('gear','stage',1);c.update('speed','speed',0);
    const v=new Preview(c,connect);
    v.press('CAM');return {c,v};
}
function link() {
    const client=spawn(path.join(run,'receiver-test'),[],{cwd:run,stdio:['ignore','ignore','inherit','pipe']});
    const s=client.stdio[3]; setImmediate(()=>s.emit('connect'));return s;
}
function frames(v,name) {
    const picture=v.state(),r=new Recorder(1600,520),cv=new Canvas(1600,520);
    drawPicture(r,picture,rec);play(r.words(),cv);
    const data=cv.png();
    fs.writeFileSync(path.join(run,name+'.png'),data);
    assert(data.length>160000);
    const direct=new Canvas(1600,520);
    drawPicture(direct,picture,rec);
    // Rounded labels and text can rasterize differently. Compare every pixel
    // of the entire photo below its badge, excluding the UI.
    const w=Math.round(picture.pic.w*520/picture.pic.h), x=Math.floor((944-w)/2);
    assert(r.images.has(41));
    for(let y=58;y<520;y++) {
        const start=(y*1600+x)*4;
        const row=c=>Buffer.from(c.d.buffer,c.d.byteOffset+start,4*w);
        assert(row(cv).equals(row(direct)),'Recorded photo differs at row '+y);
    }
}
async function waitImage(v) {
    for(let n=0;n<150 && !v.picture && v.hasWork();n++) await pause(20);
    assert(v.picture, v.status);
}
async function main() {
    const bytes=Buffer.from('56563200000100010000000100ffaaee','hex');
    const list=[],reader=new Reader(x=>list.push(x));
    for (const b of bytes) reader.push(Buffer.from([b]));
    assert.equal(list.length,1);assert.equal(list[0].data.toString('hex'),'00ffaaee');
    assert.throws(()=>new Reader(()=>{}).push(Buffer.alloc(12)),/version/);
    const large=Buffer.from(bytes);large.writeUInt16BE(8192,4);
    assert.throws(()=>new Reader(()=>{}).push(large),/size/);
    const {v,c}=session(link);
    v.press('NEXT');await waitImage(v);
    assert.equal(v.kind,'sample');assert.equal(v.picture.w,682);assert.equal(v.picture.h,512);
    assert.equal(v.picture.data.length,682*512*4);
    frames(v,'Virtual-View-0.2.0-photo-test');
    const data=v.picture.data;
    c.update('speed','speed',1);v.tick();
    assert(!v.picture && !v.socket && data.every(x=>!x));
    console.log('PASS native photo decode, fragmented reads, bounds, pixel replay, movement clear');
    const offline=session(link);
    offline.v.press('PREV');offline.v.tick();assert(!offline.v.socket);
    offline.c.update('xview','state',liveState(5));offline.v.tick();
    for(let i=0;i<100 && offline.v.socket;i++)await pause(20);
    assert(!offline.v.picture);assert.equal(offline.v.status,'BMW media library unavailable');
    console.log('PASS missing BMW bridge never displays the sample');
    const test=session(link);test.v.press('NEXT');await waitImage(test.v);
    now=31000;test.c.update('gear','stage','P');test.c.update('speed','speed',0);test.v.tick();
    assert(!test.v.picture && !test.v.socket);
    console.log('PASS timed clear');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
