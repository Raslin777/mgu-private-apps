"""Step 3: the upper deck, and the light passes for the speed and rev slabs."""
from glib import *
C=Cam(1750.,-125.,289.5,17.5)
FRONT=[(28.5,289.5),(382.5,289.5)]
FL=[(382.5,289.5),(407.5,268),(442.5,247),(507,223),(582,206.7),(657,196.3),(722,191.7),(748,194),(772,208),(793,232),(814,246.5),(842,250)]
FR=[(1078,250),(1106,246.5),(1127,232),(1148,208),(1172,194),(1198,191.7),(1257,198.7),(1326,212.4),(1396,230.4),(1465.5,254.6),(1512,278.8),(1537,289.5)]
BASE=[(130,247),(200,236),(300,218),(400,202),(500,188),(600,176),(690,168),(728,166),(752,170),(776,190),(796,211),(816,221),(842,224),(1078,224),(1104,221),(1124,211),(1144,190),(1168,170),(1192,166),(1230,168),(1300,175),(1400,187),(1500,204),(1600,223),(1700,241),(1790,250)]
TOP=[(130,196.8),(187.5,173.6),(247.5,152.3),(307.5,134.3),(364.5,116.8),(422.6,104.9),(480,96.4),(537,88.4),(595,82.7),(652.5,77.9),(700,74.8),(728,74),(750,80),(774,106),(796,139),(816,153),(842,156),(1078,156),(1104,153),(1124,139),(1146,106),(1170,80),(1192,73),(1230,74.2),(1329,82.3),(1398,89.7),(1468,99.4),(1537.5,112.6),(1614,129.3),(1690.5,151.3),(1788,184)]
SL=[(147,260,275,75),(200,315,261,80),(248,366,246,84),(296,416,231,88)]
SR=[(1197,1284,180,103),(1266,1354,187,101),(1333,1423,196,101),(1402,1494,208,102),(1473,1567,223,104),(1546,1644,241,106),(1619,1720,260,105),(1697,1786,280,101)]
def deck(sc,wallglow=1.0):
    shelf=glass('shelf',(.93,.97,1.0),0.0,1.45)
    x,f=spline(FL,90); xr,g=spline(FR,90)
    fr=[(28.5,289.5)]+list(zip(x,f(x)))+list(zip(xr,g(xr)))+[(1893,289.5)]
    xb,b=spline(BASE,260); yb=b(xb); back=list(zip(xb,yb-3))
    px,py=[],[]
    for X,Y in fr+back[::-1]:
        q=C.plane(X,Y); px.append(float(q[0])); py.append(float(q[1]))
    z=-C.h; prism('shelf',list(zip(px,py)),z-.185,z,shelf,.022,2)
    # edge-lit front face and polished rims
    top=[tuple(map(float,C.plane(X,Y))) for X,Y in fr]; e0=[(x,d-.004,q-.012) for x,d,q in top]; e1=[(x,d-.004,q-.172) for x,d,q in top]
    ribbon('edge',e1,e0,streak('edgeglow',(.60,.76,.90),.055,.34,.55,3.1))
    tube('rim',[(x,d-.006,q-.006) for x,d,q in top],.0085,streak('rimglow',(.70,.84,.96),.20,.75,.4,7.7,1.0))
    tube('rim2',[(x,d-.006,q-.180) for x,d,q in top],.0070,streak('rimglow2',(.66,.80,.92),.10,.45,.5,1.7,1.0))
    # smoked back wall with its lit top edge and scale lines
    xt,t=spline(TOP,260); yt=t(xb); bx,bd,bz=C.plane(xb,yb); tz=C.at(xb,yt,bd)[2]
    lo=np.stack([bx,bd,bz+.004],1); hi=np.stack([bx,bd,tz],1)
    ribbon('wall',lo,hi,veil('wall',(.50,.70,.92),.060*wallglow,.30,.30,grad=(2,[(0,.75),(1,.30),(.5,.42)])))
    tube('wt',hi,.0095,emit('edge',(.62,.76,.90),.42*wallglow))
    tk=emit('tick',(.55,.70,.85),.13*wallglow)
    for X in (130,187.5,247.5,307.5,364.5,422.6,480,537,595,652.5,712):
        i=int(np.argmin(np.abs(xb-X))); tube('tk',[lo[i],hi[i]],.0052,tk)
    for X in (1192,1260.5,1329,1398,1468,1537.5,1614,1690.5,1788):
        i=int(np.argmin(np.abs(xb-X))); tube('tk',[lo[i],hi[i]],.0052,tk)
