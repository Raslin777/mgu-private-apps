'use strict';

// Shaders for Grand Touring. GLSL ES 1.00, as the KOMBI renderer takes it.
// Geometry constants come from touring.js so both stay in one place.
const Touring = require('./touring');
const base = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
const f = (n) => { const s = String(Math.round(n * 1e4) / 1e4); return /[.e]/.test(s) ? s : s + '.'; };
const v = (a) => 'vec' + a.length + '(' + a.map(f).join(',') + ')';
const C = Touring.constants(Touring.fit('protected', 646), 646);
const T = Touring.texture;

// This is the only pass that covers the whole panel. The renderer's author
// warns that a heavy one can trip the KOMBI's watchdog and restart cluster
// and HUD, so angles arrive as unit vectors and no pixel needs trigonometry.
const unit = (degrees) => v([Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)]);

// The baked image holds two photographs: the instruments in daylight (rgb)
// and the light of the printed scales alone (alpha). Mixing them live lets
// the dials dim at night and the red zone brighten as a shift cue.
// The grain spreads the mirrored pointer to about 1.25 times its width.
const mirrors = Touring.hands.map((h, i) => {
  const shape = [h.shape[0], h.shape[1], h.shape[2] * 1.25, h.shape[3] * 1.25];
  return `reflection(q,${v(h.mirror)},${i < 2 ? 'u_mains' : 'u_sides'}.${i % 2 ? 'zw' : 'xy'},${v(shape)},${v(h.metal)})`;
});
const reach = (i) => f(Math.pow(Touring.hands[i].shape[1] + 12, 2));
const TOURING_BG = base + `
varying vec2 v_uv;
uniform sampler2D u_dial;
uniform vec4 u_view;
uniform vec4 u_light;
uniform vec4 u_mains;
uniform vec4 u_sides;
uniform float u_fill;
uniform vec2 u_alert;
uniform vec4 u_red;
// Soft image of a lit pointer on the metal between two radii. c: pivot,
// a: direction, s: root and tip radius, half widths at both ends.
float reflection(vec2 q,vec2 c,vec2 a,vec4 s,vec4 metal){
  vec2 d=q-c;
  float x=d.x*a.x-d.y*a.y, y=abs(d.x*a.y+d.y*a.x);
  float t=clamp((x-s.x)/(s.y-s.x),0.,1.), w=mix(s.z,s.w,t);
  float r=length(q-metal.xy);
  return smoothstep(w+6.7,w-6.7,y)*smoothstep(s.x-4.,s.x+4.,x)*smoothstep(s.y+4.,s.y-4.,x)
    *smoothstep(metal.z-1.,metal.z+1.,r)*smoothstep(metal.w+1.,metal.w-1.,r);
}
void main(){
  vec2 q=v_uv*vec2(1920.,u_view.w)*u_view.z+u_view.xy;
  vec4 photo=texture2D(u_dial,(q+${v([T.left, T.top])})*${'vec2(' + (1 / T.w).toFixed(12) + ',' + (1 / T.h).toFixed(12) + ')'});
  float image=0., hot=0., level=1.;
  vec3 lamp=vec3(0.);
  if(q.x<720.){
    vec2 d=q-${v(Touring.hands[0].pivot)};
    if(dot(d,d)<${reach(0)}) image=${mirrors[0]};
  }else if(q.x<1200.){
    vec2 d=q-${v(C.rpm.slice(0, 2))};
    float r=length(d);
    if(r<222.){
      image=${mirrors[1]};
      // The red zone runs clockwise from just before 6,000 rpm to past 8,000.
      // Signed distances from its two edges, in radii.
      vec2 n=vec2(d.x,-d.y)/max(r,1.);
      vec2 from=${unit(225 - 5.95 * 33.75)}, to=${unit(225 - 8.6 * 33.75)};
      hot=smoothstep(-.012,.012,n.x*from.y-n.y*from.x)*step(0.,n.y*to.x-n.x*to.y);
      level=mix(1.,(1.+.55*u_light.z)*u_light.w,hot);
      // The collar fills from both sides as the shift point approaches.
      float lit=smoothstep(-.04,.04,u_fill-n.y)*step(.004,u_light.z);
      float rim=r-${f(C.rpm[2])};
      float line=exp(-rim*rim*.42);
      float spill=rim>0.?exp(-rim*.062)*.30:exp(rim*.55)*.5;
      vec3 tone=mix(vec3(1.,.55,.10),vec3(1.,.11,.055),u_alert.y);
      lamp=tone*(line+spill)*lit*u_light.w;
      lamp+=vec3(1.,.9,.7)*line*line*lit*.35*u_light.w*(1.-.6*u_alert.y);
    }
  }else{
    vec2 d=q-${v(C.side)};
    if(dot(d,d)<${reach(2)}){
      image=max(${mirrors[2]},${mirrors[3]});
      // The two red marks, 7 degrees either side.
      vec2 n=vec2(d.x,-d.y)/max(length(d),1.);
      float empty=smoothstep(.9921,.9934,dot(n,${unit(232)}));
      hot=max(empty,smoothstep(.9921,.9934,dot(n,${unit(52)})));
      level=1.+empty*u_alert.x*.8;
    }
  }
  vec3 day=photo.rgb*u_light.x;
  lamp+=vec3(.30,.24,.18)*image;
  // Bright print reads cream, its spill on the metal deep amber or red.
  float e=clamp(photo.a*level*u_light.y,0.,1.);
  vec3 warm=e*mix(WARM_LO,WARM_HI,smoothstep(.05,.8,e));
  vec3 cherry=e*mix(RED_LO,u_red.rgb,smoothstep(.05,.7,e));
  vec3 night=mix(warm,cherry,hot);
  vec3 col=1.-(1.-day)*(1.-night)*(1.-clamp(lamp,0.,1.));
  // Break up banding in the soft gradients.
  col+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
  gl_FragColor=vec4(col,1.);
}`
  .replace('WARM_LO', 'vec3(1.,.80,.50)').replace('WARM_HI', 'vec3(1.,.945,.85)')
  .replace('RED_LO', 'vec3(1.,.10,.06)');

