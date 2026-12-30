'use strict';

const base = `#version 100
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform vec4 u_accent;
float sat(float x) { return clamp(x,0.,1.); }
float sq(float x) { return x*x; }
// In screen space the far end of the bend meets the displaced valley.
// The rear axle stays at dy=198. Each tree uses the depth of its roots.
float pathX(float dy, float steer) {
  float t=sat(1.-dy/198.);
  return steer*(18.+t*(76.+70.*t*t));
}
float band(float d,float halfWidth) { return 1.-smoothstep(halfWidth-.55,halfWidth+.55,abs(d)); }
float grain(vec2 p) { return fract(52.982 * fract(dot(p,vec2(.06711056,.00583715))))-.5; }
`;
const surface = base + `
varying vec4 v_col;
varying vec2 v_pos;
`;

// Both materials evaluate the same two lamp footprints in road coordinates.
// x is signed distance from lane center, z is camera distance and h is
// height above the road, all in scene metres.
const headlights = `
uniform vec4 u_beams; // left dipped, right dipped, main beam, signed steering
vec3 beamColor(float day) {
  return mix(vec3(.86,.94,1.),vec3(.74,.86,1.),u_beams.z)*(1.-.81*day);
}
float beamAt(float x,float z,float h) {
  float highBeam=u_beams.z;
  vec2 low=max(u_beams.xy,vec2(.62*highBeam));
  if(low.x+low.y<=.001) return 0.;
  if(z<=6.5) return 0.;
  float d=z-6.5;
  float steer=u_beams.w;
  float aim=steer*(.54+min(2.45,.14*d));
  vec2 delta=vec2(x-aim)+vec2(.86,-.86);
  vec2 spread=delta/(1.16+.125*d);
  vec2 hot=1./(1.+spread*spread);
  float center=dot(hot,low)*.52;
  // Broad near-field pools, a soft dipped cutoff, then a narrower
  // long throw that carries up the trunks on high beam.
  float dipped=(1.-smoothstep(23.,40.,d))*(1.-smoothstep(.55,1.85,h+.018*d));
  float wide=exp(-abs(x-aim)/(3.3+.17*d))*mix(low.x,low.y,smoothstep(-1.,1.,x));
  float fill=(.88*center+.40*wide)*dipped;
  if(highBeam>0.) {
    float high=highBeam*(1.-smoothstep(47.,120.,d))*(1.-smoothstep(1.3+.038*d,4.4+.06*d,h));
    float axis=(x-.66*aim)/(1.8+.072*d);
    fill+=high*(.76/(1.+axis*axis)+.32*exp(-abs(x-aim)*.14));
  }
  // The inside lamp sweeps the shoulder, independently of the lane bend.
  float side=max(0.,sign(x)*steer);
  float corner=exp(-abs(x-8.*steer)*.21-abs(d-15.)*.05);
  float sideLamp=x<0.?low.x:low.y;
  fill+=side*corner*sideLamp*(1.-smoothstep(1.1,3.3+highBeam*1.7,h))*.89;
  return fill*smoothstep(0.,4.,d);
}
`;

const ALPINE_BG = base + `
uniform float u_inset;
uniform float u_dialOffset;
uniform vec4 u_headers;
uniform vec2 u_fog;
// Interpolate four stable samples for the high clouds. The upper layer
// drifts on the same continuous wind phase as the mist in the pass.
float cirrus(vec2 p) {
  vec2 cell=floor(p), t=fract(p);
  t=t*t*(3.-2.*t);
  return mix(mix(grain(cell),grain(cell+vec2(1.,0.)),t.x),
    mix(grain(cell+vec2(0.,1.)),grain(cell+1.),t.x),t.y);
}
uniform float u_radius;
uniform float u_headlampIcon;
uniform vec4 u_bg;
uniform vec4 u_sun; // sky light RGB and signed bend
uniform vec4 u_light; // daylight, twilight, sun arc X, sun elevation
uniform vec2 u_weather; // falling rain, road wetness
uniform vec4 u_bars;
uniform vec4 u_state; // fuel, reserve, BC page, shift intensity
void main() {
  vec2 p=v_uv*vec2(1920.,646.+2.*u_inset)-vec2(0.,u_inset);
  float x=p.x, y=p.y;
  vec2 q=p-vec2(960.,323.+u_dialOffset);
  float r=length(q);
  vec3 col=u_bg.rgb + vec3(.018,.035,.058)*exp(-abs(y-256.)*.004);
  col+=u_accent.rgb*(.085+u_state.w*.1)*exp(-abs(r-u_radius)*.012);
  // The sky contribution is exactly zero from y=305 down. The
  // mode stripes and headlight icon are both above this boundary.
  if (x<750. && y<305.) {
    float f=1.-smoothstep(612.,749.,x);
    float day=u_light.x, dusk=u_light.y;
    float horizon=exp(-abs(y-260.)*.011);
    float valley=352.+pathX(0.,u_sun.w)*(1.-smoothstep(.16,.76,abs(u_light.w)));
    float altitude=u_light.w;
    vec2 sunPos=vec2(valley+55.*u_light.z*abs(altitude)+42.*altitude,222.-158.*altitude);
    vec2 moonPos=vec2(valley-60.*u_light.z*abs(altitude)-53.*altitude,219.+145.*altitude);
    float sun=length(p-sunPos);
    float moon=length(p-moonPos);
    vec3 night=vec3(.005,.012,.048)+horizon*vec3(.09,.21,.43);
    vec3 noon=mix(vec3(.037,.176,.38),vec3(.66,.845,.945),pow(sat(y/259.),1.35));
    vec3 amber=mix(vec3(.038,.07,.164),vec3(1.,.446,.151),pow(sat(y/260.),1.92));
    amber+=vec3(.24,.06,.11)*exp(-abs(y-173.)*.016);
    vec3 sky=mix(mix(night,noon,day),amber,dusk);
    if(y>22. && y<251.) {
      vec2 q=vec2(x*.008,(y+.057*x)*.042);
      q+=vec2(.62*sin(u_fog.y),.25*cos(u_fog.y));
      float bank=cirrus(q);
      float plume=cirrus(q*2.77+bank*.83);
      float veil=smoothstep(.015,.53,bank+.38*plume+.07*sin(q.y*13.+q.x));
      float cloudCover=veil*smoothstep(22.,106.,y)*(1.-smoothstep(186.,251.,y));
      vec3 ice=mix(vec3(.38,.55,.73),vec3(1.,.51,.275),dusk);
      sky+=ice*cloudCover*(.035+.27*day+.19*dusk);
      sky+=vec3(.95,.44,.18)*dusk*exp(-abs(y-sunPos.y)*.048-sun*.007)*.36;
    }
    if(y<232. && day<1.) {
      vec2 cell=floor(p/3.);
      float star=step(.494,grain(cell+floor(cell.y*.24)*.32));
      sky+=star*exp(-length(mod(p,3.)-1.5)*1.55)*(1.-day)*(1.-dusk)*.88;
    }
    float daylight=smoothstep(-.16,.045,altitude);
    sky+=daylight*(vec3(.91,.64,.356)*exp(-sun*.019)
      +vec3(.46,.32,.165)*exp(-abs(sun-17.)*.08)
      +vec3(.96,.93,.79)*(1.-smoothstep(16.,17.8,sun)));
    float moonlight=1.-smoothstep(-.24,-.045,altitude);
    float crescent=smoothstep(16.,17.,length(p-moonPos-vec2(7.,-5.)));
    sky+=moonlight*vec3(.62,.81,1.)*(.34*exp(-moon*.025)+(1.-smoothstep(17.,18.,moon))*(.13+crescent));
    if(u_weather.x>.001) {
      float mist=sin(x*.023+y*.029)+.41*sin(x*.052-y*.079)+.25*sin(y*.21+x*.085);
      vec3 cloud=mix(vec3(.022,.045,.094),vec3(.18,.27,.37),day);
      cloud+=(.09+.19*day)*horizon+mist*.014;
      sky=mix(sky,cloud,.89*u_weather.x);
    }
    vec2 mode=p-u_headers.xy;
    float vignette=1.-.75*exp(-length((mode-vec2(185.,76.))*vec2(.47,1.))*.011);
    // A feathered dark backing keeps the lettering readable over snow and sun.
    vec2 edge=max(abs(mode-vec2(210.,93.))-vec2(110.,14.),vec2(0.));
    vignette*=mix(1.,smoothstep(0.,32.,length(edge)),.72*step(1.,u_headers.x));
    col=mix(col,sky*vignette,f*(1.-smoothstep(260.,305.,y)));
    // The dipped-beam rays tilt downward. Main beam rays are horizontal.
    vec2 lamp=p-vec2(616.,92.);
    if(u_headlampIcon>.5 && abs(lamp.x)<54. && abs(lamp.y)<40.) {
      float high=step(1.5,u_headlampIcon);
      vec3 led=mix(vec3(.16,1.,.53),vec3(.16,.55,1.),high);
      float rayY=lamp.y+(1.-high)*.36*(lamp.x+6.);
      float rays=band(mod(rayY+2.5,5.)-2.5,1.14)*band(rayY,11.)*band(lamp.x+12.,8.);
      float lens=band(length(vec2(max(0.,lamp.x-3.)*.78,lamp.y))-12.,1.45)*smoothstep(-2.,-.8,lamp.x);
      lens=max(lens,band(lamp.x+2.-.016*lamp.y*lamp.y,1.42)*band(lamp.y,12.));
      float halo=exp(-dot(lamp,lamp)*.0019);
      col=mix(col,vec3(.006,.018,.033)+led*.16,halo*.89);
      col=mix(col,led,max(rays,lens));
    }
    // Three inclined enamel strips beside the drive mode.
    float u=(mode.x-102.+(mode.y-93.)*.42)/12.;
    if(u>0. && u<3.) col+=band(mode.y-93.,12.)*smoothstep(0.,.14,fract(u))*
      (u<1.?vec3(.09,.65,1.):u<2.?vec3(.12,.26,.81):vec3(1.,.12,.12));
  }
  if(x>=1360. && x<=1820.) {
    float u=(x-1360.)/460.;
    if(u>=0. && u<=1.) {
      float row=floor((y-161.)/87.);
      if(row>=0. && row<4. && u_state.z<2.5) {
        float t=row<.5?u_bars.x:row<1.5?u_bars.y:row<2.5?u_bars.z:u_bars.w;
        float dy=y-(205.+87.*row);
        if(abs(dy)<25. && t>=0.) {
          float activeBar=1.-smoothstep(t-.001,t+.001,u);
          float cut=smoothstep(.01,.09,fract(u*40.));
          vec3 fill=mix(u_accent.rgb*.56,u_accent.rgb+vec3(.29),sat(u/max(.01,t)));
          float sheen=.84+.15*smoothstep(-3.,2.,dy)+.27*band(dy+2.85,.58);
          col+=cut*band(dy,4.)*mix(vec3(.089,.133,.177),fill,activeBar)*sheen;
          col+=band(dy-4.2,.53)*vec3(.046,.078,.097);
          col+=activeBar*.16*u_accent.rgb*exp(-abs(dy)*.18);
          col+=band(dy,6.)*band((u-t)*460.,1.4)*step(.001,t)*.84;
        }
      }
      // Page index, separation line and permanent reserve gauge.
      float k=(x-u_headers.z-1728.)/24.;
      if(k>0. && k<4.) col+=band(y-u_headers.w-93.,2.)*step(.16,fract(k))*
        (abs(floor(k)-u_state.z)<.5?u_accent.rgb:vec3(.14,.21,.26));
      float fuelU=(x-1361.)/455.;
      vec3 fuelCol=u_state.y>.5 ? vec3(1.,.42,.055) : u_accent.rgb;
      col+=band(y-594.,3.)*mix(vec3(.1,.14,.17),fuelCol,step(fuelU,u_state.x));
      col+=band(y-594.,6.)*band((fuelU-u_state.x)*455.,1.8)*step(.001,u_state.x);
    }
  }
  float sep=smoothstep(50.,112.,min(x,1920.-x))*(1.-smoothstep(526.,667.,min(x,1920.-x)));
  col+=sep*band(y-514.,.75)*vec3(.19,.24,.29);
  gl_FragColor=vec4(col+grain(p)*.011,1.);
}`;

