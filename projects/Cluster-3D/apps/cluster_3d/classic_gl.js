'use strict';

const { TEXT_FS } = require('./shaders_3d');
const { pivots } = require('./classic');

const base = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
float sat(float x) { return clamp(x,0.,1.); }
float grain(vec2 p) { return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))))-.5; }
`;
const point = (p) => 'vec2(' + p.map((v) => v.toFixed(3)).join(',') + ')';

// The two plates are square-root encoded light: what the room puts on the
// materials, and what the backlight puts through the print. Everything is
// added in linear light, so the dials dim without the numerals fading.
const CLASSIC_PLATE = base + `
uniform sampler2D u_day_tex;
uniform sampler2D u_lit_tex;
uniform float u_inset;
uniform vec4 u_room;   // room light RGB, backlight
uniform vec3 u_halo;   // cabin lighting on the fascia
uniform vec4 u_dials;  // speed and tach directions, y down
uniform vec4 u_minis;  // fuel and oil directions
uniform vec4 u_needle;
uniform vec2 u_shift;  // lamps lit, all red
uniform vec2 u_alert;  // fuel reserve, hot oil

// Two facets meet at a raised ridge. The one facing up catches more of the
// windscreen. Returns premultiplied light and coverage.
vec4 hand(vec2 q,vec2 d,vec3 size,float hub) {
  float u=dot(q,d), v=dot(q,vec2(-d.y,d.x));
  float w=mix(size.y,size.z,sat(u/size.x))*(1.-.65*sat((u-size.x*.98)/(size.x*.02)));
  float a=sat(w-abs(v)+.5)*sat(size.x-u+.5)*step(0.,u);
  if(a<=0.) return vec4(0.);
  float up=clamp(v/.9,-1.,1.)*-d.x;
  float edge=sat((w-abs(v))/1.3);
  vec3 c=u_needle.rgb+vec3(0.,.22+.15*up,.24+.15*up)*(.18+.82*u_room.g)*(.35+.65*edge);
  c*=mix(.62,1.,smoothstep(hub,hub+9.,u));
  return vec4(c*c*a,a);
}
// A broad soft shadow, plus the faint red the needle throws on the dial.
void castShadow(inout vec3 col,vec2 q,vec2 d,vec3 size) {
  vec2 s=q-vec2(3.,8.);
  float u=dot(s,d), v=dot(s,vec2(-d.y,d.x));
  float body=smoothstep(-6.,14.,u)*(1.-smoothstep(size.x-16.,size.x+6.,u));
  float w=size.y+3.;
  col*=1.-.30*body*exp(-v*v/(w*w));
  u=dot(q,d); v=dot(q,vec2(-d.y,d.x));
  body=smoothstep(0.,20.,u)*(1.-smoothstep(size.x-8.,size.x+8.,u));
  col+=u_needle.rgb*u_needle.rgb*.021*body*exp(-abs(v)*.13);
}
void main() {
  vec2 p=v_uv*vec2(1920.,646.+2.*u_inset)-vec2(0.,u_inset);
  vec2 uv=vec2(p.x/1920.,(p.y+37.)/720.);
  vec3 day=texture2D(u_day_tex,uv).rgb, lit=texture2D(u_lit_tex,uv).rgb;
  bool right=p.x>960.;
  float side=right?1.:-1.;

  // Pump and oil can turn amber. Both sit at the same place in their gauge.
  vec2 icon=abs(p-vec2(960.+530.7*side,524.4));
  if(max(icon.x,icon.y)<15.) {
    float warn=right?u_alert.y:u_alert.x;
    vec3 amber=mix(vec3(1.),right?vec3(1.15,.26,.2):vec3(1.2,.74,.16),warn);
    lit*=amber; day*=amber;
  }
  vec3 col=day*day*u_room.rgb+lit*lit*u_room.a;

  vec2 c=vec2(960.+534.*side,338.1);
  float r=length(p-c);
  if(u_halo.r+u_halo.g+u_halo.b>.002 && r>294.) {
    // A quiet wash on the leather, like light leaking around the bezels.
    // The bright metal is capped so the rims never turn into neon.
    float tone=min(.0035+dot(day*day,vec3(.55)),.016);
    float box=max(abs(p.x-960.)-236.,abs(p.y-395.)-239.);
    float wash=smoothstep(294.,304.,r)*exp(-(r-294.)*.017);
    col+=u_halo*u_halo*wash*smoothstep(0.,6.,box)*tone*1.25;
  }
  if(r<262.) {
    vec2 main_d=right?u_dials.zw:u_dials.xy, mini_d=right?u_minis.zw:u_minis.xy;
    vec2 q=p-(right?${point(pivots.tach)}:${point(pivots.speed)});
    vec2 m=p-(right?${point(pivots.oil)}:${point(pivots.fuel)});
    vec3 big=vec3(231.5,6.3,1.75), little=vec3(70.3,2.95,1.15);
    float hub=length(p-vec2(960.+534.4*side,338.15));
    float smallHub=length(p-vec2(960.+533.1*side,480.9));
    if(right && u_shift.x>0. && p.y>200. && p.y<258. && abs(p.x-1491.1)<112.) {
      for(int i=0;i<8;i++) {
        float n=float(i);
        if(n>=u_shift.x) break;
        float t=2.120575-n*.1570796;
        float k=length(p-vec2(1491.094+127.262*cos(t),338.031-127.262*sin(t)));
        if(k>30.) continue;
        vec3 lens=u_shift.y>.5||n>5.5?vec3(1.,.055,.03):n>2.5?vec3(1.,.50,.045):vec3(.09,1.,.16);
        float core=1.-smoothstep(3.7,5.1,k);
        col+=lens*(.10*exp(-k*.17)+.95*core)+vec3(.55)*(1.-smoothstep(.3,3.4,k));
      }
    }
    if(hub>42.9) {
      castShadow(col,q,main_d,big);
      vec4 n=hand(q,main_d,big,43.);
      col=col*(1.-n.a)+n.rgb;
    }
    if(smallHub>13.1) {
      castShadow(col,m,mini_d,little);
      vec4 n=hand(m,mini_d,little,13.);
      col=col*(1.-n.a)+n.rgb;
    }
  }
  // Break up banding in the darkest gradients.
  gl_FragColor=vec4(sqrt(max(col,0.))+grain(floor(p))*.0045,1.);
}
`;

// Bars, rules, icons, telltales and the G meter on the center screen.
// Coordinates are the screen art's own units: 1 = 100 pixels, y up.
const CLASSIC_DISPLAY = base + `
uniform sampler2D u_font;
uniform vec3 u_font_cells;
uniform vec4 u_accent;
uniform vec4 u_bars;
uniform vec4 u_hot;
uniform vec4 u_icons;
uniform float u_page;
uniform float u_lamp;
uniform vec2 u_turn;
uniform vec4 u_g;      // lateral, longitudinal, peak, available
const float PX=.0099412;
vec3 col=vec3(0.);
float alpha=0.;
void put(vec3 c,float a) { col=mix(col,c,a); alpha=max(alpha,a); }
float bar(vec2 p,vec2 lo,vec2 hi) {
  vec2 h=(hi-lo)*.5, q=abs(p-lo-h);
  float r=min(h.x,h.y);
  float d=length(max(q-h+r,0.))-r;
  return sat(.5-d/PX);
}
float glyph(vec2 p,float code,vec2 at,float size) {
  if(code<0.) return 0.;
  vec2 g=(p-at)/size;            // icon art fills 74 of 96 cell units
  g=vec2(g.x,-g.y)*.7708333;
  if(max(abs(g.x)/u_font_cells.y,abs(g.y))>.5) return 0.;
  float row=floor(code/u_font_cells.x);
  vec2 uv=vec2((code-row*u_font_cells.x+.5+g.x/u_font_cells.y)/u_font_cells.x,(row+.5+g.y)/u_font_cells.z);
  float w=2.*PX/(size*1.2973);
  return smoothstep(.5-w,.5+w,texture2D(u_font,uv).r);
}
float ring(float r,float at,float w) { return sat(.5-(abs(r-at)-w)/PX); }
float pick(vec4 v,float i) { return i<.5?v.x:i<1.5?v.y:i<2.5?v.z:v.w; }
void main() {
  vec2 p=vec2(v_uv.x*424.+748.-960.,323.-v_uv.y*428.-182.)*PX+vec2(0.,.72);
  float top=2.12;
  if(p.y>1.60) {
    float y=top-.30;
    vec3 on=vec3(.10,1.,.32), off=vec3(.028,.115,.06);
    put(mix(off,on,u_turn.x),glyph(p,ARROW_L,vec2(-1.78,y),.36));
    put(mix(off,on,u_turn.y),glyph(p,ARROW_R,vec2(1.78,y),.36));
    if(u_lamp>.5) put(u_lamp>1.5?vec3(.16,.52,1.):vec3(.12,.93,.40),glyph(p,u_lamp>1.5?HIGH:LOW,vec2(-1.28,y),.31));
  } else if(p.y<.56) {
    put(vec3(.20,.22,.24),max(bar(p,vec2(-1.9,.515),vec2(1.9,.525)),bar(p,vec2(-1.9,-1.55),vec2(1.9,-1.54))));
    if(p.y>.26 && p.x>1.2) for(int i=0;i<4;i++) {
      float n=float(i), x=1.30+n*.155;
      put(abs(n-u_page)<.5?u_accent.rgb:vec3(.23,.25,.27),bar(p,vec2(x,.305),vec2(x+.12,.333)));
    }
    float n=floor((.18-p.y)/.4);
    if(n>=0. && n<4.) {
      float y=-.01-n*.4;
      put(vec3(.62,.65,.68),glyph(p,pick(u_icons,n),vec2(-1.81,y),.21));
      float f=pick(u_bars,n);
      if(f>=0.) {
        put(vec3(.105,.12,.135),bar(p,vec2(-1.9,y-.19),vec2(1.9,y-.156)));
        if(f>.004) put(mix(vec3(.91,.925,.94),vec3(1.,.20,.13),pick(u_hot,n)),
          bar(p,vec2(-1.9,y-.19),vec2(-1.9+max(.034,3.8*f),y-.156)));
      }
    }
    if(u_page>2.5) {
      vec2 q=p-vec2(-1.18,-.62);
      float r=length(q);
      if(r<.80) {
        // Outer ring 1.0 g, inner 0.5 g.
        float line=max(ring(r,.62,.007),ring(r,.31,.004)*.7);
        float cross=max(sat(.5-(abs(q.x)-.003)/PX),sat(.5-(abs(q.y)-.003)/PX))*step(r,.70);
        put(vec3(.045,.052,.06),sat(.5-(r-.62)/PX));
        put(vec3(.36,.39,.42),max(line,cross*.55));
        if(u_g.z>.02) put(u_accent.rgb*.55,ring(r,min(u_g.z,1.25)*.62,.006)*.9);
        if(u_g.w>.5) {
          vec2 g=u_g.xy; float len=length(g);
          g*=min(1.,1.2/max(len,.001))*.62;
          float k=length(q-g);
          put(u_accent.rgb,sat(.5-(k-.072)/PX));
          put(vec3(1.),sat(.5-(k-.030)/PX));
        }
      }
    }
  }
  if(alpha<.004) discard;
  gl_FragColor=vec4(col,alpha);
}
`;

const icon = require('./font_classic').icons;
const code = (name) => icon[name].toFixed(1);
const display = CLASSIC_DISPLAY.replace(/ARROW_L/g, code('arrow-left-bold')).replace(/ARROW_R/g, code('arrow-right-bold'))
  .replace(/HIGH:LOW/g, code('car-light-high') + ':' + code('car-light-dimmed'));

// The shared text shader with an adjustable stroke, so one atlas serves
// both the bold readouts and the lighter labels.
const CLASSIC_TEXT = TEXT_FS
  .replace('float glyphCov(', 'uniform float u_weight;\nfloat glyphCov(')
  .replace('smoothstep(0.5 - w, 0.5 + w, s)', 'smoothstep(u_weight - w, u_weight + w, s)');

module.exports = { CLASSIC_PLATE, CLASSIC_DISPLAY: display, CLASSIC_TEXT };
