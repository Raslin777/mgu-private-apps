import {load} from './read.mjs';
import {Vector3, Matrix3,Box3,Matrix4} from 'three';
import {MeshoptSimplifier as opt} from 'meshoptimizer';
import fs from 'node:fs';
import z from 'node:zlib';
await opt.ready;
function pack(s){
 const out=Buffer.alloc(s.length);s.copy(out,0,0,36);
 let i=36;
 for(let p=0;p<2;p++){
  let nv=s.readUInt32LE(i),ni=s.readUInt32LE(i+4);
  s.copy(out,i,i,i+8);i+=8;
  for(let j=0;j<3;j++){
   let prev=0;
   for(let k=0;k<nv;k++){
    let n=s.readInt16LE(i+12*k+2*j),d=n-prev;prev=n;

    out[i+nv*j+k]=d;out[i+nv*(j+3)+k]=d>>8;
   }
  }
  for(let j=6;j<12;j++){
   let prev=0;
   for(let k=0;k<nv;k++){
    let n=s[i+12*k+j],d=n-prev;
    prev=n;
    out[i+nv*j+k]=j<9?d:n;
   }
  }
  i+=nv*12;
  let previous=0;
  for(let k=0;k<ni;k++){
    let n=s.readUInt16LE(i+2*k),d=n-previous;
    previous=n;
    out[i+k]=d;out[i+ni+k]=d>>8;
  }
  i+=ni*2;
 }
 return z.deflateSync(out,{level:9});
}

