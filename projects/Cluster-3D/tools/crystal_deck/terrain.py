"""Step 1: the valley. Eroded height field, highway, crossing road and local network, rendered with Cycles."""
import bpy, numpy as np, time, os
from scene_const import *
rng=np.random.default_rng(7)
perm=rng.permutation(4096)
ang=rng.uniform(0,2*np.pi,4096); GX,GY=np.cos(ang),np.sin(ang)
def noise(x,y,seed=0):
    xi=np.floor(x).astype(np.int64); yi=np.floor(y).astype(np.int64); fx=x-xi; fy=y-yi
    def h(i,j): return perm[(perm[(i+seed*131)&4095]+j)&4095]
    def g(i,j,dx,dy): k=h(i,j); return GX[k]*dx+GY[k]*dy
    u=fx**3*(fx*(fx*6-15)+10); v=fy**3*(fy*(fy*6-15)+10)
    n=(g(xi,yi,fx,fy)*(1-u)+g(xi+1,yi,fx-1,fy)*u)*(1-v)+(g(xi,yi+1,fx,fy-1)*(1-u)+g(xi+1,yi+1,fx-1,fy-1)*u)*v
    return n*1.5
def ridged(x,y,oct=9,lac=2.03,gain=0.5,seed=1,sharp=1.0):
    s=0; a=1; w=1; f=1; t=0
    for o in range(oct):
        n=np.clip(1-np.abs(noise(x*f+17.3*o,y*f-9.1*o,seed+o)),0,1)**(1.6*sharp)
        s=s+a*n*w; t+=a; w=np.clip(n*1.25,0,1); a*=gain; f*=lac
        x,y=x*0.8-y*0.6,x*0.6+y*0.8
    return s/t
def fbm(x,y,oct=6,seed=50):
    s=0;a=1;f=1;t=0
    for o in range(oct):
        s=s+a*noise(x*f,y*f,seed+o); t+=a; a*=.5; f*=2.07
        x,y=x*0.8-y*0.6,x*0.6+y*0.8
    return s/t
def sm(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def height(x,z):
    wx=x+0.55*fbm(x*.35,z*.35,4,70); wz=z+0.55*fbm(x*.35+9,z*.35,4,80)
    d=np.abs(x-road_x(z))
    # near ground: dark, folded rocky ridges just off the highway
    near=ridged(wx*0.62,wz*0.42,10,gain=.44,seed=3)-0.40
    hn=near*0.42*sm(0.19,0.80,d)*(0.55+0.45*sm(3.2,4.4,np.abs(z-7.4)*1.0+2.2))*(1-sm(5.5,11,z))
    # valley floor
    mid=(ridged(wx*0.26,wz*0.16,8,gain=.40,seed=21)-0.45)
    hm=mid*0.30*sm(0.5,5.5,d)*sm(6,16,z)
    # hills growing to the sides and the far range
    side=sm(3.5,17.0,d)*sm(11,36,z)
    big=ridged(wx*0.10+3.1,wz*0.062,9,gain=.41,seed=33,sharp=.8)
    hb=side*(big*2.15-0.42)
    far=sm(40,72,z)*(ridged(wx*0.040+1.7,wz*0.03+5,8,gain=.42,seed=44,sharp=.8)*3.5-0.75)*(0.42+0.58*sm(3,34,d))
    h=hn+hm+np.maximum(hb,-0.2)+np.maximum(far,-0.2)
    fl=sm(.45,.75,np.abs(x))*(1-sm(2.0,2.7,np.abs(x)))*sm(4.3,4.9,z)*(1-sm(6.5,7.2,z)); h=h*(1-.86*fl)-0.015*sm(0.35,1.2,d)*(1-sm(8,14,z))
    # flatten under the two highways
    k=1-sm(0.17,0.34,d); h=h*(1-k)
    dc=np.abs(z-cross_z(x))/np.sqrt(1+(1.24*x)**2); k2=(1-sm(0.17,0.60,dc))*(1-sm(3.2,4.2,np.abs(x)))
    h=h*(1-k2)-.004*k2
    return h
t0=time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
# perspective grid: one vertex every ~1.6 px across, rows spaced evenly on screen
nx,nz=1500,1700
rows=np.linspace(0,1,nz)
zz=1.55*(110/1.55)**(rows**0.86)
u=np.linspace(-1.22,1.22,nx)*(W/2)/F
X=(u[None,:]*zz[:,None]); Z=np.repeat(zz[:,None],nx,1)
Hh=height(X,Z); print('height',time.time()-t0,Hh.min(),Hh.max(),flush=True)
def mesh(name,co,faces,mat,smooth=True):
    me=bpy.data.meshes.new(name); n=len(co); m=len(faces)
    me.vertices.add(n); me.vertices.foreach_set('co',co.astype(np.float32).ravel())
    me.loops.add(m*4); me.loops.foreach_set('vertex_index',faces.astype(np.int32).ravel())
    me.polygons.add(m); me.polygons.foreach_set('loop_start',np.arange(0,m*4,4,dtype=np.int32))
    me.update(calc_edges=True); me.validate()
    if smooth: me.polygons.foreach_set('use_smooth',np.ones(m,bool))
    me.materials.append(mat); ob=bpy.data.objects.new(name,me); sc.collection.objects.link(ob); return ob
def nodes(name):
    m=bpy.data.materials.new(name); m.use_nodes=True; return m,m.node_tree
m,nt=nodes('ground'); b=nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value=.82; b.inputs['Specular IOR Level'].default_value=.25
geo=nt.nodes.new('ShaderNodeNewGeometry'); sep=nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(geo.outputs['Normal'],sep.inputs[0])
ns=nt.nodes.new('ShaderNodeTexNoise'); ns.inputs['Scale'].default_value=9; ns.inputs['Detail'].default_value=12; ns.inputs['Roughness'].default_value=.68
cr=nt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].position=.35; cr.color_ramp.elements[0].color=(.022,.030,.038,1); cr.color_ramp.elements[1].position=.70; cr.color_ramp.elements[1].color=(.075,.092,.108,1)
nt.links.new(geo.outputs['Position'],ns.inputs['Vector']); nt.links.new(ns.outputs['Fac'] if 'Fac' in ns.outputs else ns.outputs[0],cr.inputs[0]); nt.links.new(cr.outputs[0],b.inputs['Base Color'])
bp=nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value=.55; bp.inputs['Distance'].default_value=.02; nt.links.new(ns.outputs[0],bp.inputs['Height']); nt.links.new(bp.outputs[0],b.inputs['Normal'])
ground=m
# blender: x right, y depth, z up
i=np.arange((nz-1)*(nx-1)); r=i//(nx-1); c=i%(nx-1); a=r*nx+c
F4=np.stack([a,a+1,a+nx+1,a+nx],1)
mesh('terrain',np.stack([X.ravel(),Z.ravel(),Hh.ravel()],1),F4,ground)
def emis(name,col,s):
    m,nt=nodes(name); nt.nodes.clear(); o=nt.nodes.new('ShaderNodeOutputMaterial'); e=nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value=(*col,1); e.inputs[1].default_value=s; nt.links.new(e.outputs[0],o.inputs[0]); return m
