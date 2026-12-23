"""Step 4: the lower shelves, and the light passes for fuel and temperatures."""
from glib import *
from upper import code_mat, sheet, black
C=Cam(1750.,115.,586.,17.5)
v=lambda x,y:(1.5*(x-655)+960, 1.42*y-155.4)     # video pixel -> panel pixel
P=lambda x,y,up=0.: tuple(float(q) for q in C.plane(*v(x,y),up))
U=lambda px:px/100.0                                  # px at the shelf front -> units
def rounded(x0,x1,z0,z1,r,n=8,r2=None):
    p=[]
    for cx,cz,a0 in((x1-r,z0+r,-90),(x1-r,z1-r,0),(x0+r,z1-r,90),(x0+r,z0+r,180)):
        for i in range(n+1): a=np.radians(a0+90*i/n); p.append((cx+r*np.cos(a),cz+r*np.sin(a)))
    return p
def pane(name,poly,d,t,mat,shear=0,z0=0,rim=None,bevel=.008):
    """Upright glass pane from an (x,z) outline, thickness t in depth, optional lean."""
    n=len(poly); f=lambda x,z:x-shear*(z-z0); vs=[(f(x,z),d,z) for x,z in poly]+[(f(x,z),d+t,z) for x,z in poly]
    me=bpy.data.meshes.new(name); me.from_pydata([tuple(map(float,q)) for q in vs],[],[tuple(range(n)),tuple(range(n,2*n))[::-1]]+[(i,n+i,n+(i+1)%n,(i+1)%n) for i in range(n)]); me.update(); bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free()
    ob=link(name,me,mat,bevel,2)
    if rim: tube(name+'rim',[vs[i] for i in range(n)]+[vs[0]],.0065,rim)
    return ob
def shelf(name,quad,mat,t=.12):
    pts=[P(*q)[:2] for q in quad]; z=-C.h; prism(name,pts,z-t,z,mat,.016,2); f=[P(*q) for q in quad]
    a,b=f[0],f[1]; ribbon(name+'e',[(a[0]+(b[0]-a[0])*i/40,a[1]-.004,z-t+.01) for i in range(41)],[(a[0]+(b[0]-a[0])*i/40,a[1]-.004,z-.01) for i in range(41)],streak(name+'g',(.60,.76,.90),.05,.32,.9,quad[0][0]*.013))
    loop=[(x,y-.003 if i<2 else y,z-.004) for i,(x,y,_) in enumerate(f)]; tube(name+'r',loop+[loop[0]],.0075,streak(name+'rg',(.70,.84,.96),.10,.52,.8,quad[0][0]*.017,1.0))
    lo=[(x,y-.003 if i<2 else y,z-t+.004) for i,(x,y,_) in enumerate(f)]; tube(name+'r2',[lo[3],lo[0],lo[1],lo[2]],.0060,streak(name+'rh',(.66,.80,.92),.06,.32,.8,quad[0][0]*.019,1.0))
def outline(name,quad,fill,line,closed=True):
    q=[P(*p,-.35) for p in quad]; n=len(q); me=bpy.data.meshes.new(name); me.from_pydata(q,[],[tuple(range(n))]); me.update(); link(name,me,fill); tube(name+'l',q+[q[0]],.0050,line)
def studio():
    sc=bpy.context.scene; world(sc,(.30,.42,.56),.012)
    card((-60,46,-1),(60,46,-1),(60,46,16),(-60,46,16),[(0,.02),(1,.02),(.28,.22),(.5,.34),(.75,.10)],(.42,.62,.86),2,'far')
    light(0,14.5,7,40,2.2,(180,0,0),2.2,(.84,.93,1)); light(0,11,6,36,.5,(180,0,0),4.5,(.88,.95,1))
    card((-40,-7,-14),(40,-7,-14),(40,-7,2),(-40,-7,2),[(0,0),(1,0),(.40,.45),(.60,.7)],(.70,.84,1),2,'front')
    light(-15,15,-2.5,7,6,(0,90,0),1.6,(.72,.88,1)); light(15,15,-2.5,7,6,(0,-90,0),1.2,(.80,.90,1))
