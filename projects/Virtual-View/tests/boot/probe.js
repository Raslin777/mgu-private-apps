'use strict';
process.setgroups([12202]);
const uid=Number(process.argv[3]);
process.setgid(uid);
process.setuid(uid);
const link=require('./feed').createLink(Date.now,value=>{
    console.log('probe',value);
    process.exit(value===process.argv[2]?0:1);
});
setTimeout(()=>process.exit(1),12000);
setInterval(()=>link.tick(),100);
link.tick();
