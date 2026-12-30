'use strict';

// Pacific GT shaders. The scenery is path traced offline, from the driver's
// own direction, onto shapes that match what those pictures show. A pixel
// here is one lookup, a change of light, haze and the film curve.
//
// Units are metres: x right of the lane centre, y above the asphalt, z ahead
// of the camera. Surfaces work in linear light and are encoded by show().
// The sky, far hills, car plates and gauge already hold display values.
const FOCAL = 1650; // panel pixels
const EYE = 1.62; // camera height
const HORIZON = 206; // panel row
const LAMPS = '14.5'; // metres ahead where the light leaves the car

const head = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
float sat(float x) { return clamp(x,0.,1.); }
float sq(float x) { return x*x; }
float band(float d,float w) { return 1.-smoothstep(w-.6,w+.6,abs(d)); }
float grain(vec2 p) { return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))))-.5; }
`;

// One projection and one road curve for every moving part. The camera stays
// level, so verticals remain vertical and the horizon never leaves its row.
const space = head + `
uniform mat4 u_mvp;
uniform float u_odo; // metres, wraps every 3840
uniform vec2 u_road; // bend, wetness
vec4 project(vec3 p) {
  float k=.02/1295.5;
  return u_mvp*vec4(${FOCAL}.*p.x*k,(${FOCAL}.*(p.y-${EYE})+${323 - HORIZON}.*p.z)*k,5.06-.02*p.z,1.);
}
float bendX(float z) {
  float q=max(0.,z-11.);
  return u_road.x*q*q/(150.+2.5*q);
}
// The rock stands back from the road in the distance, which opens its face
// to the view. The verge widens with it.
uniform vec4 u_haze; // light in the air, density per kilometre
// What the air lets through. It changes slowly, so the vertices carry it.
vec3 airAt(float z) { return exp(-max(z,0.)*.001*u_haze.w*vec3(.80,1.,1.26)); }
float wide(float x,float z) { return x<2.1?x:x+.046*max(0.,z-24.)*min(1.,(x-2.1)*.17); }
`;

const light = head + `
uniform vec3 u_sunc; // direct light
uniform vec3 u_sund; // direction to the sun or moon, z ahead
uniform vec3 u_amb; // skylight
uniform vec4 u_haze; // light in the air, density per kilometre
// Fitted to the film curve the scene was graded with, within two levels.
vec3 show(vec3 c) {
  c=mix(c,vec3(dot(c,vec3(.33,.42,.25))),.3575);
  vec3 v=c*(c+42.95)/(c*(.6883*c+44.11)+9.02);
  return clamp(v*1.4556-dot(v,vec3(.33,.42,.25))*.4556,0.,1.);
}
vec3 haze(vec3 c,vec3 air) { return mix(u_haze.rgb,c,air); }
`;

// The pictures hold afternoon light. Shaded asphalt, soil and rock are four to
// six times darker than the same surface in the sun, so brightness tells the
// two apart and each kind takes the light of the present hour. In the
// afternoon both factors are one and the picture is shown as it is.
const relit = `
uniform vec3 u_lit;
uniform vec3 u_shade;
vec3 relight(vec3 c,vec2 edge,vec3 lit,out vec3 bare) {
  // edge: brightness in full shade, and its distance to full sun in stops.
  // An even ramp between them never swaps the order of two tones.
  float s=sat(log2(dot(c,vec3(.33,.42,.25))/edge.x+.001)/edge.y);
  // Headlights fill the shadows of the afternoon.
  bare=c*mix(3.2,1.,s);
  return c*mix(u_shade,lit,s);
}
`;

// Two dipped lobes, a hard upper cut-off and a narrow main beam. d is metres
// ahead of the lamps. They follow the steering, like the car's own.
const lamps = `
uniform vec4 u_beams; // left dipped, right dipped, main, signed steering
const vec3 LED=vec3(1.,.965,.90);
float beam(float x,float d,float h) {
  if(d<=0. || u_beams.x+u_beams.y+u_beams.z<.004) return 0.;
  float aim=u_beams.w*(.4+min(5.5,.10*d));
  vec2 k=(vec2(x-aim)+vec2(.72,-.72))/(1.15+.125*d);
  vec2 g=1./(1.+1.7*k*k);
  float low=dot(g*g,u_beams.xy)*(1.-smoothstep(30.,66.,d))*(1.-smoothstep(.55,1.35+.012*d,h));
  float m=(x-.7*aim)/(2.3+.07*d);
  float high=1.45*u_beams.z*exp(-m*m)*(1.-smoothstep(80.,220.,d))*(1.-smoothstep(1.6+.05*d,4.8+.09*d,h));
  float spill=.26*(u_beams.x+u_beams.y+u_beams.z)*exp(-abs(x-aim)*.17)*(1.-smoothstep(12.,44.,d))*(1.-smoothstep(.9,2.6,h));
  return (1.9*low+1.6*high+spill)*smoothstep(0.,4.,d)*(26./(20.+d));
}
`;

// Sky, far hills and sea fill the panel behind the scene. They are flat to
// the camera, so they need no mesh. Covered pixels leave early.
const PACIFIC_BG = light + `
varying vec2 v_uv;
uniform float u_inset;
uniform sampler2D u_sky; // rows: day, dusk, night, rain
uniform sampler2D u_hills; // rows: dusk, night, rain
uniform sampler2D u_ridge; // by day, and the outline they all share
uniform sampler2D u_ocean;
uniform float u_odo;
uniform vec2 u_road;
uniform vec4 u_times; // rows A and B, blend, rain
uniform vec3 u_zenith;
uniform vec4 u_drift; // sea time, lighthouse beam angle, night, unused
uniform float u_gloom; // rain at night keeps the night dark
vec4 hour(sampler2D t,vec2 p) {
  vec4 c=texture2D(t,vec2(p.x,(p.y+u_times.x)*.25));
  if(u_times.z>.004) c=mix(c,texture2D(t,vec2(p.x,(p.y+u_times.y)*.25)),u_times.z);
  if(u_times.w>.004) c=mix(c,texture2D(t,vec2(p.x,(p.y+3.)*.25))*vec4(vec3(u_gloom),1.),u_times.w);
  return c;
}
vec3 range(vec2 p,vec3 day,float row) { return row<.5?day:texture2D(u_hills,vec2(p.x,(p.y+row-1.)/3.)).rgb; }
vec4 ridge(vec2 p) {
  vec4 d=texture2D(u_ridge,p);
  vec3 c=range(p,d.rgb,u_times.x);
  if(u_times.z>.004) c=mix(c,range(p,d.rgb,u_times.y),u_times.z);
  if(u_times.w>.004) c=mix(c,range(p,d.rgb,3.)*u_gloom,u_times.w);
  return vec4(c,d.a);
}
vec4 waves(vec2 w,float q) {
  float t=q*q*.00037, n=floor(3840./t+.5);
  // Whole tiles in 3840 m, so the odometer can wrap. Past that nothing moves.
  float v=n>.5?(w.y+u_odo)*n/3840.:w.y/t;
  return texture2D(u_ocean,vec2(w.x/(.115*q)+u_drift.x*.009,v+u_drift.x*.011));
}
void main() {
  vec2 p=v_uv*vec2(1920.,646.+2.*u_inset)-vec2(0.,u_inset);
  // The dial, the near road and the near wall always cover these pixels.
  vec2 r=p-vec2(960.,2530.);
  float dy=p.y-${HORIZON}.;
  if(dot(r,r)<4380000. || (dy>70. && p.x>780.) || p.x>1420.+max(0.,u_road.x)*160.) { gl_FragColor=vec4(0.,0.,0.,1.); return; }
  // The far shore turns with the car.
  float pan=470.*(u_road.x+.42);
  vec2 s=vec2(p.x-pan,p.y);
  vec3 col=vec3(0.);
  vec4 hill=vec4(0.);
  if(abs(p.y-164.)<87. && s.x>322.) hill=ridge(vec2((s.x-320.)/1024.,(p.y-76.)/176.));
  if(dy<1. && hill.a<.996) {
    col=hour(u_sky,vec2((s.x+320.)/2560.,(clamp(p.y,0.,206.)+2.)/212.)).rgb;
    if(u_drift.z>.02) {
      // Stars thin out toward the horizon and twinkle a little.
      vec2 g=s*.105, c=floor(g), f=fract(g)-.5;
      float h=fract(sin(dot(c,vec2(127.1,311.7)))*43758.5453), k=fract(h*91.7);
      float d=length(f-(vec2(k,fract(h*37.3))-.5)*.7);
      float m=step(.80,h)*(.35+.65*k)*(1.-smoothstep(.03,.12+.05*k,d));
      col+=vec3(.85,.92,1.)*m*(.75+.25*sin(u_drift.x*2.+h*60.))*u_drift.z*(1.-u_times.w)*sat(1.-p.y/196.);
      // A lighthouse on the point. The lamp turns once every ten seconds.
      vec2 l=s-vec2(452.,201.);
      if(abs(l.y)<60.) {
        float dark=u_drift.z*(1.-.4*u_times.w), cs=cos(u_drift.y), facing=pow(sat(sin(u_drift.y)),24.);
        float reach=l.x*sign(cs)/(abs(cs)+.06);
        float ray=exp(-abs(l.y+.02*l.x)*(.55/(1.+abs(l.x)*.016)))*step(0.,l.x*cs)*exp(-reach*.0052);
        col+=dark*vec3(1.,.93,.76)*(.20*ray*abs(cs)+exp(-dot(l,l)*.20)*(.35+2.2*facing)+facing*.45*exp(-length(l)*.085));
      }
    }
  } else if(hill.a<.996) {
    // Unproject to the sea, 44 m below the lens.
    float z=${Math.round(FOCAL * 43.62)}./dy;
    vec2 w=vec2((s.x-960.)*z/${FOCAL}.,z);
    // Two neighbouring octaves of waves, blended, so crests keep their size
    // on the panel from the surf to the horizon and still travel with the car.
    float o=log2(z/300.), k=fract(o);
    vec4 a=mix(waves(w,exp2(floor(o))*300.),waves(w,exp2(floor(o)+1.)*300.),k);
    float look=sat(dy*.0040);
    float crest=(a.g-.5)*2.2+(a.r-.5)*1.1;
    float f=sat(.80-.80*look+crest*(.46+.62*look));
    vec3 air=mix(u_haze.rgb*vec3(.80,.88,.90),u_zenith*vec3(1.3,1.6,1.5),.30+.35*look);
    vec3 deep=(vec3(.05,.36,.50)*u_zenith+vec3(.003,.012,.014)*u_sunc)*(.55+.5*sat(a.b));
    vec3 lin=mix(deep,air,f);
    lin+=(u_haze.rgb*.35+u_sunc*.10)*smoothstep(.45,1.1,crest)*sat(1.2-look)*.6;
    lin*=1.-.30*u_times.w;
    lin=mix(lin,u_haze.rgb*(1.-.12*u_times.w),.62*exp(-dy*.026));
    col=show(lin);
  }
  col=mix(col,hill.rgb,hill.a);
  gl_FragColor=vec4(col+grain(p)*.012,1.);
}`;

// Instruments sit just in front of the lens, in panel pixels.
const PACIFIC_FLAT_VS = head + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
varying vec2 v_uv;
varying float v_value;
void main() {
  v_uv=a_texcoord;
  v_value=a_color.x;
  float d=.04;
  gl_Position=u_mvp*vec4((a_position.x-960.)*d/1295.5,(323.-a_position.y)*d/1295.5,5.06-d,1.);
}`;

