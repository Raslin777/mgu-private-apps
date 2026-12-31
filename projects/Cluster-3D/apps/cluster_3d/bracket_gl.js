'use strict';

// Shaders for Chicane Pro. GLSL ES 1.00, as the KOMBI renderer takes it.
// Only the plain black ground covers the whole panel. Everything else is
// drawn where it is visible, without loops over the screen or trigonometry.
const Bracket = require('./bracket');
const { TEXT_FS } = require('./shaders_3d');
const base = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;
const f = (n) => { const s = String(Math.round(n * 1e4) / 1e4); return /[.e]/.test(s) ? s : s + '.'; };
const v = (a) => 'vec' + a.length + '(' + a.map(f).join(',') + ')';

const BRACKET_BG = base + `
varying vec2 v_uv;
void main(){gl_FragColor=vec4(0.,0.,0.,1.);}`;

const BRACKET_VS = base + `
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
varying vec3 v_tag;
varying vec2 v_p;
varying vec4 v_color;
void main(){v_tag=a_normal;v_p=a_texcoord;v_color=a_color;gl_Position=u_mvp*vec4(a_position,1.);}`;

const BRACKET_PLATE = base + `
varying vec4 v_color;
void main(){gl_FragColor=v_color;}`;

// The value fills the ribbon from below. The light is strongest at the
// pointer and falls off beneath it.
const BRACKET_RIBBON = base + `
varying vec3 v_tag;
varying vec2 v_p;
varying vec4 v_color;
uniform vec2 u_level;
uniform vec2 u_warn;
uniform float u_pulse;
uniform vec4 u_blue_lo;
uniform vec4 u_blue_hi;
uniform vec4 u_red_lo;
uniform vec4 u_red_hi;
void main(){
  float side=step(.5,v_tag.x);
  float d=v_p.y-mix(u_level.x,u_level.y,side);
  float lit=clamp(d+.5,0.,1.);
  float near=1.-smoothstep(90.,400.,d);
  vec3 lo=mix(u_blue_lo.rgb,u_red_lo.rgb*.62,side), hi=mix(u_blue_hi.rgb,u_red_hi.rgb,side);
  vec3 fill=mix(lo,hi,near)*mix(1.,.45+.55*u_pulse,side);
  float hand=clamp(2.6-abs(d),0.,1.);
  vec3 col; float a=v_color.a;
  if(v_tag.y<.5) col=mix(mix(v_color.rgb,fill,lit),vec3(1.),hand);
  else if(v_tag.y<1.5){col=mix(hi,vec3(1.),.12);a*=lit;}
  else if(v_tag.y<2.5){col=mix(v_color.rgb,mix(fill,vec3(1.),.55),lit);a*=1.-hand;}
  else{
    float red=step(v_p.y,u_warn.y), amber=step(v_p.y,u_warn.x)*step(u_warn.y+4.,v_p.y);
    col=mix(vec3(1.,.66,.04),vec3(1.,.02,.02),red);
    col=mix(col,col*.55+.45,red*lit*.5);
    a*=max(red,amber)*(1.-hand);
  }
  if(a<.004) discard;
  gl_FragColor=vec4(col,a);
}`;

// Scale figures. Those beside the pointer light up.
const BRACKET_FIGURE = base + `
varying vec3 v_tag;
varying vec2 v_p;
varying vec4 v_color;
uniform sampler2D u_font;
uniform vec2 u_level;
uniform vec2 u_alert;
void main(){
  float s=texture2D(u_font,v_p).r;
  float a=smoothstep(.42,.58,s);
  if(a<.004) discard;
  vec3 col=v_color.rgb;
  if(v_tag.y>1.5) col=mix(col,vec3(1.,.13,.11),v_tag.x<2.5?u_alert.x:u_alert.y);
  else if(v_tag.y>.5){
    float d=abs(v_tag.z-(v_tag.x<.5?u_level.x:u_level.y));
    col=mix(col,vec3(1.),1.-smoothstep(12.,64.,d));
  }
  gl_FragColor=vec4(col,a*v_color.a);
}`;

const BRACKET_GAUGE = base + `
varying vec3 v_tag;
varying vec2 v_p;
varying vec4 v_color;
uniform vec2 u_level;
uniform vec2 u_alert;
void main(){
  float d=v_p.y-(v_tag.x<.5?u_level.x:u_level.y);
  float a=v_color.a*clamp(d+.5,0.,1.);
  if(a<.004) discard;
  float near=1.-smoothstep(12.,150.,d);
  vec3 col=mix(mix(vec3(.38,.40,.43),vec3(1.),near),mix(vec3(.55,.05,.06),vec3(1.,.16,.14),near),v_tag.x<.5?u_alert.x:u_alert.y);
  gl_FragColor=vec4(col,a);
}`;

// u_count: lamps lit, flash, all red, shown. They fill from the outside.
const BRACKET_LAMP = base + `
varying vec3 v_tag;
varying vec4 v_color;
uniform vec4 u_count;
void main(){
  float a=v_color.a*u_count.w;
  if(a<.004) discard;
  float on=step(v_tag.x+.5,u_count.x);
  vec3 tone=mix(vec3(1.,.72,.03),vec3(1.,.05,.05),max(step(4.5,v_tag.x),u_count.z));
  vec3 off=mix(vec3(.17,.18,.19),vec3(.40,.44,.47),v_tag.y);
  gl_FragColor=vec4(mix(off,mix(tone,vec3(1.),v_tag.y*.55),on*u_count.y),a);
}`;

