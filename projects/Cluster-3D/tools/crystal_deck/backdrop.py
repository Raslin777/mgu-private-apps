"""Step 2: fit the valley behind the decks."""
import numpy as np,cv2; from grade_terrain import grade,lin,enc; from scipy.interpolate import PchipInterpolator
import OpenEXR
def save(p,a):
    a=a.astype(np.float32); OpenEXR.File({'compression':OpenEXR.ZIP_COMPRESSION,'type':OpenEXR.scanlineimage},{'RGB':np.ascontiguousarray(a)}).write(p)
FL=[(382.5,289.5),(407.5,268),(442.5,247),(507,223),(582,206.7),(657,196.3),(722,191.7),(748,194),(772,208),(793,232),(814,246.5),(842,250)]
FR=[(1078,250),(1106,246.5),(1127,232),(1148,208),(1172,194),(1198,191.7),(1257,198.7),(1326,212.4),(1396,230.4),(1465.5,254.6),(1512,278.8),(1537,289.5)]
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def build(src):
    o,z=grade(src); h,w=z.shape; S=w/1920; X=(np.arange(w)+.5)/S; Y=((np.arange(h)+.5)/S)[:,None]; XX=X[None,:]
    p=np.array([(-10,289.5),(28,289.5)]+FL+FR+[(1893,289.5),(1930,289.5)]); fe=PchipInterpolator(p[:,0],p[:,1])(X)[None,:]
    below=ss(-2,10,Y-fe)[...,None]
    # smoked depth behind the deck
    up=np.exp(-np.clip(fe-Y,0,400)/62.)[...,None]; deck=lin([4,7,10])+(lin([38,54,68])-lin([4,7,10]))*up
    # side haze and the display's own soft frame
    side=np.minimum(ss(70,470,XX),ss(70,430,1920-XX))[...,None]; haze=lin([31,45,54])*(1-.45*ss(330,600,Y))[...,None]
    t=o*(.16+.84*side)+haze*(1-side)*.80
    bot=1-ss(540,592,Y)[...,None]; t=t*bot+lin([5,8,11])*(1-bot)
    im=t*below+deck*(1-below)
    fr=(ss(66,84,XX)*ss(66,84,1920-XX))[...,None]*np.ones_like(im); outside=lin([5,16,23])*(1-.65*ss(330,620,Y))[...,None]*(.25+.75*ss(90,300,Y))[...,None]
    im=im*fr+outside*(1-fr); return im
if __name__=='__main__':
    im=build('work/terrain.exr'); save('work/bd0.exr',im); cv2.imwrite('work/bd0.png',(enc(im)*255+.5).astype(np.uint8)[::2,::2,::-1])
