"""Path trace the Crystal cluster one light at a time.

Each pass keeps the whole scene and switches on a single light, so the shader
in crystal_gl.js can mix them live with physically correct results.

  static             fixed studio light, sky and the enamel M stripes
  k1 k2 k3 k4        four key lights from far left to far right
  plate filament     light from inside the stones

    pip install bpy
    for p in static plate filament k1 k2 k3 k4; do
      python tools/crystal/bake_scene.py $p 3840 40 bake/$p.exr
    done

3840 is twice the panel width. make_assets.py averages it down. Plan about
half an hour for all seven passes on two CPU cores. No GPU is needed.
"""
import math
import sys

import bpy  # Provides bmesh and mathutils, so it comes first.
import bmesh
from mathutils import Vector

if len(sys.argv) != 5:
    raise SystemExit(__doc__)
PASS, W, SPP, OUT = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
bpy.ops.wm.read_factory_settings(use_empty=True)


def link(o):
    bpy.context.scene.collection.objects.link(o); return o

def srgb(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in c)+(1,)

def mat(name,base=(.8,.8,.8,1),metal=0,rough=.5,aniso=0,coat=0,coatr=.03,emit=None,es=0,trans=0,ior=1.5,spec=.5,tangent=None):
    m=bpy.data.materials.new(name); m.use_nodes=True
    b=m.node_tree.nodes['Principled BSDF']; i=b.inputs
    i['Base Color'].default_value=base; i['Metallic'].default_value=metal; i['Roughness'].default_value=rough
    i['Anisotropic'].default_value=aniso; i['Coat Weight'].default_value=coat; i['Coat Roughness'].default_value=coatr
    i['Transmission Weight'].default_value=trans; i['IOR'].default_value=ior; i['Specular IOR Level'].default_value=spec
    if emit: i['Emission Color'].default_value=emit; i['Emission Strength'].default_value=es
    if tangent:
        t=m.node_tree.nodes.new('ShaderNodeTangent'); t.direction_type='RADIAL'; t.axis=tangent
        m.node_tree.links.new(t.outputs[0],i['Tangent'])
    return m

def glow(name,col,s):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree; n.nodes.clear()
    e=n.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value=col; e.inputs[1].default_value=s
    o=n.nodes.new('ShaderNodeOutputMaterial'); n.links.new(e.outputs[0],o.inputs[0]); return m

def bump(m,kind='radial',scale=200,strength=.15,dist=.01,axis=2,rough=None):
    """radial = concentric turning marks, noise = bead blast, brushed = streaks"""
    n=m.node_tree; b=n.nodes['Principled BSDF']
    tc=n.nodes.new('ShaderNodeTexCoord'); bp=n.nodes.new('ShaderNodeBump')
    bp.inputs['Strength'].default_value=strength; bp.inputs['Distance'].default_value=dist
    no=n.nodes.new('ShaderNodeTexNoise')
    if kind=='radial':
        sx=n.nodes.new('ShaderNodeSeparateXYZ'); n.links.new(tc.outputs['Object'],sx.inputs[0])
        c=n.nodes.new('ShaderNodeCombineXYZ')
        l=n.nodes.new('ShaderNodeVectorMath'); l.operation='LENGTH'
        c2=n.nodes.new('ShaderNodeCombineXYZ'); n.links.new(sx.outputs[0],c2.inputs[0]); n.links.new(sx.outputs[1],c2.inputs[1])
        n.links.new(c2.outputs[0],l.inputs[0]); n.links.new(l.outputs['Value'],c.inputs[0]); n.links.new(sx.outputs[2],c.inputs[1])
        n.links.new(c.outputs[0],no.inputs['Vector'])
    elif kind=='brushed':
        mp=n.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(.02,1,1) if axis==0 else (1,.02,1)
        n.links.new(tc.outputs['Object'],mp.inputs[0]); n.links.new(mp.outputs[0],no.inputs['Vector'])
    else: n.links.new(tc.outputs['Object'],no.inputs['Vector'])
    no.inputs['Scale'].default_value=scale; no.inputs['Detail'].default_value=3
    n.links.new(no.outputs[0],bp.inputs['Height']); n.links.new(bp.outputs[0],b.inputs['Normal'])
    if rough:
        mr=n.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value=rough[0]; mr.inputs[4].default_value=rough[1]
        mr.inputs[1].default_value=.3; mr.inputs[2].default_value=.7
        n.links.new(no.outputs[0],mr.inputs[0]); n.links.new(mr.outputs[0],b.inputs['Roughness'])
    return m