def slab_dims(s,thick,yaw):
    """Slab turned toward the centre: x0/x1 sides sit at different depths, front bottom edge runs through the measured pixel."""
    X0,X1,Y,hpx=s; _,d,z=C.plane((X0+X1)/2,Y); d=float(d); z=float(z)+.006; dl,dr=d+yaw/2,d-yaw/2
    return dict(x0=(X0-960)*dl/C.F,x1=(X1-960)*dr/C.F,dl=dl,dr=dr,t=thick,z0=z,z1=z+hpx*d/C.F)
def sbox(name,q,mat,bevel,seg):
    x0,x1,dl,dr,t,z0,z1=[q[k] for k in('x0','x1','dl','dr','t','z0','z1')]
    b=[(x0,dl),(x1,dr),(x1+q.get('sx',0),dr+t),(x0+q.get('sx',0),dl+t)]; return hexa(name,[(*p,z0) for p in b]+[(*p,z1) for p in b],mat,bevel,seg)
def ssheet(name,q,off,e,mat,ribs=0,w=.0075):
    """Upright sheet inside the slab at depth offset `off`; with ribs>0, that many thin vertical strips."""
    f=lambda k:(q['x0']+(q['x1']-q['x0'])*k,q['dl']+(q['dr']-q['dl'])*k+off); W_=q['x1']-q['x0']; k0,k1=e/W_,1-e/W_; z0,z1=q['z0']+e,q['z1']-e; v=[];fc=[]
    if not ribs: spans=[(k0,k1)]
    else: spans=[(k0+(k1-k0)*(i+.5)/ribs-w/W_,k0+(k1-k0)*(i+.5)/ribs+w/W_) for i in range(ribs)]
    for a_,b_ in spans:
        n=len(v); v+=[(*f(a_),z0),(*f(b_),z0),(*f(b_),z1),(*f(a_),z1)]; fc.append((n,n+1,n+2,n+3))
    v+=[(*f(k0),z0),(*f(k1),z1)]; me=bpy.data.meshes.new(name); me.from_pydata(v,[],fc); me.update(); return link(name,me,mat)
def srim(name,q,mat,r,back=None):
    e=.010; F_=[(q['x0']+e,q['dl']+.004,q['z0']+e),(q['x1']-e,q['dr']+.004,q['z0']+e),(q['x1']-e,q['dr']+.004,q['z1']-e),(q['x0']+e,q['dl']+.004,q['z1']-e)]; tube(name,F_+[F_[0]],r,mat)
    if back: B=[(x,d+q['t']-.012,z) for x,d,z in F_]; tube(name+'b',[B[0],B[3],B[2],B[1]],r*.7,back); [tube(name+'c',[F_[i],B[i]],r*.75,back) for i in(2,3,1)]
def studio(sc,k=1.0):
    world(sc,(.30,.42,.56),.012*k)
    # far sky card: gives the shelf its soft sheen at a grazing angle
    card((-60,46,-1),(60,46,-1),(60,46,16),(-60,46,16),[(0,.02),(1,.02),(.28,.30),(.5,.42),(.75,.12)],(.42,.62,.86),2,'far')
    # overhead strips: read as crisp lines in every bevel
    light(0,14.5,7,40,2.2,(180,0,0),2.6*k,(.84,.93,1)); light(0,10,5,36,.5,(180,0,0),5.0*k,(.88,.95,1))
    # low front card for the faces turned to the viewer
    card((-40,-7,-12),(40,-7,-12),(40,-7,2),(-40,-7,2),[(0,0),(1,0),(.45,.55),(.62,.9)],(.70,.84,1),2,'front')
    light(-15,15,-.5,8,6,(0,90,0),1.2*k,(.70,.88,1)); light(15,15,-.5,8,6,(0,-90,0),1.0*k,(.80,.90,1))
def redslabs():
    clear=glass('rg',(1,.96,.97),0,1.47); obs=[]; tint=[None]*5+[((1,.72,.76),.5),((1,.30,.32),1.3),((1,.10,.10),2.6)]; rm=emit('rrim',(.78,.82,.92),.20)
    for i,s in enumerate(SR):
        q=slab_dims(s,.34,-.42); g=clear if tint[i] is None else glass('rg%d'%i,(1,.96,.97),0,1.47,tint[i]); sbox('r%d'%i,q,g,.022,3); srim('rr',q,rm,.0065,rm); obs.append((i,q))
    return obs