// The rock face. Its shape is what the camera of the picture saw, so rock and
// texture always line up. Each half of 128 m has a picture of its own, and
// slow drifts in place and tone keep the copies from looking alike. Rock high
// above the road only comes into view far ahead, where a pixel covers more of
// it, so the picture narrows in two steps on the way up.
const PACIFIC_CLIFF_VS = space + `
attribute vec3 a_position; // x + 32 column, height + 64 (step + 4 copy + 16 half), z
varying vec2 v_uv; // rows from two up lie in the second texture
varying vec3 v_pos;
varying vec2 v_mat; // tone, fade
varying vec3 v_air;
void main() {
  float col=floor(a_position.x/32.), kind=floor(a_position.y/64.);
  vec3 a=vec3(a_position.x-32.*col,a_position.y-64.*kind,a_position.z);
  float second=step(16.,kind), copy=floor((kind-16.*second)/4.), rise=kind-16.*second-4.*copy;
  float turn=mod(u_odo+52.-64.*second,128.)-52.;
  float z=a.z-turn, s=z+u_odo;
  vec3 p=vec3(wide(a.x,z)+.42*sin(s*.00818123)+.28*sin(s*.02454369)+bendX(z),a.y,z);
  gl_Position=project(p);
  float u=.0006+.9988*col/(copy<.5?135.:copy<1.5?51.:copy<2.5?25.:17.);
  float row=a.y<5.?1024.-(a.y-.2)*72.9166667:a.y<12.?674.-(a.y-5.)*40.:a.y<24.?394.-(a.y-12.)*19.1666667:164.-(a.y-24.)*8.2;
  float both=(u+1.-second)*.5;
  v_uv=rise<.5?vec2(u,(row-392.*second)/1024.):rise<1.5?vec2(both,(row-394.)/1024.):vec2(both,2.+row/512.);
  v_pos=p;
  v_air=airAt(z);
  v_mat=vec2(1.+.075*sin(s*.01636246+1.)+.045*sin(s*.0490874),1.-smoothstep(330.,425.,z));
}`;
const PACIFIC_CLIFF = light + relit + lamps + `
uniform sampler2D u_rocka;
uniform sampler2D u_rockb;
uniform vec2 u_road;
varying vec2 v_uv;
varying vec3 v_pos;
varying vec2 v_mat;
varying vec3 v_air;
void main() {
  vec3 t;
  if(v_uv.y<1.5) t=texture2D(u_rocka,v_uv,-.4).rgb;
  else t=texture2D(u_rockb,v_uv-vec2(0.,2.),-.4).rgb;
  vec3 c=t*t*(1.8*v_mat.x);
  vec3 bare, lin=relight(c,vec2(.055,3.6),u_lit,bare);
  lin*=1.-.30*u_road.y;
  lin+=bare*LED*beam(v_pos.x,v_pos.z-${LAMPS},v_pos.y)*.85;
  gl_FragColor=vec4(show(haze(lin,v_air)),v_mat.y);
}`;

// The car stands between the sun and the ground. Two upright prisms, body and
// cabin, are pulled along the light. q is the place in the car's own frame.
const shadow = `
uniform vec3 u_sund;
uniform vec4 u_pose; // car x, z, sine and cosine of its yaw
uniform vec3 u_cast; // what is left of sunlit ground in the car's shadow
float swept(vec2 q,vec2 v,vec2 e,float r) {
  vec2 a=q/e, b=v/e;
  q-=v*sat(dot(a,b)/dot(b,b));
  vec2 d=abs(q)-e+r;
  return length(max(d,0.))+min(max(d.x,d.y),0.)-r;
}
vec2 carFrame(vec2 p) { p-=u_pose.xy; return vec2(p.x*u_pose.w-p.y*u_pose.z,p.x*u_pose.z+p.y*u_pose.w); }
float shadowed(vec2 q) {
  vec2 l=-u_sund.xz/max(u_sund.y,.12);
  l=vec2(l.x*u_pose.w-l.y*u_pose.z,l.x*u_pose.z+l.y*u_pose.w);
  float body=swept(q-l*.16,l*.66,vec2(.90,2.34),.34);
  float cabin=swept(q-l*.80-vec2(0.,-.42),l*.52,vec2(.62,1.02),.30);
  float far=.05+.10*sat(length(q)*.2-.3);
  return max(1.-smoothstep(-far,far,body),1.-smoothstep(-far*1.6,far*1.6,cabin));
}
`;