line=emis('line',(.33,.45,.54),.80); line2=emis('line2',(.29,.41,.50),.55); lane=emis('lane',(.34,.46,.54),.60)
asph,nt=nodes('asphalt'); b=nt.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(.046,.058,.069,1); b.inputs['Roughness'].default_value=.55
def strip(name,px,pz,w,lift,mat,off=0.0,hfix=None):
    px=np.asarray(px,float); pz=np.asarray(pz,float)
    tx=np.gradient(px); tz=np.gradient(pz); L=np.hypot(tx,tz)+1e-9; nxv=tz/L; nzv=-tx/L
    w=np.broadcast_to(np.asarray(w,float),px.shape); off=np.broadcast_to(np.asarray(off,float),px.shape)
    k=np.linspace(-.5,.5,3); co=[]
    for q in k:
        x=px+nxv*(off+q*w); z=pz+nzv*(off+q*w)
        hh=height(x,z) if hfix is None else np.full_like(x,hfix)
        co.append(np.stack([x,z,hh],1))
    co=np.stack(co,1); co[:,:,2]=co[:,:,2].max(1,keepdims=True)+np.broadcast_to(np.asarray(lift,float),px.shape)[:,None]
    n=len(px); i=np.arange(n-1); f=np.concatenate([np.stack([i*3+j,i*3+j+1,(i+1)*3+j+1,(i+1)*3+j],1) for j in range(2)])
    return mesh(name,co.reshape(-1,3),f,mat)
pxw=lambda z,p:np.asarray(z)*p/F       # world width of p pixels at depth z
# highway: deck, edges, lane lines
zh=1.55*(95/1.55)**np.linspace(0,1,900); xh=road_x(zh)
strip('hwy',xh,zh,.30,.010,asph)
for o in (-.150,.150): strip('edge',xh,zh,np.maximum(.0045,pxw(zh,1.15)),.014,line,o)
for o in (-.092,.092): strip('ln',xh,zh,np.maximum(.0014,pxw(zh,.45)),.0125,line2,o)
for o in (-.030,.030): strip('med',xh,zh,np.maximum(.0028,pxw(zh,.8)),.014,line2,o)
# shoulders beyond the barrier, as in the video
for o in (-.176,.176): strip('rail',xh,zh,np.maximum(.0025,pxw(zh,.7)),.016,line2,o)
# crossing highway: several parallel carriageways
xc=np.linspace(-2.9,2.9,900); zc=cross_z(xc)
strip('cross',xc,zc,.30,.0,asph,hfix=.007)
for o in (-.15,-.055,.055,.15): strip('cl',xc,zc,np.maximum(.006,pxw(zc,1.25)),.004,line if abs(o)>.1 else line2,o,hfix=.007)
# ramps
for sgn in (-1,1):
    t=np.linspace(0,1,260); x=sgn*(.09+1.62*t**1.9); z=4.7+3.8*t-1.35*t**2.4
    strip('ramp',x,z,np.maximum(.045,pxw(z,2.0)),.0075,asph); strip('rl',x,z,np.maximum(.006,pxw(z,.9)),.009,line2,.03); strip('rl',x,z,np.maximum(.006,pxw(z,.9)),.009,line2,-.03)
