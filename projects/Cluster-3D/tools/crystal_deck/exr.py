"""EXR loading."""
import OpenEXR,numpy as np
def load(p):
    with OpenEXR.File(p,separate_channels=True) as f:
        ch={}
        for part in f.parts:
            for k,v in part.channels.items(): ch[k]=np.array(v.pixels)
        return ch
def rgba(ch,tag='Combined'):
    ks=[k for k in ch if tag in k]; g=lambda c:ch[[k for k in ks if k.endswith('.'+c)][0]]
    return np.stack([g('R'),g('G'),g('B'),g('A')],-1) if any(k.endswith('.A') for k in ks) else np.stack([g('R'),g('G'),g('B')],-1)