// Road, verges and everything small that grows or lies there.
const PACIFIC_GROUND_VS = space + `
attribute vec3 a_position;
varying vec4 v_pos; // lane x, world x, depth, station
varying vec2 v_uv;
varying vec3 v_air;
void main() {
  float z=a_position.z-mod(u_odo,64.), x=wide(a_position.x,z)+bendX(z);
  gl_Position=project(vec3(x,a_position.y,z));
  v_pos=vec4(a_position.x,x,z,z+u_odo);
  v_air=airAt(z);
  float dip=.4*clamp(a_position.x-7.7,0.,1.);
  v_uv=vec2((a_position.x+8.9)/17.8,1.-a_position.z/64.-(a_position.y+dip)*.0735095);
}`;
const PACIFIC_GROUND = light.replace('uniform vec3 u_sund; // direction to the sun or moon, z ahead\n', '') + relit + lamps + shadow + `
uniform sampler2D u_ground;
uniform sampler2D u_grit;
uniform vec2 u_road;
uniform vec4 u_times;
uniform vec4 u_tail; // running light, brake, left and right indicator
uniform vec3 u_puddle; // cabin light through open doors: strength left, right, unused
uniform vec3 u_cabin;
uniform vec3 u_zenith;
uniform float u_rainTime;
varying vec4 v_pos;
varying vec2 v_uv;
varying vec3 v_air;
void main() {
  float x=v_pos.x,z=v_pos.z,s=v_pos.w;
  vec3 t=texture2D(u_ground,v_uv,-.3).rgb;
  vec3 c=t*t*1.3;
  float road=smoothstep(-5.60,-5.52,x)*(1.-smoothstep(2.05,2.13,x));
  // Single stones in the asphalt, only where they are larger than a pixel.
  float g=.5;
  float close=1.-smoothstep(13.,34.,z);
  if(close>.01 || u_road.y>.01) {
    g=texture2D(u_grit,vec2(x,s)*.5).g;
    c*=1.+close*(g-.5)*mix(.75,1.15,road);
  }
  vec3 lit=u_lit;
  vec2 q=carFrame(vec2(v_pos.y,z));
  float shade=1.;
  if(dot(q,q)<130.) {
    lit=mix(lit,u_cast,shadowed(q));
    vec2 e=abs(q)-vec2(.80,2.14);
    float under=length(max(e,0.))+min(max(e.x,e.y),0.);
    shade=(1.-.88*(1.-smoothstep(-.42,.40,under)))*(1.-.42*exp(-max(under,0.)*1.7));
  }
  // Paint is brighter in shade than asphalt is in the sun.
  float paint=1.-smoothstep(.035,.065,min(abs(x-1.86),min(abs(x+5.36),abs(abs(x+1.8)-.12))));
  vec2 edge=mix(vec2(.022,3.8),mix(vec2(.018,2.2),vec2(.09,2.4),paint),1.-smoothstep(2.2,2.5,max(x,-x-3.45)));
  vec3 bare, lin=relight(c,edge,lit,bare)*shade;
  float film=0.;
  if(u_road.y>.01) {
    film=u_road.y*road*sat(.45+.9*g);
    lin*=1.-u_road.y*mix(.30,.50,road);
  }
  float ahead=z-${LAMPS};
  float beamlit=beam(v_pos.y,ahead,0.);
  lin+=bare*LED*beamlit*(1.35-.4*film);
  // At this height the surface mirrors the sky even when dry.
  float low=${EYE}/max(z,1.);
  float graze=pow(1.-sat(low*4.2),3.)*road;
  float mirror=graze*.055+film*(.07+.36*graze);
  if(mirror>.002) {
    float px=960.+v_pos.y*${FOCAL}./z+(g-.5)*(16.+50.*film);
    if(film>.01) px+=6.*film*sin(s*9.+u_rainTime*21.)*sin(x*13.-u_rainTime*17.);
    float up=sat(low*${FOCAL}./206.);
    // The rock face stands in the mirror right of this line.
    float wall=smoothstep(-26.,26.,px-(960.+560.*u_road.x+62.*up+70.));
    vec3 sky=mix(u_haze.rgb,u_zenith,sat(up*1.1));
    vec3 rock=vec3(.62,.50,.37)*mix(u_shade,u_lit,.55);
    lin+=mix(sky,rock,wall)*mirror*(.30+.70*shade);
  }
  // Lamps in the surface: a sheen when dry, long streaks when wet.
  if(dot(q,q)<130.) {
    float side=abs(abs(q.x)-.64);
    float back=-q.y-2.2;
    if(back>-1.1) {
      float streak=exp(-side*(3.6-1.7*film)-max(back,0.)*(1.15-.86*film))*smoothstep(-1.1,1.,back);
      vec3 red=vec3(1.,.028,.010)*(u_tail.x*.12+u_tail.y*.80);
      vec3 amber=vec3(1.,.36,.02)*(q.x<0.?u_tail.z:u_tail.w);
      lin+=(red+amber)*streak*(.10+.95*film*(.35+1.3*g));
    }
    float sill=exp(-sq((abs(q.x)-1.55)*1.25)-sq((q.y+.10)*.95));
    lin+=(u_cabin*.55+vec3(.22,.25,.29))*sill*(q.x<0.?u_puddle.x:u_puddle.y)*.40*sat(1.12-3.*u_amb.g);
  }
  gl_FragColor=vec4(show(haze(lin,v_air)),1.-smoothstep(360.,440.,z));
}`;

