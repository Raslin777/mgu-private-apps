"""Glass, light and camera helpers for the deck scenes."""
import bpy,bmesh,numpy as np,os,time
W,H=1920,646
class Cam:
    """Horizontal camera with a lens shift: verticals stay vertical. Screen <-> world helpers in panel pixels."""
    def __init__(s,F,YH,shelfY,d0): s.F,s.YH=F,YH; s.d0=d0; s.h=(shelfY-YH)*d0/F
    def plane(s,X,Y,up=0.0):          # point on the shelf plane (or `up` units above it) seen at X,Y
        h=s.h-up; d=h*s.F/(np.asarray(Y,float)-s.YH); return (np.asarray(X,float)-960)*d/s.F,d,np.full_like(d,-h)
    def at(s,X,Y,d): return (np.asarray(X,float)-960)*d/s.F, d*np.ones_like(np.asarray(X,float)), -(np.asarray(Y,float)-s.YH)*d/s.F
    def make(s,sc):
        cam=bpy.data.cameras.new('c'); o=bpy.data.objects.new('c',cam); sc.collection.objects.link(o); sc.camera=o
        o.rotation_euler=(np.pi/2,0,0); cam.sensor_width=36; cam.lens=s.F/W*36; cam.clip_start=.05; cam.clip_end=900; cam.shift_y=(s.YH-H/2)/W
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); return bpy.context.scene
def tree(name):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); o=nt.nodes.new('ShaderNodeOutputMaterial'); return m,nt,o
def glass(name,col=(1,1,1),rough=0.0,ior=1.47,vol=None):
    m,nt,o=tree(name); b=nt.nodes.new('ShaderNodeBsdfPrincipled'); b.inputs['Base Color'].default_value=(*col,1); b.inputs['Transmission Weight'].default_value=1; b.inputs['Roughness'].default_value=rough; b.inputs['IOR'].default_value=ior
    nt.links.new(b.outputs[0],o.inputs[0])
    if vol: v=nt.nodes.new('ShaderNodeVolumeAbsorption'); v.inputs[0].default_value=(*vol[0],1); v.inputs[1].default_value=vol[1]; nt.links.new(v.outputs[0],o.inputs['Volume'])
    return m
def emit(name,col,s):
    m,nt,o=tree(name); e=nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value=(*col,1); e.inputs[1].default_value=s; nt.links.new(e.outputs[0],o.inputs[0]); return m
def veil(name,col,s,alpha=0.0,gloss=0.0,grad=None):
    """Additive frosted sheet: transparent + emission (+ a little diffuse and gloss). grad=(axis,lo,hi) modulates by object coords."""
    m,nt,o=tree(name); t=nt.nodes.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value=(1-alpha,)*3+(1,)
    e=nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value=(*col,1); e.inputs[1].default_value=s
    a=nt.nodes.new('ShaderNodeAddShader'); nt.links.new(t.outputs[0],a.inputs[0]); nt.links.new(e.outputs[0],a.inputs[1]); out=a
    if grad:
        tc=nt.nodes.new('ShaderNodeTexCoord'); sp=nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Generated'],sp.inputs[0])
        r=nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.interpolation='B_SPLINE'; el=r.color_ramp.elements
        for i,(p,v) in enumerate(grad[1]):
            q=el[i] if i<2 else el.new(p); q.position=p; q.color=(v,v,v,1)
        mu=nt.nodes.new('ShaderNodeMath'); mu.operation='MULTIPLY'; mu.inputs[1].default_value=s; nt.links.new(sp.outputs[grad[0]],r.inputs[0]); nt.links.new(r.outputs[0],mu.inputs[0]); nt.links.new(mu.outputs[0],e.inputs[1])
    if gloss:
        g=nt.nodes.new('ShaderNodeBsdfGlossy'); g.inputs['Roughness'].default_value=.06; f=nt.nodes.new('ShaderNodeFresnel'); f.inputs[0].default_value=1.45
        k=nt.nodes.new('ShaderNodeMath'); k.operation='MULTIPLY'; k.inputs[1].default_value=gloss; nt.links.new(f.outputs[0],k.inputs[0])
        x=nt.nodes.new('ShaderNodeMixShader'); nt.links.new(k.outputs[0],x.inputs[0]); nt.links.new(out.outputs[0],x.inputs[1]); nt.links.new(g.outputs[0],x.inputs[2]); out=x
    nt.links.new(out.outputs[0],o.inputs[0]); return m
