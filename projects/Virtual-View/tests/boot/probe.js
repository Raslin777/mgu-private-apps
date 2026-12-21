'use strict';
const link=require('./feed').createLink(Date.now,value=>{
    console.log('probe',value);
    if(value===process.argv[2]) process.exit(0);
});
setTimeout(()=>process.exit(1),12000);
setInterval(()=>link.tick(),100);
link.tick();
