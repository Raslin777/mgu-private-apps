'use strict';
process.setgroups([12202]);
process.setgid(12243);
process.setuid(12243);
const link=require('./feed').createLink(Date.now,value=>{
    console.log('probe',value);
    if(value===process.argv[2]) process.exit(0);
});
setTimeout(()=>process.exit(1),12000);
setInterval(()=>link.tick(),100);
link.tick();