def link(name,me,mat,bevel=0,seg=3,smooth=False):
    if mat: me.materials.append(mat)
    ob=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(ob)
    if bevel:
        b=ob.modifiers.new('b','BEVEL'); b.width=bevel; b.segments=seg; b.limit_method='ANGLE'; b.angle_limit=np.radians(40); b.harden_normals=False
        me.polygons.foreach_set('use_smooth',np.ones(len(me.polygons),bool)); w=ob.modifiers.new('w','WEIGHTED_NORMAL'); w.keep_sharp=False; w.weight=100
    return ob
def hexa(name,v,mat,bevel=0,seg=3):
    """Box from 8 corners: bottom fl,fr,br,bl then top fl,fr,br,bl."""
    me=bpy.data.meshes.new(name); me.from_pydata([tuple(map(float,p)) for p in v],[],[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]); me.update(); return link(name,me,mat,bevel,seg)
def box(name,x0,x1,d0,d1,z0,z1,mat,bevel=0,seg=3):
    return hexa(name,[(x0,d0,z0),(x1,d0,z0),(x1,d1,z0),(x0,d1,z0),(x0,d0,z1),(x1,d0,z1),(x1,d1,z1),(x0,d1,z1)],mat,bevel,seg)
def prism(name,poly,z0,z1,mat,bevel=0,seg=3):
    n=len(poly); v=[(x,y,z0) for x,y in poly]+[(x,y,z1) for x,y in poly]
    a=sum(poly[i][0]*poly[(i+1)%n][1]-poly[(i+1)%n][0]*poly[i][1] for i in range(n)); 
    if a<0: v=v[:n][::-1]+v[n:][::-1]
    f=[tuple(range(n))[::-1],tuple(range(n,2*n))]+[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
    me=bpy.data.meshes.new(name); me.from_pydata([tuple(map(float,p)) for p in v],[],f); me.update(); return link(name,me,mat,bevel,seg)
def ribbon(name,a,b,mat):
    n=len(a); me=bpy.data.meshes.new(name); me.from_pydata([tuple(map(float,p)) for p in a]+[tuple(map(float,p)) for p in b],[],[(i,i+1,n+i+1,n+i) for i in range(n-1)]); me.update()
    me.polygons.foreach_set('use_smooth',np.ones(n-1,bool)); return link(name,me,mat)
def tube(name,p,r,mat):
    c=bpy.data.curves.new(name,'CURVE'); c.dimensions='3D'; s=c.splines.new('POLY'); s.points.add(len(p)-1)
    for i,q in enumerate(p): s.points[i].co=(*map(float,q),1)
    c.bevel_depth=r; c.bevel_resolution=2; c.materials.append(mat); o=bpy.data.objects.new(name,c); bpy.context.scene.collection.objects.link(o); return o
def spline(pts,n):
    from scipy.interpolate import PchipInterpolator
    p=np.asarray(pts,float); return np.linspace(p[0,0],p[-1,0],n),PchipInterpolator(p[:,0],p[:,1])
def backdrop(cam,path,d=70.0,strength=1.0,over=1.0):
    img=bpy.data.images.load(path); img.colorspace_settings.name='Non-Color'
    x0,_,z1=cam.at(0,0,d); x1,_,z0=cam.at(W,H,d)
    me=bpy.data.meshes.new('bd'); me.from_pydata([(float(x0),d,float(z0)),(float(x1),d,float(z0)),(float(x1),d,float(z1)),(float(x0),d,float(z1))],[],[(0,1,2,3)]); uv=me.uv_layers.new(); 
    for i,q in enumerate([(0,0),(1,0),(1,1),(0,1)]): uv.data[i].uv=q
    m,nt,o=tree('bd'); t=nt.nodes.new('ShaderNodeTexImage'); t.image=img; t.interpolation='Cubic'; t.extension='EXTEND'; e=nt.nodes.new('ShaderNodeEmission'); e.inputs[1].default_value=strength; nt.links.new(t.outputs[0],e.inputs[0]); nt.links.new(e.outputs[0],o.inputs[0])
    ob=link('bd',me,m); ob.visible_diffuse=False; ob.visible_shadow=False; return ob
def light(x,y,z,sx,sy,rot,s,col=(1,1,1),cam=False,glossy=True,trans=True):
    me=bpy.data.meshes.new('L'); me.from_pydata([(-sx/2,-sy/2,0),(sx/2,-sy/2,0),(sx/2,sy/2,0),(-sx/2,sy/2,0)],[],[(0,1,2,3)])
    ob=link('L',me,emit('L',col,s)); ob.location=(x,y,z); ob.rotation_euler=[np.radians(a) for a in rot]; ob.visible_camera=cam; ob.visible_glossy=glossy; ob.visible_transmission=trans; return ob
def world(sc,col,s):
    w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; b=w.node_tree.nodes['Background']; b.inputs[0].default_value=(*col,1); b.inputs[1].default_value=s
def setup(sc,scale,spp,region=None,bounces=16,denoise=True):
    r=sc.render; r.engine='CYCLES'; r.resolution_x=int(W*scale); r.resolution_y=int(H*scale); c=sc.cycles; c.samples=spp; c.use_adaptive_sampling=False
    c.max_bounces=bounces; c.transmission_bounces=bounces; c.glossy_bounces=8; c.diffuse_bounces=2; c.transparent_max_bounces=24; c.caustics_reflective=True; c.caustics_refractive=True; c.sample_clamp_indirect=6
    c.use_denoising=denoise; c.denoiser='OPENIMAGEDENOISE'; c.denoising_input_passes='RGB_ALBEDO_NORMAL'; c.pixel_filter_type='BLACKMAN_HARRIS'; c.filter_width=1.15; sc.view_settings.view_transform='Raw'; r.film_transparent=False
    if region: r.use_border=True; r.use_crop_to_border=True; r.border_min_x=region[0]/W; r.border_max_x=region[2]/W; r.border_min_y=1-region[3]/H; r.border_max_y=1-region[1]/H
    else: r.use_border=False
def render(sc,path):
    im=sc.render.image_settings
    try: im.media_type='IMAGE'
    except Exception: pass
    im.file_format='OPEN_EXR'; im.color_mode='RGB'; im.color_depth='32'; sc.render.filepath=path; t=time.time(); bpy.ops.render.render(write_still=True); print('rendered',path,round(time.time()-t,1),'s',flush=True)

def streak(name,col,lo,hi,scale,seed=0.0,alpha=0.0,axis=0):
    """Edge-lit acrylic: additive sheet whose glow varies along its length."""
    m,nt,o=tree(name); t=nt.nodes.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value=(1-alpha,)*3+(1,)
    e=nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value=(*col,1); a=nt.nodes.new('ShaderNodeAddShader'); nt.links.new(t.outputs[0],a.inputs[0]); nt.links.new(e.outputs[0],a.inputs[1])
    g=nt.nodes.new('ShaderNodeNewGeometry'); mp=nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(scale,scale*.6,.4); mp.inputs['Location'].default_value=(seed,seed*1.7,0)
    n=nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=1; n.inputs['Detail'].default_value=4; n.inputs['Roughness'].default_value=.6
    r=nt.nodes.new('ShaderNodeMapRange'); r.inputs[1].default_value=.36; r.inputs[2].default_value=.68; r.inputs[3].default_value=lo; r.inputs[4].default_value=hi; r.interpolation_type='SMOOTHSTEP'
    nt.links.new(g.outputs['Position'],mp.inputs[0]); nt.links.new(mp.outputs[0],n.inputs['Vector']); nt.links.new(n.outputs[0],r.inputs[0]); nt.links.new(r.outputs[0],e.inputs[1]); nt.links.new(a.outputs[0],o.inputs[0]); return m
def card(p0,p1,p2,p3,stops,col,axis,name='card'):
    """Large light card with a soft gradient; invisible to the camera, seen in reflections and through glass."""
    me=bpy.data.meshes.new(name); me.from_pydata([p0,p1,p2,p3],[],[(0,1,2,3)]); m,nt,o=tree(name); e=nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value=(*col,1)
    tc=nt.nodes.new('ShaderNodeTexCoord'); sp=nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Generated'],sp.inputs[0]); r=nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.interpolation='B_SPLINE'; el=r.color_ramp.elements
    top=max(v for _,v in stops)
    for i,(p,v) in enumerate(stops):
        q=el[i] if i<2 else el.new(p); q.position=p; q.color=(v/top,)*3+(1,)
    k=nt.nodes.new('ShaderNodeMath'); k.operation='MULTIPLY'; k.inputs[1].default_value=top; nt.links.new(sp.outputs[axis],r.inputs[0]); nt.links.new(r.outputs[0],k.inputs[0]); nt.links.new(k.outputs[0],e.inputs[1]); nt.links.new(e.outputs[0],o.inputs[0])
    ob=link(name,me,m); ob.visible_camera=False; ob.visible_shadow=False; return ob