def obj(name,verts,faces,m,loc=(0,0,0),smooth=None,uv=None):
    me=bpy.data.meshes.new(name); me.from_pydata([tuple(map(float,v)) for v in verts],[],faces); me.update()
    o=link(bpy.data.objects.new(name,me)); o.location=loc
    if m: me.materials.append(m)
    if smooth:
        me.polygons.foreach_set('use_smooth',[True]*len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(smooth))
    if uv:
        l=me.uv_layers.new(name='UVMap')
        for p in me.loops: v=me.vertices[p.vertex_index].co; l.data[p.index].uv=(v.x*uv,v.y*uv)
    return o

def lathe(name,prof,m,loc=(0,0,0),seg=256,a0=0,a1=2*math.pi,smooth=35):
    full=abs(a1-a0-2*math.pi)<1e-6; n=seg if full else seg+1; V=[];Fc=[]
    for i in range(n):
        a=a0+(a1-a0)*i/seg; c,s=math.cos(a),math.sin(a)
        V+=[(r*c,r*s,z) for r,z in prof]
    k=len(prof)
    for i in range(seg):
        j=(i+1)%n
        for q in range(k-1): Fc.append((i*k+q,j*k+q,j*k+q+1,i*k+q+1))
    if not full:
        pass
    o=obj(name,V,Fc,m,loc,smooth)
    bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free()
    if smooth: o.data.set_sharp_from_angle(angle=math.radians(smooth))
    return o

def arcring(name,r0,r1,z0,z1,a0,a1,m,loc=(0,0,0),seg=None,bev=0):
    """solid ring sector; angles in degrees, drawn from a0 to a1"""
    a0,a1=sorted((a0,a1)); seg=seg or max(2,int(abs(a1-a0)*1.2)); V=[];Fc=[]
    if bev: prof=[(r0,z0),(r0,z1-bev),(r0+bev,z1),(r1-bev,z1),(r1,z1-bev),(r1,z0)]
    else: prof=[(r0,z0),(r0,z1),(r1,z1),(r1,z0)]
    k=len(prof)
    for i in range(seg+1):
        a=math.radians(a0+(a1-a0)*i/seg); c,s=math.cos(a),math.sin(a); V+=[(r*c,r*s,z) for r,z in prof]
    for i in range(seg):
        for q in range(k): p=(q+1)%k; Fc.append((i*k+q,i*k+p,(i+1)*k+p,(i+1)*k+q))
    Fc.append(tuple(range(k))[::-1]); Fc.append(tuple(seg*k+q for q in range(k)))
    return obj(name,V,Fc,m,loc,35)

def poly2d(name,loops,m,z=0,ext=.02,bev=.0,uv=None,loc=(0,0,0)):
    """filled 2D shape with holes; first loop outer"""
    c=bpy.data.curves.new(name,'CURVE'); c.dimensions='2D'; c.fill_mode='BOTH'; c.extrude=ext; c.bevel_depth=bev; c.bevel_resolution=3
    for L in loops:
        s=c.splines.new('POLY'); s.points.add(len(L)-1); s.use_cyclic_u=True
        for p,(x,y) in zip(s.points,L): p.co=(x,y,0,1)
    o=link(bpy.data.objects.new(name,c)); o.location=(loc[0],loc[1],loc[2]+z); bpy.context.view_layer.update()
    me=bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); bpy.data.objects.remove(o)
    o=link(bpy.data.objects.new(name,me)); o.location=(loc[0],loc[1],loc[2]+z); me.materials.clear(); me.materials.append(m)
    me.polygons.foreach_set('use_smooth',[True]*len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(28))
    if uv:
        while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
        l=me.uv_layers.new(name='UVMap'); 
        for p in me.loops: v=me.vertices[p.vertex_index].co; l.data[p.index].uv=(v.x*uv,v.y*uv)
    return o

def rrect(x0,y0,x1,y1,r,n=12):
    P=[]
    for cx,cy,a in ((x1-r,y1-r,0),(x0+r,y1-r,90),(x0+r,y0+r,180),(x1-r,y0+r,270)):
        P+=[(cx+r*math.cos(math.radians(a+90*i/n)),cy+r*math.sin(math.radians(a+90*i/n))) for i in range(n+1)]
    return P

def light(kind,loc,target,size,power,col=(1,1,1),sy=None,spread=180):
    l=bpy.data.lights.new('L','AREA'); l.shape='RECTANGLE' if sy else 'SQUARE'; l.size=size
    if sy: l.size_y=sy
    l.energy=power; l.color=col; l.spread=math.radians(spread)
    o=link(bpy.data.objects.new('L',l)); o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); o.visible_camera=False
    return o