def code_mat(name,s):
    """Measurement emitter: R = s*u, G = s, B = s*v. Dividing gives where in the slab each pixel's light came from."""
    m,nt,o=tree(name); tc=nt.nodes.new('ShaderNodeTexCoord'); sp=nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(tc.outputs['Generated'],sp.inputs[0])
    cb=nt.nodes.new('ShaderNodeCombineXYZ'); nt.links.new(sp.outputs[0],cb.inputs[0]); cb.inputs[1].default_value=1; nt.links.new(sp.outputs[2],cb.inputs[2])
    e=nt.nodes.new('ShaderNodeEmission'); nt.links.new(cb.outputs[0],e.inputs[0]); e.inputs[1].default_value=s
    t=nt.nodes.new('ShaderNodeBsdfTransparent'); ad=nt.nodes.new('ShaderNodeAddShader'); nt.links.new(e.outputs[0],ad.inputs[0]); nt.links.new(t.outputs[0],ad.inputs[1]); nt.links.new(ad.outputs[0],o.inputs[0]); return m
def sheet(name,x0,x1,d,z0,z1,mat):
    me=bpy.data.meshes.new(name); me.from_pydata([(x0,d,z0),(x1,d,z0),(x1,d,z1),(x0,d,z1)],[],[(0,1,2,3)]); me.update(); return link(name,me,mat)
def cores(obs,sheetm,ribm,which=None,rimm=None):
    for i,q in obs:
        if which is not None and i%2!=which: continue
        ssheet('core',q,.12,.03,sheetm); ssheet('core2',q,.28,.03,sheetm); ssheet('ribs',q,.20,.03,ribm,9)
        me=bpy.data.meshes.new('sd'); x,d,z0,z1,t=q['x0']+.012,q['dl'],q['z0']+.03,q['z1']-.03,q['t']; me.from_pydata([(x,d+.02,z0),(x,d+t-.02,z0),(x,d+t-.02,z1),(x,d+.02,z1),(q['x1'],q['dr'],q['z1'])],[],[(0,1,2,3)]); me.update()
        if rimm: link('sd',me,rimm)
        if rimm: srim('rimE',q,rimm,.0085,rimm)
def blueslabs(k):
    g=glass('bg',(.97,.99,1),0.0,1.47); cols=[(.50,.72,.82),(.47,.71,.90),(.44,.68,.95),(.42,.66,.98)]; st=[.125,.185,.235,.250]
    for i in range(k):
        q=slab_dims(SL[i],.30,.34); sbox('b%d'%i,q,g,.022,3); rim=emit('br%d'%i,(.78,.90,1.0),.80); rb=emit('bb%d'%i,(.66,.82,.98),.26); srim('br',q,rim,.0095,rb)
        f=veil('fr%d'%i,cols[i],st[i],.34,0,grad=(2,[(0,1.65),(1,.85),(.30,1.0),(.62,.66)]))
        ssheet('f',q,.09,.03,f); ssheet('f',q,.22,.03,f)
def black(sc): world(sc,(0,0,0),0)
if __name__=='__main__':
    mode=os.environ.get('MODE','base'); sc=reset(); C.make(sc)
    scale=float(os.environ.get('SCALE','.6')); spp=int(os.environ.get('SPP','32')); region=None; bd=os.environ.get('BD')
    if mode in('base','sp1','sp2','sp3','sp4'):
        deck(sc); studio(sc); obs=redslabs(); cores(obs,veil('cs',(.75,.78,.90),.012,.06),veil('cr',(.80,.84,.92),.050))
        if bd: backdrop(C,bd)
        if mode!='base': blueslabs(int(mode[2])); region=(96,96,488,312)
        setup(sc,scale,spp,region)
    elif mode in('red0','red1'):
        deck(sc,0.0); black(sc); obs=redslabs()
        for m in bpy.data.materials:              # nothing glows but the cores
            if m.node_tree and m.name.split('.')[0] in('edgeglow','rimglow','rimglow2','rrim'):
                for n in m.node_tree.nodes:
                    if n.type=='EMISSION':
                        for l in list(n.inputs[1].links): m.node_tree.links.remove(l)
                        n.inputs[1].default_value=0
        for m in bpy.data.materials:              # neutral glass: colour is applied live
            if m.name.startswith('rg') and m.node_tree:
                for n in m.node_tree.nodes:
                    if n.type=='VOLUME_ABSORPTION': n.inputs[1].default_value=0
                    if n.type=='BSDF_PRINCIPLED': n.inputs['Base Color'].default_value=(1,1,1,1)
        cores(obs,code_mat('c1',.27),code_mat('c2',.26),int(mode[3]),code_mat('c3',.80)); region=(1150,40,1910,316); setup(sc,scale,spp,region)
    render(sc,os.environ.get('OUT','work/upper.exr'))