// Pressed steel beam, weathered posts, reflectors.
const PACIFIC_RAIL_VS = space + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
attribute vec4 a_color; // station, kind, reflector tint, unused
varying vec4 v_mat;
varying vec3 v_pos;
varying vec2 v_uv;
varying vec3 v_air;
void main() {
  float z=a_position.z;
  if(a_color.y>.5) z+=mod(a_color.x-u_odo,240.);
  float s=z+u_odo;
  vec3 p=vec3(a_position.x+bendX(z),a_position.y,z);
  gl_Position=project(p);
  v_mat=vec4(a_color.y,a_color.z,0.,a_color.y>.5?1.-smoothstep(190.,232.,z):1.-smoothstep(300.,415.,z));
  v_pos=p;
  v_air=airAt(z);
  // The picture was taken 24 degrees off the road, 16 m of rail wide.
  v_uv=a_color.y>2.5?a_texcoord:vec2(((a_position.x+6.75)*.9135455+s*.4067366)/6.507786,.85-a_position.y);
}`;
const PACIFIC_RAIL = light + relit + lamps + `
uniform sampler2D u_rail;
uniform vec2 u_road;
varying vec4 v_mat;
varying vec3 v_pos;
varying vec2 v_uv;
varying vec3 v_air;
void main() {
  float z=v_pos.z, lit=beam(v_pos.x,z-${LAMPS},v_pos.y);
  vec3 lin;
  if(v_mat.x<2.5) {
    vec3 t=texture2D(u_rail,v_uv).rgb, c=t*t*1.8;
    lin=c*mix(u_shade,u_lit,.6);
    lin+=(c+.05)*LED*lit*1.3;
  } else {
    float d=dot(v_uv,v_uv);
    if(d>1.) discard;
    vec3 tint=v_mat.y<.5?vec3(1.,.97,.9):vec3(1.,.42,.05);
    // Retroreflectors throw the beam straight back.
    lin=tint*(.10*(u_amb+.3*u_sunc)+3.6*min(1.,lit*2.6)*(1.-.5*d));
  }
  gl_FragColor=vec4(show(haze(lin,v_air)),v_mat.w);
}`;

// Shrubs and grasses on cards. Their shadows are part of the ground picture,
// so the cards repeat with it. Every copy hides a few and shifts the tone.
const PACIFIC_PLANT_VS = space + shadow + `
attribute vec3 a_position; // x, y, depth of this copy
attribute vec2 a_texcoord;
attribute vec4 a_color; // variant, height above the foot, seed, station
uniform vec4 u_drift;
varying vec2 v_uv;
varying vec4 v_mat;
varying vec3 v_pos;
varying vec3 v_air;
void main() {
  float z=a_position.z-mod(u_odo,64.);
  float copy=floor((z+u_odo-a_color.w+32.)/64.);
  float seed=fract(sin(a_color.z*91.7+mod(copy,60.)*12.9898)*43758.5453);
  // Cards far away are a pixel or two. Drop them before rasterising.
  if(z>330. || z<2.2 || seed<.16) { gl_Position=vec4(2.,2.,2.,1.); return; }
  float sway=a_color.y*a_color.y*.030;
  vec3 p=vec3(wide(a_position.x,z)+bendX(z)+sway*sin(u_drift.x*1.9+a_color.z*40.+z*.1),a_position.y,z);
  gl_Position=project(p);
  // Tested a little nearer than it stands, so the ground in front does not
  // cut a straight line through the lowest blades.
  vec4 near=project(vec3(p.xy,z-min(.8,z*.06)));
  gl_Position.z=near.z/near.w*gl_Position.w;
  vec2 q=carFrame(vec2(a_position.x+bendX(z),z));
  v_uv=a_texcoord;
  v_mat=vec4(.88+.26*fract(seed*7.3),1.-smoothstep(230.,325.,z),a_color.y,dot(q,q)<130.?shadowed(q)*(1.-smoothstep(.5,1.1,a_color.y)):0.);
  v_pos=p;
  v_air=airAt(z);
}`;
const PACIFIC_PLANT = light + relit + lamps + `
uniform vec3 u_cast;
uniform sampler2D u_plants;
varying vec2 v_uv;
varying vec4 v_mat;
varying vec3 v_pos;
varying vec3 v_air;
void main() {
  vec4 a=texture2D(u_plants,v_uv,-.8);
  if(a.a<.28) discard;
  vec3 c=a.rgb*a.rgb*(1.8*v_mat.x);
  // Leaves let light through, so sun and shade share one factor.
  vec3 lin=c*mix(u_shade,mix(u_lit,u_cast*1.6,v_mat.w),.62+.38*v_mat.w);
  lin+=(c+.02)*LED*beam(v_pos.x,v_pos.z-${LAMPS},v_pos.y)*1.1;
  gl_FragColor=vec4(show(haze(lin,v_air)),smoothstep(.28,.62,a.a)*v_mat.y);
}`;

// Hinges, wheels, suspension and heading. Materials resolve here, so the
// fragment program is the same short path for paint, rubber and leather.
const carSpace = space + `
attribute vec3 a_position;
attribute vec2 a_texcoord; // normal, then material code + occlusion
uniform vec4 u_pose; // car x, z, sine and cosine of its yaw
uniform vec4 u_spin;
uniform vec4 u_axles;
uniform vec3 u_ride; // rear and front heave, roll
uniform vec4 u_doors; // left, right, boot, bonnet
uniform vec4 u_roofMirrors;
mat2 rot(float a) { float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
// Two 12 bit octahedral coordinates in one number.
vec3 normalOf(float k) {
  vec2 o=vec2(floor(k/4096.),mod(k,4096.))/2047.-1.;
  vec3 n=vec3(o.x,1.-abs(o.x)-abs(o.y),o.y);
  if(n.y<0.) n.xz=(1.-abs(n.zx))*vec2(n.x<0.?-1.:1.,n.z<0.?-1.:1.);
  return normalize(n);
}
void place(inout vec3 p,inout vec3 n,float hinge,float extra) {
  if(hinge>6.5) {
    bool front=extra>1.5, right=mod(extra,2.)>.5;
    float turn=front?(right?u_spin.w:u_spin.z):(right?u_spin.y:u_spin.x);
    mat2 roll=rot(turn);
    p.zy=roll*p.zy; n.zy=roll*n.zy;
    if(front) {
      mat2 lock=rot(right?u_axles.y:u_axles.x);
      p.xz=lock*p.xz; n.xz=lock*n.xz;
    }
    p+=vec3(right?.7665:-.7665,.3275,front?-1.444:1.306);
  } else {
    if(hinge>.5 && hinge<2.5) {
      float side=hinge<1.5?-1.:1.;
      float fold=hinge<1.5?u_roofMirrors.z:u_roofMirrors.w;
      if(extra>.5 && fold>0.) {
        mat2 f=rot(-side*1.05*fold);
        vec2 foot=vec2(side*.83,-.50);
        p.xz=foot+f*(p.xz-foot); n.xz=f*n.xz;
      }
      float open=hinge<1.5?u_doors.x:u_doors.y;
      if(open>0.) {
        // About the front edge. The pillar leans in, so the door also rises.
        mat2 swing=rot(-side*1.08*open);
        vec2 post=vec2(side*.865,-.775);
        p.xz=post+swing*(p.xz-post); n.xz=swing*n.xz;
        p.y+=.045*open*sat((p.z+.775)*.7);
      }
    } else if(hinge>4.5) {
      bool boot=hinge<5.5;
      float open=boot?u_doors.z:u_doors.w;
      if(open>0.) {
        mat2 lift=rot(boot?-1.02*open:.80*open);
        vec2 pivot=boot?vec2(1.045,1.70):vec2(.945,-.84);
        p.yz=pivot+lift*(p.yz-pivot); n.yz=lift*n.yz;
      }
    }
    mat2 pitch=rot((u_ride.y-u_ride.x)/2.75), lean=rot(u_ride.z);
    p-=vec3(0.,.42,1.31);
    p.xy=lean*p.xy; n.xy=lean*n.xy;
    p.yz=pitch*p.yz; n.yz=pitch*n.yz;
    p+=vec3(0.,.42+u_ride.x,1.31);
  }
}
// Car frame to scene frame: x right, y up, z ahead.
vec3 turn(vec3 p) { float f=-p.z; return vec3(p.x*u_pose.w+f*u_pose.z,p.y,f*u_pose.w-p.x*u_pose.z); }
// Where this point sits in the pictures of the car seen from the camera.
vec2 plateAt(vec3 p) {
  float z=12.42-p.z;
  return vec2((960.+${FOCAL}.*(p.x+.05)/z-770.)/380.,(${HORIZON}.+${FOCAL}.*(${EYE}-p.y-.003)/z-195.)/285.);
}
`;

// On the move the tail is always seen from the same place, so it wears a
// path-traced picture of exactly that view: one for each light, and two with
// only what the brake lights and indicators add. It still moves in 3D.
const plate = `
uniform sampler2D u_plates;
uniform float u_plate; // one on the move, zero once the view turns
// Two by two for the hours, the lamps side by side below them.
vec3 tile(vec2 uv,float i) {
  float lamp=step(3.5,i);
  vec2 size=vec2(520.,lamp>.5?176.:388.);
  vec2 p=clamp(uv*vec2(676.,504.)-vec2(92.,68.+152.*lamp),vec2(.5),size-.5);
  p+=lamp>.5?vec2(520.*(i-4.),776.):vec2(520.*mod(i,2.),388.*floor(i*.5));
  return texture2D(u_plates,p/vec2(1040.,952.)).rgb;
}
vec3 pictured(vec2 uv,vec4 tail,vec4 times,float side) {
  uv=clamp(uv,0.,1.);
  vec3 c=tile(uv,times.x);
  if(times.z>.004) c=mix(c,tile(uv,times.y),times.z);
  if(times.w>.004) c=mix(c,tile(uv,3.)*u_gloom,times.w);
  if(tail.y>.004) c=1.-(1.-c)*(1.-tile(uv,4.)*tail.y);
  float turn=side<0.?tail.z:tail.w;
  if(turn>.004) c=1.-(1.-c)*(1.-tile(uv,5.)*turn);
  return c;
}
`;
const mirrorCore = `
uniform sampler2D u_env;
uniform vec4 u_times;
// Octahedral lookup: one sharp tile a time of day, soft ones in the column
// beside them.
vec2 fold(vec3 d) {
  d/=abs(d.x)+abs(d.y)+abs(d.z);
  vec2 p=d.xz;
  if(d.y<0.) p=(1.-abs(p.yx))*vec2(p.x<0.?-1.:1.,p.y<0.?-1.:1.);
  return clamp(p*.5+.5,.006,.994);
}
vec3 envTile(vec2 uv,float i,float blur) {
  vec2 at=blur<.5?vec2((uv.x+i)*.25,uv.y):vec2(.75+(uv.x+mod(i,2.))*.125,(uv.y+floor(i*.5))*.5);
  vec3 c=texture2D(u_env,at).rgb;
  return c*c*4.;
}
vec3 envAt(vec3 d,float blur) {
  vec2 uv=fold(d);
  vec3 c=envTile(uv,u_times.x,blur);
  if(u_times.z>.004) c=mix(c,envTile(uv,u_times.y,blur),u_times.z);
  // Rain leaves the soft light of an overcast sky.
  if(u_times.w>.004) c=mix(c,envTile(uv,3.,1.)*u_gloom*u_gloom,u_times.w);
  return c;
}
`;

const mirror = 'uniform float u_gloom;\n' + mirrorCore;
const garage = require('./garage_gl');
// Garage vehicles use the same wheel, panel and mirror transforms as
// Alpine. Change from model units to metres before Pacific's projection.
const PACIFIC_VEHICLE_VS = space + 'varying vec2 v_uv;\n' + garage.rig(true) + `
  vec2 yaw=u_orbit.zw;
  p.z+=283.;
  p*=.00822;
  vec3 q=vec3(dot(p.xz,vec2(yaw.y,-yaw.x)),p.y,-dot(p.xz,yaw));
  q.xz+=u_orbit.xy;
  v_n=vec3(dot(n.xz,vec2(yaw.y,-yaw.x)),n.y,-dot(n.xz,yaw));
  v_eye=vec3(0.,${EYE},0.)-q;
  gl_Position=project(q);
}`;

const PACIFIC_VEHICLE = head + `
uniform vec4 u_light;
#define u_gloom u_light.w
` + mirrorCore + garage.plate + `
uniform vec4 u_drive;
uniform vec4 u_paint;
uniform vec4 u_beams;
uniform vec2 u_lamps;
uniform vec2 u_weather;
uniform vec3 u_cabin;
uniform vec3 u_contour;
varying vec4 v_col;
varying vec2 v_uv;
varying vec3 v_eye;
varying vec3 v_n;
void main(){
  float m=floor(v_col.x+.5),id=floor(v_col.y+.5);
  float x=abs(v_uv.x),y=v_uv.y,z=v_col.z;
  vec3 n=normalize(v_n),eye=normalize(v_eye);
  if(dot(n,eye)<0.)n=-n;
  vec3 r=reflect(-eye,n);
  float edge=1.-sat(dot(n,eye)),day=u_light.x;
  float ao=.37+.63*smoothstep(6.,88.,y);
  float light=.39+.61*day;
  vec3 env=sqrt(max(envAt(r,m==9. && u_paint.w<.5?1.:0.),vec3(0.)));
  vec3 c=vec3(.018,.022,.029)+env*.063;
  float blink=v_uv.x<0.?u_lamps.x:u_lamps.y;
  if(m==9.){
    float gloss=u_paint.w;
    float flake=.55+.37*sat(n.y+.36)+.13*abs(n.x);
    c=vec3(.012,.015,.021)+u_paint.rgb*flake*light;
    c+=env*(.095+.21*gloss+.25*edge*edge)+vec3(.041,.05,.06)*edge;
    c+=env*(.12*u_weather.y+.10*sat(n.y));
    c*=ao;
    c+=.11*u_weather.x*step(.43,grain(floor(vec2(x+z,y)*1.2)));
  }else if(m==1.||m==18.||m==30.||m==19.||m==29.||m==3.){
    c=(vec3(.13,.15,.17)*light+env*.79)*ao;
    if(m==19.)c+=.23*light*abs(n.x);
    if(m==29.||m==3.)c*=.34;
  }else if(m==13.){
    c=vec3(.027,.031,.036)*light+env*.032;
  }else if(m==11.){
    bool wheel=v_col.w>=7. && v_col.w<=10.;
    vec2 p=wheel?v_uv:vec2(v_uv.x,y-(id==13.?109.7:id));
    if(!wheel && z< -300.)p.y=-(z+565.7);
    float d=length(p)/(wheel?3.4:4.65);
    c=d>.87?vec3(.81):d>.64?vec3(.018):p.x*p.y>0.?vec3(.93):vec3(.026,.34,.98);
  }else if(m==33.){
    c=mPlate(vec2(z< -300.?-v_uv.x:v_uv.x,y)*1.31);
  }else if(m==7.||m==8.||m==22.){
    float h=y-(id>=190.?id-100.:99.)-.008*sq(max(0.,x-68.));
    float bars=exp(-abs(abs(h)-3.)*.62);
    c=vec3(1.,.034,.012)*(.18+bars+.86*u_drive.z)+env*.14;
    if(x>54.)c=mix(c,vec3(1.4,.39,.01),blink);
  }else if(m==14.||m==24.||m==17.||m==16.){
    float on=max(u_beams.z,v_uv.x<0.?u_beams.x:u_beams.y);
    c=vec3(.72,.87,1.)*(.18+.64*exp(-abs(fract(y*.09)-.5)*7.)+.65*on+.32*u_beams.z)+env*.23;
    if(x>78.)c=mix(c,vec3(1.4,.39,.01),blink);
  }else if(m==0.||m==5.||m==27.||m==32.){
    c+=vec3(.105,.067,.042)*light;
    c+=(u_cabin*.52*exp(-abs(y-63.)*.096)+u_contour*.83*exp(-abs(y-93.)*.42))*(1.-.6*day);
  }
  if(v_col.w>10. && x>108.)c+=vec3(1.,.39,.016)*blink*.62;
  gl_FragColor=vec4(c,1.);
}`;

const PACIFIC_CAR_VS = carSpace + `
uniform vec4 u_paint;
uniform float u_drawn; // the cabin is skipped on the move
uniform vec4 u_tail; // running light, brake, left and right indicator
uniform vec4 u_beams;
uniform vec3 u_cabin;
uniform vec3 u_contour;
varying vec3 v_n;
varying vec3 v_eye;
varying vec4 v_base; // colour, occlusion
varying vec4 v_mat; // metal, gloss, clearcoat, cabin exposure
varying vec3 v_glow;
varying vec4 v_pos; // model x, y, depth, material
varying vec2 v_plate;
void main() {
  if(u_drawn<.5) { gl_Position=vec4(2.,2.,2.,1.); return; }
  float code=floor(a_texcoord.y), extra=floor(code/256.);
  code-=256.*extra;
  float hinge=floor(code/32.), m=code-32.*hinge;
  vec3 p=a_position, n=normalOf(a_texcoord.x);
  vec3 c=vec3(.03); vec4 k=vec4(0.,.35,0.,0.); vec3 g=vec3(0.);
  // Sky light in the flakes would push the paint toward violet.
  if(m<1.5) { c=u_paint.rgb*vec3(1.25,1.25,.78); k=vec4(.80,.62*u_paint.w,u_paint.w,0.); }
  else if(m<2.5) { c=vec3(.010,.010,.011); k=vec4(.1,.8,1.,0.); }
  else if(m<3.5) { c=vec3(.012,.012,.013); k=vec4(0.,.3,.12,.1); }
  else if(m<4.5) { c=vec3(.055,.056,.060); k=vec4(.4,.40,.12,.10); }
  else if(m<6.5) { c=vec3(.46,.47,.49); k=vec4(.92,.78,.35,0.); }
  else if(m<7.5) { c=vec3(.016,.016,.017); k=vec4(0.,.22,.05,0.); }
  else if(m<8.5) { c=vec3(.32,.315,.31); k=vec4(.9,.6,.1,0.); }
  else if(m<9.5) { c=vec3(.05,.05,.055); k=vec4(.2,.6,.5,0.); }
  else if(m<10.5) { c=vec3(.028,.027,.027); k=vec4(0.,.3,.10,1.); }
  else if(m<11.5) { c=vec3(.30,.17,.085); k=vec4(0.,.32,.12,1.); }
  else if(m<12.5) { c=vec3(.022,.021,.021); k=vec4(0.,.2,.0,.8); }
  else if(m<13.5) { c=vec3(.02); g=vec3(.10,.24,.34)*.55+u_cabin*.2; k=vec4(0.,.6,.4,.5); }
  else if(m<14.5) { c=vec3(.5,.52,.55); k=vec4(.2,.9,.9,0.); }
  else if(m<15.5) { c=vec3(.16,.005,.004); k=vec4(.2,.9,1.,0.); }
  else if(m<16.5) { c=vec3(.40,.38,.36); g=vec3(1.6,.50,.02)*2.4*(p.x<0.?u_tail.z:u_tail.w); k=vec4(.3,.9,.8,0.); }
  else if(m<17.5) { c=vec3(.66); k=vec4(1.,1.,.4,0.); }
  else if(m<18.5) { c=vec3(.26,.26,.265); k=vec4(.9,.72,.2,0.); }
  else if(m<19.5) { c=vec3(.10,.004,.003); k=vec4(0.,.8,1.,0.); }
  else { c=vec3(.7); k=vec4(0.,.3,.2,0.); }
  v_plate=plateAt(p);
  place(p,n,hinge,extra);
  // Tyres roll under their picture.
  if(hinge>6.5) v_plate=plateAt(p);
  vec3 q=turn(p);
  q+=vec3(u_pose.x,0.,u_pose.y);
  gl_Position=project(q);
  v_n=turn(n);
  v_eye=vec3(0.,${EYE},0.)-q;
  v_pos=vec4(a_position.xy,q.z,m);
  v_base=vec4(c,fract(a_texcoord.y)*1.00392157);
  v_mat=k;
  v_glow=g+k.w*(u_cabin*.018+u_contour*.009);
}`;
const PACIFIC_CAR = light + mirror + plate + `
uniform vec2 u_road;
uniform vec4 u_tail;
uniform vec4 u_beams;
uniform vec3 u_cabin;
uniform vec3 u_contour;
varying vec3 v_n;
varying vec3 v_eye;
varying vec4 v_base;
varying vec4 v_mat;
varying vec3 v_glow;
varying vec4 v_pos;
varying vec2 v_plate;
void main() {
  vec3 seenBefore=vec3(0.);
  if(u_plate>.002) {
    seenBefore=pictured(v_plate,u_tail,u_times,v_pos.x);
    if(u_plate>.998) { gl_FragColor=vec4(seenBefore,1.); return; }
  }
  vec3 n=normalize(v_n), e=normalize(v_eye);
  float ne=dot(n,e);
  float metal=v_mat.x, gloss=v_mat.y, coat=v_mat.z;
  // The inner side of a panel is plain dark lining.
  float back=step(ne,0.)*step(v_pos.w,13.5);
  if(ne<0.) { n=-n; ne=-ne; }
  if(back>.5) { coat*=.10; gloss*=.4; metal*=.3; }
  vec3 r=2.*ne*n-e;
  float ao=v_base.w, open=sat(.06+.97*ao);
  vec3 soft=envAt(r,1.);
  vec3 base=v_base.rgb*mix(1.,.35,back);
  // Seen from inside, the body shell is trim, not paint.
  if(back>.5 && v_pos.w<2.5) { base=vec3(.012); metal=0.; coat=0.; }
  // The number plate keeps its lettering from the picture.
  if(v_pos.w>20.5) { base=tile(clamp(v_plate,0.,1.),0.); base*=base*.72; }
  // Metallic paint darkens toward grazing angles.
  if(v_pos.w<1.5) base*=mix(.34,1.,sat(ne*1.25));
  // Skylight from above, bounce from the road, and the sun itself.
  float up=n.y*.5+.5;
  vec3 fill=mix(u_amb*.34+u_sunc*.050,u_amb*1.02,up)+u_haze.rgb*.08*(1.-abs(n.y));
  float nl=sat(dot(n,u_sund));
  vec3 h=normalize(u_sund+e);
  float nh=sat(dot(n,h));
  // Ambient lighting fades out in daylight.
  float dim=sat(1.12-3.*u_amb.g);
  vec3 lin=base*(1.-.80*metal)*(fill*open+u_sunc*nl*.60*open*open);
  // Flake under the lacquer spreads the reflection of the sky.
  lin+=base*metal*(soft*2.3*open+u_sunc*pow(nh,14.)*1.25*open);
  // Rolled panel edges would otherwise flare white at the silhouette.
  float f=.045+.955*pow(1.-ne,5.)*smoothstep(.02,.30,ne);
  vec3 crisp=gloss>.42?envAt(r,0.):soft;
  float seen=sat(ao*2.3-.42);
  lin+=crisp*(coat*f+metal*(1.-coat)*gloss*1.05*base)*seen;
  lin+=u_sunc*coat*pow(nh,9000.)*12.*seen;
  float kind=v_pos.w, wide=abs(v_pos.x);
  if(kind>14.5 && kind<15.5) {
    // Three light guides behind a red lens, the outer end amber on demand.
    float y=v_pos.y-.05*wide;
    vec3 b=(vec3(y)-vec3(.700,.742,.784))*vec3(105.);
    b=exp(-b*b);
    float bars=b.x+b.y+b.z, fin=.72+.28*step(.5,fract(wide*95.));
    lin+=vec3(1.,.030,.014)*(bars*fin*(1.6*u_tail.x+5.2*u_tail.y)+.05+.10*u_tail.x+1.1*u_tail.y);
    lin+=vec3(1.,.36,.03)*(bars*3.4+.7)*smoothstep(.60,.66,wide)*(v_pos.x<0.?u_tail.z:u_tail.w);
  } else if(kind>13.5 && kind<14.5) {
    // Corona rings by day, projectors inside them when the beams are on.
    vec2 o=vec2(wide-(wide>.64?.696:.580),v_pos.y-(wide>.64?.590:.605));
    float d=length(o);
    float on=max(u_beams.z,v_pos.x<0.?u_beams.x:u_beams.y);
    lin+=vec3(1.,.97,.90)*(3.4*smoothstep(.034,.037,d)*(1.-smoothstep(.043,.046,d))*(1.-.35*on)+9.*on*exp(-d*d*2600.));
  }
  // Rain beads catch the sky. Brake light spills down the tail.
  if(u_road.y>.01 && coat>.8) {
    float bead=smoothstep(.40,.5,grain(floor(v_pos.xy*vec2(150.,170.))));
    lin+=u_road.y*(u_haze.rgb*.085*bead+soft*.03)*seen;
  }
  // Fibre-optic lines under the belt line and along the sills of the cabin.
  if(v_mat.w>.9) {
    vec2 fibre=(vec2(v_pos.y)-vec2(.70,.36))*vec2(75.,40.);
    fibre=exp(-fibre*fibre)+.10*exp(-abs(fibre)*.10);
    lin+=(u_contour*fibre.x*.9+u_cabin*fibre.y*.6)*smoothstep(.62,.68,wide)*dim;
  }
  lin+=v_glow*(v_mat.w>.05?.15+.85*dim:1.);
  vec3 col=show(lin);
  if(u_plate>.002) col=mix(col,seenBefore,u_plate);
  gl_FragColor=vec4(col,1.);
}`;

const PACIFIC_GLASS_VS = carSpace + `
varying vec3 v_n;
varying vec3 v_eye;
varying vec4 v_pos; // model x, y, z and pane
varying vec2 v_plate;
void main() {
  float code=floor(a_texcoord.y), extra=floor(code/256.);
  code-=256.*extra;
  float hinge=floor(code/32.);
  vec3 p=a_position, n=normalOf(a_texcoord.x);
  v_pos=vec4(p,hinge);
  v_plate=plateAt(p);
  place(p,n,hinge,0.);
  vec3 q=turn(p)+vec3(u_pose.x,0.,u_pose.y);
  gl_Position=project(q);
  v_n=turn(n);
  v_eye=vec3(0.,${EYE},0.)-q;
}`;
const PACIFIC_GLASS = light + mirror + plate + `
uniform vec4 u_glazing; // left, right, unused
uniform vec2 u_road;
uniform vec4 u_tail;
varying vec3 v_n;
varying vec3 v_eye;
varying vec4 v_pos;
varying vec2 v_plate;
void main() {
  float edge=0.;
  if(v_pos.w>.5 && v_pos.w<2.5) {
    // Side glass runs down inside the door.
    float top=1.285-.34*(v_pos.w<1.5?u_glazing.x:u_glazing.y);
    if(v_pos.y>top) discard;
    edge=(1.-smoothstep(.002,.012,top-v_pos.y))*step(top,1.28);
  }
  vec3 seenBefore=vec3(0.);
  if(u_plate>.002) {
    seenBefore=pictured(v_plate,u_tail,u_times,v_pos.x);
    if(u_plate>.998) { gl_FragColor=vec4(seenBefore,1.); return; }
  }
  vec3 n=normalize(v_n), e=normalize(v_eye);
  float ne=dot(n,e);
  if(ne<0.) { n=-n; ne=-ne; }
  vec3 r=2.*ne*n-e;
  float f=.045+.955*pow(1.-ne,5.);
  vec3 lin=envAt(r,0.)*f*1.1;
  vec3 h=normalize(u_sund+e);
  lin+=u_sunc*pow(sat(dot(n,h)),700.)*4.;
  // Headlamp covers stay clear, cabin glass is tinted.
  float lens=step(v_pos.z,-1.7);
  lin+=vec3(.004,.006,.007)*(u_amb+.4*u_sunc)*(1.-lens);
  float bead=u_road.y*smoothstep(.42,.5,grain(floor(v_pos.xz*150.)));
  lin+=bead*u_haze.rgb*.30;
  float a=sat(mix(.58,.05,lens)+f*.8+edge*.3+bead*.2);
  vec3 col=show((lin+edge*u_haze.rgb*.4)/max(a,.12));
  if(u_plate>.002) { col=mix(col,seenBefore,u_plate); a=mix(a,1.,u_plate); }
  gl_FragColor=vec4(col,a);
}`;

// Three drifting sheets. Each samples tileable smoke twice and picks up the
// headlight cones where they cross it.
const PACIFIC_FOG_VS = space + `
attribute vec3 a_position;
uniform vec4 u_fog; // density, wind, rain, unused
varying vec2 v_uv;
varying vec4 v_pos;
void main() {
  if(u_fog.x<.02) { gl_Position=vec4(2.,2.,2.,1.); return; }
  // Sheets hold their depth and let the smoke travel through them, so
  // none of them ever pops at a wrap.
  float i=a_position.z;
  float z=24.+i*(26.+i*17.);
  float half_=z*.70+2.;
  // Only the part of the sheet that carries smoke is drawn.
  float t=mix(.23,.93,a_position.y);
  vec3 p=vec3((a_position.x*2.-1.)*half_,t*(3.1+2.3*i)-.7-i*.6,z);
  p.x+=bendX(z)*.8;
  gl_Position=project(p);
  float s=z+u_odo;
  v_uv=vec2(p.x*.0125+i*.37+u_fog.y*(.6+.13*i)+s*.0104166667*(mod(i,2.)<.5?1.:-1.),p.y*.045+i*.21);
  v_pos=vec4(p,t);
}`;
const PACIFIC_FOG = light + lamps + `
uniform sampler2D u_smoke;
uniform vec4 u_fog;
varying vec2 v_uv;
varying vec4 v_pos;
void main() {
  float a=texture2D(u_smoke,v_uv).a;
  if(a<.14) discard;
  a*=.35+.95*texture2D(u_smoke,v_uv*vec2(2.7,1.9)+vec2(-u_fog.y*1.7,.13)).a;
  // Thins out before it meets the asphalt, so no sheet draws a line there.
  float shape=smoothstep(.23,.46,v_pos.w)*(1.-smoothstep(.46,.93,v_pos.w));
  float d=smoothstep(.16,.78,a)*shape*u_fog.x*.74;
  if(d<.008) discard;
  float ahead=v_pos.z-${LAMPS};
  vec3 lin=u_haze.rgb*(.55+.35*a)+u_amb*.2;
  if(ahead>0.) lin+=LED*.9*beam(v_pos.x,ahead,v_pos.y*.7-.1);
  gl_FragColor=vec4(show(lin),d);
}`;

const PACIFIC_GLOW_VS = carSpace + `
attribute vec4 a_color; // lamp, side, size
uniform vec4 u_tail;
uniform vec4 u_beams;
varying vec2 v_uv;
varying vec4 v_col;
void main() {
  vec3 p=a_position, n=vec3(0.,0.,a_position.z<0.?-1.:1.);
  bool left=a_color.y<0.;
  float on;
  vec3 c;
  if(a_color.x<.5) { on=.05*u_tail.x+.27*u_tail.y; c=vec3(1.,.055,.022); }
  else if(a_color.x<1.5) { on=.62*(left?u_tail.z:u_tail.w); c=vec3(1.,.47,.05); }
  else { on=.95*max(u_beams.z*1.3,left?u_beams.x:u_beams.y); c=vec3(.86,.93,1.); }
  place(p,n,0.,0.);
  vec3 q=turn(p)+vec3(u_pose.x,0.,u_pose.y);
  float face=dot(normalize(turn(n)),normalize(vec3(0.,${EYE},0.)-q));
  on*=smoothstep(.05,.65,face);
  if(on<.01) { gl_Position=vec4(2.,2.,2.,1.); return; }
  v_uv=a_texcoord;
  v_col=vec4(c,on);
  q.xy+=a_texcoord*vec2(a_color.z*(a_color.x<.5?1.5:1.1),a_color.z*.62);
  q.z-=.30;
  gl_Position=project(q);
}`;
const PACIFIC_GLOW = head + `
varying vec2 v_uv;
varying vec4 v_col;
void main() {
  float d=dot(v_uv,v_uv);
  if(d>1.) discard;
  float a=(exp(-d*7.)*.72+exp(-abs(v_uv.y)*13.-v_uv.x*v_uv.x*3.)*.35)*(1.-d);
  gl_FragColor=vec4(mix(v_col.rgb,vec3(1.),.35*exp(-d*30.)),sat(a*v_col.a));
}`;

const PACIFIC_SPRAY_VS = carSpace + `
uniform float u_rainTime;
varying vec2 v_uv;
varying vec3 v_col;
void main() {
  // Corner in the signs, the drop's own numbers in the size.
  vec2 corner=sign(a_texcoord), own=abs(a_texcoord)-1.;
  float front=step(4.,own.y);
  own.y-=4.*front;
  float side=1.-2.*step(2.,own.y);
  own.y=mod(own.y,2.);
  float power=abs(u_axles.w);
  if(power<=.001 || own.x>power) { gl_Position=vec4(2.,2.,2.,1.); return; }
  float speed=sqrt(u_axles.z), mist=step(.60,own.y);
  float rate=floor(mix(46.,24.,mist)+a_position.z*22.);
  float age=fract(a_position.y+u_rainTime*rate/16.), seed=a_position.x;
  float back=sign(u_axles.w)*(.08+age*(.34+speed*(2.5+1.4*seed))*(1.-.42*front));
  float x=side*(.80+(seed-.5)*.26+age*(.10+speed*(.34+seed*.9)));
  float lift=(.19+.81*a_position.z)*speed;
  float y=.04+lift*mix(2.3*age*(1.-age),1.25*age,mist);
  vec3 q=turn(vec3(x,y,mix(1.31,-1.44,front)+back))+vec3(u_pose.x,0.,u_pose.y);
  vec2 size=mix(vec2(.012+.008*seed,.011),vec2(.07,.05)+age*vec2(.28,.22),mist);
  q.xy+=corner*size;
  gl_Position=project(q);
  float fade=smoothstep(0.,.12,age)*(1.-smoothstep(.32,1.,age));
  v_col=vec3(mix(.70,.17,mist)*fade*sqrt(power)*(.48+.52*a_position.z)*(1.-.39*front),side,(1.-front)*smoothstep(.02,.45,y));
  v_uv=corner;
}`;
const PACIFIC_SPRAY = light + `
uniform vec4 u_tail;
varying vec2 v_uv;
varying vec3 v_col;
void main() {
  float a=v_col.x*(1.-smoothstep(0.,1.,dot(v_uv,v_uv)));
  if(a<.004) discard;
  vec3 lin=u_haze.rgb*.85+u_amb*.4;
  lin+=v_col.z*(vec3(1.,.05,.02)*(.10*u_tail.x+.6*u_tail.y)+vec3(1.,.40,.04)*.7*(v_col.y<0.?u_tail.z:u_tail.w));
  gl_FragColor=vec4(show(lin),a);
}`;

const PACIFIC_RAIN_VS = head + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
uniform mat4 u_mvp;
uniform vec2 u_rainMotion; // bend, speed fraction
uniform vec2 u_weather;
uniform float u_rainTime;
varying vec2 v_uv;
varying vec4 v_col;
void main() {
  vec2 corner=sign(a_texcoord), own=abs(a_texcoord)-1.;
  float power=u_weather.x;
  if(power<=.001 || own.x>power) { gl_Position=vec4(2.,2.,2.,1.); return; }
  float near=a_position.z*a_position.z;
  // Different fall rates at different depths. Every cycle meets at 16 s.
  float rate=floor(8.+19.*near+3.*own.y);
  float cycle=a_position.y+u_rainTime*rate/16., phase=fract(cycle);
  float x=fract(a_position.x+mod(floor(cycle),rate)*.38197)*2060.-70., y=phase*560.-30.;
  // Drops stream away from the vanishing point as speed builds.
  float slope=-.12+(x-960.)*.00072*u_rainMotion.y-u_rainMotion.x*.2;
  float len=4.+near*(11.+15.*u_rainMotion.y);
  vec2 p=vec2(x+slope*(y-240.),y)+vec2(slope,1.)*corner.y*len;
  p.x+=corner.x*(.62+.8*near);
  float d=.055;
  gl_Position=u_mvp*vec4((p.x-960.)*d/1295.5,(323.-p.y)*d/1295.5,5.06-d,1.);
  v_uv=corner;
  v_col=vec4((.4+.6*own.y)*(.13+.27*near)*(.61+.39*power),p,near);
}`;
const PACIFIC_RAIN = light + `
uniform vec4 u_beams;
varying vec2 v_uv;
varying vec4 v_col;
void main() {
  float a=v_col.x*(1.-abs(v_uv.x))*(1.-v_uv.y*v_uv.y);
  // Streaks brighten where they cross the light ahead of the car.
  vec2 q=(v_col.yz-vec2(960.+u_beams.w*150.,268.))*vec2(.0042,.012);
  float lit=exp(-dot(q,q))*(max(u_beams.x,u_beams.y)+1.5*u_beams.z);
  a*=1.+1.7*lit;
  if(a<.004) discard;
  gl_FragColor=vec4(show(u_haze.rgb*.8+u_amb+vec3(.35)*lit),min(a,.8));
}`;