def cube_geo():
    """Fuel cube: solid ice block leaning on its base, as in the video."""
    a,b=P(110,505),P(172,506); d=.60; z=-C.h+.006; hgt=.80; lean=-.42; dx=.40
    fl,fr=(a[0],a[1]),(b[0],b[1]); bl,br=(fl[0]+.05,fl[1]+d),(fr[0]+.05,fr[1]+d); up=lambda p:(p[0]+lean,p[1]+.02,z+hgt)
    return [(*p,z) for p in(fl,fr,br,bl)]+[up(p) for p in(fl,fr,br,bl)]
def shrink(h,k):
    h=np.array(h,float); c=h.mean(0); return [tuple(q) for q in c+(h-c)*k]
SH=dict(fuel=[(25,522),(202,522),(249,487),(59,505)],gear=[(239,523),(490,523),(511,488),(286,488)],media=[(814,524),(1067,524),(1036,499),(793,488)],temp=[(1105,522),(1283,522),(1240,488),(1058,488)])
SH['fuel'][3]=(72,487); SH['media'][2]=(1025,488); 
def bars():
    out=[]
    for yy in (450.6,500.7):
        q=[(1145.4,yy),(1277,yy-2),(1250,yy-18),(1125,yy-18)]
        out.append((q,.62 if yy<470 else .10))
    return out
def bar_geo(q,up,e=0.0):
    p=[P(*a,up) for a in q]; z=-C.h+up; c=np.mean([[a[0],a[1]] for a in p],0); s=[tuple(c+(np.array(a[:2])-c)*(1-e)) for a in p]; return s,z
def code_lin(name,s,p0,p1,p3):
    """Measurement emitter whose u runs from edge p0-p3 to p1, so the fill edge follows the bar's own slant."""
    A=np.array([[p0[0],p0[1],1],[p1[0],p1[1],1],[p3[0],p3[1],1]]); a,b,c=np.linalg.solve(A,[0,1,0]); m,nt,o=tree(name)
    g=nt.nodes.new('ShaderNodeNewGeometry'); d=nt.nodes.new('ShaderNodeVectorMath'); d.operation='DOT_PRODUCT'; d.inputs[1].default_value=(a,b,0); nt.links.new(g.outputs['Position'],d.inputs[0])
    ad=nt.nodes.new('ShaderNodeMath'); ad.inputs[1].default_value=c; ad.use_clamp=True; nt.links.new(d.outputs['Value'],ad.inputs[0]); cb=nt.nodes.new('ShaderNodeCombineXYZ'); nt.links.new(ad.outputs[0],cb.inputs[0]); cb.inputs[1].default_value=1
    e=nt.nodes.new('ShaderNodeEmission'); nt.links.new(cb.outputs[0],e.inputs[0]); e.inputs[1].default_value=s; t=nt.nodes.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value=(.75,.75,.75,1); x=nt.nodes.new('ShaderNodeAddShader'); nt.links.new(e.outputs[0],x.inputs[0]); nt.links.new(t.outputs[0],x.inputs[1]); nt.links.new(x.outputs[0],o.inputs[0]); return m
def temp_bars(mat):
    for i,(q,up) in enumerate(bars()):
        s,z=bar_geo(q,up); prism('bar%d'%i,s,z-.095,z,mat,.014,2)
