'use strict';

// Shared vertex animation in vehicle coordinates, before each scene projects it.
function rig(packed) {
  return `
attribute vec3 a_position;
${packed ? '' : 'attribute vec3 a_normal; attribute vec2 a_texcoord;'}
attribute highp vec4 a_color;
uniform mat4 u_mv;
uniform mat4 u_normal;
uniform vec4 u_spin;
uniform vec4 u_doors;
uniform vec4 u_roofMirrors;
uniform vec2 u_lids;
uniform vec4 u_orbit;
uniform vec4 u_axles; // left/right road wheel angles, velocity, spray strength
uniform vec3 u_ride; // suspension displacement at each axle, body roll
varying vec4 v_col;
varying vec3 v_n;
varying vec3 v_eye;
mat2 rotate2(float a) {
  float c=cos(a), s=sin(a);
  return mat2(c,s,-s,c);
}
void main(){
  vec3 p=a_position*256.02416;
  ${packed ? `
  // Inverse of packVehicle in pacific_mesh.js.
  highp vec3 bytes=floor(a_color.x/vec3(65536.,256.,1.));
  vec3 n=(mod(bytes,256.)-127.)/127.;
  highp float word=a_color.y;
  vec4 data=vec4(floor(word/4096.),mod(floor(word/16.),256.),a_color.z,mod(word,16.));
  vec2 axis=(vec2(floor(a_color.w/1024.),mod(a_color.w,1024.))-vec2(256.,1024.))*.5;
  ` : `
  vec3 n=a_normal;
  vec4 data=a_color;
  vec2 axis=a_texcoord;
  `}
  v_uv=p.xy;
  v_col=data;
  float id=data.w;
  v_col.z=p.z;
  if(data.x==33.) v_uv.y-=data.z;
  if(id>=7. && id<=10.) {
    bool front=id<9., left=axis.x<0.;
    vec2 phase=front?u_spin.zw:u_spin.xy;
    mat2 spin=rotate2(left?phase.x:phase.y);
    mat2 steer=rotate2(front?(left?u_axles.x:u_axles.y):0.);
    vec3 hub=vec3(axis.x,data.z,axis.y);
    p-=hub;
    if(data.x==11.) v_uv=p.zy;
    v_col.y=length(p.yz);
    p.zy=spin*p.zy;
    n.zy=spin*n.zy;
    p.xz=steer*p.xz;
    n.xz=steer*n.xz;
    p+=hub;
    v_col.z=p.z;
    if(data.x!=11.) v_uv=p.xy;
  } else {
    if(id==13.) {
      float slide=u_roofMirrors.x;
      float tilt=u_roofMirrors.y*(1.-smoothstep(0.,.08,slide));
      mat2 lift=rotate2(-.205*tilt);
      p.yz=axis+lift*(p.yz-axis);
      n.yz=lift*n.yz;
      p.y-=7.*smoothstep(0.,.1,slide);
      p.z+=78.*slide;
    } else if(id==5. || id==6.) {
      mat2 hinge=rotate2(id==5.?-1.43*u_lids.x:1.08*u_lids.y);
      p.yz=axis+hinge*(p.yz-axis);
      n.yz=hinge*n.yz;
    } else if(id>0.) {
      bool left=axis.x<0.,front=id<3. || id>10.;
      float side=left?-1.:1.;
      if(id>10.) {
        mat2 fold=rotate2(side*1.42*(left?u_roofMirrors.z:u_roofMirrors.w));
        vec2 foot=vec2(axis.x,data.z-283.);
        p.xz=foot+fold*(p.xz-foot);
        n.xz=fold*n.xz;
      } else if(data.x==10.) {
        // Glass uses local height above the belt for the moving top edge.
        v_col.y=data.y/255.;
      }
      vec2 swing=front?u_doors.xy:u_doors.zw;
      float travel=left?swing.x:swing.y;
      mat2 hinge=rotate2(-side*travel*(front?1.16:1.09));
      p.xz=axis+hinge*(p.xz-axis);
      n.xz=hinge*n.xz;
    }
    mat2 pitch=rotate2((u_ride.y-u_ride.x)/369.);
    mat2 roll=rotate2(u_ride.z);
    vec3 pivot=vec3(0.,48.,-106.);
    p-=pivot;
    p.xy=roll*p.xy;
    n.xy=roll*n.xy;
    p.yz=pitch*p.yz;
    n.yz=pitch*n.yz;
    p+=pivot;
    p.y+=u_ride.x;
  }
`;
}

const plate = `
// Screen-sized enamel stripes and a slanted block M on the plate.
vec3 mPlate(vec2 p) {
  p.x-=.46*p.y;
  vec3 ink=vec3(.019,.026,.04);
  float edge=1.-smoothstep(5.35,6.15,abs(p.y));
  float bars=smoothstep(-16.5,-15.7,p.x)*(1.-smoothstep(-3.7,-2.9,p.x));
  vec3 stripes=mix(vec3(.035,.7,1.),vec3(.08,.21,.83),smoothstep(-12.1,-11.6,p.x));
  stripes=mix(stripes,vec3(1.,.048,.084),smoothstep(-7.8,-7.3,p.x));
  ink=mix(ink,stripes,edge*bars);
  float x=abs(p.x-6.9);
  float leg=band(x-7.,1.97);
  float valley=1.-smoothstep(2.7,3.6,abs(p.y-1.96*x+6.3));
  float middle=1.-smoothstep(1.4,2.1,x);
  return mix(ink,vec3(.98,.99,1.),edge*max(leg,max(valley,middle*step(p.y,-1.))));
}
`;

module.exports = { rig, plate };