const S = Bracket.screen, R = Bracket.reticle;
const at = (p) => v([p[0] - S[0], p[1] - S[1]]);
const ends = (i) => v([Bracket.bars[i][0] - S[0], Bracket.bars[i][1] - S[0]]);
// Bars, page dots and the G-force circle.
const BRACKET_SCREEN = base + `
varying vec2 v_uv;
uniform vec4 u_bars;
uniform vec2 u_state;
uniform vec2 u_g;
uniform vec4 u_accent;
uniform vec4 u_accent2;
float cover(float d){return clamp(.5-d,0.,1.);}
void main(){
  vec2 p=v_uv*${v(S.slice(2))};
  vec3 col=vec3(.17,.23,.30);
  float a=0.;
  if(p.y<34.){
    vec2 d=p-${at([1226, 424])};
    float n=clamp(floor(d.x/17.+.5),0.,3.);
    a=cover(length(d-vec2(n*17.,0.))-3.6);
    if(abs(n-u_state.x)<.5) col=vec3(1.);
  }else if(u_state.x>2.5){
    vec2 d=p-${at(R)};
    float r=length(d);
    if(r<${f(R[2] + 14)}){
      float ring=max(cover(abs(r-${f(R[2] - 6)})-.9),max(cover(abs(r-${f((R[2] - 6) * 2 / 3)})-.5),cover(abs(r-${f((R[2] - 6) / 3)})-.5))*.75);
      float axis=max(cover(abs(d.x)-.5),cover(abs(d.y)-.5))*step(r,${f(R[2] - 6)})*.7;
      a=max(ring,axis);
      col=vec3(.34,.44,.55);
      float b=length(d-vec2(u_g.x,-u_g.y)*${f((R[2] - 6) / 1.2)});
      float glow=exp(-b*b*.012)*.45*u_state.y, ball=cover(b-6.2)*u_state.y;
      col=mix(col,u_accent2.rgb,max(ball,glow/(glow+a+.001)));
      col=mix(col,vec3(1.),cover(b-2.6)*u_state.y);
      a=max(max(a,glow),ball);
    }
  }else{
    // Two bars to a side. They lean with the panel around them.
    float low=step(${f((Bracket.bars[0][2] + Bracket.bars[1][2]) / 2 - S[1])},p.y), east=step(${f(S[2] / 2)},p.x);
    vec2 span=mix(mix(${ends(0)},${ends(1)},low),mix(${ends(2)},${ends(3)},low),east);
    float y=p.y-mix(${f(Bracket.bars[0][2] - S[1])},${f(Bracket.bars[1][2] - S[1])},low);
    float value=mix(mix(u_bars.x,u_bars.y,low),mix(u_bars.z,u_bars.w,low),east);
    if(value>=0.){
      float x=p.x-y*mix(.5774,-.5774,east);
      float w=span.y-span.x;
      float box=max(max(span.x-x,x-span.y)*.866,abs(y)-2.2);
      a=cover(box);
      float on=clamp((span.x+w*value-x)*.866+.5,0.,1.);
      col=mix(vec3(.13,.19,.26),vec3(.93,.96,1.),on);
    }
  }
  if(a<.004) discard;
  gl_FragColor=vec4(col,a);
}`;

// A speed limit as signed: a white plate for mph, a red ring for km/h.
const G = Bracket.sign;
const BRACKET_SIGN = base + `
varying vec2 v_uv;
uniform float u_kind;
float cover(float d){return clamp(.5-d,0.,1.);}
float plate(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
void main(){
  if(u_kind<.5) discard;
  vec2 p=(v_uv-.5)*${v(G.slice(2))};
  vec3 col; float a;
  if(u_kind<1.5){
    float d=plate(p+vec2(0.,4.),vec2(29.,28.),5.);
    a=cover(d);
    col=mix(vec3(.95),vec3(.08),cover(abs(d+3.)-.7));
  }else{
    float r=length(p-vec2(0.,5.));
    a=cover(r-29.);
    col=mix(vec3(.95),vec3(.86,.05,.08),cover(23.5-r));
  }
  if(a<.004) discard;
  gl_FragColor=vec4(col,a);
}`;

// The shared text shader, with units on the baseline of the value beside
// them. This atlas has a taller cell, so an edge spans one pixel at 3 / h.
function swap(source, from, to) {
  if (source.split(from).length !== 2) throw new Error('Text shader changed: ' + from);
  return source.replace(from, to);
}
const BASELINE = f(77 / 96);
const BRACKET_TEXT = swap(TEXT_FS, '1.0 - (1.0 - g.y) / sc', `${BASELINE} - (${BASELINE} - g.y) / sc`);

module.exports = { BRACKET_BG, BRACKET_VS, BRACKET_PLATE, BRACKET_RIBBON, BRACKET_FIGURE, BRACKET_GAUGE, BRACKET_LAMP, BRACKET_SCREEN, BRACKET_SIGN, BRACKET_TEXT };
