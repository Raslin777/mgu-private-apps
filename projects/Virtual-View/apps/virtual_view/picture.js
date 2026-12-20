'use strict';
const white='#f1f7ff', faint='#a4bacf', blue='#55d8ff', amber='#ffcb79';
const IMAGE=41;
function drawPicture(cv,m,record) {
    const text=(s,x,y,size,color,bold,align)=>cv.text(s,x,y,size,color,{font:bold?'bold':'label',align:align||'left'});
    const test=m.kind==='sample',still=m.kind==='still',received=m.kind==='receiving' && !!m.pic;
    const accent=still?amber:test?blue:received?'#69ecc4':blue;
    cv.clear('#050b12');
    cv.gradientRect(946,0,654,520,[[0,'#132c40'],[1,'#09121e']]);
    cv.fillRect(946,0,2,520,'#25445c');
    if(m.pic) {
        const f=m.pic, k=Math.min(944/f.w,520/f.h);
        const w=Math.round(f.w*k),h=Math.round(f.h*k),x=Math.floor((944-w)/2),y=Math.floor((520-h)/2);
        if(cv.drawImage) cv.drawImage(f.data,f.w,f.h,x,y,w,h);
        else {record.setImage(IMAGE,f.w,f.h,f.data);cv.image(IMAGE,x,y,w,h);}
        const label=test?'TEST PHOTO':still?'LAST FRAME   /   '+m.age+' s AGO':'CAMERA FRAME';
        cv.roundRect(x+14,y+14,still?239:198,43,7,'#08131f');
        text(label,x+29,y+43,21,accent,true);
    } else {
        cv.strokeRoundRect(398,157,148,94,17,4,'#3e6889');
        cv.circle(472,204,27,'#3e6889');cv.circle(472,204,21,'#050b12');
        cv.circle(525,177,5,accent);
        text(m.status,472,322,35,white,true,'center');
        text(m.kind==='waiting'?'Select 3D and hold the angle for a few seconds.':
            m.kind==='receiving'?'Keep the BMW screen open while the receiver reads the stream.':
            m.blocked?'Stop and select Park before testing.':'Use Test photo to check the decoder and display.',472,372,25,faint,false,'center');
    }
    text('VIRTUAL VIEW',986,61,25,blue,true);
    text('PARK ONLY',1555,61,22,amber,true,'right');
    cv.fillRect(985,87,568,2,'#2c485e');
    text(test?'Photo test':still?'Last frame':received?'Camera feed':m.kind==='waiting'?'Waiting for 3D':'Camera preview',984,158,52,white,true);
    const status=m.pic?'H.264   /   '+m.pic.w+' x '+m.pic.h+'   /   '+(test?'Sample':still?'Still image':'Frame '+m.pic.seq):
        m.kind==='waiting'?'Waiting up to '+m.seconds+' s':'BMW 3D   /   Preset '+m.target;
    text(status,987,203,26,accent,true);
    const lines=test?['This photo checks the image path.','It is not a live BMW camera frame.']:
        still?['Saved in memory for 30 seconds.', 'Check the viewpoint before clearing.']:
        received?['Actual angle depends on BMW.', 'Use the parking button to finish.']:
        m.kind==='waiting'?['Press the BMW parking button.', 'Select 3D View, then close it.']:
        ['Manual waits for BMW 3D View.', 'Open requests your selected preset.'];
    lines.forEach((v,i)=>text(v,987,278+39*i,28,white));
    cv.fillRect(985,360,568,2,'#2c485e');
    text(test?'Photo by Damian B Oh   /   CC BY-SA 4.0':still?m.status:'Check surroundings directly.',987,414,24,faint);
    text(m.pic && (test || still)?'Auto-clear in '+m.seconds+' s':'Preview only. Image can lag or freeze.',987,460,24,amber);
}
module.exports={drawPicture, IMAGE};