// Bars, page dots and the G-force reticle on the right-hand display.
const S = Touring.screenOrigin;
const TOURING_SCREEN = base + `
varying vec2 v_uv;
uniform vec4 u_accent;
uniform vec4 u_bars;
uniform vec2 u_state;
uniform vec2 u_g;
uniform float u_scale;
float cover(float d){return clamp(.5-d*u_scale,0.,1.);}
float bar(vec2 p,float w){vec2 b=abs(p-vec2(w*.5,0.))-vec2(w*.5-1.7,0.);return length(max(b,0.))-1.7;}
void main(){
  vec2 p=v_uv*${v(Touring.screen.slice(2))}-${v(S)};
  vec3 col=u_accent.rgb;
  float a=0.;
  if(p.y<-84.){
    float n=clamp(floor((p.x+29.4)/14.7),0.,3.);
    a=cover(length(p-vec2(-22.05+14.7*n,-92.5))-3.6);
    if(abs(n-u_state.x)>.5){col=vec3(.31,.262,.20);}
  }else if(u_state.x>2.5){
    vec2 d=p-vec2(0.,-19.);
    float r=length(d);
    float ring=max(cover(abs(r-52.)-.75),max(cover(abs(r-34.67)-.5),cover(abs(r-17.33)-.5))*.7);
    float axis=max(cover(abs(d.x)-.5),cover(abs(d.y)-.5))*step(r,52.)*.55;
    col=vec3(.47,.40,.31);
    a=max(ring,axis);
    float ball=length(d-vec2(u_g.x,-u_g.y)*43.33);
    float glow=exp(-ball*ball*.012)*.42*u_state.y;
    float dot_=cover(ball-5.6)*u_state.y;
    col=mix(col,u_accent.rgb,max(dot_,glow/(glow+a+.001)));
    col=mix(col,vec3(1.,.95,.86),cover(ball-2.2)*u_state.y);
    a=max(max(a,glow),dot_);
  }else if(abs(p.x)<116. && p.y<100.){
    float n=clamp(floor((p.y+68.1)/44.2),0.,3.);
    float value=n<.5?u_bars.x:n<1.5?u_bars.y:n<2.5?u_bars.z:u_bars.w;
    if(value>=0.){
      vec2 b=p-vec2(-112.,-46.+44.2*n);
      a=cover(bar(b,224.));
      float w=max(3.4,224.*value);
      col=mix(vec3(.225,.190,.142),u_accent.rgb,cover(bar(b,w))*step(.004,value));
    }
  }
  if(a<.004) discard;
  gl_FragColor=vec4(col,a);
}`;

const TOURING_HAND_VS = base + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
uniform mat4 u_mvp;
varying vec2 v_p;
void main(){v_p=a_texcoord;gl_Position=u_mvp*vec4(a_position,1.);}`;

// Two flat faces meeting in a ridge. Edges are resolved analytically, so a
// moving pointer stays sharp at every angle.
const TOURING_HAND = base + `
varying vec2 v_p;
uniform vec4 u_shape;
uniform vec3 u_hub;
uniform vec4 u_upper;
uniform vec4 u_lower;
uniform float u_scale;
float cover(float d){return clamp(.5+d*u_scale,0.,1.);}
void main(){
  float t=clamp((v_p.x-u_shape.x)/(u_shape.y-u_shape.x),0.,1.);
  float w=mix(u_shape.z,u_shape.w,t);
  float a=cover(w-abs(v_p.y))*cover(v_p.x-u_shape.x)*cover(u_shape.y-v_p.x);
  if(u_hub.z>0.) a*=cover(length(v_p-u_hub.xy)-u_hub.z);
  if(a<.004) discard;
  vec3 col=mix(u_lower.rgb,u_upper.rgb,cover(v_p.y));
  gl_FragColor=vec4(col,a);
}`;

// The shared text shader, with units standing on the baseline of the value
// beside them and a slightly heavier edge, as type behind glass appears.
const { TEXT_FS } = require('./shaders_3d');
function swap(source, from, to) {
  if (source.split(from).length !== 2) throw new Error('Text shader changed: ' + from);
  return source.replace(from, to);
}
const BASELINE = f(71 / 96);
const TOURING_TEXT = swap(
  swap(TEXT_FS, '1.0 - (1.0 - g.y) / sc', `${BASELINE} - (${BASELINE} - g.y) / sc`),
  'smoothstep(0.5 - w, 0.5 + w, s)', 'smoothstep(0.478 - w, 0.478 + w, s)');

module.exports = { TOURING_TEXT, TOURING_BG, TOURING_SCREEN, TOURING_HAND_VS, TOURING_HAND };
