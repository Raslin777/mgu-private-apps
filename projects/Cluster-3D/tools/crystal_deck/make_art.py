"""Album tile: an original abstract (split red / black / ice blue with torn light), as a neutral placeholder."""
import numpy as np,cv2
n=400; y,x=np.mgrid[0:n,0:n]/n; r=np.random.default_rng(5)
def fb(s,o=6):
    a=0;k=1
    for i in range(o): m=2**(i+1)*s; a=a+k*cv2.resize(r.normal(size=(m+2,m+2)).astype(np.float32),(n,n),interpolation=cv2.INTER_CUBIC); k*=.55
    return (a-a.min())/(a.max()-a.min())
A,B,C=fb(1),fb(2),fb(3); red=np.stack([.80*(.45+.75*A),.07+.10*B,.09+.10*A],-1); ice=np.stack([.42+.42*C,.62+.32*C,.70+.28*C],-1); dark=np.stack([.05+.09*B]*3,-1)*[1,1,1.15]
l=.40+.07*np.sin(y*3.1+.4)+.03*(B-.5); m=.64+.09*np.sin(y*3.1-.2)+.03*(A-.5); w=.012; s=lambda e:1/(1+np.exp(-e/w)); a=s(x-l)[...,None]; b=s(x-m)[...,None]; im=red*(1-a)+dark*a; im=im*(1-b)+ice*b
for k,(yy,h) in enumerate([(.44,.040),(.50,.050),(.565,.030)]):
    band=np.exp(-((y-yy-.02*(A-.5))/h*1.6)**6)*(np.abs(x-.5)<.36-.05*k)*(.55+.6*(C>.36)); im=im*(1-band[...,None]*.72)+np.array([.90,.90,.88])*band[...,None]*.72
im*= (1-.35*((x-.5)**2+(y-.5)**2)*2)[...,None]; cv2.imwrite('work/art.png',(np.clip(im,0,1)*255).astype(np.uint8)[...,::-1])
