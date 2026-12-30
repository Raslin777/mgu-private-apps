import { Matrix4,Vector3,Quaternion,Box3 } from "three";
import fs from 'node:fs';
export function load(file) {
 const src=fs.readFileSync(new URL(file,import.meta.url)), end=20+src.readUInt32LE(12), gltf=JSON.parse(src.toString('utf8',20,end)), buffer=src.subarray(end+8);
 const read=i=>{
  const acc=gltf.accessors[i],view=gltf.bufferViews[acc.bufferView];
  const Type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array,5121:Uint8Array}[acc.componentType],size={VEC2:2,VEC3:3,VEC4:4,SCALAR:1}[acc.type];
  if(!Type||!size||view.byteStride && view.byteStride!=Type.BYTES_PER_ELEMENT*size)throw Error('format');
  return new Type(buffer.buffer,buffer.byteOffset+(view.byteOffset||0)+(acc.byteOffset||0),acc.count*size)
 };
 let items=[],bounds=new Box3();
 function visit(i,parent=new Matrix4()){
  const n=gltf.nodes[i],m=new Matrix4();
  if(n.matrix)m.fromArray(n.matrix);else m.compose(new Vector3(...(n.translation||[0,0,0])),new Quaternion(...(n.rotation||[0,0,0,1])),new Vector3(...(n.scale||[1,1,1])));
  m.premultiply(parent);
  if(n.mesh!==undefined)for(const prim of gltf.meshes[n.mesh].primitives) {
   const att=Object.fromEntries(Object.entries(prim.attributes).map(([k,a])=>[k,read(a)])), indices=read(prim.indices);
   let box=new Box3();for(let j=0;j<att.POSITION.length;j+=3) box.expandByPoint(new Vector3().fromArray(att.POSITION,j).applyMatrix4(m));bounds.union(box);
   items.push({mesh:n.mesh,prim,att,indices,m,box,mat:prim.material,name:gltf.materials[prim.material].name});
  }
  for(const child of n.children||[])visit(child,m);
 }
 for(const i of gltf.scenes[gltf.scene||0].nodes)visit(i);
 return {items,bounds,gltf,buffer};
}
