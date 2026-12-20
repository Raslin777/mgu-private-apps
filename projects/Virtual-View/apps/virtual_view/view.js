'use strict';
const {title} = require('./model');
const ink = '#ecf5ff', steel = '#93acc2', cyan = '#55d8ff', gold = '#ffc276', mint = '#68e5be';
function snapshot(c) {
    const j = c.job;
    return {blocked:c.block(), message:c.message, target:c.target, favorite:c.favorite,
        active:j && j.kind, seconds:j && Math.max(0,Math.ceil((j.expires-c.io.now()) / 1000)),
        learned:j && j.learned, launcher:c.io.online('launcher'), menu:c.io.online('menu'),
        xview:c.io.online('xview')};
}

function draw(cv,m) {
    function text(s,x,y,size,col,bold,align) {
        cv.text(s,x,y,size,col,{font:bold?'bold':'label',align:align || 'left'});
    }
    cv.clear('#08111c');
    cv.gradientRect(0,0,1600,235,[[0,'#102639'],[1,'#08111c']]);
    const ready = !m.blocked;
    text('VIRTUAL VIEW',46,45,25,cyan,true);
    text('BMW  /  3D SURROUND VIEW',305,44,21,steel);
    cv.circle(1516,35,7, ready ? mint : gold);
    text(m.blocked || 'Park  /  0 km/h',1494,44,24,ready ? mint : gold,true,'right');
    cv.fillRect(46,69,1506,2,'#254057');
    const headline = m.active === 'learn' ? (m.learned ? 'Angle detected' : 'Learning your angle') :
        m.active === 'arm' ? 'Waiting for BMW' : m.active ? 'Opening ' + title(m.target) : title(m.target);
    text(headline,44,149,61,ink,true);
    text(m.active ? m.seconds + ' s' : m.favorite ? 'Favorite   /   '+title(m.favorite) : 'No favorite saved',
        1544,142,30,m.favorite || m.active ? cyan : steel,true,'right');
    for (let i=1; i<=8; i++) {
        const x=46+(i-1)*190, on=m.target.slot===i, saved=m.favorite && m.favorite.slot===i;
        cv.roundRect(x,186,174,98,13,on ? cyan : '#14283b');
        text(('0'+i),x+87,250,42,on ? '#051626' : ink,true,'center');
        if (saved) cv.circle(x+150,206,7,on ? '#075b6b' : mint);
    }
    text(m.message,46,346,32,ink,true);
    const hint = m.active === 'learn' ? 'Use the controller to rotate the view. Close Parking View to finish.' :
        m.active ? 'BMW controls the camera. Use the parking button to close its screen.' :
        'Use Previous or Next for a preset. Learn captures the angle you choose in BMW 3D View.';
    text(hint,46,390,26,steel);
    cv.fillRect(46,432,1506,2,'#254057');
    [['3D view',m.xview],['Presets',m.menu],['Menu request',m.launcher]].forEach((p,i)=>{
        const x=[56,252,457][i];
        cv.circle(x,474,6,p[1]?mint:'#728497');
        text(p[0],x+17,482,23,p[1]?ink:steel);
    });
    text('Check surroundings directly. BMW parking limits apply.',1545,482,23,steel,false,'right');
}
module.exports = {draw,snapshot};