def scene(sc,lit=True):
    g=glass('sh',(.93,.97,1),0,1.45); clear=glass('cl',(.97,.99,1),0,1.47); rimc=emit('rimc',(.66,.80,.92),.26 if lit else 0); thin=emit('thin',(.55,.70,.84),.12 if lit else 0)
    for k,q in SH.items(): shelf(k,q,g)
    pf=veil('pf',(.45,.62,.80),.030 if lit else 0,.38,.8); of=veil('of',(.42,.58,.76),.014 if lit else 0,.40,.5)
    outline('b1',[(95,533),(117,557),(213,557),(245,533)],of,thin); outline('b2',[(1065,534),(1097,558.6),(1193,558.6),(1216,535)],of,thin)
    outline('odo',[(386,555),(919,555),(818,514),(488,514)],veil('odo',(.42,.60,.80),.026 if lit else 0,.45,.7),thin)
    zf=-C.h+.004
    # gear plate and cube
    x0,d,_=P(317,507); x1=P(392,507)[0]; pane('ms',rounded(x0,x1,zf,zf+.84,.07),d,.045,pf,rim=rimc)
    x0,d,_=P(392.5,513.5); x1=P(471,513.5)[0]; box('gear',x0,x1,d,d+1.05,zf,zf+1.24,clear,.060,4)
    x0b,x1b=x0+.10,x1-.10; ec=streak('ec',(.72,.86,.98),.05,.30,1.3,2.2) if lit else thin; fz=[(x0+.045,d+.03,zf+.045),(x1-.045,d+.03,zf+.045),(x1-.045,d+.03,zf+1.195),(x0+.045,d+.03,zf+1.195)]; tube('ge',fz+[fz[0]],.016,ec); bz=[(x,d+1.0,z) for x,_,z in fz]; tube('ge2',bz+[bz[0]],.012,ec); [tube('ge3',[p,q],.012,ec) for p,q in zip(fz,bz)]; sheet('gf',x0b,x1b,d+.52,zf+.09,zf+1.15,veil('gf',(.40,.56,.74),.030 if lit else 0,.30))
    # media card
    x0,d,_=P(812,509); x1=P(1034.6,509)[0]; pane('media',rounded(x0,x1,zf,zf+1.10,.07),d,.045,pf,rim=rimc)
    # fuel: leaning ice cube and the pane behind it
    ice=glass('ice',(.93,.97,1),.04,1.42); cg=cube_geo(); hexa('fuel',cg,ice,.022,3)
    if lit:
        hexa('fcore',shrink(cg,.90),veil('fc',(.42,.64,.88),.20,.34,0,grad=(2,[(0,.55),(1,1.0),(.45,.60),(.8,.95)])))
    fr=emit('fr',(.80,.91,1),.62) if lit else thin; fb=emit('fb',(.70,.84,.98),.30) if lit else thin; k=shrink(cg,.985); [tube('fre',[k[a],k[b]],.010,fr) for a,b in((0,1),(1,5),(5,4),(4,0))]; [tube('frb',[k[a],k[b]],.0085,fb) for a,b in((5,6),(6,7),(7,4),(1,2),(2,6))]
    x0,d,_=P(58,498); xr=P(230,498)[0]; h=1.18; pl=[(x0,zf),(xr,zf),(xr,zf+h-.10),(xr-.03,zf+h-.03),(xr-.10,zf+h),(x0+.02,zf+h)]
    pane('fp',pl,d+.25,.05,veil('fp',(.45,.62,.80),.050 if lit else 0,.16,.8,grad=(0,[(0,0),(1,.75),(.35,.18),(.7,.6)])),shear=.54,z0=zf)
    e=[(x-.54*(z-zf),d+.246,z) for x,z in pl]
    tube('fpr',e[1:5]+[tuple(np.array(e[4])*(1-k)+np.array(e[5])*k) for k in(.2,.4)],.0085,rimc); tube('fpr2',[(x+.05,y+.05,z) for x,y,z in e[1:4]],.005,thin)
    temp_bars(clear)
if __name__=='__main__':
    mode=os.environ.get('MODE','base'); sc=reset(); C.make(sc); scale=float(os.environ.get('SCALE','.6')); spp=int(os.environ.get('SPP','32')); region=None
    if mode=='base':
        scene(sc); studio()
        if os.environ.get('BD'): backdrop(C,os.environ['BD'])
    elif mode in('temp0','temp1','fuel'):
        scene(sc,False); black(sc)
        for m in bpy.data.materials:
            if m.node_tree and m.name.split('.')[0].endswith(('g','rg','rh')) and not m.name.startswith(('sh','cl')):
                for n in m.node_tree.nodes:
                    if n.type=='EMISSION':
                        for l in list(n.inputs[1].links): m.node_tree.links.remove(l)
                        n.inputs[1].default_value=0
        if mode=='fuel': hexa('fcore',shrink(cube_geo(),.90),code_mat('c',.10)); region=(0,380,400,640)
        else:
            i=int(mode[4]); q,up=bars()[i]; s,z=bar_geo(q,up,.07); prism('tc',s,z-.075,z-.02,code_lin('c',.16,s[0],s[1],s[3])); region=(1600,400,1920,640)
    setup(sc,scale,spp,region); render(sc,os.environ.get('OUT','work/lower.exr'))
