'use strict';
const white = '#f2f7ff', blue = '#50ceff', muted = '#9eb5cb', amber = '#ffc276';
const box = i => [490 + (i % 4)*262, 96 + Math.floor(i/4)*148, 244, 130];

function snapshot(c) {
    return {blocked:c.block(), busy:!!c.job, selection:c.selection, message:c.message,
        seconds:c.job && Math.max(0, Math.ceil((c.job.expires-c.io.now())/1000))};
}
function hit(x,y,busy) {
    if (busy) return x>=1300 && x<1520 && y>=405 && y<490 ? 'CANCEL' : null;
    for (let i=0;i<8;i++) {
        const [l,t,w,h]=box(i);
        if (x>=l && x<l+w && y>=t && y<t+h) return 'VIEW'+(i+1);
    }
    return null;
}
function draw(c,m) {
    const text = (s,x,y,size,color,bold,align) =>
        c.text(s,x,y,size,color,{font:bold?'bold':'label',align:align || 'left'});
    c.clear('#08121f');
    c.gradientRect(0,0,1600,380,[[0,'#10253a'],[1,'#08121f']]);
    text('Virtual View',54,68,42,white,true);
    text('3D SURROUND VIEW',490,59,24,blue,true);
    text(m.blocked || 'Park   /   0 km/h',1520,58,25,m.blocked ? amber : '#7ce0ba',true,'right');

    // Static locator illustration, never a representation of live surroundings.
    const x=236,y=250;
    c.circle(x,y,145,'#0c1b2b');
    for (let k=0;k<8;k++) {
        c.arc(x,y,140,146,45*k+3,45*k+42,'#356581');
        const a=k*Math.PI/4;
        c.circle(x+143*Math.sin(a),y-143*Math.cos(a),7,blue);
    }
    c.arc(x,y,113,115,0,360,'#214561');
    c.triangle([[x,y-129],[x-11,y-115],[x+11,y-115]],blue);
    c.roundRect(x-49,y-99,98,198,28,'#a9c7dc');
    c.roundRect(x-45,y-96,90,188,25,'#e0ecf3');
    c.roundRect(x-42,y-56,84,123,19,'#142b40');
    c.roundRect(x-35,y-23,70,73,12,'#9dbacf');
    for (const dx of [-1,1]) {
        c.roundRect(x+dx*51-9,y-36,18,10,4,'#87a7bf');
        c.roundRect(x+dx*29-10,y-89,20,8,3,'#ffffff');
        c.roundRect(x+dx*29-10,y+82,20,8,3,'#ff766d');
    }
    text('BMW Parking View',x,461,28,muted,true,'center');
    for (let i=0;i<8;i++) {
        const [l,t,w,h] = box(i), on = i+1===m.selection && !m.blocked;
        c.roundRect(l,t,w,h,15,on ? blue : '#1a334b');
        text('0'+(i+1),l+25,t+87,58,on ? '#071b30' : white,true);
        const color=on ? '#0c415b' : blue;
        c.line(l+193,t+54,l+205,t+66,4,color);
        c.line(l+205,t+66,l+193,t+78,4,color);
    }
    const label=m.blocked ? (m.blocked === 'Shift to Park' || m.blocked === 'Stop the vehicle' ?
        'Stop in Park to choose a view.' : 'Views will be available when BMW is ready.') :
        m.message || 'Choose a view to open the BMW cameras.';
    text(label,490,435,29,m.blocked ? amber : white,true);
    text(m.busy ? 'Waiting for iDrive   /   '+m.seconds+' s' : 'Check your surroundings directly.',490,477,24,muted);
    if (m.busy) {
        c.roundRect(1300,405,220,85,12,'#234460');
        text('Cancel',1410,457,28,white,true,'center');
    }
}
module.exports = {draw,hit,snapshot};
