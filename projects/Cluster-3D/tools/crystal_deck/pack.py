"""Pack the traced plates into the three textures the app loads."""
from exr import *; from grade_terrain import enc,lin; import cv2,json,os
import sys, zlib
APP=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','apps','cluster_3d')
D=sys.argv[1]; OUT=os.path.join(APP,'')
def L(n):
    c=load(f'{D}/{n}.exr'); a=np.stack([c[[k for k in c if k.endswith(x)][0]].squeeze() for x in 'RGB'],-1); return a
def fit(a,w,h): return a if a.shape[:2]==(h,w) else cv2.resize(a.astype(np.float32),(w,h),interpolation=cv2.INTER_AREA)
rng=np.random.default_rng(3); q=lambda a:np.clip(a*255+rng.uniform(0,1,a.shape),0,255).astype(np.uint8)
base=np.clip(fit(L('base'),1920,646),0,1); g=enc(base)
Y=(g[...,0]+2*g[...,1]+g[...,2])/4; Co=(g[...,0]-g[...,2])/2; Cg=(2*g[...,1]-g[...,0]-g[...,2])/4
half=lambda a:cv2.resize(a.astype(np.float32),(960,323),interpolation=cv2.INTER_AREA)
co,cg=half(Co),half(Cg); R=.6; print('chroma peak',np.abs(co).max(),np.abs(cg).max())
open(OUT+'crystal_deck_base.wad','wb').write(zlib.compress(q(Y).tobytes(),9)); c8=np.clip(np.concatenate([co,cg])/R*255+128+rng.uniform(-.5,.5,(646,960)),0,255).round().astype(np.uint8); open(OUT+'crystal_deck_chroma.wad','wb').write(zlib.compress(c8.tobytes(),9))
A=np.zeros((494,768,4),np.uint8); A[...,3]=255
# rpm light
r=[fit(L(f'red{k}'),760,276) for k in(0,1)]
E=[np.maximum(x[...,1],0) for x in r]; G=lambda a:cv2.GaussianBlur(a.astype(np.float32),(0,0),.8)
col=np.arange(760)+1150.5; ahead=sum((col>=x).astype(int) for x in(1256,1323,1392,1463,1536,1609,1687)); w=np.repeat((ahead%2)[None],276,0).astype(np.float32)
def where(c):      # ratio of the measurement passes, from the slab in front at each column
    a=[np.clip(G(x[...,c])/np.maximum(G(x[...,1]),2e-3),0,1) for x in r]; m=cv2.medianBlur((a[0]*(1-w)+a[1]*w).astype(np.float32),3); return m
u,v=where(0),where(2)
s=lambda a,k:q(np.sqrt(np.clip(a/k,0,1)))
A[:276,:760,0]=s(E[0],1.6); A[:276,:760,1]=s(E[1],1.6); A[:276,:760,2]=q(u); A[:276,:760,3]=q(v)
# speed states: luma only, the colour is applied live
for i in range(4):
    x=fit(L(f'sp{i+1}'),392,216); l=x@np.array([.2126,.7152,.0722]); A[277:493,:320,i]=q(np.clip(l[:,28:348]/1.30,0,1)**(1/2.2))
# thermal bars
for i in range(2):
    x=fit(L(f'temp{i}'),320,240); e=np.maximum(x[...,1],0); print('temp',i,e.max()); uu=np.clip(x[...,0]/np.maximum(e,1e-3),0,1); uu=np.where(e>4e-3,uu,0); uu=cv2.bilateralFilter(uu.astype(np.float32),5,.12,2)
    A[277:492,322:582,i*2]=s(e[25:240,50:310],.8); A[277:492,322:582,i*2+1]=q(uu[25:240,50:310])
f=fit(L('fuel'),400,260)[60:260,80:370,1]; print('fuel',f.max()); A[277:377,584:729,0]=s(cv2.resize(f.astype(np.float32),(145,100),interpolation=cv2.INTER_AREA),.8)
art=cv2.cvtColor(cv2.imread('work/art.png'),cv2.COLOR_BGR2RGB); A[380:464,584:668,:3]=cv2.resize(art,(84,84),interpolation=cv2.INTER_AREA)
open(OUT+'crystal_deck_lights.wad','wb').write(zlib.compress(A.tobytes(),9)); cv2.imwrite('work/atlas.png',A[...,2::-1])