// The path-traced instrument. The upper half of the texture is the metal and
// glass in studio light, the lower half only what the LEDs add when all of
// them are on. Progress reveals that light, spill and all.
const PACIFIC_GAUGE = head + `
varying vec2 v_uv;
varying float v_value;
uniform sampler2D u_gauge;
uniform vec4 u_tach; // progress, redline, shift light progress, warning
uniform vec4 u_low;
uniform vec4 u_high;
uniform vec4 u_red;
uniform vec4 u_shift;
uniform vec4 u_needle;
uniform vec3 u_room; // light falling on the metal
void main() {
  // The first pass only fills the dial's depth. It rejects every scene
  // pixel that the instrument covers later.
  if(u_tach.x<-.5) { gl_FragColor=vec4(.02,.022,.026,1.); return; }
  vec2 p=v_uv;
  float r=length(p-vec2(960.,2530.));
  float shadow=exp(-max(0.,r-2100.)*.13)*.55;
  if(r>2101.5) { gl_FragColor=vec4(0.,0.,0.,shadow*(1.-smoothstep(2112.,2126.,r))); return; }
  vec2 uv=vec2((p.x+64.)/2048.,min((p.y-418.)/512.,.4985));
  vec3 metal=texture2D(u_gauge,uv).rgb;
  vec3 led=texture2D(u_gauge,uv+vec2(0.,.5)).rgb;
  float v=v_value, d=v-u_tach.x;
  float strip=smoothstep(2052.,2055.,r)*(1.-smoothstep(2077.,2080.,r));
  float rimLit=smoothstep(2079.,2081.,r);
  // LEDs switch crisply. Their light on metal and numerals falls off softly.
  float crisp=1.-smoothstep(-.0012,.0012,d);
  float soft=1.-smoothstep(-.012,.030,d);
  float on=mix(soft,crisp,strip)*step(-.004,v);
  // The numeral on the limit is red as a whole.
  float face=1.-smoothstep(2040.,2043.,r);
  float limit=u_tach.y-.016*face;
  float hot=smoothstep(limit-.004,limit+.004,v);
  vec3 tint=mix(mix(u_low.rgb,u_high.rgb,sat(v/max(u_tach.y,.1))),u_red.rgb,hot);
  tint=mix(tint,vec3(1.),.62*exp(-abs(d)*46.)*crisp);
  tint=mix(tint,u_shift.rgb,u_tach.w);
  // Numerals stay readable ahead of the needle and light up behind it.
  vec3 ink=mix(vec3(1.),u_red.rgb,.75*hot);
  vec3 col=metal*mix(u_room,max(u_room,vec3(.72)),face*step(.36,metal.g))*mix(vec3(1.),ink,face*smoothstep(.235,.31,metal.g));
  col+=led*mix(tint,mix(vec3(1.),tint,.35),face)*on*(1.+.22*u_tach.w);
  // A dim preview of the red zone.
  col+=led*u_red.rgb*strip*(1.-on)*.13*hot*step(v,1.004);
  col+=led*rimLit*tint*soft*.6;
  // Blade of light at the current speed.
  float side=abs(d)*.5829*r;
  float reach=smoothstep(2022.,2034.,r)*(1.-smoothstep(2082.,2094.,r));
  col+=u_needle.rgb*reach*(exp(-side*.16)*.42);
  col=mix(col,vec3(1.),reach*(1.-smoothstep(1.1,2.5,side)));
  // Curved cover glass: a faint sheen toward the ends, and darker depths.
  float along=(p.x-960.)/960.;
  col*=1.-.42*smoothstep(560.,660.,p.y)*face;
  col*=1.-.55*smoothstep(.72,1.,abs(along));
  gl_FragColor=vec4(col+grain(p)*.010,1.-smoothstep(2099.5,2101.,r));
}`;

