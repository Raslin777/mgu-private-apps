'use strict';

// Shaders for Chicane Pro. GLSL ES 1.00, as the KOMBI renderer takes it.
// Only the ground covers the whole panel, and it is black unless the map or
// the road shows. Everything else is drawn where it is visible, without loops
// over the screen or trigonometry. All of them load in the renderer's first
// burst of 16 programs.
const Bracket = require('./bracket');
const Map = require('./crystal_nav_gl');
const Drive = require('./bracket_drive');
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
// A shared shader with one thing changed. Fails loudly when its source moves on.
function swap(source, from, to) {
  if (source.split(from).length !== 2) throw new Error('Shared shader changed: ' + from);
  return source.replace(from, to);
}

// Where the map or the road stands between the hexagons, 0 to 1. It keeps clear
// of the figures at both sides and ends behind the base lines.
const ST = Bracket.stage;
const MASK = `float stage(vec2 p){
  float side=abs(p.x-960.)+max(0.,405.-p.y)*.10-clamp((p.y-405.)*.52,0.,112.);
  return (1.-smoothstep(196.,322.,side))*smoothstep(${f(ST[1] + 12)},${f(ST[1] + 135)},p.y)*step(p.y,630.);
}
`;
// u_look: how much of the map and of the road shows.
const BRACKET_BG = base + `
varying vec2 v_uv;
uniform vec2 u_look;
uniform float u_tall;
${MASK}void main(){
  vec3 c=vec3(0.);
  if(u_look.x+u_look.y>.002){
    vec2 p=v_uv*vec2(1920.,u_tall);
    float m=stage(p), t=smoothstep(180.,600.,p.y);
    c=(mix(vec3(.050,.078,.118),vec3(.022,.036,.058),t)*u_look.x+mix(vec3(.035,.045,.058),vec3(.020,.024,.030),t)*u_look.y)*m;
  }
  gl_FragColor=vec4(c,1.);
}`;

// Moves every corner between the two views and drops what does not show.
const MOVE = `attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
uniform float u_morph;
uniform vec4 u_show;
varying vec3 v_tag;
varying vec2 v_p;
varying vec4 v_color;
float group(float g){return g<.5?1.:g<1.5?u_show.x:g<2.5?u_show.y:g<3.5?u_show.z:u_show.w;}
`;
const BRACKET_VS = base + MOVE + `
void main(){
  float on=group(a_texcoord.y);
  vec2 p=a_position.xy+vec2(a_position.z,a_texcoord.x)*u_morph;
  v_tag=a_normal; v_p=vec2(960.+p.x*250.,323.-p.y*250.); v_color=vec4(a_color.rgb,a_color.a*on);
  gl_Position=on<.003?vec4(2.,2.,2.,1.):u_mvp*vec4(p,0.,1.);
}`;
// Letters keep their atlas place where the outlines keep their way.
const BRACKET_LETTER_VS = base + MOVE + `
void main(){
  float on=group(floor(a_color.a*8.));
  v_tag=a_normal; v_p=a_texcoord; v_color=vec4(a_color.rgb,on);
  gl_Position=on<.003?vec4(2.,2.,2.,1.):u_mvp*vec4(a_position.x+a_position.z*u_morph,a_position.y,0.,1.);
}`;

const BRACKET_PLATE = base + `
varying vec4 v_color;
void main(){gl_FragColor=v_color;}`;

