'use strict';
const white = '#f2f7ff', blue = '#50ceff', muted = '#9eb5cb', amber = '#ffc276';
const box = i => [490 + (i % 4)*262, 96 + Math.floor(i/4)*148, 244, 130];

const tile = i => [1000+(i%4)*142,133+Math.floor(i/4)*100,127,84];
function snapshot(c) {
    return {revision:c.revision, blocked:c.block(), busy:!!c.job, selection:c.selection, message:c.message,
        rate:c.pic ? c.rate : 0,camera:c.cameraLabel(),lastResponse:c.lastResponse,
        receiverReady:!!c.io.receiverIssue && !c.io.receiverIssue()};
}
function hit(x,y,busy) {
    if (busy && x>=1000 && x<1553 && y>=352 && y<433) return 'CANCEL';
    for (let i=0;i<8;i++) {
        const [l,t,w,h]=busy ? tile(i) : box(i);
        if (x>=l && x<l+w && y>=t && y<t+h) return 'VIEW'+(i+1);
    }
    return null;
}
function draw(c,m,pic,record) {
    const text = (s,x,y,size,color,bold,align) =>
        c.text(s,x,y,size,color,{font:bold?'bold':'label',align:align || 'left'});
    c.clear('#08121f');
    if (m.busy) {
        c.fillRect(0,0,955,520,'#040910');
        if (pic) {
            const scale = Math.min(955/pic.w,520/pic.h);
            const w=Math.round(pic.w*scale), h=Math.round(pic.h*scale);
            const x=Math.floor((955-w)/2), y=Math.floor((520-h)/2);
            if (c.drawImage) c.drawImage(pic.data,pic.w,pic.h,x,y,w,h);
            else { record.setImage(41,pic.w,pic.h,pic.data); c.image(41,x,y,w,h); }
        } else {
            c.arc(478,206,36,41,30,315,blue);
            text(m.message,478,306,34,white,true,'center');
        }
        text('Virtual View',1000,63,38,white,true);
        text(pic ? '3D view 0'+m.selection+(pic.decoder?'  /  '+pic.decoder:'')+(m.rate?'  /  '+m.rate+' fps':'') :
            m.message,1000,104,24,blue,true);
        for (let i=0;i<8;i++) {
            const [l,t,w,h]=tile(i), on=i+1===m.selection;
            c.roundRect(l,t,w,h,12,on ? blue : '#1a334b');
            text('0'+(i+1),l+64,t+55,35,on ? '#071b30' : pic ? white : muted,true,'center');
        }
        c.roundRect(1000,352,553,81,12,'#234460');
        text('Close view',1276,403,29,white,true,'center');
        text('Image may lag. Keep your eyes on the road.',1000,481,23,amber);
        if(pic && pic.note) text(pic.note,1000,509,20,muted);
        return;
    }
    c.gradientRect(0,0,1600,380,[[0,'#10253a'],[1,'#08121f']]);
    text('Virtual View',54,68,42,white,true);
    text('3D SURROUND VIEW',490,59,24,blue,true);
    text(m.camera || 'Camera idle',1520,64,25,m.blocked ? amber : '#7ce0ba',true,'right');

    // Static locator illustration, never a representation of live surroundings.
    const x=236,y=250;
    c.circle(x,y,145,'#0c1b2b');
    for (let k=0;k<8;k++) {
        c.arc(x,y,140,146,45*k+3,45*k+42,'#356581');
        const a=k*Math.PI/4;
        c.circle(x+143*Math.sin(a),y-143*Math.cos(a),7,blue);
    }
    c.arc(x,y,113,115,0,360,'#214561');
    c.fill([[x,y-129],[x-11,y-115],[x+11,y-115]],blue);
    c.roundRect(x-49,y-99,98,198,28,'#a9c7dc');
    c.roundRect(x-45,y-96,90,188,25,'#e0ecf3');
    c.roundRect(x-42,y-56,84,123,19,'#142b40');
    c.roundRect(x-35,y-23,70,73,12,'#9dbacf');
    for (const dx of [-1,1]) {
        c.roundRect(x+dx*51-9,y-36,18,10,4,'#87a7bf');
        c.roundRect(x+dx*29-10,y-89,20,8,3,'#ffffff');
        c.roundRect(x+dx*29-10,y+82,20,8,3,'#ff766d');
    }
    text('3D Surround View',x,461,28,muted,true,'center');
    for (let i=0;i<8;i++) {
        const [l,t,w,h] = box(i), on = i+1===m.selection && !m.blocked;
        c.roundRect(l,t,w,h,15,on ? blue : '#1a334b');
        text('0'+(i+1),l+25,t+87,58,on ? '#071b30' : white,true);
        const color=on ? '#0c415b' : blue;
        c.line(l+193,t+54,l+205,t+66,4,color);
        c.line(l+205,t+66,l+193,t+78,4,color);
    }
    text(m.blocked || m.message || (m.receiverReady ? 'Receiver ready. Choose a 3D angle.' : 'Choose a 3D angle.'),
        490,435,29,m.blocked || m.message ? amber : white,true);
    text(m.lastResponse ? 'Last camera report   '+m.lastResponse : 'Check your surroundings directly.',490,477,24,muted);
}
module.exports = {draw,hit,snapshot};