// Smoked glass at each side with the bars, page marks and telltales.
const PACIFIC_PANELS = head + `
varying vec2 v_uv;
varying float v_value; // 0 glass, otherwise a pictogram for page value-2
uniform vec4 u_accent;
uniform vec4 u_state; // fuel, reserve, page, shift intensity
uniform vec4 u_bars;
uniform float u_headlampIcon;
uniform vec3 u_room;
float box(vec2 p,vec2 c,vec2 h,float r) { vec2 q=abs(p-c)-h+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
vec4 bar(vec2 p,float t,float w,vec3 tint) {
  // p.x from 0 to w. Segments, a bright head and a soft halo.
  float u=p.x/w;
  float inside=step(0.,p.x)*step(p.x,w);
  float on=1.-smoothstep(t-.002,t+.002,u);
  float cut=smoothstep(.02,.14,fract(u*32.))*(1.-smoothstep(.90,.99,fract(u*32.)));
  float body=inside*cut*band(p.y,2.6);
  vec3 fill=mix(tint*.55,tint+vec3(.25),sat(u/max(t,.02)));
  float glow=inside*on*exp(-abs(p.y)*.30)*.30;
  float headAt=inside*band((u-t)*w,1.1)*band(p.y,5.2)*step(.004,t);
  vec3 c=mix(vec3(.17,.20,.24),fill,on)*body+tint*glow+headAt;
  return vec4(c,max(max(body,glow),headAt));
}
void main() {
  if(v_value>.5) {
    if(v_value>1.5 && abs(v_value-2.-u_state.z)>.1) discard;
    gl_FragColor=vec4(mix(u_accent.rgb,vec3(1.),.15),1.);
    return;
  }
  vec2 p=v_uv;
  bool left=p.x<960.;
  vec2 c=vec2(left?288.:1632.,317.);
  float d=box(p,c,vec2(180.,163.),20.);
  if(d>10.) discard;
  float inside=1.-smoothstep(-.8,.8,d);
  // Tinted slab with a light upper bevel and a reflection of the sky.
  vec3 glass=vec3(.010,.014,.020)+u_room*.030*(1.-smoothstep(154.,300.,p.y));
  float sweep=smoothstep(-.03,.03,(p.x-c.x)*.0042+(p.y-c.y)*.0062+.62)*(1.-smoothstep(.0,.42,(p.x-c.x)*.0042+(p.y-c.y)*.0062+.62));
  glass+=u_room*.045*sweep;
  float alpha=inside*.70;
  float edge=exp(-abs(d+1.)*1.1)*(.30+.55*smoothstep(330.,154.,p.y));
  vec3 col=glass+u_room*edge*vec3(.62,.70,.80);
  alpha=max(alpha,edge*.85);
  alpha=max(alpha,(1.-inside)*.34*exp(-max(d,0.)*.34));
  vec4 o=vec4(0.);
  if(left) {
    o=bar(p-vec2(130.,359.),u_state.x,316.,u_state.y>.5?vec3(1.,.40,.05):u_accent.rgb);
    float rule=band(p.y-218.,.45)*smoothstep(124.,150.,p.x)*(1.-smoothstep(426.,452.,p.x));
    rule=max(rule,band(p.y-377.,.45)*smoothstep(124.,150.,p.x)*(1.-smoothstep(426.,452.,p.x)));
    col+=rule*vec3(.24,.28,.33);
    // Drive mode marker.
    vec2 m=p-vec2(136.,188.);
    float tab=(1.-smoothstep(-.5,.8,box(m,vec2(0.),vec2(3.,12.),2.)));
    o=max(o,vec4(u_accent.rgb*tab+u_accent.rgb*.35*exp(-length(m*vec2(1.,.45))*.32),max(tab,.3*exp(-length(m*vec2(1.,.45))*.32))));
    vec2 l=p-vec2(432.,188.);
    if(u_headlampIcon>.5 && abs(l.x)<24. && abs(l.y)<20.) {
      float high=step(1.5,u_headlampIcon);
      vec3 led=mix(vec3(.16,1.,.50),vec3(.20,.52,1.),high);
      float ray=l.y+(1.-high)*.36*(l.x+5.);
      float rays=band(mod(ray+2.2,4.4)-2.2,.95)*band(ray,9.)*band(l.x+9.5,6.);
      float lens=band(length(vec2(max(0.,l.x-2.5)*.78,l.y))-9.6,1.25)*smoothstep(-1.6,-.6,l.x);
      lens=max(lens,band(l.x+1.4-.02*l.y*l.y,1.2)*band(l.y,9.6));
      o=max(o,vec4(led,1.)*max(rays,lens));
    }
  } else {
    if(u_state.z<2.5) {
      float row=floor((p.y-216.)/63.);
      if(row>=0. && row<4.) {
        float t=row<.5?u_bars.x:row<1.5?u_bars.y:row<2.5?u_bars.z:u_bars.w;
        if(t>=0.) o=bar(p-vec2(1466.,256.+63.*row),t,330.,u_accent.rgb);
      }
    }
    float k=(p.x-1712.)/21.;
    if(k>0. && k<4.) o=max(o,vec4(abs(floor(k)-u_state.z)<.5?u_accent.rgb:vec3(.24,.29,.34),1.)*band(p.y-188.,1.7)*step(.18,fract(k)));
  }
  col=mix(col,o.rgb/max(o.a,.001),o.a*inside);
  alpha=max(alpha,o.a*inside);
  gl_FragColor=vec4(col,alpha);
}`;