// The value fills the ribbon from below. The light is strongest at the
// pointer and falls off beneath it. The bold outlines brighten beside it (kind 4).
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
  else if(v_tag.y>3.5){
    float by=1.-smoothstep(6.,120.,abs(d));
    col=mix(v_color.rgb,mix(hi,vec3(1.),.35),by*.8);
  }else{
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

// The lit blocks of the small gauges, and the shift lights. u_count: lamps lit,
// flash, all red, shown. The lamps fill from the outside.
const BRACKET_LAMP = base + `
varying vec3 v_tag;
varying vec2 v_p;
varying vec4 v_color;
uniform vec2 u_level;
uniform vec2 u_alert;
uniform vec4 u_count;
void main(){
  vec3 col; float a;
  if(v_tag.z>.5){
    float d=v_p.y-(v_tag.x<.5?u_level.x:u_level.y);
    a=v_color.a*clamp(d+.5,0.,1.);
    float near=1.-smoothstep(12.,150.,d);
    col=mix(mix(vec3(.38,.40,.43),vec3(1.),near),mix(vec3(.55,.05,.06),vec3(1.,.16,.14),near),v_tag.x<.5?u_alert.x:u_alert.y);
  }else{
    a=v_color.a*u_count.w;
    float on=step(v_tag.x+.5,u_count.x);
    vec3 tone=mix(vec3(1.,.72,.03),vec3(1.,.05,.05),max(step(4.5,v_tag.x),u_count.z));
    col=mix(mix(vec3(.17,.18,.19),vec3(.40,.44,.47),v_tag.y),mix(tone,vec3(1.),v_tag.y*.55),on*u_count.y);
  }
  if(a<.004) discard;
  gl_FragColor=vec4(col,a);
}`;

const S = Bracket.screen, R = Bracket.reticle, D = Bracket.widget, Q = Bracket.columnX;
const at = (p, box) => v([p[0] - (box || S)[0], p[1] - (box || S)[1]]);
const ends = (i) => v([Bracket.bars[i][0] - S[0], Bracket.bars[i][1] - S[0]]);
const COVER = 'float cover(float d){return clamp(.5-d,0.,1.);}\n';
// The G-force circle round d = 0, r wide. Sets a and col.
const reticle = (r) => `
    float r=length(d);
    if(r<${f(r + 14)}){
      float ring=max(cover(abs(r-${f(r - 6)})-.9),max(cover(abs(r-${f((r - 6) * 2 / 3)})-.5),cover(abs(r-${f((r - 6) / 3)})-.5))*.75);
      float axis=max(cover(abs(d.x)-.5),cover(abs(d.y)-.5))*step(r,${f(r - 6)})*.7;
      a=max(ring,axis);
      col=vec3(.34,.44,.55);
      float b=length(d-vec2(u_g.x,-u_g.y)*${f((r - 6) / 1.2)});
      float glow=exp(-b*b*.012)*.45*u_state.y, ball=cover(b-6.2)*u_state.y;
      col=mix(col,u_accent2.rgb,max(ball,glow/(glow+a+.001)));
      col=mix(col,vec3(1.),cover(b-2.6)*u_state.y);
      a=max(max(a,glow),ball);
    }`;
const dots = (p, n) => `
    vec2 d=p-${p};
    float n=clamp(floor(d.x/17.+.5),0.,${f(n - 1)});
    a=cover(length(d-vec2(n*17.,0.))-3.6);
    if(abs(n-u_state.x)<.5) col=vec3(1.);`;
// Bars, page dots and the G-force circle. u_state: page, a G reading, strength.
const BRACKET_SCREEN = base + `
varying vec2 v_uv;
uniform vec4 u_bars;
uniform vec3 u_state;
uniform vec2 u_g;
uniform vec4 u_accent2;
uniform float u_slide;
${COVER}void main(){
  if(u_state.z<.004) discard;
  vec2 p=v_uv*${v(S.slice(2))};
  vec3 col=vec3(.17,.23,.30);
  float a=0.;
  if(p.y<34.){${dots(at([1200, 424]), Bracket.NORMAL_PAGES.length)}
  }else if(u_state.x>2.5){
    vec2 d=p-${at(R)}-vec2(u_slide,0.);${reticle(R[2])}
  }else{
    // Two bars to a side. They lean with the panel around them.
    p.x-=u_slide;
    float low=step(${f((Bracket.bars[0][2] + Bracket.bars[1][2]) / 2 - S[1])},p.y), east=step(${f(S[2] / 2)},p.x);
    vec2 span=mix(mix(${ends(0)},${ends(1)},low),mix(${ends(2)},${ends(3)},low),east);
    float y=p.y-mix(${f(Bracket.bars[0][2] - S[1])},${f(Bracket.bars[1][2] - S[1])},low);
    float value=mix(mix(u_bars.x,u_bars.y,low),mix(u_bars.z,u_bars.w,low),east);
    if(value>=0.){
      float x=p.x-y*mix(.5774,-.5774,east);
      float w=span.y-span.x;
      a=cover(max(max(span.x-x,x-span.y)*.866,abs(y)-2.2));
      col=mix(vec3(.13,.19,.26),vec3(.93,.96,1.),clamp((span.x+w*value-x)*.866+.5,0.,1.));
    }
  }
  a*=u_state.z;
  if(a<.004) discard;
  gl_FragColor=vec4(col,a);
}`;

// The M view's left side: four tires round the car, the G-force circle, or bars.
const W = Bracket.wheels, C = Bracket.column;
const CAR = [(W[0][0] + W[1][0]) / 2, (W[0][1] + W[2][1]) / 2];
const BRACKET_WIDGET = base + `
varying vec2 v_uv;
uniform vec4 u_bars;
uniform vec3 u_state;
uniform vec2 u_g;
uniform vec4 u_tone;
uniform vec4 u_accent2;
uniform float u_slide;
${COVER}float box(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
void main(){
  if(u_state.z<.004) discard;
  vec2 p=v_uv*${v(D.slice(2))};
  vec3 col=vec3(.17,.23,.30);
  float a=0.;
  if(p.y<36.){${dots(at([Q[1] - (Bracket.M_PAGES.length - 1) * 17, 222], D), Bracket.M_PAGES.length)}
  }else{
    p.x-=u_slide;
    if(u_state.x<.5){
      vec2 d=p-${at(CAR, D)}, s=vec2(abs(d.x),d.y);
      // The body from above, its glass, and a wheel at each corner.
      float body=min(box(d+vec2(0.,40.),vec2(33.,68.),26.),box(d-vec2(0.,40.),vec2(33.,66.),17.));
      a=max(cover(abs(body)-.8)*.9,cover(body)*.10);
      col=vec3(.40,.50,.62);
      float cabin=box(d-vec2(0.,14.),vec2(25.,52.),13.), roof=box(d-vec2(0.,18.),vec2(19.,27.),7.);
      a=max(a,cover(abs(cabin)-.6)*.6); a=max(a,cover(abs(roof)-.5)*.4);
      vec2 w=vec2(s.x-39.,abs(d.y)-${f((W[2][1] - W[0][1]) / 2)});
      float tire=cover(box(w,vec2(6.5,19.),3.));
      if(tire>0.){
        float tone=d.y<0.?(d.x<0.?u_tone.x:u_tone.y):(d.x<0.?u_tone.z:u_tone.w);
        vec3 t=tone<-.5?vec3(.24,.29,.35):tone<.5?vec3(.16,.80,.40):tone<1.5?vec3(1.,.66,.05):vec3(1.,.15,.12);
        col=mix(col,t*(.72+.28*step(1.6,mod(d.y+400.,6.))),tire);
        a=max(a,tire);
      }
    }else if(u_state.x<1.5){
      vec2 d=p-${at([CAR[0], CAR[1]], D)};${reticle(104)}
    }else{
      float n=clamp(floor((p.y-${f(C[0] - 8 - D[1])})/${f(C[1] - C[0])}),0.,3.);
      float value=n<.5?u_bars.x:n<1.5?u_bars.y:n<2.5?u_bars.z:u_bars.w;
      float y=p.y-${f(C[0] + 24 - D[1])}-n*${f(C[1] - C[0])}, x=p.x-${f(Q[0] - D[0])};
      if(value>=0.){
        a=cover(max(max(-x,x-${f(Q[1] - Q[0])}),abs(y)-2.));
        col=mix(vec3(.13,.19,.26),mix(u_accent2.rgb,vec3(1.),.12),clamp(${f(Q[1] - Q[0])}*value-x+.5,0.,1.));
      }
    }
  }
  a*=u_state.z;
  if(a<.004) discard;
  gl_FragColor=vec4(col,a);
}`;

// A speed limit as signed: a white plate for mph, a red ring for km/h.
const G = Bracket.sign;
const BRACKET_SIGN = base + `
varying vec2 v_uv;
uniform vec2 u_kind;
float cover(float d){return clamp(.5-d,0.,1.);}
float plate(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
void main(){
  if(u_kind.x<.5||u_kind.y<.004) discard;
  vec2 p=(v_uv-.5)*${v(G.slice(2))};
  vec3 col; float a;
  if(u_kind.x<1.5){
    float d=plate(p+vec2(0.,4.),vec2(29.,28.),5.);
    a=cover(d);
    col=mix(vec3(.95),vec3(.08),cover(abs(d+3.)-.7));
  }else{
    float r=length(p-vec2(0.,5.));
    a=cover(r-29.);
    col=mix(vec3(.95),vec3(.86,.05,.08),cover(23.5-r));
  }
  a*=u_kind.y;
  if(a<.004) discard;
  gl_FragColor=vec4(col,a);
}`;

// The shared text shader, with units on the baseline of the value beside
// them. This atlas has a taller cell, so an edge spans one pixel at 3 / h.
const BASELINE = f(77 / 96);
const BRACKET_TEXT = swap(TEXT_FS, '1.0 - (1.0 - g.y) / sc', `${BASELINE} - (${BASELINE} - g.y) / sc`);

/* ---------- the map ---------- */
// Crystal Deck Nav's own road shaders. Their layer is only as large as the
// stage, so its middle is not the scene's.
const lower = (code) => swap(code, 'vec4(at * c.z', `vec4((at + vec2(0.0, ${f(ST[1] + ST[3] / 2 - 323)})) * c.z`);
const BRACKET_STREET_VS = lower(Map.NAV_STREET_VS), BRACKET_ROUTE_VS = lower(Map.NAV_ROUTE_VS);
// BMW's orange arrow.
const BRACKET_ARROW = swap(swap(Map.NAV_ARROW, 'mix(vec3(0.630, 0.862, 0.990), vec3(0.396, 0.682, 0.893)', 'mix(vec3(1.0, 0.560, 0.140), vec3(0.880, 0.360, 0.030)'),
  'vec4(min(c, 1.0) * on, max(on, shade))', 'vec4(min(c, 1.0) * on, max(on, shade)) * u_on').replace('uniform vec2 u_size;', 'uniform vec2 u_size;\nuniform float u_on;');

// Darkens the map and the road towards their edges, and holds the plate behind
// the street's name. u_look: what shows, of anything, and half the plate.
const NAME = Bracket.layout.street.box;
const BRACKET_VEIL = base + `
varying vec2 v_uv;
uniform vec2 u_look;
${COVER}${MASK}void main(){
  vec2 p=${v(ST.slice(0, 2))}+v_uv*${v(ST.slice(2))};
  float dark=1.-stage(p)*u_look.x;
  vec2 q=abs(p-${v([960, NAME[1] + NAME[3] / 2 - 0.5])});
  float d=length(vec2(max(q.x-u_look.y+14.,0.),q.y))-14.;
  float plate=cover(d)*.84*step(15.,u_look.y)*u_look.x;
  vec3 c=mix(vec3(.030,.045,.060),vec3(.42,.52,.60),clamp(1.2-abs(d+.6),0.,1.)*.5);
  gl_FragColor=vec4(c*plate,max(dark,plate));
}`;

/* ---------- the road ahead ---------- */
const F = Drive.FOCAL;
// Metres: x to the right, y up, s ahead. u_eye: height, cosine and sine of the
// camera's pitch, metres behind.
const EYE = `uniform mat4 u_mvp;
uniform vec4 u_eye;
vec3 eye(float x,float y,float s){float a=s+u_eye.w, b=y-u_eye.x; return vec3(x,b*u_eye.y+a*u_eye.z,max(a*u_eye.y-b*u_eye.z,.4));}
vec4 place(vec3 e){e.y-=e.z*${f(Drive.LOWER / Drive.FOCAL)}; return u_mvp*vec4(e.x*.25,e.y*.25,-e.z*.25,1.);}
`;
// a_normal: which line, what (0 line, 1 surface), and how far across.
const BRACKET_ROAD_VS = base + `
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
${EYE}uniform vec4 u_off;
uniform vec4 u_bend;
varying vec4 v_at;
varying vec2 v_edge;
float pick(vec4 a,float i){return i<.5?a.x:i<1.5?a.y:i<2.5?a.z:a.w;}
void main(){
  float s=a_position.z, i=a_normal.x;
  float mid=u_bend.x*s+u_bend.y*s*s+u_bend.z*s*s*s;
  float x=mid+mix(pick(u_off,i),pick(u_off,i+1.),a_normal.z*a_normal.y);
  vec3 e=eye(x,0.,s<${f(Drive.NEAR)}?s:${f(Drive.NEAR)}+(s-${f(Drive.NEAR)})*${f(Drive.SHORT)});
  float px=${f(F)}/e.z, wide=max(.075*px,.8), reach=wide+1.;
  float line=1.-a_normal.y;
  e.x+=a_texcoord.x*reach/px*line;
  v_edge=vec2(a_texcoord.x*reach,wide);
  v_at=vec4(s,i,a_normal.y,a_normal.z);
  gl_Position=place(e);
}`;
// u_kind: 0 no line, 1 dashed, 2 solid. u_tone: 0 white, 1 amber, 2 red, 3 green.
// u_area: strength of the lanes left, own and right. u_lead: what the car keeps
// its distance to: metres ahead, strength, warning. u_run: metres driven.
const BRACKET_ROAD = base + `
varying vec4 v_at;
varying vec2 v_edge;
uniform vec4 u_kind;
uniform vec4 u_line;
uniform vec4 u_tone;
uniform vec4 u_area;
uniform vec4 u_lead;
uniform float u_run;
float pick(vec4 a,float i){return i<.5?a.x:i<1.5?a.y:i<2.5?a.z:a.w;}
void main(){
  float s=v_at.x, i=floor(v_at.y+.5);
  float haze=(1.-smoothstep(38.,96.,s))*smoothstep(-9.,-4.,s);
  vec3 c; float a;
  if(v_at.z>.5){
    float own=step(.5,i)*step(i,1.5), edge=abs(v_at.w-.5)*2.;
    c=mix(vec3(.19,.22,.26),vec3(.25,.29,.34),own);
    a=pick(u_area,i)*(.30+.18*own);
    float lit=own*u_lead.y*smoothstep(.5,5.,s)*(1.-smoothstep(u_lead.x-1.5,u_lead.x,s));
    vec3 g=mix(vec3(.10,.78,.42),vec3(1.,.16,.10),u_lead.z);
    c=mix(c,g,lit*.75); a=mix(a,.10+.34*edge*edge,lit*.8);
  }else{
    float kind=pick(u_kind,i), tone=pick(u_tone,i);
    float on=pick(u_line,i)*clamp(v_edge.y+.5-abs(v_edge.x),0.,1.);
    float blur=clamp(s*s*.0006,.05,2.);
    float t=abs(mod(s+u_run,12.)-6.);
    float dash=smoothstep(3.-blur,3.+blur,t);
    a=on*mix(1.,mix(dash,.45,smoothstep(45.,80.,s)),step(.5,kind)*step(kind,1.5))*step(.5,kind);
    c=tone<.5?vec3(.86,.90,.95):tone<1.5?vec3(1.,.68,.10):tone<2.5?vec3(1.,.14,.10):vec3(.20,.95,.52);
  }
  gl_FragColor=vec4(c,a*haze);
}`;
// Road users and the own car. a_color.a names the material (make_drive_models.js).
// The panel has no antialiasing for models, so a surface seen from its edge
// turns transparent there over about a pixel.
const BRACKET_CAR_VS = base + `
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
attribute vec4 a_color;
${EYE}uniform vec4 u_at;
uniform vec3 u_size;
uniform vec4 u_paint;
uniform vec4 u_lamps;
uniform vec4 u_glow;
varying vec4 v_col;
varying float v_rim;
void main(){
  vec3 m=a_position*u_size, n=a_normal;
  vec2 g=vec2(m.x*u_at.z+m.z*u_at.w,m.x*u_at.w-m.z*u_at.z);
  vec3 e=eye(u_at.x+g.x,m.y,u_at.y+g.y);
  float haze=(1.-smoothstep(${f(Drive.squeeze(58))},${f(Drive.squeeze(98))},u_at.y))*u_paint.a;
  float k=a_color.a;
  if(k<.1){
    v_col=vec4(u_glow.rgb,a_texcoord.x*mix(.62,.95,u_glow.a)*haze); v_rim=1.;
  }else{
    vec3 w=vec3(n.x*u_at.z+n.z*u_at.w,n.y,n.x*u_at.w-n.z*u_at.z);
    vec3 look=normalize(vec3(u_at.x+g.x,m.y-u_eye.x,u_at.y+g.y+u_eye.w));
    float face=max(dot(w,-look),0.), grazing=1.-face;
    float sky=.5+.5*w.y;
    vec3 c=k>.9?u_paint.rgb:a_color.rgb;
    float shine=k>.9?1.:k>.7?.45:0.;
    c=c*(.26+.60*sky*sky+.22*max(dot(w,vec3(-.42,.70,-.57)),0.))*a_color.r*step(.9,k)+c*(.30+.70*sky)*step(k,.9);
    c+=vec3(.50,.60,.74)*shine*grazing*grazing*grazing*(.25+.55*sky);
    float lamp=0.;
    if(k<.7&&k>.5) {lamp=max(u_lamps.x,.28); c=mix(vec3(1.,.13,.09),vec3(1.,.64,.10),u_lamps.y)*max(lamp,u_lamps.y);}
    else if(k<.5&&k>.3) {lamp=max(u_lamps.x,.28); c=mix(vec3(1.,.13,.09),vec3(1.,.64,.10),u_lamps.z)*max(lamp,u_lamps.z);}
    else if(k<.3) c=vec3(.80,.87,.95)*mix(.35,1.,u_lamps.w);
    v_col=vec4(c,haze); v_rim=face*7.;
  }
  gl_Position=u_paint.a<.004?vec4(2.,2.,2.,1.):place(e);
}`;
const BRACKET_CAR = base + `
varying vec4 v_col;
varying float v_rim;
void main(){
  float a=v_col.a*clamp(v_rim,0.,1.);
  if(a<.02) discard;
  gl_FragColor=vec4(v_col.rgb,a);
}`;

module.exports = {
  BRACKET_BG, BRACKET_VS, BRACKET_LETTER_VS, BRACKET_PLATE, BRACKET_RIBBON, BRACKET_FIGURE, BRACKET_LAMP, BRACKET_SCREEN, BRACKET_WIDGET, BRACKET_SIGN, BRACKET_TEXT,
  BRACKET_STREET_VS, BRACKET_STREET_FS: Map.NAV_STREET_FS, BRACKET_ROUTE_VS, BRACKET_ROUTE_FS: Map.NAV_ROUTE_FS, BRACKET_ARROW, BRACKET_VEIL,
  BRACKET_ROAD_VS, BRACKET_ROAD, BRACKET_CAR_VS, BRACKET_CAR,
};