const ALPINE_RANGE_VS = base + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
uniform vec2 u_travel;
varying vec4 v_col;
varying vec2 v_pos;
void main() {
  float period=a_position.z;
  // A trailing station can already be behind the eye. Keep its
  // projection offscreen on the correct side of the road.
  float distanceM=max(0.,mod(a_texcoord.x-u_travel.x,period)+a_texcoord.y);
  float d=distanceM/period;
  float zoom=370./(distanceM+.008*period);
  float lateral=a_position.x*zoom;
  float fade=1.-smoothstep(.65,1.,d);
  float rawHeight=a_position.y*zoom*fade;
  // Roll the summits into the upper vignette under the mode label.
  float altitude=rawHeight>0.?160.*(1.-exp(-rawHeight*.009)):rawHeight;
  float x=352.+lateral+pathX(0.,u_travel.y);
  float y=265.-altitude;
  float depth=-1060.+a_color.x*42.-d*260.;
  vec2 xy=vec2(x-960.,323.-y)*(1.-depth/1295.5);
  gl_Position=u_mvp*vec4(xy/256.,depth/256.,1.);
  v_col=a_color;
  v_pos=vec2(a_texcoord.x+a_texcoord.y,a_color.y*period);
  v_uv=vec2(x,y);
}`;

const ALPINE_MOUNTAINS = surface + `
uniform vec4 u_sun; // sky light RGB and signed bend
uniform vec4 u_light; // daylight, twilight, sun arc X, sun elevation
uniform vec2 u_weather; // falling rain, road wetness
void main(){
  float x=v_uv.x,y=v_uv.y, layer=v_col.x/3., h=v_col.y;
  if(x>759.) discard;
  float haze=exp(-abs(x-352.-pathX(0.,u_sun.w))*.009);
  float light=sat(.42-v_col.z*.74+v_col.w*.26);
  // Rock gullies run downhill in terrain coordinates. Snow gathers
  // on shelves and the lee side of the ridge, leaving darker ribs exposed.
  float slope=v_col.z;
  vec2 rock=v_pos*vec2(.14398966,.038);
  float fold=sin(rock.x+rock.y*.28+3.8*v_col.w);
  float vein=sin(rock.x*3.+rock.y*.73+fold*2.4+slope);
  float grit=grain(floor(rock*vec2(3.,1.7)));
  float stria=.32*fold+.24*vein+.42*grit;
  float ledge=sat(.5-stria-.25*abs(slope));
  float snowline=h+.077*stria+.078*abs(slope)-.165*ledge;
  float snow=(1.-smoothstep(.07,.31,snowline))*(1.-smoothstep(.18,.72,layer));
  float sunlit=smoothstep(-.3,.72,.34-slope*u_light.z-.21*stria);
  vec3 stone=mix(vec3(.157,.218,.313),vec3(.014,.032,.045),pow(layer,.76));
  vec3 col=stone*(.46+.84*light+.24*stria);
  vec3 ice=mix(vec3(.33,.495,.68),vec3(.93,.94,.91),sunlit);
  ice=mix(ice,vec3(1.,.587,.321),.83*sunlit*u_light.y);
  col=mix(col,ice*(.77+.23*light+.115*stria),snow*.92);
  col+=u_sun.rgb*(.29*haze+.085*light)*(1.-layer);
  col+=u_accent.rgb*(.035+.069*h)*(1.-.68*layer);
  col+=vec3(.21,.24,.3)*exp(-abs(y-263.)*.045)+u_sun.rgb*haze*.5*exp(-abs(y-261.)*.031);
  vec3 night=col*vec3(.18,.30,.49)+vec3(.012,.024,.053)*(1.-layer);
  col=mix(night,col+vec3(.055,.096,.127)*(1.-layer),u_light.x);
  col+=u_light.y*u_sun.rgb*(.29*snow+.22*haze)*(1.-layer);
  vec3 fog=mix(vec3(.066,.113,.18),vec3(.33,.41,.5),u_light.x);
  col=mix(col,fog,u_weather.x*(.28+.37*(1.-layer)+.13*haze));
  float alpha=(1.-smoothstep(262.,284.,y))*(1.-smoothstep(646.,758.,x))*smoothstep(103.,149.,y);
  gl_FragColor=vec4(col,alpha);
}`;

const ALPINE_FOREST_VS = base + `
attribute vec3 a_position;
varying vec3 v_tree;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
uniform vec2 u_travel;
varying vec4 v_col;
varying vec2 v_pos;
void main() {
  float period=a_position.z;
  float z=mod(a_color.x-u_travel.x,period);
  float zoom=370./max(z,1.);
  float farFade=1.-smoothstep(.55,1.,z/period);
  float x=352.+a_position.x*zoom+pathX(2.*zoom,u_travel.y);
  float y=262.-a_position.y*zoom*farFade;
  float depth=-672.-z*.18;
  vec2 xy=vec2(x-960.,323.-y)*(1.-depth/1295.5);
  gl_Position=u_mvp*vec4(xy/256.,depth/256.,1.);
  // All four corners carry the same left edge. Reject whole trees to
  // the right of the scenery before rasterizing the oversized quads.
  if(352.+a_color.w*zoom+pathX(2.*zoom,u_travel.y)>740.){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  v_col=vec4(a_color.y,a_color.z,z/period,farFade);
  v_tree=vec3(a_position.x,z,max(0.,a_position.y+2.));
  v_pos=vec2(x,y);
  v_uv=a_texcoord;
}`;

const ALPINE_FOREST = surface + headlights + `
varying vec3 v_tree;
uniform float u_parked;
uniform vec4 u_sun; // sky light RGB and signed bend
uniform vec4 u_light; // daylight, twilight, sun arc X, sun elevation
uniform vec2 u_weather; // falling rain, road wetness
void main(){
  float x=v_pos.x;
  float u=abs(v_uv.x);
  float h=1.-v_uv.y;
  // The branch mask is bounded by h * (0.606 + 0.19 + 0.30
  // + 0.125 + 0.09). Reject empty corners before the noise lookups.
  if(x>738. || u>max(.023,h*1.32)) discard;
  float seed=v_col.x;
  float noise=grain(vec2(floor(57.*h-8.*u),floor(seed*350.)+sign(v_uv.x)));
  float tuft=grain(floor(vec2(29.*v_uv.x,81.*h-13.*u))+seed);
  float tier=floor((12.+seed*4.)*h);
  float fork=grain(vec2(tier+seed,sign(v_uv.x)));
  float branch=fract((11.+seed*4.)*h-1.8*u+seed+.37*fork+.16*noise+.22*tuft);
  float edge=h*(.606+.38*noise+.30*branch+.25*fork+.18*tuft);
  edge*=1.-.48*smoothstep(.79,.99,h);
  if(u>max(.022,edge)) discard;
  float haze=exp(-abs(x-352.-pathX(0.,u_sun.w))*.016);
  vec3 c=vec3(.012,.027,.043)+vec3(.033,.061,.082)*(2.-v_col.y);
  c*=.53+.69*seed+noise*.49;
  float shoots=smoothstep(.56,.95,branch+.33*noise)*smoothstep(.07,.42,h);
  c+=vec3(.034,.092,.047)*(.34+seed)*(.36+.69*shoots+.31*tuft)*u_light.x;
  c+=vec3(.129,.061,.023)*band((u-.009)*128.,1.8)*smoothstep(.57,.92,h);
  c+=haze*(.36*u_sun.rgb+.11)+.024*u_accent.rgb;
  c+=u_sun.rgb*(.053+.17*u_light.y)*step(edge-.047,u)*step(0.,v_uv.x*(352.-x));
  c+=vec3(.054,.081,.095)*smoothstep(.35,.96,h);
  c=mix(c,vec3(.018,.038,.059),smoothstep(.72,1.,h));
  c*=mix(vec3(.29,.39,.58),vec3(1.22,1.38,1.24),u_light.x);
  c+=u_weather.x*(.42+haze)*mix(vec3(.046,.08,.13),vec3(.14,.17,.21),u_light.x);
  // With no lamps the entire needle illumination term is zero.
  if(max(max(u_beams.x,u_beams.y),u_beams.z)>0.){
    float incoming=beamAt(v_tree.x,v_tree.y,v_tree.z);
    float face=sat(.63-.66*sign(v_tree.x)*v_uv.x);
    float needles=.32+.36*branch+.41*noise+.22*seed+.29*tuft+.35*fork;
    float fringe=smoothstep(edge-.085,edge,u);
    vec3 fir=mix(vec3(.24,.46,.40),vec3(.56,.71,.69),seed);
    vec3 irradiance=beamColor(u_light.x)*incoming;
    c+=irradiance*fir*face*(needles+.57*fringe);
    c+=irradiance*(.021+.085*u_weather.x);
    // Scattered light is strongest low in the wet air at the forest edge.
    float scattering=exp(-abs(v_pos.y-262.)*.039-abs(x-352.-pathX(0.,u_beams.w))*.009);
    c+=u_weather.x*scattering*beamColor(u_light.x)*(.16*u_beams.z+.054*max(u_beams.x,u_beams.y));
  }
  float baseFade=u_parked>.5?1.-smoothstep(254.,274.+8.*seed,v_pos.y):1.;
  gl_FragColor=vec4(c,baseFade*v_col.w*(1.-smoothstep(649.,738.,x))*(1.-smoothstep(.89,1.,h)));
}`;

const ALPINE_ROAD = base + headlights + `
uniform vec4 u_orbit;
uniform vec4 u_doors;
uniform vec3 u_cabin;
uniform vec2 u_lamps;
uniform float u_rainTime;
uniform vec4 u_drive; // metres mod 48, steering, brake lamps, speed fraction
uniform vec4 u_sun; // sky light RGB and signed bend
uniform vec4 u_light; // daylight, twilight, sun arc X, sun elevation
uniform vec2 u_weather; // falling rain, road wetness
void main() {
  // Project the road plane to metres so every marking passes at road speed.
  float dy=275.*v_uv.y;
  if(u_orbit.x>.5){
    // Unproject this asphalt sample onto the plane of the four contact
    // patches. Shadows and lamp spill follow the car through the orbit.
    float dx=v_uv.x-352.;
    float dyPark=dy-64.;
    if(abs(dx)>=369. || dyPark>=198.) {
      gl_FragColor=vec4(0.);
      return;
    }
    float c=cos(u_orbit.w), s=sin(u_orbit.w), k=1./u_orbit.z;
    float z=(dyPark*(k+78.*s/1295.5)-78.*c)/(s+dyPark*c/1295.5);
    float x=dx*(k-(c*z-78.*s)/1295.5);
    float ac=cos(u_orbit.y),asine=sin(u_orbit.y);
    vec2 ground=mat2(ac,-asine,asine,ac)*vec2(x,z);
    vec2 d=abs(ground);
    float grainRoad=grain(floor(ground*vec2(3.,1.6)));
    float sky=.42+.36*u_light.x;
    float pool=exp(-length(ground*vec2(.0024,.0017)));
    vec3 stone=vec3(.068,.092,.137)*sky+vec3(.17,.225,.28)*pool*sky;
    float textureGrain=grain(floor(ground*vec2(.42,.72)));
    stone+=.031*grainRoad+.022*textureGrain;
    stone+=u_sun.rgb*.065*exp(-abs(dx)*.007-abs(dyPark)*.026);
    stone*=1.-.42*u_weather.y;
    float bank=exp(-abs(dyPark+50.)*.049);
    stone+=vec3(.071,.094,.128)*bank;
    stone+=bank*u_sun.rgb*exp(-abs(dx)*.008)*.13;
    // Project the two lamps across the turnout, following the parked yaw.
    if(ground.y< -271.){
      float dist=-ground.y-271.;
      float ray=(d.x-70.-.15*dist)/(19.+.27*dist);
      float lamp=ground.x<0.?u_beams.x:u_beams.y;
      stone+=vec3(.42,.63,.87)*exp(-ray*ray-dist*.008)*smoothstep(1.,57.,dist)
        *(lamp+.73*u_beams.z)*(.49-.26*u_light.x)*(.81+.32*grainRoad);
    }
    float contact=length((d-vec2(94.,184.))*vec2(.041,.027));
    float shadow=length(max(vec2(0.),d-vec2(81.,238.)));
    stone*=.105+.895*smoothstep(0.,96.,shadow);
    stone*=1.-.84*exp(-contact*contact);
    // A hinged door casts a fan-shaped shadow beyond the sill, with
    // a small puddle of courtesy light directly below the open doorway.
    vec2 doorOpen=ground.x<0.?u_doors.xz:u_doors.yw;
    if(doorOpen.x+doorOpen.y>0.) {
      vec2 angle=doorOpen*vec2(1.16,1.09);
      vec2 along=ground.y+vec2(139.,-4.);
      vec2 lateral=(d.x-105.)*cos(angle)-along*sin(angle);
      vec2 tip=(d.x-105.)*sin(angle)+along*cos(angle);
      vec2 stripe=exp(-abs(lateral)*.04)*smoothstep(-7.,22.,tip)*(1.-smoothstep(105.,156.,tip));
      vec2 glow=exp(-abs(along-59.)*.022-abs(d.x-144.)*.033);
      stone*=1.-.56*sat(dot(doorOpen,stripe));
      stone+=(vec3(.39,.48,.6)+u_cabin*.33)*dot(doorOpen,glow)*(.74-.32*u_light.x);
    }
    float spread=exp(-abs(d.x-78.)*.023-abs(d.y-298.)*.015);
    float lamp=ground.x<0.?u_beams.x:u_beams.y;
    vec3 color=ground.y>0.?vec3(.93,.035,.014)*(.25+u_drive.z):vec3(.5,.72,1.)*(lamp+.42*u_beams.z);
    stone+=color*spread*(.24+.28*u_weather.y+.09*grainRoad);
    if(u_weather.y>.001) {
      float streak=exp(-abs(d.x-77.+9.*grainRoad)*.044-abs(d.y-322.)*.014);
      stone+=color*streak*u_weather.y*(.52+.51*textureGrain);
    }
    float mask=(1.-smoothstep(292.,369.,abs(dx)))*(1.-smoothstep(136.,198.,dyPark));
    gl_FragColor=vec4(stone,mask*smoothstep(0.,7.,dy));
    return;
  }
  // Preserve depth writes at the transparent edge of the vignette.
  if(dy>=253. || abs(v_uv.x-352.)>=400.){
    gl_FragColor=vec4(0.);
    return;
  }
  float x=v_uv.x-352.-pathX(dy,u_drive.y);
  float ax=abs(x);
  float w=dy+3.;
  float z=780./w;
  float s=z+u_drive.x;
  float lateral=ax/w;
  float speed=u_drive.w;
  float noise=grain(vec2(floor(x/w*164.),floor(mod(s,48.)*28.)));
  float wet=grain(vec2(floor(x/w*72.),floor(mod(s,48.)*123.)));
  vec3 sky=mix(vec3(.18,.3,.46),u_accent.rgb,.22);
  vec3 col=vec3(.022,.036,.057)+sky*(.32+.47*exp(-dy*.023));
  col+=u_sun.rgb*exp(-ax*.012-dy*.018)*.78;
  col+=(noise*.031+wet*.04)*(1.-speed*.5);
  float track=exp(-abs(lateral-.51)*12.);
  float asphalt=grain(floor(vec2(x/w*59.,mod(s,48.)*7.)));
  col*=1.-.205*track+.084*asphalt;
  float sheen=exp(-ax*.012-dy*.012);
  col+=vec3(1.,.51,.19)*u_light.y*sheen*(.29+.15*noise);
  col+=vec3(.041,.051,.071)*sky*band(ax-w*.75,1.5);
  float dash=1.-smoothstep(.14,.185+speed*.024,abs(fract(s/12.)-.5));
  float lane=band(ax-w*.98, .021*w+.42)*dash;
  float outer=band(ax-w*1.53,.017*w+.5);
  col+=vec3(.79,.82,.83)*(lane+.66*outer)*(.86+noise*.21+asphalt*.13);
  col+=u_sun.rgb*band(ax-w*1.61,.009*w+.25)*.59;
  // Galvanised crash barrier, uprights and amber marker reflectors.
  float marker=0.;
  float offset=x*2.1/w;
  float depth=z;
  float height=0.;
  float material=.36+.55*lane+.42*outer+.046*noise;
  if (lateral>1.71) {
    // Estimate the post's road station using its projected foot and top
    // so the uprights stay vertical instead of shearing around the bend.
    float top=dy/.67;
    float railX=sign(x)*(pathX(top,u_drive.y)-pathX(dy,u_drive.y))+1.71*top;
    float fraction=sat((ax-1.71*dy)/max(.1,railX-1.71*dy));
    float a=mix(dy,top,fraction)+max(0.,ax-railX)/1.71;
    float above=dy-a;
    float along=780./max(1.,a)+u_drive.x;
    float post=abs(fract(along/4.)-.5);
    float fenceH=-above/max(a,1.);
    if(fenceH<.33) {
      offset=sign(x)*3.6;
      depth=780./max(1.,a);
      height=2.1*fenceH;
      material=.18+.24*step(.17,fenceH);
      col*=.44;
      col+=vec3(.24,.28,.32)*(1.-smoothstep(.024,.047+speed*.05,post));
      if(fenceH>.17) {
        float j=(fenceH-.17)/.16;
        col=vec3(.07,.096,.135)+sky*(.23+.19*cos(j*12.));
        col+=vec3(.55,.58,.59)*exp(-abs(j-.93)*28.);
        col+=u_accent.rgb*.35*exp(-abs(j-.22)*18.);
        col+=u_sun.rgb*.22*exp(-abs(j-.69)*22.);
        col*=.92+.08*asphalt;
        float core=(1.-smoothstep(.012,.028+speed*.042,post))*band((j-.58)*10.,1.88);
        marker=.93*core+.39*exp(-post*(20.-speed*8.)-abs(j-.58)*2.9);
      }
    } else {
      // The bank beyond the barrier meets the nearest trees.
      offset=sign(x)*mix(3.6,7.8,smoothstep(.33,1.,fenceH));
      depth=780./max(1.,a);
      height=.64+.34*fenceH;
      material=.135+.09*noise;
      col=sky*.13+vec3(.025,.032,.038)*noise;
      col+=u_accent.rgb*.21*exp(-abs(fenceH-.33)*12.);
    }
  }
  // Reflected sky and tail lamps in the wet surface. The shadow remains
  // under the moving vehicle while the asphalt slides past it.
  float night=1.-u_light.x;
  col*=mix(vec3(.21,.26,.36),vec3(1.18),u_light.x);
  float beam=beamAt(offset,depth,height);
  // Compress bright overlapping pools to preserve lane contrast.
  beam=beam/(1.+.28*max(0.,beam-1.));
  vec3 illumination=beamColor(u_light.x)*beam;
  col+=illumination*material;
  col+=vec3(1.,.51,.13)*marker*(.32+.72*u_light.x+min(1.85,beam*2.8));
  float film=u_weather.y;
  float ripple=0.;
  if (film>.001 && lateral<1.71) {
    // Reflections use the same moving asphalt coordinates as the markings.
    // Crosswise ripples fragment highlights while two tire paths clear water.
    vec2 pool=vec2(x/w*13.,mod(s,48.)*8.);
    float wave=sin(pool.x+sin(pool.y*1.570796))*.23+grain(floor(pool))*.37;
    ripple=grain(floor(vec2(pool.x*1.7,pool.y*12.+u_rainTime*8.)));
    float detail=smoothstep(16.,157.,dy)*(1.-speed*.55);
    float glossy=film*sat(.7+(wave+.27*ripple)*detail-.27*exp(-abs(lateral-.51)*12.));
    vec3 reflected=mix(vec3(.052,.105,.19),vec3(.23,.32,.42),u_light.x);
    // The dark shoulders reflect the tree line. The clearest part of
    // the sky is visible in the open valley above the center of the lane.
    float edgeCloud=smoothstep(.37,1.12,lateral+.06*sin(lateral*43.)+ripple*.07);
    reflected*=1.-.72*edgeCloud;
    reflected+=u_sun.rgb*exp(-ax*.018)*(.14+.38*u_light.y);
    reflected+=vec3(.55,.31,.18)*u_light.y*exp(-ax*.04)*(.58+wet);
    col*=1.-.52*film;
    col+=glossy*reflected*(.75+detail*(.4*noise+.45*wet));
    col+=glossy*illumination*(.18+.26*night+.17*ripple);
    float line=abs(lateral-1.33+.065*ripple);
    float post=abs(fract((1.26*z+u_drive.x)/4.)-.5);
    col+=glossy*vec3(1.,.47,.105)*exp(-line*5.-post*11.)*(.88+noise*detail)*(.13+.55*u_light.x+beam);
    col+=glossy*vec3(.47,.68,.96)*exp(-line*13.)*(.09+.18*u_light.x+.44*beam);
    col+=glossy*vec3(.54,.72,.93)*(lane+outer)*(.18+.26*u_light.x+.43*beam);
  }
  float under=(dy-194.)*.042;
  float axle=v_uv.x-352.-18.*u_drive.y;
  float shadow=exp(-axle*axle*.000053-under*under);
  float footprint=axle-u_drive.y*clamp((196.-dy)*.41,0.,17.);
  float body=exp(-pow(abs(footprint)*.007,4.)-sq(abs(dy-179.)*.039));
  col*=1.-.985*max(shadow,.84*body);
  float lamp=axle<0.?u_lamps.x:u_lamps.y;
  float trail=abs(abs(axle+film*(18.*ripple+7.*wet))-84.);
  float tail=exp(-trail*.046-abs(dy-214.)*.036);
  vec3 red=vec3(1.,.021,.005), amber=vec3(1.,.49,.038);
  col+=(red*(.08+.05*night+.37*u_drive.z)+amber*.34*lamp)*tail;
  if(film>.001) {
    float broken=sat(.5+.54*wet+.54*ripple+.33*noise);
    float streak=exp(-trail*.031-abs(dy-217.)*.012)*smoothstep(161.,207.,dy);
    vec3 lamps=red*(.52+.23*night+1.13*u_drive.z)+amber*lamp*1.76;
    col+=film*lamps*(streak*broken+.15*tail)*vec3(.84,1.4,1.7);
    col+=film*red*exp(-abs(axle)*.027-abs(dy-235.)*.034)*u_drive.z*broken*.49;
  }
  col+=sky*exp(-abs(dy-5.)*.065)*.57;
  float mask=(1.-smoothstep(198.+film*22.,253.,dy))*(1.-smoothstep(300.,400.,abs(v_uv.x-352.)));
  gl_FragColor=vec4(col,mask*smoothstep(.0,9.,dy));
}`;

// Integrate the moving density field front to back. World Z follows the
// same odometer as the terrain. Wind phase and spatial frequencies wrap
// at 128 seconds and 3840 m. No 3D texture support is required on ES 2.
const ALPINE_FOG_VS = base + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
uniform mat4 u_mvp;
uniform vec2 u_fog;
uniform vec2 u_travel;
uniform vec4 u_light;
uniform vec4 u_sun;
uniform vec4 u_beams;
varying vec4 v_scatter;
float mist(vec3 p, float phase) {
  float z=p.z*.02617994;
  float eddy=sin(p.x*.21+z*3.+phase*7.)+.65*sin(p.y*.76-z*5.-phase*11.);
  float bank=sin(z*2.+p.x*.117-phase*4.+.63*eddy);
  float curl=sin(z*7.+p.x*.42+phase*17.+eddy+p.y*.88);
  float ripple=sin(z*11.-p.x*.67+phase*23.+p.y*1.37+.8*curl);
  float height=1.26+.62*eddy+.52*bank+.28*curl;
  float ground=exp(-abs(p.y-height)*.68)*(.95+.32*curl+.23*ripple);
  ground*=1.-smoothstep(6.,27.,abs(p.x));
  float folds=3.4+3.1*bank+1.9*eddy+.72*ripple;
  float slope=smoothstep(5.,43.,abs(p.x));
  float ridge=exp(-abs(p.y-folds-8.9*slope)*.24)*(.81+.27*curl+.21*ripple);
  return (.14+.86*smoothstep(-.95,.84,bank+.5*eddy))*(ground+ridge*(.36+1.22*slope));
}
void main(){
  v_uv=a_texcoord;
  gl_Position=u_mvp*vec4(a_position,1.);
  v_scatter=vec4(0.);
  // A fully clear scene should not rasterize the fog grid.
  if(u_fog.x<.001) {
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  // Keep a full cell beyond the fade mask for interpolation. The fog
  // grid has gaps below 12 px vertically and below 7 px horizontally.
  if(v_uv.y<90. || v_uv.x>723.) return;
  float day=u_light.x,high=u_beams.z;
  vec2 lamps=max(u_beams.xy,vec2(.61*high));
  vec3 ambient=mix(vec3(.195,.31,.49),vec3(.69,.79,.88),day);
  ambient=mix(ambient,vec3(.9,.62,.48),u_light.y*.58);
  vec3 radiance=vec3(0.);
  float transmission=1.;
  float phase=u_fog.y;
  float lampSum=lamps.x+lamps.y;
  for(int i=0;i<14;i++){
    float k=float(i)+.5;
    float z=4.25+k*(.92+k*.565);
    float stepM=.92+1.13*k;
    float h=2.108+(259.-v_uv.y)*z/370.;
    if(h<-.35 || h>31.) break;
    float x=(v_uv.x-352.-pathX(780./z,u_travel.y))*z/370.;
    float density=mist(vec3(x,h,z+u_travel.x),phase);
    float veil=sin(.67*h+.44*x-11.*phase+sin(.41*x+6.*phase)+.05235988*(z+u_travel.x));
    // Dense vapor hugs the pass, with detached banks farther up the slopes.
    float baseHeight=smoothstep(1.4,8.,h);
    float falloff=exp(-z*.053);
    float loft=mix(.065,.018,baseHeight)*falloff+.016*baseHeight;
    float drift=sin(.47*x+5.*phase+.4*sin(.6*x-phase*7.)+.10471976*(z+u_travel.x));
    float wisp=exp(-abs(h-1.06-.48*drift)*1.9)*(.61+.38*drift);
    float extinction=(density*loft+(.075*wisp+.011+.012*veil)*falloff)*u_fog.x*stepM;
    extinction*=smoothstep(-.35,.34,h)*(1.-smoothstep(19.,31.,h));
    float opacity=1.-exp(-extinction);
    vec3 lighting=ambient*(.8+.23*density)+.085*u_sun.rgb;
    if(z>6.7 && lampSum>0.) {
      // Two cones diverge from the front axle. Low beams cut off above
      // the road while main beams reveal the full height of each bank.
      float d=z-6.7;
      float aim=u_beams.w*(.54+min(2.45,.14*d));
      vec2 delta=vec2(x-aim)+vec2(.86,-.86);
      vec2 spread=delta/(.28+d*.092);
      vec2 lobes=exp(-spread*spread);
      float vert=(h-.77+.029*d)/(.22+.055*d);
      float dipped=dot(lobes,lamps)*exp(-vert*vert);
      float shaft=0.;
      if(high>0.){
        vec2 mainAxis=(vec2(x-aim*.66)+vec2(1.,-1.))/(.29+d*.053);
        shaft=high*dot(exp(-mainAxis*mainAxis),vec2(.82))*exp(-abs(h-1.1)/(.48+.093*d));
      }
      float shoulder=exp(-abs(x-aim)*.22-abs(h-1.05)*.85);
      float shafts=(dipped*2.15+shaft*3.24+shoulder*lampSum*.57)
        *smoothstep(0.,2.,d)/(1.+.052*d);
      lighting+=vec3(.70,.84,1.)*shafts*(1.-.82*day)*(.85+.17*veil);
      // Resolve the brighter inner shafts separately before the two beams
      // merge. Near-field scattering is strongest at grazing angles.
      vec2 core=(vec2(x-aim*.68)+vec2(1.16,-1.16))/(.24+.043*d);
      float scatter=dot(exp(-core*core),lamps);
      float elevation=(h-.95+.023*d)/(.24+.055*d+.27*high);
      scatter*=exp(-elevation*elevation-d*.083)*smoothstep(0.,1.2,d);
      lighting+=vec3(.84,.93,1.)*scatter*(3.4+4.1*high)*(1.-.86*day);
    }
    radiance+=transmission*opacity*lighting;
    transmission*=1.-opacity;
  }
  v_scatter=vec4(radiance,1.-transmission);
}`;

const ALPINE_FOG = base + `
varying vec4 v_scatter;
void main(){
  float mask=(1.-smoothstep(590.,716.,v_uv.x))*smoothstep(102.,161.,v_uv.y);
  // Keep luminous shafts in range before the ES framebuffer clamps RGB.
  float peak=max(max(v_scatter.r,v_scatter.g),v_scatter.b);
  float coverage=max(v_scatter.a,peak/(1.+.61*peak));
  float a=min(.9,coverage)*mask*(1.-smoothstep(409.,477.,v_uv.y));
  if(a<.001) discard;
  // Convert accumulated radiance to straight alpha for the mesh compositor.
  vec3 col=v_scatter.rgb/max(.001,max(v_scatter.a,peak));
  gl_FragColor=vec4(col+grain(v_uv)*.014,a);
}`;

const ALPINE_CAR_VS = base + `
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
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
  vec3 p=a_position*256.02416, n=a_normal;
  v_uv=p.xy;
  v_col=a_color;
  float id=a_color.w;
  vec2 axis=a_texcoord;
  v_col.z=p.z;
  if(a_color.x==33.) v_uv.y-=a_color.z;
  if(id>=7. && id<=10.) {
    bool front=id<9., left=axis.x<0.;
    vec2 phase=front?u_spin.zw:u_spin.xy;
    mat2 spin=rotate2(left?phase.x:phase.y);
    mat2 steer=rotate2(front?(left?u_axles.x:u_axles.y):0.);
    vec3 hub=vec3(axis.x,a_color.z,axis.y);
    p-=hub;
    if(a_color.x==11.) v_uv=p.zy;
    v_col.y=length(p.yz);
    p.zy=spin*p.zy;
    n.zy=spin*n.zy;
    p.xz=steer*p.xz;
    n.xz=steer*n.xz;
    p+=hub;
    v_col.z=p.z;
    if(a_color.x!=11.) v_uv=p.xy;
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
        vec2 foot=vec2(axis.x,a_color.z-283.);
        p.xz=foot+fold*(p.xz-foot);
        n.xz=fold*n.xz;
      } else if(a_color.x==10.) {
        // Glass uses local height above the belt for the moving top edge.
        v_col.y=a_color.y/255.;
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
  if(u_orbit.x>.5) {
    // Rotate about the center of the wheelbase, then shift the optical
    // center to the left display without distorting the silhouette.
    mat2 yaw=rotate2(u_orbit.y), tilt=rotate2(u_orbit.w);
    p+=vec3(0.,-78.,286.);
    p.xz=yaw*p.xz;
    n.xz=yaw*n.xz;
    p.yz=tilt*p.yz;
    n.yz=tilt*n.yz;
    p*=u_orbit.z;
    v_n=n;
    v_eye=vec3(0.,0.,1295.5)-p;
    p.x-=608.*(1.-p.z/1295.5);
    gl_Position=u_mvp*vec4(p/256.02416,1.);
    return;
  }
  p/=256.02416;
  v_n=mat3(u_normal)*n;
  v_eye=-(u_mv*vec4(p,1.)).xyz;
  gl_Position=u_mvp*vec4(p,1.);
}`;

const lettering = `
float seg(vec2 p, vec2 a, vec2 b){
  vec2 ab=b-a;
  return length(p-a-ab*sat(dot(p-a,ab)/dot(ab,ab)));
}
`;

// Optional quads share one vertex program. Collapse disabled quads
// before rasterization, especially the 240 x 240 G-force display.
const ALPINE_QUAD_VS = base + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
uniform mat4 u_mvp;
uniform float u_alpha;
void main(){
  v_uv=a_texcoord;
  gl_Position=u_alpha<.01?vec4(2.,2.,2.,1.):u_mvp*vec4(a_position,1.);
}`;

// Enamel medallion in dial coordinates. Keep the lettering and machined
// outer ring independent of the old rectangular M texture and its aspect.
const ALPINE_ROUNDEL = base + lettering + `
uniform float u_alpha;
float letterM(vec2 p){
  p.x=abs(p.x);
  return min(seg(p,vec2(2.26,-2.3),vec2(2.26,2.3)),seg(p,vec2(2.26,2.3),vec2(0.,-.8)));
}
void main(){
  vec2 p=(v_uv-.5)*49.6;
  float r=length(p);
  if(r>23.6 || u_alpha<.01) discard;
  float shine=.58+.38*cos(atan(p.y,p.x)*3.-1.)+.18*p.y/23.;
  vec3 silver=vec3(.88,.94,1.)*shine;
  vec3 col=mix(vec3(.011,.021,.032),silver,smoothstep(20.9,21.9,r));
  col+=band(r-22.2,.37)*.41;
  col+=band(r-13.75,.56)*(.43+silver*.64);
  vec3 enamel=mix(vec3(.016,.377,.758),vec3(.94,.965,1.),smoothstep(-4.,4.,p.x*p.y));
  enamel*=.88+.014*p.y;
  enamel+=.046*exp(-abs(p.y-7.)*.42);
  col=mix(col,enamel,1.-smoothstep(12.65,13.25,r));
  float letter=letterM(p-vec2(0.,17.5));
  vec2 w=vec2(.736*p.x-.677*p.y,.677*p.x+.736*p.y)-vec2(0.,17.5);
  letter=min(letter,letterM(vec2(w.x,-w.y)));
  vec2 b=vec2(.736*p.x+.677*p.y,-.677*p.x+.736*p.y)-vec2(0.,17.5);
  float bowl=abs(length(vec2(max(0.,b.x-.4),abs(b.y)-1.15))-1.15);
  if(b.x>=-1.9) letter=min(letter,bowl);
  letter=min(letter,seg(b,vec2(-1.9,-2.27),vec2(-1.9,2.27)));
  col=mix(col,vec3(1.),1.-smoothstep(.26,.91,letter));
  gl_FragColor=vec4(col,u_alpha*(1.-smoothstep(22.5,23.55,r)));
}`;

// Separate transparent pass after the body and cabin. The frame and
// seals stay on the door while the exposed glass sinks below the belt.
const ALPINE_GLASS = base + `
uniform vec4 u_glazing;
uniform vec3 u_cabin;
uniform vec3 u_contour;
uniform vec4 u_light;
uniform vec2 u_weather;
varying vec4 v_col;
varying vec3 v_n;
varying vec3 v_eye;
void main(){
  float id=v_col.w;
  if(id>=1. && id<=4.){
    vec2 pair=id<2.5?u_glazing.xy:u_glazing.zw;
    float down=(id==1. || id==3.)?pair.x:pair.y;
    if(down>=.999 || (down>0. && v_col.y>1.-down)) discard;
  }
  vec3 n=normalize(v_n),eye=normalize(v_eye);
  vec3 r=reflect(-eye,n);
  float edge=pow(1.-sat(abs(dot(n,eye))),3.);
  float h=r.y+.05*sin(11.*(r.x+.37*r.z));
  float day=u_light.x;
  vec3 tint=vec3(.69,.83,1.);
  vec3 col=vec3(.011,.017,.026)+tint*(.06+.11*smoothstep(-.1,.21,h)
    +.16*exp(-abs(h-.34)*4.)+.15*exp(-abs(h-.16)*40.)+.09*edge)*(.37+.63*day);
  col+=(1.-day)*(.06*u_cabin+u_contour*.19*exp(-abs(v_col.y-.12)*14.));
  col+=.08*u_weather.x*step(.36,grain(floor(v_uv*1.5)));
  gl_FragColor=vec4(col,id==13.?.92:v_col.z> -160.?.87:.75);
}`;

const ALPINE_CAR = base + lettering + `
uniform vec3 u_cabin;
uniform vec3 u_contour;
uniform vec4 u_beams;
uniform vec4 u_orbit;
uniform vec4 u_axles;
uniform vec2 u_lamps;
uniform vec4 u_drive;
uniform vec4 u_sun; // sky light RGB and signed bend
uniform vec4 u_light; // daylight, twilight, sun arc X, sun elevation
uniform vec2 u_weather; // falling rain, road wetness
varying vec4 v_col;
varying vec3 v_n;
varying vec3 v_eye;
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
float streak(float d,float falloff){return exp(-abs(d)*falloff);}
void main(){
 float m=floor(v_col.x+.5),id=floor(v_col.y+.5);
 float x=abs(v_uv.x), y=v_uv.y, z=v_col.z;
 vec3 n=normalize(v_n), eye=normalize(v_eye);
 if(dot(n,eye)<0.)n=-n;
 vec3 r=reflect(-eye,n);
 float edge=pow(1.-sat(dot(n,eye)),3.);
 float rim=smoothstep(.16,1.,edge);
 float a=r.x+.37*r.z;
 float h=r.y+.05*sin(11.*a)+.027*sin(24.*a)+.016*sin(79.*a);
 float sky=smoothstep(-.06,.24,h);
 float soft=streak(h-.34,4.1);
 float ridge=streak(h-.16,40.);
 float line=streak(h+.24,29.);
 float horizon=smoothstep(.023,.058,h+.015*sin(149.*a));
 float ao=.34+.66*smoothstep(10.,83.,y);
 vec3 steel=vec3(.81,.87,.94);
 float sun=pow(sat(dot(r,normalize(vec3(-.57,.68,.47)))),64.);
 vec3 env=steel*(.05+.06*sky+.085*horizon+.22*soft+.29*ridge+.18*line)+vec3(.26,.27,.29)*sun;
 float chrome=.17+.57*sky+.18*sin(9.*r.y)+.42*ridge+.50*line;
 vec3 tint=vec3(.70,.84,1.);
 vec3 col=vec3(.014,.018,.023)+.12*env;
 float signalOn=v_uv.x<0.?u_lamps.x:u_lamps.y;
 float on=max(u_beams.z,v_uv.x<0.?u_beams.x:u_beams.y);
 if(m==9.){
   col=vec3(.012,.014,.019)+env*(.49+.62*edge)+vec3(.08,.09,.105)*edge;
   col+=steel*.26*sun;
   float refl=smoothstep(.03,.32,h+.04*cos(r.z*11.));
   float ribbon=streak(h-.42-.15*r.x,24.);
   float second=streak(h+.25+.1*sin(a*6.),31.);
   col+=vec3(.71,.84,1.)*(.055*refl+.145*ribbon+.088*second);
   float line1=streak(x-55.-(z+536.)*.13, .54)*smoothstep(.42,.92,n.y);
   col+=steel*.135*line1*(1.-smoothstep(-469.,-414.,z));
   col+=steel*.15*streak(y-97.+.015*(z+291.),.78)*smoothstep(97.,105.,x);
   col+=steel*.043*streak(y-64.+.002*(z+321.),.11)*smoothstep(97.,105.,x);
   col+=steel*.125*streak(y-124.,.45)*smoothstep(-50.,-13.,z);
   float waist=y-105.-.014*(z+173.);
   col+=steel*(.115*streak(waist,1.17)+.056*streak(waist+1.,.19))*smoothstep(91.,105.,x);
   col+=steel*.078*streak(y-40.+.008*z,.39)*smoothstep(93.,106.,x);
   if(z> -48.)col+=vec3(.18,.009,.002)*streak(y-101.,.31);
   col*=ao;
 }else if(m==1.||m==18.||m==30.){
   col=steel*(chrome+.065+.09*edge)*(.52+.48*ao);
   if(id==16.) col*=.76;
   if(id==54.) col*=.64;
 }else if(m==19.||m==3.||m==29.){
   float d=v_col.y;
   col=m==19.?steel*(.16+.66*abs(n.x)+.1*ridge+.14*line)*(.82+.18*cos(d*.59)):steel*(m==3.?.19:.24);
   col*=1.15*(.64+.36*smoothstep(0.,32.,y));
   if(m==19. && abs(n.x)<.61)col*=.49;
 }else if(m==13.){
   float d=v_col.y;
   col=steel*(.036+.055*sky+.05*soft+.006*cos(d*4.))*(.3+.7*smoothstep(1.,22.,y));
 }else if(m==11.){
   bool wheel=v_col.w>=7. && v_col.w<=10.;
   vec2 p=wheel?v_uv:vec2(v_uv.x,y-(id==13.?109.7:id));
   if(!wheel&&z< -300.)p.y=-(z+565.7);
   float radius=length(p)/(wheel?3.4:4.65);
   col=radius>.87?steel:radius>.64?vec3(.018):p.x*p.y>0.?vec3(.93):vec3(.026,.34,.98);
 }else if(m==33.){
   col=mPlate(vec2(z< -300.?-v_uv.x:v_uv.x,y)*1.31);
 }else if(m==7.||m==8.||m==22.){
   float tail=streak(y-102.2,.8);
   float curve=streak(y-(96.35+.011*sq(max(0.,x-70.))),.92);
   col=vec3(.065,.007,.01)+env*.36;
   if(m!=7.)col+=vec3(.16,.002,.001);
   if(m==22.||m==8.)col+=vec3(1.,.085,.034)*(.12+1.26*tail+1.24*curve+.22*streak(y-98.,.7));
   if(m==7.)col+=vec3(1.,.024,.009)*tail;
   if(id>=190. && id<250.){
     float h=y-(id-100.)-.008*sq(max(0.,x-67.));
     col=vec3(.21,.003,.008)+env*.24+vec3(1.,.035,.014)*
       (.98*streak(h+3.2,.62)+.89*streak(h-2.8,.86)+.12*streak(h,.12));
   }
   col+=vec3(.93,.055,.018)*u_drive.z*(.75+.25*ridge);
   if(x>54.)col=mix(col,vec3(1.45,.39,.008),signalOn);
   if(y<60.)col*=.58;
 }else if(m==14.||m==24.||m==28.){
   col=vec3(.011,.017,.026)+env*(.46+.42*edge)+tint*.09*edge;
   if(m!=28.){
     if(id==255.){
       col=tint*(.1+.38*ridge+.64*streak(fract(y*.09)-.5,7.))+env*.34;
     }else{
       float d=min(length(vec2((x-63.)*.71,y-77.)),length(vec2((x-80.)*.75,y-79.)));
       float guide=streak(y-73.-.118*(x-57.),.9)*smoothstep(54.,58.,x)*(1.-smoothstep(83.,92.,x));
       col+=tint*(streak(d,.24)*(.75+1.65*on)+.81*guide);
     }
     col+=tint*on*(.36+u_beams.z*.46);
     if(x>78.)col=mix(col,vec3(1.5,.46,.012),signalOn);
   }
 }else if(m==17.||m==16.){
   col=m==17.?vec3(.78,.93,1.)*(.89+.65*on):vec3(.034,.22,.52)+tint*(soft+.17);
 }else if(m==2.||m==4.||m==12.||m==25.){
   col=vec3(.009,.012,.017)+env*(m==12.?.05:.16)*ao;
 }else{
   col=vec3(.052,.047,.044)*(.58+.53*n.y)+env*.105;
   if(m==5.||m==27.||m==32.)col+=vec3(.18,.102,.062)*smoothstep(78.,124.,y);
 }
 if(m==0.||m==5.||m==27.||m==32.) {
   col+=(u_cabin*.52*streak(y-63.,.096)+u_contour*.83*streak(y-93.,.42))*(1.-.6*u_light.x);
 }
 if(v_col.w>10. && x>108.)col+=vec3(1.,.39,.016)*signalOn*.62;
 if(m==9.||m==1.||m==19.||m==13.||m==4.){
   col*=.46+.54*u_light.x;
   col+=env*(.19*u_weather.y+.14*u_light.y)*u_sun.rgb;
 }
 if(m==9.)col+=.13*u_weather.x*step(.44,grain(floor(vec2(x+z,y)*1.2)));
 gl_FragColor=vec4(col,1.);
}`;

// The spray shares the sedan transform and depth buffer. A tire on the
// far side can throw water out past the sill without drawing over the car.
const ALPINE_SPRAY_VS = base + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
uniform vec4 u_axles;
uniform float u_rainTime;
varying vec4 v_col;
void main() {
  float power=abs(u_axles.w);
  if(power<=.001 || a_color.y>power) {
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  float side=sign(a_color.x);
  float front=step(1.5,abs(a_color.x));
  float steer=front*(side<0.?u_axles.x:u_axles.y);
  float velocity=sqrt(u_axles.z);
  float mist=step(.63,a_color.z);
  float rate=floor(mix(52.,27.,mist)+a_position.z*22.);
  float age=fract(a_position.y+u_rainTime*rate/16.);
  float seed=a_position.x;
  float lift=(.19+.81*a_position.z)*velocity;
  float spread=age*(11.+velocity*(38.+seed*104.));
  // Coarse droplets follow a short arc. Fine mist rises and expands
  // into a slower turbulent plume in the wake of the bumper.
  float back=sign(u_axles.w)*(6.+age*(39.+velocity*(200.+118.*seed))*(1.-.42*front));
  float x=side*(94.+(seed-.5)*26.+spread)-sin(steer)*back*.66;
  float h=3.+lift*mix(246.*age*(1.-age),124.*age,mist);
  h+=mist*age*12.*sin(15.*seed+age*7.);
  vec3 p=vec3(x,h,mix(-106.,-475.,front)+back);
  vec4 clip=u_mvp*vec4(p/256.02416,1.);
  vec2 size=mix(vec2(1.35+seed,1.04),vec2(7.,5.)+age*vec2(26.,21.),mist);
  vec2 offset=a_texcoord*size;
  offset.y+=side*offset.x*(.62-age)*(1.-mist);
  clip.xy+=offset*vec2(2./1920.,2./646.)*5.06;
  gl_Position=clip;
  float fade=smoothstep(0.,.12,age)*(1.-smoothstep(.32,1.,age));
  float alpha=mix(.77,.19,mist)*fade*sqrt(power)*(.48+.52*a_position.z)*(1.-.39*front);
  v_col=vec4(alpha,side,mist,(1.-front)*smoothstep(2.,45.,h));
  v_uv=a_texcoord;
}`;

const ALPINE_SPRAY = base + `
uniform vec2 u_lamps;
uniform vec4 u_light;
uniform float u_brake;
varying vec4 v_col;
void main() {
  float a=v_col.x*(1.-smoothstep(.0,1.,dot(v_uv,v_uv)));
  if(a<.002) discard;
  float signalOn=v_col.y<0.?u_lamps.x:u_lamps.y;
  vec3 col=mix(vec3(.43,.57,.76),vec3(.85,.93,.99),u_light.x);
  col*=1.23-.32*v_col.z;
  col=mix(col,vec3(1.,.135,.06),v_col.w*(.21+.45*u_brake));
  col=mix(col,vec3(1.,.53,.135),v_col.w*.61*signalOn);
  gl_FragColor=vec4(col,a);
}`;

const ALPINE_RAIN_VS = base + `
attribute vec3 a_position;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
uniform vec2 u_rainMotion;
uniform vec2 u_weather;
uniform float u_rainTime;
varying vec4 v_col;
varying vec2 v_pos;
void main() {
  float speed=u_rainMotion.y;
  float power=u_weather.x;
  if(power<=.001 || a_color.y>power) {
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  float depth=a_position.z;
  float nearDrop=depth*depth;
  float alpha=.4+.6*a_color.z;
  vec2 p;
  // Different fall rates at different depths. All cycles meet at 16 s.
  float rate=floor(8.+19.*nearDrop+3.*a_color.z);
  float cycle=a_position.y+u_rainTime*rate/16.;
  float phase=fract(cycle);
  float x=fract(a_position.x+mod(floor(cycle),rate)*.38197)*879.-80.;
  float y=phase*558.-28.;
  float slope=-.16+(x-352.)*.00145*speed-u_rainMotion.x*.23;
  float len=3.+nearDrop*(8.+12.*speed);
  p=vec2(x+slope*(y-240.),y)+vec2(slope,1.)*a_texcoord.y*len;
  p.x+=a_texcoord.x*(.63+.69*nearDrop);
  alpha*=(.15+.30*nearDrop)*(.61+.39*power);
  float z=205.+depth*46.;
  vec2 xy=vec2(p.x-960.,323.-p.y)*(1.-z/1295.5);
  gl_Position=u_mvp*vec4(xy/256.,z/256.,1.);
  v_uv=a_texcoord;
  v_pos=p;
  v_col=vec4(alpha,0.,depth,1.);
}`;

const ALPINE_RAIN = surface + `
uniform vec4 u_beams;
uniform vec4 u_light;
void main(){
  if(v_pos.x>=710. || v_pos.y>=509.) discard;
  float a=v_col.x*(1.-smoothstep(610.,715.,v_pos.x))*(1.-smoothstep(464.,509.,v_pos.y));
  a*=smoothstep(24.,106.,length((v_pos-vec2(184.,88.))*vec2(.28,1.)));
  vec3 col=mix(vec3(.52,.69,.89),vec3(.86,.94,1.),u_light.x);
  float y=v_pos.y-259.;
  float x=v_pos.x-352.-pathX(y,u_beams.w);
  float lit=exp(-abs(x-u_beams.w*58.)*.007-abs(y-38.)*.019);
  float power=max(u_beams.x,u_beams.y)+1.55*u_beams.z;
  a*=(1.-abs(v_uv.x))*(1.-v_uv.y*v_uv.y)*(.78+lit*power*.96);
  col+=vec3(.42,.48,.53)*lit*power;
  if(a<.002) discard;
  gl_FragColor=vec4(col,a);
}`;

const ALPINE_DIAL = surface + `
uniform vec4 u_tach; // progress, redline, shift light progress, warning
uniform vec4 u_metal;
uniform vec4 u_bowl;
uniform vec4 u_low;
uniform vec4 u_high;
uniform vec4 u_red;
uniform vec4 u_shift;
uniform sampler2D u_mat_tex;
void main() {
  float r=v_uv.x, a=atan(v_pos.y,v_pos.x);
  float grainR=grain(vec2(floor(r*1.8),.5));
  // Only the raised rings carry a metal weight. The outer highlight
  // at radius 297 is independent of that weight.
  vec3 metal=vec3(0.);
  if(v_col.x>0. || r>295.) {
    float reflection=.23+.32*pow(abs(sin(a*2.+.55)),4.)+.63*pow(abs(cos(a+.64)),22.)
      +.66*pow(abs(sin(a-.1)),19.)+.21*sin(a*6.+.3);
    metal=u_metal.rgb*max(.13,reflection*.87+.14+grainR*.118);
    metal+=vec3(.093,.116,.144)*(.5+.5*sin(3.1*r));
  }
  vec3 col=u_bowl.rgb;
  if(r<158.) {
    float lineGlow=exp(-abs(r-155.)*.066);
    float brushed=texture2D(u_mat_tex,v_pos.xy*.61+.5).g;
    col+=vec3(.062,.086,.12)*sat(.86+v_pos.y*1.7)*(.46+brushed*.65);
    col+=u_accent.rgb*lineGlow*.1;
    col+=grainR*.011+vec3(.025)*sat(sin(a*3.))*(r/156.);
    col+=vec3(.026,.036,.048)*smoothstep(15.,151.,r)*sat(sin(a-.42));
    col+=band(r-152.,.6)*u_accent.rgb*.31;
  } else if(r<283. && r>169.) {
    float t=mod(4.014257-a,6.283185)/4.886922;
    float sweep=step(t,1.);
    float filled=(1.-smoothstep(u_tach.x-.001,u_tach.x+.001,t))*sweep;
    float red=step(u_tach.y,t)*sweep;
    vec3 paint=mix(mix(u_low.rgb,u_high.rgb,sat(t/max(u_tach.x,.001))),u_red.rgb,red);
    float ribs=.5+.5*cos(t*160.*6.283185);
    col+=vec3(.034,.057,.096)*(.55+.39*sin(a)+.16*ribs);
    col+=vec3(.091,.122,.16)*smoothstep(211.,263.,r)*(.47+.43*ribs);
    col+=paint*(.18*filled+.26*red)*smoothstep(178.,260.,r);
    col+=paint*filled*exp(-abs(r-271.)*.059)*.75;
    col+=u_red.rgb*red*exp(-abs(r-273.)*.09)*.58;
    col+=band(r-273.3,5.7)*(paint*(.98*filled+.46*red)+vec3(.065)*sweep);
    col+=band(r-277.,.9)*(.24+.65*filled)*paint;
    col+=band(r-174.,.8)*paint*(.17+.68*filled)*sweep;
    col+=band(r-178.,1.3)*step(.80,fract(t*80.+.4))*sweep*vec3(.32,.38,.43);
    col+=exp(-abs(t-u_tach.x)*65.)*sweep*vec3(.6,.075,.014);
    if(sweep<.5) {
      // Shift lights tucked into the opening below the gear.
      float u=(a+1.570796)*12.5+5.5;
      if(u>0. && u<11.) {
        float on=step((abs(floor(u)-5.)+.25)/5.3,u_tach.z);
        vec3 led=mix(u_accent.rgb,u_shift.rgb,u_tach.w);
        col+=band(r-247.,4.2)*step(.16,fract(u))*(vec3(.075,.102,.135)+led*on);
        col+=led*on*.27*exp(-abs(r-247.)*.075);
      }
    }
  }
  float edge=sat(v_col.x*12.);
  col=mix(col,metal*v_col.x*1.49,edge);
  // Soft reflection in the crystal, away from the speed and gear.
  if(r>158. && edge<1.) {
    float lens=exp(-abs(sin(a+.32)*r-212.)*.037);
    col+=vec3(.068,.086,.101)*lens*smoothstep(158.,205.,r)*(1.-edge);
  }
  col*=1.-.32*band(r-281.,1.17);
  col+=band(r-297.,.65)*metal*.67+band(r-301.,.95)*u_accent.rgb*.48;
  col+=band(r-285.,1.)*u_shift.rgb*u_tach.w;
  gl_FragColor=vec4(col,1.);
}`;

// One program for the three small dial passes keeps the complete Alpine
// scene at 16 distinct shader pairs, including the text and bottom strip.
const ALPINE_INSTRUMENT = surface + `
uniform float u_pass;
uniform float u_redline;
uniform vec4 u_red;
uniform vec4 u_needle;
uniform float u_page;
void main() {
  vec3 col;
  if (u_pass < .5) {
    col=mix(vec3(.66,.76,.86),vec3(1.),v_col.y);
    if(v_uv.x+.0001>=u_redline) col=u_red.rgb*1.22;
    col*=v_col.x;
  } else if (u_pass < 1.5) {
    col=mix(u_needle.rgb*1.32,vec3(1.,.91,.65),exp(-abs(v_uv.x)*4.));
    col=mix(col,vec3(.41,.055,.024),smoothstep(.68,.77,abs(v_uv.x)));
    col*=v_col.x;
  } else {
    if (v_uv.x>=0. && abs(u_page-v_uv.x)>.5) discard;
    col=v_uv.x<0. ? vec3(.57,.69,.8) : u_accent.rgb;
  }
  gl_FragColor=vec4(col,1.);
}`;

module.exports = { ALPINE_QUAD_VS, ALPINE_GLASS, ALPINE_SPRAY_VS, ALPINE_SPRAY, ALPINE_FOG_VS, ALPINE_FOG, ALPINE_ROUNDEL, ALPINE_RAIN_VS, ALPINE_RAIN, ALPINE_FOREST_VS, ALPINE_FOREST, ALPINE_RANGE_VS, ALPINE_CAR_VS, ALPINE_INSTRUMENT, ALPINE_BG, ALPINE_MOUNTAINS, ALPINE_ROAD, ALPINE_CAR, ALPINE_DIAL };