const PACIFIC_SCOPE_VS = head + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
uniform mat4 u_mvp;
uniform float u_alpha;
varying vec2 v_uv;
void main() {
  float d=.04;
  v_uv=a_texcoord;
  gl_Position=u_alpha<.01?vec4(2.,2.,2.,1.):u_mvp*vec4((a_position.xy+vec2(2.625,.092))*d/5.06,5.06-d,1.);
}`;

const all = {
  PACIFIC_VEHICLE_VS, PACIFIC_VEHICLE,
  PACIFIC_BG, PACIFIC_FLAT_VS, PACIFIC_CLIFF_VS, PACIFIC_CLIFF, PACIFIC_GROUND_VS, PACIFIC_GROUND,
  PACIFIC_RAIL_VS, PACIFIC_RAIL, PACIFIC_PLANT_VS, PACIFIC_PLANT, PACIFIC_CAR_VS, PACIFIC_CAR,
  PACIFIC_GLASS_VS, PACIFIC_GLASS, PACIFIC_FOG_VS, PACIFIC_FOG, PACIFIC_GLOW_VS, PACIFIC_GLOW,
  PACIFIC_SPRAY_VS, PACIFIC_SPRAY, PACIFIC_RAIN_VS, PACIFIC_RAIN, PACIFIC_GAUGE, PACIFIC_PANELS,
  PACIFIC_SCOPE_VS,
};
module.exports = all;