def card(loc,target,sx,sy,col,s):
    """emissive reflection card with soft vertical falloff"""
    m=bpy.data.materials.new('card'); m.use_nodes=True; n=m.node_tree; n.nodes.clear()
    e=n.nodes.new('ShaderNodeEmission'); o=n.nodes.new('ShaderNodeOutputMaterial'); g=n.nodes.new('ShaderNodeTexGradient'); g.gradient_type='QUADRATIC_SPHERE'
    t=n.nodes.new('ShaderNodeTexCoord'); n.links.new(t.outputs['Object'],g.inputs[0])
    mu=n.nodes.new('ShaderNodeMath'); mu.operation='MULTIPLY'; mu.inputs[1].default_value=s; n.links.new(g.outputs['Fac'],mu.inputs[0])
    e.inputs[0].default_value=tuple(col)+(1,); n.links.new(mu.outputs[0],e.inputs[1]); n.links.new(e.outputs[0],o.inputs[0])
    ob=obj('card',[(-1,-1,0),(1,-1,0),(1,1,0),(-1,1,0)],[(0,1,2,3)],m,loc); ob.scale=(sx/2,sy/2,1)
    ob.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); ob.visible_camera=False; return ob

def camera(D=17,ey=.8):
    c=bpy.data.cameras.new('c'); c.sensor_width=36; c.lens=36*D/19.2; c.shift_y=-ey/19.2; o=link(bpy.data.objects.new('c',c)); o.location=(0,ey,D); bpy.context.scene.camera=o; return o


# ---------------------------------------------------------------- scene
STATIC=PASS=='static'
crys=mat('crys',(1,1,1,1),0,.0,trans=1,ior=1.62)
sat=bump(mat('sat',(.72,.73,.75,1),1,.24,.6,tangent='Z'),'radial',120,.08,.004)
pol=mat('pol',(.93,.93,.94,1),1,.07)
lacq=mat('lacq',(.003,.0032,.004,1),0,.06,coat=1,coatr=.02)
dishm=bump(mat('dish',(.030,.034,.042,1),1,.34,.6,tangent='Z'),'radial',130,.12,.004)
rhom=mat('rhom',(.115,.122,.138,1),1,.33)
seat=mat('seat',(.02,.021,.024,1),1,.35)
cols=[srgb('#5bb8f0'),srgb('#1c3f94'),srgb('#e6202c')]
ZB=-.95
black=glow('black',(0,0,0,1),0)
plate=glow('plate',(1,1,1,1),1.0) if PASS=='plate' else black
fil=glow('fil',(1,1,1,1),4.0) if PASS=='filament' else black
ring=glow('ring',(1,1,1,1),1.0) if PASS=='plate' else black
def rhombic(w=.20,h=.118,d=.0085):
    V=[];Fc=[]
    for row in range(-80,81):
        for col in range(-56,57):
            cx=col*w+(row%2)*w/2; cy=row*h/2
            if abs(cy)>4.6: continue
            b=len(V); V+=[(cx-w/2,cy,0),(cx,cy-h/2,0),(cx+w/2,cy,0),(cx,cy+h/2,0),(cx,cy,d)]; Fc+=[(b,b+1,b+4),(b+1,b+2,b+4),(b+2,b+3,b+4),(b+3,b,b+4)]
    return obj('rhom',V,Fc,rhom,(0,0,ZB))
rhombic()
def facet(a,r0,r1,da,z0,keel=.13):
    rm=(r0+r1)/2; L=(r1-r0)/2; ca,sa=math.cos(a),math.sin(a); V=[]
    def P(u,v,z):
        r=rm+u*L; t=v*r*math.tan(da/2); return (r*ca-t*sa,r*sa+t*ca,z)
    for (iu,iv,z) in ((.80,.52,z0+.30),(.92,.80,z0+.25),(1,1,z0+.16),(1,1,z0+.12)):
        V+=[P(-iu,-iv,z),P(iu,-iv,z),P(iu,iv,z),P(-iu,iv,z)]
    V+=[P(-.70,0,z0-keel+.12),P(.70,0,z0-keel+.12)]
    Fc=[(0,1,2,3)]
    for k in range(3):
        for i in range(4): j=(i+1)%4; Fc.append((k*4+i,(k+1)*4+i,(k+1)*4+j,k*4+j))
    b=12; Fc+=[(b,b+4,b+5,b+1),(b+1,b+5,b+2),(b+2,b+5,b+4,b+3),(b+3,b+4,b)]
    return V,Fc
