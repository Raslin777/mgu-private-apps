"""Haze and colour for the valley, computed from the depth pass."""
import sys
from exr import *; from scene_const import *; import cv2
def lin(c): c=np.asarray(c,float)/255; return np.where(c<=.04045,c/12.92,((c+.055)/1.055)**2.4)
def enc(l): l=np.clip(l,0,1); return np.where(l<=.0031308,l*12.92,1.055*l**(1/2.4)-.055)
def grade(src='work/terrain.exr'):
    ch=load(src); c=rgba(ch); zk=[k for k in ch if 'epth' in k or k.endswith('.Z')][0]; z=ch[zk].squeeze(); z=np.where(z>1e4,1e4,z)
    h,w=z.shape; S=w/W; Y=(np.arange(h)+.5)/S; X=(np.arange(w)+.5)/S
    ys=[232,258,270,284,296,304,330]; tab=lin([[34,52,72],[52,76,100],[62,88,113],[84,111,135],[106,132,154],[116,142,163],[118,144,165]])
    sky=np.stack([np.interp(Y,ys,tab[:,i]) for i in range(3)],-1)[:,None,:]*(1-.42*np.clip(np.abs(X-960)/960,0,1)[None,:,None]**1.5)
    a=c[...,3:]; col=c[...,:3]*np.array([.84,.94,1.04])*.90
    fog=1-np.exp(-np.maximum(z-7,0)/118); fog=np.clip(fog,0,.70)[...,None]
    hz=lin([98,125,147])*(1-.50*np.clip(np.abs(X-960)/960,0,1)[None,:,None]**1.3)
    col=col*(1-fog)+hz*fog*a; out=col+sky*(1-a)
    cx=np.exp(-((X-960)/420)**2)[None,:]*np.exp(-np.abs(Y-302)/20)[:,None]; out=out+lin([60,80,98])*cx[...,None]*.55; return out,z
if __name__=='__main__':
    o,z=grade(*sys.argv[1:2]); cv2.imwrite('work/terrain.png',np.clip(enc(o)*255+.5+np.random.default_rng(1).uniform(-.5,.5,o.shape),0,255).astype(np.uint8)[...,::-1])