// Normalized, centered longitudinal coordinates. Left and right share hinge stations.
// axle front, rear, radius, track/2, door x, leading edge, B pillar, rear edge,
// sill height, glass baseline, mirror z, hood y, trunk y/z, roof height
const rigs={
 g12:[-194,168,39,90,101,-132,3,153,31,104,-86,110,113,224,169],
 g87:[-183,165,43,102,110,-97,74,74,34,117,-59,121,133,207,174],
 g80:[-187,158,40.5,97,104,-106,32,154,35,114,-70,118,130,213,172],
 m5:[-184.5,160.5,40,93,103,-110,31,150,33,111,-65,114,122,213,173],
 m8:[-176,160.6,44.5,93,105,-94,85,85,31,112,-43,111,118,203,161],
 g30:[-185.5,161,40,94,104,-110,29,152,33,111,-70,116,123,206,174],
 x3:[-184,169,44.5,96,103,-111,48,150,52,130,-69,135,192,218,206],
 x5:[-182,166,48.5,96,109,-111,24,166,51,137,-72,144,202,216,212],
 x6:[-185,163,44,95,108,-119,26,158,48,130,-75,138,185,159,199]
};
const palette={
 g80:[9,4,2,19,30,1,10,14,12,13,29],
 m5:[4,1,9,4,4,19,19,19,19,19,19,19,19],
 m8:[-1,33,4,4,9,1,4,4,5,27,4,30,0,8,8,17,11,10,8,0,0,19],
 g30:[14,4,1,13,13,13,13,14,8,33,0,0,0,5,0,5,9,4,10],
 x3:[9,5,14,4,10,1,30,5,4,1,8,8,22,11,7,33,12,34,4,16,17,5,0,0,5,0,0,29,3,13,19,17,1],
 x5:[1,9,9,1,11,4,4,4,1,14,30,5,4,1,17,4,10,8,1,22,29,13,22,7,14,4,1,9],
 x6:[12,9,4,10,2,14,1,1,4,17,17,4,16,34,30,8,7,19,13,3,29,19,11,22,5,0,5,0,4,0,5,1,33]
};
const map87={4:4,5:1,8:9,9:4,13:1,16:4,20:2,26:9,30:5,32:5,41:4,42:4,43:4,52:14,53:14,54:4,55:30,56:14,59:10,60:33,62:4,63:8,64:22,65:4,66:17,67:17,68:17,69:4,71:8,72:4,73:4,74:4,75:10,76:10,77:22,78:17,79:17,83:13,84:19};
const run=process.argv.slice(2), dir=new URL('../../apps/cluster_3d/',import.meta.url);
const credits=[];
for(const [k,rig] of Object.entries(rigs)){
 if(run.length&&!run.includes(k))continue;
 const {items,gltf}=load('sources/'+k+'.glb');
 const {author,source,title,license}=gltf.asset.extras;
 credits.push('- ['+title+']('+source+') by '+author+' — '+license.replace('http:','https:')+' — vehicle_'+k+'.wad');
 const [front,rear,radius,track,width,a,b,c,sill,base,mirror,hood,tail,tz,roof]=rig;
 const suv=k[0]==='x',coupe=c===b;
 const angle=k==='m5'?Math.PI/2:k==='g30'?Math.PI-Math.atan2(156,187):Math.PI;
 const rotate=new Matrix4().makeRotationY(angle), bounds=new Box3();
 for(const item of items){
   item.m.premultiply(rotate);
   const pts=item.att.POSITION;
   for(let i=0;i<pts.length;i+=3)bounds.expandByPoint(new Vector3().fromArray(pts,i).applyMatrix4(item.m));
 }
 const mid=bounds.getCenter(new Vector3()), scale=k==='g12'?11240:580/(bounds.max.z-bounds.min.z);
 const part=()=>({map:new Map(),v:[],idx:[]}),parts=[part(),part()];
 const stats={};
 function emit(poly,mat,motion,detail=255){
   if(poly.length<3)return;
   const part=parts[+(mat===10||mat===34)];
   const ids=poly.map(q=>{
    const p=q.slice(0,3).map(x=>Math.round(x*32)), n=new Vector3(...q.slice(3)).normalize().toArray().map(x=>Math.round(x*127));
    const data=[...p,...n,mat,detail,motion],key=data.join(',');
    let idx=part.map.get(key);
    if(idx===undefined){idx=part.v.length;part.map.set(key,idx);part.v.push(data);}
    return idx;
   });
   for(let i=2;i<ids.length;i++){
    if(new Set([ids[0],ids[i-1],ids[i]]).size<3)continue;
    part.idx.push(ids[0],ids[i-1],ids[i]);
    stats[motion]=(stats[motion]||0)+1;
   }
 }
 // Convex clipping before welding prevents a triangle crossing two hinges.
 function cut(poly,planes,inside,outside){
   for(const plane of planes){
     const ds=poly.map(plane);
     if(Math.min(...ds)>=0)continue;
     if(Math.max(...ds)<=0)return outside(poly);
     const plus=[],minus=[];
     for(let i=0;i<ds.length;i++){
       const j=(i+1)%ds.length,p=poly[i],q=poly[j];
       if(ds[i]>=0)plus.push(p);
       if(ds[i]<=0)minus.push(p);
       if(ds[i]*ds[j]<0){
         const t=ds[i]/(ds[i]-ds[j]),mid=p.map((v,r)=>v+(q[r]-v)*t);
         plus.push(mid);minus.push(mid);
       }
     }
     outside(minus);poly=plus;
   }
   inside(poly);
 }
 function split(poly,planes,inside,outside){
   if(planes.some(f=>poly.every(v=>f(v)<0)))return outside(poly);
   cut(poly,planes,inside,outside);
 }
 const paint=[0,27,1,2,4,9,10,25,5,30,14,17,7,8,22,11,33,34,18];
 for(const {mesh,mat,att,m,indices} of items){
   let material=k==='g12'?mat:k==='g87'?map87[mat]:palette[k][mat];
   if(material==null||material<0||k==='g12'&&[57,104].includes(mesh)||k==='g87'&&(mesh<120||[216,217,221,222,355,373,321].includes(mesh)))continue;
   const wheel=k==='g12'?[3,13,19,29].includes(mat)||mesh===86:
    k==='g80'?[3,9,10].includes(mat):k==='m5'?mesh>=5:k==='g87'?mesh>=420:k==='m8'?mesh>=27:
    k==='g30'?mat>=3&&mat<=6:k==='x3'?[86,87,91,92,93].includes(mesh):k==='x5'?mesh>=55&&mesh<=66||mesh>=71&&mesh<=74:mesh>=125&&mesh<=136;
   let idx=Uint32Array.from(indices);
   let ratio=wheel?.39:material===9?.85:material===10?1:[5,0,12,29].includes(material)?.23:.49;
   if(k==='g12')ratio=material===9?.97:[1,10,11,14,24,7,8,22,17].includes(mat)?.89:wheel?.48:ratio;
   if(k==='x6'||k==='x3')ratio*=.84;
   if(k==='g87')ratio=wheel?.22:material===9?.45:material===10?1:.13;
   if(k==='m8')ratio=wheel?.20:material===9?.48:material===10?.7:.125;
   if(k==='g30'&&mat===1)ratio=.34;
   if(k==='m5')ratio=mesh===2?.89:mesh>=9?.12:mesh===0?.12:mesh===3?.95:.52;
   if(idx.length>240&&ratio<1){
     const flags=['RegularizeLight','Permissive'];
     if(material===9&&k!=='m8'&&k!=='g87')flags.push('LockBorder');
     [idx]=opt.simplifyWithAttributes(idx,att.POSITION,3,att.NORMAL,3,[.028,.028,.028],null,3*Math.max(30,Math.floor(idx.length/3*ratio)),.055,flags);
   }
   const norm=new Matrix3().getNormalMatrix(m), vs=[];
   // Blend duplicate flat-shaded corners within each smooth panel of the F90.
   if(k==='m5'&&mesh===2){
     const groups=new Map(),normals=att.NORMAL.slice();
     for(let i=0;i<att.POSITION.length;i+=3){
       const key=att.POSITION.slice(i,i+3).join('/');
       if(!groups.has(key))groups.set(key,[]);
       groups.get(key).push(i);
     }
     for(const group of groups.values())for(const i of group){
       const n=new Vector3().fromArray(normals,i),out=new Vector3();
       for(const j of group){
         const a=new Vector3().fromArray(normals,j);
         if(a.dot(n)>.81)out.add(a);
       }
       out.normalize().toArray(att.NORMAL,i);
     }
   }
   const point=i=>{
    if(!vs[i]){
     const p=new Vector3().fromArray(att.POSITION,3*i).applyMatrix4(m),n=new Vector3().fromArray(att.NORMAL,3*i).applyNormalMatrix(norm);
     vs[i]=[(p.x-mid.x)*scale,(p.y-bounds.min.y)*scale,(p.z-mid.z)*scale,...n.toArray()];
    }
    return vs[i];
   };
   for(let j=0;j<idx.length;j+=3){
     const v=[point(idx[j]),point(idx[j+1]),point(idx[j+2])];
     let M=k==='m5'?palette.m5[mesh]:material;
     const mean=i=>(v[0][i]+v[1][i]+v[2][i])/3;
     const side=mean(0)<0?-1:1,x=Math.abs(mean(0)),y=mean(1),z=mean(2),left=side<0?1:2;
     const r=Math.hypot(z-(z<0?front:rear),y-radius);
     const hubZ=z<0?front:rear;
     if((wheel&&x>62&&r<radius+3||['m5','g30','x5','g12','x6'].includes(k)&&x>track-18&&r<radius-6)
         && v.every(q=>Math.hypot(q[2]-hubZ,q[1]-radius)<radius+2)){
       if(k==='g30'||k==='x5')M=M===13?13:M===4?4:19;
       if(k==='g12'&&M===23)M=4;
       if(k==='x6'&&M===1)M=19;
       if(k==='m8')M=mat===2?13:19;
       if(k==='x5'&&mat===8)M=19;
       if(k==='x3'&&mat===5)M=19;
       if(k==='m5')M=mesh===3?13:mesh>=9?29:19;
       emit(v,M,6+left+(z<0?0:2),k==='g12'?mesh:255);continue;
     }
     if(k==='m5'){

       if(mesh===3&&z>220&&y>80&&x>30)M=8;
       if(mesh===3&&y>110)M=10;

       if(mesh===3&&z< -224&&y>61&&y<95&&x>45)M=14;
     }
     if(k==='g80'&&mesh===21||k==='x3'&&mat===11&&z>0)M=8;
     if(k==='g87'&&[53,56,52,62].includes(mat)&&Math.abs(z)>208)M=z>0?8:14;
     if(k==='m8'&&[14,17,18].includes(mat)&&Math.abs(z)>212&&y<110)M=z>0?8:14;
     if(k==='g30'&&[7,18].includes(mat)&&Math.abs(z)>205&&y<120)M=z>0?8:14;
     if(k==='m8'&&mat===1||k==='g30'&&mat===9)M=4;
     if(k==='x6'&&mat===5&&z>0)M=8;
     if(k==='x3'&&mat===11&&z<0)M=14;
     if(k==='g87'&&mat===59&&z>220)M=7;
     if(k==='m8'&&Math.abs(z)<105&&M===8)M=30;
     if(k==='g30'&&z>0&&x<10&&M===8)M=1;
     if(M===11&&k!=='g12')M=1;
     if(M===34)M=10;
     const detail=k==='g12'?mesh:([8,7,22].includes(M)?100+({g87:105,g80:104,m5:99,m8:95,g30:101,x3:125,x5:126,x6:132})[k]:255);
     const write=(p,id)=>{
       if(k!=='m5'||mesh!==2)return emit(p,M,id,detail);
       // Split the F90 along actual planes. Assigning a whole triangle by its
       // centroid leaves a sawtooth silhouette on contrasting finishes.
       const finish=q=>emit(q,9,id,detail);
       const window=q=>emit(q,10,id===5||id===6?0:id,detail);
       const upper=q=>split(q,[v=>v[1]-114,v=>162-v[1],v=>v[2]+119,v=>217-v[2]],
         r=>split(r,[v=>side*v[0]-71],window,t=>
           split(t,[v=>-39-v[2]],window,u=>split(u,[v=>v[2]-105],window,finish))),finish);
       split(p,[v=>v[1]-34],upper,q=>emit(q,4,id,detail));
     },stationary=p=>write(p,0);
     if(!paint.includes(M)){stationary(v);continue;}
     if(x>width-2&&y>base-8&&y<base+28&&Math.abs(z-mirror)<23&&(x>width+1||M===30)){
       emit(v,(M===10||M===14)?30:M,10+left,detail);continue;
     }
     if(k==='g80'&&[8,9,10,11,42,43,45,46,17,18,47,48].includes(mesh)){
       write(v,left+([8,9,45,46,17,47].includes(mesh)?2:0));continue;
     }
     if(k==='g87'&&[357,375,356,374].includes(mesh)){write(v,left);continue;}
     if(k==='g80'&&mesh===19||k==='g87'&&mesh===348||k==='x5'&&mesh===10){write(v,6);continue;}
     if(k==='g80'&&mesh===24||k==='g87'&&mesh===339||k==='x5'&&mesh===13){write(v,5);continue;}
     const bonnet=p=>M===10?stationary(p):split(p,[q=>a-q[2],q=>q[2]+273,q=>q[1]-hood+6-.19*(q[2]-a),q=>87-Math.abs(q[0])+.045*(q[2]-a)],q=>write(q,6),stationary);
     const trunk=p=>M===10&&!suv?stationary(p):split(p,[q=>q[2]-tz+(suv?(q[1]-tail)*.48:0),q=>q[1]-(suv?74:70),q=>(suv?79:68)-Math.abs(q[0])],q=>write(q,5),bonnet);
     const doors=p=>split(p,[q=>side*q[0]-width+(M===5||M===0||M===27?29:16)+.44*Math.max(0,q[1]-base),q=>q[2]-a-.98*Math.max(0,q[1]-base),q=>c-q[2]-.64*Math.max(0,93-q[1])-.28*Math.max(0,q[1]-base),q=>q[1]-sill,q=>roof-7-q[1]],q=>coupe?write(q,left):cut(q,[t=>b-t[2]],f=>write(f,left),f=>write(f,left+2)),trunk);
     split(v,[q=>q[1]-roof+14,q=>54-q[0],q=>54+q[0],q=>q[2]+29,q=>45-q[2]],q=>emit(q,34,13),doors);
   }
 }

 // Fill the newly exposed cavities and provide a retracting roof where the glass is baked in.
 function quad(a,b,c,d,mat,id,n=[0,1,0]){emit([a,b,c,d].map(p=>[...p,...n]),mat,id);}
 function box(x,y,z,w,h,l,mat,id=0){
   const X=x+w,Y=y+h,Z=z+l;
   quad([x,Y,z],[x,Y,Z],[X,Y,Z],[X,Y,z],mat,id);
   for(const i of [x,X])quad([i,y,z],[i,Y,z],[i,Y,Z],[i,y,Z],mat,id,[i===x?-1:1,0,0]);
   for(const i of [z,Z])quad([x,y,i],[X,y,i],[X,Y,i],[x,Y,i],mat,id,[0,0,i===z?-1:1]);
 }
 box(-64,54,-245,128,hood-81,111,4);
 box(-33,hood-27,-229,66,7,78,2);
 for(let j=0;j<6;j++)box(-27,hood-20,-220+j*11,54,1.6,2,18);
 box(-55,52,185,110,14,72,0);
 box(-78,sill,a+12,156,8,200,0);
 if(!stats[13])box(-50,roof-4,-28,100,3,71,34,13);
 if(['g80','m5','x5','g30','m8'].includes(k)){
   const [yp,zp]=({g80:[60,291],m5:[64,290],x5:[111,283],g30:[87,285],m8:[71,281]})[k];
   quad([-28,yp-7,zp],[28,yp-7,zp],[28,yp+7,zp],[-28,yp+7,zp],33,yp>=70?5:0,[0,0,1]);
 }
 if(['g80','m5'].includes(k))for(const sign of [-1,1]){
   box(40*sign-24,sill+10,-42,48,13,55,5);
   box(40*sign-24,sill+20,7,48,60,11,5);
   box(40*sign-15,sill+80,8,30,16,10,5);
 }
 // Retain readable enamel on the rear roundel after atlas removal.
 if(k!=='g12'){
   const [y,z]=({g87:[116,280],g80:[108,278],m5:[107,283],m8:[100,282],g30:[109,284],x3:[141,284],x5:[137,282],x6:[133,286]})[k];
   const disc=[];
   for(let i=0;i<24;i++){
     const a=2*Math.PI*i/24;
     disc.push([4.8*Math.cos(a),y+4.8*Math.sin(a),z,0,0,1]);
   }
   emit(disc,11,5,y);
 }
 // Store relative travel separately for every side pane.
 for(const id of [1,2,3,4]){
   const pane=parts[1].v.filter(v=>v[8]===id);
   const lo=Math.min(...pane.map(v=>v[1])),hi=Math.max(...pane.map(v=>v[1]));
   for(const v of pane)v[7]=Math.round(255*(v[1]-lo)/Math.max(1,hi-lo));
 }
 const buffers=[],head=Buffer.alloc(36);
 head.write('AG02');
 rig.forEach((x,i)=>head.writeInt16LE(x*4,4+i*2));buffers.push(head);
 for(const part of parts){
   const nv=part.v.length,ni=part.idx.length,buf=Buffer.alloc(8+12*nv+2*ni);
   buf.writeUInt32LE(nv);buf.writeUInt32LE(ni,4);
   part.v.forEach((v,i)=>{
     const o=8+i*12;
     for(let a=0;a<3;a++){buf.writeInt16LE(v[a],o+a*2);buf.writeInt8(v[a+3],o+6+a);buf[o+9+a]=v[a+6];}
   });
   if(nv>65535||ni>196605) throw Error(k+' exceeds renderer limits');
   else part.idx.forEach((v,i)=>buf.writeUInt16LE(v,8+12*nv+i*2));
   buffers.push(buf);
 }
 console.log(k,parts.map(p=>p.v.length+'v '+p.idx.length/3+'t').join(' + '),Object.values(stats).join(' '));
 fs.writeFileSync(new URL('vehicle_'+k+'.wad',dir),pack(Buffer.concat(buffers)));
}
if(!run.length)fs.writeFileSync(new URL('credits.txt',import.meta.url),credits.join('\n'));