def merge(name,parts,m,loc,fix=True):
    V=[];Fc=[]
    for v,f in parts: b=len(V); V+=v; Fc+=[tuple(b+i for i in q) for q in f]
    o=obj(name,V,Fc,m,loc)
    if fix:
        bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free()
    return o
RI,RO,N=1.97,2.58,40
def dial(cx,cy):
    lathe('dish',[(0.001,ZB+.05),(1.90,ZB+.05),(1.93,ZB+.09),(1.95,ZB+.03)],dishm,(cx,cy,0),256)
    lathe('seat',[(RI-.10,-.06),(RI-.10,.02),(RI-.015,-.20),(RO+.015,-.20),(RO+.10,.02),(RO+.10,-.06),(RO+.05,-.30),(RI-.05,-.30),(RI-.10,-.06)],seat,(cx,cy,0),384)
    lathe('inr',[(RI-.095,-.10),(RI-.095,.20),(RI-.075,.225),(RI-.045,.225),(RI-.025,.20),(RI-.02,-.10)],pol,(cx,cy,0),384)
    lathe('our',[(RO+.02,-.10),(RO+.025,.20),(RO+.05,.235),(RO+.13,.235),(RO+.17,.19),(RO+.19,-.10),(RO+.10,-.32)],sat,(cx,cy,0),384)
    lathe('our2',[(RO+.128,.236),(RO+.135,.25),(RO+.15,.25),(RO+.172,.19)],pol,(cx,cy,0),384)
    sw=math.radians(270); da=sw/N; a0=math.radians(225); parts=[];E1=[];E2=[]
    rm=(RI+RO)/2; L=(RO-RI)/2*.86
    for i in range(N):
        a=a0-(i+.5)*da; parts.append(facet(a,RI,RO,da*.93,-.10)); q=[];q2=[]
        for u,v in ((-1,-1),(1,-1),(1,1),(-1,1)):
            r=rm+u*L; t=v*r*math.tan(da*.40); q.append((r*math.cos(a)-t*math.sin(a),r*math.sin(a)+t*math.cos(a),0))
            r=rm+u*L*.9; t=v*.022; q2.append((r*math.cos(a)-t*math.sin(a),r*math.sin(a)+t*math.cos(a),0))
        E1.append((q,[(0,1,2,3)])); E2.append((q2,[(0,1,2,3)]))
    merge('crystals',parts,crys,(cx,cy,0)); merge('plates',E1,plate,(cx,cy,-.19),False); merge('fils',E2,fil,(cx,cy,-.18),False)
    arcring('bridge',RI-.02,RO+.02,-.2,.14,-46.5,-133.5,sat,(cx,cy,0),bev=.03)
    for i,c in enumerate(cols): arcring('in',RI+.15,RO-.15,.13,.146,-93.6+i*2.5,-93.6+i*2.5+2.3,mat('en',c,0,.2,coat=1,emit=c,es=.7 if STATIC else 0),(cx,cy,0))
    lathe('hub',[(1.00,ZB+.05),(1.00,-.32),(.985,-.29),(.95,-.28),(.92,-.30),(.905,-.36)],sat,(cx,cy,0),384); lathe('hubp',[(1.003,-.40),(1.012,-.39),(1.012,-.37),(1.003,-.36)],pol,(cx,cy,0),384)
    lathe('hubf',[(0.001,-.36),(.91,-.36)],lacq,(cx,cy,0),192)
    arcring('hl',.865,.885,0,.006,0,360,ring,(cx,cy,-.352),seg=256)
CX,CY=3.86,-.33
dial(-CX,CY); dial(CX,CY)
def panel(P,z=-.42): poly2d('pan',[P],lacq,z=z,ext=.04,bev=.012)
def facetbar(x0,y,wd,n,h=.20,z=-.33):
    p=wd/n; parts=[];E1=[];E2=[]
    poly2d('seatb',[rrect(x0-.05,y-h/2-.05,x0+wd+.05,y+h/2+.05,.05),rrect(x0-.012,y-h/2-.012,x0+wd+.012,y+h/2+.012,.02)[::-1]],pol,z=z+.02,ext=.05,bev=.012)
    for i in range(n):
        cx=x0+(i+.5)*p; a,b=p*.47,h/2; V=[]
        for (iu,iv,zz) in ((.55,.72,.15),(.82,.90,.12),(1,1,.07),(1,1,.04)): V+=[(cx-a*iu,y-b*iv,zz),(cx+a*iu,y-b*iv,zz),(cx+a*iu,y+b*iv,zz),(cx-a*iu,y+b*iv,zz)]
        Fc=[(0,1,2,3)]+[(k*4+i_,(k+1)*4+i_,(k+1)*4+(i_+1)%4,k*4+(i_+1)%4) for k in range(3) for i_ in range(4)]+[(12,15,14,13)]
        parts.append((V,Fc)); E1.append(([(cx-a*.9,y-b*.9,0),(cx+a*.9,y-b*.9,0),(cx+a*.9,y+b*.9,0),(cx-a*.9,y+b*.9,0)],[(0,1,2,3)]))
        E2.append(([(cx-.012,y-b*.8,0),(cx+.012,y-b*.8,0),(cx+.012,y+b*.8,0),(cx-.012,y+b*.8,0)],[(0,1,2,3)]))
    merge('cb',parts,crys,(0,0,z)); merge('ebp',E1,plate,(0,0,z+.01),False); merge('ebf',E2,fil,(0,0,z+.018),False)