# local road network
def smooth(p,n=220,k=9):
    p=np.asarray(p,float); s=np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))]; q=np.linspace(0,s[-1],n)
    x=np.interp(q,s,p[:,0]); z=np.interp(q,s,p[:,1]); ker=np.ones(k)/k
    pad=k//2; f=lambda v:np.convolve(np.pad(v,pad,'edge'),ker,'valid'); return f(x),f(z)
R=np.random.default_rng(23)
def local(p,px=1.0,mat=line2,k=9):
    px=px*1.45
    x,z=smooth(p,k=k); d=np.abs(x-road_x(z)); 
    if (d<.2).any(): keep=d>=.22; x,z=x[keep],z[keep]
    if len(x)<6: return
    dx=np.abs(np.gradient(x)); dz=np.abs(np.gradient(z)); q=dx/(dx+dz+1e-9); strip('loc',x,z,pxw(z,px)*(.62+2.2*q**2),np.maximum(.006,z*.0009),mat)
for q in range(96):
    side=R.choice([-1,1]); z0=R.uniform(8.8,38); x0=side*R.uniform(.12,.62)*z0
    ang=R.choice([0,np.pi/2,np.pi,-np.pi/2])+R.normal(0,.45); st=z0*R.uniform(.03,.07); p=[(x0,z0)]
    for j in range(R.integers(5,12)):
        ang+=R.normal(0,.55); x0+=np.cos(ang)*st; z0+=np.sin(ang)*st*2.2; z0=max(z0,8.5); p.append((x0,z0))
    local(p,R.uniform(.8,1.25),line2 if q%3 else line,k=R.choice([3,7,15]))
# parcels around the interchange, left and right
def parcel(cx,cz,w,d,skew,px=.9,r=9):
    c=[(-1,-1),(1,-1),(1,1),(-1,1),(-1,-1)]; local([(cx+a*w+b*skew,cz+b*d) for a,b in c],px,line2,k=r)
for a in [(-1.05,5.35,.26,.36,-.10),(-1.05,5.35,.19,.25,-.10),(-1.75,5.1,.22,.30,-.12),(-.62,6.0,.13,.28,-.05),(-1.6,9.6,.5,.6,-.2),(1.25,5.2,.22,.25,.1),(1.9,9.8,.45,.7,.25),(3.0,12.,.6,.9,.4),(-3.3,12.6,.7,.8,-.4),(4.6,15.5,.5,1.1,.5)]: parcel(*a)
# lights
sun=bpy.data.lights.new('sun','SUN'); sun.energy=2.5; sun.angle=.09; sun.color=(.80,.90,1.0); so=bpy.data.objects.new('sun',sun); sc.collection.objects.link(so)
so.rotation_euler=(np.radians(68),0,np.radians(-128))
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.40,.56,.72,1); w.node_tree.nodes['Background'].inputs[1].default_value=.27
cam=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co
co.location=(0,0,CAMH); co.rotation_euler=(np.pi/2,0,0); cam.sensor_width=36; cam.lens=F/W*36; cam.clip_start=.01; cam.clip_end=500
cam.shift_y=(YH-H/2)/W
S=float(os.environ.get('SCALE','1')); sc.render.resolution_x=int(W*S); sc.render.resolution_y=int(H*S)
sc.render.engine='CYCLES'; sc.cycles.samples=int(os.environ.get('SPP','24')); sc.cycles.use_adaptive_sampling=False
sc.cycles.use_denoising=True; sc.cycles.denoiser='OPENIMAGEDENOISE'; sc.cycles.max_bounces=3; sc.cycles.diffuse_bounces=2
sc.render.film_transparent=True; sc.cycles.pixel_filter_type='BLACKMAN_HARRIS'; sc.cycles.filter_width=1.2
vl=sc.view_layers[0]; vl.use_pass_z=True
sc.view_settings.view_transform='Raw'
im=sc.render.image_settings
try: im.media_type='MULTI_LAYER_IMAGE'
except Exception: pass
im.file_format='OPEN_EXR_MULTILAYER'; im.color_depth='32'; sc.render.filepath=os.environ.get('OUT','work/terrain.exr')
print('built',time.time()-t0,flush=True); bpy.ops.render.render(write_still=True); print('done',time.time()-t0,flush=True)