R=2.92
def side(s):
    y0,y1=-2.55,1.50; n=60; P=[]
    for i in range(n+1): y=y0+(y1-y0)*i/n; P.append((CX+math.sqrt(R*R-(y-CY)**2),y))
    P=P[::-1]+[(9.20,y0),(9.32,y0+.12),(9.32,y1-.45),(8.95,y1)]
    P=P if s>0 else [(-x,y) for x,y in P][::-1]
    panel(P); cxm=sum(p[0] for p in P)/len(P)
    poly2d('sedge',[[(x+(.035 if x>cxm else -.035),y+(.03 if y>y1-.02 else -.03 if y<y0+.02 else 0)) for x,y in P],P[::-1]],pol,z=-.40,ext=.05,bev=.008)
side(-1); side(1)
for x0 in (-9.09,7.01):
    for y in (.35,-.88): facetbar(x0,y,2.08,15)
facetbar(7.01,-2.18,2.08,15,h=.15)
y0,y1=-2.72,1.55; n=60; P=[]
for i in range(n+1): y=y0+(y1-y0)*i/n; P.append((CX-math.sqrt(R*R-(y-CY)**2),y))
P=P+[(-x,y) for x,y in P[::-1]]
panel(P)
poly2d('spedge',[[(x+(.035 if x>0 else -.035),y+(.035 if y>1.5 else -.035 if y<-2.68 else 0)) for x,y in P],P[::-1]],pol,z=-.40,ext=.05,bev=.008)
W0=bpy.data.worlds.new('w'); bpy.context.scene.world=W0; bg=W0.node_tree.nodes['Background']; bg.inputs[0].default_value=(.45,.60,.85,1); bg.inputs[1].default_value=.025 if STATIC else 0
if STATIC:
    card((0,10,8),(0,0,0),24,6,(.92,.96,1),8)
    card((0,-10,6),(0,0,0),18,2.4,(.55,.72,1),2.0)
    card((0,13,19),(0,0,-1),34,9,(.94,.97,1),4)
    light('A',(0,7.5,9),(0,-.5,-1),10,230,(.93,.97,1),2.5)
if PASS=='k1': card((-15,2,6),(-4,0,0),5,12,(1,1,1),5)
if PASS=='k4': card((15,2,6),(4,0,0),5,12,(1,1,1),5)
if PASS=='k2': card((-9,7.5,9),(-3,0,0),5,9,(1,1,1),5)
if PASS=='k3': card((9,7.5,9),(3,0,0),5,9,(1,1,1),5)
camera(17,.9)
s=bpy.context.scene; s.render.engine='CYCLES'; c=s.cycles; c.samples=SPP; c.use_adaptive_sampling=True; c.adaptive_threshold=.008 if PASS in('static','plate','filament') else .015; c.adaptive_min_samples=12
c.use_denoising=True; c.denoiser='OPENIMAGEDENOISE'; c.denoising_input_passes='RGB_ALBEDO_NORMAL'; c.denoising_prefilter='ACCURATE'
c.max_bounces=12; c.diffuse_bounces=3; c.glossy_bounces=6; c.transmission_bounces=12; c.sample_clamp_indirect=8; c.blur_glossy=.2; c.caustics_refractive=True; c.caustics_reflective=False
s.render.resolution_x=W; s.render.resolution_y=W*720//1920; s.render.resolution_percentage=100
s.render.image_settings.file_format='OPEN_EXR'; s.render.image_settings.color_mode='RGB'; s.render.image_settings.color_depth='32'; s.render.filepath=OUT; c.pixel_filter_type='BLACKMAN_HARRIS'; c.filter_width=1.1
bpy.ops.render.render(write_still=True)
